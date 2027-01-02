/* Native host shim for examples/file-manager.tok.
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * The application logic is the Tok program; this shim owns
 * only the window (through hosts/linux_wayland.c,
 * tokui_host_run) and the filesystem operations Tok has no
 * builtin for: listing, recursive search, copy/move/rename,
 * trash/restore, permanent delete, properties, free space,
 * bookmarks persistence, application discovery and launching
 * files (xdg-open or a chosen command). Destructive calls
 * refuse the filesystem root and the home directory itself;
 * copy/move refuse to overwrite and refuse a destination
 * inside the source. Confirmation is the Tok side's job.
 * No browser, no HTML.
 *
 * Test hooks (documented, off by default): FM_TRASH_DIR
 * overrides the trash root, FM_CONFIG_DIR overrides the
 * bookmark config directory, FM_XDG_OPEN overrides the
 * default opener program.
 *
 * Tok slices cross as (ptr, len); scalar args are i64.
 *
 * fm_fs_list wire format, one line per entry:
 *   kind \t link \t size \t mtime \t date \t name \n
 * kind is d (directory), f (regular file) or o (other);
 * link is 1 for a symbolic link; size/mtime are decimal;
 * date is local time "YYYY-MM-DD HH:MM". In name, '%',
 * tab, newline and carriage return are percent-encoded
 * (%25/%09/%0A/%0D) so the line format cannot break; the
 * Tok side decodes. A final "!\t..." line marks a listing
 * truncated to fit the caller's buffer. On error the
 * return is -1 and the buffer holds a NUL-terminated
 * message.
 */
#define _POSIX_C_SOURCE 200809L
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <dirent.h>
#include <errno.h>
#include <pwd.h>
#include <time.h>
#include <unistd.h>
#include <sys/stat.h>
#include <sys/statvfs.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <fcntl.h>
#include <grp.h>
#include <limits.h>
#include <signal.h>
#include <ctype.h>
#include "../hosts/tokui_host.h"

/* Tok exports (examples/file-manager.tok). */
extern long fm_app_render(long w, long h, long rgba,
                          long stride);
/* fm_app_event: host seam: handles one host event and reports whether
 * a repaint is needed. */
/* UI: host seam — window events and frame rendering. */
extern long fm_app_event(long type, long x, long y,
                         long a, long b);
/* fm_app_resize: host seam: records a host window resize. */
/* UI: host seam — window events and frame rendering. */
extern long fm_app_resize(long w, long h);

/* fm_render: host render callback: forwards to the application frame
 * renderer. */
/* UI: host seam — window events and frame rendering. */
static int fm_render(void *user, uint8_t *rgba, int w,
                     int h, int stride) {
  (void)user;
  return (int)fm_app_render(w, h, (long)(uintptr_t)rgba,
                            stride);
}

/* fm_event: host event callback: forwards to the application event
 * handler. */
/* UI: host seam — window events and frame rendering. */
static int fm_event(void *user, const TokuiHostEvent *ev) {
  (void)user;
  if (ev->type == TOKUI_EV_RESIZE)
    return (int)fm_app_resize(ev->w, ev->h);
  long a = ev->button + ev->mods * 256L +
           (long)ev->key * 65536L;
  long b = ev->type == TOKUI_EV_SCROLL ? ev->dy
           : ev->type == TOKUI_EV_TEXT ? (long)ev->ch
                                       : 0;
  return (int)fm_app_event(ev->type, ev->x, ev->y, a, b);
}

/* Called from Tok main. Title crosses as a slice. */
long fm_host_run(const char *title, long title_len,
                 long w, long h) {
  char buf[128];
  long n = title_len < (long)sizeof buf - 1
               ? title_len
               : (long)sizeof buf - 1;
  memcpy(buf, title, (size_t)n);
  buf[n] = '\0';
  TokuiHostApp app;
  app.user = 0;
  app.render = fm_render;
  app.event = fm_event;
  return tokui_host_run(buf, (int)w, (int)h, &app);
}

/* fm_host_quit: returns the host quit. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long fm_host_quit(void) {
  tokui_host_quit();
  return 0;
}

/* fm_host_minimize: minimises the host. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long fm_host_minimize(void) {
  return tokui_host_minimize();
}

/* fm_host_maximize_toggle: toggles the host maximize. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long fm_host_maximize_toggle(void) {
  return tokui_host_maximize_toggle();
}

/* fm_host_window_op: returns the host window draw operation. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long fm_host_window_op(long op) {
  return tokui_host_window_op((int)op);
}

/* Row copy for the Tok renderer: dst is a raw host
 * buffer address, src crosses as a slice. */
long fm_memcpy(long dst, const uint8_t *src, long len) {
  memcpy((void *)(uintptr_t)dst, src, (size_t)len);
  return len;
}

/* Home directory into buf; returns its length, or -1. */
long fm_fs_home(char *buf, long cap) {
  const char *home = getenv("HOME");
  if (!home || !*home) {
    struct passwd *pw = getpwuid(getuid());
    home = pw ? pw->pw_dir : 0;
  }
  if (!home || !*home) return -1;
  long n = (long)strlen(home);
  if (n >= cap) return -1;
  memcpy(buf, home, (size_t)n);
  return n;
}

/* fm_fail: records a failure in. */
static long fm_fail(char *buf, long cap, const char *what) {
  if (cap > 1) {
    snprintf(buf, (size_t)cap, "%s: %s", what,
             strerror(errno));
  }
  return -1;
}

/* One directory listing into buf (see the wire format
 * above). Returns bytes written, or -1 on error. */
long fm_fs_list(const char *path, long path_len,
                char *buf, long cap) {
  char dir[4096];
  if (path_len <= 0 || path_len >= (long)sizeof dir) {
    errno = ENAMETOOLONG;
    return fm_fail(buf, cap, "path too long");
  }
  memcpy(dir, path, (size_t)path_len);
  dir[path_len] = '\0';
  DIR *d = opendir(dir);
  if (!d) return fm_fail(buf, cap, dir);
  long used = 0;
  int truncated = 0;
  struct dirent *de;
  while ((de = readdir(d)) != 0) {
    if (strcmp(de->d_name, ".") == 0 ||
        strcmp(de->d_name, "..") == 0)
      continue;
    char full[8192];
    int fn = snprintf(full, sizeof full, "%s/%s", dir,
                      de->d_name);
    if (fn < 0 || fn >= (int)sizeof full) continue;
    struct stat lst, st;
    if (lstat(full, &lst) != 0) continue;
    int link = S_ISLNK(lst.st_mode) ? 1 : 0;
    /* Classify by the target when it can be followed, so
     * a link to a directory navigates like a directory. */
    if (stat(full, &st) != 0) st = lst;
    char kind = S_ISDIR(st.st_mode) ? 'd'
                : S_ISREG(st.st_mode) ? 'f' : 'o';
    char date[32] = "1970-01-01 00:00";
    struct tm tmv;
    if (localtime_r(&st.st_mtime, &tmv))
      strftime(date, sizeof date, "%Y-%m-%d %H:%M", &tmv);
    /* Reserve room for the truncation marker line. */
    char line[1024];
    int ln = snprintf(line, sizeof line,
                      "%c\t%d\t%lld\t%lld\t%s\t", kind,
                      link, (long long)st.st_size,
                      (long long)st.st_mtime, date);
    if (ln < 0 || ln >= (int)sizeof line) continue;
    for (const char *p = de->d_name; *p; p++) {
      const char *esc = 0;
      if (*p == '%') esc = "%25";
      else if (*p == '\t') esc = "%09";
      else if (*p == '\n') esc = "%0A";
      else if (*p == '\r') esc = "%0D";
      if (esc) {
        if (ln + 3 >= (int)sizeof line) { ln = -1; break; }
        memcpy(line + ln, esc, 3);
        ln += 3;
      } else {
        if (ln + 1 >= (int)sizeof line) { ln = -1; break; }
        line[ln++] = *p;
      }
    }
    if (ln < 0 || ln + 1 >= (int)sizeof line) continue;
    line[ln++] = '\n';
    if (used + ln + 16 > cap) { truncated = 1; break; }
    memcpy(buf + used, line, (size_t)ln);
    used += ln;
  }
  closedir(d);
  if (truncated && used + 16 <= cap) {
    const char *mark = "!\t0\t0\t0\t-\ttruncated\n";
    long mn = (long)strlen(mark);
    memcpy(buf + used, mark, (size_t)mn);
    used += mn;
  }
  return used;
}

/* ---- filesystem operations (stage 2) ----
 * Every operation returns 0 on success (or a byte length
 * where documented) and -1 on failure with a
 * NUL-terminated message in the caller's buffer. */

static int fm_slice_path(char *dst, size_t cap,
                         const char *src, long len) {
  if (len <= 0 || (size_t)len >= cap) return -1;
  memcpy(dst, src, (size_t)len);
  dst[len] = '\0';
  return 0;
}

/* fm_msg: handles the message for. */
static long fm_msg(char *buf, long cap, const char *what) {
  if (cap > 1)
    snprintf(buf, (size_t)cap, "%s: %s", what,
             strerror(errno));
  return -1;
}

/* fm_home_dir: returns the home directory direction. */
static const char *fm_home_dir(void) {
  const char *home = getenv("HOME");
  if (home && *home) return home;
  struct passwd *pw = getpwuid(getuid());
  return pw ? pw->pw_dir : 0;
}

/* Refuse operations on the root or the home directory
 * itself (children are fine). */
static int fm_guarded(const char *path) {
  if (strcmp(path, "/") == 0 || strcmp(path, ".") == 0 ||
      strcmp(path, "..") == 0)
    return 1;
  const char *home = fm_home_dir();
  if (home && strcmp(path, home) == 0) return 1;
  return 0;
}

/* fm_mkdir_p: returns the mkdir p. */
static int fm_mkdir_p(const char *path) {
  char tmp[4096];
  if (strlen(path) >= sizeof tmp) { errno = ENAMETOOLONG; return -1; }
  strcpy(tmp, path);
  for (char *p = tmp + 1; *p; p++) {
    if (*p == '/') {
      *p = '\0';
      if (mkdir(tmp, 0755) != 0 && errno != EEXIST) return -1;
      *p = '/';
    }
  }
  if (mkdir(tmp, 0755) != 0 && errno != EEXIST) return -1;
  return 0;
}

/* fm_exists: reports whether it exists:. */
static int fm_exists(const char *path) {
  struct stat st;
  return lstat(path, &st) == 0;
}

/* fm_fixture_write: writes one selftest fixture file
 * (text, or that many zero bytes when text is null). */
static int fm_fixture_write(const char *root,
                            const char *rel,
                            const char *text, long zeros) {
  char path[4096];
  int n = snprintf(path, sizeof path, "%s/%s", root, rel);
  if (n < 0 || n >= (int)sizeof path) return -1;
  FILE *f = fopen(path, "wx");
  if (!f) return -1;
  int ok = 1;
  if (text) {
    ok = fputs(text, f) >= 0;
  } else {
    static const char pad[4096] = {0};
    while (ok && zeros > 0) {
      long chunk = zeros > (long)sizeof pad
                       ? (long)sizeof pad : zeros;
      ok = fwrite(pad, 1, (size_t)chunk, f) ==
           (size_t)chunk;
      zeros -= chunk;
    }
  }
  if (fclose(f) != 0) ok = 0;
  return ok ? 0 : -1;
}

/* fm_fs_selftest_fixture: builds the selftest fixture
 * in a fresh temporary folder and returns the fixture
 * folder path. Trash, bookmarks, thumbnails and the
 * opener are redirected inside the same temporary
 * folder, so a bare --selftest never reads or mutates
 * the real home folder. The folder is left in place
 * for inspection; it lives under the system temp dir. */
/* UI: host seam — --selftest fixture folder. */
long fm_fs_selftest_fixture(char *buf, long cap) {
  const char *tmp = getenv("TMPDIR");
  if (!tmp || !*tmp) tmp = "/tmp";
  char root[4096];
  int n = snprintf(root, sizeof root,
                   "%s/tokui-fm-selftest-XXXXXX", tmp);
  if (n < 0 || n >= (int)sizeof root) return -1;
  if (!mkdtemp(root)) return fm_msg(buf, cap, root);
  char start[4096];
  n = snprintf(start, sizeof start, "%s/fixture", root);
  if (n < 0 || n >= (int)sizeof start || n >= cap)
    return -1;
  static const char *dirs[] = {
      "fixture", "fixture/Documents",
      "fixture/Documents/sub", "fixture/Pictures",
      "trash", "config", "thumbs"};
  for (size_t i = 0; i < sizeof dirs / sizeof dirs[0];
       i++) {
    char path[4096];
    int m = snprintf(path, sizeof path, "%s/%s", root,
                     dirs[i]);
    if (m < 0 || m >= (int)sizeof path ||
        fm_mkdir_p(path) != 0)
      return fm_msg(buf, cap, path);
  }
  static const struct {
    const char *rel;
    const char *text;
    long zeros;
  } files[] = {
      {"Documents/inner.txt", "inner\n", 0},
      {"Documents/sub/deep.txt", "deep\n", 0},
      {"notes.txt", "hello\n", 0},
      {"report.pdf", 0, 2048},
      {"photo.png", 0, 1024},
      {"song.mp3", 0, 4096},
      {"archive.zip", 0, 65536},
      {"main.tok", "fn main() {}\n", 0},
      {"data.json", "{}\n", 0},
      {"weird.zzz", "x", 0},
      {".hidden-file", "h", 0},
      {"spaced name.txt", "s", 0},
  };
  for (size_t i = 0; i < sizeof files / sizeof files[0];
       i++) {
    if (fm_fixture_write(start, files[i].rel,
                         files[i].text,
                         files[i].zeros) != 0)
      return fm_msg(buf, cap, files[i].rel);
  }
  static const struct {
    const char *name;
    const char *rel;
  } envs[] = {
      {"FM_TRASH_DIR", "trash"},
      {"FM_CONFIG_DIR", "config"},
      {"FM_THUMB_DIR", "thumbs"},
  };
  for (size_t i = 0; i < sizeof envs / sizeof envs[0];
       i++) {
    char path[4096];
    int m = snprintf(path, sizeof path, "%s/%s", root,
                     envs[i].rel);
    if (m < 0 || m >= (int)sizeof path ||
        setenv(envs[i].name, path, 1) != 0)
      return fm_msg(buf, cap, envs[i].name);
  }
  if (setenv("FM_XDG_OPEN", "/bin/true", 1) != 0 ||
      setenv("FM_SELFTEST", "1", 1) != 0)
    return fm_msg(buf, cap, "setenv");
  memcpy(buf, start, (size_t)n);
  return n;
}

/* True when dst equals src or sits inside src/. */
static int fm_inside(const char *src, const char *dst) {
  size_t n = strlen(src);
  if (strncmp(src, dst, n) != 0) return 0;
  return dst[n] == '\0' || dst[n] == '/';
}

/* fm_fs_free: host filesystem seam: frees the fs. */
/* UI: host seam — filesystem operations for the file panes. */
long fm_fs_free(const char *path, long path_len) {
  char dir[4096];
  if (fm_slice_path(dir, sizeof dir, path, path_len) != 0)
    return -1;
  struct statvfs v;
  if (statvfs(dir, &v) != 0) return -1;
  unsigned long long bytes =
      (unsigned long long)v.f_bavail * v.f_frsize;
  if (bytes > (unsigned long long)LLONG_MAX)
    bytes = (unsigned long long)LLONG_MAX;
  return (long)bytes;
}

/* fm_fs_mkdir: host filesystem seam: returns the fs mkdir. */
/* UI: host seam — filesystem operations for the file panes. */
long fm_fs_mkdir(const char *path, long path_len,
                 char *buf, long cap) {
  char dir[4096];
  if (fm_slice_path(dir, sizeof dir, path, path_len) != 0) {
    errno = ENAMETOOLONG;
    return fm_msg(buf, cap, "path too long");
  }
  if (mkdir(dir, 0755) != 0) return fm_msg(buf, cap, dir);
  return 0;
}

/* fm_fs_create_file: host filesystem seam: returns the fs create file. */
/* UI: host seam — filesystem operations for the file panes. */
long fm_fs_create_file(const char *path, long path_len,
                       char *buf, long cap) {
  char file[4096];
  if (fm_slice_path(file, sizeof file, path, path_len) != 0) {
    errno = ENAMETOOLONG;
    return fm_msg(buf, cap, "path too long");
  }
  int fd = open(file, O_WRONLY | O_CREAT | O_EXCL, 0644);
  if (fd < 0) return fm_msg(buf, cap, file);
  close(fd);
  return 0;
}

/* fm_fs_rename: host filesystem seam: renames the fs. */
/* UI: host seam — filesystem operations for the file panes. */
long fm_fs_rename(const char *oldp, long old_len,
                  const char *newp, long new_len,
                  char *buf, long cap) {
  char src[4096], dst[4096];
  if (fm_slice_path(src, sizeof src, oldp, old_len) != 0 ||
      fm_slice_path(dst, sizeof dst, newp, new_len) != 0) {
    errno = ENAMETOOLONG;
    return fm_msg(buf, cap, "path too long");
  }
  if (fm_guarded(src)) {
    errno = EPERM;
    return fm_msg(buf, cap, src);
  }
  if (fm_exists(dst)) {
    errno = EEXIST;
    return fm_msg(buf, cap, dst);
  }
  if (rename(src, dst) != 0) return fm_msg(buf, cap, src);
  return 0;
}

/* fm_copy_tree: copies the tree. */
static int fm_copy_tree(const char *src, const char *dst);

/* fm_copy_file: copies the file. */
static int fm_copy_file(const char *src, const char *dst,
                        const struct stat *st) {
  int in = open(src, O_RDONLY);
  if (in < 0) return -1;
  int out = open(dst, O_WRONLY | O_CREAT | O_EXCL,
                 st->st_mode & 07777);
  if (out < 0) { int e = errno; close(in); errno = e; return -1; }
  char chunk[65536];
  ssize_t r;
  int rc = 0;
  while ((r = read(in, chunk, sizeof chunk)) > 0) {
    ssize_t off = 0;
    while (off < r) {
      ssize_t w = write(out, chunk + off, (size_t)(r - off));
      if (w < 0) { rc = -1; break; }
      off += w;
    }
    if (rc != 0) break;
  }
  if (r < 0) rc = -1;
  if (rc == 0) {
    struct timespec ts[2] = {st->st_atim, st->st_mtim};
    futimens(out, ts);
  }
  int e = errno;
  close(in);
  if (close(out) != 0 && rc == 0) { rc = -1; e = errno; }
  if (rc != 0) { unlink(dst); errno = e; }
  return rc;
}

/* fm_delete_tree: deletes the tree. */
static int fm_delete_tree(const char *path);

/* fm_copy_tree: copies the tree. */
static int fm_copy_tree(const char *src, const char *dst) {
  struct stat st;
  if (lstat(src, &st) != 0) return -1;
  if (S_ISLNK(st.st_mode)) {
    char target[4096];
    ssize_t n = readlink(src, target, sizeof target - 1);
    if (n < 0) return -1;
    target[n] = '\0';
    return symlink(target, dst);
  }
  if (S_ISREG(st.st_mode)) return fm_copy_file(src, dst, &st);
  if (!S_ISDIR(st.st_mode)) { errno = EINVAL; return -1; }
  if (mkdir(dst, st.st_mode & 07777) != 0) return -1;
  DIR *d = opendir(src);
  if (!d) { int e = errno; rmdir(dst); errno = e; return -1; }
  struct dirent *de;
  int rc = 0;
  while (rc == 0 && (de = readdir(d)) != 0) {
    if (strcmp(de->d_name, ".") == 0 ||
        strcmp(de->d_name, "..") == 0)
      continue;
    char s2[8192], d2[8192];
    if (snprintf(s2, sizeof s2, "%s/%s", src, de->d_name) >=
            (int)sizeof s2 ||
        snprintf(d2, sizeof d2, "%s/%s", dst, de->d_name) >=
            (int)sizeof d2) {
      errno = ENAMETOOLONG;
      rc = -1;
      break;
    }
    rc = fm_copy_tree(s2, d2);
  }
  int e = errno;
  closedir(d);
  if (rc != 0) {
    fm_delete_tree(dst);
    errno = e;
    return -1;
  }
  struct timespec ts[2] = {st.st_atim, st.st_mtim};
  utimensat(AT_FDCWD, dst, ts, 0);
  return 0;
}

/* fm_delete_tree: deletes the tree. */
static int fm_delete_tree(const char *path) {
  struct stat st;
  if (lstat(path, &st) != 0) return -1;
  if (!S_ISDIR(st.st_mode)) return unlink(path);
  DIR *d = opendir(path);
  if (!d) return -1;
  struct dirent *de;
  int rc = 0;
  while (rc == 0 && (de = readdir(d)) != 0) {
    if (strcmp(de->d_name, ".") == 0 ||
        strcmp(de->d_name, "..") == 0)
      continue;
    char child[8192];
    if (snprintf(child, sizeof child, "%s/%s", path,
                 de->d_name) >= (int)sizeof child) {
      errno = ENAMETOOLONG;
      rc = -1;
      break;
    }
    rc = fm_delete_tree(child);
  }
  int e = errno;
  closedir(d);
  if (rc != 0) { errno = e; return -1; }
  return rmdir(path);
}

/* fm_fs_copy: host filesystem seam: copies the fs. */
/* UI: host seam — filesystem operations for the file panes. */
long fm_fs_copy(const char *srcp, long src_len,
                const char *dstp, long dst_len,
                char *buf, long cap) {
  char src[4096], dst[4096];
  if (fm_slice_path(src, sizeof src, srcp, src_len) != 0 ||
      fm_slice_path(dst, sizeof dst, dstp, dst_len) != 0) {
    errno = ENAMETOOLONG;
    return fm_msg(buf, cap, "path too long");
  }
  if (fm_inside(src, dst)) {
    errno = EINVAL;
    return fm_msg(buf, cap, "cannot copy a folder into itself");
  }
  if (fm_exists(dst)) {
    errno = EEXIST;
    return fm_msg(buf, cap, dst);
  }
  if (fm_copy_tree(src, dst) != 0) return fm_msg(buf, cap, src);
  return 0;
}

/* fm_fs_move: host filesystem seam: moves the fs. */
/* UI: host seam — filesystem operations for the file panes. */
long fm_fs_move(const char *srcp, long src_len,
                const char *dstp, long dst_len,
                char *buf, long cap) {
  char src[4096], dst[4096];
  if (fm_slice_path(src, sizeof src, srcp, src_len) != 0 ||
      fm_slice_path(dst, sizeof dst, dstp, dst_len) != 0) {
    errno = ENAMETOOLONG;
    return fm_msg(buf, cap, "path too long");
  }
  if (fm_guarded(src) || fm_inside(src, dst)) {
    errno = EINVAL;
    return fm_msg(buf, cap, "cannot move a folder into itself");
  }
  if (fm_exists(dst)) {
    errno = EEXIST;
    return fm_msg(buf, cap, dst);
  }
  if (rename(src, dst) == 0) return 0;
  if (errno != EXDEV) return fm_msg(buf, cap, src);
  /* Cross-device: copy, then delete the source. */
  if (fm_copy_tree(src, dst) != 0) return fm_msg(buf, cap, src);
  if (fm_delete_tree(src) != 0) return fm_msg(buf, cap, src);
  return 0;
}

/* fm_fs_delete: host filesystem seam: deletes the fs. */
/* UI: host seam — filesystem operations for the file panes. */
long fm_fs_delete(const char *path, long path_len,
                  char *buf, long cap) {
  char target[4096];
  if (fm_slice_path(target, sizeof target, path, path_len) != 0) {
    errno = ENAMETOOLONG;
    return fm_msg(buf, cap, "path too long");
  }
  if (fm_guarded(target)) {
    errno = EPERM;
    return fm_msg(buf, cap, target);
  }
  if (fm_delete_tree(target) != 0)
    return fm_msg(buf, cap, target);
  return 0;
}

/* ---- trash (freedesktop layout: files/ + info/) ---- */

static int fm_trash_root(char *dst, size_t cap) {
  const char *over = getenv("FM_TRASH_DIR");
  if (over && *over)
    return snprintf(dst, cap, "%s", over) >= (int)cap ? -1 : 0;
  const char *xdg = getenv("XDG_DATA_HOME");
  if (xdg && *xdg)
    return snprintf(dst, cap, "%s/Trash", xdg) >= (int)cap
               ? -1 : 0;
  const char *home = fm_home_dir();
  if (!home) return -1;
  return snprintf(dst, cap, "%s/.local/share/Trash", home) >=
                 (int)cap
             ? -1 : 0;
}

/* fm_fs_trash_dir: host filesystem seam: returns the fs trash
 * direction. */
/* UI: host seam — filesystem operations for the file panes. */
long fm_fs_trash_dir(char *buf, long cap) {
  char root[4096];
  if (fm_trash_root(root, sizeof root) != 0) return -1;
  char files[4096];
  int n = snprintf(files, sizeof files, "%s/files", root);
  if (n < 0 || n >= (int)sizeof files || n >= cap) return -1;
  /* Create on demand so the Trash place always opens. */
  fm_mkdir_p(files);
  char info[4096];
  snprintf(info, sizeof info, "%s/info", root);
  fm_mkdir_p(info);
  memcpy(buf, files, (size_t)n);
  return n;
}

/* Percent-encode a path for a .trashinfo Path= value
 * (slashes stay literal, per the trash specification). */
static void fm_trash_encode(FILE *f, const char *path) {
  for (const unsigned char *p = (const unsigned char *)path;
       *p; p++) {
    if (isalnum(*p) || *p == '/' || *p == '.' || *p == '-' ||
        *p == '_' || *p == '~')
      fputc(*p, f);
    else
      fprintf(f, "%%%02X", *p);
  }
}

/* Move path into the trash. On success buf holds the
 * trashed path (for undo) and its length is returned. */
long fm_fs_trash(const char *path, long path_len,
                 char *buf, long cap) {
  char src[4096];
  if (fm_slice_path(src, sizeof src, path, path_len) != 0) {
    errno = ENAMETOOLONG;
    return fm_msg(buf, cap, "path too long");
  }
  if (fm_guarded(src)) {
    errno = EPERM;
    return fm_msg(buf, cap, src);
  }
  char root[4096];
  if (fm_trash_root(root, sizeof root) != 0) {
    errno = ENOENT;
    return fm_msg(buf, cap, "no trash directory");
  }
  char files[4096], info[4096];
  snprintf(files, sizeof files, "%s/files", root);
  snprintf(info, sizeof info, "%s/info", root);
  if (fm_mkdir_p(files) != 0 || fm_mkdir_p(info) != 0)
    return fm_msg(buf, cap, root);
  if (fm_inside(files, src)) {
    errno = EINVAL;
    return fm_msg(buf, cap, "already in the trash");
  }
  const char *base = strrchr(src, '/');
  base = base ? base + 1 : src;
  char dst[4096], infopath[4096];
  int placed = 0;
  for (int i = 0; i < 10000 && !placed; i++) {
    if (i == 0) {
      snprintf(dst, sizeof dst, "%s/%s", files, base);
      snprintf(infopath, sizeof infopath, "%s/%s.trashinfo",
               info, base);
    } else {
      snprintf(dst, sizeof dst, "%s/%s.%d", files, base, i);
      snprintf(infopath, sizeof infopath, "%s/%s.%d.trashinfo",
               info, base, i);
    }
    if (!fm_exists(dst) && !fm_exists(infopath)) placed = 1;
  }
  if (!placed) {
    errno = EEXIST;
    return fm_msg(buf, cap, base);
  }
  /* Write the info file first so a crash cannot leave an
   * anonymous trashed item. */
  FILE *f = fopen(infopath, "wx");
  if (!f) return fm_msg(buf, cap, infopath);
  fputs("[Trash Info]\nPath=", f);
  fm_trash_encode(f, src);
  char date[32];
  time_t now = time(0);
  struct tm tmv;
  if (localtime_r(&now, &tmv))
    strftime(date, sizeof date, "%Y-%m-%dT%H:%M:%S", &tmv);
  else
    strcpy(date, "1970-01-01T00:00:00");
  fprintf(f, "\nDeletionDate=%s\n", date);
  if (fclose(f) != 0) {
    int e = errno;
    unlink(infopath);
    errno = e;
    return fm_msg(buf, cap, infopath);
  }
  if (rename(src, dst) != 0) {
    if (errno != EXDEV || fm_copy_tree(src, dst) != 0 ||
        fm_delete_tree(src) != 0) {
      int e = errno;
      unlink(infopath);
      errno = e;
      return fm_msg(buf, cap, src);
    }
  }
  long n = (long)strlen(dst);
  if (n >= cap) {
    errno = ENAMETOOLONG;
    return fm_msg(buf, cap, "path too long");
  }
  memcpy(buf, dst, (size_t)n);
  return n;
}

/* Undo a trash: move the trashed item back to its
 * original path and drop its .trashinfo. */
long fm_fs_restore(const char *trashed, long trashed_len,
                   const char *orig, long orig_len,
                   char *buf, long cap) {
  char src[4096], dst[4096];
  if (fm_slice_path(src, sizeof src, trashed, trashed_len) != 0 ||
      fm_slice_path(dst, sizeof dst, orig, orig_len) != 0) {
    errno = ENAMETOOLONG;
    return fm_msg(buf, cap, "path too long");
  }
  if (fm_exists(dst)) {
    errno = EEXIST;
    return fm_msg(buf, cap, dst);
  }
  /* Recreate a vanished parent folder. */
  char parent[4096];
  snprintf(parent, sizeof parent, "%s", dst);
  char *slash = strrchr(parent, '/');
  if (slash && slash != parent) {
    *slash = '\0';
    fm_mkdir_p(parent);
  }
  if (rename(src, dst) != 0) {
    if (errno != EXDEV || fm_copy_tree(src, dst) != 0 ||
        fm_delete_tree(src) != 0)
      return fm_msg(buf, cap, src);
  }
  /* .../files/NAME -> .../info/NAME.trashinfo */
  char info[4096];
  snprintf(info, sizeof info, "%s", src);
  char *files = strstr(info, "/files/");
  if (files) {
    char name[1024];
    snprintf(name, sizeof name, "%s", files + 7);
    *files = '\0';
    char infopath[4096];
    snprintf(infopath, sizeof infopath, "%s/info/%s.trashinfo",
             info, name);
    unlink(infopath);
  }
  return 0;
}

/* ---- recursive name search ----
 * Same wire format as fm_fs_list; the name field is the
 * path relative to the search root. Case-insensitive
 * substring match on the base name; symlinked folders are
 * not descended (cycle safety); depth and result caps add
 * the truncation marker line. */
static int fm_contains_ci(const char *hay, const char *needle) {
  size_t hn = strlen(hay), nn = strlen(needle);
  if (nn == 0) return 1;
  if (nn > hn) return 0;
  for (size_t i = 0; i + nn <= hn; i++) {
    size_t j = 0;
    while (j < nn &&
           tolower((unsigned char)hay[i + j]) ==
               tolower((unsigned char)needle[j]))
      j++;
    if (j == nn) return 1;
  }
  return 0;
}

/* fm_emit_entry: emits the entry. */
static int fm_emit_entry(char *buf, long cap, long *used,
                         const char *full, const char *display) {
  struct stat lst, st;
  if (lstat(full, &lst) != 0) return 0;
  int link = S_ISLNK(lst.st_mode) ? 1 : 0;
  if (stat(full, &st) != 0) st = lst;
  char kind = S_ISDIR(st.st_mode) ? 'd'
              : S_ISREG(st.st_mode) ? 'f' : 'o';
  char date[32] = "1970-01-01 00:00";
  struct tm tmv;
  if (localtime_r(&st.st_mtime, &tmv))
    strftime(date, sizeof date, "%Y-%m-%d %H:%M", &tmv);
  char line[8192];
  int ln = snprintf(line, sizeof line, "%c\t%d\t%lld\t%lld\t%s\t",
                    kind, link, (long long)st.st_size,
                    (long long)st.st_mtime, date);
  if (ln < 0 || ln >= (int)sizeof line) return 0;
  for (const char *p = display; *p; p++) {
    const char *esc = 0;
    if (*p == '%') esc = "%25";
    else if (*p == '\t') esc = "%09";
    else if (*p == '\n') esc = "%0A";
    else if (*p == '\r') esc = "%0D";
    if (esc) {
      if (ln + 3 >= (int)sizeof line) return 0;
      memcpy(line + ln, esc, 3);
      ln += 3;
    } else {
      if (ln + 1 >= (int)sizeof line) return 0;
      line[ln++] = *p;
    }
  }
  if (ln + 1 >= (int)sizeof line) return 0;
  line[ln++] = '\n';
  if (*used + ln + 16 > cap) return -1;
  memcpy(buf + *used, line, (size_t)ln);
  *used += ln;
  return 1;
}

/* fm_search_walk: searches the tree walk. */
static void fm_search_walk(const char *root, const char *rel,
                           const char *query, int depth,
                           char *buf, long cap, long *used,
                           int *count, int *truncated) {
  if (*truncated) return;
  char dir[4096];
  if (rel[0])
    snprintf(dir, sizeof dir, "%s/%s", root, rel);
  else
    snprintf(dir, sizeof dir, "%s", root);
  DIR *d = opendir(dir);
  if (!d) return;
  struct dirent *de;
  while ((de = readdir(d)) != 0) {
    if (strcmp(de->d_name, ".") == 0 ||
        strcmp(de->d_name, "..") == 0)
      continue;
    char child_rel[4096], child_full[4096];
    if (rel[0])
      snprintf(child_rel, sizeof child_rel, "%s/%s", rel,
               de->d_name);
    else
      snprintf(child_rel, sizeof child_rel, "%s", de->d_name);
    snprintf(child_full, sizeof child_full, "%s/%s", root,
             child_rel);
    struct stat lst;
    if (lstat(child_full, &lst) != 0) continue;
    if (fm_contains_ci(de->d_name, query)) {
      if (*count >= 512) { *truncated = 1; break; }
      int r = fm_emit_entry(buf, cap, used, child_full,
                            child_rel);
      if (r < 0) { *truncated = 1; break; }
      if (r > 0) (*count)++;
    }
    if (S_ISDIR(lst.st_mode) && depth < 16)
      fm_search_walk(root, child_rel, query, depth + 1, buf,
                     cap, used, count, truncated);
    if (*truncated) break;
  }
  closedir(d);
}

/* fm_fs_search: host filesystem seam: searches the fs. */
/* UI: host seam — filesystem operations for the file panes. */
long fm_fs_search(const char *rootp, long root_len,
                  const char *queryp, long query_len,
                  char *buf, long cap) {
  char root[4096], query[512];
  if (fm_slice_path(root, sizeof root, rootp, root_len) != 0 ||
      fm_slice_path(query, sizeof query, queryp, query_len) != 0) {
    errno = ENAMETOOLONG;
    return fm_msg(buf, cap, "path too long");
  }
  DIR *probe = opendir(root);
  if (!probe) return fm_msg(buf, cap, root);
  closedir(probe);
  long used = 0;
  int count = 0, truncated = 0;
  fm_search_walk(root, "", query, 0, buf, cap, &used, &count,
                 &truncated);
  if (truncated && used + 16 <= cap) {
    const char *mark = "!\t0\t0\t0\t-\ttruncated\n";
    long mn = (long)strlen(mark);
    memcpy(buf + used, mark, (size_t)mn);
    used += mn;
  }
  return used;
}

/* ---- properties, applications, launching, bookmarks ---- */

static void fm_mode_text(const struct stat *st, char *out,
                         size_t cap) {
  const char *rwx = "rwxrwxrwx";
  char buf[16];
  buf[0] = S_ISDIR(st->st_mode) ? 'd'
           : S_ISLNK(st->st_mode) ? 'l'
           : S_ISREG(st->st_mode) ? '-' : '?';
  for (int i = 0; i < 9; i++)
    buf[1 + i] = (st->st_mode & (0400 >> i)) ? rwx[i] : '-';
  buf[10] = '\0';
  snprintf(out, cap, "%s (%04o)", buf,
           (unsigned)(st->st_mode & 07777));
}

/* fm_date_text: returns the date text. */
static void fm_date_text(time_t t, char *out, size_t cap) {
  struct tm tmv;
  if (localtime_r(&t, &tmv))
    strftime(out, cap, "%Y-%m-%d %H:%M", &tmv);
  else
    snprintf(out, cap, "-");
}

/* fm_count_tree: returns the count tree. */
static void fm_count_tree(const char *path, long long *items,
                          long long *bytes, int *capped) {
  if (*capped) return;
  DIR *d = opendir(path);
  if (!d) return;
  struct dirent *de;
  while ((de = readdir(d)) != 0) {
    if (strcmp(de->d_name, ".") == 0 ||
        strcmp(de->d_name, "..") == 0)
      continue;
    char child[8192];
    if (snprintf(child, sizeof child, "%s/%s", path,
                 de->d_name) >= (int)sizeof child)
      continue;
    struct stat lst;
    if (lstat(child, &lst) != 0) continue;
    (*items)++;
    if (*items > 20000) { *capped = 1; break; }
    if (S_ISREG(lst.st_mode)) *bytes += (long long)lst.st_size;
    if (S_ISDIR(lst.st_mode))
      fm_count_tree(child, items, bytes, capped);
    if (*capped) break;
  }
  closedir(d);
}

/* Extra property lines ("Label: value\n") for one path. */
long fm_fs_props(const char *path, long path_len,
                 char *buf, long cap) {
  char target[4096];
  if (fm_slice_path(target, sizeof target, path, path_len) != 0) {
    errno = ENAMETOOLONG;
    return fm_msg(buf, cap, "path too long");
  }
  struct stat lst;
  if (lstat(target, &lst) != 0) return fm_msg(buf, cap, target);
  char mode[32], accessed[32], changed[32];
  fm_mode_text(&lst, mode, sizeof mode);
  fm_date_text(lst.st_atime, accessed, sizeof accessed);
  fm_date_text(lst.st_ctime, changed, sizeof changed);
  struct passwd *pw = getpwuid(lst.st_uid);
  struct group *gr = getgrgid(lst.st_gid);
  long used = 0;
  used += snprintf(buf + used, (size_t)(cap - used),
                   "Permissions: %s\n", mode);
  used += snprintf(buf + used, (size_t)(cap - used),
                   "Owner: %s (%lld)\n",
                   pw ? pw->pw_name : "?",
                   (long long)lst.st_uid);
  used += snprintf(buf + used, (size_t)(cap - used),
                   "Group: %s (%lld)\n",
                   gr ? gr->gr_name : "?",
                   (long long)lst.st_gid);
  used += snprintf(buf + used, (size_t)(cap - used),
                   "Inode: %lld  Links: %lld\n",
                   (long long)lst.st_ino,
                   (long long)lst.st_nlink);
  used += snprintf(buf + used, (size_t)(cap - used),
                   "Accessed: %s\nChanged: %s\n", accessed,
                   changed);
  if (S_ISLNK(lst.st_mode)) {
    char link[4096];
    ssize_t n = readlink(target, link, sizeof link - 1);
    if (n >= 0) {
      link[n] = '\0';
      used += snprintf(buf + used, (size_t)(cap - used),
                       "Link target: %s\n", link);
    }
  }
  if (S_ISDIR(lst.st_mode)) {
    long long items = 0, bytes = 0;
    int capped = 0;
    fm_count_tree(target, &items, &bytes, &capped);
    used += snprintf(buf + used, (size_t)(cap - used),
                     "Contents: %lld items, %lld bytes%s\n",
                     items, bytes,
                     capped ? " (count capped)" : "");
  }
  if (used >= cap) used = cap - 1;
  return used;
}

/* Installed applications from .desktop files:
 * "Name\tExec\n" lines, deduplicated by name, capped. */
static int fm_app_seen(char *buf, long used, const char *name) {
  long pos = 0;
  size_t n = strlen(name);
  while (pos < used) {
    if ((size_t)(used - pos) > n &&
        strncmp(buf + pos, name, n) == 0 && buf[pos + n] == '\t')
      return 1;
    while (pos < used && buf[pos] != '\n') pos++;
    pos++;
  }
  return 0;
}

/* fm_apps_scan: returns the apps scan. */
static void fm_apps_scan(const char *dir, char *buf, long cap,
                         long *used, int *count) {
  DIR *d = opendir(dir);
  if (!d) return;
  struct dirent *de;
  while ((de = readdir(d)) != 0 && *count < 96) {
    size_t ln = strlen(de->d_name);
    if (ln < 9 || strcmp(de->d_name + ln - 8, ".desktop") != 0)
      continue;
    char path[4096];
    snprintf(path, sizeof path, "%s/%s", dir, de->d_name);
    FILE *f = fopen(path, "r");
    if (!f) continue;
    char name[256] = "", exec[1024] = "";
    int in_entry = 0, hidden = 0;
    char line[1200];
    while (fgets(line, sizeof line, f)) {
      line[strcspn(line, "\r\n")] = '\0';
      if (line[0] == '[') {
        in_entry = strcmp(line, "[Desktop Entry]") == 0;
        continue;
      }
      if (!in_entry) continue;
      if (strncmp(line, "Name=", 5) == 0 && !name[0])
        snprintf(name, sizeof name, "%s", line + 5);
      else if (strncmp(line, "Exec=", 5) == 0 && !exec[0])
        snprintf(exec, sizeof exec, "%s", line + 5);
      else if (strcmp(line, "NoDisplay=true") == 0 ||
               strcmp(line, "Hidden=true") == 0)
        hidden = 1;
      else if (strncmp(line, "Type=", 5) == 0 &&
               strcmp(line + 5, "Application") != 0)
        hidden = 1;
    }
    fclose(f);
    if (hidden || !name[0] || !exec[0]) continue;
    if (strchr(name, '\t') || strchr(exec, '\t')) continue;
    if (fm_app_seen(buf, *used, name)) continue;
    int w = snprintf(buf + *used, (size_t)(cap - *used),
                     "%s\t%s\n", name, exec);
    if (w < 0 || *used + w >= cap) break;
    *used += w;
    (*count)++;
  }
  closedir(d);
}

/* fm_fs_apps: host filesystem seam: returns the fs apps. */
/* UI: host seam — filesystem operations for the file panes. */
long fm_fs_apps(char *buf, long cap) {
  long used = 0;
  int count = 0;
  const char *xdg = getenv("XDG_DATA_HOME");
  char dir[4096];
  if (xdg && *xdg) {
    snprintf(dir, sizeof dir, "%s/applications", xdg);
    fm_apps_scan(dir, buf, cap, &used, &count);
  }
  const char *home = fm_home_dir();
  if (home) {
    snprintf(dir, sizeof dir, "%s/.local/share/applications",
             home);
    fm_apps_scan(dir, buf, cap, &used, &count);
  }
  fm_apps_scan("/usr/local/share/applications", buf, cap,
               &used, &count);
  fm_apps_scan("/usr/share/applications", buf, cap, &used,
               &count);
  return used;
}

/* Launch a file: with the default opener (xdg-open, or
 * FM_XDG_OPEN) when app is empty, else with app split on
 * whitespace (desktop-entry field codes %f/%F/%u/%U are
 * dropped) and the path appended. No shell is involved.
 * The child is detached; spawn failure of the program
 * itself is reported through a pipe. */
/* Run-as-program toggle: add or remove every execute
 * bit, leaving the rest of the mode alone. */
long fm_fs_chmod_exec(const char *path, long path_len,
                      long on, char *buf, long cap) {
  char target[4096];
  if (fm_slice_path(target, sizeof target, path,
                    path_len) != 0) {
    errno = ENAMETOOLONG;
    return fm_msg(buf, cap, "path too long");
  }
  struct stat st;
  if (stat(target, &st) != 0)
    return fm_msg(buf, cap, target);
  mode_t mode = st.st_mode & 07777;
  if (on) mode |= 0111;
  else mode &= ~(mode_t)0111;
  if (chmod(target, mode) != 0)
    return fm_msg(buf, cap, target);
  return 0;
}

long fm_fs_open(const char *path, long path_len,
                const char *app, long app_len,
                char *buf, long cap) {
  char target[4096], cmd[1024];
  if (fm_slice_path(target, sizeof target, path, path_len) != 0) {
    errno = ENAMETOOLONG;
    return fm_msg(buf, cap, "path too long");
  }
  if (app_len <= 0) {
    const char *over = getenv("FM_XDG_OPEN");
    snprintf(cmd, sizeof cmd, "%s",
             over && *over ? over : "xdg-open");
  } else if (fm_slice_path(cmd, sizeof cmd, app, app_len) != 0) {
    errno = ENAMETOOLONG;
    return fm_msg(buf, cap, "command too long");
  }
  char *argv[32];
  int argc = 0;
  char *save = 0;
  for (char *tok = strtok_r(cmd, " \t", &save);
       tok && argc < 30;
       tok = strtok_r(0, " \t", &save)) {
    if (strcmp(tok, "%f") == 0 || strcmp(tok, "%F") == 0 ||
        strcmp(tok, "%u") == 0 || strcmp(tok, "%U") == 0 ||
        strcmp(tok, "%i") == 0 || strcmp(tok, "%c") == 0 ||
        strcmp(tok, "%k") == 0)
      continue;
    argv[argc++] = tok;
  }
  if (argc == 0) {
    errno = EINVAL;
    return fm_msg(buf, cap, "no application given");
  }
  argv[argc++] = target;
  argv[argc] = 0;
  int pipefd[2];
  if (pipe(pipefd) != 0) return fm_msg(buf, cap, "pipe");
  fcntl(pipefd[1], F_SETFD, FD_CLOEXEC);
  pid_t pid = fork();
  if (pid < 0) {
    int e = errno;
    close(pipefd[0]);
    close(pipefd[1]);
    errno = e;
    return fm_msg(buf, cap, "fork");
  }
  if (pid == 0) {
    close(pipefd[0]);
    setsid();
    /* Open Terminal Here: a terminal launched on a
     * folder starts in that folder, not with the
     * folder as a stray argument. */
    if (strstr(argv[0], "terminal") &&
        argc >= 2 && chdir(target) == 0)
      argv[--argc] = 0;
    int devnull = open("/dev/null", O_RDWR);
    if (devnull >= 0) {
      dup2(devnull, 0);
      dup2(devnull, 1);
      dup2(devnull, 2);
    }
    execvp(argv[0], argv);
    int e = errno;
    (void)!write(pipefd[1], &e, sizeof e);
    _exit(127);
  }
  close(pipefd[1]);
  int child_errno = 0;
  ssize_t r = read(pipefd[0], &child_errno, sizeof child_errno);
  close(pipefd[0]);
  /* Reap in the background: the app must not block on a
   * long-lived viewer, and zombies must not pile up. */
  signal(SIGCHLD, SIG_IGN);
  if (r == (ssize_t)sizeof child_errno) {
    errno = child_errno;
    return fm_msg(buf, cap, argv[0]);
  }
  return 0;
}

/* Bookmarks: one absolute path per line in
 * $FM_CONFIG_DIR/bookmarks, else
 * $XDG_CONFIG_HOME/tok-ui/file-manager-bookmarks, else
 * ~/.config/tok-ui/file-manager-bookmarks. */
static int fm_bookmarks_path(char *dst, size_t cap) {
  const char *over = getenv("FM_CONFIG_DIR");
  if (over && *over)
    return snprintf(dst, cap, "%s/bookmarks", over) >= (int)cap
               ? -1 : 0;
  const char *xdg = getenv("XDG_CONFIG_HOME");
  if (xdg && *xdg)
    return snprintf(dst, cap,
                    "%s/tok-ui/file-manager-bookmarks", xdg) >=
                   (int)cap
               ? -1 : 0;
  const char *home = fm_home_dir();
  if (!home) return -1;
  return snprintf(dst, cap,
                  "%s/.config/tok-ui/file-manager-bookmarks",
                  home) >= (int)cap
             ? -1 : 0;
}

/* fm_fs_bookmarks_load: host filesystem seam: loads the fs bookmarks. */
/* UI: host seam — filesystem operations for the file panes. */
long fm_fs_bookmarks_load(char *buf, long cap) {
  char path[4096];
  if (fm_bookmarks_path(path, sizeof path) != 0) return -1;
  FILE *f = fopen(path, "r");
  if (!f) return errno == ENOENT ? 0 : -1;
  long used = 0;
  size_t r;
  while (used < cap - 1 &&
         (r = fread(buf + used, 1, (size_t)(cap - 1 - used),
                    f)) > 0)
    used += (long)r;
  fclose(f);
  return used;
}

/* fm_fs_bookmarks_save: host filesystem seam: saves the fs bookmarks. */
/* UI: host seam — filesystem operations for the file panes. */
long fm_fs_bookmarks_save(const char *data, long data_len,
                          char *buf, long cap) {
  char path[4096];
  if (fm_bookmarks_path(path, sizeof path) != 0) {
    errno = ENOENT;
    return fm_msg(buf, cap, "no config directory");
  }
  char parent[4096];
  snprintf(parent, sizeof parent, "%s", path);
  char *slash = strrchr(parent, '/');
  if (slash) {
    *slash = '\0';
    if (fm_mkdir_p(parent) != 0) return fm_msg(buf, cap, parent);
  }
  char tmp[4096];
  snprintf(tmp, sizeof tmp, "%s.tmp", path);
  FILE *f = fopen(tmp, "w");
  if (!f) return fm_msg(buf, cap, tmp);
  if (data_len > 0 &&
      fwrite(data, 1, (size_t)data_len, f) != (size_t)data_len) {
    int e = errno;
    fclose(f);
    unlink(tmp);
    errno = e;
    return fm_msg(buf, cap, tmp);
  }
  if (fclose(f) != 0 || rename(tmp, path) != 0) {
    int e = errno;
    unlink(tmp);
    errno = e;
    return fm_msg(buf, cap, path);
  }
  return 0;
}

/* Copy text (selected paths, one per line) to the system
 * clipboard when the host supports it. The internal file
 * clipboard is authoritative for paste; this is a courtesy
 * for other applications and may fail headlessly. */
long fm_clipboard_set(const char *text, long len) {
  /* The selftest fixture must not touch the real
   * clipboard; the status line is the proof there. */
  if (getenv("FM_SELFTEST")) return 0;
  return tokui_host_clipboard_set(text, len);
}

/* ---- thumbnails ----
 * XDG thumbnail cache convention: PNG thumbnails (max
 * 128x128, the "normal" size) in
 * $XDG_CACHE_HOME/thumbnails/normal/<md5>.png where the
 * name is the MD5 of the canonical file:// URI, with
 * Thumb::URI and Thumb::MTime PNG text chunks. Failures
 * leave a marker in thumbnails/fail/tok-ui/ so a broken
 * or undecodable file is not retried until it changes.
 * FM_THUMB_DIR overrides the cache root for tests.
 *
 * Decoding uses system tools detected at runtime, in
 * order per format: ffmpeg, ImageMagick (magick/convert),
 * gdk-pixbuf-thumbnailer, and format tools (djxl for
 * JPEG XL, dwebp, rsvg-convert/inkscape for SVG,
 * heif-convert/avifdec, dcraw/exiftool embedded previews
 * for camera RAW). Animated images use the first frame.
 * When no tool can decode a small PNG/JPEG/GIF/PPM/
 * lossless-WebP, the original is returned for the
 * toolkit's native decoder (return 0). Otherwise the
 * caller shows the generic image icon: never a fake
 * preview. */

static const char *fm_ext_of(const char *path) {
  const char *dot = strrchr(path, '.');
  const char *slash = strrchr(path, '/');
  if (!dot || (slash && dot < slash) || dot == path)
    return "";
  return dot + 1;
}

/* fm_ext_is: returns the ext is. */
static int fm_ext_is(const char *path, const char *ext) {
  const char *e = fm_ext_of(path);
  while (*e && *ext) {
    if (tolower((unsigned char)*e) != *ext) return 0;
    e++;
    ext++;
  }
  return *e == '\0' && *ext == '\0';
}

/* fm_is_raw_ext: returns the is raw ext. */
static int fm_is_raw_ext(const char *path) {
  static const char *raw[] = {
      "cr2", "cr3", "nef", "arw", "dng", "orf", "rw2",
      "pef", "srw", "raf", "iiq", "3fr", "erf", "kdc",
      "mrw", "nrw", "x3f", 0};
  for (int i = 0; raw[i]; i++)
    if (fm_ext_is(path, raw[i])) return 1;
  return 0;
}

/* fm_is_image_ext: returns the is image ext. */
static int fm_is_image_ext(const char *path) {
  static const char *imgs[] = {
      "jpg", "jpeg", "jpe", "jfif", "pjpeg", "png",
      "gif", "bmp", "dib", "tif", "tiff", "webp", "svg",
      "svgz", "avif", "heic", "heif", "hif", "ico",
      "ppm", "pgm", "pbm", "pnm", "pam", "tga", "qoi",
      "jxl", "jpegplus", "jplus", "xbm", "xpm", 0};
  for (int i = 0; imgs[i]; i++)
    if (fm_ext_is(path, imgs[i])) return 1;
  return fm_is_raw_ext(path);
}

/* MD5 (RFC 1321), needed for the thumbnail cache name. */
typedef struct {
  unsigned int a, b, c, d;
  unsigned long long len;
  unsigned char buf[64];
  size_t buflen;
} fm_md5;

static const unsigned int fm_md5_k[64] = {
    0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee,
    0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
    0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be,
    0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
    0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa,
    0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
    0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed,
    0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
    0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c,
    0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
    0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05,
    0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
    0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039,
    0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
    0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1,
    0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391};
static const int fm_md5_s[64] = {
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    7, 12, 17, 22, 5, 9,  14, 20, 5, 9,  14, 20,
    5, 9,  14, 20, 5, 9,  14, 20, 4, 11, 16, 23,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
    6, 10, 15, 21};

#define FM_ROTL(x, n) (((x) << (n)) | ((x) >> (32 - (n))))

/* fm_md5_block: returns the md5 block. */
static void fm_md5_block(fm_md5 *m, const unsigned char *p) {
  unsigned int w[16];
  for (int i = 0; i < 16; i++)
    w[i] = (unsigned int)p[i * 4] |
           ((unsigned int)p[i * 4 + 1] << 8) |
           ((unsigned int)p[i * 4 + 2] << 16) |
           ((unsigned int)p[i * 4 + 3] << 24);
  unsigned int a = m->a, b = m->b, c = m->c, d = m->d;
  for (int i = 0; i < 64; i++) {
    unsigned int f;
    int g;
    if (i < 16) {
      f = (b & c) | (~b & d);
      g = i;
    } else if (i < 32) {
      f = (d & b) | (~d & c);
      g = (5 * i + 1) % 16;
    } else if (i < 48) {
      f = b ^ c ^ d;
      g = (3 * i + 5) % 16;
    } else {
      f = c ^ (b | ~d);
      g = (7 * i) % 16;
    }
    unsigned int tmp = d;
    d = c;
    c = b;
    b = b + FM_ROTL(a + f + fm_md5_k[i] + w[g],
                    fm_md5_s[i]);
    a = tmp;
  }
  m->a += a;
  m->b += b;
  m->c += c;
  m->d += d;
}

/* fm_md5_hex: returns the md5 hex digit. */
static void fm_md5_hex(const char *input, char out[33]) {
  fm_md5 m = {0x67452301, 0xefcdab89, 0x98badcfe,
              0x10325476, 0, {0}, 0};
  const unsigned char *p = (const unsigned char *)input;
  size_t n = strlen(input);
  m.len = n;
  while (n >= 64) {
    fm_md5_block(&m, p);
    p += 64;
    n -= 64;
  }
  memcpy(m.buf, p, n);
  m.buflen = n;
  unsigned long long bits = m.len * 8;
  m.buf[m.buflen++] = 0x80;
  if (m.buflen > 56) {
    while (m.buflen < 64) m.buf[m.buflen++] = 0;
    fm_md5_block(&m, m.buf);
    m.buflen = 0;
  }
  while (m.buflen < 56) m.buf[m.buflen++] = 0;
  for (int i = 0; i < 8; i++)
    m.buf[56 + i] = (unsigned char)(bits >> (8 * i));
  fm_md5_block(&m, m.buf);
  unsigned int v[4] = {m.a, m.b, m.c, m.d};
  static const char *hex = "0123456789abcdef";
  for (int i = 0; i < 4; i++)
    for (int j = 0; j < 4; j++) {
      unsigned char byte = (v[i] >> (8 * j)) & 0xff;
      out[(i * 4 + j) * 2] = hex[byte >> 4];
      out[(i * 4 + j) * 2 + 1] = hex[byte & 15];
    }
  out[32] = '\0';
}

/* Canonical file:// URI with percent-encoding. */
static int fm_file_uri(const char *path, char *dst,
                       size_t cap) {
  int n = snprintf(dst, cap, "file://");
  if (n < 0 || (size_t)n >= cap) return -1;
  size_t used = (size_t)n;
  for (const unsigned char *p =
           (const unsigned char *)path;
       *p; p++) {
    if (isalnum(*p) || *p == '/' || *p == '.' ||
        *p == '-' || *p == '_' || *p == '~') {
      if (used + 1 >= cap) return -1;
      dst[used++] = (char)*p;
    } else {
      if (used + 3 >= cap) return -1;
      used += (size_t)snprintf(dst + used, cap - used,
                               "%%%02X", *p);
    }
  }
  dst[used] = '\0';
  return 0;
}

/* fm_thumb_root: returns the scroll thumb root. */
static int fm_thumb_root(char *dst, size_t cap) {
  const char *over = getenv("FM_THUMB_DIR");
  if (over && *over)
    return snprintf(dst, cap, "%s", over) >= (int)cap
               ? -1 : 0;
  const char *xdg = getenv("XDG_CACHE_HOME");
  if (xdg && *xdg)
    return snprintf(dst, cap, "%s/thumbnails", xdg) >=
                   (int)cap
               ? -1 : 0;
  const char *home = fm_home_dir();
  if (!home) return -1;
  return snprintf(dst, cap, "%s/.cache/thumbnails",
                  home) >= (int)cap
             ? -1 : 0;
}

/* fm_have_tool: returns the have tool. */
static int fm_have_tool(const char *name) {
  if (strchr(name, '/')) return access(name, X_OK) == 0;
  const char *path = getenv("PATH");
  if (!path) path = "/usr/bin:/bin";
  char buf[4096];
  snprintf(buf, sizeof buf, "%s", path);
  for (char *dir = strtok(buf, ":"); dir;
       dir = strtok(0, ":")) {
    char full[4096];
    snprintf(full, sizeof full, "%s/%s",
             dir[0] ? dir : ".", name);
    if (access(full, X_OK) == 0) return 1;
  }
  return 0;
}

/* fm_fs_has_tool: host filesystem seam: returns the fs presence tool. */
/* UI: host seam — filesystem operations for the file panes. */
long fm_fs_has_tool(const char *name, long name_len) {
  char tool[256];
  if (fm_slice_path(tool, sizeof tool, name, name_len) != 0)
    return 0;
  return fm_have_tool(tool) ? 1 : 0;
}

/* Run a tool quietly with a timeout. stdout_to, when
 * given, receives the child's stdout (embedded-preview
 * extraction). Returns 0 only on exit status 0. */
static int fm_run_tool(char *const argv[],
                       const char *stdout_to) {
  /* fm_fs_open ignores SIGCHLD so launched apps reap
   * themselves; that would make waitpid fail here, so
   * restore the default disposition for the tool run
   * and put the previous one back afterwards. */
  struct sigaction prev;
  struct sigaction dfl;
  memset(&dfl, 0, sizeof dfl);
  dfl.sa_handler = SIG_DFL;
  sigaction(SIGCHLD, &dfl, &prev);
  pid_t pid = fork();
  if (pid < 0) {
    sigaction(SIGCHLD, &prev, 0);
    return -1;
  }
  if (pid == 0) {
    int devnull = open("/dev/null", O_RDWR);
    if (devnull >= 0) {
      dup2(devnull, 0);
      dup2(devnull, 2);
      if (!stdout_to) dup2(devnull, 1);
    }
    if (stdout_to) {
      int out = open(stdout_to, O_WRONLY | O_CREAT |
                                     O_TRUNC, 0644);
      if (out < 0) _exit(127);
      dup2(out, 1);
    }
    execvp(argv[0], argv);
    _exit(127);
  }
  int status = 0;
  int result = -1;
  for (int waited = 0; waited < 15000; waited += 10) {
    pid_t r = waitpid(pid, &status, WNOHANG);
    if (r == pid) {
      result = WIFEXITED(status) &&
                       WEXITSTATUS(status) == 0
                   ? 0 : -1;
      break;
    }
    if (r < 0) break;
    struct timespec ts = {0, 10 * 1000 * 1000};
    nanosleep(&ts, 0);
    if (waited + 10 >= 15000) {
      kill(pid, SIGKILL);
      waitpid(pid, &status, 0);
    }
  }
  sigaction(SIGCHLD, &prev, 0);
  return result;
}

/* fm_png_dims: returns the PNG dims. */
static int fm_png_dims(const char *path, int *w, int *h) {
  FILE *f = fopen(path, "rb");
  if (!f) return -1;
  unsigned char head[24];
  size_t n = fread(head, 1, sizeof head, f);
  fclose(f);
  if (n < 24 || memcmp(head, "\x89PNG\r\n\x1a\n", 8) != 0 ||
      memcmp(head + 12, "IHDR", 4) != 0)
    return -1;
  *w = (head[16] << 24) | (head[17] << 16) |
       (head[18] << 8) | head[19];
  *h = (head[20] << 24) | (head[21] << 16) |
       (head[22] << 8) | head[23];
  return 0;
}

/* fm_crc32: returns the crc32. */
static unsigned int fm_crc32(const unsigned char *data,
                             size_t len) {
  unsigned int crc = 0xffffffffu;
  for (size_t i = 0; i < len; i++) {
    crc ^= data[i];
    for (int j = 0; j < 8; j++)
      crc = (crc >> 1) ^ (0xedb88320u & (0u - (crc & 1u)));
  }
  return crc ^ 0xffffffffu;
}

/* Insert Thumb::URI / Thumb::MTime tEXt chunks before
 * IEND, per the thumbnail specification. */
static int fm_png_stamp(const char *path, const char *uri,
                        long long mtime) {
  FILE *f = fopen(path, "rb");
  if (!f) return -1;
  fseek(f, 0, SEEK_END);
  long size = ftell(f);
  fseek(f, 0, SEEK_SET);
  if (size < 20 || size > 64 * 1024 * 1024) {
    fclose(f);
    return -1;
  }
  unsigned char *data = malloc((size_t)size);
  if (!data) { fclose(f); return -1; }
  if (fread(data, 1, (size_t)size, f) != (size_t)size) {
    free(data);
    fclose(f);
    return -1;
  }
  fclose(f);
  /* IEND is the final 12 bytes of a well-formed PNG. */
  if (memcmp(data + size - 8, "IEND", 4) != 0) {
    free(data);
    return -1;
  }
  char tmp[4096];
  snprintf(tmp, sizeof tmp, "%s.stamp", path);
  FILE *out = fopen(tmp, "wb");
  if (!out) { free(data); return -1; }
  fwrite(data, 1, (size_t)size - 12, out);
  const char *keys[2] = {"Thumb::URI", "Thumb::MTime"};
  char mtime_text[32];
  snprintf(mtime_text, sizeof mtime_text, "%lld", mtime);
  const char *vals[2] = {uri, mtime_text};
  for (int i = 0; i < 2; i++) {
    size_t klen = strlen(keys[i]);
    size_t vlen = strlen(vals[i]);
    size_t clen = klen + 1 + vlen;
    unsigned char chunk[8192];
    if (clen + 12 > sizeof chunk) continue;
    chunk[0] = (unsigned char)(clen >> 24);
    chunk[1] = (unsigned char)(clen >> 16);
    chunk[2] = (unsigned char)(clen >> 8);
    chunk[3] = (unsigned char)clen;
    memcpy(chunk + 4, "tEXt", 4);
    memcpy(chunk + 8, keys[i], klen + 1);
    memcpy(chunk + 8 + klen + 1, vals[i], vlen);
    unsigned int crc = fm_crc32(chunk + 4, 4 + clen);
    size_t at = 8 + clen;
    chunk[at] = (unsigned char)(crc >> 24);
    chunk[at + 1] = (unsigned char)(crc >> 16);
    chunk[at + 2] = (unsigned char)(crc >> 8);
    chunk[at + 3] = (unsigned char)crc;
    fwrite(chunk, 1, at + 4, out);
  }
  fwrite(data + size - 12, 1, 12, out);
  free(data);
  if (fclose(out) != 0 || rename(tmp, path) != 0) {
    unlink(tmp);
    return -1;
  }
  return 0;
}

/* Scale an image file to fit 128x128 PNG at out, using
 * ffmpeg or ImageMagick. */
static int fm_thumb_scale(const char *src, const char *out) {
  if (fm_have_tool("ffmpeg")) {
    char *argv[] = {"ffmpeg", "-v", "error", "-y",
                    "-i", (char *)src,
                    "-frames:v", "1",
                    "-vf",
                    "scale=128:128:"
                    "force_original_aspect_ratio=decrease",
                    (char *)out, 0};
    if (fm_run_tool(argv, 0) == 0 && fm_exists(out))
      return 0;
  }
  const char *magick = fm_have_tool("magick") ? "magick"
                       : fm_have_tool("convert")
                           ? "convert" : 0;
  if (magick) {
    char input[4096];
    snprintf(input, sizeof input, "%s[0]", src);
    char *argv[] = {(char *)magick, input, "-auto-orient",
                    "-thumbnail", "128x128",
                    (char *)out, 0};
    if (fm_run_tool(argv, 0) == 0 && fm_exists(out))
      return 0;
  }
  return -1;
}

/* Decode src to a full-size PNG at tmp with a format
 * tool, then scale it to out. */
static int fm_thumb_via(const char *src, const char *tmp,
                        const char *out) {
  int w = 0, h = 0;
  if (fm_png_dims(tmp, &w, &h) == 0 && w <= 256 &&
      h <= 256) {
    if (rename(tmp, out) == 0) return 0;
    if (fm_copy_tree(tmp, out) == 0) {
      unlink(tmp);
      return 0;
    }
  }
  int rc = fm_thumb_scale(tmp, out);
  unlink(tmp);
  (void)src;
  return rc;
}

/* Try every decoder route for src; write PNG to out. */
static int fm_thumb_generate(const char *src,
                             const char *out) {
  /* FM_THUMB_TOOLS=none disables external decoders
   * (native small-image fallback only); a documented
   * test hook and an escape hatch for slow tools. */
  const char *tools = getenv("FM_THUMB_TOOLS");
  if (tools && strcmp(tools, "none") == 0) return -1;
  char tmp[4096];
  snprintf(tmp, sizeof tmp, "%s.full.png", out);
  unlink(out);
  unlink(tmp);
  /* ffmpeg covers most formats directly, first frame
   * for animated images (WebP/GIF/JXL/AVIF/HEIC via
   * their codecs when the build includes them). */
  if (fm_thumb_scale(src, out) == 0) return 0;
  if (fm_have_tool("gdk-pixbuf-thumbnailer")) {
    char *argv[] = {"gdk-pixbuf-thumbnailer", "-s", "128",
                    (char *)src, (char *)out, 0};
    if (fm_run_tool(argv, 0) == 0 && fm_exists(out))
      return 0;
  }
  if ((fm_ext_is(src, "jxl") || fm_ext_is(src, "jpegplus") ||
       fm_ext_is(src, "jplus")) &&
      fm_have_tool("djxl")) {
    char *argv[] = {"djxl", (char *)src, tmp, 0};
    if (fm_run_tool(argv, 0) == 0 && fm_exists(tmp) &&
        fm_thumb_via(src, tmp, out) == 0)
      return 0;
  }
  if (fm_ext_is(src, "webp") && fm_have_tool("dwebp")) {
    char *argv[] = {"dwebp", (char *)src, "-o", tmp, 0};
    if (fm_run_tool(argv, 0) == 0 && fm_exists(tmp) &&
        fm_thumb_via(src, tmp, out) == 0)
      return 0;
  }
  if ((fm_ext_is(src, "svg") || fm_ext_is(src, "svgz")) &&
      fm_have_tool("rsvg-convert")) {
    char *argv[] = {"rsvg-convert", "-w", "128", "-h",
                    "128", (char *)src, "-o", (char *)out, 0};
    if (fm_run_tool(argv, 0) == 0 && fm_exists(out))
      return 0;
  }
  if ((fm_ext_is(src, "heic") || fm_ext_is(src, "heif") ||
       fm_ext_is(src, "hif")) &&
      fm_have_tool("heif-convert")) {
    char *argv[] = {"heif-convert", (char *)src, tmp, 0};
    if (fm_run_tool(argv, 0) == 0 && fm_exists(tmp) &&
        fm_thumb_via(src, tmp, out) == 0)
      return 0;
  }
  if (fm_ext_is(src, "avif") && fm_have_tool("avifdec")) {
    char *argv[] = {"avifdec", (char *)src, tmp, 0};
    if (fm_run_tool(argv, 0) == 0 && fm_exists(tmp) &&
        fm_thumb_via(src, tmp, out) == 0)
      return 0;
  }
  if (fm_is_raw_ext(src)) {
    /* Embedded preview extraction; never a full RAW
     * conversion guess. */
    if (fm_have_tool("exiftool")) {
      char *argv[] = {"exiftool", "-b", "-ThumbnailImage",
                      (char *)src, 0};
      if (fm_run_tool(argv, tmp) == 0 && fm_exists(tmp)) {
        struct stat st;
        if (stat(tmp, &st) == 0 && st.st_size > 0 &&
            fm_thumb_scale(tmp, out) == 0) {
          unlink(tmp);
          return 0;
        }
      }
      char *argv2[] = {"exiftool", "-b", "-PreviewImage",
                       (char *)src, 0};
      if (fm_run_tool(argv2, tmp) == 0 && fm_exists(tmp)) {
        struct stat st;
        if (stat(tmp, &st) == 0 && st.st_size > 0 &&
            fm_thumb_scale(tmp, out) == 0) {
          unlink(tmp);
          return 0;
        }
      }
    }
    if (fm_have_tool("dcraw")) {
      char *argv[] = {"dcraw", "-e", "-c", (char *)src, 0};
      if (fm_run_tool(argv, tmp) == 0 && fm_exists(tmp)) {
        struct stat st;
        if (stat(tmp, &st) == 0 && st.st_size > 0 &&
            fm_thumb_scale(tmp, out) == 0) {
          unlink(tmp);
          return 0;
        }
      }
    }
  }
  unlink(tmp);
  unlink(out);
  return -1;
}

/* Dimensions of formats the toolkit decodes natively
 * (PNG, JPEG, GIF, PPM/PAM, lossless WebP), for the
 * small-original fallback. -1 when not native/unknown. */
static int fm_native_dims(const char *path, int *w,
                          int *h) {
  FILE *f = fopen(path, "rb");
  if (!f) return -1;
  unsigned char head[64];
  size_t n = fread(head, 1, sizeof head, f);
  if (n < 16) { fclose(f); return -1; }
  if (memcmp(head, "\x89PNG\r\n\x1a\n", 8) == 0) {
    fclose(f);
    return fm_png_dims(path, w, h);
  }
  if (memcmp(head, "GIF8", 4) == 0) {
    *w = head[6] | (head[7] << 8);
    *h = head[8] | (head[9] << 8);
    fclose(f);
    return 0;
  }
  if (head[0] == 'P' && (head[1] == '6' || head[1] == '3' ||
                         head[1] == '7')) {
    /* crude header scan for width/height numbers */
    char text[65];
    memcpy(text, head, n);
    text[n] = '\0';
    int vals[2] = {0, 0};
    int found = 0;
    for (char *p = text + 2; *p && found < 2; p++) {
      if (isdigit((unsigned char)*p) &&
          !isdigit((unsigned char)p[-1])) {
        vals[found++] = atoi(p);
      }
    }
    fclose(f);
    if (found == 2) { *w = vals[0]; *h = vals[1]; return 0; }
    return -1;
  }
  if (memcmp(head, "RIFF", 4) == 0 &&
      memcmp(head + 8, "WEBP", 4) == 0 &&
      memcmp(head + 12, "VP8L", 4) == 0 && n >= 25) {
    /* VP8L: 14-bit width-1 and height-1 after the
     * 0x2f signature byte at offset 20. */
    unsigned int bits = head[21] | (head[22] << 8) |
                        (head[23] << 16) |
                        ((unsigned int)head[24] << 24);
    *w = (int)(bits & 0x3fff) + 1;
    *h = (int)((bits >> 14) & 0x3fff) + 1;
    fclose(f);
    return 0;
  }
  if (head[0] == 0xff && head[1] == 0xd8) {
    /* JPEG: walk segments to a start-of-frame. */
    fseek(f, 2, SEEK_SET);
    int c;
    while ((c = fgetc(f)) != EOF) {
      if (c != 0xff) continue;
      int marker = fgetc(f);
      if (marker == EOF) break;
      if (marker >= 0xc0 && marker <= 0xcf &&
          marker != 0xc4 && marker != 0xc8 &&
          marker != 0xcc) {
        unsigned char seg[7];
        if (fread(seg, 1, 7, f) != 7) break;
        *h = (seg[3] << 8) | seg[4];
        *w = (seg[5] << 8) | seg[6];
        fclose(f);
        return 0;
      }
      int hi = fgetc(f), lo = fgetc(f);
      if (hi == EOF || lo == EOF) break;
      long len = ((hi << 8) | lo) - 2;
      if (len < 0 || fseek(f, len, SEEK_CUR) != 0) break;
    }
    fclose(f);
    return -1;
  }
  fclose(f);
  return -1;
}

/* Thumbnail for path: >0 length of the cached PNG path
 * in buf, 0 = use the original (small native format),
 * -1 = no preview available (show the fallback icon). */
long fm_fs_thumbnail(const char *path, long path_len,
                     char *buf, long cap) {
  char src[4096];
  if (fm_slice_path(src, sizeof src, path, path_len) != 0)
    return -1;
  if (!fm_is_image_ext(src)) return -1;
  struct stat st;
  if (stat(src, &st) != 0 || !S_ISREG(st.st_mode))
    return -1;
  char root[4096], uri[8192], md5[33];
  if (fm_thumb_root(root, sizeof root) != 0 ||
      fm_file_uri(src, uri, sizeof uri) != 0)
    return -1;
  fm_md5_hex(uri, md5);
  char normal[4096], faildir[4096], thumb[4096],
      failmark[4096];
  snprintf(normal, sizeof normal, "%s/normal", root);
  snprintf(faildir, sizeof faildir, "%s/fail/tok-ui",
           root);
  snprintf(thumb, sizeof thumb, "%s/%s.png", normal, md5);
  snprintf(failmark, sizeof failmark, "%s/%s.png",
           faildir, md5);
  struct stat tst;
  if (stat(thumb, &tst) == 0 &&
      tst.st_mtime >= st.st_mtime && tst.st_size > 0) {
    long n = (long)strlen(thumb);
    if (n >= cap) return -1;
    memcpy(buf, thumb, (size_t)n);
    return n;
  }
  if (stat(failmark, &tst) == 0 &&
      tst.st_mtime >= st.st_mtime)
    return -1;
  if (fm_mkdir_p(normal) == 0) {
    char tmpout[4096];
    snprintf(tmpout, sizeof tmpout, "%s/.tmp-%ld.png",
             normal, (long)getpid());
    if (fm_thumb_generate(src, tmpout) == 0) {
      fm_png_stamp(tmpout, uri, (long long)st.st_mtime);
      if (rename(tmpout, thumb) == 0) {
        unlink(failmark);
        long n = (long)strlen(thumb);
        if (n >= cap) return -1;
        memcpy(buf, thumb, (size_t)n);
        return n;
      }
      unlink(tmpout);
    }
  }
  /* No decoder route: a small natively-decodable
   * original is an honest preview; anything else gets
   * the fallback icon and a fail marker. */
  int w = 0, h = 0;
  if (fm_native_dims(src, &w, &h) == 0 && w > 0 && h > 0 &&
      (long long)w * h <= 65536)
    return 0;
  const char *tools = getenv("FM_THUMB_TOOLS");
  if ((!tools || strcmp(tools, "none") != 0) &&
      fm_mkdir_p(faildir) == 0) {
    FILE *f = fopen(failmark, "w");
    if (f) fclose(f);
  }
  return -1;
}
