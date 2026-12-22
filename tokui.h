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
 * (600 = 0.6.0); string form (not NUL-terminated) at
 * tokui_version_addr()/tokui_version_len(). */
tokui_i64 tokui_version(void);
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
