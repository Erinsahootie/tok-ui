/* Native host shim for examples/settings.tok.
 *
 * The application logic is the Tok program; this shim owns
 * only the window (through hosts/linux_wayland.c,
 * tokui_host_run) and the small operating-system queries
 * Tok has no builtin for: the default configuration path,
 * reading and atomically writing that one file, and the
 * system appearance preference. No browser, no HTML.
 *
 * Tok slices cross as (ptr, len); scalar args are i64.
 *
 * Configuration path: $XDG_CONFIG_HOME/tok-ui/settings.conf
 * when XDG_CONFIG_HOME is an absolute path, otherwise
 * $HOME/.config/tok-ui/settings.conf. Writes go to a
 * temporary file in the same directory (created mode 0600,
 * parent directories mode 0700) and are renamed over the
 * target, so a failed or interrupted write never leaves a
 * truncated configuration file behind.
 *
 * System appearance: a desktop or portal integration can
 * report the preference through TOK_UI_SYSTEM_APPEARANCE
 * ("dark" or "light"). Without it this shim reports
 * "unknown" and the application applies its documented
 * fallback; it does not guess from unrelated settings.
 */
#define _POSIX_C_SOURCE 200809L
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <errno.h>
#include <fcntl.h>
#include <pwd.h>
#include <unistd.h>
#include <sys/stat.h>
#include "../hosts/tokui_host.h"

/* Tok exports (examples/settings.tok). */
extern long st_app_render(long w, long h, long rgba,
                          long stride);
/* st_app_event: host seam: handles one host event and reports whether
 * a repaint is needed. */
/* UI: host seam — window events and frame rendering. */
extern long st_app_event(long type, long x, long y,
                         long a, long b);
/* st_app_resize: host seam: records a host window resize. */
/* UI: host seam — window events and frame rendering. */
extern long st_app_resize(long w, long h);

/* st_render: host render callback: forwards to the application frame
 * renderer. */
/* UI: host seam — window events and frame rendering. */
static int st_render(void *user, uint8_t *rgba, int w,
                     int h, int stride) {
  (void)user;
  return (int)st_app_render(w, h, (long)(uintptr_t)rgba,
                            stride);
}

/* st_event: host event callback: forwards to the application event
 * handler. */
/* UI: host seam — window events and frame rendering. */
static int st_event(void *user, const TokuiHostEvent *ev) {
  (void)user;
  if (ev->type == TOKUI_EV_RESIZE)
    return (int)st_app_resize(ev->w, ev->h);
  long a = ev->button + ev->mods * 256L +
           (long)ev->key * 65536L;
  long b = ev->type == TOKUI_EV_SCROLL ? ev->dy
           : ev->type == TOKUI_EV_TEXT ? (long)ev->ch
                                       : 0;
  return (int)st_app_event(ev->type, ev->x, ev->y, a, b);
}

/* Called from Tok main. Title crosses as a slice. */
long st_host_run(const char *title, long title_len,
                 long w, long h) {
  char buf[128];
  long n = title_len < (long)sizeof buf - 1
               ? title_len
               : (long)sizeof buf - 1;
  memcpy(buf, title, (size_t)n);
  buf[n] = '\0';
  TokuiHostApp app;
  app.user = 0;
  app.render = st_render;
  app.event = st_event;
  return tokui_host_run(buf, (int)w, (int)h, &app);
}

/* st_host_quit: returns the host quit. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long st_host_quit(void) {
  tokui_host_quit();
  return 0;
}

/* st_host_minimize: minimises the host. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long st_host_minimize(void) {
  return tokui_host_minimize();
}

/* st_host_maximize_toggle: toggles the host maximize. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long st_host_maximize_toggle(void) {
  return tokui_host_maximize_toggle();
}

/* Row copy for the Tok renderer: dst is a raw host
 * buffer address, src crosses as a slice. */
long st_memcpy(long dst, const uint8_t *src, long len) {
  memcpy((void *)(uintptr_t)dst, src, (size_t)len);
  return len;
}

/* st_copy_out: appends text to the interface source being built. */
static long st_copy_out(char *buf, long cap,
                        const char *text) {
  long n = (long)strlen(text);
  if (n >= cap) return -1;
  memcpy(buf, text, (size_t)n);
  return n;
}

/* Default configuration path into buf; length, or -1
 * when no home directory can be determined. */
long st_config_path(char *buf, long cap) {
  char path[4096];
  const char *xdg = getenv("XDG_CONFIG_HOME");
  int n;
  if (xdg && xdg[0] == '/') {
    n = snprintf(path, sizeof path,
                 "%s/tok-ui/settings.conf", xdg);
  } else {
    const char *home = getenv("HOME");
    if (!home || !*home) {
      struct passwd *pw = getpwuid(getuid());
      home = pw ? pw->pw_dir : 0;
    }
    if (!home || !*home) return -1;
    n = snprintf(path, sizeof path,
                 "%s/.config/tok-ui/settings.conf", home);
  }
  if (n < 0 || n >= (int)sizeof path) return -1;
  return st_copy_out(buf, cap, path);
}

/* st_path_in: returns the path in. */
static int st_path_in(char *dst, size_t cap,
                      const char *path, long path_len) {
  if (path_len <= 0 || path_len >= (long)cap) return -1;
  memcpy(dst, path, (size_t)path_len);
  dst[path_len] = '\0';
  return 0;
}

/* st_fail: records a failure in. */
static long st_fail(char *buf, long cap, const char *what) {
  if (cap > 1)
    snprintf(buf, (size_t)cap, "%s: %s", what,
             strerror(errno));
  return -2;
}

/* Read the configuration file into buf. Returns bytes
 * read, -1 when the file does not exist, or -2 on any
 * other error (buf then holds a NUL-terminated message).
 * A file larger than the buffer is an error, never a
 * silent truncation. */
long st_config_read(const char *path, long path_len,
                    char *buf, long cap) {
  char file[4096];
  if (st_path_in(file, sizeof file, path, path_len) != 0) {
    errno = ENAMETOOLONG;
    return st_fail(buf, cap, "configuration path");
  }
  int fd = open(file, O_RDONLY);
  if (fd < 0) {
    if (errno == ENOENT) return -1;
    return st_fail(buf, cap, file);
  }
  long used = 0;
  for (;;) {
    if (used >= cap) {
      char extra;
      ssize_t r = read(fd, &extra, 1);
      close(fd);
      if (r > 0) {
        errno = EFBIG;
        return st_fail(buf, cap, file);
      }
      if (r < 0) return st_fail(buf, cap, file);
      return used;
    }
    ssize_t r = read(fd, buf + used, (size_t)(cap - used));
    if (r < 0) {
      if (errno == EINTR) continue;
      int saved = errno;
      close(fd);
      errno = saved;
      return st_fail(buf, cap, file);
    }
    if (r == 0) break;
    used += r;
  }
  close(fd);
  return used;
}

/* Create every missing parent directory of file. */
static int st_make_parents(char *file) {
  for (char *p = file + 1; *p; p++) {
    if (*p != '/') continue;
    *p = '\0';
    if (mkdir(file, 0700) != 0 && errno != EEXIST) {
      int saved = errno;
      *p = '/';
      errno = saved;
      return -1;
    }
    *p = '/';
  }
  return 0;
}

/* Atomically replace the configuration file with data:
 * write a mode-0600 temporary file beside it, flush it
 * to storage, then rename. Returns bytes written, or -2
 * on error (err then holds a NUL-terminated message and
 * any previous configuration file is left untouched). */
long st_config_write(const char *path, long path_len,
                     const char *data, long data_len,
                     char *err, long err_cap) {
  char file[4096];
  if (st_path_in(file, sizeof file, path, path_len) != 0) {
    errno = ENAMETOOLONG;
    return st_fail(err, err_cap, "configuration path");
  }
  if (st_make_parents(file) != 0)
    return st_fail(err, err_cap, file);
  char tmp[4096];
  int tn = snprintf(tmp, sizeof tmp, "%s.tmp%ld", file,
                    (long)getpid());
  if (tn < 0 || tn >= (int)sizeof tmp) {
    errno = ENAMETOOLONG;
    return st_fail(err, err_cap, file);
  }
  int fd = open(tmp, O_WRONLY | O_CREAT | O_TRUNC, 0600);
  if (fd < 0) return st_fail(err, err_cap, tmp);
  long used = 0;
  while (used < data_len) {
    ssize_t w = write(fd, data + used,
                      (size_t)(data_len - used));
    if (w < 0) {
      if (errno == EINTR) continue;
      int saved = errno;
      close(fd);
      unlink(tmp);
      errno = saved;
      return st_fail(err, err_cap, tmp);
    }
    used += w;
  }
  if (fsync(fd) != 0 || close(fd) != 0) {
    int saved = errno;
    unlink(tmp);
    errno = saved;
    return st_fail(err, err_cap, tmp);
  }
  if (rename(tmp, file) != 0) {
    int saved = errno;
    unlink(tmp);
    errno = saved;
    return st_fail(err, err_cap, file);
  }
  return used;
}

/* System appearance preference: 0 dark, 1 light, or -1
 * when the host cannot report one. */
long st_system_appearance(void) {
  const char *v = getenv("TOK_UI_SYSTEM_APPEARANCE");
  if (v && strcmp(v, "dark") == 0) return 0;
  if (v && strcmp(v, "light") == 0) return 1;
  return -1;
}
