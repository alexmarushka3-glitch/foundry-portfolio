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
  DATABASE_REST_MS,
  MemoryLoginBrake,
  REFUSAL_MEMORY_MS,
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
    vi.spyOn(console, "warn").mockImplementation(() => {});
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
    vi.spyOn(console, "warn").mockImplementation(() => {});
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
    // The real rule: spaces (or a line break) around the value are not counted.
    expect(message).toMatch(/not counting spaces around it/);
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
      clear: async () => {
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

describe("admin sign-in: more security checks", () => {
  const LONG = "correct horse battery staple";
  const post = (
    body: unknown,
    headers: Record<string, string> = { "x-forwarded-for": "192.0.2.50" },
    raw = false,
  ) =>
    login(
      new Request("http://t/api/admin/login", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: raw ? (body as string) : JSON.stringify(body),
      }),
    );
  const get = (
    path: string,
    mod: { GET: (r: Request) => Promise<Response> },
    headers: Record<string, string> = {},
  ) => mod.GET(new Request(`http://t${path}`, { headers }));
  const send = (
    path: string,
    mod: { POST: (r: Request) => Promise<Response> },
    headers: Record<string, string> = {},
  ) =>
    mod.POST(
      new Request(`http://t${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: "{}",
      }),
    );

  it("every admin route except logout answers 404 (never 401 or 200) with a short token, even with a valid-looking cookie", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const actions = await import("@/app/api/admin/actions/route");
    const share = await import("@/app/api/admin/share/route");
    const snapshot = await import("@/app/api/admin/snapshot/route");
    const statsMod = await import("@/app/api/admin/stats/route");
    process.env.ADMIN_TOKEN = "k".repeat(23);
    const cookie = { cookie: "foundry_admin=123.abc" };
    const results = [
      (await send("/api/admin/actions", actions, cookie)).status,
      (await send("/api/admin/share", share, cookie)).status,
      (await send("/api/admin/snapshot", snapshot, cookie)).status,
      (await get("/api/admin/snapshot", snapshot, cookie)).status,
      (await get("/api/admin/stats", statsMod, cookie)).status,
      (await post({ token: "k".repeat(23) })).status,
    ];
    expect(results).toEqual([404, 404, 404, 404, 404, 404]);
  });

  it("a session made under a long token stops working when the token becomes short or different", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    process.env.ADMIN_TOKEN = LONG;
    const value = sessionValue()!;
    const cookie = { cookie: `foundry_admin=${value}` };
    expect((await get("/api/admin/stats", stats_(), cookie)).status).toBe(200);
    process.env.ADMIN_TOKEN = "short";
    expect((await get("/api/admin/stats", stats_(), cookie)).status).toBe(404);
    process.env.ADMIN_TOKEN = "a different long token 123456";
    expect((await get("/api/admin/stats", stats_(), cookie)).status).toBe(401);
  });
  function stats_() {
    return { GET: stats };
  }

  // The rule: the stored token is trimmed once, and that trimmed value is the token everywhere (length rule,
  // comparison, cookie signature). What is typed in the form is never trimmed: it must equal the trimmed token exactly.
  it("a token stored with a trailing line break accepts the bare value typed in the form", async () => {
    const bare = "k".repeat(24);
    for (const [i, stored] of [`${bare}\n`, `${bare}\r\n`].entries()) {
      process.env.ADMIN_TOKEN = stored;
      expect(adminEnabled()).toBe(true);
      expect(tokenMatches(bare)).toBe(true);
      const res = await post({ token: bare }, { "x-forwarded-for": `192.0.2.${70 + i}` });
      expect(res.status).toBe(200);
      const value = /foundry_admin=([^;]+)/.exec(res.headers.get("set-cookie")!)![1];
      expect(
        (await get("/api/admin/stats", stats_(), { cookie: `foundry_admin=${value}` })).status,
      ).toBe(200);
    }
  });

  it("a token stored with surrounding spaces accepts the bare value typed in the form", async () => {
    const bare = "k".repeat(24);
    process.env.ADMIN_TOKEN = `  ${bare} \t`;
    expect(adminEnabled()).toBe(true);
    expect((await post({ token: bare })).status).toBe(200);
  });

  it("signs the cookie with the trimmed token, so tidying the stored value does not sign anyone out", () => {
    const bare = "k".repeat(24);
    process.env.ADMIN_TOKEN = ` ${bare}\n`;
    const value = sessionValue()!;
    const [exp, mac] = value.split(".");
    expect(mac).toBe(
      createHmac("sha256", bare).update(`foundry-admin-session:${exp}`).digest("hex"),
    );
    process.env.ADMIN_TOKEN = bare;
    expect(sessionValid(value)).toBe(true);
  });

  it("compares the typed value exactly: extra spaces or a line break typed in the form are not accepted", async () => {
    const bare = "k".repeat(24);
    process.env.ADMIN_TOKEN = ` ${bare} `;
    // Not even the stored value as it was saved: the token is the trimmed one.
    for (const typed of [` ${bare} `, `${bare} `, ` ${bare}`, `${bare}\n`]) {
      expect(tokenMatches(typed)).toBe(false);
      expect((await post({ token: typed })).status).toBe(401);
    }
    expect((await post({ token: bare })).status).toBe(200);
  });

  it("spaces inside a token are part of it", async () => {
    process.env.ADMIN_TOKEN = `${LONG}\n`;
    expect((await post({ token: LONG.replace(/ /g, "") })).status).toBe(401);
    expect((await post({ token: LONG })).status).toBe(200);
  });

  it("spaces around a token do not count towards the minimum length", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    process.env.ADMIN_TOKEN = ` ${"k".repeat(22)} `; // 24 characters, 22 without the spaces
    expect(adminEnabled()).toBe(false);
  });

  it("a token of only whitespace does not turn the dashboard on", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    process.env.ADMIN_TOKEN = " ".repeat(30);
    expect(adminEnabled()).toBe(false);
  });

  it("through the route: addresses are counted separately and a header-name case change does not help", async () => {
    process.env.ADMIN_TOKEN = LONG;
    const a = { "x-forwarded-for": "192.0.2.60" };
    for (let i = 0; i < 5; i++) expect((await post({ token: "x" }, a)).status).toBe(401);
    expect((await post({ token: "x" }, a)).status).toBe(429);
    expect((await post({ token: "x" }, { "X-Forwarded-For": "192.0.2.60" })).status).toBe(429);
    expect((await post({ token: "x" }, { "x-forwarded-for": "  192.0.2.60  " })).status).toBe(429);
    expect((await post({ token: "x" }, { "x-forwarded-for": "192.0.2.60, 10.0.0.1" })).status).toBe(
      429,
    );
    expect((await post({ token: "x" }, { "x-forwarded-for": "192.0.2.61" })).status).toBe(401);
  });

  it("the same IPv6 address in upper or lower case shares one count", async () => {
    process.env.ADMIN_TOKEN = LONG;
    for (let i = 0; i < 5; i++)
      expect((await post({ token: "x" }, { "x-forwarded-for": "2001:db8::abcd" })).status).toBe(
        401,
      );
    expect((await post({ token: "x" }, { "x-forwarded-for": "2001:DB8::ABCD" })).status).toBe(429);
  });

  it("with no address header, tries share one bucket and are still limited", async () => {
    process.env.ADMIN_TOKEN = LONG;
    for (let i = 0; i < 5; i++) expect((await post({ token: "x" }, {})).status).toBe(401);
    expect((await post({ token: "x" }, {})).status).toBe(429);
  });

  it("the 429 comes before the body is read and says nothing about the token", async () => {
    process.env.ADMIN_TOKEN = LONG;
    for (let i = 0; i < 5; i++) await post({ token: "x" });
    const wrong = await post({ token: "x" });
    const right = await post({ token: LONG });
    const broken = await post("{not json", undefined, true);
    for (const r of [wrong, right, broken]) expect(r.status).toBe(429);
    const bodies = await Promise.all([wrong, right, broken].map((r) => r.text()));
    expect(new Set(bodies).size).toBe(1);
    expect(right.headers.get("set-cookie")).toBeNull();
  });

  // The rule since the December 2026 review: only failed tries add up to a lockout. A successful sign-in clears
  // that address's count. (Before, a successful sign-in counted as a try and cleared nothing, so the owner could
  // lock themselves out by signing in.)
  it("a successful sign-in clears the count: only failed tries add up to a lockout", async () => {
    process.env.ADMIN_TOKEN = LONG;
    for (let i = 0; i < 4; i++) expect((await post({ token: "x" })).status).toBe(401);
    expect((await post({ token: LONG })).status).toBe(200);
    for (let i = 0; i < 5; i++) expect((await post({ token: "x" })).status).toBe(401);
    expect((await post({ token: "x" })).status).toBe(429);
  });

  it("signing in again and again never locks the owner out", async () => {
    process.env.ADMIN_TOKEN = LONG;
    for (let i = 0; i < 12; i++) expect((await post({ token: LONG })).status).toBe(200);
  });

  it("a locked-out address with the right token still gets 429, and that does not clear the lock", async () => {
    process.env.ADMIN_TOKEN = LONG;
    for (let i = 0; i < 5; i++) expect((await post({ token: "x" })).status).toBe(401);
    for (let i = 0; i < 2; i++) {
      const right = await post({ token: LONG });
      expect(right.status).toBe(429);
      expect(right.headers.get("set-cookie")).toBeNull();
    }
    expect((await post({ token: "x" })).status).toBe(429);
  });

  it("a successful sign-in clears only its own address", async () => {
    process.env.ADMIN_TOKEN = LONG;
    const other = { "x-forwarded-for": "192.0.2.51" };
    for (let i = 0; i < 5; i++) expect((await post({ token: "x" }, other)).status).toBe(401);
    expect((await post({ token: LONG })).status).toBe(200);
    expect((await post({ token: LONG }, other)).status).toBe(429);
  });

  describe("with a database connected", () => {
    const connect = (fetchFn: typeof fetch) => {
      process.env.ADMIN_TOKEN = LONG;
      process.env.KV_REST_API_URL = "https://redis.test";
      process.env.KV_REST_API_TOKEN = "t";
      vi.stubGlobal("fetch", fetchFn);
      resetServerState(); // build the state again, now with the database variables set
    };

    it("a successful sign-in deletes the count in the database, for every instance", async () => {
      const fake = fakeUpstash();
      connect(fake.fetchFn as unknown as typeof fetch);
      for (let i = 0; i < 4; i++) expect((await post({ token: "x" })).status).toBe(401);
      expect(fake.data.size).toBe(1);
      expect((await post({ token: LONG })).status).toBe(200);
      expect(fake.data.size).toBe(0);
      expect(fake.calls.at(-1)!.commands).toEqual([
        ["DEL", expect.stringMatching(/^foundry:login:[0-9a-f]{16}$/)],
      ]);

      resetServerState(); // the next request lands on another instance
      for (let i = 0; i < 5; i++) expect((await post({ token: "x" })).status).toBe(401);
      expect((await post({ token: "x" })).status).toBe(429);
    });

    it("a database error while clearing does not fail the sign-in: it warns and clears this instance's count", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const fake = fakeUpstash();
      let failDel = true;
      connect((async (...args: Parameters<typeof fetch>) => {
        if (failDel && String(args[1]?.body).includes('"DEL"'))
          throw new Error("database unreachable");
        return fake.fetchFn(...(args as Parameters<typeof fake.fetchFn>));
      }) as typeof fetch);
      for (let i = 0; i < 4; i++) expect((await post({ token: "x" })).status).toBe(401);
      const res = await post({ token: LONG });
      expect(res.status).toBe(200);
      expect(res.headers.get("set-cookie")).toMatch(/foundry_admin=/);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toMatch(/login brake: clear failed/);
      expect(String(warn.mock.calls[0][0])).not.toContain("192.0.2.50");
      expect(String(warn.mock.calls[0][0])).not.toContain(LONG);
      // The database still holds the five tries, so the next try is refused there, but this instance's own count
      // was cleared: the refusal came from the database, not from memory.
      const before = fake.calls.length;
      expect((await post({ token: "x" })).status).toBe(429);
      expect(fake.calls.length).toBe(before + 1);
      failDel = false;
    });
  });

  it("in Redis: tries made while locked out do not push the 15-minute expiry later", async () => {
    const fake = fakeUpstash();
    const brake = new RedisLoginBrake(fake.config);
    await brake.hit("192.0.2.1");
    const [key] = [...fake.ttls.keys()];
    expect(fake.ttls.get(key)).toBe(900);
    fake.ttls.set(key, 123); // time has passed: 123 seconds of the window are left
    for (let i = 0; i < 7; i++) await brake.hit("192.0.2.1");
    const expires = fake.calls.map((c) => c.commands[1]);
    expect(expires.every((e) => e[0] === "EXPIRE" && e[2] === 900 && e[3] === "NX")).toBe(true);
    // The fake honors NX: an EXPIRE without it would have put the lifetime back to 900.
    expect(fake.ttls.get(key)).toBe(123);
    expect(await brake.hit("192.0.2.1")).toBe(false);
  });
});

describe("the sign-in limit: review fixes (December 2026)", () => {
  const key = (fake: ReturnType<typeof fakeUpstash>) => [...fake.data.keys()];

  it("a refused address costs at most one database call a minute; another address still reaches the database", async () => {
    const fake = fakeUpstash();
    let t = 1_000_000;
    const brake = new FallbackLoginBrake(
      new RedisLoginBrake(fake.config),
      new MemoryLoginBrake(() => t),
      () => {},
      () => t,
    );
    for (let i = 0; i < 5; i++) expect(await brake.hit("192.0.2.1")).toBe(true);
    expect(fake.calls).toHaveLength(5);
    // The sixth try asks the database once and is refused; the next nineteen are refused from the note of that.
    for (let i = 0; i < 20; i++) expect(await brake.hit("192.0.2.1")).toBe(false);
    expect(fake.calls).toHaveLength(6);
    expect(await brake.hit("192.0.2.2")).toBe(true);
    expect(fake.calls).toHaveLength(7);
    // A minute later the note has run out: one more question to the database, still refused there.
    t += REFUSAL_MEMORY_MS + 1;
    for (let i = 0; i < 20; i++) expect(await brake.hit("192.0.2.1")).toBe(false);
    expect(fake.calls).toHaveLength(8);
  });

  it("does not keep an address out for longer than the database does", async () => {
    // Five failed tries were made through another instance, so the database refuses this address.
    const fake = fakeUpstash();
    const other = new RedisLoginBrake(fake.config);
    for (let i = 0; i < 5; i++) await other.hit("192.0.2.1");
    let t = 1_000_000;
    const here = new FallbackLoginBrake(
      new RedisLoginBrake(fake.config),
      new MemoryLoginBrake(() => t),
      () => {},
      () => t,
    );
    // The owner, on the same address, tries here several times while locked out, a minute apart.
    for (let i = 0; i < 6; i++) {
      expect(await here.hit("192.0.2.1")).toBe(false);
      t += REFUSAL_MEMORY_MS + 1;
    }
    // The database's 15 minutes end (its key expires). This instance must let the address in again at once:
    // the refused tries were never added to its own count.
    fake.data.clear();
    fake.ttls.clear();
    expect(await here.hit("192.0.2.1")).toBe(true);
  });

  it("a sign-in on another instance ends this instance's refusal within a minute", async () => {
    const fake = fakeUpstash();
    let t = 1_000_000;
    const make = () =>
      new FallbackLoginBrake(
        new RedisLoginBrake(fake.config),
        new MemoryLoginBrake(() => t),
        () => {},
        () => t,
      );
    const a = make();
    const b = make();
    for (let i = 0; i < 5; i++) expect(await a.hit("192.0.2.1")).toBe(true);
    expect(await a.hit("192.0.2.1")).toBe(false);
    await b.clear("192.0.2.1"); // what a successful sign-in on instance b does
    expect(await a.hit("192.0.2.1")).toBe(false); // a still holds its note
    t += REFUSAL_MEMORY_MS + 1;
    expect(await a.hit("192.0.2.1")).toBe(true);
  });

  it("through the route: hammering from a locked-out address makes one database call, not thirty", async () => {
    process.env.ADMIN_TOKEN = "correct horse battery staple";
    const fake = fakeUpstash();
    process.env.KV_REST_API_URL = "https://redis.test";
    process.env.KV_REST_API_TOKEN = "t";
    vi.stubGlobal("fetch", fake.fetchFn);
    resetServerState();
    const attempt = (address: string) =>
      login(
        new Request("http://t/api/admin/login", {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": address },
          body: JSON.stringify({ token: "nope" }),
        }),
      );
    for (let i = 0; i < 5; i++) expect((await attempt("192.0.2.1")).status).toBe(401);
    expect(fake.fetchFn).toHaveBeenCalledTimes(5);
    // One question to the database for the first refused try, none for the twenty-nine after it.
    for (let i = 0; i < 30; i++) expect((await attempt("192.0.2.1")).status).toBe(429);
    expect(fake.fetchFn).toHaveBeenCalledTimes(6);
    expect((await attempt("192.0.2.2")).status).toBe(401);
    expect(fake.fetchFn).toHaveBeenCalledTimes(7);
  });

  it("in memory: clear forgets one address and leaves the others", async () => {
    const brake = new MemoryLoginBrake();
    for (let i = 0; i < 5; i++) {
      await brake.hit("192.0.2.1");
      await brake.hit("192.0.2.2");
    }
    expect(await brake.hit("192.0.2.1")).toBe(false);
    await brake.clear("192.0.2.1");
    expect(await brake.hit("192.0.2.1")).toBe(true);
    expect(await brake.hit("192.0.2.2")).toBe(false);
  });

  it("in Redis: clear deletes that address's key and no other", async () => {
    const fake = fakeUpstash();
    const brake = new RedisLoginBrake(fake.config);
    for (let i = 0; i < 6; i++) await brake.hit("192.0.2.1");
    await brake.hit("192.0.2.2");
    expect(key(fake)).toHaveLength(2);
    await brake.clear("192.0.2.1");
    expect(key(fake)).toHaveLength(1);
    expect(fake.ttls.size).toBe(1);
    expect(await brake.hit("192.0.2.1")).toBe(true);
    // the new count gets its own 15 minutes
    expect([...fake.ttls.values()]).toEqual([900, 900]);
  });

  it("with the fallback: clear forgets both counts, and a database error is a warning, not a failure", async () => {
    const fake = fakeUpstash();
    const brake = new FallbackLoginBrake(
      new RedisLoginBrake(fake.config),
      new MemoryLoginBrake(),
      () => {},
    );
    for (let i = 0; i < 5; i++) await brake.hit("192.0.2.1");
    await brake.clear("192.0.2.1");
    expect(fake.data.size).toBe(0);
    expect(await brake.hit("192.0.2.1")).toBe(true);

    const warn = vi.fn();
    const memory = new MemoryLoginBrake();
    const down: LoginBrake = {
      hit: async () => {
        throw new Error("down");
      },
      clear: async () => {
        throw new Error("down");
      },
    };
    // Only the clear fails here (the checks work), so the database is asked and its error is a warning.
    const clearFails: LoginBrake = {
      hit: async () => true,
      clear: async () => {
        throw new Error("down");
      },
    };
    const broken = new FallbackLoginBrake(clearFails, memory, warn);
    for (let i = 0; i < 5; i++) await broken.hit("192.0.2.1");
    await expect(broken.clear("192.0.2.1")).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/login brake: clear failed/);
    expect(warn.mock.calls[0][0]).not.toContain("192.0.2.1");
    expect(await memory.hit("192.0.2.1")).toBe(true); // memory was cleared

    // When the checks fail too, the database is being rested: clear does not ask it, and does not wait on it.
    const cleared = vi.fn(async () => {
      throw new Error("down");
    });
    const resting = new FallbackLoginBrake(
      {
        hit: async () => {
          throw new Error("down");
        },
        clear: cleared,
      },
      new MemoryLoginBrake(),
      () => {},
    );
    await resting.hit("192.0.2.1");
    await expect(resting.clear("192.0.2.1")).resolves.toBeUndefined();
    expect(cleared).not.toHaveBeenCalled();
  });

  it("in Redis: a count that is not a whole number is no answer, so the fallback uses memory", async () => {
    const replying = (body: unknown) =>
      ({
        url: "https://redis.test",
        token: "t",
        fetchFn: (async () => new Response(JSON.stringify(body), { status: 200 })) as typeof fetch,
      }) as const;
    const odd: unknown[] = [null, "3", 3.5, [], 0, -1];
    for (const count of odd) {
      const config = replying([{ result: count }, { result: 1 }]);
      await expect(
        new RedisLoginBrake(config).hit("192.0.2.1"),
        JSON.stringify(count),
      ).rejects.toThrow(/unexpected count/);
    }
    // an empty list as the whole reply
    await expect(new RedisLoginBrake(replying([])).hit("192.0.2.1")).rejects.toThrow(
      /unexpected count/,
    );
    // a whole number is still accepted
    expect(
      await new RedisLoginBrake(replying([{ result: 3 }, { result: 1 }])).hit("192.0.2.1"),
    ).toBe(true);
    expect(
      await new RedisLoginBrake(replying([{ result: 6 }, { result: 0 }])).hit("192.0.2.1"),
    ).toBe(false);

    // With the fallback the odd reply is a warning and memory answers: five tries, then refused.
    const warn = vi.fn();
    const brake = new FallbackLoginBrake(
      new RedisLoginBrake(replying([{ result: "3" }, { result: 1 }])),
      new MemoryLoginBrake(),
      warn,
    );
    const out: boolean[] = [];
    for (let i = 0; i < 6; i++) out.push(await brake.hit("192.0.2.1"));
    expect(out).toEqual([true, true, true, true, true, false]);
    // One question, one odd reply, one warning: after that the database is rested and memory answers alone.
    expect(warn).toHaveBeenCalledTimes(1);
    expect(await brake.hit("192.0.2.1")).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("many tries at once from a locked-out address cost one database call, not one each", async () => {
    const fake = fakeUpstash();
    const brake = new FallbackLoginBrake(
      new RedisLoginBrake(fake.config),
      new MemoryLoginBrake(),
      () => {},
    );
    for (let i = 0; i < 5; i++) expect(await brake.hit("192.0.2.1")).toBe(true);
    expect(fake.calls).toHaveLength(5);
    // 200 tries sent together: none has an answer yet when the others arrive.
    const burst = await Promise.all(Array.from({ length: 200 }, () => brake.hit("192.0.2.1")));
    expect(burst.every((allowed) => allowed === false)).toBe(true);
    expect(fake.calls).toHaveLength(6);
  });

  it("tries sent together from one address get one answer between them, never several guesses for one count", async () => {
    const fake = fakeUpstash();
    const brake = new FallbackLoginBrake(
      new RedisLoginBrake(fake.config),
      new MemoryLoginBrake(),
      () => {},
    );
    const burst = await Promise.all(Array.from({ length: 50 }, () => brake.hit("192.0.2.1")));
    expect(burst.filter(Boolean)).toHaveLength(1); // one was checked and allowed; the rest were refused unasked
    expect(fake.calls).toHaveLength(1);
    expect([...fake.data.values()]).toEqual([1]); // and one try was counted, not fifty
    // Another address at the same moment is not held up by it.
    const [a, b] = await Promise.all([brake.hit("192.0.2.1"), brake.hit("192.0.2.2")]);
    expect([a, b]).toEqual([true, true]);
  });

  it("after the database fails a check it is rested for half a minute, then asked again", async () => {
    let t = 1_000_000;
    let up = false;
    const asked = vi.fn(async () => {
      if (!up) throw new Error("down");
      return true;
    });
    const warn = vi.fn();
    const brake = new FallbackLoginBrake(
      { hit: asked, clear: async () => {} },
      new MemoryLoginBrake(() => t),
      warn,
      () => t,
    );
    // Five tries during the outage: one question (which fails), then memory alone. Still limited to five.
    for (let i = 0; i < 5; i++) expect(await brake.hit("192.0.2.1")).toBe(true);
    expect(await brake.hit("192.0.2.1")).toBe(false);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    // Another address during the rest: memory answers, the database is not asked.
    expect(await brake.hit("192.0.2.2")).toBe(true);
    expect(asked).toHaveBeenCalledTimes(1);
    // Half a minute later the database is asked again, and it is back.
    up = true;
    t += DATABASE_REST_MS + 1;
    expect(await brake.hit("192.0.2.3")).toBe(true);
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it("an address that used its tries here stays locked out when the database stops answering, even after the refusal note runs out", async () => {
    // This is what the memory count is for: without it, an outage would hand a locked-out address five more tries.
    const fake = fakeUpstash();
    let t = 1_000_000;
    let up = true;
    const fetchFn = (async (...args: Parameters<typeof fetch>) => {
      if (!up) throw new Error("database unreachable");
      return fake.fetchFn(...(args as Parameters<typeof fake.fetchFn>));
    }) as typeof fetch;
    const brake = new FallbackLoginBrake(
      new RedisLoginBrake({ ...fake.config, fetchFn }),
      new MemoryLoginBrake(() => t),
      () => {},
      () => t,
    );
    for (let i = 0; i < 5; i++) expect(await brake.hit("192.0.2.1")).toBe(true);
    expect(await brake.hit("192.0.2.1")).toBe(false); // the database refuses the sixth
    t += REFUSAL_MEMORY_MS + 1; // the note of that refusal has run out
    up = false; // and now the database is gone
    expect(await brake.hit("192.0.2.1")).toBe(false); // memory still holds the five allowed tries
  });
});
