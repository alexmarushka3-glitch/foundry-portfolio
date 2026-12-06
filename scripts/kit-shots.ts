// Pictures of the starter kit's design base (lib/starterBase.ts), for a manual look at the themes:
// each hand-written design fixture (tests/fixtures/kit/) in each theme, in light and in dark.
//
//   npm run shots:kit
//
// It writes, into .shots/kit/ (gitignored):
//   <theme>-<light or dark>.png   the three sample apps side by side at phone width, one picture per theme and scheme
//   html/<app>-<theme>.html       each sample app as one file, to open and click through in a browser
//
// No server and no network: the pages are built here and handed straight to the browser. It uses the Chrome
// installed on this machine, like `npm run shots`. Not a test and not part of CI. The fixtures are design
// samples written by hand, not agent output (tests/fixtures/kit/README.md). The rules live in lib/kitSheet.ts.
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import { sheetHtml, themedApp } from "../lib/kitSheet";
import { KIT_THEMES } from "../lib/starterBase";

const FIXTURES = join("tests", "fixtures", "kit");
const OUT_DIR = join(".shots", "kit");
const SCHEMES = ["light", "dark"] as const;
// tip calculator, habit tracker, flashcards: the order of the site's three examples
const ORDER = ["tip", "habits", "cards"];
const NAMES: Record<string, string> = {
  tip: "Tip calculator",
  habits: "Habit tracker",
  cards: "Flashcards",
};

function filesOf(name: string): Record<string, string> {
  const dir = join(FIXTURES, name);
  return Object.fromEntries(
    readdirSync(dir).map((file) => [file, readFileSync(join(dir, file), "utf8")]),
  );
}

async function main() {
  const found = readdirSync(FIXTURES).filter((name) =>
    statSync(join(FIXTURES, name)).isDirectory(),
  );
  const fixtures = [
    ...ORDER.filter((n) => found.includes(n)),
    ...found.filter((n) => !ORDER.includes(n)),
  ];

  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(join(OUT_DIR, "html"), { recursive: true });

  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const { name: theme } of KIT_THEMES) {
      const apps = fixtures.map((name) => ({
        name: NAMES[name] ?? name,
        html: themedApp(filesOf(name), theme),
      }));
      fixtures.forEach((name, i) => {
        writeFileSync(join(OUT_DIR, "html", `${name}-${theme}.html`), apps[i].html);
      });
      for (const scheme of SCHEMES) {
        const context = await browser.newContext({
          viewport: { width: 390 * apps.length + 32 * (apps.length + 1), height: 1000 },
          colorScheme: scheme,
          reducedMotion: "reduce",
        });
        const page = await context.newPage();
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message)); // script errors in the frames land here too
        // opened from a file: handing a page this size to the browser directly made Chrome close the tab
        const sheet = join(OUT_DIR, "html", `sheet-${theme}.html`);
        writeFileSync(sheet, sheetHtml(`${theme}, ${scheme}`, apps));
        await page.goto(pathToFileURL(resolve(sheet)).href, { waitUntil: "load" });
        const frames = page.frames().filter((f) => f !== page.mainFrame());
        if (frames.length !== apps.length) {
          throw new Error(`expected ${apps.length} app frames, found ${frames.length}`);
        }
        // every frame must have drawn its app before the picture: an empty frame would look like a broken theme
        const heights: number[] = [];
        for (const frame of frames) {
          await frame.waitForSelector("h1", { state: "visible", timeout: 15_000 });
          heights.push(await frame.evaluate(() => document.documentElement.scrollHeight));
        }
        // each frame as tall as its app, so nothing is cut off at the bottom of the picture
        await page.evaluate((list) => {
          document.querySelectorAll("iframe").forEach((frame, i) => {
            frame.style.height = `${Math.max(600, list[i])}px`;
          });
        }, heights);
        // Make the window as tall as the whole sheet before the shot. A full-page shot of a shorter window left
        // the bottom of a tall frame blank: the browser only draws the part of a frame that is in the window.
        const width = page.viewportSize()!.width;
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(400);
        if (errors.length > 0) {
          throw new Error(`a sample app threw in ${theme}, ${scheme}: ${errors.join("; ")}`);
        }
        const file = join(OUT_DIR, `${theme}-${scheme}.png`);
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
