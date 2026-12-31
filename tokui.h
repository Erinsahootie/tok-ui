/* tokui C ABI -- in-process layout/paint/composite for hosts.
 *
 * Build:  tokc tokui_lib.tok --lib        (emits tokui_lib.s)
 * Link:   host objects + tokui_lib.s. The library object owns
 *         its globals and a private 64 MiB arena, so it links
 *         into a host whose own arena is already full (the
 *         tok-ui component runtime next to tok-js; the rustos
 *         compositor host next). One tokui library object per
 *         host binary. Export wrappers run the library's
 *         global initialisers on first call (tok_init is the
 *         explicit, idempotent entry); call tokui_init() once
 *         at startup to build the font atlas up front.
 *
 * Model:  one current component / draw list at a time,
 *         single-threaded. Compile or composite, read the
 *         outputs, then move on. State never leaks between
 *         calls: every compile/composite resets first, errors
 *         are values (never exit/abort), and steady-state
 *         rendering allocates nothing from the arena, so long
 *         sessions do not grow it (tokui_arena_used proves it).
 *
 * Outputs: tokui_scene_json/draw_json/draw_bin/html/canvas/ppm
 *         fill a shared 8 MiB out buffer and return its byte
 *         length; bytes live at tokui_out_addr() and stay
 *         valid only until the next output call -- copy or
 *         write them before calling again. After a successful
 *         tokui_comp_finish, the out buffer holds the merged
 *         .tdl (tokui_comp_out_len) and the merged list is the
 *         current draw list (paint/draw_json work on it).
 *
 * Caps:   viewport 16..1920 x 16..1200 to compile (composite/
 *         paint 1..1920 x 1..1200); 8192 components, 32768
 *         scene ops, 131072 draw ops, 64 images / 524288 px;
 *         composite 16 layers / 64 items / 9216000 total layer
 *         bytes staged. Coordinates are i16 on the wire, so
 *         source paint and .tdl paint agree exactly.
 */
#ifndef TOKUI_H
#define TOKUI_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* int64_t, not long: Windows LLP64 long is 32-bit, Tok i64
 * is always 64-bit (addresses cross this ABI). */
typedef int64_t tokui_i64;

/* Tok library entry: run global initialisers, once. */
void tok_init(void);
tokui_i64 tokui_init(void);

/* Library version: packed major*10000+minor*100+patch
 * (9999 = 0.99.99, the legacy-packed
 * ceiling: 0.99.100 would pack to 10000 = 1.0.0); string form (not NUL-terminated) at
 * tokui_version_addr()/tokui_version_len(). */
tokui_i64 tokui_version(void);
/* Theme: 0 neutral default, 1 Bright & Cool house (opt-in).
   Defaults, not locks: override any token by CSS-var name. */
tokui_i64 tokui_theme(tokui_i64 id);
tokui_i64 tokui_theme_id(void);
tokui_i64 tokui_token(const unsigned char *name, tokui_i64 len,
                      tokui_i64 rgb);
/* Mode 0 dark default / 1 light; metric px tokens
   (radius-*, titlebar-height, spacing); controls
   side 0 right/1 left, style 0 house/1 plain. */
tokui_i64 tokui_mode(tokui_i64 id);
tokui_i64 tokui_mode_id(void);
tokui_i64 tokui_metric(const unsigned char *name,
                       tokui_i64 len, tokui_i64 px);
tokui_i64 tokui_controls(tokui_i64 side, tokui_i64 style);
tokui_i64 tokui_version_addr(void);
tokui_i64 tokui_version_len(void);

/* Compile .tui source at viewport w x h. label names the
 * source; image paths resolve relative to it. Returns 0 ok,
 * 1 parse/image error (tokui_error_line valid), 2 layout/
 * lower error, 3 bad viewport. On error the message is at
 * tokui_error_addr()/tokui_error_len() (not NUL-terminated). */
tokui_i64 tokui_compile(const char *src, tokui_i64 src_len,
                        const char *label, tokui_i64 label_len,
                        tokui_i64 w, tokui_i64 h);

/* Outputs into the shared out buffer; return byte length. */
tokui_i64 tokui_scene_json(void);
tokui_i64 tokui_draw_json(void);
tokui_i64 tokui_draw_bin(void);
tokui_i64 tokui_html(void);
tokui_i64 tokui_canvas(void);
/* Round 24 accessibility tree JSON (format tok-ui-a11y
 * v1: role/name/id/bounds/states/children per visible
 * node; root is null after parse_tdl/composite). */
tokui_i64 tokui_a11y_json(void);
/* Round 32 OS a11y bridge seam: bridge JSON for
 * platform "atspi"/"uia"/"ax"/"generic" (tree with
 * platform roles/actions + queued events translated),
 * role mapping query, and actions in (press/toggle/
 * select/expand/collapse/increment/decrement/focus;
 * set_value for textbox/slider/select). 1 ok / 0 no. */
tokui_i64 tokui_a11y_bridge_json(const char *platform,
                                 tokui_i64 len);
tokui_i64 tokui_a11y_platform_role_addr(const char *role,
    tokui_i64 role_len, const char *platform,
    tokui_i64 platform_len);
tokui_i64 tokui_a11y_platform_role_len(const char *role,
    tokui_i64 role_len, const char *platform,
    tokui_i64 platform_len);
tokui_i64 tokui_a11y_action(const char *id, tokui_i64 id_len,
                            const char *action,
                            tokui_i64 action_len);
tokui_i64 tokui_a11y_set_value(const char *id,
                               tokui_i64 id_len,
                               const char *text,
                               tokui_i64 text_len);
tokui_i64 tokui_ppm(void); /* after tokui_paint */
tokui_i64 tokui_out_addr(void);

/* Load a .tdl (v1 or v2) as the current draw list: 1 ok,
 * 0 error (tokui_error_*). tokui_paint rasterises the current
 * list into the framebuffer; tokui_ppm then emits it. */
tokui_i64 tokui_parse_tdl(const char *data, tokui_i64 len);
/* Animation clock: host-supplied milliseconds, a pure
 * function of time (no threads/timers in the library).
 * Default 0 = static rendering. Set before compile, or
 * compile once and call tokui_set_time(ms) per frame: it
 * patches spinner arcs (800ms/turn, HTML t-spin) and
 * indeterminate-progress segments (bare `progress`,
 * 1200ms ping-pong) in place, then tokui_paint/draw_*
 * read the new frame. Same ms => same pixels. The clock
 * persists across compiles. */
tokui_i64 tokui_set_time(tokui_i64 ms);
tokui_i64 tokui_time(void);
tokui_i64 tokui_paint(void);
/* Round 13 CPU region repaint, the CPU twin of
 * tokui-wgpu paint_dirty: the framebuffer retains the
 * previous frame; stage the dirty rects that changed
 * (e.g. from diff_dirty; staging clears on compile /
 * parse_tdl, cap 64), then tokui_paint_dirty clears each
 * rect to transparent and replays only the paint ops
 * intersecting it, scissored to clip-stack intersect
 * dirty. Pixels outside are untouched. The draw list
 * must repaint the dirty region fully (background
 * included). Rects coalesce exact-cover only; rects
 * still overlapping afterwards are an error: -1 and
 * nothing painted. Empty staging returns 0; success
 * returns paint-op dispatches. tokui_dirty_add returns
 * 0 for non-positive size / past cap.
 * tokui_paint_region is the one-rect form. */
tokui_i64 tokui_dirty_reset(void);
tokui_i64 tokui_dirty_add(tokui_i64 x, tokui_i64 y,
                          tokui_i64 w, tokui_i64 h);
tokui_i64 tokui_dirty_count(void);
tokui_i64 tokui_paint_dirty(void);
tokui_i64 tokui_paint_region(tokui_i64 x, tokui_i64 y,
                             tokui_i64 w, tokui_i64 h);
/* RGBA8 rows y0..y0+rows of the painted frame into the out
 * buffer (4 bytes/px, no padding, clamped to viewport and
 * out-buffer fit); returns byte length. Stream a full frame
 * as row chunks -- 1920x1200 RGBA exceeds the out buffer. */
tokui_i64 tokui_rgba_rows(tokui_i64 y0, tokui_i64 rows);

/* Hit-test the component from the last successful
 * tokui_compile (scene/draw/paint calls do not disturb it):
 * 1 hit, 0 miss (not an error; tokui_error_* untouched).
 * Winner is the last candidate in paint order (parent
 * before children, siblings in source order, so deepest /
 * topmost wins) among nodes with a non-empty id= whose box
 * contains the point (half-open, rounded corners ignored)
 * and which survive the effective clip (viewport and
 * clipping ancestors: scroll always, other containers only
 * on content overflow -- the paint rule). Nodes without
 * id= never block. Window/dialog title controls are
 * synthetic candidates (centres x+w-60/-40/-20, y+20,
 * |dx|<=10, |dy|<=11): tokui_hit_control 1 minimize /
 * 2 maximize / 3 close (0 = not a control), reporting the
 * window node/id (id may be empty) and the control hit
 * box. After tokui_parse_tdl / tokui_comp_finish there is
 * no node tree (.tdl has no ids), so every point misses.
 * Result id/kind at tokui_hit_id/kind_addr+len (not
 * NUL-terminated; id points into the node pool, valid
 * until the next tokui_compile; hit-testing never touches
 * the out buffer). tokui_hit_node is the node index (-1 on
 * miss), x/y/w/h the winner box, depth its tree depth
 * (root = 0). Focus order: focusable kinds (button, input,
 * toggle, slider, tab, item) with id= and a visible box,
 * in source order; tokui_focus_id/kind_addr+len(i) and
 * tokui_focus_node(i), out of range = empty / -1.
 * Keyboard navigation: tokui_focus_next/prev(cur) wrap
 * over the focus order (cur=-1 enters at 0 / last, cur
 * past the end likewise, no focusables = -1);
 * tokui_focus_index_of_id(id, len) is the focus index of
 * that id= or -1. Nodes hidden by hide-under/hide-over
 * at the compiled width are neither focusable nor
 * hittable. */
tokui_i64 tokui_hit_test(tokui_i64 x, tokui_i64 y);
tokui_i64 tokui_hit_id_addr(void);
tokui_i64 tokui_hit_id_len(void);
tokui_i64 tokui_hit_kind_addr(void);
tokui_i64 tokui_hit_kind_len(void);
tokui_i64 tokui_hit_node(void);
tokui_i64 tokui_hit_control(void);
tokui_i64 tokui_hit_x(void);
tokui_i64 tokui_hit_y(void);
tokui_i64 tokui_hit_w(void);
tokui_i64 tokui_hit_h(void);
tokui_i64 tokui_hit_depth(void);
tokui_i64 tokui_focus_count(void);
tokui_i64 tokui_focus_node(tokui_i64 i);
tokui_i64 tokui_focus_id_addr(tokui_i64 i);
tokui_i64 tokui_focus_id_len(tokui_i64 i);
tokui_i64 tokui_focus_kind_addr(tokui_i64 i);
tokui_i64 tokui_focus_kind_len(tokui_i64 i);
tokui_i64 tokui_focus_next(tokui_i64 cur);
tokui_i64 tokui_focus_prev(tokui_i64 cur);
tokui_i64 tokui_focus_index_of_id(const char *id,
                                  tokui_i64 id_len);

/* Scroll state: scroll / vlist (list virtual) / list with
 * y= nodes carry a vertical offset, clamped at layout to
 * [0, tokui_scroll_max]. id is (ptr, len), not
 * NUL-terminated. max/y/content return -1 when id names
 * no scrollable node in the last successful compile.
 * tokui_scroll_to sets the offset and re-runs layout +
 * scene + draw on the current tree (no re-parse;
 * hit-test/focus see the new positions): 1 ok, 0 no such
 * node. The host owns wheel/touch input. */
tokui_i64 tokui_scroll_max(const char *id, tokui_i64 id_len);
tokui_i64 tokui_scroll_y(const char *id, tokui_i64 id_len);
tokui_i64 tokui_scroll_content(const char *id,
                               tokui_i64 id_len);
tokui_i64 tokui_scroll_to(const char *id, tokui_i64 id_len,
                          tokui_i64 y);

/* Round 3 host APIs. All take an id (ptr, len) naming a
 * node in the last successful compile; unknown or
 * wrong-kind id returns -1 (or 0 for the 1/0 calls),
 * never an error. Mutating calls re-run layout + scene +
 * draw on the current tree (no re-parse).
 * Scroll input: by = delta px, wheel = notches (54px
 * each), page = one viewport less a line in dir's sign,
 * drag = touch dy (content follows the finger). All
 * return the new clamped offset. Thumb y/h match the
 * painted scrollbar exactly (-1 when no overflow);
 * to_thumb maps a pointer y on the track to an offset.
 * Caret: set clamps into value= (sel pair ordered,
 * negative clears), at = click point -> text index.
 * Context menu: show/hide a for=-triggered menu at a
 * point (clamped into the viewport); open reads -1/0/1.
 * Tooltip: hover_begin stamps tokui_set_time's clock; a
 * delay= bubble appears once the delay elapses.
 * Tree toggle returns the new open state. Split ratio
 * clamps 5..95; handle is its coordinate on the split
 * axis. Table sort is stable, head rows stay, numeric
 * cells compare numerically; desc != 0 reverses. */
tokui_i64 tokui_scroll_by(const char *id, tokui_i64 id_len,
                          tokui_i64 delta);
tokui_i64 tokui_scroll_wheel(const char *id,
                             tokui_i64 id_len,
                             tokui_i64 notches);
tokui_i64 tokui_scroll_page(const char *id,
                            tokui_i64 id_len,
                            tokui_i64 dir);
tokui_i64 tokui_scroll_drag(const char *id,
                            tokui_i64 id_len, tokui_i64 dy);
tokui_i64 tokui_scroll_thumb_y(const char *id,
                               tokui_i64 id_len);
tokui_i64 tokui_scroll_thumb_h(const char *id,
                               tokui_i64 id_len);
tokui_i64 tokui_scroll_to_thumb(const char *id,
                                tokui_i64 id_len,
                                tokui_i64 py);
tokui_i64 tokui_caret_set(const char *id, tokui_i64 id_len,
                          tokui_i64 caret, tokui_i64 sel0,
                          tokui_i64 sel1);
tokui_i64 tokui_caret(const char *id, tokui_i64 id_len);
tokui_i64 tokui_sel_start(const char *id, tokui_i64 id_len);
tokui_i64 tokui_sel_end(const char *id, tokui_i64 id_len);
tokui_i64 tokui_caret_at(const char *id, tokui_i64 id_len,
                         tokui_i64 x, tokui_i64 y);
tokui_i64 tokui_contextmenu_show(const char *id,
                                 tokui_i64 id_len,
                                 tokui_i64 x, tokui_i64 y);
tokui_i64 tokui_contextmenu_hide(const char *id,
                                 tokui_i64 id_len);
tokui_i64 tokui_contextmenu_open(const char *id,
                                 tokui_i64 id_len);
tokui_i64 tokui_hover_begin(const char *id,
                            tokui_i64 id_len);
tokui_i64 tokui_hover_end(const char *id, tokui_i64 id_len);
tokui_i64 tokui_tooltip_visible(const char *id,
                                tokui_i64 id_len);
tokui_i64 tokui_tree_toggle(const char *id,
                            tokui_i64 id_len);
tokui_i64 tokui_tree_set(const char *id, tokui_i64 id_len,
                         tokui_i64 open);
tokui_i64 tokui_split_ratio(const char *id,
                            tokui_i64 id_len);
tokui_i64 tokui_split_set(const char *id, tokui_i64 id_len,
                          tokui_i64 ratio);
tokui_i64 tokui_split_dir(const char *id, tokui_i64 id_len);
tokui_i64 tokui_split_handle(const char *id,
                             tokui_i64 id_len);
tokui_i64 tokui_table_sort(const char *id,
                           tokui_i64 id_len,
                           tokui_i64 col, tokui_i64 desc);

/* Drag-and-drop: draggable/dropzone nodes (drag-type= /
 * drag-data= payload, accept= filter). Host captures the
 * pointer: begin (by id or at a point), move (1 = over an
 * accepting dropzone, 0 = none, -1 = no session), then
 * drop, cancel, or apply_reorder (moves the source node
 * in the tree + relayouts). String getters are
 * (addr, len), valid until the next compile. */
/* Round 4: momentum scroll (fling px/s, tick per frame),
 * clipboard buffer + edit ops, IME composition seam.
 * Edit/ime return new caret or -1; copy/cut byte count. */
tokui_i64 tokui_scroll_fling(const char *id, tokui_i64 id_len, tokui_i64 vel);
tokui_i64 tokui_scroll_velocity(const char *id, tokui_i64 id_len);
tokui_i64 tokui_scroll_flinging(const char *id, tokui_i64 id_len);
tokui_i64 tokui_scroll_stop(const char *id, tokui_i64 id_len);
tokui_i64 tokui_scroll_tick(const char *id, tokui_i64 id_len, tokui_i64 dt_ms);
/* Overscroll (Round 8): px past the bound (negative past
 * top, positive past bottom, 0 inside/unknown). Drag
 * rubber-bands, release/fling springs back via tick. */
tokui_i64 tokui_scroll_overscroll(const char *id, tokui_i64 id_len);
tokui_i64 tokui_scroll_release(const char *id, tokui_i64 id_len);
tokui_i64 tokui_clipboard_set(const char *text, tokui_i64 len);
tokui_i64 tokui_clipboard_addr(void);
tokui_i64 tokui_clipboard_len(void);
tokui_i64 tokui_clipboard_clear(void);
tokui_i64 tokui_value_addr(const char *id, tokui_i64 id_len);
tokui_i64 tokui_value_len(const char *id, tokui_i64 id_len);
tokui_i64 tokui_edit_copy(const char *id, tokui_i64 id_len);
tokui_i64 tokui_edit_cut(const char *id, tokui_i64 id_len);
tokui_i64 tokui_edit_paste(const char *id, tokui_i64 id_len);
tokui_i64 tokui_edit_insert(const char *id, tokui_i64 id_len, const char *text, tokui_i64 len);
tokui_i64 tokui_edit_backspace(const char *id, tokui_i64 id_len);
tokui_i64 tokui_ime_begin(const char *id, tokui_i64 id_len);
tokui_i64 tokui_ime_update(const char *id, tokui_i64 id_len, const char *text, tokui_i64 len);
tokui_i64 tokui_ime_commit(const char *id, tokui_i64 id_len, const char *text, tokui_i64 len);
tokui_i64 tokui_ime_cancel(const char *id, tokui_i64 id_len);
tokui_i64 tokui_ime_active(const char *id, tokui_i64 id_len);
tokui_i64 tokui_ime_addr(void);
tokui_i64 tokui_ime_len(void);
tokui_i64 tokui_drag_begin(const char *id, tokui_i64 id_len,
                           tokui_i64 x, tokui_i64 y);
tokui_i64 tokui_drag_begin_at(tokui_i64 x, tokui_i64 y);
tokui_i64 tokui_drag_move(tokui_i64 x, tokui_i64 y);
tokui_i64 tokui_drag_drop(void);
tokui_i64 tokui_drag_cancel(void);
tokui_i64 tokui_drag_apply_reorder(void);
tokui_i64 tokui_drag_active(void);
tokui_i64 tokui_drag_source_id_addr(void);
tokui_i64 tokui_drag_source_id_len(void);
tokui_i64 tokui_drag_target_id_addr(void);
tokui_i64 tokui_drag_target_id_len(void);
tokui_i64 tokui_drag_type_addr(void);
tokui_i64 tokui_drag_type_len(void);
tokui_i64 tokui_drag_data_addr(void);
tokui_i64 tokui_drag_data_len(void);
tokui_i64 tokui_drag_insert_index(void);
tokui_i64 tokui_drop_source_id_addr(void);
tokui_i64 tokui_drop_source_id_len(void);
tokui_i64 tokui_drop_target_id_addr(void);
tokui_i64 tokui_drop_target_id_len(void);
tokui_i64 tokui_drop_type_addr(void);
tokui_i64 tokui_drop_type_len(void);
tokui_i64 tokui_drop_data_addr(void);
tokui_i64 tokui_drop_data_len(void);

tokui_i64 tokui_error_addr(void);
tokui_i64 tokui_error_len(void);
tokui_i64 tokui_error_line(void);
tokui_i64 tokui_nodes(void);
tokui_i64 tokui_scene_ops(void);
tokui_i64 tokui_draw_ops(void);
tokui_i64 tokui_atlas_glyphs(void);
tokui_i64 tokui_images(void);
/* Decoded image table (PNG/JPEG/GIF/PPM/PAM decoded at compile
 * time; index = draw-list images order). w/h/alpha are
 * -1 out of range; alpha is 1 when the source carried
 * alpha (PNG tRNS/alpha colour types, PAM DEPTH 4). */
tokui_i64 tokui_image_w(tokui_i64 i);
tokui_i64 tokui_image_h(tokui_i64 i);
tokui_i64 tokui_image_alpha(tokui_i64 i);
/* Round 23 GIF animation totals: frames, one loop's
 * duration ms, NETSCAPE loop (-1 once, 0 forever,
 * n repeats). Stills report 1/0/-1; out of range
 * frames/duration -1, loop -2. */
tokui_i64 tokui_image_frames(tokui_i64 i);
tokui_i64 tokui_image_duration(tokui_i64 i);
tokui_i64 tokui_image_loop(tokui_i64 i);
/* Round 28: frame index currently pooled (0 stills,
 * -1 out of range). tokui_set_time re-decodes retained
 * GIF/APNG images in place when the frame changes --
 * compile once, set_time per frame, repaint. */
tokui_i64 tokui_image_frame(tokui_i64 i);
/* Round 26 colour seam: kind 0 assumed sRGB, 1 sRGB
 * chunk, 2 gAMA/cHRM converted to sRGB at decode,
 * 3 ICC present not applied, 4 ICC matrix profile
 * applied at decode (Round 27).
 * gamma is gAMA x1000 (0 = none), intent sRGB
 * rendering intent 0..3 (-1 = none). Out of range:
 * colour/gamma -1, intent -2. Pool pixels are sRGB. */
tokui_i64 tokui_image_colour(tokui_i64 i);
tokui_i64 tokui_image_gamma(tokui_i64 i);
tokui_i64 tokui_image_intent(tokui_i64 i);
/* Round 31 decoded source format: 0 unknown/.tdl,
 * 1 PNG, 2 JPEG, 3 GIF, 4 PPM/PAM, 5 WebP lossless,
 * 6 APNG, 7 animated WebP (Round 34, lossless
 * frames); -1 out of range. Name addr/len likewise. */
tokui_i64 tokui_image_format(tokui_i64 i);
tokui_i64 tokui_image_format_name_addr(tokui_i64 i);
tokui_i64 tokui_image_format_name_len(tokui_i64 i);
/* Round 29 text shaping/bidi seam: cells for a UTF-8
 * string (combining/ZWJ 0, wide/emoji 2, else 1),
 * dir 1 RTL / 0 LTR by first strong char, visual-order
 * string (addr/len, valid until next visual call; call
 * addr first, then len with the same string). */
tokui_i64 tokui_text_cells(const char *s, tokui_i64 len);
tokui_i64 tokui_text_dir(const char *s, tokui_i64 len);
tokui_i64 tokui_text_visual_addr(const char *s,
                                 tokui_i64 len);
tokui_i64 tokui_text_visual_len(const char *s,
                                tokui_i64 len);
/* Round 33 glyphs + shaping seam: glyph_supported(cp)
 * 1 = Tok Mono paints it natively (Latin-1/Ext-A,
 * symbols/arrows), 0 = placeholder; text_missing
 * counts clusters needing a host font; text_shape
 * writes the cluster JSON (cells/dir/glyph/joining/
 * ligature) to the out buffer, returns its length. */
tokui_i64 tokui_glyph_supported(tokui_i64 cp);
tokui_i64 tokui_text_missing(const char *s, tokui_i64 len);
tokui_i64 tokui_text_shape(const char *s, tokui_i64 len);
/* Round 35: glyph_supported now also covers Greek and
 * Cyrillic (incl. tonos/diaeresis/breve). Round 36
 * OpenType seam: ot_features writes the feature list
 * JSON to the out buffer; ot_feature_supported(tag);
 * text_kern(a, b) thousandths of a cell; text_ot
 * writes the shaping-plan JSON (feature/subst/
 * advance/kern_after/consumed per cluster) for a
 * comma-separated feature string (liga+kern default,
 * -tag disables). Plan only: no font file is read and
 * native monospace paint does not kern. */
tokui_i64 tokui_ot_features(void);
tokui_i64 tokui_ot_feature_supported(const char *tag,
                                     tokui_i64 len);
tokui_i64 tokui_text_kern(tokui_i64 a, tokui_i64 b);
tokui_i64 tokui_text_ot(const char *s, tokui_i64 len,
                        const char *features,
                        tokui_i64 flen);
/* Round 30 live events: drag-start/drag-over/drop/
 * drag-cancel/reorder/focus/announce (+ Round 32
 * activate/state from bridge actions), oldest first,
 * seq monotonic. Drain then tokui_event_clear().
 * announce(id, text): id names a live= node (assertive
 * honoured), 1 queued / 0 empty. focus_set records host
 * focus + queues a focus event (-1 clears). */
tokui_i64 tokui_event_count(void);
tokui_i64 tokui_event_kind_addr(tokui_i64 i);
tokui_i64 tokui_event_kind_len(tokui_i64 i);
tokui_i64 tokui_event_seq(tokui_i64 i);
tokui_i64 tokui_event_source_addr(tokui_i64 i);
tokui_i64 tokui_event_source_len(tokui_i64 i);
tokui_i64 tokui_event_target_addr(tokui_i64 i);
tokui_i64 tokui_event_target_len(tokui_i64 i);
tokui_i64 tokui_event_text_addr(tokui_i64 i);
tokui_i64 tokui_event_text_len(tokui_i64 i);
tokui_i64 tokui_event_assertive(tokui_i64 i);
tokui_i64 tokui_event_clear(void);
tokui_i64 tokui_announce(const char *id, tokui_i64 id_len,
                         const char *text,
                         tokui_i64 text_len);
tokui_i64 tokui_live_text_addr(void);
tokui_i64 tokui_live_text_len(void);
tokui_i64 tokui_live_assertive(void);
tokui_i64 tokui_focus_set(tokui_i64 i);
tokui_i64 tokui_focus_current(void);
tokui_i64 tokui_viewport_w(void);
tokui_i64 tokui_viewport_h(void);
tokui_i64 tokui_tdl_version(void);
tokui_i64 tokui_arena_used(void);

/* In-memory composite: begin(w,h), then items in paint
 * order. tokui_comp_region sets the pending x,y,w,h used by
 * the next layer/rect. Layer bytes are copied into staging
 * (the caller's buffer is reusable immediately); staging
 * overlays the framebuffer, so the next tokui_paint
 * overwrites it. Rect kind 1 = fill, 2 = ring; col is
 * 0xRRGGBB. finish validates everything before emitting:
 * on 0, tokui_comp_error_* (+ label) says why and nothing
 * was emitted; on 1 the merged .tdl is in the out buffer. */
tokui_i64 tokui_comp_begin(tokui_i64 w, tokui_i64 h);
tokui_i64 tokui_comp_region(tokui_i64 x, tokui_i64 y,
                            tokui_i64 w, tokui_i64 h);
tokui_i64 tokui_comp_layer(const char *label, tokui_i64 label_len,
                           const char *data, tokui_i64 len);
tokui_i64 tokui_comp_rect(tokui_i64 kind, tokui_i64 col,
                          tokui_i64 alpha, tokui_i64 radius,
                          tokui_i64 width);
tokui_i64 tokui_comp_finish(void);
tokui_i64 tokui_comp_out_len(void);
tokui_i64 tokui_comp_error_addr(void);
tokui_i64 tokui_comp_error_len(void);
tokui_i64 tokui_comp_error_label_addr(void);
tokui_i64 tokui_comp_error_label_len(void);
tokui_i64 tokui_comp_layers(void);
tokui_i64 tokui_comp_ops(void);
tokui_i64 tokui_comp_images(void);
tokui_i64 tokui_comp_atlas_w(void);
tokui_i64 tokui_comp_atlas_h(void);

/* Component store in the library arena (8 slots; scene cap
 * 65536, draw list cap 524288) for hosts with no room of
 * their own. After tokui_compile: n = tokui_scene_json();
 * tokui_stage_scene(n); m = tokui_draw_bin();
 * tokui_commit_staged(slot, n, m) stores both atomically --
 * a cap failure (0) leaves the last good pair. Stored scene
 * bytes are at tokui_stored_scene_addr/len; composite a
 * stored draw list with tokui_comp_layer_stored. */
tokui_i64 tokui_stage_scene(tokui_i64 n);
tokui_i64 tokui_commit_staged(tokui_i64 slot, tokui_i64 scenelen,
                              tokui_i64 tdllen);
tokui_i64 tokui_stored_scene_addr(tokui_i64 slot);
tokui_i64 tokui_stored_scene_len(tokui_i64 slot);
tokui_i64 tokui_stored_tdl_len(tokui_i64 slot);
tokui_i64 tokui_comp_layer_stored(tokui_i64 slot,
                                  const char *label,
                                  tokui_i64 label_len);

#ifdef __cplusplus
}
#endif
#endif
