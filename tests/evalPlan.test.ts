import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  EVAL_REQUESTS,
  EXAMPLE_REQUESTS,
  MAX_EVAL_RUNS,
  UPPER_COST_PER_RUN_USD,
  planBatch,
} from "@/lib/eval/plan";
import { findServerRecording } from "@/lib/server/liveRecordings";
import { validateIdea } from "@/lib/spec";

describe("planBatch", () => {
  it("cycles through the fixed requests so every kind of change is tried", () => {
    const plan = planBatch(EVAL_REQUESTS.length * 2);
    expect(plan.requests).toHaveLength(EVAL_REQUESTS.length * 2);
    expect(plan.requests.slice(0, EVAL_REQUESTS.length)).toEqual(EVAL_REQUESTS);
    expect(plan.requests.slice(EVAL_REQUESTS.length)).toEqual(EVAL_REQUESTS);
  });

  it("states the most the batch can cost, so the cost is shown before anything runs", () => {
    expect(planBatch(10).maxCostUsd).toBeCloseTo(10 * UPPER_COST_PER_RUN_USD, 5);
  });

  it("refuses a batch bigger than the cap", () => {
    expect(() => planBatch(MAX_EVAL_RUNS + 1)).toThrow(/at most/);
  });

  it.each([0, -1, 1.5, Number.NaN])("refuses %s runs", (n) => {
    expect(() => planBatch(n)).toThrow(/whole number/);
  });

  it("can start at a later idea in the list, and still goes round", () => {
    expect(planBatch(1, EVAL_REQUESTS, 2).requests).toEqual([EVAL_REQUESTS[1]]);
    expect(planBatch(2, EVAL_REQUESTS, EVAL_REQUESTS.length).requests).toEqual([
      EVAL_REQUESTS[EVAL_REQUESTS.length - 1],
      EVAL_REQUESTS[0],
    ]);
    expect(planBatch(2, EVAL_REQUESTS, 1)).toEqual(planBatch(2));
  });

  it.each([0, 1.5, Number.NaN, EVAL_REQUESTS.length + 1])("refuses to start at idea %s", (n) => {
    expect(() => planBatch(1, EVAL_REQUESTS, n)).toThrow(/start at/i);
  });

  it("uses only ideas a visitor could type, so the test matches what visitors can do", () => {
    for (const r of EVAL_REQUESTS) expect(validateIdea(r)).toEqual({ ok: true, idea: r });
  });

  // On Dec 7, 2026 six of eight "runs" were free replays of the recordings and measured nothing.
  it("uses no idea that is a recorded example: the pipeline would replay it instead of running it", () => {
    for (const r of EVAL_REQUESTS) expect(findServerRecording(r), r).toBeUndefined();
    // (the check can fail: a recorded example's own request is found)
    expect(
      findServerRecording("A tip calculator that splits the bill between friends"),
    ).toBeDefined();
  });

  it("keeps the examples' ideas in a list of their own, which the recorder uses", () => {
    expect(EXAMPLE_REQUESTS).toHaveLength(3);
    for (const r of EXAMPLE_REQUESTS) {
      expect(findServerRecording(r), r).toBeDefined();
      expect(EVAL_REQUESTS).not.toContain(r);
      expect(validateIdea(r)).toEqual({ ok: true, idea: r });
    }
    expect(planBatch(3, EXAMPLE_REQUESTS).requests).toEqual(EXAMPLE_REQUESTS);
    const recorder = readFileSync("scripts/record-live-runs.ts", "utf8");
    expect(recorder).toMatch(/planBatch\(Number\(countArg\), EXAMPLE_REQUESTS\)/);
  });

  it("the eval script passes --start on, wants --out with it, and refuses a flag it does not know", () => {
    const script = readFileSync("scripts/run-eval.ts", "utf8");
    expect(script).toMatch(/planBatch\(Number\(runsArg\), EVAL_REQUESTS, startArg\)/);
    // a missing value is refused before anything is spent, like the two path flags
    expect(script).toMatch(/\["--out", "--save-apps", "--start"\]/);
    // a chosen idea is a trial: it must not land in the recorded results
    expect(script).toMatch(/flag\("--start"\) && !flag\("--out"\)/);
    // --start=2 or a typo would otherwise be ignored and idea 1 paid for
    expect(script).toMatch(/KNOWN_FLAGS/);
  });

  it("the eval script reads --runs by name, so without the flag no other word is taken as the count", () => {
    const script = readFileSync("scripts/run-eval.ts", "utf8");
    // value() gives undefined without the flag, and planBatch refuses Number(undefined)
    expect(script).toMatch(
      /const value = \(name: string\) => \(flag\(name\) \? args\[args\.indexOf\(name\) \+ 1\] : undefined\);/,
    );
    expect(script).toMatch(/const runsArg = value\("--runs"\)/);
    expect(script).not.toMatch(/args\[args\.indexOf\("--runs"\) \+ 1\]/);
    expect(() => planBatch(Number(undefined))).toThrow(/whole number/);
  });
});
