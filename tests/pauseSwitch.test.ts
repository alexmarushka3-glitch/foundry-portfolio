import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as actions } from "@/app/api/admin/actions/route";
import { GET as stats } from "@/app/api/admin/stats/route";
import { sessionValue } from "@/lib/server/adminAuth";
import {
  FailClosedLiveBrake,
  MemoryLiveBrake,
  RedisLiveBrake,
  createLiveBrake,
} from "@/lib/server/liveBrake";
import { counterUnreachable, livePausedReason } from "@/lib/server/rateLimit";
import { resetServerState, serverState } from "@/lib/server/state";
import { fakeUpstash } from "./fixtures/fakeUpstash";

// From the security pass of December 2026 (finding B): "Pause live runs" was one boolean in one server
// instance's memory, so other instances kept starting paid runs and a cold start forgot the pause. With a
// database connected the pause now lives there, and the brake reads it in the same request as the counts.

const PAUSE_KEY = "foundry:admin:paused";
const limits = { perHour: 2, perNetworkHour: 6, perDay: 12 };

/** One fake database, with switches for an outage and for writes to the pause key failing. */
function database() {
  const fake = fakeUpstash();
  const state = { up: true, pauseWrites: true };
  const fetchFn = (async (...args: Parameters<typeof fetch>) => {
    if (!state.up) throw new Error("database unreachable");
    const commands = JSON.parse(String(args[1]?.body)) as unknown[][];
    const writesPause = commands.some(
      ([cmd, key]) => (cmd === "SET" || cmd === "DEL") && key === PAUSE_KEY,
    );
    if (writesPause && !state.pauseWrites) throw new Error("database unreachable");
    return fake.fetchFn(...args);
  }) as typeof fetch;
  const config = { ...fake.config, fetchFn };
  const warn = vi.fn();
  /** A new server instance: its own brake, as lib/server/state.ts builds one, on the shared database. */
  const instance = () => new FailClosedLiveBrake(new RedisLiveBrake(limits, config), limits, warn);
  const counts = () => [...fake.data].filter(([key]) => key.startsWith("foundry:live:"));
  return { fake, state, config, warn, instance, counts };
}

describe("the pause switch with a database", () => {
  it("refuses a run on a second instance after the first one paused", async () => {
    const db = database();
    const [first, second] = [db.instance(), db.instance()];
    expect(await second.check("203.0.113.1", "b1")).toBeNull();
    await expect(first.setPaused(true)).resolves.toBe(true);
    expect(await second.check("203.0.113.2", "b2")).toBe(livePausedReason);
    expect(await first.check("203.0.113.3", "b3")).toBe(livePausedReason);
    // Stored under its own prefix, with no expiry: a pause holds until someone resumes.
    expect(db.fake.data.has(PAUSE_KEY)).toBe(true);
    expect(db.fake.ttls.has(PAUSE_KEY)).toBe(false);
  });

  it("tells the visitor the same words as before", () => {
    expect(livePausedReason).toBe("Live runs are paused right now, so this run is a simulation.");
  });

  it("allows runs on another instance once one instance resumed", async () => {
    const db = database();
    const [first, second, third] = [db.instance(), db.instance(), db.instance()];
    await first.setPaused(true);
    expect(await third.check("203.0.113.1", "b1")).toBe(livePausedReason);
    await expect(second.setPaused(false)).resolves.toBe(true);
    expect(await third.check("203.0.113.1", "b1")).toBeNull();
    expect(await first.check("203.0.113.2", "b2")).toBeNull();
    expect(db.fake.data.has(PAUSE_KEY)).toBe(false);
  });

  it("does not count a paused run towards the hour or the day", async () => {
    const db = database();
    const brake = new FailClosedLiveBrake(
      new RedisLiveBrake({ perHour: 1, perDay: 2 }, db.config),
      { perHour: 1, perDay: 2 },
      db.warn,
    );
    await brake.setPaused(true);
    for (let i = 0; i < 5; i++)
      expect(await brake.check("203.0.113.1", "b1")).toBe(livePausedReason);
    expect((await brake.snapshot()).usedToday).toBe(0);
    expect(db.counts().every(([, count]) => Number(count) === 0)).toBe(true);
    await brake.setPaused(false);
    // The one run an hour and the two a day are all still there.
    expect(await brake.check("203.0.113.1", "b1")).toBeNull();
    expect(await brake.check("203.0.113.2", "b2")).toBeNull();
    expect((await brake.snapshot()).usedToday).toBe(2);
  });

  it("says paused, not over a limit, when both are true", async () => {
    const db = database();
    const tight = { perHour: 1, perDay: 1 };
    const brake = new FailClosedLiveBrake(new RedisLiveBrake(tight, db.config), tight, db.warn);
    expect(await brake.check("203.0.113.1", "b1")).toBeNull();
    await brake.setPaused(true);
    expect(await brake.check("203.0.113.1", "b1")).toBe(livePausedReason);
  });

  it("reads the pause in the same request as the counts: a run costs no extra database request", async () => {
    const db = database();
    const brake = db.instance();
    expect(await brake.check("203.0.113.1", "b1")).toBeNull();
    expect(db.fake.calls).toHaveLength(1);
    expect(db.fake.calls[0].url).toBe("https://redis.test/multi-exec");
    expect(db.fake.calls[0].commands).toContainEqual(["GET", PAUSE_KEY]);
    expect(db.fake.calls[0].commands.filter(([cmd]) => cmd === "INCR")).toHaveLength(3);
  });

  it("survives a cold start: a fresh brake built from the environment still refuses", async () => {
    const db = database();
    vi.stubGlobal("fetch", db.config.fetchFn);
    try {
      const env = { KV_REST_API_URL: "https://redis.test", KV_REST_API_TOKEN: "t" };
      await expect(createLiveBrake(limits, env).setPaused(true)).resolves.toBe(true);
      const afterColdStart = createLiveBrake(limits, env);
      expect(await afterColdStart.check("203.0.113.1", "b1")).toBe(livePausedReason);
      expect((await afterColdStart.snapshot()).paused).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("refuses the run while the database is down, whether or not a pause was set", async () => {
    for (const paused of [true, false]) {
      const db = database();
      const brake = db.instance();
      if (paused) await brake.setPaused(true);
      db.state.up = false;
      expect(await brake.check("203.0.113.1", "b1")).toBe(counterUnreachable);
      // A different instance, which never saw the pause, refuses too.
      expect(await db.instance().check("203.0.113.2", "b2")).toBe(counterUnreachable);
    }
  });

  it("refuses the run when the reply holds the counts but no answer about the pause", async () => {
    const db = database();
    const fetchFn = (async (...args: Parameters<typeof fetch>) => {
      const reply = (await (await db.config.fetchFn(...args)).json()) as unknown[];
      return new Response(JSON.stringify(reply.slice(0, 6)), { status: 200 });
    }) as typeof fetch;
    const brake = new FailClosedLiveBrake(
      new RedisLiveBrake(limits, { ...db.config, fetchFn }),
      limits,
      db.warn,
    );
    expect(await brake.check("203.0.113.1", "b1")).toBe(counterUnreachable);
    expect(db.warn).toHaveBeenCalledWith(expect.stringMatching(/live brake: check failed/));
  });

  it("says a pause or a resume was not stored when the write fails, and warns", async () => {
    const db = database();
    const brake = db.instance();
    db.state.pauseWrites = false;
    await expect(brake.setPaused(true)).resolves.toBe(false);
    expect(db.warn).toHaveBeenCalledWith(expect.stringMatching(/live brake: pause failed/));
    expect((await brake.snapshot()).paused).toBe(false);
    expect(await brake.check("203.0.113.1", "b1")).toBeNull();

    db.state.pauseWrites = true;
    await brake.setPaused(true);
    db.state.pauseWrites = false;
    await expect(brake.setPaused(false)).resolves.toBe(false);
    expect(db.warn).toHaveBeenCalledWith(expect.stringMatching(/live brake: resume failed/));
    // Still paused, here and on every other instance.
    expect((await db.instance().snapshot()).paused).toBe(true);
    expect(await db.instance().check("203.0.113.2", "b2")).toBe(livePausedReason);
  });

  it("keeps the pause when the visitor limits are reset", async () => {
    const db = database();
    const brake = db.instance();
    await brake.check("203.0.113.1", "b1");
    await brake.setPaused(true);
    await expect(brake.reset()).resolves.toBe(true);
    expect(db.counts()).toEqual([]);
    expect(db.fake.data.has(PAUSE_KEY)).toBe(true);
    expect(await db.instance().check("203.0.113.1", "b1")).toBe(livePausedReason);
    // No command of the reset ever named the pause key.
    const deleted = db.fake.calls.flatMap((c) => c.commands).filter(([cmd]) => cmd === "DEL");
    expect(deleted.flat()).not.toContain(PAUSE_KEY);
  });

  it("shows the pause in every instance's snapshot, and says so when it can't be read", async () => {
    const db = database();
    const [first, second] = [db.instance(), db.instance()];
    expect(await second.snapshot()).toMatchObject({ paused: false });
    expect((await second.snapshot()).pauseUnreadable).toBeUndefined();
    await first.setPaused(true);
    expect(await second.snapshot()).toMatchObject({ paused: true });
    db.state.up = false;
    // Unknown is not "not paused": the flag says the value is a placeholder.
    expect(await second.snapshot()).toMatchObject({
      pauseUnreadable: true,
      countsUnreadable: true,
    });
  });
});

describe("the pause switch without a database (memory, as before)", () => {
  it("pauses and resumes on this instance, and does not count a paused run", async () => {
    const brake = createLiveBrake({ perHour: 1, perDay: 5 }, {});
    expect(brake).toBeInstanceOf(MemoryLiveBrake);
    expect((await brake.snapshot()).paused).toBe(false);
    await expect(brake.setPaused(true)).resolves.toBe(true);
    expect(await brake.check("v", "b1")).toBe(livePausedReason);
    expect(await brake.check("v", "b1")).toBe(livePausedReason);
    expect(await brake.snapshot()).toMatchObject({ paused: true, usedToday: 0 });
    await expect(brake.setPaused(false)).resolves.toBe(true);
    expect(await brake.check("v", "b1")).toBeNull();
    expect(await brake.snapshot()).toMatchObject({ paused: false, usedToday: 1 });
    expect((await brake.snapshot()).pauseUnreadable).toBeUndefined();
  });

  it("is the same switch the server state holds, and a reset of the limits leaves it on", async () => {
    const state = serverState();
    await state.liveLimiter.setPaused(true);
    expect(state.admin.livePaused).toBe(true);
    await state.liveLimiter.reset();
    expect(await state.liveLimiter.check("v", "b1")).toBe(livePausedReason);
    // Memory only: a restart forgets it, which is why a deployment needs the database.
    resetServerState();
    expect(await serverState().liveLimiter.check("v", "b1")).toBeNull();
  });
});

describe("the admin dashboard and the shared pause", () => {
  const TOKEN = "correct horse battery staple";
  const asAdmin = () => ({ cookie: `foundry_admin=${sessionValue()}` });
  const act = (action: string) =>
    actions(
      new Request("http://t/api/admin/actions", {
        method: "POST",
        headers: { "content-type": "application/json", ...asAdmin() },
        body: JSON.stringify({ action }),
      }),
    );
  const overview = async () =>
    (await stats(new Request("http://t/api/admin/stats", { headers: asAdmin() }))).json();

  let db: ReturnType<typeof database>;
  /** A cold start: everything in memory is gone, and the new instance connects to the same database. */
  const coldStart = () => {
    resetServerState();
    serverState().liveLimiter = db.instance();
  };

  beforeEach(() => {
    process.env.ADMIN_TOKEN = TOKEN;
    process.env.ANTHROPIC_API_KEY = "sk-test";
    db = database();
    coldStart();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("shows the pause on an instance that did not handle the click, and after a cold start", async () => {
    const paused = await (await act("pause-live")).json();
    expect(paused.actionFailed).toBeUndefined();
    expect(paused.server).toMatchObject({ livePaused: true, liveEnabled: false });

    coldStart();
    expect((await overview()).server).toMatchObject({
      livePaused: true,
      liveEnabled: false,
      liveConfigured: true,
    });

    const resumed = await (await act("resume-live")).json();
    expect(resumed.actionFailed).toBeUndefined();
    expect(resumed.server).toMatchObject({ livePaused: false, liveEnabled: true });
    coldStart();
    expect((await overview()).server).toMatchObject({ livePaused: false, liveEnabled: true });
  });

  it("tells the admin when a pause was not stored, and does not claim live runs are paused", async () => {
    db.state.pauseWrites = false;
    const res = await act("pause-live");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.actionFailed).toMatch(/^Live runs are NOT paused/);
    expect(body.server).toMatchObject({ livePaused: false, liveEnabled: true });
    coldStart();
    expect((await overview()).server.livePaused).toBe(false);
  });

  it("tells the admin when a resume was not stored, and keeps saying paused", async () => {
    await act("pause-live");
    db.state.pauseWrites = false;
    const body = await (await act("resume-live")).json();
    expect(body.actionFailed).toMatch(/^Live runs are still paused/);
    expect(body.server).toMatchObject({ livePaused: true, liveEnabled: false });
  });

  it("never says live runs are on when the pause can't be read", async () => {
    await act("pause-live");
    db.state.up = false;
    const server = (await overview()).server;
    expect(server.limits.pauseUnreadable).toBe(true);
    expect(server.liveEnabled).toBe(false);
    // A pause pressed during the outage is reported as not stored.
    expect((await (await act("pause-live")).json()).actionFailed).toMatch(
      /^Live runs are NOT paused/,
    );
  });

  it("leaves the pause in place when the visitor limits are reset", async () => {
    await serverState().liveLimiter.check("203.0.113.1", "b1");
    await act("pause-live");
    const reset = await (await act("reset-limits")).json();
    expect(reset.actionFailed).toBeUndefined();
    expect(reset.server).toMatchObject({ livePaused: true, liveEnabled: false });
    expect(reset.server.limits.usedToday).toBe(0);
    expect(db.fake.data.has(PAUSE_KEY)).toBe(true);
    coldStart();
    expect(await serverState().liveLimiter.check("203.0.113.1", "b1")).toBe(livePausedReason);
  });

  it("keeps the overview's shape: the pause is not mixed into the limits", async () => {
    await act("pause-live");
    const server = (await overview()).server;
    expect(server.limits).toEqual({
      perHour: 2,
      perNetworkHour: 6,
      perDay: 12,
      usedToday: 0,
      dayResetsAt: expect.any(Number),
      visitorsTracked: 0,
    });
  });
});
