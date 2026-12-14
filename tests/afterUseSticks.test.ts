import { describe, expect, it, vi } from "vitest";
import { runPipeline, type LlmClient } from "@/lib/pipeline";
import { afterUseFailures } from "@/lib/pipeline/sandbox";
import type { FoundryEvent } from "@/lib/types";

const ESC = String.fromCharCode(27);
const line = (test: string, px = 40) =>
  `the page is ${px}px wider than a 390px phone screen after the test "${test}"; the element sticking out furthest is li.item. This check is not part of the test file: fix the app`;

describe("afterUseFailures", () => {
  it("returns the line of our check after use", () => {
    expect(afterUseFailures(`noise\nError: ${line("a")}\nmore`)).toBe(line("a"));
  });

  it("strips colour codes", () => {
    const coloured = `Error: ${ESC}[31m${line("a")}${ESC}[39m`;
    expect(afterUseFailures(coloured)).toBe(line("a"));
    expect(afterUseFailures(coloured)).not.toContain(ESC);
  });

  it("gives one line when the same line shows up twice (grep line and tail)", () => {
    const out = `${line("a")}\n---\n  Error: ${line("a")}\n`;
    expect(afterUseFailures(out)).toBe(line("a"));
  });

  it("gives two lines for two different tests", () => {
    const out = `Error: ${line("a")}\nError: ${line("b", 12)}\n`;
    expect(afterUseFailures(out).split("\n")).toEqual([line("a"), line("b", 12)]);
  });

  it("ignores the smoke test's line (no 'after the test')", () => {
    expect(
      afterUseFailures(
        "Error: the page is 40px wider than a 390px phone screen; the element sticking out furthest is div#big",
      ),
    ).toBe("");
  });

  it("ignores Playwright's code frame of our own hook", () => {
    const frame = `  > 41 |   const message = "the page is " + found.wide + "px wider than a 390px phone screen after the test " + JSON.stringify(title);`;
    expect(afterUseFailures(frame)).toBe("");
  });

  it("returns an empty string for empty output", () => {
    expect(afterUseFailures("")).toBe("");
  });
});

describe("our phone-width check after use, through the pipeline", () => {
  const tests = { ran: true, ok: true, summary: "npm test: 5 passed, 0 failed", output: "", ms: 3 };
  const report = (ok: boolean, output: string, ran = true) => ({
    ran,
    ok,
    summary: ok ? "real browser: 2 passed, 0 failed" : "real browser: 1 passed, 1 failed",
    output,
    ms: 9,
    shots: [],
  });
  type Block = { type: string; id?: string; name?: string; input?: unknown; text?: string };

  async function go(reports: (n: number) => ReturnType<typeof report>, runsPerRound = 2) {
    let n = 0;
    const runner = vi.fn(async () => reports(++n));
    const seen: Array<{ agent: string; messages: Array<{ content: unknown }> }> = [];
    const agents = ["Logic engineer", "Interface engineer", "Browser Tester", "Validator"];
    const client: LlmClient = {
      messages: {
        create: vi.fn().mockResolvedValue({}),
        stream: vi.fn((params: Record<string, unknown>) => {
          const agent =
            agents.find((a) => String(params.system).includes(`You are the ${a}`)) ?? "?";
          const messages = params.messages as Array<{ content: unknown }>;
          const turn = (messages.length - 1) / 2;
          seen.push({ agent, messages });
          let content: Block[];
          if (agent === "Browser Tester")
            content =
              turn < runsPerRound
                ? [
                    {
                      type: "tool_use",
                      id: `e${turn}`,
                      name: "run_browser_test",
                      input: { spec: "x" },
                    },
                  ]
                : [{ type: "text", text: "E2E: PASS\nchecked" }];
          else if (agent === "Validator")
            content = [{ type: "text", text: "VERDICT: APPROVE\n- ok" }];
          else content = [{ type: "text", text: "ok" }];
          const usesTools = content.some((b) => b.type === "tool_use");
          return {
            async *[Symbol.asyncIterator]() {
              for (const b of content)
                if (b.type === "text")
                  yield {
                    type: "content_block_delta",
                    delta: { type: "text_delta", text: b.text },
                  };
            },
            finalMessage: async () => ({
              stop_reason: usesTools ? "tool_use" : "end_turn",
              usage: { input_tokens: 100, output_tokens: 50 },
              content,
            }),
          } as ReturnType<LlmClient["messages"]["stream"]>;
        }),
      },
    };
    const events: FoundryEvent[] = [];
    await runPipeline("Add a nickname", (e) => events.push(e), {
      pace: 0,
      client,
      testRunner: async () => tests,
      browserRunner: runner,
    });
    const finish = events.find((e) => e.type === "finish");
    return { events, seen, runner, finish };
  }
  const lastMessage = (s: { messages: Array<{ content: unknown }> }) =>
    JSON.stringify(s.messages[0].content);
  const count = (hay: string, needle: string) => hay.split(needle).length - 1;

  it("gives round 2's feedback to both engineers", async () => {
    const { seen } = await go((n) =>
      n === 1 ? report(false, `Error: ${line("long")}`) : report(true, "fine"),
    );
    for (const name of ["Logic engineer", "Interface engineer"]) {
      const calls = seen.filter((s) => s.agent === name);
      expect(calls).toHaveLength(2);
      expect(lastMessage(calls[0])).not.toContain("40px wider");
      expect(lastMessage(calls[1])).toContain(
        "40px wider than a 390px phone screen after the test",
      );
    }
  });

  it("does not repeat the line when the failing run is the last one", async () => {
    // run 1 passes, run 2 (the last) fails; round 2 passes
    const { seen, finish } = await go((n) =>
      n === 2 ? report(false, `Error: ${line("long")}`) : report(true, "fine"),
    );
    expect(finish).toMatchObject({ rounds: 2, approved: true });
    const feedback = lastMessage(seen.filter((s) => s.agent === "Interface engineer")[1]);
    expect(count(feedback, "40px wider")).toBe(1);
    expect(feedback).not.toContain("a later run that passed");
  });

  it("says the line once when the Browser Tester's next call is refused", async () => {
    const { seen } = await go((n) =>
      n === 1 ? report(false, `Error: ${line("long")}`) : report(true, "fine"),
    );
    const feedback = lastMessage(seen.filter((s) => s.agent === "Logic engineer")[1]);
    // the failed run's own output is what is sent on; the refused call adds nothing to it
    expect(feedback).toContain("real browser: 1 passed, 1 failed");
    expect(count(feedback, "40px wider")).toBe(1);
  });

  it("runs the browser once in a round where the check failed, however often it is asked", async () => {
    // three calls a round: only the first reaches the browser in round 1; round 2 has all three
    const { seen, runner, finish } = await go(
      (n) =>
        n === 1
          ? report(false, `Error: ${line("long")}`)
          : n === 2
            ? report(false, `Error: ${line("other")}`)
            : report(true, "fine"),
      3,
    );
    const feedback = lastMessage(seen.filter((s) => s.agent === "Interface engineer")[1]);
    expect(count(feedback, "40px wider")).toBe(1);
    expect(feedback).toContain("long");
    // n = 2 was round 2's first run: the failure in another test, so that round stops at one run too
    expect(runner).toHaveBeenCalledTimes(2);
    expect(finish).toMatchObject({ rounds: 2, approved: false });
  });

  it("ignores a report that did not run, even with the line in its output", async () => {
    const { finish, events } = await go(() => report(false, `Error: ${line("long")}`, false));
    expect(finish).toMatchObject({ rounds: 1, approved: true });
    expect(events.filter((e) => e.type === "verdict" && e.gate === "e2e")).toHaveLength(1);
  });

  it("ends not approved after two rounds when every round has the failure", async () => {
    const { finish, runner, events } = await go((n) => report(false, `Error: ${line("long")}`));
    // one run a round: the second call of each round is refused
    expect(runner).toHaveBeenCalledTimes(2);
    expect(finish).toMatchObject({ rounds: 2, approved: false });
    expect(events.some((e) => e.type === "files")).toBe(false);
  });
});
