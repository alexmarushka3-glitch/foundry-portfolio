import { readFileSync } from "node:fs";
import { join } from "node:path";
import { JSDOM, VirtualConsole } from "jsdom";
import { describe, expect, it } from "vitest";
import { sheetHtml, themedApp } from "@/lib/kitSheet";
import { BASE_CSS, COLOR_TOKENS, KIT_THEMES } from "@/lib/starterBase";

// Extra checks on the kit sheet: escaping, harder input, and the fixtures' scripts actually running.
// (The checks on the stylesheet's cascade that were here are in tests/starterBase.test.ts since Dec 6, 2026,
// when the design base went down to one look.)

describe("themedApp, harder input", () => {
  const base = (html: string) => ({
    "index.html": html,
    "style.css": ".mine{}",
  });
  const page = (open: string) =>
    `<!doctype html>\n${open}<head><link rel="stylesheet" href="base.css" /><link rel="stylesheet" href="style.css" /></head><body></body></html>`;

  it("themes an upper-case <HTML> tag and keeps its other attributes", () => {
    const out = themedApp(base(page('<HTML lang="en" class="x">')), "foundry");
    expect(out).toMatch(/<html data-theme="foundry" lang="en" class="x">/i);
  });

  it("refuses a data-theme written with single quotes or after other attributes", () => {
    expect(() => themedApp(base(page("<html lang='en' data-theme='night'>")), "foundry")).toThrow(
      /data-theme/,
    );
    expect(() => themedApp(base(page('<html lang="en" DATA-THEME="night">')), "foundry")).toThrow(
      /data-theme/,
    );
  });

  it("does not take a data-theme-like attribute for a theme, or a tag that only starts with html", () => {
    const out = themedApp(base(page('<html data-theme-note="x" lang="en">')), "foundry");
    expect(out).toMatch(/<html data-theme="foundry" data-theme-note="x" lang="en">/);
    // a tag that only starts with "html" is not the html tag
    expect(() => themedApp(base(page("<html-box>")), "foundry")).toThrow(/no <html> tag/);
  });

  it("gives the same file whether the fixture was saved with Windows or Unix line ends", () => {
    // git on Windows may rewrite the fixture files with CRLF; the sample mark must still get its own line
    const unix = base(page('<html lang="en">'));
    const windows = Object.fromEntries(
      Object.entries(unix).map(([name, text]) => [name, text.replace(/\n/g, "\r\n")]),
    );
    expect(unix["index.html"]).toContain("\n");
    expect(themedApp(windows, "night")).toBe(themedApp(unix, "night"));
    expect(themedApp(windows, "night")).not.toContain("\r");
  });

  it("ignores a base.css the fixture brings, and always writes in the real design base", () => {
    const out = themedApp(
      { ...base(page('<html lang="en">')), "base.css": "body{display:none}" },
      "night",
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
        "foundry",
      ),
    ).toThrow(/does not link base\.css/);
    // with the link, the design base and the theme are written in
    const out = themedApp(
      base(
        '<!doctype html>\n<html lang="en"><head><link rel="stylesheet" href="./base.css"></head><body></body></html>',
      ),
      "foundry",
    );
    expect(out).toContain('[data-theme="foundry"] {');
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

  it.each(["night", "foundry"] as const)(
    "load without an error in the %s theme, and carry the theme on <html>",
    (theme) => {
      for (const name of ["tip", "habits", "cards", "quiz"]) {
        const { doc, errors } = open(name, theme);
        expect(errors, `${name} ${theme}`).toEqual([]);
        expect(doc.documentElement.getAttribute("data-theme")).toBe(
          theme === "night" ? null : theme,
        );
        expect(doc.querySelectorAll("style")).toHaveLength(2);
      }
    },
  );

  it("tip: starts at $19.12 each, and recomputes for another tip, more people and a reset", () => {
    const { doc } = open("tip", "night");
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
    const { doc } = open("habits", "night");
    const ring = doc.getElementById("ring") as HTMLElement;
    const filled = () => ring.style.getPropertyValue("--ring-value");
    expect(text(doc, "count")).toBe("3 of 5");
    expect(filled()).toBe("60");
    expect(ring.getAttribute("aria-label")).toBe("3 of 5 habits done today");
    expect(doc.querySelectorAll("#habits li")).toHaveLength(5);
    // each habit carries a status pill for its streak
    expect(
      [...doc.querySelectorAll("#habits .pill")].map((p) => `${p.className}: ${p.textContent}`),
    ).toEqual([
      "pill face good: 12 days",
      "pill face: 5 days",
      "pill face: 3 days",
      "pill face quiet: New",
      "pill face bad: 1 day",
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
    const { doc } = open("cards", "night");
    // The fixture became a real flip card (Dec 6, 2026): the question and the answer are two faces, and
    // flipping turns the card instead of swapping one text.
    // The face that is turned away is hidden by the design base's own rule (visibility), so the fixture sets no
    // aria-hidden.
    const card = doc.getElementById("flip-card")!;
    const click = (id: string) => (doc.getElementById(id) as HTMLElement).click();
    expect(text(doc, "prompt")).toBe("What does the mitochondrion do?");
    expect(card.classList.contains("flipped")).toBe(false);
    expect(doc.getElementById("back")!.hasAttribute("aria-hidden")).toBe(false);
    click("flip");
    expect(card.classList.contains("flipped")).toBe(true);
    expect(text(doc, "answer")).toContain("energy");
    expect(text(doc, "flip")).toBe("Show question");
    click("got");
    expect(card.classList.contains("flipped")).toBe(false);
    expect(text(doc, "prompt")).toBe("Capital of Australia");
    // the old answer stays on the back while the card turns away: the next one is written only on the next flip
    expect(text(doc, "answer")).toContain("energy");
    click("flip");
    expect(text(doc, "answer")).toBe("Canberra");
    expect(text(doc, "known")).toBe("1 of 3");
    expect(text(doc, "position")).toBe("Card 2 of 3");
    for (let i = 0; i < 2; i++) click("again");
    expect(text(doc, "prompt")).toBe("What does the mitochondrion do?"); // wraps round
    // a card counts as known once, however many times round
    click("got");
    for (let i = 0; i < 3; i++) click("got");
    expect(text(doc, "known")).toBe("3 of 3");
    expect(text(doc, "position")).toBe("Card 2 of 3");
  });

  it("cards: the tabs show one panel at a time", () => {
    const { doc, dom } = open("cards", "night");
    const study = doc.getElementById("panel-study")!;
    const add = doc.getElementById("panel-add")!;
    expect([study.hidden, add.hidden]).toEqual([false, true]);
    (doc.getElementById("tab-add") as HTMLElement).click();
    expect([study.hidden, add.hidden]).toEqual([true, false]);
    expect(doc.getElementById("tab-add")!.getAttribute("aria-selected")).toBe("true");
    expect(doc.getElementById("tab-study")!.getAttribute("aria-selected")).toBe("false");
    (doc.getElementById("tab-study") as HTMLElement).click();
    expect([study.hidden, add.hidden]).toEqual([false, true]);
    // the arrow keys move between the tabs, and only the open tab is in the Tab order
    const key = (id: string, name: string) =>
      doc
        .getElementById(id)!
        .dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: name, bubbles: true }));
    key("tab-study", "ArrowRight");
    expect([study.hidden, add.hidden]).toEqual([true, false]);
    expect(doc.activeElement?.id).toBe("tab-add");
    expect([
      doc.getElementById("tab-study")!.tabIndex,
      doc.getElementById("tab-add")!.tabIndex,
    ]).toEqual([-1, 0]);
    key("tab-add", "ArrowRight"); // wraps round
    expect(doc.activeElement?.id).toBe("tab-study");
  });

  it("tip: the segmented control rounds each share up, and back", () => {
    const { doc } = open("tip", "night");
    (doc.getElementById("round") as HTMLElement).click();
    expect(text(doc, "each")).toBe("$20.00");
    expect(doc.getElementById("round")!.getAttribute("aria-pressed")).toBe("true");
    expect(doc.getElementById("exact")!.getAttribute("aria-pressed")).toBe("false");
    (doc.getElementById("exact") as HTMLElement).click();
    expect(text(doc, "each")).toBe("$19.12");
  });

  it("tip: reads a bill typed with a decimal comma, and sums the split up without claiming to copy it", () => {
    const { doc, dom } = open("tip", "night");
    const bill = doc.getElementById("bill") as HTMLInputElement;
    bill.value = "48,60";
    bill.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    expect(text(doc, "total")).toBe("$57.35"); // the same as 48.60
    (doc.getElementById("copy") as HTMLElement).click();
    expect(text(doc, "message")).toBe("3 people, $19.12 each.");
    expect(doc.body.textContent).not.toMatch(/copied/i);
  });

  it("habits: the keyboard stays where it was when the list is drawn again", () => {
    const { doc } = open("habits", "night");
    const box = doc.getElementById("habit-3") as HTMLInputElement;
    box.focus();
    box.click();
    expect(doc.activeElement?.id).toBe("habit-3");
    expect(doc.activeElement).not.toBe(box); // a new box, drawn in the same place
    // removing a habit moves on to the next one's button, and from the last one to the last that is left
    (doc.querySelector('#habits [aria-label="Remove Stretch"]') as HTMLElement).click();
    expect(doc.activeElement?.getAttribute("aria-label")).toBe("Remove No phone after 10pm");
    (doc.activeElement as HTMLElement).click();
    expect(doc.activeElement?.getAttribute("aria-label")).toBe("Remove Read 10 pages");
  });

  it("cards: the gauge follows what is known, and shuffle and add both do something", () => {
    const { doc } = open("cards", "night");
    const click = (id: string) => (doc.getElementById(id) as HTMLElement).click();
    const gauge = doc.getElementById("gauge")!;
    expect(gauge.style.getPropertyValue("--ring-value")).toBe("0");
    click("got");
    expect(gauge.style.getPropertyValue("--ring-value")).toBe("33");
    expect(gauge.getAttribute("aria-label")).toBe("1 of 3 cards known");
    click("shuffle"); // the first card goes to the end; what is known stays known
    expect(text(doc, "prompt")).toBe("Capital of Australia");
    expect(text(doc, "position")).toBe("Card 1 of 3");
    expect(text(doc, "known")).toBe("1 of 3");
    // adding with no front shows the error and adds nothing
    click("add");
    expect(doc.getElementById("front")!.getAttribute("aria-invalid")).toBe("true");
    expect(doc.getElementById("front-error")!.hidden).toBe(false);
    expect(text(doc, "position")).toBe("Card 1 of 3");
    (doc.getElementById("front") as HTMLInputElement).value = " 9 x 9 ";
    (doc.getElementById("back-text") as HTMLTextAreaElement).value = "81";
    click("add");
    expect(doc.getElementById("front")!.getAttribute("aria-invalid")).toBe("false");
    expect(doc.getElementById("front-error")!.hidden).toBe(true);
    expect(text(doc, "message")).toBe("Added. 4 cards in the deck.");
    expect(text(doc, "position")).toBe("Card 1 of 4");
    expect(text(doc, "known")).toBe("1 of 4");
    expect(gauge.style.getPropertyValue("--ring-value")).toBe("25");
  });

  it("tip: reads thousands commas as thousands, and says how many people the sums really used", () => {
    const { doc, dom } = open("tip", "night");
    const type = (id: string, value: string) => {
      (doc.getElementById(id) as HTMLInputElement).value = value;
      doc.getElementById(id)!.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    };
    type("bill", "1,250.00");
    expect(text(doc, "total")).toBe("$1475.00");
    type("bill", "1,250");
    expect(text(doc, "total")).toBe("$1475.00");
    type("bill", "12,5"); // one digit after the comma: a decimal
    expect(text(doc, "total")).toBe("$14.75");
    type("bill", "48.60");
    type("people", "abc");
    (doc.getElementById("copy") as HTMLElement).click();
    expect(text(doc, "message")).toBe("1 person, $57.35 each.");
    expect((doc.getElementById("people") as HTMLInputElement).value).toBe("1");
  });

  it("cards: adding a card never changes the card being studied, and Start over keeps the keyboard", () => {
    const { doc } = open("cards", "night");
    const click = (id: string) => (doc.getElementById(id) as HTMLElement).click();
    const clear = doc.getElementById("clear") as HTMLButtonElement;
    expect(clear.disabled).toBe(true);
    for (let i = 0; i < 4; i++) click("again"); // once round the deck and one more: card 2
    expect(text(doc, "prompt")).toBe("Capital of Australia");
    click("flip");
    expect(text(doc, "answer")).toBe("Canberra");
    (doc.getElementById("front") as HTMLInputElement).value = "9 x 9";
    click("add");
    expect(text(doc, "prompt")).toBe("Capital of Australia"); // still card 2, now of 4
    expect(text(doc, "position")).toBe("Card 2 of 4");
    expect(text(doc, "answer")).toBe("Canberra");
    // Start over can be pressed after anything it can undo, a shuffle included, and hands focus on
    expect(clear.disabled).toBe(false);
    clear.focus();
    click("clear");
    expect(clear.disabled).toBe(true);
    expect(doc.activeElement?.id).toBe("flip");
    click("shuffle");
    expect(clear.disabled).toBe(false);
  });

  it("quiz: a right answer is a point, a wrong one shows which was right, and trying again takes it back", () => {
    const { doc } = open("quiz", "night");
    const choices = [...doc.querySelectorAll("#answers .choice")] as HTMLButtonElement[];
    const [jupiter, saturn, neptune] = choices;
    expect(text(doc, "score")).toBe("1");
    expect(text(doc, "answered")).toBe("2 of 5");
    jupiter.click(); // wrong
    expect(jupiter.className).toBe("choice bad");
    expect(saturn.className).toBe("choice good");
    expect(neptune.className).toBe("choice");
    expect(choices.every((c) => c.disabled)).toBe(true);
    expect(text(doc, "score")).toBe("1");
    expect(text(doc, "wrong")).toBe("2");
    expect(text(doc, "answered")).toBe("3 of 5");
    expect(doc.getElementById("message")!.className).toBe("message bad");
    (doc.getElementById("again") as HTMLElement).click();
    expect(choices.every((c) => !c.disabled && c.className === "choice")).toBe(true);
    expect(text(doc, "wrong")).toBe("1");
    expect(text(doc, "answered")).toBe("2 of 5");
    expect(doc.activeElement).toBe(jupiter);
    saturn.click(); // right
    expect(text(doc, "score")).toBe("2");
    expect(doc.getElementById("score-word")!.textContent).toBe("points");
    expect(text(doc, "right")).toBe("2");
    expect(doc.getElementById("message")!.className).toBe("message good");
    (doc.getElementById("again") as HTMLElement).click();
    expect(text(doc, "score")).toBe("1");
    // trying again with nothing answered changes nothing
    (doc.getElementById("again") as HTMLElement).click();
    expect(text(doc, "score")).toBe("1");
    expect(text(doc, "answered")).toBe("2 of 5");
  });

  it("tip: the bill line follows the bill, and the lines add up to the total", () => {
    const { doc, dom } = open("tip", "night");
    expect(text(doc, "bill-line")).toBe("$48.60");
    const bill = doc.getElementById("bill") as HTMLInputElement;
    bill.value = "100";
    bill.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    expect([text(doc, "bill-line"), text(doc, "tip"), text(doc, "total")]).toEqual([
      "$100.00",
      "$18.00",
      "$118.00",
    ]);
  });

  it("tip: the slider and the chips are one setting", () => {
    const { doc, dom } = open("tip", "night");
    const slider = doc.getElementById("custom") as HTMLInputElement;
    const pressed = () =>
      [...doc.querySelectorAll(".chip")]
        .filter((c) => c.getAttribute("aria-pressed") === "true")
        .map((c) => c.textContent);
    expect(slider.value).toBe("18");
    slider.value = "22";
    slider.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    expect(text(doc, "custom-value")).toBe("22%");
    expect(text(doc, "tip")).toBe("$10.69"); // 22% of 48.60
    expect(pressed()).toEqual([]); // no chip says 22%
    (doc.querySelector('[data-tip="25"]') as HTMLElement).click();
    expect(slider.value).toBe("25");
    expect(text(doc, "custom-value")).toBe("25%");
    expect(pressed()).toEqual(["25%"]);
  });
});
