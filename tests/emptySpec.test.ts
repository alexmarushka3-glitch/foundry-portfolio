import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BROWSER_COMMAND, noFeatureTests, NO_FEATURE_TESTS_NOTE } from "@/lib/pipeline/sandbox";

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
    expect(NO_FEATURE_TESTS_NOTE).toMatch(/no test/);
    expect(NO_FEATURE_TESTS_NOTE).toMatch(/at least one test/);
  });

  it("finds the agent's test in a log longer than the part that is kept", () => {
    // only the last 6,000 bytes come back: a chatty app could push the list line out, and a run that did
    // walk the story would be failed as empty. So the shell line prints that list line first, from the whole log.
    const grep = /grep -a -o -m1 '([^']*)' \/tmp\/pw-run\.log; /.exec(BROWSER_COMMAND);
    expect(grep).not.toBeNull();
    expect(BROWSER_COMMAND.indexOf(grep![0])).toBeLessThan(BROWSER_COMMAND.indexOf("tail -c 6000"));
    const found = new RegExp(grep![1]).exec(BOTH)?.[0];
    expect(found).toBe("e2e/zz-feature.spec.mjs:2");
    // what the runner then gets: that line, and a tail with no list in it
    expect(noFeatureTests(`${found}\n${"console noise\n".repeat(500)}  2 passed (3.2s)\n`)).toBe(
      false,
    );
    // and the smoke test's own line is not taken for it
    expect(new RegExp(grep![1]).test(SMOKE_ONLY)).toBe(false);
  });

  it("goes by a line of the list, not by the file's name turning up anywhere", () => {
    expect(noFeatureTests(`${SMOKE_ONLY}\nsee zz-feature.spec for the story\n`)).toBe(true);
  });
});
