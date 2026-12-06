import { createHash } from "node:crypto";
import {
  MAX_LIMITER_KEYS,
  PRUNE_INTERVAL_MS,
  SlidingWindowLimiter,
  type HitAnswer,
  type LimiterOptions,
} from "./rateLimit";
import { upstashConfig, upstashPipeline, upstashTransaction, type UpstashConfig } from "./upstash";

// How often one address may try to sign in to the admin dashboard: five tries per 15 minutes. Memory alone is per
// server instance and forgets on a cold start, so with an Upstash Redis database connected the count is shared by
// every instance and survives restarts. A successful sign-in clears its address's count, so only failed tries add
// up to a lockout. A locked-out address is refused before its token is looked at, so it cannot clear anything.

export const LOGIN_TRIES = 5;
export const LOGIN_WINDOW_SECONDS = 15 * 60;

export interface LoginBrake {
  /** Counts one sign-in try for this address. Returns false when the address is over its limit. */
  hit(address: string): Promise<boolean>;
  /** Forgets this address's tries. Called after a successful sign-in. */
  clear(address: string): Promise<void>;
}

/** An instance's own count, which can also say why it refused a try (see `FallbackLoginBrake`). */
export interface LocalLoginCount extends LoginBrake {
  /** `hit`, with the reason for a refusal: "over" (this address has used its tries) or "full" (no room to count it). */
  tryHit(address: string): HitAnswer;
}

/**
 * This instance's own count. It holds at most `MAX_LIMITER_KEYS` addresses; while it is full, an address it does not
 * know is refused (see SlidingWindowLimiter: a full limiter fails closed, and no lockout is dropped to make room).
 * A flood of 10,000 different addresses inside 15 minutes fills it, and it does so whether or not the database is
 * answering: once the flood has used up the budget of database questions, its tries are counted here. Used alone
 * (no database), or while the database is failing, a full count keeps new addresses out until some leave, the
 * owner's included. That is the safe side for a sign-in: the other choice would let the same flood erase every
 * lockout. While the database answers, `FallbackLoginBrake` sends such a try to it out of a small reserve instead.
 */
export class MemoryLoginBrake implements LocalLoginCount {
  private limiter: SlidingWindowLimiter;

  constructor(
    now: () => number = Date.now,
    options: Pick<LimiterOptions, "maxKeys" | "pruneEveryMs"> = {},
  ) {
    this.limiter = new SlidingWindowLimiter(LOGIN_TRIES, LOGIN_WINDOW_SECONDS * 1000, now, options);
  }

  async hit(address: string): Promise<boolean> {
    return this.limiter.hit(address);
  }

  tryHit(address: string): HitAnswer {
    return this.limiter.tryHit(address);
  }

  async clear(address: string): Promise<void> {
    this.limiter.clear(address);
  }
}

const PREFIX = "foundry:login:";

/**
 * Counts in Redis: a fixed window that starts at an address's first try and ends 15 minutes later. Tries made while
 * locked out do not make the wait longer. The address is hashed before it is stored.
 */
export class RedisLoginBrake implements LoginBrake {
  constructor(private config: UpstashConfig) {}

  private key(address: string): string {
    return `${PREFIX}${createHash("sha256").update(address).digest("hex").slice(0, 16)}`;
  }

  async hit(address: string): Promise<boolean> {
    const key = this.key(address);
    // The count and its expiry go in one transaction, so a counter never exists without its expiry.
    const [tries] = await upstashTransaction(this.config, [
      ["INCR", key],
      ["EXPIRE", key, LOGIN_WINDOW_SECONDS, "NX"],
    ]);
    // A reply that is not a whole-number count is no answer (the same check as the live brake). Throwing here hands
    // the decision to the memory counter (see FallbackLoginBrake), instead of reading an odd reply as "under the limit".
    if (!Number.isInteger(tries) || (tries as number) < 1)
      throw new Error("Database error: unexpected count");
    return (tries as number) <= LOGIN_TRIES;
  }

  async clear(address: string): Promise<void> {
    await upstashPipeline(this.config, [["DEL", this.key(address)]]);
  }
}

/**
 * Keeps sign-in braked when the database is down: it answers from this instance's own counter (with a note in the
 * server log) instead of refusing everyone. Refusing would lock the owner out of the dashboard for the whole outage,
 * and the memory counter still slows guessing down. Every try the database allows is counted in memory as well, so
 * an address that has used its tries on this instance stays locked out when the database stops answering.
 *
 * While the database answers, it alone decides: a try it refuses is not added to the memory count, so this instance
 * never keeps an address out for longer than the database does (beyond the short note below).
 *
 * Four things keep the sign-in route from spending the database's request quota (which the live-run brake also
 * depends on):
 * - A refusal is remembered here for REFUSAL_MEMORY_MS and repeated without asking the database again, so hammering
 *   from a locked-out address costs at most one database request a minute for that address on each instance. The
 *   price: after a lockout ends, or after a sign-in on another instance clears it, this instance can go on refusing
 *   that address for up to that minute.
 * - One question at a time for each address: a try that arrives while another from the same address is still being
 *   checked is refused at once and not counted. Sharing the first one's answer instead would hand out several
 *   guesses for one count.
 * - After the database fails a check, it is not asked again for DATABASE_REST_MS: this instance answers from its own
 *   counter meanwhile. So a database that hangs costs one slow request for each address that arrives before the
 *   first failure is known (up to 8 seconds), then one every DATABASE_REST_MS, not one for every try, and a
 *   correct sign-in is not held up by a second wait to clear the count.
 * - A budget for tries from many different addresses, which the three above do not damp (each new address is one
 *   request): this instance asks the database about sign-in tries at most DATABASE_QUESTIONS_PER_MINUTE times in
 *   one minute (DATABASE_BUDGET_WINDOW_MS, counted from the first question). Past that it answers from its own
 *   counter until the minute is over, exactly as it does during the rest after a failed check, with one note in
 *   the server log for that minute. Clearing a count after a correct sign-in is not part of the budget: only
 *   someone who holds the token can cause it.
 *   The price is the same as for the rest: tries answered from memory are not counted in the database, so while
 *   the budget is used up the five tries are per instance, and an address can get tries here that the database
 *   never saw (at worst its five from memory and later five more from the database inside one 15 minutes). Whoever
 *   can send from more than 30 addresses a minute can bring that about on purpose. The 24-character minimum for
 *   the token is what makes guessing hopeless either way; the brake only slows it.
 *
 * - A reserve for an address this instance's counter has no room for. The same flood that uses the budget up also
 *   fills the counter (its tries are counted there), and a full counter refuses every address it does not know.
 *   Left at that, the flood would lock the owner out with the right token while the database is healthy. So a try
 *   the counter refuses only for lack of room (not one from an address over its own five) is asked of the database
 *   after all, out of RESERVED_QUESTIONS_PER_MINUTE questions a minute that the ordinary budget cannot use: the
 *   database counts it, so the five tries hold for it. No refusal is noted for it unless the database itself
 *   refuses. When the reserve is used up too, or the database is resting or fails, the try is refused. A flood
 *   can use the reserve up as well (it takes addresses the counter does not hold), so this makes a lockout of the
 *   owner much less likely, not impossible; a try in the next minute gets a fresh reserve.
 *   At most the budget plus the reserve, 40 questions a minute of two commands each, reach the database.
 *
 * A try the database allows is also counted in this instance's counter, to keep it in step for an outage. That
 * write never makes room for itself: with the counter full it is simply not made (the database is the authority
 * while it answers), so it cannot push out a lockout, and it is not what shuts new addresses out.
 *
 * Memory stays bounded as well. The refusal notes are capped at MAX_REFUSAL_NOTES and looked through for expired
 * ones at most once per PRUNE_INTERVAL_MS, not on every refusal. When there is no room, a refusal is simply not
 * noted: a note only saves a database request and never decides anything, so the address is still refused by the
 * database or by the memory counter the next time, and the budget above bounds what those extra questions cost.
 * The set of addresses being asked about holds only questions that are in flight, and the budget bounds how many of
 * those can be started.
 */
export const REFUSAL_MEMORY_MS = 60_000;
export const DATABASE_REST_MS = 30_000;
/** How many times a minute one server instance asks the database about sign-in tries. */
export const DATABASE_QUESTIONS_PER_MINUTE = 30;
export const DATABASE_BUDGET_WINDOW_MS = 60_000;
/** Database questions a minute kept back for addresses this instance's counter has no room for. Not part of the budget above. */
export const RESERVED_QUESTIONS_PER_MINUTE = 10;
/** The most refusal notes one instance keeps. */
export const MAX_REFUSAL_NOTES = MAX_LIMITER_KEYS;

export type FallbackLoginBrakeOptions = {
  /** Default `MAX_REFUSAL_NOTES`. */
  maxNotes?: number;
  /** Default `DATABASE_QUESTIONS_PER_MINUTE`. */
  questionsPerMinute?: number;
  /** Default `RESERVED_QUESTIONS_PER_MINUTE`. */
  reservedPerMinute?: number;
};

export class FallbackLoginBrake implements LoginBrake {
  private refusedUntil = new Map<string, number>();
  private asking = new Set<string>();
  private restUntil = 0;
  private maxNotes: number;
  private questionsPerMinute: number;
  private reservedPerMinute: number;
  /** The minute the reserve is counted in, from its first question. */
  private reserve = { startedAt: Number.NEGATIVE_INFINITY, asked: 0 };
  private notesPrunedAt: number;
  private noteScans = 0;
  /** The minute the budget is counted in: when it started, how many questions it has had, and whether that was logged. */
  private budget = { startedAt: Number.NEGATIVE_INFINITY, asked: 0, warned: false };

  constructor(
    private primary: LoginBrake,
    private memory: LocalLoginCount,
    private warn: (message: string) => void = (m) => console.warn(m),
    private now: () => number = Date.now,
    options: FallbackLoginBrakeOptions = {},
  ) {
    this.maxNotes = options.maxNotes ?? MAX_REFUSAL_NOTES;
    this.questionsPerMinute = options.questionsPerMinute ?? DATABASE_QUESTIONS_PER_MINUTE;
    this.reservedPerMinute = options.reservedPerMinute ?? RESERVED_QUESTIONS_PER_MINUTE;
    this.notesPrunedAt = now();
  }

  /** How many refusal notes are held. Never more than the cap. */
  get notes(): number {
    return this.refusedUntil.size;
  }

  /** How many notes the clean-ups have looked at in all. For tests: it shows a refusal does not look at every note. */
  get notesScanned(): number {
    return this.noteScans;
  }

  private refuse(address: string): false {
    const now = this.now();
    // Drop notes that have run out, at most once per interval, so a refusal does not look at every note.
    if (now - this.notesPrunedAt >= PRUNE_INTERVAL_MS) {
      this.notesPrunedAt = now;
      for (const [key, until] of this.refusedUntil) {
        this.noteScans += 1;
        if (until <= now) this.refusedUntil.delete(key);
      }
    }
    // No room: the refusal stands, it is just not noted (see the comment above the class).
    if (this.refusedUntil.has(address) || this.refusedUntil.size < this.maxNotes)
      this.refusedUntil.set(address, now + REFUSAL_MEMORY_MS);
    return false;
  }

  /** Takes one question out of this minute's budget. False when the budget is used up: answer from memory. */
  private mayAsk(): boolean {
    const now = this.now();
    if (now - this.budget.startedAt >= DATABASE_BUDGET_WINDOW_MS)
      this.budget = { startedAt: now, asked: 0, warned: false };
    if (this.budget.asked < this.questionsPerMinute) {
      this.budget.asked += 1;
      return true;
    }
    if (!this.budget.warned) {
      this.budget.warned = true;
      this.warn(
        `login brake: ${this.questionsPerMinute} database questions used this minute, using this instance's counters until it is over`,
      );
    }
    return false;
  }

  /** Takes one question out of this minute's reserve. False when it is used up. */
  private mayAskReserved(): boolean {
    const now = this.now();
    if (now - this.reserve.startedAt >= DATABASE_BUDGET_WINDOW_MS)
      this.reserve = { startedAt: now, asked: 0 };
    if (this.reserve.asked >= this.reservedPerMinute) return false;
    this.reserve.asked += 1;
    return true;
  }

  private resting(): boolean {
    return this.restUntil > this.now();
  }

  private async fromMemory(address: string): Promise<boolean> {
    return (await this.memory.hit(address)) || this.refuse(address);
  }

  async hit(address: string): Promise<boolean> {
    if ((this.refusedUntil.get(address) ?? 0) > this.now()) return false; // refused a moment ago: no database call
    if (this.resting()) return this.fromMemory(address); // the database just failed: not asked again yet
    if (this.asking.has(address)) return false; // one question at a time for each address
    if (!this.mayAsk()) {
      // This minute's questions are used up: this instance's counter answers.
      const answer = this.memory.tryHit(address);
      if (answer === "ok") return true;
      if (answer === "over") return this.refuse(address);
      // The counter has no room for this address. That says nothing about the address, so the database is asked
      // out of the reserve; with the reserve used up the try is refused, and not noted.
      if (!this.mayAskReserved()) return false;
    }
    this.asking.add(address);
    let allowed: boolean;
    try {
      allowed = await this.primary.hit(address);
    } catch (err) {
      this.restUntil = this.now() + DATABASE_REST_MS;
      this.warn(
        `login brake: check failed, using this instance's counters for a while (${err instanceof Error ? err.message : "unknown"})`,
      );
      return this.fromMemory(address);
    } finally {
      this.asking.delete(address);
    }
    if (!allowed) return this.refuse(address);
    // Kept in step for an outage; the database's answer stands either way. A full counter does not take it.
    this.memory.tryHit(address);
    return true;
  }

  /**
   * Clears both counts. A database error must not fail the sign-in that asked for this: it is noted in the server
   * log, and the count left in the database ends by itself when its 15 minutes are over. While the database is
   * being rested after a failed check it is not asked at all, so the sign-in does not wait on it.
   */
  async clear(address: string): Promise<void> {
    this.refusedUntil.delete(address);
    await this.memory.clear(address);
    if (this.resting()) return;
    try {
      await this.primary.clear(address);
    } catch (err) {
      this.warn(
        `login brake: clear failed, the count in the database stays until it expires (${err instanceof Error ? err.message : "unknown"})`,
      );
    }
  }
}

/** Redis (with the memory fallback) when the Upstash REST variables are set, memory otherwise. */
export function createLoginBrake(
  env: Record<string, string | undefined> = process.env,
): LoginBrake {
  const config = upstashConfig(env);
  return config
    ? new FallbackLoginBrake(new RedisLoginBrake(config), new MemoryLoginBrake())
    : new MemoryLoginBrake();
}
