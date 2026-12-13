import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AFTER_USE_SOURCE, kitFailures, SMOKE_SOURCE, withAfterUse } from "@/lib/pipeline/sandbox";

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
    expect(AFTER_USE_SOURCE).toMatch(/testInfo\.status !== testInfo\.expectedStatus/);
  });

  it("only fails when the page still sticks out once opened again at that width", () => {
    // an app that sizes something when it loads would otherwise fail for the window having been wider
    expect(AFTER_USE_SOURCE).toMatch(/page\.reload\(\)/);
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
});
