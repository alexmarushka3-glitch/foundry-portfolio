import { describe, expect, it } from "vitest";
import { bundleApp } from "@/lib/bundle";
import { BASE_CSS, COLOR_TOKENS, KIT_THEMES } from "@/lib/starterBase";

// The design base for the apps the agents build: tokens, components and a handful of themes, all in one
// stylesheet the agents cannot change. These checks need no browser.

const code = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
const DARK = "@media (prefers-color-scheme: dark) {";
const darkStart = code.indexOf(DARK);
const darkEnd = code.indexOf("\n}", darkStart);
const light = code.slice(0, darkStart);
const dark = code.slice(darkStart + DARK.length, darkEnd);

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
const selectorOf = (theme: string) => (theme === "foundry" ? ":root" : `[data-theme="${theme}"]`);

/** What a page with this theme and colour scheme ends up with, following the cascade's order. */
function resolved(theme: string, scheme: "light" | "dark"): Record<string, string> {
  const base = { ...block(light, ":root"), ...block(light, selectorOf(theme)) };
  return scheme === "light"
    ? base
    : { ...base, ...block(dark, ":root"), ...block(dark, selectorOf(theme)) };
}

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

describe("the starter kit's design base", () => {
  it("stays small next to the 128 KB a shared app may weigh, and loads nothing from outside", () => {
    // The 16,000-byte limit in lib/pipeline/workspace.ts is for files the agents write; this is not one of them.
    // 28,000 leaves the app itself 100 KB of the 128 KB (lib/share.ts).
    expect(new TextEncoder().encode(BASE_CSS).length).toBeLessThan(28_000);
    // One url() is allowed: the ring's bar points at a gradient inside the same page, which loads nothing.
    expect(BASE_CSS).not.toMatch(/@import|@font-face|url\((?!#ring-fade\))|https?:|<\/style/i);
    expect(BASE_CSS.match(/url\(/g)).toHaveLength(1);
  });

  it("has four themes, each with a name the agents can pick and a line saying what it suits", () => {
    expect(KIT_THEMES.map((t) => t.name)).toEqual(["foundry", "night", "sweet", "receipt"]);
    for (const theme of KIT_THEMES) {
      expect(theme.suits.length, theme.name).toBeGreaterThan(10);
      if (theme.name !== "foundry") {
        expect(code, `a block for ${theme.name}`).toContain(`[data-theme="${theme.name}"] {`);
      }
    }
    // no theme block without an entry in the list
    const named = [...code.matchAll(/\[data-theme="([\w-]+)"\]/g)].map(([, name]) => name);
    expect([...new Set(named)].sort()).toEqual(["night", "receipt", "sweet"]);
  });

  it("gives every theme every colour, as a hex value, in light and in dark", () => {
    expect(darkStart, "a dark block").toBeGreaterThan(0);
    for (const { name } of KIT_THEMES) {
      for (const [scheme, css] of [
        ["light", light],
        ["dark", dark],
      ] as const) {
        // each theme's own block, not what it inherits: a dark :root rule would otherwise win over a light theme
        const own = block(css, selectorOf(name));
        for (const token of COLOR_TOKENS) {
          expect(own[token], `${name} ${scheme} ${token}`).toMatch(/^#[0-9a-f]{6}$/);
        }
      }
    }
  });

  it("keeps text, buttons, borders and the focus ring readable in every theme, light and dark", () => {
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
      ["--good", "--page", 4.5],
      ["--bad", "--page", 4.5],
      // things that are not text need 3 to 1 against what they sit on
      ["--edge", "--surface", 3],
      ["--edge", "--page", 3],
      ["--accent", "--surface", 3],
      ["--accent", "--page", 3],
      ["--focus", "--surface", 3],
      ["--focus", "--page", 3],
    ];
    const failures: string[] = [];
    for (const { name } of KIT_THEMES) {
      for (const scheme of ["light", "dark"] as const) {
        const tokens = resolved(name, scheme);
        for (const [front, back, least] of pairs) {
          const ratio = contrast(tokens[front], tokens[back]);
          if (ratio < least) {
            failures.push(
              `${name} ${scheme}: ${front} ${tokens[front]} on ${back} ${tokens[back]} is ${ratio.toFixed(2)}, needs ${least}`,
            );
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it("uses only its own tokens for colour in the components, so a theme changes all of them", () => {
    // after the token blocks (everything from the first component rule on), no raw colour may appear
    // (the components come after the dark block)
    const start = code.indexOf("*,", darkEnd);
    expect(start).toBeGreaterThan(darkEnd);
    // One rule is a set of colours on purpose: the receipt theme's card is white paper on a dark page. It is
    // checked by itself below.
    const paper = /\n:where\(\[data-theme="receipt"\]\) \.card \{[^}]*\}/.exec(code.slice(start));
    expect(paper, "the receipt card rule").toBeTruthy();
    const components = code.slice(start).replace(paper![0], "");
    expect(components.length).toBeGreaterThan(1000);
    expect(components).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i);
  });

  it("makes the receipt theme's card readable as paper: its own full set of colours, all with contrast", () => {
    const rule = /\n:where\(\[data-theme="receipt"\]\) \.card \{([^}]*)\}/.exec(code)![1];
    const paper = Object.fromEntries(
      [...rule.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-f]{6});/g)].map(([, name, value]) => [
        name,
        value,
      ]),
    );
    // every colour but the page (inside a card the paper is the background)
    for (const token of COLOR_TOKENS.filter((t) => t !== "--page")) {
      expect(paper[token], `the card sets ${token}`).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(rule).toMatch(/\n\s*color: var\(--text\);/);
    expect(rule).toMatch(/\n\s*color-scheme: light;/);
    // tokens that are built from colours are built again here, or they would keep the dark page's colours
    expect(rule).toMatch(/--btn-edge: var\(--btn-bg\);/);
    expect(rule).toMatch(/--rule: 1px dashed var\(--edge\);/);
    expect(rule).toMatch(/--title-rule: 1px dashed var\(--edge\);/);
    expect(rule).toMatch(/--thumb: var\(--btn-bg\);/);
    const pairs: [string, string, number][] = [
      ["--text", "--surface", 7],
      ["--text", "--sunken", 7],
      ["--text", "--accent-soft", 7],
      ["--muted", "--surface", 4.5],
      ["--muted", "--sunken", 4.5],
      ["--on-accent", "--accent", 4.5],
      ["--on-accent", "--btn-bg", 4.5],
      ["--accent-ink", "--surface", 4.5],
      ["--accent-ink", "--accent-soft", 4.5],
      ["--good", "--surface", 4.5],
      ["--bad", "--surface", 4.5],
      ["--edge", "--surface", 3],
      ["--accent", "--surface", 3],
      ["--focus", "--surface", 3],
    ];
    const failures = pairs
      .map(([front, back, least]) => ({
        front,
        back,
        least,
        ratio: contrast(paper[front], paper[back]),
      }))
      .filter((p) => p.ratio < p.least)
      .map((p) => `${p.front} on ${p.back} is ${p.ratio.toFixed(2)}, needs ${p.least}`);
    expect(failures).toEqual([]);
    // and the paper stands out from the dark page around it
    const receipt = resolved("receipt", "light");
    expect(contrast(paper["--surface"], receipt["--page"])).toBeGreaterThan(10);
  });

  it("keeps the mood pills readable on their tinted backgrounds, in every theme", () => {
    // color-mix(in srgb, X 12%, surface): each channel is 12% of the colour and 88% of the surface
    const mix = (a: string, b: string, share: number) =>
      "#" +
      [1, 3, 5]
        .map((i) =>
          Math.round(
            parseInt(a.slice(i, i + 2), 16) * share + parseInt(b.slice(i, i + 2), 16) * (1 - share),
          )
            .toString(16)
            .padStart(2, "0"),
        )
        .join("");
    expect(code).toMatch(
      /\.good \{\s*background: color-mix\(in srgb, var\(--good\) 12%, var\(--surface\)\);/,
    );
    expect(code).toMatch(
      /\.bad \{\s*background: color-mix\(in srgb, var\(--bad\) 12%, var\(--surface\)\);/,
    );
    const failures: string[] = [];
    for (const { name } of KIT_THEMES) {
      for (const scheme of ["light", "dark"] as const) {
        const tokens = resolved(name, scheme);
        for (const mood of ["--good", "--bad"]) {
          const ratio = contrast(tokens[mood], mix(tokens[mood], tokens["--surface"], 0.12));
          if (ratio < 4.5) failures.push(`${name} ${scheme} ${mood}: ${ratio.toFixed(2)}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it("keeps the night theme's words readable on the sky at the top of the page", () => {
    const night = resolved("night", "light");
    const sky = [...night["--page-art"].matchAll(/#[0-9a-f]{6}/g)].map(([hex]) => hex);
    expect(sky.length).toBeGreaterThanOrEqual(3);
    expect(sky.at(-1)).toBe(night["--page"]); // the sky ends in the page colour, with no visible edge
    for (const colour of sky) {
      expect(contrast(night["--text"], colour), `text on ${colour}`).toBeGreaterThanOrEqual(7);
      expect(contrast(night["--muted"], colour), `muted on ${colour}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(night["--edge"], colour), `edge on ${colour}`).toBeGreaterThanOrEqual(3);
    }
    expect(code).toMatch(/\nbody \{[^}]*background: var\(--page-art\) no-repeat, var\(--page\);/);
  });

  it("has the building blocks the brief names, and the states that make them feel finished", () => {
    for (const selector of [
      "button",
      "button:where(.quiet)",
      "button:where(.danger)",
      "button:disabled",
      ".card",
      ".stat",
      ".chip",
      '.chip:where([aria-pressed="true"])',
      ".list",
      ".item",
      ".badge",
      ".empty",
      ".hint",
      ".message",
      "progress",
      '[aria-invalid="true"]',
      ".sr-only",
      // the components Alex asked for on Dec 6, 2026
      ".segmented",
      '.segmented > button:where([aria-pressed="true"])',
      "input.switch",
      "input.switch:checked",
      ".ring",
      ".week",
      ".week > li.done::before",
      ".pill",
      ":where(.badge, .pill).good",
      ":where(.badge, .pill).bad",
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
    expect(code).toContain("\nbutton:where(.quiet) {");
    expect(code).toContain("\nbutton:where(.danger) {");
    expect(code).not.toMatch(/\nbutton\.(quiet|danger|small|wide|chip)\b/);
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
    const forced = [...code.matchAll(/([^{}]+)\{[^{}]*!important[^{}]*\}/g)].map(([, s]) =>
      s.trim(),
    );
    // (the motion rule names the pseudo-elements too: a bare * does not reach ::before, where the switch's
    // thumb moves)
    expect(forced.map((s) => s.replace(/\s+/g, " ")).sort()).toEqual([
      "*, *::before, *::after",
      "[hidden]",
    ]);
  });

  it("keeps the hidden attribute working on everything it gives a display to", () => {
    expect(code).toMatch(/\[hidden\] \{\s*display: none !important;\s*\}/);
  });

  it("keeps the picked chip readable under the mouse, and shows a hover on every theme's main button", () => {
    // hovering must not repaint the picked chip's background under its light text
    const hover = code.match(/\.chip:where\(:not\(([^{]*)\)\):hover \{/);
    expect(hover, "a chip hover rule").toBeTruthy();
    expect(hover![1]).toContain('[aria-pressed="true"]');
    expect(hover![1]).toContain(":disabled");
    // brightness does nothing to a black or a white button (the receipt theme has both)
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

  it("styles a stat by what its parts are, not by how many there are", () => {
    expect(code).toContain("\n.stat > :where(span, small) {");
    expect(code).toContain("\n.stat > :where(strong, b, output) {");
    expect(code).not.toMatch(/\.stat > :(first|last)-child/);
  });

  it("makes tick boxes big enough to hit, and a label beside one sit on its line", () => {
    const box = code.match(/input\[type="checkbox"\],\s*input\[type="radio"\] \{([^}]*)\}/);
    expect(box![1]).toMatch(/width:\s*24px/);
    expect(box![1]).toMatch(/height:\s*24px/);
    expect(code).toMatch(/\n:where\(\.item, \.row\) > label \{[^}]*margin:\s*0/);
    // only the item's own text is struck through when done, never a button in it
    expect(code).toContain("\n.item.done > :where(.grow, label):not(button) {");
  });

  // Review of an earlier version, which animated each child of main with a delay: a panel shown later waited up
  // to 250ms invisible, an app that redraws main blinked on every change, and every block kept its own layer.
  // Now the page comes in once, as one piece. A stagger needs a script to say "the page has loaded", so it
  // waits for the kit's script.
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

  it("lets the tracks of gauges, bars and tabs be seen on the page as well as on a card", () => {
    // --sunken is the track colour. It needs no text contrast, but it must not vanish into what it sits on.
    const failures: string[] = [];
    for (const { name } of KIT_THEMES) {
      for (const scheme of ["light", "dark"] as const) {
        const tokens = resolved(name, scheme);
        for (const back of ["--page", "--surface"]) {
          const ratio = contrast(tokens["--sunken"], tokens[back]);
          if (ratio < 1.12)
            failures.push(`${name} ${scheme}: --sunken on ${back} is ${ratio.toFixed(2)}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it("draws the gauge as a ring or a half arc, hides the bar at zero, and fades it when the app asks", () => {
    // the track and the bar may be circles (a ring) or paths (a half gauge)
    expect(code).toContain("\n.ring :where(circle, path) {");
    const bar = /\n\.ring :where\(circle \+ circle, path \+ path\) \{([^}]*)\}/.exec(code);
    expect(bar, "a rule for the bar").toBeTruthy();
    expect(bar![1]).toMatch(/stroke: url\(#ring-fade\) var\(--accent\);/); // the accent when there is no fade
    expect(bar![1]).toMatch(/stroke-dasharray: var\(--value\) 100;/);
    expect(bar![1]).toMatch(/opacity: calc\(var\(--value\) \* 100\);/); // 0 at zero, 1 from 1 up
    // the glow is on the whole drawing: on the bar alone it was cut off in a square (seen in the night theme)
    expect(bar![1]).not.toMatch(/filter/);
    expect(code).toMatch(/\n\.ring > svg \{[^}]*filter: drop-shadow\(var\(--ring-glow\)\);/);
    expect(code).toMatch(/\n\.ring stop \{\s*stop-color: var\(--accent\);/);
    expect(code).toMatch(/\n\.ring stop:first-child \{\s*stop-color: var\(--accent-ink\);/);
    expect(code).toContain("\n.ring.half {");
    expect(code).toMatch(/\n\.ring\.half > svg \{\s*transform: none;/);
    expect(code).toMatch(/\n\.ring\.half::before \{\s*display: none;/);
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
  });

  it("gives the page the window's height, so the night sky never ends in a step, and one slider for all browsers", () => {
    expect(code).toMatch(/\nhtml \{\s*min-height: 100%;\s*\}/);
    expect(code).not.toContain("::-moz-range-progress");
    expect(code).toContain('input[type="range"]::-webkit-slider-thumb {');
    expect(code).toContain('input[type="range"]::-moz-range-thumb {');
  });

  it("is written into the single file ahead of the app's own stylesheet", () => {
    const html = bundleApp({
      "index.html":
        '<!doctype html>\n<html lang="en" data-theme="sweet"><head><link rel="stylesheet" href="base.css" /><link rel="stylesheet" href="style.css" /></head><body><h1>x</h1></body></html>',
      "base.css": BASE_CSS,
      "style.css": ".mine { color: var(--accent-ink); }",
    });
    expect(html).not.toMatch(/<link/);
    const base = html.indexOf('[data-theme="sweet"] {');
    const own = html.indexOf(".mine {");
    expect(base).toBeGreaterThan(0);
    expect(own).toBeGreaterThan(base);
    expect(html.match(/<style>/g)).toHaveLength(2);
  });
});
