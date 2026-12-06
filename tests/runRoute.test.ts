import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FoundryEvent } from "@/lib/types";

// The route is tested against a stand-in pipeline, so these tests cover the HTTP layer: validation,
// limits, streaming, logging and cancellation, without waiting for a real or simulated run.
const pipeline = vi.hoisted(() => ({ runPipeline: vi.fn(), live: false }));
vi.mock("@/lib/pipeline", () => ({
  runPipeline: pipeline.runPipeline,
  liveConfigured: () => pipeline.live,
}));

vi.mock("@/lib/liveRecordings.json", async () => {
  const { fixtureRecording } = await import("./fixtures/liveRecording");
  return { default: { recordings: [fixtureRecording()] } };
});

import { GET, POST } from "@/app/api/run/route";
import { FailClosedLiveBrake, RedisLiveBrake } from "@/lib/server/liveBrake";
import { counterUnreachable, livePausedReason } from "@/lib/server/rateLimit";
import { HmacShareSigner } from "@/lib/server/shareSigner";
import { MemoryShareStore, RedisShareStore } from "@/lib/server/shareStore";
import { resetServerState, serverState } from "@/lib/server/state";
import { fakeUpstash } from "./fixtures/fakeUpstash";
import { FIXTURE_REQUEST } from "./fixtures/liveRecording";

const idea = (text: string) => ({ idea: text });
const NICK = idea("A tip calculator for friends");

const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(
    new Request("http://test/api/run", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

const readLines = async (res: Response) =>
  (await res.text())
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as FoundryEvent);

const happyRun = async (_req: string, emit: (e: FoundryEvent) => void) => {
  emit({ type: "mode", mode: "simulated" });
  emit({ type: "done", agent: "story", round: 1, ms: 12 });
  emit({ type: "finish", ms: 100, rounds: 1, approved: true });
};

beforeEach(() => {
  pipeline.live = false;
  pipeline.runPipeline.mockReset();
  pipeline.runPipeline.mockImplementation(happyRun);
});

describe("GET /api/run", () => {
  it("reports whether live runs are on", async () => {
    pipeline.live = true;
    expect(await (await GET()).json()).toEqual({ live: true });
  });

  // The form builds its hint from this flag, so it must not promise a live run while live runs are paused, or
  // while it is not known whether they are. The route is public with no rate limit, so it reads the pause from
  // the brake's per-instance hint: at most one small database read a minute, never one per page load.
  describe("with a database", () => {
    const limits = { perHour: 2, perDay: 12 };
    const PAUSE_KEY = "foundry:admin:paused";
    /** A fake database that can go down, a clock, and server instances on both. `requests` counts every try. */
    function database() {
      const fake = fakeUpstash();
      const state = { up: true, requests: 0 };
      const clock = { now: Date.UTC(2026, 11, 5, 12) };
      const fetchFn = (async (...args: Parameters<typeof fetch>) => {
        state.requests += 1;
        if (!state.up) throw new Error("database unreachable");
        return fake.fetchFn(...args);
      }) as typeof fetch;
      const instance = () =>
        new FailClosedLiveBrake(
          new RedisLiveBrake(limits, { ...fake.config, fetchFn }, () => clock.now),
          limits,
          () => {},
          () => clock.now,
        );
      return { fake, state, clock, instance };
    }
    const live = async () => ((await (await GET()).json()) as { live: boolean }).live;

    it("says live when live runs are set up and known not to be paused", async () => {
      pipeline.live = true;
      const db = database();
      serverState().liveLimiter = db.instance();
      expect(await (await GET()).json()).toEqual({ live: true });
    });

    it("says not live while live runs are paused, also on an instance that did not handle the pause", async () => {
      pipeline.live = true;
      const db = database();
      const admin = db.instance();
      await admin.setPaused(true);
      serverState().liveLimiter = admin;
      expect(await (await GET()).json()).toEqual({ live: false });
      serverState().liveLimiter = db.instance();
      expect(await (await GET()).json()).toEqual({ live: false });
    });

    it("says not live when the pause state is not known (the database can't be reached)", async () => {
      pipeline.live = true;
      const db = database();
      db.state.up = false;
      serverState().liveLimiter = db.instance();
      expect(await (await GET()).json()).toEqual({ live: false });
    });

    it("asks the database at most once a minute per instance, with one small read, across many page loads", async () => {
      pipeline.live = true;
      const db = database();
      serverState().liveLimiter = db.instance();
      for (let i = 0; i < 100; i++) expect(await live()).toBe(true);
      expect(db.state.requests).toBe(1);
      expect(db.fake.calls[0].commands).toEqual([["GET", PAUSE_KEY]]);
      db.clock.now += 59_999;
      expect(await Promise.all(Array.from({ length: 50 }, live))).not.toContain(false);
      expect(db.state.requests).toBe(1);
      db.clock.now += 1;
      for (let i = 0; i < 100; i++) expect(await live()).toBe(true);
      expect(db.state.requests).toBe(2);
      // The same holds while the database is down: one failed try a minute, not one per page load.
      db.state.up = false;
      db.clock.now += 60_000;
      for (let i = 0; i < 100; i++) expect(await live()).toBe(false);
      expect(db.state.requests).toBe(3);
    });

    it("follows a pause and a resume made on another instance within a minute", async () => {
      pipeline.live = true;
      const db = database();
      serverState().liveLimiter = db.instance();
      expect(await live()).toBe(true);
      const admin = db.instance();
      await admin.setPaused(true);
      db.clock.now += 60_000;
      expect(await live()).toBe(false);
      await admin.setPaused(false);
      db.clock.now += 60_000;
      expect(await live()).toBe(true);
    });

    it("asks the database nothing when live runs are not set up", async () => {
      pipeline.live = false;
      const db = database();
      serverState().liveLimiter = db.instance();
      expect(await (await GET()).json()).toEqual({ live: false });
      expect(db.state.requests).toBe(0);
    });
  });

  it("follows the pause held in memory when there is no database, as before", async () => {
    pipeline.live = true;
    expect(await (await GET()).json()).toEqual({ live: true });
    await serverState().liveLimiter.setPaused(true);
    expect(await (await GET()).json()).toEqual({ live: false });
    await serverState().liveLimiter.setPaused(false);
    expect(await (await GET()).json()).toEqual({ live: true });
  });
});

describe("POST /api/run validation", () => {
  it("rejects bad JSON, empty ideas and long ideas with a 400 and a message", async () => {
    for (const body of [
      "{nope",
      {},
      { request: "   " },
      { request: "x".repeat(201) },
      { request: "free text that is not an example" },
      { idea: "hi" },
      { idea: "x".repeat(161) },
      { idea: "A login page that saves passwords" },
    ]) {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBeTruthy();
    }
    expect(pipeline.runPipeline).not.toHaveBeenCalled();
  });
});

describe("POST /api/run streaming", () => {
  it("streams the pipeline's events as one JSON object per line", async () => {
    const res = await post(NICK);
    expect(res.headers.get("content-type")).toContain("application/x-ndjson");
    expect((await readLines(res)).map((e) => e.type)).toEqual(["mode", "done", "finish"]);
  });

  it("logs the finished run for the admin dashboard, with a hashed visitor", async () => {
    const res = await post(NICK, { "x-forwarded-for": "203.0.113.9" });
    await res.text();
    const [logged] = await serverState().runLog.list();
    expect(logged).toMatchObject({
      request: "A tip calculator for friends",
      mode: "simulated",
      status: "approved",
      rounds: 1,
    });
    expect(logged.visitor).toHaveLength(8);
    expect(JSON.stringify(logged)).not.toContain("203.0.113.9");
  });

  it("sends an error event and logs an error when the pipeline throws, and hides raw API errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    pipeline.runPipeline.mockRejectedValue(new Error("401 invalid x-api-key sk-ant-secret"));
    const res = await post(NICK);
    const events = await readLines(res);
    const err = events.find((e) => e.type === "error");
    expect(err).toMatchObject({
      message: "The run stopped before it finished. Try again in a moment.",
    });
    expect((await serverState().runLog.list())[0].status).toBe("error");
  });
});

describe("POST /api/run limits", () => {
  const optionsOf = () =>
    pipeline.runPipeline.mock.calls.at(-1)![2] as { allowLive: boolean; reason?: string };

  const browser = (id: string) => `foundry_b=${id.padEnd(20, "0")}`;

  it("counts only typed ideas against the visitor limit, and falls back to simulation with a reason", async () => {
    pipeline.live = true;
    process.env.FOUNDRY_LIVE_PER_HOUR = "1";
    const headers = { "x-forwarded-for": "198.51.100.7", cookie: browser("alice") };
    await (await post(idea("A habit tracker one"), headers)).text();
    expect(optionsOf().allowLive).toBe(true);
    await (await post(idea("A habit tracker two"), headers)).text();
    expect(optionsOf()).toMatchObject({
      allowLive: false,
      reason: expect.stringMatching(/1 live runs this hour/),
    });
    // a different visitor still gets a live run
    await (await post(idea("A habit tracker three"), { "x-forwarded-for": "198.51.100.8" })).text();
    expect(optionsOf().allowLive).toBe(true);
  });

  it("turns a typed idea into a simulation, with the reason, while the live brake's database is down", async () => {
    pipeline.live = true;
    const limits = { perHour: 2, perDay: 12 };
    const warn = vi.fn();
    serverState().liveLimiter = new FailClosedLiveBrake(
      new RedisLiveBrake(limits, {
        url: "https://redis.test",
        token: "t",
        fetchFn: (async () => new Response("no", { status: 500 })) as unknown as typeof fetch,
      }),
      limits,
      warn,
    );
    await (await post(idea("A habit tracker one"), { "x-forwarded-for": "198.51.100.7" })).text();
    expect(optionsOf()).toMatchObject({ allowLive: false, reason: counterUnreachable });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("shows a typed idea as a simulation, with the paused reason, when another instance paused live runs", async () => {
    pipeline.live = true;
    const limits = { perHour: 2, perDay: 12 };
    const fake = fakeUpstash();
    const clock = { now: Date.UTC(2026, 11, 5, 12) };
    const instance = () =>
      new FailClosedLiveBrake(
        new RedisLiveBrake(limits, fake.config, () => clock.now),
        limits,
        () => {},
        () => clock.now,
      );
    await instance().setPaused(true); // the instance that handled the admin's click
    serverState().liveLimiter = instance(); // the instance that gets the visitor's run
    await (await post(idea("A habit tracker one"), { "x-forwarded-for": "198.51.100.7" })).text();
    expect(optionsOf()).toEqual(
      expect.objectContaining({ allowLive: false, reason: livePausedReason }),
    );
    // Not counted, and found out in the run's one database request (plus the one taking the counts back).
    expect((await serverState().liveLimiter.snapshot()).usedToday).toBe(0);
    await instance().setPaused(false);
    // This instance learned "paused" a moment ago and trusts that for up to a minute (tests/pauseSwitch.test.ts).
    clock.now += 60_000;
    await (await post(idea("A habit tracker two"), { "x-forwarded-for": "198.51.100.7" })).text();
    expect(optionsOf().allowLive).toBe(true);
    expect(optionsOf().reason).toBeUndefined();
  });

  it("shows a typed idea as a simulation, with the paused reason, when paused in memory (no database)", async () => {
    pipeline.live = true;
    await serverState().liveLimiter.setPaused(true);
    await (await post(idea("A habit tracker one"), { "x-forwarded-for": "198.51.100.7" })).text();
    expect(optionsOf()).toEqual(
      expect.objectContaining({ allowLive: false, reason: livePausedReason }),
    );
    await serverState().liveLimiter.setPaused(false);
    await (await post(idea("A habit tracker two"), { "x-forwarded-for": "198.51.100.7" })).text();
    expect(optionsOf().allowLive).toBe(true);
  });

  it("never signs a paused run's files, so a paused run cannot get a hosted link", async () => {
    pipeline.live = true;
    const fake = fakeUpstash();
    const limits = { perHour: 2, perDay: 12 };
    const brake = new FailClosedLiveBrake(new RedisLiveBrake(limits, fake.config), limits);
    await brake.setPaused(true);
    serverState().liveLimiter = brake;
    serverState().shares = new RedisShareStore(fake.config);
    serverState().shareSigner = new HmacShareSigner(async () => Buffer.alloc(32, 5));
    const files = { "index.html": "<!doctype html><html></html>" };
    pipeline.runPipeline.mockImplementation(
      async (_req: string, emit: (e: FoundryEvent) => void) => {
        emit({ type: "files", files });
        emit({ type: "finish", ms: 1, rounds: 1, approved: true });
      },
    );
    const events = await readLines(await post(NICK));
    expect(events.find((e) => e.type === "files")).toEqual({ type: "files", files });
  });

  it("gives each browser on a shared network its own runs, up to the network's hourly cap", async () => {
    pipeline.live = true;
    process.env.FOUNDRY_LIVE_PER_HOUR = "1";
    process.env.FOUNDRY_LIVE_PER_NETWORK_HOUR = "2";
    const wifi = "203.0.113.50";
    await (
      await post(idea("Idea one"), { "x-forwarded-for": wifi, cookie: browser("bob") })
    ).text();
    expect(optionsOf().allowLive).toBe(true);
    await (
      await post(idea("Idea two"), { "x-forwarded-for": wifi, cookie: browser("carol") })
    ).text();
    expect(optionsOf().allowLive).toBe(true);
    await (
      await post(idea("Idea three"), { "x-forwarded-for": wifi, cookie: browser("dave") })
    ).text();
    expect(optionsOf()).toMatchObject({
      allowLive: false,
      reason: expect.stringMatching(/network.*2 live runs this hour/),
    });
  });

  it("gives a browser without an id a cookie, and keeps one it already has", async () => {
    const fresh = await post(idea("Cookie one"), { "x-forwarded-for": "198.51.100.9" });
    await fresh.text();
    expect(fresh.headers.get("set-cookie")).toMatch(
      /^foundry_b=[A-Za-z0-9-]{16,64}; Path=\/api;.*HttpOnly/,
    );
    const known = await post(idea("Cookie two"), {
      "x-forwarded-for": "198.51.100.9",
      cookie: browser("erin"),
    });
    await known.text();
    expect(known.headers.get("set-cookie")).toBeNull();
  });

  it("does not count recorded examples", async () => {
    pipeline.live = true;
    process.env.FOUNDRY_LIVE_PER_HOUR = "1";
    for (let i = 0; i < 3; i++)
      await (await post({ request: "Let users set a due date on tasks" })).text();
    expect((await serverState().liveLimiter.snapshot()).usedToday).toBe(0);
  });
});

describe("POST /api/run cancellation", () => {
  it("aborts the pipeline when the visitor disconnects, and logs the run as cancelled", async () => {
    let seen: AbortSignal | undefined;
    pipeline.runPipeline.mockImplementation(
      async (_r: string, emit: (e: FoundryEvent) => void, opts: { signal: AbortSignal }) => {
        seen = opts.signal;
        emit({ type: "mode", mode: "live" });
        await new Promise((resolve) => opts.signal.addEventListener("abort", resolve));
        throw new Error("cancelled");
      },
    );
    const res = await post(NICK);
    const reader = res.body!.getReader();
    await reader.read(); // first event arrives
    await reader.cancel(); // the visitor leaves
    await vi.waitFor(async () => expect(await serverState().runLog.list()).toHaveLength(1));
    expect(seen?.aborted).toBe(true);
    expect((await serverState().runLog.list())[0].status).toBe("cancelled");
  });
});

describe("POST /api/run signs a finished app so it can get a link", () => {
  const FILES = { "index.html": "<!doctype html><html><body><h1>Hi</h1></body></html>" };
  const filesRun = async (_req: string, emit: (e: FoundryEvent) => void) => {
    emit({ type: "mode", mode: "live" });
    emit({ type: "files", files: FILES });
    emit({ type: "finish", ms: 100, rounds: 1, approved: true });
  };
  const signer = new HmacShareSigner(async () => Buffer.alloc(32, 5));
  const filesEvent = (events: FoundryEvent[]) => events.find((e) => e.type === "files");

  beforeEach(() => {
    pipeline.live = true;
    pipeline.runPipeline.mockImplementation(filesRun);
    serverState().shares = new RedisShareStore(fakeUpstash().config);
    serverState().shareSigner = signer;
  });
  afterEach(() => {
    delete process.env.FOUNDRY_SHARE;
    resetServerState();
  });

  it("adds a signature the link endpoint accepts, to a live run, when links are on", async () => {
    const sent = filesEvent(await readLines(await post(NICK)));
    const sig = sent && "sig" in sent ? sent.sig : undefined;
    expect(sig).toMatch(/^[0-9a-f]{64}$/);
    expect(signer.verify(FILES, sig)).toBe(true);
  });

  it("adds none for a recorded example, which the link endpoint recognises by its content", async () => {
    const events = await readLines(await post({ request: FIXTURE_REQUEST }));
    expect(filesEvent(events)).toEqual({ type: "files", files: FILES });
  });

  it("adds none when live runs are off (a simulation), when there is no database, or when links are off", async () => {
    pipeline.live = false;
    expect(filesEvent(await readLines(await post(NICK)))).toEqual({ type: "files", files: FILES });

    pipeline.live = true;
    serverState().shares = new MemoryShareStore();
    expect(filesEvent(await readLines(await post(NICK)))).toEqual({ type: "files", files: FILES });

    serverState().shares = new RedisShareStore(fakeUpstash().config);
    process.env.FOUNDRY_SHARE = "off";
    expect(filesEvent(await readLines(await post(NICK)))).toEqual({ type: "files", files: FILES });
  });

  it("still streams the run, unsigned, when the signing key cannot be loaded", async () => {
    serverState().shareSigner = new HmacShareSigner(async () => {
      throw new Error("database down");
    });
    const events = await readLines(await post(NICK));
    expect(filesEvent(events)).toEqual({ type: "files", files: FILES });
    expect(events.at(-1)).toMatchObject({ type: "finish", approved: true });
  });

  it("does not hold a run for longer than a moment when the database never answers", async () => {
    serverState().shareSigner = new HmacShareSigner(() => new Promise<Buffer>(() => {}));
    const started = Date.now();
    const events = await readLines(await post(NICK));
    expect(Date.now() - started).toBeLessThan(4000); // about 1.5 s of waiting, never forever
    expect(filesEvent(events)).toEqual({ type: "files", files: FILES });
    expect(events.at(-1)).toMatchObject({ type: "finish", approved: true });
  });
});
