import { createHash } from "node:crypto";
import {
  LiveLimiter,
  browserKey,
  browserUsedUp,
  counterUnreachable,
  dayUsedUp,
  networkLimit,
  networkUsedUp,
  type LiveLimits,
} from "./rateLimit";
import { upstashConfig, upstashPipeline, upstashTransaction, type UpstashConfig } from "./upstash";

// The brake on live (paid) runs. Memory alone is per server instance and resets on a cold start. With an
// Upstash Redis database connected, the counts are shared by every instance and survive restarts, and a run is
// refused while the database cannot be reached.

export type LiveBrakeSnapshot = {
  perHour: number;
  perNetworkHour: number;
  perDay: number;
  usedToday: number;
  dayResetsAt: number;
  visitorsTracked: number;
  /** Set when the database holding the counts could not be read: the counts shown are not real, and live runs are refused. */
  unreachable?: boolean;
};

export interface LiveBrake {
  /** Returns null when the run may go live, or the reason it can't (shown to the visitor). */
  check(visitor: string, browser?: string): Promise<string | null>;
  reset(): Promise<void>;
  snapshot(): Promise<LiveBrakeSnapshot>;
}

export class MemoryLiveBrake implements LiveBrake {
  constructor(private limiter: LiveLimiter) {}
  async check(visitor: string, browser?: string) {
    return this.limiter.check(visitor, browser);
  }
  async reset() {
    this.limiter.reset();
  }
  async snapshot() {
    return this.limiter.snapshot();
  }
}

const DAY_MS = 86_400_000;
const nextUtcMidnight = (now: number) => Math.floor(now / DAY_MS) * DAY_MS + DAY_MS;
const PREFIX = "foundry:live:";

/**
 * Counts in Redis. Each browser and each network get a count per hour, the whole site gets a count per UTC day
 * (fixed windows, so a visitor can get a few more runs across an hour boundary; it is still a brake, not a hard cap).
 * The address and browser id are hashed before they are stored. A refused run is not counted
 * (its counts are taken back; if the database fails between counting and taking back, they stay, which only ever
 * uses the day's budget up sooner).
 */
export class RedisLiveBrake implements LiveBrake {
  constructor(
    private limits: LiveLimits,
    private config: UpstashConfig,
    private now: () => number = Date.now,
  ) {}

  private dayKey(): string {
    return `${PREFIX}d:${new Date(this.now()).toISOString().slice(0, 10)}`;
  }

  async check(visitor: string, browser?: string): Promise<string | null> {
    const hash = (v: string) => createHash("sha256").update(v).digest("hex").slice(0, 16);
    const mine = `${PREFIX}b:${hash(browserKey(visitor, browser))}`;
    const net = `${PREFIX}n:${hash(visitor)}`;
    const day = this.dayKey();
    const [b, n, d] = await upstashTransaction(this.config, [
      ["INCR", mine],
      ["INCR", net],
      ["INCR", day],
      ["EXPIRE", mine, 3600, "NX"],
      ["EXPIRE", net, 3600, "NX"],
      ["EXPIRE", day, 172_800, "NX"],
    ]);
    // A reply without three whole-number counts is no answer. Throwing here refuses the run (see FailClosedLiveBrake):
    // a missing or odd count compared with a limit would otherwise read as "under it".
    if (![b, n, d].every((count) => Number.isInteger(count)))
      throw new Error("the live brake got a reply without usable counts");
    const reason =
      Number(d) > this.limits.perDay
        ? dayUsedUp
        : Number(b) > this.limits.perHour
          ? browserUsedUp(this.limits)
          : Number(n) > networkLimit(this.limits)
            ? networkUsedUp(this.limits)
            : null;
    if (reason)
      await upstashTransaction(this.config, [
        ["DECR", mine],
        ["DECR", net],
        ["DECR", day],
      ]);
    return reason;
  }

  private async keys(match: string): Promise<string[]> {
    const found: string[] = [];
    let cursor = "0";
    do {
      const [reply] = await upstashPipeline(this.config, [
        ["SCAN", cursor, "MATCH", match, "COUNT", 200],
      ]);
      const [next, batch] = reply as [string, string[]];
      cursor = String(next);
      found.push(...batch);
    } while (cursor !== "0");
    return found;
  }

  async reset(): Promise<void> {
    const keys = await this.keys(`${PREFIX}*`);
    if (keys.length) await upstashPipeline(this.config, [["DEL", ...keys]]);
  }

  async snapshot(): Promise<LiveBrakeSnapshot> {
    const [[used], visitors] = await Promise.all([
      upstashPipeline(this.config, [["GET", this.dayKey()]]),
      this.keys(`${PREFIX}b:*`),
    ]);
    return {
      perHour: this.limits.perHour,
      perNetworkHour: networkLimit(this.limits),
      perDay: this.limits.perDay,
      usedToday: Number(used) || 0,
      dayResetsAt: nextUtcMidnight(this.now()),
      visitorsTracked: visitors.length,
    };
  }
}

/**
 * Fails closed when the database is down: every run is refused (and so shown as a labelled simulation), with a
 * note in the server log. Counting on this instance instead would hand each instance a fresh day's total and
 * forget the runs the database had already counted.
 */
export class FailClosedLiveBrake implements LiveBrake {
  constructor(
    private primary: LiveBrake,
    private limits: LiveLimits,
    private warn: (message: string) => void = (m) => console.warn(m),
    private now: () => number = Date.now,
  ) {}

  private failed(what: string, effect: string, err: unknown): void {
    this.warn(
      `live brake: ${what} failed, ${effect} (${err instanceof Error ? err.message : "unknown"})`,
    );
  }

  async check(visitor: string, browser?: string): Promise<string | null> {
    try {
      return await this.primary.check(visitor, browser);
    } catch (err) {
      this.failed("check", "refusing the live run", err);
      return counterUnreachable;
    }
  }

  /** Nothing can be reset while the database is down; the counts there stay as they are. */
  async reset(): Promise<void> {
    try {
      await this.primary.reset();
    } catch (err) {
      this.failed("reset", "nothing was reset", err);
    }
  }

  /** The limits with no counts, marked `unreachable`, so the admin page still builds and says why. */
  async snapshot(): Promise<LiveBrakeSnapshot> {
    try {
      return await this.primary.snapshot();
    } catch (err) {
      this.failed("read", "showing no counts", err);
      return {
        perHour: this.limits.perHour,
        perNetworkHour: networkLimit(this.limits),
        perDay: this.limits.perDay,
        usedToday: 0,
        dayResetsAt: nextUtcMidnight(this.now()),
        visitorsTracked: 0,
        unreachable: true,
      };
    }
  }
}

/** Redis (refusing live runs while it cannot be reached) when the Upstash REST variables are set, memory otherwise. */
export function createLiveBrake(
  limits: LiveLimits,
  env: Record<string, string | undefined> = process.env,
): LiveBrake {
  const config = upstashConfig(env);
  return config
    ? new FailClosedLiveBrake(new RedisLiveBrake(limits, config), limits)
    : new MemoryLiveBrake(new LiveLimiter(limits));
}
