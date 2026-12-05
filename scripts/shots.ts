// Takes full-page screenshots of one page for a manual look after a UI change: 1280 and 390 px wide, light and dark.
// It is not a test and not part of CI: nothing is compared automatically. See .claude/rules/ui-check.md.
//
//   npm run shots                              the home page, saved in .shots/after/
//   npm run shots -- --label before            the same, saved in .shots/before/ (take these before the change)
//   npm run shots -- admin-demo                another page (in PowerShell /admin-demo works too)
//   BASE_URL=http://localhost:3111 npm run shots   a dev server on another port, or a deployed site
//
// It never starts a server: run `npm run dev` first. It uses the Chrome installed on this machine, like `npm run test:ui`.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const OUT_DIR = ".shots"; // gitignored
const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
];
const SCHEMES = ["light", "dark"] as const;
const ANSWER_MS = 60_000; // a dev server compiles the page on the first request

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const args = process.argv.slice(2).filter((arg) => arg !== "--");
let label = "after";
let path = "/";
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--label") {
    label = args[++i] ?? "";
  } else if (!args[i].startsWith("-")) {
    // "admin-demo" works as well as "/admin-demo": Git Bash on Windows rewrites an argument that starts with "/"
    path = args[i].startsWith("/") ? args[i] : `/${args[i]}`;
  } else {
    fail(`Unknown argument "${args[i]}". Usage: npm run shots -- [--label <name>] [path]`);
  }
}
// the label becomes a folder name, so keep it to plain characters
if (!/^[A-Za-z0-9_-]+$/.test(label)) {
  fail("--label needs a name made of letters, digits, - or _ (for example: --label before)");
}

const base = process.env.BASE_URL ?? "http://localhost:3000";
const url = new URL(path, base).href;
// "/" becomes "home", "/admin-demo" becomes "admin-demo", "/a/x?y=1" becomes "a-x-y-1"
const slug = path.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "home";

async function main() {
  try {
    await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(ANSWER_MS) });
  } catch {
    fail(
      `No answer from ${url}. Start the site first with \`npm run dev\` (or set BASE_URL), then run this again.`,
    );
  }

  const dir = join(OUT_DIR, label);
  mkdirSync(dir, { recursive: true });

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
        if (!response || !response.ok()) {
          throw new Error(
            `${url} answered ${response?.status() ?? "nothing"}, so no shots were taken`,
          );
        }
        // The page asks the server a few things after it loads (for example whether live runs are on) and shows
        // the answer. Wait for those, but not for ever: a page that keeps a request open still gets its shot.
        await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
        await page.evaluate(() => document.fonts.ready);
        const theme = await page.evaluate(() => document.documentElement.dataset.theme);
        if (theme !== scheme) {
          console.warn(`warning: asked for ${scheme} but the page set data-theme="${theme}"`);
        }
        const file = join(dir, `${slug}-${viewport.width}-${scheme}.png`);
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
  console.error(error);
  process.exit(1);
});
