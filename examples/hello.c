/* tokui C embedding example: compile a component in-process,
 * paint it, write a PPM. Build against an installed tok-ui:
 *   cc hello.c -o hello $(pkg-config --cflags --libs tokui)
 * or from the source tree after `bash build.sh lib`:
 *   cc hello.c -I.. -L.. -ltokui -lm -o hello
 */
#include <stdio.h>
#include <string.h>
#include "tokui.h"

static const char *SRC =
  "window \"hello\" {\n"
  "  col gap=3 pad=4 grow=1 {\n"
  "    heading \"hello from C\"\n"
  "    label \"compiled and painted in-process by libtokui\"\n"
  "    button \"Primary\" primary\n"
  "  }\n"
  "}\n";

/* main: program entry point. */
int main(void) {
  tokui_init();
  printf("tokui %.*s (packed %ld)\n",
         (int)tokui_version_len(),
         (const char *)tokui_version_addr(),
         tokui_version());
  long st = tokui_compile(SRC, (long)strlen(SRC),
                          "hello.tui", 9, 480, 320);
  if (st != 0) {
    printf("compile error line %ld: %.*s\n", tokui_error_line(),
           (int)tokui_error_len(),
           (const char *)tokui_error_addr());
    return 1;
  }
  printf("nodes %ld, draw ops %ld, arena %ld bytes\n",
         tokui_nodes(), tokui_draw_ops(), tokui_arena_used());
  tokui_paint();
  long n = tokui_ppm();
  FILE *f = fopen("hello.ppm", "wb");
  if (!f) { perror("hello.ppm"); return 1; }
  fwrite((const void *)tokui_out_addr(), 1, (size_t)n, f);
  fclose(f);
  printf("wrote hello.ppm (%ld bytes)\n", n);
  return 0;
}
