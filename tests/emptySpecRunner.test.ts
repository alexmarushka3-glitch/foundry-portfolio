import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A fake Vercel Sandbox: the browser command returns whatever `state.out` / `state.code` say.
const state = vi.hoisted(() => ({ out: "", code: 0, stopped: 0 }));
vi.mock("@vercel/sandbox", () => ({
  Sandbox: {
    create: vi.fn(async () => ({
      runCommand: vi.fn(async (_cmd: string, args: string[]) => {
        const isBrowser = String(args?.[1] ?? "").includes("playwright test");
        return {
          exitCode: isBrowser ? state.code : 0,
          stdout: async () => (isBrowser ? state.out : ""),
          stderr: async () => "",
        };
      }),
      writeFiles: vi.fn(async () => {}),
      updateNetworkPolicy: vi.fn(async () => {}),
      fs: { readFile: vi.fn(async () => null) },
      stop: vi.fn(async () => {
        state.stopped++;
      }),
    })),
  },
}));

import { createSandboxBrowserRunner, NO_FEATURE_TESTS_NOTE } from "@/lib/pipeline/sandbox";

const ESC = String.fromCharCode(27);
const SMOKE = "  ✓  1 e2e/smoke.spec.mjs:2:1 › the app loads with a heading and no errors (512ms)";
const FEATURE = "  ✓  2 e2e/zz-feature.spec.mjs:2:1 › adds a card (770ms)";
const run = () => createSandboxBrowserRunner()({}, "test('x', async () => {})");

describe("the sandbox browser runner and a test file with no test in it", () => {
  const before = process.env.FOUNDRY_SANDBOX_SNAPSHOT;
  beforeEach(() => {
    process.env.FOUNDRY_SANDBOX_SNAPSHOT = "snap_test";
    state.out = "";
    state.code = 0;
    state.stopped = 0;
  });
  afterEach(() => {
    if (before === undefined) delete process.env.FOUNDRY_SANDBOX_SNAPSHOT;
    else process.env.FOUNDRY_SANDBOX_SNAPSHOT = before;
  });

  it("fails a passing run that listed only the smoke test, with the note in front of the output", async () => {
    state.out = `Running 1 test using 1 worker\n\n${SMOKE}\n\n  1 passed (2s)\n`;
    const r = await run();
    expect(r).toMatchObject({
      ran: true,
      ok: false,
      summary: "real browser: the test file had no test in it",
    });
    expect(r.output.startsWith(NO_FEATURE_TESTS_NOTE)).toBe(true);
    expect(r.output).toContain("1 passed");
    expect(state.stopped).toBe(1);
  });

  it("passes a run that listed the agent's test too", async () => {
    state.out = `Running 2 tests\n${SMOKE}\n${FEATURE}\n\n  2 passed (3s)\n`;
    const r = await run();
    expect(r).toMatchObject({ ran: true, ok: true, summary: "real browser: 2 passed, 0 failed" });
    expect(r.output).not.toContain(NO_FEATURE_TESTS_NOTE);
  });

  it("sees the agent's test through colour codes", async () => {
    state.out = `${SMOKE}\n${FEATURE.replace("zz-feature", `${ESC}[2mzz-feature${ESC}[22m`)}\n  2 passed\n`;
    expect((await run()).ok).toBe(true);
  });

  it("keeps a failing run's own reason: no empty-file note when the exit code is not 0", async () => {
    state.code = 1;
    state.out = `${SMOKE}\n  1 failed\n  1 passed\n`;
    const r = await run();
    expect(r.ok).toBe(false);
    expect(r.summary).toBe("real browser: 1 passed, 1 failed");
    expect(r.output).not.toContain(NO_FEATURE_TESTS_NOTE);
  });

  it("decides on the whole output, not the shortened tail: a long log still shows the agent's test", async () => {
    state.out = `${SMOKE}\n${FEATURE}\n` + "x".repeat(10_000) + "\n  2 passed\n";
    const r = await run();
    expect(r.ok).toBe(true);
    expect(r.output.length).toBeLessThan(3_000);
  });

  it("fails output with no tests at all ('0 passed' or no counts) even on exit 0", async () => {
    state.out = "Running 0 tests using 0 workers\n";
    expect((await run()).ok).toBe(false);
    state.out = "  0 passed (1s)\n";
    const r = await run();
    expect(r.ok).toBe(false);
    expect(r.summary).toBe("real browser: the test file had no test in it");
  });
});
