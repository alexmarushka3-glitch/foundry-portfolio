// The starter kit every run begins from: a tiny one-page web app the agents fill in. It runs in a browser with no
// server and no internet, and the finished files are bundled into one .html file (lib/bundle.ts) that the visitor
// can use on the page or save. Browser and server safe.
//
// The look is the design base (lib/starterBase.ts), in the kit as base.css. No agent may write it or kit.js: the
// engineers' write lists below leave both out. An agent's read_file returns only the first 6,000 characters of a
// file (lib/pipeline/tools.ts), far less than the stylesheet, so the README carries a cheat sheet of its parts.

import { BASE_CSS } from "./starterBase";

/** The page layouts the Project Manager picks from. The README says what each is made of. */
export const KIT_RECIPES = [
  {
    name: "calculator",
    parts:
      "hero with a .stat (the answer); a .card with the inputs (.chips for presets, a .stepper for a count, a .segmented for a choice of two or three); a .card of .line rows ending in a .line.total; a .row of buttons.",
  },
  {
    name: "tracker",
    parts:
      "hero with a .ring (how much is done) and, for a week, .week dots; a .card with a .list of .item rows (tick box, label, a .pill, an .icon button to remove); a .card with the add form (a label, then under it a .row of input and button); an .empty box when there is nothing yet.",
  },
  {
    name: "timer",
    parts:
      "hero with a .display (the time); a .row with the main button and a .quiet one; a .segmented or .chips for the lengths; a .card of .line rows or a .list for what was done.",
  },
  {
    name: "quiz",
    parts:
      "hero with a .display or .stat (the score) and a .row of .pill marks; a .card with the question as an h2, .choice buttons and a .message; a .card of .line rows for the totals; a .row with the next button.",
  },
  {
    name: "list",
    parts:
      "hero with a .stat (how many, or the total) only if a number matters; a .card with the add form (a label, then under it a .row of input and button); a .card with a .list of .item rows; an .empty box; .tabs or a .segmented to filter.",
  },
] as const;

export const STARTER_FILES: Record<string, string> = {
  "README.md": `# Starter kit

One small web app that runs in a browser with no server and no internet. When it is done, its files are put
together into one .html file that people open in their browser.

- index.html: the page. Keep the two stylesheet links and the three script tags, in that order.
- base.css: the look. Read-only, and far longer than one read shows: do not read it, use the parts listed below.
- style.css: only what this app needs on top of base.css, often nothing. Colours and sizes come from the tokens.
- app.js: the logic and the data. No page (DOM) code. Plain functions. Save data with loadData and saveData.
  Keep the export line at the bottom, listing every function ui.js or the tests use.
- kit.js: read-only. countTo(element, number, format) counts a shown number up to its new value, for example
  countTo(total, 57.35, (n) => "$" + n.toFixed(2)). Use it for the hero's number, on an element that stays on
  the page (do not re-create it on each update).
- ui.js: connects the page to app.js: reads inputs, calls app.js functions, shows the results.
- tests/app.test.js: unit tests for app.js, run with node --test.

Rules: no external scripts, fonts, images or network requests. No eval. Every input needs a visible label.
The page must have one h1. It must work offline, saved as a single file, on a phone 390px wide.

## The look (base.css)

One dark look for every app. Write plain html with these classes; never write a colour.

Page: <main id="app">, one <h1>, then <p class="hint"> saying what to do first.
Hero: <div class="hero"> right under the hint, not in a card: the one thing the app is about, big. It holds one of:
- <div class="stat accent"><span>Each person pays</span><strong id="each">$19.12</strong></div>
- <p class="display" id="time">24:59</p> for a timer or a score (about six characters)
- <div class="ring" id="ring" role="img" aria-label="3 of 5 done" style="--ring-value: 60"><strong>3 of 5</strong><span>done today</span></div>
  A gauge. --ring-value is a whole number from 0 to 100; change it with ring.style.setProperty("--ring-value", n).
  class="ring half" is a half arc. Keep the number to about seven characters.
Groups: <div class="card"> for each group of things, with an <h2> if it needs a name. Outside the hero,
everything sits in a card except the last row of buttons.
Rows: <div class="row"> puts things side by side (class="grow" on the one that takes the room); <div class="grid">
makes equal columns; <div class="stack"> one under the other.

Buttons: a plain <button> is the one main action on the screen. The others are class="quiet"; "danger" deletes;
"small" is smaller; "wide" fills the line; "icon" is a single sign such as × (give it an aria-label).
Fields: <label for> then <input>, <select> or <textarea>. <p class="error"> under a field that is wrong.
<input type="checkbox" class="switch" role="switch"> is an on/off switch.
<div class="stepper"> minus button, text box, plus button </div> is a number with plus and minus.
Choices: <div class="chips" role="group"> of <button class="chip" aria-pressed="false"> for presets;
<div class="segmented" role="group"> of buttons with aria-pressed for one choice out of two or three;
<div class="tabs" role="tablist"> of <button role="tab" aria-selected="true"> with one panel each (hide the rest
with the hidden attribute).
Lists: <ul class="list"> of <li class="item">. In an item: a tick box, its label (class="grow"), a pill, an icon button.
Amounts: <div class="line"><span>Rent</span><span>$900</span></div>, and class="line total" for the sum.
Status: <span class="pill good">Done</span>, with good, bad, info, new or quiet; add "face" for a little face.
<p class="message" role="status"> for a short line after an action (add good or bad).
<div class="empty"> for "nothing here yet". class="muted" for quieter words.
Quiz answers: <button class="choice">; add good or bad once answered, and disable them all.
A week: <ol class="week"> of seven <li><span>M</span><small>05</small></li>, with class "done" or "today".
A card that turns over: <div class="flip"><div class="flip-faces"> front card, back card </div></div>; add
"flipped" to .flip.
Words for screen readers only: class="sr-only".

Tokens for style.css, if it needs any: var(--accent), var(--text), var(--muted), var(--surface), var(--line),
var(--good), var(--bad), spacing var(--s1) to var(--s6), var(--radius).

## Recipes

The blueprint names one. Build that layout, top to bottom:

${KIT_RECIPES.map((r) => `- ${r.name}: ${r.parts}`).join("\n")}
`,

  "index.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>My app</title>
    <link rel="stylesheet" href="base.css" />
    <link rel="stylesheet" href="style.css" />
  </head>
  <body>
    <main id="app">
      <h1>My app</h1>
      <p class="hint">What to do first.</p>
    </main>
    <script src="app.js"></script>
    <script src="kit.js"></script>
    <script src="ui.js"></script>
  </body>
</html>
`,

  "base.css": BASE_CSS,

  "style.css": `/* This app's own rules, if it needs any. The look comes from base.css: use its classes (README.md), and
   var(--accent), var(--s3) and the other tokens instead of colours and sizes. */
`,

  "kit.js": `// Starter kit helper. Read-only: use it from ui.js, do not copy or change it.
(function () {
  var still = function () {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  };
  var shown = new WeakMap();

  // countTo(element, number, format): show a number counting up (or down) to its new value in half a second.
  // format(n) makes the text, for example (n) => "$" + n.toFixed(2). Without it the number is rounded.
  globalThis.countTo = function (el, to, format) {
    var text = typeof format === "function" ? format : function (n) { return String(Math.round(n)); };
    var target = typeof to === "string" ? parseFloat(to) : to;
    if (!Number.isFinite(target)) target = 0;
    // format gets numbers as fine as the target and no finer: whole numbers on the way to a whole number
    var grain = Math.pow(10, Math.min(6, (String(target).split(".")[1] || "").length));
    var state = shown.get(el) || { value: 0, frame: 0 };
    shown.set(el, state);
    if (state.frame) cancelAnimationFrame(state.frame);
    state.frame = 0;
    var from = state.value;
    var finish = function () {
      state.value = target;
      state.frame = 0;
      el.textContent = text(target);
      el.removeAttribute("aria-busy");
    };
    if (from === target || still() || typeof requestAnimationFrame !== "function") return finish();
    var start = 0;
    el.setAttribute("aria-busy", "true"); // screen readers wait for the final number
    var step = function (now) {
      if (!start) start = now;
      var t = Math.min(1, (now - start) / 500);
      state.value = Math.round((from + (target - from) * (1 - Math.pow(1 - t, 3))) * grain) / grain;
      if (t >= 1) return finish();
      el.textContent = text(state.value);
      state.frame = requestAnimationFrame(step);
    };
    state.frame = requestAnimationFrame(step);
  };

  // The page's parts come in one after another, once, when it opens.
  var enter = function () {
    var main = document.querySelector("main");
    if (!main || still() || typeof main.animate !== "function") return;
    main.style.animation = "none";
    Array.prototype.slice.call(main.children, 0, 10).forEach(function (part, i) {
      part.animate(
        [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }],
        { duration: 420, delay: i * 55, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)", fill: "backwards" }
      );
    });
  };
  if (typeof document === "undefined") return;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", enter);
  else enter();
})();
`,

  "app.js": `// The app's logic and data. No page code here: ui.js uses these functions and tests/app.test.js tests them.

const STORAGE_KEY = "foundry-app";

/** Read saved data, or return the fallback when nothing is saved (or storage is unavailable). */
function loadData(fallback) {
  try {
    const raw = globalThis.localStorage && globalThis.localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

/** Save data so it is still there next time the app is opened. */
function saveData(data) {
  try {
    if (globalThis.localStorage) globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // storage full or blocked: the app keeps working, it just won't remember
  }
}

// Keep this line last. List every function ui.js or the tests use.
if (typeof module !== "undefined") module.exports = { loadData, saveData };
`,

  "ui.js": `// Connects the page (index.html) to the logic in app.js.
`,

  "tests/app.test.js": `const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("../app.js");

test("loadData returns the fallback when nothing is saved", () => {
  assert.deepEqual(app.loadData([]), []);
});
`,

  "package.json": `{
  "name": "foundry-app",
  "private": true,
  "scripts": {
    "test": "node --test tests/*.test.js"
  }
}
`,
};

/** Where each engineer may write. Everything else (README, base.css, kit.js, package.json) is fixed. */
export const LOGIC_FILES = /^(app\.js|tests\/[\w.-]+\.test\.js)$/;
export const INTERFACE_FILES = /^(index\.html|style\.css|ui\.js)$/;
