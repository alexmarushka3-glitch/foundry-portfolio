/** The most keys (addresses or browsers) one in-memory limiter holds. A flood of different addresses stops here. */
export const MAX_LIMITER_KEYS = 10_000;
/** How often, at most, a limiter looks through all its keys to drop the stale ones. */
export const PRUNE_INTERVAL_MS = 10_000;

export type LimiterOptions = {
  /** The most keys held at once. Default `MAX_LIMITER_KEYS`. */
  maxKeys?: number;
  /** The shortest time between two looks through every key. Default `PRUNE_INTERVAL_MS`, or the window if shorter. */
  pruneEveryMs?: number;
  /** What a key gets when there is no room for it: refused (the default), or a place in one shared bucket. */
  whenFull?: "refuse" | "share";
  /** How many hits the shared bucket of `whenFull: "share"` allows in one window. Default: the same as one key. */
  sharedLimit?: number;
};

/** What `tryHit` answers: counted, refused because the key is over its own limit, or refused for lack of room. */
export type HitAnswer = "ok" | "over" | "full";

/**
 * Allows `limit` hits per key inside a sliding window.
 *
 * Memory and work stay bounded however many different keys arrive:
 * - A call looks only at its own key's hits (never more than `limit` of them). All keys are looked through to drop
 *   the stale ones at most once per `pruneEveryMs`, not on every call. The answer for a key never depends on that
 *   clean-up: its own old hits are dropped whenever it is asked about.
 * - The map never holds more than `maxKeys` keys. What happens to a key there is no room for is `whenFull`:
 *   - "refuse" (the default): it is refused until stale keys have left. A limiter that is full fails closed. The
 *     other choice, dropping old keys to make room, would let a flood of new addresses wash out the lockouts the
 *     limiter exists to keep, so nothing is ever evicted before its window is over.
 *   - "share": every such key is counted in one shared bucket of `sharedLimit` hits (by default one key's limit).
 *     For a limiter that guards something new keys should still reach while it is full (see
 *     lib/server/openBrake.ts).
 * - Stale keys leave the map only in the clean-up. So a map full of keys whose windows are all over can still
 *   refuse a new key (or put it in the shared bucket) for up to `pruneEveryMs` after the window, until the next
 *   clean-up is due. Keys already held are not affected.
 */
export class SlidingWindowLimiter {
  private hits = new Map<string, number[]>();
  /** The shared bucket of `whenFull: "share"`. Kept outside the map, so the map itself never passes `maxKeys`. */
  private overflow: number[] = [];
  private maxKeys: number;
  private pruneEveryMs: number;
  private whenFull: "refuse" | "share";
  private sharedLimit: number;
  private lastPrune: number;
  private scans = 0;

  constructor(
    private limit: number,
    private windowMs: number,
    private now: () => number = Date.now,
    options: LimiterOptions = {},
  ) {
    this.maxKeys = options.maxKeys ?? MAX_LIMITER_KEYS;
    this.pruneEveryMs = options.pruneEveryMs ?? Math.min(windowMs, PRUNE_INTERVAL_MS);
    this.whenFull = options.whenFull ?? "refuse";
    this.sharedLimit = options.sharedLimit ?? limit;
    this.lastPrune = now();
  }

  private live(times: number[], now: number): number[] {
    // Hits are stored oldest first, so the stale ones are at the front.
    let stale = 0;
    while (stale < times.length && now - (times[stale] as number) >= this.windowMs) stale += 1;
    return stale === 0 ? times : times.slice(stale);
  }

  /**
   * The hits that count for `key` right now and the limit they are held to: its own, or the shared bucket's when
   * it has no place in the map.
   */
  private current(key: string, now: number): { recent: number[]; limit: number } {
    const own = this.hits.get(key);
    if (own) return { recent: this.live(own, now), limit: this.limit };
    if (this.whenFull === "share" && this.hits.size >= this.maxKeys)
      return { recent: this.live(this.overflow, now), limit: this.sharedLimit };
    return { recent: [], limit: this.limit };
  }

  /** Count one hit for `key`. Returns false (and does not count it) when the key is over the limit or has no room. */
  hit(key: string): boolean {
    return this.tryHit(key) === "ok";
  }

  /**
   * `hit`, with the reason for a refusal: "over" when the key (or the shared bucket it was put in) is over its
   * limit, "full" when the key is not held and there is no room to hold it. Nothing is counted unless it says "ok".
   */
  tryHit(key: string): HitAnswer {
    const now = this.now();
    this.pruneIfDue(now);
    const own = this.hits.get(key);
    if (!own && this.hits.size >= this.maxKeys) {
      if (this.whenFull === "refuse") return "full";
      this.overflow = this.live(this.overflow, now);
      if (this.overflow.length >= this.sharedLimit) return "over";
      this.overflow.push(now);
      return "ok";
    }
    const recent = own ? this.live(own, now) : [];
    if (recent.length >= this.limit) {
      if (own && recent !== own) this.hits.set(key, recent);
      return "over";
    }
    recent.push(now);
    this.hits.set(key, recent);
    return "ok";
  }

  /** Hits that still count for `key`. Does not record anything. */
  used(key: string): number {
    return this.current(key, this.now()).recent.length;
  }

  /** How long until `key` may be hit again: 0 when it is under the limit now. */
  retryAfterMs(key: string): number {
    const now = this.now();
    const { recent, limit } = this.current(key, now);
    if (recent.length < limit || recent.length === 0) return 0;
    return Math.max(0, (recent[recent.length - limit] as number) + this.windowMs - now);
  }

  /** False when `key` is not held and there is no room to hold it, so a hit would be refused or shared. */
  hasRoom(key: string): boolean {
    this.pruneIfDue(this.now());
    return this.hits.has(key) || this.hits.size < this.maxKeys;
  }

  reset(): void {
    this.hits.clear();
    this.overflow = [];
  }

  /** Forget the hits of one key. */
  clear(key: string): void {
    this.hits.delete(key);
  }

  get keys(): number {
    return this.hits.size;
  }

  /** How many timestamps are stored for `key`, stale ones included. Never more than the limit. For tests. */
  stored(key: string): number {
    return this.hits.get(key)?.length ?? 0;
  }

  /** How many keys the clean-ups have looked at in all. For tests: it shows a call does not look at every key. */
  get scanned(): number {
    return this.scans;
  }

  private pruneIfDue(now: number): void {
    if (now - this.lastPrune < this.pruneEveryMs) return;
    this.lastPrune = now;
    for (const [key, times] of this.hits) {
      this.scans += 1;
      const live = this.live(times, now);
      if (live.length === 0) this.hits.delete(key);
      else if (live !== times) this.hits.set(key, live);
    }
  }
}

export type LiveLimits = {
  /** Live runs per browser per hour. */
  perHour: number;
  /** Live runs per day for the whole site. */
  perDay: number;
  /** Live runs per network (IP address) per hour, shared by every browser on it. Never below perHour. */
  perNetworkHour?: number;
};

export const networkLimit = (l: LiveLimits) => Math.max(l.perHour, l.perNetworkHour ?? l.perHour);
export const browserUsedUp = (l: LiveLimits) =>
  `You've used ${l.perHour} live runs this hour, so this one is a simulation.`;
export const networkUsedUp = (l: LiveLimits) =>
  `Your network (for example a shared Wi-Fi) has used its ${networkLimit(l)} live runs this hour, so this one is a simulation.`;
export const dayUsedUp = "Today's live runs are used up, so this one is a simulation.";
/** An admin paused live runs from the dashboard. The brake refuses with it, and the pipeline shows it. */
export const livePausedReason = "Live runs are paused right now, so this run is a simulation.";
/** The database that counts live runs did not answer, so the run is refused instead of going uncounted. */
export const counterUnreachable =
  "The live-run counter can't be reached right now, so this one is a simulation.";
/** This instance's counter holds as many visitors as it can (`MAX_LIMITER_KEYS`), so a visitor it does not know is refused. */
export const limiterFull = "Live runs are very busy right now, so this one is a simulation.";

/** The key a browser is counted under: its cookie id, or its address key (`visitorAddress`: an IPv6 /64 block) when it sent none. */
export const browserKey = (visitor: string, browser?: string) =>
  browser ? `b:${browser}` : `a:${visitor}`;

/**
 * The brake on live (paid) runs: a few per browser per hour, a few more per network per hour (so people on one
 * Wi-Fi each get their own, but clearing cookies doesn't give endless runs), and a daily total for the whole site.
 * On serverless hosting each instance keeps its own counters, so this is a brake and not a hard cap.
 * The hard cap is the spend limit in the Anthropic console.
 *
 * Each of its two maps holds at most `MAX_LIMITER_KEYS` keys. While one is full, a visitor it does not know is
 * refused with `limiterFull` (a labelled simulation) and not counted: a paid run is never allowed uncounted, and a
 * visitor who is already over a limit is never forgotten to make room.
 */
export class LiveLimiter {
  private perBrowser: SlidingWindowLimiter;
  private perNetwork: SlidingWindowLimiter;
  private dayStart: number;
  private dayCount = 0;

  constructor(
    public limits: LiveLimits,
    private now: () => number = Date.now,
    options: Pick<LimiterOptions, "maxKeys" | "pruneEveryMs"> = {},
  ) {
    this.perBrowser = new SlidingWindowLimiter(limits.perHour, 3_600_000, now, options);
    this.perNetwork = new SlidingWindowLimiter(networkLimit(limits), 3_600_000, now, options);
    this.dayStart = now();
  }

  /** Returns null when the run may go live, or the reason it can't (shown to the visitor). */
  check(visitor: string, browser?: string): string | null {
    const now = this.now();
    if (now - this.dayStart > 86_400_000) {
      this.dayStart = now;
      this.dayCount = 0;
    }
    if (this.dayCount >= this.limits.perDay) return dayUsedUp;
    const key = browserKey(visitor, browser);
    if (this.perBrowser.used(key) >= this.limits.perHour) return browserUsedUp(this.limits);
    if (this.perNetwork.used(visitor) >= networkLimit(this.limits))
      return networkUsedUp(this.limits);
    // Asked before anything is counted, so a refused run leaves no count behind in either map or in the day.
    if (!this.perBrowser.hasRoom(key) || !this.perNetwork.hasRoom(visitor)) return limiterFull;
    this.perBrowser.hit(key);
    this.perNetwork.hit(visitor);
    this.dayCount += 1;
    return null;
  }

  reset(): void {
    this.perBrowser.reset();
    this.perNetwork.reset();
    this.dayStart = this.now();
    this.dayCount = 0;
  }

  snapshot() {
    return {
      perHour: this.limits.perHour,
      perNetworkHour: networkLimit(this.limits),
      perDay: this.limits.perDay,
      usedToday: this.dayCount,
      dayResetsAt: this.dayStart + 86_400_000,
      visitorsTracked: this.perBrowser.keys,
    };
  }
}
