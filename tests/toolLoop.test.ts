import { describe, expect, it, vi } from "vitest";
import { runPipeline, type LlmClient } from "@/lib/pipeline";
import { MAX_TOOL_TURNS } from "@/lib/pipeline/config";
import type { FoundryEvent } from "@/lib/types";

type Block = { type: string; id?: string; name?: string; input?: unknown; text?: string };

/**
 * A fake model that uses tools. `script` is given the agent (from its system prompt) and the number of
 * model calls that agent has made so far in this conversation, and returns either text or tool calls.
 */
function toolClient(script: (agent: string, turn: number, messages: unknown[]) => Block[]) {
  const seen: Array<{ agent: string; params: Record<string, unknown> }> = [];
  const agentOf = (system: string) =>
    [
      "Researcher",
      "Story Writer",
      "Project Manager",
      "Logic engineer",
      "Interface engineer",
      "Browser Tester",
      "Validator",
      "Release",
    ].find((a) => system.includes(`You are the ${a}`)) ?? "?";
  const client: LlmClient = {
    messages: {
      create: vi.fn().mockResolvedValue({}),
      stream: vi.fn((params: Record<string, unknown>) => {
        const agent = agentOf(String(params.system));
        const messages = params.messages as unknown[];
        const turn = (messages.length - 1) / 2;
        seen.push({ agent, params });
        const content = script(agent, turn, messages);
        const usesTools = content.some((b) => b.type === "tool_use");
        return {
          async *[Symbol.asyncIterator]() {
            for (const b of content)
              if (b.type === "text")
                yield { type: "content_block_delta", delta: { type: "text_delta", text: b.text } };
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
  return { client, seen };
}

const text = (t: string): Block[] => [{ type: "text", text: t }];
const tool = (id: string, name: string, input: unknown): Block => ({
  type: "tool_use",
  id,
  name,
  input,
});

async function run(client: LlmClient) {
  const events: FoundryEvent[] = [];
  await runPipeline("Add a nickname", (e) => events.push(e), { pace: 0, client });
  return events;
}

const verdicts = (agent: string): Block[] | null =>
  agent === "Browser Tester"
    ? text("E2E: PASS")
    : agent === "Validator"
      ? text("VERDICT: APPROVE\n- ok")
      : null;

describe("tool loop", () => {
  it("lets agents read and write files, feeds results back, and shows the calls", async () => {
    const { client, seen } = toolClient((agent, turn, messages) => {
      const v = verdicts(agent);
      if (v) return v;
      if (agent === "Researcher")
        return turn === 0
          ? [tool("t1", "read_file", { path: "README.md" })]
          : text("- the kit has loadData and saveData");
      if (agent === "Logic engineer") {
        return turn === 0
          ? [
              tool("b1", "read_file", { path: "app.js" }),
              tool("b2", "write_file", { path: "app.js", content: "// new logic\n" }),
            ]
          : text("Changed app.js.");
      }
      if (agent === "Interface engineer")
        return turn === 0
          ? [tool("f1", "write_file", { path: "app.js", content: "// not mine" })]
          : text("Tried.");
      void messages;
      return text(agent);
    });
    const events = await run(client);

    // the researcher's tool result went back to the model as a tool_result for the same call id
    const researcherSecond = seen.filter((s) => s.agent === "Researcher")[1].params
      .messages as Array<{ role: string; content: unknown }>;
    expect(researcherSecond).toHaveLength(3);
    expect(JSON.stringify(researcherSecond[2].content)).toContain('"tool_use_id":"t1"');
    expect(JSON.stringify(researcherSecond[2].content)).toContain("Starter kit");

    const tools = events.filter(
      (e): e is Extract<FoundryEvent, { type: "tool" }> => e.type === "tool",
    );
    expect(tools.map((t) => [t.agent, t.label, t.ok])).toEqual([
      ["researcher", "read_file README.md", true],
      ["backend", "read_file app.js", true],
      ["backend", "write_file app.js", true],
      ["frontend", "write_file app.js (not allowed)", false],
    ]);

    // the checking agents see the real files the logic engineer wrote
    const e2e = seen.find((s) => s.agent === "Browser Tester")!.params.messages as Array<{
      content: string;
    }>;
    expect(e2e[0].content).toContain("--- app.js ---\n// new logic");
    expect(e2e[0].content).not.toContain("not mine");
  });

  it("offers tools only to the agents that have them", async () => {
    const { client, seen } = toolClient((agent) => verdicts(agent) ?? text("ok"));
    await run(client);
    const withTools = [...new Set(seen.filter((s) => s.params.tools).map((s) => s.agent))].sort();
    expect(withTools).toEqual([
      "Browser Tester",
      "Interface engineer",
      "Logic engineer",
      "Researcher",
    ]);
    // without a sandbox nobody is offered the tools that need one
    expect(
      seen.every((s) => !JSON.stringify(s.params.tools ?? []).match(/run_tests|run_browser_test/)),
    ).toBe(true);
  });

  it("makes an agent that keeps calling tools answer in text on its last turn", async () => {
    const { client, seen } = toolClient((agent, turn, messages) => {
      const v = verdicts(agent);
      if (v) return v;
      if (agent === "Researcher") {
        const choice = (seen.at(-1)!.params.tool_choice as { type?: string } | undefined)?.type;
        void messages;
        return choice === "none" ? text("- done") : [tool(`t${turn}`, "list_dir", { path: "." })];
      }
      return text("ok");
    });
    const events = await run(client);
    const researcherCalls = seen.filter((s) => s.agent === "Researcher");
    expect(researcherCalls).toHaveLength(MAX_TOOL_TURNS);
    expect(researcherCalls.at(-1)!.params.tool_choice).toEqual({ type: "none" });
    expect(researcherCalls[0].params.tool_choice).toBeUndefined();
    expect(events.some((e) => e.type === "finish")).toBe(true);
  });

  it("charges every model call to the run's cost", async () => {
    const { client } = toolClient((agent, turn) => {
      const v = verdicts(agent);
      if (v) return v;
      return agent === "Researcher" && turn === 0
        ? [tool("t1", "list_dir", { path: "." })]
        : text("ok");
    });
    const events = await run(client);
    const usage = events.filter((e) => e.type === "usage");
    expect(usage).toHaveLength(9); // eight agents plus the researcher's extra turn
  });
});

describe("real test runs", () => {
  const report = (ok: boolean, ran = true) => ({
    ran,
    ok,
    summary: ok ? "npm test: 5 passed, 0 failed" : "npm test: 3 passed, 2 failed",
    output: "details",
    ms: 5,
  });
  const passingScript = (agent: string): Block[] | null => verdicts(agent);

  async function runWith(testRunner: TestRunnerType, script = passingScript) {
    const { client, seen } = toolClient(
      (agent, turn) =>
        script(agent) ??
        (agent === "Logic engineer" && turn === 0 ? [tool("r1", "run_tests", {})] : text("ok")),
    );
    const events: FoundryEvent[] = [];
    await runPipeline("Add a nickname", (e) => events.push(e), { pace: 0, client, testRunner });
    return { events, seen };
  }
  type TestRunnerType = NonNullable<Parameters<typeof runPipeline>[2]>["testRunner"];

  it("offers run_tests to the engineers only when a runner exists, and returns its report to them", async () => {
    const runner = vi.fn(async () => report(true));
    const { events, seen } = await runWith(runner);
    const toolNames = (agent: string) =>
      (seen.find((s) => s.agent === agent)!.params.tools as Array<{ name: string }>).map(
        (t) => t.name,
      );
    expect(toolNames("Logic engineer")).toContain("run_tests");
    expect(toolNames("Researcher")).not.toContain("run_tests");
    const labels = events
      .filter((e): e is Extract<FoundryEvent, { type: "tool" }> => e.type === "tool")
      .map((t) => `${t.agent}: ${t.label}`);
    expect(labels).toContain("backend: npm test: 5 passed, 0 failed");
    expect(labels).toContain("e2e: npm test: 5 passed, 0 failed");
    const second = seen.filter((s) => s.agent === "Logic engineer")[1].params.messages as Array<{
      content: unknown;
    }>;
    expect(JSON.stringify(second[2].content)).toContain("5 passed");
  });

  it("does not offer run_tests when there is no runner", async () => {
    const { seen } = await runWith(undefined as unknown as TestRunnerType);
    expect(seen.every((s) => !JSON.stringify(s.params.tools ?? []).includes("run_tests"))).toBe(
      true,
    );
  });

  it("fails the E2E gate when the real tests fail, even if the E2E agent says PASS, and sends the work back", async () => {
    let calls = 0;
    const runner = vi.fn(async () => report(++calls > 2)); // fails during round 1, passes from round 2
    const { events } = await runWith(runner);
    const gates = events.filter(
      (e): e is Extract<FoundryEvent, { type: "verdict" }> =>
        e.type === "verdict" && e.gate === "e2e",
    );
    expect(gates[0]).toMatchObject({ round: 1, approved: false });
    expect(gates.at(-1)).toMatchObject({ approved: true });
    expect(events.find((e) => e.type === "finish")).toMatchObject({ rounds: 2, approved: true });
  });

  it("does not block a run when the sandbox itself is unavailable, and says so", async () => {
    const runner = vi.fn(async () => report(false, false));
    const { events, seen } = await runWith(runner);
    expect(events.find((e) => e.type === "finish")).toMatchObject({ rounds: 1, approved: true });
    const validator = seen.find((s) => s.agent === "Validator")!.params.messages as Array<{
      content: string;
    }>;
    expect(validator[0].content).toContain("sandbox was unavailable");
  });

  it("stops an agent from running the tests more than twice", async () => {
    const runner = vi.fn(async () => report(true));
    const { client } = toolClient(
      (agent, turn) =>
        verdicts(agent) ??
        (agent === "Logic engineer" && turn < 3 ? [tool(`r${turn}`, "run_tests", {})] : text("ok")),
    );
    const events: FoundryEvent[] = [];
    await runPipeline("Add a nickname", (e) => events.push(e), {
      pace: 0,
      client,
      testRunner: runner,
    });
    const backendRuns = events.filter(
      (e) => e.type === "tool" && e.agent === "backend" && e.label.startsWith("npm test"),
    );
    expect(backendRuns).toHaveLength(2);
    expect(events.some((e) => e.type === "tool" && e.label === "run_tests (limit reached)")).toBe(
      true,
    );
  });
});

describe("real browser runs", () => {
  const tests = { ran: true, ok: true, summary: "npm test: 5 passed, 0 failed", output: "", ms: 3 };
  const shot = { label: "adds a task", png: "iVBORw0KGgo=" };
  const browserReport = (ok: boolean, ran = true) => ({
    ran,
    ok,
    summary: ok ? "real browser: 2 passed, 0 failed" : "real browser: 1 passed, 1 failed",
    output: "output",
    ms: 9,
    shots: ran ? [shot] : [],
  });
  type Opts = NonNullable<Parameters<typeof runPipeline>[2]>;

  async function runWith(browserRunner: Opts["browserRunner"], verifierRuns = true) {
    const { client, seen } = toolClient((agent, turn) => {
      if (agent === "Browser Tester") {
        // the verifier's text always claims PASS: the real result must decide
        return verifierRuns && turn === 0
          ? [tool("e1", "run_browser_test", { spec: "test('x', async () => {})" }), ...text("")]
          : text("E2E: PASS\nchecked");
      }
      return verdicts(agent) ?? text("ok");
    });
    const events: FoundryEvent[] = [];
    await runPipeline("Add a nickname", (e) => events.push(e), {
      pace: 0,
      client,
      testRunner: async () => tests,
      browserRunner,
    });
    return { events, seen };
  }
  const finish = (events: FoundryEvent[]) => events.find((e) => e.type === "finish");
  const gates = (events: FoundryEvent[]) =>
    events.filter(
      (e): e is Extract<FoundryEvent, { type: "verdict" }> =>
        e.type === "verdict" && e.gate === "e2e",
    );

  it("gives the verifier the browser tool, passes the spec to the runner, and streams the pictures", async () => {
    const runner = vi.fn(async () => browserReport(true));
    const { events, seen } = await runWith(runner);
    expect(runner).toHaveBeenCalledWith(expect.any(Object), "test('x', async () => {})", undefined);
    expect(JSON.stringify(seen.find((s) => s.agent === "Browser Tester")!.params.tools)).toContain(
      "run_browser_test",
    );
    expect(events.filter((e) => e.type === "shot")).toEqual([
      { type: "shot", agent: "e2e", round: 1, label: "adds a task", png: "iVBORw0KGgo=" },
    ]);
    expect(finish(events)).toMatchObject({ rounds: 1, approved: true });
  });

  it("fails the gate when the real browser fails, even if the verifier says PASS, and sends the work back", async () => {
    let n = 0;
    const { events } = await runWith(vi.fn(async () => browserReport(++n > 1)));
    expect(gates(events)[0]).toMatchObject({ round: 1, approved: false });
    expect(finish(events)).toMatchObject({ rounds: 2, approved: true });
  });

  it("fails the gate when the verifier never ran the browser", async () => {
    const runner = vi.fn(async () => browserReport(true));
    const { events } = await runWith(runner, false);
    expect(runner).not.toHaveBeenCalled();
    expect(gates(events).every((g) => !g.approved)).toBe(true);
    expect(finish(events)).toMatchObject({ rounds: 2, approved: false });
  });

  it("does not block the run when the browser itself could not start", async () => {
    const { events } = await runWith(vi.fn(async () => browserReport(false, false)));
    expect(finish(events)).toMatchObject({ rounds: 1, approved: true });
  });

  describe("our phone-width check after use, when the Browser Tester tries the browser again", () => {
    const STUCK =
      'the page is 40px wider than a 390px phone screen after the test "adds a long task"; the element sticking out furthest is li.item. This comes from our own check, not from the browser test: the layout of the app is at fault and must be fixed, and changing the browser test does not help';
    /** The Browser Tester runs the browser twice in each round, then says PASS. */
    async function twoRuns(reports: (n: number) => ReturnType<typeof browserReport>) {
      let n = 0;
      const runner = vi.fn(async () => reports(++n));
      const { client, seen } = toolClient((agent, turn) => {
        if (agent === "Browser Tester")
          return turn < 2
            ? [tool(`e${turn}`, "run_browser_test", { spec: "test('x', async () => {})" })]
            : text("E2E: PASS\nchecked");
        return verdicts(agent) ?? text("ok");
      });
      const events: FoundryEvent[] = [];
      await runPipeline("Add a nickname", (e) => events.push(e), {
        pace: 0,
        client,
        testRunner: async () => tests,
        browserRunner: runner,
      });
      return { events, seen, runner };
    }
    const stuck = () => ({ ...browserReport(false), output: `${STUCK}\n\n  1 failed\n  1 passed` });

    it("does not run the browser again that round: the Browser Tester cannot change the app, only its test", async () => {
      // round 1: our check fails, and the second call is refused. Round 2: both runs pass.
      const { events, seen, runner } = await twoRuns((n) =>
        n === 1 ? stuck() : browserReport(true),
      );
      expect(gates(events)[0]).toMatchObject({ round: 1, approved: false });
      expect(finish(events)).toMatchObject({ rounds: 2, approved: true });
      expect(runner).toHaveBeenCalledTimes(3);
      // the refusal is on the page as a failed step, and tells the Browser Tester why
      expect(
        events.filter(
          (e) => e.type === "tool" && e.label === "run_browser_test (the phone-width check stands)",
        ),
      ).toMatchObject([{ round: 1, ok: false }]);
      const tester = JSON.stringify(
        seen.filter((s) => s.agent === "Browser Tester")[2].params.messages,
      );
      expect(tester).toContain("The browser is not run again in this round");
      expect(tester).toContain("it is the app that is at fault, not your test");
      // the engineers are told what stuck out, in the feedback for round 2
      const engineer = seen.filter((s) => s.agent === "Interface engineer");
      expect(engineer).toHaveLength(2);
      expect(JSON.stringify(engineer[0].params.messages)).not.toContain("40px wider");
      const feedback = JSON.stringify(engineer[1].params.messages);
      expect(feedback).toContain("40px wider than a 390px phone screen after the test");
      // from the failed run itself, which stayed the last one the gate read
      expect(feedback).toContain("real browser: 1 passed, 1 failed");
    });

    it("is forgotten in the next round, where the app is a new one", async () => {
      const { events } = await twoRuns((n) => (n === 1 ? stuck() : browserReport(true)));
      expect(gates(events)[1]).toMatchObject({ round: 2, approved: true });
    });

    it("leaves a mistake in the Browser Tester's own test alone: fixed and passed is passed", async () => {
      const { events } = await twoRuns((n) =>
        n === 1 ? browserReport(false) : browserReport(true),
      );
      expect(finish(events)).toMatchObject({ rounds: 1, approved: true });
    });

    it("does not count the smoke test's own failure, which no change to the test can get past", async () => {
      const atLoad = {
        ...browserReport(false),
        output:
          "the page is 40px wider than a 390px phone screen; the element sticking out furthest is div#big",
      };
      const { events } = await twoRuns((n) => (n === 1 ? atLoad : browserReport(true)));
      expect(finish(events)).toMatchObject({ rounds: 1, approved: true });
    });
  });

  it("stops the verifier after three browser runs", async () => {
    const runner = vi.fn(async () => browserReport(false));
    const { client } = toolClient((agent, turn) =>
      agent === "Browser Tester" && turn < 5
        ? [tool(`e${turn}`, "run_browser_test", { spec: "x" })]
        : (verdicts(agent) ?? text("ok")),
    );
    const events: FoundryEvent[] = [];
    await runPipeline("Add a nickname", (e) => events.push(e), {
      pace: 0,
      client,
      testRunner: async () => tests,
      browserRunner: runner,
    });
    expect(runner).toHaveBeenCalledTimes(6); // three per round, two rounds
    expect(
      events.some((e) => e.type === "tool" && e.label === "run_browser_test (limit reached)"),
    ).toBe(true);
  });
});

describe("handing over the app", () => {
  const tests = { ran: true, ok: true, summary: "npm test: 5 passed, 0 failed", output: "", ms: 3 };

  async function runWith(approve = true) {
    const { client } = toolClient((agent, turn) => {
      if (agent === "Logic engineer" && turn === 0)
        return [tool("w1", "write_file", { path: "app.js", content: "// new\n" })];
      if (agent === "Validator")
        return text(approve ? "VERDICT: APPROVE" : "VERDICT: REVISE\n- no");
      if (agent === "Browser Tester") return text("E2E: PASS");
      if (agent === "Release") return text("Tip calculator\n- Type the bill");
      return text("ok");
    });
    const events: FoundryEvent[] = [];
    await runPipeline("A tip calculator", (e) => events.push(e), {
      pace: 0,
      client,
      testRunner: async () => tests,
    });
    return events;
  }

  it("hands the page the approved app's changed files, before the finish, and opens no pull request", async () => {
    const events = await runWith();
    expect(events.find((e) => e.type === "files")).toEqual({
      type: "files",
      files: { "app.js": "// new\n" },
    });
    expect(events.findIndex((e) => e.type === "files")).toBeLessThan(
      events.findIndex((e) => e.type === "finish"),
    );
    expect(events.some((e) => e.type === "pr")).toBe(false);
  });

  it("hands over no files when the run was not approved", async () => {
    const events = await runWith(false);
    expect(events.some((e) => e.type === "files")).toBe(false);
    expect(events.find((e) => e.type === "finish")).toMatchObject({ approved: false });
  });

  it("stops before building when the Story Writer refuses the idea", async () => {
    const { client, seen } = toolClient((agent) =>
      agent === "Story Writer" ? text("REFUSE: That app would collect passwords.") : text("ok"),
    );
    const events: FoundryEvent[] = [];
    await expect(
      runPipeline("A tip calculator", (e) => events.push(e), { pace: 0, client }),
    ).rejects.toThrow(/won't build that one: That app would collect passwords/);
    expect(seen.some((s) => s.agent === "Logic engineer")).toBe(false);
  });
});
