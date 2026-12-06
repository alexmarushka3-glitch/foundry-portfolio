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
const selectorOf = (theme: string) => (theme === "plain" ? ":root" : `[data-theme="${theme}"]`);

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
  it("fits the kit's per-file limit with room to spare, and loads nothing from outside", () => {
    expect(new TextEncoder().encode(BASE_CSS).length).toBeLessThan(14_000); // the cap is 16,000 bytes
    expect(BASE_CSS).not.toMatch(/@import|@font-face|url\(|https?:|<\/style/i);
  });

  it("has five themes, each with a name the agents can pick and a line saying what it suits", () => {
    expect(KIT_THEMES.map((t) => t.name)).toEqual(["plain", "calm", "ledger", "paper", "bold"]);
    for (const theme of KIT_THEMES) {
      expect(theme.suits.length, theme.name).toBeGreaterThan(10);
      if (theme.name !== "plain") {
        expect(code, `a block for ${theme.name}`).toContain(`[data-theme="${theme.name}"] {`);
      }
    }
    // no theme block without an entry in the list
    const named = [...code.matchAll(/\[data-theme="([\w-]+)"\]/g)].map(([, name]) => name);
    expect([...new Set(named)].sort()).toEqual(["bold", "calm", "ledger", "paper"]);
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
    const components = code.slice(start);
    expect(components.length).toBeGreaterThan(1000);
    expect(components).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i);
  });

  it("has the building blocks the brief names, and the states that make them feel finished", () => {
    for (const selector of [
      "button",
      "button.quiet",
      "button.danger",
      "button:disabled",
      ".card",
      ".stat",
      ".chip",
      '.chip[aria-pressed="true"]',
      ".list",
      ".item",
      ".badge",
      ".empty",
      ".hint",
      ".message",
      "progress",
      '[aria-invalid="true"]',
      ".sr-only",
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

  it("is written into the single file ahead of the app's own stylesheet", () => {
    const html = bundleApp({
      "index.html":
        '<!doctype html>\n<html lang="en" data-theme="calm"><head><link rel="stylesheet" href="base.css" /><link rel="stylesheet" href="style.css" /></head><body><h1>x</h1></body></html>',
      "base.css": BASE_CSS,
      "style.css": ".mine { color: var(--accent-ink); }",
    });
    expect(html).not.toMatch(/<link/);
    const base = html.indexOf('[data-theme="calm"] {');
    const own = html.indexOf(".mine {");
    expect(base).toBeGreaterThan(0);
    expect(own).toBeGreaterThan(base);
    expect(html.match(/<style>/g)).toHaveLength(2);
  });
});
