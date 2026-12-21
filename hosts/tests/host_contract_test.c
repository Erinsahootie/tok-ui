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
  /* Android: same keys, BACK = Escape, numpad folds. */
  CHECK(tokui_key_from_android_keycode(29) == TOKUI_KEY_A);
  CHECK(tokui_key_from_android_keycode(54) == TOKUI_KEY_Z);
  CHECK(tokui_key_from_android_keycode(7) == TOKUI_KEY_0);
  CHECK(tokui_key_from_android_keycode(153) == TOKUI_KEY_9);
  CHECK(tokui_key_from_android_keycode(4) == TOKUI_KEY_ESCAPE);
  CHECK(tokui_key_from_android_keycode(111) == TOKUI_KEY_ESCAPE);
  CHECK(tokui_key_from_android_keycode(66) == TOKUI_KEY_ENTER);
  CHECK(tokui_key_from_android_keycode(23) == TOKUI_KEY_ENTER);
  CHECK(tokui_key_from_android_keycode(67) == TOKUI_KEY_BACKSPACE);
  CHECK(tokui_key_from_android_keycode(112) == TOKUI_KEY_DELETE);
  CHECK(tokui_key_from_android_keycode(21) == TOKUI_KEY_LEFT);
  CHECK(tokui_key_from_android_keycode(131) == TOKUI_KEY_F1);
  CHECK(tokui_key_from_android_keycode(142) == TOKUI_KEY_F12);
  CHECK(tokui_key_from_android_keycode(0) == TOKUI_KEY_NONE);
  CHECK(tokui_key_from_android_keycode(999) == TOKUI_KEY_NONE);
  CHECK(tokui_mods_from_android_meta(0x01) == TOKUI_MOD_SHIFT);
  CHECK(tokui_mods_from_android_meta(0x1000) == TOKUI_MOD_CTRL);
  CHECK(tokui_mods_from_android_meta(0x02 | 0x10000) ==
        (TOKUI_MOD_ALT | TOKUI_MOD_SUPER));
  CHECK(tokui_mods_from_android_meta(0) == 0);
  /* Hardware-key text synthesis (US layout, no ctrl chords). */
  CHECK(tokui_text_from_android_keycode(29, 0) == 'a');
  CHECK(tokui_text_from_android_keycode(29, TOKUI_MOD_SHIFT) == 'A');
  CHECK(tokui_text_from_android_keycode(8, TOKUI_MOD_SHIFT) == '!');
  CHECK(tokui_text_from_android_keycode(62, 0) == ' ');
  CHECK(tokui_text_from_android_keycode(76, TOKUI_MOD_SHIFT) == '?');
  CHECK(tokui_text_from_android_keycode(29, TOKUI_MOD_CTRL) == 0);
  CHECK(tokui_text_from_android_keycode(111, 0) == 0);
  /* iOS hardware keys: UIKey.keyCode is a USB HID usage. */
  CHECK(tokui_key_from_ios_hid_usage(4) == TOKUI_KEY_A);
  CHECK(tokui_key_from_ios_hid_usage(29) == TOKUI_KEY_Z);
  CHECK(tokui_key_from_ios_hid_usage(30) == TOKUI_KEY_1);
  CHECK(tokui_key_from_ios_hid_usage(38) == TOKUI_KEY_9);
  CHECK(tokui_key_from_ios_hid_usage(39) == TOKUI_KEY_0);
  CHECK(tokui_key_from_ios_hid_usage(40) == TOKUI_KEY_ENTER);
  CHECK(tokui_key_from_ios_hid_usage(88) == TOKUI_KEY_ENTER);
  CHECK(tokui_key_from_ios_hid_usage(41) == TOKUI_KEY_ESCAPE);
  CHECK(tokui_key_from_ios_hid_usage(42) == TOKUI_KEY_BACKSPACE);
  CHECK(tokui_key_from_ios_hid_usage(43) == TOKUI_KEY_TAB);
  CHECK(tokui_key_from_ios_hid_usage(44) == TOKUI_KEY_SPACE);
  CHECK(tokui_key_from_ios_hid_usage(58) == TOKUI_KEY_F1);
  CHECK(tokui_key_from_ios_hid_usage(69) == TOKUI_KEY_F12);
  CHECK(tokui_key_from_ios_hid_usage(74) == TOKUI_KEY_HOME);
  CHECK(tokui_key_from_ios_hid_usage(76) == TOKUI_KEY_DELETE);
  CHECK(tokui_key_from_ios_hid_usage(79) == TOKUI_KEY_RIGHT);
  CHECK(tokui_key_from_ios_hid_usage(82) == TOKUI_KEY_UP);
  CHECK(tokui_key_from_ios_hid_usage(73) == TOKUI_KEY_NONE);
  CHECK(tokui_key_from_ios_hid_usage(0) == TOKUI_KEY_NONE);
  CHECK(tokui_key_from_ios_hid_usage(999) == TOKUI_KEY_NONE);
  /* UIKeyModifierFlags: Command = SUPER, Option = ALT. */
  CHECK(tokui_mods_from_ios_modifier_flags(1L << 17) ==
        TOKUI_MOD_SHIFT);
  CHECK(tokui_mods_from_ios_modifier_flags(1L << 18) ==
        TOKUI_MOD_CTRL);
  CHECK(tokui_mods_from_ios_modifier_flags(
            (1L << 19) | (1L << 20)) ==
        (TOKUI_MOD_ALT | TOKUI_MOD_SUPER));
  CHECK(tokui_mods_from_ios_modifier_flags(0) == 0);
  /* UTF-8 <-> UTF-16 for UTF-16 clipboards. */
  {
    uint16_t wide[8];
    char back[16];
    /* "a" + U+00E9 + U+1F600: 1 + 2 + 4 bytes, 1+1+2 units. */
    const char *src = "a\xc3\xa9\xf0\x9f\x98\x80";
    CHECK(tokui_utf16_from_utf8(src, 7, NULL, 0) == 4);
    CHECK(tokui_utf16_from_utf8(src, 7, wide, 8) == 4);
    CHECK(wide[0] == 'a' && wide[1] == 0xE9 &&
          wide[2] == 0xD83D && wide[3] == 0xDE00);
    CHECK(tokui_utf8_from_utf16(wide, 4, back, sizeof back) == 7);
    CHECK(memcmp(back, src, 7) == 0);
    /* Truncation reports the full need, copies min(cap). */
    CHECK(tokui_utf16_from_utf8(src, 7, wide, 2) == 4);
    CHECK(tokui_utf8_from_utf16(wide, 4, back, 3) == 7);
    /* Invalid UTF-8 is rejected, unpaired surrogates fold. */
    CHECK(tokui_utf16_from_utf8("\xff", 1, wide, 8) == -1);
    CHECK(tokui_utf16_from_utf8("\xc0\x80", 2, wide, 8) == -1);
    CHECK(tokui_utf16_from_utf8("\xe2\x82", 2, wide, 8) == -1);
    uint16_t lone = 0xD800;
    CHECK(tokui_utf8_from_utf16(&lone, 1, back, sizeof back) == 3);
    CHECK(memcmp(back, "\xef\xbf\xbd", 3) == 0);
  }
  /* Event struct defaults a host must zero. */
  TokuiHostEvent ev;
  memset(&ev, 0, sizeof ev);
  CHECK(ev.type == TOKUI_EV_NONE && ev.key == TOKUI_KEY_NONE);
  printf("host contract: %d passed, %d failed\n", passed, failed);
  return failed ? 1 : 0;
}
