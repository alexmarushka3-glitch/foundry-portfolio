import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as actions } from "@/app/api/admin/actions/route";
import { POST as login } from "@/app/api/admin/login/route";
import { GET as stats } from "@/app/api/admin/stats/route";
import { cookieFromHeader, sessionValid, sessionValue, tokenMatches } from "@/lib/server/adminAuth";
import { FailClosedLiveBrake, RedisLiveBrake } from "@/lib/server/liveBrake";
import { serverState } from "@/lib/server/state";

const TOKEN = "correct horse battery staple";

beforeEach(() => {
  process.env.ADMIN_TOKEN = TOKEN;
});

const json = (body: unknown, headers: Record<string, string> = {}) => ({
  method: "POST",
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});
const asAdmin = () => ({ cookie: `foundry_admin=${sessionValue()}` });

describe("admin auth helpers", () => {
  it("matches only the exact token, and nothing when no token is set", () => {
    expect(tokenMatches(TOKEN)).toBe(true);
    expect(tokenMatches(TOKEN + "x")).toBe(false);
    expect(tokenMatches("")).toBe(false);
    delete process.env.ADMIN_TOKEN;
    expect(tokenMatches("")).toBe(false);
    expect(sessionValue()).toBeNull();
  });

  it("accepts only the session value derived from the current token", () => {
    const value = sessionValue()!;
    expect(sessionValid(value)).toBe(true);
    expect(sessionValid(value.slice(0, -1) + (value.endsWith("a") ? "b" : "a"))).toBe(false);
    expect(sessionValid(undefined)).toBe(false);
    process.env.ADMIN_TOKEN = "rotated horse battery staple"; // long enough to count as a token
    expect(sessionValid(value)).toBe(false); // changing the token signs everyone out
  });

  it("reads a cookie out of a header", () => {
    expect(cookieFromHeader("a=1; foundry_admin=abc=; b=2")).toBe("abc=");
    expect(cookieFromHeader(null)).toBeUndefined();
  });
});

describe("POST /api/admin/login", () => {
  it("is a 404 when no admin token is configured", async () => {
    delete process.env.ADMIN_TOKEN;
    expect(
      (await login(new Request("http://t/api/admin/login", json({ token: "x" })))).status,
    ).toBe(404);
  });

  it("sets an HTTP-only strict cookie for the right token", async () => {
    const res = await login(new Request("http://t/api/admin/login", json({ token: TOKEN })));
    expect(res.status).toBe(200);
    const cookie = res.headers.get("set-cookie")!;
    const value = /foundry_admin=([^;]+)/.exec(cookie)![1];
    expect(sessionValid(value)).toBe(true);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
  });

  it("refuses a wrong token and locks the address out after five tries", async () => {
    const attempt = () =>
      login(
        new Request(
          "http://t/api/admin/login",
          json({ token: "nope" }, { "x-forwarded-for": "192.0.2.1" }),
        ),
      );
    for (let i = 0; i < 5; i++) expect((await attempt()).status).toBe(401);
    expect((await attempt()).status).toBe(429);
    // even the right token is refused while locked out
    const right = await login(
      new Request(
        "http://t/api/admin/login",
        json({ token: TOKEN }, { "x-forwarded-for": "192.0.2.1" }),
      ),
    );
    expect(right.status).toBe(429);
  });
});

describe("GET /api/admin/stats", () => {
  const get = (headers: Record<string, string> = {}) =>
    stats(new Request("http://t/api/admin/stats", { headers }));

  it("is hidden when disabled and closed to anyone not signed in", async () => {
    expect((await get()).status).toBe(401);
    expect((await get({ cookie: "foundry_admin=wrong" })).status).toBe(401);
    delete process.env.ADMIN_TOKEN;
    expect((await get()).status).toBe(404);
  });

  it("returns the log and the server settings to a signed-in admin", async () => {
    const res = await get(asAdmin());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.runs).toEqual([]);
    expect(body.server.limits).toMatchObject({ perHour: 2, perDay: 12, usedToday: 0 });
    expect(body.recorded).toHaveLength(3);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("POST /api/admin/actions", () => {
  const act = (action: unknown, headers = asAdmin()) =>
    actions(new Request("http://t/api/admin/actions", json({ action }, headers)));

  it("requires a signed-in admin and a known action", async () => {
    expect((await act("pause-live", {} as never)).status).toBe(401);
    expect((await act("delete-everything")).status).toBe(400);
  });

  it("pauses and resumes live runs", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-test";
    let body = await (await act("pause-live")).json();
    expect(body.server).toMatchObject({
      livePaused: true,
      liveEnabled: false,
      liveConfigured: true,
    });
    body = await (await act("resume-live")).json();
    expect(body.server).toMatchObject({ livePaused: false, liveEnabled: true });
  });

  it("resets visitor limits and clears the log", async () => {
    const state = serverState();
    await state.liveLimiter.check("a");
    await state.runLog.add({
      id: "1",
      at: 1,
      request: "x",
      mode: "live",
      status: "approved",
      ms: 1,
      rounds: 1,
      costUsd: 0,
      inputTokens: 0,
      outputTokens: 0,
      agentMs: {},
      visitor: "v",
    });
    const reset = await (await act("reset-limits")).json();
    expect(reset.server.limits.usedToday).toBe(0);
    expect(reset.actionFailed).toBeUndefined();
    expect((await (await act("clear-log")).json()).runs).toEqual([]);
  });

  it("still builds the overview, and answers a limits reset, while the live brake's database is down", async () => {
    const limits = { perHour: 2, perNetworkHour: 6, perDay: 12 };
    const warn = vi.fn();
    serverState().liveLimiter = new FailClosedLiveBrake(
      new RedisLiveBrake(limits, {
        url: "https://redis.test",
        token: "t",
        fetchFn: (async () => {
          throw new Error("database unreachable");
        }) as unknown as typeof fetch,
      }),
      limits,
      warn,
    );
    const overview = await stats(new Request("http://t/api/admin/stats", { headers: asAdmin() }));
    expect(overview.status).toBe(200);
    expect((await overview.json()).server.limits).toMatchObject({
      perHour: 2,
      perNetworkHour: 6,
      perDay: 12,
      usedToday: 0,
      visitorsTracked: 0,
      countsUnreadable: true,
    });
    const reset = await act("reset-limits");
    expect(reset.status).toBe(200);
    const body = await reset.json();
    expect(body.server.limits.countsUnreadable).toBe(true);
    // The admin is told nothing was reset, instead of a silent success.
    expect(body.actionFailed).toMatch(/^The visitor limits may not have been reset/);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/live brake: reset failed/));
    // No check has failed on this instance yet, so the overview does not claim runs are being refused.
    expect(body.server.limits.lastCheckFailedAt).toBeUndefined();
    const before = Date.now();
    await serverState().liveLimiter.check("203.0.113.7", "b1");
    const after = await (
      await stats(new Request("http://t/api/admin/stats", { headers: asAdmin() }))
    ).json();
    expect(after.server.limits.lastCheckFailedAt).toBeGreaterThanOrEqual(before);
    // A pause is kept in the same database, so it is reported as not stored (see tests/pauseSwitch.test.ts),
    // and never with the reset's message.
    const pause = await (await act("pause-live")).json();
    expect(pause.actionFailed).toMatch(/^The pause could not be confirmed/);
    // Not known, so not a made-up "false".
    expect(pause.server.livePaused).toBeNull();
    // Clearing the log is not the brake's business: no failure is reported for it.
    expect((await (await act("clear-log")).json()).actionFailed).toBeUndefined();
  });
});

describe("/api/admin/snapshot", async () => {
  const build = vi.hoisted(() => ({ fn: vi.fn(), building: false }));
  vi.doMock("@/lib/pipeline/snapshotBuild", () => ({
    buildSandboxSnapshot: build.fn,
    snapshotBuilding: () => build.building,
  }));
  const { GET: snapGet, POST: snapPost } = await import("@/app/api/admin/snapshot/route");
  const req = (method: string, headers: Record<string, string> = {}) =>
    new Request("http://t/api/admin/snapshot", { method, headers });

  beforeEach(() => {
    build.fn.mockReset();
    build.building = false;
  });

  it("is hidden without an admin token and closed to anyone not signed in", async () => {
    expect((await snapPost(req("POST"))).status).toBe(401);
    expect((await snapGet(req("GET"))).status).toBe(401);
    delete process.env.ADMIN_TOKEN;
    expect((await snapPost(req("POST", asAdmin()))).status).toBe(404);
    expect(build.fn).not.toHaveBeenCalled();
  });

  it("builds on request from a signed-in admin and returns the id", async () => {
    build.fn.mockResolvedValue({
      snapshotId: "snap_abc",
      commit: "2242a8f",
      seconds: 31,
      steps: [],
    });
    const res = await snapPost(req("POST", asAdmin()));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ snapshotId: "snap_abc" });
  });

  it("refuses a second build while one is running, and reports a failed build without leaking internals", async () => {
    build.building = true;
    expect((await snapPost(req("POST", asAdmin()))).status).toBe(409);
    expect(build.fn).not.toHaveBeenCalled();
    build.building = false;
    vi.spyOn(console, "error").mockImplementation(() => {});
    build.fn.mockRejectedValue(new Error("chromium failed: boom"));
    const res = await snapPost(req("POST", asAdmin()));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/build failed/);
  });

  it("says whether a snapshot id is set, but never shows it", async () => {
    process.env.FOUNDRY_SANDBOX_SNAPSHOT = "snap_secretish";
    const res = await snapGet(req("GET", asAdmin()));
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ configured: true, building: false });
    expect(text).not.toContain("snap_secretish");
    delete process.env.FOUNDRY_SANDBOX_SNAPSHOT;
  });
});

describe("/api/admin/share (take a hosted app link down)", async () => {
  const { POST: removeLink } = await import("@/app/api/admin/share/route");
  const { MemoryShareStore, shareIdFrom } = await import("@/lib/server/shareStore");
  const ID = "A".repeat(22);
  const req = (body: unknown, headers: Record<string, string> = {}) =>
    removeLink(new Request("http://t/api/admin/share", json(body, headers)));

  it("is hidden without an admin token and closed to anyone not signed in", async () => {
    expect((await req({ link: ID })).status).toBe(401);
    delete process.env.ADMIN_TOKEN;
    expect((await req({ link: ID }, asAdmin())).status).toBe(404);
  });

  it("finds the id in a pasted link or a bare id, and nothing else", () => {
    expect(shareIdFrom(`https://foundry-portfolio.vercel.app/a/${ID}`)).toBe(ID);
    expect(shareIdFrom(`https://x.test/a/${ID}?x=1`)).toBe(ID);
    expect(shareIdFrom(`  ${ID}  `)).toBe(ID);
    expect(shareIdFrom("https://x.test/a/short")).toBeNull();
    expect(shareIdFrom("https://x.test/other")).toBeNull();
    expect(shareIdFrom(42)).toBeNull();
  });

  it("removes a saved app and says so, then says there was nothing the second time", async () => {
    const state = serverState();
    state.shares = new MemoryShareStore();
    await state.shares.put(ID, "<!doctype html><html></html>");
    const url = `https://x.test/a/${ID}`;
    expect(await (await req({ link: url }, asAdmin())).json()).toEqual({ removed: true });
    expect(await state.shares.get(ID)).toBeNull();
    expect(await (await req({ link: url }, asAdmin())).json()).toEqual({ removed: false });
  });

  it("refuses something that is not a link from this site", async () => {
    expect((await req({ link: "hello" }, asAdmin())).status).toBe(400);
    expect((await req({}, asAdmin())).status).toBe(400);
  });
});
