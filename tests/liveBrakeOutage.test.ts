import { describe, expect, it } from "vitest";
import { FailClosedLiveBrake, RedisLiveBrake, type SharedBrake } from "@/lib/server/liveBrake";
import { counterUnreachable } from "@/lib/server/rateLimit";
import { fakeUpstash } from "./fixtures/fakeUpstash";

// From the security pass of December 2026: the live brake must not hand out a fresh budget on every server
// instance, or forget the runs already counted, when its database is down or erroring.

describe("live brake when the database is down or erroring", () => {
  const limits = { perHour: 100, perNetworkHour: 100, perDay: 3 };
  const down: SharedBrake = {
    check: async () => {
      throw new Error("down");
    },
    reset: async () => {
      throw new Error("down");
    },
    setPaused: async () => {
      throw new Error("down");
    },
    readPaused: async () => {
      throw new Error("down");
    },
    readCounts: async () => {
      throw new Error("down");
    },
  };

  it("two server instances together never allow more than the day's total while the database is down", async () => {
    // Each serverless instance builds its own brake, as lib/server/state.ts does.
    const instance = () => new FailClosedLiveBrake(down, limits, () => {});
    const instances = [instance(), instance()];
    let allowed = 0;
    for (const [n, brake] of instances.entries()) {
      for (let i = 0; i < limits.perDay; i++) {
        if ((await brake.check(`198.51.100.${n * 10 + i}`, `browser-${n}-${i}`)) === null)
          allowed += 1;
      }
    }
    expect(allowed).toBeLessThanOrEqual(limits.perDay);
  });

  it("a day that is already used up stays used up when the database then starts failing", async () => {
    const fake = fakeUpstash();
    let up = true;
    const fetchFn = (async (...args: Parameters<typeof fetch>) => {
      if (!up) throw new Error("database unreachable");
      return fake.fetchFn(...args);
    }) as typeof fetch;
    const brake = new FailClosedLiveBrake(
      new RedisLiveBrake(limits, { ...fake.config, fetchFn }),
      limits,
      () => {},
    );
    for (let i = 0; i < limits.perDay; i++)
      expect(await brake.check(`203.0.113.${i}`, `browser-${i}`)).toBeNull();
    expect(await brake.check("203.0.113.50", "browser-50")).toMatch(
      /Today's live runs are used up/,
    );

    up = false; // the database goes away (an outage, or its request quota ran out)
    expect(await brake.check("203.0.113.51", "browser-51")).not.toBeNull();
  });

  // A reply that arrives but holds no usable counts must not read as "under every limit".
  it.each([
    ["an empty reply", []],
    ["null counts", Array.from({ length: 6 }, () => ({ result: null }))],
    ["counts that are not numbers", Array.from({ length: 6 }, () => ({ result: "OK" }))],
  ])("refuses the run when the database answers with %s", async (_name, body) => {
    const fake = fakeUpstash();
    const fetchFn = (async () =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;
    const warnings: string[] = [];
    const brake = new FailClosedLiveBrake(
      new RedisLiveBrake(limits, { ...fake.config, fetchFn }),
      limits,
      (message) => warnings.push(String(message)),
    );
    expect(await brake.check("203.0.113.60", "browser-60")).toBe(counterUnreachable);
    expect(warnings.length).toBeGreaterThan(0);
  });
});
