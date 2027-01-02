//! ● tok-ui — safe Rust wrapper over the tokui C ABI.
//!
//! The library itself is written in Tok (`tokui.tok`); this
//! crate builds its `--lib` object with tokc at build time
//! (see `build.rs`: needs a tok-lang checkout via `TOK_LANG`
//! or as a sibling) and wraps it with no `unsafe` in the
//! public API.
//!
//! Model (inherited from the C ABI): one current component /
//! draw list at a time, single-threaded. [`Tokui`] holds a
//! process-wide lock for its whole lifetime, so a second
//! live instance fails with [`Error::Busy`] instead of
//! corrupting shared state. Errors are values, never aborts.
//! Outputs are copied out of the shared 8 MiB buffer.
//!
//! ```
//! let mut ui = tokui::Tokui::new().unwrap();
//! ui.compile("window \"hi\" { label \"hello\" }", "hi.tui", 320, 200).unwrap();
//! assert!(ui.nodes() > 0);
//! ui.paint();
//! assert!(ui.ppm().starts_with(b"P6"));
//! ```

use std::fmt;
use std::sync::{Mutex, MutexGuard};

mod ffi {
    #![allow(non_camel_case_types)]
    pub type I64 = i64;
    extern "C" {
        // tokui_init: C ABI — initialises.
        pub fn tokui_init() -> I64;
        // tokui_version: C ABI — returns the version of.
        pub fn tokui_version() -> I64;
        // tokui_version_addr: C ABI — returns the version of the address.
        pub fn tokui_version_addr() -> I64;
        // tokui_version_len: C ABI — returns the version of the length.
        pub fn tokui_version_len() -> I64;
        // tokui_compile: C ABI — compiles.
        pub fn tokui_compile(
            src: *const u8, src_len: I64,
            label: *const u8, label_len: I64,
            w: I64, h: I64,
        ) -> I64;
        // tokui_scene_json: C ABI — writes the scene JSON into the shared
        // output buffer.
        pub fn tokui_scene_json() -> I64;
        // tokui_draw_json: C ABI — returns the draw list as JSON.
        pub fn tokui_draw_json() -> I64;
        // tokui_draw_bin: C ABI — returns the draw list in binary form.
        pub fn tokui_draw_bin() -> I64;
        // tokui_html: C ABI — writes the HTML into the shared output buffer.
        pub fn tokui_html() -> I64;
        // tokui_canvas: C ABI — writes the canvas page into the shared output
        // buffer.
        pub fn tokui_canvas() -> I64;
        // tokui_a11y_json: C ABI — writes the accessibility JSON into the
        // shared output buffer.
        pub fn tokui_a11y_json() -> I64;
        // tokui_a11y_bridge_json: C ABI — writes the accessibility accessibility bridge JSON into the shared output buffer.
        pub fn tokui_a11y_bridge_json(
            platform: *const u8, len: I64) -> I64;
        // tokui_a11y_platform_role_addr: C ABI — returns the accessibility platform accessibility role address.
        pub fn tokui_a11y_platform_role_addr(
            role: *const u8, role_len: I64,
            platform: *const u8, platform_len: I64) -> I64;
        // tokui_a11y_platform_role_len: C ABI — returns the accessibility platform accessibility role length.
        pub fn tokui_a11y_platform_role_len(
            role: *const u8, role_len: I64,
            platform: *const u8, platform_len: I64) -> I64;
        // tokui_a11y_action: C ABI — performs an accessibility action on an element id.
        // UI: element, addressed by element id.
        pub fn tokui_a11y_action(
            id: *const u8, id_len: I64,
            action: *const u8, action_len: I64) -> I64;
        // tokui_a11y_set_value: C ABI — sets the value of an element id from accessibility.
        // UI: element, addressed by element id.
        pub fn tokui_a11y_set_value(
            id: *const u8, id_len: I64,
            text: *const u8, text_len: I64) -> I64;
        // tokui_parse_tdl: C ABI — parses the draw list.
        pub fn tokui_parse_tdl(data: *const u8, len: I64) -> I64;
        // tokui_set_time: C ABI — sets the clock time.
        pub fn tokui_set_time(ms: I64) -> I64;
        // tokui_time: C ABI — returns the current animation clock time in
        // milliseconds.
        pub fn tokui_time() -> I64;
        // tokui_reduced_motion: C ABI — returns the reduced motion.
        pub fn tokui_reduced_motion(on: I64) -> I64;
        // tokui_reduced_motion_id: C ABI — returns the reduced motion id.
        pub fn tokui_reduced_motion_id() -> I64;
        // tokui_paint: C ABI — paints.
        pub fn tokui_paint() -> I64;
        // tokui_dirty_reset: C ABI — resets the dirty region.
        pub fn tokui_dirty_reset() -> I64;
        // tokui_dirty_add: C ABI — adds the dirty region.
        pub fn tokui_dirty_add(x: I64, y: I64, w: I64, h: I64) -> I64;
        // tokui_dirty_count: C ABI — returns the dirty region count.
        pub fn tokui_dirty_count() -> I64;
        // tokui_paint_dirty: C ABI — repaints only the dirty regions into the
        // frame buffer.
        pub fn tokui_paint_dirty() -> I64;
        // tokui_paint_region: C ABI — repaints one region into the frame
        // buffer.
        pub fn tokui_paint_region(x: I64, y: I64, w: I64, h: I64) -> I64;
        // tokui_ppm: C ABI — writes the PPM image into the shared output
        // buffer.
        pub fn tokui_ppm() -> I64;
        // tokui_rgba_rows: C ABI — returns the RGBA colour row count.
        pub fn tokui_rgba_rows(y0: I64, rows: I64) -> I64;
        // tokui_hit_test: C ABI — hit-tests a point against the current
        // component.
        pub fn tokui_hit_test(x: I64, y: I64) -> I64;
        // tokui_hit_id_addr: C ABI — returns the hit test id address.
        pub fn tokui_hit_id_addr() -> I64;
        // tokui_hit_id_len: C ABI — returns the hit test id length.
        pub fn tokui_hit_id_len() -> I64;
        // tokui_hit_kind_addr: C ABI — returns the hit test kind address.
        pub fn tokui_hit_kind_addr() -> I64;
        // tokui_hit_kind_len: C ABI — returns the hit test kind length.
        pub fn tokui_hit_kind_len() -> I64;
        // tokui_hit_node: C ABI — returns the node index under the last hit
        // test.
        pub fn tokui_hit_node() -> I64;
        // tokui_hit_control: C ABI — returns the window control under the last
        // hit test.
        pub fn tokui_hit_control() -> I64;
        // tokui_hit_x: C ABI — returns the x of the element under the last hit
        // test.
        pub fn tokui_hit_x() -> I64;
        // tokui_hit_y: C ABI — returns the y of the element under the last hit
        // test.
        pub fn tokui_hit_y() -> I64;
        // tokui_hit_w: C ABI — returns the width of the element under the last
        // hit test.
        pub fn tokui_hit_w() -> I64;
        // tokui_hit_h: C ABI — returns the height of the element under the
        // last hit test.
        pub fn tokui_hit_h() -> I64;
        // tokui_hit_depth: C ABI — returns the tree depth of the element under
        // the last hit test.
        pub fn tokui_hit_depth() -> I64;
        // tokui_focus_count: C ABI — returns how many elements can take
        // keyboard focus.
        pub fn tokui_focus_count() -> I64;
        // tokui_focus_node: C ABI — returns the node index of a focusable
        // element.
        pub fn tokui_focus_node(i: I64) -> I64;
        // tokui_focus_id_addr: C ABI — focuses the id address.
        pub fn tokui_focus_id_addr(i: I64) -> I64;
        // tokui_focus_id_len: C ABI — focuses the id length.
        pub fn tokui_focus_id_len(i: I64) -> I64;
        // tokui_scroll_max: C ABI — returns the maximum scroll offset for an
        // element id.
        // UI: element, addressed by element id.
        pub fn tokui_scroll_max(id: *const u8, id_len: I64) -> I64;
        // tokui_scroll_y: C ABI — returns the scroll offset for an element id.
        // UI: element, addressed by element id.
        pub fn tokui_scroll_y(id: *const u8, id_len: I64) -> I64;
        // tokui_scroll_content: C ABI — returns the scrollable content height
        // for an element id.
        // UI: element, addressed by element id.
        pub fn tokui_scroll_content(id: *const u8, id_len: I64) -> I64;
        // tokui_scroll_to: C ABI — scrolls an element id to an offset.
        // UI: element, addressed by element id.
        pub fn tokui_scroll_to(id: *const u8, id_len: I64, y: I64) -> I64;
        // tokui_scroll_by: C ABI — scrolls an element id by a delta.
        // UI: element, addressed by element id.
        pub fn tokui_scroll_by(id: *const u8, id_len: I64, delta: I64) -> I64;
        // tokui_scroll_wheel: C ABI — scrolls an element id by mouse-wheel
        // notches.
        // UI: element, addressed by element id.
        pub fn tokui_scroll_wheel(id: *const u8, id_len: I64, notches: I64) -> I64;
        // tokui_scroll_page: C ABI — scrolls an element id by one page.
        // UI: element, addressed by element id.
        pub fn tokui_scroll_page(id: *const u8, id_len: I64, dir: I64) -> I64;
        // tokui_scroll_drag: C ABI — scrolls an element id by a drag delta.
        // UI: element, addressed by element id.
        pub fn tokui_scroll_drag(id: *const u8, id_len: I64, dy: I64) -> I64;
        // tokui_scroll_thumb_y: C ABI — returns the scroll thumb y for an
        // element id.
        // UI: element, addressed by element id.
        pub fn tokui_scroll_thumb_y(id: *const u8, id_len: I64) -> I64;
        // tokui_scroll_thumb_h: C ABI — returns the scroll thumb height for an
        // element id.
        // UI: element, addressed by element id.
        pub fn tokui_scroll_thumb_h(id: *const u8, id_len: I64) -> I64;
        // tokui_scroll_to_thumb: C ABI — scrolls an element id so its thumb
        // reaches a y position.
        // UI: element, addressed by element id.
        pub fn tokui_scroll_to_thumb(id: *const u8, id_len: I64, py: I64) -> I64;
        // tokui_caret_set: C ABI — sets the text caret.
        // UI: element, addressed by element id.
        pub fn tokui_caret_set(id: *const u8, id_len: I64, caret: I64, sel0: I64, sel1: I64) -> I64;
        // tokui_caret: C ABI — returns the text caret for an element id.
        // UI: element, addressed by element id.
        pub fn tokui_caret(id: *const u8, id_len: I64) -> I64;
        // tokui_sel_start: C ABI — starts the selection.
        // UI: element, addressed by element id.
        pub fn tokui_sel_start(id: *const u8, id_len: I64) -> I64;
        // tokui_sel_end: C ABI — ends the selection.
        // UI: element, addressed by element id.
        pub fn tokui_sel_end(id: *const u8, id_len: I64) -> I64;
        // tokui_caret_at: C ABI — returns the text caret at the given
        // position.
        // UI: element, addressed by element id.
        pub fn tokui_caret_at(id: *const u8, id_len: I64, x: I64, y: I64) -> I64;
        // tokui_caret_move: C ABI — moves the text caret.
        // UI: element, addressed by element id.
        pub fn tokui_caret_move(id: *const u8, id_len: I64, delta: I64) -> I64;
        // tokui_caret_move_visual: C ABI — returns the text caret move visual-
        // order text for an element id.
        // UI: element, addressed by element id.
        pub fn tokui_caret_move_visual(id: *const u8, id_len: I64, delta: I64) -> I64;
        // tokui_contextmenu_show: C ABI — shows the context menu.
        // UI: element, addressed by element id.
        pub fn tokui_contextmenu_show(id: *const u8, id_len: I64, x: I64, y: I64) -> I64;
        // tokui_contextmenu_hide: C ABI — hides the context menu.
        // UI: element, addressed by element id.
        pub fn tokui_contextmenu_hide(id: *const u8, id_len: I64) -> I64;
        // tokui_contextmenu_open: C ABI — reports whether the context menu is
        // open (1 yes, 0 no, -1 unknown id).
        // UI: element, addressed by element id.
        pub fn tokui_contextmenu_open(id: *const u8, id_len: I64) -> I64;
        // tokui_hover_begin: C ABI — hovers the begin.
        // UI: element, addressed by element id.
        pub fn tokui_hover_begin(id: *const u8, id_len: I64) -> I64;
        // tokui_hover_end: C ABI — hovers the end.
        // UI: element, addressed by element id.
        pub fn tokui_hover_end(id: *const u8, id_len: I64) -> I64;
        // tokui_tooltip_visible: C ABI — reports whether the tooltip is
        // visible (1 yes, 0 no, -1 unknown id).
        // UI: element, addressed by element id.
        pub fn tokui_tooltip_visible(id: *const u8, id_len: I64) -> I64;
        // tokui_tree_toggle: C ABI — toggles the tree.
        // UI: element, addressed by element id.
        pub fn tokui_tree_toggle(id: *const u8, id_len: I64) -> I64;
        // tokui_tree_set: C ABI — sets the tree.
        // UI: element, addressed by element id.
        pub fn tokui_tree_set(id: *const u8, id_len: I64, open: I64) -> I64;
        // tokui_split_ratio: C ABI — splits the ratio.
        // UI: element, addressed by element id.
        pub fn tokui_split_ratio(id: *const u8, id_len: I64) -> I64;
        // tokui_split_set: C ABI — splits the setting.
        // UI: element, addressed by element id.
        pub fn tokui_split_set(id: *const u8, id_len: I64, ratio: I64) -> I64;
        // tokui_split_dir: C ABI — splits the direction.
        // UI: element, addressed by element id.
        pub fn tokui_split_dir(id: *const u8, id_len: I64) -> I64;
        // tokui_split_handle: C ABI — splits the handle.
        // UI: element, addressed by element id.
        pub fn tokui_split_handle(id: *const u8, id_len: I64) -> I64;
        // tokui_table_sort: C ABI — sorts the table.
        // UI: element, addressed by element id.
        pub fn tokui_table_sort(id: *const u8, id_len: I64, col: I64, desc: I64) -> I64;

        // tokui_scroll_fling: C ABI — starts a scroll fling for an element id.
        // UI: element, addressed by element id.
        pub fn tokui_scroll_fling(id: *const u8, id_len: I64, vel: I64) -> I64;
        // tokui_scroll_velocity: C ABI — returns the fling velocity for an
        // element id.
        // UI: element, addressed by element id.
        pub fn tokui_scroll_velocity(id: *const u8, id_len: I64) -> I64;
        // tokui_scroll_flinging: C ABI — reports whether the scroll is
        // flinging (1 yes, 0 no, -1 unknown id).
        // UI: element, addressed by element id.
        pub fn tokui_scroll_flinging(id: *const u8, id_len: I64) -> I64;
        // tokui_scroll_stop: C ABI — stops scroll flinging for an element id.
        // UI: element, addressed by element id.
        pub fn tokui_scroll_stop(id: *const u8, id_len: I64) -> I64;
        // tokui_scroll_tick: C ABI — advances scroll fling physics for an
        // element id.
        // UI: element, addressed by element id.
        pub fn tokui_scroll_tick(id: *const u8, id_len: I64, dt: I64) -> I64;
        // tokui_scroll_overscroll: C ABI — reports whether the scroll is
        // overscroll (1 yes, 0 no, -1 unknown id).
        // UI: element, addressed by element id.
        pub fn tokui_scroll_overscroll(id: *const u8, id_len: I64) -> I64;
        // tokui_scroll_release: C ABI — releases a scroll drag for an element
        // id.
        // UI: element, addressed by element id.
        pub fn tokui_scroll_release(id: *const u8, id_len: I64) -> I64;
        // tokui_clipboard_set: C ABI — sets the clipboard.
        pub fn tokui_clipboard_set(text: *const u8, len: I64) -> I64;
        // tokui_clipboard_addr: C ABI — returns the clipboard address.
        pub fn tokui_clipboard_addr() -> I64;
        // tokui_clipboard_len: C ABI — returns the clipboard length.
        pub fn tokui_clipboard_len() -> I64;
        // tokui_clipboard_clear: C ABI — clears the clipboard.
        pub fn tokui_clipboard_clear() -> I64;
        // tokui_value_addr: C ABI — returns the value address for an element
        // id.
        // UI: element, addressed by element id.
        pub fn tokui_value_addr(id: *const u8, id_len: I64) -> I64;
        // tokui_value_len: C ABI — returns the value length for an element id.
        // UI: element, addressed by element id.
        pub fn tokui_value_len(id: *const u8, id_len: I64) -> I64;
        // tokui_edit_copy: C ABI — copies the text edit.
        // UI: element, addressed by element id.
        pub fn tokui_edit_copy(id: *const u8, id_len: I64) -> I64;
        // tokui_edit_cut: C ABI — cuts the text edit.
        // UI: element, addressed by element id.
        pub fn tokui_edit_cut(id: *const u8, id_len: I64) -> I64;
        // tokui_edit_paste: C ABI — pastes the text edit.
        // UI: element, addressed by element id.
        pub fn tokui_edit_paste(id: *const u8, id_len: I64) -> I64;
        // tokui_edit_insert: C ABI — inserts the text edit.
        // UI: element, addressed by element id.
        pub fn tokui_edit_insert(id: *const u8, id_len: I64, text: *const u8, len: I64) -> I64;
        // tokui_edit_backspace: C ABI — deletes a character before the caret
        // in the text edit.
        // UI: element, addressed by element id.
        pub fn tokui_edit_backspace(id: *const u8, id_len: I64) -> I64;
        // tokui_edit_delete: C ABI — deletes the text edit.
        // UI: element, addressed by element id.
        pub fn tokui_edit_delete(id: *const u8, id_len: I64) -> I64;
        // tokui_ime_begin: C ABI — begins the IME composition.
        // UI: element, addressed by element id.
        pub fn tokui_ime_begin(id: *const u8, id_len: I64) -> I64;
        // tokui_ime_update: C ABI — updates the IME composition.
        // UI: element, addressed by element id.
        pub fn tokui_ime_update(id: *const u8, id_len: I64, text: *const u8, len: I64) -> I64;
        // tokui_ime_commit: C ABI — commits the IME composition.
        // UI: element, addressed by element id.
        pub fn tokui_ime_commit(id: *const u8, id_len: I64, text: *const u8, len: I64) -> I64;
        // tokui_ime_cancel: C ABI — cancels the IME composition.
        // UI: element, addressed by element id.
        pub fn tokui_ime_cancel(id: *const u8, id_len: I64) -> I64;
        // tokui_ime_active: C ABI — reports whether the IME composition is
        // active (1 yes, 0 no, -1 unknown id).
        // UI: element, addressed by element id.
        pub fn tokui_ime_active(id: *const u8, id_len: I64) -> I64;
        // tokui_ime_addr: C ABI — returns the IME composition address.
        pub fn tokui_ime_addr() -> I64;
        // tokui_ime_len: C ABI — returns the IME composition length.
        pub fn tokui_ime_len() -> I64;
        // tokui_drag_begin: C ABI — scrolls by dragging the begin.
        // UI: element, addressed by element id.
        pub fn tokui_drag_begin(id: *const u8, id_len: I64, x: I64, y: I64) -> I64;
        // tokui_drag_begin_at: C ABI — returns the drag begin at the given
        // position.
        pub fn tokui_drag_begin_at(x: I64, y: I64) -> I64;
        // tokui_drag_move: C ABI — scrolls by dragging the move.
        pub fn tokui_drag_move(x: I64, y: I64) -> I64;
        // tokui_drag_drop: C ABI — scrolls by dragging the drop.
        pub fn tokui_drag_drop() -> I64;
        // tokui_drag_cancel: C ABI — scrolls by dragging the cancel.
        pub fn tokui_drag_cancel() -> I64;
        // tokui_drag_apply_reorder: C ABI — scrolls by dragging the apply
        // reorder.
        pub fn tokui_drag_apply_reorder() -> I64;
        // tokui_drag_active: C ABI — reports whether the drag is active (1
        // yes, 0 no, -1 unknown id).
        pub fn tokui_drag_active() -> I64;
        // tokui_drag_source_id_addr: C ABI — scrolls by dragging the source id
        // address.
        pub fn tokui_drag_source_id_addr() -> I64;
        // tokui_drag_source_id_len: C ABI — scrolls by dragging the source id
        // length.
        pub fn tokui_drag_source_id_len() -> I64;
        // tokui_drag_target_id_addr: C ABI — scrolls by dragging the target id
        // address.
        pub fn tokui_drag_target_id_addr() -> I64;
        // tokui_drag_target_id_len: C ABI — scrolls by dragging the target id
        // length.
        pub fn tokui_drag_target_id_len() -> I64;
        // tokui_drag_type_addr: C ABI — scrolls by dragging the type address.
        pub fn tokui_drag_type_addr() -> I64;
        // tokui_drag_type_len: C ABI — scrolls by dragging the type length.
        pub fn tokui_drag_type_len() -> I64;
        // tokui_drag_data_addr: C ABI — scrolls by dragging the data address.
        pub fn tokui_drag_data_addr() -> I64;
        // tokui_drag_data_len: C ABI — scrolls by dragging the data length.
        pub fn tokui_drag_data_len() -> I64;
        // tokui_drag_insert_index: C ABI — returns the drag insertion index.
        pub fn tokui_drag_insert_index() -> I64;
        // tokui_drop_source_id_addr: C ABI — completes the source id address.
        pub fn tokui_drop_source_id_addr() -> I64;
        // tokui_drop_source_id_len: C ABI — completes the source id length.
        pub fn tokui_drop_source_id_len() -> I64;
        // tokui_drop_target_id_addr: C ABI — completes the target id address.
        pub fn tokui_drop_target_id_addr() -> I64;
        // tokui_drop_target_id_len: C ABI — completes the target id length.
        pub fn tokui_drop_target_id_len() -> I64;
        // tokui_drop_type_addr: C ABI — completes the type address.
        pub fn tokui_drop_type_addr() -> I64;
        // tokui_drop_type_len: C ABI — completes the type length.
        pub fn tokui_drop_type_len() -> I64;
        // tokui_drop_data_addr: C ABI — completes the data address.
        pub fn tokui_drop_data_addr() -> I64;
        // tokui_drop_data_len: C ABI — completes the data length.
        pub fn tokui_drop_data_len() -> I64;
        // tokui_focus_kind_addr: C ABI — focuses the kind address.
        pub fn tokui_focus_kind_addr(i: I64) -> I64;
        // tokui_focus_kind_len: C ABI — focuses the kind length.
        pub fn tokui_focus_kind_len(i: I64) -> I64;
        // tokui_focus_next: C ABI — returns the next focusable index.
        pub fn tokui_focus_next(cur: I64) -> I64;
        // tokui_focus_prev: C ABI — returns the previous focusable index.
        pub fn tokui_focus_prev(cur: I64) -> I64;
        // tokui_focus_index_of_id: C ABI — focuses the index of id.
        // UI: element, addressed by element id.
        pub fn tokui_focus_index_of_id(
            id: *const u8, id_len: I64,
        ) -> I64;
        // tokui_out_addr: C ABI — appends the address to the output buffer.
        pub fn tokui_out_addr() -> I64;
        // tokui_error_addr: C ABI — returns the error message address.
        pub fn tokui_error_addr() -> I64;
        // tokui_error_len: C ABI — returns the error message length.
        pub fn tokui_error_len() -> I64;
        // tokui_error_line: C ABI — returns the error message protocol line.
        pub fn tokui_error_line() -> I64;
        // tokui_nodes: C ABI — returns the node count.
        pub fn tokui_nodes() -> I64;
        // tokui_scene_ops: C ABI — returns how many scene operations the
        // current frame has.
        pub fn tokui_scene_ops() -> I64;
        // tokui_draw_ops: C ABI — returns how many draw operations the current
        // frame has.
        pub fn tokui_draw_ops() -> I64;
        // tokui_images: C ABI — returns the image count.
        pub fn tokui_images() -> I64;
        // tokui_image_w: C ABI — returns the image width.
        pub fn tokui_image_w(i: I64) -> I64;
        // tokui_image_h: C ABI — returns the image height.
        pub fn tokui_image_h(i: I64) -> I64;
        // tokui_image_alpha: C ABI — returns the image alpha.
        pub fn tokui_image_alpha(i: I64) -> I64;
        // tokui_image_frames: C ABI — returns the image frames.
        pub fn tokui_image_frames(i: I64) -> I64;
        // tokui_image_duration: C ABI — returns the image frame duration.
        pub fn tokui_image_duration(i: I64) -> I64;
        // tokui_image_loop: C ABI — loops over the image.
        pub fn tokui_image_loop(i: I64) -> I64;
        // tokui_image_frame: C ABI — returns the image frame.
        pub fn tokui_image_frame(i: I64) -> I64;
        // tokui_image_colour: C ABI — returns the image colour.
        pub fn tokui_image_colour(i: I64) -> I64;
        // tokui_image_gamma: C ABI — returns the image gamma.
        pub fn tokui_image_gamma(i: I64) -> I64;
        // tokui_image_intent: C ABI — returns the image rendering intent.
        pub fn tokui_image_intent(i: I64) -> I64;
        // tokui_image_format: C ABI — formats the image.
        pub fn tokui_image_format(i: I64) -> I64;
        // tokui_image_format_name_addr: C ABI — returns the image image format
        // name address.
        pub fn tokui_image_format_name_addr(i: I64) -> I64;
        // tokui_image_format_name_len: C ABI — returns the image image format
        // name length.
        pub fn tokui_image_format_name_len(i: I64) -> I64;
        // tokui_text_cells: C ABI — returns the text terminal cells.
        pub fn tokui_text_cells(s: *const u8, len: I64) -> I64;
        // tokui_text_dir: C ABI — returns the text direction.
        pub fn tokui_text_dir(s: *const u8, len: I64) -> I64;
        // tokui_text_visual_addr: C ABI — returns the text visual-order text
        // address.
        pub fn tokui_text_visual_addr(s: *const u8, len: I64) -> I64;
        // tokui_text_visual_len: C ABI — returns the text visual-order text
        // length.
        pub fn tokui_text_visual_len(s: *const u8, len: I64) -> I64;
        // tokui_text_graphemes: C ABI — returns the text graphemes.
        pub fn tokui_text_graphemes(s: *const u8, len: I64) -> I64;
        // tokui_text_grapheme_next: C ABI — returns the text grapheme cluster
        // next.
        pub fn tokui_text_grapheme_next(s: *const u8, len: I64, i: I64) -> I64;
        // tokui_text_grapheme_prev: C ABI — returns the text grapheme cluster
        // previous.
        pub fn tokui_text_grapheme_prev(s: *const u8, len: I64, i: I64) -> I64;
        // tokui_text_grapheme_snap: C ABI — snaps the text grapheme cluster.
        pub fn tokui_text_grapheme_snap(s: *const u8, len: I64, i: I64) -> I64;
        // tokui_glyph_metrics: C ABI — returns the glyph metrics.
        pub fn tokui_glyph_metrics(w: I64, h: I64, dx: I64, dy: I64) -> I64;
        // tokui_glyph_provider_set: C ABI — sets the glyph provider.
        pub fn tokui_glyph_provider_set(cp: I64, scale: I64, metrics: I64, alpha: *const u8, alpha_len: I64) -> I64;
        // tokui_glyph_provider_remove: C ABI — removes the glyph provider.
        pub fn tokui_glyph_provider_remove(cp: I64, scale: I64) -> I64;
        // tokui_glyph_provider_clear: C ABI — clears the glyph provider.
        pub fn tokui_glyph_provider_clear() -> I64;
        // tokui_glyph_provider_count: C ABI — returns the glyph provider
        // count.
        pub fn tokui_glyph_provider_count() -> I64;
        // tokui_glyph_provider_has: C ABI — returns the glyph provider
        // presence.
        pub fn tokui_glyph_provider_has(cp: I64, scale: I64) -> I64;
        // tokui_glyph_provider_hits: C ABI — returns the glyph provider hits.
        pub fn tokui_glyph_provider_hits() -> I64;
        // tokui_glyph_provider_misses: C ABI — returns the glyph provider
        // misses.
        pub fn tokui_glyph_provider_misses() -> I64;
        // tokui_glyph_provider_refresh: C ABI — refreshes the glyph provider.
        pub fn tokui_glyph_provider_refresh() -> I64;
        // tokui_missing_glyph_count: C ABI — returns the missing glyph count.
        pub fn tokui_missing_glyph_count() -> I64;
        // tokui_missing_glyph_cp: C ABI — returns the missing glyph codepoint.
        pub fn tokui_missing_glyph_cp(i: I64) -> I64;
        // tokui_missing_glyph_scale: C ABI — returns the missing glyph scale.
        pub fn tokui_missing_glyph_scale(i: I64) -> I64;
        // tokui_host_caps_set: C ABI — sets the host capabilities.
        pub fn tokui_host_caps_set(bits: I64) -> I64;
        // tokui_host_caps: C ABI — returns the host capabilities.
        pub fn tokui_host_caps() -> I64;
        // tokui_fullscreen_request: C ABI — requests the full screen.
        pub fn tokui_fullscreen_request(on: I64, output: I64) -> I64;
        // tokui_fullscreen_state: C ABI — returns the full screen state.
        pub fn tokui_fullscreen_state() -> I64;
        // tokui_fullscreen_output: C ABI — returns the full screen output
        // display.
        pub fn tokui_fullscreen_output() -> I64;
        // tokui_fullscreen_pending: C ABI — reports whether the full screen is
        // pending (1 yes, 0 no, -1 unknown id).
        pub fn tokui_fullscreen_pending() -> I64;
        // tokui_fullscreen_pending_output: C ABI — returns the full screen
        // pending command output display.
        pub fn tokui_fullscreen_pending_output() -> I64;
        // tokui_fullscreen_report: C ABI — reports the full screen.
        pub fn tokui_fullscreen_report(state: I64, output: I64) -> I64;
        // tokui_outputs_reset: C ABI — resets the outputs.
        pub fn tokui_outputs_reset() -> I64;
        // tokui_output_add: C ABI — adds the output display.
        // UI: element, addressed by element id.
        pub fn tokui_output_add(id: I64, x: I64, y: I64, w: I64, h: I64, scale_milli: I64) -> I64;
        // tokui_output_flags: C ABI — returns the output display flags for an
        // element id.
        // UI: element, addressed by element id.
        pub fn tokui_output_flags(id: I64, primary: I64, current: I64) -> I64;
        // tokui_output_work: C ABI — returns the output display work for an
        // element id.
        // UI: element, addressed by element id.
        pub fn tokui_output_work(id: I64, x: I64, y: I64, w: I64, h: I64) -> I64;
        // tokui_output_name_set: C ABI — sets the output display name.
        // UI: element, addressed by element id.
        pub fn tokui_output_name_set(id: I64, name: *const u8, len: I64) -> I64;
        // tokui_output_count: C ABI — returns the output display count.
        pub fn tokui_output_count() -> I64;
        // tokui_output_field: C ABI — returns the output display field.
        pub fn tokui_output_field(i: I64, field: I64) -> I64;
        // tokui_output_name_addr: C ABI — returns the output display name
        // address.
        pub fn tokui_output_name_addr(i: I64) -> I64;
        // tokui_output_name_len: C ABI — returns the output display name
        // length.
        pub fn tokui_output_name_len(i: I64) -> I64;
        // tokui_output_at: C ABI — returns the output display at the given
        // position.
        pub fn tokui_output_at(x: I64, y: I64) -> I64;
        // tokui_output_pick: C ABI — picks the output display.
        pub fn tokui_output_pick(x: I64, y: I64, w: I64, h: I64) -> I64;
        // tokui_placement_report: C ABI — reports the placement.
        pub fn tokui_placement_report(x: I64, y: I64, w: I64, h: I64, output: I64, scale_milli: I64) -> I64;
        // tokui_placement_flags: C ABI — returns the placement flags.
        pub fn tokui_placement_flags(has_position: I64, fullscreen: I64) -> I64;
        // tokui_placement_field: C ABI — returns the placement field.
        pub fn tokui_placement_field(field: I64) -> I64;
        // tokui_window_output: C ABI — returns the window output display.
        pub fn tokui_window_output() -> I64;
        // tokui_file_dialog_stage: C ABI — stages the file dialog.
        pub fn tokui_file_dialog_stage(field: I64, value: *const u8, len: I64) -> I64;
        // tokui_file_dialog_request: C ABI — requests the file dialog.
        pub fn tokui_file_dialog_request(kind: I64, multiple: I64) -> I64;
        // tokui_file_dialog_pending: C ABI — reports whether the file dialog
        // is pending (1 yes, 0 no, -1 unknown id).
        pub fn tokui_file_dialog_pending() -> I64;
        // tokui_file_dialog_kind: C ABI — returns the file dialog kind.
        pub fn tokui_file_dialog_kind() -> I64;
        // tokui_file_dialog_multiple: C ABI — reports whether the file dialog
        // is multiple (1 yes, 0 no, -1 unknown id).
        pub fn tokui_file_dialog_multiple() -> I64;
        // tokui_file_dialog_title_addr: C ABI — returns the file dialog title
        // address.
        pub fn tokui_file_dialog_title_addr() -> I64;
        // tokui_file_dialog_title_len: C ABI — returns the file dialog title
        // length.
        pub fn tokui_file_dialog_title_len() -> I64;
        // tokui_file_dialog_dir_addr: C ABI — returns the file dialog
        // direction address.
        pub fn tokui_file_dialog_dir_addr() -> I64;
        // tokui_file_dialog_dir_len: C ABI — returns the file dialog direction
        // length.
        pub fn tokui_file_dialog_dir_len() -> I64;
        // tokui_file_dialog_name_addr: C ABI — returns the file dialog name
        // address.
        pub fn tokui_file_dialog_name_addr() -> I64;
        // tokui_file_dialog_name_len: C ABI — returns the file dialog name
        // length.
        pub fn tokui_file_dialog_name_len() -> I64;
        // tokui_file_dialog_filters_addr: C ABI — returns the file dialog file
        // filters address.
        pub fn tokui_file_dialog_filters_addr() -> I64;
        // tokui_file_dialog_filters_len: C ABI — returns the file dialog file
        // filters length.
        pub fn tokui_file_dialog_filters_len() -> I64;
        // tokui_file_dialog_path_add: C ABI — adds the file dialog path.
        pub fn tokui_file_dialog_path_add(path: *const u8, len: I64) -> I64;
        // tokui_file_dialog_result: C ABI — returns the file dialog result for
        // an element id.
        // UI: element, addressed by element id.
        pub fn tokui_file_dialog_result(id: I64, code: I64) -> I64;
        // tokui_file_dialog_result_code: C ABI — returns the file dialog
        // result code.
        pub fn tokui_file_dialog_result_code() -> I64;
        // tokui_file_dialog_result_count: C ABI — returns the file dialog
        // result count.
        pub fn tokui_file_dialog_result_count() -> I64;
        // tokui_file_dialog_result_path_addr: C ABI — returns the file dialog
        // result path address.
        pub fn tokui_file_dialog_result_path_addr(i: I64) -> I64;
        // tokui_file_dialog_result_path_len: C ABI — returns the file dialog
        // result path length.
        pub fn tokui_file_dialog_result_path_len(i: I64) -> I64;
        // tokui_file_dialog_clear: C ABI — clears the file dialog.
        pub fn tokui_file_dialog_clear() -> I64;
        // tokui_host_seam_reset: C ABI — resets the host seam.
        pub fn tokui_host_seam_reset() -> I64;
        // tokui_glyph_supported: C ABI — reports whether the glyph is
        // supported (1 yes, 0 no, -1 unknown id).
        pub fn tokui_glyph_supported(cp: I64) -> I64;
        // tokui_text_missing: C ABI — returns the text missing.
        pub fn tokui_text_missing(s: *const u8, len: I64) -> I64;
        // tokui_text_shape: C ABI — returns the text shaped text.
        pub fn tokui_text_shape(s: *const u8, len: I64) -> I64;
        // tokui_ot_features: C ABI — returns the OpenType feature list.
        pub fn tokui_ot_features() -> I64;
        // tokui_ot_feature_supported: C ABI — reports whether the OpenType feature is supported (1 yes, 0 no, -1 unknown id).
        pub fn tokui_ot_feature_supported(
            tag: *const u8, len: I64) -> I64;
        // tokui_text_kern: C ABI — returns the text kerning adjustment.
        pub fn tokui_text_kern(a: I64, b: I64) -> I64;
        // tokui_text_ot: C ABI — returns the text OpenType.
        pub fn tokui_text_ot(
            s: *const u8, len: I64,
            f: *const u8, flen: I64) -> I64;
        // tokui_event_count: C ABI — returns the event count.
        pub fn tokui_event_count() -> I64;
        // tokui_event_kind_addr: C ABI — returns the event kind address.
        pub fn tokui_event_kind_addr(i: I64) -> I64;
        // tokui_event_kind_len: C ABI — returns the event kind length.
        pub fn tokui_event_kind_len(i: I64) -> I64;
        // tokui_event_seq: C ABI — returns the event sequence number.
        pub fn tokui_event_seq(i: I64) -> I64;
        // tokui_event_source_addr: C ABI — returns the event source address.
        pub fn tokui_event_source_addr(i: I64) -> I64;
        // tokui_event_source_len: C ABI — returns the event source length.
        pub fn tokui_event_source_len(i: I64) -> I64;
        // tokui_event_target_addr: C ABI — returns the event target address.
        pub fn tokui_event_target_addr(i: I64) -> I64;
        // tokui_event_target_len: C ABI — returns the event target length.
        pub fn tokui_event_target_len(i: I64) -> I64;
        // tokui_event_text_addr: C ABI — returns the event text address.
        pub fn tokui_event_text_addr(i: I64) -> I64;
        // tokui_event_text_len: C ABI — returns the event text length.
        pub fn tokui_event_text_len(i: I64) -> I64;
        // tokui_event_assertive: C ABI — reports whether the event is
        // assertive (1 yes, 0 no, -1 unknown id).
        pub fn tokui_event_assertive(i: I64) -> I64;
        // tokui_event_clear: C ABI — clears the event.
        pub fn tokui_event_clear() -> I64;
        // tokui_announce: C ABI — announces.
        // UI: element, addressed by element id.
        pub fn tokui_announce(
            id: *const u8, id_len: I64,
            text: *const u8, text_len: I64,
        ) -> I64;
        // tokui_live_text_addr: C ABI — returns the live region text address.
        pub fn tokui_live_text_addr() -> I64;
        // tokui_live_text_len: C ABI — returns the live region text length.
        pub fn tokui_live_text_len() -> I64;
        // tokui_live_assertive: C ABI — reports whether the live region is
        // assertive (1 yes, 0 no, -1 unknown id).
        pub fn tokui_live_assertive() -> I64;
        // tokui_focus_set: C ABI — sets keyboard focus by focusable index.
        pub fn tokui_focus_set(i: I64) -> I64;
        // tokui_focus_current: C ABI — returns the index of the currently
        // focused element.
        pub fn tokui_focus_current() -> I64;
        // tokui_pointer_move: C ABI — moves the pointer.
        pub fn tokui_pointer_move(x: I64, y: I64) -> I64;
        // tokui_pointer_down: C ABI — handles a pointer press on the pointer.
        pub fn tokui_pointer_down(x: I64, y: I64) -> I64;
        // tokui_pointer_up: C ABI — handles a pointer release on the pointer.
        pub fn tokui_pointer_up(x: I64, y: I64) -> I64;
        // tokui_pointer_leave: C ABI — handles the pointer leaving the window.
        pub fn tokui_pointer_leave() -> I64;
        // tokui_hover_id_addr: C ABI — hovers the id address.
        pub fn tokui_hover_id_addr() -> I64;
        // tokui_hover_id_len: C ABI — hovers the id length.
        pub fn tokui_hover_id_len() -> I64;
        // tokui_pressed_id_addr: C ABI — returns the pressed element id
        // address.
        pub fn tokui_pressed_id_addr() -> I64;
        // tokui_pressed_id_len: C ABI — returns the pressed element id length.
        pub fn tokui_pressed_id_len() -> I64;
        // tokui_focused_id_addr: C ABI — returns the focused element id
        // address.
        pub fn tokui_focused_id_addr() -> I64;
        // tokui_focused_id_len: C ABI — returns the focused element id length.
        pub fn tokui_focused_id_len() -> I64;
        // tokui_focus_set_id: C ABI — focuses the setting id.
        // UI: element, addressed by element id.
        pub fn tokui_focus_set_id(id: *const u8, len: I64) -> I64;
        // tokui_focus_advance: C ABI — moves keyboard focus forward or
        // backward.
        pub fn tokui_focus_advance(dir: I64) -> I64;
        // tokui_overlay_open: C ABI — reports whether the overlay is open (1
        // yes, 0 no, -1 unknown id).
        // UI: element, addressed by element id.
        pub fn tokui_overlay_open(id: *const u8, len: I64) -> I64;
        // tokui_overlay_close: C ABI — closes the overlay.
        // UI: element, addressed by element id.
        pub fn tokui_overlay_close(id: *const u8, len: I64) -> I64;
        // tokui_overlay_is_open: C ABI — reports whether the overlay is is
        // open (1 yes, 0 no, -1 unknown id).
        // UI: element, addressed by element id.
        pub fn tokui_overlay_is_open(id: *const u8, len: I64) -> I64;
        // tokui_overlay_count: C ABI — returns the overlay count.
        pub fn tokui_overlay_count() -> I64;
        // tokui_overlay_top_addr: C ABI — returns the overlay top element
        // address.
        pub fn tokui_overlay_top_addr() -> I64;
        // tokui_overlay_top_len: C ABI — returns the overlay top element
        // length.
        pub fn tokui_overlay_top_len() -> I64;
        // tokui_escape: C ABI — returns the escape target.
        pub fn tokui_escape() -> I64;
        // tokui_popover_open: C ABI — reports whether the popover is open (1
        // yes, 0 no, -1 unknown id).
        // UI: element, addressed by element id.
        pub fn tokui_popover_open(id: *const u8, len: I64) -> I64;
        // tokui_popover_side: C ABI — returns the popover side for an element
        // id.
        // UI: element, addressed by element id.
        pub fn tokui_popover_side(id: *const u8, len: I64) -> I64;
        // tokui_popover_toggle: C ABI — toggles the popover.
        // UI: element, addressed by element id.
        pub fn tokui_popover_toggle(id: *const u8, len: I64)
            -> I64;
        // tokui_accordion_open: C ABI — reports whether the accordion section
        // is open (1 yes, 0 no, -1 unknown id).
        // UI: element, addressed by element id.
        pub fn tokui_accordion_open(id: *const u8, len: I64)
            -> I64;
        // tokui_accordion_toggle: C ABI — toggles the accordion section.
        // UI: element, addressed by element id.
        pub fn tokui_accordion_toggle(id: *const u8, len: I64)
            -> I64;
        // tokui_accordion_set: C ABI — sets the accordion section.
        // UI: element, addressed by element id.
        pub fn tokui_accordion_set(
            id: *const u8, len: I64, open: I64,
        ) -> I64;
        // tokui_stepper_value: C ABI — returns the stepper value.
        // UI: element, addressed by element id.
        pub fn tokui_stepper_value(id: *const u8, len: I64)
            -> I64;
        // tokui_stepper_can: C ABI — reports whether the stepper is can (1 yes, 0 no, -1 unknown id).
        // UI: element, addressed by element id.
        pub fn tokui_stepper_can(
            id: *const u8, len: I64, dir: I64,
        ) -> I64;
        // tokui_stepper_set: C ABI — sets the stepper.
        // UI: element, addressed by element id.
        pub fn tokui_stepper_set(
            id: *const u8, len: I64, value: I64,
        ) -> I64;
        // tokui_stepper_step: C ABI — steps the stepper.
        // UI: element, addressed by element id.
        pub fn tokui_stepper_step(
            id: *const u8, len: I64, dir: I64,
        ) -> I64;
        // tokui_stepper_input: C ABI — applies typed input to the stepper.
        // UI: element, addressed by element id.
        pub fn tokui_stepper_input(
            id: *const u8, len: I64,
            text: *const u8, text_len: I64,
        ) -> I64;
        // tokui_richtext_text_addr: C ABI — returns the address of the rich-
        // text content in the output buffer.
        // UI: element, addressed by element id.
        pub fn tokui_richtext_text_addr(id: *const u8, len: I64)
            -> I64;
        // tokui_richtext_text_len: C ABI — returns the byte length of the
        // rich-text content.
        // UI: element, addressed by element id.
        pub fn tokui_richtext_text_len(id: *const u8, len: I64)
            -> I64;
        // tokui_richtext_copy: C ABI — copies the rich text.
        // UI: element, addressed by element id.
        pub fn tokui_richtext_copy(id: *const u8, len: I64)
            -> I64;
        // tokui_select_open: C ABI — reports whether the select element is
        // open (1 yes, 0 no, -1 unknown id).
        // UI: element, addressed by element id.
        pub fn tokui_select_open(id: *const u8, len: I64) -> I64;
        // tokui_select_index: C ABI — returns the selected index for a select
        // element id.
        // UI: element, addressed by element id.
        pub fn tokui_select_index(id: *const u8, len: I64) -> I64;
        // tokui_select_value_addr: C ABI — selects the value address.
        // UI: element, addressed by element id.
        pub fn tokui_select_value_addr(id: *const u8, len: I64)
            -> I64;
        // tokui_select_value_len: C ABI — selects the value length.
        // UI: element, addressed by element id.
        pub fn tokui_select_value_len(id: *const u8, len: I64)
            -> I64;
        // tokui_select_pick: C ABI — picks an option by index in a select element id.
        // UI: element, addressed by element id.
        pub fn tokui_select_pick(id: *const u8, len: I64,
                                 idx: I64) -> I64;
        // tokui_select_pick_value: C ABI — picks an option by value in a select element id.
        // UI: element, addressed by element id.
        pub fn tokui_select_pick_value(id: *const u8, len: I64,
                                       value: *const u8,
                                       value_len: I64) -> I64;
        // tokui_modal_id_addr: C ABI — returns the modal dialog id address.
        pub fn tokui_modal_id_addr() -> I64;
        // tokui_modal_id_len: C ABI — returns the modal dialog id length.
        pub fn tokui_modal_id_len() -> I64;
        // tokui_last_escape_addr: C ABI — returns the last escape target
        // address.
        pub fn tokui_last_escape_addr() -> I64;
        // tokui_last_escape_len: C ABI — returns the last escape target
        // length.
        pub fn tokui_last_escape_len() -> I64;
        // tokui_accel_register: C ABI — registers the keyboard accelerator.
        pub fn tokui_accel_register(
            chord: *const u8, chord_len: I64,
            action: *const u8, action_len: I64,
        ) -> I64;
        // tokui_accel_unregister: C ABI — unregisters the keyboard accelerator.
        pub fn tokui_accel_unregister(
            chord: *const u8, len: I64,
        ) -> I64;
        // tokui_accel_dispatch: C ABI — dispatches the keyboard accelerator.
        pub fn tokui_accel_dispatch(
            chord: *const u8, len: I64,
        ) -> I64;
        // tokui_accel_action_addr: C ABI — returns the keyboard accelerator
        // action address.
        pub fn tokui_accel_action_addr() -> I64;
        // tokui_accel_action_len: C ABI — returns the keyboard accelerator
        // action length.
        pub fn tokui_accel_action_len() -> I64;
        // tokui_accel_count: C ABI — returns the keyboard accelerator count.
        pub fn tokui_accel_count() -> I64;
        // tokui_accel_clear: C ABI — clears the keyboard accelerator.
        pub fn tokui_accel_clear() -> I64;
        // tokui_accel_chord_addr: C ABI — returns the keyboard accelerator key
        // chord address.
        pub fn tokui_accel_chord_addr(i: I64) -> I64;
        // tokui_accel_chord_len: C ABI — returns the keyboard accelerator key
        // chord length.
        pub fn tokui_accel_chord_len(i: I64) -> I64;
        // tokui_accel_action_at_addr: C ABI — returns the keyboard accelerator
        // action position address.
        pub fn tokui_accel_action_at_addr(i: I64) -> I64;
        // tokui_accel_action_at_len: C ABI — returns the keyboard accelerator
        // action position length.
        pub fn tokui_accel_action_at_len(i: I64) -> I64;
        // tokui_key: C ABI — handles a key press in.
        pub fn tokui_key(chord: *const u8, len: I64) -> I64;
        // tokui_viewport_w: C ABI — returns the viewport width.
        pub fn tokui_viewport_w() -> I64;
        // tokui_viewport_h: C ABI — returns the viewport height.
        pub fn tokui_viewport_h() -> I64;
        // tokui_tdl_version: C ABI — returns the version of the draw list.
        pub fn tokui_tdl_version() -> I64;
        // tokui_arena_used: C ABI — returns the arena used.
        pub fn tokui_arena_used() -> I64;
        // tokui_comp_begin: C ABI — begins the composite.
        pub fn tokui_comp_begin(w: I64, h: I64) -> I64;
        // tokui_comp_region: C ABI — sets the composite clip region.
        pub fn tokui_comp_region(x: I64, y: I64, w: I64, h: I64) -> I64;
        // tokui_comp_layer: C ABI — returns the composite layer.
        pub fn tokui_comp_layer(
            label: *const u8, label_len: I64,
            data: *const u8, len: I64,
        ) -> I64;
        // tokui_comp_rect: C ABI — returns the composite rectangle.
        pub fn tokui_comp_rect(
            kind: I64, col: I64, alpha: I64, radius: I64, width: I64,
        ) -> I64;
        // tokui_comp_finish: C ABI — finishes the composite.
        pub fn tokui_comp_finish() -> I64;
        // tokui_comp_out_len: C ABI — returns the composite text length.
        pub fn tokui_comp_out_len() -> I64;
        // tokui_comp_error_addr: C ABI — returns the composite error message
        // address.
        pub fn tokui_comp_error_addr() -> I64;
        // tokui_comp_error_len: C ABI — returns the composite error message
        // length.
        pub fn tokui_comp_error_len() -> I64;
        // tokui_comp_error_label_addr: C ABI — returns the composite error
        // message label address.
        pub fn tokui_comp_error_label_addr() -> I64;
        // tokui_comp_error_label_len: C ABI — returns the composite error
        // message label length.
        pub fn tokui_comp_error_label_len() -> I64;
    }
}

static LOCK: Mutex<()> = Mutex::new(());

/// Library version string, e.g. `"0.99.99"`.
pub fn version() -> String {
    // SAFETY: static string in the library object, never freed.
    unsafe {
        let addr = ffi::tokui_version_addr() as *const u8;
        let len = ffi::tokui_version_len() as usize;
        String::from_utf8_lossy(std::slice::from_raw_parts(addr, len))
            .into_owned()
    }
}

/// Packed version: major*10000 + minor*100 + patch.
pub fn version_packed() -> i64 {
    unsafe { ffi::tokui_version() }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    /// Another `Tokui` instance is alive (single-threaded lib).
    Busy,
    /// Compile failed: status 1 parse/image (line valid),
    /// 2 layout/lower, 3 bad viewport.
    Compile { status: i64, line: i64, message: String },
    /// `.tdl` parse failed.
    ParseTdl { message: String },
    /// Composite failed; `label` names the offending layer.
    Composite { message: String, label: String },
    /// Dirty-rect repaint rejected (bad size, >64 rects, or
    /// rects still overlapping after exact-cover coalescing);
    /// nothing was painted.
    DirtyRects,
}

impl fmt::Display for Error {
    // Formats the error for display.
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Busy => write!(f, "tokui: another instance is alive"),
            Error::Compile { line, message, .. } if *line > 0 => {
                write!(f, "tokui: line {line}: {message}")
            }
            Error::Compile { message, .. } => write!(f, "tokui: {message}"),
            Error::ParseTdl { message } => write!(f, "tokui: {message}"),
            Error::Composite { message, label } => {
                write!(f, "tokui composite ({label}): {message}")
            }
            Error::DirtyRects => {
                write!(f, "tokui: bad/overlapping dirty rects")
            }
        }
    }
}
impl std::error::Error for Error {}

pub type Result<T> = std::result::Result<T, Error>;

/// One tokui session. Holds the process-wide library lock;
/// drop it before creating another.
pub struct Tokui {
    _guard: MutexGuard<'static, ()>,
}

// Copies bytes out of the shared output buffer.
fn out_bytes(len: i64) -> Vec<u8> {
    if len <= 0 {
        return Vec::new();
    }
    // SAFETY: out buffer holds `len` valid bytes until the
    // next output call; we copy before returning.
    unsafe {
        let addr = ffi::tokui_out_addr() as *const u8;
        std::slice::from_raw_parts(addr, len as usize).to_vec()
    }
}

/// Window/dialog title control under the point, if any.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Control {
    None,
    Minimize,
    Maximize,
    Close,
}

/// What is under a point: the winning `id=` node (or a
/// window/dialog title control). See [`Tokui::hit_test`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Hit {
    /// Node `id=` (empty only for a title control on a
    /// window/dialog with no id).
    pub id: String,
    /// Primitive kind name, e.g. `"button"`, `"window"`.
    pub kind: String,
    /// Node index in the compiled tree (root = 0).
    pub node: i64,
    pub control: Control,
    /// Winner box (the control hit box for a control hit).
    pub x: i64,
    pub y: i64,
    pub w: i64,
    pub h: i64,
    /// Tree depth (root = 0).
    pub depth: i64,
}

/// One focusable node, in focus (source) order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FocusTarget {
    pub id: String,
    pub kind: String,
    pub node: i64,
}

/// A completed drag-and-drop (or the live session).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DragInfo {
    pub source: String,
    pub target: String,
    pub drag_type: String,
    pub data: String,
}

/// One Round 30 live event (drag lifecycle, focus, or
/// live-region announcement), oldest first.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LiveEvent {
    pub seq: i64,
    /// drag-start/drag-over/drop/drag-cancel/reorder/
    /// focus/announce.
    pub kind: String,
    pub source: String,
    pub target: String,
    /// Announcement text (announce events only).
    pub text: String,
    pub assertive: bool,
}

/// A host-rasterised glyph for the glyph provider:
/// ink box `w`x`h` px at offset (`dx`, `dy`) from the
/// cell origin, `alpha` row-major coverage bytes
/// (`w * h` of them). See
/// [`Tokui::glyph_provider_set`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GlyphBitmap {
    pub w: i64,
    pub h: i64,
    pub dx: i64,
    pub dy: i64,
    pub alpha: Vec<u8>,
}

/// Host contract v2 status codes, shared with the C
/// host header and the core seam: 0 ok, -1 unsupported,
/// -2 invalid, -3 busy, -4 not ready, -5 failed,
/// -6 cancelled (file dialog dismissed by the user).
pub mod host_status {
    pub const OK: i64 = 0;
    pub const UNSUPPORTED: i64 = -1;
    pub const INVALID: i64 = -2;
    pub const BUSY: i64 = -3;
    pub const NOT_READY: i64 = -4;
    pub const FAILED: i64 = -5;
    pub const CANCELLED: i64 = -6;
}

/// Host contract v2 capability bits for
/// [`Tokui::host_caps_set`].
pub mod host_cap {
    pub const FULLSCREEN: i64 = 1;
    pub const OUTPUTS: i64 = 2;
    pub const FILE_DIALOG_OPEN: i64 = 4;
    pub const FILE_DIALOG_SAVE: i64 = 8;
    pub const PLACEMENT: i64 = 16;
}

/// Confirmed/pending fullscreen state. A request is not
/// a fact: `PendingEnter`/`PendingExit` until the host
/// reports the platform-confirmed state.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FullscreenState {
    Windowed,
    Fullscreen,
    PendingEnter,
    PendingExit,
}

/// One display output: logical bounds and work area in
/// the platform global space, scale in thousandths
/// (1250 = 1.25 device px per point).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HostOutput {
    pub id: i64,
    pub x: i64,
    pub y: i64,
    pub w: i64,
    pub h: i64,
    pub scale_milli: i64,
    pub primary: bool,
    pub current: bool,
    pub work_x: i64,
    pub work_y: i64,
    pub work_w: i64,
    pub work_h: i64,
    pub name: String,
}

impl HostOutput {
    /// Returns the display scale factor.
    pub fn scale(&self) -> f64 {
        self.scale_milli as f64 / 1000.0
    }
}

/// Window placement as last reported by the host. `x`/`y`
/// are meaningful only when `has_position` is true
/// (Wayland clients are not told a position).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WindowPlacement {
    pub x: i64,
    pub y: i64,
    pub w: i64,
    pub h: i64,
    pub has_position: bool,
    pub output_id: i64,
    pub scale_milli: i64,
    pub fullscreen: bool,
}

/// A pending native file dialog request, for the host
/// side of the seam. `filters` uses the portable
/// spelling `"Label|*.png;*.jpg|Text|*.txt"`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileDialogRequest {
    pub id: i64,
    pub save: bool,
    pub multiple: bool,
    pub title: String,
    pub initial_dir: String,
    pub initial_name: String,
    pub filters: String,
}

// Reads an error string from the shared output buffer.
fn err_string(addr: i64, len: i64) -> String {
    if len <= 0 {
        return String::new();
    }
    unsafe {
        String::from_utf8_lossy(std::slice::from_raw_parts(
            addr as *const u8,
            len as usize,
        ))
        .into_owned()
    }
}

impl Tokui {
    /// Creates a new Tokui.
    pub fn new() -> Result<Self> {
        let guard = LOCK.try_lock().map_err(|_| Error::Busy)?;
        unsafe { ffi::tokui_init() };
        Ok(Tokui { _guard: guard })
    }

    /// Compile `.tui` source at viewport `w`×`h`. `label`
    /// names the source; image paths resolve relative to it.
    pub fn compile(
        &mut self,
        src: &str,
        label: &str,
        w: i64,
        h: i64,
    ) -> Result<()> {
        let st = unsafe {
            ffi::tokui_compile(
                src.as_ptr(), src.len() as i64,
                label.as_ptr(), label.len() as i64,
                w, h,
            )
        };
        if st == 0 {
            Ok(())
        } else {
            Err(Error::Compile {
                status: st,
                line: unsafe { ffi::tokui_error_line() },
                message: err_string(
                    unsafe { ffi::tokui_error_addr() },
                    unsafe { ffi::tokui_error_len() },
                ),
            })
        }
    }

    /// Returns the scene JSON.
    pub fn scene_json(&mut self) -> Vec<u8> {
        out_bytes(unsafe { ffi::tokui_scene_json() })
    }
    /// Returns the draw list as JSON.
    pub fn draw_json(&mut self) -> Vec<u8> {
        out_bytes(unsafe { ffi::tokui_draw_json() })
    }
    /// Binary draw list (`.tdl`, v2; v1 still parses).
    pub fn draw_bin(&mut self) -> Vec<u8> {
        out_bytes(unsafe { ffi::tokui_draw_bin() })
    }
    /// Returns the HTML.
    pub fn html(&mut self) -> Vec<u8> {
        out_bytes(unsafe { ffi::tokui_html() })
    }
    /// Returns the canvas page.
    pub fn canvas(&mut self) -> Vec<u8> {
        out_bytes(unsafe { ffi::tokui_canvas() })
    }
    /// Round 24 accessibility tree JSON (`tok-ui-a11y`
    /// v1): role/name/id/bounds/states/children per
    /// visible node, for a screen-reader bridge.
    /// Root is `null` after `parse_tdl`/composite.
    pub fn a11y_json(&mut self) -> Vec<u8> {
        out_bytes(unsafe { ffi::tokui_a11y_json() })
    }
    /// Round 32 OS a11y bridge JSON for `platform`
    /// (`"atspi"`, `"uia"`, `"ax"`, `"generic"`): tree
    /// with platform roles/actions plus queued live
    /// events translated to platform event names.
    pub fn a11y_bridge_json(&mut self, platform: &str)
        -> Vec<u8> {
        out_bytes(unsafe {
            ffi::tokui_a11y_bridge_json(
                platform.as_ptr(), platform.len() as i64)
        })
    }
    /// Round 32: platform role name for a tok-ui role.
    pub fn a11y_platform_role(&self, role: &str,
                              platform: &str) -> String {
        unsafe {
            let addr = ffi::tokui_a11y_platform_role_addr(
                role.as_ptr(), role.len() as i64,
                platform.as_ptr(), platform.len() as i64);
            let len = ffi::tokui_a11y_platform_role_len(
                role.as_ptr(), role.len() as i64,
                platform.as_ptr(), platform.len() as i64);
            err_string(addr, len)
        }
    }
    /// Round 32: perform a screen-reader action
    /// (`press`/`toggle`/`select`/`expand`/`collapse`/
    /// `increment`/`decrement`/`focus`) on node `id`.
    pub fn a11y_action(&mut self, id: &str,
                       action: &str) -> bool {
        unsafe {
            ffi::tokui_a11y_action(
                id.as_ptr(), id.len() as i64,
                action.as_ptr(), action.len() as i64) == 1
        }
    }
    /// Round 32: set textbox/slider/select value.
    pub fn a11y_set_value(&mut self, id: &str,
                          text: &str) -> bool {
        unsafe {
            ffi::tokui_a11y_set_value(
                id.as_ptr(), id.len() as i64,
                text.as_ptr(), text.len() as i64) == 1
        }
    }

    /// Load a `.tdl` as the current draw list.
    pub fn parse_tdl(&mut self, data: &[u8]) -> Result<()> {
        let ok = unsafe {
            ffi::tokui_parse_tdl(data.as_ptr(), data.len() as i64)
        };
        if ok == 1 {
            Ok(())
        } else {
            Err(Error::ParseTdl {
                message: err_string(
                    unsafe { ffi::tokui_error_addr() },
                    unsafe { ffi::tokui_error_len() },
                ),
            })
        }
    }

    /// Set the animation clock (host milliseconds, a pure
    /// function of time; default 0 = static). Compile once,
    /// then `set_time(ms)` per frame: spinner arcs
    /// (800ms/turn) and indeterminate-progress segments
    /// patch in place, no recompile. Same ms => same pixels.
    pub fn set_time(&mut self, ms: i64) {
        unsafe { ffi::tokui_set_time(ms) };
    }
    /// Current animation clock in milliseconds.
    pub fn time(&self) -> i64 {
        unsafe { ffi::tokui_time() }
    }

    /// Set the reduced-motion token. When enabled, state
    /// transitions are instant and spinner,
    /// indeterminate-progress, caret and retained animated
    /// image animation rest at their initial frame. When
    /// disabled, normal animation resumes at the current
    /// clock. The setting survives compiles.
    pub fn set_reduced_motion(&mut self, on: bool) {
        unsafe {
            ffi::tokui_reduced_motion(if on { 1 } else { 0 })
        };
    }

    /// Whether the reduced-motion token is enabled.
    pub fn reduced_motion(&self) -> bool {
        unsafe { ffi::tokui_reduced_motion_id() == 1 }
    }

    /// Rasterise the current draw list into the framebuffer.
    pub fn paint(&mut self) {
        unsafe { ffi::tokui_paint() };
    }
    /// Round 13 CPU region repaint, the CPU twin of
    /// tokui-wgpu `paint_dirty`: repaint only `rects`
    /// (x, y, w, h in viewport px) of the retained
    /// framebuffer with the current draw list. Each rect
    /// clears to transparent, then intersecting ops replay
    /// scissored to clip ∩ dirty; pixels outside are
    /// untouched. Feed it `diff_dirty` rects. The draw
    /// list must repaint the region fully. Empty slice is
    /// `Ok(0)`; bad sizes, >64 rects, or rects still
    /// overlapping after exact-cover coalescing are
    /// `Err(Error::DirtyRects)` with nothing painted.
    /// Returns paint-op dispatches.
    pub fn paint_dirty(
        &mut self,
        rects: &[(i64, i64, i64, i64)],
    ) -> Result<usize> {
        unsafe { ffi::tokui_dirty_reset() };
        for &(x, y, w, h) in rects {
            if unsafe { ffi::tokui_dirty_add(x, y, w, h) } != 1 {
                unsafe { ffi::tokui_dirty_reset() };
                return Err(Error::DirtyRects);
            }
        }
        let n = unsafe { ffi::tokui_paint_dirty() };
        if n < 0 {
            Err(Error::DirtyRects)
        } else {
            Ok(n as usize)
        }
    }
    /// Rects currently staged for [`Tokui::paint_dirty`]
    /// (staging clears on compile/parse_tdl).
    pub fn dirty_count(&self) -> i64 {
        unsafe { ffi::tokui_dirty_count() }
    }
    /// One-rect form of [`Tokui::paint_dirty`].
    pub fn paint_region(
        &mut self,
        x: i64,
        y: i64,
        w: i64,
        h: i64,
    ) -> Result<usize> {
        let n = unsafe { ffi::tokui_paint_region(x, y, w, h) };
        if n < 0 {
            Err(Error::DirtyRects)
        } else {
            Ok(n as usize)
        }
    }
    /// PPM bytes of the painted frame (call after `paint`).
    pub fn ppm(&mut self) -> Vec<u8> {
        out_bytes(unsafe { ffi::tokui_ppm() })
    }
    /// RGBA8 rows `y0..y0+rows` of the painted frame,
    /// clamped; stream a full frame as row chunks.
    pub fn rgba_rows(&mut self, y0: i64, rows: i64) -> Vec<u8> {
        out_bytes(unsafe { ffi::tokui_rgba_rows(y0, rows) })
    }

    /// Hit-test the component from the last successful
    /// `compile`: the last candidate in paint order (parent
    /// before children, siblings in source order, so the
    /// deepest/topmost wins) among nodes with a non-empty
    /// `id=` whose box contains the point (half-open,
    /// rounded corners ignored) and which survive the
    /// effective clip (viewport + clipping ancestors:
    /// `scroll` always, other containers on content
    /// overflow). Nodes without `id=` never block.
    /// Window/dialog title controls are synthetic
    /// candidates. `None` is a miss, not an error; after
    /// `parse_tdl`/composite there is no node tree, so
    /// every point misses.
    pub fn hit_test(&mut self, x: i64, y: i64) -> Option<Hit> {
        if unsafe { ffi::tokui_hit_test(x, y) } != 1 {
            return None;
        }
        // SAFETY: id/kind slices are valid until the next
        // compile; copied out here before returning.
        let control = match unsafe { ffi::tokui_hit_control() } {
            1 => Control::Minimize,
            2 => Control::Maximize,
            3 => Control::Close,
            _ => Control::None,
        };
        Some(Hit {
            id: err_string(
                unsafe { ffi::tokui_hit_id_addr() },
                unsafe { ffi::tokui_hit_id_len() },
            ),
            kind: err_string(
                unsafe { ffi::tokui_hit_kind_addr() },
                unsafe { ffi::tokui_hit_kind_len() },
            ),
            node: unsafe { ffi::tokui_hit_node() },
            control,
            x: unsafe { ffi::tokui_hit_x() },
            y: unsafe { ffi::tokui_hit_y() },
            w: unsafe { ffi::tokui_hit_w() },
            h: unsafe { ffi::tokui_hit_h() },
            depth: unsafe { ffi::tokui_hit_depth() },
        })
    }

    /// Focusable nodes (button, input, toggle, slider, tab,
    /// item, checkbox, radio, select, textarea) with an
    /// `id=` and a visible box, in source order. The host
    /// owns the current-focus index; move it with
    /// [`Tokui::focus_next`] / [`Tokui::focus_prev`].
    pub fn focusables(&mut self) -> Vec<FocusTarget> {
        let n = unsafe { ffi::tokui_focus_count() };
        (0..n)
            .map(|i| FocusTarget {
                id: err_string(
                    unsafe { ffi::tokui_focus_id_addr(i) },
                    unsafe { ffi::tokui_focus_id_len(i) },
                ),
                kind: err_string(
                    unsafe { ffi::tokui_focus_kind_addr(i) },
                    unsafe { ffi::tokui_focus_kind_len(i) },
                ),
                node: unsafe { ffi::tokui_focus_node(i) },
            })
            .collect()
    }

    /// Next focus index after `cur`, wrapping last -> 0.
    /// `cur = -1` (nothing focused) enters at 0; no
    /// focusables -> -1.
    pub fn focus_next(&mut self, cur: i64) -> i64 {
        unsafe { ffi::tokui_focus_next(cur) }
    }

    /// Previous focus index before `cur`, wrapping 0 ->
    /// last. `cur = -1` enters at the last; no focusables
    /// -> -1.
    pub fn focus_prev(&mut self, cur: i64) -> i64 {
        unsafe { ffi::tokui_focus_prev(cur) }
    }

    /// Focus index of the focusable with this `id=`, or
    /// -1 (unknown, empty, disabled, or hidden at the
    /// compiled width).
    pub fn focus_index_of_id(&mut self, id: &str) -> i64 {
        unsafe {
            ffi::tokui_focus_index_of_id(
                id.as_ptr(), id.len() as i64,
            )
        }
    }

    /// Live interaction wiring: feed pointer events and
    /// hover/pressed/focused paint follows automatically
    /// (per-field focus ring in the scene, no recompile).
    /// Each returns `true` when the scene changed (repaint).
    /// Pointer down focuses a focusable field and blurs
    /// elsewhere; pressed paint shows only while the
    /// pointer is over the pressed node.
    pub fn pointer_move(&mut self, x: i64, y: i64) -> bool {
        unsafe { ffi::tokui_pointer_move(x, y) == 1 }
    }
    /// See [`Tokui::pointer_move`].
    pub fn pointer_down(&mut self, x: i64, y: i64) -> bool {
        unsafe { ffi::tokui_pointer_down(x, y) == 1 }
    }
    /// See [`Tokui::pointer_move`].
    pub fn pointer_up(&mut self, x: i64, y: i64) -> bool {
        unsafe { ffi::tokui_pointer_up(x, y) == 1 }
    }
    /// Pointer left the surface: hover/pressed clear.
    pub fn pointer_leave(&mut self) -> bool {
        unsafe { ffi::tokui_pointer_leave() == 1 }
    }
    /// Id of the live hovered / pressed / focused node
    /// (empty when none).
    pub fn hover_id(&mut self) -> String {
        err_string(
            unsafe { ffi::tokui_hover_id_addr() },
            unsafe { ffi::tokui_hover_id_len() },
        )
    }
    /// See [`Tokui::hover_id`].
    pub fn pressed_id(&mut self) -> String {
        err_string(
            unsafe { ffi::tokui_pressed_id_addr() },
            unsafe { ffi::tokui_pressed_id_len() },
        )
    }
    /// See [`Tokui::hover_id`].
    pub fn focused_id(&mut self) -> String {
        err_string(
            unsafe { ffi::tokui_focused_id_addr() },
            unsafe { ffi::tokui_focused_id_len() },
        )
    }
    /// Focus the field with this `id=` (ring paints in the
    /// scene); `false` if it is not focusable.
    pub fn focus_set_id(&mut self, id: &str) -> bool {
        unsafe {
            ffi::tokui_focus_set_id(id.as_ptr(), id.len() as i64)
                == 1
        }
    }
    /// Tab direction focus move (`dir >= 0` next, else
    /// previous, wrapping); returns the new focus index.
    pub fn focus_advance(&mut self, dir: i64) -> i64 {
        unsafe { ffi::tokui_focus_advance(dir) }
    }
    /// Overlay stack (dialog/menu/contextmenu/tooltip/
    /// select/popover, painted and hit in a top-layer
    /// portal above parents and outside scroll clipping):
    /// open/close by id, read state (-1 not an overlay
    /// kind, 0 closed, 1 open), count, top id.
    pub fn overlay_open(&mut self, id: &str) -> bool {
        unsafe {
            ffi::tokui_overlay_open(id.as_ptr(), id.len() as i64)
                == 1
        }
    }
    /// See [`Tokui::overlay_open`].
    pub fn overlay_close(&mut self, id: &str) -> bool {
        unsafe {
            ffi::tokui_overlay_close(id.as_ptr(), id.len() as i64)
                == 1
        }
    }
    /// See [`Tokui::overlay_open`].
    pub fn overlay_is_open(&mut self, id: &str) -> i64 {
        unsafe {
            ffi::tokui_overlay_is_open(
                id.as_ptr(), id.len() as i64,
            )
        }
    }
    /// See [`Tokui::overlay_open`].
    pub fn overlay_count(&mut self) -> i64 {
        unsafe { ffi::tokui_overlay_count() }
    }
    /// See [`Tokui::overlay_open`].
    pub fn overlay_top_id(&mut self) -> String {
        err_string(
            unsafe { ffi::tokui_overlay_top_addr() },
            unsafe { ffi::tokui_overlay_top_len() },
        )
    }
    /// Escape: close the top overlay only; returns its id,
    /// or empty when nothing was open.
    pub fn escape(&mut self) -> String {
        if unsafe { ffi::tokui_escape() } != 1 {
            return String::new();
        }
        err_string(
            unsafe { ffi::tokui_last_escape_addr() },
            unsafe { ffi::tokui_last_escape_len() },
        )
    }
    /// Popover state (-1 unknown/wrong kind, 0 closed,
    /// 1 open), effective placed side (0 top, 1 bottom,
    /// 2 left, 3 right), and toggle through the stack.
    pub fn popover_open(&mut self, id: &str) -> i64 {
        unsafe {
            ffi::tokui_popover_open(id.as_ptr(), id.len() as i64)
        }
    }
    /// See [`Tokui::popover_open`].
    pub fn popover_side(&mut self, id: &str) -> i64 {
        unsafe {
            ffi::tokui_popover_side(id.as_ptr(), id.len() as i64)
        }
    }
    /// See [`Tokui::popover_open`].
    pub fn popover_toggle(&mut self, id: &str) -> bool {
        unsafe {
            ffi::tokui_popover_toggle(
                id.as_ptr(), id.len() as i64,
            ) == 1
        }
    }
    /// Accordion section state (-1 unknown/wrong kind,
    /// 0 closed, 1 open); the id names a section.
    pub fn accordion_open(&mut self, id: &str) -> i64 {
        unsafe {
            ffi::tokui_accordion_open(
                id.as_ptr(), id.len() as i64,
            )
        }
    }
    /// See [`Tokui::accordion_open`]. Refused (false)
    /// for a disabled section or closing the sole open
    /// section of an always-open accordion.
    pub fn accordion_toggle(&mut self, id: &str) -> bool {
        unsafe {
            ffi::tokui_accordion_toggle(
                id.as_ptr(), id.len() as i64,
            ) == 1
        }
    }
    /// See [`Tokui::accordion_toggle`].
    pub fn accordion_set(&mut self, id: &str, open: bool)
        -> bool
    {
        unsafe {
            ffi::tokui_accordion_set(
                id.as_ptr(), id.len() as i64,
                i64::from(open),
            ) == 1
        }
    }
    /// Integer stepper value (0 for unknown/wrong kind;
    /// use [`Tokui::stepper_can`] to distinguish).
    pub fn stepper_value(&mut self, id: &str) -> i64 {
        unsafe {
            ffi::tokui_stepper_value(
                id.as_ptr(), id.len() as i64,
            )
        }
    }
    /// -1 unknown/wrong kind, 0 cannot step that way
    /// (bound or disabled), 1 can.
    pub fn stepper_can(&mut self, id: &str, dir: i64) -> i64 {
        unsafe {
            ffi::tokui_stepper_can(
                id.as_ptr(), id.len() as i64, dir,
            )
        }
    }
    /// Set a stepper value (snapped to the step grid,
    /// clamped to min/max).
    pub fn stepper_set(&mut self, id: &str, value: i64)
        -> bool
    {
        unsafe {
            ffi::tokui_stepper_set(
                id.as_ptr(), id.len() as i64, value,
            ) == 1
        }
    }
    /// Step a stepper one step in `dir`'s sign (wraps
    /// when cyclic; false at a non-cyclic bound).
    pub fn stepper_step(&mut self, id: &str, dir: i64) -> bool {
        unsafe {
            ffi::tokui_stepper_step(
                id.as_ptr(), id.len() as i64, dir,
            ) == 1
        }
    }
    /// Strict typed stepper input: one signed integer
    /// with an optional exact unit suffix.
    pub fn stepper_input(&mut self, id: &str, text: &str)
        -> bool
    {
        unsafe {
            ffi::tokui_stepper_input(
                id.as_ptr(), id.len() as i64,
                text.as_ptr(), text.len() as i64,
            ) == 1
        }
    }
    /// Richtext plain text (markup stripped); empty for
    /// an unknown/wrong-kind id.
    pub fn richtext_text(&mut self, id: &str) -> String {
        err_string(
            unsafe {
                ffi::tokui_richtext_text_addr(
                    id.as_ptr(), id.len() as i64,
                )
            },
            unsafe {
                ffi::tokui_richtext_text_len(
                    id.as_ptr(), id.len() as i64,
                )
            },
        )
    }
    /// Copy the selected richtext plain text to the
    /// internal clipboard.
    pub fn richtext_copy(&mut self, id: &str) -> bool {
        unsafe {
            ffi::tokui_richtext_copy(
                id.as_ptr(), id.len() as i64,
            ) == 1
        }
    }
    /// Native select popup: open state (-1/0/1), chosen
    /// index/value, pick by index or value (picking
    /// closes the popup; disabled rows refuse).
    pub fn select_open(&mut self, id: &str) -> i64 {
        unsafe {
            ffi::tokui_select_open(id.as_ptr(), id.len() as i64)
        }
    }
    /// See [`Tokui::select_open`].
    pub fn select_index(&mut self, id: &str) -> i64 {
        unsafe {
            ffi::tokui_select_index(id.as_ptr(), id.len() as i64)
        }
    }
    /// See [`Tokui::select_open`].
    pub fn select_value(&mut self, id: &str) -> String {
        err_string(
            unsafe {
                ffi::tokui_select_value_addr(
                    id.as_ptr(), id.len() as i64,
                )
            },
            unsafe {
                ffi::tokui_select_value_len(
                    id.as_ptr(), id.len() as i64,
                )
            },
        )
    }
    /// See [`Tokui::select_open`].
    pub fn select_pick(&mut self, id: &str, idx: i64) -> bool {
        unsafe {
            ffi::tokui_select_pick(
                id.as_ptr(), id.len() as i64, idx,
            ) == 1
        }
    }
    /// See [`Tokui::select_open`].
    pub fn select_pick_value(
        &mut self, id: &str, value: &str,
    ) -> bool {
        unsafe {
            ffi::tokui_select_pick_value(
                id.as_ptr(), id.len() as i64,
                value.as_ptr(), value.len() as i64,
            ) == 1
        }
    }
    /// Top modal dialog id (empty when no modal focus
    /// trap is active).
    pub fn modal_id(&mut self) -> String {
        err_string(
            unsafe { ffi::tokui_modal_id_addr() },
            unsafe { ffi::tokui_modal_id_len() },
        )
    }
    /// Accelerator registry: chord -> action, normalised
    /// (`"Shift+Ctrl+S"` == `"ctrl+shift+s"`). Register
    /// returns 1 bound, 0 already bound to the same action,
    /// -1 conflict (registry unchanged), -2 invalid,
    /// -3 full (64). Survives compiles.
    pub fn accel_register(
        &mut self, chord: &str, action: &str,
    ) -> i64 {
        unsafe {
            ffi::tokui_accel_register(
                chord.as_ptr(), chord.len() as i64,
                action.as_ptr(), action.len() as i64,
            )
        }
    }
    /// See [`Tokui::accel_register`].
    pub fn accel_unregister(&mut self, chord: &str) -> bool {
        unsafe {
            ffi::tokui_accel_unregister(
                chord.as_ptr(), chord.len() as i64,
            ) == 1
        }
    }
    /// Dispatch a chord; on a hit returns the action name.
    pub fn accel_dispatch(&mut self, chord: &str) -> Option<String> {
        let hit = unsafe {
            ffi::tokui_accel_dispatch(
                chord.as_ptr(), chord.len() as i64,
            )
        };
        if hit != 1 {
            return None;
        }
        Some(err_string(
            unsafe { ffi::tokui_accel_action_addr() },
            unsafe { ffi::tokui_accel_action_len() },
        ))
    }
    /// Registered bindings as (canonical chord, action).
    pub fn accel_bindings(&mut self) -> Vec<(String, String)> {
        let n = unsafe { ffi::tokui_accel_count() };
        (0..n)
            .map(|i| {
                (
                    err_string(
                        unsafe { ffi::tokui_accel_chord_addr(i) },
                        unsafe { ffi::tokui_accel_chord_len(i) },
                    ),
                    err_string(
                        unsafe {
                            ffi::tokui_accel_action_at_addr(i)
                        },
                        unsafe {
                            ffi::tokui_accel_action_at_len(i)
                        },
                    ),
                )
            })
            .collect()
    }
    /// Drop every accelerator binding.
    pub fn accel_clear(&mut self) {
        unsafe { ffi::tokui_accel_clear() };
    }
    /// One key route: Escape closes the top overlay first,
    /// then a registered accelerator, then Tab/Shift+Tab
    /// move focus. Returns 2 overlay closed
    /// ([`Tokui::escape`] id via a fresh call is not
    /// available; read it from the return of `escape`
    /// instead when needed), 1 accelerator, 3 focus moved
    /// (trapped inside a modal dialog), 4 select popup
    /// key, 0 unhandled, -1 invalid chord.
    pub fn key(&mut self, chord: &str) -> i64 {
        unsafe {
            ffi::tokui_key(chord.as_ptr(), chord.len() as i64)
        }
    }

    /// Max scroll offset (px) of the scrollable node with
    /// this `id=` (`scroll`, `vlist`/`list virtual`, or
    /// `list` with `y=`); `None` if there is no such node
    /// in the last successful compile.
    pub fn scroll_max(&mut self, id: &str) -> Option<i64> {
        let v = unsafe {
            ffi::tokui_scroll_max(id.as_ptr(), id.len() as i64)
        };
        if v < 0 { None } else { Some(v) }
    }
    /// Current (clamped) scroll offset in px; see
    /// [`Tokui::scroll_max`].
    pub fn scroll_y(&mut self, id: &str) -> Option<i64> {
        let v = unsafe {
            ffi::tokui_scroll_y(id.as_ptr(), id.len() as i64)
        };
        if v < 0 { None } else { Some(v) }
    }
    /// Full content height in px (viewport + max offset
    /// when overflowing); see [`Tokui::scroll_max`].
    pub fn scroll_content(&mut self, id: &str) -> Option<i64> {
        let v = unsafe {
            ffi::tokui_scroll_content(id.as_ptr(), id.len() as i64)
        };
        if v < 0 { None } else { Some(v) }
    }
    /// Set the scroll offset (clamped to `[0, scroll_max]`)
    /// and re-run layout + scene + draw on the current
    /// tree, no re-parse. `false` if `id` names no
    /// scrollable node. The host owns wheel/touch input.
    pub fn scroll_to(&mut self, id: &str, y: i64) -> bool {
        (unsafe {
            ffi::tokui_scroll_to(id.as_ptr(), id.len() as i64, y)
        }) == 1
    }

    // ---- Round 3 host APIs ----
    // Unknown/wrong-kind id is `None`/`false`, never an
    // error; mutating calls re-layout the current tree.
    fn id_i64(&mut self, id: &str, f: unsafe extern "C" fn(*const u8, i64) -> i64) -> Option<i64> {
        let v = unsafe { f(id.as_ptr(), id.len() as i64) };
        if v < 0 { None } else { Some(v) }
    }
    /// Scroll by a raw delta; returns the new offset.
    pub fn scroll_by(&mut self, id: &str, delta: i64) -> Option<i64> {
        let v = unsafe { ffi::tokui_scroll_by(id.as_ptr(), id.len() as i64, delta) };
        if v < 0 { None } else { Some(v) }
    }
    /// Wheel notches (54px each); returns the new offset.
    pub fn scroll_wheel(&mut self, id: &str, notches: i64) -> Option<i64> {
        let v = unsafe { ffi::tokui_scroll_wheel(id.as_ptr(), id.len() as i64, notches) };
        if v < 0 { None } else { Some(v) }
    }
    /// One page (viewport less a line) in `dir`'s sign.
    pub fn scroll_page(&mut self, id: &str, dir: i64) -> Option<i64> {
        let v = unsafe { ffi::tokui_scroll_page(id.as_ptr(), id.len() as i64, dir) };
        if v < 0 { None } else { Some(v) }
    }
    /// Touch drag `dy` (content follows the finger;
    /// past a bound it rubber-bands into overscroll).
    pub fn scroll_drag(&mut self, id: &str, dy: i64) -> Option<i64> {
        let v = unsafe { ffi::tokui_scroll_drag(id.as_ptr(), id.len() as i64, dy) };
        if v < 0 { None } else { Some(v) }
    }
    /// Painted scrollbar thumb y/h (`None`: no overflow).
    pub fn scroll_thumb(&mut self, id: &str) -> Option<(i64, i64)> {
        let y = self.id_i64(id, ffi::tokui_scroll_thumb_y)?;
        let h = self.id_i64(id, ffi::tokui_scroll_thumb_h)?;
        Some((y, h))
    }
    /// Map a pointer y on the scrollbar track to an offset.
    pub fn scroll_to_thumb(&mut self, id: &str, py: i64) -> Option<i64> {
        let v = unsafe { ffi::tokui_scroll_to_thumb(id.as_ptr(), id.len() as i64, py) };
        if v < 0 { None } else { Some(v) }
    }
    /// Set caret/selection on an input/textarea. Indices
    /// are UTF-8 byte offsets into `value=`, snapped to
    /// grapheme-cluster boundaries (caret/selection start
    /// down, selection end up); negative clears that part.
    pub fn caret_set(&mut self, id: &str, caret: i64, sel: Option<(i64, i64)>) -> bool {
        let (a, b) = sel.unwrap_or((-1, -1));
        (unsafe { ffi::tokui_caret_set(id.as_ptr(), id.len() as i64, caret, a, b) }) == 1
    }
    /// Current caret index, if one is set.
    pub fn caret(&mut self, id: &str) -> Option<i64> {
        self.id_i64(id, ffi::tokui_caret)
    }
    /// Current selection range, if one is set.
    pub fn selection(&mut self, id: &str) -> Option<(i64, i64)> {
        let a = self.id_i64(id, ffi::tokui_sel_start)?;
        let b = self.id_i64(id, ffi::tokui_sel_end)?;
        Some((a, b))
    }
    /// Click point -> caret byte index (nearest grapheme
    /// boundary by painted cells) in an input/textarea.
    pub fn caret_at(&mut self, id: &str, x: i64, y: i64) -> Option<i64> {
        let v = unsafe { ffi::tokui_caret_at(id.as_ptr(), id.len() as i64, x, y) };
        if v < 0 { None } else { Some(v) }
    }
    /// Move the caret by whole grapheme clusters in
    /// logical order (a selection collapses to its
    /// start/end first). Returns the new caret byte index.
    pub fn caret_move(&mut self, id: &str, delta: i64) -> Option<i64> {
        let v = unsafe { ffi::tokui_caret_move(id.as_ptr(), id.len() as i64, delta) };
        if v < 0 { None } else { Some(v) }
    }
    /// [`Tokui::caret_move`] with the sign swapped under
    /// an RTL base direction, for Left/Right keys.
    pub fn caret_move_visual(&mut self, id: &str, delta: i64) -> Option<i64> {
        let v = unsafe { ffi::tokui_caret_move_visual(id.as_ptr(), id.len() as i64, delta) };
        if v < 0 { None } else { Some(v) }
    }
    /// Show a `for=`-triggered context menu at a point.
    pub fn contextmenu_show(&mut self, id: &str, x: i64, y: i64) -> bool {
        (unsafe { ffi::tokui_contextmenu_show(id.as_ptr(), id.len() as i64, x, y) }) == 1
    }
    /// Hides the context menu.
    /// UI: element, addressed by element id.
    pub fn contextmenu_hide(&mut self, id: &str) -> bool {
        (unsafe { ffi::tokui_contextmenu_hide(id.as_ptr(), id.len() as i64) }) == 1
    }
    /// `Some(true/false)` open state; `None` if not a menu.
    pub fn contextmenu_open(&mut self, id: &str) -> Option<bool> {
        match unsafe { ffi::tokui_contextmenu_open(id.as_ptr(), id.len() as i64) } {
            1 => Some(true),
            0 => Some(false),
            _ => None,
        }
    }
    /// Stamp the hover clock for a `delay=` tooltip.
    pub fn hover_begin(&mut self, id: &str) -> bool {
        (unsafe { ffi::tokui_hover_begin(id.as_ptr(), id.len() as i64) }) == 1
    }
    /// Hovers the end.
    /// UI: element, addressed by element id.
    pub fn hover_end(&mut self, id: &str) -> bool {
        (unsafe { ffi::tokui_hover_end(id.as_ptr(), id.len() as i64) }) == 1
    }
    /// Reports whether the tooltip is visible (1 yes, 0 no, -1 unknown id).
    /// UI: element, addressed by element id.
    pub fn tooltip_visible(&mut self, id: &str) -> Option<bool> {
        match unsafe { ffi::tokui_tooltip_visible(id.as_ptr(), id.len() as i64) } {
            1 => Some(true),
            0 => Some(false),
            _ => None,
        }
    }
    /// Toggle a tnode; returns the new open state.
    pub fn tree_toggle(&mut self, id: &str) -> Option<bool> {
        match unsafe { ffi::tokui_tree_toggle(id.as_ptr(), id.len() as i64) } {
            1 => Some(true),
            0 => Some(false),
            _ => None,
        }
    }
    /// Sets the tree.
    /// UI: element, addressed by element id.
    pub fn tree_set(&mut self, id: &str, open: bool) -> bool {
        (unsafe { ffi::tokui_tree_set(id.as_ptr(), id.len() as i64, open as i64) }) == 1
    }
    /// Split ratio percent (5..=95).
    pub fn split_ratio(&mut self, id: &str) -> Option<i64> {
        self.id_i64(id, ffi::tokui_split_ratio)
    }
    /// Splits the setting.
    /// UI: element, addressed by element id.
    pub fn split_set(&mut self, id: &str, ratio: i64) -> bool {
        (unsafe { ffi::tokui_split_set(id.as_ptr(), id.len() as i64, ratio) }) == 1
    }
    /// Split direction: `Some(false)` row, `Some(true)` col.
    pub fn split_is_col(&mut self, id: &str) -> Option<bool> {
        match unsafe { ffi::tokui_split_dir(id.as_ptr(), id.len() as i64) } {
            1 => Some(true),
            0 => Some(false),
            _ => None,
        }
    }
    /// Handle coordinate along the split axis.
    pub fn split_handle(&mut self, id: &str) -> Option<i64> {
        self.id_i64(id, ffi::tokui_split_handle)
    }
    /// Stable table sort by column; head rows stay put.
    pub fn table_sort(&mut self, id: &str, col: i64, desc: bool) -> bool {
        (unsafe { ffi::tokui_table_sort(id.as_ptr(), id.len() as i64, col, desc as i64) }) == 1
    }


    /// Momentum: report release velocity (px/s), then
    /// `scroll_tick` per frame until `scroll_flinging`
    /// is `Some(false)`. Manual scroll cancels a fling.
    pub fn scroll_fling(&mut self, id: &str, vel: i64) -> bool {
        (unsafe { ffi::tokui_scroll_fling(id.as_ptr(), id.len() as i64, vel) }) == 1
    }
    /// Returns the fling velocity for an element id.
    /// UI: element, addressed by element id.
    pub fn scroll_velocity(&mut self, id: &str) -> Option<i64> {
        let v = unsafe { ffi::tokui_scroll_velocity(id.as_ptr(), id.len() as i64) };
        if v == -1 && !self.scroll_flinging(id).unwrap_or(false) && self.scroll_y(id).is_none() { None } else { Some(v) }
    }
    /// Reports whether the scroll is flinging (1 yes, 0 no, -1 unknown id).
    /// UI: element, addressed by element id.
    pub fn scroll_flinging(&mut self, id: &str) -> Option<bool> {
        match unsafe { ffi::tokui_scroll_flinging(id.as_ptr(), id.len() as i64) } {
            1 => Some(true), 0 => Some(false), _ => None,
        }
    }
    /// Stops scroll flinging for an element id.
    /// UI: element, addressed by element id.
    pub fn scroll_stop(&mut self, id: &str) -> bool {
        (unsafe { ffi::tokui_scroll_stop(id.as_ptr(), id.len() as i64) }) == 1
    }
    /// Advances scroll fling physics for an element id.
    /// UI: element, addressed by element id.
    pub fn scroll_tick(&mut self, id: &str, dt_ms: i64) -> Option<i64> {
        let v = unsafe { ffi::tokui_scroll_tick(id.as_ptr(), id.len() as i64, dt_ms) };
        if v < 0 { None } else { Some(v) }
    }
    /// Overscroll px past the bound (negative past the
    /// top, positive past the bottom, 0 inside).
    /// `None` for an unknown/non-scrollable id.
    pub fn scroll_overscroll(&mut self, id: &str) -> Option<i64> {
        if self.scroll_y(id).is_none() { return None; }
        Some(unsafe { ffi::tokui_scroll_overscroll(id.as_ptr(), id.len() as i64) })
    }
    /// Finger lifted: overscroll springs back over the
    /// next `scroll_tick` calls.
    pub fn scroll_release(&mut self, id: &str) -> bool {
        (unsafe { ffi::tokui_scroll_release(id.as_ptr(), id.len() as i64) }) == 1
    }
    /// Internal clipboard buffer; host syncs the OS one.
    pub fn clipboard_set(&mut self, text: &str) -> i64 {
        unsafe { ffi::tokui_clipboard_set(text.as_ptr(), text.len() as i64) }
    }
    /// Returns the clipboard.
    pub fn clipboard(&mut self) -> String {
        err_string(unsafe { ffi::tokui_clipboard_addr() }, unsafe { ffi::tokui_clipboard_len() })
    }
    /// Clears the clipboard.
    pub fn clipboard_clear(&mut self) {
        unsafe { ffi::tokui_clipboard_clear() };
    }
    /// Current `value=` of a node (empty if none/unknown).
    pub fn value(&mut self, id: &str) -> String {
        err_string(unsafe { ffi::tokui_value_addr(id.as_ptr(), id.len() as i64) },
                   unsafe { ffi::tokui_value_len(id.as_ptr(), id.len() as i64) })
    }
    /// Copies the text edit.
    /// UI: element, addressed by element id.
    pub fn edit_copy(&mut self, id: &str) -> Option<i64> {
        let v = unsafe { ffi::tokui_edit_copy(id.as_ptr(), id.len() as i64) };
        if v < 0 { None } else { Some(v) }
    }
    /// Cuts the text edit.
    /// UI: element, addressed by element id.
    pub fn edit_cut(&mut self, id: &str) -> Option<i64> {
        let v = unsafe { ffi::tokui_edit_cut(id.as_ptr(), id.len() as i64) };
        if v < 0 { None } else { Some(v) }
    }
    /// Paste/insert/backspace/delete return the new
    /// caret. Deletion removes the selection or one
    /// whole grapheme cluster.
    pub fn edit_paste(&mut self, id: &str) -> Option<i64> {
        let v = unsafe { ffi::tokui_edit_paste(id.as_ptr(), id.len() as i64) };
        if v < 0 { None } else { Some(v) }
    }
    /// Inserts the text edit.
    /// UI: element, addressed by element id.
    pub fn edit_insert(&mut self, id: &str, text: &str) -> Option<i64> {
        let v = unsafe { ffi::tokui_edit_insert(id.as_ptr(), id.len() as i64, text.as_ptr(), text.len() as i64) };
        if v < 0 { None } else { Some(v) }
    }
    /// Deletes a character before the caret in the text edit.
    /// UI: element, addressed by element id.
    pub fn edit_backspace(&mut self, id: &str) -> Option<i64> {
        let v = unsafe { ffi::tokui_edit_backspace(id.as_ptr(), id.len() as i64) };
        if v < 0 { None } else { Some(v) }
    }
    /// Deletes the text edit.
    /// UI: element, addressed by element id.
    pub fn edit_delete(&mut self, id: &str) -> Option<i64> {
        let v = unsafe { ffi::tokui_edit_delete(id.as_ptr(), id.len() as i64) };
        if v < 0 { None } else { Some(v) }
    }
    /// IME composition seam: preview paints at the caret,
    /// commit inserts (empty text commits the preview).
    pub fn ime_begin(&mut self, id: &str) -> bool {
        (unsafe { ffi::tokui_ime_begin(id.as_ptr(), id.len() as i64) }) == 1
    }
    /// Updates the IME composition.
    /// UI: element, addressed by element id.
    pub fn ime_update(&mut self, id: &str, text: &str) -> bool {
        (unsafe { ffi::tokui_ime_update(id.as_ptr(), id.len() as i64, text.as_ptr(), text.len() as i64) }) == 1
    }
    /// Commits the IME composition.
    /// UI: element, addressed by element id.
    pub fn ime_commit(&mut self, id: &str, text: &str) -> Option<i64> {
        let v = unsafe { ffi::tokui_ime_commit(id.as_ptr(), id.len() as i64, text.as_ptr(), text.len() as i64) };
        if v < 0 { None } else { Some(v) }
    }
    /// Cancels the IME composition.
    /// UI: element, addressed by element id.
    pub fn ime_cancel(&mut self, id: &str) -> bool {
        (unsafe { ffi::tokui_ime_cancel(id.as_ptr(), id.len() as i64) }) == 1
    }
    /// Reports whether the IME composition is active (1 yes, 0 no, -1
    /// unknown id).
    /// UI: element, addressed by element id.
    pub fn ime_active(&mut self, id: &str) -> Option<bool> {
        match unsafe { ffi::tokui_ime_active(id.as_ptr(), id.len() as i64) } {
            1 => Some(true), 0 => Some(false), _ => None,
        }
    }
    /// Returns the IME composition text.
    pub fn ime_text(&mut self) -> String {
        err_string(unsafe { ffi::tokui_ime_addr() }, unsafe { ffi::tokui_ime_len() })
    }

    /// Begin dragging a `draggable` node by id.
    pub fn drag_begin(&mut self, id: &str, x: i64, y: i64) -> bool {
        (unsafe { ffi::tokui_drag_begin(id.as_ptr(), id.len() as i64, x, y) }) == 1
    }
    /// Begin dragging the topmost draggable under a point.
    pub fn drag_begin_at(&mut self, x: i64, y: i64) -> bool {
        (unsafe { ffi::tokui_drag_begin_at(x, y) }) == 1
    }
    /// Move the drag pointer: `Some(true)` over an
    /// accepting dropzone, `Some(false)` over none,
    /// `None` with no session.
    pub fn drag_move(&mut self, x: i64, y: i64) -> Option<bool> {
        match unsafe { ffi::tokui_drag_move(x, y) } {
            1 => Some(true),
            0 => Some(false),
            _ => None,
        }
    }
    /// Scrolls by dragging the drop.
    pub fn drag_drop(&mut self) -> bool {
        (unsafe { ffi::tokui_drag_drop() }) == 1
    }
    /// Scrolls by dragging the cancel.
    pub fn drag_cancel(&mut self) -> bool {
        (unsafe { ffi::tokui_drag_cancel() }) == 1
    }
    /// Drop + move the source node in the tree (list
    /// reorder / append into a container dropzone).
    pub fn drag_apply_reorder(&mut self) -> bool {
        (unsafe { ffi::tokui_drag_apply_reorder() }) == 1
    }
    /// Reports whether the drag is active (1 yes, 0 no, -1 unknown id).
    pub fn drag_active(&mut self) -> bool {
        (unsafe { ffi::tokui_drag_active() }) == 1
    }
    /// Returns the drag insertion index.
    pub fn drag_insert_index(&mut self) -> Option<i64> {
        let v = unsafe { ffi::tokui_drag_insert_index() };
        if v < 0 { None } else { Some(v) }
    }
    /// Live session source/target/type/data (empty target
    /// when not over an accepting dropzone).
    pub fn drag_info(&mut self) -> Option<DragInfo> {
        if !self.drag_active() { return None; }
        Some(DragInfo {
            source: err_string(unsafe { ffi::tokui_drag_source_id_addr() }, unsafe { ffi::tokui_drag_source_id_len() }),
            target: err_string(unsafe { ffi::tokui_drag_target_id_addr() }, unsafe { ffi::tokui_drag_target_id_len() }),
            drag_type: err_string(unsafe { ffi::tokui_drag_type_addr() }, unsafe { ffi::tokui_drag_type_len() }),
            data: err_string(unsafe { ffi::tokui_drag_data_addr() }, unsafe { ffi::tokui_drag_data_len() }),
        })
    }
    /// Last completed drop, until the next begin/compile.
    pub fn drop_info(&mut self) -> Option<DragInfo> {
        let source = err_string(unsafe { ffi::tokui_drop_source_id_addr() }, unsafe { ffi::tokui_drop_source_id_len() });
        if source.is_empty() { return None; }
        Some(DragInfo {
            source,
            target: err_string(unsafe { ffi::tokui_drop_target_id_addr() }, unsafe { ffi::tokui_drop_target_id_len() }),
            drag_type: err_string(unsafe { ffi::tokui_drop_type_addr() }, unsafe { ffi::tokui_drop_type_len() }),
            data: err_string(unsafe { ffi::tokui_drop_data_addr() }, unsafe { ffi::tokui_drop_data_len() }),
        })
    }

    /// Returns the node count.
    pub fn nodes(&self) -> i64 { unsafe { ffi::tokui_nodes() } }
    /// Returns how many scene operations the current frame has.
    pub fn scene_ops(&self) -> i64 { unsafe { ffi::tokui_scene_ops() } }
    /// Returns how many draw operations the current frame has.
    pub fn draw_ops(&self) -> i64 { unsafe { ffi::tokui_draw_ops() } }
    /// Decoded images in the current draw list (PNG/JPEG/GIF/PPM/PAM
    /// decoded at compile time).
    pub fn images(&self) -> i64 { unsafe { ffi::tokui_images() } }
    /// `(w, h, has_alpha)` for decoded image `i`, or `None`
    /// when out of range.
    pub fn image_size(&self, i: i64) -> Option<(i64, i64, bool)> {
        let w = unsafe { ffi::tokui_image_w(i) };
        if w < 0 { return None; }
        Some((w, unsafe { ffi::tokui_image_h(i) },
              unsafe { ffi::tokui_image_alpha(i) } == 1))
    }
    /// Round 23 GIF animation totals `(frames,
    /// duration_ms, loop_count)`; loop is -1 play once,
    /// 0 forever, n repeats. Stills report `(1, 0, -1)`;
    /// `None` when out of range.
    pub fn image_animation(&self, i: i64) -> Option<(i64, i64, i64)> {
        let f = unsafe { ffi::tokui_image_frames(i) };
        if f < 0 { return None; }
        Some((f, unsafe { ffi::tokui_image_duration(i) },
              unsafe { ffi::tokui_image_loop(i) }))
    }
    /// Round 28: frame index currently pooled for image
    /// `i` (0 for stills); `set_time` re-decodes retained
    /// GIF/APNG images in place when the frame changes.
    /// `None` when out of range.
    pub fn image_frame(&self, i: i64) -> Option<i64> {
        let f = unsafe { ffi::tokui_image_frame(i) };
        if f < 0 { return None; }
        Some(f)
    }
    /// Round 26/27 colour seam `(kind, gamma_x1000,
    /// intent)`: kind 0 assumed sRGB, 1 sRGB chunk,
    /// 2 gAMA/cHRM converted, 3 ICC present not applied,
    /// 4 ICC matrix profile applied at decode; gamma
    /// 0 = no gAMA, intent
    /// -1 = none. `None` when out of range. Pool pixels
    /// are always sRGB.
    pub fn image_colour(&self, i: i64) -> Option<(i64, i64, i64)> {
        let c = unsafe { ffi::tokui_image_colour(i) };
        if c < 0 { return None; }
        Some((c, unsafe { ffi::tokui_image_gamma(i) },
              unsafe { ffi::tokui_image_intent(i) }))
    }
    /// Round 31: decoded source format name (`"png"`,
    /// `"jpeg"`, `"gif"`, `"ppm"`, `"webp"`, `"apng"`,
    /// `"webp-anim"` (Round 34),
    /// `"unknown"` for .tdl). `None` when out of range.
    pub fn image_format(&self, i: i64) -> Option<String> {
        let f = unsafe { ffi::tokui_image_format(i) };
        if f < 0 { return None; }
        Some(unsafe {
            err_string(
                ffi::tokui_image_format_name_addr(i),
                ffi::tokui_image_format_name_len(i))
        })
    }
    /// Painted cells for a UTF-8 string, summed per
    /// grapheme cluster (combining sequence 1,
    /// wide/ZWJ-emoji/flag cluster 2, else 1).
    pub fn text_cells(&self, s: &str) -> i64 {
        unsafe {
            ffi::tokui_text_cells(s.as_ptr(), s.len() as i64)
        }
    }
    /// Round 29: base direction by first strong char
    /// (`true` = RTL).
    pub fn text_is_rtl(&self, s: &str) -> bool {
        unsafe {
            ffi::tokui_text_dir(s.as_ptr(), s.len() as i64) == 1
        }
    }
    /// Round 29: `s` in visual (bidi) order under its
    /// own base direction.
    pub fn text_visual(&self, s: &str) -> String {
        unsafe {
            let addr = ffi::tokui_text_visual_addr(
                s.as_ptr(), s.len() as i64);
            let len = ffi::tokui_text_visual_len(
                s.as_ptr(), s.len() as i64);
            err_string(addr, len)
        }
    }
    /// Grapheme-cluster count in `s`.
    pub fn text_graphemes(&self, s: &str) -> i64 {
        unsafe {
            ffi::tokui_text_graphemes(s.as_ptr(), s.len() as i64)
        }
    }
    /// Next grapheme boundary after byte index `i`
    /// (clamped at the end; steps over a whole cluster).
    pub fn text_grapheme_next(&self, s: &str, i: i64) -> i64 {
        unsafe {
            ffi::tokui_text_grapheme_next(
                s.as_ptr(), s.len() as i64, i)
        }
    }
    /// Previous grapheme boundary before byte index `i`.
    pub fn text_grapheme_prev(&self, s: &str, i: i64) -> i64 {
        unsafe {
            ffi::tokui_text_grapheme_prev(
                s.as_ptr(), s.len() as i64, i)
        }
    }
    /// Byte index `i` snapped down to a grapheme boundary.
    pub fn text_grapheme_snap(&self, s: &str, i: i64) -> i64 {
        unsafe {
            ffi::tokui_text_grapheme_snap(
                s.as_ptr(), s.len() as i64, i)
        }
    }
    /// Register a host-rasterised glyph for `cp` at
    /// `scale` (2 = 12px cell, 3 = 18px cell) in the
    /// provider cache, replacing any existing entry.
    /// Returns 1 stored, 0 invalid, -1 cache full (512
    /// pairs). Does not repaint; call
    /// [`Tokui::glyph_provider_refresh`] after a batch.
    /// Absent an entry the placeholder paints.
    pub fn glyph_provider_set(
        &mut self, cp: i64, scale: i64,
        glyph: &GlyphBitmap,
    ) -> i64 {
        unsafe {
            let metrics = ffi::tokui_glyph_metrics(
                glyph.w, glyph.h, glyph.dx, glyph.dy);
            ffi::tokui_glyph_provider_set(
                cp, scale, metrics, glyph.alpha.as_ptr(),
                glyph.alpha.len() as i64)
        }
    }
    // Removes the glyph provider.
    pub fn glyph_provider_remove(
        &mut self, cp: i64, scale: i64,
    ) -> bool {
        unsafe { ffi::tokui_glyph_provider_remove(cp, scale) == 1 }
    }
    /// Clears the glyph provider.
    pub fn glyph_provider_clear(&mut self) {
        unsafe { ffi::tokui_glyph_provider_clear() };
    }
    /// Returns the glyph provider count.
    pub fn glyph_provider_count(&self) -> i64 {
        unsafe { ffi::tokui_glyph_provider_count() }
    }
    /// Returns the glyph provider presence.
    pub fn glyph_provider_has(&self, cp: i64, scale: i64) -> bool {
        unsafe { ffi::tokui_glyph_provider_has(cp, scale) == 1 }
    }
    /// Clusters painted from the provider / as
    /// placeholder since the last clear.
    pub fn glyph_provider_hits(&self) -> i64 {
        unsafe { ffi::tokui_glyph_provider_hits() }
    }
    /// Returns the glyph provider misses.
    pub fn glyph_provider_misses(&self) -> i64 {
        unsafe { ffi::tokui_glyph_provider_misses() }
    }
    /// Rebuild scene + draw list so registered glyphs
    /// paint without a recompile.
    pub fn glyph_provider_refresh(&mut self) -> bool {
        unsafe { ffi::tokui_glyph_provider_refresh() == 1 }
    }
    /// `(codepoint, scale)` pairs in the current scene
    /// still painting as placeholders, first-appearance
    /// order.
    pub fn missing_glyphs(&mut self) -> Vec<(i64, i64)> {
        let n = unsafe { ffi::tokui_missing_glyph_count() };
        (0..n)
            .map(|i| unsafe {
                (ffi::tokui_missing_glyph_cp(i),
                 ffi::tokui_missing_glyph_scale(i))
            })
            .collect()
    }
    /// Run the host font callback for each codepoint at
    /// one scale and register what it supplies; returns
    /// how many were stored. Does not repaint.
    pub fn register_glyph_provider<F>(
        &mut self, cps: &[i64], scale: i64, mut provider: F,
    ) -> i64
    where
        F: FnMut(i64, i64) -> Option<GlyphBitmap>,
    {
        let mut stored = 0;
        for &cp in cps {
            if let Some(glyph) = provider(cp, scale) {
                if self.glyph_provider_set(cp, scale, &glyph) == 1 {
                    stored += 1;
                }
            }
        }
        stored
    }
    /// Demand-driven flow: ask the current scene what is
    /// missing, run the callback for exactly those
    /// pairs, register, refresh. Returns how many were
    /// stored; codepoints the callback declines keep
    /// painting the placeholder.
    pub fn fill_missing_glyphs<F>(&mut self, mut provider: F) -> i64
    where
        F: FnMut(i64, i64) -> Option<GlyphBitmap>,
    {
        let missing = self.missing_glyphs();
        let mut stored = 0;
        for (cp, scale) in missing {
            if let Some(glyph) = provider(cp, scale) {
                if self.glyph_provider_set(cp, scale, &glyph) == 1 {
                    stored += 1;
                }
            }
        }
        if stored > 0 {
            self.glyph_provider_refresh();
        }
        stored
    }
    /// Host contract v2: report host capabilities
    /// ([`host_cap`] bits). Until a host reports a
    /// capability, requests for it return
    /// [`host_status::UNSUPPORTED`] -- never a fake
    /// success. Returns the stored bits or `INVALID`.
    pub fn host_caps_set(&mut self, bits: i64) -> i64 {
        unsafe { ffi::tokui_host_caps_set(bits) }
    }
    /// Returns the host capabilities.
    pub fn host_caps(&self) -> i64 {
        unsafe { ffi::tokui_host_caps() }
    }
    /// Reset the whole v2 seam (host restart / tests).
    /// Request ids stay monotonic across resets.
    pub fn host_seam_reset(&mut self) {
        unsafe { ffi::tokui_host_seam_reset() };
    }
    /// Request fullscreen enter/exit on `output`
    /// (-1 = current/primary). Returns a request id,
    /// 0 when already satisfied or already heading
    /// there, or a negative [`host_status`] code. The
    /// state stays pending until the host reports.
    pub fn fullscreen_request(
        &mut self, on: bool, output: i64,
    ) -> i64 {
        unsafe {
            ffi::tokui_fullscreen_request(
                i64::from(on), output)
        }
    }
    /// Returns the full screen state.
    pub fn fullscreen_state(&self) -> FullscreenState {
        match unsafe { ffi::tokui_fullscreen_state() } {
            1 => FullscreenState::Fullscreen,
            2 => FullscreenState::PendingEnter,
            3 => FullscreenState::PendingExit,
            _ => FullscreenState::Windowed,
        }
    }
    /// Output the confirmed fullscreen is on, -1 none.
    pub fn fullscreen_output(&self) -> i64 {
        unsafe { ffi::tokui_fullscreen_output() }
    }
    /// Pending fullscreen target for the host to perform:
    /// `Some((on, output))`, or `None` when settled.
    pub fn fullscreen_pending(&self) -> Option<(bool, i64)> {
        let target =
            unsafe { ffi::tokui_fullscreen_pending() };
        if target < 0 {
            None
        } else {
            Some((
                target == 1,
                unsafe {
                    ffi::tokui_fullscreen_pending_output()
                },
            ))
        }
    }
    /// Host side: report the platform-confirmed
    /// fullscreen state. This is the truth and clears
    /// any pending target, including refusals.
    pub fn fullscreen_report(
        &mut self, fullscreen: bool, output: i64,
    ) -> i64 {
        unsafe {
            ffi::tokui_fullscreen_report(
                i64::from(fullscreen), output)
        }
    }
    /// Host side: replace the output list (reset, then
    /// add each output, then flags/work/name as known).
    pub fn outputs_reset(&mut self) {
        unsafe { ffi::tokui_outputs_reset() };
    }
    // Adds the output display.
    pub fn output_add(
        &mut self, id: i64, x: i64, y: i64, w: i64,
        h: i64, scale_milli: i64,
    ) -> i64 {
        unsafe {
            ffi::tokui_output_add(
                id, x, y, w, h, scale_milli)
        }
    }
    // Returns the output display flags for an element id.
    pub fn output_flags(
        &mut self, id: i64, primary: bool, current: bool,
    ) -> i64 {
        unsafe {
            ffi::tokui_output_flags(
                id, i64::from(primary), i64::from(current))
        }
    }
    // Returns the output display work for an element id.
    pub fn output_work(
        &mut self, id: i64, x: i64, y: i64, w: i64, h: i64,
    ) -> i64 {
        unsafe { ffi::tokui_output_work(id, x, y, w, h) }
    }
    // Sets the output display name.
    pub fn output_name_set(
        &mut self, id: i64, name: &str,
    ) -> i64 {
        unsafe {
            ffi::tokui_output_name_set(
                id, name.as_ptr(), name.len() as i64)
        }
    }
    /// The reported outputs, in host order (cap 16).
    pub fn outputs(&self) -> Vec<HostOutput> {
        let n = unsafe { ffi::tokui_output_count() };
        (0..n)
            .map(|i| {
                let f = |field: i64| unsafe {
                    ffi::tokui_output_field(i, field)
                };
                HostOutput {
                    id: f(0),
                    x: f(1),
                    y: f(2),
                    w: f(3),
                    h: f(4),
                    scale_milli: f(5),
                    primary: f(6) == 1,
                    current: f(7) == 1,
                    work_x: f(8),
                    work_y: f(9),
                    work_w: f(10),
                    work_h: f(11),
                    name: err_string(
                        unsafe {
                            ffi::tokui_output_name_addr(i)
                        },
                        unsafe {
                            ffi::tokui_output_name_len(i)
                        },
                    ),
                }
            })
            .collect()
    }
    /// Output id containing the logical point, or -1.
    pub fn output_at(&self, x: i64, y: i64) -> i64 {
        unsafe { ffi::tokui_output_at(x, y) }
    }
    /// Output id with the largest overlap with the
    /// logical rect (the placement rule), or -1.
    pub fn output_pick(
        &self, x: i64, y: i64, w: i64, h: i64,
    ) -> i64 {
        unsafe { ffi::tokui_output_pick(x, y, w, h) }
    }
    /// Host side: report window placement. `x`/`y` are
    /// meaningful only with `has_position` (Wayland
    /// reports false); `output` -1 = unknown.
    pub fn placement_report(
        &mut self, placement: &WindowPlacement,
    ) -> i64 {
        let rc = unsafe {
            ffi::tokui_placement_report(
                placement.x,
                placement.y,
                placement.w,
                placement.h,
                placement.output_id,
                placement.scale_milli,
            )
        };
        if rc != 0 {
            return rc;
        }
        unsafe {
            ffi::tokui_placement_flags(
                i64::from(placement.has_position),
                i64::from(placement.fullscreen),
            )
        }
    }
    /// Returns the last host-reported window placement, if any.
    pub fn window_placement(&self) -> Option<WindowPlacement> {
        let f = |field: i64| unsafe {
            ffi::tokui_placement_field(field)
        };
        if f(2) == -1_000_000_000 {
            return None;
        }
        Some(WindowPlacement {
            x: f(0),
            y: f(1),
            w: f(2),
            h: f(3),
            has_position: f(4) == 1,
            output_id: f(5),
            scale_milli: f(6),
            fullscreen: f(7) == 1,
        })
    }
    /// Output the window is on (reported, else largest
    /// overlap for a positioned window), or -1 unknown.
    pub fn window_output(&self) -> i64 {
        unsafe { ffi::tokui_window_output() }
    }
    /// Request a native file dialog. One at a time: a
    /// second request, or one before the previous
    /// result is cleared, returns `BUSY`. `multiple`
    /// is open-only. Returns the request id or a
    /// negative [`host_status`] code.
    pub fn file_dialog_request(
        &mut self, save: bool, multiple: bool,
        title: &str, initial_dir: &str,
        initial_name: &str, filters: &str,
    ) -> i64 {
        // No auto-clear: an unconsumed result makes the
        // stage call return BUSY, so a result is never
        // silently overwritten. Clear explicitly first.
        let stage = |field: i64, value: &str| unsafe {
            ffi::tokui_file_dialog_stage(
                field, value.as_ptr(), value.len() as i64)
        };
        for (field, value) in [
            (0, title),
            (1, initial_dir),
            (2, initial_name),
            (3, filters),
        ] {
            let rc = stage(field, value);
            if rc != 0 {
                // Drop staged strings only when idle; a
                // busy result stays for the app to read.
                if self.file_dialog_result_code()
                    == host_status::NOT_READY
                {
                    unsafe { ffi::tokui_file_dialog_clear() };
                }
                return rc;
            }
        }
        unsafe {
            ffi::tokui_file_dialog_request(
                i64::from(save), i64::from(multiple))
        }
    }
    /// Host side: the pending dialog request to perform
    /// with the platform dialog, or `None`.
    pub fn file_dialog_pending(
        &self,
    ) -> Option<FileDialogRequest> {
        let id = unsafe { ffi::tokui_file_dialog_pending() };
        if id == 0 {
            return None;
        }
        Some(FileDialogRequest {
            id,
            save: unsafe { ffi::tokui_file_dialog_kind() }
                == 1,
            multiple: unsafe {
                ffi::tokui_file_dialog_multiple()
            } == 1,
            title: err_string(
                unsafe { ffi::tokui_file_dialog_title_addr() },
                unsafe { ffi::tokui_file_dialog_title_len() },
            ),
            initial_dir: err_string(
                unsafe { ffi::tokui_file_dialog_dir_addr() },
                unsafe { ffi::tokui_file_dialog_dir_len() },
            ),
            initial_name: err_string(
                unsafe { ffi::tokui_file_dialog_name_addr() },
                unsafe { ffi::tokui_file_dialog_name_len() },
            ),
            filters: err_string(
                unsafe {
                    ffi::tokui_file_dialog_filters_addr()
                },
                unsafe {
                    ffi::tokui_file_dialog_filters_len()
                },
            ),
        })
    }
    /// Host side: add one result path before sealing.
    /// Returns the path count or a negative status.
    pub fn file_dialog_path_add(
        &mut self, path: &str,
    ) -> i64 {
        unsafe {
            ffi::tokui_file_dialog_path_add(
                path.as_ptr(), path.len() as i64)
        }
    }
    /// Host side: seal the dialog result (`OK` with
    /// paths added, `CANCELLED`, `UNSUPPORTED` or
    /// `FAILED`). A stale id is ignored (returns 0);
    /// sealing `OK` with no paths seals `FAILED`.
    pub fn file_dialog_result(
        &mut self, id: i64, code: i64,
    ) -> i64 {
        unsafe { ffi::tokui_file_dialog_result(id, code) }
    }
    /// `NOT_READY` before any request, `BUSY` while one
    /// is in flight, otherwise the sealed result code.
    pub fn file_dialog_result_code(&self) -> i64 {
        unsafe { ffi::tokui_file_dialog_result_code() }
    }
    /// Returns the paths chosen in the file dialog.
    pub fn file_dialog_result_paths(&self) -> Vec<String> {
        let n =
            unsafe { ffi::tokui_file_dialog_result_count() };
        (0..n)
            .map(|i| {
                err_string(
                    unsafe {
                        ffi::tokui_file_dialog_result_path_addr(i)
                    },
                    unsafe {
                        ffi::tokui_file_dialog_result_path_len(i)
                    },
                )
            })
            .collect()
    }
    /// Consume the completed result so the next dialog
    /// can be requested. `BUSY` while one is in flight.
    pub fn file_dialog_clear(&mut self) -> i64 {
        unsafe { ffi::tokui_file_dialog_clear() }
    }
    /// The bundled fonts paint this codepoint natively
    /// rather than the placeholder glyph (a registered
    /// provider glyph paints either way for a
    /// single-codepoint cluster).
    pub fn glyph_supported(&self, cp: i64) -> bool {
        unsafe { ffi::tokui_glyph_supported(cp) == 1 }
    }
    /// Clusters in `s` with neither a native glyph nor
    /// a registered provider glyph (placeholder paint).
    pub fn text_missing(&self, s: &str) -> i64 {
        unsafe {
            ffi::tokui_text_missing(s.as_ptr(), s.len() as i64)
        }
    }
    /// Round 33: shaping-seam cluster JSON for `s`
    /// (cells/dir/glyph/joining/ligature per cluster).
    pub fn text_shape(&mut self, s: &str) -> Vec<u8> {
        out_bytes(unsafe {
            ffi::tokui_text_shape(s.as_ptr(), s.len() as i64)
        })
    }
    /// Round 36: OpenType feature list JSON.
    pub fn ot_features(&mut self) -> Vec<u8> {
        out_bytes(unsafe { ffi::tokui_ot_features() })
    }
    /// Round 36: 1 when `tag` is a planned feature.
    pub fn ot_feature_supported(&self, tag: &str) -> bool {
        unsafe {
            ffi::tokui_ot_feature_supported(
                tag.as_ptr(), tag.len() as i64) == 1
        }
    }
    /// Round 36: kern for a pair, thousandths of a cell.
    pub fn text_kern(&self, a: i64, b: i64) -> i64 {
        unsafe { ffi::tokui_text_kern(a, b) }
    }
    /// Round 36: OpenType shaping-plan JSON for `s`
    /// under a comma-separated feature string.
    pub fn text_ot(&mut self, s: &str, f: &str) -> Vec<u8> {
        out_bytes(unsafe {
            ffi::tokui_text_ot(
                s.as_ptr(), s.len() as i64,
                f.as_ptr(), f.len() as i64)
        })
    }
    /// Round 30: queued live events, oldest first.
    /// Drain with [`Tokui::event_clear`] after reading;
    /// `seq` is monotonic across clears/compiles.
    pub fn events(&self) -> Vec<LiveEvent> {
        let n = unsafe { ffi::tokui_event_count() };
        (0..n)
            .map(|i| unsafe {
                LiveEvent {
                    seq: ffi::tokui_event_seq(i),
                    kind: err_string(
                        ffi::tokui_event_kind_addr(i),
                        ffi::tokui_event_kind_len(i)),
                    source: err_string(
                        ffi::tokui_event_source_addr(i),
                        ffi::tokui_event_source_len(i)),
                    target: err_string(
                        ffi::tokui_event_target_addr(i),
                        ffi::tokui_event_target_len(i)),
                    text: err_string(
                        ffi::tokui_event_text_addr(i),
                        ffi::tokui_event_text_len(i)),
                    assertive:
                        ffi::tokui_event_assertive(i) == 1,
                }
            })
            .collect()
    }
    /// Clears the event.
    pub fn event_clear(&mut self) {
        unsafe { ffi::tokui_event_clear() };
    }
    /// Round 30: announce `text` via the `live=` node
    /// `id` (assertive honoured; unknown id = polite).
    pub fn announce(&mut self, id: &str, text: &str) -> bool {
        unsafe {
            ffi::tokui_announce(
                id.as_ptr(), id.len() as i64,
                text.as_ptr(), text.len() as i64) == 1
        }
    }
    /// Last announcement `(text, assertive)`.
    pub fn live_text(&self) -> (String, bool) {
        unsafe {
            (err_string(ffi::tokui_live_text_addr(),
                        ffi::tokui_live_text_len()),
             ffi::tokui_live_assertive() == 1)
        }
    }
    /// Record host focus (focus-order index) + queue a
    /// focus event; `-1` clears. Returns the index.
    pub fn focus_set(&mut self, i: i64) -> i64 {
        unsafe { ffi::tokui_focus_set(i) }
    }
    /// Returns the index of the currently focused element.
    pub fn focus_current(&self) -> i64 {
        unsafe { ffi::tokui_focus_current() }
    }
    /// Returns the current viewport size.
    pub fn viewport(&self) -> (i64, i64) {
        unsafe { (ffi::tokui_viewport_w(), ffi::tokui_viewport_h()) }
    }
    /// Returns the draw-list format version.
    pub fn tdl_version(&self) -> i64 {
        unsafe { ffi::tokui_tdl_version() }
    }
    /// Arena bytes in use inside the library object; steady
    /// rendering does not grow it.
    pub fn arena_used(&self) -> i64 {
        unsafe { ffi::tokui_arena_used() }
    }

    /// Start an in-memory composite at `w`×`h`.
    pub fn composite(&mut self, w: i64, h: i64) -> Result<Composite<'_>> {
        let ok = unsafe { ffi::tokui_comp_begin(w, h) };
        if ok == 1 {
            Ok(Composite { _ui: self })
        } else {
            Err(self.comp_error())
        }
    }

    // Builds an error from the last composite failure.
    fn comp_error(&self) -> Error {
        Error::Composite {
            message: err_string(
                unsafe { ffi::tokui_comp_error_addr() },
                unsafe { ffi::tokui_comp_error_len() },
            ),
            label: err_string(
                unsafe { ffi::tokui_comp_error_label_addr() },
                unsafe { ffi::tokui_comp_error_label_len() },
            ),
        }
    }
}

/// Composite builder: items in paint order. `region` sets
/// the pending x/y/w/h for the next layer/rect. `finish`
/// validates everything before emitting and returns the
/// merged `.tdl`; the merged list becomes current, so
/// `paint`/`draw_json` work on it afterwards.
pub struct Composite<'a> {
    _ui: &'a mut Tokui,
}

impl Composite<'_> {
    /// Sets the composite clip region.
    pub fn region(&mut self, x: i64, y: i64, w: i64, h: i64) -> &mut Self {
        unsafe { ffi::tokui_comp_region(x, y, w, h) };
        self
    }
    /// Add a `.tdl` layer at the pending region. Bytes are
    /// copied into staging; the caller's buffer is reusable.
    pub fn layer(&mut self, label: &str, tdl: &[u8]) -> Result<&mut Self> {
        let ok = unsafe {
            ffi::tokui_comp_layer(
                label.as_ptr(), label.len() as i64,
                tdl.as_ptr(), tdl.len() as i64,
            )
        };
        if ok == 1 { Ok(self) } else { Err(self._ui.comp_error()) }
    }
    /// Fill rect (kind 1) / ring (kind 2), `col` = 0xRRGGBB.
    pub fn rect(
        &mut self, kind: i64, col: i64, alpha: i64,
        radius: i64, width: i64,
    ) -> Result<&mut Self> {
        let ok = unsafe {
            ffi::tokui_comp_rect(kind, col, alpha, radius, width)
        };
        if ok == 1 { Ok(self) } else { Err(self._ui.comp_error()) }
    }
    /// Finishes compositing and returns the draw list.
    pub fn finish(self) -> Result<Vec<u8>> {
        let ok = unsafe { ffi::tokui_comp_finish() };
        if ok == 1 {
            Ok(out_bytes(unsafe { ffi::tokui_comp_out_len() }))
        } else {
            Err(self._ui.comp_error())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // One test fn: the library is single-instance by design.
    #[test]
    // Compiles the painted frame composite.
    fn compile_paint_composite() {
        assert_eq!(version(), "0.99.99");
        assert_eq!(version_packed(), 9999);
        let mut ui = Tokui::new().unwrap();
        assert!(matches!(Tokui::new(), Err(Error::Busy)));
        ui.compile(
            "window \"hi\" { col { label \"hello\" button \"Go\" primary } }",
            "hi.tui", 320, 200,
        )
        .unwrap();
        assert!(ui.nodes() > 0 && ui.draw_ops() > 0);
        assert_eq!(ui.images(), 0);
        assert_eq!(ui.image_size(0), None);
        // Round 5: PNG decoded in Tok, image table queries
        let art = format!(
            "{}/../../examples/round5-art.png",
            env!("CARGO_MANIFEST_DIR"));
        ui.compile(
            &format!(
                "window \"P\" {{ col {{ image \"{art}\" \
                 w=192 h=128 fit=fill }} }}"),
            "png.tui", 320, 240,
        )
        .unwrap();
        assert_eq!(ui.images(), 1);
        assert_eq!(ui.image_size(0), Some((96, 64, true)));
        assert_eq!(ui.image_size(1), None);
        // Round 23: stills report (1, 0, -1); GIF totals
        assert_eq!(ui.image_animation(0), Some((1, 0, -1)));
        assert_eq!(ui.image_animation(9), None);
        let gif = format!(
            "{}/../../examples/round23-art.gif",
            env!("CARGO_MANIFEST_DIR"));
        ui.set_time(500);
        ui.compile(
            &format!(
                "window \"G\" {{ col {{ image \"{gif}\" \
                 w=96 h=96 fit=fill }} }}"),
            "gif.tui", 320, 240,
        )
        .unwrap();
        assert_eq!(ui.image_animation(0), Some((4, 1000, 0)));
        // Round 25: APNG totals on the same clock seam
        let apng = format!(
            "{}/../../examples/round25-art.png",
            env!("CARGO_MANIFEST_DIR"));
        ui.set_time(500);
        ui.compile(
            &format!(
                "window \"P\" {{ col {{ image \"{apng}\" \
                 w=96 h=96 fit=fill }} }}"),
            "apng.tui", 320, 240,
        )
        .unwrap();
        assert_eq!(ui.image_animation(0), Some((4, 1000, 0)));
        // Round 26: colour seam queries
        let linear = format!(
            "{}/../../examples/round26-linear.png",
            env!("CARGO_MANIFEST_DIR"));
        ui.compile(
            &format!(
                "window \"C\" {{ col {{ image \"{linear}\" \
                 w=96 h=96 fit=fill }} }}"),
            "colour.tui", 320, 240,
        )
        .unwrap();
        assert_eq!(ui.image_colour(0), Some((2, 1000, -1)));
        assert_eq!(ui.image_colour(9), None);
        // Round 27: ICC matrix profile applied (kind 4)
        let p3icc = format!(
            "{}/../../examples/round27-p3icc.png",
            env!("CARGO_MANIFEST_DIR"));
        ui.compile(
            &format!(
                "window \"I\" {{ col {{ image \"{p3icc}\" \
                 w=96 h=96 fit=fill }} }}"),
            "icc.tui", 320, 240,
        )
        .unwrap();
        assert_eq!(ui.image_colour(0), Some((4, 0, 0)));
        // Round 28: live advance without recompile
        ui.set_time(0);
        ui.compile(
            &format!(
                "window \"G\" {{ col {{ image \"{gif}\" \
                 w=96 h=96 fit=fill }} }}"),
            "gif.tui", 320, 240,
        )
        .unwrap();
        assert_eq!(ui.image_frame(0), Some(0));
        ui.set_time(500);
        assert_eq!(ui.image_frame(0), Some(2));
        ui.set_time(1250);
        assert_eq!(ui.image_frame(0), Some(1));
        ui.set_time(100);
        assert_eq!(ui.image_frame(0), Some(0));
        assert_eq!(ui.image_frame(9), None);
        ui.set_time(0);
        // Round 24: accessibility tree JSON
        ui.compile(
            "window \"A\" { col { button \"Open\" id=open \
             checkbox \"Wi-Fi\" on } }",
            "a11y.tui", 320, 240,
        )
        .unwrap();
        let a11y = String::from_utf8(ui.a11y_json()).unwrap();
        assert!(a11y.contains("\"format\":\"tok-ui-a11y\""));
        assert!(a11y.contains("\"role\":\"button\""));
        assert!(a11y.contains("\"checked\":true"));
        let tdl = ui.draw_bin();
        assert!(!tdl.is_empty());
        ui.paint();
        assert!(ui.ppm().starts_with(b"P6"));
        assert_eq!(ui.rgba_rows(0, 2).len(), 320 * 2 * 4);
        // Round 29: shaping/bidi seam
        assert_eq!(ui.text_cells("hello"), 5);
        assert_eq!(ui.text_cells("中文"), 4);
        assert_eq!(ui.text_cells("●"), 1);
        assert!(ui.text_is_rtl("שלום"));
        assert!(!ui.text_is_rtl("hello"));
        assert_eq!(ui.text_visual("ab שלום cd"),
                   "ab םולש cd");
        // Round 30: live events
        ui.compile(
            "col pad=0 gap=0 { label \"Ready\" live=polite \
             id=st list id=todo { item \"Alpha\" id=a \
             draggable dropzone drag-type=card } \
             panel id=bin dropzone accept=card h=80 \
             { label \"bin\" } }",
            "ev.tui", 500, 400,
        )
        .unwrap();
        assert!(ui.events().is_empty());
        assert!(ui.drag_begin("a", 30, 30));
        assert_eq!(ui.drag_move(30, 120), Some(true));
        assert!(ui.drag_drop());
        let evs = ui.events();
        assert_eq!(evs.len(), 3);
        assert_eq!(evs[0].kind, "drag-start");
        assert_eq!(evs[1].kind, "drag-over");
        assert_eq!(evs[2].kind, "drop");
        assert_eq!(evs[2].target, "bin");
        assert!(evs[2].seq > evs[0].seq);
        ui.event_clear();
        assert!(ui.announce("st", "Saved"));
        assert_eq!(ui.live_text(),
                   ("Saved".to_string(), false));
        assert_eq!(ui.events()[0].kind, "announce");
        assert_eq!(ui.focus_set(0), 0);
        assert_eq!(ui.focus_current(), 0);
        // Round 31: WebP lossless image format
        let webp = format!(
            "{}/../../examples/round31-art.webp",
            env!("CARGO_MANIFEST_DIR"));
        ui.compile(
            &format!(
                "window \"W\" {{ image \"{webp}\" \
                 w=96 h=96 }}"),
            "webp.tui", 320, 240,
        )
        .unwrap();
        assert_eq!(ui.image_format(0).as_deref(),
                   Some("webp"));
        assert_eq!(ui.image_format(9), None);
        // Round 32: OS a11y bridge seam
        ui.compile(
            "window \"B\" { col { button \"Open\" id=go \
             checkbox \"Wi-Fi\" on id=wifi \
             slider 40 id=vol } }",
            "bridge.tui", 800, 520,
        )
        .unwrap();
        let bridge =
            String::from_utf8(ui.a11y_bridge_json("atspi"))
                .unwrap();
        assert!(bridge.contains("tok-ui-a11y-bridge"));
        assert!(bridge.contains("push button"));
        assert!(bridge.contains("check box"));
        assert_eq!(ui.a11y_platform_role("button", "uia"),
                   "Button");
        assert_eq!(ui.a11y_platform_role("button", "ax"),
                   "AXButton");
        ui.event_clear();
        assert!(ui.a11y_action("go", "press"));
        assert_eq!(ui.events()[0].kind, "activate");
        assert!(ui.a11y_action("wifi", "toggle"));
        assert!(ui.a11y_action("vol", "increment"));
        assert!(ui.a11y_set_value("vol", "95"));
        assert!(!ui.a11y_action("nope", "press"));
        assert!(!ui.a11y_action("go", "toggle"));
        // Round 33: glyphs + shaping seam
        assert!(ui.glyph_supported(233));
        assert!(ui.glyph_supported(8364));
        assert!(ui.glyph_supported(937));
        assert!(!ui.glyph_supported(20013));
        assert_eq!(ui.text_missing("Café Łódź"), 0);
        assert_eq!(ui.text_missing("Ωμέγα Привет"), 0);
        // Round 35/36: Greek/Cyrillic + OpenType seam
        assert!(ui.glyph_supported(1046));
        assert!(ui.glyph_supported(0xFB01));
        // Armenian + Georgian glyphs
        assert!(ui.glyph_supported(0x531));
        assert!(ui.glyph_supported(0x587));
        assert!(ui.glyph_supported(0x10D0));
        assert!(ui.glyph_supported(0x1C90));
        assert!(!ui.glyph_supported(0x10F1));
        assert_eq!(ui.text_missing("Երևան თბილისი"), 0);
        // Hebrew glyphs
        assert!(ui.glyph_supported(0x5D0));
        assert!(ui.glyph_supported(0x5EA));
        assert!(!ui.glyph_supported(0x5EB));
        assert_eq!(ui.text_missing("שלום עולם"), 0);

        // Grapheme caret/edit + host glyph provider
        assert_eq!(ui.text_graphemes("e\u{301}x"), 2);
        assert_eq!(ui.text_graphemes("👨‍👩‍👧x"), 2);
        assert_eq!(ui.text_cells("👨‍👩‍👧x"), 3);
        assert_eq!(ui.text_grapheme_next("e\u{301}x", 0), 3);
        assert_eq!(ui.text_grapheme_prev("e\u{301}x", 4), 3);
        assert_eq!(ui.text_grapheme_snap("e\u{301}x", 1), 0);
        ui.compile(
            "col pad=0 gap=0 { input id=who w=400 \
             value=\"e\u{301}中x\" }",
            "gr.tui", 400, 100,
        )
        .unwrap();
        assert!(ui.caret_set("who", 1, None));
        assert_eq!(ui.caret("who"), Some(0));
        assert_eq!(ui.caret_move("who", 1), Some(3));
        assert_eq!(ui.caret_move("who", 1), Some(6));
        assert_eq!(ui.edit_backspace("who"), Some(3));
        assert_eq!(ui.value("who"), "e\u{301}x");
        assert_eq!(ui.edit_delete("who"), Some(3));
        assert_eq!(ui.value("who"), "e\u{301}");
        ui.glyph_provider_clear();
        ui.compile(
            "col pad=0 gap=0 { label \"中\" nowrap w=100 }",
            "prov.tui", 200, 100,
        )
        .unwrap();
        assert_eq!(ui.missing_glyphs(), vec![(0x4E2D, 2)]);
        assert!(ui.glyph_provider_misses() >= 1);
        let mut calls = 0;
        let stored = ui.fill_missing_glyphs(|cp, scale| {
            calls += 1;
            if cp == 0x4E2D && scale == 2 {
                Some(GlyphBitmap {
                    w: 10,
                    h: 20,
                    dx: 1,
                    dy: 0,
                    alpha: vec![255; 200],
                })
            } else {
                None
            }
        });
        assert_eq!(stored, 1);
        assert_eq!(calls, 1);
        assert!(ui.glyph_provider_has(0x4E2D, 2));
        assert!(ui.glyph_provider_hits() >= 1);
        assert_eq!(ui.text_missing("中"), 0);
        assert!(ui.missing_glyphs().is_empty());
        let draw = String::from_utf8(ui.draw_json()).unwrap();
        assert!(draw.contains("\"w\":10,\"h\":20,\"x\":1"));
        ui.glyph_provider_clear();
        assert_eq!(ui.glyph_provider_count(), 0);
        assert_eq!(ui.text_missing("中"), 1);
        assert!(ui.ot_feature_supported("liga"));
        assert!(!ui.ot_feature_supported("zzzz"));
        assert_eq!(ui.text_kern(65, 86), -90);
        let ot = String::from_utf8(
            ui.text_ot("ffi 1/2 AV", "frac")).unwrap();
        assert!(ot.contains("tok-ui-ot"));
        assert!(ot.contains("\"feature\":\"liga\""));
        assert!(ot.contains("\"feature\":\"frac\""));
        assert!(ot.contains("\"kern_after\":-90"));
        let feats = String::from_utf8(ui.ot_features())
            .unwrap();
        assert!(feats.contains("\"tag\":\"smcp\""));
        let shape = String::from_utf8(ui.text_shape("fi"))
            .unwrap();
        assert!(shape.contains("tok-ui-shape"));
        assert!(shape.contains("\"ligature\":true"));
        // Round 34: animated WebP + live advance
        let anim = format!(
            "{}/../../examples/round34-art.webp",
            env!("CARGO_MANIFEST_DIR"));
        ui.set_time(0);
        ui.compile(
            &format!(
                "window \"W\" {{ image \"{anim}\" \
                 w=96 h=96 }}"),
            "anim.tui", 320, 240,
        )
        .unwrap();
        assert_eq!(ui.image_format(0).as_deref(),
                   Some("webp-anim"));
        assert_eq!(ui.image_animation(0),
                   Some((4, 1000, 0)));
        ui.set_time(500);
        assert_eq!(ui.image_frame(0), Some(2));
        ui.set_time(0);
        // hit-testing + focus order on the compiled tree
        ui.compile(
            "window \"T\" id=win { col pad=0 gap=0 { \
             button \"Go\" id=go w=100 h=40 \
             input \"n\" id=name w=100 h=40 } }",
            "hit.tui", 320, 200,
        )
        .unwrap();
        let hit = ui.hit_test(300, 20).unwrap();
        assert_eq!(hit.control, Control::Close);
        assert_eq!((hit.id.as_str(), hit.kind.as_str()), ("win", "window"));
        assert_eq!(ui.hit_test(260, 20).unwrap().control,
                   Control::Minimize);
        assert_eq!(ui.hit_test(160, 20).unwrap().id, "win");
        let go = ui.hit_test(20, 70).unwrap();
        assert_eq!((go.id.as_str(), go.kind.as_str()), ("go", "button"));
        assert_eq!(go.control, Control::None);
        assert!(go.depth > 0 && go.w == 100 && go.h == 40);
        assert_eq!(ui.hit_test(20, 110).unwrap().id, "name");
        assert!(ui.hit_test(-1, 20).is_none());
        let foc: Vec<String> =
            ui.focusables().into_iter().map(|f| f.id).collect();
        assert_eq!(foc, ["go", "name"]);
        assert_eq!(ui.focus_next(-1), 0);
        assert_eq!(ui.focus_next(0), 1);
        assert_eq!(ui.focus_next(1), 0);
        assert_eq!(ui.focus_prev(-1), 1);
        assert_eq!(ui.focus_prev(0), 1);
        assert_eq!(ui.focus_prev(1), 0);
        assert_eq!(ui.focus_index_of_id("name"), 1);
        assert_eq!(ui.focus_index_of_id("nope"), -1);
        assert_eq!(ui.focus_index_of_id(""), -1);
        // a .tdl has no node tree: every point misses
        let tdl2 = ui.draw_bin();
        ui.parse_tdl(&tdl2).unwrap();
        assert!(ui.hit_test(20, 70).is_none());
        assert!(ui.focusables().is_empty());
        assert_eq!(ui.focus_next(-1), -1);
        assert_eq!(ui.focus_prev(-1), -1);
        // error is a value with a line number
        let e = ui.compile("window {", "bad.tui", 320, 200).unwrap_err();
        assert!(matches!(e, Error::Compile { .. }));
        // composite the good list back in
        ui.compile("window \"a\" { label \"x\" }", "a.tui", 200, 120)
            .unwrap();
        let layer = ui.draw_bin();
        let mut comp = ui.composite(400, 300).unwrap();
        comp.region(10, 10, 200, 120);
        comp.layer("a", &layer).unwrap();
        comp.region(0, 0, 400, 300);
        comp.rect(2, 0x8F00FF, 255, 8, 2).unwrap();
        let merged = comp.finish().unwrap();
        assert!(!merged.is_empty());
        ui.parse_tdl(&merged).unwrap();
        ui.paint();
        assert!(ui.ppm().starts_with(b"P6"));
        // Transitions, effects and reduced motion
        ui.set_time(0);
        ui.set_reduced_motion(true);
        assert!(ui.reduced_motion());
        ui.compile(
            "col pad=0 gap=0 { spinner w=48 h=48 \
             progress w=300 }",
            "fx.tui", 400, 120,
        )
        .unwrap();
        ui.set_time(500);
        let draw = String::from_utf8(ui.draw_json()).unwrap();
        assert!(draw.contains("\"partial\":1090"));
        ui.set_reduced_motion(false);
        assert!(!ui.reduced_motion());
        let draw = String::from_utf8(ui.draw_json()).unwrap();
        assert!(draw.contains("\"partial\":1315"));
        ui.set_time(0);
        ui.compile(
            "col pad=2 gap=2 align=start { \
             button \"Save\" transition=200 ease=linear \
             w=120 h=36 panel w=200 h=90 opacity=50 \
             shadow=12 gradient=#2563EB-#0F766E \
             { label \"Gradient\" } }",
            "fx.tui", 400, 300,
        )
        .unwrap();
        let scene = String::from_utf8(ui.scene_json()).unwrap();
        assert!(scene.contains("\"op\":\"shadow\""));
        assert!(scene.contains("\"blur\":12"));
        assert!(scene.contains("\"alpha\":127"));
        assert!(scene.contains(
            "\"gradient\":{\"to\":\"#0F766E\",\
             \"dir\":\"vertical\"}"));
        let draw = String::from_utf8(ui.draw_json()).unwrap();
        assert!(draw.contains("#10101407"));
        assert!(draw.contains("#2563E97F"));
        assert!(!draw.contains("\"op\":\"shadow\""));
        assert!(!draw.contains("gradient"));
        ui.set_reduced_motion(false);
        ui.set_time(0);

        // Round 3 host APIs
        ui.compile(
            "col pad=0 gap=0 { button \"File\" id=filebtn \
             contextmenu id=filemenu for=filebtn { \
             item \"Copy\" id=copy } \
             input value=\"hello world\" id=who \
             split ratio=30 id=sp { panel { label \"a\" } \
             panel { label \"b\" } } \
             scroll h=100 y=52 id=feed { col pad=0 gap=0 { \
             button \"r0\" h=26 button \"r1\" h=26 \
             button \"r2\" h=26 button \"r3\" h=26 \
             button \"r4\" h=26 button \"r5\" h=26 \
             button \"r6\" h=26 button \"r7\" h=26 } } \
             tree { tnode \"src\" id=src { \
             tnode \"main\" id=main } } \
             table id=tbl { row head { cell \"N\" } \
             row { cell \"b\" } row { cell \"a\" } } }",
            "r3.tui", 400, 700,
        )
        .unwrap();
        assert_eq!(ui.contextmenu_open("filemenu"), Some(false));
        assert!(ui.contextmenu_show("filemenu", 40, 60));
        assert_eq!(ui.contextmenu_open("filemenu"), Some(true));
        assert!(ui.contextmenu_hide("filemenu"));
        assert!(ui.caret_set("who", 5, Some((0, 5))));
        assert_eq!(ui.caret("who"), Some(5));
        assert_eq!(ui.selection("who"), Some((0, 5)));
        assert_eq!(ui.caret_at("who", 72, 54), Some(5));
        assert_eq!(ui.split_ratio("sp"), Some(30));
        assert_eq!(ui.split_is_col("sp"), Some(false));
        assert!(ui.split_set("sp", 50));
        assert_eq!(ui.split_handle("sp"), Some(196));
        assert_eq!(ui.scroll_wheel("feed", 1), Some(106));
        assert_eq!(ui.scroll_drag("feed", 54), Some(52));
        assert_eq!(ui.scroll_page("feed", 1), Some(108));
        assert_eq!(ui.scroll_thumb("feed").map(|t| t.1), Some(46));
        assert_eq!(ui.scroll_to_thumb("feed", 0), Some(0));
        assert_eq!(ui.tree_toggle("src"), Some(true));
        assert!(ui.tree_set("src", false));
        assert!(ui.table_sort("tbl", 0, false));
        assert_eq!(ui.tooltip_visible("who"), None);
        assert_eq!(ui.scroll_wheel("nope", 1), None);

        // Round 4: momentum, clipboard/edit, IME
        ui.compile("col pad=0 gap=0 { scroll h=100 id=feed { col pad=0 gap=0 { button \"r0\" h=26 button \"r1\" h=26 button \"r2\" h=26 button \"r3\" h=26 button \"r4\" h=26 button \"r5\" h=26 button \"r6\" h=26 button \"r7\" h=26 } } input value=\"hello world\" id=who caret=5 sel-start=0 sel-end=5 }", "r4.tui", 400, 300).unwrap();
        assert!(ui.scroll_fling("feed", 1200));
        assert_eq!(ui.scroll_flinging("feed"), Some(true));
        assert!(ui.scroll_tick("feed", 16).unwrap() > 0);
        assert!(ui.scroll_stop("feed"));
        // Round 8: drag past the top rubber-bands, release
        // springs back through tick, offset stays clamped
        assert_eq!(ui.scroll_to("feed", 0), true);
        ui.scroll_drag("feed", 90);
        assert!(ui.scroll_overscroll("feed").unwrap() < 0);
        assert_eq!(ui.scroll_y("feed"), Some(0));
        assert!(ui.scroll_release("feed"));
        assert_eq!(ui.scroll_flinging("feed"), Some(true));
        for _ in 0..60 { ui.scroll_tick("feed", 16); }
        assert_eq!(ui.scroll_overscroll("feed"), Some(0));
        assert_eq!(ui.scroll_flinging("feed"), Some(false));
        assert_eq!(ui.scroll_overscroll("nope"), None);
        assert_eq!(ui.edit_copy("who"), Some(5));
        assert_eq!(ui.clipboard(), "hello");
        assert_eq!(ui.edit_cut("who"), Some(5));
        assert_eq!(ui.value("who"), " world");
        assert_eq!(ui.edit_paste("who"), Some(5));
        assert!(ui.ime_update("who", "ni"));
        assert_eq!(ui.ime_text(), "ni");
        assert_eq!(ui.ime_commit("who", ""), Some(7));
        assert_eq!(ui.value("who"), "helloni world");
        ui.compile("col { list id=l { item \"A\" id=a draggable dropzone drag-type=card drag-data=a1 item \"B\" id=b draggable dropzone drag-type=card } panel id=bin dropzone accept=card h=60 { label \"bin\" } }", "d.tui", 400, 300).unwrap();
        assert!(ui.drag_begin_at(20, 10));
        assert_eq!(ui.drag_move(20, 120), Some(true));
        assert_eq!(ui.drag_info().unwrap().target, "bin");
        assert!(ui.drag_drop());
        assert_eq!(ui.drop_info().unwrap().data, "a1");
        // Round 13: CPU region repaint
        ui.compile("col pad=0 gap=0 { label \"AAAA\" w=200 h=40 button \"Go\" w=100 h=40 }", "d.tui", 320, 200).unwrap();
        ui.paint();
        let frame_a = ui.rgba_rows(0, 200);
        ui.compile("col pad=0 gap=0 { label \"BBBB\" w=200 h=40 button \"Stop\" w=100 h=40 }", "d.tui", 320, 200).unwrap();
        assert_eq!(ui.dirty_count(), 0);
        assert_eq!(ui.paint_dirty(&[]), Ok(0));
        assert_eq!(ui.rgba_rows(0, 200), frame_a);
        let disp = ui.paint_dirty(&[(0, 0, 200, 40)]).unwrap();
        assert!(disp > 0 && (disp as i64) < ui.draw_ops());
        let frame_d = ui.rgba_rows(0, 200);
        ui.paint();
        let frame_b = ui.rgba_rows(0, 200);
        assert_eq!(frame_d[..320 * 40 * 4], frame_b[..320 * 40 * 4]);
        assert_eq!(frame_d[320 * 40 * 4..], frame_a[320 * 40 * 4..]);
        assert!(matches!(
            ui.paint_dirty(&[(0, 0, 100, 100), (50, 50, 100, 100)]),
            Err(Error::DirtyRects)));
        assert_eq!(ui.rgba_rows(0, 200), frame_b);
        assert!(ui.paint_region(0, 0, 320, 200).unwrap() > 0);
        assert!(matches!(ui.paint_region(0, 0, 0, 9),
                         Err(Error::DirtyRects)));
        // Host contract v2 seam
        ui.host_seam_reset();
        assert_eq!(ui.fullscreen_request(true, -1),
                   host_status::UNSUPPORTED);
        assert_eq!(ui.file_dialog_request(
                       false, false, "", "", "", ""),
                   host_status::UNSUPPORTED);
        assert_eq!(ui.host_caps_set(31), 31);
        ui.outputs_reset();
        assert_eq!(ui.output_add(1, 0, 0, 1920, 1080, 1000), 0);
        assert_eq!(ui.output_add(2, 1920, 0, 1280, 1024, 1250), 0);
        assert_eq!(ui.output_flags(1, true, true), 0);
        assert_eq!(ui.output_name_set(2, "DP-1"), 0);
        let outs = ui.outputs();
        assert_eq!(outs.len(), 2);
        assert!(outs[0].primary && outs[0].current);
        assert_eq!(outs[1].name, "DP-1");
        assert_eq!(outs[1].scale(), 1.25);
        assert_eq!(ui.output_at(2000, 10), 2);
        assert_eq!(ui.output_pick(1800, 0, 400, 400), 2);
        assert_eq!(ui.placement_report(&WindowPlacement {
            x: 1900, y: 10, w: 800, h: 600,
            has_position: true, output_id: -1,
            scale_milli: 1250, fullscreen: false,
        }), 0);
        assert_eq!(ui.window_output(), 2);
        let fs = ui.fullscreen_request(true, 2);
        assert!(fs > 0);
        assert_eq!(ui.fullscreen_state(),
                   FullscreenState::PendingEnter);
        assert_eq!(ui.fullscreen_pending(), Some((true, 2)));
        assert_eq!(ui.fullscreen_request(true, 2), 0);
        assert_eq!(ui.fullscreen_report(true, 2), 0);
        assert_eq!(ui.fullscreen_state(),
                   FullscreenState::Fullscreen);
        assert_eq!(ui.fullscreen_output(), 2);
        let dlg = ui.file_dialog_request(
            false, true, "Open", "/tmp", "",
            "Images|*.png;*.jpg|Text|*.txt");
        assert!(dlg > 0);
        assert_eq!(ui.file_dialog_result_code(),
                   host_status::BUSY);
        let pending = ui.file_dialog_pending().unwrap();
        assert_eq!(pending.id, dlg);
        assert!(pending.multiple && !pending.save);
        assert_eq!(pending.filters,
                   "Images|*.png;*.jpg|Text|*.txt");
        assert_eq!(ui.file_dialog_path_add("/tmp/a.png"), 1);
        assert_eq!(ui.file_dialog_path_add("/tmp/b.jpg"), 2);
        assert_eq!(ui.file_dialog_result(
                       dlg + 99, host_status::OK), 0);
        assert_eq!(ui.file_dialog_result(
                       dlg, host_status::OK), 1);
        assert_eq!(ui.file_dialog_result_paths(),
                   vec!["/tmp/a.png", "/tmp/b.jpg"]);
        assert_eq!(ui.file_dialog_request(
                       false, false, "", "", "", ""),
                   host_status::BUSY);
        assert_eq!(ui.file_dialog_clear(), 0);
        let dlg2 = ui.file_dialog_request(
            true, false, "Save", "", "out.txt", "");
        assert!(dlg2 > dlg);
        assert_eq!(ui.file_dialog_result(
                       dlg2, host_status::CANCELLED), 1);
        assert!(ui.file_dialog_result_paths().is_empty());
        assert_eq!(ui.file_dialog_clear(), 0);
        ui.host_seam_reset();
    }
}
