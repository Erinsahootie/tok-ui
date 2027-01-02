//! wgpu (GPU) painter for tok-ui draw lists.
//!
//! Input is the binary draw list (`.tdl` v1/v2) emitted by
//! `tu_draw_bin()` / `tokui --drawbin`. The Tok CPU
//! rasterizer remains the reference painter and the honest
//! fallback: [`Gpu::new_blocking`] logs the chosen adapter
//! by name, and on failure logs loudly and returns
//! [`PaintError::NoAdapter`] so the host can fall back to
//! CPU paint — never a silent software path.
//!
//! Scope, limits and proof owed: `docs/wgpu-painter.md` in
//! the tok-ui tree. `paint` targets a viewport-sized view;
//! `paint_at` adds a uniform scale + origin (HiDPI /
//! composite regions, shell layers) into any target size.
//! Atlas/image textures are content-hash cached across
//! `prepare` calls (Round 9), `paint_dirty` repaints
//! only dirty rects of a retained frame, and
//! `diff_dirty` computes those rects from two frames
//! (Round 12) so hosts stop hand-tracking changes.
//! Bilinear images carry a CPU-generated mip chain
//! (Round 22) so GPU downscales area-average like the
//! CPU painter instead of point-sampling; nearest
//! binds a base-level-only view and never mips.
//! Views should be non-sRGB unorm (e.g. `Rgba8Unorm`) to
//! match CPU bytes.

use std::cell::RefCell;
use std::collections::HashMap;
use std::fmt;

/// One parsed draw-list image (RGBA8, row-major).
#[derive(Clone, Debug, PartialEq)]
pub struct Image {
    pub w: u32,
    pub h: u32,
    pub rgba: Vec<u8>,
}

/// One raw 32-byte draw op, fields as in SPEC "Binary
/// encoding (.tdl)". Kind ids: 0 clip_push, 1 clip_pop,
/// 2 fill_rect, 3 border_rect, 4 glyph_blit, 5 line,
/// 6 fill_circle, 7 ring, 8 image_blit.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Op {
    pub kind: u8,
    pub alpha: u8,
    pub r: u16,
    pub x: i16,
    pub y: i16,
    pub w: i16,
    pub h: i16,
    pub col: [u8; 3],
    pub auxcol: [u8; 3],
    pub aux: i16,
    pub ax: u16,
    pub ay: u16,
    pub auxalpha: u8,
    pub sw: u16,
    pub sh: u16,
    pub filter: u8,
}

/// A parsed draw list: viewport, glyph atlas (alpha bytes),
/// images, ops in paint order.
#[derive(Clone, Debug, PartialEq)]
pub struct DrawList {
    pub viewport: (u32, u32),
    pub atlas_w: u32,
    pub atlas_h: u32,
    pub atlas: Vec<u8>,
    pub images: Vec<Image>,
    pub ops: Vec<Op>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum PaintError {
    /// Not a draw list / unsupported / truncated / over caps.
    /// Message mirrors the Tok `parse_tdl` error strings.
    BadDrawList(&'static str),
    /// No GPU adapter (or device creation failed). The host
    /// should fall back to the CPU painter; this is logged
    /// loudly before it is returned.
    NoAdapter(String),
    /// Target view size does not equal the viewport.
    TargetSize { want: (u32, u32), got: (u32, u32) },
    /// Bad paint transform / target for `paint_at`.
    BadTransform(&'static str),
}

impl fmt::Display for PaintError {
    // Formats the error for display.
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            PaintError::BadDrawList(m) => write!(f, "{m}"),
            PaintError::NoAdapter(m) => {
                write!(f, "no GPU adapter ({m}); fall back to CPU painter")
            }
            PaintError::TargetSize { want, got } => write!(
                f,
                "target {}x{} != draw-list viewport {}x{}",
                got.0, got.1, want.0, want.1
            ),
            PaintError::BadTransform(m) => write!(f, "{m}"),
        }
    }
}
impl std::error::Error for PaintError {}

/// Where a draw list lands in a target view: logical
/// (viewport) pixel `p` paints at target pixel
/// `origin + p * scale`. Uniform scale only (HiDPI factors
/// and shell-layer placement are uniform; non-uniform
/// would distort glyphs/radii, so it is not offered).
/// Scale must be finite and in `0.05..=16`; origin finite.
/// Fractional origins/scales are fine: SDF coverage is
/// evaluated in logical space with the AA fringe scaled
/// to one target pixel, glyphs stay nearest-texel (blocky
/// when upscaled, exactly like the CPU atlas blit scaled),
/// images sample through their filter byte.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Transform {
    pub origin: (f32, f32),
    pub scale: f32,
}

impl Transform {
    pub const IDENTITY: Transform = Transform {
        origin: (0.0, 0.0),
        scale: 1.0,
    };
    /// Creates a new Transform.
    pub fn new(origin: (f32, f32), scale: f32) -> Result<Transform, PaintError> {
        let t = Transform { origin, scale };
        t.validate()?;
        Ok(t)
    }
    /// Validates the value, returning an error when invalid.
    pub fn validate(&self) -> Result<(), PaintError> {
        if !self.scale.is_finite() || !(0.05..=16.0).contains(&self.scale) {
            return Err(PaintError::BadTransform(
                "paint scale must be finite, 0.05..=16",
            ));
        }
        if !self.origin.0.is_finite() || !self.origin.1.is_finite() {
            return Err(PaintError::BadTransform(
                "paint origin must be finite",
            ));
        }
        Ok(())
    }
    /// Target size that exactly holds `viewport` at this
    /// transform (ceil, so a fractional edge is covered).
    pub fn target_size(&self, viewport: (u32, u32)) -> (u32, u32) {
        let w = self.origin.0 + viewport.0 as f32 * self.scale;
        let h = self.origin.1 + viewport.1 as f32 * self.scale;
        (w.ceil().max(1.0) as u32, h.ceil().max(1.0) as u32)
    }
}

/// Map a logical clip rect to a target scissor rect:
/// floor the near edge, ceil the far edge (never shave a
/// covered pixel), clamp to the target, `None` when the
/// clip lands entirely outside (batch is skipped; a
/// zero-size scissor is invalid in wgpu).
pub fn transform_clip(
    clip: (i32, i32, i32, i32),
    t: Transform,
    target: (u32, u32),
) -> Option<(u32, u32, u32, u32)> {
    let x0 = (t.origin.0 + clip.0 as f32 * t.scale).floor() as i64;
    let y0 = (t.origin.1 + clip.1 as f32 * t.scale).floor() as i64;
    let x1 = (t.origin.0 + (clip.0 + clip.2) as f32 * t.scale).ceil() as i64;
    let y1 = (t.origin.1 + (clip.1 + clip.3) as f32 * t.scale).ceil() as i64;
    let cx0 = x0.clamp(0, target.0 as i64);
    let cy0 = y0.clamp(0, target.1 as i64);
    let cx1 = x1.clamp(0, target.0 as i64);
    let cy1 = y1.clamp(0, target.1 as i64);
    if cx1 <= cx0 || cy1 <= cy0 {
        None
    } else {
        Some((
            cx0 as u32,
            cy0 as u32,
            (cx1 - cx0) as u32,
            (cy1 - cy0) as u32,
        ))
    }
}

// ---- Round 9: dirty-rect repaint + texture cache ----

/// A dirty rect in logical (viewport) pixels: the region
/// of a retained frame that changed and must be repainted.
/// `w`/`h` must be positive; rects passed together must be
/// disjoint after exact-cover coalescing (see
/// [`coalesce_dirty`]) — overlapping rects would
/// double-blend translucent ops, so they are an error,
/// never silently approximated.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DirtyRect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

impl DirtyRect {
    /// Creates a new DirtyRect.
    pub fn new(x: i32, y: i32, w: i32, h: i32) -> Result<DirtyRect, PaintError> {
        let r = DirtyRect { x, y, w, h };
        r.validate()?;
        Ok(r)
    }
    /// Validates the value, returning an error when invalid.
    pub fn validate(&self) -> Result<(), PaintError> {
        if self.w <= 0 || self.h <= 0 {
            return Err(PaintError::BadTransform(
                "dirty rect must have positive size",
            ));
        }
        Ok(())
    }
    // Reports whether two dirty rectangles overlap.
    fn overlaps(&self, o: &DirtyRect) -> bool {
        self.x < o.x + o.w && o.x < self.x + self.w
            && self.y < o.y + o.h && o.y < self.y + self.h
    }
    // Reports whether a point lies inside the rectangle.
    fn contains(&self, o: &DirtyRect) -> bool {
        self.x <= o.x && self.y <= o.y
            && o.x + o.w <= self.x + self.w
            && o.y + o.h <= self.y + self.h
    }
    /// Intersection with a clip rect (x, y, w, h), if any.
    pub fn intersect_clip(&self, clip: (i32, i32, i32, i32)) -> Option<DirtyRect> {
        let x0 = self.x.max(clip.0);
        let y0 = self.y.max(clip.1);
        let x1 = (self.x + self.w).min(clip.0 + clip.2);
        let y1 = (self.y + self.h).min(clip.1 + clip.3);
        if x1 <= x0 || y1 <= y0 {
            None
        } else {
            Some(DirtyRect { x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
        }
    }
}

/// Validate + coalesce dirty rects: contained rects drop,
/// rects sharing an edge span merge when their union is
/// exactly a rect (same x/w stacked, same y/h side by
/// side — merging never grows the repainted area, so
/// pixels outside the caller's dirty set are never
/// cleared). Remaining overlaps are an error.
pub fn coalesce_dirty(rects: &[DirtyRect]) -> Result<Vec<DirtyRect>, PaintError> {
    for r in rects {
        r.validate()?;
    }
    let mut out: Vec<DirtyRect> = rects.to_vec();
    let mut changed = true;
    while changed {
        changed = false;
        'outer: for i in 0..out.len() {
            for j in (i + 1)..out.len() {
                let (a, b) = (out[i], out[j]);
                let merged = if a.contains(&b) {
                    Some(a)
                } else if b.contains(&a) {
                    Some(b)
                } else if a.x == b.x && a.w == b.w
                    && a.y <= b.y + b.h && b.y <= a.y + a.h
                {
                    let y0 = a.y.min(b.y);
                    let y1 = (a.y + a.h).max(b.y + b.h);
                    Some(DirtyRect { x: a.x, y: y0, w: a.w, h: y1 - y0 })
                } else if a.y == b.y && a.h == b.h
                    && a.x <= b.x + b.w && b.x <= a.x + a.w
                {
                    let x0 = a.x.min(b.x);
                    let x1 = (a.x + a.w).max(b.x + b.w);
                    Some(DirtyRect { x: x0, y: a.y, w: x1 - x0, h: a.h })
                } else {
                    None
                };
                if let Some(m) = merged {
                    out[i] = m;
                    out.remove(j);
                    changed = true;
                    break 'outer;
                }
            }
        }
    }
    for i in 0..out.len() {
        for j in (i + 1)..out.len() {
            if out[i].overlaps(&out[j]) {
                return Err(PaintError::BadTransform(
                    "dirty rects overlap; pass disjoint rects",
                ));
            }
        }
    }
    Ok(out)
}

/// One planned dirty draw: batch index + target scissor.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DirtyDraw {
    pub batch: usize,
    pub scissor: (u32, u32, u32, u32),
}

/// Plan a dirty repaint headlessly: every batch whose clip
/// intersects a dirty rect, scissored to clip ∩ dirty,
/// transformed/clamped to the target. Batches outside all
/// dirty rects are skipped — that is the saving.
pub fn plan_dirty(
    batches: &[Batch],
    dirty: &[DirtyRect],
    t: Transform,
    target: (u32, u32),
) -> Result<Vec<DirtyDraw>, PaintError> {
    t.validate()?;
    if target.0 == 0 || target.1 == 0 {
        return Err(PaintError::BadTransform("paint target must be non-zero"));
    }
    let rects = coalesce_dirty(dirty)?;
    let mut plan = Vec::new();
    for (bi, batch) in batches.iter().enumerate() {
        for r in &rects {
            if let Some(hit) = r.intersect_clip(batch.clip) {
                if let Some(scissor) =
                    transform_clip((hit.x, hit.y, hit.w, hit.h), t, target)
                {
                    plan.push(DirtyDraw { batch: bi, scissor });
                }
            }
        }
    }
    Ok(plan)
}

// ---- Round 12: draw-list auto-diff dirty tracking ----
//
// Hosts no longer hand-track what changed between frames:
// diff the previous draw list against the next and feed
// the result straight to `paint_dirty`. The diff is
// conservative-sound, never exact-minimal: every pixel
// that can differ is inside some returned rect, rects are
// disjoint (safe for `paint_dirty`'s no-overlap rule),
// and unchanged frames diff to empty. Alignment is
// common-prefix/suffix trim + indexwise compare of the
// middle, so an insertion dirties the shifted tail's
// bounds rather than running an O(n*m) sequence match --
// correct, occasionally generous. Clip context is part of
// an op's effective bounds (mirror of `lower`'s clip
// stack), atlas changes dirty every glyph, image changes
// dirty every blit of that image. Overlapping bounds
// merge to their bounding box (auto-diff may grow the
// repaint area; `coalesce_dirty` alone never does). If
// the dirty set covers most of the viewport or fragments
// past 64 rects it collapses to one full-viewport rect:
// repainting everything is cheaper than scissoring dust.

/// Result of [`diff_dirty`]: disjoint dirty rects in
/// logical pixels (sorted by y, then x), whether they
/// collapsed to the full viewport, how many op positions
/// differed, and total dirty area in logical pixels.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FrameDiff {
    pub rects: Vec<DirtyRect>,
    pub full: bool,
    pub changed_ops: usize,
    pub dirty_area: u64,
}

/// Raw paint bounds of one op (before clip), padded 1px
/// for the SDF AA fringe. `None` for ops that paint
/// nothing (clip push/pop, unknown kinds, zero size,
/// fully transparent) -- they can still matter through
/// clip context, which effective bounds capture.
pub fn op_bounds(op: &Op) -> Option<DirtyRect> {
    let (x, y, w, h) = (op.x as i32, op.y as i32, op.w as i32, op.h as i32);
    let rect = |x: i32, y: i32, w: i32, h: i32| {
        if w > 0 && h > 0 {
            Some(DirtyRect { x, y, w, h })
        } else {
            None
        }
    };
    match op.kind {
        // fill_rect / glyph_blit / image_blit
        2 | 4 | 8 => {
            if op.alpha == 0 {
                None
            } else {
                rect(x - 1, y - 1, w + 2, h + 2)
            }
        }
        // border_rect: fill alpha or ring auxalpha
        3 => {
            if op.alpha == 0 && op.auxalpha == 0 {
                None
            } else {
                rect(x - 1, y - 1, w + 2, h + 2)
            }
        }
        // line: w/h are the second endpoint, aux width
        5 => {
            if op.alpha == 0 {
                None
            } else {
                let pad = (op.aux as i32).max(1) / 2 + 2;
                rect(
                    x.min(w) - pad,
                    y.min(h) - pad,
                    (x.max(w) - x.min(w)) + 2 * pad + 1,
                    (y.max(h) - y.min(h)) + 2 * pad + 1,
                )
            }
        }
        // fill_circle: x/y centre, r radius
        6 => {
            if op.alpha == 0 {
                None
            } else {
                let r = op.r as i32;
                rect(x - r - 1, y - r - 1, 2 * r + 3, 2 * r + 3)
            }
        }
        // ring: x/y centre, r radius, aux width
        7 => {
            if op.alpha == 0 {
                None
            } else {
                let pad = op.r as i32 + (op.aux as i32).max(1) / 2 + 1;
                rect(x - pad, y - pad, 2 * pad + 1, 2 * pad + 1)
            }
        }
        _ => None,
    }
}

/// Effective bounds per op: raw bounds intersected with
/// the clip stack at that op and the viewport, mirroring
/// `lower` (depth cap 64, pop on empty ignored).
fn effective_bounds(draw: &DrawList) -> Vec<Option<DirtyRect>> {
    let (vw, vh) = (draw.viewport.0 as i32, draw.viewport.1 as i32);
    let mut clip = (0, 0, vw, vh);
    let mut stack: Vec<(i32, i32, i32, i32)> = Vec::new();
    let mut out = Vec::with_capacity(draw.ops.len());
    for op in &draw.ops {
        match op.kind {
            0 => {
                if stack.len() < 64 {
                    stack.push(clip);
                    let (x, y, w, h) =
                        (op.x as i32, op.y as i32, op.w as i32, op.h as i32);
                    let nx = clip.0.max(x);
                    let ny = clip.1.max(y);
                    let nx2 = (clip.0 + clip.2).min(x + w);
                    let ny2 = (clip.1 + clip.3).min(y + h);
                    clip = (nx, ny, (nx2 - nx).max(0), (ny2 - ny).max(0));
                }
                out.push(None);
            }
            1 => {
                if let Some(prev) = stack.pop() {
                    clip = prev;
                }
                out.push(None);
            }
            _ => out.push(
                op_bounds(op).and_then(|b| b.intersect_clip(clip)),
            ),
        }
    }
    out
}

// Merges overlapping dirty rectangles into fewer regions.
fn merge_overlapping(mut rects: Vec<DirtyRect>) -> Vec<DirtyRect> {
    let mut changed = true;
    while changed {
        changed = false;
        'outer: for i in 0..rects.len() {
            for j in (i + 1)..rects.len() {
                let (a, b) = (rects[i], rects[j]);
                if a.overlaps(&b) {
                    let x0 = a.x.min(b.x);
                    let y0 = a.y.min(b.y);
                    let x1 = (a.x + a.w).max(b.x + b.w);
                    let y1 = (a.y + a.h).max(b.y + b.h);
                    rects[i] = DirtyRect {
                        x: x0,
                        y: y0,
                        w: x1 - x0,
                        h: y1 - y0,
                    };
                    rects.remove(j);
                    changed = true;
                    break 'outer;
                }
            }
        }
    }
    rects
}

/// Diff two frames into dirty rects for [`Gpu::paint_dirty`]
/// (or the CPU painter's equivalent region repaint).
/// Identical lists diff empty; a viewport change is a
/// full repaint. See the Round 12 note above for the
/// soundness/conservatism contract.
pub fn diff_dirty(old: &DrawList, new: &DrawList) -> FrameDiff {
    let (vw, vh) = (new.viewport.0 as i32, new.viewport.1 as i32);
    let full_rect = DirtyRect { x: 0, y: 0, w: vw.max(1), h: vh.max(1) };
    if old.viewport != new.viewport {
        return FrameDiff {
            dirty_area: (vw.max(0) as u64) * (vh.max(0) as u64),
            rects: vec![full_rect],
            full: true,
            changed_ops: old.ops.len().max(new.ops.len()),
        };
    }
    let old_eff = effective_bounds(old);
    let new_eff = effective_bounds(new);
    // texture identity changes dirty their users even when
    // the ops themselves are byte-identical
    let atlas_changed = old.atlas_w != new.atlas_w
        || old.atlas_h != new.atlas_h
        || old.atlas != new.atlas;
    let image_changed = |idx: i16| -> bool {
        if idx < 0 {
            return false;
        }
        match (old.images.get(idx as usize), new.images.get(idx as usize)) {
            (Some(a), Some(b)) => a != b,
            (None, None) => false,
            _ => true,
        }
    };
    let tex_dirty = |op: &Op| -> bool {
        (atlas_changed && op.kind == 4)
            || (op.kind == 8 && image_changed(op.aux))
    };
    // common prefix/suffix trim, then indexwise middle
    let (n_old, n_new) = (old.ops.len(), new.ops.len());
    let mut pre = 0;
    while pre < n_old.min(n_new)
        && old.ops[pre] == new.ops[pre]
        && old_eff[pre] == new_eff[pre]
        && !tex_dirty(&new.ops[pre])
    {
        pre += 1;
    }
    let mut suf = 0;
    while suf < (n_old - pre).min(n_new - pre)
        && old.ops[n_old - 1 - suf] == new.ops[n_new - 1 - suf]
        && old_eff[n_old - 1 - suf] == new_eff[n_new - 1 - suf]
        && !tex_dirty(&new.ops[n_new - 1 - suf])
    {
        suf += 1;
    }
    let mut rects: Vec<DirtyRect> = Vec::new();
    let mut changed_ops = 0usize;
    let mid_old = n_old - suf;
    let mid_new = n_new - suf;
    for i in pre..mid_old.max(mid_new) {
        let o = if i < mid_old { Some(i) } else { None };
        let n = if i < mid_new { Some(i) } else { None };
        let same = match (o, n) {
            (Some(a), Some(b)) => {
                old.ops[a] == new.ops[b]
                    && old_eff[a] == new_eff[b]
                    && !tex_dirty(&new.ops[b])
            }
            _ => false,
        };
        if same {
            continue;
        }
        changed_ops += 1;
        if let Some(a) = o {
            if let Some(b) = old_eff[a] {
                rects.push(b);
            }
        }
        if let Some(b) = n {
            if let Some(r) = new_eff[b] {
                rects.push(r);
            }
        }
    }
    let mut rects = merge_overlapping(rects);
    // exact-cover neighbour merges on top (never grows)
    if let Ok(c) = coalesce_dirty(&rects) {
        rects = c;
    }
    rects.sort_by_key(|r| (r.y, r.x));
    let area: u64 = rects
        .iter()
        .map(|r| (r.w as u64) * (r.h as u64))
        .sum();
    let vp_area = (vw.max(0) as u64) * (vh.max(0) as u64);
    if rects.len() > 64 || (vp_area > 0 && area * 5 > vp_area * 3) {
        return FrameDiff {
            rects: vec![full_rect],
            full: true,
            changed_ops,
            dirty_area: vp_area,
        };
    }
    FrameDiff {
        rects,
        full: false,
        changed_ops,
        dirty_area: area,
    }
}

/// Content key for a cached texture: dimensions, format
/// tag, byte length and two independent 64-bit hashes of
/// the uploaded bytes (FNV-1a + SipHash via std). A hit
/// means the same pixels were uploaded before; the key is
/// the identity, so a changed image at the same size is a
/// miss and re-uploads — never a stale texture.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct TexKey {
    pub w: u32,
    pub h: u32,
    pub format_tag: u8,
    pub len: usize,
    pub hash: [u64; 2],
}

/// Builds the texture-cache key for image bytes.
pub fn tex_key(w: u32, h: u32, format_tag: u8, bytes: &[u8]) -> TexKey {
    use std::hash::{Hash, Hasher};
    let mut fnv: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        fnv ^= b as u64;
        fnv = fnv.wrapping_mul(0x0000_0100_0000_01b3);
    }
    let mut sip = std::collections::hash_map::DefaultHasher::new();
    bytes.hash(&mut sip);
    TexKey { w, h, format_tag, len: bytes.len(), hash: [fnv, sip.finish()] }
}

/// Texture-cache counters, for host stats / proof that
/// re-preparing an unchanged draw list uploads nothing.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct CacheStats {
    pub hits: u64,
    pub misses: u64,
    pub evictions: u64,
    pub entries: usize,
    pub bytes: usize,
}

/// Pure LRU bookkeeping for the texture cache (the GPU
/// side maps keys to views). Caps: 64 entries / 32 MiB;
/// a single texture over the byte cap is never cached
/// (it would evict everything every frame).
pub struct TexCache {
    entries: Vec<(TexKey, usize, u64)>, // key, bytes, last-used tick
    tick: u64,
    hits: u64,
    misses: u64,
    evictions: u64,
}

pub const TEX_CACHE_MAX_ENTRIES: usize = 64;
pub const TEX_CACHE_MAX_BYTES: usize = 32 * 1024 * 1024;

impl Default for TexCache {
    // Creates the default value.
    fn default() -> Self {
        Self::new()
    }
}

impl TexCache {
    /// Creates a new TexCache.
    pub fn new() -> TexCache {
        TexCache { entries: Vec::new(), tick: 0, hits: 0, misses: 0, evictions: 0 }
    }
    /// Record a lookup; on hit the entry becomes most-recent.
    pub fn lookup(&mut self, key: &TexKey) -> bool {
        self.tick += 1;
        if let Some(e) = self.entries.iter_mut().find(|e| &e.0 == key) {
            e.2 = self.tick;
            self.hits += 1;
            true
        } else {
            self.misses += 1;
            false
        }
    }
    /// Insert after an upload; returns evicted keys (LRU
    /// first) so the GPU side can drop their views. Views
    /// already bound into a `Prepared` stay alive via wgpu
    /// handles, so eviction never breaks a live frame.
    pub fn insert(&mut self, key: TexKey, bytes: usize) -> Vec<TexKey> {
        if bytes > TEX_CACHE_MAX_BYTES {
            return Vec::new();
        }
        self.tick += 1;
        if let Some(e) = self.entries.iter_mut().find(|e| e.0 == key) {
            e.1 = bytes;
            e.2 = self.tick;
            return Vec::new();
        }
        self.entries.push((key, bytes, self.tick));
        let mut evicted = Vec::new();
        while self.entries.len() > TEX_CACHE_MAX_ENTRIES
            || self.entries.iter().map(|e| e.1).sum::<usize>()
                > TEX_CACHE_MAX_BYTES
        {
            let lru = self
                .entries
                .iter()
                .enumerate()
                .min_by_key(|(_, e)| e.2)
                .map(|(i, _)| i)
                .unwrap();
            evicted.push(self.entries.remove(lru).0);
            self.evictions += 1;
        }
        evicted
    }
    /// Clears all cached entries.
    pub fn clear(&mut self) {
        self.entries.clear();
    }
    /// Returns cache statistics.
    pub fn stats(&self) -> CacheStats {
        CacheStats {
            hits: self.hits,
            misses: self.misses,
            evictions: self.evictions,
            entries: self.entries.len(),
            bytes: self.entries.iter().map(|e| e.1).sum(),
        }
    }
}

/// Mip levels for a `w`x`h` image texture (Round 22):
/// full chain down to 1x1, WebGPU floor-halving dims.
pub fn mip_levels(w: u32, h: u32) -> u32 {
    let m = w.max(h).max(1);
    32 - m.leading_zeros()
}

/// Total uploaded bytes for an RGBA mip chain.
pub fn mip_chain_bytes(w: u32, h: u32) -> usize {
    let (mut w, mut h) = (w.max(1), h.max(1));
    let mut total = 0usize;
    loop {
        total += (w as usize) * (h as usize) * 4;
        if w == 1 && h == 1 { break; }
        w = (w / 2).max(1);
        h = (h / 2).max(1);
    }
    total
}

/// CPU-generated mip chain for a premultiplied RGBA
/// image, level 0 first. Each level is the 2x2 box
/// average of the previous (edge texels clamped, odd
/// trailing row/column folds into the clamp), rounded.
/// Premultiplied in, premultiplied out: a transparent
/// pixel's RGB cannot bleed. The CPU painter's exact
/// fractional area average is the reference; the GPU
/// chain is its standard approximation (crop-edge mip
/// texels may include just-outside-crop pixels).
pub fn mip_chain(w: u32, h: u32, rgba: &[u8])
    -> Vec<(u32, u32, Vec<u8>)>
{
    let (mut w, mut h) = (w.max(1), h.max(1));
    let mut levels = vec![(w, h, rgba.to_vec())];
    while w > 1 || h > 1 {
        let (pw, ph, prev) = levels.last().unwrap();
        let (pw, ph) = (*pw, *ph);
        let nw = (pw / 2).max(1);
        let nh = (ph / 2).max(1);
        let mut next = vec![0u8; (nw as usize) * (nh as usize) * 4];
        for y in 0..nh {
            for x in 0..nw {
                let mut acc = [0u32; 4];
                for dy in 0..2 {
                    for dx in 0..2 {
                        let sx = (x * 2 + dx).min(pw - 1) as usize;
                        let sy = (y * 2 + dy).min(ph - 1) as usize;
                        let o = (sy * pw as usize + sx) * 4;
                        for c in 0..4 {
                            acc[c] += prev[o + c] as u32;
                        }
                    }
                }
                let o = ((y * nw + x) as usize) * 4;
                for c in 0..4 {
                    next[o + c] = ((acc[c] + 2) / 4) as u8;
                }
            }
        }
        levels.push((nw, nh, next));
        w = nw;
        h = nh;
    }
    levels
}

const MAX_OPS: usize = 131_072;
const MAX_IMAGES: usize = 64;
const MAX_IMAGE_PX: usize = 524_288;

// Reads a little-endian 16-bit value from binary data.
fn rd_u16(d: &[u8], at: usize) -> u32 {
    d[at] as u32 | (d[at + 1] as u32) << 8
}

/// Parse a `.tdl` v1/v2 draw list with the same caps and
/// rejections as `parse_tdl` in tokui.tok.
pub fn parse_tdl(data: &[u8]) -> Result<DrawList, PaintError> {
    use PaintError::BadDrawList as Bad;
    if data.len() < 16 || &data[0..3] != b"TDL" {
        return Err(Bad("not a tok-ui draw list (bad magic)"));
    }
    let version = data[3];
    if version != 1 && version != 2 {
        return Err(Bad("unsupported draw list version"));
    }
    let vw = rd_u16(data, 4);
    let vh = rd_u16(data, 6);
    let aw = rd_u16(data, 8);
    let ah = rd_u16(data, 10);
    let nops = u32::from_le_bytes(data[12..16].try_into().unwrap()) as usize;
    if !(1..=1920).contains(&vw) || !(1..=1200).contains(&vh) {
        return Err(Bad("draw list viewport out of range"));
    }
    if aw > 512 || ah > 512 || nops > MAX_OPS {
        return Err(Bad("draw list too large"));
    }
    let (hdr, nimg) = if version == 2 {
        if data.len() < 20 {
            return Err(Bad("truncated draw list"));
        }
        let n = rd_u16(data, 16) as usize;
        if n > MAX_IMAGES {
            return Err(Bad("draw list too large"));
        }
        (20usize, n)
    } else {
        (16usize, 0usize)
    };
    let atlas_len = (aw * ah) as usize;
    if data.len() < hdr + atlas_len {
        return Err(Bad("truncated draw list"));
    }
    let atlas = data[hdr..hdr + atlas_len].to_vec();
    let mut pos = hdr + atlas_len;
    let mut images = Vec::with_capacity(nimg);
    let mut total_px = 0usize;
    for _ in 0..nimg {
        if data.len() < pos + 4 {
            return Err(Bad("truncated draw list"));
        }
        let iw = rd_u16(data, pos);
        let ih = rd_u16(data, pos + 2);
        pos += 4;
        total_px += (iw * ih) as usize;
        if iw < 1 || iw > 1024 || ih < 1 || ih > 1024 || total_px > MAX_IMAGE_PX {
            return Err(Bad("draw list image too large"));
        }
        let bytes = (iw * ih * 4) as usize;
        if data.len() < pos + bytes {
            return Err(Bad("truncated draw list"));
        }
        images.push(Image {
            w: iw,
            h: ih,
            rgba: data[pos..pos + bytes].to_vec(),
        });
        pos += bytes;
    }
    if data.len() < pos + nops * 32 {
        return Err(Bad("truncated draw list"));
    }
    let mut ops = Vec::with_capacity(nops);
    for i in 0..nops {
        let o = &data[pos + i * 32..pos + i * 32 + 32];
        let i16le = |at: usize| i16::from_le_bytes([o[at], o[at + 1]]);
        let op = Op {
            kind: o[0],
            alpha: o[1],
            r: u16::from_le_bytes([o[2], o[3]]),
            x: i16le(4),
            y: i16le(6),
            w: i16le(8),
            h: i16le(10),
            col: [o[12], o[13], o[14]],
            auxcol: [o[15], o[16], o[17]],
            aux: i16le(18),
            ax: u16::from_le_bytes([o[20], o[21]]),
            ay: u16::from_le_bytes([o[22], o[23]]),
            auxalpha: o[24],
            // v1 bytes 25.. are reserved; zero them like Tok
            sw: if version == 2 {
                u16::from_le_bytes([o[25], o[26]])
            } else {
                0
            },
            sh: if version == 2 {
                u16::from_le_bytes([o[27], o[28]])
            } else {
                0
            },
            filter: if version == 2 { o[29] } else { 0 },
        };
        if op.kind == 8 && op.filter > 1 {
            return Err(Bad("draw list image scale out of range"));
        }
        ops.push(op);
    }
    Ok(DrawList {
        viewport: (vw, vh),
        atlas_w: aw,
        atlas_h: ah,
        atlas,
        images,
        ops,
    })
}

// ---- lowering: ops -> instanced quads + batches ----

/// Shader instance kinds (fragment switch).
pub mod inst {
    pub const FILL_RECT: f32 = 0.0;
    pub const BORDER_RING: f32 = 1.0;
    pub const GLYPH: f32 = 2.0;
    pub const LINE: f32 = 3.0;
    pub const CIRCLE: f32 = 4.0;
    pub const RING: f32 = 5.0;
    pub const IMAGE: f32 = 6.0;
}

/// One instanced quad: 5×vec4 in shader order
/// rect(x,y,w,h) geom(a,b,c,d) params(kind,p,q,alpha)
/// color(r,g,b,a) geom2(a,b,c,d). Meaning per kind is
/// documented on [`lower`].
pub type Instance = [f32; 20];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tex {
    /// Glyph atlas (also bound for non-textured kinds).
    Atlas,
    /// Image index + bilinear flag.
    Image(usize, bool),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Batch {
    /// Effective clip (x, y, w, h), already intersected
    /// with the viewport; becomes the scissor rect.
    pub clip: (i32, i32, i32, i32),
    pub tex: Tex,
    pub range: std::ops::Range<usize>,
}

// Converts an RGB colour and alpha to float RGBA.
fn rgba(col: [u8; 3], alpha: u8) -> [f32; 4] {
    [
        col[0] as f32 / 255.0,
        col[1] as f32 / 255.0,
        col[2] as f32 / 255.0,
        alpha as f32 / 255.0,
    ]
}

// Clamps a corner radius to the rectangle size.
fn clamp_r(r: u16, w: i32, h: i32) -> f32 {
    let mut r = r as i32;
    if r > w / 2 {
        r = w / 2;
    }
    if r > h / 2 {
        r = h / 2;
    }
    r.max(0) as f32
}

/// Lower a draw list to instances + batches, mirroring
/// `paint_draw` in tokui.tok: clip stack (depth cap 64,
/// pop on empty ignored), unknown kinds skipped, border
/// fill-then-ring, ring wedge, image src-rect clamping.
///
/// Instance field meanings per kind:
/// - FILL_RECT: rect=dst, params=(kind, corner r, -, alpha)
/// - BORDER_RING: rect=dst, params=(kind, corner r, width, alpha)
/// - GLYPH: rect=dst, geom=(atlas x, atlas y, -, -)
/// - LINE: rect=padded bounds, geom=(x1,y1,x2,y2),
///   params=(kind, width, -, alpha); endpoints are pixel
///   centres (x+0.5) as in the CPU capsule distance
/// - CIRCLE: rect=padded bounds, geom=(cx,cy,r,-) centres
///   at +0.5
/// - RING: rect=padded bounds, geom=(cx,cy,r,width),
///   params=(kind, -, partial, alpha)
/// - IMAGE: rect=dst, geom=(sx,sy,sw,sh) clamped to the
///   image, geom2=(image w, image h, -, -),
///   params=(kind, corner r, -, alpha)
pub fn lower(draw: &DrawList) -> (Vec<Instance>, Vec<Batch>) {
    let (vw, vh) = (draw.viewport.0 as i32, draw.viewport.1 as i32);
    let mut clip = (0, 0, vw, vh);
    let mut stack: Vec<(i32, i32, i32, i32)> = Vec::new();
    let mut insts: Vec<Instance> = Vec::new();
    let mut batches: Vec<Batch> = Vec::new();
    let push = |insts: &mut Vec<Instance>,
                    batches: &mut Vec<Batch>,
                    clip: (i32, i32, i32, i32),
                    tex: Tex,
                    inst: Instance| {
        if clip.2 <= 0 || clip.3 <= 0 {
            return;
        }
        match batches.last_mut() {
            Some(b) if b.clip == clip && b.tex == tex && b.range.end == insts.len() => {
                b.range.end += 1;
            }
            _ => batches.push(Batch {
                clip,
                tex,
                range: insts.len()..insts.len() + 1,
            }),
        }
        insts.push(inst);
    };

    for op in &draw.ops {
        let (x, y, w, h) = (op.x as i32, op.y as i32, op.w as i32, op.h as i32);
        match op.kind {
            0 => {
                // clip_push
                if stack.len() < 64 {
                    stack.push(clip);
                    let nx = clip.0.max(x);
                    let ny = clip.1.max(y);
                    let nx2 = (clip.0 + clip.2).min(x + w);
                    let ny2 = (clip.1 + clip.3).min(y + h);
                    clip = (nx, ny, (nx2 - nx).max(0), (ny2 - ny).max(0));
                }
            }
            1 => {
                if let Some(prev) = stack.pop() {
                    clip = prev;
                }
            }
            2 => {
                // fill_rect
                if w > 0 && h > 0 && op.alpha > 0 {
                    let c = rgba(op.col, 255);
                    push(
                        &mut insts,
                        &mut batches,
                        clip,
                        Tex::Atlas,
                        [
                            x as f32, y as f32, w as f32, h as f32,
                            0.0, 0.0, 0.0, 0.0,
                            inst::FILL_RECT, clamp_r(op.r, w, h), 0.0,
                            op.alpha as f32 / 255.0,
                            c[0], c[1], c[2], c[3],
                            0.0, 0.0, 0.0, 0.0,
                        ],
                    );
                }
            }
            3 => {
                // border_rect: inner fill, then ring
                if w <= 0 || h <= 0 {
                    continue;
                }
                let wd = (op.aux as i32).max(1);
                let r = clamp_r(op.r, w, h);
                if op.alpha > 0 && w - 2 * wd > 0 && h - 2 * wd > 0 {
                    let c = rgba(op.col, 255);
                    push(
                        &mut insts,
                        &mut batches,
                        clip,
                        Tex::Atlas,
                        [
                            (x + wd) as f32, (y + wd) as f32,
                            (w - 2 * wd) as f32, (h - 2 * wd) as f32,
                            0.0, 0.0, 0.0, 0.0,
                            inst::FILL_RECT, (r - wd as f32).max(0.0), 0.0,
                            op.alpha as f32 / 255.0,
                            c[0], c[1], c[2], c[3],
                            0.0, 0.0, 0.0, 0.0,
                        ],
                    );
                }
                if op.auxalpha > 0 {
                    let c = rgba(op.auxcol, 255);
                    push(
                        &mut insts,
                        &mut batches,
                        clip,
                        Tex::Atlas,
                        [
                            x as f32, y as f32, w as f32, h as f32,
                            0.0, 0.0, 0.0, 0.0,
                            inst::BORDER_RING, r, wd as f32,
                            op.auxalpha as f32 / 255.0,
                            c[0], c[1], c[2], c[3],
                            0.0, 0.0, 0.0, 0.0,
                        ],
                    );
                }
            }
            4 => {
                // glyph_blit
                if w > 0 && h > 0 && op.alpha > 0 {
                    let c = rgba(op.col, 255);
                    push(
                        &mut insts,
                        &mut batches,
                        clip,
                        Tex::Atlas,
                        [
                            x as f32, y as f32, w as f32, h as f32,
                            op.ax as f32, op.ay as f32, 0.0, 0.0,
                            inst::GLYPH, 0.0, 0.0,
                            op.alpha as f32 / 255.0,
                            c[0], c[1], c[2], c[3],
                            draw.atlas_w as f32, draw.atlas_h as f32,
                            0.0, 0.0,
                        ],
                    );
                }
            }
            5 => {
                // line: w/h are x2/y2, aux is width
                let wd = (op.aux as i32).max(1);
                if op.alpha == 0 {
                    continue;
                }
                let pad = wd / 2 + 1;
                let bx = x.min(w) - pad;
                let by = y.min(h) - pad;
                let bw = (x.max(w) + pad) - bx + 1;
                let bh = (y.max(h) + pad) - by + 1;
                let c = rgba(op.col, 255);
                push(
                    &mut insts,
                    &mut batches,
                    clip,
                    Tex::Atlas,
                    [
                        bx as f32, by as f32, bw as f32, bh as f32,
                        x as f32 + 0.5, y as f32 + 0.5,
                        w as f32 + 0.5, h as f32 + 0.5,
                        inst::LINE, wd as f32, 0.0,
                        op.alpha as f32 / 255.0,
                        c[0], c[1], c[2], c[3],
                        0.0, 0.0, 0.0, 0.0,
                    ],
                );
            }
            6 => {
                // fill_circle: x/y centre, r radius
                let r = op.r as i32;
                if op.alpha == 0 {
                    continue;
                }
                let c = rgba(op.col, 255);
                push(
                    &mut insts,
                    &mut batches,
                    clip,
                    Tex::Atlas,
                    [
                        (x - r - 1) as f32, (y - r - 1) as f32,
                        (2 * r + 3) as f32, (2 * r + 3) as f32,
                        x as f32 + 0.5, y as f32 + 0.5, r as f32, 0.0,
                        inst::CIRCLE, 0.0, 0.0,
                        op.alpha as f32 / 255.0,
                        c[0], c[1], c[2], c[3],
                        0.0, 0.0, 0.0, 0.0,
                    ],
                );
            }
            7 => {
                // ring: x/y centre, r radius, aux width,
                // ax partial (0 full, 1 legacy, 1000+deg)
                let r = op.r as i32;
                let wd = (op.aux as i32).max(1);
                if op.alpha == 0 {
                    continue;
                }
                let pad = r + wd / 2 + 1;
                let c = rgba(op.col, 255);
                push(
                    &mut insts,
                    &mut batches,
                    clip,
                    Tex::Atlas,
                    [
                        (x - pad) as f32, (y - pad) as f32,
                        (2 * pad + 1) as f32, (2 * pad + 1) as f32,
                        x as f32 + 0.5, y as f32 + 0.5,
                        r as f32, wd as f32,
                        inst::RING, 0.0, op.ax as f32,
                        op.alpha as f32 / 255.0,
                        c[0], c[1], c[2], c[3],
                        // integer centre for the wedge test,
                        // which the CPU does in pixel coords
                        x as f32, y as f32, 0.0, 0.0,
                    ],
                );
            }
            8 => {
                // image_blit: aux image index, ax/ay src
                // origin, sw/sh src size, filter byte
                let idx = op.aux as usize;
                if op.aux < 0 || idx >= draw.images.len() {
                    continue;
                }
                let img = &draw.images[idx];
                let (mut sw, mut sh) = (op.sw as i32, op.sh as i32);
                if w <= 0 || h <= 0 || sw <= 0 || sh <= 0 {
                    continue;
                }
                let (sx, sy) = (op.ax as i32, op.ay as i32);
                if sx >= img.w as i32 || sy >= img.h as i32 {
                    continue;
                }
                if sx + sw > img.w as i32 {
                    sw = img.w as i32 - sx;
                }
                if sy + sh > img.h as i32 {
                    sh = img.h as i32 - sy;
                }
                if op.alpha == 0 {
                    continue;
                }
                push(
                    &mut insts,
                    &mut batches,
                    clip,
                    Tex::Image(idx, op.filter == 1),
                    [
                        x as f32, y as f32, w as f32, h as f32,
                        sx as f32, sy as f32, sw as f32, sh as f32,
                        inst::IMAGE, clamp_r(op.r, w, h), 0.0,
                        op.alpha as f32 / 255.0,
                        1.0, 1.0, 1.0, 1.0,
                        img.w as f32, img.h as f32, 0.0, 0.0,
                    ],
                );
            }
            _ => {} // unknown kinds skipped, never a crash
        }
    }
    (insts, batches)
}

// ---- WGSL: same SDF coverage as the CPU rasterizer ----

pub const SHADER: &str = r#"
struct Uniforms { viewport: vec2<f32>, origin: vec2<f32>,
  scale: f32, _pad: f32 }
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var tex: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) rect: vec4<f32>,
  @location(1) geom: vec4<f32>,
  @location(2) params: vec4<f32>,
  @location(3) color: vec4<f32>,
  @location(4) geom2: vec4<f32>,
}

@vertex
fn vs_main(
  @builtin(vertex_index) vi: u32,
  @location(0) rect: vec4<f32>,
  @location(1) geom: vec4<f32>,
  @location(2) params: vec4<f32>,
  @location(3) color: vec4<f32>,
  @location(4) geom2: vec4<f32>,
) -> VsOut {
  var corners = array<vec2<f32>, 6>(
    vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 0.0),
    vec2<f32>(0.0, 1.0), vec2<f32>(0.0, 1.0),
    vec2<f32>(1.0, 0.0), vec2<f32>(1.0, 1.0));
  let c = corners[vi];
  let px = u.origin + (rect.xy + c * rect.zw) * u.scale;
  var out: VsOut;
  out.pos = vec4<f32>(
    px.x / u.viewport.x * 2.0 - 1.0,
    1.0 - px.y / u.viewport.y * 2.0, 0.0, 1.0);
  out.rect = rect;
  out.geom = geom;
  out.params = params;
  out.color = color;
  out.geom2 = geom2;
  return out;
}

// signed distance to a rounded rect, px, negative inside
fn sd_round_rect(p: vec2<f32>, rect: vec4<f32>, r: f32) -> f32 {
  let centre = rect.xy + rect.zw * 0.5;
  let q = abs(p - centre) - (rect.zw * 0.5 - vec2<f32>(r, r));
  return length(max(q, vec2<f32>(0.0, 0.0)))
    + min(max(q.x, q.y), 0.0) - r;
}
// Returns the coverage.
fn coverage(d: f32) -> f32 {
  // CPU: clamp(128 - d*256, 0, 256) / 256 at scale 1.
  // d is in logical px; the AA fringe is one target
  // pixel wide, so scale the distance by u.scale.
  return clamp(0.5 - d * u.scale, 0.0, 1.0);
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  // logical pixel centre: undo origin+scale so every
  // SDF/glyph/image rule below stays in viewport space
  let p = (in.pos.xy - u.origin) / u.scale;
  let kind = in.params.x;
  let alpha = in.params.w;
  var cov = 1.0;
  var col = in.color;
  if kind < 0.5 {
    // fill_rect
    cov = coverage(sd_round_rect(p, in.rect, in.params.y));
  } else if kind < 1.5 {
    // border ring: outer coverage - inner coverage
    let wd = in.params.z;
    let inner = vec4<f32>(in.rect.xy + vec2<f32>(wd, wd),
      in.rect.zw - vec2<f32>(2.0 * wd, 2.0 * wd));
    cov = coverage(sd_round_rect(p, in.rect, in.params.y))
      - coverage(sd_round_rect(p, inner,
          max(in.params.y - wd, 0.0)));
    cov = max(cov, 0.0);
  } else if kind < 2.5 {
    // glyph: atlas alpha at the exact texel
    let local = floor(p - in.rect.xy);
    let uv = (in.geom.xy + local + vec2<f32>(0.5, 0.5))
      / in.geom2.xy;
    cov = textureSampleLevel(tex, samp, uv, 0.0).r;
  } else if kind < 3.5 {
    // line capsule
    let a = in.geom.xy;
    let b = in.geom.zw;
    let pa = p - a;
    let ba = b - a;
    let t = clamp(dot(pa, ba) / max(dot(ba, ba), 0.0001),
      0.0, 1.0);
    cov = coverage(length(pa - ba * t) - in.params.y * 0.5);
  } else if kind < 4.5 {
    // fill_circle
    cov = coverage(length(p - in.geom.xy) - in.geom.z);
  } else if kind < 5.5 {
    // ring, with spinner missing-quadrant wedge
    cov = coverage(abs(length(p - in.geom.xy) - in.geom.z)
      - in.geom.w * 0.5);
    let partial = in.params.z;
    if partial > 0.5 {
      var start = 90.0;
      if partial >= 1000.0 { start = partial - 1000.0; }
      let rad = start * 3.14159265 / 180.0;
      let a = vec2<f32>(cos(rad), sin(rad));
      let b = vec2<f32>(-a.y, a.x);
      // CPU wedge test is in integer pixel coords
      let v = floor(p) - in.geom2.xy;
      if (a.x * v.y - a.y * v.x > 0.0
          && b.x * v.y - b.y * v.x < 0.0) {
        cov = 0.0;
      }
    }
  } else {
    // image: premultiplied texture, UV clamped to the
    // src-rect texel centres (cover crop never bleeds)
    let local = p - in.rect.xy;
    var src = in.geom.xy
      + local * in.geom.zw / in.rect.zw;
    src = clamp(src, in.geom.xy + vec2<f32>(0.5, 0.5),
      in.geom.xy + in.geom.zw - vec2<f32>(0.5, 0.5));
    // textureSample (not Level 0): derivatives of the
    // src mapping pick the mip level on downscale
    // (Round 22); nearest binds a 1-level view, and the
    // src clamp above zeroes derivatives at crop edges
    let sampled = textureSample(tex, samp,
      src / in.geom2.xy);
    cov = coverage(sd_round_rect(p, in.rect, in.params.y));
    let a = sampled.a * alpha * cov;
    // sampled.rgb is already premultiplied by sampled.a
    return vec4<f32>(sampled.rgb * alpha * cov, a);
  }
  let a = alpha * cov;
  // premultiplied source-over output
  return vec4<f32>(col.rgb * a, a);
}
"#;

// ---- GPU host seam ----

/// A wgpu device/queue plus the painter pipeline, created
/// for one target format. The host owns any surface/window.
pub struct Gpu {
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub adapter_name: String,
    pub backend: wgpu::Backend,
    format: wgpu::TextureFormat,
    pipeline: wgpu::RenderPipeline,
    // replace-blend twin for clearing dirty rects to
    // transparent (a scissored LoadOp::Clear does not
    // exist; an alpha-0 fill quad through replace blend
    // writes exactly (0,0,0,0))
    clear_pipeline: wgpu::RenderPipeline,
    bind_layout: wgpu::BindGroupLayout,
    // content-hash texture cache (Round 9): atlas/images
    // re-prepared unchanged are hits, not re-uploads
    cache: RefCell<CacheInner>,
    sampler_nearest: wgpu::Sampler,
    sampler_linear: wgpu::Sampler,
}

/// A draw list uploaded to the GPU (atlas + image textures,
/// instances, batches). Re-prepare when the draw list's
/// atlas/images change; painting is then one render pass.
pub struct Prepared {
    pub viewport: (u32, u32),
    instances: Vec<Instance>,
    batches: Vec<Batch>,
    uniform: wgpu::Buffer,
    // instance buffer uploaded once in prepare() and
    // reused by every paint (was recreated per paint)
    vbuf: wgpu::Buffer,
    atlas_bind: wgpu::BindGroup,
    image_binds: Vec<(wgpu::BindGroup, wgpu::BindGroup)>, // nearest, linear
}

struct CacheInner {
    core: TexCache,
    textures: HashMap<TexKey, wgpu::Texture>,
}

impl Prepared {
    /// Lowered instance (quad) count, for host stats.
    pub fn instance_count(&self) -> usize {
        self.instances.len()
    }
    /// Batch (clip/texture run) count, for host stats.
    pub fn batch_count(&self) -> usize {
        self.batches.len()
    }
}

impl Gpu {
    /// Request an adapter + device, blocking. Logs the
    /// adapter by name/backend on success; on failure logs
    /// loudly and returns `NoAdapter` for CPU fallback
    /// (hardware-GPU policy: software only as an
    /// honest, loudly logged fallback, never silent).
    pub fn new_blocking(format: wgpu::TextureFormat) -> Result<Gpu, PaintError> {
        pollster::block_on(Self::new(format))
    }

    /// Creates a new Gpu.
    pub async fn new(format: wgpu::TextureFormat) -> Result<Gpu, PaintError> {
        let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor {
            backends: wgpu::Backends::all(),
            ..Default::default()
        });
        let adapter = match instance
            .request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::HighPerformance,
                compatible_surface: None,
                force_fallback_adapter: false,
            })
            .await
        {
            Ok(a) => a,
            Err(e) => {
                eprintln!(
                    "[tok-ui] GPU painter: NO ADAPTER ({e}) -- \
                     falling back to CPU rasterizer"
                );
                return Err(PaintError::NoAdapter(e.to_string()));
            }
        };
        let info = adapter.get_info();
        eprintln!(
            "[tok-ui] GPU painter: {} ({:?}, {:?})",
            info.name, info.backend, info.device_type
        );
        let (device, queue) = match adapter
            .request_device(&wgpu::DeviceDescriptor {
                label: Some("tok-ui wgpu painter"),
                ..Default::default()
            })
            .await
        {
            Ok(dq) => dq,
            Err(e) => {
                eprintln!(
                    "[tok-ui] GPU painter: device failed ({e}) -- \
                     falling back to CPU rasterizer"
                );
                return Err(PaintError::NoAdapter(e.to_string()));
            }
        };
        Ok(Self::with_device(device, queue, info.name, info.backend, format))
    }

    /// Build the painter on a host-owned device/queue.
    pub fn with_device(
        device: wgpu::Device,
        queue: wgpu::Queue,
        adapter_name: String,
        backend: wgpu::Backend,
        format: wgpu::TextureFormat,
    ) -> Gpu {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("tok-ui painter"),
            source: wgpu::ShaderSource::Wgsl(SHADER.into()),
        });
        let bind_layout =
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("tok-ui painter"),
                entries: &[
                    wgpu::BindGroupLayoutEntry {
                        binding: 0,
                        visibility: wgpu::ShaderStages::VERTEX
                            | wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Buffer {
                            ty: wgpu::BufferBindingType::Uniform,
                            has_dynamic_offset: false,
                            min_binding_size: None,
                        },
                        count: None,
                    },
                    wgpu::BindGroupLayoutEntry {
                        binding: 1,
                        visibility: wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Texture {
                            sample_type: wgpu::TextureSampleType::Float {
                                filterable: true,
                            },
                            view_dimension: wgpu::TextureViewDimension::D2,
                            multisampled: false,
                        },
                        count: None,
                    },
                    wgpu::BindGroupLayoutEntry {
                        binding: 2,
                        visibility: wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Sampler(
                            wgpu::SamplerBindingType::Filtering,
                        ),
                        count: None,
                    },
                ],
            });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("tok-ui painter"),
            bind_group_layouts: &[&bind_layout],
            immediate_size: 0,
        });
        let attrs: Vec<wgpu::VertexAttribute> = (0..5)
            .map(|i| wgpu::VertexAttribute {
                format: wgpu::VertexFormat::Float32x4,
                offset: (i * 16) as u64,
                shader_location: i as u32,
            })
            .collect();
        let make_pipeline = |blend: Option<wgpu::BlendState>| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("tok-ui painter"),
            layout: Some(&layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                compilation_options: Default::default(),
                buffers: &[wgpu::VertexBufferLayout {
                    array_stride: 80,
                    step_mode: wgpu::VertexStepMode::Instance,
                    attributes: &attrs,
                }],
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                ..Default::default()
            },
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
            })
        };
        let over = wgpu::BlendComponent {
            src_factor: wgpu::BlendFactor::One,
            dst_factor: wgpu::BlendFactor::OneMinusSrcAlpha,
            operation: wgpu::BlendOperation::Add,
        };
        let pipeline = make_pipeline(Some(wgpu::BlendState {
            color: over,
            alpha: over,
        }));
        let clear_pipeline = make_pipeline(None);
        // linear sampler mips (Round 22 downscale);
        // nearest is pinned to level 0 both by lod clamp
        // and by its base-level-only texture view
        let sampler = |filter: wgpu::FilterMode,
                       mip: wgpu::MipmapFilterMode,
                       lod_max: f32| {
            device.create_sampler(&wgpu::SamplerDescriptor {
                label: Some("tok-ui painter"),
                address_mode_u: wgpu::AddressMode::ClampToEdge,
                address_mode_v: wgpu::AddressMode::ClampToEdge,
                address_mode_w: wgpu::AddressMode::ClampToEdge,
                mag_filter: filter,
                min_filter: filter,
                mipmap_filter: mip,
                lod_min_clamp: 0.0,
                lod_max_clamp: lod_max,
                ..Default::default()
            })
        };
        let sampler_nearest = sampler(
            wgpu::FilterMode::Nearest,
            wgpu::MipmapFilterMode::Nearest, 0.0);
        let sampler_linear = sampler(
            wgpu::FilterMode::Linear,
            wgpu::MipmapFilterMode::Linear, 16.0);
        Gpu {
            device,
            queue,
            adapter_name,
            backend,
            format,
            pipeline,
            clear_pipeline,
            bind_layout,
            cache: RefCell::new(CacheInner {
                core: TexCache::new(),
                textures: HashMap::new(),
            }),
            sampler_nearest,
            sampler_linear,
        }
    }

    // Returns the upload.
    fn upload(
        &self,
        w: u32,
        h: u32,
        format: wgpu::TextureFormat,
        bytes: &[u8],
        bytes_per_pixel: u32,
    ) -> wgpu::Texture {
        // RGBA images get a full mip chain (Round 22);
        // the R8 glyph atlas stays single-level (glyphs
        // sample exact texels, never mips)
        let levels: Vec<(u32, u32, Vec<u8>)> =
            if bytes_per_pixel == 4 {
                mip_chain(w, h, bytes)
            } else {
                vec![(w.max(1), h.max(1), bytes.to_vec())]
            };
        let tex = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("tok-ui painter texture"),
            size: wgpu::Extent3d {
                width: w.max(1),
                height: h.max(1),
                depth_or_array_layers: 1,
            },
            mip_level_count: levels.len() as u32,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::TEXTURE_BINDING
                | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        for (level, (lw, lh, data)) in levels.iter().enumerate() {
            self.queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &tex,
                    mip_level: level as u32,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                data,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(lw * bytes_per_pixel),
                    rows_per_image: Some(*lh),
                },
                wgpu::Extent3d {
                    width: *lw,
                    height: *lh,
                    depth_or_array_layers: 1,
                },
            );
        }
        tex
    }

    /// Upload through the content-hash cache: identical
    /// bytes (same atlas every frame, same image across
    /// draw lists) are a hit and upload nothing. A changed
    /// image is a different key, so it can never paint
    /// stale. Evicted textures drop here; views bound
    /// into a live `Prepared` stay alive via wgpu handles.
    /// Cache accounting includes mip bytes for images.
    fn upload_cached(
        &self,
        w: u32,
        h: u32,
        format: wgpu::TextureFormat,
        format_tag: u8,
        bytes: &[u8],
        bytes_per_pixel: u32,
    ) -> wgpu::Texture {
        let key = tex_key(w.max(1), h.max(1), format_tag, bytes);
        {
            let mut cache = self.cache.borrow_mut();
            if cache.core.lookup(&key) {
                if let Some(tex) = cache.textures.get(&key) {
                    return tex.clone();
                }
            }
        }
        let tex = self.upload(w, h, format, bytes, bytes_per_pixel);
        let accounted = if bytes_per_pixel == 4 {
            mip_chain_bytes(w, h)
        } else {
            bytes.len()
        };
        let mut cache = self.cache.borrow_mut();
        for evicted in cache.core.insert(key, accounted) {
            cache.textures.remove(&evicted);
        }
        // insert may have refused (oversize) or evicted
        // others; only keep the texture if the core kept it
        if cache.core.stats().entries > 0
            && accounted <= TEX_CACHE_MAX_BYTES
        {
            cache.textures.insert(key, tex.clone());
        }
        tex
    }

    /// Texture-cache counters (hits = uploads avoided).
    pub fn cache_stats(&self) -> CacheStats {
        self.cache.borrow().core.stats()
    }

    /// Drop every cached texture (e.g. on resize /
    /// memory pressure). Live `Prepared`s are unaffected.
    pub fn clear_texture_cache(&self) {
        let mut cache = self.cache.borrow_mut();
        cache.core.clear();
        cache.textures.clear();
    }

    // Returns the bind.
    fn bind(
        &self,
        uniform: &wgpu::Buffer,
        view: &wgpu::TextureView,
        sampler: &wgpu::Sampler,
    ) -> wgpu::BindGroup {
        self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("tok-ui painter"),
            layout: &self.bind_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: uniform.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::Sampler(sampler),
                },
            ],
        })
    }

    /// Upload atlas/images (through the content-hash
    /// texture cache — unchanged textures upload nothing)
    /// and lower ops. Images are premultiplied before
    /// hashing/upload so GPU bilinear matches the CPU
    /// premultiplied blend.
    pub fn prepare(&self, draw: &DrawList) -> Prepared {
        let (instances, batches) = lower(draw);
        let uniform = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("tok-ui painter uniform"),
            size: 32,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        // identity until paint/paint_at writes the real
        // target+transform (uniform: target, origin, scale)
        let uni = [
            draw.viewport.0 as f32,
            draw.viewport.1 as f32,
            0.0,
            0.0,
            1.0,
            0.0,
        ];
        self.queue
            .write_buffer(&uniform, 0, &bytemuck_f32(&uni));
        let ibytes: Vec<u8> = instances
            .iter()
            .flat_map(|i| bytemuck_f32(i).to_vec())
            .collect();
        let vbuf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("tok-ui painter instances"),
            size: (ibytes.len() as u64).max(80),
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        if !ibytes.is_empty() {
            self.queue.write_buffer(&vbuf, 0, &ibytes);
        }
        // atlas: R8; empty atlas becomes 1x1 zero
        let atlas_bytes: &[u8] = if draw.atlas.is_empty() {
            &[0]
        } else {
            &draw.atlas
        };
        let atlas_tex = self.upload_cached(
            draw.atlas_w,
            draw.atlas_h,
            wgpu::TextureFormat::R8Unorm,
            0,
            atlas_bytes,
            1,
        );
        let atlas_view =
            atlas_tex.create_view(&wgpu::TextureViewDescriptor::default());
        let atlas_bind = self.bind(&uniform, &atlas_view, &self.sampler_nearest);
        let mut image_binds = Vec::with_capacity(draw.images.len());
        for img in &draw.images {
            let mut premul = img.rgba.clone();
            for px in premul.chunks_exact_mut(4) {
                let a = px[3] as u32;
                for c in &mut px[0..3] {
                    *c = ((*c as u32 * a + 127) / 255) as u8;
                }
            }
            let tex = self.upload_cached(
                img.w,
                img.h,
                wgpu::TextureFormat::Rgba8Unorm,
                1,
                &premul,
                4,
            );
            // nearest: base level only, pixel-art exact
            // even on downscale; linear: full mip chain
            let base_view = tex.create_view(
                &wgpu::TextureViewDescriptor {
                    mip_level_count: Some(1),
                    ..Default::default()
                });
            let mip_view = tex.create_view(
                &wgpu::TextureViewDescriptor::default());
            image_binds.push((
                self.bind(&uniform, &base_view, &self.sampler_nearest),
                self.bind(&uniform, &mip_view, &self.sampler_linear),
            ));
        }
        Prepared {
            viewport: draw.viewport,
            instances,
            batches,
            uniform,
            vbuf,
            atlas_bind,
            image_binds,
        }
    }

    /// Host check before painting into a surface view at
    /// identity: the view must be exactly viewport-sized.
    /// For scaled/offset/composite painting use
    /// `paint_at`, which takes the target size explicitly.
    pub fn check_target(
        &self,
        prep: &Prepared,
        w: u32,
        h: u32,
    ) -> Result<(), PaintError> {
        if (w, h) == prep.viewport {
            Ok(())
        } else {
            Err(PaintError::TargetSize {
                want: prep.viewport,
                got: (w, h),
            })
        }
    }

    /// Paint a prepared draw list into `view`, which must
    /// be viewport-sized and in the painter's format. The
    /// view is cleared to transparent first (CPU framebuffer
    /// starts transparent).
    pub fn paint(&self, prep: &Prepared, view: &wgpu::TextureView) {
        // identity transform is always valid
        let _ = self.paint_at(
            prep,
            view,
            prep.viewport,
            Transform::IDENTITY,
            true,
        );
    }

    /// Paint at a scale/origin into a `target`-sized view
    /// (HiDPI: scale = device pixel ratio; composite
    /// regions / shell layers: origin = layer position,
    /// `clear=false` to paint over what is already there
    /// with premultiplied source-over). The draw list may
    /// land partly or wholly outside the target; clips are
    /// transformed and clamped, off-target batches skip.
    /// Nothing is silently approximated: a bad scale,
    /// origin or zero target is a typed error and nothing
    /// is painted.
    pub fn paint_at(
        &self,
        prep: &Prepared,
        view: &wgpu::TextureView,
        target: (u32, u32),
        t: Transform,
        clear: bool,
    ) -> Result<(), PaintError> {
        t.validate()?;
        if target.0 == 0 || target.1 == 0 {
            return Err(PaintError::BadTransform(
                "paint target must be non-zero",
            ));
        }
        let uni = [
            target.0 as f32,
            target.1 as f32,
            t.origin.0,
            t.origin.1,
            t.scale,
            0.0,
        ];
        self.queue
            .write_buffer(&prep.uniform, 0, &bytemuck_f32(&uni));
        let mut enc = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("tok-ui painter"),
            });
        {
            let load = if clear {
                wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT)
            } else {
                wgpu::LoadOp::Load
            };
            let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("tok-ui painter"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load,
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_vertex_buffer(0, prep.vbuf.slice(..));
            for batch in &prep.batches {
                let Some((cx, cy, cw, ch)) =
                    transform_clip(batch.clip, t, target)
                else {
                    continue;
                };
                let bind = match batch.tex {
                    Tex::Atlas => &prep.atlas_bind,
                    Tex::Image(i, bilinear) => {
                        let pair = &prep.image_binds[i];
                        if bilinear {
                            &pair.1
                        } else {
                            &pair.0
                        }
                    }
                };
                pass.set_bind_group(0, bind, &[]);
                pass.set_scissor_rect(cx, cy, cw, ch);
                pass.draw(0..6, batch.range.start as u32..batch.range.end as u32);
            }
        }
        self.queue.submit([enc.finish()]);
        Ok(())
    }

    /// Repaint only `dirty` rects (logical px) of a frame
    /// already retained in `view` — the host keeps the
    /// previous frame (surface/offscreen) and passes what
    /// changed (a caret blink, a status strip, one card).
    /// Each dirty rect is first cleared to transparent
    /// (replace-blend quad, scissored), then every batch
    /// intersecting it repaints scissored to clip ∩ dirty;
    /// batches outside all dirty rects draw nothing.
    /// Returns the number of batch draws submitted.
    ///
    /// Contract: the draw list must repaint the dirty
    /// region fully (background included), exactly as a
    /// full paint would — a translucent op over a cleared
    /// rect composites over transparent, not over the old
    /// pixels. Empty `dirty` is a no-op `Ok(0)` (nothing
    /// submitted). Bad transform/target/rects (non-positive
    /// size, overlapping after coalescing) are typed errors
    /// and nothing is painted.
    pub fn paint_dirty(
        &self,
        prep: &Prepared,
        view: &wgpu::TextureView,
        target: (u32, u32),
        t: Transform,
        dirty: &[DirtyRect],
    ) -> Result<usize, PaintError> {
        let plan = plan_dirty(&prep.batches, dirty, t, target)?;
        let rects = coalesce_dirty(dirty)?;
        if rects.is_empty() {
            return Ok(0);
        }
        let uni = [
            target.0 as f32,
            target.1 as f32,
            t.origin.0,
            t.origin.1,
            t.scale,
            0.0,
        ];
        self.queue
            .write_buffer(&prep.uniform, 0, &bytemuck_f32(&uni));
        // clear quads: one alpha-0 fill per dirty rect
        let clear_insts: Vec<Instance> = rects
            .iter()
            .map(|r| {
                [
                    r.x as f32, r.y as f32, r.w as f32, r.h as f32,
                    0.0, 0.0, 0.0, 0.0,
                    inst::FILL_RECT, 0.0, 0.0, 0.0,
                    0.0, 0.0, 0.0, 0.0,
                    0.0, 0.0, 0.0, 0.0,
                ]
            })
            .collect();
        let cbytes: Vec<u8> = clear_insts
            .iter()
            .flat_map(|i| bytemuck_f32(i).to_vec())
            .collect();
        let cbuf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("tok-ui painter dirty clear"),
            size: (cbytes.len() as u64).max(80),
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        self.queue.write_buffer(&cbuf, 0, &cbytes);
        let mut enc = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("tok-ui painter dirty"),
            });
        {
            let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("tok-ui painter dirty"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Load,
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            // 1. clear dirty rects to transparent
            pass.set_pipeline(&self.clear_pipeline);
            pass.set_vertex_buffer(0, cbuf.slice(..));
            pass.set_bind_group(0, &prep.atlas_bind, &[]);
            for (i, r) in rects.iter().enumerate() {
                if let Some((cx, cy, cw, ch)) =
                    transform_clip((r.x, r.y, r.w, r.h), t, target)
                {
                    pass.set_scissor_rect(cx, cy, cw, ch);
                    pass.draw(0..6, i as u32..i as u32 + 1);
                }
            }
            // 2. repaint intersecting batches, scissored
            pass.set_pipeline(&self.pipeline);
            pass.set_vertex_buffer(0, prep.vbuf.slice(..));
            for draw in &plan {
                let batch = &prep.batches[draw.batch];
                let bind = match batch.tex {
                    Tex::Atlas => &prep.atlas_bind,
                    Tex::Image(i, bilinear) => {
                        let pair = &prep.image_binds[i];
                        if bilinear {
                            &pair.1
                        } else {
                            &pair.0
                        }
                    }
                };
                pass.set_bind_group(0, bind, &[]);
                let (cx, cy, cw, ch) = draw.scissor;
                pass.set_scissor_rect(cx, cy, cw, ch);
                pass.draw(
                    0..6,
                    batch.range.start as u32..batch.range.end as u32,
                );
            }
        }
        self.queue.submit([enc.finish()]);
        Ok(plan.len())
    }

    /// Paint offscreen and read back RGBA8 rows
    /// (viewport-sized, tightly packed). For tests/hosts
    /// without a surface. Painter format must be
    /// `Rgba8Unorm` for the bytes to mean RGBA.
    pub fn render_rgba(&self, draw: &DrawList) -> Result<Vec<u8>, PaintError> {
        self.render_rgba_at(draw, draw.viewport, Transform::IDENTITY)
    }

    /// `render_rgba` at a scale/origin into a
    /// `target`-sized offscreen (cleared first).
    pub fn render_rgba_at(
        &self,
        draw: &DrawList,
        target: (u32, u32),
        t: Transform,
    ) -> Result<Vec<u8>, PaintError> {
        self.render_layers(target, &[(draw, t)])
    }

    /// Composite several draw lists into one offscreen, in
    /// order: the first clears, the rest paint over
    /// (`clear=false`) at their transforms — the shell
    /// layer stack (page, then chrome) in one call.
    pub fn render_layers(
        &self,
        target: (u32, u32),
        layers: &[(&DrawList, Transform)],
    ) -> Result<Vec<u8>, PaintError> {
        if self.format != wgpu::TextureFormat::Rgba8Unorm {
            return Err(PaintError::BadDrawList(
                "render_rgba needs an Rgba8Unorm painter",
            ));
        }
        if target.0 == 0 || target.1 == 0 {
            return Err(PaintError::BadTransform(
                "paint target must be non-zero",
            ));
        }
        for (_, t) in layers {
            t.validate()?;
        }
        let (w, h) = target;
        let tex = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("tok-ui painter offscreen"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: self.format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT
                | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
        if layers.is_empty() {
            // still clear, so empty means transparent
            let mut enc = self
                .device
                .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                    label: Some("tok-ui painter clear"),
                });
            {
                let _pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("tok-ui painter clear"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &view,
                        depth_slice: None,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: None,
                    occlusion_query_set: None,
                    multiview_mask: None,
                });
            }
            self.queue.submit([enc.finish()]);
        }
        for (i, (draw, t)) in layers.iter().enumerate() {
            let prep = self.prepare(draw);
            self.paint_at(&prep, &view, target, *t, i == 0)?;
        }
        let padded_row = (w * 4).div_ceil(256) * 256;
        let buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("tok-ui painter readback"),
            size: (padded_row * h) as u64,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut enc = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("tok-ui painter readback"),
            });
        enc.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &buf,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(padded_row),
                    rows_per_image: Some(h),
                },
            },
            wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
        );
        self.queue.submit([enc.finish()]);
        let slice = buf.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |r| {
            let _ = tx.send(r);
        });
        let _ = self.device.poll(wgpu::PollType::wait_indefinitely());
        rx.recv()
            .map_err(|_| PaintError::NoAdapter("readback channel".into()))?
            .map_err(|e| PaintError::NoAdapter(e.to_string()))?;
        let data = slice.get_mapped_range();
        let mut out = Vec::with_capacity((w * h * 4) as usize);
        for row in 0..h {
            let start = (row * padded_row) as usize;
            out.extend_from_slice(&data[start..start + (w * 4) as usize]);
        }
        drop(data);
        buf.unmap();
        Ok(out)
    }
}

// Reinterprets float data as bytes for GPU upload.
fn bytemuck_f32(v: &[f32]) -> Vec<u8> {
    v.iter().flat_map(|f| f.to_le_bytes()).collect()
}
