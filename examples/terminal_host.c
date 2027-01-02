/* Native host shim for examples/terminal.tok.
 *
 * The application logic is the Tok program; this shim owns
 * only the window (through hosts/linux_wayland.c,
 * tokui_host_run), the shell session, the clipboard seam,
 * and the optional assistant endpoint request. No browser,
 * no HTML.
 *
 * Shell sessions: up to eight independent tab sessions,
 * each a real shell process ($SHELL when it is
 * executable, otherwise /bin/sh) attached to a pseudo-
 * terminal via forkpty when available, with echo disabled
 * so the transcript holds command output rather than typed
 * echo. When forkpty is unavailable or fails, the session
 * falls back to plain pipes and the application labels it
 * as such; a pipe session is not a terminal and programs
 * that require one will not work in it. Commands run one
 * at a time: the shim writes the command, then a marker
 * line that reports the exit status and working directory,
 * and reads until that marker, a timeout, or end of file.
 * This is a command-at-a-time terminal, not a full
 * terminal emulator: ANSI escape sequences are stripped,
 * and full-screen or interactive programs are not
 * supported. On timeout the shim interrupts the command
 * (Ctrl-C on the pseudo-terminal, SIGINT to the process
 * group on pipes); if the session does not recover it is
 * restarted in the last known directory and the result
 * header says so. Shell integration is captured, not
 * painted: OSC 0/2 window title, OSC 7 working directory
 * and BEL are reported in the result header alongside the
 * marker exit status and directory. The shim also owns
 * the clipboard read seam, the audible bell, opening
 * http/https/mailto links with xdg-open (validation only
 * when TOK_UI_TERM_NO_OPEN=1, for tests), pseudo-terminal
 * size updates, and the preferences file
 * ($TOK_UI_TERM_CONFIG, else
 * $XDG_CONFIG_HOME/tok-ui/terminal.conf, else
 * ~/.config/tok-ui/terminal.conf; written atomically,
 * mode 0600). Transparency is not offered: the Wayland
 * host paints an opaque buffer and has no alpha surface
 * contract, so the application does not pretend otherwise.
 *
 * Assistant endpoint (optional, off unless configured):
 * TOK_UI_AI_URL names an endpoint and TOK_UI_AI_KEY an
 * optional bearer key. Both are read from the environment
 * only; no credential is compiled in, returned to the
 * application, or logged. The application sends a request
 * only when the user explicitly asks the assistant for
 * help. The request is a JSON POST {"kind": ..., "prompt":
 * ...}; the response may be plain text or a JSON object
 * with a "text", "content", "command" or "response" string
 * field. http:// endpoints use the small built-in client
 * below. https:// endpoints require libcurl: build with
 * TM_HAVE_CURL (examples/build-terminal.sh does this when
 * libcurl development files are present); without it an
 * https:// endpoint is reported as unsupported and the
 * application falls back to its local heuristics, labelled
 * as such.
 *
 * Tok slices cross as (ptr, len); scalar args are i64.
 */
#define _POSIX_C_SOURCE 200809L
#define _DEFAULT_SOURCE 1
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <ctype.h>
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <pwd.h>
#include <signal.h>
#include <time.h>
#include <unistd.h>
#include <sys/ioctl.h>
#include <sys/types.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <netdb.h>
#include <sys/socket.h>
#include "../hosts/tokui_host.h"

#if defined(__linux__) || defined(__APPLE__) || \
    defined(__FreeBSD__) || defined(__NetBSD__) || \
    defined(__OpenBSD__)
#include <pty.h>
#include <termios.h>
#define TM_HAVE_PTY 1
#endif

#ifdef TM_HAVE_CURL
#include <curl/curl.h>
#endif

/* Tok exports (examples/terminal.tok). */
extern long tm_app_render(long w, long h, long rgba,
                          long stride);
/* tm_app_event: host seam: handles one host event and reports whether
 * a repaint is needed. */
/* UI: host seam — window events and frame rendering. */
extern long tm_app_event(long type, long x, long y,
                         long a, long b);
/* tm_app_resize: host seam: records a host window resize. */
/* UI: host seam — window events and frame rendering. */
extern long tm_app_resize(long w, long h);

/* tm_render: host render callback: forwards to the application frame
 * renderer. */
/* UI: host seam — window events and frame rendering. */
static int tm_render(void *user, uint8_t *rgba, int w,
                     int h, int stride) {
  (void)user;
  return (int)tm_app_render(w, h, (long)(uintptr_t)rgba,
                            stride);
}

/* tm_event: host event callback: forwards to the application event
 * handler. */
/* UI: host seam — window events and frame rendering. */
static int tm_event(void *user, const TokuiHostEvent *ev) {
  (void)user;
  if (ev->type == TOKUI_EV_RESIZE)
    return (int)tm_app_resize(ev->w, ev->h);
  long a = ev->button + ev->mods * 256L +
           (long)ev->key * 65536L;
  long b = ev->type == TOKUI_EV_SCROLL ? ev->dy
           : ev->type == TOKUI_EV_TEXT ? (long)ev->ch
                                       : 0;
  return (int)tm_app_event(ev->type, ev->x, ev->y, a, b);
}

/* Called from Tok main. Title crosses as a slice. */
long tm_host_run(const char *title, long title_len,
                 long w, long h) {
  char buf[128];
  long n = title_len < (long)sizeof buf - 1
               ? title_len
               : (long)sizeof buf - 1;
  memcpy(buf, title, (size_t)n);
  buf[n] = '\0';
  TokuiHostApp app;
  app.user = 0;
  app.render = tm_render;
  app.event = tm_event;
  return tokui_host_run(buf, (int)w, (int)h, &app);
}

/* tm_host_quit: returns the host quit. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long tm_host_quit(void) {
  tokui_host_quit();
  return 0;
}

/* tm_host_minimize: minimises the host. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long tm_host_minimize(void) {
  return tokui_host_minimize();
}

/* tm_host_maximize_toggle: toggles the host maximize. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long tm_host_maximize_toggle(void) {
  return tokui_host_maximize_toggle();
}

/* Row copy for the Tok renderer: dst is a raw host
 * buffer address, src crosses as a slice. */
long tm_memcpy(long dst, const uint8_t *src, long len) {
  memcpy((void *)(uintptr_t)dst, src, (size_t)len);
  return len;
}

/* tm_clipboard_set: sets the clipboard. */
long tm_clipboard_set(const char *text, long len) {
  return tokui_host_clipboard_set(text, len) == 0 ? 0 : -1;
}

/* Clipboard read for paste. Returns bytes copied (the
 * host reports the full length; text past cap is cut and
 * the caller labels the paste truncated), or -1 when the
 * host has no clipboard text to give. */
long tm_clipboard_get(char *buf, long cap) {
  if (!buf || cap <= 0) return -1;
  long n = tokui_host_clipboard_get(buf, cap);
  if (n < 0) return -1;
  return n < cap ? n : cap;
}

/* Audible bell: BEL to the controlling terminal when one
 * exists. Returns 0 when written, -1 when there is no
 * terminal to ring (the visual bell still shows). */
long tm_bell(long audible) {
  if (!audible) return 0;
  int fd = open("/dev/tty", O_WRONLY);
  if (fd < 0) {
    if (!isatty(STDERR_FILENO)) return -1;
    fd = STDERR_FILENO;
  }
  ssize_t w = write(fd, "\a", 1);
  if (fd != STDERR_FILENO) close(fd);
  return w == 1 ? 0 : -1;
}

/* Open a detected link. Only http, https and mailto are
 * accepted; anything else is refused before any process
 * starts. Returns 0 when xdg-open was started, 1 when
 * TOK_UI_TERM_NO_OPEN=1 made this validation-only, -1 on
 * a refused or malformed link. */
static int tm_no_open = 0;
/* Self-test seam: validation-only link opening. */
long tm_set_no_open(long on) {
  tm_no_open = on != 0;
  return 0;
}

/* tm_open_url: opens the url. */
long tm_open_url(const char *url, long len) {
  if (!url || len <= 0 || len >= 4096) return -1;
  char buf[4096];
  memcpy(buf, url, (size_t)len);
  buf[len] = '\0';
  for (long i = 0; i < len; i++)
    if ((unsigned char)buf[i] <= ' ' || buf[i] == 0x7f)
      return -1;
  if (strncmp(buf, "http://", 7) != 0 &&
      strncmp(buf, "https://", 8) != 0 &&
      strncmp(buf, "mailto:", 7) != 0)
    return -1;
  const char *no = getenv("TOK_UI_TERM_NO_OPEN");
  if (tm_no_open || (no && strcmp(no, "1") == 0)) return 1;
  pid_t pid = fork();
  if (pid < 0) return -1;
  if (pid == 0) {
    setsid();
    int devnull = open("/dev/null", O_RDWR);
    if (devnull >= 0) {
      dup2(devnull, STDIN_FILENO);
      dup2(devnull, STDOUT_FILENO);
      dup2(devnull, STDERR_FILENO);
    }
    execlp("xdg-open", "xdg-open", buf, (char *)0);
    _exit(127);
  }
  return 0;
}

/* ---- preferences file ---- */

static char tm_prefs_override[4096] = "";
/* Self-test seam: point preferences at a scratch file so
 * a test run never rewrites the user's configuration. */
long tm_prefs_set_path(const char *path, long len) {
  if (!path || len <= 0 || len >= (long)sizeof tm_prefs_override)
    return -1;
  memcpy(tm_prefs_override, path, (size_t)len);
  tm_prefs_override[len] = '\0';
  return 0;
}

/* tm_prefs_path_str: returns the preferences path string. */
static int tm_prefs_path_str(char *out, long cap) {
  if (tm_prefs_override[0]) {
    if ((long)strlen(tm_prefs_override) >= cap) return -1;
    strcpy(out, tm_prefs_override);
    return 0;
  }
  const char *env = getenv("TOK_UI_TERM_CONFIG");
  if (env && *env) {
    if ((long)strlen(env) >= cap) return -1;
    strcpy(out, env);
    return 0;
  }
  const char *xdg = getenv("XDG_CONFIG_HOME");
  const char *home = getenv("HOME");
  int n;
  if (xdg && *xdg)
    n = snprintf(out, (size_t)cap, "%s/tok-ui/terminal.conf",
                 xdg);
  else if (home && *home)
    n = snprintf(out, (size_t)cap,
                 "%s/.config/tok-ui/terminal.conf", home);
  else
    return -1;
  return n > 0 && n < cap ? 0 : -1;
}

/* tm_prefs_path: returns the preferences path. */
long tm_prefs_path(char *buf, long cap) {
  char path[4096];
  if (tm_prefs_path_str(path, sizeof path) != 0) return -1;
  long n = (long)strlen(path);
  if (n >= cap) return -1;
  memcpy(buf, path, (size_t)n);
  return n;
}

/* tm_prefs_load: loads the preferences. */
long tm_prefs_load(char *buf, long cap) {
  char path[4096];
  if (!buf || cap <= 0) return -1;
  if (tm_prefs_path_str(path, sizeof path) != 0) return -1;
  int fd = open(path, O_RDONLY);
  if (fd < 0) return -1;
  long used = 0;
  while (used < cap) {
    ssize_t r = read(fd, buf + used, (size_t)(cap - used));
    if (r < 0) {
      if (errno == EINTR) continue;
      close(fd);
      return -1;
    }
    if (r == 0) break;
    used += r;
  }
  close(fd);
  return used;
}

/* tm_mkdir_p: returns the mkdir p. */
static int tm_mkdir_p(char *path) {
  /* Create every directory component of path's dirname. */
  for (char *p = path + 1; *p; p++) {
    if (*p == '/') {
      *p = '\0';
      if (mkdir(path, 0700) != 0 && errno != EEXIST) {
        *p = '/';
        return -1;
      }
      *p = '/';
    }
  }
  return 0;
}

/* tm_prefs_save: saves the preferences. */
long tm_prefs_save(const char *text, long len) {
  char path[4096], tmp[4200], dir[4096];
  if (!text || len < 0) return -1;
  if (tm_prefs_path_str(path, sizeof path) != 0) return -1;
  snprintf(dir, sizeof dir, "%s", path);
  if (tm_mkdir_p(dir) != 0) return -1;
  int n = snprintf(tmp, sizeof tmp, "%s.tmp%ld", path,
                   (long)getpid());
  if (n <= 0 || n >= (int)sizeof tmp) return -1;
  int fd = open(tmp, O_WRONLY | O_CREAT | O_TRUNC, 0600);
  if (fd < 0) return -1;
  long used = 0;
  while (used < len) {
    ssize_t w = write(fd, text + used, (size_t)(len - used));
    if (w < 0) {
      if (errno == EINTR) continue;
      close(fd);
      unlink(tmp);
      return -1;
    }
    used += w;
  }
  if (close(fd) != 0 || rename(tmp, path) != 0) {
    unlink(tmp);
    return -1;
  }
  return 0;
}

/* tm_copy_out: appends text to the interface source being built. */
static long tm_copy_out(char *buf, long cap,
                        const char *text) {
  long n = (long)strlen(text);
  if (n >= cap) return -1;
  memcpy(buf, text, (size_t)n);
  return n;
}

/* tm_home: returns the home directory. */
long tm_home(char *buf, long cap) {
  const char *home = getenv("HOME");
  if (!home || !*home) {
    struct passwd *pw = getpwuid(getuid());
    home = pw ? pw->pw_dir : 0;
  }
  if (!home || !*home) return -1;
  return tm_copy_out(buf, cap, home);
}

/* ---------------- shell session ---------------- */

#define TM_MODE_NONE 0
#define TM_MODE_PTY 1
#define TM_MODE_PIPES 2

/* Eight tab sessions. The macros keep the single-session
 * code below reading as before while every field it
 * touches belongs to the selected tab. */
#define TM_MAX_TABS 8
struct TmSession {
  int mode;
  pid_t pid;
  int fd_in;  /* write end (command input) */
  int fd_out; /* read end (merged output) */
  char last_cwd[4096];
  char start_dir[4096];
  long seq;
  int force_pipes;
};
static struct TmSession tm_sess[TM_MAX_TABS];
static int tm_cur = 0;
static int tm_sess_ready = 0;
static char tm_shell_path[512] = "";
/* tm_sess_ensure: ensures the sess. */
static void tm_sess_ensure(void) {
  if (tm_sess_ready) return;
  for (int i = 0; i < TM_MAX_TABS; i++) {
    tm_sess[i].mode = TM_MODE_NONE;
    tm_sess[i].pid = -1;
    tm_sess[i].fd_in = -1;
    tm_sess[i].fd_out = -1;
  }
  tm_sess_ready = 1;
}
#define tm_mode (tm_sess[tm_cur].mode)
#define tm_pid (tm_sess[tm_cur].pid)
#define tm_fd_in (tm_sess[tm_cur].fd_in)
#define tm_fd_out (tm_sess[tm_cur].fd_out)
#define tm_last_cwd (tm_sess[tm_cur].last_cwd)
#define tm_start_dir (tm_sess[tm_cur].start_dir)
#define tm_seq (tm_sess[tm_cur].seq)
#define tm_force_pipes (tm_sess[tm_cur].force_pipes)

/* Select the tab session later calls act on. Returns its
 * mode (0 none, 1 pseudo-terminal, 2 pipes), -1 invalid. */
long tm_shell_select(long tab) {
  tm_sess_ensure();
  if (tab < 0 || tab >= TM_MAX_TABS) return -1;
  tm_cur = (int)tab;
  return tm_mode;
}

/* tm_shell_tab_mode: sets the mode of the shell tab. */
long tm_shell_tab_mode(long tab) {
  tm_sess_ensure();
  if (tab < 0 || tab >= TM_MAX_TABS) return -1;
  return tm_sess[tab].mode;
}

/* tm_now_ms: returns the current the ms. */
static long tm_now_ms(void) {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return ts.tv_sec * 1000L + ts.tv_nsec / 1000000L;
}

/* tm_pick_shell: picks the shell. */
static void tm_pick_shell(void) {
  const char *sh = getenv("SHELL");
  if (sh && *sh && access(sh, X_OK) == 0 &&
      strlen(sh) < sizeof tm_shell_path) {
    strcpy(tm_shell_path, sh);
  } else {
    strcpy(tm_shell_path, "/bin/sh");
  }
}

/* tm_shell_name: returns the shell name. */
long tm_shell_name(char *buf, long cap) {
  if (!tm_shell_path[0]) tm_pick_shell();
  return tm_copy_out(buf, cap, tm_shell_path);
}

/* tm_shell_mode: sets the mode of the shell. */
long tm_shell_mode(void) { return tm_mode; }

/* tm_close_session: closes the session. */
static void tm_close_session(int hard) {
  tm_sess_ensure();
  if (tm_pid > 0) {
    if (hard) {
      kill(-tm_pid, SIGTERM);
      kill(tm_pid, SIGTERM);
      long deadline = tm_now_ms() + 500;
      int status;
      while (tm_now_ms() < deadline) {
        pid_t r = waitpid(tm_pid, &status, WNOHANG);
        if (r == tm_pid || r < 0) break;
        struct timespec ts = {0, 20000000};
        nanosleep(&ts, 0);
      }
      kill(-tm_pid, SIGKILL);
      kill(tm_pid, SIGKILL);
    }
    int status;
    while (waitpid(tm_pid, &status, 0) < 0 && errno == EINTR) {
    }
  }
  if (tm_fd_in >= 0) close(tm_fd_in);
  if (tm_fd_out >= 0 && tm_fd_out != tm_fd_in)
    close(tm_fd_out);
  tm_pid = -1;
  tm_fd_in = -1;
  tm_fd_out = -1;
  tm_mode = TM_MODE_NONE;
}

/* tm_shell_stop: stops the shell. */
long tm_shell_stop(void) {
  tm_close_session(1);
  return 0;
}

/* tm_shell_stop_all: returns the shell stop all. */
long tm_shell_stop_all(void) {
  tm_sess_ensure();
  int keep = tm_cur;
  for (int i = 0; i < TM_MAX_TABS; i++) {
    tm_cur = i;
    tm_close_session(1);
  }
  tm_cur = keep;
  return 0;
}

/* Report the window size to the selected tab's
 * pseudo-terminal (SIGWINCH follows from the ioctl).
 * Pipes have no size: returns -1, labelled by the caller.
 * 0 when the size was set. */
long tm_shell_resize(long cols, long rows) {
  tm_sess_ensure();
  if (tm_mode != TM_MODE_PTY || tm_fd_in < 0) return -1;
  if (cols < 10) cols = 10;
  if (cols > 1000) cols = 1000;
  if (rows < 3) rows = 3;
  if (rows > 500) rows = 500;
  struct winsize ws;
  memset(&ws, 0, sizeof ws);
  ws.ws_col = (unsigned short)cols;
  ws.ws_row = (unsigned short)rows;
  return ioctl(tm_fd_in, TIOCSWINSZ, &ws) == 0 ? 0 : -1;
}

/* tm_write_all: writes the all. */
static int tm_write_all(int fd, const char *data, long len) {
  long used = 0;
  while (used < len) {
    ssize_t w = write(fd, data + used, (size_t)(len - used));
    if (w < 0) {
      if (errno == EINTR) continue;
      return -1;
    }
    used += w;
  }
  return 0;
}

/* Accumulated session output for one command. Stored bytes
 * are capped; draining continues past the cap so the
 * marker is still found, and the tail is always kept so a
 * marker split across reads is recognised. */
#define TM_ACC_CAP (1024 * 1024)
static char *tm_acc = 0;
static long tm_acc_len = 0;
static int tm_acc_truncated = 0;

/* tm_acc_reset: resets the accelerator chord. */
static void tm_acc_reset(void) {
  if (!tm_acc) tm_acc = malloc(TM_ACC_CAP + 8192);
  tm_acc_len = 0;
  tm_acc_truncated = 0;
}

/* tm_acc_add: adds the accelerator chord. */
static void tm_acc_add(const char *data, long len) {
  if (!tm_acc) tm_acc_reset();
  if (!tm_acc) return;
  if (tm_acc_len + len > TM_ACC_CAP) {
    /* Keep the most recent half plus the new chunk. */
    long keep = TM_ACC_CAP / 2;
    if (keep > tm_acc_len) keep = tm_acc_len;
    memmove(tm_acc, tm_acc + (tm_acc_len - keep),
            (size_t)keep);
    tm_acc_len = keep;
    tm_acc_truncated = 1;
  }
  if (len > TM_ACC_CAP - tm_acc_len) {
    data += len - (TM_ACC_CAP - tm_acc_len);
    len = TM_ACC_CAP - tm_acc_len;
    tm_acc_truncated = 1;
  }
  memcpy(tm_acc + tm_acc_len, data, (size_t)len);
  tm_acc_len += len;
}

/* Find the marker for seq in the accumulator. On success
 * returns the offset just past the marker line, and fills
 * exit_code, cwd and out_end (offset where the command
 * output ends, before the marker's leading newline).
 * Returns -1 when the marker is not (yet) present. */
static long tm_find_marker(long seq, long *exit_code,
                           char *cwd, long cwd_cap,
                           long *out_end) {
  char needle[64];
  int nl = snprintf(needle, sizeof needle,
                    "__TM_DONE_%ld_", seq);
  for (long i = 0; i + nl <= tm_acc_len; i++) {
    if (memcmp(tm_acc + i, needle, (size_t)nl) != 0)
      continue;
    long j = i + nl;
    int neg = 0;
    if (j < tm_acc_len && tm_acc[j] == '-') {
      neg = 1;
      j++;
    }
    long value = 0;
    int digits = 0;
    while (j < tm_acc_len && isdigit((unsigned char)tm_acc[j])) {
      value = value * 10 + (tm_acc[j] - '0');
      j++;
      digits++;
    }
    if (!digits || j >= tm_acc_len || tm_acc[j] != ' ')
      continue;
    j++;
    long cwd_start = j;
    while (j + 2 < tm_acc_len &&
           !(tm_acc[j] == '_' && tm_acc[j + 1] == '_' &&
             (tm_acc[j + 2] == '\n' || tm_acc[j + 2] == '\r')))
      j++;
    if (j + 2 >= tm_acc_len) return -1; /* incomplete */
    long cwd_len = j - cwd_start;
    if (cwd_len >= cwd_cap) cwd_len = cwd_cap - 1;
    memcpy(cwd, tm_acc + cwd_start, (size_t)cwd_len);
    cwd[cwd_len] = '\0';
    *exit_code = neg ? -value : value;
    long end = i;
    if (end > 0 && tm_acc[end - 1] == '\n') end--;
    if (end > 0 && tm_acc[end - 1] == '\r') end--;
    *out_end = end;
    long past = j + 2;
    while (past < tm_acc_len &&
           (tm_acc[past] == '\r' || tm_acc[past] == '\n'))
      past++;
    return past;
  }
  return -1;
}

/* Read until the marker for seq, the deadline, or EOF.
 * Returns 1 on marker, 0 on timeout, -1 on EOF/error. */
static int tm_read_until(long seq, long deadline_ms,
                         long *exit_code, char *cwd,
                         long cwd_cap, long *out_end) {
  for (;;) {
    if (tm_find_marker(seq, exit_code, cwd, cwd_cap,
                       out_end) >= 0)
      return 1;
    long remain = deadline_ms - tm_now_ms();
    if (remain <= 0) return 0;
    struct pollfd pfd;
    pfd.fd = tm_fd_out;
    pfd.events = POLLIN;
    pfd.revents = 0;
    int pr = poll(&pfd, 1, remain > 250 ? 250 : (int)remain);
    if (pr < 0) {
      if (errno == EINTR) continue;
      return -1;
    }
    if (pr == 0) continue;
    char chunk[16384];
    ssize_t r = read(tm_fd_out, chunk, sizeof chunk);
    if (r < 0) {
      if (errno == EINTR || errno == EAGAIN) continue;
      return -1; /* EIO: pseudo-terminal slave closed */
    }
    if (r == 0) return -1;
    tm_acc_add(chunk, r);
  }
}

/* tm_send_marker: sends the marker. */
static int tm_send_marker(long seq) {
  char line[160];
  int n = snprintf(line, sizeof line,
                   "printf '\\n__TM_DONE_%ld_%%s %%s__\\n' "
                   "\"$?\" \"$PWD\"\n",
                   seq);
  return tm_write_all(tm_fd_in, line, n);
}

/* Shell integration captured from one command's output:
 * OSC 0/2 title, OSC 7 directory, standalone BEL count.
 * Reset before each command; reported in the header. */
static char tm_osc_title[512] = "";
static char tm_osc_cwd[4096] = "";
static long tm_bell_count = 0;

/* tm_osc_capture: captures the osc. */
static void tm_osc_capture(const char *body, long len) {
  /* body is the OSC payload without ESC ] or terminator. */
  long semi = -1;
  for (long i = 0; i < len; i++)
    if (body[i] == ';') { semi = i; break; }
  if (semi < 0) return;
  long code = 0;
  for (long i = 0; i < semi; i++) {
    if (!isdigit((unsigned char)body[i])) return;
    code = code * 10 + (body[i] - '0');
  }
  const char *val = body + semi + 1;
  long vlen = len - semi - 1;
  if (code == 0 || code == 2) {
    long n = vlen < (long)sizeof tm_osc_title - 1
                 ? vlen
                 : (long)sizeof tm_osc_title - 1;
    for (long i = 0; i < n; i++) {
      unsigned char c = (unsigned char)val[i];
      tm_osc_title[i] = c < 0x20 || c == 0x7f ? ' ' : (char)c;
    }
    tm_osc_title[n] = '\0';
  } else if (code == 7) {
    /* file://host/path, percent-decoded. */
    if (vlen < 7 || memcmp(val, "file://", 7) != 0) return;
    long i = 7;
    while (i < vlen && val[i] != '/') i++;
    if (i >= vlen) return;
    long used = 0;
    for (; i < vlen && used < (long)sizeof tm_osc_cwd - 1;
         i++) {
      char c = val[i];
      if (c == '%' && i + 2 < vlen &&
          isxdigit((unsigned char)val[i + 1]) &&
          isxdigit((unsigned char)val[i + 2])) {
        int hi = isdigit((unsigned char)val[i + 1])
                     ? val[i + 1] - '0'
                     : (tolower((unsigned char)val[i + 1]) -
                        'a' + 10);
        int lo = isdigit((unsigned char)val[i + 2])
                     ? val[i + 2] - '0'
                     : (tolower((unsigned char)val[i + 2]) -
                        'a' + 10);
        c = (char)(hi * 16 + lo);
        i += 2;
      }
      if ((unsigned char)c < 0x20) continue;
      tm_osc_cwd[used++] = c;
    }
    tm_osc_cwd[used] = '\0';
  }
}

/* Strip ANSI escape sequences and carriage returns, drop
 * stray marker lines, and capture shell integration
 * (OSC title/directory, BEL) instead of painting it.
 * SGR colour is stripped: this stage has no cell grid to
 * colour, and the application says so. */
static long tm_clean_output(char *dst, long cap,
                            const char *src, long len) {
  long used = 0;
  for (long i = 0; i < len; i++) {
    unsigned char c = (unsigned char)src[i];
    if (c == 0x1b && i + 1 < len) {
      char next = src[i + 1];
      if (next == '[') { /* CSI: to final byte 0x40-0x7e */
        i += 2;
        while (i < len) {
          unsigned char f = (unsigned char)src[i];
          if (f >= 0x40 && f <= 0x7e) break;
          i++;
        }
        continue;
      }
      if (next == ']') { /* OSC: to BEL or ESC backslash */
        long start = i + 2;
        i += 2;
        while (i < len && src[i] != '\a') {
          if (src[i] == 0x1b && i + 1 < len &&
              src[i + 1] == '\\')
            break;
          i++;
        }
        tm_osc_capture(src + start, i - start);
        if (i < len && src[i] == 0x1b) i++;
        continue;
      }
      if (next == 'P' || next == 'X' || next == '^' ||
          next == '_') { /* DCS/SOS/PM/APC: to ST or BEL */
        i += 2;
        while (i < len && src[i] != '\a') {
          if (src[i] == 0x1b && i + 1 < len &&
              src[i + 1] == '\\') {
            i++;
            break;
          }
          i++;
        }
        continue;
      }
      i++; /* two-byte escape */
      continue;
    }
    if (c == '\a') { tm_bell_count++; continue; }
    if (c == '\r') continue;
    if (c < 0x20 && c != '\n' && c != '\t') continue;
    if (used < cap) dst[used++] = (char)c;
  }
  return used;
}

/* Result header: one key=value line, then a title= line,
 * then the cleaned output. An OSC 7 directory replaces
 * the marker directory: it is the shell's own report. */
static int tm_write_header(char *buf, long cap,
                           long exit_code, int truncated,
                           int restarted, const char *cwd) {
  const char *dir = tm_osc_cwd[0] ? tm_osc_cwd : cwd;
  int n = snprintf(buf, (size_t)cap,
                   "exit=%ld truncated=%d restarted=%d "
                   "bell=%ld cwd=%s\ntitle=%s\n",
                   exit_code, truncated, restarted,
                   tm_bell_count, dir, tm_osc_title);
  if (n < 0) return 0;
  return n < cap ? n : (int)cap;
}

/* tm_base_name: returns the base value name. */
static const char *tm_base_name(const char *path) {
  const char *slash = strrchr(path, '/');
  return slash ? slash + 1 : path;
}

/* Spawn the shell. Returns the mode or -1. The caller runs
 * the handshake (quiet prompt + marker) afterwards. */
static int tm_spawn(const char *dir) {
  tm_pick_shell();
#ifdef TM_HAVE_PTY
  if (!tm_force_pipes) {
  struct winsize ws;
  memset(&ws, 0, sizeof ws);
  ws.ws_col = 240;
  ws.ws_row = 60;
  int master = -1;
  pid_t pid = forkpty(&master, 0, 0, &ws);
  if (pid == 0) {
    if (dir && *dir) {
      if (chdir(dir) != 0) _exit(127);
    }
    unsetenv("PWD");
    unsetenv("OLDPWD");
    setenv("TERM", "xterm", 1);
    setenv("TERM_PROGRAM", "tok-ui-terminal", 1);
    setenv("TOK_UI_TERMINAL", "1", 1);
    setenv("PS1", "", 1);
    setenv("PROMPT", "", 1);
    setenv("PROMPT_COMMAND", "", 1);
    execl(tm_shell_path, tm_shell_path, "-i", (char *)0);
    _exit(127);
  }
  if (pid > 0) {
    /* Echo off: the transcript is output, not typed echo.
     * ISIG stays on so Ctrl-C interrupts a command. */
    struct termios tio;
    if (tcgetattr(master, &tio) == 0) {
      tio.c_lflag &= ~(ECHO | ECHONL);
      tcsetattr(master, TCSANOW, &tio);
    }
    tm_pid = pid;
    tm_fd_in = master;
    tm_fd_out = master;
    tm_mode = TM_MODE_PTY;
    return tm_mode;
  }
  }
#endif
  /* Pipe fallback: no terminal, shell reads commands from
   * stdin. Not interactive, so no prompt or job control. */
  int in_pipe[2], out_pipe[2];
  if (pipe(in_pipe) != 0) return -1;
  if (pipe(out_pipe) != 0) {
    close(in_pipe[0]);
    close(in_pipe[1]);
    return -1;
  }
  pid_t pid = fork();
  if (pid == 0) {
    setsid();
    dup2(in_pipe[0], STDIN_FILENO);
    dup2(out_pipe[1], STDOUT_FILENO);
    dup2(out_pipe[1], STDERR_FILENO);
    close(in_pipe[0]);
    close(in_pipe[1]);
    close(out_pipe[0]);
    close(out_pipe[1]);
    if (dir && *dir) {
      if (chdir(dir) != 0) _exit(127);
    }
    unsetenv("PWD");
    unsetenv("OLDPWD");
    setenv("TERM", "dumb", 1);
    setenv("TERM_PROGRAM", "tok-ui-terminal", 1);
    setenv("TOK_UI_TERMINAL", "1", 1);
    execl(tm_shell_path, tm_shell_path, (char *)0);
    _exit(127);
  }
  close(in_pipe[0]);
  close(out_pipe[1]);
  if (pid < 0) {
    close(in_pipe[1]);
    close(out_pipe[0]);
    return -1;
  }
  tm_pid = pid;
  tm_fd_in = in_pipe[1];
  tm_fd_out = out_pipe[0];
  tm_mode = TM_MODE_PIPES;
  return tm_mode;
}

/* Quiet the prompt, then prove the session answers with a
 * marker (which also reports the starting directory). */
static int tm_handshake(void) {
  const char *base = tm_base_name(tm_shell_path);
  const char *quiet =
      "PS1=''; PROMPT=''; PROMPT_COMMAND=''\n";
  if (strstr(base, "fish"))
    quiet = "function fish_prompt; end\n";
  else if (strstr(base, "csh"))
    quiet = "set prompt=''\n";
  if (tm_mode == TM_MODE_PTY)
    tm_write_all(tm_fd_in, quiet, (long)strlen(quiet));
  tm_seq++;
  tm_acc_reset();
  if (tm_send_marker(tm_seq) != 0) return -1;
  long exit_code = 0, out_end = 0;
  char cwd[4096];
  int r = tm_read_until(tm_seq, tm_now_ms() + 5000,
                        &exit_code, cwd, sizeof cwd, &out_end);
  if (r != 1) return -1;
  snprintf(tm_last_cwd, sizeof tm_last_cwd, "%s", cwd);
  return 0;
}

/* Start (or restart) the session in dir ("" = the process
 * working directory). Returns 1 pseudo-terminal, 2 pipes,
 * or -1 when no session could be started. */
long tm_shell_start(const char *dir, long dir_len) {
  /* Writing to a dead shell must report an error, not
   * kill the application with SIGPIPE. */
  signal(SIGPIPE, SIG_IGN);
  tm_sess_ensure();
  char want[4096];
  want[0] = '\0';
  if (dir_len > 0) {
    if (dir_len >= (long)sizeof want) return -1;
    memcpy(want, dir, (size_t)dir_len);
    want[dir_len] = '\0';
  }
  snprintf(tm_start_dir, sizeof tm_start_dir, "%s", want);
  tm_close_session(1);
  /* Test and troubleshooting seam: force the pipe
   * session so its labelling and behaviour can be
   * verified on machines where forkpty works. */
  const char *force = getenv("TOK_UI_TERM_FORCE_PIPES");
  tm_force_pipes = force && strcmp(force, "1") == 0;
  if (tm_spawn(want) < 0) return -1;
  if (tm_handshake() != 0) {
    /* One retry: a shell that cannot run interactively on
     * a pseudo-terminal may still work over pipes. Force
     * the pipe path by hiding the pty result. */
    int was_pty = tm_mode == TM_MODE_PTY;
    tm_close_session(1);
    if (!was_pty) return -1;
    tm_force_pipes = 1;
    int spawned = tm_spawn(want);
    tm_force_pipes = 0;
    if (spawned < 0) return -1;
    if (tm_handshake() != 0) {
      tm_close_session(1);
      return -1;
    }
  }
  return tm_mode;
}

/* Run one command line. Writes a header line
 *   exit=<n> truncated=<0|1> restarted=<0|1> cwd=<path>
 * followed by the cleaned output into buf, and returns the
 * byte count. exit is the command status, -2 on timeout,
 * or -3 when the session ended. Returns -1 when there is
 * no live session to run in. */
long tm_shell_run(const char *cmd, long cmd_len,
                  long timeout_ms, char *buf, long cap) {
  tm_sess_ensure();
  if (tm_mode == TM_MODE_NONE || tm_pid <= 0) return -1;
  if (timeout_ms <= 0) timeout_ms = 20000;
  tm_osc_title[0] = '\0';
  tm_osc_cwd[0] = '\0';
  tm_bell_count = 0;
  tm_seq++;
  long seq = tm_seq;
  tm_acc_reset();
  if (tm_write_all(tm_fd_in, cmd, cmd_len) != 0 ||
      tm_write_all(tm_fd_in, "\n", 1) != 0 ||
      tm_send_marker(seq) != 0) {
    tm_close_session(0);
    return tm_write_header(buf, cap, -3, 0, 0, tm_last_cwd);
  }
  long exit_code = 0, out_end = 0;
  char cwd[4096];
  snprintf(cwd, sizeof cwd, "%s", tm_last_cwd);
  int restarted = 0;
  int r = tm_read_until(seq, tm_now_ms() + timeout_ms,
                        &exit_code, cwd, sizeof cwd, &out_end);
  if (r == 0) {
    /* Timeout: interrupt, then ask for the marker again.
     * The originally queued marker may have been flushed
     * by Ctrl-C; a duplicate marker carries this same
     * sequence and is consumed here, and stray markers
     * from older sequences are never matched. */
    if (tm_mode == TM_MODE_PTY) {
      char ctrl_c = 0x03;
      tm_write_all(tm_fd_in, &ctrl_c, 1);
    } else {
      kill(-tm_pid, SIGINT);
      kill(tm_pid, SIGINT);
    }
    struct timespec ts = {0, 300000000};
    nanosleep(&ts, 0);
    tm_send_marker(seq);
    r = tm_read_until(seq, tm_now_ms() + 2000, &exit_code,
                      cwd, sizeof cwd, &out_end);
    if (r == 1) {
      /* Output up to the marker is partial output. */
      exit_code = -2;
    } else {
      /* Session did not recover: restart it in the last
       * known directory and say so in the header. Partial
       * output gathered so far is still reported. */
      long partial_end = tm_acc_len;
      char *partial = malloc((size_t)partial_end + 1);
      if (partial) memcpy(partial, tm_acc,
                          (size_t)partial_end);
      int was_truncated = tm_acc_truncated;
      char keep_cwd[4096];
      snprintf(keep_cwd, sizeof keep_cwd, "%s", tm_last_cwd);
      tm_close_session(1);
      restarted = 1;
      exit_code = -2;
      if (tm_spawn(keep_cwd[0] ? keep_cwd : tm_start_dir) >= 0 &&
          tm_handshake() == 0) {
        snprintf(cwd, sizeof cwd, "%s", tm_last_cwd);
      } else {
        tm_close_session(1);
        snprintf(cwd, sizeof cwd, "%s", keep_cwd);
      }
      /* Clean first so bell/title capture from the
       * partial output reaches the header. */
      char *cleaned = malloc((size_t)partial_end + 1);
      long cleaned_len = 0;
      if (partial && cleaned)
        cleaned_len = tm_clean_output(cleaned, partial_end,
                                      partial, partial_end);
      int n = tm_write_header(buf, cap, -2, was_truncated,
                              1, cwd);
      if (cleaned && cleaned_len > 0) {
        long room = cap - n;
        if (cleaned_len > room) cleaned_len = room;
        memcpy(buf + n, cleaned, (size_t)cleaned_len);
        n += (int)cleaned_len;
      }
      free(cleaned);
      free(partial);
      return n;
    }
  } else if (r < 0) {
    /* Session ended (for example the command was exit, or
     * the shell died). Report what was gathered. */
    exit_code = -3;
    out_end = tm_acc_len;
    tm_close_session(0);
  }
  /* Clean first so bell/title/directory capture from
   * this output reaches the header. */
  char *cleaned = malloc((size_t)out_end + 1);
  long cleaned_len = 0;
  if (cleaned)
    cleaned_len = tm_clean_output(cleaned, out_end, tm_acc,
                                  out_end);
  if (tm_osc_cwd[0])
    snprintf(cwd, sizeof cwd, "%s", tm_osc_cwd);
  snprintf(tm_last_cwd, sizeof tm_last_cwd, "%s", cwd);
  int n = tm_write_header(buf, cap, exit_code,
                          tm_acc_truncated, restarted, cwd);
  if (cleaned && cleaned_len > 0 && n < cap) {
    long room = cap - n;
    if (cleaned_len > room) cleaned_len = room;
    memcpy(buf + n, cleaned, (size_t)cleaned_len);
    n += (int)cleaned_len;
  }
  free(cleaned);
  return n;
}

/* ---------------- assistant endpoint ---------------- */

static int tm_ai_disabled = 0;

/* Process-local switch used by the headless self-test so
 * it never touches a configured endpoint. */
long tm_ai_disable(void) {
  tm_ai_disabled = 1;
  return 0;
}

struct tm_url {
  char scheme[16];
  char host[512];
  char port[16];
  char path[2048];
};

/* tm_parse_url: parses the url. */
static int tm_parse_url(const char *url, struct tm_url *out) {
  const char *sep = strstr(url, "://");
  if (!sep || sep == url) return -1;
  long scheme_len = sep - url;
  if (scheme_len >= (long)sizeof out->scheme) return -1;
  memcpy(out->scheme, url, (size_t)scheme_len);
  out->scheme[scheme_len] = '\0';
  const char *rest = sep + 3;
  const char *slash = strchr(rest, '/');
  const char *authority_end = slash ? slash : rest + strlen(rest);
  /* Reject userinfo: credentials belong in the key
   * environment variable, never in the URL. */
  for (const char *p = rest; p < authority_end; p++)
    if (*p == '@') return -1;
  const char *colon = 0;
  for (const char *p = rest; p < authority_end; p++)
    if (*p == ':') colon = p;
  const char *host_end = colon ? colon : authority_end;
  long host_len = host_end - rest;
  if (host_len <= 0 || host_len >= (long)sizeof out->host)
    return -1;
  memcpy(out->host, rest, (size_t)host_len);
  out->host[host_len] = '\0';
  if (colon) {
    long port_len = authority_end - (colon + 1);
    if (port_len <= 0 || port_len >= (long)sizeof out->port)
      return -1;
    memcpy(out->port, colon + 1, (size_t)port_len);
    out->port[port_len] = '\0';
    for (long i = 0; i < port_len; i++)
      if (!isdigit((unsigned char)out->port[i])) return -1;
  } else {
    snprintf(out->port, sizeof out->port, "%s",
             strcmp(out->scheme, "https") == 0 ? "443" : "80");
  }
  snprintf(out->path, sizeof out->path, "%s",
           slash ? slash : "/");
  return 0;
}

/* 0 = no endpoint configured (or disabled for self-test),
 * 1 = endpoint ready, 2 = configured but unsupported
 * (bad URL, or https without libcurl). */
long tm_ai_status(void) {
  if (tm_ai_disabled) return 0;
  const char *url = getenv("TOK_UI_AI_URL");
  if (!url || !*url) return 0;
  struct tm_url parsed;
  if (tm_parse_url(url, &parsed) != 0) return 2;
  if (strcmp(parsed.scheme, "http") == 0) return 1;
  if (strcmp(parsed.scheme, "https") == 0) {
#ifdef TM_HAVE_CURL
    return 1;
#else
    return 2;
#endif
  }
  return 2;
}

/* tm_ai_has_key: handles a key press in the assistant presence. */
long tm_ai_has_key(void) {
  const char *key = getenv("TOK_UI_AI_KEY");
  return key && *key ? 1 : 0;
}

/* "scheme://host[:port]" for display. Never the path,
 * query, or key. */
long tm_ai_label(char *buf, long cap) {
  const char *url = getenv("TOK_UI_AI_URL");
  if (!url || !*url) return -1;
  struct tm_url parsed;
  if (tm_parse_url(url, &parsed) != 0)
    return tm_copy_out(buf, cap, "invalid endpoint URL");
  char label[600];
  int is_default_port =
      (strcmp(parsed.scheme, "http") == 0 &&
       strcmp(parsed.port, "80") == 0) ||
      (strcmp(parsed.scheme, "https") == 0 &&
       strcmp(parsed.port, "443") == 0);
  if (is_default_port)
    snprintf(label, sizeof label, "%s://%s", parsed.scheme,
             parsed.host);
  else
    snprintf(label, sizeof label, "%s://%s:%s",
             parsed.scheme, parsed.host, parsed.port);
  return tm_copy_out(buf, cap, label);
}

/* tm_json_escape: returns the JSON escape target. */
static long tm_json_escape(char *dst, long cap,
                           const char *src, long len) {
  long used = 0;
  for (long i = 0; i < len; i++) {
    unsigned char c = (unsigned char)src[i];
    const char *rep = 0;
    char one[2] = {(char)c, 0};
    char uni[8];
    if (c == '"') rep = "\\\"";
    else if (c == '\\') rep = "\\\\";
    else if (c == '\n') rep = "\\n";
    else if (c == '\r') rep = "\\r";
    else if (c == '\t') rep = "\\t";
    else if (c < 0x20) {
      snprintf(uni, sizeof uni, "\\u%04x", c);
      rep = uni;
    } else rep = one;
    long rl = (long)strlen(rep);
    if (used + rl >= cap) break;
    memcpy(dst + used, rep, (size_t)rl);
    used += rl;
  }
  if (used < cap) dst[used] = '\0';
  return used;
}

/* Extract a JSON string field value, unescaping the common
 * escapes. Returns length or -1. */
static long tm_json_field(const char *body, const char *field,
                          char *buf, long cap) {
  char needle[64];
  snprintf(needle, sizeof needle, "\"%s\"", field);
  const char *p = strstr(body, needle);
  if (!p) return -1;
  p += strlen(needle);
  while (*p == ' ' || *p == '\t' || *p == '\n' || *p == '\r')
    p++;
  if (*p != ':') return -1;
  p++;
  while (*p == ' ' || *p == '\t' || *p == '\n' || *p == '\r')
    p++;
  if (*p != '"') return -1;
  p++;
  long used = 0;
  while (*p && *p != '"') {
    char c = *p++;
    if (c == '\\' && *p) {
      char e = *p++;
      if (e == 'n') c = '\n';
      else if (e == 't') c = '\t';
      else if (e == 'r') c = '\r';
      else if (e == 'u') {
        /* Only ASCII \u00XX is decoded; other code points
         * become '?' rather than invalid UTF-8. */
        int value = 0, ok = 1;
        for (int i = 0; i < 4; i++) {
          if (!isxdigit((unsigned char)p[i])) { ok = 0; break; }
          value *= 16;
          value += isdigit((unsigned char)p[i])
                       ? p[i] - '0'
                       : (tolower((unsigned char)p[i]) - 'a' + 10);
        }
        if (ok) p += 4;
        c = ok && value > 0 && value < 128 ? (char)value : '?';
      } else c = e;
    }
    if (used < cap - 1) buf[used++] = c;
  }
  if (cap > 0) buf[used] = '\0';
  return used;
}

/* tm_ai_extract: returns the assistant extract. */
static long tm_ai_extract(const char *body, char *buf,
                          long cap) {
  const char *fields[] = {"text", "content", "command",
                          "response", 0};
  for (int i = 0; fields[i]; i++) {
    long n = tm_json_field(body, fields[i], buf, cap);
    if (n >= 0) return n;
  }
  /* Plain-text body, trimmed. */
  while (*body == ' ' || *body == '\t' || *body == '\n' ||
         *body == '\r')
    body++;
  long n = (long)strlen(body);
  while (n > 0 && (body[n - 1] == ' ' || body[n - 1] == '\t' ||
                   body[n - 1] == '\n' || body[n - 1] == '\r'))
    n--;
  if (n >= cap) n = cap - 1;
  memcpy(buf, body, (size_t)n);
  buf[n] = '\0';
  return n;
}

#define TM_AI_BODY_CAP (64 * 1024)

/* tm_ai_fail: records a failure in the assistant. */
static int tm_ai_fail(char *buf, long cap, const char *msg,
                      long code) {
  if (cap > 1) snprintf(buf, (size_t)cap, "%s", msg);
  return (int)code;
}

#ifdef TM_HAVE_CURL
struct tm_curl_sink {
  char *data;
  long len;
  long cap;
};
/* tm_curl_write: writes the curl. */
static size_t tm_curl_write(void *ptr, size_t size,
                            size_t nmemb, void *user) {
  struct tm_curl_sink *sink = user;
  long chunk = (long)(size * nmemb);
  long room = sink->cap - 1 - sink->len;
  if (chunk > room) chunk = room;
  if (chunk > 0) {
    memcpy(sink->data + sink->len, ptr, (size_t)chunk);
    sink->len += chunk;
    sink->data[sink->len] = '\0';
  }
  return size * nmemb;
}
#endif

/* Send one assistant request. Returns the response text
 * length, or a negative code with a short message in buf:
 * -1 no endpoint, -2 unsupported, -3 request failed,
 * -4 timed out. The prompt is sent only by this call,
 * which the application makes only on an explicit user
 * action. */
long tm_ai_request(const char *kind, long kind_len,
                   const char *prompt, long prompt_len,
                   char *buf, long cap) {
  if (tm_ai_disabled) return tm_ai_fail(buf, cap,
                                        "endpoint disabled", -1);
  const char *url = getenv("TOK_UI_AI_URL");
  if (!url || !*url)
    return tm_ai_fail(buf, cap, "no endpoint configured", -1);
  struct tm_url parsed;
  if (tm_parse_url(url, &parsed) != 0)
    return tm_ai_fail(buf, cap, "invalid endpoint URL", -2);
  int is_https = strcmp(parsed.scheme, "https") == 0;
  if (!is_https && strcmp(parsed.scheme, "http") != 0)
    return tm_ai_fail(buf, cap, "unsupported URL scheme", -2);
#ifndef TM_HAVE_CURL
  if (is_https)
    return tm_ai_fail(buf, cap,
                      "https endpoint needs a libcurl build",
                      -2);
#endif
  const char *key = getenv("TOK_UI_AI_KEY");
  long body_cap = prompt_len * 2 + kind_len * 2 + 128;
  char *body = malloc((size_t)body_cap);
  char *response = malloc(TM_AI_BODY_CAP);
  if (!body || !response) {
    free(body);
    free(response);
    return tm_ai_fail(buf, cap, "out of memory", -3);
  }
  long used = 0;
  used += snprintf(body + used, (size_t)(body_cap - used),
                   "{\"kind\":\"");
  used += tm_json_escape(body + used, body_cap - used, kind,
                         kind_len);
  used += snprintf(body + used, (size_t)(body_cap - used),
                   "\",\"prompt\":\"");
  used += tm_json_escape(body + used, body_cap - used, prompt,
                         prompt_len);
  used += snprintf(body + used, (size_t)(body_cap - used),
                   "\"}");
  long result;
#ifdef TM_HAVE_CURL
  if (is_https) {
    CURL *curl = curl_easy_init();
    if (!curl) {
      result = tm_ai_fail(buf, cap, "curl init failed", -3);
      goto done;
    }
    struct tm_curl_sink sink = {response, 0, TM_AI_BODY_CAP};
    response[0] = '\0';
    struct curl_slist *headers = 0;
    headers = curl_slist_append(
        headers, "Content-Type: application/json");
    char auth[1024];
    if (key && *key &&
        strlen(key) < sizeof auth - 32) {
      snprintf(auth, sizeof auth, "Authorization: Bearer %s",
               key);
      headers = curl_slist_append(headers, auth);
    }
    curl_easy_setopt(curl, CURLOPT_URL, url);
    curl_easy_setopt(curl, CURLOPT_POST, 1L);
    curl_easy_setopt(curl, CURLOPT_POSTFIELDS, body);
    curl_easy_setopt(curl, CURLOPT_POSTFIELDSIZE, used);
    curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
    curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION,
                     tm_curl_write);
    curl_easy_setopt(curl, CURLOPT_WRITEDATA, &sink);
    curl_easy_setopt(curl, CURLOPT_TIMEOUT, 15L);
    curl_easy_setopt(curl, CURLOPT_CONNECTTIMEOUT, 5L);
    CURLcode rc = curl_easy_perform(curl);
    long status = 0;
    curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &status);
    curl_slist_free_all(headers);
    curl_easy_cleanup(curl);
    if (rc == CURLE_OPERATION_TIMEDOUT) {
      result = tm_ai_fail(buf, cap, "endpoint timed out", -4);
    } else if (rc != CURLE_OK) {
      result = tm_ai_fail(buf, cap, "endpoint request failed",
                          -3);
    } else if (status < 200 || status >= 300) {
      char msg[64];
      snprintf(msg, sizeof msg, "endpoint returned HTTP %ld",
               status);
      result = tm_ai_fail(buf, cap, msg, -3);
    } else {
      result = tm_ai_extract(response, buf, cap);
    }
    goto done;
  }
#endif
  {
    struct addrinfo hints;
    memset(&hints, 0, sizeof hints);
    hints.ai_socktype = SOCK_STREAM;
    hints.ai_family = AF_UNSPEC;
    struct addrinfo *addrs = 0;
    if (getaddrinfo(parsed.host, parsed.port, &hints,
                    &addrs) != 0) {
      result = tm_ai_fail(buf, cap, "endpoint host not found",
                          -3);
      goto done;
    }
    int sock = -1;
    for (struct addrinfo *ai = addrs; ai; ai = ai->ai_next) {
      sock = socket(ai->ai_family, ai->ai_socktype,
                    ai->ai_protocol);
      if (sock < 0) continue;
      int flags = fcntl(sock, F_GETFL, 0);
      fcntl(sock, F_SETFL, flags | O_NONBLOCK);
      int cr = connect(sock, ai->ai_addr, ai->ai_addrlen);
      if (cr != 0 && errno == EINPROGRESS) {
        struct pollfd pfd = {sock, POLLOUT, 0};
        if (poll(&pfd, 1, 5000) > 0) {
          int err = 0;
          socklen_t err_len = sizeof err;
          if (getsockopt(sock, SOL_SOCKET, SO_ERROR, &err,
                         &err_len) == 0 &&
              err == 0)
            cr = 0;
        }
      }
      fcntl(sock, F_SETFL, flags);
      if (cr == 0) break;
      close(sock);
      sock = -1;
    }
    freeaddrinfo(addrs);
    if (sock < 0) {
      result = tm_ai_fail(buf, cap, "endpoint unreachable",
                          -3);
      goto done;
    }
    char head[4096];
    int hn = snprintf(
        head, sizeof head,
        "POST %s HTTP/1.1\r\nHost: %s\r\n"
        "Content-Type: application/json\r\n"
        "Content-Length: %ld\r\nConnection: close\r\n",
        parsed.path, parsed.host, used);
    if (key && *key) {
      hn += snprintf(head + hn, sizeof head - (size_t)hn,
                     "Authorization: Bearer %s\r\n", key);
    }
    hn += snprintf(head + hn, sizeof head - (size_t)hn,
                   "\r\n");
    long deadline = tm_now_ms() + 15000;
    int failed = tm_write_all(sock, head, hn) != 0 ||
                 tm_write_all(sock, body, used) != 0;
    long got = 0;
    int timed_out = 0;
    while (!failed && got < TM_AI_BODY_CAP - 1) {
      long remain = deadline - tm_now_ms();
      if (remain <= 0) {
        timed_out = 1;
        break;
      }
      struct pollfd pfd = {sock, POLLIN, 0};
      int pr = poll(&pfd, 1, remain > 1000 ? 1000
                                           : (int)remain);
      if (pr < 0) {
        if (errno == EINTR) continue;
        failed = 1;
        break;
      }
      if (pr == 0) continue;
      ssize_t r = read(sock, response + got,
                       (size_t)(TM_AI_BODY_CAP - 1 - got));
      if (r < 0) {
        if (errno == EINTR) continue;
        failed = 1;
        break;
      }
      if (r == 0) break;
      got += r;
    }
    close(sock);
    if (timed_out) {
      result = tm_ai_fail(buf, cap, "endpoint timed out", -4);
      goto done;
    }
    if (failed || got == 0) {
      result = tm_ai_fail(buf, cap, "endpoint request failed",
                          -3);
      goto done;
    }
    response[got] = '\0';
    int status = 0;
    if (sscanf(response, "HTTP/%*s %d", &status) != 1 ||
        status < 200 || status >= 300) {
      char msg[64];
      snprintf(msg, sizeof msg, "endpoint returned HTTP %d",
               status);
      result = tm_ai_fail(buf, cap, msg, -3);
      goto done;
    }
    char *body_start = strstr(response, "\r\n\r\n");
    if (!body_start) {
      result = tm_ai_fail(buf, cap, "malformed endpoint reply",
                          -3);
      goto done;
    }
    body_start += 4;
    /* Decode a chunked transfer body in place. */
    char *headers_end = body_start;
    int chunked = 0;
    for (char *p = response; p + 17 < headers_end; p++) {
      if (strncasecmp(p, "transfer-encoding:", 18) == 0) {
        char *line_end = strstr(p, "\r\n");
        if (line_end) {
          for (char *q = p; q + 7 <= line_end; q++)
            if (strncasecmp(q, "chunked", 7) == 0)
              chunked = 1;
        }
      }
    }
    if (chunked) {
      char *read_at = body_start;
      char *write_at = body_start;
      for (;;) {
        char *line_end = strstr(read_at, "\r\n");
        if (!line_end) break;
        long chunk = strtol(read_at, 0, 16);
        if (chunk <= 0) break;
        read_at = line_end + 2;
        if (read_at + chunk > response + got)
          chunk = response + got - read_at;
        memmove(write_at, read_at, (size_t)chunk);
        write_at += chunk;
        read_at += chunk + 2; /* trailing CRLF */
        if (read_at > response + got) break;
      }
      *write_at = '\0';
    }
    result = tm_ai_extract(body_start, buf, cap);
  }
done:
  free(body);
  free(response);
  return result;
}
