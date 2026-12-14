import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BROWSER_COMMAND,
  noFeatureTests,
  NO_FEATURE_TESTS_NOTE,
  RUN_CONFIG_SOURCE,
} from "@/lib/pipeline/sandbox";

// Playwright's list reporter, as the sandbox prints it (shortened).
const BOTH = `Running 2 tests using 1 worker

  ✓  1 e2e/smoke.spec.mjs:2:1 › the app loads with a heading and no errors (512ms)
  ✓  2 e2e/zz-feature.spec.mjs:2:1 › adds a card (770ms)

  2 passed (3.2s)
`;
const SMOKE_ONLY = `Running 1 test using 1 worker

  ✓  1 e2e/smoke.spec.mjs:2:1 › the app loads with a heading and no errors (512ms)

  1 passed (2.1s)
`;

describe("a browser run whose test file holds no test", () => {
  it("is told apart from a run that walked the story: our smoke test alone is not the Browser Tester's check", () => {
    expect(noFeatureTests(SMOKE_ONLY)).toBe(true);
    expect(noFeatureTests(BOTH)).toBe(false);
  });

  it("still sees the agent's test through colour codes and Windows paths", () => {
    const esc = String.fromCharCode(27);
    expect(
      noFeatureTests(BOTH.replace("e2e/zz-feature", `${esc}[2me2e${esc}[22m\\zz-feature`)),
    ).toBe(false);
  });

  it("does not take a failed agent test for a missing one", () => {
    expect(
      noFeatureTests(BOTH.replace("✓  2", "✘  2").replace("2 passed", "1 failed\n  1 passed")),
    ).toBe(false);
  });

  it("fails the run, and tells the Browser Tester what is missing", () => {
    const src = readFileSync("lib/pipeline/sandbox.ts", "utf8");
    // only a run that would otherwise pass is turned into this failure: a run that failed keeps its own reason
    expect(src).toMatch(/const empty = run\.exitCode === 0 && noFeatureTests\(out\);/);
    expect(src).toMatch(
      /const ok = run\.exitCode === 0 && \/\\d\+ passed\/\.test\(out\) && !empty;/,
    );
    expect(NO_FEATURE_TESTS_NOTE).toMatch(/no test that ran/);
    // the note also reaches the engineers as feedback: it must not read as a fault of the app
    expect(NO_FEATURE_TESTS_NOTE).toMatch(/not the app/);
    expect(NO_FEATURE_TESTS_NOTE).toMatch(/at least one test/);
  });

  /** The shell line's own pattern for the agent's list line, as a JavaScript one. */
  const listLine = () => {
    const grep = /grep -a -m1 -E '([^']*)' \/tmp\/pw-run\.log; /.exec(BROWSER_COMMAND);
    expect(grep).not.toBeNull();
    expect(BROWSER_COMMAND.indexOf(grep![0])).toBeLessThan(BROWSER_COMMAND.indexOf("tail -c 6000"));
    return new RegExp(grep![1], "m");
  };

  it("finds the agent's test in a log longer than the part that is kept", () => {
    // only the last 6,000 bytes come back: a chatty app could push the list line out, and a run that did
    // walk the story would be failed as empty. So the shell line prints that list line first, from the whole log.
    const found = listLine().exec(BOTH)?.[0];
    expect(found).toBe("  ✓  2 e2e/zz-feature.spec.mjs:2");
    // what the runner then gets: that line, and a tail with no list in it
    expect(noFeatureTests(`${found}\n${"console noise\n".repeat(500)}  2 passed (3.2s)\n`)).toBe(
      false,
    );
    // and the smoke test's own line is not taken for it
    expect(listLine().test(SMOKE_ONLY)).toBe(false);
    // nor the file's name without a list line's shape: the shell must not print what the check then refuses
    expect(listLine().test("warning: zz-feature.spec.mjs: something")).toBe(false);
  });

  it("does not count a test that was skipped: nothing of the story was walked", () => {
    const skipped = BOTH.replace("✓  2", "-  2").replace("2 passed", "1 skipped\n  1 passed");
    expect(noFeatureTests(skipped)).toBe(true);
    expect(listLine().test(skipped)).toBe(false);
    // one skipped and one that ran is a run that walked something
    const mixed = skipped.replace(
      "\n\n  1 skipped",
      "\n  ok 3 e2e/zz-feature.spec.mjs:9:1 › ticks a card (300ms)\n\n  1 skipped",
    );
    expect(noFeatureTests(mixed)).toBe(false);
    expect(listLine().exec(mixed)?.[0]).toBe("  ok 3 e2e/zz-feature.spec.mjs:9");
  });

  it("refuses a test file that would switch our smoke test off", () => {
    // test.only in the agent's file would make Playwright run that test alone
    expect(RUN_CONFIG_SOURCE).toMatch(/\n  forbidOnly: true,\n/);
  });

  it("goes by a line of the list, not by the file's name turning up anywhere", () => {
    expect(noFeatureTests(`${SMOKE_ONLY}\nsee zz-feature.spec for the story\n`)).toBe(true);
  });
});
