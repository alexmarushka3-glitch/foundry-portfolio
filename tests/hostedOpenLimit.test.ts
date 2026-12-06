import { beforeEach, describe, expect, it } from "vitest";
import { GET as serveWrapper } from "@/app/a/[id]/route";
import { GET as serveApp } from "@/app/a/[id]/app/route";
import { GET as serveManifest } from "@/app/a/[id]/manifest.webmanifest/route";
import { SHARED_APP_CONTENT_SECURITY_POLICY } from "@/lib/securityHeaders";
import {
  OPENS_OVERFLOW_PER_WINDOW,
  OPENS_PER_WINDOW,
  OPENS_WINDOW_MS,
  OpenBrake,
} from "@/lib/server/openBrake";
import { MemoryShareStore, RedisShareStore } from "@/lib/server/shareStore";
import { resetServerState, serverState } from "@/lib/server/state";
import { fakeUpstash } from "./fixtures/fakeUpstash";

// Security pass, December 2026, finding E: every open of a hosted link's app page, and every read of its manifest,
// cost one database request with no limit. These tests pin the per-address limit that now sits in front of both.

const id = "A".repeat(22); // well formed, never saved
const SAVED = "B".repeat(22);
const APP = "<!doctype html><html><head><title>Tally</title></head><body><p>hi</p></body></html>";

const openApp = (address: string, link = id) =>
  serveApp(
    new Request(`https://foundry.example/a/${link}/app`, {
      headers: { "sec-fetch-dest": "iframe", "x-forwarded-for": address },
    }),
    { params: Promise.resolve({ id: link }) },
  );
const openManifest = (address: string, link = id) =>
  serveManifest(
    new Request(`https://foundry.example/a/${link}/manifest.webmanifest`, {
      headers: { "x-forwarded-for": address },
    }),
    { params: Promise.resolve({ id: link }) },
  );

describe("opening a hosted link (lead 4)", () => {
  let fake: ReturnType<typeof fakeUpstash>;
  beforeEach(() => {
    resetServerState();
    fake = fakeUpstash();
    serverState().shares = new RedisShareStore(fake.config);
  });

  // The original failing test of the security pass, with only its imports adapted.
  it("slows one address down before every open costs a database request", async () => {
    const open = () =>
      serveApp(
        new Request(`https://foundry.example/a/${id}/app`, {
          headers: { "sec-fetch-dest": "iframe", "x-forwarded-for": "203.0.113.9" },
        }),
        { params: Promise.resolve({ id }) },
      );
    const statuses: number[] = [];
    for (let i = 0; i < 300; i++) statuses.push((await open()).status);
    expect(statuses).toContain(429);
    expect(fake.calls.length).toBeLessThan(300);
  });
});

describe("the hosted-link opens limit", () => {
  let fake: ReturnType<typeof fakeUpstash>;
  let t: number;
  beforeEach(async () => {
    resetServerState();
    fake = fakeUpstash();
    t = 1_000_000;
    const state = serverState();
    state.shares = new RedisShareStore(fake.config);
    state.openBrake = new OpenBrake(() => t);
    await state.shares.put(SAVED, APP);
    fake.calls.length = 0;
  });

  it("is 60 opens per 10 minutes", () => {
    expect(OPENS_PER_WINDOW).toBe(60);
    expect(OPENS_WINDOW_MS).toBe(10 * 60_000);
  });

  it("allows the whole budget, then refuses, and makes no database call for a refused open", async () => {
    for (let i = 0; i < OPENS_PER_WINDOW; i++)
      expect((await openApp("203.0.113.9", SAVED)).status).toBe(200);
    expect(fake.calls).toHaveLength(OPENS_PER_WINDOW);
    for (let i = 0; i < 50; i++) expect((await openApp("203.0.113.9", SAVED)).status).toBe(429);
    expect(fake.calls).toHaveLength(OPENS_PER_WINDOW);
  });

  it("is per address: a second address is unaffected", async () => {
    for (let i = 0; i < OPENS_PER_WINDOW + 1; i++) await openApp("203.0.113.9", SAVED);
    expect((await openApp("203.0.113.9", SAVED)).status).toBe(429);
    expect((await openApp("203.0.113.10", SAVED)).status).toBe(200);
  });

  it("the 429 says when to come back, carries the sealed headers, and never holds the app", async () => {
    for (let i = 0; i < OPENS_PER_WINDOW; i++) await openApp("203.0.113.9", SAVED);
    t += 60_000;
    const res = await openApp("203.0.113.9", SAVED);
    expect(res.status).toBe(429);
    // The oldest open leaves the window nine minutes from now.
    expect(res.headers.get("retry-after")).toBe("540");
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(res.headers.get("content-security-policy")).toBe(SHARED_APP_CONTENT_SECURITY_POLICY);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    const body = await res.text();
    expect(body.length).toBeGreaterThan(0);
    expect(body.length).toBeLessThan(200);
    expect(body).not.toContain("<");
    expect(body).not.toContain("Tally");
  });

  it("frees up again once the window has passed", async () => {
    for (let i = 0; i < OPENS_PER_WINDOW; i++) await openApp("203.0.113.9", SAVED);
    expect((await openApp("203.0.113.9", SAVED)).status).toBe(429);
    t += OPENS_WINDOW_MS - 1;
    expect((await openApp("203.0.113.9", SAVED)).status).toBe(429);
    t += 2;
    expect((await openApp("203.0.113.9", SAVED)).status).toBe(200);
  });

  it("the manifest shares the budget with the app page", async () => {
    for (let i = 0; i < OPENS_PER_WINDOW / 2; i++) {
      expect((await openApp("203.0.113.9", SAVED)).status).toBe(200);
      expect((await openManifest("203.0.113.9", SAVED)).status).toBe(200);
    }
    const calls = fake.calls.length;
    const manifest = await openManifest("203.0.113.9", SAVED);
    expect(manifest.status).toBe(429);
    expect(manifest.headers.get("retry-after")).toBe("600");
    expect(manifest.headers.get("x-content-type-options")).toBe("nosniff");
    expect(manifest.headers.get("cache-control")).toBe("private, no-store");
    expect(manifest.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect((await openApp("203.0.113.9", SAVED)).status).toBe(429);
    expect(fake.calls).toHaveLength(calls);
    expect((await openManifest("203.0.113.10", SAVED)).status).toBe(200);
  });

  it("answers that ask the database nothing are not counted and not refused", async () => {
    for (let i = 0; i < OPENS_PER_WINDOW; i++) await openApp("203.0.113.9", SAVED);
    expect((await openApp("203.0.113.9", SAVED)).status).toBe(429);
    const calls = fake.calls.length;
    const headers = { "x-forwarded-for": "203.0.113.9" };
    // The wrapper page.
    const wrapper = await serveWrapper(new Request(`https://foundry.example/a/${SAVED}`), {
      params: Promise.resolve({ id: SAVED }),
    });
    expect(wrapper.status).toBe(200);
    // The app page opened outside a frame: sent to the wrapper.
    const direct = await serveApp(
      new Request(`https://foundry.example/a/${SAVED}/app`, { headers }),
      {
        params: Promise.resolve({ id: SAVED }),
      },
    );
    expect(direct.status).toBe(302);
    // A malformed id.
    expect((await openApp("203.0.113.9", "nope")).status).toBe(404);
    expect((await openManifest("203.0.113.9", "nope")).status).toBe(404);
    expect(fake.calls).toHaveLength(calls);

    // And none of those used up another address's budget.
    for (let i = 0; i < 200; i++) {
      await serveApp(
        new Request(`https://foundry.example/a/${SAVED}/app`, {
          headers: { "x-forwarded-for": "203.0.113.11" },
        }),
        { params: Promise.resolve({ id: SAVED }) },
      );
      await openApp("203.0.113.11", "nope");
    }
    expect((await openApp("203.0.113.11", SAVED)).status).toBe(200);
  });

  it("two addresses in one IPv6 /64 share one budget; another /64 has its own", async () => {
    for (let i = 0; i < OPENS_PER_WINDOW; i++)
      expect((await openApp(`2001:db8:1:2::${(i + 1).toString(16)}`, SAVED)).status).toBe(200);
    expect((await openApp("2001:db8:1:2:aaaa:bbbb:cccc:dddd", SAVED)).status).toBe(429);
    expect((await openApp("2001:db8:1:3::1", SAVED)).status).toBe(200);
  });

  it("an address already held keeps its own budget while the overflow bucket is used up", async () => {
    serverState().openBrake = new OpenBrake(() => t, { maxKeys: 1 });
    expect((await openApp("203.0.113.9", SAVED)).status).toBe(200); // held: the map is now full
    for (let i = 0; i < OPENS_OVERFLOW_PER_WINDOW; i++)
      expect((await openApp(`198.51.100.${i % 250}`, SAVED)).status).toBe(200);
    // A wide flood has used the shared bucket up: a new visitor is refused, with no database call.
    const calls = fake.calls.length;
    expect((await openApp("192.0.2.1", SAVED)).status).toBe(429);
    expect(fake.calls).toHaveLength(calls);
    for (let i = 1; i < OPENS_PER_WINDOW; i++)
      expect((await openApp("203.0.113.9", SAVED)).status).toBe(200);
    expect((await openApp("203.0.113.9", SAVED)).status).toBe(429);
  });

  it("without a database there is nothing to protect, so opens are not limited (local development)", async () => {
    const state = serverState();
    const local = new MemoryShareStore();
    await local.put(SAVED, APP);
    state.shares = local;
    for (let i = 0; i < OPENS_PER_WINDOW * 3; i++) {
      expect((await openApp("127.0.0.1", SAVED)).status).toBe(200);
      expect((await openManifest("127.0.0.1", SAVED)).status).toBe(200);
    }
    // With the database back, the same address starts from a full budget: nothing was counted meanwhile.
    state.shares = new RedisShareStore(fake.config);
    await state.shares.put(SAVED, APP);
    for (let i = 0; i < OPENS_PER_WINDOW; i++)
      expect((await openApp("127.0.0.1", SAVED)).status).toBe(200);
    expect((await openApp("127.0.0.1", SAVED)).status).toBe(429);
  });
});
