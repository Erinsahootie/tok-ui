/* runtime: returns the runtime. */
// Host shim for the tok-ui component runtime (Stage 3 / runtime v1).
//
// tok-js reaches its host only through externs: the JIT trampoline
// (mmap + indirect call + libm addresses; Tok has no function
// pointers), pluto_console, the inert DOM-family-1 pluto_host_*
// defaults, and the generic pluto_host_call(op, a, b, c, out).
// A Tok host cannot define those externs itself (duplicate
// function), so this thin C shim provides them. It owns NO policy:
// it queues JS->host requests for the Tok host program to drain
// (runtime.tok does the socket, the token, the render loop).
//
// Runtime op table (op >= 2000, ours; 1..11 and 1000.. are Pluto's):
//   2000 services.call: b=method, c=params JSON. Queues the
//        request, returns its id (>0). The Tok host frames it as
//        NDJSON to rust-services with the same id and routes the
//        reply line back into JS (__rtReply).
//   2001 ui.render: b = name + "\n" + .tui source. Stores it as
//        that component's pending render (latest per name wins,
//        renders coalesce; up to 16 named renders held). A b with
//        no newline (old prelude) is stored under name "main".
//        Returns bn (bytes accepted), -1 on allocation failure.
//   2002 shell action: b = ctxName + "\t" + action
//        (open/focus/close), c = target component name. Queues
//        "ctxName\taction\ttarget" for rt_poll_shell. Returns the
//        queued line length, -1 when the queue is full.
//   2003 elapsed: returns rt_elapsed_ms().
//   2004 ui.action declaration: b = ctxName + "\t" + id + "\t" +
//        label + "\t" + kind + "\t" + secret(0/1). Queues for
//        rt_poll_action; the agent state protocol publishes it.
//   2005 component file read (ui.embed): b = path, string
//        copy-out (wantStr). Only regular .tui/.js files up to
//        128 KiB; anything else (missing, directory, other
//        extension, too big) returns -1 and JS sees null.
//        Returns the needed length when out is too small
//        (the bridge retries with a bigger buffer).
// Anything else returns -1 (absent), never a crash.
//
// Tok host externs (all copy-out, no NUL terminator is added;
// callers use the returned length):
//   rt_poll_request(buf,cap)  oldest services request or 0
//   rt_poll_shell(buf,cap)    oldest shell action or 0
//   rt_poll_render2(buf,cap)  one pending render "name\nsource" or 0
//   rt_poll_render(buf,cap)   one pending render's source only or 0
//        (compat; consumes that component's pending render)
//   For every poll: if the pending item is longer than cap, its
//   full length is returned and nothing is consumed -- retry with
//   a buffer that big. Return > cap always means "too small".
//   rt_env(name,namelen,buf,cap) env var value (Tok slice ABI)
//   rt_memcpy(dst,src,n)     copy tokui library out-buffer
//                             bytes into a host slice
//   rt_elapsed_ms()           ms since first call (static start)
//   rt_now_ms(), rt_sleep_ms(ms)
#include <sys/mman.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <stdio.h>
#include <time.h>
#include <unistd.h>
#include <signal.h>
#include <sys/stat.h>

/* Live mode writes frames to a host socket: a disconnect must
 * surface as a write error (reconnect path), not SIGPIPE death. */
__attribute__((constructor)) static void rt_ignore_sigpipe(void) {
  signal(SIGPIPE, SIG_IGN);
}

/* trampoline: returns the trampoline. */
// ---- JIT trampoline (same ABI as tok-js/jit_shim.c) ----
// The tok-js JIT emits x86-64 machine code. On any other arch
// (riscv64-linux guest first) the runtime must run the
// interpreter only; this is the compile-time truth the Tok
// host queries before jsInit (TOK_UI_NO_JIT=1 forces off,
// TOK_UI_JIT=1 forces on -- dangerous off x86-64).
long rt_jit_supported(void) {
#if defined(__x86_64__)
    return 1;
#else
    return 0;
#endif
}
/* tok_jit_alloc: jIT trampoline seam: alloc. */
void *tok_jit_alloc(long size) {
    long page = 4096;
    long n = (size + page - 1) / page * page;
    void *p = mmap(NULL, n, PROT_READ | PROT_WRITE,
                   MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    return p == MAP_FAILED ? NULL : p;
}
/* tok_jit_seal: jIT trampoline seam: seal. */
long tok_jit_seal(void *p, long size) {
    long page = 4096;
    long n = (size + page - 1) / page * page;
    return mprotect(p, n, PROT_READ | PROT_EXEC) == 0 ? 0 : -1;
}
/* tok_jit_call_d: jIT trampoline seam: call d. */
double tok_jit_call_d(void *fn, double *args) {
    double (*f)(double *) = (double (*)(double *))fn;
    return f(args);
}
/* tok_jit_call2: jIT trampoline seam: call2. */
double tok_jit_call2(void *fn, double *args, long *bail) {
    double (*f)(double *, long *) = (double (*)(double *, long *))fn;
    return f(args, bail);
}
/* rt_math_round: math seam: round for the runtime. */
static double rt_math_round(double x) {
    if (x != x || x == INFINITY || x == -INFINITY || x == 0.0) return x;
    double f = floor(x);
    double frac = x - f;
    double r = frac < 0.5 ? f : f + 1.0;
    if (r == 0.0 && x < 0.0) return -0.0;
    return r;
}
/* rt_math_pow: math seam: pow for the runtime. */
static double rt_math_pow(double x, double y) {
    if (y != y) return NAN;
    if ((x == 1.0 || x == -1.0) && (y == INFINITY || y == -INFINITY))
        return NAN;
    return pow(x, y);
}
/* tok_libm_addr: returns the token libm address. */
long tok_libm_addr(long id) {
    switch (id) {
    case 1: return (long)(void *)rt_math_pow;
    case 2: return (long)(void *)log;
    case 3: return (long)(void *)exp;
    case 4: return (long)(void *)sin;
    case 5: return (long)(void *)cos;
    case 6: return (long)(void *)tan;
    case 7: return (long)(void *)asin;
    case 8: return (long)(void *)acos;
    case 9: return (long)(void *)atan;
    case 10: return (long)(void *)atan2;
    case 11: return (long)(void *)fmod;
    case 12: return (long)(void *)rt_math_round;
    default: return 0;
    }
}
// tok-js grew a WASM JIT + tok_jit_supported extern after this
// shim was written; the runtime link needs these host symbols
// (mirroring tok-js/jit_shim.c). Without them the runtime no
// longer links against current tok-js at all.
long tok_jit_supported(void) { return rt_jit_supported(); }
/* tok_jit_free_all: jIT trampoline seam: free all. */
long tok_jit_free_all(void) { return 0; } /* mappings leak to exit */
long tok_wasm_dispatch(long ctx, long event, long index,
                       long args, long results);
typedef long (*rt_wasm_fn)(long *ctx, long *args, long *results);
/* tok_wasm_call: returns the token wasm call. */
long tok_wasm_call(long fn, long ctx, long args, long results) {
    rt_wasm_fn f = (rt_wasm_fn)(uintptr_t)fn;
    return f((long *)(uintptr_t)ctx, (long *)(uintptr_t)args,
             (long *)(uintptr_t)results);
}
/* rt_wasm_host: returns the wasm host. */
static long rt_wasm_host(long *ctx, long event, long index,
                         long *args, long *results) {
    return tok_wasm_dispatch((long)(uintptr_t)ctx, event, index,
                             (long)(uintptr_t)args,
                             (long)(uintptr_t)results);
}
/* tok_wasm_host_addr: returns the token wasm host address. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long tok_wasm_host_addr(void) {
    return (long)(uintptr_t)(void *)rt_wasm_host;
}
/* tok_wasm_mem_alloc: allocates the token wasm mem. */
void *tok_wasm_mem_alloc(long bytes) {
    if (bytes <= 0) bytes = 4096;
    long n = (bytes + 4095) / 4096 * 4096;
    void *p = mmap(NULL, (size_t)n, PROT_READ | PROT_WRITE,
                   MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    return p == MAP_FAILED ? NULL : p;
}
/* tok_wasm_mem_free: frees the token wasm mem. */
long tok_wasm_mem_free(long p, long bytes) {
    if (!p) return 0;
    long n = (bytes + 4095) / 4096 * 4096;
    if (n <= 0) n = 4096;
    return munmap((void *)(uintptr_t)p, (size_t)n);
}
/* tok_wasm_log: logs the token wasm. */
void tok_wasm_log(const char *msg, long len) {
    if (len > 0) fwrite(msg, 1, (size_t)len, stderr);
    fputc('\n', stderr);
    fflush(stderr);
}
/* tok_wasm_sync_in: returns the token wasm sync in. */
long tok_wasm_sync_in(long dst, double *src, long n) {
    unsigned char *d = (unsigned char *)(uintptr_t)dst;
    for (long i = 0; i < n; i++) d[i] = (unsigned char)src[i];
    return 0;
}
/* tok_wasm_sync_out: appends text to the interface source being built. */
long tok_wasm_sync_out(double *dst, long src, long n) {
    const unsigned char *s = (const unsigned char *)(uintptr_t)src;
    for (long i = 0; i < n; i++) dst[i] = (double)s[i];
    return 0;
}
/* tok_wasm_entries_fill: fills the token wasm entries. */
long tok_wasm_entries_fill(long dst, long n, long v) {
    long *d = (long *)(uintptr_t)dst;
    for (long i = 0; i < n; i++) d[i] = v;
    return 0;
}
/* tok_wasm_fill_bytes: returns the token wasm filled rectangle bytes. */
long tok_wasm_fill_bytes(long dst, long n, long v) {
    if (!dst || n <= 0) return 0;
    memset((void *)(uintptr_t)dst, (int)(v & 0xff), (size_t)n);
    return 0;
}

// ---- console + inert DOM-family-1 defaults ----
void pluto_console(long level, const char *msg, long len) {
    FILE *out = (level == 3 || level == 4) ? stderr : stdout;
    if (len > 0) fwrite(msg, 1, (size_t)len, out);
    fputc('\n', out);
    fflush(out);
}
/* host_copy: copies text into a host buffer within its capacity. */
static long host_copy(const char *s, char *buf, long cap) {
    long n = (long)strlen(s);
    long w = n < cap ? n : cap;
    if (w > 0) memcpy(buf, s, (size_t)w);
    return n;
}
/* pluto_host_title: inert host default for title; the runtime queues
 * real requests. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long pluto_host_title(char *buf, long cap) { return host_copy("", buf, cap); }
/* pluto_host_set_title: inert host default for set title; the runtime
 * queues real requests. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long pluto_host_set_title(const char *v, long n) { (void)v; (void)n; return 0; }
/* pluto_host_url: inert host default for url; the runtime queues real
 * requests. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long pluto_host_url(char *buf, long cap) { return host_copy("about:blank", buf, cap); }
/* pluto_host_navigate: inert host default for navigate; the runtime
 * queues real requests. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long pluto_host_navigate(const char *v, long n, long r) { (void)v; (void)n; (void)r; return 0; }
/* pluto_host_reload: inert host default for reload; the runtime queues
 * real requests. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long pluto_host_reload(void) { return 0; }
/* pluto_host_user_agent: inert host default for user agent; the
 * runtime queues real requests. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long pluto_host_user_agent(char *buf, long cap) { return host_copy("", buf, cap); }
/* pluto_host_language: inert host default for language; the runtime
 * queues real requests. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long pluto_host_language(char *buf, long cap) { return host_copy("en-US", buf, cap); }
/* pluto_host_online: inert host default for online; the runtime queues
 * real requests. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long pluto_host_online(void) { return 1; }
/* pluto_host_ready_state: inert host default for ready state; the
 * runtime queues real requests. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long pluto_host_ready_state(char *buf, long cap) { return host_copy("complete", buf, cap); }
/* pluto_host_window_name: inert host default for window name; the
 * runtime queues real requests. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long pluto_host_window_name(char *buf, long cap) { return host_copy("", buf, cap); }
/* pluto_host_set_window_name: inert host default for set window name;
 * the runtime queues real requests. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long pluto_host_set_window_name(const char *v, long n) { (void)v; (void)n; return 0; }

/* queues: returns the queues. */
// ---- JS -> host queues (drained by runtime.tok) ----
#define RT_QUEUE 64
#define RT_MAX_RENDERS 16
static char *rt_queue[RT_QUEUE];
static long rt_queue_len[RT_QUEUE];
static int rt_q_head = 0, rt_q_tail = 0;
static char *rt_shell_queue[RT_QUEUE];
static long rt_shell_queue_len[RT_QUEUE];
static int rt_s_head = 0, rt_s_tail = 0;
static long rt_next_id = 1;
static char *rt_action_queue[RT_QUEUE];
static long rt_action_queue_len[RT_QUEUE];
static int rt_a_head = 0, rt_a_tail = 0;

/* name: returns the name. */
// Pending renders, one per component name (latest per name wins).
// combined is "name\nsource"; name_len splits it. seq orders by
// last update: polls take the stalest first, and a 17th distinct
// name evicts the stalest pending render.
struct rt_render {
    char *combined;
    long len;      // strlen of combined (name + 1 + source)
    long name_len;
    unsigned long seq;
};
static struct rt_render rt_renders[RT_MAX_RENDERS];
static int rt_render_count = 0;
static unsigned long rt_render_seq = 0;

/* call: returns the call. */
// Milliseconds since the first call (static start, set lazily).
// Monotonic; the zero point is the first rt_elapsed_ms/op-2003
// call, so the host should call it once at startup to pin zero
// near process start.
long rt_elapsed_ms(void) {
    static struct timespec start;
    static int started = 0;
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    if (!started) { start = ts; started = 1; return 0; }
    return (ts.tv_sec - start.tv_sec) * 1000L +
           (ts.tv_nsec - start.tv_nsec) / 1000000L;
}

/* full: returns the full. */
// Push an owned line onto a ring; -1 when full (caller frees).
static int ring_push(char **q, long *lens, int *head, int *tail,
                     char *line, long total) {
    int next = (*tail + 1) % RT_QUEUE;
    if (next == *head) return -1;
    q[*tail] = line;
    lens[*tail] = total;
    *tail = next;
    return 0;
}
// Copy the oldest queued line into buf and consume it; return its
// full length (0 = queue empty). If it does not fit (length > cap,
// or buf is NULL), return the needed length and consume nothing.
static long ring_poll(char **q, long *lens, int *head, int *tail,
                      char *buf, long cap) {
    if (*head == *tail) return 0;
    long n = lens[*head];
    if (n > cap || !buf) return n;
    memcpy(buf, q[*head], (size_t)n);
    free(q[*head]);
    q[*head] = NULL;
    *head = (*head + 1) % RT_QUEUE;
    return n;
}
// Join x + sep + y into a fresh allocation; *total gets its length.
static char *join3(const char *x, long xn, char sep,
                   const char *y, long yn, long *total) {
    if ((xn > 0 && !x) || (yn > 0 && !y)) return NULL;
    *total = xn + 1 + yn;
    char *line = (char *)malloc((size_t)*total + 1);
    if (!line) return NULL;
    if (xn > 0) memcpy(line, x, (size_t)xn);
    line[xn] = sep;
    if (yn > 0) memcpy(line + xn + 1, y, (size_t)yn);
    line[*total] = 0;
    return line;
}

/* pluto_host_call: inert host default for call; the runtime queues
 * real requests. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long pluto_host_call(long op, long a, const char *b, long bn,
                     const char *c, long cn, char *out, long cap) {
    (void)a; (void)out; (void)cap;
    if (op == 2000) {
        // queue "id\tmethod\tparamsJson"
        long id = rt_next_id++;
        char head[32];
        int hn = snprintf(head, sizeof head, "%ld\t", id);
        long total = hn + bn + 1 + cn;
        if ((bn > 0 && !b) || (cn > 0 && !c)) return -1;
        char *line = (char *)malloc((size_t)total + 1);
        if (!line) return -1;
        memcpy(line, head, (size_t)hn);
        if (bn > 0) memcpy(line + hn, b, (size_t)bn);
        line[hn + bn] = '\t';
        if (cn > 0) memcpy(line + hn + bn + 1, c, (size_t)cn);
        line[total] = 0;
        if (ring_push(rt_queue, rt_queue_len,
                      &rt_q_head, &rt_q_tail, line, total) < 0) {
            free(line);
            return -1;
        }
        return id;
    }
    if (op == 2001) {
        // b = name + "\n" + source; no newline (or empty name)
        // means the whole of b is main's source (old prelude).
        if (bn > 0 && !b) return -1;
        long nl = -1;
        for (long i = 0; i < bn; i++)
            if (b[i] == '\n') { nl = i; break; }
        const char *name = "main";
        long name_len = 4;
        const char *src = b;
        long src_len = bn;
        if (nl > 0) {
            name = b; name_len = nl;
            src = b + nl + 1; src_len = bn - nl - 1;
        } else if (nl == 0) {
            src = b + 1; src_len = bn - 1;
        }
        int slot = -1;
        for (int i = 0; i < rt_render_count; i++) {
            if (rt_renders[i].name_len == name_len &&
                memcmp(rt_renders[i].combined, name,
                       (size_t)name_len) == 0) {
                slot = i;
                break;
            }
        }
        if (slot < 0 && rt_render_count < RT_MAX_RENDERS)
            slot = rt_render_count;
        if (slot < 0) {
            // Full of other names: evict the stalest pending render.
            slot = 0;
            for (int i = 1; i < rt_render_count; i++)
                if (rt_renders[i].seq < rt_renders[slot].seq) slot = i;
        }
        long total;
        char *combined = join3(name, name_len, '\n', src, src_len,
                               &total);
        if (!combined) return -1; // old pending render stays intact
        if (slot == rt_render_count) rt_render_count++;
        else free(rt_renders[slot].combined);
        rt_renders[slot].combined = combined;
        rt_renders[slot].len = total;
        rt_renders[slot].name_len = name_len;
        rt_renders[slot].seq = ++rt_render_seq;
        return bn;
    }
    if (op == 2002) {
        // queue "ctxName\taction\ttarget" (b already ctxName\taction)
        long total;
        char *line = join3(b, bn, '\t', c, cn, &total);
        if (!line) return -1;
        if (ring_push(rt_shell_queue, rt_shell_queue_len,
                      &rt_s_head, &rt_s_tail, line, total) < 0) {
            free(line);
            return -1;
        }
        return total;
    }
    if (op == 2004) {
        char *line = (char *)malloc((size_t)bn + 1);
        if (!line) return -1;
        if (bn > 0) memcpy(line, b, (size_t)bn);
        line[bn] = 0;
        if (ring_push(rt_action_queue, rt_action_queue_len,
                      &rt_a_head, &rt_a_tail, line, bn) < 0) {
            free(line);
            return -1;
        }
        return bn;
    }
    if (op == 2003) return rt_elapsed_ms();
    if (op == 2005) {
        /* ui.embed component read. Components are trusted
         * first-party shell code (their .js is evaluated), but
         * the read itself stays narrow: .tui/.js regular
         * files only, 128 KiB cap, no other host files. */
        if (!b || bn <= 0 || bn > 1023) return -1;
        if (memchr(b, 0, (size_t)bn)) return -1;
        int is_tui = bn > 4 && memcmp(b + bn - 4, ".tui", 4) == 0;
        int is_js = bn > 3 && memcmp(b + bn - 3, ".js", 3) == 0;
        if (!is_tui && !is_js) return -1;
        char pbuf[1024];
        memcpy(pbuf, b, (size_t)bn);
        pbuf[bn] = 0;
        struct stat st;
        if (stat(pbuf, &st) != 0 || !S_ISREG(st.st_mode))
            return -1;
        FILE *f = fopen(pbuf, "rb");
        if (!f) return -1;
        if (fseek(f, 0, SEEK_END) != 0) { fclose(f); return -1; }
        long size = ftell(f);
        if (size < 0 || size > 131072) { fclose(f); return -1; }
        if (size > cap) { fclose(f); return size; }
        if (size > 0) {
            if (!out || fseek(f, 0, SEEK_SET) != 0 ||
                fread(out, 1, (size_t)size, f) != (size_t)size) {
                fclose(f);
                return -1;
            }
        }
        fclose(f);
        return size;
    }
    return -1;
}

/* externs: returns the externs. */
// ---- Tok host externs (declared in runtime.tok) ----
// Copy the oldest queued services request ("id\tmethod\tparams")
// into buf; return its full length (0 = queue empty). Too small a
// buffer returns the needed length and consumes nothing.
long rt_poll_request(char *buf, long cap) {
    return ring_poll(rt_queue, rt_queue_len,
                     &rt_q_head, &rt_q_tail, buf, cap);
}
/* action: returns the action. */
// Copy the oldest queued shell action ("ctxName\taction\ttarget")
// into buf; same contract as rt_poll_request.
long rt_poll_shell(char *buf, long cap) {
    return ring_poll(rt_shell_queue, rt_shell_queue_len,
                     &rt_s_head, &rt_s_tail, buf, cap);
}
/* render: renders. */
// Take one pending render (stalest first). with_name: copy
// "name\nsource", else the source only. 0 = none pending. Too
// small a buffer returns the needed length and consumes nothing.
// An empty source polls as length 0 but is still consumed.
static long take_render(char *buf, long cap, int with_name) {
    if (rt_render_count == 0) return 0;
    int slot = 0;
    for (int i = 1; i < rt_render_count; i++)
        if (rt_renders[i].seq < rt_renders[slot].seq) slot = i;
    long skip = with_name ? 0 : rt_renders[slot].name_len + 1;
    long n = rt_renders[slot].len - skip;
    if (n > cap || (n > 0 && !buf)) return n;
    if (n > 0) memcpy(buf, rt_renders[slot].combined + skip, (size_t)n);
    free(rt_renders[slot].combined);
    for (int i = slot; i + 1 < rt_render_count; i++)
        rt_renders[i] = rt_renders[i + 1];
    rt_render_count--;
    return n;
}
// One pending render as "name\nsource"; 0 = none.
long rt_poll_render2(char *buf, long cap) {
    return take_render(buf, cap, 1);
}
// Compat: one pending render's source only; 0 = none.
long rt_poll_render(char *buf, long cap) {
    return take_render(buf, cap, 0);
}
// Copy the oldest queued ui.action declaration; same contract.
long rt_poll_action(char *buf, long cap) {
    return ring_poll(rt_action_queue, rt_action_queue_len,
                     &rt_a_head, &rt_a_tail, buf, cap);
}
/* buf: returns the buffer. */
// Copy env var `name`'s value into buf (no NUL added).
//   -1        absent (or name is NULL)
//   0..cap    value length; that many bytes were copied
//             (0 = present but empty)
//   > cap     value length needed; nothing was copied -- retry
//             with a buffer that big. Return > cap is therefore
//             never a truncated value, so there is no ambiguity.
// Tok slice ABI: name arrives as (ptr,len), not NUL-terminated.
long rt_env(const char *name, long namelen, char *buf, long cap) {
    if (!name || namelen < 0 || namelen > 255) return -1;
    char nbuf[256];
    memcpy(nbuf, name, (size_t)namelen);
    nbuf[namelen] = 0;
    const char *v = getenv(nbuf);
    if (!v) return -1;
    long n = (long)strlen(v);
    if (n > cap || (n > 0 && !buf)) return n;
    if (n > 0) memcpy(buf, v, (size_t)n);
    return n;
}
/* rt_now_ms: returns the current the ms. */
long rt_now_ms(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return ts.tv_sec * 1000L + ts.tv_nsec / 1000000L;
}
/* rt_sleep_ms: sleeps for the ms. */
long rt_sleep_ms(long ms) {
    if (ms > 0) usleep((useconds_t)ms * 1000);
    return 0;
}

/* address: returns the address. */
// Copy n bytes from a raw address (the tokui library out
// buffer, tokui_out_addr) into a Tok slice. Tok slice ABI:
// (ptr, len, src, n). Returns n, -1 if it would overflow.
long rt_memcpy(char *dst, long cap, long src, long n) {
    if (n < 0 || n > cap) return -1;
    if (n > 0) memcpy(dst, (const void *)src, (size_t)n);
    return n;
}

/* door: returns the door. */
// ---- agent door (A1): listen socket + clock, no policy ----
#include <sys/socket.h>
#include <sys/un.h>
// Listen on a Unix stream socket at path (unlinks stale first).
// Returns fd or -1. Policy (who may connect, grants) is Tok's.
long rt_listen(const char *path, long pathlen) {
    if (!path || pathlen <= 0 || pathlen > 100) return -1;
    char pbuf[128];
    memcpy(pbuf, path, (size_t)pathlen);
    pbuf[pathlen] = 0;
    int fd = socket(AF_UNIX, SOCK_STREAM, 0);
    if (fd < 0) return -1;
    struct sockaddr_un addr;
    memset(&addr, 0, sizeof addr);
    addr.sun_family = AF_UNIX;
    memcpy(addr.sun_path, pbuf, (size_t)pathlen + 1);
    unlink(pbuf);
    if (bind(fd, (struct sockaddr *)&addr,
             (socklen_t)(sizeof(addr.sun_family) + pathlen + 1)) != 0 ||
        listen(fd, 4) != 0) {
        close(fd);
        return -1;
    }
    return fd;
}
/* connection: returns the connection. */
// Accept one pending connection (call after poll readable).
long rt_accept(long fd) {
    int c = accept((int)fd, NULL, NULL);
    return c;
}
/* rt_unix_now: returns the current the unix. */
long rt_unix_now(void) { return (long)time(NULL); }
