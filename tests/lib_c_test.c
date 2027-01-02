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
/* check: records one test check result. */
static void check(const char *name, int ok) {
    if (ok) passed++;
    else { failed++; fprintf(stderr, "libctest FAIL %s\n", name); }
}
/* out_has: reports whether the output buffer contains text. */
static int out_has(const char *needle, long n) {
    const char *buf = (const char *)tokui_out_addr();
    long m = (long)strlen(needle);
    for (long i = 0; i + m <= n; i++)
        if (memcmp(buf + i, needle, (size_t)m) == 0) return 1;
    return 0;
}

/* Host glyph provider callback fixture: supplies a
 * solid 10x20 bitmap for U+4E2D, declines the rest. */
static unsigned char prov_alpha[200];
/* test_glyph_provider: returns the test glyph provider. */
static tokui_i64 test_glyph_provider(void *ctx, tokui_i64 cp,
                                     tokui_i64 scale,
                                     tokui_glyph_bitmap *out) {
    long *calls = (long *)ctx;
    (*calls)++;
    if (cp != 0x4E2D || scale != 2) return 0;
    memset(prov_alpha, 255, sizeof(prov_alpha));
    out->w = 10; out->h = 20; out->dx = 1; out->dy = 0;
    out->alpha = prov_alpha;
    return 1;
}

/* main: program entry point. */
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

    /* Round 5: PNG decode + image table through the C ABI */
    const char *png_src =
        "window \"P\" { col {"
        " image \"examples/round5-art.png\" w=192 h=128 fit=fill"
        " image \"examples/round5-art.png\" w=96 h=64"
        " fit=fill scale=nearest } }";
    st = tokui_compile(png_src, (long)strlen(png_src),
                       "png.tui", 7, 320, 320);
    check("png-compile", st == 0);
    check("png-image-table", tokui_images() == 1
          && tokui_image_w(0) == 96 && tokui_image_h(0) == 64
          && tokui_image_alpha(0) == 1
          && tokui_image_w(1) == -1 && tokui_image_alpha(-1) == -1);
    n = tokui_draw_json();
    check("png-scale-filters",
          out_has("\"scale\":\"bilinear\"", n)
          && out_has("\"scale\":\"nearest\"", n));
    tokui_paint();
    check("png-paint", tokui_ppm() > 1000);
    st = tokui_compile(src, (long)strlen(src), "c.tui", 5, 320, 200);
    check("png-host-survives", st == 0 && tokui_images() == 0);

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
          tokui_hit_x() == 285 && tokui_hit_y() == 4 &&
          tokui_hit_w() == 31 && tokui_hit_h() == 33);
    check("hit-control-min",
          tokui_hit_test(236, 20) == 1 &&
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

    /* Round 4: momentum + clipboard/edit + IME */
    const char *r4_src =
        "col pad=0 gap=0 { scroll h=100 id=feed { col pad=0 gap=0 {"
        " button \"r0\" h=26 button \"r1\" h=26 button \"r2\" h=26"
        " button \"r3\" h=26 button \"r4\" h=26 button \"r5\" h=26"
        " button \"r6\" h=26 button \"r7\" h=26 } }"
        " input value=\"hello world\" id=who caret=5"
        " sel-start=0 sel-end=5 }";
    st = tokui_compile(r4_src, (long)strlen(r4_src),
                       "r4.tui", 8, 400, 300);
    check("r4-fling", st == 0 &&
          tokui_scroll_fling("feed", 4, 1200) == 1 &&
          tokui_scroll_flinging("feed", 4) == 1 &&
          tokui_scroll_tick("feed", 4, 16) > 0 &&
          tokui_scroll_stop("feed", 4) == 1 &&
          tokui_scroll_flinging("feed", 4) == 0);
    tokui_scroll_to("feed", 4, 0);
    tokui_scroll_drag("feed", 4, 90);
    check("r8-overscroll", tokui_scroll_overscroll("feed", 4) < 0 &&
          tokui_scroll_y("feed", 4) == 0 &&
          tokui_scroll_release("feed", 4) == 1 &&
          tokui_scroll_flinging("feed", 4) == 1);
    for (int i = 0; i < 60; i++) tokui_scroll_tick("feed", 4, 16);
    check("r8-spring-settles",
          tokui_scroll_overscroll("feed", 4) == 0 &&
          tokui_scroll_flinging("feed", 4) == 0);
    check("r4-edit", tokui_edit_copy("who", 3) == 5 &&
          tokui_clipboard_len() == 5 &&
          tokui_edit_cut("who", 3) == 5 &&
          tokui_value_len("who", 3) == 6 &&
          tokui_edit_paste("who", 3) == 5 &&
          tokui_value_len("who", 3) == 11);
    check("r4-ime", tokui_ime_update("who", 3, "ni", 2) == 1 &&
          tokui_ime_active("who", 3) == 1 &&
          tokui_ime_len() == 2 &&
          tokui_ime_commit("who", 3, "", 0) == 7 &&
          tokui_ime_active("who", 3) == 0);

    /* Round 13: CPU region repaint over the C ABI */
    {
        const char *da = "col pad=0 gap=0 { label \"AAAA\" w=200 h=40"
                         " button \"Go\" w=100 h=40 }";
        const char *db = "col pad=0 gap=0 { label \"BBBB\" w=200 h=40"
                         " button \"Stop\" w=100 h=40 }";
        st = tokui_compile(da, (long)strlen(da), "d.tui", 5, 320, 200);
        tokui_paint();
        long na = tokui_rgba_rows(0, 200);
        static unsigned char fa[320 * 200 * 4];
        memcpy(fa, (void *)(uintptr_t)tokui_out_addr(), na);
        st = tokui_compile(db, (long)strlen(db), "d.tui", 5, 320, 200);
        check("r13-dirty-empty-noop", st == 0 &&
              tokui_dirty_count() == 0 && tokui_paint_dirty() == 0);
        check("r13-dirty-add", tokui_dirty_add(0, 0, 0, 10) == 0 &&
              tokui_dirty_add(0, 0, 200, 40) == 1 &&
              tokui_dirty_count() == 1);
        long disp = tokui_paint_dirty();
        check("r13-dirty-dispatches", disp > 0 &&
              disp < tokui_draw_ops());
        long nd = tokui_rgba_rows(0, 200);
        static unsigned char fd[320 * 200 * 4];
        memcpy(fd, (void *)(uintptr_t)tokui_out_addr(), nd);
        tokui_paint();
        long nb = tokui_rgba_rows(0, 200);
        const unsigned char *fb =
            (const unsigned char *)(uintptr_t)tokui_out_addr();
        check("r13-dirty-region-eq-full",
              memcmp(fd, fb, 320 * 40 * 4) == 0 &&
              memcmp(fd + 320 * 40 * 4, fa + 320 * 40 * 4,
                     320 * 160 * 4) == 0 && nb == nd);
        tokui_dirty_reset();
        tokui_dirty_add(0, 0, 100, 100);
        tokui_dirty_add(50, 50, 100, 100);
        check("r13-dirty-overlap-error", tokui_paint_dirty() == -1);
        check("r13-paint-region",
              tokui_paint_region(0, 0, 320, 200) > 0 &&
              tokui_paint_region(0, 0, 0, 9) == -1);
    }

    /* Round 23/24: GIF totals + a11y tree via C ABI */
    {
        const char *gif_src =
            "window \"G\" { col { image "
            "\"examples/round23-art.gif\" w=96 h=96"
            " fit=fill } }";
        tokui_set_time(500);
        st = tokui_compile(gif_src, (long)strlen(gif_src),
                           "gif.tui", 7, 320, 240);
        check("r23-gif-table", st == 0
              && tokui_image_frames(0) == 4
              && tokui_image_duration(0) == 1000
              && tokui_image_loop(0) == 0
              && tokui_image_loop(9) == -2);
        /* Round 25: APNG totals on the same clock seam */
        const char *apng_src =
            "window \"P\" { col { image "
            "\"examples/round25-art.png\" w=96 h=96"
            " fit=fill } }";
        tokui_set_time(500);
        st = tokui_compile(apng_src,
                           (long)strlen(apng_src),
                           "apng.tui", 8, 320, 240);
        check("r25-apng-table", st == 0
              && tokui_image_frames(0) == 4
              && tokui_image_duration(0) == 1000
              && tokui_image_loop(0) == 0);
        /* Round 26: colour seam queries */
        const char *cm_src =
            "window \"C\" { col { image "
            "\"examples/round26-linear.png\" w=96 h=96"
            " fit=fill } }";
        st = tokui_compile(cm_src, (long)strlen(cm_src),
                           "colour.tui", 10, 320, 240);
        check("r26-colour-table", st == 0
              && tokui_image_colour(0) == 2
              && tokui_image_gamma(0) == 1000
              && tokui_image_intent(0) == -1
              && tokui_image_colour(9) == -1
              && tokui_image_intent(9) == -2);
        /* Round 27: ICC matrix profile applied */
        const char *icc_src =
            "window \"I\" { col { image"
            " \"examples/round27-p3icc.png\" w=96 h=96"
            " fit=fill } }";
        st = tokui_compile(icc_src, (long)strlen(icc_src),
                           "icc.tui", 7, 320, 240);
        check("r27-icc-table", st == 0
              && tokui_image_colour(0) == 4
              && tokui_image_intent(0) == 0);
        /* Round 28: live advance without recompile */
        tokui_set_time(0);
        const char *g_src =
            "window \"G\" { col { image"
            " \"examples/round23-art.gif\" w=96 h=96"
            " fit=fill } }";
        st = tokui_compile(g_src, (long)strlen(g_src),
                           "gif.tui", 7, 320, 240);
        check("r28-gif-frame0", st == 0
              && tokui_image_frame(0) == 0
              && tokui_image_frame(9) == -1);
        tokui_set_time(500);
        check("r28-gif-advance",
              tokui_image_frame(0) == 2);
        tokui_set_time(1250);
        check("r28-gif-wrap", tokui_image_frame(0) == 1);
        tokui_set_time(100);
        check("r28-gif-back", tokui_image_frame(0) == 0);
        tokui_set_time(0);
        const char *a_src =
            "window \"A\" { col { button \"Open\""
            " id=open checkbox \"Wi-Fi\" on } }";
        st = tokui_compile(a_src, (long)strlen(a_src),
                           "a11y.tui", 8, 320, 240);
        n = tokui_a11y_json();
        check("r24-a11y-json", st == 0 && n > 100
              && out_has("\"role\":\"button\"", n)
              && out_has("\"checked\":true", n));
        check("r23-still-defaults",
              tokui_image_frames(0) == -1);
    }

    /* Round 29/30: text seam + live events */
    {
        const char *cjk = "中文";
        const char *heb = "שלום";
        check("r29-cells", tokui_text_cells("hello", 5) == 5
              && tokui_text_cells(cjk, (long)strlen(cjk)) == 4);
        check("r29-dir", tokui_text_dir("hello", 5) == 0
              && tokui_text_dir(heb, (long)strlen(heb)) == 1);
        const char *ev_src =
            "col pad=0 gap=0 { label \"Ready\" live=polite"
            " id=st list id=todo { item \"Alpha\" id=a"
            " draggable dropzone drag-type=card }"
            " panel id=bin dropzone accept=card h=80"
            " { label \"bin\" } }";
        st = tokui_compile(ev_src, (long)strlen(ev_src),
                           "ev.tui", 6, 500, 400);
        check("r30-events", st == 0
              && tokui_event_count() == 0
              && tokui_drag_begin("a", 1, 30, 30) == 1
              && tokui_drag_move(30, 120) == 1
              && tokui_drag_drop() == 1
              && tokui_event_count() == 3
              && tokui_event_seq(2) > tokui_event_seq(0));
        tokui_event_clear();
        check("r30-announce",
              tokui_announce("st", 2, "Saved", 5) == 1
              && tokui_live_assertive() == 0
              && tokui_event_count() == 1);
    }

    /* Round 31: WebP image format seam */
    {
        const char *wsrc =
            "window \"W\" { image"
            " \"examples/round31-art.webp\" w=96 h=96 }";
        st = tokui_compile(wsrc, (long)strlen(wsrc),
                           "r31.tui", 7, 320, 240);
        check("r31-webp-format", st == 0
              && tokui_images() == 1
              && tokui_image_format(0) == 5
              && tokui_image_format_name_len(0) == 4
              && memcmp((const char *)(uintptr_t)
                        tokui_image_format_name_addr(0),
                        "webp", 4) == 0
              && tokui_image_format(9) == -1);
    }
    /* Round 32: bridge JSON + actions in */
    {
        const char *bsrc =
            "window \"B\" { col { button \"Open\" id=go"
            " checkbox \"Wi-Fi\" on id=wifi"
            " slider 40 id=vol } }";
        st = tokui_compile(bsrc, (long)strlen(bsrc),
                           "r32.tui", 7, 800, 520);
        long blen = tokui_a11y_bridge_json("atspi", 5);
        const char *bjson = (const char *)(uintptr_t)
            tokui_out_addr();
        check("r32-bridge-atspi", st == 0 && blen > 0
              && strstr(bjson, "tok-ui-a11y-bridge")
              && strstr(bjson, "push button")
              && strstr(bjson, "check box"));
        check("r32-platform-role",
              tokui_a11y_platform_role_len("button", 6,
                                           "uia", 3) == 6
              && memcmp((const char *)(uintptr_t)
                        tokui_a11y_platform_role_addr(
                            "button", 6, "uia", 3),
                        "Button", 6) == 0);
        tokui_event_clear();
        check("r32-action-press",
              tokui_a11y_action("go", 2, "press", 5) == 1
              && tokui_event_count() == 1);
        check("r32-action-toggle-slider",
              tokui_a11y_action("wifi", 4, "toggle", 6) == 1
              && tokui_a11y_action("vol", 3,
                                   "increment", 9) == 1
              && tokui_a11y_set_value("vol", 3, "95", 2) == 1
              && tokui_a11y_action("nope", 4, "press", 5) == 0
              && tokui_a11y_action("go", 2, "toggle", 6) == 0);
    }

    /* Round 33/34: glyphs, shaping seam, animated WebP */
    {
        const char *cafe = "Caf\xc3\xa9";
        check("r33-glyph-supported",
              tokui_glyph_supported(233) == 1
              && tokui_glyph_supported(8364) == 1
              && tokui_glyph_supported(937) == 1
              && tokui_glyph_supported(1046) == 1
              && tokui_text_missing(cafe,
                                    (long)strlen(cafe)) == 0);
        long slen = tokui_text_shape("fi", 2);
        const char *sjson = (const char *)(uintptr_t)
            tokui_out_addr();
        check("r33-shape-json", slen > 0
              && strstr(sjson, "tok-ui-shape")
              && strstr(sjson, "\"ligature\":true"));
        const char *asrc =
            "window \"W\" { image"
            " \"examples/round34-art.webp\" w=96 h=96 }";
        tokui_set_time(0);
        st = tokui_compile(asrc, (long)strlen(asrc),
                           "r34.tui", 7, 320, 240);
        check("r34-webp-anim", st == 0
              && tokui_image_format(0) == 7
              && tokui_image_frames(0) == 4
              && tokui_image_duration(0) == 1000
              && tokui_image_frame(0) == 0);
        tokui_set_time(750);
        check("r34-webp-anim-advance",
              tokui_image_frame(0) == 3);
        tokui_set_time(0);
        /* Round 35/36: Greek/Cyrillic + OpenType */
        check("r35-glyphs",
              tokui_glyph_supported(913) == 1
              && tokui_glyph_supported(1103) == 1
              && tokui_glyph_supported(0x4E2D) == 0);
        /* Armenian + Georgian glyphs */
        check("arm-geo-glyphs",
              tokui_glyph_supported(0x531) == 1
              && tokui_glyph_supported(0x587) == 1
              && tokui_glyph_supported(0x10D0) == 1
              && tokui_glyph_supported(0x1C90) == 1
              && tokui_glyph_supported(0x10F1) == 0);
        /* Hebrew glyphs */
        check("hebrew-glyphs",
              tokui_glyph_supported(0x5D0) == 1
              && tokui_glyph_supported(0x5EA) == 1
              && tokui_glyph_supported(0x5EB) == 0);
        check("r36-ot",
              tokui_ot_feature_supported("liga", 4) == 1
              && tokui_ot_feature_supported("zzzz", 4) == 0
              && tokui_text_kern(65, 86) == -90);
        long olen = tokui_text_ot("ffi 1/2", 7,
                                  "frac", 4);
        const char *ojson = (const char *)(uintptr_t)
            tokui_out_addr();
        check("r36-ot-plan", olen > 0
              && strstr(ojson, "tok-ui-ot")
              && strstr(ojson, "\"feature\":\"liga\"")
              && strstr(ojson, "\"subst\":189"));
    }

    /* live interaction wiring through the C ABI */
    {
        const char *live_src =
            "col pad=0 gap=0 { button \"Save\" id=save h=36"
            " input id=who value=\"hi\" h=36"
            " dialog \"Prefs\" id=prefs { label \"x\" } }";
        st = tokui_compile(live_src, (long)strlen(live_src),
                           "live.tui", 8, 400, 400);
        check("live-pointer", st == 0 &&
              tokui_pointer_move(50, 18) == 1 &&
              tokui_hover_id_len() == 4 &&
              tokui_pointer_down(50, 54) == 1 &&
              tokui_pressed_id_len() == 3 &&
              tokui_focused_id_len() == 3 &&
              tokui_pointer_up(50, 54) == 1 &&
              tokui_pressed_id_len() == 0 &&
              tokui_focus_advance(1) == 0 &&
              tokui_focus_set_id("who", 3) == 1);
        check("live-overlay-escape",
              tokui_overlay_open("prefs", 5) == 1 &&
              tokui_overlay_is_open("prefs", 5) == 1 &&
              tokui_overlay_count() == 1 &&
              tokui_escape() == 1 &&
              tokui_last_escape_len() == 5 &&
              tokui_overlay_is_open("prefs", 5) == 0 &&
              tokui_escape() == 0);
        tokui_accel_clear();
        check("live-accel",
              tokui_accel_register("Shift+Ctrl+S", 12,
                                   "save", 4) == 1 &&
              tokui_accel_register("ctrl+shift+s", 12,
                                   "other", 5) == -1 &&
              tokui_accel_dispatch("ctrl+shift+s", 12) == 1 &&
              tokui_accel_action_len() == 4 &&
              tokui_key("tab", 3) == 3 &&
              tokui_accel_unregister("ctrl+shift+s", 12) == 1 &&
              tokui_accel_count() == 0);
    }

    /* overlay portal through the C ABI */
    {
        const char *portal_src =
            "col pad=0 gap=0 { button \"Info\" id=info h=36"
            " popover \"Details\" id=pop for=info"
            " side=bottom { label \"Anchored\" }"
            " select id=theme h=36 { item \"Dark\" sel"
            " item \"Light\" value=light }"
            " dialog \"Confirm\" id=confirm modal"
            " { button \"Cancel\" id=cancel } }";
        st = tokui_compile(portal_src,
                           (long)strlen(portal_src),
                           "portal.tui", 10, 400, 400);
        check("portal-popover", st == 0 &&
              tokui_popover_open("pop", 3) == 0 &&
              tokui_popover_side("pop", 3) == 1 &&
              tokui_popover_toggle("pop", 3) == 1 &&
              tokui_popover_open("pop", 3) == 1 &&
              tokui_escape() == 1 &&
              tokui_popover_open("pop", 3) == 0);
        st = tokui_compile(
            "window \"D\" { row pad=0 gap=0 grow=1 {"
            " panel inset w=200 drawer-under=600 id=side"
            " { label \"Nav\" } col grow=1 { label \"Main\" } } }",
            (long)strlen("window \"D\" { row pad=0 gap=0 grow=1 { panel inset w=200 drawer-under=600 id=side { label \"Nav\" } col grow=1 { label \"Main\" } } }"), "drawer.tui", 10, 390, 700);
        check("resp-drawer", st == 0 &&
              tokui_drawer_open("side", 4) == 0 &&
              tokui_drawer_toggle("side", 4) == 1 &&
              tokui_drawer_open("side", 4) == 1 &&
              tokui_escape() == 1 &&
              tokui_drawer_open("side", 4) == 0);
        st = tokui_compile(portal_src,
                           (long)strlen(portal_src),
                           "portal.tui", 10, 400, 400);
        check("portal-select", tokui_select_open("theme", 5) == 0 &&
              tokui_select_index("theme", 5) == 0 &&
              tokui_select_pick("theme", 5, 1) == 1 &&
              tokui_select_value_len("theme", 5) == 5 &&
              tokui_select_pick("theme", 5, 9) == 0 &&
              tokui_select_pick_value("theme", 5, "Dark", 4) == 1);
        check("portal-modal", tokui_modal_id_len() == 7 &&
              tokui_focus_count() == 1 &&
              tokui_escape() == 1 &&
              tokui_modal_id_len() == 0);
    }

    /* transitions, effects and reduced motion */
    {
        check("fx-reduced-api",
              tokui_reduced_motion(2) == 0
              && tokui_reduced_motion_id() == 0
              && tokui_reduced_motion(1) == 1
              && tokui_reduced_motion_id() == 1
              && tokui_token((const unsigned char *)
                              "reduced-motion", 14, 0) == 1
              && tokui_reduced_motion_id() == 0);
        const char *anim_src =
            "col pad=0 gap=0 { spinner w=48 h=48"
            " progress w=300 }";
        tokui_set_time(0);
        tokui_reduced_motion(1);
        st = tokui_compile(anim_src, (long)strlen(anim_src),
                           "fx.tui", 6, 400, 120);
        tokui_set_time(500);
        n = tokui_draw_json();
        check("fx-reduced-rest",
              st == 0 && out_has("\"partial\":1090", n));
        tokui_reduced_motion(0);
        n = tokui_draw_json();
        check("fx-reduced-resume",
              out_has("\"partial\":1315", n));
        const char *fx_src =
            "col pad=2 gap=2 align=start {"
            " button \"Save\" transition=200 ease=linear"
            " w=120 h=36"
            " panel w=200 h=90 opacity=50 shadow=12"
            " gradient=#2563EB-#0F766E"
            " { label \"Gradient\" } }";
        tokui_set_time(0);
        st = tokui_compile(fx_src, (long)strlen(fx_src),
                           "fx.tui", 6, 400, 300);
        n = tokui_scene_json();
        check("fx-effects-scene",
              st == 0 && out_has("\"op\":\"shadow\"", n)
              && out_has("\"blur\":12", n)
              && out_has("\"alpha\":127", n)
              && out_has("\"gradient\":{\"to\":\"#0F766E\","
                         "\"dir\":\"vertical\"}", n));
        n = tokui_draw_json();
        check("fx-effects-draw-lowering",
              out_has("#05070A07", n)
              && out_has("#2563E97F", n)
              && !out_has("\"op\":\"shadow\"", n)
              && !out_has("gradient", n));
        tokui_reduced_motion(0);
        tokui_set_time(0);
    }


    /* Grapheme caret/edit + host glyph provider */
    {
        const char *fam = "\xf0\x9f\x91\xa8\xe2\x80\x8d"
                          "\xf0\x9f\x91\xa9\xe2\x80\x8d"
                          "\xf0\x9f\x91\xa7x";
        check("gr-queries",
              tokui_text_graphemes(fam, (long)strlen(fam)) == 2
              && tokui_text_cells(fam, (long)strlen(fam)) == 3
              && tokui_text_grapheme_next(fam,
                     (long)strlen(fam), 0) == 18
              && tokui_text_grapheme_prev(fam,
                     (long)strlen(fam), 19) == 18
              && tokui_text_grapheme_snap("e\xcc\x81x", 4, 1) == 0);
        const char *gsrc =
            "col pad=0 gap=0 { input id=who w=400"
            " value=\"e\xcc\x81\xe4\xb8\xadx\" }";
        st = tokui_compile(gsrc, (long)strlen(gsrc),
                           "gr.tui", 6, 400, 100);
        check("gr-caret-move-delete", st == 0
              && tokui_caret_set("who", 3, 1, -1, -1) == 1
              && tokui_caret("who", 3) == 0
              && tokui_caret_move("who", 3, 1) == 3
              && tokui_caret_move("who", 3, 1) == 6
              && tokui_edit_backspace("who", 3) == 3
              && tokui_value_len("who", 3) == 4
              && tokui_edit_delete("who", 3) == 3
              && tokui_value_len("who", 3) == 3);
        tokui_glyph_provider_clear();
        const char *psrc =
            "col pad=0 gap=0 { label \"\xe4\xb8\xad\""
            " nowrap w=100 }";
        st = tokui_compile(psrc, (long)strlen(psrc),
                           "prov.tui", 8, 200, 100);
        long calls = 0;
        check("prov-missing-list", st == 0
              && tokui_missing_glyph_count() == 1
              && tokui_missing_glyph_cp(0) == 0x4E2D
              && tokui_missing_glyph_scale(0) == 2
              && tokui_glyph_provider_misses() >= 1
              && tokui_glyph_provider_hits() == 0);
        check("prov-fill-missing-callback",
              tokui_glyph_provider_fill_missing(
                  test_glyph_provider, &calls) == 1
              && calls == 1
              && tokui_glyph_provider_has(0x4E2D, 2) == 1
              && tokui_glyph_provider_hits() >= 1
              && tokui_text_missing("\xe4\xb8\xad", 3) == 0
              && tokui_missing_glyph_count() == 0);
        n = tokui_draw_json();
        check("prov-paints-host-ink",
              out_has("\"w\":10,\"h\":20,\"x\":1", n));
        long hits = tokui_glyph_provider_hits();
        st = tokui_compile(psrc, (long)strlen(psrc),
                           "prov.tui", 8, 200, 100);
        check("prov-cache-survives-compile", st == 0
              && tokui_glyph_provider_count() == 1
              && tokui_glyph_provider_hits() > hits);
        tokui_glyph_provider_clear();
        st = tokui_compile(psrc, (long)strlen(psrc),
                           "prov.tui", 8, 200, 100);
        check("prov-clear-placeholder-fallback", st == 0
              && tokui_glyph_provider_count() == 0
              && tokui_missing_glyph_count() == 1
              && tokui_glyph_provider_misses() >= 1);
    }

    /* host contract v2 seam through the C ABI */
    tokui_host_seam_reset();
    check("host2-unsupported-default",
          tokui_fullscreen_request(1, -1) == -1
          && tokui_file_dialog_request_full(
                 0, 0, NULL, 0, NULL, 0, NULL, 0,
                 NULL, 0) == -1
          && tokui_host_caps_set(31) == 31);
    tokui_outputs_reset();
    check("host2-outputs",
          tokui_output_add(1, 0, 0, 1920, 1080, 1000) == 0
          && tokui_output_add(2, 1920, 0, 1280, 1024,
                              1250) == 0
          && tokui_output_flags(1, 1, 1) == 0
          && tokui_output_name_set(2, "DP-1", 4) == 0
          && tokui_output_count() == 2
          && tokui_output_field(1, 5) == 1250
          && tokui_output_name_len(1) == 4
          && tokui_output_at(2000, 10) == 2
          && tokui_output_pick(1800, 0, 400, 400) == 2);
    check("host2-placement",
          tokui_placement_report(1900, 10, 800, 600, -1,
                                 1250) == 0
          && tokui_placement_flags(1, 0) == 0
          && tokui_window_output() == 2
          && tokui_placement_field(4) == 1);
    {
        long fs = tokui_fullscreen_request(1, 2);
        check("host2-fullscreen",
              fs > 0 && tokui_fullscreen_state() == 2
              && tokui_fullscreen_pending() == 1
              && tokui_fullscreen_report(1, 2) == 0
              && tokui_fullscreen_state() == 1
              && tokui_fullscreen_output() == 2
              && tokui_fullscreen_request(0, -1) > 0
              && tokui_fullscreen_state() == 3
              && tokui_fullscreen_report(0, -1) == 0);
        const char *filters = "Images|*.png;*.jpg";
        long dlg = tokui_file_dialog_request_full(
            0, 1, "Open", 4, "/tmp", 4, NULL, 0,
            filters, (long)strlen(filters));
        check("host2-dialog",
              dlg > 0
              && tokui_file_dialog_pending() == dlg
              && tokui_file_dialog_multiple() == 1
              && tokui_file_dialog_title_len() == 4
              && tokui_file_dialog_result_code() == -3
              && tokui_file_dialog_path_add(
                     "/tmp/a.png", 10) == 1
              && tokui_file_dialog_result(dlg, 0) == 1
              && tokui_file_dialog_result_count() == 1
              && tokui_file_dialog_result_path_len(0) == 10
              && tokui_file_dialog_request_full(
                     0, 0, NULL, 0, NULL, 0, NULL, 0,
                     NULL, 0) == -3
              && tokui_file_dialog_clear() == 0);
        check("host2-dialog-invalid-filter",
              tokui_file_dialog_request_full(
                  0, 0, NULL, 0, NULL, 0, NULL, 0,
                  "Bad|png", 7) == -2
              && tokui_file_dialog_pending() == 0
              && tokui_file_dialog_result_code() == -4);
    }
    tokui_host_seam_reset();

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
