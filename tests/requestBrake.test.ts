import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FoundryEvent } from "@/lib/types";

const pipeline = vi.hoisted(() => ({ runPipeline: vi.fn() }));
vi.mock("@/lib/pipeline", () => ({
  runPipeline: pipeline.runPipeline,
  liveConfigured: () => true,
}));
vi.mock("@/lib/liveRecordings.json", async () => {
  const { fixtureRecording } = await import("./fixtures/liveRecording");
  return { default: { recordings: [fixtureRecording()] } };
});

import { POST as run } from "@/app/api/run/route";
import { POST as share } from "@/app/api/share/route";
import { FailClosedLiveBrake, RedisLiveBrake } from "@/lib/server/liveBrake";
import { limiterFull } from "@/lib/server/rateLimit";
import {
  RUN_REQUESTS_PER_WINDOW,
  RUN_REQUESTS_WINDOW_MS,
  RequestBrake,
  SHARE_REQUESTS_PER_WINDOW,
  SHARE_REQUESTS_WINDOW_MS,
  tooManyLinkRequests,
  tooManyRuns,
} from "@/lib/server/requestBrake";
import { FallbackRunStore, RedisRunStore } from "@/lib/server/runStore";
import { RedisShareBrake, linksBusy } from "@/lib/server/shareBrake";
import { HmacShareSigner } from "@/lib/server/shareSigner";
import { RedisShareStore } from "@/lib/server/shareStore";
import { resetServerState, serverState } from "@/lib/server/state";
import { fakeUpstash } from "./fixtures/fakeUpstash";
import { FIXTURE_REQUEST } from "./fixtures/liveRecording";

// Review of the December 2026 security pass: one client hammering POST /api/run with a typed idea, or POST /api/share,
// cost database commands on every request. Each route now counts requests per address in this instance's memory
// first, and past the limit answers without any database work.

let fake: ReturnType<typeof fakeUpstash>;
let t: number;
beforeEach(() => {
  resetServerState();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  fake = fakeUpstash();
  t = Date.UTC(2026, 11, 6, 12);
  pipeline.runPipeline.mockReset();
  pipeline.runPipeline.mockImplementation(async (_r: string, emit: (e: FoundryEvent) => void) => {
    emit({ type: "finish", ms: 1, rounds: 1, approved: true });
  });
});
afterEach(() => vi.restoreAllMocks());

describe("the limits", () => {
  it("are 30 run requests and 10 link requests per address per 10 minutes", () => {
    expect(RUN_REQUESTS_PER_WINDOW).toBe(30);
    expect(RUN_REQUESTS_WINDOW_MS).toBe(600_000);
    expect(SHARE_REQUESTS_PER_WINDOW).toBe(10);
    expect(SHARE_REQUESTS_WINDOW_MS).toBe(600_000);
  });

  it("the run refusal says the run is a simulation", () => {
    expect(tooManyRuns).toBe(
      "Too many runs from your network just now, so this one is a simulation.",
    );
  });
});

describe("POST /api/run with a typed idea, hammered from one address", () => {
  const limits = { perHour: 2, perDay: 12 };
  beforeEach(() => {
    const state = serverState();
    state.liveLimiter = new FailClosedLiveBrake(
      new RedisLiveBrake(limits, fake.config, () => t),
      limits,
      () => {},
      () => t,
    );
    state.runLog = new FallbackRunStore(new RedisRunStore(fake.config), () => {});
    state.runRequests = new RequestBrake(RUN_REQUESTS_PER_WINDOW, RUN_REQUESTS_WINDOW_MS, () => t);
  });

  const post = async (body: unknown, address = "203.0.113.9") => {
    const res = await run(
      new Request("http://test/api/run", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": address },
        body: JSON.stringify(body),
      }),
    );
    await res.text(); // the stream ends after the run log is written
    return res;
  };
  const idea = { idea: "A tip calculator for friends" };
  const lastOptions = () =>
    pipeline.runPipeline.mock.calls.at(-1)?.[2] as { allowLive: boolean; reason?: string };

  it("stops costing database calls after the limit, and the visitor gets the labelled simulation", async () => {
    for (let i = 0; i < RUN_REQUESTS_PER_WINDOW; i++) {
      const before = fake.calls.length;
      await post(idea);
      expect(fake.calls.length).toBeGreaterThan(before);
    }
    const spent = fake.calls.length;
    for (let i = 0; i < 20; i++) {
      const res = await post(idea);
      expect(res.status).toBe(200);
      expect(lastOptions()).toMatchObject({ allowLive: false, reason: tooManyRuns });
    }
    expect(fake.calls).toHaveLength(spent); // no brake counters, no run-log write
  });

  it("another address is unaffected, recorded examples are unaffected and uncounted, and the window frees up", async () => {
    // Replays first: they do not count against the limit, however many there are.
    for (let i = 0; i < RUN_REQUESTS_PER_WINDOW + 5; i++) await post({ request: FIXTURE_REQUEST });
    for (let i = 0; i < RUN_REQUESTS_PER_WINDOW + 1; i++) await post(idea);
    expect(lastOptions().reason).toBe(tooManyRuns);

    let before = fake.calls.length;
    await post(idea, "203.0.113.10");
    expect(lastOptions().reason).not.toBe(tooManyRuns);
    expect(fake.calls.length).toBeGreaterThan(before);

    before = fake.calls.length;
    await post({ request: FIXTURE_REQUEST }); // the hammering address can still watch a replay
    expect(lastOptions()).toMatchObject({ allowLive: true, reason: undefined });
    expect(fake.calls).toHaveLength(before + 1); // logged as today

    t += RUN_REQUESTS_WINDOW_MS + 1;
    before = fake.calls.length;
    await post(idea);
    expect(lastOptions().reason).not.toBe(tooManyRuns);
    expect(fake.calls.length).toBeGreaterThan(before);
  });

  it("without a database there is no quota to protect, so typed ideas are not limited", async () => {
    resetServerState(); // a fresh state with no database connected: the run log is in memory
    expect(serverState().runLog.persistent).toBe(false);
    for (let i = 0; i < RUN_REQUESTS_PER_WINDOW + 10; i++) {
      await post(idea);
      expect(lastOptions().reason).not.toBe(tooManyRuns);
    }
  });

  it("a full counter refuses an address it does not know, with no database call", async () => {
    serverState().runRequests = new RequestBrake(
      RUN_REQUESTS_PER_WINDOW,
      RUN_REQUESTS_WINDOW_MS,
      () => t,
      { maxKeys: 1 },
    );
    await post(idea);
    const before = fake.calls.length;
    await post(idea, "203.0.113.10");
    expect(lastOptions()).toMatchObject({ allowLive: false, reason: limiterFull });
    expect(fake.calls).toHaveLength(before);
  });
});

describe("POST /api/share, hammered from one address", () => {
  const APP =
    "<!doctype html><html><head><title>Tip</title></head><body><h1>Tip</h1></body></html>";
  const signer = new HmacShareSigner(async () => Buffer.alloc(32, 7));
  beforeEach(async () => {
    const state = serverState();
    state.shares = new RedisShareStore(fake.config);
    state.shareBrake = new RedisShareBrake({ perHour: 3, perDay: 100 }, fake.config, () => t);
    state.shareSigner = signer;
    state.shareRequests = new RequestBrake(
      SHARE_REQUESTS_PER_WINDOW,
      SHARE_REQUESTS_WINDOW_MS,
      () => t,
    );
    await signer.prepare();
  });

  const post = (address = "203.0.113.5") => {
    const files = { "index.html": APP };
    return share(
      new Request("https://foundry.example/api/share", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": address },
        body: JSON.stringify({ files, sig: signer.sign(files) }),
      }),
    );
  };

  it("stops costing database calls after the limit, and is still answered 429 in plain words", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < SHARE_REQUESTS_PER_WINDOW; i++) statuses.push((await post()).status);
    expect(statuses.slice(0, 4)).toEqual([200, 200, 200, 429]); // the share brake itself, as today
    const spent = fake.calls.length;
    for (let i = 0; i < 20; i++) {
      const res = await post();
      expect(res.status).toBe(429);
      expect(await res.json()).toEqual({ error: tooManyLinkRequests });
    }
    expect(tooManyLinkRequests).toMatch(/Save the web app/);
    expect(fake.calls).toHaveLength(spent);

    expect((await post("203.0.113.6")).status).toBe(200); // another address is unaffected
    t += SHARE_REQUESTS_WINDOW_MS + 1;
    const before = fake.calls.length;
    await post();
    expect(fake.calls.length).toBeGreaterThan(before); // the window freed up: the share brake is asked again
  });

  it("requests with a wrong signature are counted too, so a loop of them stops reaching the signing key", async () => {
    const files = { "index.html": APP };
    const forged = (address = "203.0.113.7") =>
      share(
        new Request("https://foundry.example/api/share", {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": address },
          body: JSON.stringify({ files, sig: "not-a-real-signature" }),
        }),
      );
    const refresh = vi.spyOn(signer, "refresh");
    const statuses: number[] = [];
    for (let i = 0; i < SHARE_REQUESTS_PER_WINDOW; i++) statuses.push((await forged()).status);
    expect(new Set(statuses)).toEqual(new Set([403])); // refused for the signature, and each one counted
    const asked = refresh.mock.calls.length;
    for (let i = 0; i < 20; i++) {
      const res = await forged();
      expect(res.status).toBe(429);
      expect(await res.json()).toEqual({ error: tooManyLinkRequests });
    }
    expect(refresh.mock.calls.length).toBe(asked); // past the limit the signing key is not looked up again
    refresh.mockRestore();
  });

  it("a full counter refuses an address it does not know, with no database call", async () => {
    serverState().shareRequests = new RequestBrake(
      SHARE_REQUESTS_PER_WINDOW,
      SHARE_REQUESTS_WINDOW_MS,
      () => t,
      { maxKeys: 1 },
    );
    expect((await post()).status).toBe(200);
    const before = fake.calls.length;
    const res = await post("203.0.113.6");
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: linksBusy });
    expect(fake.calls).toHaveLength(before);
  });
});
