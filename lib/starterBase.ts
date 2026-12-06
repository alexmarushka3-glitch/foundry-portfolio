// The design base for the apps the agents build: one stylesheet with colour, type and spacing tokens, a set of
// ready-made components, and five themes. It is written by hand, by Alex and Claude, not by the agents, and no
// code in it comes from a component library. Fonts are the visitor's own system fonts: the preview's security
// policy blocks every web font. Checked by tests/starterBase.test.ts (every theme has every colour, light and
// dark, with readable contrast). Browser and server safe.

/** The themes an app can pick with <html data-theme="...">. "foundry" is what a page gets with no attribute. */
export const KIT_THEMES = [
  {
    name: "foundry",
    suits: "anything: the Foundry site's own look, cool grey with an amber button and teal accents",
  },
  { name: "calm", suits: "habits, wellness, journals: warm paper, sage green, soft round shapes" },
  {
    name: "ledger",
    suits: "money, calculators, converters: black on white, hairlines, numbers set in mono",
  },
  {
    name: "paper",
    suits: "notes, study, reading, lists: a printed page with serif type and a red-brown accent",
  },
  {
    name: "bold",
    suits: "timers, games, counters, scoreboards: thick outlines, hard shadows, loud colour",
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
   Pick a theme on the html tag: data-theme="calm", "ledger", "paper" or "bold" (none = foundry, the site's own look).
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
  --font: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --font-display: var(--font);
  --font-num: var(--font);
  --display-weight: 700;
  --display-tracking: -0.02em;
  --radius: 10px;
  --radius-lg: 16px;
  --font-label: var(--font);
  --radius-btn: var(--radius);
  --border: 1px;
  --shadow: 0 1px 2px rgb(0 0 0 / 0.06), 0 8px 24px -12px rgb(0 0 0 / 0.18);
  --btn-edge: var(--btn-bg);
  --btn-shadow: none;
  --title-rule: 0 solid transparent;
  --title-pad: 0px;
  --pad: 16px;
  --press: scale(0.97);
  --s1: 4px;
  --s2: 8px;
  --s3: 12px;
  --s4: 16px;
  --s5: 24px;
  --s6: 36px;
  --ease: cubic-bezier(0.2, 0.8, 0.2, 1);
  color-scheme: light dark;
}
[data-theme="calm"] {
  --page: #f6f1e7;
  --surface: #fffdf8;
  --sunken: #efe8da;
  --text: #2a2b26;
  --muted: #5c5d4d;
  --line: #e4dccb;
  --edge: #878270;
  --accent: #3b755a;
  --btn-bg: #3b755a;
  --on-accent: #ffffff;
  --accent-ink: #2f6349;
  --accent-soft: #dcebdf;
  --good: #2f6349;
  --bad: #a03a2a;
  --focus: #a2571a;
  --font: ui-rounded, "Hiragino Maru Gothic ProN", Quicksand, "Arial Rounded MT Bold", Calibri, system-ui, sans-serif;
  --display-weight: 700;
  --display-tracking: -0.01em;
  --radius: 14px;
  --radius-lg: 24px;
  --radius-btn: 999px;
  --pad: 20px;
  --shadow: 0 2px 4px rgb(60 50 20 / 0.05), 0 14px 32px -16px rgb(60 50 20 / 0.22);
}
[data-theme="ledger"] {
  --page: #fafafa;
  --surface: #ffffff;
  --sunken: #f1f1f2;
  --text: #0b0b0c;
  --muted: #56585e;
  --line: #e2e2e4;
  --edge: #808289;
  --accent: #0b0b0c;
  --btn-bg: #0b0b0c;
  --on-accent: #ffffff;
  --accent-ink: #0a6b3d;
  --accent-soft: #e3f3ea;
  --good: #0a6b3d;
  --bad: #b42318;
  --focus: #1463ff;
  --font-num: ui-monospace, "Cascadia Code", "SF Mono", Menlo, Consolas, monospace;
  --display-weight: 650;
  --display-tracking: -0.03em;
  --font-label: var(--font-num);
  --radius: 6px;
  --radius-lg: 8px;
  --shadow: none;
  --title-rule: 1px solid var(--text);
  --title-pad: 12px;
  --press: scale(0.98);
}
[data-theme="paper"] {
  --page: #f3ede2;
  --surface: #fbf7ef;
  --sunken: #e9e1d2;
  --text: #26211b;
  --muted: #5f5548;
  --line: #ddd2bf;
  --edge: #857968;
  --accent: #8c2f23;
  --btn-bg: #8c2f23;
  --on-accent: #fff8ee;
  --accent-ink: #8c2f23;
  --accent-soft: #f0ddd4;
  --good: #36612e;
  --bad: #a3271b;
  --focus: #1f5fae;
  --font-display: "Iowan Old Style", "Palatino Linotype", Palatino, "URW Palladio L", Georgia, serif;
  --display-weight: 600;
  --display-tracking: -0.01em;
  --font-num: var(--font-display);
  --radius: 3px;
  --radius-lg: 4px;
  --title-rule: 3px double var(--edge);
  --title-pad: 12px;
  --shadow: 0 1px 0 rgb(60 40 10 / 0.08);
}
[data-theme="bold"] {
  --page: #fff3c4;
  --surface: #ffffff;
  --sunken: #ffe27a;
  --text: #111111;
  --muted: #4a4636;
  --line: #111111;
  --edge: #111111;
  --accent: #5b2bff;
  --btn-bg: #5b2bff;
  --on-accent: #ffffff;
  --accent-ink: #4a1fe0;
  --accent-soft: #e7dfff;
  --good: #0b6b3a;
  --bad: #c01f1f;
  --focus: #c93600;
  --font-display: Bahnschrift, "DIN Alternate", "Franklin Gothic Medium", "Arial Narrow", system-ui, sans-serif;
  --display-weight: 800;
  --display-tracking: -0.01em;
  --radius: 12px;
  --radius-lg: 16px;
  --border: 2px;
  --shadow: 4px 4px 0 var(--line);
  --btn-edge: var(--line);
  --btn-shadow: 3px 3px 0 var(--line);
  --press: translate(2px, 2px);
}
@media (prefers-color-scheme: dark) {
  :root {
    --page: #12161a;
    --surface: #1a2025;
    --sunken: #0b0e11;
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
  [data-theme="calm"] {
    --page: #171a17;
    --surface: #20241f;
    --sunken: #111411;
    --text: #edeee6;
    --muted: #a9ad9c;
    --line: #323830;
    --edge: #7a8172;
    --accent: #8fcfa9;
    --btn-bg: #8fcfa9;
    --on-accent: #10261a;
    --accent-ink: #a5dcbb;
    --accent-soft: #223528;
    --good: #a5dcbb;
    --bad: #f0a090;
    --focus: #f2c078;
  }
  [data-theme="ledger"] {
    --page: #0a0a0b;
    --surface: #131315;
    --sunken: #050506;
    --text: #f5f5f6;
    --muted: #a1a3a9;
    --line: #27272b;
    --edge: #74767d;
    --accent: #f5f5f6;
    --btn-bg: #f5f5f6;
    --on-accent: #0a0a0b;
    --accent-ink: #5fd699;
    --accent-soft: #12261c;
    --good: #5fd699;
    --bad: #ff8a80;
    --focus: #7aa7ff;
  }
  [data-theme="paper"] {
    --page: #1a1714;
    --surface: #23201b;
    --sunken: #131110;
    --text: #efe8dc;
    --muted: #b1a696;
    --line: #37322a;
    --edge: #81776a;
    --accent: #e59a86;
    --btn-bg: #e59a86;
    --on-accent: #2b100b;
    --accent-ink: #f0ae9c;
    --accent-soft: #3a231e;
    --good: #a3cf98;
    --bad: #ff9a8c;
    --focus: #8fbaf0;
  }
  [data-theme="bold"] {
    --page: #121212;
    --surface: #1c1c1c;
    --sunken: #000000;
    --text: #fffbe8;
    --muted: #c2bda6;
    --line: #fffbe8;
    --edge: #fffbe8;
    --accent: #ffd91a;
    --btn-bg: #ffd91a;
    --on-accent: #111111;
    --accent-ink: #ffe04d;
    --accent-soft: #3a3200;
    --good: #6fe0a0;
    --bad: #ff8a7a;
    --focus: #9d85ff;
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
body {
  margin: 0;
  font: 16px/1.5 var(--font);
  color: var(--text);
  background: var(--page);
  -webkit-text-size-adjust: 100%;
}
main {
  max-width: 560px;
  margin: 0 auto;
  padding: var(--s5) var(--s4) var(--s6);
}
h1,
h2,
h3 {
  font-family: var(--font-display);
  font-weight: var(--display-weight);
  letter-spacing: var(--display-tracking);
  line-height: 1.15;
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
.card > :where(:first-child) {
  margin-top: 0;
}
.card > :where(:last-child) {
  margin-bottom: 0;
}

/* forms. The rules sit inside :where(), so one class of the app's own is enough to change a field. */
label {
  display: block;
  font-family: var(--font-label);
  font-weight: 600;
  font-size: 0.9rem;
  margin: var(--s3) 0 var(--s1);
}
/* a label beside a tick box or a field, on the same line */
:where(.item, .row) > label {
  margin: 0;
  font: inherit;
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
input[type="range"] {
  width: 100%;
  accent-color: var(--accent);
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
button:where(:not(:disabled)):active {
  transform: var(--press);
  box-shadow: none;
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
  background: var(--btn-bg);
  border-color: var(--btn-edge);
  color: var(--on-accent);
  box-shadow: none;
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
  border-bottom: 1px solid var(--line);
}
.item:last-child {
  border-bottom: 0;
}
.item.done > :where(.grow, label):not(button) {
  color: var(--muted);
  text-decoration: line-through;
}
.badge {
  display: inline-flex;
  align-items: center;
  padding: 2px var(--s2);
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  font-size: 0.8rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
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
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
@media (prefers-reduced-motion: reduce) {
  * {
    transition: none !important;
    animation: none !important;
  }
}
`;
