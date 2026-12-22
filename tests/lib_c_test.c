/* tokui C ABI test: link tokui_lib.s (--lib object, own
 * arena) into a plain C host -- the route the rustos
 * compositor host will take. Compile from tok-ui root:
 *   tokc tokui_lib.tok --lib -o /tmp/tokui_lib
 *   clang tests/lib_c_test.c /tmp/tokui_lib.s -o /tmp/lib_c_test
 */
#include <stdio.h>
#include <string.h>
#include "../tokui.h"

static int passed = 0, failed = 0;
static void check(const char *name, int ok) {
    if (ok) passed++;
    else { failed++; fprintf(stderr, "libctest FAIL %s\n", name); }
}
static int out_has(const char *needle, long n) {
    const char *buf = (const char *)tokui_out_addr();
    long m = (long)strlen(needle);
    for (long i = 0; i + m <= n; i++)
        if (memcmp(buf + i, needle, (size_t)m) == 0) return 1;
    return 0;
}

int main(void) {
    tokui_init();
    const char *src = "window \"Cee\" { col pad=4 { label \"from C\" } }";
    long st = tokui_compile(src, (long)strlen(src), "c.tui", 5, 320, 200);
    check("compile", st == 0);
    long n = tokui_scene_json();
    check("scene", n > 100 && out_has("from C", n));
    check("draw-ops", tokui_draw_ops() > 0);
    tokui_paint();
    n = tokui_ppm();
    const char *ppm = (const char *)tokui_out_addr();
    check("ppm", n > 100 && ppm[0] == 'P' && ppm[1] == '6');

    /* error is a value; host survives */
    const char *bad = "window \"x\" {\n wobble\n}";
    st = tokui_compile(bad, (long)strlen(bad), "bad.tui", 7, 320, 200);
    check("error-status", st == 1);
    check("error-line", tokui_error_line() == 2);
    check("error-len", tokui_error_len() > 0);
    st = tokui_compile(src, (long)strlen(src), "c.tui", 5, 320, 200);
    check("host-survives", st == 0);

    /* store + in-memory composite from C */
    long scenelen = tokui_scene_json();
    check("stage", tokui_stage_scene(scenelen) == 1);
    long tdllen = tokui_draw_bin();
    check("commit", tokui_commit_staged(0, scenelen, tdllen) == 1);
    check("stored-scene-len", tokui_stored_scene_len(0) == scenelen);
    check("comp-begin", tokui_comp_begin(640, 480) == 1);
    tokui_comp_region(0, 0, 640, 480);
    check("comp-bg", tokui_comp_rect(1, 0x23232C, 255, 0, 1) == 1);
    tokui_comp_region(10, 10, 320, 200);
    check("comp-layer-stored",
          tokui_comp_layer_stored(0, "cee", 3) == 1);
    check("comp-finish", tokui_comp_finish() == 1);
    check("comp-out", tokui_comp_out_len() > 100);
    tokui_paint();
    check("comp-ppm", tokui_ppm() > 1000);

    /* hit-testing + focus order through the C ABI */
    const char *hit_src =
        "window \"T\" id=win { col pad=0 gap=0 {"
        " button \"Go\" id=go w=100 h=40"
        " input \"n\" id=name w=100 h=40 } }";
    st = tokui_compile(hit_src, (long)strlen(hit_src),
                       "hit.tui", 7, 320, 200);
    check("hit-compile", st == 0);
    check("hit-control-close",
          tokui_hit_test(300, 20) == 1 &&
          tokui_hit_control() == 3 &&
          tokui_hit_id_len() == 3 &&
          memcmp((const char *)tokui_hit_id_addr(), "win", 3) == 0 &&
          tokui_hit_kind_len() == 6 &&
          memcmp((const char *)tokui_hit_kind_addr(), "window", 6) == 0 &&
          tokui_hit_x() == 290 && tokui_hit_y() == 9 &&
          tokui_hit_w() == 21 && tokui_hit_h() == 23);
    check("hit-control-min",
          tokui_hit_test(260, 20) == 1 &&
          tokui_hit_control() == 1);
    check("hit-button",
          tokui_hit_test(20, 70) == 1 &&
          tokui_hit_control() == 0 &&
          tokui_hit_id_len() == 2 &&
          memcmp((const char *)tokui_hit_id_addr(), "go", 2) == 0 &&
          tokui_hit_kind_len() == 6 &&
          memcmp((const char *)tokui_hit_kind_addr(), "button", 6) == 0 &&
          tokui_hit_w() == 100 && tokui_hit_h() == 40 &&
          tokui_hit_depth() > 0 && tokui_hit_node() > 0);
    check("hit-input",
          tokui_hit_test(20, 110) == 1 &&
          tokui_hit_id_len() == 4 &&
          memcmp((const char *)tokui_hit_id_addr(), "name", 4) == 0);
    check("hit-miss",
          tokui_hit_test(-1, 20) == 0 &&
          tokui_hit_node() == -1 && tokui_hit_id_len() == 0 &&
          tokui_hit_kind_len() == 0);
    check("focus-order",
          tokui_focus_count() == 2 &&
          tokui_focus_id_len(0) == 2 &&
          memcmp((const char *)tokui_focus_id_addr(0), "go", 2) == 0 &&
          tokui_focus_id_len(1) == 4 &&
          memcmp((const char *)tokui_focus_id_addr(1), "name", 4) == 0 &&
          tokui_focus_kind_len(1) == 5 &&
          memcmp((const char *)tokui_focus_kind_addr(1), "input", 5) == 0 &&
          tokui_focus_node(0) > 0 &&
          tokui_focus_node(0) != tokui_focus_node(1) &&
          tokui_focus_node(2) == -1 && tokui_focus_id_len(2) == 0);
    /* Lane B keyboard navigation through the C ABI */
    check("focus-next-prev",
          tokui_focus_next(-1) == 0 && tokui_focus_next(0) == 1 &&
          tokui_focus_next(1) == 0 && tokui_focus_prev(-1) == 1 &&
          tokui_focus_prev(0) == 1 && tokui_focus_prev(1) == 0);
    check("focus-index-of-id",
          tokui_focus_index_of_id("go", 2) == 0 &&
          tokui_focus_index_of_id("name", 4) == 1 &&
          tokui_focus_index_of_id("nope", 4) == -1 &&
          tokui_focus_index_of_id("", 0) == -1);

    /* animation clock through the C ABI */
    {
        const char *anim =
            "col pad=0 gap=0 { spinner w=48 h=48 progress w=200 }";
        st = tokui_compile(anim, (long)strlen(anim), "anim.tui",
                           8, 240, 120);
        check("anim-compile", st == 0 && tokui_time() == 0);
        tokui_paint();
        n = tokui_ppm();
        long sum0 = 0;
        const unsigned char *p =
            (const unsigned char *)tokui_out_addr();
        for (long i = 0; i < n; i++) sum0 += p[i] * (i % 251 + 1);
        tokui_set_time(200);
        check("anim-time", tokui_time() == 200);
        tokui_paint();
        n = tokui_ppm();
        long sum2 = 0;
        p = (const unsigned char *)tokui_out_addr();
        for (long i = 0; i < n; i++) sum2 += p[i] * (i % 251 + 1);
        check("anim-rotates", sum2 != sum0);
        tokui_set_time(2400);
        tokui_paint();
        n = tokui_ppm();
        long sum24 = 0;
        p = (const unsigned char *)tokui_out_addr();
        for (long i = 0; i < n; i++) sum24 += p[i] * (i % 251 + 1);
        check("anim-full-cycle", sum24 == sum0);
        tokui_set_time(0);
    }

    /* Lane D scroll state through the C ABI */
    const char *scroll_src =
        "col pad=0 gap=0 { vlist h=100 row-h=25 y=50 id=vl {"
        " item \"i0\" id=i0 item \"i1\" id=i1 item \"i2\" id=i2"
        " item \"i3\" id=i3 item \"i4\" id=i4 item \"i5\" id=i5"
        " item \"i6\" id=i6 item \"i7\" id=i7 item \"i8\" id=i8"
        " item \"i9\" id=i9 } }";
    st = tokui_compile(scroll_src, (long)strlen(scroll_src),
                       "vl.tui", 6, 400, 300);
    check("scroll-compile", st == 0);
    check("scroll-state",
          tokui_scroll_max("vl", 2) == 150 &&
          tokui_scroll_y("vl", 2) == 50 &&
          tokui_scroll_content("vl", 2) == 250 &&
          tokui_scroll_max("nope", 4) == -1);
    check("scroll-hit-visible",
          tokui_hit_test(50, 10) == 1 &&
          tokui_hit_id_len() == 2 &&
          memcmp((const char *)tokui_hit_id_addr(), "i2", 2) == 0 &&
          tokui_hit_test(50, 110) == 0);
    check("scroll-to",
          tokui_scroll_to("vl", 2, 9999) == 1 &&
          tokui_scroll_y("vl", 2) == 150 &&
          tokui_scroll_to("nope", 4, 0) == 0);

    /* Round 3 host APIs through the C ABI */
    const char *r3_src =
        "col pad=0 gap=0 { button \"File\" id=filebtn"
        " contextmenu id=filemenu for=filebtn {"
        " item \"Copy\" id=copy item \"Paste\" id=paste }"
        " input value=\"hello world\" id=who"
        " split ratio=30 id=sp { panel { label \"a\" }"
        " panel { label \"b\" } } }";
    st = tokui_compile(r3_src, (long)strlen(r3_src),
                       "r3.tui", 6, 400, 400);
    check("r3-compile", st == 0);
    check("r3-menu", tokui_contextmenu_open("filemenu", 8) == 0 &&
          tokui_contextmenu_show("filemenu", 8, 40, 60) == 1 &&
          tokui_contextmenu_open("filemenu", 8) == 1 &&
          tokui_hit_test(60, 80) == 1 &&
          tokui_contextmenu_hide("filemenu", 8) == 1 &&
          tokui_contextmenu_open("who", 3) == -1);
    check("r3-caret", tokui_caret_set("who", 3, 5, 0, 5) == 1 &&
          tokui_caret("who", 3) == 5 &&
          tokui_sel_start("who", 3) == 0 &&
          tokui_sel_end("who", 3) == 5 &&
          tokui_caret_at("who", 3, 72, 54) == 5);
    check("r3-split", tokui_split_ratio("sp", 2) == 30 &&
          tokui_split_dir("sp", 2) == 0 &&
          tokui_split_set("sp", 2, 50) == 1 &&
          tokui_split_handle("sp", 2) == 196);
    const char *r3b_src =
        "col pad=0 gap=0 { scroll h=100 y=52 id=feed {"
        " col pad=0 gap=0 { button \"r0\" h=26"
        " button \"r1\" h=26 button \"r2\" h=26"
        " button \"r3\" h=26 button \"r4\" h=26"
        " button \"r5\" h=26 button \"r6\" h=26"
        " button \"r7\" h=26 } }"
        " tooltip \"hint\" delay=600 id=tip {"
        " button \"Save\" id=save }"
        " tree { tnode \"src\" id=src {"
        " tnode \"main\" id=main } }"
        " table id=tbl { row head { cell \"N\" }"
        " row { cell \"b\" } row { cell \"a\" } } }";
    st = tokui_compile(r3b_src, (long)strlen(r3b_src),
                       "r3b.tui", 7, 400, 600);
    check("r3b-compile", st == 0);
    check("r3-scroll-input",
          tokui_scroll_wheel("feed", 4, 1) == 106 &&
          tokui_scroll_drag("feed", 4, 54) == 52 &&
          tokui_scroll_by("feed", 4, 8) == 60 &&
          tokui_scroll_page("feed", 4, 1) == 108 &&
          tokui_scroll_thumb_h("feed", 4) == 46 &&
          tokui_scroll_to_thumb("feed", 4, 2) == 0 &&
          tokui_scroll_wheel("nope", 4, 1) == -1);
    tokui_set_time(1000);
    check("r3-tooltip", tokui_tooltip_visible("tip", 3) == 0 &&
          tokui_hover_begin("tip", 3) == 1 &&
          tokui_tooltip_visible("tip", 3) == 0);
    tokui_set_time(1700);
    check("r3-tooltip-elapsed",
          tokui_tooltip_visible("tip", 3) == 1 &&
          tokui_hover_end("tip", 3) == 1 &&
          tokui_tooltip_visible("tip", 3) == 0);
    tokui_set_time(0);
    check("r3-tree-table", tokui_tree_toggle("src", 3) == 1 &&
          tokui_tree_set("src", 3, 0) == 1 &&
          tokui_table_sort("tbl", 3, 0, 0) == 1 &&
          tokui_table_sort("nope", 4, 0, 0) == 0);

    /* drag-and-drop session */
    const char *drag_src =
        "col pad=0 gap=0 { list id=todo {"
        " item \"A\" id=a draggable dropzone drag-type=card"
        " drag-data=a1"
        " item \"B\" id=b draggable dropzone drag-type=card }"
        " panel id=bin dropzone accept=card h=80"
        " { label \"bin\" } }";
    st = tokui_compile(drag_src, (long)strlen(drag_src),
                       "drag.tui", 8, 500, 400);
    check("drag-begin-move-drop", st == 0 &&
          tokui_drag_begin_at(30, 10) == 1 &&
          tokui_drag_active() == 1 &&
          tokui_drag_move(30, 110) == 1 &&
          tokui_drag_target_id_len() == 3 &&
          tokui_drag_drop() == 1 &&
          tokui_drop_data_len() == 2 &&
          tokui_drag_move(0, 0) == -1);

    /* long session: arena inside the library must not grow */
    long arena0 = 0, renders = 0;
    for (int i = 0; i < 300; i++) {
        st = tokui_compile(src, (long)strlen(src), "c.tui", 5,
                           320 + (i % 5) * 16, 200);
        if (st != 0) break;
        tokui_hit_test(10, 10);
        tokui_focus_count();
        scenelen = tokui_scene_json();
        if (!tokui_stage_scene(scenelen)) break;
        tdllen = tokui_draw_bin();
        if (!tokui_commit_staged(1, scenelen, tdllen)) break;
        if (!tokui_comp_begin(960, 640)) break;
        tokui_comp_region(20, 20, tokui_viewport_w(),
                          tokui_viewport_h());
        if (!tokui_comp_layer_stored(1, "cee", 3)) break;
        if (!tokui_comp_finish()) break;
        tokui_paint();
        if (tokui_ppm() < 1000) break;
        renders++;
        if (i == 9) arena0 = tokui_arena_used();
    }
    long arena1 = tokui_arena_used();
    check("long-session-300", renders == 300);
    check("arena-stable", arena1 == arena0);
    printf("libctest long session: %ld renders, arena %ld -> %ld bytes\n",
           renders, arena0, arena1);
    printf("libctest: %d passed, %d failed\n", passed, failed);
    return failed ? 1 : 0;
}
