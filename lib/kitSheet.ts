// The rules behind scripts/kit-shots.ts (`npm run shots:kit`): putting a hand-written design fixture together
// with the starter kit's design base and one theme, and laying several of them out side by side as phones.
// Kept apart from the script so they can be tested without a browser (tests/kitSheet.test.ts).

import { bundleApp } from "./bundle";
import { BASE_CSS, DEFAULT_THEME, KIT_THEMES } from "./starterBase";

export type KitTheme = (typeof KIT_THEMES)[number]["name"];

/** One fixture as a single .html file in the given theme. "night", the default, means no data-theme attribute at all. */
export function themedApp(given: Record<string, string>, theme: KitTheme): string {
  // Unix line ends throughout. Git on Windows may hand the fixture files over with CRLF, and bundleApp only
  // puts its mark on a line of its own after a plain "\n".
  const files = Object.fromEntries(
    Object.entries(given).map(([name, text]) => [name, text.replace(/\r\n/g, "\n")]),
  );
  const index = files["index.html"];
  if (!index) throw new Error("the fixture has no index.html");
  if (!/<html(?=[\s>])[^>]*>/i.test(index)) {
    throw new Error("the fixture's index.html has no <html> tag");
  }
  if (/<html(?=[\s>])[^>]*\bdata-theme=/i.test(index)) {
    throw new Error("the fixture sets its own data-theme; leave that to the script");
  }
  // The kit's page will link base.css itself once the design base joins the kit (it does not yet), and a
  // fixture is written the way that page will be. Without the link nothing would be written in and the picture
  // would show an unstyled page that looks like a broken theme.
  // Only a stylesheet link that is really in the page counts: bundleApp writes in nothing else.
  const links = index.replace(/<!--[\s\S]*?-->/g, "").match(/<link\b[^>]*>/gi) ?? [];
  const linked = links.some(
    (tag) => /\brel=["']?stylesheet/i.test(tag) && /\bhref=["'](?:\.\/)?base\.css["']/i.test(tag),
  );
  if (!linked) {
    throw new Error(
      'the fixture\'s index.html does not link base.css (<link rel="stylesheet" href="base.css" />)',
    );
  }
  const themed =
    theme === DEFAULT_THEME
      ? index
      : index.replace(/<html(?=[\s>])/i, `<html data-theme="${theme}"`);
  const bundled = bundleApp({ ...files, "index.html": themed, "base.css": BASE_CSS });
  // bundleApp signs every file as built by the agents. These are not: say what they are instead.
  const signed = bundled.replace(
    /<!-- Built by Foundry's AI agents[^>]*-->\n?/,
    `${SAMPLE_MARK}\n`,
  );
  if (signed === bundled || /Built by Foundry/i.test(signed)) {
    throw new Error("could not replace the agents' mark in the bundled fixture");
  }
  return signed;
}

/** What each fixture file says about itself, in place of the mark that real agent-built files carry. */
export const SAMPLE_MARK =
  "<!-- Hand-written design sample for Foundry's starter kit. Not agent output. -->";
/** Shown on every sheet, so a picture passed on by itself still says what it shows. */
export const SAMPLE_NOTE = "Hand-written design samples, not agent output";

const attribute = (text: string) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const text = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/**
 * A page showing each app in a phone-size frame (390px wide), side by side on a grey backdrop, so a theme can be
 * judged across apps in one picture. The frames are sealed like the site's preview: scripts only.
 */
export function sheetHtml(heading: string, apps: { name: string; html: string }[]): string {
  const frames = apps
    .map(
      (app) =>
        `<figure><figcaption>${text(app.name)}</figcaption><iframe title="${attribute(app.name)}" sandbox="allow-scripts" srcdoc="${attribute(app.html)}"></iframe></figure>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${text(heading)}</title>
<style>
  :root { color-scheme: light dark; --back: #c9ccd2; --ink: #1b1d21; }
  @media (prefers-color-scheme: dark) { :root { --back: #33363c; --ink: #f1f2f4; } }
  body { margin: 0; padding: 28px 32px 40px; background: var(--back); color: var(--ink); font: 15px/1.4 system-ui, sans-serif; }
  h1 { margin: 0 0 4px; font-size: 20px; }
  .note { margin: 0 0 20px; opacity: 0.75; }
  .row { display: flex; gap: 32px; align-items: flex-start; }
  figure { margin: 0; }
  figcaption { margin: 0 0 8px; font-weight: 600; }
  iframe { display: block; width: 390px; height: 980px; border: 0; border-radius: 22px; box-shadow: 0 12px 40px rgb(0 0 0 / 0.25); }
</style>
</head>
<body>
<h1>${text(heading)}</h1>
<p class="note">${SAMPLE_NOTE}</p>
<div class="row">
${frames}
</div>
</body>
</html>
`;
}
