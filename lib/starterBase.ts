// The design base that the apps the agents build will get (nothing uses it yet: the kit in lib/starter.ts
// still has its own ten-line stylesheet, and this joins it in a later change). One stylesheet with colour, type and spacing tokens, a set of
// ready-made components, and four themes. It is written by hand, by Alex and Claude, not by the agents, and no
// code in it comes from a component library: the themes "night", "sweet" and "receipt" and several components
// (segmented control, switch, ring gauge, week dots, status pills, flip card, number stepper, tabs) follow
// references Alex chose on 21st.dev and recent.design: looked at, then rebuilt by hand in plain CSS. Fonts are the visitor's own system
// fonts: the preview's security policy blocks every web font. Checked by tests/starterBase.test.ts (every theme
// has every colour, light and dark, with readable contrast). Browser and server safe.
// Size: about 26 KB. The kit's 16,000-byte limit is for files the agents write (lib/pipeline/workspace.ts), and
// this file is not one of them; the whole bundled app must stay under the share limit (lib/share.ts, 128 KB).

/** The themes an app can pick with <html data-theme="...">. "foundry" is what a page gets with no attribute. */
export const KIT_THEMES = [
  {
    name: "foundry",
    suits: "anything: the Foundry site's own look, cool grey with an amber button and teal accents",
  },
  {
    name: "night",
    suits:
      "fitness, steps, sleep, weather, timers: a watch face at dusk, near black with a deep blue sky, sky-blue marks and a glowing gauge",
  },
  {
    name: "sweet",
    suits:
      "habits, moods, journals, anything friendly: warm white, soft peach buttons with a tiny face, pastel marks",
  },
  {
    name: "receipt",
    suits:
      "money, bills, tips, budgets, lists: a white till receipt on a dark counter, typewriter type, dashed rules, torn edges",
  },
] as const;

/** Every theme sets all of these, in light and in dark. */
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
  "--focus",
] as const;

export const BASE_CSS = `/* Foundry starter kit: the design base. Do not edit; put the app's own rules in style.css.
   Pick a theme on the html tag: data-theme="night", "sweet" or "receipt" (none = foundry, the site's own look).
   Use the tokens (var(--accent), var(--s3), ...) instead of raw colours and sizes, so light, dark and
   every theme keep working. */
:root {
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
  --focus: #1f6f63;
  --page-art: none;
  --font: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --font-display: var(--font);
  --font-num: var(--font);
  --font-label: var(--font);
  --display-weight: 700;
  --display-tracking: -0.02em;
  --caps: none;
  --radius: 10px;
  --radius-lg: 16px;
  --radius-btn: var(--radius);
  --border: 1px;
  --rule: 1px solid var(--line);
  --shadow: 0 1px 2px rgb(0 0 0 / 0.06), 0 8px 24px -12px rgb(0 0 0 / 0.18);
  --shadow-sm: 0 1px 3px rgb(0 0 0 / 0.2);
  --btn-edge: var(--btn-bg);
  --btn-shadow: none;
  --ring-glow: 0 0 0 transparent;
  --thumb: var(--btn-bg);
  --face: none;
  --eyes:
    radial-gradient(circle, currentColor 0.08em, transparent 0.09em) 22% 32% / 0.22em 0.22em no-repeat,
    radial-gradient(circle, currentColor 0.08em, transparent 0.09em) 78% 32% / 0.22em 0.22em no-repeat;
  --title-rule: 0 solid transparent;
  --title-pad: 0px;
  --pad: 16px;
  --press: scale(0.97);
  --value: 0;
  --s1: 4px;
  --s2: 8px;
  --s3: 12px;
  --s4: 16px;
  --s5: 24px;
  --s6: 36px;
  --ease: cubic-bezier(0.2, 0.8, 0.2, 1);
  --spring: cubic-bezier(0.34, 1.56, 0.64, 1);
  color-scheme: light dark;
}
/* night: a watch face at dusk. Near black with a deep blue sky at the top, sky-blue marks, white controls,
   a glow on the gauge. Dark whatever the device says. */
[data-theme="night"] {
  --page: #05070c;
  --surface: #111a2b;
  --sunken: #1c2940;
  --text: #ffffff;
  --muted: #a6b3c8;
  --line: #24324d;
  --edge: #6f7f9c;
  --accent: #6cc4ff;
  --btn-bg: #f4f7fb;
  --on-accent: #0a1222;
  --accent-ink: #8fd3ff;
  --accent-soft: #14304f;
  --good: #5fd6a0;
  --bad: #ff8a80;
  --focus: #ffd27a;
  --page-art: linear-gradient(180deg, #1b3158 0, #0a1222 300px, #05070c 620px);
  --display-weight: 600;
  --radius: 14px;
  --radius-lg: 26px;
  --radius-btn: 999px;
  --shadow: none;
  --ring-glow: 0 0 12px var(--accent);
  --pad: 20px;
  color-scheme: dark;
}
/* sweet: soft and friendly. Warm white, peach buttons with a tiny face, pastel marks, a striped bee on sliders. */
[data-theme="sweet"] {
  --page: #fffdfb;
  --surface: #ffffff;
  --sunken: #ebe7e2;
  --text: #2b2523;
  --muted: #6f6460;
  --line: #ece6e2;
  --edge: #94877f;
  --accent: #d9644d;
  --btn-bg: #fbdcd0;
  --on-accent: #3a1409;
  --accent-ink: #a8402a;
  --accent-soft: #fdebe4;
  --good: #246b41;
  --bad: #b3312a;
  --focus: #7c5cff;
  --display-weight: 650;
  --radius: 12px;
  --radius-lg: 20px;
  --shadow: 0 1px 2px rgb(60 30 20 / 0.06), 0 10px 28px -14px rgb(60 30 20 / 0.22);
  --btn-shadow: 0 1px 2px rgb(60 30 20 / 0.1), 0 4px 10px -6px rgb(60 30 20 / 0.25);
  --thumb: repeating-linear-gradient(90deg, #f4c542 0 6px, #2b2523 6px 9px);
  --face: block;
  --pad: 20px;
  --press: scale(0.95);
}
/* receipt: a till receipt lying on a dark counter. The page is dark; every card is a strip of white paper with
   torn edges, typewriter type, capitals and dashed rules. Dark whatever the device says. */
[data-theme="receipt"] {
  --page: #141414;
  --surface: #1f1f1f;
  --sunken: #303030;
  --text: #f2f2f2;
  --muted: #a3a3a3;
  --line: #333333;
  --edge: #7a7a7a;
  --accent: #f2f2f2;
  --btn-bg: #f2f2f2;
  --on-accent: #141414;
  --accent-ink: #f2f2f2;
  --accent-soft: #262626;
  --good: #7ed69a;
  --bad: #ff8f85;
  --focus: #7fb0ff;
  --font: ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, "Courier New", monospace;
  --display-tracking: 0em;
  --caps: uppercase;
  --radius: 0px;
  --radius-lg: 0px;
  --rule: 1px dashed var(--edge);
  --shadow: none;
  --title-rule: 1px dashed var(--edge);
  --title-pad: 12px;
  color-scheme: dark;
}
@media (prefers-color-scheme: dark) {
  :root {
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
    --focus: #5bbfb0;
  }
  [data-theme="night"] {
    --page: #05070c;
    --surface: #111a2b;
    --sunken: #1c2940;
    --text: #ffffff;
    --muted: #a6b3c8;
    --line: #24324d;
    --edge: #6f7f9c;
    --accent: #6cc4ff;
    --btn-bg: #f4f7fb;
    --on-accent: #0a1222;
    --accent-ink: #8fd3ff;
    --accent-soft: #14304f;
    --good: #5fd6a0;
    --bad: #ff8a80;
    --focus: #ffd27a;
  }
  [data-theme="sweet"] {
    --page: #1a1a1a;
    --surface: #242322;
    --sunken: #302e2c;
    --text: #f5efe9;
    --muted: #b3a8a1;
    --line: #34312f;
    --edge: #857a73;
    --accent: #f29bb0;
    --btn-bg: #fbdcd0;
    --on-accent: #3a1409;
    --accent-ink: #f6b5c4;
    --accent-soft: #3a2428;
    --good: #8fd6a3;
    --bad: #ff9c94;
    --focus: #b9a7f0;
  }
  [data-theme="receipt"] {
    --page: #141414;
    --surface: #1f1f1f;
    --sunken: #303030;
    --text: #f2f2f2;
    --muted: #a3a3a3;
    --line: #333333;
    --edge: #7a7a7a;
    --accent: #f2f2f2;
    --btn-bg: #f2f2f2;
    --on-accent: #141414;
    --accent-ink: #f2f2f2;
    --accent-soft: #262626;
    --good: #7ed69a;
    --bad: #ff8f85;
    --focus: #7fb0ff;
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
/* at least as tall as the window, so a background picture (the night sky) never ends in a step */
html {
  min-height: 100%;
}
body {
  margin: 0;
  font: 16px/1.5 var(--font);
  color: var(--text);
  background: var(--page-art) no-repeat, var(--page);
  -webkit-text-size-adjust: 100%;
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
  font-family: var(--font-display);
  font-weight: var(--display-weight);
  letter-spacing: var(--display-tracking);
  line-height: 1.15;
  text-transform: var(--caps);
  text-wrap: balance;
}
h1 {
  font-size: clamp(1.75rem, 6vw, 2.25rem);
  margin: 0 0 var(--s3);
  padding-bottom: var(--title-pad);
  border-bottom: var(--title-rule);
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

.card {
  background: var(--surface);
  border: var(--border) solid var(--line);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow);
  padding: var(--pad);
  margin: var(--s3) 0;
}
/* receipt: a card is a strip of white paper with torn edges, whatever the page around it. The colours are set
   again here, so everything inside a card reads as ink on paper. Keep overflow, filters and anything that
   overhangs out of a receipt card: the torn edge is a mask and cuts it off. */
:where([data-theme="receipt"]) .card {
  --surface: #ffffff;
  --sunken: #e4e4e4;
  --text: #111111;
  --muted: #555555;
  --line: #d0d0d0;
  --edge: #777777;
  --accent: #111111;
  --btn-bg: #111111;
  --on-accent: #ffffff;
  --accent-ink: #111111;
  --accent-soft: #ececec;
  --good: #1e6b3a;
  --bad: #b3261e;
  --focus: #2456d6;
  --btn-edge: var(--btn-bg);
  --thumb: var(--btn-bg);
  --rule: 1px dashed var(--edge);
  --title-rule: 1px dashed var(--edge);
  color: var(--text);
  color-scheme: light;
  border: 0;
  padding-block: calc(var(--pad) + 10px);
  -webkit-mask:
    conic-gradient(from 135deg at top, transparent, black 1deg 89deg, transparent 90deg) top / 16px 51% repeat-x,
    conic-gradient(from -45deg at bottom, transparent, black 1deg 89deg, transparent 90deg) bottom / 16px 51% repeat-x;
  mask:
    conic-gradient(from 135deg at top, transparent, black 1deg 89deg, transparent 90deg) top / 16px 51% repeat-x,
    conic-gradient(from -45deg at bottom, transparent, black 1deg 89deg, transparent 90deg) bottom / 16px 51% repeat-x;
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
  font-family: var(--font-label);
  font-weight: 600;
  font-size: 0.9rem;
  text-transform: var(--caps);
  margin: var(--s3) 0 var(--s1);
}
/* a label beside a tick box or a field, on the same line */
:where(.item, .row) > label {
  margin: 0;
  font: inherit;
  text-transform: none;
}
input,
select,
textarea,
button {
  font: inherit;
  color: inherit;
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
input[type="checkbox"],
input[type="radio"] {
  width: 24px;
  height: 24px;
  margin: 0;
  flex: none;
  accent-color: var(--accent);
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
  width: 26px;
  height: 22px;
  margin-top: -8px;
  border: var(--border) solid var(--edge);
  border-radius: 999px;
  background: var(--thumb);
  box-shadow: var(--shadow-sm);
}
input[type="range"]::-moz-range-thumb {
  width: 26px;
  height: 22px;
  border: var(--border) solid var(--edge);
  border-radius: 999px;
  background: var(--thumb);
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

/* buttons: the plain button is the one main action; .quiet for the rest, .danger to delete */
button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--s2);
  min-height: 44px;
  padding: var(--s2) var(--s4);
  border: var(--border) solid var(--btn-edge);
  border-radius: var(--radius-btn);
  box-shadow: var(--btn-shadow);
  background: var(--btn-bg);
  color: var(--on-accent);
  font-weight: 600;
  text-transform: var(--caps);
  cursor: pointer;
  transition:
    transform 120ms var(--ease),
    opacity 120ms var(--ease),
    box-shadow 120ms var(--ease),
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
  button:where(.quiet, .danger):where(:not(:disabled)):hover,
  .chip:where(:not(:disabled, [aria-pressed="true"])):hover {
    opacity: 1;
    background: var(--sunken);
  }
  input:hover,
  select:hover,
  textarea:hover {
    border-color: var(--text);
  }
}
:focus-visible {
  outline: 3px solid var(--focus);
  outline-offset: 2px;
}

/* a tiny dot face before the words: <button class="face"> (only the sweet theme shows it on buttons) or
   <span class="pill face good">. It smiles; with .bad it frowns, with .quiet its mouth is flat. */
.face::before {
  content: "";
  flex: none;
  width: 1.05em;
  height: 1.05em;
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
button.face::before {
  display: var(--face);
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
  box-shadow: none;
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
  font-family: var(--font-label);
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
.item.done > :where(.grow, label):not(button) {
  color: var(--muted);
  text-decoration: line-through;
}
/* badges and status pills: <span class="pill good">Done</span>. Add .good, .bad or .quiet for the mood, and
   .face for a little face that matches it */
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
}
:where(.badge, .pill).good {
  background: color-mix(in srgb, var(--good) 12%, var(--surface));
  color: var(--good);
}
:where(.badge, .pill).bad {
  background: color-mix(in srgb, var(--bad) 12%, var(--surface));
  color: var(--bad);
}
:where(.badge, .pill).quiet {
  background: var(--sunken);
  color: var(--muted);
}
/* in a pill the face sits in a ring */
:where(.badge, .pill).face::before {
  width: 1.3em;
  height: 1.3em;
  border: 0.09em solid;
  border-radius: 50%;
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
   buttons; the picked one has aria-pressed="true" and is filled in ink */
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
  box-shadow: none;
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
  box-shadow: none;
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
  -webkit-appearance: none;
  appearance: none;
  position: relative;
  width: 46px;
  height: 28px;
  border-radius: 999px;
  background: var(--edge);
  cursor: pointer;
  transition: background-color 200ms var(--ease);
}
input.switch::before {
  content: "";
  position: absolute;
  top: 3px;
  left: 3px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  transition: transform 320ms var(--spring);
}
input.switch:checked {
  background: var(--accent);
}
input.switch:checked::before {
  transform: translateX(18px);
}

/* ring gauge, with round ends and tick marks:
   <div class="ring" role="img" aria-label="78% complete" style="--value: 78">
     <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" /><circle cx="50" cy="50" r="42" pathLength="100" /></svg>
     <strong>78</strong><span>complete</span>
   </div>
   --value goes from 0 to 100, a plain number. Set it from the script with style.setProperty.
   Half gauge: class="ring half", viewBox="0 0 100 56", and two <path d="M 8 50 A 42 42 0 0 1 92 50" />
   in place of the circles (the second with pathLength="100").
   For a bar that fades from one side of the gauge to the other, put this first in the svg, in ONE
   gauge on the page only (the others use it too):
   <defs><linearGradient id="ring-fade"><stop offset="0" /><stop offset="1" /></linearGradient></defs>
   Keep the words inside a half gauge short (about seven characters): they do not wrap. */
.ring {
  position: relative;
  display: grid;
  place-content: center;
  justify-items: center;
  width: 156px;
  max-width: 100%;
  aspect-ratio: 1;
  text-align: center;
}
.ring::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: repeating-conic-gradient(var(--edge) 0 0.8deg, transparent 0.8deg 10deg);
  -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 5px), black calc(100% - 4px));
  mask: radial-gradient(farthest-side, transparent calc(100% - 5px), black calc(100% - 4px));
  opacity: 0.6;
}
.ring > svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
  /* on the whole drawing: on the bar alone, the glow is cut off in a square around it */
  filter: drop-shadow(var(--ring-glow));
}
.ring :where(circle, path) {
  fill: none;
  stroke: var(--sunken);
  stroke-width: 6;
  stroke-linecap: round;
}
/* the second circle or path is the bar. It takes the fade when the svg has one, the accent when not.
   At 0 it is hidden: a round end would still draw a dot. */
.ring :where(circle + circle, path + path) {
  stroke: url(#ring-fade) var(--accent);
  stroke-dasharray: var(--value) 100;
  opacity: calc(var(--value) * 100);
  transition:
    stroke-dasharray 600ms var(--ease),
    opacity 200ms linear;
}
.ring stop {
  stop-color: var(--accent);
}
.ring stop:first-child {
  stop-color: var(--accent-ink);
}
/* half gauge: a thick arc with the number sitting in it */
.ring.half {
  width: 220px;
  aspect-ratio: 100 / 58;
  place-content: end center;
  padding-bottom: 2px;
}
.ring.half::before {
  display: none;
}
.ring.half > svg {
  transform: none;
}
.ring.half path {
  stroke-width: 11;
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
  box-shadow: var(--btn-shadow);
}
.stepper > button {
  min-width: 44px;
  padding: 0;
  border: 0;
  border-radius: 0;
  box-shadow: none;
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
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    transition: none !important;
    animation: none !important;
  }
}
`;
