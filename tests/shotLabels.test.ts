import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { shotLabels } from "@/lib/pipeline/sandbox";

// Playwright's output folder for a test: <file>-<test name>-chromium
// (the first word of the file's name is dropped: "smoke-the-app-loads" reads "the app loads", and the agent's
// file, zz-feature.spec.mjs, reads "feature ...", as it always has)
const folder = (test: string) => `smoke-${test.replace(/ /g, "-")}-chromium`;

describe("shotLabels", () => {
  it("turns a test's output folder into its name in plain words", () => {
    expect(shotLabels([folder("the app loads"), "zz-feature-adds-a-card-chromium-retry1"])).toEqual(
      ["the app loads", "feature adds a card"],
    );
  });

  it("cuts a long name at 70 characters", () => {
    const [label] = shotLabels([folder("a".repeat(90))]);
    expect(label).toHaveLength(70);
  });

  it("numbers names that are equal once cut, so the page does not show one picture for two tests", () => {
    const same = "x".repeat(70);
    const labels = shotLabels([
      folder(same + " one"),
      folder(same + " two"),
      folder(same + " three"),
    ]);
    expect(new Set(labels).size).toBe(3);
    expect(labels[0]).toBe(same);
    expect(labels[1]).toMatch(/ \(2\)$/);
    expect(labels[2]).toMatch(/ \(3\)$/);
    for (const label of labels) expect(label.length).toBeLessThanOrEqual(70);
  });

  it("returns nothing for no folders", () => {
    expect(shotLabels([])).toEqual([]);
  });

  it("keeps numbered labels unique and within 70 characters past nine repeats", () => {
    const same = "y".repeat(70);
    const labels = shotLabels(Array.from({ length: 12 }, (_, i) => folder(same + " n" + i)));
    expect(new Set(labels).size).toBe(12);
    expect(labels[11]).toMatch(/ \(12\)$/);
    for (const label of labels) expect(label.length).toBeLessThanOrEqual(70);
  });

  it("does not number short names that merely differ, and numbers a repeat of a short name", () => {
    expect(shotLabels([folder("a b"), folder("a c"), folder("a b")])).toEqual([
      "a b",
      "a c",
      "a b (2)",
    ]);
  });

  it("is what the browser runner uses", () => {
    expect(readFileSync("lib/pipeline/sandbox.ts", "utf8")).toMatch(/shotLabels\(/g);
  });
});

describe("the eval script's --runs", () => {
  it("is read by name, so a command without it is refused and never takes another word as the count", () => {
    const script = readFileSync("scripts/run-eval.ts", "utf8");
    expect(script).toMatch(/const runsArg = value\("--runs"\)/);
    expect(script).not.toMatch(/args\[args\.indexOf\("--runs"\) \+ 1\]/);
  });
});
