import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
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
    fixtures: { page: unknown },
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
    opts: { url?: string; closed?: boolean; reload?: () => void } = {},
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
        evaluate: async () => {
          log.push(`measure at ${size.width}`);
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

  it("measures once at 390px and puts the window back when the page fits", async () => {
    const fake = fakePage([0]);
    await load()({ page: fake.page }, passed);
    expect(fake.log).toEqual(["size 390", "measure at 390", "size 640"]);
    expect(fake.size()).toEqual({ width: 640, height: 480 });
  });

  it("opens the page again when it sticks out, and passes if it then fits", async () => {
    const fake = fakePage([40, 0]);
    await load()({ page: fake.page }, passed);
    expect(fake.log).toEqual([
      "size 390",
      "measure at 390",
      'reload {"timeout":4000}',
      // an app may draw what it saved a moment after loading
      "wait 400",
      "measure at 390",
      "size 640",
    ]);
  });

  it("tells the agent the app is at fault, and cuts a long test name", async () => {
    const fake = fakePage([40, 126]);
    const long = { ...passed, title: "t".repeat(300) };
    const error = await load()({ page: fake.page }, long).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toContain(`after the test "${"t".repeat(80)}";`);
    expect(message).toContain("the app is at fault, so do not change the test to get past it");
    // still one line, found whole by our own check's line picker
    expect(kitFailures(`    Error: ${message}\n`)).toBe(message);
  });

  it("leaves a slow test alone and says so, since it runs inside the test's own time", async () => {
    const said: unknown[] = [];
    const real = console.log;
    console.log = (...args: unknown[]) => void said.push(args.join(" "));
    try {
      const fake = fakePage([126, 126]);
      await load()({ page: fake.page }, { ...passed, timeout: 15000, duration: 9000 });
      expect(fake.log).toEqual([]);
      // with time to spare it does measure
      const quick = fakePage([0]);
      await load()({ page: quick.page }, { ...passed, timeout: 15000, duration: 2000 });
      expect(quick.log).toContain("measure at 390");
    } finally {
      console.log = real;
    }
    expect(said).toEqual([
      'phone-width check after the test "adds a card" not done: the test left too little of its time',
    ]);
  });

  it("fails, naming the test and the element, when it still sticks out after that, with the window put back", async () => {
    const fake = fakePage([40, 126]);
    await expect(load()({ page: fake.page }, passed)).rejects.toThrow(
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
    await load()({ page: fake.page }, info);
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
      await expect(load()({ page: fake.page }, passed)).resolves.toBeUndefined();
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
