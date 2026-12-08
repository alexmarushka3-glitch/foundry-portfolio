import { describe, expect, it } from "vitest";
import { applyEvent, startLive, toRun } from "@/lib/liveRun";
import type { FoundryEvent } from "@/lib/types";

const play = (events: [FoundryEvent, number][]) =>
  events.reduce((s, [e, at]) => applyEvent(s, e, at), startLive("idea"));

const finished: [FoundryEvent, number][] = [
  [{ type: "mode", mode: "live" }, 0],
  [{ type: "start", agent: "researcher", round: 1, model: "m" }, 10],
  [{ type: "token", agent: "researcher", round: 1, text: "he" }, 20],
  [{ type: "token", agent: "researcher", round: 1, text: "llo" }, 30],
  [
    {
      type: "usage",
      agent: "researcher",
      round: 1,
      inputTokens: 5,
      outputTokens: 5,
      costUsd: 0.01,
    },
    40,
  ],
  [{ type: "done", agent: "researcher", round: 1, ms: 35 }, 45],
  [{ type: "start", agent: "e2e", round: 1, model: "m" }, 50],
  [{ type: "done", agent: "e2e", round: 1, ms: 5 }, 55],
  [{ type: "verdict", gate: "e2e", round: 1, approved: false }, 56],
  [{ type: "finish", ms: 60, rounds: 1, approved: false }, 60],
];

describe("applyEvent", () => {
  it("builds steps from start, token, done and verdict events without mutating earlier state", () => {
    const initial = startLive("idea");
    const state = play(finished);
    expect(initial.steps).toEqual([]);
    const researcher = state.steps.find((s) => s.agent === "researcher")!;
    expect(researcher).toMatchObject({ text: "hello", status: "done", ms: 35, start: 10, end: 45 });
    expect(state.steps.find((s) => s.agent === "e2e")!.passed).toBe(false);
    expect(state.costUsd).toBeCloseTo(0.01);
    expect(state.mode).toBe("live");
  });

  it("keeps rounds apart", () => {
    const state = play([
      [{ type: "start", agent: "backend", round: 1, model: "m" }, 0],
      [{ type: "start", agent: "backend", round: 2, model: "m" }, 5],
      [{ type: "token", agent: "backend", round: 2, text: "x" }, 6],
    ]);
    expect(state.steps.map((s) => s.text)).toEqual(["", "x"]);
  });
});

describe("toRun", () => {
  it("turns a finished stream into a scrubbable run", () => {
    const run = toRun(play(finished), 100)!;
    expect(run.mode).toBe("live");
    expect(run.total).toBeGreaterThan(55);
    expect(run.costUsd).toBeCloseTo(0.01);
    expect(run.approved).toBe(false);
  });

  it("keeps the reason a run was simulated, so the finished run can still show it", () => {
    const why = "You've used 2 live runs this hour, so this one is a simulation.";
    const simulated = finished.map(([e, at]) => [
      e.type === "mode" ? { type: "mode", mode: "simulated", reason: why } : e,
      at,
    ]) as typeof finished;
    const run = toRun(play(simulated), 100)!;
    expect(run.mode).toBe("simulated");
    expect(run.reason).toBe(why);
  });

  it("returns nothing when the stream ended without a finish event", () => {
    expect(toRun(play(finished.slice(0, 5)), 100)).toBeNull();
    const errored = play([[{ type: "error", message: "boom" }, 1]]);
    expect(errored.error).toBe("boom");
    expect(toRun(errored, 100)).toBeNull();
  });

  it("carries an approved run's files onto the run", () => {
    const files = { "src/db.js": "x" };
    const run = toRun(
      play([...finished.slice(0, -1), [{ type: "files", files }, 58], finished.at(-1)!]),
      100,
    )!;
    expect(run.files).toEqual(files);
    expect(run.filesSig).toBeUndefined();
    const signed = toRun(
      play([
        ...finished.slice(0, -1),
        [{ type: "files", files, sig: "a".repeat(64) }, 58],
        finished.at(-1)!,
      ]),
      100,
    )!;
    expect(signed.filesSig).toBe("a".repeat(64));
    expect(toRun(play(finished), 100)!.files).toBeUndefined();
  });

  it("hides the cost of a simulation", () => {
    const sim = play([[{ type: "mode", mode: "simulated" }, 0], ...finished.slice(1)]);
    expect(toRun(sim, 100)!.costUsd).toBeUndefined();
  });
});

describe("tool events", () => {
  it("show each tool call as a line in the agent's output, marking failures", () => {
    let s = startLive("x");
    s = applyEvent(s, { type: "start", agent: "backend", round: 1, model: "m" }, 0);
    s = applyEvent(s, { type: "token", agent: "backend", round: 1, text: "Looking." }, 1);
    s = applyEvent(
      s,
      { type: "tool", agent: "backend", round: 1, label: "read_file src/db.js", ok: true },
      2,
    );
    s = applyEvent(
      s,
      {
        type: "tool",
        agent: "backend",
        round: 1,
        label: "write_file package.json (not allowed)",
        ok: false,
      },
      3,
    );
    expect(s.steps[0].text).toBe(
      "Looking.\n› read_file src/db.js\n› write_file package.json (not allowed) (failed)\n",
    );
  });
});

describe("shot events", () => {
  it("attach browser pictures to the agent's step and carry them into the finished run", () => {
    let s = startLive("x");
    s = applyEvent(s, { type: "mode", mode: "live" }, 0);
    s = applyEvent(s, { type: "start", agent: "e2e", round: 1, model: "m" }, 1);
    s = applyEvent(
      s,
      { type: "shot", agent: "e2e", round: 1, label: "adds a task", png: "AAAA" },
      2,
    );
    s = applyEvent(
      s,
      { type: "shot", agent: "e2e", round: 1, label: "deletes it", png: "BBBB" },
      3,
    );
    s = applyEvent(s, { type: "done", agent: "e2e", round: 1, ms: 5 }, 4);
    s = applyEvent(s, { type: "finish", ms: 10, rounds: 1, approved: true }, 5);
    expect(s.steps[0].shots).toEqual([
      { label: "adds a task", png: "AAAA" },
      { label: "deletes it", png: "BBBB" },
    ]);
    expect(toRun(s, 6)!.steps[0].shots).toHaveLength(2);
  });

  // The Browser Tester may run the browser more than once in a round (its own test was wrong, it fixed it and
  // ran again). Each run sends its pictures under the same names. The tip example recorded on Dec 7, 2026 has
  // two runs: the page showed four pictures, two of them twice, with nothing saying which run each was from.
  it("keeps one picture per name in a step: a later browser run's picture takes the earlier one's place", () => {
    let s = startLive("x");
    s = applyEvent(s, { type: "mode", mode: "live" }, 0);
    s = applyEvent(s, { type: "start", agent: "e2e", round: 1, model: "m" }, 1);
    const shot = (label: string, png: string, at: number) =>
      (s = applyEvent(s, { type: "shot", agent: "e2e", round: 1, label, png }, at));
    shot("the app loads", "LOAD1", 2);
    shot("feature flow", "FAILED", 3);
    s = applyEvent(
      s,
      {
        type: "tool",
        agent: "e2e",
        round: 1,
        label: "real browser: 1 passed, 1 failed",
        ok: false,
      },
      4,
    );
    shot("the app loads", "LOAD2", 5);
    shot("feature flow", "PASSED", 6);
    expect(s.steps[0].shots).toEqual([
      { label: "the app loads", png: "LOAD2" },
      { label: "feature flow", png: "PASSED" },
    ]);
    // the failed run is still said in words: nothing about it is hidden
    expect(s.steps[0].text).toContain("real browser: 1 passed, 1 failed (failed)");
    // another round is another step, with pictures of its own
    s = applyEvent(s, { type: "start", agent: "e2e", round: 2, model: "m" }, 7);
    s = applyEvent(
      s,
      { type: "shot", agent: "e2e", round: 2, label: "the app loads", png: "ROUND2" },
      8,
    );
    expect(s.steps[0].shots).toHaveLength(2);
    expect(s.steps.at(-1)!.shots).toEqual([{ label: "the app loads", png: "ROUND2" }]);
  });
});

describe("pr events", () => {
  it("keep the pull request link on the finished run", () => {
    let s = startLive("x");
    s = applyEvent(s, { type: "mode", mode: "live" }, 0);
    s = applyEvent(s, { type: "start", agent: "release", round: 1, model: "m" }, 1);
    s = applyEvent(s, { type: "pr", url: "https://github.com/a/b/pull/3", number: 3 }, 2);
    s = applyEvent(s, { type: "done", agent: "release", round: 1, ms: 2 }, 3);
    s = applyEvent(s, { type: "finish", ms: 5, rounds: 1, approved: true }, 4);
    expect(toRun(s, 5)!.pr).toEqual({ url: "https://github.com/a/b/pull/3", number: 3 });
  });
});
