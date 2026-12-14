// The design base that the apps the agents build will get (nothing uses it yet: the kit in lib/starter.ts
// still has its own ten-line stylesheet, and this joins it in a later change). One stylesheet with colour, type
// and spacing tokens and a set of ready-made components. It is written by hand, by Alex and Claude, not by the
// agents, and no code in it comes from a component library: the look and several components (segmented control,
// switch, gauge, week dots, status pills, flip card, number stepper, tabs) follow references Alex chose on
// 21st.dev and recent.design: looked at, then rebuilt by hand in plain CSS.
// One look: "night" (Alex's choice, Dec 6, 2026: every app gets it; the "sweet" and "receipt" looks that an
// earlier version had were removed). The Foundry site's own look is kept as a spare, data-theme="foundry",
// which no agent is told about.
// Fonts are the visitor's own system fonts: the preview's security policy blocks every web font. Checked by
// tests/starterBase.test.ts (every colour, with readable contrast). Browser and server safe.
// Size: about 30 KB (a test holds it under 32,000 bytes). The kit's 16,000-byte limit is for files the agents write (lib/pipeline/workspace.ts), and
// this file is not one of them; the whole bundled app must stay under the share limit (lib/share.ts, 128 KB).

/** The look every app gets: what a page has with no data-theme attribute. */
export const DEFAULT_THEME = "night";

/** The looks in the stylesheet. Only the first is used; "foundry" is a spare, set with <html data-theme="foundry">. */
export const KIT_THEMES = [
  {
    name: "night",
    suits:
      "every app: a watch face at dusk, near black with a deep blue sky, sky-blue marks and a glowing gauge",
  },
  {
    name: "foundry",
    suits:
      "a spare, not offered to the agents: the Foundry site's own look, cool grey with an amber button",
  },
] as const;

/** Every look sets all of these (the spare in light and in dark). */
export const COLOR_TOKENS = [
  "--page",
  "--surface",
  "--sunken",
  "--text",
  "--muted",
  "--line",
  "--edge",
  "--accent",
  "--btn-bg",
  "--on-accent",
  "--accent-ink",
  "--accent-soft",
  "--good",
  "--bad",
  "--info",
  "--new",
  "--focus",
] as const;

export const BASE_CSS = `/* Foundry starter kit: the design base. Do not edit; put the app's own rules in style.css.
   One look, "night": a watch face at dusk. Near black with a deep blue sky at the top of the page, sky-blue
   marks, white controls, a glow on the gauge. It is dark whatever the device says.
   Use the tokens (var(--accent), var(--s3), ...) instead of raw colours and sizes. */
@property --ring-value {
  syntax: "<number>";
  inherits: true;
  initial-value: 0;
}
:root {
  --page: #05070c;
  --surface: #111a2b;
  --sunken: #1c2940;
  --text: #ffffff;
  --muted: #a6b3c8;
  --line: #24324d;
  --edge: #8291ad;
  --accent: #6cc4ff;
  --btn-bg: #f4f7fb;
  --on-accent: #0a1222;
  --accent-ink: #8fd3ff;
  --accent-soft: #14304f;
  --good: #5fd6a0;
  --bad: #ff948b;
  --info: #8ab8ff;
  --new: #c0a8ff;
  --focus: #ffd27a;
  --page-art: linear-gradient(180deg, #1d3a6e 0, #2b3f73 190px, #433f58 300px, #101827 360px, #05070c 640px);
  --card: color-mix(in srgb, var(--surface) 64%, transparent);
  --font: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --font-num: var(--font);
  --display-weight: 600;
  --display-tracking: -0.02em;
  --radius: 14px;
  --radius-lg: 26px;
  --radius-btn: 999px;
  --border: 1px;
  --rule: 1px solid var(--line);
  --shadow: none;
  --shadow-sm: 0 1px 3px rgb(0 0 0 / 0.3);
  --ring-w: 12px;
  --ring-glow: 0 0 10px color-mix(in srgb, var(--accent) 55%, transparent);
  --eyes:
    radial-gradient(circle, currentColor 0.08em, transparent 0.09em) 22% 32% / 0.22em 0.22em no-repeat,
    radial-gradient(circle, currentColor 0.08em, transparent 0.09em) 78% 32% / 0.22em 0.22em no-repeat;
  --pad: 20px;
  --press: scale(0.97);
  --s1: 4px;
  --s2: 8px;
  --s3: 12px;
  --s4: 16px;
  --s5: 24px;
  --s6: 36px;
  --ease: cubic-bezier(0.2, 0.8, 0.2, 1);
  --spring: cubic-bezier(0.34, 1.56, 0.64, 1);
  color-scheme: dark;
}
/* the spare look: the Foundry site's own colours, amber button, teal accents; light and dark */
[data-theme="foundry"] {
  --page: #eef0f0;
  --surface: #fbfcfc;
  --sunken: #dfe4e5;
  --text: #161a1e;
  --muted: #4b555e;
  --line: #c8ced2;
  --edge: #6b767f;
  --accent: #c27400;
  --btn-bg: #f0a23a;
  --on-accent: #1b1405;
  --accent-ink: #1f6f63;
  --accent-soft: #fbe7c6;
  --good: #1f6f63;
  --bad: #8f3a2b;
  --info: #1d5fae;
  --new: #6a3fc0;
  --focus: #1f6f63;
  --page-art: none;
  --card: var(--surface);
  --display-weight: 700;
  --radius: 10px;
  --radius-lg: 16px;
  --radius-btn: 10px;
  --shadow: 0 1px 2px rgb(0 0 0 / 0.06), 0 8px 24px -12px rgb(0 0 0 / 0.18);
  --shadow-sm: 0 1px 3px rgb(0 0 0 / 0.2);
  --ring-glow: 0 0 0 transparent;
  --pad: 16px;
  color-scheme: light dark;
}
@media (prefers-color-scheme: dark) {
  [data-theme="foundry"] {
    --page: #12161a;
    --surface: #1a2025;
    --sunken: #232b32;
    --text: #e6ebee;
    --muted: #9aa6b0;
    --line: #2c353d;
    --edge: #6f7c87;
    --accent: #f0a23a;
    --btn-bg: #f0a23a;
    --on-accent: #1b1405;
    --accent-ink: #5bbfb0;
    --accent-soft: #3a2a10;
    --good: #5bbfb0;
    --bad: #e0806a;
    --info: #8ab8ff;
    --new: #c0a8ff;
    --focus: #5bbfb0;
  }
}

*,
*::before,
*::after {
  box-sizing: border-box;
}
/* the kit gives many things a display; the hidden attribute must still hide them */
[hidden] {
  display: none !important;
}
/* at least as tall as the window, so the sky behind the page never ends in a step */
html {
  min-height: 100%;
}
body {
  margin: 0;
  font: 16px/1.5 var(--font);
  color: var(--text);
  background: var(--page-art) no-repeat, var(--page);
  -webkit-text-size-adjust: 100%;
  /* A web address or one very long word breaks where it must, and never runs past a phone's edge. */
  overflow-wrap: anywhere;
}
/* The page comes in once when it opens, as one piece. Not its children one by one: a panel shown later
   or a list drawn again would come in again each time. */
main {
  max-width: 560px;
  margin: 0 auto;
  padding: var(--s5) var(--s4) var(--s6);
  animation: rise 420ms var(--ease) backwards;
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}
h1,
h2,
h3 {
  font-weight: var(--display-weight);
  letter-spacing: var(--display-tracking);
  line-height: 1.15;
  text-wrap: balance;
}
h1 {
  font-size: clamp(1.75rem, 6vw, 2.25rem);
  margin: 0 0 var(--s3);
}
h2 {
  font-size: 1.15rem;
  margin: var(--s5) 0 var(--s2);
}
h3 {
  font-size: 1rem;
  margin: var(--s4) 0 var(--s1);
}
p {
  margin: 0 0 var(--s3);
}
/* the one line under the title that says what to do first */
.hint {
  color: var(--muted);
  margin: 0 0 var(--s5);
}
.muted {
  color: var(--muted);
}
.num {
  font-family: var(--font-num);
  font-variant-numeric: tabular-nums;
}

/* layout helpers */
.stack > * + * {
  margin-top: var(--s3);
}
.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2);
}
/* takes the room that is left; moves to its own line when its text does not fit */
.grow {
  flex: 1 1 auto;
  min-width: 0;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: var(--s3);
}
/* hero: the one thing the app is about (the answer, the gauge, the timer), big, centred, and not in a card.
   Put it right under the hint. */
.hero {
  display: grid;
  justify-items: center;
  gap: var(--s3);
  padding: var(--s2) 0 var(--s5);
  text-align: center;
}
:where(.hero) > .week {
  width: 100%;
  max-width: 320px;
}
:where(.hero) > .row {
  justify-content: center;
}

.card {
  background: var(--card);
  border: var(--border) solid var(--line);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow);
  padding: var(--pad);
  margin: var(--s3) 0;
}
.card > :where(:first-child) {
  margin-top: 0;
}
.card > :where(:last-child) {
  margin-bottom: 0;
}

/* forms. The rules sit inside :where(), so one class of the app's own is enough to change a field. */
label,
.label {
  display: block;
  font-weight: 600;
  font-size: 0.9rem;
  margin: var(--s3) 0 var(--s1);
}
/* a label beside a tick box or a field, on the same line */
:where(.item, .row) > label {
  margin: 0;
  font: inherit;
}
/* Nothing an app adds is wider than the box it sits in, so a box with a fixed width gives way on a
   phone. An app's own max-width or min-width still wins. A picture keeps its shape, and a long line
   of code wraps. */
:where(body *) {
  max-width: 100%;
}
:where(img, video) {
  height: auto;
}
pre {
  white-space: pre-wrap;
}
input,
select,
textarea,
button {
  font: inherit;
  color: inherit;
  /* a button's label is not broken to make room for the text beside it: only a word wider than the
     button itself breaks */
  overflow-wrap: break-word;
}
input:where(:not([type="checkbox"], [type="radio"], [type="range"], [type="submit"], [type="button"], [type="reset"], [type="file"], [type="color"])),
select,
textarea {
  width: 100%;
  min-height: 44px;
  padding: var(--s2) var(--s3);
  border: var(--border) solid var(--edge);
  border-radius: var(--radius);
  background: var(--surface);
  transition: border-color 120ms var(--ease);
}
textarea {
  min-height: 96px;
  resize: vertical;
}
/* a text box in a row shares the line with the button beside it */
.row > :where(input:not([type="checkbox"], [type="radio"]), select) {
  flex: 1 1 12ch;
  width: auto;
  min-width: 0;
}
::placeholder {
  color: var(--muted);
  opacity: 1;
}
/* tick boxes and radio buttons, drawn in the look's own colours */
input:where([type="checkbox"], [type="radio"]) {
  -webkit-appearance: none;
  appearance: none;
  display: inline-grid;
  place-content: center;
  flex: none;
  vertical-align: middle;
  width: 26px;
  height: 26px;
  margin: 0;
  border: 2px solid var(--edge);
  border-radius: 8px;
  background: var(--surface);
  cursor: pointer;
  transition:
    background-color 150ms var(--ease),
    border-color 150ms var(--ease);
}
input:where([type="radio"]) {
  border-radius: 50%;
}
input:where([type="checkbox"], [type="radio"])::before {
  content: "";
  transform: scale(0);
  transition: transform 180ms var(--spring);
}
input:where([type="checkbox"])::before {
  width: 12px;
  height: 7px;
  margin-top: -3px;
  border-left: 3px solid var(--on-accent);
  border-bottom: 3px solid var(--on-accent);
  transform: rotate(-45deg) scale(0);
}
input:where([type="radio"])::before {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--on-accent);
}
input:where([type="checkbox"], [type="radio"]):checked {
  border-color: var(--btn-bg);
  background: var(--btn-bg);
}
input:where([type="checkbox"]):checked::before {
  transform: rotate(-45deg) scale(1);
}
input:where([type="radio"]):checked::before {
  transform: scale(1);
}
/* slider */
input[type="range"] {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 28px;
  margin: 0;
  background: transparent;
  cursor: pointer;
}
input[type="range"]::-webkit-slider-runnable-track {
  height: 6px;
  border-radius: 999px;
  background: var(--sunken);
}
input[type="range"]::-moz-range-track {
  height: 6px;
  border-radius: 999px;
  background: var(--sunken);
}
input[type="range"]::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 24px;
  height: 24px;
  margin-top: -9px;
  border: var(--border) solid var(--edge);
  border-radius: 50%;
  background: var(--btn-bg);
  box-shadow: var(--shadow-sm);
}
input[type="range"]::-moz-range-thumb {
  width: 24px;
  height: 24px;
  border: var(--border) solid var(--edge);
  border-radius: 50%;
  background: var(--btn-bg);
  box-shadow: var(--shadow-sm);
}
input:disabled,
select:disabled,
textarea:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
[aria-invalid="true"],
[aria-invalid="true"]:hover {
  border-color: var(--bad);
}
.error {
  color: var(--bad);
  font-size: 0.9rem;
  margin: var(--s1) 0 0;
}

/* buttons: the plain button is the one main action; .quiet for the rest, .danger to delete, .icon for a
   single sign such as × (give it an aria-label) */
button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--s2);
  min-height: 44px;
  padding: var(--s2) var(--s4);
  border: var(--border) solid var(--btn-bg);
  border-radius: var(--radius-btn);
  background: var(--btn-bg);
  color: var(--on-accent);
  font-weight: 600;
  cursor: pointer;
  transition:
    transform 120ms var(--ease),
    opacity 120ms var(--ease),
    background-color 120ms var(--ease);
}
button:where(.quiet) {
  background: var(--surface);
  color: var(--text);
  border-color: var(--edge);
}
button:where(.danger) {
  background: var(--surface);
  color: var(--bad);
  border-color: var(--bad);
}
button:where(.small) {
  min-height: 36px;
  padding: var(--s1) var(--s3);
  font-size: 0.9rem;
}
button:where(.wide) {
  width: 100%;
}
button:where(.icon) {
  flex: none;
  width: 44px;
  min-height: 44px;
  padding: 0;
  border-color: transparent;
  border-radius: 50%;
  background: transparent;
  color: var(--muted);
  font-size: 1.4rem;
  font-weight: 400;
  line-height: 1;
}
button:where(:not(:disabled)):active {
  transform: var(--press);
}
button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
@media (hover: hover) {
  button:where(:not(:disabled)):hover {
    opacity: 0.86;
  }
  button:where(.quiet, .danger, .icon, .choice):where(:not(:disabled)):hover,
  .chip:where(:not(:disabled, [aria-pressed="true"])):hover {
    opacity: 1;
    background: var(--sunken);
  }
  button:where(.icon):where(:not(:disabled)):hover {
    color: var(--text);
  }
  input:where(:not(:checked)):hover,
  select:hover,
  textarea:hover {
    border-color: var(--text);
  }
}
:focus-visible {
  outline: 3px solid var(--focus);
  outline-offset: 2px;
}

/* answer buttons for a quiz: <button class="choice">; add .good or .bad once it is answered (each gets a sign
   at its end as well as its colour) */
button:where(.choice) {
  justify-content: flex-start;
  width: 100%;
  margin-top: var(--s2);
  border-color: var(--edge);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  font-weight: 500;
  text-align: left;
}
.choice.good {
  border-color: var(--good);
  background: color-mix(in srgb, var(--good) 12%, var(--surface));
  color: var(--good);
}
.choice.bad {
  border-color: var(--bad);
  background: color-mix(in srgb, var(--bad) 12%, var(--surface));
  color: var(--bad);
}
/* (the second content line gives the sign a spoken name; a browser that does not know it keeps the first) */
.choice:where(.good, .bad)::after {
  content: "✓";
  content: "✓" / "right";
  margin-left: auto;
}
.choice.bad::after {
  content: "✕";
  content: "✕" / "wrong";
}
/* once answered the buttons are switched off, but the right and the wrong one must stay easy to read */
button:where(.choice):disabled {
  opacity: 1;
  cursor: default;
}
.choice:disabled:where(:not(.good, .bad)) {
  color: var(--muted);
}

/* chips: quick choices and presets; the picked one has aria-pressed="true" */
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
.chip {
  min-height: 40px;
  padding: var(--s1) var(--s3);
  border: var(--border) solid var(--edge);
  border-radius: 999px;
  background: var(--surface);
  color: var(--text);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.chip:where([aria-pressed="true"]) {
  background: var(--text);
  border-color: var(--text);
  color: var(--surface);
}

/* the answer: a small label (span or small) and one big number (strong, b or output) */
.stat {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
}
.stat > :where(span, small) {
  color: var(--muted);
  font-size: 0.8rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.stat > :where(strong, b, output) {
  font-family: var(--font-num);
  font-size: clamp(1.9rem, 9vw, 2.75rem);
  font-weight: var(--display-weight);
  font-variant-numeric: tabular-nums;
  letter-spacing: var(--display-tracking);
  line-height: 1.05;
  overflow-wrap: anywhere;
}
.stat.accent > :where(strong, b, output) {
  color: var(--accent-ink);
}
:where(.hero) .stat {
  align-items: center;
}
:where(.hero) .stat > :where(strong, b, output) {
  font-size: clamp(3.2rem, 17vw, 4.4rem);
}
/* a big display for a timer or a counter: <p class="display">24:59</p> */
.display {
  margin: var(--s3) 0 var(--s4);
  font-family: var(--font-num);
  font-size: clamp(3.4rem, 19vw, 5rem);
  font-weight: var(--display-weight);
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.03em;
  line-height: 1;
  text-align: center;
  overflow-wrap: anywhere;
}
/* in the hero the gap between its parts is the spacing */
:where(.hero) > .display {
  margin: 0;
}
/* a line of a bill or a budget: <div class="line"><span>Rent</span><span>$900</span></div>; .total for the sum */
.line {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin: 6px 0;
}
.line::before {
  content: "";
  order: 1;
  flex: 1;
  border-bottom: 1px dotted var(--edge);
  transform: translateY(-3px);
}
.line > :last-child {
  order: 2;
  font-variant-numeric: tabular-nums;
  /* an amount keeps its own width, so an ordinary one stays on one line; one wider than most of the row
     wraps against the right edge. It is never cut: a cut amount would show a wrong number */
  flex: none;
  max-width: 70%;
  overflow-wrap: anywhere;
  text-align: end;
}
.line.total {
  margin-top: var(--s3);
  padding-top: var(--s3);
  border-top: var(--rule);
  font-size: 1.25rem;
  font-weight: 700;
}

/* lists of things: <ul class="list"><li class="item">...</li></ul> */
.list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.item {
  display: flex;
  align-items: center;
  gap: var(--s3);
  padding: var(--s3) 0;
  border-bottom: var(--rule);
}
.item:last-child {
  border-bottom: 0;
}
/* a row with several pills moves them to a second line when they do not fit beside the name */
.item:has(> :where(.badge, .pill) ~ :where(.badge, .pill)) {
  flex-wrap: wrap;
}
.item.done > :where(.grow, label):not(button) {
  color: var(--muted);
  text-decoration: line-through;
}
/* badges and status pills: <span class="pill good">Done</span>. A mood: .good (green), .bad (red), .info
   (blue), .new (purple) or .quiet (grey). Add .face for a little face: it smiles, frowns with .bad, and is
   flat with .quiet. */
.badge,
.pill {
  display: inline-flex;
  align-items: center;
  gap: 0.4em;
  padding: 3px 10px;
  border-radius: 8px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 0.85rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  /* a label wider than its box is cut at the edge; in a row a pill is never squeezed (without this
     Safari shrinks a clipped pill beside a long name) */
  max-width: 100%;
  overflow: clip;
  flex-shrink: 0;
}
/* in a list row a very long pill leaves room for the name and the × beside it */
.item > :where(.badge, .pill) {
  max-width: 60%;
}
:where(.badge, .pill).good {
  background: color-mix(in srgb, var(--good) 12%, var(--surface));
  color: var(--good);
}
:where(.badge, .pill).bad {
  background: color-mix(in srgb, var(--bad) 12%, var(--surface));
  color: var(--bad);
}
:where(.badge, .pill).info {
  background: color-mix(in srgb, var(--info) 12%, var(--surface));
  color: var(--info);
}
:where(.badge, .pill).new {
  background: color-mix(in srgb, var(--new) 12%, var(--surface));
  color: var(--new);
}
:where(.badge, .pill).quiet {
  background: var(--sunken);
  color: var(--muted);
}
.face::before {
  content: "";
  flex: none;
  width: 1.3em;
  height: 1.3em;
  border: 0.09em solid;
  border-radius: 50%;
  background:
    var(--eyes),
    radial-gradient(circle at 50% 0, transparent 0.12em, currentColor 0.13em 0.19em, transparent 0.2em) 50% 82% / 0.44em 0.22em no-repeat;
}
.face.bad::before {
  background:
    var(--eyes),
    radial-gradient(circle at 50% 100%, transparent 0.12em, currentColor 0.13em 0.19em, transparent 0.2em) 50% 78% / 0.44em 0.22em no-repeat;
}
.face.quiet::before {
  background:
    var(--eyes),
    linear-gradient(currentColor, currentColor) 50% 72% / 0.3em 0.07em no-repeat;
}
progress {
  -webkit-appearance: none;
  appearance: none;
  display: block;
  width: 100%;
  height: 10px;
  border: 0;
  border-radius: 999px;
  background: var(--sunken);
  overflow: hidden;
}
progress::-webkit-progress-bar {
  background: var(--sunken);
}
progress::-webkit-progress-value {
  background: var(--accent);
  border-radius: 999px;
}
progress::-moz-progress-bar {
  background: var(--accent);
  border-radius: 999px;
}

/* shown when there is nothing yet */
.empty {
  padding: var(--s5) var(--s4);
  border: var(--border) dashed var(--edge);
  border-radius: var(--radius-lg);
  color: var(--muted);
  text-align: center;
}
/* a short status line; add .good or .bad */
.message {
  min-height: 1.5em;
  margin: var(--s3) 0 0;
  color: var(--muted);
  font-size: 0.95rem;
}
.message:empty {
  min-height: 0;
  margin: 0;
}
.message.good {
  color: var(--good);
}
.message.bad {
  color: var(--bad);
}

/* segmented control: one choice out of a few. <div class="segmented" role="group" aria-label="..."> with
   buttons; the picked one has aria-pressed="true" and is filled in */
.segmented {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border: var(--border) solid var(--line);
  border-radius: calc(var(--radius) + 3px);
  background: var(--sunken);
}
.segmented > button {
  min-height: 36px;
  padding: var(--s1) var(--s3);
  border-color: transparent;
  border-radius: var(--radius);
  background: transparent;
  color: var(--muted);
}
.segmented > button:where([aria-pressed="true"]) {
  background: var(--text);
  color: var(--surface);
}

/* tabs: a pill-shaped track; the open tab is a raised pill. <div class="tabs" role="tablist"> with buttons
   (role="tab"); the open one has aria-selected="true". Then one panel per tab; hide the others with hidden. */
.tabs {
  display: flex;
  gap: 4px;
  padding: 4px;
  margin: 0 0 var(--s4);
  border-radius: calc(var(--radius-btn) + 4px);
  background: var(--sunken);
}
.tabs > button {
  flex: 1 1 0;
  min-width: 0;
  min-height: 36px;
  padding: var(--s1) var(--s3);
  border-color: transparent;
  background: transparent;
  color: var(--muted);
}
.tabs > button:where([aria-selected="true"]) {
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--shadow-sm);
}

/* switch: <input type="checkbox" class="switch" role="switch" id="..."> with a label for it */
input.switch {
  display: inline-block;
  position: relative;
  width: 46px;
  height: 28px;
  border: 0;
  border-radius: 999px;
  background: var(--edge);
}
input.switch::before {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 22px;
  height: 22px;
  margin: 0;
  border: 0;
  border-radius: 50%;
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  transform: none;
  transition: transform 320ms var(--spring);
}
input.switch:checked {
  background: var(--accent);
}
input.switch:checked::before {
  transform: translateX(18px);
}

/* gauge. One element, no drawing to write:
   <div class="ring" role="img" aria-label="78% complete" style="--ring-value: 78">
     <strong>78</strong><span>complete</span>
   </div>
   --ring-value goes from 0 to 100, a whole number with no unit. Change it from the script with style.setProperty("--ring-value", n)
   and the bar sweeps to it (the name is the kit's own, so an app is free to use --value for anything).
   class="ring half" gives a thick half arc with the number sitting in it. Keep the
   number short in both (about seven characters): a longer one runs over the bar. */
.ring {
  position: relative;
  display: grid;
  place-content: center;
  justify-items: center;
  width: 168px;
  max-width: 100%;
  aspect-ratio: 1;
  border: 2px dotted color-mix(in srgb, var(--edge) 60%, transparent);
  border-radius: 50%;
  background: radial-gradient(
    closest-side,
    transparent calc(100% - 7px - var(--ring-w)),
    var(--sunken) calc(100% - 6px - var(--ring-w)) calc(100% - 6px),
    transparent calc(100% - 5px)
  );
  text-align: center;
  filter: drop-shadow(var(--ring-glow));
  transition: --ring-value 700ms var(--ease);
}
.ring::before,
.ring::after {
  content: "";
  position: absolute;
  inset: 6px;
  border-radius: 50%;
  pointer-events: none;
}
/* the bar, fading along its length, with a round start */
.ring::before {
  background:
    radial-gradient(
      circle calc(min(var(--ring-value), 1) * var(--ring-w) / 2) at 50% calc(var(--ring-w) / 2),
      var(--accent-ink) 96%,
      transparent
    ),
    conic-gradient(var(--accent-ink), var(--accent) calc(min(max(var(--ring-value), 0), 100) * 1%), transparent 0);
  -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - var(--ring-w) - 1px), black calc(100% - var(--ring-w)));
  mask: radial-gradient(farthest-side, transparent calc(100% - var(--ring-w) - 1px), black calc(100% - var(--ring-w)));
}
/* its round end, carried round with the value: a thin hand from the rim to the centre, turned about the centre,
   so that it never reaches outside the gauge */
.ring::after {
  inset: 6px calc(50% - var(--ring-w) / 2) 50%;
  border-radius: 0;
  background: radial-gradient(
    circle calc(min(var(--ring-value), 1) * var(--ring-w) / 2) at 50% calc(var(--ring-w) / 2),
    var(--accent) 96%,
    transparent
  );
  transform-origin: 50% 100%;
  transform: rotate(calc(min(var(--ring-value), 100) * 3.6deg));
}
.ring > :where(strong, b, output) {
  font-family: var(--font-num);
  font-size: 2rem;
  font-weight: var(--display-weight);
  font-variant-numeric: tabular-nums;
  letter-spacing: var(--display-tracking);
  line-height: 1.1;
}
.ring > :where(span, small) {
  color: var(--muted);
  font-size: 0.8rem;
}
:where(.hero) .ring:where(:not(.half)) {
  width: 228px;
}
:where(.hero) .ring > :where(strong, b, output) {
  font-size: 3rem;
}
/* in a half gauge the number sits between the arc's two ends: a little smaller, so it clears them */
:where(.hero) .ring:where(.half) > :where(strong, b, output) {
  font-size: 2.4rem;
}
.ring:where(.half) {
  --ring-w: 14px;
  /* half a circle as wide as the box, with half the bar's width below it for the round ends. The box keeps
     that shape as it shrinks to fit (max-width: 100%, above), so the arc is a true circle at any width. */
  box-sizing: content-box;
  width: 240px;
  aspect-ratio: 2;
  align-self: center;
  place-content: end center;
  padding-bottom: calc(var(--ring-w) / 2);
  border: 0;
  border-radius: 0;
  /* the track: a round dot at each end, and the arc between them */
  background:
    radial-gradient(circle calc(var(--ring-w) / 2) at calc(var(--ring-w) / 2) calc(100% - var(--ring-w) / 2), var(--sunken) 96%, transparent),
    radial-gradient(circle calc(var(--ring-w) / 2) at calc(100% - var(--ring-w) / 2) calc(100% - var(--ring-w) / 2), var(--sunken) 96%, transparent),
    radial-gradient(
        circle farthest-side at 50% 100%,
        transparent calc(100% - var(--ring-w) - 1px),
        var(--sunken) calc(100% - var(--ring-w)) calc(100% - 1px),
        transparent
      )
      top / 100% calc(100% - var(--ring-w) / 2) no-repeat;
}
.ring:where(.half)::before,
.ring:where(.half)::after {
  inset: 0;
  border-radius: 0;
}
.ring:where(.half)::before {
  background:
    radial-gradient(circle calc(min(var(--ring-value), 1) * var(--ring-w) / 2) at calc(var(--ring-w) / 2) calc(100% - var(--ring-w) / 2), var(--accent-ink) 96%, transparent),
    conic-gradient(from 270deg at 50% calc(100% - var(--ring-w) / 2), var(--accent-ink), var(--accent) calc(min(max(var(--ring-value), 0), 100) * 0.5%), transparent 0);
  -webkit-mask: radial-gradient(circle farthest-side at 50% calc(100% - var(--ring-w) / 2), transparent calc(100% - var(--ring-w) - 1px), black calc(100% - var(--ring-w)) calc(100% - 1px), transparent);
  mask: radial-gradient(circle farthest-side at 50% calc(100% - var(--ring-w) / 2), transparent calc(100% - var(--ring-w) - 1px), black calc(100% - var(--ring-w)) calc(100% - 1px), transparent);
}
.ring:where(.half)::after {
  inset: calc(100% - var(--ring-w)) 50% 0 0;
  background: radial-gradient(circle calc(min(var(--ring-value), 1) * var(--ring-w) / 2) at calc(var(--ring-w) / 2) 50%, var(--accent) 96%, transparent);
  transform-origin: 100% 50%;
  transform: rotate(calc(min(var(--ring-value), 100) * 1.8deg));
}

/* week dots: <ol class="week"> with seven <li><span>M</span><small>05</small></li>; .done fills a day's dot,
   .today marks today. Say the day and its state in words too (a .sr-only span), not by colour alone. */
.week {
  display: flex;
  justify-content: space-between;
  gap: var(--s1);
  list-style: none;
  margin: 0;
  padding: 0;
}
.week > li {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--s1);
  color: var(--muted);
  font-size: 0.75rem;
  font-weight: 600;
}
.week > li::before {
  content: "";
  order: 1;
  width: 28px;
  height: 28px;
  border: var(--border) solid var(--edge);
  border-radius: 50%;
  background: var(--sunken);
}
.week > li > small {
  order: 2;
  font-size: 0.7rem;
  font-variant-numeric: tabular-nums;
}
.week > li.done::before {
  border-color: var(--accent);
  background: var(--accent);
}
.week > li.today {
  color: var(--text);
}
.week > li.today::after {
  content: "";
  order: 3;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--accent);
}

/* flip card: <div class="flip"><div class="flip-faces"> front, then back </div></div>; .flipped on .flip turns
   it. The face that is turned away is hidden from the keyboard and screen readers too. Do not put overflow,
   a filter or opacity on .flip-faces: the turn stops working. */
.flip {
  perspective: 900px;
}
.flip-faces {
  display: grid;
  transform-style: preserve-3d;
  transition: transform 450ms var(--ease);
}
.flip-faces > * {
  grid-area: 1 / 1;
  margin: 0;
  -webkit-backface-visibility: hidden;
  backface-visibility: hidden;
}
/* a see-through card would show the other face through itself */
.flip-faces > .card {
  background: var(--surface);
}
.flip-faces > :last-child {
  transform: rotateY(180deg);
}
.flip.flipped > .flip-faces {
  transform: rotateY(180deg);
}
/* the face that has turned away leaves the keyboard's and the screen reader's reach once the turn is
   over; the one coming round is there at once */
.flip:not(.flipped) > .flip-faces > :last-child,
.flip.flipped > .flip-faces > :first-child {
  visibility: hidden;
  transition: visibility 0s linear 450ms;
}

/* number stepper: <div class="stepper"> minus button, a text box, plus button </div> */
.stepper {
  display: inline-flex;
  align-items: stretch;
  overflow: hidden;
  min-width: 9rem;
  border: var(--border) solid var(--edge);
  border-radius: var(--radius);
  background: var(--surface);
}
.stepper > button {
  min-width: 44px;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  font-size: 1.25rem;
  font-weight: 400;
}
.stepper > input {
  flex: 1 1 0;
  width: 4ch;
  min-height: 44px;
  padding: 0;
  border: 0;
  border-inline: 1px solid var(--line);
  border-radius: 0;
  background: transparent;
  text-align: center;
  font-family: var(--font-num);
  font-variant-numeric: tabular-nums;
}
/* inside a clipped box the focus ring is drawn inwards, or it would be cut off */
.stepper > :focus-visible {
  outline-offset: -3px;
}
/* buttons that sit inside a control do not sink when pressed */
:where(.segmented, .tabs, .stepper) > button:active {
  transform: none;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
/* high-contrast mode replaces background colours: draw what is on and off with the system's own colours */
@media (forced-colors: active) {
  input:where([type="checkbox"], [type="radio"]):checked {
    background: Highlight;
  }
  input:where([type="checkbox"])::before {
    border-color: HighlightText;
  }
  input:where([type="radio"])::before {
    background: HighlightText;
  }
  .week > li.done::before,
  .chip:where([aria-pressed="true"]),
  .segmented > button:where([aria-pressed="true"]),
  .tabs > button:where([aria-selected="true"]) {
    /* (without this the browser lays a plain box behind the words) */
    forced-color-adjust: none;
    background: Highlight;
    color: HighlightText;
    outline-color: CanvasText;
  }
  /* that mode drops every gradient, and these two are drawn with nothing else: keep them, in its colours */
  .ring,
  .face::before {
    forced-color-adjust: none;
  }
  .ring {
    filter: none;
    --sunken: GrayText;
    --accent: Highlight;
    --accent-ink: Highlight;
    --edge: CanvasText;
    --muted: CanvasText;
    color: CanvasText;
  }
  .face::before {
    color: CanvasText;
  }
  .week > li.today::after {
    background: CanvasText;
  }
  input.switch {
    border: 1px solid CanvasText;
    background: Canvas;
  }
  input.switch::before {
    background: CanvasText;
  }
  input.switch:checked {
    background: Highlight;
  }
  input.switch:checked::before {
    background: HighlightText;
  }
}
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    transition: none !important;
    animation: none !important;
  }
}
`;
