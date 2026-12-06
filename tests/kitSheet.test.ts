import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { sheetHtml, themedApp } from "@/lib/kitSheet";
import { BASE_CSS, KIT_THEMES } from "@/lib/starterBase";

const ROOT = join(process.cwd(), "tests", "fixtures", "kit");
const fixtures = readdirSync(ROOT).filter((name) => statSync(join(ROOT, name)).isDirectory());
const filesOf = (name: string) =>
  Object.fromEntries(
    readdirSync(join(ROOT, name)).map((file) => [
      file,
      readFileSync(join(ROOT, name, file), "utf8"),
    ]),
  );

describe("the kit's design fixtures", () => {
  it("are the three sample apps, each with a page, its own few styles and a script", () => {
    expect(fixtures.sort()).toEqual(["cards", "habits", "tip"]);
    for (const name of fixtures) {
      expect(Object.keys(filesOf(name)).sort(), name).toEqual(["index.html", "style.css", "ui.js"]);
    }
  });

  it("say plainly that they are hand-written and not agent output", () => {
    const readme = readFileSync(join(ROOT, "README.md"), "utf8");
    expect(readme).toMatch(/written by hand/);
    expect(readme).toMatch(/not agent output/);
    for (const name of fixtures) {
      expect(filesOf(name)["ui.js"], name).toMatch(/^\/\/ Design fixture, written by hand/);
    }
  });

  it("follow the kit's own rules: one h1, a hint, a label for every input, nothing from outside", () => {
    for (const name of fixtures) {
      const { "index.html": html, "style.css": css, "ui.js": js } = filesOf(name);
      expect(html.match(/<h1\b/g), name).toHaveLength(1);
      expect(html, name).toMatch(/<p class="hint">/);
      expect(html, name).toMatch(
        /<link rel="stylesheet" href="base\.css" \/>\s*<link rel="stylesheet" href="style\.css" \/>/,
      );
      for (const [, id] of html.matchAll(
        /<(?:input|textarea|select|progress)\b[^>]*\bid="([^"]+)"/g,
      )) {
        expect(html, `${name}: a label for #${id}`).toContain(`<label for="${id}"`);
      }
      expect(html + css + js, name).not.toMatch(/https?:|@import|url\(|<img|eval\(/);
      // colours come from the theme's tokens, never written out. Only values are looked at (after a colon, or
      // in an attribute), so an id such as #add or #face is not taken for a colour.
      expect(css, name).not.toMatch(/:[^;{}]*(#[0-9a-f]{3,8}\b|rgb\(|hsl\()/i);
      expect(html, name).not.toMatch(/=["'][^"']*(#[0-9a-f]{6}\b|rgb\(|hsl\()/i);
      // a page has one fade for its gauges at most: two with the same id would both use the first one's colours
      expect((html.match(/id="ring-fade"/g) ?? []).length, name).toBeLessThanOrEqual(1);
    }
  });

  it("draw each gauge the way the design base expects: a track, then the bar, whatever comes first", () => {
    for (const [name, selector] of [
      ["habits", ".ring circle + circle"],
      ["cards", ".ring path + path"],
    ] as const) {
      const dom = new JSDOM(filesOf(name)["index.html"]);
      const doc = dom.window.document;
      const ring = doc.querySelector(".ring")!;
      expect(
        ring.querySelector("svg > defs:first-child linearGradient#ring-fade"),
        name,
      ).toBeTruthy();
      // exactly one shape is the bar, and it is the one with pathLength="100"
      const bars = doc.querySelectorAll(selector);
      expect(bars, name).toHaveLength(1);
      expect(bars[0].getAttribute("pathLength"), name).toBe("100");
      expect(ring.getAttribute("role"), name).toBe("img");
      expect(ring.getAttribute("aria-label"), name).toBeTruthy();
    }
  });

  it("use only classes that the design base or their own stylesheet defines", () => {
    const defined = (css: string) =>
      new Set([...css.matchAll(/\.([a-z][\w-]*)/gi)].map(([, name]) => name));
    const base = defined(BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, ""));
    for (const name of fixtures) {
      const { "index.html": html, "style.css": css, "ui.js": js } = filesOf(name);
      const own = defined(css);
      const used = [
        ...[...html.matchAll(/\bclass="([^"]+)"/g)].flatMap(([, list]) => list.split(/\s+/)),
        ...[...js.matchAll(/className = "([^"]+)"/g)].flatMap(([, list]) => list.split(/\s+/)),
      ].filter(Boolean);
      expect(used.length, name).toBeGreaterThan(5);
      for (const cls of used) {
        expect(base.has(cls) || own.has(cls), `${name}: .${cls} is not defined anywhere`).toBe(
          true,
        );
      }
    }
  });
});

describe("themedApp", () => {
  const files = filesOf("tip");

  it("makes one self-contained file with the design base ahead of the app's own styles", () => {
    const html = themedApp(files, "sweet");
    expect(html).toMatch(/<html data-theme="sweet" lang="en">/);
    expect(html).not.toMatch(/<link|<script[^>]*\bsrc=/);
    expect(html.indexOf('[data-theme="sweet"] {')).toBeGreaterThan(0);
    expect(html.indexOf(".totals {")).toBeGreaterThan(html.indexOf('[data-theme="sweet"] {'));
    // the kit's own app.js comes along, as in a real run
    expect(html).toContain("function saveData");
  });

  it("leaves the html tag alone for the default theme, and works for every theme", () => {
    expect(themedApp(files, "foundry")).toMatch(/<html lang="en">/);
    for (const { name } of KIT_THEMES) {
      const html = themedApp(files, name);
      expect(html.match(/<html [^>]*>/)![0], name).toBe(
        name === "foundry" ? '<html lang="en">' : `<html data-theme="${name}" lang="en">`,
      );
      expect(html, name).toContain(BASE_CSS.trim().slice(0, 200));
    }
  });

  it("marks the file as a hand-written sample, never as built by the agents", () => {
    for (const { name } of KIT_THEMES) {
      const html = themedApp(files, name);
      expect(html, name).not.toMatch(/Built by Foundry/i);
      expect(html, name).not.toMatch(/AI agents/i);
      expect(
        html.startsWith(
          "<!doctype html>\n<!-- Hand-written design sample for Foundry's starter kit. Not agent output. -->\n",
        ),
        name,
      ).toBe(true);
    }
  });

  it("refuses a link to base.css that would not be written in", () => {
    const page = (link: string) => ({
      "index.html": `<!doctype html>\n<html lang="en"><head>${link}</head><body></body></html>`,
    });
    expect(() => themedApp(page('<link rel="icon" href="base.css" />'), "sweet")).toThrow(
      /does not link base\.css/,
    );
    expect(() =>
      themedApp(page('<!-- <link rel="stylesheet" href="base.css" /> -->'), "sweet"),
    ).toThrow(/does not link base\.css/);
    expect(themedApp(page('<link href="base.css" rel="stylesheet">'), "sweet")).toContain(
      '[data-theme="sweet"] {',
    );
  });

  it("refuses a fixture it cannot theme", () => {
    expect(() => themedApp({ "style.css": "" }, "sweet")).toThrow(/no index\.html/);
    expect(() => themedApp({ "index.html": "<p>hi</p>" }, "sweet")).toThrow(/no <html> tag/);
    expect(() =>
      themedApp({ "index.html": '<html data-theme="night"><body></body></html>' }, "sweet"),
    ).toThrow(/data-theme/);
  });
});

describe("sheetHtml", () => {
  it("puts each app in a sealed phone-size frame, with its name, and escapes what it is given", () => {
    const sheet = sheetHtml('sweet & "light"', [
      { name: "Tip <calculator>", html: '<p class="a">1 & 2</p>' },
      { name: "Habits", html: "<p>two</p>" },
    ]);
    expect(sheet.match(/<iframe /g)).toHaveLength(2);
    expect(sheet.match(/sandbox="allow-scripts"/g)).toHaveLength(2);
    expect(sheet).toContain('srcdoc="<p class=&quot;a&quot;>1 &amp; 2</p>"');
    expect(sheet).toContain("<figcaption>Tip &lt;calculator></figcaption>");
    expect(sheet).toContain('<title>sweet &amp; "light"</title>');
    expect(sheet).toMatch(/iframe \{[^}]*width: 390px/);
    // a picture shared on its own must still say what it shows
    expect(sheet).toContain("Hand-written design samples, not agent output");
  });
});
