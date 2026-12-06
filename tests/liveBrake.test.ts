import { describe, expect, it, vi } from "vitest";
import {
  FailClosedLiveBrake,
  MemoryLiveBrake,
  RedisLiveBrake,
  createLiveBrake,
} from "@/lib/server/liveBrake";
import { LiveLimiter, counterUnreachable } from "@/lib/server/rateLimit";
import { upstashTransaction } from "@/lib/server/upstash";

/** A tiny fake of the Upstash REST pipeline endpoint: counters plus SCAN, GET and DEL. */
function fakeUpstash() {
  const data = new Map<string, number>();
  const calls: unknown[][][] = [];
  const fetchFn = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const cmds = JSON.parse(String(init?.body)) as unknown[][];
    calls.push(cmds);
    const out = cmds.map(([cmd, ...args]) => {
      switch (cmd) {
        case "INCR": {
          const n = (data.get(String(args[0])) ?? 0) + 1;
          data.set(String(args[0]), n);
          return { result: n };
        }
        case "DECR": {
          const n = (data.get(String(args[0])) ?? 0) - 1;
          data.set(String(args[0]), n);
          return { result: n };
        }
        case "EXPIRE":
          return { result: 1 };
        case "GET":
          return { result: data.has(String(args[0])) ? String(data.get(String(args[0]))) : null };
        case "SCAN": {
          const re = new RegExp(`^${String(args[2]).replace(/\*/g, ".*")}$`);
          return { result: ["0", [...data.keys()].filter((k) => re.test(k))] };
        }
        case "DEL": {
          for (const k of args) data.delete(String(k));
          return { result: args.length };
        }
        default:
          return { error: `unknown ${String(cmd)}` };
      }
    });
    return new Response(JSON.stringify(out), { status: 200 });
  });
  return {
    data,
    calls,
    config: { url: "https://redis.test", token: "t", fetchFn: fetchFn as unknown as typeof fetch },
  };
}

describe("RedisLiveBrake", () => {
  const T = Date.UTC(2026, 9, 27, 12);

  it("sends the count and expiry together, and the refund, as transactions", async () => {
    const fake = fakeUpstash();
    const brake = new RedisLiveBrake({ perHour: 1, perDay: 100 }, fake.config, () => T);
    await brake.check("203.0.113.9", "b1");
    await brake.check("203.0.113.9", "b1"); // refused, so it also sends the refund
    const urls = (fake.config.fetchFn as unknown as ReturnType<typeof vi.fn>).mock.calls.map((c) =>
      String(c[0]),
    );
    expect(urls).toEqual(Array(3).fill("https://redis.test/multi-exec"));
    const names = (i: number) => fake.calls[i].map(([cmd]) => cmd);
    // The pause switch is read in the same transaction as the counts (see tests/pauseSwitch.test.ts).
    expect(names(0)).toEqual(["INCR", "INCR", "INCR", "EXPIRE", "EXPIRE", "EXPIRE", "GET"]);
    expect(names(2)).toEqual(["DECR", "DECR", "DECR"]);
  });

  it("reports a rejected transaction as a database error, not a crash", async () => {
    const fetchFn = vi.fn(
      async () => new Response(JSON.stringify({ error: "EXECABORT nope" }), { status: 200 }),
    );
    const config = {
      url: "https://redis.test",
      token: "t",
      fetchFn: fetchFn as unknown as typeof fetch,
    };
    await expect(upstashTransaction(config, [["INCR", "k"]])).rejects.toThrow(
      "Database error: EXECABORT nope",
    );
  });

  it("allows perHour runs per visitor, then refuses with the hourly message", async () => {
    const { config } = fakeUpstash();
    const brake = new RedisLiveBrake({ perHour: 2, perDay: 100 }, config, () => T);
    expect(await brake.check("v")).toBeNull();
    expect(await brake.check("v")).toBeNull();
    expect(await brake.check("v")).toMatch(/2 live runs this hour/);
    expect(await brake.check("other")).toBeNull();
  });

  it("gives each browser on one network its own runs, up to the network cap", async () => {
    const { config } = fakeUpstash();
    const brake = new RedisLiveBrake(
      { perHour: 1, perNetworkHour: 2, perDay: 100 },
      config,
      () => T,
    );
    expect(await brake.check("wifi", "b1")).toBeNull();
    expect(await brake.check("wifi", "b1")).toMatch(/1 live runs this hour/);
    expect(await brake.check("wifi", "b2")).toBeNull();
    expect(await brake.check("wifi", "b3")).toMatch(/network.*2 live runs/);
    expect(await brake.check("elsewhere", "b3")).toBeNull();
    expect((await brake.snapshot()).usedToday).toBe(3);
  });

  it("stops everyone at the daily total", async () => {
    const { config } = fakeUpstash();
    const brake = new RedisLiveBrake({ perHour: 99, perDay: 2 }, config, () => T);
    expect(await brake.check("a")).toBeNull();
    expect(await brake.check("b")).toBeNull();
    expect(await brake.check("c")).toMatch(/used up/);
  });

  it("does not count a refused run", async () => {
    const { config } = fakeUpstash();
    const brake = new RedisLiveBrake({ perHour: 1, perDay: 2 }, config, () => T);
    await brake.check("a");
    await brake.check("a"); // refused: hourly
    expect((await brake.snapshot()).usedToday).toBe(1);
    expect(await brake.check("b")).toBeNull();
  });

  it("starts a new count on the next UTC day", async () => {
    const { config } = fakeUpstash();
    let now = T;
    const brake = new RedisLiveBrake({ perHour: 99, perDay: 1 }, config, () => now);
    await brake.check("a");
    expect(await brake.check("b")).toMatch(/used up/);
    now += 86_400_000;
    expect(await brake.check("b")).toBeNull();
  });

  it("never stores the visitor address", async () => {
    const { config, data } = fakeUpstash();
    await new RedisLiveBrake({ perHour: 1, perDay: 5 }, config, () => T).check("203.0.113.9");
    expect([...data.keys()].join(" ")).not.toContain("203.0.113.9");
  });

  it("snapshots usage and the next reset, and resets everything", async () => {
    const { config, data } = fakeUpstash();
    const brake = new RedisLiveBrake({ perHour: 3, perDay: 8 }, config, () => T);
    await brake.check("a");
    await brake.check("b");
    expect(await brake.snapshot()).toMatchObject({
      perHour: 3,
      perDay: 8,
      usedToday: 2,
      visitorsTracked: 2,
      dayResetsAt: Date.UTC(2026, 9, 28),
    });
    await brake.reset();
    expect(data.size).toBe(0);
    expect((await brake.snapshot()).usedToday).toBe(0);
  });
});

describe("LiveLimiter (memory)", () => {
  it("gives each browser on one network its own runs, up to the network cap, and never counts a refused run", () => {
    const l = new LiveLimiter({ perHour: 1, perNetworkHour: 2, perDay: 100 });
    expect(l.check("wifi", "b1")).toBeNull();
    expect(l.check("wifi", "b1")).toMatch(/1 live runs this hour/);
    expect(l.check("wifi", "b2")).toBeNull();
    expect(l.check("wifi", "b3")).toMatch(/network.*2 live runs/);
    expect(l.check("elsewhere", "b3")).toBeNull();
    expect(l.snapshot()).toMatchObject({ usedToday: 3, perNetworkHour: 2 });
  });

  it("counts a browser without an id by its address, and never lets the network cap fall below perHour", () => {
    const l = new LiveLimiter({ perHour: 3, perNetworkHour: 1, perDay: 100 });
    expect(l.snapshot().perNetworkHour).toBe(3);
    for (let i = 0; i < 3; i++) expect(l.check("a")).toBeNull();
    expect(l.check("a")).toMatch(/3 live runs this hour/);
  });
});

describe("FailClosedLiveBrake", () => {
  const T = Date.UTC(2026, 9, 27, 12);
  const limits = { perHour: 1, perNetworkHour: 4, perDay: 5 };

  /** A Redis brake whose database can be switched off and on. */
  function flaky() {
    const fake = fakeUpstash();
    // `counting` is the count and its refund (/multi-exec); `reading` is the snapshot and reset (/pipeline).
    // `loseReply` applies the command in the database, then drops the answer on its way back.
    const state = { up: true, counting: true, reading: true, loseReply: false };
    const fetchFn = (async (...args: Parameters<typeof fetch>) => {
      if (!state.up) throw new Error("database unreachable");
      const count = String(args[0]).endsWith("/multi-exec");
      if (count ? !state.counting : !state.reading) throw new Error("database unreachable");
      const reply = await fake.config.fetchFn(...args);
      if (state.loseReply) throw new Error("reply lost");
      return reply;
    }) as typeof fetch;
    const warn = vi.fn();
    const clock = { now: T };
    const brake = new FailClosedLiveBrake(
      new RedisLiveBrake(limits, { ...fake.config, fetchFn }, () => clock.now),
      limits,
      warn,
      () => clock.now,
    );
    return { brake, warn, state, clock, data: fake.data };
  }

  it("refuses every run with the counter reason, and warns each time, while the database is down", async () => {
    const { brake, warn, state } = flaky();
    state.up = false;
    // The first run from a new visitor is refused too: nothing is counted on this instance instead.
    expect(await brake.check("v", "b1")).toBe(counterUnreachable);
    expect(await brake.check("other", "b2")).toBe(counterUnreachable);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0][0]).toMatch(/live brake: check failed.*database unreachable/);
  });

  it("tells the visitor the truth: the run is a simulation", () => {
    expect(counterUnreachable).toMatch(/can't be reached right now/);
    expect(counterUnreachable).toMatch(/so this one is a simulation\.$/);
  });

  it("allows runs again, from the database's own counts, once the database answers", async () => {
    const { brake, warn, state } = flaky();
    expect(await brake.check("v", "b1")).toBeNull();
    state.up = false;
    expect(await brake.check("v", "b1")).toBe(counterUnreachable);
    expect(await brake.check("w", "b2")).toBe(counterUnreachable);
    state.up = true;
    // Refusals during the outage were not counted, and the run from before it still is.
    expect(await brake.check("w", "b2")).toBeNull();
    expect(await brake.check("v", "b1")).toMatch(/1 live runs this hour/);
    expect(await brake.snapshot()).toMatchObject({ usedToday: 2, visitorsTracked: 2 });
    expect((await brake.snapshot()).countsUnreadable).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("still gives a snapshot when the database is down: the limits, no counts, marked unreadable", async () => {
    const { brake, warn, state } = flaky();
    await brake.check("v", "b1");
    state.up = false;
    expect(await brake.snapshot()).toEqual({
      perHour: 1,
      perNetworkHour: 4,
      perDay: 5,
      usedToday: 0,
      dayResetsAt: Date.UTC(2026, 9, 28),
      visitorsTracked: 0,
      countsUnreadable: true,
      // The pause switch is read with the counts, so it is unknown too; `paused` is a placeholder then.
      paused: false,
      pauseUnreadable: true,
    });
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/live brake: read failed/));
  });

  it("does not throw on reset when the database is down, warns, says nothing was reset, and leaves the counts alone", async () => {
    const { brake, warn, state, data } = flaky();
    await brake.check("v", "b1");
    state.up = false;
    await expect(brake.reset()).resolves.toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/live brake: reset failed/));
    state.up = true;
    expect((await brake.snapshot()).usedToday).toBe(1);
    await expect(brake.reset()).resolves.toBe(true);
    expect(data.size).toBe(0);
  });

  it("says this instance is refusing runs, with the real counts, when counting fails but reading works", async () => {
    const { brake, state, clock } = flaky();
    expect(await brake.check("v", "b1")).toBeNull();
    expect((await brake.snapshot()).lastCheckFailedAt).toBeUndefined();
    state.counting = false;
    clock.now = T + 60_000;
    expect(await brake.check("w", "b2")).toBe(counterUnreachable);
    const snap = await brake.snapshot();
    expect(snap).toMatchObject({ usedToday: 1, visitorsTracked: 1, lastCheckFailedAt: T + 60_000 });
    expect(snap.countsUnreadable).toBeUndefined();
  });

  it("says so too when the count reply is unusable (run refused, counts still readable)", async () => {
    const fake = fakeUpstash();
    const fetchFn = (async (...args: Parameters<typeof fetch>) =>
      String(args[0]).endsWith("/multi-exec")
        ? new Response("[]", { status: 200 })
        : fake.config.fetchFn(...args)) as typeof fetch;
    const brake = new FailClosedLiveBrake(
      new RedisLiveBrake(limits, { ...fake.config, fetchFn }, () => T),
      limits,
      () => {},
      () => T,
    );
    expect(await brake.check("v", "b1")).toBe(counterUnreachable);
    expect(await brake.snapshot()).toMatchObject({ usedToday: 0, lastCheckFailedAt: T });
  });

  it("keeps the time of the most recent failed check, and forgets it after the next check that works", async () => {
    const { brake, state, clock } = flaky();
    state.counting = false;
    await brake.check("v", "b1");
    clock.now = T + 5_000;
    await brake.check("v", "b1");
    expect((await brake.snapshot()).lastCheckFailedAt).toBe(T + 5_000);
    state.counting = true;
    expect(await brake.check("v", "b1")).toBeNull();
    expect((await brake.snapshot()).lastCheckFailedAt).toBeUndefined();
    // A check the database answered with "over the limit" is an answer too, not a failure.
    state.counting = false;
    await brake.check("v", "b1");
    state.counting = true;
    expect(await brake.check("v", "b1")).toMatch(/1 live runs this hour/);
    expect((await brake.snapshot()).lastCheckFailedAt).toBeUndefined();
  });

  it("does not claim runs are refused when only reading the counts fails", async () => {
    const { brake, state } = flaky();
    state.reading = false;
    expect(await brake.check("v", "b1")).toBeNull(); // runs still work
    const snap = await brake.snapshot();
    expect(snap.countsUnreadable).toBe(true);
    expect(snap.lastCheckFailedAt).toBeUndefined();
  });

  it("reports both when the database is fully down and a check has failed", async () => {
    const { brake, state } = flaky();
    state.up = false;
    await brake.check("v", "b1");
    expect(await brake.snapshot()).toMatchObject({ countsUnreadable: true, lastCheckFailedAt: T });
  });

  it("knows only its own checks: another instance's failed check does not show here", async () => {
    const down = flaky();
    const other = flaky();
    down.state.up = false;
    await down.brake.check("v", "b1");
    expect((await other.brake.snapshot()).lastCheckFailedAt).toBeUndefined();
  });

  // Accepted on purpose: the count was applied but its reply never arrived, so the run is refused and the count
  // stays. Taking it back without knowing it was applied could undercount and let extra paid runs through.
  it("leaves the count in place when it was applied but the reply was lost: the run is refused", async () => {
    const { brake, state, data } = flaky();
    state.loseReply = true;
    expect(await brake.check("v", "b1")).toBe(counterUnreachable);
    state.loseReply = false;
    expect([...data.values()]).toEqual([1, 1, 1]); // browser, network and day: counted, not taken back
    expect((await brake.snapshot()).usedToday).toBe(1);
    // That browser's one run this hour is gone, though it never ran live.
    expect(await brake.check("v", "b1")).toMatch(/1 live runs this hour/);
  });
});

describe("createLiveBrake", () => {
  const limits = { perHour: 1, perDay: 1 };
  it("uses memory when no database variables are set", () => {
    expect(createLiveBrake(limits, {})).toBeInstanceOf(MemoryLiveBrake);
  });
  it("uses Redis, refusing runs while it cannot be reached, when the Upstash REST variables are set", () => {
    expect(
      createLiveBrake(limits, { KV_REST_API_URL: "https://a", KV_REST_API_TOKEN: "t" }),
    ).toBeInstanceOf(FailClosedLiveBrake);
  });
  it("keeps counting in memory, as before, when no database is set", async () => {
    const brake = createLiveBrake(limits, {});
    expect(await brake.check("v")).toBeNull();
    expect(await brake.check("v")).toMatch(/used up/);
    expect(await brake.snapshot()).toMatchObject({ usedToday: 1 });
    expect((await brake.snapshot()).countsUnreadable).toBeUndefined();
    expect((await brake.snapshot()).lastCheckFailedAt).toBeUndefined();
    await expect(brake.reset()).resolves.toBe(true);
    expect(await brake.check("v")).toBeNull();
  });
});
