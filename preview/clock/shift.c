// SPDX-License-Identifier: Apache-2.0
// TEST ONLY. Preloaded into the node of the chain on your own computer, so ./round.sh skip can move its clock on.
//   /clock/offset  seconds added to the wall clock.
//   /clock/speed   how many times faster time runs (1 when the file isn't there). After a jump the chain changes its committee
//                  once per half hour it missed, one per block, and those blocks have no room for a big transaction. At 6
//                  seconds a block a week takes over half an hour, so ../round.mjs lets time run faster until it is done.
// Faster means: the monotonic clock runs faster and every wait gets shorter, by the same factor. The time won that way counts for
// the wall clock only while it runs faster; afterwards the offset has to hold it. The wall clock never goes back: it stands still.
// The files are read again at most once a second.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <linux/futex.h>
#include <poll.h>
#include <stdarg.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/epoll.h>
#include <sys/syscall.h>
#include <sys/time.h>
#include <time.h>
typedef long long ns; // nanoseconds
#define S 1000000000LL
static int (*r_get)(clockid_t, struct timespec *), (*r_sleep)(clockid_t, int, const struct timespec *, struct timespec *), (*r_epoll)(int, struct epoll_event *, int, int), (*r_poll)(struct pollfd *, nfds_t, int);
static long (*r_sys)(long, ...);
typedef struct { ns real, virt, offset, won; long k; } base; // from `real` on, the monotonic clock is virt + k times what passed; won: what the wall clock had won by then
static base first = { 0, 0, 0, 0, 1 }; static _Atomic(base *) now_base = &first;
static _Atomic long looked = -1; static _Atomic ns last_wall;
static void init(void) {
  if (r_get) return;
  r_sleep = dlsym(RTLD_NEXT, "clock_nanosleep"); r_epoll = dlsym(RTLD_NEXT, "epoll_wait"); r_poll = dlsym(RTLD_NEXT, "poll"); r_sys = dlsym(RTLD_NEXT, "syscall"); r_get = dlsym(RTLD_NEXT, "clock_gettime");
}
static ns mono(void) { struct timespec t; r_get(CLOCK_MONOTONIC, &t); return t.tv_sec * S + t.tv_nsec; }
static long number(const char *f, long otherwise) { FILE *h = fopen(f, "r"); long n = otherwise; if (h) { if (fscanf(h, "%ld", &n) != 1) n = otherwise; fclose(h); } return n; }
static ns virt(const base *b, ns real) { return b->virt + (real - b->real) * b->k; }
static ns won(const base *b, ns real) { return b->k > 1 ? b->won + (real - b->real) * (b->k - 1) : 0; }
static base *look(ns real) {
  base *b = now_base; long s = real / S, was = looked;
  if (s == was || !atomic_compare_exchange_strong(&looked, &was, s)) return b;
  long k = number("/clock/speed", 1); ns off = number("/clock/offset", b->offset / S) * S; if (k < 1) k = 1; if (k > 100) k = 100;
  if (k != b->k || off != b->offset) { base *n = malloc(sizeof *n); if (n) { *n = (base){ real, virt(b, real), off, k > 1 ? won(b, real) : 0, k }; now_base = n; b = n; } } // the old one stays: another thread may still read it
  return b;
}
static struct timespec spec(ns t) { return (struct timespec){ t / S, t % S }; }
int clock_gettime(clockid_t c, struct timespec *t) {
  init(); int r = r_get(c, t); if (r) return r;
  if (c != CLOCK_REALTIME && c != CLOCK_REALTIME_COARSE && c != CLOCK_MONOTONIC && c != CLOCK_MONOTONIC_COARSE && c != CLOCK_BOOTTIME) return r;
  ns real = mono(); const base *b = look(real);
  if (c != CLOCK_REALTIME && c != CLOCK_REALTIME_COARSE) { *t = spec(virt(b, real)); return 0; }
  ns w = t->tv_sec * S + t->tv_nsec + b->offset + won(b, real), l = last_wall;
  while (w > l && !atomic_compare_exchange_weak(&last_wall, &l, w)) { }
  *t = spec(w > l ? w : l); return 0;
}
int gettimeofday(struct timeval *v, void *z) { (void)z; struct timespec t; clock_gettime(CLOCK_REALTIME, &t); v->tv_sec = t.tv_sec; v->tv_usec = t.tv_nsec / 1000; return 0; }
time_t time(time_t *p) { struct timespec t; clock_gettime(CLOCK_REALTIME, &t); if (p) *p = t.tv_sec; return t.tv_sec; }
// ---- waits. An end on the monotonic clock is turned back into the machine's own; a length is divided
static struct timespec back(const struct timespec *t) { const base *b = now_base; ns v = t->tv_sec * S + t->tv_nsec, r = b->real + (v - b->virt) / b->k; return spec(r < 0 ? 0 : r); }
static struct timespec less(const struct timespec *t) { return spec((t->tv_sec * S + t->tv_nsec) / ((base *)now_base)->k); }
static int ms(int t) { long k = ((base *)now_base)->k; return t <= 0 ? t : t / k > 0 ? t / k : 1; }
int epoll_wait(int f, struct epoll_event *e, int n, int t) { init(); return r_epoll(f, e, n, ms(t)); }
int poll(struct pollfd *f, nfds_t n, int t) { init(); return r_poll(f, n, ms(t)); }
int clock_nanosleep(clockid_t c, int flags, const struct timespec *t, struct timespec *left) {
  init(); struct timespec n = !(flags & TIMER_ABSTIME) ? less(t) : c == CLOCK_MONOTONIC ? back(t) : *t; return r_sleep(c, flags, &n, left);
}
long syscall(long n, ...) {
  init(); va_list a; va_start(a, n); long x[6]; for (int i = 0; i < 6; i++) x[i] = va_arg(a, long); va_end(a); struct timespec t;
  if (n == SYS_futex && x[3]) {
    int op = x[1] & FUTEX_CMD_MASK;
    if (op == FUTEX_WAIT) { t = less((const struct timespec *)x[3]); x[3] = (long)&t; }
    else if (op == FUTEX_WAIT_BITSET && !(x[1] & FUTEX_CLOCK_REALTIME)) { t = back((const struct timespec *)x[3]); x[3] = (long)&t; }
  }
  return r_sys(n, x[0], x[1], x[2], x[3], x[4], x[5]);
}
