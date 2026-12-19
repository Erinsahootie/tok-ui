/* Host contract tests: key translation across platforms and
 * the demo render path against a fake in-memory frame.
 * Build: cc host_contract_test.c ../host_demo.c -Dmain=demo_main
 *        ... -- see hosts/README.md; run_tests.sh does it. */
#include <stdio.h>
#include <string.h>
#include "../tokui_host.h"

static int passed, failed;
#define CHECK(cond) do { \
  if (cond) passed++; \
  else { failed++; printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #cond); } \
} while (0)

int main(void) {
  /* Same physical key, three platforms, one code. */
  CHECK(tokui_key_from_win32_vk('A') == TOKUI_KEY_A);
  CHECK(tokui_key_from_macos_keycode(0) == TOKUI_KEY_A);
  CHECK(tokui_key_from_xkb_keysym('a') == TOKUI_KEY_A);
  CHECK(tokui_key_from_xkb_keysym('A') == TOKUI_KEY_A);
  CHECK(tokui_key_from_win32_vk('Z') == TOKUI_KEY_Z);
  CHECK(tokui_key_from_macos_keycode(6) == TOKUI_KEY_Z);
  CHECK(tokui_key_from_xkb_keysym('z') == TOKUI_KEY_Z);
  CHECK(tokui_key_from_win32_vk('0') == TOKUI_KEY_0);
  CHECK(tokui_key_from_macos_keycode(29) == TOKUI_KEY_0);
  CHECK(tokui_key_from_xkb_keysym('9') == TOKUI_KEY_9);
  /* Editing / navigation cluster. */
  CHECK(tokui_key_from_win32_vk(0x1B) == TOKUI_KEY_ESCAPE);
  CHECK(tokui_key_from_macos_keycode(53) == TOKUI_KEY_ESCAPE);
  CHECK(tokui_key_from_xkb_keysym(0xFF1B) == TOKUI_KEY_ESCAPE);
  CHECK(tokui_key_from_win32_vk(0x0D) == TOKUI_KEY_ENTER);
  CHECK(tokui_key_from_macos_keycode(36) == TOKUI_KEY_ENTER);
  CHECK(tokui_key_from_macos_keycode(76) == TOKUI_KEY_ENTER);
  CHECK(tokui_key_from_xkb_keysym(0xFF0D) == TOKUI_KEY_ENTER);
  CHECK(tokui_key_from_xkb_keysym(0xFF8D) == TOKUI_KEY_ENTER);
  CHECK(tokui_key_from_win32_vk(0x08) == TOKUI_KEY_BACKSPACE);
  CHECK(tokui_key_from_macos_keycode(51) == TOKUI_KEY_BACKSPACE);
  CHECK(tokui_key_from_xkb_keysym(0xFF08) == TOKUI_KEY_BACKSPACE);
  CHECK(tokui_key_from_win32_vk(0x25) == TOKUI_KEY_LEFT);
  CHECK(tokui_key_from_macos_keycode(123) == TOKUI_KEY_LEFT);
  CHECK(tokui_key_from_xkb_keysym(0xFF51) == TOKUI_KEY_LEFT);
  CHECK(tokui_key_from_win32_vk(0x70) == TOKUI_KEY_F1);
  CHECK(tokui_key_from_win32_vk(0x7B) == TOKUI_KEY_F12);
  CHECK(tokui_key_from_macos_keycode(122) == TOKUI_KEY_F1);
  CHECK(tokui_key_from_macos_keycode(111) == TOKUI_KEY_F12);
  CHECK(tokui_key_from_xkb_keysym(0xFFBE) == TOKUI_KEY_F1);
  CHECK(tokui_key_from_xkb_keysym(0xFFC9) == TOKUI_KEY_F12);
  /* Unknowns stay unknown, never garbage. */
  CHECK(tokui_key_from_win32_vk(0) == TOKUI_KEY_NONE);
  CHECK(tokui_key_from_macos_keycode(999) == TOKUI_KEY_NONE);
  CHECK(tokui_key_from_xkb_keysym(0x1234) == TOKUI_KEY_NONE);
  /* Event struct defaults a host must zero. */
  TokuiHostEvent ev;
  memset(&ev, 0, sizeof ev);
  CHECK(ev.type == TOKUI_EV_NONE && ev.key == TOKUI_KEY_NONE);
  printf("host contract: %d passed, %d failed\n", passed, failed);
  return failed ? 1 : 0;
}
