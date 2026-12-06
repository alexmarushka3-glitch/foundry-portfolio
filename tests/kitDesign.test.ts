import { readFileSync } from "node:fs";
import { join } from "node:path";
import { JSDOM, VirtualConsole } from "jsdom";
import { describe, expect, it } from "vitest";
import { sheetHtml, themedApp } from "@/lib/kitSheet";
import { BASE_CSS, COLOR_TOKENS, KIT_THEMES } from "@/lib/starterBase";

// Extra checks on the design base and the kit sheet: the cascade between light, dark and themes, escaping, and the
// fixtures' scripts actually running.

const code = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
const DARK = "@media (prefers-color-scheme: dark) {";
const darkStart = code.indexOf(DARK);
const darkEnd = code.indexOf("\n}", darkStart);
const light = code.slice(0, darkStart);
const dark = code.slice(darkStart + DARK.length, darkEnd);

function names(css: string, selector: string): string[] {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const found = new RegExp(`(?:^|[}\\n])\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  return found ? [...found[1].matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]) : [];
}
const selectorOf = (theme: string) => (theme === "foundry" ? ":root" : `[data-theme="${theme}"]`);
const colorSet = new Set<string>(COLOR_TOKENS);

describe("the design base's cascade", () => {
  it("only sets colours in the dark blocks, so no dark rule can override a theme's shapes or shadows", () => {
    for (const { name } of KIT_THEMES) {
      const inDark = names(dark, selectorOf(name));
      expect(inDark.length, name).toBeGreaterThan(0);
      for (const token of inDark) {
        expect(colorSet.has(token), `${name} dark sets ${token}, which is not a colour token`).toBe(
          true,
        );
      }
    }
  });

  it("does not let a dark :root colour hide a theme: every theme's dark block repeats every colour the dark :root sets", () => {
    const rootDark = names(dark, ":root");
    for (const { name } of KIT_THEMES.filter((t) => t.name !== "foundry")) {
      const own = new Set(names(dark, selectorOf(name)));
      for (const token of rootDark) expect(own.has(token), `${name} dark ${token}`).toBe(true);
    }
  });

  it("defines every custom property the rules use, in :root", () => {
    const defined = new Set(names(light, ":root"));
    const used = new Set([...code.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]));
    expect(used.size).toBeGreaterThan(20);
    const missing = [...used].filter((token) => !defined.has(token));
    expect(missing).toEqual([]);
  });

  it("only sets properties in a theme that :root also defines, so a typo cannot make a dead token", () => {
    const defined = new Set(names(light, ":root"));
    for (const { name } of KIT_THEMES.filter((t) => t.name !== "foundry")) {
      for (const token of names(light, selectorOf(name))) {
        expect(defined.has(token), `${name} sets ${token}`).toBe(true);
      }
    }
  });

  it("keeps raw colours out of the tokens except shadows, and no shadow uses a light-only colour", () => {
    const tokenText = code.slice(0, code.indexOf("*,", darkEnd));
    const raw = [
      ...tokenText.matchAll(/(--[\w-]+)\s*:\s*([^;]*(?:rgb|hsl|#[0-9a-f]{3,8})[^;]*);/gi),
    ];
    for (const [, token, value] of raw) {
      if (colorSet.has(token)) continue; // hex colours: checked by starterBase.test.ts
      expect(token, `${token}: ${value}`).toMatch(/shadow/);
      for (const [, channels] of value.matchAll(/rgb\(([^)]*)\)/g)) {
        const [r, g, b] = channels.split("/")[0].trim().split(/\s+/).map(Number);
        expect(Math.max(r, g, b), `${token} ${value}`).toBeLessThan(90); // dark tints only
      }
      expect(value).not.toMatch(/#[0-9a-f]{3,8}/i);
    }
  });

  // (was a check on the old "bold" theme; "sweet" is now the theme with solid shadows)
  it("gives the sweet theme solid shadows from tokens that follow the dark colours", () => {
    expect(names(light, '[data-theme="sweet"]')).toContain("--btn-shadow");
    expect(code).toMatch(/\[data-theme="sweet"\] \{[^}]*--btn-shadow: 0 4px 0 var\(--accent-ink\)/);
    expect(code).toMatch(/\[data-theme="sweet"\] \{[^}]*--shadow: 0 6px 0 var\(--line\)/);
  });

  it("keeps the night theme dark in light mode too, native controls included", () => {
    const nightLight = /\[data-theme="night"\] \{([^}]*)\}/.exec(light)![1];
    const nightDark = /\[data-theme="night"\] \{([^}]*)\}/.exec(dark)![1];
    expect(nightLight).toMatch(/color-scheme:\s*dark;/);
    for (const token of COLOR_TOKENS) {
      const value = new RegExp(`${token}:\\s*(#[0-9a-f]{6});`).exec(nightLight)![1];
      expect(nightDark, token).toContain(`${token}: ${value};`);
    }
    expect(nightLight).toMatch(/--page:\s*#000000;/);
  });
});

describe("themedApp, harder input", () => {
  const base = (html: string) => ({
    "index.html": html,
    "style.css": ".mine{}",
  });
  const page = (open: string) =>
    `<!doctype html>\n${open}<head><link rel="stylesheet" href="base.css" /><link rel="stylesheet" href="style.css" /></head><body></body></html>`;

  it("themes an upper-case <HTML> tag and keeps its other attributes", () => {
    const out = themedApp(base(page('<HTML lang="en" class="x">')), "receipt");
    expect(out).toMatch(/<html data-theme="receipt" lang="en" class="x">/i);
  });

  it("refuses a data-theme written with single quotes or after other attributes", () => {
    expect(() => themedApp(base(page("<html lang='en' data-theme='night'>")), "sweet")).toThrow(
      /data-theme/,
    );
    expect(() => themedApp(base(page('<html lang="en" DATA-THEME="night">')), "sweet")).toThrow(
      /data-theme/,
    );
  });

  it("does not take a data-theme-like attribute for a theme, or a tag that only starts with html", () => {
    expect(() =>
      themedApp(base(page('<html data-theme-note="x" lang="en">')), "sweet"),
    ).not.toThrow();
  });

  it("ignores a base.css the fixture brings, and always writes in the real design base", () => {
    const out = themedApp(
      { ...base(page('<html lang="en">')), "base.css": "body{display:none}" },
      "foundry",
    );
    expect(out).not.toContain("display:none");
    expect(out).toContain("--accent-soft");
  });

  // qa found that such a page came out unstyled with no warning. Decided: refuse it, since a fixture must link
  // base.css the way the kit's own page does (adding the link silently would hide a fixture that differs).
  it("refuses a page that forgets to link base.css, instead of showing it unstyled", () => {
    expect(() =>
      themedApp(
        base('<!doctype html>\n<html lang="en"><head></head><body></body></html>'),
        "sweet",
      ),
    ).toThrow(/does not link base\.css/);
    // with the link, the design base and the theme are written in
    const out = themedApp(
      base(
        '<!doctype html>\n<html lang="en"><head><link rel="stylesheet" href="./base.css"></head><body></body></html>',
      ),
      "sweet",
    );
    expect(out).toContain('[data-theme="sweet"] {');
  });
});

describe("sheetHtml escaping", () => {
  it("round-trips any app html through srcdoc, including </iframe>, quotes and entities", () => {
    const tricky = [
      '<p title="a">&quot; &amp;quot; &lt;b&gt;</p></iframe><script>alert("x")</script>',
      "<p>it's 'quoted' & \"double\"</p>",
      "",
    ];
    const sheet = sheetHtml(
      "t",
      tricky.map((html, i) => ({ name: `app ${i}`, html })),
    );
    const dom = new JSDOM(sheet);
    const frames = [...dom.window.document.querySelectorAll("iframe")];
    expect(frames).toHaveLength(3);
    expect(frames.map((f) => f.getAttribute("srcdoc"))).toEqual(tricky);
    // nothing leaked out of the frames into the sheet itself
    expect(dom.window.document.querySelectorAll("script")).toHaveLength(0);
  });

  it("escapes & before the quote, so a literal &quot; stays literal", () => {
    const sheet = sheetHtml("t", [{ name: "n", html: "&quot;" }]);
    expect(sheet).toContain('srcdoc="&amp;quot;"');
  });

  it("keeps a name with quotes and tags in the title attribute and the caption", () => {
    const name = 'A "b" <i>c</i> & d';
    const dom = new JSDOM(sheetHtml("h", [{ name, html: "x" }]));
    expect(dom.window.document.querySelector("iframe")!.getAttribute("title")).toBe(name);
    expect(dom.window.document.querySelector("figcaption")!.textContent).toBe(name);
  });

  it("makes a valid empty sheet when there are no apps", () => {
    const dom = new JSDOM(sheetHtml("h", []));
    expect(dom.window.document.querySelectorAll("iframe")).toHaveLength(0);
    expect(dom.window.document.querySelector("h1")!.textContent).toBe("h");
  });
});

describe("the fixtures' scripts run", () => {
  const ROOT = join(process.cwd(), "tests", "fixtures", "kit");
  const files = (name: string) =>
    Object.fromEntries(
      ["index.html", "style.css", "ui.js"].map((f) => [
        f,
        readFileSync(join(ROOT, name, f), "utf8"),
      ]),
    );

  function open(name: string, theme: (typeof KIT_THEMES)[number]["name"]) {
    const errors: string[] = [];
    const virtualConsole = new VirtualConsole();
    virtualConsole.on("jsdomError", (e: Error) => errors.push(String(e.message)));
    virtualConsole.on("error", (e: unknown) => errors.push(String(e)));
    const dom = new JSDOM(themedApp(files(name), theme), {
      runScripts: "dangerously",
      url: "https://foundry.test/",
      virtualConsole,
    });
    return { dom, doc: dom.window.document, errors };
  }
  const text = (doc: Document, id: string) => doc.getElementById(id)!.textContent;

  it.each(["foundry", "night", "sweet", "receipt"] as const)(
    "load without an error in the %s theme, and carry the theme on <html>",
    (theme) => {
      for (const name of ["tip", "habits", "cards"]) {
        const { doc, errors } = open(name, theme);
        expect(errors, `${name} ${theme}`).toEqual([]);
        expect(doc.documentElement.getAttribute("data-theme")).toBe(
          theme === "foundry" ? null : theme,
        );
        expect(doc.querySelectorAll("style")).toHaveLength(2);
      }
    },
  );

  it("tip: starts at $19.12 each, and recomputes for another tip, more people and a reset", () => {
    const { doc } = open("tip", "foundry");
    expect(text(doc, "each")).toBe("$19.12"); // 48.60 + 18% = 57.348, over 3
    expect(text(doc, "tip")).toBe("$8.75");
    expect(text(doc, "total")).toBe("$57.35");
    (doc.querySelector('[data-tip="20"]') as HTMLElement).click();
    expect(text(doc, "tip")).toBe("$9.72");
    expect(doc.querySelector('[data-tip="20"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(doc.querySelector('[data-tip="18"]')!.getAttribute("aria-pressed")).toBe("false");
    (doc.getElementById("fewer") as HTMLElement).click();
    (doc.getElementById("fewer") as HTMLElement).click();
    (doc.getElementById("fewer") as HTMLElement).click(); // never below one person
    expect((doc.getElementById("people") as HTMLInputElement).value).toBe("1");
    expect(text(doc, "each")).toBe("$58.32");
    (doc.getElementById("reset") as HTMLElement).click();
    expect(text(doc, "each")).toBe("$0.00");
    expect(text(doc, "message")).toBe("");
  });

  // The fixture's progress bar became a ring gauge (Dec 6, 2026): the same checks, read from the ring.
  it("habits: starts at 3 of 5, and checking, adding and removing keep the count and ring in step", () => {
    const { doc } = open("habits", "foundry");
    const ring = doc.getElementById("ring") as HTMLElement;
    const filled = () => ring.style.getPropertyValue("--value");
    expect(text(doc, "count")).toBe("3 of 5");
    expect(filled()).toBe("60");
    expect(ring.getAttribute("aria-label")).toBe("3 of 5 habits done today");
    expect(doc.querySelectorAll("#habits li")).toHaveLength(5);
    // each habit carries a status pill for its streak
    expect(
      [...doc.querySelectorAll("#habits .pill")].map((p) => `${p.className}: ${p.textContent}`),
    ).toEqual([
      "pill good dot: 12 days",
      "pill: 5 days",
      "pill: 3 days",
      "pill quiet: New",
      "pill: 1 day",
    ]);
    (doc.getElementById("habit-3") as HTMLInputElement).click();
    expect(text(doc, "count")).toBe("4 of 5");
    expect(filled()).toBe("80");
    (doc.getElementById("add") as HTMLElement).click(); // empty name
    expect(text(doc, "message")).toBe("Type a habit first.");
    expect(doc.getElementById("message")!.className).toBe("message bad");
    (doc.getElementById("new-habit") as HTMLInputElement).value = "  Journal ";
    (doc.getElementById("add") as HTMLElement).click();
    expect(text(doc, "count")).toBe("4 of 6");
    expect(filled()).toBe("67");
    expect(doc.querySelector("#habits li:last-child label")!.textContent).toBe("Journal");
    (doc.querySelector('#habits [aria-label="Remove Journal"]') as HTMLElement).click();
    expect(text(doc, "count")).toBe("4 of 5");
  });

  it("cards: starts on the first question, flips, and moves on", () => {
    const { doc } = open("cards", "foundry");
    // The fixture became a real flip card (Dec 6, 2026): the question and the answer are two faces, and
    // flipping turns the card instead of swapping one text.
    const card = doc.getElementById("flip-card")!;
    const back = doc.getElementById("back")!;
    expect(text(doc, "prompt")).toBe("What does the mitochondrion do?");
    expect(card.classList.contains("flipped")).toBe(false);
    expect(back.getAttribute("aria-hidden")).toBe("true");
    (doc.getElementById("flip") as HTMLElement).click();
    expect(card.classList.contains("flipped")).toBe(true);
    expect(back.getAttribute("aria-hidden")).toBe("false");
    expect(text(doc, "answer")).toContain("energy");
    expect(text(doc, "flip")).toBe("Show question");
    (doc.getElementById("got") as HTMLElement).click();
    expect(card.classList.contains("flipped")).toBe(false);
    expect(text(doc, "prompt")).toBe("Capital of Australia");
    expect(text(doc, "answer")).toBe("Canberra");
    expect(text(doc, "known")).toBe("1 known");
    expect(text(doc, "position")).toBe("Card 2 of 3");
    for (let i = 0; i < 2; i++) (doc.getElementById("again") as HTMLElement).click();
    expect(text(doc, "prompt")).toBe("What does the mitochondrion do?"); // wraps round
  });

  it("cards: the tabs show one panel at a time", () => {
    const { doc } = open("cards", "foundry");
    const study = doc.getElementById("panel-study")!;
    const add = doc.getElementById("panel-add")!;
    expect([study.hidden, add.hidden]).toEqual([false, true]);
    (doc.getElementById("tab-add") as HTMLElement).click();
    expect([study.hidden, add.hidden]).toEqual([true, false]);
    expect(doc.getElementById("tab-add")!.getAttribute("aria-selected")).toBe("true");
    expect(doc.getElementById("tab-study")!.getAttribute("aria-selected")).toBe("false");
    (doc.getElementById("tab-study") as HTMLElement).click();
    expect([study.hidden, add.hidden]).toEqual([false, true]);
  });

  it("tip: the segmented control rounds each share up, and back", () => {
    const { doc } = open("tip", "foundry");
    (doc.getElementById("round") as HTMLElement).click();
    expect(text(doc, "each")).toBe("$20.00");
    expect(doc.getElementById("round")!.getAttribute("aria-pressed")).toBe("true");
    expect(doc.getElementById("exact")!.getAttribute("aria-pressed")).toBe("false");
    (doc.getElementById("exact") as HTMLElement).click();
    expect(text(doc, "each")).toBe("$19.12");
  });
});
