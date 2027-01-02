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
/* Reduced-motion token: 1 rests state transitions,
 * spinner/indeterminate-progress animation, caret blink
 * and retained animated images at their initial frame;
 * 0 resumes normal animation at the current clock. The
 * setting survives compiles. tokui_token also accepts
 * "reduced-motion" with a nonzero/zero boolean value. */
tokui_i64 tokui_reduced_motion(tokui_i64 on);
tokui_i64 tokui_reduced_motion_id(void);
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
/* Caret/selection indices are UTF-8 byte offsets into
 * value=, snapped to grapheme-cluster boundaries
 * (caret/sel-start down, sel-end up): a combining
 * sequence or ZWJ emoji sequence is one caret step and
 * is never split. caret_move steps whole clusters in
 * logical order (selection collapses to its start/end
 * first); caret_move_visual swaps the sign under an
 * RTL base direction for Left/Right keys. Both return
 * the new caret or -1. caret_at maps a click point
 * (painted cells) to the nearest boundary. */
tokui_i64 tokui_caret_set(const char *id, tokui_i64 id_len,
                          tokui_i64 caret, tokui_i64 sel0,
                          tokui_i64 sel1);
tokui_i64 tokui_caret(const char *id, tokui_i64 id_len);
tokui_i64 tokui_sel_start(const char *id, tokui_i64 id_len);
tokui_i64 tokui_sel_end(const char *id, tokui_i64 id_len);
tokui_i64 tokui_caret_at(const char *id, tokui_i64 id_len,
                         tokui_i64 x, tokui_i64 y);
tokui_i64 tokui_caret_move(const char *id, tokui_i64 id_len,
                           tokui_i64 delta);
tokui_i64 tokui_caret_move_visual(const char *id,
                                  tokui_i64 id_len,
                                  tokui_i64 delta);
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
/* Backspace/forward-delete remove the selection or
 * one whole grapheme cluster; return the new caret. */
tokui_i64 tokui_edit_backspace(const char *id, tokui_i64 id_len);
tokui_i64 tokui_edit_delete(const char *id, tokui_i64 id_len);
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
/* Text shaping/bidi seam: painted cells for a UTF-8
 * string summed per grapheme cluster (combining
 * sequence 1, wide/ZWJ-emoji/flag cluster 2, else 1),
 * dir 1 RTL / 0 LTR by first strong char, visual-order
 * string (addr/len, valid until next visual call; call
 * addr first, then len with the same string).
 * Grapheme queries count clusters and step byte
 * indices between cluster boundaries (next/prev clamp
 * at the ends, snap rounds down to a boundary). */
tokui_i64 tokui_text_cells(const char *s, tokui_i64 len);
tokui_i64 tokui_text_dir(const char *s, tokui_i64 len);
tokui_i64 tokui_text_visual_addr(const char *s,
                                 tokui_i64 len);
tokui_i64 tokui_text_visual_len(const char *s,
                                tokui_i64 len);
tokui_i64 tokui_text_graphemes(const char *s, tokui_i64 len);
tokui_i64 tokui_text_grapheme_next(const char *s,
                                   tokui_i64 len,
                                   tokui_i64 i);
tokui_i64 tokui_text_grapheme_prev(const char *s,
                                   tokui_i64 len,
                                   tokui_i64 i);
tokui_i64 tokui_text_grapheme_snap(const char *s,
                                   tokui_i64 len,
                                   tokui_i64 i);
/* Host glyph provider (rented host font): the host
 * rasterises glyphs from its own font by codepoint and
 * registers the bitmaps; tok-ui caches them (512
 * codepoint+scale pairs, 64 KiB of alpha, survives
 * compiles) and paints
 * them through the glyph atlas instead of placeholder
 * boxes. No shaper is built: lookup is per cluster
 * base codepoint at scale 2 (12px cell) or 3 (18px
 * cell), advance stays the monospace cell measure, and
 * the metrics are the ink box (w/h px, dx/dy offset
 * from the cell origin) packed by tokui_glyph_metrics.
 * alpha is w*h coverage bytes, row-major, copied on
 * registration. set returns 1 stored / 0 invalid / -1
 * cache full; re-registering replaces. Registration
 * does not repaint: call tokui_glyph_provider_refresh
 * after a batch (1 rebuilt, 0 no live scene) or
 * recompile. Absent an entry the placeholder paints.
 * hits/misses count clusters painted from the provider
 * / as placeholder since the last clear.
 * tokui_missing_glyph_* lists the (codepoint, scale)
 * pairs the current scene still paints as placeholders
 * (call count first; cp/scale read that list, -1 out
 * of range) for demand-driven registration.
 *
 * The provider callback runs host-side (the core never
 * calls back into host code): implement
 * tokui_glyph_provider_fn over the host font, then use
 * the register_all / fill_missing helpers below. The
 * callback returns 1 and fills *out (alpha must stay
 * valid until the helper returns; it is copied), or 0
 * for no glyph (placeholder fallback). */
tokui_i64 tokui_glyph_metrics(tokui_i64 w, tokui_i64 h,
                              tokui_i64 dx, tokui_i64 dy);
tokui_i64 tokui_glyph_provider_set(tokui_i64 cp,
                                   tokui_i64 scale,
                                   tokui_i64 metrics,
                                   const unsigned char *alpha,
                                   tokui_i64 alpha_len);
tokui_i64 tokui_glyph_provider_remove(tokui_i64 cp,
                                      tokui_i64 scale);
tokui_i64 tokui_glyph_provider_clear(void);
tokui_i64 tokui_glyph_provider_count(void);
tokui_i64 tokui_glyph_provider_has(tokui_i64 cp,
                                   tokui_i64 scale);
tokui_i64 tokui_glyph_provider_hits(void);
tokui_i64 tokui_glyph_provider_misses(void);
tokui_i64 tokui_glyph_provider_refresh(void);
tokui_i64 tokui_missing_glyph_count(void);
tokui_i64 tokui_missing_glyph_cp(tokui_i64 i);
tokui_i64 tokui_missing_glyph_scale(tokui_i64 i);
typedef struct {
    tokui_i64 w, h, dx, dy;
    const unsigned char *alpha;
} tokui_glyph_bitmap;
typedef tokui_i64 (*tokui_glyph_provider_fn)(
    void *ctx, tokui_i64 cp, tokui_i64 scale,
    tokui_glyph_bitmap *out);
/* Run the callback for each codepoint at one scale and
 * register what it supplies; returns how many stored.
 * Does not repaint (see refresh above). */
static inline tokui_i64 tokui_glyph_provider_register_all(
    tokui_glyph_provider_fn fn, void *ctx,
    const tokui_i64 *cps, tokui_i64 n, tokui_i64 scale) {
    tokui_i64 stored = 0;
    for (tokui_i64 i = 0; i < n; i++) {
        tokui_glyph_bitmap b;
        if (fn(ctx, cps[i], scale, &b) == 1 &&
            tokui_glyph_provider_set(
                cps[i], scale,
                tokui_glyph_metrics(b.w, b.h, b.dx, b.dy),
                b.alpha, b.w * b.h) == 1)
            stored++;
    }
    return stored;
}
/* Demand-driven flow: ask the current scene what is
 * missing, run the callback for exactly those pairs,
 * register, refresh. Returns how many stored. */
static inline tokui_i64 tokui_glyph_provider_fill_missing(
    tokui_glyph_provider_fn fn, void *ctx) {
    tokui_i64 n = tokui_missing_glyph_count();
    tokui_i64 stored = 0;
    for (tokui_i64 i = 0; i < n; i++) {
        tokui_i64 cp = tokui_missing_glyph_cp(i);
        tokui_i64 scale = tokui_missing_glyph_scale(i);
        tokui_glyph_bitmap b;
        if (cp > 0 && fn(ctx, cp, scale, &b) == 1 &&
            tokui_glyph_provider_set(
                cp, scale,
                tokui_glyph_metrics(b.w, b.h, b.dx, b.dy),
                b.alpha, b.w * b.h) == 1)
            stored++;
    }
    if (stored > 0) tokui_glyph_provider_refresh();
    return stored;
}
/* Glyphs + shaping seam: glyph_supported(cp) 1 = the
 * bundled fonts paint it natively, 0 = placeholder
 * unless a provider glyph is registered; text_missing
 * counts clusters with neither; text_shape writes the
 * cluster JSON (cells/dir/glyph native|host|
 * placeholder/joining/ligature) to the out buffer,
 * returns its length. */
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
/* Live interaction wiring: feed pointer events and the
 * hover/pressed/focused paint state follows automatically
 * (per-field focus ring in the scene, no recompile).
 * Pointer calls return 1 when the scene changed (repaint).
 * tokui_focus_set paints the ring too; set_id/advance are
 * the by-id and Tab-direction forms. Overlay stack:
 * dialog/menu/contextmenu/tooltip/select/popover (top-
 * layer portal paint/hit, escaping scroll clipping);
 * tokui_escape
 * closes the top one only (1 closed, id at
 * tokui_last_escape_*; 0 nothing open). Accelerators:
 * chord -> action, normalised ("Shift+Ctrl+S" ==
 * "ctrl+shift+s"); register 1 bound, 0 same action
 * already, -1 conflict (unchanged), -2 invalid, -3 full
 * (64). tokui_key routes one chord: 2 overlay closed,
 * 1 accelerator (tokui_accel_action_*), 3 focus moved
 * (Tab/Shift+Tab, trapped inside a modal dialog),
 * 4 select popup key, 0 unhandled, -1 invalid.
 * Popover/select/modal queries below: state -1 unknown,
 * 0 closed, 1 open; popover side 0 top, 1 bottom,
 * 2 left, 3 right. */
tokui_i64 tokui_pointer_move(tokui_i64 x, tokui_i64 y);
tokui_i64 tokui_pointer_down(tokui_i64 x, tokui_i64 y);
tokui_i64 tokui_pointer_up(tokui_i64 x, tokui_i64 y);
tokui_i64 tokui_pointer_leave(void);
tokui_i64 tokui_hover_id_addr(void);
tokui_i64 tokui_hover_id_len(void);
tokui_i64 tokui_pressed_id_addr(void);
tokui_i64 tokui_pressed_id_len(void);
tokui_i64 tokui_focused_id_addr(void);
tokui_i64 tokui_focused_id_len(void);
tokui_i64 tokui_focus_set_id(const char *id, tokui_i64 len);
tokui_i64 tokui_focus_advance(tokui_i64 dir);
tokui_i64 tokui_overlay_open(const char *id, tokui_i64 len);
tokui_i64 tokui_overlay_close(const char *id, tokui_i64 len);
tokui_i64 tokui_overlay_is_open(const char *id, tokui_i64 len);
tokui_i64 tokui_overlay_count(void);
tokui_i64 tokui_overlay_top_addr(void);
tokui_i64 tokui_overlay_top_len(void);
tokui_i64 tokui_escape(void);
tokui_i64 tokui_last_escape_addr(void);
tokui_i64 tokui_last_escape_len(void);
tokui_i64 tokui_popover_open(const char *id, tokui_i64 len);
tokui_i64 tokui_popover_side(const char *id, tokui_i64 len);
tokui_i64 tokui_popover_toggle(const char *id, tokui_i64 len);
/* Widget promotions: accordion ids name a section
 * (open -1 unknown, 0 closed, 1 open); stepper value
 * (0 unknown -- tokui_stepper_can distinguishes),
 * can -1 unknown, 0 cannot, 1 can; richtext plain
 * text and selection copy. */
/* Native tab selection: sibling tabs deselect and the
 * for= page swaps (pointer down on a tab does the same).
 * tokui_set_text replaces a node's text in place
 * (status/toast lines) and relayouts. 1 ok, 0 unknown. */
tokui_i64 tokui_tab_select(const char *id, tokui_i64 len);
tokui_i64 tokui_set_text(const char *id, tokui_i64 len,
                         const char *text, tokui_i64 text_len);
tokui_i64 tokui_accordion_open(const char *id, tokui_i64 len);
tokui_i64 tokui_accordion_toggle(const char *id, tokui_i64 len);
tokui_i64 tokui_accordion_set(const char *id, tokui_i64 len,
                              tokui_i64 open);
tokui_i64 tokui_stepper_value(const char *id, tokui_i64 len);
tokui_i64 tokui_stepper_can(const char *id, tokui_i64 len,
                            tokui_i64 dir);
tokui_i64 tokui_stepper_set(const char *id, tokui_i64 len,
                            tokui_i64 value);
tokui_i64 tokui_stepper_step(const char *id, tokui_i64 len,
                             tokui_i64 dir);
tokui_i64 tokui_stepper_input(const char *id, tokui_i64 len,
                              const char *text,
                              tokui_i64 text_len);
tokui_i64 tokui_richtext_text_addr(const char *id,
                                   tokui_i64 len);
tokui_i64 tokui_richtext_text_len(const char *id,
                                  tokui_i64 len);
tokui_i64 tokui_richtext_copy(const char *id, tokui_i64 len);
tokui_i64 tokui_select_open(const char *id, tokui_i64 len);
tokui_i64 tokui_select_index(const char *id, tokui_i64 len);
tokui_i64 tokui_select_value_addr(const char *id,
                                  tokui_i64 len);
tokui_i64 tokui_select_value_len(const char *id,
                                 tokui_i64 len);
tokui_i64 tokui_select_pick(const char *id, tokui_i64 len,
                            tokui_i64 idx);
tokui_i64 tokui_select_pick_value(const char *id,
                                  tokui_i64 len,
                                  const char *value,
                                  tokui_i64 value_len);
tokui_i64 tokui_modal_id_addr(void);
tokui_i64 tokui_modal_id_len(void);
tokui_i64 tokui_accel_register(const char *chord,
                               tokui_i64 chord_len,
                               const char *action,
                               tokui_i64 action_len);
tokui_i64 tokui_accel_unregister(const char *chord,
                                 tokui_i64 len);
tokui_i64 tokui_accel_dispatch(const char *chord,
                               tokui_i64 len);
tokui_i64 tokui_accel_action_addr(void);
tokui_i64 tokui_accel_action_len(void);
tokui_i64 tokui_accel_count(void);
tokui_i64 tokui_accel_clear(void);
tokui_i64 tokui_accel_chord_addr(tokui_i64 i);
tokui_i64 tokui_accel_chord_len(tokui_i64 i);
tokui_i64 tokui_accel_action_at_addr(tokui_i64 i);
tokui_i64 tokui_accel_action_at_len(tokui_i64 i);
tokui_i64 tokui_key(const char *chord, tokui_i64 len);
tokui_i64 tokui_viewport_w(void);
tokui_i64 tokui_viewport_h(void);
tokui_i64 tokui_tdl_version(void);
tokui_i64 tokui_arena_used(void);

/* Host contract v2 seam (core/runtime side; the
 * platform side is hosts/tokui_host.h, same codes):
 * the app requests fullscreen / a native file dialog
 * and queries outputs and window placement; the host
 * reports capabilities, confirmed fullscreen state,
 * the output list, placement and dialog results.
 * Status codes: 0 ok, -1 unsupported (no capability
 * reported -- the default), -2 invalid, -3 busy,
 * -4 not ready, -5 failed, -6 cancelled (dialog).
 * Capability bits: 1 fullscreen, 2 outputs, 4 dialog
 * open, 8 dialog save, 16 placement. Scale is in
 * thousandths (1250 = 1.25). Geometry is logical
 * points. Fullscreen state: 0 windowed, 1 fullscreen,
 * 2 pending enter, 3 pending exit; a request returns
 * a request id > 0, 0 already satisfied/heading there,
 * or a negative status. Output field codes:
 * 0 id 1 x 2 y 3 w 4 h 5 scale_milli 6 primary
 * 7 current 8 work_x 9 work_y 10 work_w 11 work_h
 * (-1000000000 for a bad index/field). Placement field
 * codes: 0 x 1 y 2 w 3 h 4 has_position 5 output
 * 6 scale_milli 7 fullscreen (same sentinel before any
 * report; x/y meaningful only with has_position).
 * Dialog kind 0 open / 1 save, multiple is open-only,
 * filters "Label|*.png;*.jpg|Text|*.txt" (empty = all
 * files). One dialog at a time; a completed result
 * stays readable until tokui_file_dialog_clear, and
 * requesting before that is busy. The host adds result
 * paths then seals with tokui_file_dialog_result;
 * sealing OK with no paths seals failed instead. */
tokui_i64 tokui_host_caps_set(tokui_i64 bits);
tokui_i64 tokui_host_caps(void);
tokui_i64 tokui_fullscreen_request(tokui_i64 on,
                                   tokui_i64 output);
tokui_i64 tokui_fullscreen_state(void);
tokui_i64 tokui_fullscreen_output(void);
tokui_i64 tokui_fullscreen_pending(void);
tokui_i64 tokui_fullscreen_pending_output(void);
tokui_i64 tokui_fullscreen_report(tokui_i64 state,
                                  tokui_i64 output);
tokui_i64 tokui_outputs_reset(void);
tokui_i64 tokui_output_add(tokui_i64 id, tokui_i64 x,
                           tokui_i64 y, tokui_i64 w,
                           tokui_i64 h,
                           tokui_i64 scale_milli);
tokui_i64 tokui_output_flags(tokui_i64 id,
                             tokui_i64 primary,
                             tokui_i64 current);
tokui_i64 tokui_output_work(tokui_i64 id, tokui_i64 x,
                            tokui_i64 y, tokui_i64 w,
                            tokui_i64 h);
tokui_i64 tokui_output_name_set(tokui_i64 id,
                                const char *name,
                                tokui_i64 len);
tokui_i64 tokui_output_count(void);
tokui_i64 tokui_output_field(tokui_i64 i,
                             tokui_i64 field);
tokui_i64 tokui_output_name_addr(tokui_i64 i);
tokui_i64 tokui_output_name_len(tokui_i64 i);
tokui_i64 tokui_output_at(tokui_i64 x, tokui_i64 y);
tokui_i64 tokui_output_pick(tokui_i64 x, tokui_i64 y,
                            tokui_i64 w, tokui_i64 h);
tokui_i64 tokui_placement_report(tokui_i64 x, tokui_i64 y,
                                 tokui_i64 w, tokui_i64 h,
                                 tokui_i64 output,
                                 tokui_i64 scale_milli);
tokui_i64 tokui_placement_flags(tokui_i64 has_position,
                                tokui_i64 fullscreen);
tokui_i64 tokui_placement_field(tokui_i64 field);
tokui_i64 tokui_window_output(void);
/* Dialog request strings stage first (field 0 title,
 * 1 initial dir, 2 initial name, 3 filters) because a
 * slice costs two argument registers in the Tok core;
 * tokui_file_dialog_request_full below is the one-call
 * form. Pending-request getters are for the host. */
tokui_i64 tokui_file_dialog_stage(tokui_i64 field,
                                  const char *value,
                                  tokui_i64 len);
tokui_i64 tokui_file_dialog_request(tokui_i64 kind,
                                    tokui_i64 multiple);
tokui_i64 tokui_file_dialog_pending(void);
tokui_i64 tokui_file_dialog_kind(void);
tokui_i64 tokui_file_dialog_multiple(void);
tokui_i64 tokui_file_dialog_title_addr(void);
tokui_i64 tokui_file_dialog_title_len(void);
tokui_i64 tokui_file_dialog_dir_addr(void);
tokui_i64 tokui_file_dialog_dir_len(void);
tokui_i64 tokui_file_dialog_name_addr(void);
tokui_i64 tokui_file_dialog_name_len(void);
tokui_i64 tokui_file_dialog_filters_addr(void);
tokui_i64 tokui_file_dialog_filters_len(void);
tokui_i64 tokui_file_dialog_path_add(const char *path,
                                     tokui_i64 len);
tokui_i64 tokui_file_dialog_result(tokui_i64 id,
                                   tokui_i64 code);
tokui_i64 tokui_file_dialog_result_code(void);
tokui_i64 tokui_file_dialog_result_count(void);
tokui_i64 tokui_file_dialog_result_path_addr(tokui_i64 i);
tokui_i64 tokui_file_dialog_result_path_len(tokui_i64 i);
tokui_i64 tokui_file_dialog_clear(void);
tokui_i64 tokui_host_seam_reset(void);
/* One-call dialog request: stages the strings and
 * requests. An unconsumed previous result is busy, not
 * silently overwritten -- clear it explicitly first.
 * NULL string = empty.
 * Returns the request id or a negative status; a
 * staging failure leaves nothing pending. */
static inline tokui_i64 tokui_file_dialog_request_full(
    tokui_i64 kind, tokui_i64 multiple,
    const char *title, tokui_i64 title_len,
    const char *dir, tokui_i64 dir_len,
    const char *name, tokui_i64 name_len,
    const char *filters, tokui_i64 filters_len) {
    tokui_i64 rc;
    if (!title) { title = ""; title_len = 0; }
    if (!dir) { dir = ""; dir_len = 0; }
    if (!name) { name = ""; name_len = 0; }
    if (!filters) { filters = ""; filters_len = 0; }
    rc = tokui_file_dialog_stage(0, title, title_len);
    if (rc == 0)
        rc = tokui_file_dialog_stage(1, dir, dir_len);
    if (rc == 0)
        rc = tokui_file_dialog_stage(2, name, name_len);
    if (rc == 0)
        rc = tokui_file_dialog_stage(3, filters,
                                     filters_len);
    if (rc != 0) {
        if (tokui_file_dialog_result_code() == -4)
            tokui_file_dialog_clear();
        return rc;
    }
    return tokui_file_dialog_request(kind, multiple);
}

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
