import { afterEach, describe, expect, it } from "vitest";
import { POST as login } from "@/app/api/admin/login/route";
import {
  DATABASE_BUDGET_WINDOW_MS,
  DATABASE_QUESTIONS_PER_MINUTE,
  FallbackLoginBrake,
  LOGIN_TRIES,
  MemoryLoginBrake,
  RESERVED_QUESTIONS_PER_MINUTE,
  RedisLoginBrake,
} from "@/lib/server/loginBrake";
import { MAX_LIMITER_KEYS } from "@/lib/server/rateLimit";
import { resetServerState, serverState } from "@/lib/server/state";
import { fakeUpstash } from "./fixtures/fakeUpstash";

// Review of the December 2026 security pass: a flood of sign-in tries from many addresses spent the budget of
// database questions and filled this instance's counter, and a full counter refused every address it did not know,
// the owner's included, while the database was healthy. A try refused only for lack of room now goes to the
// database out of a small reserve the flood's ordinary tries cannot spend.

const flooder = (i: number) => `198.51.${Math.floor(i / 250)}.${i % 250}`;
const OWNER = "192.0.2.77";

function setup(maxKeys = MAX_LIMITER_KEYS) {
  const fake = fakeUpstash();
  const state = { up: true };
  const fetchFn = (async (...args: Parameters<typeof fetch>) => {
    if (!state.up) throw new Error("database unreachable");
    return fake.fetchFn(...args);
  }) as typeof fetch;
  const clock = { t: 1_000_000 };
  const brake = new FallbackLoginBrake(
    new RedisLoginBrake({ ...fake.config, fetchFn }),
    new MemoryLoginBrake(() => clock.t, { maxKeys }),
    () => {},
    () => clock.t,
  );
  return { fake, state, clock, brake };
}

/** Fills the memory counter and spends this minute's ordinary budget. */
async function flood(brake: FallbackLoginBrake, addresses: number) {
  for (let i = 0; i < addresses; i++) expect(await brake.hit(flooder(i))).toBe(true);
}

describe("the sign-in brake's reserve of database questions", () => {
  it("is 10 a minute for each server instance", () => {
    expect(RESERVED_QUESTIONS_PER_MINUTE).toBe(10);
  });

  it("after a 10,000-address flood and a spent budget, a new address still reaches the database and signs in", async () => {
    const { fake, brake } = setup();
    await flood(brake, MAX_LIMITER_KEYS + DATABASE_QUESTIONS_PER_MINUTE);
    expect(fake.calls).toHaveLength(DATABASE_QUESTIONS_PER_MINUTE);
    expect(await brake.hit(OWNER)).toBe(true);
    expect(fake.calls).toHaveLength(DATABASE_QUESTIONS_PER_MINUTE + 1);
    expect(fake.calls.at(-1)?.commands[0]?.[0]).toBe("INCR");
    await brake.clear(OWNER); // the correct token: the count is cleared as usual
    expect(fake.calls.at(-1)?.commands[0]?.[0]).toBe("DEL");
  });

  it("the reserve is bounded too, and a try refused when it is spent leaves no refusal note", async () => {
    const { fake, clock, brake } = setup(20);
    await flood(brake, 20 + DATABASE_QUESTIONS_PER_MINUTE);
    for (let i = 0; i < RESERVED_QUESTIONS_PER_MINUTE; i++)
      expect(await brake.hit(`203.0.113.${i}`)).toBe(true);
    expect(await brake.hit(OWNER)).toBe(false);
    expect(brake.notes).toBe(0);
    expect(fake.calls).toHaveLength(DATABASE_QUESTIONS_PER_MINUTE + RESERVED_QUESTIONS_PER_MINUTE);
    clock.t += DATABASE_BUDGET_WINDOW_MS; // a new minute: the owner is not held back by a note
    expect(await brake.hit(OWNER)).toBe(true);
  });

  it("an address that is itself over five tries is still refused, with no database call", async () => {
    const { fake, brake } = setup(20);
    await flood(brake, 20 + DATABASE_QUESTIONS_PER_MINUTE);
    const held = flooder(DATABASE_QUESTIONS_PER_MINUTE); // answered from memory, so counted there
    for (let i = 1; i < LOGIN_TRIES; i++) expect(await brake.hit(held)).toBe(true);
    const before = fake.calls.length;
    expect(await brake.hit(held)).toBe(false);
    expect(fake.calls).toHaveLength(before);
  });

  it("the reserve cannot be used for more than five tries per address per 15 minutes", async () => {
    const { clock, brake } = setup(20);
    await flood(brake, 20 + DATABASE_QUESTIONS_PER_MINUTE);
    const answers: boolean[] = [];
    for (let i = 0; i < LOGIN_TRIES + 3; i++) {
      answers.push(await brake.hit(OWNER));
      clock.t += 1000;
    }
    expect(answers).toEqual([true, true, true, true, true, false, false, false]);
    expect(brake.notes).toBe(1); // the database itself refused, so that is noted
  });

  it("with the database failing, a full counter refuses a new address as before", async () => {
    const { state, brake } = setup(20);
    await flood(brake, 20 + DATABASE_QUESTIONS_PER_MINUTE);
    state.up = false;
    expect(await brake.hit(OWNER)).toBe(false); // the reserve's question fails
    expect(await brake.hit("192.0.2.78")).toBe(false); // resting: memory alone, and it has no room
    expect(await brake.hit(flooder(0))).toBe(true); // an address it holds keeps its tries
  });

  describe("through the route", () => {
    afterEach(() => {
      delete process.env.ADMIN_TOKEN;
      resetServerState();
    });

    it("the owner signs in with the right token while a flood has filled this instance's counter", async () => {
      process.env.ADMIN_TOKEN = "correct horse battery staple";
      resetServerState();
      const { brake } = setup(40);
      serverState().loginLimiter = brake;
      const signIn = (address: string, token: string) =>
        login(
          new Request("http://t/api/admin/login", {
            method: "POST",
            headers: { "content-type": "application/json", "x-forwarded-for": address },
            body: JSON.stringify({ token }),
          }),
        );
      for (let i = 0; i < 40 + DATABASE_QUESTIONS_PER_MINUTE; i++)
        expect((await signIn(flooder(i), "nope")).status).toBe(401);
      expect((await signIn(OWNER, "correct horse battery staple")).status).toBe(200);
    });
  });
});
