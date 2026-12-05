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
    expect(names(0)).toEqual(["INCR", "INCR", "INCR", "EXPIRE", "EXPIRE", "EXPIRE"]);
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
    const state = { up: true };
    const fetchFn = (async (...args: Parameters<typeof fetch>) => {
      if (!state.up) throw new Error("database unreachable");
      return fake.config.fetchFn(...args);
    }) as typeof fetch;
    const warn = vi.fn();
    const brake = new FailClosedLiveBrake(
      new RedisLiveBrake(limits, { ...fake.config, fetchFn }, () => T),
      limits,
      warn,
      () => T,
    );
    return { brake, warn, state, data: fake.data };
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
    expect((await brake.snapshot()).unreachable).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("still gives a snapshot when the database is down: the limits, no counts, marked unreachable", async () => {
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
      unreachable: true,
    });
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/live brake: read failed/));
  });

  it("does not throw on reset when the database is down, warns, and leaves the counts alone", async () => {
    const { brake, warn, state, data } = flaky();
    await brake.check("v", "b1");
    state.up = false;
    await expect(brake.reset()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/live brake: reset failed/));
    state.up = true;
    expect((await brake.snapshot()).usedToday).toBe(1);
    await brake.reset();
    expect(data.size).toBe(0);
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
    expect((await brake.snapshot()).unreachable).toBeUndefined();
    await brake.reset();
    expect(await brake.check("v")).toBeNull();
  });
});
