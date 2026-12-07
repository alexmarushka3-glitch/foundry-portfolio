import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as login } from "@/app/api/admin/login/route";
import {
  DATABASE_BUDGET_WINDOW_MS,
  DATABASE_QUESTIONS_PER_MINUTE,
  FallbackLoginBrake,
  LOGIN_TRIES,
  MemoryLoginBrake,
  RedisLoginBrake,
} from "@/lib/server/loginBrake";
import { resetServerState } from "@/lib/server/state";
import { fakeUpstash } from "./fixtures/fakeUpstash";

// Security pass, December 2026: sign-in tries from many different addresses each cost one database request, and the
// live-run brake depends on the same database's request quota. Each server instance now asks the database about
// sign-in tries at most a set number of times a minute, and answers from its own counter for the rest of that minute.

const address = (i: number) => `198.51.${Math.floor(i / 250)}.${i % 250}`;

function setup(start = 1_000_000) {
  const fake = fakeUpstash();
  const clock = { t: start };
  const warn = vi.fn();
  const brake = new FallbackLoginBrake(
    new RedisLoginBrake(fake.config),
    new MemoryLoginBrake(() => clock.t),
    warn,
    () => clock.t,
  );
  return { fake, clock, warn, brake };
}

describe("the sign-in route's budget of database questions", () => {
  it("is 30 a minute for each server instance", () => {
    expect(DATABASE_QUESTIONS_PER_MINUTE).toBe(30);
    expect(DATABASE_BUDGET_WINDOW_MS).toBe(60_000);
  });

  it("100 different addresses in one minute cost at most the budget in database calls", async () => {
    const { fake, clock, brake } = setup();
    for (let i = 0; i < 100; i++) {
      expect(await brake.hit(address(i))).toBe(true);
      clock.t += 500; // 50 seconds in all
    }
    expect(fake.calls).toHaveLength(DATABASE_QUESTIONS_PER_MINUTE);
  });

  it("every one of those addresses is still limited to five tries, by this instance's counter", async () => {
    const { fake, brake } = setup();
    const allowed = new Map<string, number>();
    for (let round = 0; round < LOGIN_TRIES + 3; round++) {
      for (let i = 0; i < 100; i++) {
        if (await brake.hit(address(i)))
          allowed.set(address(i), (allowed.get(address(i)) ?? 0) + 1);
      }
    }
    expect(allowed.size).toBe(100);
    for (const [who, tries] of allowed) expect(tries, who).toBe(LOGIN_TRIES);
    expect(fake.calls).toHaveLength(DATABASE_QUESTIONS_PER_MINUTE);
  });

  it("tries that arrive together cannot overspend the budget", async () => {
    const { fake, brake } = setup();
    const answers = await Promise.all(Array.from({ length: 100 }, (_, i) => brake.hit(address(i))));
    expect(answers.every(Boolean)).toBe(true);
    expect(fake.calls).toHaveLength(DATABASE_QUESTIONS_PER_MINUTE);
  });

  it("after the minute the database is asked again, with a fresh budget", async () => {
    const { fake, clock, brake } = setup();
    for (let i = 0; i < 100; i++) await brake.hit(address(i));
    expect(fake.calls).toHaveLength(DATABASE_QUESTIONS_PER_MINUTE);
    clock.t += DATABASE_BUDGET_WINDOW_MS - 1;
    await brake.hit(address(200));
    expect(fake.calls).toHaveLength(DATABASE_QUESTIONS_PER_MINUTE); // still the same minute
    clock.t += 1;
    expect(await brake.hit(address(201))).toBe(true);
    expect(fake.calls).toHaveLength(DATABASE_QUESTIONS_PER_MINUTE + 1);
    for (let i = 300; i < 400; i++) await brake.hit(address(i));
    expect(fake.calls).toHaveLength(DATABASE_QUESTIONS_PER_MINUTE * 2);
  });

  it("says so once in the server log each minute the budget runs out, not once per try", async () => {
    const { clock, warn, brake } = setup();
    for (let i = 0; i < 100; i++) await brake.hit(address(i));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toMatch(/login brake: .*this instance's counters/);
    clock.t += DATABASE_BUDGET_WINDOW_MS;
    for (let i = 100; i < 200; i++) await brake.hit(address(i));
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("an address the database locked out stays locked out while the budget is used up", async () => {
    const { fake, brake } = setup();
    for (let i = 0; i < LOGIN_TRIES; i++) expect(await brake.hit("192.0.2.1")).toBe(true);
    expect(await brake.hit("192.0.2.1")).toBe(false);
    for (let i = 0; i < 100; i++) await brake.hit(address(i));
    expect(await brake.hit("192.0.2.1")).toBe(false);
    expect(fake.calls).toHaveLength(DATABASE_QUESTIONS_PER_MINUTE);
  });

  it("a correct sign-in still clears the count in the database while the budget is used up", async () => {
    const { fake, brake } = setup();
    await brake.hit("192.0.2.1");
    for (let i = 0; i < 100; i++) await brake.hit(address(i));
    const before = fake.calls.length;
    await brake.clear("192.0.2.1");
    expect(fake.calls).toHaveLength(before + 1);
    expect(fake.calls.at(-1)?.commands[0]?.[0]).toBe("DEL");
  });

  describe("through the route", () => {
    afterEach(() => {
      delete process.env.ADMIN_TOKEN;
      delete process.env.KV_REST_API_URL;
      delete process.env.KV_REST_API_TOKEN;
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      resetServerState();
    });

    it("100 wrong tries from 100 addresses make at most the budget in database calls, and each is answered", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      process.env.ADMIN_TOKEN = "correct horse battery staple";
      const fake = fakeUpstash();
      process.env.KV_REST_API_URL = "https://redis.test";
      process.env.KV_REST_API_TOKEN = "t";
      vi.stubGlobal("fetch", fake.fetchFn);
      resetServerState();
      for (let i = 0; i < 100; i++) {
        const res = await login(
          new Request("http://t/api/admin/login", {
            method: "POST",
            headers: { "content-type": "application/json", "x-forwarded-for": address(i) },
            body: JSON.stringify({ token: "nope" }),
          }),
        );
        expect(res.status).toBe(401);
      }
      expect(fake.calls.length).toBeLessThanOrEqual(DATABASE_QUESTIONS_PER_MINUTE);
    });
  });
});
