import { Sandbox } from "@vercel/sandbox";
import { appFiles, bundleApp } from "../bundle";
import snapshot from "../tasklySnapshot.json";

// Runs the app's real checks on the agents' files, in a Vercel Sandbox (a throwaway microVM):
//   - its unit tests (npm test: node --test on app.js), and
//   - a real headless Chromium driving the finished single-file app (Playwright).
// Each call gets a fresh sandbox, started from a prepared snapshot (a Node project with Playwright and Chromium
// installed; it was built from the taskly-sample repo, whose files are cleared first) when FOUNDRY_SANDBOX_SNAPSHOT
// is set, else from a plain clone. The network is off before any agent-written file is copied in, so the code under
// test cannot call out or reach anything, and no secret is ever placed inside. The sandbox is stopped when the call ends.

export type TestReport = {
  /** False when the sandbox itself could not start or finish, so there is no result at all. */
  ran: boolean;
  ok: boolean;
  /** One short line for the page, for example "npm test: 5 passed, 0 failed". */
  summary: string;
  /** The tail of the output, for the agents to read. */
  output: string;
  ms: number;
};

export type BrowserShot = { label: string; /** PNG, base64. */ png: string };

export type BrowserReport = TestReport & { shots: BrowserShot[] };

/** Run the app's unit tests with these changed files (path -> content) on top of the starter kit. */
export type TestRunner = (
  files: Record<string, string>,
  signal?: AbortSignal,
) => Promise<TestReport>;

/** Run a Playwright spec (the E2E agent's) plus the smoke test in a real browser, against the bundled app served in the sandbox. */
export type BrowserRunner = (
  files: Record<string, string>,
  spec: string,
  signal?: AbortSignal,
) => Promise<BrowserReport>;

export const TEST_TIMEOUT_MS = 90_000;
export const BROWSER_TIMEOUT_MS = 100_000;
export const MAX_SPEC_BYTES = 8_000;
export const MAX_SHOTS = 4;
const MAX_SHOT_BYTES = 150_000;
const OUTPUT_TAIL = 2_500;
// Sorts after smoke.spec.mjs, so the smoke test runs first.
const SPEC_NAME = "zz-feature";
const SPEC_PATH = `e2e/${SPEC_NAME}.spec.mjs`;
const RUN_CONFIG = "playwright.run.config.mjs";
/**
 * How both of our phone-width checks measure a page, run inside it. A page is too wide when it scrolls
 * sideways, and also when it hides what sticks out (overflow-x: hidden or clip on the page or on a part
 * around the app): then it no longer scrolls, but part of the app is cut off, and that is not a fix.
 *
 * What is hidden only counts when the part that cuts it is the page itself (html or body) or a part around
 * the whole app (one that holds the h1). A small part cutting its own inside is a way to draw, not a way to
 * hide the app: a progress bar filled past its end, a row of slides, a label cut with dots, the look's own
 * pills. Also left out: a part placed absolutely or fixed, or moved with a transform (a drawer kept off
 * screen), anything inside a part that scrolls sideways by itself (a wide table in a box of its own), and
 * anything not shown. A false alarm costs a paid round, so when in doubt this lets the page pass.
 */
export const MEASURE_SOURCE = `() => {
    const edge = window.innerWidth;
    const name = (el) => el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (el.classList.length ? "." + [...el.classList].join(".") : "");
    const heading = document.querySelector("h1");
    const cuts = (s) => s.overflowX === "hidden" || s.overflowX === "clip";
    const counts = (el) => {
      const box = el.getBoundingClientRect();
      if (box.width < 4 || box.height < 4) return false;
      for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
        const s = getComputedStyle(n);
        if (s.display === "none" || s.visibility !== "visible" || Number(s.opacity) === 0) return false;
        if (s.position === "absolute" || s.position === "fixed" || s.transform !== "none") return false;
        if (n === el) continue;
        if (n === document.body) return cuts(s) || cuts(getComputedStyle(document.documentElement));
        if (s.overflowX === "auto" || s.overflowX === "scroll") return false;
        if (!cuts(s) || !(n.getBoundingClientRect().right < box.right)) continue;
        // the nearest part that cuts it: a small part of the app cutting its own inside (a progress bar, a row
        // of slides, a line of text) is a way to draw, and only a part around the whole app hides the app
        if (s.textOverflow === "ellipsis" || s.whiteSpace === "nowrap") return false;
        return Boolean(heading) && n.contains(heading);
      }
      return false;
    };
    let worst = null;
    let cut = null;
    for (const el of document.querySelectorAll("body *")) {
      const right = el.getBoundingClientRect().right;
      if (!(right > window.innerWidth + 1)) continue;
      if (!worst || right > worst.right) worst = { el, right };
      if ((!cut || right > cut.right) && counts(el)) cut = { el, right };
    }
    const scrolls = document.documentElement.scrollWidth - window.innerWidth;
    if (scrolls > 0) return { wide: scrolls, widest: worst ? name(worst.el) : "", hidden: false };
    const over = cut ? Math.round(cut.right - edge) : 0;
    return { wide: over, widest: cut ? name(cut.el) : "", hidden: over > 0 };
  }`;

/** Added to a failure when the page hides what sticks out. */
export const HIDDEN_NOTE =
  ". It is hidden, not laid out to fit (overflow-x on the page or on a part around it): make the layout fit, and do not hide what sticks out";

/** The snapshot's own project files, removed before the app's files go in. */
const CLEAR = "rm -rf src public tests e2e site playwright.config.js README.md";

// Not agent-controlled: a tiny static server for the bundled app, and a smoke test that it loads cleanly.
export const SERVE_SOURCE = `const http = require("node:http");
const fs = require("node:fs");
const page = fs.readFileSync(__dirname + "/site/index.html");
http
  .createServer((req, res) => {
    if (req.url === "/" || req.url.startsWith("/?") || req.url === "/index.html") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end(page);
    }
    res.writeHead(req.url === "/favicon.ico" ? 204 : 404);
    res.end();
  })
  .listen(3000, "127.0.0.1");
`;
export const SMOKE_SOURCE = `import { test, expect } from "@playwright/test";
test("the app loads with a heading and no errors", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("/");
  await expect(page.locator("h1").first()).toBeVisible();
  expect(errors).toEqual([]);
  // The same page at a phone's width. One test, so the run still takes one picture of it, at the usual size.
  // (Not a second test with its picture switched off: Playwright refuses that setting inside a group.)
  // The page is opened again at that width, as a phone would open it: an app that sizes something when it loads
  // must be measured as it would load there, not as it was left by the wider window.
  const usual = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator("h1").first()).toBeVisible();
  const found = await page.evaluate(() => {
    const measured = (${MEASURE_SOURCE})();
    return {
      ...measured,
      // --page-art is the look's own sky: an app has no reason to define it, as it might define --accent
      base: getComputedStyle(document.documentElement).getPropertyValue("--page-art").trim() !== "",
    };
  });
  if (usual) {
    await page.setViewportSize(usual);
    await page.goto("/");
  }
  expect(found.base, "index.html must keep the base.css stylesheet link before style.css").toBe(true);
  expect(found.wide, "the page is " + found.wide + "px wider than a 390px phone screen; the element sticking out furthest is " + found.widest + (found.hidden ? "${HIDDEN_NOTE}" : "")).toBeLessThanOrEqual(0);
});
`;

/**
 * Added by us after the Browser Tester's test file: once each of its tests has passed, the page as that test
 * left it must still fit a phone. The smoke test only sees the app as it opens, and a list often sticks out
 * only once something long is in it.
 *
 * Playwright takes a test's picture as soon as the test's own lines are done, before this runs, so the
 * pictures on the page are not changed by it. It fails only if the page still sticks out after being opened
 * again at that width: an app that sizes something when it loads is measured as a phone would load it, with
 * whatever the test saved. So something the app does not save is not checked: it is gone once the page is
 * opened again. Names of its own, so it cannot clash with the agent's.
 */
export const AFTER_USE_SOURCE = `
import { test as foundryTest, expect as foundryExpect } from "@playwright/test";
foundryTest.afterEach(async ({ context }, testInfo) => {
  if (testInfo.status !== "passed") return;
  const title = JSON.stringify(String(testInfo.title).slice(0, 80));
  const notDone = (why) => console.log("phone-width check after the test " + title + " not done: " + why);
  // the test's own page, found in its browser window: asking Playwright for "page" here would open a blank
  // one for a test that made its own, and the blank page's picture would take the real one's place
  const page = context.pages().filter((p) => !p.isClosed() && p.url().startsWith("http")).pop();
  if (!page) return notDone("the test left no open page of the app");
  const usual = page.viewportSize();
  const measure = () => page.evaluate(${MEASURE_SOURCE});
  // a limit of our own: a page that stops answering would otherwise run into Playwright's limit for hooks,
  // and that fails the test
  const within = (ms, work) => {
    let timer;
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error("the page did not answer in time")), ms); });
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
  };
  let found;
  try {
    found = await within(9000, (async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      let seen = await measure();
      if (seen.wide > 0) {
        await page.reload({ timeout: 4000 });
        // an app may draw what it saved a moment after it has loaded
        await page.waitForTimeout(400);
        // an address the app moved to may not open again: an empty page would pass for one that fits
        if (!(await page.locator("h1").first().isVisible())) throw new Error("the app was not there once the page was opened again");
        seen = await measure();
      }
      return seen;
    })());
  } catch (error) {
    // the page could not be measured (it went elsewhere, would not open again, was closed): a test that
    // passed is not failed for that, but the run's output says the check was not done
    notDone(String((error && error.message) || error).split("\\n")[0]);
    found = null;
  }
  try {
    if (usual) await within(2000, page.setViewportSize(usual));
  } catch {
    // a closed page has no window to put back
  }
  if (!found) return;
  // built here, not in the line that fails: Playwright prints that line with every failure
  const message = "the page is " + found.wide + "px wider than a 390px phone screen after the test " + title + "; the element sticking out furthest is " + (found.widest || "not found") + (found.hidden ? "${HIDDEN_NOTE}" : "") + ". This comes from our own check, not from the browser test: the layout of the app is at fault and must be fixed, and changing the browser test does not help";
  foundryExpect(found.wide, message).toBeLessThanOrEqual(0);
});
`;

/** The agent's test file with our check after it. The agent's own lines are not touched. */
export const withAfterUse = (spec: string) =>
  (spec.endsWith("\n") ? spec : spec + "\n") + AFTER_USE_SOURCE;

// Not agent-controlled: where Playwright looks, how it starts the app, and that it takes a picture of each test.
export const RUN_CONFIG_SOURCE = `import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e",
  outputDir: "/tmp/pw-out",
  timeout: 15000,
  retries: 0,
  forbidOnly: true,
  workers: 1,
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:3000", screenshot: "on", viewport: { width: 640, height: 480 }, contextOptions: { reducedMotion: "reduce" } },
  webServer: { command: "node serve.cjs", url: "http://127.0.0.1:3000", reuseExistingServer: false, timeout: 15000 },
});
`;

/**
 * The browser run, as one shell line. The output is kept to its last 6,000 bytes, but our own checks' lines are
 * printed first, from the whole of it: the smoke test's failure comes first in Playwright's list, so a long
 * failure of the agent's test would otherwise cut exactly that part off. Exits with Playwright's own code.
 */
export const BROWSER_COMMAND =
  `timeout 70 npx playwright test -c ${RUN_CONFIG} > /tmp/pw-run.log 2>&1; code=$?; ` +
  `grep -a -E 'Error: (index\\.html must keep the base\\.css|the page is [0-9]+px wider than a 390px)' /tmp/pw-run.log | head -4; ` +
  // the list line of the first of the agent's own tests that ran (a skipped one starts with "-"), from the
  // whole log too: noFeatureTests goes by it
  `grep -a -m1 -E '^ *[^- ][^ ]* +[0-9]+ .*${SPEC_NAME}[.]spec[.]mjs:[0-9]' /tmp/pw-run.log; ` +
  `tail -c 6000 /tmp/pw-run.log; exit $code`;

const ESC = String.fromCharCode(27);
/** Colour codes, if the reporter wrote any: they would sit between "Error:" and the message. */
const stripColour = (s: string) => s.replace(new RegExp(`${ESC}\\[[0-9;]*m`, "g"), "");

/** What our own phone-width check said, pulled out: a long failure of the agent's test must not push it out of the tail. */
export function kitFailures(out: string): string {
  // Only the "Error: ..." lines: Playwright also prints the lines of the test file around a failure, and those
  // hold the other check's message as source text.
  const found = [
    ...stripColour(out).matchAll(
      /Error: (index\.html must keep the base\.css[^\n]*|the page is \d+px wider than a 390px[^\n]*)/g,
    ),
  ].map(([, message]) => message.trim());
  return [...new Set(found)].join("\n");
}

/**
 * What our check after use said in a browser run's output, if it failed there. The smoke test's own lines are
 * left out: they are about the app as it opens, which no change to the agent's test can get past.
 */
export const afterUseFailures = (output: string) =>
  [
    ...new Set(
      [
        ...stripColour(output).matchAll(
          /the page is \d+px wider than a 390px phone screen after the test [^\n]*/g,
        ),
      ].map(([line]) => line.trim()),
    ),
  ].join("\n");

const tail = (s: string) => (s.length > OUTPUT_TAIL ? `…${s.slice(-OUTPUT_TAIL)}` : s).trim();

/** Pull the counts out of `node --test` output. */
export function summarizeTestOutput(out: string, exitCode: number): string {
  const pass = /^(?:ℹ|#) pass (\d+)/m.exec(out)?.[1];
  const fail = /^(?:ℹ|#) fail (\d+)/m.exec(out)?.[1];
  if (pass !== undefined && fail !== undefined) return `npm test: ${pass} passed, ${fail} failed`;
  return exitCode === 0 ? "npm test passed" : "npm test failed";
}

/**
 * True when the run's list shows no test from the Browser Tester's file that ran (an empty file, one with only
 * comments, or one whose tests are all skipped: a skipped test's line starts with "-"). Our smoke test alone
 * then gives "1 passed", which must not count as the story walked in a browser.
 */
export const noFeatureTests = (out: string) =>
  !new RegExp(`^\\s*[^-\\s]\\S*\\s+\\d+\\s.*${SPEC_NAME}\\.spec\\.m?js:\\d`, "m").test(
    stripColour(out),
  );
export const NO_FEATURE_TESTS_NOTE =
  "The browser test file had no test that ran (none written, or all skipped), so nothing of the story was checked in the browser. This is about the test file, not the app: the Browser Tester must write at least one test that walks the story's steps and run it.";

/** Pull the counts out of Playwright's list reporter. */
export function summarizeBrowserOutput(out: string, exitCode: number): string {
  const passed = /(\d+) passed/.exec(out)?.[1] ?? "0";
  const failed = /(\d+) failed/.exec(out)?.[1] ?? "0";
  if (/(\d+) passed|(\d+) failed/.test(out))
    return `real browser: ${passed} passed, ${failed} failed`;
  return exitCode === 0 ? "real browser tests passed" : "real browser tests failed";
}

/** The snapshot id, trimmed: a stray newline from however it was pasted into the host makes the sandbox say "not found". */
export const snapshotId = () => process.env.FOUNDRY_SANDBOX_SNAPSHOT?.trim() ?? "";
export const snapshotConfigured = () => snapshotId() !== "";

/** A sandbox ready to test: from the snapshot if there is one and it still works, else a fresh clone with dependencies. */
async function openSandbox(
  signal: AbortSignal | undefined,
  ms: number,
): Promise<{ sandbox: Sandbox; fromSnapshot: boolean }> {
  const common = { timeout: ms + 30_000, persistent: false, signal };
  const id = snapshotId();
  if (id) {
    try {
      const sandbox = await Sandbox.create({
        ...common,
        source: { type: "snapshot", snapshotId: id },
        networkPolicy: "deny-all",
      });
      return { sandbox, fromSnapshot: true };
    } catch (err) {
      if (signal?.aborted) throw err;
      console.error(
        "sandbox snapshot unusable, cloning instead:",
        (err as Error).name,
        String((err as Error).message).slice(0, 160),
      );
    }
  }
  const sandbox = await Sandbox.create({
    ...common,
    runtime: "node24",
    source: {
      type: "git",
      url: `https://github.com/${snapshot.repo}.git`,
      revision: snapshot.commit,
    },
  });
  const install = await sandbox.runCommand("npm", ["ci", "--no-audit", "--no-fund"], { signal });
  if (install.exitCode !== 0) {
    await sandbox.stop().catch(() => {});
    throw new InstallFailed(tail((await install.stdout()) + (await install.stderr())));
  }
  // Dependencies are in. From here nothing in the sandbox can reach the network.
  await sandbox.updateNetworkPolicy("deny-all", { signal });
  return { sandbox, fromSnapshot: false };
}

class InstallFailed extends Error {
  constructor(public output: string) {
    super("npm install failed");
  }
}

const toFiles = (files: Record<string, string>) =>
  Object.entries(files).map(([path, content]) => ({ path, content: Buffer.from(content) }));

/** Clear the snapshot's own project files, then write the app (the starter kit with the agents' changes) and any extras. */
async function writeApp(
  sandbox: Sandbox,
  changes: Record<string, string>,
  extra: Record<string, string>,
  signal?: AbortSignal,
) {
  await sandbox.runCommand("bash", ["-lc", CLEAR], { signal });
  await sandbox.writeFiles(toFiles({ ...appFiles(changes), ...extra }), { signal });
}

/** Shared wrapper: start, run `work`, enforce the hard timeout, always stop the sandbox. */
async function withSandbox<R extends TestReport>(
  signal: AbortSignal | undefined,
  hardMs: number,
  unavailable: () => R,
  work: (sandbox: Sandbox, fromSnapshot: boolean, elapsed: () => number) => Promise<R>,
): Promise<R> {
  const t0 = Date.now();
  const elapsed = () => Date.now() - t0;
  let sandbox: Sandbox | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const hard = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("The sandbox run took too long.")), hardMs);
    });
    const run = (async () => {
      const opened = await openSandbox(signal, hardMs);
      sandbox = opened.sandbox;
      return work(opened.sandbox, opened.fromSnapshot, elapsed);
    })();
    run.catch(() => {}); // if the timeout wins, a late failure here must not become an unhandled rejection
    return await Promise.race([run, hard]);
  } catch (err) {
    if (signal?.aborted) throw err;
    if (err instanceof InstallFailed)
      return {
        ...unavailable(),
        ran: true,
        summary: "npm install failed",
        output: err.output,
        ms: elapsed(),
      };
    console.error(
      "sandbox run failed:",
      (err as Error).name,
      String((err as Error).message).slice(0, 200),
    );
    return { ...unavailable(), ms: elapsed() };
  } finally {
    clearTimeout(timer);
    await sandbox?.stop().catch(() => {});
  }
}

export function createSandboxTestRunner(): TestRunner {
  return (files, signal) =>
    withSandbox<TestReport>(
      signal,
      TEST_TIMEOUT_MS,
      () => ({
        ran: false,
        ok: false,
        summary: "Tests could not run (sandbox unavailable)",
        output: "",
        ms: 0,
      }),
      async (sandbox, _snap, elapsed) => {
        await writeApp(sandbox, files, {}, signal);
        const test = await sandbox.runCommand("npm", ["test"], { signal });
        const out = (await test.stdout()) + (await test.stderr());
        return {
          ran: true,
          ok: test.exitCode === 0,
          summary: summarizeTestOutput(out, test.exitCode),
          output: tail(out),
          ms: elapsed(),
        };
      },
    );
}

/** The browser needs Chromium, which only the snapshot has. Without it, the report says the browser could not run. */
export function createSandboxBrowserRunner(): BrowserRunner {
  return async (files, spec, signal) => {
    const none = (summary: string): BrowserReport => ({
      ran: false,
      ok: false,
      summary,
      output: "",
      ms: 0,
      shots: [],
    });
    if (!snapshotConfigured()) return none("Real browser unavailable (no sandbox snapshot)");
    if (Buffer.byteLength(spec) > MAX_SPEC_BYTES)
      return {
        ...none("Test file too large"),
        ran: true,
        output: `The test file is over ${MAX_SPEC_BYTES} bytes. Write a shorter one.`,
      };

    return withSandbox<BrowserReport>(
      signal,
      BROWSER_TIMEOUT_MS,
      () => none("Real browser could not run (sandbox unavailable)"),
      async (sandbox, fromSnapshot, elapsed) => {
        if (!fromSnapshot) return none("Real browser unavailable (snapshot could not be used)");
        await writeApp(
          sandbox,
          files,
          {
            "site/index.html": bundleApp(files),
            "serve.cjs": SERVE_SOURCE,
            "e2e/smoke.spec.mjs": SMOKE_SOURCE,
            [SPEC_PATH]: withAfterUse(spec),
            [RUN_CONFIG]: RUN_CONFIG_SOURCE,
          },
          signal,
        );
        const run = await sandbox.runCommand("bash", ["-lc", BROWSER_COMMAND], { signal });
        const out = await run.stdout();
        // a file with no test in it leaves only our smoke test, which is not the Browser Tester's check
        const empty = run.exitCode === 0 && noFeatureTests(out);
        const ok = run.exitCode === 0 && /\d+ passed/.test(out) && !empty;

        const shots: BrowserShot[] = [];
        const listing = await sandbox.runCommand(
          "bash",
          ["-lc", "ls /tmp/pw-out/*/test-*.png 2>/dev/null | head -8"],
          { signal },
        );
        for (const path of (await listing.stdout()).split("\n").filter(Boolean)) {
          if (shots.length >= MAX_SHOTS) break;
          const buf = await sandbox.fs.readFile(path).catch(() => null);
          if (!buf || buf.length > MAX_SHOT_BYTES) continue;
          const name = path.split("/").at(-2) ?? "test";
          shots.push({
            label: name
              .replace(/-chromium.*$/, "")
              .replace(/^[^-]+-/, "")
              .replace(/-/g, " ")
              .slice(0, 70),
            png: Buffer.from(buf).toString("base64"),
          });
        }
        return {
          ran: true,
          ok,
          summary: empty
            ? "real browser: the test file had no test in it"
            : summarizeBrowserOutput(out, ok ? 0 : 1),
          output: [empty ? NO_FEATURE_TESTS_NOTE : "", kitFailures(out), tail(out)]
            .filter(Boolean)
            .join("\n\n"),
          ms: elapsed(),
          shots,
        };
      },
    );
  };
}
