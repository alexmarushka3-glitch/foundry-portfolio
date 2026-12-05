import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as login } from "@/app/api/admin/login/route";
import { adminEnabled } from "@/lib/server/adminAuth";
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
