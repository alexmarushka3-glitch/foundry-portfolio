import { createHash } from "node:crypto";
import { SlidingWindowLimiter } from "./rateLimit";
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

export class MemoryLoginBrake implements LoginBrake {
  private limiter: SlidingWindowLimiter;

  constructor(now: () => number = Date.now) {
    this.limiter = new SlidingWindowLimiter(LOGIN_TRIES, LOGIN_WINDOW_SECONDS * 1000, now);
  }

  async hit(address: string): Promise<boolean> {
    return this.limiter.hit(address);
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
 * Three things keep the sign-in route from spending the database's request quota (which the live-run brake also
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
 * What this does not limit is tries from many different addresses: each new address still costs one request.
 */
export const REFUSAL_MEMORY_MS = 60_000;
export const DATABASE_REST_MS = 30_000;

export class FallbackLoginBrake implements LoginBrake {
  private refusedUntil = new Map<string, number>();
  private asking = new Set<string>();
  private restUntil = 0;

  constructor(
    private primary: LoginBrake,
    private memory: LoginBrake,
    private warn: (message: string) => void = (m) => console.warn(m),
    private now: () => number = Date.now,
  ) {}

  private refuse(address: string): false {
    const now = this.now();
    // Drop notes that have run out, so the map only ever holds the last minute's refusals.
    for (const [key, until] of this.refusedUntil) if (until <= now) this.refusedUntil.delete(key);
    this.refusedUntil.set(address, now + REFUSAL_MEMORY_MS);
    return false;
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
    await this.memory.hit(address); // kept in step for an outage; the database's answer stands either way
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
