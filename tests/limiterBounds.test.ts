import { describe, expect, it, vi } from "vitest";
import {
  FallbackLoginBrake,
  MAX_REFUSAL_NOTES,
  MemoryLoginBrake,
  REFUSAL_MEMORY_MS,
} from "@/lib/server/loginBrake";
import {
  OPENS_OVERFLOW_PER_WINDOW,
  OPENS_PER_WINDOW,
  OpenBrake,
} from "@/lib/server/openBrake";
import {
  LiveLimiter,
  MAX_LIMITER_KEYS,
  PRUNE_INTERVAL_MS,
  SlidingWindowLimiter,
  limiterFull,
} from "@/lib/server/rateLimit";
import { MemoryShareBrake } from "@/lib/server/shareBrake";

// Security pass, December 2026: the in-memory limiters must stay bounded, in memory and in work per request, when a
// flood of different addresses arrives. A full limiter refuses addresses it does not know yet (it fails closed) and
// never forgets a lockout it already holds. The hosted-link limiter instead puts those addresses in one shared bucket.

const clock = (start = 1_000_000) => {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
};

describe("the limits on the limiters", () => {
  it("are 10,000 keys and one global clean-up every 10 seconds", () => {
    expect(MAX_LIMITER_KEYS).toBe(10_000);
    expect(PRUNE_INTERVAL_MS).toBe(10_000);
    expect(MAX_REFUSAL_NOTES).toBe(10_000);
  });

  it("the default cap holds without being asked for", () => {
    const l = new SlidingWindowLimiter(1, 3_600_000, clock().now);
    for (let i = 0; i < MAX_LIMITER_KEYS + 500; i++) l.hit(`k${i}`);
    expect(l.keys).toBe(MAX_LIMITER_KEYS);
    expect(l.hit("one-more")).toBe(false);
  });
});

describe("SlidingWindowLimiter under a flood of different keys", () => {
  it("never holds more keys than its cap", () => {
    const c = clock();
    const l = new SlidingWindowLimiter(3, 60_000, c.now, { maxKeys: 100 });
    for (let i = 0; i < 5000; i++) {
      l.hit(`flood-${i}`);
      expect(l.keys).toBeLessThanOrEqual(100);
      if (i % 500 === 0) c.advance(1000);
    }
    expect(l.keys).toBe(100);
  });

  it("when full it refuses a key it does not know, and still serves the keys it knows", () => {
    const l = new SlidingWindowLimiter(2, 60_000, clock().now, { maxKeys: 3 });
    expect([l.hit("a"), l.hit("b"), l.hit("c")]).toEqual([true, true, true]);
    expect(l.hasRoom("d")).toBe(false);
    expect(l.hit("d")).toBe(false);
    expect(l.used("d")).toBe(0);
    expect(l.keys).toBe(3);
    expect(l.hasRoom("a")).toBe(true);
    expect(l.hit("a")).toBe(true); // a known key still has its second hit
    expect(l.hit("a")).toBe(false); // and is still limited
  });

  it("keeps a locked-out key locked out during the flood: nothing is evicted to make room", () => {
    const c = clock();
    const l = new SlidingWindowLimiter(2, 60_000, c.now, { maxKeys: 50 });
    expect([l.hit("bad"), l.hit("bad"), l.hit("bad")]).toEqual([true, true, false]);
    for (let i = 0; i < 2000; i++) {
      l.hit(`flood-${i}`);
      if (i % 100 === 0) c.advance(10);
    }
    expect(l.used("bad")).toBe(2);
    expect(l.hit("bad")).toBe(false);
  });

  it("takes new keys again once old ones have left the window", () => {
    const c = clock();
    const l = new SlidingWindowLimiter(1, 60_000, c.now, { maxKeys: 3 });
    for (const key of ["a", "b", "c"]) l.hit(key);
    expect(l.hit("d")).toBe(false);
    c.advance(60_001);
    expect(l.hit("d")).toBe(true);
    expect(l.keys).toBe(1);
  });

  it("clearing a key makes room for another", () => {
    const l = new SlidingWindowLimiter(1, 60_000, clock().now, { maxKeys: 2 });
    l.hit("a");
    l.hit("b");
    expect(l.hit("c")).toBe(false);
    l.clear("a");
    expect(l.hit("c")).toBe(true);
  });

  it("with whenFull 'share', keys it has no room for share one bucket instead of being refused", () => {
    const c = clock();
    const l = new SlidingWindowLimiter(2, 60_000, c.now, { maxKeys: 3, whenFull: "share" });
    for (const key of ["a", "b", "c"]) expect(l.hit(key)).toBe(true);
    expect(l.hit("x")).toBe(true);
    expect(l.hit("y")).toBe(true);
    expect(l.hit("z")).toBe(false); // the shared bucket has the same limit as one key
    expect(l.used("z")).toBe(2);
    expect(l.retryAfterMs("z")).toBe(60_000);
    expect(l.keys).toBe(3); // the shared bucket is not a key in the map
    expect(l.hit("a")).toBe(true); // known keys keep their own count
    expect(l.hit("a")).toBe(false);
    c.advance(60_001);
    expect(l.hit("z")).toBe(true); // and the window frees the shared bucket like any other
  });
});

describe("SlidingWindowLimiter: why a hit was refused, and stale keys", () => {
  it("tryHit says whether a key is over its own limit or there is no room for it", () => {
    const l = new SlidingWindowLimiter(1, 60_000, clock().now, { maxKeys: 1 });
    expect(l.tryHit("a")).toBe("ok");
    expect(l.tryHit("a")).toBe("over");
    expect(l.tryHit("b")).toBe("full");
    expect(l.used("b")).toBe(0);
  });

  it("the shared bucket can be given its own, larger limit", () => {
    const l = new SlidingWindowLimiter(1, 60_000, clock().now, {
      maxKeys: 1,
      whenFull: "share",
      sharedLimit: 3,
    });
    l.hit("a");
    expect([l.hit("x"), l.hit("y"), l.hit("z"), l.hit("w")]).toEqual([true, true, true, false]);
    expect(l.retryAfterMs("w")).toBe(60_000);
    expect(l.hit("a")).toBe(false); // a held key keeps its own limit
  });

  it("a map full of expired keys can still refuse a new key until the next clean-up is due", () => {
    const c = clock();
    const l = new SlidingWindowLimiter(1, 60_000, c.now, { maxKeys: 2, pruneEveryMs: 10_000 });
    l.hit("a");
    l.hit("b");
    c.advance(59_999);
    expect(l.hit("c")).toBe(false); // this call ran the clean-up, one millisecond too early to drop anything
    c.advance(2);
    expect(l.used("a")).toBe(0); // both keys are stale now
    expect(l.hit("c")).toBe(false); // but still held: the clean-up is not due again yet
    c.advance(9_997);
    expect(l.hit("c")).toBe(false);
    c.advance(1); // ten seconds after the last clean-up
    expect(l.hit("c")).toBe(true);
  });
});

describe("SlidingWindowLimiter: work per call", () => {
  it("does not look at every key on every call: the global clean-up runs once per interval", () => {
    const c = clock();
    const l = new SlidingWindowLimiter(5, 3_600_000, c.now, { pruneEveryMs: 10_000 });
    for (let i = 0; i < 1000; i++) l.hit(`k${i}`);
    expect(l.scanned).toBe(0); // 1000 calls inside one interval: no key but the caller's own was looked at
    c.advance(9_999);
    for (let i = 0; i < 1000; i++) l.hit(`k${i}`);
    l.used("k1");
    l.hasRoom("new");
    l.retryAfterMs("k1");
    expect(l.scanned).toBe(0);
    c.advance(1);
    l.hit("k0");
    expect(l.scanned).toBe(1000); // one pass over the keys
    for (let i = 0; i < 1000; i++) l.hit(`again-${i}`);
    expect(l.scanned).toBe(1000); // and no more until the next interval
  });

  it("a full limiter does not scan on every refused call either", () => {
    const c = clock();
    const l = new SlidingWindowLimiter(1, 3_600_000, c.now, { maxKeys: 100, pruneEveryMs: 10_000 });
    for (let i = 0; i < 100; i++) l.hit(`k${i}`);
    for (let i = 0; i < 5000; i++) expect(l.hit(`flood-${i}`)).toBe(false);
    expect(l.scanned).toBe(0);
  });

  it("one key's own old hits are dropped when it is hit, without waiting for the global clean-up", () => {
    const c = clock();
    const l = new SlidingWindowLimiter(2, 1000, c.now, { pruneEveryMs: 1_000_000_000 });
    expect([l.hit("a"), l.hit("a"), l.hit("a")]).toEqual([true, true, false]);
    l.hit("b");
    c.advance(1001);
    expect(l.hit("a")).toBe(true);
    expect(l.hit("a")).toBe(true);
    expect(l.hit("a")).toBe(false);
    expect(l.used("a")).toBe(2);
    expect(l.scanned).toBe(0); // the global clean-up never ran
    expect(l.keys).toBe(2); // "b" is stale but still held until the clean-up; that is the bounded cost
  });

  it("never keeps more timestamps for a key than its limit", () => {
    const c = clock();
    const l = new SlidingWindowLimiter(3, 1000, c.now, { pruneEveryMs: 1_000_000_000 });
    for (let i = 0; i < 500; i++) {
      l.hit("a");
      c.advance(100);
      expect(l.used("a")).toBeLessThanOrEqual(3);
      expect(l.stored("a")).toBeLessThanOrEqual(3);
    }
  });

  it("says how long until a refused key may try again", () => {
    const c = clock();
    const l = new SlidingWindowLimiter(2, 1000, c.now);
    expect(l.retryAfterMs("a")).toBe(0);
    l.hit("a");
    c.advance(300);
    l.hit("a");
    expect(l.retryAfterMs("a")).toBe(700);
    c.advance(700);
    expect(l.retryAfterMs("a")).toBe(0);
  });
});

describe("LiveLimiter under a flood of different addresses", () => {
  const limits = { perHour: 1, perNetworkHour: 2, perDay: 1_000_000 };

  it("never tracks more than its cap, and refuses a new visitor while full without counting the run", () => {
    const l = new LiveLimiter(limits, clock().now, { maxKeys: 20 });
    for (let i = 0; i < 20; i++) expect(l.check(`198.51.100.${i}`, `browser-${i}`)).toBeNull();
    expect(l.snapshot().usedToday).toBe(20);
    for (let i = 0; i < 500; i++)
      expect(l.check(`203.0.113.${i % 250}`, `flood-${i}`)).toBe(limiterFull);
    expect(l.snapshot().usedToday).toBe(20); // a refused run is not counted against the day
    expect(l.snapshot().visitorsTracked).toBe(20);
  });

  it("the refusal says the run is a simulation", () => {
    expect(limiterFull).toMatch(/simulation/);
  });

  it("a visitor who is over the limit stays over it during the flood", () => {
    const l = new LiveLimiter(limits, clock().now, { maxKeys: 20 });
    expect(l.check("198.51.100.1", "mine")).toBeNull();
    expect(l.check("198.51.100.1", "mine")).toMatch(/1 live runs this hour/);
    for (let i = 0; i < 500; i++) l.check(`203.0.113.${i % 250}`, `flood-${i}`);
    expect(l.check("198.51.100.1", "mine")).toMatch(/1 live runs this hour/);
  });

  it("a new browser on a network that is already full is refused while the browser map is full", () => {
    const l = new LiveLimiter(limits, clock().now, { maxKeys: 3 });
    for (let i = 0; i < 3; i++) l.check(`198.51.100.${i}`, `browser-${i}`);
    expect(l.check("198.51.100.0", "another-browser")).toBe(limiterFull);
    expect(l.snapshot().usedToday).toBe(3);
  });
});

describe("the sign-in brake under a flood of different addresses", () => {
  it("in memory: a full brake refuses new addresses and keeps its lockouts", async () => {
    const c = clock();
    const brake = new MemoryLoginBrake(c.now, { maxKeys: 10 });
    for (let i = 0; i < 5; i++) expect(await brake.hit("192.0.2.1")).toBe(true);
    expect(await brake.hit("192.0.2.1")).toBe(false);
    for (let i = 0; i < 9; i++) expect(await brake.hit(`198.51.100.${i}`)).toBe(true);
    for (let i = 0; i < 300; i++) expect(await brake.hit(`203.0.113.${i % 250}`)).toBe(false);
    expect(await brake.hit("192.0.2.1")).toBe(false);
    expect(await brake.hit("198.51.100.0")).toBe(true); // an address it already knows still has its tries
  });

  it("the refusal notes never number more than their cap, and a refusal is still a refusal without a note", async () => {
    const c = clock();
    const asked = vi.fn(async () => false); // the database refuses everyone
    const brake = new FallbackLoginBrake(
      { hit: asked, clear: async () => {} },
      new MemoryLoginBrake(c.now),
      () => {},
      c.now,
      { maxNotes: 50, questionsPerMinute: 1_000_000 },
    );
    for (let i = 0; i < 1000; i++) {
      expect(await brake.hit(`203.0.113.${i}`)).toBe(false);
      expect(brake.notes).toBeLessThanOrEqual(50);
    }
    expect(brake.notes).toBe(50);
    // An address with a note is answered from it; one without a note is asked about again, and refused again.
    asked.mockClear();
    expect(await brake.hit("203.0.113.0")).toBe(false);
    expect(asked).not.toHaveBeenCalled();
    expect(await brake.hit("203.0.113.999")).toBe(false);
    expect(asked).toHaveBeenCalledTimes(1);
    // Notes that have run out make room again.
    c.advance(REFUSAL_MEMORY_MS + PRUNE_INTERVAL_MS + 1);
    expect(await brake.hit("203.0.113.999")).toBe(false);
    expect(brake.notes).toBe(1);
  });

  it("the refusal notes are not all looked at on every refusal", async () => {
    const c = clock();
    const brake = new FallbackLoginBrake(
      { hit: async () => false, clear: async () => {} },
      new MemoryLoginBrake(c.now),
      () => {},
      c.now,
      { questionsPerMinute: 1_000_000 },
    );
    for (let i = 0; i < 500; i++) await brake.hit(`203.0.113.${i}`);
    expect(brake.notesScanned).toBe(0);
    c.advance(PRUNE_INTERVAL_MS);
    await brake.hit("198.51.100.1");
    expect(brake.notesScanned).toBe(500);
  });
});

describe("the link-making brake in memory", () => {
  it("a full brake refuses a new address instead of letting it through uncounted", async () => {
    const brake = new MemoryShareBrake({ perHour: 2, perDay: 1000 }, clock().now, { maxKeys: 5 });
    for (let i = 0; i < 5; i++) expect(await brake.check(`198.51.100.${i}`)).toBeNull();
    for (let i = 0; i < 50; i++)
      expect(await brake.check(`203.0.113.${i}`)).toMatch(/Save the web app/);
    expect(await brake.check("198.51.100.0")).toBeNull(); // a known address still has its second link
    expect(await brake.check("198.51.100.0")).toMatch(/2 links this hour/);
  });
});

describe("the hosted-link opens limiter under a flood of different addresses", () => {
  it("never tracks more than its cap, and does not take hosted links down for addresses it has no room for", () => {
    const brake = new OpenBrake(clock().now, { maxKeys: 10 });
    for (let i = 0; i < 10; i++) expect(brake.check(`198.51.100.${i}`)).toBeNull();
    // The map is full: the next addresses are served, out of one shared budget, ten times one address's.
    expect(OPENS_OVERFLOW_PER_WINDOW).toBe(600);
    for (let i = 0; i < OPENS_OVERFLOW_PER_WINDOW; i++)
      expect(brake.check(`203.0.113.${i}`)).toBeNull();
    expect(brake.check("203.0.113.200")).toBe(600); // refused: seconds until the shared budget frees up
    expect(brake.keys).toBe(10);
    // An address it already tracks keeps its own budget.
    for (let i = 0; i < OPENS_PER_WINDOW - 1; i++) expect(brake.check("198.51.100.0")).toBeNull();
    expect(brake.check("198.51.100.0")).toBeGreaterThan(0);
  });

  it("an address over its budget stays refused during the flood", () => {
    const brake = new OpenBrake(clock().now, { maxKeys: 10 });
    for (let i = 0; i < OPENS_PER_WINDOW; i++) brake.check("192.0.2.1");
    expect(brake.check("192.0.2.1")).toBeGreaterThan(0);
    for (let i = 0; i < 2000; i++) brake.check(`203.0.113.${i}`);
    expect(brake.check("192.0.2.1")).toBeGreaterThan(0);
  });
});
