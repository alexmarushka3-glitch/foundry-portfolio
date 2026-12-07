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
  it("are the four sample apps, each with a page, its own few styles and a script", () => {
    expect(fixtures.sort()).toEqual(["cards", "habits", "quiz", "tip"]);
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
      // every token a fixture's own styles use is one the design base defines (an unknown one is silently dropped)
      for (const [, token] of css.matchAll(/var\((--[\w-]+)/g)) {
        expect(BASE_CSS, `${name}: ${token}`).toMatch(new RegExp(`\\n\\s*${token}:`));
      }
      // no drawing written by hand: the gauge is one element now, and the kit has no other use for an svg
      expect(html, name).not.toMatch(/<svg\b/i);
    }
  });

  // The gauge used to need an svg with two shapes that had to be exactly right. It is one element now.
  it("write each gauge as one element: a number, a label, a name for screen readers, and no drawing", () => {
    for (const [name, half] of [
      ["habits", false],
      ["cards", true],
    ] as const) {
      const doc = new JSDOM(filesOf(name)["index.html"]).window.document;
      const ring = doc.querySelector(".ring")!;
      expect(ring.classList.contains("half"), name).toBe(half);
      expect(ring.querySelector("svg, circle, path"), name).toBeNull();
      expect(
        [...ring.children].map((child) => child.tagName),
        name,
      ).toEqual(["STRONG", "SPAN"]);
      expect(ring.getAttribute("role"), name).toBe("img");
      expect(ring.getAttribute("aria-label"), name).toBeTruthy();
      // it leads the page: in the hero, right under the hint
      expect(ring.closest(".hero"), name).toBeTruthy();
    }
  });

  it("lead with one thing each: a hero block right under the hint, not inside a card", () => {
    for (const name of fixtures) {
      const doc = new JSDOM(filesOf(name)["index.html"]).window.document;
      const heroes = doc.querySelectorAll(".hero");
      expect(heroes, name).toHaveLength(1);
      expect(heroes[0].closest(".card"), name).toBeNull();
      // straight after the hint, or after the tabs that pick what the page shows
      const before =
        heroes[0].previousElementSibling ?? heroes[0].parentElement!.previousElementSibling;
      expect(before?.matches(".hint, .tabs"), `${name}: what comes before the hero`).toBe(true);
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
    const html = themedApp(files, "foundry");
    expect(html).toMatch(/<html data-theme="foundry" lang="en">/);
    expect(html).not.toMatch(/<link|<script[^>]*\bsrc=/);
    expect(html.indexOf('[data-theme="foundry"] {')).toBeGreaterThan(0);
    expect(html.indexOf(".options {")).toBeGreaterThan(html.indexOf('[data-theme="foundry"] {'));
    // the kit's own app.js comes along, as in a real run
    expect(html).toContain("function saveData");
  });

  it("leaves the html tag alone for the default theme, and works for every theme", () => {
    expect(themedApp(files, "night")).toMatch(/<html lang="en">/);
    for (const { name } of KIT_THEMES) {
      const html = themedApp(files, name);
      expect(html.match(/<html [^>]*>/)![0], name).toBe(
        name === "night" ? '<html lang="en">' : `<html data-theme="${name}" lang="en">`,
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
    expect(() => themedApp(page('<link rel="icon" href="base.css" />'), "foundry")).toThrow(
      /does not link base\.css/,
    );
    expect(() =>
      themedApp(page('<!-- <link rel="stylesheet" href="base.css" /> -->'), "foundry"),
    ).toThrow(/does not link base\.css/);
    expect(themedApp(page('<link href="base.css" rel="stylesheet">'), "foundry")).toContain(
      '[data-theme="foundry"] {',
    );
  });

  it("refuses a fixture it cannot theme", () => {
    expect(() => themedApp({ "style.css": "" }, "foundry")).toThrow(/no index\.html/);
    expect(() => themedApp({ "index.html": "<p>hi</p>" }, "foundry")).toThrow(/no <html> tag/);
    expect(() =>
      themedApp({ "index.html": '<html data-theme="night"><body></body></html>' }, "foundry"),
    ).toThrow(/data-theme/);
  });
});

describe("sheetHtml", () => {
  it("puts each app in a sealed phone-size frame, with its name, and escapes what it is given", () => {
    const sheet = sheetHtml('foundry & "light"', [
      { name: "Tip <calculator>", html: '<p class="a">1 & 2</p>' },
      { name: "Habits", html: "<p>two</p>" },
    ]);
    expect(sheet.match(/<iframe /g)).toHaveLength(2);
    expect(sheet.match(/sandbox="allow-scripts"/g)).toHaveLength(2);
    expect(sheet).toContain('srcdoc="<p class=&quot;a&quot;>1 &amp; 2</p>"');
    expect(sheet).toContain("<figcaption>Tip &lt;calculator></figcaption>");
    expect(sheet).toContain('<title>foundry &amp; "light"</title>');
    expect(sheet).toMatch(/iframe \{[^}]*width: 390px/);
    // a picture shared on its own must still say what it shows
    expect(sheet).toContain("Hand-written design samples, not agent output");
  });
});
