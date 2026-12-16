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
//   2001 ui.render: b=.tui source. Stores it as the pending
//        render (latest wins, renders coalesce). Returns length.
// Anything else returns -1 (absent), never a crash.
#include <sys/mman.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <stdio.h>
#include <time.h>
#include <unistd.h>

// ---- JIT trampoline (same ABI as tok-js/jit_shim.c) ----
void *tok_jit_alloc(long size) {
    long page = 4096;
    long n = (size + page - 1) / page * page;
    void *p = mmap(NULL, n, PROT_READ | PROT_WRITE,
                   MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    return p == MAP_FAILED ? NULL : p;
}
long tok_jit_seal(void *p, long size) {
    long page = 4096;
    long n = (size + page - 1) / page * page;
    return mprotect(p, n, PROT_READ | PROT_EXEC) == 0 ? 0 : -1;
}
double tok_jit_call_d(void *fn, double *args) {
    double (*f)(double *) = (double (*)(double *))fn;
    return f(args);
}
double tok_jit_call2(void *fn, double *args, long *bail) {
    double (*f)(double *, long *) = (double (*)(double *, long *))fn;
    return f(args, bail);
}
static double rt_math_round(double x) {
    if (x != x || x == INFINITY || x == -INFINITY || x == 0.0) return x;
    double f = floor(x);
    double frac = x - f;
    double r = frac < 0.5 ? f : f + 1.0;
    if (r == 0.0 && x < 0.0) return -0.0;
    return r;
}
static double rt_math_pow(double x, double y) {
    if (y != y) return NAN;
    if ((x == 1.0 || x == -1.0) && (y == INFINITY || y == -INFINITY))
        return NAN;
    return pow(x, y);
}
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

// ---- console + inert DOM-family-1 defaults ----
void pluto_console(long level, const char *msg, long len) {
    FILE *out = (level == 3 || level == 4) ? stderr : stdout;
    if (len > 0) fwrite(msg, 1, (size_t)len, out);
    fputc('\n', out);
    fflush(out);
}
static long host_copy(const char *s, char *buf, long cap) {
    long n = (long)strlen(s);
    long w = n < cap ? n : cap;
    if (w > 0) memcpy(buf, s, (size_t)w);
    return n;
}
long pluto_host_title(char *buf, long cap) { return host_copy("", buf, cap); }
long pluto_host_set_title(const char *v, long n) { (void)v; (void)n; return 0; }
long pluto_host_url(char *buf, long cap) { return host_copy("about:blank", buf, cap); }
long pluto_host_navigate(const char *v, long n, long r) { (void)v; (void)n; (void)r; return 0; }
long pluto_host_reload(void) { return 0; }
long pluto_host_user_agent(char *buf, long cap) { return host_copy("", buf, cap); }
long pluto_host_language(char *buf, long cap) { return host_copy("en-US", buf, cap); }
long pluto_host_online(void) { return 1; }
long pluto_host_ready_state(char *buf, long cap) { return host_copy("complete", buf, cap); }
long pluto_host_window_name(char *buf, long cap) { return host_copy("", buf, cap); }
long pluto_host_set_window_name(const char *v, long n) { (void)v; (void)n; return 0; }

// ---- JS -> host request queue (drained by runtime.tok) ----
#define RT_QUEUE 64
static char *rt_queue[RT_QUEUE];
static long rt_queue_len[RT_QUEUE];
static int rt_q_head = 0, rt_q_tail = 0;
static long rt_next_id = 1;
static char *rt_render_src = NULL;
static long rt_render_len = 0;

static char *dup_bytes(const char *s, long n) {
    char *p = (char *)malloc((size_t)n + 1);
    if (!p) return NULL;
    if (n > 0) memcpy(p, s, (size_t)n);
    p[n] = 0;
    return p;
}

long pluto_host_call(long op, long a, const char *b, long bn,
                     const char *c, long cn, char *out, long cap) {
    (void)a; (void)out; (void)cap;
    if (op == 2000) {
        // queue "id\tmethod\tparamsJson"
        long id = rt_next_id++;
        char head[32];
        int hn = snprintf(head, sizeof head, "%ld\t", id);
        long total = hn + bn + 1 + cn;
        char *line = (char *)malloc((size_t)total + 1);
        if (!line) return -1;
        memcpy(line, head, (size_t)hn);
        if (bn > 0) memcpy(line + hn, b, (size_t)bn);
        line[hn + bn] = '\t';
        if (cn > 0) memcpy(line + hn + bn + 1, c, (size_t)cn);
        line[total] = 0;
        int next = (rt_q_tail + 1) % RT_QUEUE;
        if (next == rt_q_head) { free(line); return -1; }
        rt_queue[rt_q_tail] = line;
        rt_queue_len[rt_q_tail] = total;
        rt_q_tail = next;
        return id;
    }
    if (op == 2001) {
        free(rt_render_src);
        rt_render_src = dup_bytes(b, bn);
        rt_render_len = rt_render_src ? bn : 0;
        return rt_render_len;
    }
    return -1;
}

// ---- Tok host externs (declared in runtime.tok) ----
// Copy the oldest queued request into buf; return its full length
// (0 = queue empty). Caller retries with a bigger buffer.
long rt_poll_request(char *buf, long cap) {
    if (rt_q_head == rt_q_tail) return 0;
    long n = rt_queue_len[rt_q_head];
    if (n > cap) return n;
    memcpy(buf, rt_queue[rt_q_head], (size_t)n);
    free(rt_queue[rt_q_head]);
    rt_queue[rt_q_head] = NULL;
    rt_q_head = (rt_q_head + 1) % RT_QUEUE;
    return n;
}
// Take the pending render source (latest wins); 0 = none.
long rt_poll_render(char *buf, long cap) {
    if (!rt_render_src) return 0;
    long n = rt_render_len;
    if (n > cap) return n;
    memcpy(buf, rt_render_src, (size_t)n);
    free(rt_render_src);
    rt_render_src = NULL;
    rt_render_len = 0;
    return n;
}
long rt_now_ms(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return ts.tv_sec * 1000L + ts.tv_nsec / 1000000L;
}
long rt_sleep_ms(long ms) {
    if (ms > 0) usleep((useconds_t)ms * 1000);
    return 0;
}
