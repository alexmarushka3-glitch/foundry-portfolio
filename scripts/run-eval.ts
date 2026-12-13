// Runs the real pipeline on a fixed set of requests and records the outcomes in lib/eval/results.json.
// Costs real money (about $0.18 to $0.31 a run), so it needs --confirm. See docs/ARCHITECTURE.md.
//
//   npx.cmd vite-node scripts/run-eval.ts -- --runs 8 --confirm
//   npx.cmd vite-node scripts/run-eval.ts -- --runs 1 --start 2 --out .shots/trial/results.json --confirm
//     (a trial: one run of the second idea, kept out of the recorded results)
//
// Reads ANTHROPIC_API_KEY from .env.local and the sandbox login from .env.sandbox.local. Put
// FOUNDRY_SANDBOX_SNAPSHOT in .env.eval.local. All three are gitignored. It never prints a key.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseEnv } from "node:util";
import { bundleApp } from "../lib/bundle";
import { collectRun } from "../lib/eval/collect";
import { EVAL_REQUESTS, planBatch, UPPER_COST_PER_RUN_USD } from "../lib/eval/plan";
import { summarizeRuns } from "../lib/eval/summarize";
import { runPipeline } from "../lib/pipeline";
import type { FoundryEvent } from "../lib/types";

// Later files win. vite-node has already loaded .env.development.local, which keeps live runs off for
// local dev, so this script turns them on itself: passing --confirm is the decision to spend.
for (const file of [".env.local", ".env.sandbox.local", ".env.eval.local"]) {
  if (existsSync(file)) Object.assign(process.env, parseEnv(readFileSync(file, "utf8")));
}
process.env.FOUNDRY_LIVE = "on";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const value = (name: string) => (flag(name) ? args[args.indexOf(name) + 1] : undefined);
const runsArg = args[args.indexOf("--runs") + 1];
// --out <file>: record into another file, so a trial of a changed kit stays apart from the recorded results.
// --save-apps <folder>: also save each run's finished app as one .html file, to look at (never to publish).
// --start <number>: begin with that idea in the list (counted from 1), to try one chosen idea with --runs 1.
const RESULTS = value("--out") ?? "lib/eval/results.json";
const APPS_DIR = value("--save-apps");
const startArg = flag("--start") ? Number(value("--start")) : 1;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

// All of these are refused before anything is spent.
// A flag this script does not know, such as a typo or --start=2: it would be ignored, and the run paid for
// would not be the one that was meant.
const KNOWN_FLAGS = ["--runs", "--confirm", "--out", "--save-apps", "--start"];
for (const arg of args) {
  if (arg.startsWith("--") && arg !== "--" && !KNOWN_FLAGS.includes(arg))
    fail(`${arg} is not an option here (${KNOWN_FLAGS.join(", ")}). Nothing was run.`);
}
// A flag with nothing after it (or with the next flag after it): --out would quietly fall back to the recorded
// results, --save-apps would save nothing, and --start would begin at the first idea.
for (const name of ["--out", "--save-apps", "--start"]) {
  const given = value(name);
  if (flag(name) && (!given || given.startsWith("--")))
    fail(`${name} needs a ${name === "--start" ? "number" : "path"} after it. Nothing was run.`);
}
// A chosen idea is a trial, not an even pass through the list: it does not belong in the recorded results.
if (flag("--start") && !flag("--out"))
  fail(
    "--start needs --out <file>, so the trial stays out of the recorded results. Nothing was run.",
  );

if (!process.env.ANTHROPIC_API_KEY)
  fail("ANTHROPIC_API_KEY is not set (expected in .env.local). Nothing was run.");
if (!process.env.FOUNDRY_SANDBOX_SNAPSHOT) {
  fail(
    "FOUNDRY_SANDBOX_SNAPSHOT is not set (put it in .env.eval.local). Without it the real tests and browser do not run,\n" +
      "and the success rate would not match the live site. Nothing was run.",
  );
}

const plan = (() => {
  try {
    return planBatch(Number(runsArg), EVAL_REQUESTS, startArg);
  } catch (err) {
    return fail(
      `${(err as Error).message} Use --runs <number>, and --start <number> to pick the first idea. Nothing was run.`,
    );
  }
})();

console.log(
  `${plan.requests.length} live runs, at most about $${plan.maxCostUsd.toFixed(2)} ($${UPPER_COST_PER_RUN_USD} each, upper estimate).`,
);
// The ideas, so a first go without --confirm shows what a wrong --start would pay for.
for (const request of plan.requests) console.log(`  ${request}`);
if (!flag("--confirm")) fail("Add --confirm to spend that. Nothing was run.");

type Stored = {
  at: string;
  request: string;
  approved: boolean;
  rounds: number;
  costUsd: number;
  ms: number;
};
const stored: { runs: Stored[] } = existsSync(RESULTS)
  ? JSON.parse(readFileSync(RESULTS, "utf8"))
  : { runs: [] };
mkdirSync(dirname(RESULTS), { recursive: true }); // before any run: a result must have somewhere to go
if (APPS_DIR) mkdirSync(APPS_DIR, { recursive: true });
// in front of every saved file's name, so a second batch into the same folder does not write over the first
const batch = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");

let skipped = 0;
let errors = 0;
for (const [i, request] of plan.requests.entries()) {
  const events: FoundryEvent[] = [];
  try {
    await runPipeline(request, (e) => events.push(e));
  } catch (err) {
    errors++;
    const e = err as Error;
    console.error(`run ${i + 1}: failed (${e.name}: ${String(e.message).slice(0, 200)})`);
    if (errors >= 3) fail("Three runs failed, stopping to avoid wasted spend.");
    continue;
  }
  if (APPS_DIR) {
    const stem = `${batch}-${String(i + 1).padStart(2, "0")}-${request.slice(0, 40).replace(/[^a-z0-9]+/gi, "-")}`;
    // the finished app (a run sends its files only when it was approved)
    const built = events.findLast((e) => e.type === "files");
    if (built?.type === "files")
      writeFileSync(join(APPS_DIR, `${stem}.html`), bundleApp(built.files));
    // the real browser's pictures, also of a run that was not approved
    events.forEach((e, n) => {
      if (e.type === "shot")
        writeFileSync(
          join(APPS_DIR, `${stem}-r${e.round}-${n}-${e.label.replace(/[^a-z0-9]+/gi, "-")}.png`),
          Buffer.from(e.png, "base64"),
        );
    });
    // what each agent said and did, in order
    const log: string[] = [];
    for (const e of events) {
      if (e.type === "start") log.push(`\n\n=== ${e.agent}, round ${e.round} (${e.model})\n`);
      else if (e.type === "token") log.push(e.text);
      else if (e.type === "tool") log.push(`\n[tool ${e.ok ? "ok" : "FAILED"}] ${e.label}\n`);
      else if (e.type === "verdict")
        log.push(`\n[${e.gate}: ${e.approved ? "approved" : "sent back"}]\n`);
      else if (e.type === "error") log.push(`\n[error] ${e.message}\n`);
    }
    writeFileSync(join(APPS_DIR, `${stem}.log`), log.join(""));
  }
  const run = collectRun(events);
  if (!run) {
    skipped++;
    console.log(`run ${i + 1}: not counted (not a finished live run)`);
    continue;
  }
  stored.runs.push({ at: new Date().toISOString(), request, ...run });
  writeFileSync(RESULTS, JSON.stringify(stored, null, 2) + "\n");
  console.log(
    `run ${i + 1}: ${run.approved ? "approved" : "not approved"}, ${run.rounds} round(s), $${run.costUsd.toFixed(3)}, ${Math.round(run.ms / 1000)}s`,
  );
}

const s = summarizeRuns(stored.runs);
console.log(
  `\nAll recorded runs: ${s.approved} of ${s.total} approved (95% interval ${Math.round((s.low ?? 0) * 100)}% to ${Math.round((s.high ?? 0) * 100)}%).`,
);
if (skipped) console.log(`${skipped} run(s) were not counted.`);
