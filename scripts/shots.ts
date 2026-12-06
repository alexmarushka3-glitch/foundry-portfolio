// Takes full-page screenshots of one page for a manual look after a UI change: 1280 and 390 px wide, light and dark.
// It is not a test and not part of CI: nothing is compared automatically. See .claude/rules/ui-check.md.
//
//   npm run shots                              the home page, saved in .shots/after/
//   npm run shots -- --label before            the same, saved in .shots/before/ (take these before the change)
//   npm run shots -- admin-demo                another page (/admin-demo works too, except in Git Bash, which rewrites it)
//   npm run shots -- no-such-page --any-status a page that answers non-2xx, such as the 404 page (app/not-found.tsx);
//                                              without the flag a non-2xx answer is an error and nothing is shot
//
// One page a run. The flags can be combined, in any order. For a dev server on another port, or a deployed site,
// set BASE_URL (an empty BASE_URL means the default, http://localhost:3000):
//   Bash:        BASE_URL=http://localhost:3111 npm run shots
//   PowerShell:  $env:BASE_URL = "http://localhost:3111"; npm run shots
//
// It prints the address it shoots first: check it is the server you mean. Once the server answers, it deletes this
// page's old shots in the label folder (other pages' shots stay), so a run that then fails cannot leave old pictures
// that look current. Two paths that differ only in punctuation ("/a-b" and "/a/b") share file names: give them
// different labels.
// The files are .shots/<label>/<page>-<width>-<light or dark>.png; the root page is "home".
// It never starts a server: run `npm run dev` first. It uses the Chrome installed on this machine, like `npm run test:ui`.
// The argument rules live in lib/shots.ts (tests/shots.test.ts).
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { isShotOf, parseShotArgs, shotFileName } from "../lib/shots";

const OUT_DIR = ".shots"; // gitignored
const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
];
const SCHEMES = ["light", "dark"] as const;
const ANSWER_MS = 60_000; // a dev server compiles the page on the first request
// `next dev` draws its badge (and its error overlay) inside a <nextjs-portal> element, on top of the page
const HIDE_DEV_BADGE = "nextjs-portal { display: none !important; }";

// A problem with a plain answer: shown as one line, without a stack.
class Refusal extends Error {}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const parsed = parseShotArgs(process.argv.slice(2), process.env);
if (!parsed.ok) fail(parsed.error);
const { label, slug, url, anyStatus } = parsed.options;

async function main() {
  console.log(`Shooting ${url}`);

  try {
    await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(ANSWER_MS) });
  } catch {
    fail(
      `No answer from ${url}. Start the site first with \`npm run dev\` (or set BASE_URL), then run this again.`,
    );
  }

  // Only once the server has answered: a run against a stopped server must not cost the shots already taken.
  const dir = join(OUT_DIR, label);
  mkdirSync(dir, { recursive: true });
  for (const name of readdirSync(dir)) {
    if (isShotOf(slug, name)) rmSync(join(dir, name));
  }

  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const viewport of VIEWPORTS) {
      for (const scheme of SCHEMES) {
        // A new context has no saved theme, so the site's pre-paint script (app/layout.tsx) follows the system
        // colour scheme and sets data-theme on <html> from it. That is what makes the dark shots dark.
        const context = await browser.newContext({
          viewport,
          colorScheme: scheme,
          reducedMotion: "reduce",
        });
        const page = await context.newPage();
        const response = await page.goto(url, { waitUntil: "load", timeout: ANSWER_MS });
        // A mistyped path would otherwise give four tidy pictures of the 404 page.
        if (!anyStatus && (!response || !response.ok())) {
          throw new Refusal(
            `${url} answered ${response?.status() ?? "nothing"}, so no shots were taken. To shoot it anyway (the 404 page), add --any-status.`,
          );
        }
        await page.addStyleTag({ content: HIDE_DEV_BADGE });
        // The page asks the server a few things after it loads (for example whether live runs are on) and shows
        // the answer. Wait for those, but not for ever: a page that keeps a request open still gets its shot.
        await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
        await page.evaluate(() => document.fonts.ready);
        const theme = await page.evaluate(() => document.documentElement.dataset.theme);
        if (theme !== scheme) {
          console.warn(`warning: asked for ${scheme} but the page set data-theme="${theme}"`);
        }
        const file = join(dir, shotFileName(slug, viewport.width, scheme));
        await page.screenshot({ path: file, fullPage: true, animations: "disabled" });
        console.log(file);
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Refusal ? error.message : error);
  process.exit(1);
});
