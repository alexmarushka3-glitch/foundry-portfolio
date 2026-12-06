// The design base for the apps the agents build: one stylesheet with colour, type and spacing tokens, a set of
// ready-made components, and four themes. It is written by hand, by Alex and Claude, not by the agents, and no
// code in it comes from a component library: the themes "night", "sweet" and "receipt" and several components
// (segmented control, switch, ring gauge, week dots, status pills, flip card, number stepper, tabs) follow
// references Alex chose on 21st.dev and godly.website, by name and idea only. Fonts are the visitor's own system
// fonts: the preview's security policy blocks every web font. Checked by tests/starterBase.test.ts (every theme
// has every colour, light and dark, with readable contrast). Browser and server safe.
// Size: about 19 KB. The kit's 16,000-byte limit is for files the agents write (lib/pipeline/workspace.ts), and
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
      "fitness, steps, sleep, timers, counters: a watch face, black with one bright colour and round heavy numbers",
  },
  {
    name: "sweet",
    suits:
      "habits, moods, journals, games, anything playful: candy pink, round shapes, chunky buttons that squish",
  },
  {
    name: "receipt",
    suits:
      "money, bills, tips, budgets, lists, notes: a till receipt, typewriter type, dashed rules, torn paper edge",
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
  color-scheme: light dark;
}
/* night: a watch face. Black, one bright colour, round heavy numbers. Dark whatever the device says. */
[data-theme="night"] {
  --page: #000000;
  --surface: #1c1c1e;
  --sunken: #2c2c2e;
  --text: #ffffff;
  --muted: #a1a1a6;
  --line: #2c2c2e;
  --edge: #77777d;
  --accent: #a8f000;
  --btn-bg: #a8f000;
  --on-accent: #0a1400;
  --accent-ink: #b9f73e;
  --accent-soft: #1f2b00;
  --good: #30d158;
  --bad: #ff5a50;
  --focus: #0a84ff;
  --font: ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", Quicksand, "Arial Rounded MT Bold", system-ui, sans-serif;
  --display-weight: 800;
  --display-tracking: -0.01em;
  --radius: 14px;
  --radius-lg: 26px;
  --radius-btn: 999px;
  --shadow: none;
  --pad: 20px;
  color-scheme: dark;
}
/* sweet: candy colours and chunky buttons that squish when pressed */
[data-theme="sweet"] {
  --page: #fff1f5;
  --surface: #ffffff;
  --sunken: #ffe1ea;
  --text: #4a1d35;
  --muted: #8a4a68;
  --line: #ffd0de;
  --edge: #b8648a;
  --accent: #d6336c;
  --btn-bg: #d6336c;
  --on-accent: #ffffff;
  --accent-ink: #b3245a;
  --accent-soft: #ffdbe7;
  --good: #1f7a4d;
  --bad: #c0262d;
  --focus: #7c3aed;
  --font: ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", Quicksand, "Arial Rounded MT Bold", system-ui, sans-serif;
  --display-weight: 800;
  --display-tracking: -0.01em;
  --radius: 16px;
  --radius-lg: 26px;
  --radius-btn: 999px;
  --border: 2px;
  --shadow: 0 6px 0 var(--line);
  --btn-edge: var(--accent-ink);
  --btn-shadow: 0 4px 0 var(--accent-ink);
  --pad: 20px;
  --press: translateY(4px);
}
/* receipt: a till receipt. Typewriter type, dashed rules, capitals, a torn lower edge on every card. */
[data-theme="receipt"] {
  --page: #e7e3da;
  --surface: #fffdf6;
  --sunken: #efeadd;
  --text: #1a1a1a;
  --muted: #57534a;
  --line: #c9c2b0;
  --edge: #7d776a;
  --accent: #1a1a1a;
  --btn-bg: #1a1a1a;
  --on-accent: #fffdf6;
  --accent-ink: #1a1a1a;
  --accent-soft: #efeadd;
  --good: #1e6b3a;
  --bad: #b3261e;
  --focus: #2456d6;
  --font: ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, "Courier New", monospace;
  --display-weight: 700;
  --display-tracking: 0em;
  --caps: uppercase;
  --radius: 0px;
  --radius-lg: 0px;
  --rule: 1px dashed var(--edge);
  --shadow: none;
  --title-rule: 1px dashed var(--edge);
  --title-pad: 12px;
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
  [data-theme="night"] {
    --page: #000000;
    --surface: #1c1c1e;
    --sunken: #2c2c2e;
    --text: #ffffff;
    --muted: #a1a1a6;
    --line: #2c2c2e;
    --edge: #77777d;
    --accent: #a8f000;
    --btn-bg: #a8f000;
    --on-accent: #0a1400;
    --accent-ink: #b9f73e;
    --accent-soft: #1f2b00;
    --good: #30d158;
    --bad: #ff5a50;
    --focus: #0a84ff;
  }
  [data-theme="sweet"] {
    --page: #24121b;
    --surface: #321a26;
    --sunken: #1a0c13;
    --text: #ffeaf2;
    --muted: #d6a3ba;
    --line: #4a2a3a;
    --edge: #a87a90;
    --accent: #ff7aa8;
    --btn-bg: #ff7aa8;
    --on-accent: #3d0f26;
    --accent-ink: #ff9dbf;
    --accent-soft: #4a1f33;
    --good: #7fdcaa;
    --bad: #ff9a9a;
    --focus: #c4a5ff;
  }
  [data-theme="receipt"] {
    --page: #121110;
    --surface: #1f1d19;
    --sunken: #151310;
    --text: #f3efe4;
    --muted: #b5ae9e;
    --line: #3a372f;
    --edge: #837d6f;
    --accent: #f3efe4;
    --btn-bg: #f3efe4;
    --on-accent: #1a1a1a;
    --accent-ink: #f3efe4;
    --accent-soft: #2e2b25;
    --good: #86d6a0;
    --bad: #ff9388;
    --focus: #8fb0ff;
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
/* receipt: a card is a strip of paper with a torn lower edge */
[data-theme="receipt"] .card {
  border: 0;
  padding-bottom: calc(var(--pad) + 10px);
  -webkit-mask: conic-gradient(from -45deg at bottom, transparent, black 1deg 89deg, transparent 90deg) 50% / 16px 100%;
  mask: conic-gradient(from -45deg at bottom, transparent, black 1deg 89deg, transparent 90deg) 50% / 16px 100%;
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
  background: var(--accent);
  color: var(--on-accent);
  font-weight: 600;
  text-transform: var(--caps);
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
  background: var(--accent);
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
  border-bottom: var(--rule);
}
.item:last-child {
  border-bottom: 0;
}
.item.done > :where(.grow, label):not(button) {
  color: var(--muted);
  text-decoration: line-through;
}
/* badges and status pills: add .good, .bad or .quiet for a mood, and .dot for a leading dot */
.badge,
.pill {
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
:where(.badge, .pill).good {
  background: color-mix(in srgb, var(--good) 14%, var(--surface));
  color: var(--good);
}
:where(.badge, .pill).bad {
  background: color-mix(in srgb, var(--bad) 14%, var(--surface));
  color: var(--bad);
}
:where(.badge, .pill).quiet {
  background: var(--sunken);
  color: var(--muted);
}
:where(.badge, .pill).dot::before {
  content: "";
  width: 0.5em;
  height: 0.5em;
  margin-right: 0.45em;
  border-radius: 50%;
  background: currentColor;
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
   buttons; the picked one has aria-pressed="true" */
.segmented {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border: var(--border) solid var(--line);
  border-radius: var(--radius-btn);
  background: var(--sunken);
}
.segmented > button {
  min-height: 36px;
  padding: var(--s1) var(--s3);
  border-color: transparent;
  box-shadow: none;
  background: transparent;
  color: var(--muted);
}
.segmented > button:where([aria-pressed="true"]) {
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
  transition: background-color 150ms var(--ease);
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
  transition: transform 150ms var(--ease);
}
input.switch:checked {
  background: var(--accent);
}
input.switch:checked::before {
  transform: translateX(18px);
}

/* ring gauge: <div class="ring" role="img" aria-label="60% done" style="--value: 60"> with a number
   (strong) and a small label (span) inside; --value goes from 0 to 100 */
.ring {
  position: relative;
  display: grid;
  place-content: center;
  justify-items: center;
  width: 148px;
  max-width: 100%;
  aspect-ratio: 1;
  text-align: center;
}
.ring::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: conic-gradient(var(--accent) calc(var(--value) * 1%), var(--sunken) 0);
  -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 14px), black calc(100% - 13px));
  mask: radial-gradient(farthest-side, transparent calc(100% - 14px), black calc(100% - 13px));
}
.ring > :where(strong, b, output) {
  font-family: var(--font-num);
  font-size: 1.9rem;
  font-weight: var(--display-weight);
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
}
.ring > :where(span, small) {
  color: var(--muted);
  font-size: 0.8rem;
}

/* week dots: <ol class="week"> with seven <li>; .done fills a day's dot, .today rings it */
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
  width: 28px;
  height: 28px;
  border: var(--border) solid var(--line);
  border-radius: 50%;
  background: var(--sunken);
}
.week > li.done::before {
  border-color: var(--accent);
  background: var(--accent);
}
.week > li.today {
  color: var(--text);
}
.week > li.today::before {
  outline: 2px solid var(--accent-ink);
  outline-offset: 2px;
}

/* flip card: <div class="flip"><div class="flip-faces"> front, then back </div></div>; .flipped on .flip turns it */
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

/* number stepper: <div class="stepper"> minus button, a text box, plus button </div> */
.stepper {
  display: inline-flex;
  align-items: stretch;
  overflow: hidden;
  border: var(--border) solid var(--edge);
  border-radius: var(--radius-btn);
  background: var(--surface);
}
.stepper > button {
  min-width: 44px;
  padding: 0;
  border: 0;
  border-radius: 0;
  box-shadow: none;
  background: transparent;
  color: var(--text);
  font-size: 1.25rem;
}
.stepper > input {
  width: 5ch;
  min-height: 44px;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  text-align: center;
  font-family: var(--font-num);
  font-variant-numeric: tabular-nums;
}

/* tabs: <div class="tabs" role="tablist"> with buttons (role="tab"); the open one has aria-selected="true" */
.tabs {
  display: flex;
  gap: var(--s4);
  overflow-x: auto;
  margin: 0 0 var(--s4);
  border-bottom: var(--rule);
}
.tabs > button {
  flex: none;
  padding: var(--s2) 0;
  border: 0;
  border-bottom: 3px solid transparent;
  border-radius: 0;
  box-shadow: none;
  background: transparent;
  color: var(--muted);
}
.tabs > button:where([aria-selected="true"]) {
  border-bottom-color: var(--accent);
  color: var(--text);
}
/* inside a clipped box the focus ring is drawn inwards, or it would be cut off */
:where(.stepper, .tabs) > :focus-visible {
  outline-offset: -3px;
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
