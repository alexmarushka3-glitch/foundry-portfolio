import { createHash } from "node:crypto";
import {
  LiveLimiter,
  browserKey,
  browserUsedUp,
  counterUnreachable,
  dayUsedUp,
  livePausedReason,
  networkLimit,
  networkUsedUp,
  type LiveLimits,
} from "./rateLimit";
import { upstashConfig, upstashPipeline, upstashTransaction, type UpstashConfig } from "./upstash";

// The brake on live (paid) runs. Memory alone is per server instance and resets on a cold start. With an
// Upstash Redis database connected, the counts are shared by every instance and survive restarts, and a run is
// refused while the database cannot be reached.
//
// The brake also holds the admin's pause switch ("Pause live runs"), because every live run already asks the brake.
// With a database the pause is one key there, read in the same request as the counts, so it holds on every
// instance and after a cold start, and a pause that cannot be read refuses the run like any other failed check.
// Without a database it is a boolean in this instance's memory.
//
// What a pause does and does not do:
// - It stops NEW live runs. A run that already started is not stopped: it finishes, or ends at the run route's
//   time limit (`maxDuration` in app/api/run/route.ts, 300 seconds) or at the cost cap (`MAX_RUN_COST_USD`).
// - A pause is obeyed at once on every instance: an instance that does not know of it learns of it in the check
//   of the very next run, and that run is refused.
// - A resume is immediate on the instance that handled it. Other instances may go on refusing for up to a minute
//   (`PAUSE_HINT_MS`), because each one trusts a "paused" it learned for that long without asking the database.
// - It only reaches runs that ask this brake, which is the run route. `scripts/record-live-runs.ts` and
//   `scripts/run-eval.ts` call the pipeline directly from a developer's machine and are not stopped by it.

export type LiveBrakeSnapshot = {
  perHour: number;
  perNetworkHour: number;
  perDay: number;
  usedToday: number;
  dayResetsAt: number;
  visitorsTracked: number;
  /**
   * Set when the counts could not be read just now: `usedToday` and `visitorsTracked` are placeholders, not real
   * zeros. It says nothing about whether runs are refused; a run's own check may still work.
   */
  countsUnreadable?: boolean;
  /**
   * When the most recent `check()` on this server instance failed (so that run was refused), as a timestamp.
   * Absent once a later check works. Other instances keep their own; see `FailClosedLiveBrake`.
   */
  lastCheckFailedAt?: number;
  /**
   * Set when the pause switch could not be read just now, so it is not known whether live runs are paused.
   * The `paused` that comes with it is null. It is set only when the read of the pause itself failed: the counts
   * are read separately and have their own flag.
   */
  pauseUnreadable?: boolean;
};

/**
 * What a brake reports: the limits and counts, plus whether the admin paused live runs. `paused` is null when
 * that could not be read (never a made-up false).
 */
export type LiveBrakeState = LiveBrakeSnapshot & { paused: boolean | null };

/** How long an instance trusts what it last learned about the pause (see `FailClosedLiveBrake`). */
export const PAUSE_HINT_MS = 60_000;

/** Where the pause is kept when there is no database: `admin` in lib/server/state.ts. */
export type PauseMemory = { livePaused: boolean };

export interface LiveBrake {
  /** Returns null when the run may go live, or the reason it can't (shown to the visitor). */
  check(visitor: string, browser?: string): Promise<string | null>;
  /** Resolves to false when nothing was reset (the counts could not be reached), true otherwise. */
  reset(): Promise<boolean>;
  /**
   * Pause or resume live runs. Resolves to true when the change was stored, and to false when it was not (the
   * database could not be reached), so the caller never reports a pause that did not happen.
   */
  setPaused(paused: boolean): Promise<boolean>;
  snapshot(): Promise<LiveBrakeState>;
  /**
   * What this server instance last learned about the pause, for the public form (GET /api/run): true when paused,
   * false when known not to be, null when not known. With a database it costs at most one small read a minute per
   * instance. It is a hint only and never allows a run: that takes `check()`.
   */
  pauseHint(): Promise<boolean | null>;
}

/**
 * The database side that `FailClosedLiveBrake` wraps. Any of these may throw when the database can't be reached.
 * The pause and the counts are read separately, so one failing does not hide the other.
 */
export interface SharedBrake {
  /** Throws `PausedTakeBackFailed` when the run is paused but its counts could not be taken back. */
  check(visitor: string, browser?: string): Promise<string | null>;
  reset(): Promise<boolean>;
  setPaused(paused: boolean): Promise<boolean>;
  /** One small read of the pause switch alone. */
  readPaused(): Promise<boolean>;
  readCounts(): Promise<{ usedToday: number; visitorsTracked: number }>;
}

/**
 * The check found live runs paused, and taking the run's counts back then failed. The run is still refused as
 * paused (that much is known); the counts stay, which only uses the budget up sooner.
 */
export class PausedTakeBackFailed extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : "unknown");
    this.name = "PausedTakeBackFailed";
  }
}

export class MemoryLiveBrake implements LiveBrake {
  constructor(
    private limiter: LiveLimiter,
    private memory: PauseMemory = { livePaused: false },
  ) {}
  async check(visitor: string, browser?: string) {
    if (this.memory.livePaused) return livePausedReason; // asked before counting, so a paused run is not counted
    return this.limiter.check(visitor, browser);
  }
  /** Resets the counts only: a pause stays on. */
  async reset() {
    this.limiter.reset();
    return true;
  }
  async setPaused(paused: boolean) {
    this.memory.livePaused = paused;
    return true;
  }
  async snapshot() {
    return { ...this.limiter.snapshot(), paused: this.memory.livePaused };
  }
  /** Memory is always known, and reading it costs nothing. */
  async pauseHint() {
    return this.memory.livePaused;
  }
}

const DAY_MS = 86_400_000;
const nextUtcMidnight = (now: number) => Math.floor(now / DAY_MS) * DAY_MS + DAY_MS;
const PREFIX = "foundry:live:";
/**
 * The admin's pause switch: the key exists while live runs are paused, with no expiry. It is outside `PREFIX` on
 * purpose, so "Reset visitor limits" (which deletes `foundry:live:*`) can never remove a pause.
 */
export const PAUSE_KEY = "foundry:admin:paused";

/**
 * Counts in Redis. Each browser and each network get a count per hour, the whole site gets a count per UTC day
 * (fixed windows, so a visitor can get a few more runs across an hour boundary; it is still a brake, not a hard cap).
 * The address and browser id are hashed before they are stored.
 *
 * A run refused for being over a limit is normally not counted: its counts are taken back in a second step.
 * A refused run stays counted in two cases, and that is accepted on purpose:
 * - taking the counts back fails, or
 * - the count was applied but its reply was lost or unusable, so the run is refused and nothing is taken back.
 * Taking a count back without knowing it was applied could undercount and let extra paid runs through, while a
 * stray count only uses the budget up sooner.
 *
 * The pause switch is read in the same transaction as the counts, so a run costs no extra request and a paused
 * run is refused (and its counts taken back) like a run over a limit.
 */
export class RedisLiveBrake implements SharedBrake {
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
    const [b, n, d, , , , pause] = await upstashTransaction(this.config, [
      ["INCR", mine],
      ["INCR", net],
      ["INCR", day],
      ["EXPIRE", mine, 3600, "NX"],
      ["EXPIRE", net, 3600, "NX"],
      ["EXPIRE", day, 172_800, "NX"],
      ["GET", PAUSE_KEY],
    ]);
    // A reply without three whole-number counts is no answer. Throwing here refuses the run (see FailClosedLiveBrake):
    // a missing or odd count compared with a limit would otherwise read as "under it".
    if (![b, n, d].every((count) => Number.isInteger(count)))
      throw new Error("the live brake got a reply without usable counts");
    // The same for the pause switch: null means "not paused", but no answer at all means it is not known.
    if (pause === undefined) throw new Error("the live brake got a reply without the pause switch");
    const reason =
      pause !== null
        ? livePausedReason
        : Number(d) > this.limits.perDay
          ? dayUsedUp
          : Number(b) > this.limits.perHour
            ? browserUsedUp(this.limits)
            : Number(n) > networkLimit(this.limits)
              ? networkUsedUp(this.limits)
              : null;
    if (reason) {
      try {
        await upstashTransaction(this.config, [
          ["DECR", mine],
          ["DECR", net],
          ["DECR", day],
        ]);
      } catch (err) {
        // The pause was read, so the visitor is told "paused" and not that the counter can't be reached.
        if (reason === livePausedReason) throw new PausedTakeBackFailed(err);
        throw err;
      }
    }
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

  /** Deletes the counts only. The pause key is outside `PREFIX`, and is filtered out here as well. */
  async reset(): Promise<boolean> {
    const keys = (await this.keys(`${PREFIX}*`)).filter(
      (key) => key.startsWith(PREFIX) && key !== PAUSE_KEY,
    );
    if (keys.length) await upstashPipeline(this.config, [["DEL", ...keys]]);
    return true;
  }

  /** Throws when the database did not store the change (see `FailClosedLiveBrake.setPaused`). */
  async setPaused(paused: boolean): Promise<boolean> {
    const [reply] = await upstashPipeline(this.config, [
      paused ? ["SET", PAUSE_KEY, "1"] : ["DEL", PAUSE_KEY],
    ]);
    if (paused ? reply !== "OK" : !Number.isInteger(reply))
      throw new Error("the live brake got an unexpected reply to a pause change");
    return true;
  }

  /** One GET of the pause key, in a request of its own, so nothing else can make it fail. */
  async readPaused(): Promise<boolean> {
    const [pause] = await upstashPipeline(this.config, [["GET", PAUSE_KEY]]);
    if (pause === undefined) throw new Error("the live brake got a reply without the pause switch");
    return pause !== null;
  }

  /** Today's count and how many browsers are tracked (a scan of their keys). */
  async readCounts(): Promise<{ usedToday: number; visitorsTracked: number }> {
    const [[used], visitors] = await Promise.all([
      upstashPipeline(this.config, [["GET", this.dayKey()]]),
      this.keys(`${PREFIX}b:*`),
    ]);
    return { usedToday: Number(used) || 0, visitorsTracked: visitors.length };
  }

  /** Everything at once; throws if any part can't be read. `FailClosedLiveBrake` reads the parts separately. */
  async snapshot(): Promise<LiveBrakeState> {
    const [paused, counts] = await Promise.all([this.readPaused(), this.readCounts()]);
    return {
      paused,
      perHour: this.limits.perHour,
      perNetworkHour: networkLimit(this.limits),
      perDay: this.limits.perDay,
      ...counts,
      dayResetsAt: nextUtcMidnight(this.now()),
    };
  }
}

/**
 * Fails closed when the database is down: every run is refused (and so shown as a labelled simulation), with a
 * note in the server log. Counting on this instance instead would hand each instance a fresh day's total and
 * forget the runs the database had already counted.
 *
 * It remembers whether its most recent check failed, so the admin page can say that runs are being refused. That
 * memory is per server instance and only as fresh as the last run that tried to go live here: another instance may
 * be failing while this one has not checked since, or the database may be back while this one still shows its old
 * failure. The admin page's request can also land on a different instance from the one serving runs. So the
 * snapshot states only what this instance last saw, and the admin card words it that way.
 *
 * The pause hint. This instance also remembers what it last learned about the pause, and when: paused, not
 * paused, or not known (never read, or the last read failed). Every check refreshes it (the check reads the pause
 * anyway), so do a pause or resume made here (at once), the dashboard's snapshot, and `pauseHint()` when the
 * hint is older than `PAUSE_HINT_MS`. It has exactly two uses:
 * - GET /api/run asks `pauseHint()` so the public form does not promise a live run while paused or while the
 *   state is not known. That costs at most one small read a minute per instance, never one per page load.
 * - While the hint says "paused" and is fresher than `PAUSE_HINT_MS`, `check()` refuses with the paused reason
 *   without touching the database, so paused traffic adds nothing to the counts and costs no requests.
 * It can never allow a run. When the hint is stale, not known or says "not paused", `check()` runs the real
 * transaction, whose own read of the pause decides. So a pause made on another instance is obeyed here on the
 * very next check, and a resume made on another instance may go unnoticed here for up to `PAUSE_HINT_MS`.
 */
export class FailClosedLiveBrake implements LiveBrake {
  /** When this instance's most recent check failed; undefined when it worked, or before any check. */
  private lastCheckFailedAt: number | undefined;
  /** The pause hint: null means not known. Undefined before anything was learned (or after a failed write). */
  private hint: { paused: boolean | null; at: number } | undefined;
  /** The one read of the pause in flight for `pauseHint()`, shared by every caller that arrives meanwhile. */
  private hintRead: Promise<void> | undefined;
  /** Counts pause changes tried here, so a read that started before one can't overwrite what it taught. */
  private writes = 0;

  constructor(
    private primary: SharedBrake,
    private limits: LiveLimits,
    private warn: (message: string) => void = (m) => console.warn(m),
    private now: () => number = Date.now,
  ) {}

  private failed(what: string, effect: string, err: unknown): void {
    this.warn(
      `live brake: ${what} failed, ${effect} (${err instanceof Error ? err.message : "unknown"})`,
    );
  }

  /** Record what a read that started at write count `writes` learned, unless a pause change here came after. */
  private learn(paused: boolean | null, writes = this.writes): void {
    if (writes === this.writes) this.hint = { paused, at: this.now() };
  }

  private hintIsFresh(): boolean {
    return this.hint !== undefined && this.now() - this.hint.at < PAUSE_HINT_MS;
  }

  async check(visitor: string, browser?: string): Promise<string | null> {
    // The only shortcut the hint gives is a refusal. Everything else goes to the database, which decides.
    if (this.hintIsFresh() && this.hint?.paused === true) return livePausedReason;
    const writes = this.writes;
    try {
      const reason = await this.primary.check(visitor, browser);
      this.lastCheckFailedAt = undefined; // the database answered, allowed or over a limit
      this.learn(reason === livePausedReason, writes);
      return reason;
    } catch (err) {
      if (err instanceof PausedTakeBackFailed) {
        this.lastCheckFailedAt = undefined; // the check itself was answered: paused
        this.learn(true, writes);
        this.failed(
          "taking back a paused run's counts",
          "the run is refused as paused and stays counted",
          err,
        );
        return livePausedReason;
      }
      this.lastCheckFailedAt = this.now();
      this.learn(null, writes); // not known any more, so the form stops promising a live run
      this.failed("check", "refusing the live run", err);
      return counterUnreachable;
    }
  }

  /**
   * Nothing can be reset while the database is down; the counts there stay as they are. Resolves to false then,
   * instead of throwing, so the admin action can say so without failing the whole request.
   */
  async reset(): Promise<boolean> {
    try {
      return await this.primary.reset();
    } catch (err) {
      this.failed("reset", "nothing was reset", err);
      return false;
    }
  }

  /**
   * A pause or resume that the database did not store resolves to false, with a note in the server log, so the
   * admin action can say it did not take effect. Nothing is kept on this instance instead: a pause only this
   * instance knew about would look done while other instances kept running live runs.
   */
  async setPaused(paused: boolean): Promise<boolean> {
    this.writes += 1;
    try {
      const stored = await this.primary.setPaused(paused);
      this.writes += 1;
      if (stored) this.hint = { paused, at: this.now() };
      else this.hint = undefined;
      return stored;
    } catch (err) {
      // The write may have been applied with only its answer lost, so the state is not known until it is read.
      this.writes += 1;
      this.hint = undefined;
      this.failed(paused ? "pause" : "resume", "the pause switch may not have been changed", err);
      return false;
    }
  }

  /** See the class comment. Reads the pause (one GET) only when the hint is missing or a minute old. */
  async pauseHint(): Promise<boolean | null> {
    if (!this.hintIsFresh()) {
      this.hintRead ??= this.readHint().finally(() => (this.hintRead = undefined));
      await this.hintRead;
    }
    // Only a fresh hint counts. If the read's result was dropped (a pause change here overtook it) and nothing
    // newer was learned, the answer is "not known", never an old "not paused".
    return this.hintIsFresh() ? (this.hint?.paused ?? null) : null;
  }

  private async readHint(): Promise<void> {
    const writes = this.writes;
    try {
      this.learn(await this.primary.readPaused(), writes);
    } catch (err) {
      this.learn(null, writes); // remembered too, so a database that is down is asked once a minute, not per page
      this.failed("read of the pause switch", "telling the form live runs are off", err);
    }
  }

  /**
   * Separate facts, so the admin page still builds and says what is true: `countsUnreadable` when the counts
   * could not be read (the limits, with placeholder counts), `pauseUnreadable` when the pause could not be read
   * (`paused` is null then), and `lastCheckFailedAt` when this instance's last check failed. Any can be set
   * without the others: the pause and the counts are read in separate requests, so a failed scan of the visitor
   * keys does not make the pause look unreadable.
   */
  async snapshot(): Promise<LiveBrakeState> {
    const writes = this.writes;
    const [pause, counts] = await Promise.allSettled([
      this.primary.readPaused(),
      this.primary.readCounts(),
    ]);
    if (counts.status === "rejected") this.failed("read", "showing no counts", counts.reason);
    if (pause.status === "rejected")
      this.failed("read of the pause switch", "showing it as not known", pause.reason);
    const paused = pause.status === "fulfilled" ? pause.value : null;
    this.learn(paused, writes);
    return {
      perHour: this.limits.perHour,
      perNetworkHour: networkLimit(this.limits),
      perDay: this.limits.perDay,
      ...(counts.status === "fulfilled"
        ? counts.value
        : { usedToday: 0, visitorsTracked: 0, countsUnreadable: true }),
      dayResetsAt: nextUtcMidnight(this.now()),
      paused,
      ...(paused === null && { pauseUnreadable: true }),
      ...(this.lastCheckFailedAt !== undefined && { lastCheckFailedAt: this.lastCheckFailedAt }),
    };
  }
}

/**
 * Redis (refusing live runs while it cannot be reached) when the Upstash REST variables are set, memory otherwise.
 * `memory` is where the pause switch is kept when there is no database; with one it is not used.
 */
export function createLiveBrake(
  limits: LiveLimits,
  env: Record<string, string | undefined> = process.env,
  memory?: PauseMemory,
): LiveBrake {
  const config = upstashConfig(env);
  return config
    ? new FailClosedLiveBrake(new RedisLiveBrake(limits, config), limits)
    : new MemoryLiveBrake(new LiveLimiter(limits), memory);
}
