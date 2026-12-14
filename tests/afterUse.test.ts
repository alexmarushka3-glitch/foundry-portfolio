import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  AFTER_USE_SOURCE,
  kitFailures,
  MAX_SPEC_BYTES,
  SMOKE_SOURCE,
  withAfterUse,
} from "@/lib/pipeline/sandbox";

const SPEC = `import { test, expect } from "@playwright/test";
test("adds a card", async ({ page }) => {
  await page.goto("/");
});
`;

describe("the phone-width check after each of the agent's tests", () => {
  it("is added after the agent's test file, which stays as it was written", () => {
    const whole = withAfterUse(SPEC);
    expect(whole.startsWith(SPEC)).toBe(true);
    expect(whole.endsWith(AFTER_USE_SOURCE)).toBe(true);
    // a file that does not end in a line break still gets the hook on a line of its own
    expect(withAfterUse("test('x', () => {})")).toContain("test('x', () => {})\n");
  });

  it("uses names of its own, so it cannot clash with the agent's imports or variables", () => {
    expect(AFTER_USE_SOURCE).toMatch(
      /import \{ test as foundryTest, expect as foundryExpect \} from "@playwright\/test";/,
    );
    // nothing in it but those two names is declared at the top of the file
    expect(AFTER_USE_SOURCE).not.toMatch(/^(const|let|var|function) /m);
    expect(AFTER_USE_SOURCE).toMatch(/foundryTest\.afterEach\(/);
  });

  it("never changes a setting Playwright refuses there, and takes no picture of its own", () => {
    // Dec 7, 2026: test.use({ screenshot }) in the smoke file failed every paid run
    expect(AFTER_USE_SOURCE).not.toMatch(/\.use\(/);
    expect(AFTER_USE_SOURCE).not.toMatch(/screenshot/);
  });

  it("measures at 390px, puts the window back, and leaves a test that already failed alone", () => {
    expect(AFTER_USE_SOURCE).toMatch(/setViewportSize\(\{ width: 390, height: 844 \}\)/);
    expect(AFTER_USE_SOURCE).toMatch(/setViewportSize\(usual\)/);
    // only a test that passed: one that skipped itself part-way is not turned into a failure
    expect(AFTER_USE_SOURCE).toMatch(/testInfo\.status !== "passed"/);
  });

  it("only fails when the page still sticks out once opened again at that width", () => {
    // an app that sizes something when it loads would otherwise fail for the window having been wider
    // with a short limit: a page that will not open again must not use up the test's time
    expect(AFTER_USE_SOURCE).toMatch(/page\.reload\(\{ timeout: 4000 \}\)/);
  });

  it("fails with a message our own check's lines are found by, and that names the test", () => {
    const message =
      'the page is 126px wider than a 390px phone screen after the test "adds a card"; the element sticking out furthest is li.item';
    expect(kitFailures(`  1) x\n    Error: ${message}\n\n    expect(received)`)).toBe(message);
    expect(AFTER_USE_SOURCE).toContain("px wider than a 390px phone screen after the test ");
    expect(AFTER_USE_SOURCE).toContain("; the element sticking out furthest is ");
  });

  it("measures the same way as the smoke test does", () => {
    for (const line of [
      "document.documentElement.scrollWidth - window.innerWidth",
      'document.querySelectorAll("body *")',
      "right > window.innerWidth + 1",
    ]) {
      expect(SMOKE_SOURCE, line).toContain(line);
      expect(AFTER_USE_SOURCE, line).toContain(line);
    }
  });

  it("is what the browser runner and the free smoke check both run", () => {
    expect(readFileSync("lib/pipeline/sandbox.ts", "utf8")).toMatch(
      /\[SPEC_PATH\]: withAfterUse\(spec\)/,
    );
    expect(readFileSync("scripts/check-smoke.ts", "utf8")).toMatch(/withAfterUse\(/);
  });

  it("adds the hook to an empty file and keeps it to one copy", () => {
    expect(withAfterUse("")).toBe("\n" + AFTER_USE_SOURCE);
    expect(withAfterUse(SPEC).split("foundryTest.afterEach(").length - 1).toBe(1);
  });

  it("is valid JavaScript once its import line is taken off", () => {
    const body = AFTER_USE_SOURCE.replace(/^import .*$/m, "");
    expect(body).not.toMatch(/^import /m);
    // compiling only: the function is never called
    expect(() => new Function("foundryTest", "foundryExpect", body)).not.toThrow();
  });

  it("is not counted in the size limit, which is about the agent's own file", () => {
    const src = readFileSync("lib/pipeline/sandbox.ts", "utf8");
    expect(src).toMatch(/Buffer\.byteLength\(spec\) > MAX_SPEC_BYTES/);
    // a file at the limit is still accepted and grows past it only by our appended text
    const full = "x".repeat(MAX_SPEC_BYTES);
    expect(Buffer.byteLength(withAfterUse(full))).toBeGreaterThan(MAX_SPEC_BYTES);
    expect(Buffer.byteLength(full)).not.toBeGreaterThan(MAX_SPEC_BYTES);
  });
});

// The hook itself, run here with a stand-in for the page: what it does, not what its text says. (In a real
// browser it is run by `npm run check:smoke`, which CI cannot do.)
describe("the phone-width check, run", () => {
  type Size = { width: number; height: number };
  type Hook = (
    fixtures: { context: { pages: () => unknown[] } },
    testInfo: {
      status: string;
      expectedStatus: string;
      title: string;
      timeout?: number;
      duration?: number;
    },
  ) => Promise<void>;

  function load(): Hook {
    const hooks: Hook[] = [];
    const foundryTest = { afterEach: (fn: Hook) => hooks.push(fn) };
    const foundryExpect = (value: number, message: string) => ({
      toBeLessThanOrEqual(limit: number) {
        if (!(value <= limit)) throw new Error(message);
      },
    });
    new Function("foundryTest", "foundryExpect", AFTER_USE_SOURCE.replace(/^import .*$/m, ""))(
      foundryTest,
      foundryExpect,
    );
    expect(hooks).toHaveLength(1);
    return hooks[0];
  }

  /** A page that reports the given overflows, one per measurement. */
  function fakePage(
    wides: number[],
    opts: {
      url?: string;
      closed?: boolean;
      reload?: () => void;
      /** no heading once opened again: the app is not there */
      gone?: boolean;
      /** the page never answers a measurement */
      hangs?: boolean;
    } = {},
  ) {
    const log: string[] = [];
    let size: Size = { width: 640, height: 480 };
    return {
      log,
      size: () => size,
      page: {
        isClosed: () => opts.closed ?? false,
        url: () => opts.url ?? "http://127.0.0.1:3000/",
        viewportSize: () => size,
        setViewportSize: async (next: Size) => {
          size = next;
          log.push(`size ${next.width}`);
        },
        locator: (what: string) => ({
          first: () => ({
            isVisible: async () => {
              log.push(`looks for ${what}`);
              return !opts.gone;
            },
          }),
        }),
        evaluate: async () => {
          log.push(`measure at ${size.width}`);
          if (opts.hangs) await new Promise(() => {});
          const wide = wides.shift() ?? 0;
          return { wide, widest: wide > 0 ? "li.item" : "" };
        },
        reload: async (options: unknown) => {
          log.push("reload " + JSON.stringify(options));
          opts.reload?.();
        },
        waitForTimeout: async (ms: number) => {
          log.push(`wait ${ms}`);
        },
      },
    };
  }
  const passed = { status: "passed", expectedStatus: "passed", title: "adds a card" };
  /** The test's browser window, holding these pages. */
  const ctx = (...pages: unknown[]) => ({ context: { pages: () => pages } });
  /** Runs it and gives back what it printed. */
  async function printed(run: () => Promise<unknown>): Promise<string[]> {
    const said: string[] = [];
    const real = console.log;
    console.log = (...args: unknown[]) => void said.push(args.join(" "));
    try {
      await run();
    } finally {
      console.log = real;
    }
    return said;
  }

  it("measures once at 390px and puts the window back when the page fits", async () => {
    const fake = fakePage([0]);
    await load()(ctx(fake.page), passed);
    expect(fake.log).toEqual(["size 390", "measure at 390", "size 640"]);
    expect(fake.size()).toEqual({ width: 640, height: 480 });
  });

  it("opens the page again when it sticks out, and passes if it then fits", async () => {
    const fake = fakePage([40, 0]);
    await load()(ctx(fake.page), passed);
    expect(fake.log).toEqual([
      "size 390",
      "measure at 390",
      'reload {"timeout":4000}',
      // an app may draw what it saved a moment after loading
      "wait 400",
      "looks for h1",
      "measure at 390",
      "size 640",
    ]);
  });

  it("tells the agent the app is at fault, and cuts a long test name", async () => {
    const fake = fakePage([40, 126]);
    const long = { ...passed, title: "t".repeat(300) };
    const error = await load()(ctx(fake.page), long).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toContain(`after the test "${"t".repeat(80)}";`);
    // read by the Browser Tester and, as feedback, by both engineers: it must name the browser test, so
    // the Logic engineer does not take it for the unit tests it owns
    expect(message).toContain(
      "This comes from our own check, not from the browser test: the layout of the app is at fault and must be fixed, and changing the browser test does not help",
    );
    expect(message).not.toContain("do not change the test");
    // still one line, found whole by our own check's line picker
    expect(kitFailures(`    Error: ${message}\n`)).toBe(message);
  });

  it("measures a slow test too: Playwright gives hooks a time of their own", async () => {
    const fake = fakePage([40, 126]);
    await expect(
      load()(ctx(fake.page), { ...passed, timeout: 15000, duration: 14000 }),
    ).rejects.toThrow("the page is 126px wider");
  });

  it("measures the page the test itself opened, the last one of the app still open", async () => {
    const blank = fakePage([0], { url: "about:blank" });
    const first = fakePage([0]);
    const mine = fakePage([40, 126]);
    const shut = fakePage([0], { closed: true });
    await expect(load()(ctx(blank.page, first.page, mine.page, shut.page), passed)).rejects.toThrow(
      "the page is 126px wider",
    );
    expect(first.log).toEqual([]);
    expect(blank.log).toEqual([]);
    // it never asks Playwright for a page: that would open a blank one, and its picture
    expect(AFTER_USE_SOURCE).toMatch(/afterEach\(async \(\{ context \}, testInfo\)/);
  });

  it("says so when the test left no page of the app open", async () => {
    const hook = load();
    expect(await printed(() => hook(ctx(), passed))).toEqual([
      'phone-width check after the test "adds a card" not done: the test left no open page of the app',
    ]);
    // but stays quiet about a test that did not pass
    expect(await printed(() => hook(ctx(), { ...passed, status: "failed" }))).toEqual([]);
  });

  it("does not take an empty page for one that fits: the app must be there once opened again", async () => {
    const fake = fakePage([126, 0], { gone: true });
    const hook = load();
    expect(await printed(() => hook(ctx(fake.page), passed))).toEqual([
      'phone-width check after the test "adds a card" not done: the app was not there once the page was opened again',
    ]);
    expect(fake.size()).toEqual({ width: 640, height: 480 });
  });

  it("gives up on a page that stops answering, without failing the test", async () => {
    vi.useFakeTimers();
    try {
      const fake = fakePage([126], { hangs: true });
      const hook = load();
      const run = printed(() => hook(ctx(fake.page), passed));
      await vi.advanceTimersByTimeAsync(9000);
      expect(await run).toEqual([
        'phone-width check after the test "adds a card" not done: the page did not answer in time',
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says when it found no element to name", async () => {
    const fake = fakePage([40, 1]);
    fake.page.evaluate = async () => ({ wide: 1, widest: "" });
    await expect(load()(ctx(fake.page), passed)).rejects.toThrow(
      "the element sticking out furthest is not found. This comes",
    );
  });

  it("builds its message before the line that fails, which Playwright prints with every failure", () => {
    const failing = AFTER_USE_SOURCE.split("\n").find((l) => l.includes("foundryExpect("));
    expect(failing?.trim()).toBe("foundryExpect(found.wide, message).toBeLessThanOrEqual(0);");
  });

  it("fails, naming the test and the element, when it still sticks out after that, with the window put back", async () => {
    const fake = fakePage([40, 126]);
    await expect(load()(ctx(fake.page), passed)).rejects.toThrow(
      'the page is 126px wider than a 390px phone screen after the test "adds a card"; the element sticking out furthest is li.item',
    );
    expect(fake.size()).toEqual({ width: 640, height: 480 });
  });

  it.each([
    ["a test that failed", { ...passed, status: "failed" }, {}],
    ["a test that timed out", { ...passed, status: "timedOut" }, {}],
    ["a test that skipped itself", { ...passed, status: "skipped", expectedStatus: "skipped" }, {}],
    ["a page that was never opened", passed, { url: "about:blank" }],
    ["a closed page", passed, { closed: true }],
  ])("leaves %s alone", async (_name, info, opts) => {
    const fake = fakePage([126, 126], opts);
    await load()(ctx(fake.page), info);
    expect(fake.log).toEqual([]);
  });

  it("does not fail a passed test when the page cannot be opened again", async () => {
    const fake = fakePage([126, 126], {
      reload: () => {
        throw new Error("page.reload: Timeout 4000ms exceeded.");
      },
    });
    const said: string[] = [];
    const real = console.log;
    console.log = (...args: unknown[]) => void said.push(args.join(" "));
    try {
      await expect(load()(ctx(fake.page), passed)).resolves.toBeUndefined();
    } finally {
      console.log = real;
    }
    // the run's output says the check was not done, and why
    expect(said).toEqual([
      'phone-width check after the test "adds a card" not done: page.reload: Timeout 4000ms exceeded.',
    ]);
    // and the window is still put back
    expect(fake.size()).toEqual({ width: 640, height: 480 });
  });
});
