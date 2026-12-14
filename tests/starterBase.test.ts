import { describe, expect, it } from "vitest";
import { bundleApp } from "@/lib/bundle";
import { BASE_CSS, COLOR_TOKENS, DEFAULT_THEME, KIT_THEMES } from "@/lib/starterBase";

// The design base for the apps the agents will build: tokens and components in one stylesheet the agents cannot
// change. One look, "night" (Alex's choice on Dec 6, 2026); the Foundry site's own look is kept as a spare.
// These checks need no browser. Rewritten on Dec 6, 2026 when the "sweet" and "receipt" looks were removed:
// their tests went with them, and the checks that still apply were kept.

const code = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
const DARK = "@media (prefers-color-scheme: dark) {";
const darkStart = code.indexOf(DARK);
const darkEnd = code.indexOf("\n}", darkStart);
const light = code.slice(0, darkStart);
const dark = code.slice(darkStart + DARK.length, darkEnd);
/** Everything after the token blocks: the rules that draw things. */
const components = code.slice(code.indexOf("*,", darkEnd));

/** The custom properties a block sets, for example block(light, ":root"). */
function block(css: string, selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const found = new RegExp(`(?:^|[}\\n])\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (!found) return {};
  return Object.fromEntries(
    [...found[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [
      name,
      value.trim(),
    ]),
  );
}
const SPARE = '[data-theme="foundry"]';
type Look = (typeof KIT_THEMES)[number]["name"];

/** What a page with this look and colour scheme ends up with, following the cascade's order. */
function resolved(look: Look, scheme: "light" | "dark"): Record<string, string> {
  const base = block(light, ":root");
  if (look === "night") return base; // the same in both: it has no dark block
  const spare = { ...base, ...block(light, SPARE) };
  return scheme === "light" ? spare : { ...spare, ...block(dark, SPARE) };
}
const CASES: [Look, "light" | "dark"][] = [
  ["night", "light"],
  ["night", "dark"],
  ["foundry", "light"],
  ["foundry", "dark"],
];

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/** color-mix(in srgb, a share, b): each channel is that share of a and the rest of b. */
function mix(a: string, b: string, share: number): string {
  return (
    "#" +
    [1, 3, 5]
      .map((i) =>
        Math.round(
          parseInt(a.slice(i, i + 2), 16) * share + parseInt(b.slice(i, i + 2), 16) * (1 - share),
        )
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

describe("the starter kit's design base", () => {
  it("stays small next to the 128 KB a shared app may weigh, and loads nothing from outside", () => {
    // The 16,000-byte limit in lib/pipeline/workspace.ts is for files the agents write; this is not one of them.
    // 32,000 leaves the app itself 96 KB of the 128 KB (lib/share.ts). (28,000 until Dec 6, 2026: raised with
    // Alex's OK, for the fixes a review asked for.)
    expect(new TextEncoder().encode(BASE_CSS).length).toBeLessThan(32_000);
    expect(BASE_CSS).not.toMatch(/@import|@font-face|url\(|https?:|<\/style/i);
  });

  it("has one look for every app, night, and keeps the site's own look only as a spare", () => {
    expect(DEFAULT_THEME).toBe("night");
    expect(KIT_THEMES.map((t) => t.name)).toEqual(["night", "foundry"]);
    expect(KIT_THEMES[1].suits).toMatch(/spare, not offered to the agents/);
    // night is what a page gets with no attribute: it lives on :root, and the only named look is the spare
    const named = [...code.matchAll(/\[data-theme="([\w-]+)"\]/g)].map(([, name]) => name);
    expect([...new Set(named)]).toEqual(["foundry"]);
    expect(code).not.toMatch(/sweet|receipt/);
  });

  it("keeps night dark on every device: all its colours on :root, and no dark-mode block of its own", () => {
    const root = block(light, ":root");
    for (const token of COLOR_TOKENS) {
      expect(root[token], `night ${token}`).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(light).toMatch(/:root \{[^}]*color-scheme: dark;/);
    // nothing in the dark block touches :root, so a device in light mode and one in dark mode get the same page
    expect(dark).not.toMatch(/:root/);
    expect(luminance(root["--page"])).toBeLessThan(0.01);
  });

  it("gives the spare look every colour, as a hex value, in light and in dark", () => {
    expect(darkStart, "a dark block").toBeGreaterThan(0);
    for (const [scheme, css] of [
      ["light", light],
      ["dark", dark],
    ] as const) {
      // its own block, not what it inherits: night's colours on :root must never show through
      const own = block(css, SPARE);
      for (const token of COLOR_TOKENS) {
        expect(own[token], `foundry ${scheme} ${token}`).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
    expect(light).toMatch(/\[data-theme="foundry"\] \{[^}]*color-scheme: light dark;/);
    // the shapes and effects that belong to night are set back for the spare
    const spare = block(light, SPARE);
    for (const token of [
      "--page-art",
      "--card",
      "--radius",
      "--radius-btn",
      "--shadow",
      "--ring-glow",
    ]) {
      expect(spare[token], `foundry sets ${token}`).toBeTruthy();
    }
  });

  it("keeps text, buttons, borders and the focus ring readable, in night and in the spare", () => {
    const pairs: [string, string, number][] = [
      ["--text", "--page", 7],
      ["--text", "--surface", 7],
      ["--text", "--sunken", 7],
      ["--muted", "--page", 4.5],
      ["--muted", "--surface", 4.5],
      ["--muted", "--sunken", 4.5],
      ["--on-accent", "--accent", 4.5],
      ["--on-accent", "--btn-bg", 4.5],
      ["--accent-ink", "--surface", 4.5],
      ["--accent-ink", "--page", 4.5],
      ["--accent-ink", "--accent-soft", 4.5],
      ["--text", "--accent-soft", 7],
      ["--good", "--surface", 4.5],
      ["--bad", "--surface", 4.5],
      ["--info", "--surface", 4.5],
      ["--new", "--surface", 4.5],
      ["--good", "--page", 4.5],
      ["--bad", "--page", 4.5],
      // a picked chip and a picked segment are the text colour with the surface colour on it
      ["--surface", "--text", 7],
      // things that are not text need 3 to 1 against what they sit on
      ["--edge", "--surface", 3],
      ["--edge", "--page", 3],
      ["--accent", "--surface", 3],
      ["--accent", "--page", 3],
      ["--btn-bg", "--page", 1.8], // the spare's amber button, as on the site itself; night's is near white
      ["--focus", "--surface", 3],
      ["--focus", "--page", 3],
    ];
    const failures: string[] = [];
    for (const [look, scheme] of CASES) {
      const tokens = resolved(look, scheme);
      for (const [front, back, least] of pairs) {
        const ratio = contrast(tokens[front], tokens[back]);
        if (ratio < least) {
          failures.push(
            `${look} ${scheme}: ${front} ${tokens[front]} on ${back} ${tokens[back]} is ${ratio.toFixed(2)}, needs ${least}`,
          );
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it("keeps the mood pills and the answered quiz buttons readable on their tinted backgrounds", () => {
    for (const mood of ["good", "bad", "info", "new"]) {
      expect(components, mood).toContain(
        `:where(.badge, .pill).${mood} {\n  background: color-mix(in srgb, var(--${mood}) 12%, var(--surface));\n  color: var(--${mood});`,
      );
    }
    for (const mood of ["good", "bad"]) {
      expect(components, mood).toMatch(
        new RegExp(
          `\\.choice\\.${mood} \\{[^}]*background: color-mix\\(in srgb, var\\(--${mood}\\) 12%, var\\(--surface\\)\\);[^}]*color: var\\(--${mood}\\);`,
        ),
      );
    }
    const failures: string[] = [];
    for (const [look, scheme] of CASES) {
      const tokens = resolved(look, scheme);
      for (const mood of ["--good", "--bad", "--info", "--new"]) {
        const ratio = contrast(tokens[mood], mix(tokens[mood], tokens["--surface"], 0.12));
        if (ratio < 4.5) failures.push(`${look} ${scheme} ${mood}: ${ratio.toFixed(2)}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it("keeps night's words readable on the sky, and on a card the sky shows through", () => {
    const night = resolved("night", "light");
    const sky = [...night["--page-art"].matchAll(/#[0-9a-f]{6}/g)].map(([hex]) => hex);
    expect(sky.length).toBeGreaterThanOrEqual(4);
    expect(sky.at(-1)).toBe(night["--page"]); // the sky ends in the page colour, with no visible edge
    // a card is the surface colour at 64%, with whatever is behind it for the rest
    expect(night["--card"]).toBe("color-mix(in srgb, var(--surface) 64%, transparent)");
    for (const colour of sky) {
      expect(contrast(night["--text"], colour), `text on ${colour}`).toBeGreaterThanOrEqual(7);
      expect(contrast(night["--muted"], colour), `muted on ${colour}`).toBeGreaterThanOrEqual(4.5);
      // a text box, a chip or an error message can sit straight on the sky (the hero is there by design)
      expect(contrast(night["--edge"], colour), `edge on ${colour}`).toBeGreaterThanOrEqual(3);
      expect(contrast(night["--bad"], colour), `bad on ${colour}`).toBeGreaterThanOrEqual(4.5);
      const card = mix(night["--surface"], colour, 0.64);
      expect(
        contrast(night["--text"], card),
        `text on a card over ${colour}`,
      ).toBeGreaterThanOrEqual(7);
      expect(
        contrast(night["--muted"], card),
        `muted on a card over ${colour}`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(night["--accent-ink"], card),
        `accent on a card over ${colour}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
    expect(components).toMatch(
      /\nbody \{[^}]*background: var\(--page-art\) no-repeat, var\(--page\);/,
    );
    expect(components).toMatch(
      // No blur behind the cards: the sky is a smooth gradient, so a blur would show nothing, and it would make
      // each card a box of its own for fixed children and cost speed on phones (see the check below).
      /\n\.card \{[^}]*background: var\(--card\);/,
    );
    // the page is at least as tall as the window, so the sky never ends in a step on a short page
    expect(components).toMatch(/\nhtml \{\s*min-height: 100%;\s*\}/);
    // the spare has no sky and solid cards
    expect(resolved("foundry", "light")["--page-art"]).toBe("none");
    expect(resolved("foundry", "light")["--card"]).toBe("var(--surface)");
  });

  it("lets the tracks of gauges, bars and tabs be seen on the page as well as on a card", () => {
    // --sunken is the track colour. It needs no text contrast, but it must not vanish into what it sits on.
    const failures: string[] = [];
    for (const [look, scheme] of CASES) {
      const tokens = resolved(look, scheme);
      for (const back of ["--page", "--surface"]) {
        const ratio = contrast(tokens["--sunken"], tokens[back]);
        if (ratio < 1.12)
          failures.push(`${look} ${scheme}: --sunken on ${back} is ${ratio.toFixed(2)}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it("uses only its own tokens for colour in the components, and defines every token it uses", () => {
    expect(components.length).toBeGreaterThan(5000);
    expect(components).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i);
    const defined = new Set(Object.keys(block(light, ":root")));
    // --ring-value is registered with @property instead, so that the gauge can sweep to a new value
    expect(code).toMatch(
      /@property --ring-value \{\s*syntax: "<number>";\s*inherits: true;\s*initial-value: 0;\s*\}/,
    );
    defined.add("--ring-value");
    const used = new Set([...code.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]));
    expect(used.size).toBeGreaterThan(25);
    expect([...used].filter((token) => !defined.has(token))).toEqual([]);
    // and the spare only sets tokens that exist
    for (const token of Object.keys(block(light, SPARE))) {
      expect(defined.has(token), `foundry sets ${token}`).toBe(true);
    }
  });

  it("has the building blocks the brief names, and the states that make them feel finished", () => {
    for (const selector of [
      "button",
      "button:where(.quiet)",
      "button:where(.danger)",
      "button:where(.icon)",
      "button:where(.choice)",
      "button:disabled",
      ".hero",
      ".card",
      ".stat",
      ".display",
      ".line",
      ".line.total",
      ".chip",
      '.chip:where([aria-pressed="true"])',
      ".list",
      ".item",
      ".badge",
      ".pill",
      ".face::before",
      ".empty",
      ".hint",
      ".message",
      "progress",
      '[aria-invalid="true"]',
      ".sr-only",
      ".segmented",
      '.segmented > button:where([aria-pressed="true"])',
      "input.switch",
      "input.switch:checked",
      ".ring",
      ".ring:where(.half)",
      ".week",
      ".week > li.done::before",
      ".flip",
      ".flip.flipped > .flip-faces",
      ".stepper",
      ".tabs",
      '.tabs > button:where([aria-selected="true"])',
    ]) {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      expect(code, selector).toMatch(new RegExp(`(^|[\\s,}])${escaped}[\\s,:{]`, "m"));
    }
    expect(code).toMatch(/:focus-visible/);
    expect(code).toMatch(/@media \(hover: hover\)/);
    expect(code).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(code).toMatch(/font-variant-numeric:\s*tabular-nums/);
    // buttons and inputs are big enough to tap
    expect(code).toMatch(/min-height:\s*44px/);
  });

  it("lets an app's own one-class rule win: the kit's element and variant rules carry no extra weight", () => {
    // the variants of a button weigh no more than a button
    for (const variant of ["quiet", "danger", "small", "wide", "icon", "choice"]) {
      expect(code, variant).toContain(`\nbutton:where(.${variant}) {`);
    }
    expect(code).not.toMatch(/\nbutton\.(quiet|danger|small|wide|chip|icon|choice)\b/);
    // text boxes are picked out without adding weight, and buttons made with <input> are left alone
    const boxes = code.match(/\ninput:where\(:not\(([^)]*)\)\),/);
    expect(boxes, "a text-box rule wrapped in :where()").toBeTruthy();
    for (const type of [
      "checkbox",
      "radio",
      "range",
      "submit",
      "button",
      "reset",
      "file",
      "color",
    ]) {
      expect(boxes![1], type).toContain(`[type="${type}"]`);
    }
    expect(code).not.toMatch(/\ninput:not\(/);
    // a text box in a row, and a card's first and last child, weigh one class
    expect(code).toContain("\n.row > :where(input:not(");
    expect(code).toContain("\n.card > :where(:first-child) {");
    expect(code).toContain("\n.card > :where(:last-child) {");
    // nothing is forced, except switching motion off and the hidden attribute
    // (the motion rule names the pseudo-elements too: a bare * does not reach ::before, where the switch's
    // thumb moves)
    const forced = [...code.matchAll(/([^{}]+)\{[^{}]*!important[^{}]*\}/g)].map(([, s]) =>
      s.trim().replace(/\s+/g, " "),
    );
    expect(forced.sort()).toEqual(["*, *::before, *::after", "[hidden]"]);
  });

  it("keeps the hidden attribute working on everything it gives a display to", () => {
    expect(code).toMatch(/\[hidden\] \{\s*display: none !important;\s*\}/);
  });

  it("keeps the picked chip readable under the mouse, and shows a hover on the main button", () => {
    // hovering must not repaint the picked chip's background under its text
    const hover = code.match(/\.chip:where\(:not\(([^{]*)\)\):hover \{/);
    expect(hover, "a chip hover rule").toBeTruthy();
    expect(hover![1]).toContain('[aria-pressed="true"]');
    expect(hover![1]).toContain(":disabled");
    // opacity, not brightness: brightness does nothing to a near-white button, which night's is
    const main = code.match(/\n {2}button:where\(:not\(:disabled\)\):hover \{([^}]*)\}/);
    expect(main, "a button hover rule").toBeTruthy();
    expect(main![1]).toMatch(/opacity:\s*0\.\d+/);
    expect(code).not.toMatch(/filter:\s*brightness/);
  });

  it("shows placeholders at full strength: the muted colour is the one checked for contrast", () => {
    const rule = code.match(/::placeholder \{([^}]*)\}/);
    expect(rule![1]).toMatch(/color:\s*var\(--muted\)/);
    expect(rule![1]).toMatch(/opacity:\s*1;/);
  });

  it("styles a stat by what its parts are, not by how many there are, and makes it large in the hero", () => {
    expect(code).toContain("\n.stat > :where(span, small) {");
    expect(code).toContain("\n.stat > :where(strong, b, output) {");
    expect(code).not.toMatch(/\.stat > :(first|last)-child/);
    expect(code).toMatch(
      /\n:where\(\.hero\) \.stat > :where\(strong, b, output\) \{\s*font-size: clamp\(3\.2rem,/,
    );
  });

  it("draws its own tick boxes and radio buttons, big enough to hit, in the look's colours", () => {
    const box = /\ninput:where\(\[type="checkbox"\], \[type="radio"\]\) \{([^}]*)\}/.exec(code);
    expect(box, "a rule for tick boxes and radio buttons").toBeTruthy();
    expect(box![1]).toMatch(/appearance: none;/);
    expect(box![1]).toMatch(/width: 26px;\s*height: 26px;/);
    expect(box![1]).toMatch(/border: 2px solid var\(--edge\);/);
    // ticked: the button colour, with the tick in the colour that is readable on it
    expect(code).toMatch(
      /\ninput:where\(\[type="checkbox"\], \[type="radio"\]\):checked \{\s*border-color: var\(--btn-bg\);\s*background: var\(--btn-bg\);/,
    );
    expect(code).toMatch(/\ninput:where\(\[type="checkbox"\]\)::before \{[^}]*var\(--on-accent\)/);
    expect(code).toMatch(
      /\ninput:where\(\[type="radio"\]\)::before \{[^}]*background: var\(--on-accent\);/,
    );
    // all inside :where(), so a switch (input.switch) and an app's own class can restyle them
    expect(code).not.toMatch(/\ninput\[type="(checkbox|radio)"\]/);
    expect(code).toMatch(/\n:where\(\.item, \.row\) > label \{[^}]*margin:\s*0/);
    // only the item's own text is struck through when done, never a button in it
    expect(code).toContain("\n.item.done > :where(.grow, label):not(button) {");
  });

  // Review of an earlier version, which animated each child of main with a delay: a panel shown later waited up
  // to 250ms invisible, an app that redraws main blinked on every change, and every block kept its own layer.
  // The page comes in once, as one piece. A stagger needs a script to say "the page has loaded", so it waits
  // for the kit's script.
  it("brings the page in once when it opens: main itself, never its children, and not for reduced motion", () => {
    const main = /\nmain \{([^}]*)\}/.exec(code)![1];
    // "backwards": nothing of the animation is left on the element once it has run
    expect(main).toMatch(/animation: rise 420ms var\(--ease\) backwards;/);
    expect(code).toMatch(
      /@keyframes rise \{\s*from \{\s*opacity: 0;\s*transform: translateY\(8px\);\s*\}\s*\}/,
    );
    expect(code).not.toMatch(/main > [^{]*\{[^}]*animation/);
    expect(code).not.toMatch(/animation-delay/);
    expect(code).not.toMatch(/animation:[^;]*\bboth\b/);
    const reduced = code.slice(code.lastIndexOf("@media (prefers-reduced-motion: reduce) {"));
    expect(reduced).toMatch(/animation: none !important;/);
  });

  it("draws the gauge from one element: no drawing to write, a sweep to each new value, nothing at zero", () => {
    // no svg parts are styled any more: an agent writes a div, a number and a label
    expect(components).not.toMatch(/\bcircle \+|\bpath \+|\bstop\b|> svg/);
    const ring = /\n\.ring \{([^}]*\([^)]*\)[^}]*)\}/.exec(code)![1];
    expect(ring).toMatch(/transition: --ring-value 700ms var\(--ease\);/); // needs the @property above
    expect(ring).toMatch(/filter: drop-shadow\(var\(--ring-glow\)\);/);
    expect(ring).toMatch(/var\(--sunken\)/); // the track
    const bar = /\n\.ring::before \{([\s\S]*?)\n\}/.exec(code)![1];
    // the bar fades along its length and stops at the value
    expect(bar).toMatch(
      /conic-gradient\(var\(--accent-ink\), var\(--accent\) calc\(min\(max\(var\(--ring-value\), 0\), 100\) \* 1%\), transparent 0\)/,
    );
    // (not the rule the two share, which is written ".ring::before,\n.ring::after {")
    const end = /[^,]\n\.ring::after \{([\s\S]*?)\n\}/.exec(code)![1];
    expect(end).toMatch(/transform: rotate\(calc\(min\(var\(--ring-value\), 100\) \* 3\.6deg\)\);/);
    // both round ends have no size at 0, so an empty gauge shows only its track
    for (const part of [bar, end]) {
      expect(part).toMatch(/circle calc\(min\(var\(--ring-value\), 1\) \* var\(--ring-w\) \/ 2\)/);
    }
    // the half gauge sweeps half a turn for the same 0 to 100
    const half = /\n\.ring:where\(\.half\)::before \{([\s\S]*?)\n\}/.exec(code)![1];
    expect(half).toMatch(
      /conic-gradient\(from 270deg at [^,]+, var\(--accent-ink\), var\(--accent\) calc\(min\(max\(var\(--ring-value\), 0\), 100\) \* 0\.5%\), transparent 0\)/,
    );
    expect(code).toMatch(
      /\n\.ring:where\(\.half\)::after \{[\s\S]*?transform: rotate\(calc\(min\(var\(--ring-value\), 100\) \* 1\.8deg\)\);/,
    );
    // large in the hero, and the half gauge's number a little smaller so it clears the arc's ends
    expect(code).toMatch(/\n:where\(\.hero\) \.ring:where\(:not\(\.half\)\) \{\s*width: 228px;/);
    expect(code).toMatch(
      /\n:where\(\.hero\) \.ring:where\(\.half\) > :where\(strong, b, output\) \{\s*font-size: 2\.4rem;/,
    );
    // only night glows
    expect(resolved("night", "light")["--ring-glow"]).toContain("var(--accent)");
    expect(resolved("foundry", "light")["--ring-glow"]).toBe("0 0 0 transparent");
  });

  // Both seen in Chrome on Dec 6, 2026, in pictures of the samples: the half gauge's bar was a solid wedge,
  // because its mask stayed black beyond the arc and a half gauge has no round box to clip it; and answered
  // quiz buttons, which are switched off, faded like any disabled button until they were hard to read.
  it("cuts the half gauge's bar to its arc, and keeps answered quiz buttons at full strength", () => {
    const half = /\n\.ring:where\(\.half\)::before \{([\s\S]*?)\n\}/.exec(code)![1];
    const masks = [...half.matchAll(/mask: (radial-gradient\([^;]*\));/g)].map(
      ([, value]) => value,
    );
    expect(masks).toHaveLength(2); // with and without the -webkit- prefix
    for (const mask of masks) {
      // see-through inside the arc, solid across it, see-through again outside it
      expect(mask).toMatch(
        /transparent calc\(100% - var\(--ring-w\) - 1px\), black calc\(100% - var\(--ring-w\)\) calc\(100% - 1px\), transparent\)$/,
      );
    }
    // the track is cut the same way
    expect(code).toMatch(
      /\n\.ring:where\(\.half\) \{[\s\S]*?var\(--sunken\) calc\(100% - var\(--ring-w\)\) calc\(100% - 1px\),\s*transparent\s*\)/,
    );
    expect(code).toMatch(/\nbutton:where\(\.choice\):disabled \{\s*opacity: 1;/);
    // it comes after the rule that dims disabled buttons, or it would lose to it
    expect(code.indexOf("button:where(.choice):disabled {")).toBeGreaterThan(
      code.indexOf("\nbutton:disabled {"),
    );
    expect(code).toMatch(
      /\n\.choice:disabled:where\(:not\(\.good, \.bad\)\) \{\s*color: var\(--muted\);/,
    );
  });

  it("draws the half gauge as true circles at any width, with every measure following its thickness", () => {
    const from = code.indexOf("\n.ring:where(.half) {");
    const half = code.slice(from, code.indexOf("\n.week {", from));
    // "circle": without it a radial gradient is an ellipse as wide as the box, and the arc warps
    expect(half.match(/radial-gradient\(\s*circle farthest-side at/g)).toHaveLength(3); // track and two masks
    expect(half).not.toMatch(/radial-gradient\(\s*farthest-side/);
    // nothing is a bare number of pixels that would stop matching if --ring-w changed
    expect(half).not.toMatch(/\b7px\b/);
    // The box is half a circle as wide as itself, plus half the bar's width below for the round ends, and it
    // keeps that shape as it shrinks: a fixed 240px that could not shrink (what it was) stuck out of a narrow
    // column on a phone. 240px with the gauge's own max-width: 100%, not min(240px, 100%): inside a wrapper
    // that is as wide as its content a percentage counts for nothing, and the gauge shrank to its number.
    expect(half).toMatch(/box-sizing: content-box;\s*width: 240px;\s*aspect-ratio: 2;/);
    expect(code).toMatch(/\n\.ring \{[^}]*max-width: 100%;/);
    expect(half).toMatch(/padding-bottom: calc\(var\(--ring-w\) \/ 2\);/);
    expect(half).not.toMatch(/max-width: none|flex: none|\bheight:/);
    // a row that stretches its children must not pull the box out of that shape
    expect(half).toMatch(/align-self: center;/);
    // the track ends in a round dot at each side, like the bar that runs over it
    expect(
      half.match(
        /radial-gradient\(circle calc\(var\(--ring-w\) \/ 2\) at [^,]+, var\(--sunken\) 96%, transparent\)/g,
      ),
    ).toHaveLength(2);
  });

  // Found by a review on Dec 7, 2026, each seen in Chrome.
  it("keeps a tick box in its line of text, the gauge's turning end inside the gauge, and × at full width", () => {
    // display: grid made a box written inside its label a line of its own, with the words pushed underneath
    expect(code).toMatch(
      /\ninput:where\(\[type="checkbox"\], \[type="radio"\]\) \{[^}]*display: inline-grid;[^}]*vertical-align: middle;/,
    );
    expect(code).toMatch(/\ninput\.switch \{\s*display: inline-block;/);
    // the round end is a box as big as the gauge, turned with the value: its corners stuck out and made a
    // 320px page scroll sideways
    // So the end is a thin hand from the rim to the centre, turned about the centre: it never leaves the gauge.
    // (Not a clip on the gauge: WebKit then cuts the glow, which is a filter on the same element, to a square.)
    expect(code).not.toMatch(/\n\.ring \{[^}]*overflow:/);
    expect(code).toMatch(
      /[^,]\n\.ring::after \{\s*inset: 6px calc\(50% - var\(--ring-w\) \/ 2\) 50%;\s*border-radius: 0;[\s\S]*?transform-origin: 50% 100%;/,
    );
    expect(code).toMatch(
      /\n\.ring:where\(\.half\)::after \{\s*inset: calc\(100% - var\(--ring-w\)\) 50% 0 0;[\s\S]*?transform-origin: 100% 50%;/,
    );
    // a long line of text beside it squeezed × into a narrow oval
    expect(code).toMatch(/\nbutton:where\(\.icon\) \{\s*flex: none;\s*width: 44px;/);
  });

  // Found by a review on Dec 6, 2026.
  it("wraps a long value in the display, marks quiz answers with a sign as well as a colour, and gives × a full-size target", () => {
    expect(code).toMatch(/\n\.display \{[^}]*overflow-wrap: anywhere;/);
    // not by colour alone: high-contrast mode replaces the colours, and some people cannot tell red from green
    expect(code).toMatch(/\n\.choice:where\(\.good, \.bad\)::after \{[^}]*content: "✓";/);
    expect(code).toMatch(/\n\.choice\.bad::after \{\s*content: "✕";/);
    // each sign has a spoken name, written after a plain line for browsers that do not know the form
    expect(code).toMatch(/content: "✓";\s*content: "✓" \/ "right";/);
    expect(code).toMatch(/content: "✕";\s*content: "✕" \/ "wrong";/);
    // the hero lays out a display and a row of pills itself: a sample needs no rules of its own for them
    expect(code).toMatch(/\n:where\(\.hero\) > \.row \{\s*justify-content: center;/);
    expect(code).toMatch(/\n:where\(\.hero\) > \.display \{\s*margin: 0;/);
    expect(code.indexOf("\n:where(.hero) > .display {")).toBeGreaterThan(
      code.indexOf("\n.display {"),
    );
    expect(code).toMatch(/\nbutton:where\(\.icon\) \{[^}]*width: 44px;\s*min-height: 44px;/);
    // a ticked box keeps its own border under the pointer
    expect(code).toMatch(/\n  input:where\(:not\(:checked\)\):hover,/);
    expect(code).not.toMatch(/\n  input:hover,/);
  });

  it("lets a click reach whatever an app puts inside a gauge, and never cuts an amount", () => {
    expect(code).toMatch(/\n\.ring::before,\s*\.ring::after \{[^}]*pointer-events: none;/);
    // an amount takes its own width (so an ordinary one stays on one line) and wraps when it must
    expect(code).toMatch(/\n\.line > :last-child \{[^}]*flex: none;/);
    expect(code).toMatch(/\n\.line > :last-child \{[^}]*overflow-wrap: anywhere;/);
    expect(code).not.toMatch(/\n\.line > :last-child \{[^}]*white-space: nowrap;/);
    expect(code).not.toMatch(/\n\.line > :last-child \{[^}]*overflow: clip;/);
  });

  it("keeps hero and half-gauge rules as light as one class, so an app's own class changes them", () => {
    expect(code).not.toMatch(/\n\.hero [.>]/);
    expect(code).not.toMatch(/\.ring\.half/);
    for (const selector of [
      ":where(.hero) > .week {",
      ":where(.hero) .stat {",
      ":where(.hero) .ring:where(:not(.half)) {",
      ".ring:where(.half) {",
    ]) {
      expect(code, selector).toContain(`\n${selector}`);
    }
  });

  it("says on and off with the system's own colours in high-contrast mode", () => {
    const start = code.indexOf("@media (forced-colors: active) {");
    expect(start, "a forced-colors block").toBeGreaterThan(0);
    const forced = code.slice(start, code.indexOf("\n}", start));
    // a ticked box, a picked radio button and a switch that is on must not look like their off states once
    // the browser has replaced every background colour
    expect(forced).toMatch(
      /input:where\(\[type="checkbox"\], \[type="radio"\]\):checked \{\s*background: Highlight;/,
    );
    // the tick is drawn with borders, which the browser recolours too: name the colour that shows on Highlight
    expect(forced).toMatch(
      /input:where\(\[type="checkbox"\]\)::before \{\s*border-color: HighlightText;/,
    );
    // a done day, a picked chip or segment and the open tab are told apart by their fill alone: same there
    expect(forced).toMatch(
      /\.week > li\.done::before,\s*\.chip:where\(\[aria-pressed="true"\]\),\s*\.segmented > button:where\(\[aria-pressed="true"\]\),\s*\.tabs > button:where\(\[aria-selected="true"\]\) \{[^}]*forced-color-adjust: none;\s*background: Highlight;\s*color: HighlightText;\s*outline-color: CanvasText;/,
    );
    // the glow would be drawn as a pale box behind the gauge's number
    expect(forced).toMatch(/\.ring \{\s*filter: none;/);
    // That mode drops every gradient, and the gauge and the pill faces are drawn with nothing else: they keep
    // their drawing, in the system's colours. Today's dot is a plain fill and gets one too.
    expect(forced).toMatch(/\.ring,\s*\.face::before \{\s*forced-color-adjust: none;/);
    expect(forced).toMatch(
      /\.ring \{[^}]*--sunken: GrayText;\s*--accent: Highlight;\s*--accent-ink: Highlight;\s*--edge: CanvasText;\s*--muted: CanvasText;\s*color: CanvasText;/,
    );
    expect(forced).toMatch(/\.face::before \{\s*color: CanvasText;/);
    expect(forced).toMatch(/\.week > li\.today::after \{\s*background: CanvasText;/);
    expect(forced).toMatch(/input\.switch \{\s*border: 1px solid CanvasText;/);
    expect(forced).toMatch(/input\.switch::before \{\s*background: CanvasText;/);
    expect(forced).toMatch(/input\.switch:checked \{\s*background: Highlight;/);
    expect(forced).toMatch(/input\.switch:checked::before \{\s*background: HighlightText;/);
  });

  it("keeps raw colours out of the tokens, except in shadows and in night's sky", () => {
    const tokens = code.slice(0, code.indexOf("*,", darkEnd));
    const colours = new Set<string>(COLOR_TOKENS);
    const raw = [
      ...tokens.matchAll(/(--[\w-]+)\s*:\s*([^;]*(?:rgb\(|hsl\(|#[0-9a-f]{3,8})[^;]*);/gi),
    ];
    expect(raw.length).toBeGreaterThan(COLOR_TOKENS.length);
    for (const [, token, value] of raw) {
      if (colours.has(token) || token === "--page-art") continue;
      expect(token, `${token}: ${value}`).toMatch(/shadow/);
      // a shadow is a dark tint, never a light colour that would glare in night
      for (const [, channels] of value.matchAll(/rgb\(([^)]*)\)/g)) {
        const [r, g, b] = channels.split("/")[0].trim().split(/\s+/).map(Number);
        expect(Math.max(r, g, b), `${token} ${value}`).toBeLessThan(90);
      }
    }
  });

  it("shows a flip card's new face at once and takes the old one away when the turn is over", () => {
    const faces = /\n\.flip-faces > \* \{([^}]*)\}/.exec(code)![1];
    expect(faces).not.toMatch(/transition/);
    const hidden =
      /\n\.flip:not\(\.flipped\) > \.flip-faces > :last-child,\s*\.flip\.flipped > \.flip-faces > :first-child \{([^}]*)\}/.exec(
        code,
      );
    expect(hidden, "a rule that hides the face turned away").toBeTruthy();
    expect(hidden![1]).toMatch(/visibility: hidden;/);
    // as long as the turn itself
    expect(hidden![1]).toMatch(/transition: visibility 0s linear 450ms;/);
    expect(code).toMatch(/\n\.flip-faces \{[^}]*transition: transform 450ms/);
    // a see-through card would show the other face through itself
    expect(code).toMatch(/\n\.flip-faces > \.card \{\s*background: var\(--surface\);/);
  });

  it("styles the slider the same in every browser", () => {
    expect(code).not.toContain("::-moz-range-progress");
    expect(code).toContain('input[type="range"]::-webkit-slider-thumb {');
    expect(code).toContain('input[type="range"]::-moz-range-thumb {');
  });

  it("is written into the single file ahead of the app's own stylesheet", () => {
    const html = bundleApp({
      "index.html":
        '<!doctype html>\n<html lang="en"><head><link rel="stylesheet" href="base.css" /><link rel="stylesheet" href="style.css" /></head><body><h1>x</h1></body></html>',
      "base.css": BASE_CSS,
      "style.css": ".mine { color: var(--accent-ink); }",
    });
    expect(html).not.toMatch(/<link/);
    const base = html.indexOf("@property --ring-value {");
    const own = html.indexOf(".mine {");
    expect(base).toBeGreaterThan(0);
    expect(own).toBeGreaterThan(base);
    expect(html.match(/<style>/g)).toHaveLength(2);
  });
});
