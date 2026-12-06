import { SlidingWindowLimiter, type LimiterOptions } from "./rateLimit";

// How often one address may open hosted links. Every open of a link's app page (/a/<id>/app) and every read of its
// manifest costs one database request, and the live-run brake depends on the same database's request quota: once
// the quota is gone, paid runs are refused for everyone. So one client must not be able to spend it by reloading.
//
// The count is kept in this server instance's memory on purpose. Counting in the database would spend, on every
// open, the very quota this protects. The price: each instance counts by itself, so across instances an address
// can get a few times the number below. It is a brake on one client, not an exact cap.
//
// The number is a trade. One visit costs two opens (the app page and its manifest), so 60 is about 30 visits in ten
// minutes for everyone behind one address: enough for a class on one network opening a shared link together. It is
// set against the database's free quota (500,000 commands a month when this was written; one open is two commands):
// one address held at this limit for a whole month would still use about that much, so this slows a loop down, it
// does not make the quota safe from a client that keeps going for weeks.

/** Opens (app page and manifest together) one address may make in one window. */
export const OPENS_PER_WINDOW = 60;
/** The window: ten minutes, sliding. */
export const OPENS_WINDOW_MS = 10 * 60_000;

export class OpenBrake {
  private limiter: SlidingWindowLimiter;

  /**
   * When the limiter is full (`MAX_LIMITER_KEYS` addresses inside one window), addresses it has no room for are
   * counted together in one shared bucket of the same size (`whenFull: "share"`). Refusing them, as the other
   * limiters do, would take every hosted link down for every new visitor for as long as a flood of addresses
   * lasts, and nothing here is worth that: an open costs one small read, not money. Addresses already held keep
   * their own budget, and an address that is over it stays refused. A flood wide enough to fill the map is not
   * stopped by any per-address count; what this keeps bounded then is this instance's memory and work.
   */
  constructor(
    now: () => number = Date.now,
    options: Pick<LimiterOptions, "maxKeys" | "pruneEveryMs"> = {},
  ) {
    this.limiter = new SlidingWindowLimiter(OPENS_PER_WINDOW, OPENS_WINDOW_MS, now, {
      ...options,
      whenFull: "share",
    });
  }

  /**
   * Counts one open for this address (the key from `visitorAddress`). Returns null when it may go ahead, or the
   * number of seconds after which it may try again. Call it before the database is asked anything.
   */
  check(address: string): number | null {
    if (this.limiter.hit(address)) return null;
    return Math.max(1, Math.ceil(this.limiter.retryAfterMs(address) / 1000));
  }

  /** How many addresses are held. */
  get keys(): number {
    return this.limiter.keys;
  }
}
