// Runs the fixed checks every live run's app must pass (SMOKE_SOURCE, AFTER_USE_SOURCE and RUN_CONFIG_SOURCE in
// lib/pipeline/sandbox.ts) in a real browser on this machine, the way the sandbox runs them: as files, with
// Playwright's own runner. Free, and takes a few seconds. Run it after changing any of them, and before any
// paid run:
//
//   npm run check:smoke
//
// Why it exists: the unit tests cannot run a real browser (they read those strings, and run our after-use check
// with a stand-in page), and CI has no browser. On Dec 7, 2026 a setting Playwright refuses was in the smoke
// file, and four paid runs failed on it before any app was looked at.
// It checks nine pages: the empty kit (must pass), a page wider than a phone (must fail, and say which element),
// a page without the base.css link (must fail, and say so), a page that only sticks out once its button was
// pressed and stays that way when opened again (must fail after the feature test, naming it, with the test's
// picture still taken at the usual size), a page that sticks out after the press but not once opened again
// (must pass), and the fourth again in a test that opens its own page (must fail the same way, with one picture),
// and a test file with no test in it (Playwright passes it; noFeatureTests must see that, by the line the
// sandbox's shell line would print), the same with one skipped test, and a file with test.only (must fail: it
// would leave our smoke test out). Files go to .shots/smoke-check/ (gitignored).
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { appFiles, bundleApp } from "../lib/bundle";
import {
  BROWSER_COMMAND,
  kitFailures,
  noFeatureTests,
  RUN_CONFIG_SOURCE,
  SERVE_SOURCE,
  SMOKE_SOURCE,
  withAfterUse,
} from "../lib/pipeline/sandbox";

const DIR = join(".shots", "smoke-check");
const PORT = "3917"; // not 3000: a dev server may be running
const CLI = resolve("node_modules", "@playwright", "test", "cli.js");
const kit = appFiles({})["index.html"];
// A button that adds something 500px wide. "saved" keeps it for the next time the page opens, as an app's
// saved list would; without it the wide thing is gone once the page is opened again.
const growsOnPress = (saved: boolean) =>
  kit.replace(
    "</main>",
    `<button id="grow">Grow</button></main><script>
      const add = () => { const d = document.createElement("div"); d.id = "late"; d.className = "card"; d.style.minWidth = "500px"; d.textContent = "wide"; document.querySelector("main").append(d); };
      document.getElementById("grow").onclick = () => { add(); ${saved ? 'localStorage.setItem("grown", "1");' : ""} };
      if (localStorage.getItem("grown")) add();
    </script>`,
  );
// a page with something 500px wide in it, and a rule of its own that hides whatever sticks out
const HIDES = (rule: string) =>
  kit
    .replace("</main>", '<div id="big" class="card" style="min-width: 500px">too wide</div></main>')
    .replace("</head>", `<style>${rule}</style></head>`);
const PRESS = `import { test, expect } from "@playwright/test";
test("feature: pressing the button", async ({ page }) => {
  await page.goto("/");
  await page.locator("#grow").click();
  await expect(page.locator("#late")).toBeVisible();
});
`;
// the same test on a page the test opens itself, never asking Playwright for its own
const PRESS_OWN_PAGE = `import { test, expect } from "@playwright/test";
test("feature: pressing the button", async ({ context }) => {
  const mine = await context.newPage();
  await mine.goto("/");
  await mine.locator("#grow").click();
  await expect(mine.locator("#late")).toBeVisible();
});
`;
const PAGES: {
  name: string;
  html: string;
  pass: boolean;
  says?: RegExp;
  feature?: string;
  /** the test file holds no test: Playwright passes on our smoke test alone, and the sandbox must see that */
  empty?: boolean;
}[] = [
  { name: "the empty kit", html: kit, pass: true },
  {
    name: "a page wider than a phone",
    html: kit.replace(
      "</main>",
      '<div id="big" class="card" style="min-width: 500px">too wide</div></main>',
    ),
    pass: false,
    says: /the page is \d+px wider than a 390px phone screen; the element sticking out furthest is div#big\.card/,
  },
  {
    name: "a page without the base.css link",
    html: kit.replace(/\s*<link rel="stylesheet" href="base\.css" \/>/, ""),
    pass: false,
    says: /index\.html must keep the base\.css stylesheet link before style\.css/,
  },
  {
    name: "a page that sticks out only after use, and still does when opened again",
    html: growsOnPress(true),
    pass: false,
    says: /the page is \d+px wider than a 390px phone screen after the test "feature: pressing the button"; the element sticking out furthest is div#late\.card/,
    feature: PRESS,
  },
  {
    name: "a page that sticks out after use, but not once opened again",
    html: growsOnPress(false),
    pass: true,
    feature: PRESS,
  },
  {
    // and still one picture: our check must not open a blank page whose picture takes the real one's place
    name: "the same, in a test that opens its own page",
    html: growsOnPress(true),
    pass: false,
    says: /the page is \d+px wider than a 390px phone screen after the test "feature: pressing the button"; the element sticking out furthest is div#late\.card/,
    feature: PRESS_OWN_PAGE,
  },
  {
    // hiding what sticks out is not a fix: the page no longer scrolls sideways, but part of it is cut off
    name: "a page that hides what sticks out, on html and body",
    html: HIDES("html, body { overflow-x: hidden; }"),
    pass: false,
    says: /the page is \d+px wider than a 390px phone screen; the element sticking out furthest is div#big\.card\. It is hidden, not laid out to fit/,
  },
  {
    name: "the same, hidden by a part around the whole app",
    html: HIDES("main { overflow-x: hidden; }"),
    pass: false,
    says: /the page is \d+px wider than a 390px phone screen; the element sticking out furthest is div#big\.card\. It is hidden, not laid out to fit/,
  },
  {
    name: "a page that sticks out after use and hides it",
    html: growsOnPress(true).replace(
      "</head>",
      "<style>html, body { overflow-x: hidden; }</style></head>",
    ),
    pass: false,
    says: /the page is \d+px wider than a 390px phone screen after the test "feature: pressing the button"; the element sticking out furthest is div#late\.card\. It is hidden, not laid out to fit/,
    feature: PRESS,
  },
  {
    // a wide table in a box of its own that scrolls sideways is a fair way to show it
    name: "a part that scrolls sideways inside a page that fits",
    html: kit.replace(
      "</main>",
      '<div style="overflow-x: auto"><div style="min-width: 900px">a wide table</div></div></main>',
    ),
    pass: true,
  },
  {
    // small parts that cut their own inside are a way to draw, even on a page that hides its overflow too:
    // a false alarm here would send a good app back for a paid round
    name: "a progress bar filled past its end and a row of slides, each in a part that cuts it",
    html: kit
      .replace(
        "</main>",
        `<section class="card"><div style="overflow: hidden; border-radius: 8px"><div id="fill" style="min-width: 600px; height: 12px"></div></div>
         <div style="overflow: hidden"><div style="display: flex"><div style="min-width: 100%">one</div><div style="min-width: 100%">two</div></div></div></section></main>`,
      )
      .replace("</head>", "<style>html, body { overflow-x: hidden; }</style></head>"),
    pass: true,
  },
  {
    name: "a test file with no test in it (Playwright passes; the sandbox must notice)",
    html: kit,
    pass: true,
    feature: "// the Browser Tester sent nothing",
    empty: true,
  },
  {
    name: "a test file whose only test is skipped (Playwright passes; the sandbox must notice)",
    html: kit,
    pass: true,
    feature: `import { test } from "@playwright/test";
test.skip("feature: nothing walked", async () => {});
`,
    empty: true,
  },
  {
    // test.only would make Playwright leave our smoke test out: the config refuses it
    name: "a test file with test.only in it",
    html: kit,
    pass: false,
    feature: `import { test } from "@playwright/test";
test.only("feature: alone", async ({ page }) => {
  await page.goto("/");
});
`,
    empty: true,
  },
];
// the agent's own spec in a real run: here a plain one, so the run has two files like the real thing
const FEATURE = `import { test, expect } from "@playwright/test";
test("feature: the page has a main part", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("main")).toBeVisible();
});
`;

// The same files the sandbox gets, with only what this machine needs changed: the port, the browser that is
// installed here, and where the pictures go. They are saved as .js here, not .mjs as in the sandbox: on this
// machine (Windows, Node 24, Playwright 1.52) the runner hangs while loading .mjs files and prints nothing. The
// text in them is the same.
const config = RUN_CONFIG_SOURCE.replaceAll("127.0.0.1:3000", `127.0.0.1:${PORT}`)
  .replace('outputDir: "/tmp/pw-out"', 'outputDir: "pw-out"')
  .replace("use: {", 'use: { channel: "chrome",');
const serve = SERVE_SOURCE.replace(".listen(3000,", `.listen(${PORT},`);
// every one of the changes must have been made: a run on the wrong port or browser would prove nothing
for (const [text, wanted] of [
  [config, `127.0.0.1:${PORT}`],
  [config, 'outputDir: "pw-out"'],
  [config, 'channel: "chrome"'],
  [serve, `.listen(${PORT},`],
]) {
  if (!text.includes(wanted) || text.includes("127.0.0.1:3000") || text.includes(".listen(3000,"))
    throw new Error(
      `could not point the run at this machine (${wanted}): the config or the server changed shape`,
    );
}

/** Every .png under a folder. */
function pngsUnder(dir: string): string[] {
  try {
    return readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".png"))
      .map((f) => join(dir, f));
  } catch {
    return [];
  }
}

// Clear the last run's files if nothing holds them (Windows refuses while a program still has the folder open).
try {
  rmSync(DIR, { recursive: true, force: true });
} catch {
  // left as it is: this run writes into folders of its own
}
const stamp = Date.now();
let failed = 0;
for (const [i, page] of PAGES.entries()) {
  // a folder each: nothing left open by one run is in the next one's way
  const dir = join(DIR, `${stamp}-${i + 1}`);
  mkdirSync(join(dir, "site"), { recursive: true });
  mkdirSync(join(dir, "e2e"), { recursive: true });
  writeFileSync(join(dir, "site", "index.html"), bundleApp({ "index.html": page.html }));
  writeFileSync(join(dir, "serve.cjs"), serve);
  writeFileSync(join(dir, "e2e", "smoke.spec.js"), SMOKE_SOURCE);
  // with our check after it, as the sandbox runs it
  writeFileSync(join(dir, "e2e", "zz-feature.spec.js"), withAfterUse(page.feature ?? FEATURE));
  writeFileSync(join(dir, "playwright.run.config.js"), config);
  const run = spawnSync(process.execPath, [CLI, "test", "-c", "playwright.run.config.js"], {
    cwd: dir,
    encoding: "utf8",
    timeout: 90_000,
  });
  const out = (run.stdout ?? "") + (run.stderr ?? "");
  const passed = run.status === 0 && /\d+ passed/.test(out);
  const said = kitFailures(out);
  // The feature test's picture is taken before our check moves the window: still the usual size, and one per
  // test. (A picture 390 wide would mean the check had got into the pictures the site shows.)
  const shots = pngsUnder(join(dir, "pw-out"))
    .filter((f) => f.includes("zz-feature"))
    // read from the file's own first bytes (a PNG's width and height), so a file that is not a picture
    // cannot pass for one of the usual size
    .map((f) => readFileSync(f))
    .map((b) =>
      b.length > 24 && b.readUInt32BE(12) === 0x49484452
        ? { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
        : { width: 0, height: 0 },
    );
  const shotsOk = page.empty
    ? shots.length === 0
    : shots.length === 1 && shots[0].width === 640 && shots[0].height === 480;
  // what the sandbox goes by to tell a run with none of the agent's tests from one that walked the story
  // by the line the sandbox's own shell line would print from the log (its grep pattern, with this
  // machine's .js for .mjs)
  const grep = /grep -a -m1 -E '([^']*)' \/tmp\/pw-run\.log; /.exec(BROWSER_COMMAND);
  if (!grep) throw new Error("the shell line no longer prints the agent test's list line");
  const listLine = new RegExp(grep[1].replace("[.]mjs", "[.]js"), "m").exec(
    out
      .split(String.fromCharCode(13))
      .join("")
      .replace(new RegExp(String.fromCharCode(27) + "\\[[0-9;]*m", "g"), ""),
  );
  const noneSeen = noFeatureTests(listLine?.[0] ?? "");
  const emptyOk = noneSeen === Boolean(page.empty);
  const ok =
    !run.error &&
    passed === page.pass &&
    (!page.says || page.says.test(said)) &&
    shotsOk &&
    emptyOk;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${page.name}: ${run.error ? `did not finish (${run.error.message})` : passed ? "passed" : "failed"}${said ? ` ("${said}")` : ""}`,
  );
  if (!emptyOk && !run.error)
    console.log(
      `     the sandbox would ${noneSeen ? "" : "not "}take this run for one with no test of the agent's`,
    );
  if (!shotsOk) console.log(`     the feature test's pictures: ${JSON.stringify(shots)}`);
  if (!ok) {
    failed++;
    console.log(out.slice(-1500));
  }
}
if (failed) {
  console.error(`\n${failed} of ${PAGES.length} pages did not behave as expected.`);
  process.exit(1);
}
console.log("\nThe fixed browser checks run, pass what they should and catch what they should.");
