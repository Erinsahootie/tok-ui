/* Native host shim for examples/clubhouse.tok.
 *
 * The application logic is the Tok program; this shim owns
 * only the window (through hosts/linux_wayland.c,
 * tokui_host_run) and the clubhouse HTTP JSON request
 * seam. No browser, no HTML.
 *
 * Configuration: TOK_CLUBHOUSE_URL (the server origin,
 * for example http://127.0.0.1:8766) and
 * TOK_CLUBHOUSE_TOKEN (the bearer token issued for this
 * client) are read from the environment first. Either
 * value may instead come from a key=value configuration
 * file ($XDG_CONFIG_HOME/tok-ui/clubhouse.conf when
 * XDG_CONFIG_HOME is absolute, otherwise
 * ~/.config/tok-ui/clubhouse.conf; TOK_CLUBHOUSE_CONFIG
 * or the application's --config option names another
 * file) with url= and token= lines. The environment wins
 * per value. A token taken from the configuration file
 * is refused unless the file is mode 0600 or stricter,
 * because a world-readable credential file is a leak.
 *
 * The token never crosses into the Tok application: it is
 * not returned by any function below, never displayed,
 * and never logged. The application learns only whether
 * a token is configured, where the values came from
 * (environment / configuration file), the server origin
 * label (scheme://host[:port], never a path or query),
 * and the status and body of each request it asks for.
 * Redirects are not followed, so the bearer token cannot
 * be forwarded to another origin by a redirect.
 *
 * http:// servers use the small built-in client below.
 * https:// servers require libcurl: build with
 * CB_HAVE_CURL (examples/build-clubhouse.sh does this
 * when libcurl development files are present); without
 * it an https:// server is reported as unsupported and
 * the application shows its labelled offline demo
 * fixture instead of pretending to be connected.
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
#include <time.h>
#include <unistd.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <netdb.h>
#include <sys/socket.h>
#include "../hosts/tokui_host.h"

#ifdef CB_HAVE_CURL
#include <curl/curl.h>
#endif

/* Tok exports (examples/clubhouse.tok). */
extern long cb_app_render(long w, long h, long rgba,
                          long stride);
/* cb_app_event: host seam: handles one host event and reports whether
 * a repaint is needed. */
/* UI: host seam — window events and frame rendering. */
extern long cb_app_event(long type, long x, long y,
                         long a, long b);
/* cb_app_resize: host seam: records a host window resize. */
/* UI: host seam — window events and frame rendering. */
extern long cb_app_resize(long w, long h);

/* cb_render: host render callback: forwards to the application frame
 * renderer. */
/* UI: host seam — window events and frame rendering. */
static int cb_render(void *user, uint8_t *rgba, int w,
                     int h, int stride) {
  (void)user;
  return (int)cb_app_render(w, h, (long)(uintptr_t)rgba,
                            stride);
}

/* cb_event: host event callback: forwards to the application event
 * handler. */
/* UI: host seam — window events and frame rendering. */
static int cb_event(void *user, const TokuiHostEvent *ev) {
  (void)user;
  if (ev->type == TOKUI_EV_RESIZE)
    return (int)cb_app_resize(ev->w, ev->h);
  long a = ev->button + ev->mods * 256L +
           (long)ev->key * 65536L;
  long b = ev->type == TOKUI_EV_SCROLL ? ev->dy
           : ev->type == TOKUI_EV_TEXT ? (long)ev->ch
                                       : 0;
  return (int)cb_app_event(ev->type, ev->x, ev->y, a, b);
}

/* Called from Tok main. Title crosses as a slice. */
long cb_host_run(const char *title, long title_len,
                 long w, long h) {
  char buf[128];
  long n = title_len < (long)sizeof buf - 1
               ? title_len
               : (long)sizeof buf - 1;
  memcpy(buf, title, (size_t)n);
  buf[n] = '\0';
  TokuiHostApp app;
  app.user = 0;
  app.render = cb_render;
  app.event = cb_event;
  return tokui_host_run(buf, (int)w, (int)h, &app);
}

/* cb_host_quit: returns the host quit. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long cb_host_quit(void) {
  tokui_host_quit();
  return 0;
}

/* cb_host_minimize: minimises the host. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long cb_host_minimize(void) {
  return tokui_host_minimize();
}

/* cb_host_maximize_toggle: toggles the host maximize. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long cb_host_maximize_toggle(void) {
  return tokui_host_maximize_toggle();
}

/* Row copy for the Tok renderer: dst is a raw host
 * buffer address, src crosses as a slice. */
long cb_memcpy(long dst, const uint8_t *src, long len) {
  memcpy((void *)(uintptr_t)dst, src, (size_t)len);
  return len;
}

/* cb_copy_out: appends text to the interface source being built. */
static long cb_copy_out(char *buf, long cap,
                        const char *text) {
  long n = (long)strlen(text);
  if (n >= cap) return -1;
  memcpy(buf, text, (size_t)n);
  buf[n] = '\0'; /* Tok uses the length; C callers too */
  return n;
}

/* cb_now_ms: returns the current the ms. */
static long cb_now_ms(void) {
  struct timespec ts;
  clock_gettime(CLOCK_MONOTONIC, &ts);
  return (long)ts.tv_sec * 1000L + ts.tv_nsec / 1000000L;
}

/* cb_write_all: writes the all. */
static int cb_write_all(int fd, const char *data,
                        long len) {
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

/* ---------------- configuration ---------------- */

#define CB_URL_CAP 2048
#define CB_TOKEN_CAP 1024

static int cb_forced_offline = 0;
static char cb_explicit_config[4096] = "";

/* Resolved configuration, re-read on every query so a
 * corrected configuration file takes effect on Refresh.
 * cb_token stays inside this file. */
static char cb_url[CB_URL_CAP] = "";
static char cb_token[CB_TOKEN_CAP] = "";
static char cb_reason[256] = "";
static char cb_source[128] = "none";
static int cb_url_from = 0;   /* 0 none, 1 env, 2 file */
static int cb_token_from = 0; /* 0 none, 1 env, 2 file */
static int cb_config_mode_bad = 0;

struct cb_parsed_url {
  char scheme[16];
  char host[512];
  char port[16];
  char prefix[1024]; /* path prefix, "" or "/..." */
};

/* cb_parse_url: parses the url. */
static int cb_parse_url(const char *url,
                        struct cb_parsed_url *out) {
  const char *sep = strstr(url, "://");
  if (!sep || sep == url) return -1;
  long scheme_len = sep - url;
  if (scheme_len >= (long)sizeof out->scheme) return -1;
  memcpy(out->scheme, url, (size_t)scheme_len);
  out->scheme[scheme_len] = '\0';
  const char *rest = sep + 3;
  const char *slash = strchr(rest, '/');
  const char *authority_end =
      slash ? slash : rest + strlen(rest);
  /* Reject userinfo and query/fragment: credentials
   * belong in the token, never in the URL. */
  for (const char *p = rest; p < authority_end; p++)
    if (*p == '@' || *p == '?' || *p == '#' ||
        (unsigned char)*p <= ' ')
      return -1;
  if (slash && (strchr(slash, '?') || strchr(slash, '#')))
    return -1;
  const char *colon = 0;
  int bracketed = rest[0] == '[';
  for (const char *p = rest; p < authority_end; p++)
    if (*p == ':' && (!bracketed || p[-1] == ']'))
      colon = p;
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
             strcmp(out->scheme, "https") == 0 ? "443"
                                               : "80");
  }
  out->prefix[0] = '\0';
  if (slash && strcmp(slash, "/") != 0) {
    if (strlen(slash) >= sizeof out->prefix) return -1;
    snprintf(out->prefix, sizeof out->prefix, "%s", slash);
    long n = (long)strlen(out->prefix);
    while (n > 0 && out->prefix[n - 1] == '/')
      out->prefix[--n] = '\0';
  }
  return 0;
}

/* Default configuration path into buf; length, or -1
 * when no home directory can be determined. An explicit
 * path (--config) or TOK_CLUBHOUSE_CONFIG wins. */
long cb_host_config_path(char *buf, long cap) {
  if (cb_explicit_config[0])
    return cb_copy_out(buf, cap, cb_explicit_config);
  const char *named = getenv("TOK_CLUBHOUSE_CONFIG");
  if (named && *named) return cb_copy_out(buf, cap, named);
  char path[4096];
  const char *xdg = getenv("XDG_CONFIG_HOME");
  int n;
  if (xdg && xdg[0] == '/') {
    n = snprintf(path, sizeof path,
                 "%s/tok-ui/clubhouse.conf", xdg);
  } else {
    const char *home = getenv("HOME");
    if (!home || !*home) {
      struct passwd *pw = getpwuid(getuid());
      home = pw ? pw->pw_dir : 0;
    }
    if (!home || !*home) return -1;
    n = snprintf(path, sizeof path,
                 "%s/.config/tok-ui/clubhouse.conf", home);
  }
  if (n < 0 || n >= (int)sizeof path) return -1;
  return cb_copy_out(buf, cap, path);
}

/* cb_host_set_config: host seam for the application: sets the config. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long cb_host_set_config(const char *path, long path_len) {
  if (path_len <= 0 ||
      path_len >= (long)sizeof cb_explicit_config)
    return -1;
  memcpy(cb_explicit_config, path, (size_t)path_len);
  cb_explicit_config[path_len] = '\0';
  return 0;
}

/* Process-local switch used by --offline and by the
 * headless self-test, so neither can touch a configured
 * server by accident. */
long cb_host_force_offline(void) {
  cb_forced_offline = 1;
  return 0;
}

/* cb_trim: returns text with surrounding whitespace trimmed. */
static void cb_trim(char *s) {
  long n = (long)strlen(s);
  while (n > 0 && (s[n - 1] == ' ' || s[n - 1] == '\t' ||
                   s[n - 1] == '\r' || s[n - 1] == '\n'))
    s[--n] = '\0';
  long a = 0;
  while (s[a] == ' ' || s[a] == '\t') a++;
  if (a > 0) memmove(s, s + a, (size_t)(n - a + 1));
}

/* Read url=/token= (or the environment names) from the
 * configuration file into the file slots. Missing file
 * is not an error: the environment may carry both. */
static void cb_read_config_file(char *file_url,
                                char *file_token) {
  file_url[0] = '\0';
  file_token[0] = '\0';
  cb_config_mode_bad = 0;
  char path[4096];
  if (cb_host_config_path(path, sizeof path) < 0) return;
  struct stat st;
  if (stat(path, &st) != 0) return;
  if ((st.st_mode & 077) != 0) cb_config_mode_bad = 1;
  FILE *f = fopen(path, "r");
  if (!f) return;
  char line[4096];
  while (fgets(line, sizeof line, f)) {
    cb_trim(line);
    if (!line[0] || line[0] == '#') continue;
    char *eq = strchr(line, '=');
    if (!eq) continue;
    *eq = '\0';
    char *key = line;
    char *value = eq + 1;
    cb_trim(key);
    cb_trim(value);
    if (strcmp(key, "url") == 0 ||
        strcmp(key, "TOK_CLUBHOUSE_URL") == 0)
      snprintf(file_url, CB_URL_CAP, "%s", value);
    else if (strcmp(key, "token") == 0 ||
             strcmp(key, "TOK_CLUBHOUSE_TOKEN") == 0)
      snprintf(file_token, CB_TOKEN_CAP, "%s", value);
  }
  fclose(f);
}

/* cb_offline_env: returns the offline env. */
static int cb_offline_env(void) {
  const char *v = getenv("TOK_CLUBHOUSE_OFFLINE");
  return v && (strcmp(v, "1") == 0 ||
               strcmp(v, "true") == 0 ||
               strcmp(v, "on") == 0);
}

/* Resolve environment over configuration file and set
 * cb_reason / cb_source. Returns the status code:
 * 0 not configured, 1 ready, 2 configured but
 * unsupported or invalid, 3 forced offline. */
static int cb_resolve(void) {
  memset(cb_token, 0, sizeof cb_token);
  cb_url[0] = '\0';
  cb_reason[0] = '\0';
  cb_url_from = 0;
  cb_token_from = 0;
  char file_url[CB_URL_CAP];
  char file_token[CB_TOKEN_CAP];
  cb_read_config_file(file_url, file_token);
  const char *env_url = getenv("TOK_CLUBHOUSE_URL");
  const char *env_token = getenv("TOK_CLUBHOUSE_TOKEN");
  if (env_url && *env_url) {
    snprintf(cb_url, sizeof cb_url, "%s", env_url);
    cb_url_from = 1;
  } else if (file_url[0]) {
    snprintf(cb_url, sizeof cb_url, "%s", file_url);
    cb_url_from = 2;
  }
  if (env_token && *env_token) {
    snprintf(cb_token, sizeof cb_token, "%s", env_token);
    cb_token_from = 1;
  } else if (file_token[0]) {
    snprintf(cb_token, sizeof cb_token, "%s", file_token);
    cb_token_from = 2;
  }
  memset(file_token, 0, sizeof file_token);
  cb_trim(cb_url);
  if (cb_url_from == 1 && cb_token_from == 1)
    snprintf(cb_source, sizeof cb_source, "environment");
  else if (cb_url_from == 2 && cb_token_from == 2)
    snprintf(cb_source, sizeof cb_source,
             "configuration file");
  else if (cb_url_from && cb_token_from)
    snprintf(cb_source, sizeof cb_source,
             "environment and configuration file");
  else if (cb_url_from == 1 || cb_token_from == 1)
    snprintf(cb_source, sizeof cb_source,
             "environment (incomplete)");
  else if (cb_url_from == 2 || cb_token_from == 2)
    snprintf(cb_source, sizeof cb_source,
             "configuration file (incomplete)");
  else
    snprintf(cb_source, sizeof cb_source, "none");
  if (cb_forced_offline || cb_offline_env()) {
    snprintf(cb_reason, sizeof cb_reason,
             "Offline mode was requested.");
    return 3;
  }
  if (!cb_url_from && !cb_token_from) {
    snprintf(cb_reason, sizeof cb_reason,
             "TOK_CLUBHOUSE_URL and TOK_CLUBHOUSE_TOKEN "
             "are not set");
    return 0;
  }
  if (!cb_url_from) {
    snprintf(cb_reason, sizeof cb_reason,
             "TOK_CLUBHOUSE_URL is not set");
    return 0;
  }
  if (!cb_token_from) {
    snprintf(cb_reason, sizeof cb_reason,
             "TOK_CLUBHOUSE_TOKEN is not set");
    return 0;
  }
  for (const char *p = cb_token; *p; p++) {
    if ((unsigned char)*p <= ' ' || *p == 127) {
      snprintf(cb_reason, sizeof cb_reason,
               "The configured token contains whitespace "
               "or control characters");
      return 2;
    }
  }
  if (cb_token_from == 2 && cb_config_mode_bad) {
    snprintf(cb_reason, sizeof cb_reason,
             "The configuration file holding the token "
             "is group/other accessible; chmod 600 it");
    return 2;
  }
  struct cb_parsed_url parsed;
  if (cb_parse_url(cb_url, &parsed) != 0) {
    snprintf(cb_reason, sizeof cb_reason,
             "TOK_CLUBHOUSE_URL is not a valid server "
             "origin (no userinfo, query or fragment)");
    return 2;
  }
  if (strcmp(parsed.scheme, "http") == 0) return 1;
  if (strcmp(parsed.scheme, "https") == 0) {
#ifdef CB_HAVE_CURL
    return 1;
#else
    snprintf(cb_reason, sizeof cb_reason,
             "An https server needs a libcurl build "
             "(install libcurl development files and "
             "rebuild)");
    return 2;
#endif
  }
  snprintf(cb_reason, sizeof cb_reason,
           "Unsupported URL scheme (http or https only).");
  return 2;
}

/* cb_host_status: host seam for the application: returns the status. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long cb_host_status(void) { return cb_resolve(); }

/* Short human reason for the current status. Contains
 * variable names and advice only, never values. */
long cb_host_reason(char *buf, long cap) {
  cb_resolve();
  return cb_copy_out(buf, cap, cb_reason);
}

/* cb_host_source: host seam for the application: builds the full
 * interface source for the current state. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long cb_host_source(char *buf, long cap) {
  cb_resolve();
  return cb_copy_out(buf, cap, cb_source);
}

/* 1 when a token is configured, 0 otherwise. The value
 * itself is never returned. */
long cb_host_token_state(void) {
  cb_resolve();
  return cb_token_from ? 1 : 0;
}

/* cb_host_url_state: host seam for the application: returns the url
 * state. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long cb_host_url_state(void) {
  cb_resolve();
  return cb_url_from ? 1 : 0;
}

/* "scheme://host[:port]" for display. Never the path,
 * query, or token. */
long cb_host_label(char *buf, long cap) {
  cb_resolve();
  if (!cb_url_from)
    return cb_copy_out(buf, cap, "not configured");
  struct cb_parsed_url parsed;
  if (cb_parse_url(cb_url, &parsed) != 0)
    return cb_copy_out(buf, cap, "invalid server URL");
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
  return cb_copy_out(buf, cap, label);
}

/* ---------------- HTTP request ---------------- */

static long cb_fail(char *buf, long cap, const char *msg,
                    long code) {
  if (cap > 1) snprintf(buf, (size_t)cap, "%s", msg);
  return code;
}

#ifdef CB_HAVE_CURL
struct cb_curl_sink {
  char *data;
  long len;
  long cap;
  int overflow;
};
/* cb_curl_write: writes the curl. */
static size_t cb_curl_write(void *ptr, size_t size,
                            size_t nmemb, void *user) {
  struct cb_curl_sink *sink = user;
  long chunk = (long)(size * nmemb);
  long room = sink->cap - 1 - sink->len;
  if (chunk > room) {
    sink->overflow = 1;
    chunk = room;
  }
  if (chunk > 0) {
    memcpy(sink->data + sink->len, ptr, (size_t)chunk);
    sink->len += chunk;
    sink->data[sink->len] = '\0';
  }
  return size * nmemb;
}
#endif

/* One clubhouse API request. method is "GET" or "POST";
 * path starts with '/' and may carry a query; body is
 * the JSON request body for POST (empty for GET). On
 * success returns the length written to buf:
 * "status=<code>\n" followed by the response body, for
 * any HTTP status (the application reads the server's
 * error object). On transport failure returns a
 * negative code with a short message in buf:
 * -1 not configured / offline, -2 unsupported,
 * -3 request failed, -4 timed out, -5 response too
 * large for buf (never silently truncated). */
long cb_host_request(const char *method, long method_len,
                     const char *path, long path_len,
                     const char *body, long body_len,
                     char *buf, long cap) {
  int status = cb_resolve();
  if (status == 0 || status == 3)
    return cb_fail(buf, cap, cb_reason, -1);
  if (status != 1) return cb_fail(buf, cap, cb_reason, -2);
  char meth[8];
  if (method_len <= 0 || method_len >= (long)sizeof meth)
    return cb_fail(buf, cap, "unsupported method", -2);
  memcpy(meth, method, (size_t)method_len);
  meth[method_len] = '\0';
  int is_post = strcmp(meth, "POST") == 0;
  if (!is_post && strcmp(meth, "GET") != 0)
    return cb_fail(buf, cap, "unsupported method", -2);
  if (path_len <= 0 || path_len > 2048 || path[0] != '/')
    return cb_fail(buf, cap, "invalid request path", -2);
  for (long i = 0; i < path_len; i++) {
    unsigned char c = (unsigned char)path[i];
    if (c <= ' ' || c == 127 || c == '#')
      return cb_fail(buf, cap, "invalid request path", -2);
  }
  char req_path[3072];
  struct cb_parsed_url parsed;
  if (cb_parse_url(cb_url, &parsed) != 0)
    return cb_fail(buf, cap, "invalid server URL", -2);
  int pn = snprintf(req_path, sizeof req_path, "%s%.*s",
                    parsed.prefix, (int)path_len, path);
  if (pn < 0 || pn >= (int)sizeof req_path)
    return cb_fail(buf, cap, "request path too long", -2);
  int is_https = strcmp(parsed.scheme, "https") == 0;
  char *response = malloc((size_t)cap);
  if (!response)
    return cb_fail(buf, cap, "out of memory", -3);
  long result;
#ifdef CB_HAVE_CURL
  if (is_https) {
    char full_url[4096];
    int un = snprintf(full_url, sizeof full_url,
                      "https://%s:%s%s", parsed.host,
                      parsed.port, req_path);
    if (un < 0 || un >= (int)sizeof full_url) {
      free(response);
      return cb_fail(buf, cap, "request URL too long", -2);
    }
    CURL *curl = curl_easy_init();
    if (!curl) {
      free(response);
      return cb_fail(buf, cap, "curl init failed", -3);
    }
    struct cb_curl_sink sink = {response, 0, cap, 0};
    response[0] = '\0';
    struct curl_slist *headers = 0;
    headers = curl_slist_append(
        headers, "Content-Type: application/json");
    headers = curl_slist_append(headers,
                                "Accept: application/json");
    char auth[CB_TOKEN_CAP + 32];
    snprintf(auth, sizeof auth, "Authorization: Bearer %s",
             cb_token);
    headers = curl_slist_append(headers, auth);
    memset(auth, 0, sizeof auth);
    curl_easy_setopt(curl, CURLOPT_URL, full_url);
    curl_easy_setopt(curl, CURLOPT_CUSTOMREQUEST, meth);
    if (is_post) {
      curl_easy_setopt(curl, CURLOPT_POSTFIELDS, body);
      curl_easy_setopt(curl, CURLOPT_POSTFIELDSIZE,
                       body_len);
    }
    curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
    curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION,
                     cb_curl_write);
    curl_easy_setopt(curl, CURLOPT_WRITEDATA, &sink);
    curl_easy_setopt(curl, CURLOPT_TIMEOUT, 10L);
    curl_easy_setopt(curl, CURLOPT_CONNECTTIMEOUT, 5L);
    /* No CURLOPT_FOLLOWLOCATION: redirects are reported
     * to the application, never followed with the token. */
    CURLcode rc = curl_easy_perform(curl);
    long code = 0;
    curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &code);
    curl_slist_free_all(headers);
    curl_easy_cleanup(curl);
    if (rc == CURLE_OPERATION_TIMEDOUT) {
      result = cb_fail(buf, cap, "server timed out", -4);
    } else if (rc != CURLE_OK) {
      result = cb_fail(buf, cap, "server request failed",
                       -3);
    } else if (sink.overflow) {
      result = cb_fail(buf, cap,
                       "server response too large", -5);
    } else {
      int hn = snprintf(buf, (size_t)cap, "status=%ld\n",
                        code);
      if (hn < 0 || hn + sink.len >= cap) {
        result = cb_fail(buf, cap,
                         "server response too large", -5);
      } else {
        memcpy(buf + hn, response, (size_t)sink.len);
        result = hn + sink.len;
      }
    }
    free(response);
    return result;
  }
#endif
  (void)is_https;
  {
    struct addrinfo hints;
    memset(&hints, 0, sizeof hints);
    hints.ai_socktype = SOCK_STREAM;
    hints.ai_family = AF_UNSPEC;
    /* getaddrinfo wants the host without IPv6 brackets. */
    char host[512];
    snprintf(host, sizeof host, "%s", parsed.host);
    long hn2 = (long)strlen(host);
    if (hn2 > 2 && host[0] == '[' && host[hn2 - 1] == ']') {
      memmove(host, host + 1, (size_t)(hn2 - 2));
      host[hn2 - 2] = '\0';
    }
    struct addrinfo *addrs = 0;
    if (getaddrinfo(host, parsed.port, &hints, &addrs) != 0) {
      free(response);
      return cb_fail(buf, cap, "server host not found", -3);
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
      free(response);
      return cb_fail(buf, cap, "server unreachable", -3);
    }
    char head[8192];
    int hn = snprintf(
        head, sizeof head,
        "%s %s HTTP/1.1\r\nHost: %s\r\n"
        "Accept: application/json\r\n"
        "Authorization: Bearer %s\r\n",
        meth, req_path, parsed.host, cb_token);
    if (is_post) {
      hn += snprintf(head + hn, sizeof head - (size_t)hn,
                     "Content-Type: application/json\r\n"
                     "Content-Length: %ld\r\n",
                     body_len);
    }
    hn += snprintf(head + hn, sizeof head - (size_t)hn,
                   "Connection: close\r\n\r\n");
    long deadline = cb_now_ms() + 10000;
    int failed = hn >= (int)sizeof head ||
                 cb_write_all(sock, head, hn) != 0 ||
                 (is_post &&
                  cb_write_all(sock, body, body_len) != 0);
    memset(head, 0, sizeof head);
    long got = 0;
    int timed_out = 0;
    int overflow = 0;
    while (!failed && got < cap - 1) {
      long remain = deadline - cb_now_ms();
      if (remain <= 0) {
        timed_out = 1;
        break;
      }
      struct pollfd pfd = {sock, POLLIN, 0};
      int pr = poll(&pfd, 1,
                    remain > 1000 ? 1000 : (int)remain);
      if (pr < 0) {
        if (errno == EINTR) continue;
        failed = 1;
        break;
      }
      if (pr == 0) continue;
      ssize_t r = read(sock, response + got,
                       (size_t)(cap - 1 - got));
      if (r < 0) {
        if (errno == EINTR) continue;
        failed = 1;
        break;
      }
      if (r == 0) break;
      got += r;
    }
    if (!failed && got >= cap - 1) {
      /* One more byte would mean the response does not
       * fit; report it instead of truncating the JSON. */
      struct pollfd pfd = {sock, POLLIN, 0};
      if (poll(&pfd, 1, 100) > 0) {
        char extra;
        if (read(sock, &extra, 1) > 0) overflow = 1;
      }
    }
    close(sock);
    if (timed_out) {
      free(response);
      return cb_fail(buf, cap, "server timed out", -4);
    }
    if (overflow) {
      free(response);
      return cb_fail(buf, cap, "server response too large",
                     -5);
    }
    if (failed || got == 0) {
      free(response);
      return cb_fail(buf, cap, "server request failed", -3);
    }
    response[got] = '\0';
    int code = 0;
    if (sscanf(response, "HTTP/%*s %d", &code) != 1 ||
        code <= 0) {
      free(response);
      return cb_fail(buf, cap, "malformed server reply",
                     -3);
    }
    char *body_start = strstr(response, "\r\n\r\n");
    long header_len = 4;
    if (!body_start) {
      body_start = strstr(response, "\n\n");
      header_len = 2;
    }
    if (!body_start) {
      free(response);
      return cb_fail(buf, cap, "malformed server reply",
                     -3);
    }
    body_start += header_len;
    long body_got = got - (body_start - response);
    /* Decode a chunked transfer body in place. */
    int chunked = 0;
    for (char *p = response; p + 18 < body_start; p++) {
      if (strncasecmp(p, "transfer-encoding:", 18) == 0) {
        char *line_end = strstr(p, "\r\n");
        if (!line_end) line_end = strchr(p, '\n');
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
      char *end = response + got;
      for (;;) {
        char *line_end = strstr(read_at, "\r\n");
        if (!line_end) break;
        long chunk = strtol(read_at, 0, 16);
        if (chunk <= 0) break;
        read_at = line_end + 2;
        if (read_at + chunk > end)
          chunk = end - read_at;
        memmove(write_at, read_at, (size_t)chunk);
        write_at += chunk;
        read_at += chunk + 2; /* trailing CRLF */
        if (read_at > end) break;
      }
      body_got = write_at - body_start;
    }
    int out_hn = snprintf(buf, (size_t)cap, "status=%d\n",
                          code);
    if (out_hn < 0 || out_hn + body_got >= cap) {
      free(response);
      return cb_fail(buf, cap, "server response too large",
                     -5);
    }
    memcpy(buf + out_hn, body_start, (size_t)body_got);
    result = out_hn + body_got;
    free(response);
    return result;
  }
}
