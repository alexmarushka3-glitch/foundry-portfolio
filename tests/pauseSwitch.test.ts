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

/**
 * One fake database, with switches for an outage and for single kinds of request failing: writes to the pause key
 * (`pauseWrites`), their replies only (`pauseReplies`: the write is applied, its answer is lost), reads of the pause
 * key outside a run's check (`pauseReads`), taking counts back (`takeBack`) and listing keys (`scans`).
 * `requests` counts every request that was tried, also the ones that failed. `clock` is every instance's clock.
 */
function database() {
  const fake = fakeUpstash();
  const state = {
    up: true,
    pauseWrites: true,
    pauseReplies: true,
    pauseReads: true,
    takeBack: true,
    scans: true,
    requests: 0,
  };
  const clock = { now: Date.UTC(2026, 11, 5, 12) };
  const fetchFn = (async (...args: Parameters<typeof fetch>) => {
    state.requests += 1;
    if (!state.up) throw new Error("database unreachable");
    const commands = JSON.parse(String(args[1]?.body)) as unknown[][];
    const some = (test: (command: unknown[]) => boolean) => commands.some(test);
    const writesPause = some(([cmd, key]) => (cmd === "SET" || cmd === "DEL") && key === PAUSE_KEY);
    const insideCheck = String(args[0]).endsWith("/multi-exec");
    if (writesPause && !state.pauseWrites) throw new Error("database unreachable");
    if (!state.takeBack && some(([cmd]) => cmd === "DECR")) throw new Error("database unreachable");
    if (!state.scans && some(([cmd]) => cmd === "SCAN")) throw new Error("database unreachable");
    if (
      !state.pauseReads &&
      !insideCheck &&
      some(([cmd, key]) => cmd === "GET" && key === PAUSE_KEY)
    )
      throw new Error("database unreachable");
    const reply = await fake.fetchFn(...args);
    if (writesPause && !state.pauseReplies) throw new Error("reply lost");
    return reply;
  }) as typeof fetch;
  const config = { ...fake.config, fetchFn };
  const warn = vi.fn();
  /** A new server instance: its own brake, as lib/server/state.ts builds one, on the shared database. */
  const instance = () =>
    new FailClosedLiveBrake(
      new RedisLiveBrake(limits, config, () => clock.now),
      limits,
      warn,
      () => clock.now,
    );
  const counts = () => [...fake.data].filter(([key]) => key.startsWith("foundry:live:"));
  return { fake, state, clock, config, warn, instance, counts };
}

/** How long an instance trusts what it last learned about the pause. */
const HINT_MS = 60_000;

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
    expect(db.fake.data.has(PAUSE_KEY)).toBe(false);
    // The instance that resumed allows runs at once. The others trust what they last learned ("paused") for up to
    // a minute, so they are checked after it (see "the pause hint" below).
    expect(await second.check("203.0.113.3", "b3")).toBeNull();
    db.clock.now += HINT_MS;
    expect(await third.check("203.0.113.1", "b1")).toBeNull();
    expect(await first.check("203.0.113.2", "b2")).toBeNull();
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
      // The instance that just paused knows it is paused and says so without asking the database (its pause
      // hint). Either way the run is refused, and once the hint is a minute old it has to ask, and can't.
      expect(await brake.check("203.0.113.1", "b1")).toBe(
        paused ? livePausedReason : counterUnreachable,
      );
      // A different instance, which never saw the pause, refuses too.
      expect(await db.instance().check("203.0.113.2", "b2")).toBe(counterUnreachable);
      db.clock.now += HINT_MS;
      expect(await brake.check("203.0.113.1", "b1")).toBe(counterUnreachable);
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
    // Unknown is not "not paused": the value is null, and the flag says so.
    expect(await second.snapshot()).toMatchObject({
      paused: null,
      pauseUnreadable: true,
      countsUnreadable: true,
    });
  });

  it("does not call the pause unreadable when only the list of visitors can't be read", async () => {
    const db = database();
    const [first, second] = [db.instance(), db.instance()];
    await first.setPaused(true);
    db.state.scans = false;
    const snap = await second.snapshot();
    expect(snap).toMatchObject({ paused: true, countsUnreadable: true });
    expect(snap.pauseUnreadable).toBeUndefined();
  });

  it("does not call the counts unreadable when only the pause can't be read", async () => {
    const db = database();
    const brake = db.instance();
    expect(await brake.check("203.0.113.1", "b1")).toBeNull();
    db.state.pauseReads = false;
    const snap = await brake.snapshot();
    expect(snap).toMatchObject({
      paused: null,
      pauseUnreadable: true,
      usedToday: 1,
      visitorsTracked: 1,
    });
    expect(snap.countsUnreadable).toBeUndefined();
  });

  it("still says paused, with a warning, when taking a paused run's counts back fails", async () => {
    const db = database();
    await db.instance().setPaused(true);
    const brake = db.instance();
    db.state.takeBack = false;
    expect(await brake.check("203.0.113.1", "b1")).toBe(livePausedReason);
    expect(db.warn).toHaveBeenCalledWith(expect.stringMatching(/live brake: taking back/));
    // The database answered the check, so this is not "the last check failed".
    db.state.takeBack = true;
    expect((await brake.snapshot()).lastCheckFailedAt).toBeUndefined();
  });
});

// Each instance remembers what it last learned about the pause, and when (the "pause hint"). It is only ever used
// to refuse a run without asking the database, and to tell the public form whether to promise a live run. It can
// never allow a run: that takes a check that the database answered.
describe("the pause hint (what one instance last learned about the pause)", () => {
  it("refuses a run from a fresh paused hint without any database request, and changes no count", async () => {
    const db = database();
    const brake = db.instance();
    expect(await brake.check("203.0.113.1", "b1")).toBeNull();
    await brake.setPaused(true);
    const requests = db.state.requests;
    const before = JSON.stringify([...db.fake.data]);
    for (let i = 0; i < 5; i++)
      expect(await brake.check(`203.0.113.${i}`, `b${i}`)).toBe(livePausedReason);
    expect(db.state.requests).toBe(requests);
    expect(JSON.stringify([...db.fake.data])).toBe(before);
    // Still fresh just before the minute is over.
    db.clock.now += HINT_MS - 1;
    expect(await brake.check("203.0.113.9", "b9")).toBe(livePausedReason);
    expect(db.state.requests).toBe(requests);
  });

  it("asks the database again once the hint is a minute old", async () => {
    const db = database();
    const brake = db.instance();
    await brake.setPaused(true);
    const requests = db.fake.calls.length;
    db.clock.now += HINT_MS;
    expect(await brake.check("203.0.113.1", "b1")).toBe(livePausedReason);
    // The real check: the count transaction with the pause read in it, then the counts taken back.
    const made = db.fake.calls.slice(requests);
    expect(made).toHaveLength(2);
    expect(made[0].commands).toContainEqual(["GET", PAUSE_KEY]);
    expect(made[0].commands.filter(([cmd]) => cmd === "INCR")).toHaveLength(3);
    expect(db.counts().every(([, count]) => Number(count) === 0)).toBe(true);
    // That check refreshed the hint, so the next one asks nothing.
    expect(await brake.check("203.0.113.2", "b2")).toBe(livePausedReason);
    expect(db.fake.calls).toHaveLength(requests + 2);
  });

  it("obeys a pause from another instance on the very next check, even with a fresh 'not paused' hint", async () => {
    const db = database();
    const [admin, serving] = [db.instance(), db.instance()];
    expect(await serving.check("203.0.113.1", "b1")).toBeNull(); // learned "not paused" just now
    expect(await serving.pauseHint()).toBe(false);
    await admin.setPaused(true);
    expect(await serving.check("203.0.113.2", "b2")).toBe(livePausedReason);
    expect(await serving.pauseHint()).toBe(true);
  });

  it("honors a resume from another instance once the hint has expired, and not before", async () => {
    const db = database();
    const [admin, serving] = [db.instance(), db.instance()];
    await admin.setPaused(true);
    expect(await serving.check("203.0.113.1", "b1")).toBe(livePausedReason);
    await admin.setPaused(false);
    // Up to a minute of refusing after a resume elsewhere: the price of keeping paused traffic off the database.
    db.clock.now += HINT_MS - 1;
    expect(await serving.check("203.0.113.1", "b1")).toBe(livePausedReason);
    db.clock.now += 1;
    expect(await serving.check("203.0.113.1", "b1")).toBeNull();
    // The instance that resumed, and one that never saw the pause, allow runs at once.
    expect(await admin.check("203.0.113.2", "b2")).toBeNull();
    expect(await db.instance().check("203.0.113.3", "b3")).toBeNull();
  });

  it("can never allow a run by itself: a fresh 'not paused' hint with the database down still refuses", async () => {
    const db = database();
    const brake = db.instance();
    expect(await brake.check("203.0.113.1", "b1")).toBeNull();
    expect(await brake.pauseHint()).toBe(false);
    db.state.up = false;
    expect(await brake.check("203.0.113.2", "b2")).toBe(counterUnreachable);
    // And a failed check leaves the pause unknown, not "not paused".
    expect(await brake.pauseHint()).toBeNull();
  });

  it("reads the pause with one small request, at most once a minute, however often it is asked", async () => {
    const db = database();
    const brake = db.instance();
    expect(await Promise.all(Array.from({ length: 20 }, () => brake.pauseHint()))).toEqual(
      Array.from({ length: 20 }, () => false),
    );
    expect(db.state.requests).toBe(1);
    expect(db.fake.calls[0].url).toBe("https://redis.test/pipeline");
    expect(db.fake.calls[0].commands).toEqual([["GET", PAUSE_KEY]]);
    for (let i = 0; i < 50; i++) await brake.pauseHint();
    db.clock.now += HINT_MS - 1;
    await brake.pauseHint();
    expect(db.state.requests).toBe(1);
    db.clock.now += 1;
    for (let i = 0; i < 50; i++) await brake.pauseHint();
    expect(db.state.requests).toBe(2);
  });

  it("learns of a pause or a resume from another instance within a minute", async () => {
    const db = database();
    const [admin, serving] = [db.instance(), db.instance()];
    expect(await serving.pauseHint()).toBe(false);
    await admin.setPaused(true);
    db.clock.now += HINT_MS;
    expect(await serving.pauseHint()).toBe(true);
    await admin.setPaused(false);
    db.clock.now += HINT_MS;
    expect(await serving.pauseHint()).toBe(false);
  });

  it("is unknown when the read fails, and does not try again for a minute", async () => {
    const db = database();
    const brake = db.instance();
    db.state.up = false;
    expect(await brake.pauseHint()).toBeNull();
    for (let i = 0; i < 20; i++) expect(await brake.pauseHint()).toBeNull();
    expect(db.state.requests).toBe(1);
    expect(db.warn).toHaveBeenCalledTimes(1);
    db.state.up = true;
    expect(await brake.pauseHint()).toBeNull(); // still inside the minute
    db.clock.now += HINT_MS;
    expect(await brake.pauseHint()).toBe(false);
    expect(db.state.requests).toBe(2);
  });

  it("is refreshed for free by a check, by a pause or resume here, and by the dashboard's read", async () => {
    const db = database();
    const brake = db.instance();
    await brake.check("203.0.113.1", "b1");
    let requests = db.state.requests;
    expect(await brake.pauseHint()).toBe(false);
    await brake.setPaused(true);
    requests += 1;
    expect(await brake.pauseHint()).toBe(true); // at once on the instance that paused
    await brake.setPaused(false);
    requests += 1;
    expect(await brake.pauseHint()).toBe(false);
    expect(db.state.requests).toBe(requests);

    // Another instance pauses; this one's dashboard read sees it, and so does the hint.
    await db.instance().setPaused(true);
    db.clock.now += HINT_MS;
    expect((await brake.snapshot()).paused).toBe(true);
    requests = db.state.requests;
    expect(await brake.pauseHint()).toBe(true);
    expect(await brake.check("203.0.113.2", "b2")).toBe(livePausedReason);
    expect(db.state.requests).toBe(requests);
  });

  it("is unknown after a pause or resume that could not be confirmed, until it is read again", async () => {
    const db = database();
    const brake = db.instance();
    await brake.check("203.0.113.1", "b1");
    db.state.pauseReplies = false; // the pause is stored, its answer is lost
    await expect(brake.setPaused(true)).resolves.toBe(false);
    const requests = db.state.requests;
    expect(await brake.pauseHint()).toBe(true);
    expect(db.state.requests).toBe(requests + 1);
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

  it("answers the pause hint straight from memory, always known", async () => {
    const brake = createLiveBrake({ perHour: 1, perDay: 5 }, {});
    expect(await brake.pauseHint()).toBe(false);
    await brake.setPaused(true);
    expect(await brake.pauseHint()).toBe(true);
    await brake.setPaused(false);
    expect(await brake.pauseHint()).toBe(false);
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
    expect(body.actionFailed).toMatch(/^The pause could not be confirmed/);
    expect(body.actionFailed).toMatch(/FOUNDRY_LIVE=off/);
    expect(body.actionFailed).not.toMatch(/NOT saved/);
    expect(body.server).toMatchObject({ livePaused: false, liveEnabled: true });
    coldStart();
    expect((await overview()).server.livePaused).toBe(false);
  });

  it("tells the admin when a resume was not stored, and keeps saying paused", async () => {
    await act("pause-live");
    db.state.pauseWrites = false;
    const body = await (await act("resume-live")).json();
    expect(body.actionFailed).toMatch(/^The resume could not be confirmed/);
    expect(body.actionFailed).not.toMatch(/NOT saved/);
    expect(body.server).toMatchObject({ livePaused: true, liveEnabled: false });
  });

  // The write can be applied and only its answer lost. The overview read right after shows what is stored, so the
  // admin is not told a pause failed when the card beside the message says "Paused".
  it("sends no failure message when the write's answer was lost but the stored state is what was asked", async () => {
    db.state.pauseReplies = false;
    const paused = await (await act("pause-live")).json();
    expect(db.warn).toHaveBeenCalledWith(expect.stringMatching(/live brake: pause failed/));
    expect(paused.actionFailed).toBeUndefined();
    expect(paused.server).toMatchObject({ livePaused: true, liveEnabled: false });

    const resumed = await (await act("resume-live")).json();
    expect(db.warn).toHaveBeenCalledWith(expect.stringMatching(/live brake: resume failed/));
    expect(resumed.actionFailed).toBeUndefined();
    expect(resumed.server).toMatchObject({ livePaused: false, liveEnabled: true });
  });

  it("still sends the message when the write failed and the state can't be read either", async () => {
    await act("pause-live");
    db.state.up = false;
    const body = await (await act("resume-live")).json();
    expect(body.actionFailed).toMatch(/^The resume could not be confirmed/);
    expect(body.server.livePaused).toBeNull();
  });

  it("never says live runs are on when the pause can't be read", async () => {
    await act("pause-live");
    db.state.up = false;
    const server = (await overview()).server;
    expect(server.limits.pauseUnreadable).toBe(true);
    expect(server.liveEnabled).toBe(false);
    // Not a made-up "false": the dashboard is told the value is not known.
    expect(server.livePaused).toBeNull();
    // A pause pressed during the outage is reported as not confirmed.
    expect((await (await act("pause-live")).json()).actionFailed).toMatch(
      /^The pause could not be confirmed/,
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
