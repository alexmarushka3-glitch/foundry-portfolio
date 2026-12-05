import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as login } from "@/app/api/admin/login/route";
import { GET as stats } from "@/app/api/admin/stats/route";
import {
  ADMIN_SESSION_SECONDS,
  MIN_ADMIN_TOKEN_LENGTH,
  adminEnabled,
  sessionValid,
  sessionValue,
  tokenMatches,
} from "@/lib/server/adminAuth";
import {
  FallbackLoginBrake,
  MemoryLoginBrake,
  RedisLoginBrake,
  createLoginBrake,
  type LoginBrake,
} from "@/lib/server/loginBrake";
import { resetServerState } from "@/lib/server/state";
import { fakeUpstash } from "./fixtures/fakeUpstash";

// Admin sign-in hardening (security pass, December 2026, lead 3): a token short enough to guess must not turn the
// dashboard on, and the limit on sign-in tries must hold across server instances when a database is connected.

describe("admin sign-in (lead 3)", () => {
  const attempt = (token: string, address = "192.0.2.1") =>
    login(
      new Request("http://t/api/admin/login", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": address },
        body: JSON.stringify({ token }),
      }),
    );

  afterEach(() => {
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    vi.unstubAllGlobals();
  });

  it("does not turn the dashboard on for a token short enough to guess", async () => {
    process.env.ADMIN_TOKEN = "a";
    expect(adminEnabled()).toBe(false);
    expect((await attempt("a")).status).not.toBe(200);
  });

  it("keeps an address locked out after a cold start when a database is connected", async () => {
    process.env.ADMIN_TOKEN = "correct horse battery staple";
    const fake = fakeUpstash();
    process.env.KV_REST_API_URL = "https://redis.test";
    process.env.KV_REST_API_TOKEN = "t";
    vi.stubGlobal("fetch", fake.fetchFn);
    resetServerState(); // build the state again, now with the database variables set

    for (let i = 0; i < 5; i++) expect((await attempt("nope")).status).toBe(401);
    expect((await attempt("nope")).status).toBe(429);

    resetServerState(); // a cold start, or the next request landing on another instance
    expect((await attempt("nope")).status).toBe(429);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
});

describe("the minimum admin token length", () => {
  const post = (token: string) =>
    login(
      new Request("http://t/api/admin/login", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.7" },
        body: JSON.stringify({ token }),
      }),
    );
  const getStats = (headers: Record<string, string> = {}) =>
    stats(new Request("http://t/api/admin/stats", { headers }));

  it("is 24 characters: 23 is off and 24 is on", () => {
    expect(MIN_ADMIN_TOKEN_LENGTH).toBe(24);
    process.env.ADMIN_TOKEN = "k".repeat(23);
    expect(adminEnabled()).toBe(false);
    process.env.ADMIN_TOKEN = "k".repeat(24);
    expect(adminEnabled()).toBe(true);
  });

  it("treats a 23-character token exactly like no token: 404 everywhere, no match, no session", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const short = "k".repeat(23);
    // A cookie signed with the short token, as an older version of the site would have issued it.
    const exp = String(Date.now() + ADMIN_SESSION_SECONDS * 1000);
    const mac = createHmac("sha256", short).update(`foundry-admin-session:${exp}`).digest("hex");
    process.env.ADMIN_TOKEN = short;

    expect((await post(short)).status).toBe(404);
    expect((await getStats()).status).toBe(404);
    expect((await getStats({ cookie: `foundry_admin=${exp}.${mac}` })).status).toBe(404);
    expect(tokenMatches(short)).toBe(false);
    expect(sessionValue()).toBeNull();
    expect(sessionValid(`${exp}.${mac}`)).toBe(false);
  });

  it("lets a 24-character token sign in", async () => {
    const token = "k".repeat(24);
    process.env.ADMIN_TOKEN = token;
    const res = await post(token);
    expect(res.status).toBe(200);
    const value = /foundry_admin=([^;]+)/.exec(res.headers.get("set-cookie")!)![1];
    expect((await getStats({ cookie: `foundry_admin=${value}` })).status).toBe(200);
  });

  it("warns once per server instance that the dashboard is off, without any part of the token", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const short = "Zq7-Xw9_Vb3!Lm5"; // 15 characters
    process.env.ADMIN_TOKEN = short;

    expect(adminEnabled()).toBe(false);
    expect(adminEnabled()).toBe(false);
    expect((await post(short)).status).toBe(404);
    expect((await getStats()).status).toBe(404);

    expect(warn).toHaveBeenCalledTimes(1);
    const message = warn.mock.calls[0].map(String).join(" ");
    expect(message).toMatch(/admin dashboard is off/);
    expect(message).toMatch(/ADMIN_TOKEN is shorter than 24 characters/);
    // No piece of the token (any three characters in a row) and not its length.
    for (let i = 0; i + 3 <= short.length; i++)
      expect(message).not.toContain(short.slice(i, i + 3));
    expect(message).not.toMatch(/\b15\b/);
  });

  it("does not warn when no token is set or when the token is long enough", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(adminEnabled()).toBe(false);
    process.env.ADMIN_TOKEN = "k".repeat(24);
    expect(adminEnabled()).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("the sign-in limit", () => {
  const tries = async (brake: LoginBrake, address: string, n: number) => {
    const out: boolean[] = [];
    for (let i = 0; i < n; i++) out.push(await brake.hit(address));
    return out;
  };

  it("in Redis: refuses the 6th try and leaves another address alone", async () => {
    const fake = fakeUpstash();
    const brake = new RedisLoginBrake(fake.config);
    expect(await tries(brake, "192.0.2.1", 6)).toEqual([true, true, true, true, true, false]);
    expect(await brake.hit("192.0.2.2")).toBe(true);
    // a second instance sharing the database sees the same count
    expect(await new RedisLoginBrake(fake.config).hit("192.0.2.1")).toBe(false);
  });

  it("in Redis: counts and sets the 15-minute expiry in one transaction, under a hashed key", async () => {
    const fake = fakeUpstash();
    await new RedisLoginBrake(fake.config).hit("192.0.2.1");
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].url).toMatch(/\/multi-exec$/);
    const [[incr, key], expire] = fake.calls[0].commands;
    expect(incr).toBe("INCR");
    expect(key).toMatch(/^foundry:login:[0-9a-f]{16}$/);
    expect(String(key)).not.toContain("192.0.2.1");
    expect(expire).toEqual(["EXPIRE", key, 900, "NX"]);
    expect(fake.ttls.get(String(key))).toBe(900);
  });

  it("falls back to memory when the database errors, warns, and still limits", async () => {
    const warn = vi.fn();
    const down: LoginBrake = {
      hit: async () => {
        throw new Error("down");
      },
    };
    const brake = new FallbackLoginBrake(down, new MemoryLoginBrake(), warn);
    expect(await tries(brake, "192.0.2.1", 6)).toEqual([true, true, true, true, true, false]);
    expect(await brake.hit("192.0.2.2")).toBe(true);
    expect(warn).toHaveBeenCalled();
    expect(warn.mock.calls[0][0]).toMatch(/login brake/);
    expect(warn.mock.calls[0][0]).not.toContain("192.0.2.1");
  });

  it("keeps a locked-out address locked out when the database then stops answering", async () => {
    const fake = fakeUpstash();
    let up = true;
    const fetchFn = (async (...args: Parameters<typeof fetch>) => {
      if (!up) throw new Error("database unreachable");
      return fake.fetchFn(...args);
    }) as typeof fetch;
    const brake = new FallbackLoginBrake(
      new RedisLoginBrake({ ...fake.config, fetchFn }),
      new MemoryLoginBrake(),
      () => {},
    );
    expect(await tries(brake, "192.0.2.1", 6)).toEqual([true, true, true, true, true, false]);
    up = false;
    expect(await brake.hit("192.0.2.1")).toBe(false);
    expect(await brake.hit("192.0.2.3")).toBe(true); // the owner on another address can still sign in
  });

  it("through the route: a database error still answers and still locks out after five tries", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    process.env.ADMIN_TOKEN = "correct horse battery staple";
    process.env.KV_REST_API_URL = "https://redis.test";
    process.env.KV_REST_API_TOKEN = "t";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 500 })),
    );
    resetServerState();
    const attempt = (token: string, address: string) =>
      login(
        new Request("http://t/api/admin/login", {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": address },
          body: JSON.stringify({ token }),
        }),
      );
    for (let i = 0; i < 5; i++) expect((await attempt("nope", "192.0.2.1")).status).toBe(401);
    expect((await attempt("nope", "192.0.2.1")).status).toBe(429);
    // the owner is not locked out by the outage
    expect((await attempt("correct horse battery staple", "192.0.2.9")).status).toBe(200);
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    vi.unstubAllGlobals();
  });

  it("with no database configured: uses memory and still limits", async () => {
    const brake = createLoginBrake({});
    expect(brake).toBeInstanceOf(MemoryLoginBrake);
    expect(await tries(brake, "192.0.2.1", 6)).toEqual([true, true, true, true, true, false]);
    expect(await brake.hit("192.0.2.2")).toBe(true);
    expect(
      createLoginBrake({ KV_REST_API_URL: "https://redis.test", KV_REST_API_TOKEN: "t" }),
    ).toBeInstanceOf(FallbackLoginBrake);
  });

  it("in memory: the lock ends after 15 minutes", async () => {
    let now = 1_800_000_000_000;
    const brake = new MemoryLoginBrake(() => now);
    expect(await tries(brake, "192.0.2.1", 6)).toEqual([true, true, true, true, true, false]);
    now += 15 * 60_000;
    expect(await brake.hit("192.0.2.1")).toBe(true);
  });
});
