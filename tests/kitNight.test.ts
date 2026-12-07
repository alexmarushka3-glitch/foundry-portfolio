import { readFileSync } from "node:fs";
import { join } from "node:path";
import { JSDOM, VirtualConsole } from "jsdom";
import { describe, expect, it } from "vitest";
import { themedApp } from "@/lib/kitSheet";
import { BASE_CSS, COLOR_TOKENS, DEFAULT_THEME, KIT_THEMES } from "@/lib/starterBase";

// Extra checks for the one-look ("night") design base, written by qa on Dec 6, 2026. They cover what the three
// kit test files leave open: the switch against the tick-box rules (cascade, worked out by hand because jsdom
// does not cascade pseudo-elements or :where), the spare look's tokens, the gauge's --ring-value arithmetic, the
// fixtures' first paint and edge cases, and the classes and ids the fixtures use.

// ---- a small CSS reader: rules, selectors, specificity and source order ----------------------------------------

const code = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, "");

type Rule = {
  selector: string;
  decls: [string, string][];
  media: string;
  order: number;
};

/** Split at a separator that is not inside brackets, parentheses or quotes. */
function splitTop(text: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === sep && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

/** Every style rule, one entry per selector, in source order; @media is entered, other at-rules are skipped. */
function parseRules(css: string, media = "", counter = { n: 0 }): Rule[] {
  const out: Rule[] = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf("{", i);
    if (open < 0) break;
    const prelude = css.slice(i, open).trim();
    let depth = 1;
    let j = open + 1;
    while (j < css.length && depth > 0) {
      if (css[j] === "{") depth++;
      else if (css[j] === "}") depth--;
      j++;
    }
    const body = css.slice(open + 1, j - 1);
    if (prelude.startsWith("@media")) out.push(...parseRules(body, prelude, counter));
    else if (!prelude.startsWith("@")) {
      const decls = splitTop(body, ";")
        .map((d) => d.trim())
        .filter(Boolean)
        .map((d): [string, string] => {
          const at = d.indexOf(":");
          return [d.slice(0, at).trim().toLowerCase(), d.slice(at + 1).trim()];
        });
      const order = counter.n++;
      for (const selector of splitTop(prelude, ","))
        out.push({ selector: selector.replace(/\s+/g, " ").trim(), decls, media, order });
    }
    i = j;
  }
  return out;
}

type Spec = [number, number, number];
const add = (a: Spec, b: Spec): Spec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const compare = (a: Spec, b: Spec) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** The weight of a selector: ids, then classes / attributes / pseudo-classes, then elements / pseudo-elements. */
function specificity(selector: string): Spec {
  let rest = selector;
  let total: Spec = [0, 0, 0];
  for (;;) {
    const found = /:(where|not|is|has)\(/.exec(rest);
    if (!found) break;
    const open = found.index + found[0].length;
    let depth = 1;
    let k = open;
    while (k < rest.length && depth > 0) {
      if (rest[k] === "(") depth++;
      else if (rest[k] === ")") depth--;
      k++;
    }
    const arg = rest.slice(open, k - 1);
    if (found[1] !== "where") {
      const best = splitTop(arg, ",")
        .map((s) => specificity(s.trim()))
        .sort(compare)
        .at(-1)!;
      total = add(total, best);
    }
    rest = rest.slice(0, found.index) + " " + rest.slice(k);
  }
  const count = (re: RegExp) => {
    const n = rest.match(re)?.length ?? 0;
    rest = rest.replace(re, " ");
    return n;
  };
  const ids = count(/#[\w-]+/g);
  const attrs = count(/\[[^\]]*\]/g);
  const elements = count(/::[\w-]+/g);
  const classes = count(/\.[\w-]+/g);
  const pseudoClasses = count(/:[\w-]+/g);
  const types = (rest.match(/(^|[\s>+~])[a-zA-Z][\w-]*/g) ?? []).length;
  return add(total, [ids, attrs + classes + pseudoClasses, elements + types]);
}

const SIDES = ["top", "right", "bottom", "left"];
const PARTS = ["color", "style", "width"];
/** The single properties a declaration sets (a shorthand sets several). */
function leaves(prop: string): string[] {
  const p = prop.replace(/^-webkit-/, "");
  if (p === "border") return SIDES.flatMap((s) => PARTS.map((part) => `border-${s}-${part}`));
  const part = /^border-(color|style|width)$/.exec(p);
  if (part) return SIDES.map((s) => `border-${s}-${part[1]}`);
  const side = /^border-(top|right|bottom|left)$/.exec(p);
  if (side) return PARTS.map((q) => `border-${side[1]}-${q}`);
  if (p === "margin" || p === "padding") return SIDES.map((s) => `${p}-${s}`);
  if (p.startsWith("background")) return ["background"];
  return [p];
}

const BOX =
  /^input(?::where\(\[type="checkbox"\](?:, \[type="radio"\])?\)|\.switch)(:checked)?(::before)?$/;

/**
 * For a tick box that also has class "switch": which properties set by the tick-box rules are still won by a
 * tick-box rule, in each of four states. Worked out from selector weight and source order (no !important is used).
 */
function notWonBySwitch(css: string): string[] {
  const rules = parseRules(css.replace(/\/\*[\s\S]*?\*\//g, ""));
  const lost: string[] = [];
  for (const target of ["element", "::before"]) {
    for (const checked of [false, true]) {
      const winner = new Map<string, { spec: Spec; order: number; isSwitch: boolean }>();
      const declaredByBox = new Set<string>();
      for (const rule of rules) {
        // a rule inside @media (the high-contrast block) does not apply on an ordinary screen: counting it let a
        // border or background missing from the plain switch rule go unnoticed
        if (rule.media) continue;
        const m = BOX.exec(rule.selector);
        if (!m) continue;
        if (Boolean(m[2]) !== (target === "::before")) continue;
        if (m[1] && !checked) continue;
        const spec = specificity(rule.selector);
        const isSwitch = rule.selector.includes(".switch");
        for (const [prop] of rule.decls) {
          for (const leaf of leaves(prop)) {
            if (!isSwitch) declaredByBox.add(leaf);
            const now = winner.get(leaf);
            if (
              !now ||
              compare(spec, now.spec) > 0 ||
              (compare(spec, now.spec) === 0 && rule.order > now.order)
            ) {
              winner.set(leaf, { spec, order: rule.order, isSwitch });
            }
          }
        }
      }
      for (const leaf of declaredByBox) {
        if (!winner.get(leaf)!.isSwitch)
          lost.push(`${target}${checked ? " checked" : ""}: ${leaf}`);
      }
    }
  }
  return lost.sort();
}

describe("the CSS reader used below", () => {
  it("weighs selectors the way a browser does", () => {
    expect(specificity('input:where([type="checkbox"], [type="radio"])')).toEqual([0, 0, 1]);
    expect(specificity("input.switch")).toEqual([0, 1, 1]);
    expect(specificity("input.switch:checked::before")).toEqual([0, 2, 2]);
    expect(specificity(".choice:disabled:where(:not(.good, .bad))")).toEqual([0, 2, 0]);
    expect(specificity(":where(.badge, .pill).good")).toEqual([0, 1, 0]);
    expect(specificity("button:where(:not(:disabled)):hover")).toEqual([0, 1, 1]);
    expect(specificity('[data-theme="foundry"]')).toEqual([0, 1, 0]);
    expect(specificity(".week > li.done::before")).toEqual([0, 2, 2]);
  });
});

// ---- 1. the switch against the tick box ------------------------------------------------------------------------

describe("a switch (input.switch) on top of the tick-box rules", () => {
  // Properties the switch leaves to the tick box on purpose: it stays a flex item, has no margin, is clickable, is
  // drawn without the native look, sits in the middle of its line of text (vertical-align, added Dec 7, 2026 with
  // the inline display), and keeps the colour transitions. ::before keeps its empty content.
  const KEPT = [
    "element: vertical-align",
    "element checked: vertical-align",
    "element: appearance",
    "element: cursor",
    "element: flex",
    "element: margin-bottom",
    "element: margin-left",
    "element: margin-right",
    "element: margin-top",
    "element: place-content",
    "element: transition",
    "element checked: appearance",
    "element checked: cursor",
    "element checked: flex",
    "element checked: margin-bottom",
    "element checked: margin-left",
    "element checked: margin-right",
    "element checked: margin-top",
    "element checked: place-content",
    "element checked: transition",
    "::before: content",
    "::before checked: content",
  ];

  it("overrides every size, border, shape, colour and transform of the tick box, ticked or not", () => {
    const lost = notWonBySwitch(BASE_CSS);
    // anything not in the kept list would show the tick box's look through the switch
    expect(lost.filter((l) => !KEPT.includes(l))).toEqual([]);
  });

  it("really notices a switch rule that is missing or too light (the check above can fail)", () => {
    const without = (needle: string) => BASE_CSS.replace(needle, "");
    expect(notWonBySwitch(without("  height: 28px;\n  border: 0;"))).toContain("element: height");
    // the thumb keeps the tick's rotation if the switch's own transform is gone
    expect(notWonBySwitch(without("  transform: none;\n  transition: transform 320ms"))).toContain(
      "::before: transform",
    );
    // a switch rule written with :where() would be too light to win
    expect(
      notWonBySwitch(BASE_CSS.replace("\ninput.switch {", "\ninput:where(.switch) {")),
    ).toContain("element: width");
  });

  it("gives the checked switch its own colour and thumb position, above everything the tick box sets", () => {
    const rules = parseRules(code);
    const find = (selector: string) => rules.find((r) => r.selector === selector)!;
    const on = find("input.switch:checked");
    const tick = rules.find(
      (r) => r.selector === 'input:where([type="checkbox"], [type="radio"]):checked',
    )!;
    expect(compare(specificity(on.selector), specificity(tick.selector))).toBeGreaterThan(0);
    expect(on.order).toBeGreaterThan(tick.order);
    const thumb = find("input.switch:checked::before");
    const tickMark = find('input:where([type="checkbox"]):checked::before');
    expect(compare(specificity(thumb.selector), specificity(tickMark.selector))).toBeGreaterThan(0);
    // the thumb travels the track: 46 wide, 22 across, 3 at each side, so 46 - 22 - 3 - 3 = 18
    expect(thumb.decls).toContainEqual(["transform", "translateX(18px)"]);
  });
});

// ---- 2. the spare look ----------------------------------------------------------------------------------------

describe("the spare look (data-theme=foundry) against night", () => {
  const rules = parseRules(code);
  const root = rules.find((r) => r.selector === ":root")!;
  const spareLight = rules.find((r) => r.selector === '[data-theme="foundry"]' && r.media === "")!;
  const spareDark = rules.find((r) => r.selector === '[data-theme="foundry"]' && r.media !== "")!;
  const tokens = (rule: Rule) => Object.fromEntries(rule.decls.filter(([p]) => p.startsWith("--")));
  const colour = new Set<string>(COLOR_TOKENS);
  const plainNames = Object.keys(tokens(root)).filter((t) => !colour.has(t));

  it("sets back every shape, effect and size of night that does not belong to the spare", () => {
    const reset = plainNames.filter((t) => t in tokens(spareLight)).sort();
    const shared = plainNames.filter((t) => !(t in tokens(spareLight))).sort();
    expect(reset).toEqual(
      [
        "--card",
        "--display-weight",
        "--pad",
        "--page-art",
        "--radius",
        "--radius-btn",
        "--radius-lg",
        "--ring-glow",
        "--shadow",
        "--shadow-sm",
      ].sort(),
    );
    // these are the same in both looks on purpose; a new token of night's must be put in one list or the other
    expect(shared).toEqual(
      [
        "--border",
        "--display-tracking",
        "--ease",
        "--eyes",
        "--font",
        "--font-num",
        "--press",
        "--ring-w",
        "--rule",
        "--s1",
        "--s2",
        "--s3",
        "--s4",
        "--s5",
        "--s6",
        "--spring",
      ].sort(),
    );
    // each reset really differs from night's value (a reset to the same value would be no reset)
    for (const t of reset) expect(tokens(spareLight)[t], t).not.toBe(tokens(root)[t]);
  });

  it("gives the dark block exactly the colours of the light block, and nothing else", () => {
    expect(Object.keys(tokens(spareDark)).sort()).toEqual([...COLOR_TOKENS].sort());
    expect(
      Object.keys(tokens(spareLight))
        .filter((t) => colour.has(t))
        .sort(),
    ).toEqual([...COLOR_TOKENS].sort());
    expect(spareDark.media).toBe("@media (prefers-color-scheme: dark)");
    expect(spareDark.decls.some(([p]) => p === "color-scheme")).toBe(false);
  });

  it("sets color-scheme right: dark only for night, light and dark for the spare", () => {
    const scheme = (r: Rule) => r.decls.find(([p]) => p === "color-scheme")?.[1];
    expect(scheme(root)).toBe("dark");
    expect(scheme(spareLight)).toBe("light dark");
  });

  it("lets the spare's rules win over :root: same weight, written later", () => {
    expect(
      compare(specificity(spareLight.selector), specificity(root.selector)),
    ).toBeGreaterThanOrEqual(0);
    expect(spareLight.order).toBeGreaterThan(root.order);
    expect(
      compare(specificity(spareDark.selector), specificity(spareLight.selector)),
    ).toBeGreaterThanOrEqual(0);
    expect(spareDark.order).toBeGreaterThan(spareLight.order);
  });

  it("knows only the two looks", () => {
    expect(KIT_THEMES.map((t) => t.name)).toEqual(["night", "foundry"]);
  });
});

// ---- 3. --ring-value ------------------------------------------------------------------------------------------------

describe("the gauge's --ring-value arithmetic", () => {
  /** Works a CSS length / number expression out with --ring-value and --ring-w filled in (px, deg and % dropped). */
  function calc(expr: string, value: number, ringW = 12): number {
    const text = expr
      .replace(/var\(--ring-value\)/g, `(${value})`)
      .replace(/var\(--ring-w\)/g, String(ringW))
      .replace(/(\d(?:\.\d+)?)(px|deg|%)/g, "$1")
      .replace(/\bmin\(/g, "Math.min(")
      .replace(/\bmax\(/g, "Math.max(")
      .replace(/\bcalc\(/g, "(");
    // only numbers, brackets, operators and Math.min/max may be left
    if (/[^\d\s().,*/+\-eMathminx]/.test(text))
      throw new Error(`cannot work out: ${expr} -> ${text}`);
    return Function(`return (${text})`)() as number;
  }
  const grab = (re: RegExp) => {
    const m = re.exec(code);
    if (!m) throw new Error(`not found: ${re}`);
    return m[1];
  };
  const rules = parseRules(code);
  const decl = (selector: string, prop: string, order = 0) =>
    rules
      .filter((r) => r.selector === selector)
      .flatMap((r) => r.decls)
      .filter(([p]) => p === prop)[order]?.[1] ?? "";

  const cap = grab(/\.ring::before \{[\s\S]*?radial-gradient\(\s*circle (calc\([^\n]*\))\s+at/);
  const rotate = grab(/\.ring::after \{[\s\S]*?transform: rotate\((calc\([^;]*\))\);/);
  // (Updated by Claude on Dec 6, 2026, after the defect below was fixed and the half gauge stopped using a bare
  // 7px: the stops are clamped now, the half gauge is ".ring:where(.half)", and its measures come from --ring-w.)
  const fullStop = grab(
    /conic-gradient\(var\(--accent-ink\), var\(--accent\) (calc\(min\(max\(var\(--ring-value\), 0\), 100\) \* 1%\)), transparent 0\)/,
  );
  const halfStop = grab(
    /conic-gradient\(from 270deg[^,]+, var\(--accent-ink\), var\(--accent\) (calc\(min\(max\(var\(--ring-value\), 0\), 100\) \* 0\.5%\)), transparent 0\)/,
  );
  const halfRotate = grab(
    /\.ring:where\(\.half\)::after \{[\s\S]*?transform: rotate\((calc\([^;]*\))\);/,
  );
  const halfCap = grab(
    /\.ring:where\(\.half\)::before \{[\s\S]*?radial-gradient\(\s*circle (calc\(min\(var\(--ring-value\), 1\) \* var\(--ring-w\) \/ 2\))\s+at/,
  );
  const HALF_W = 14; // the half gauge's own --ring-w

  it("reads the expressions it checks from the stylesheet", () => {
    expect(cap).toBe("calc(min(var(--ring-value), 1) * var(--ring-w) / 2)");
    expect(rotate).toBe("calc(min(var(--ring-value), 100) * 3.6deg)");
    expect(fullStop).toBe("calc(min(max(var(--ring-value), 0), 100) * 1%)");
    expect(halfStop).toBe("calc(min(max(var(--ring-value), 0), 100) * 0.5%)");
    expect(halfRotate).toBe("calc(min(var(--ring-value), 100) * 1.8deg)");
    expect(halfCap).toBe("calc(min(var(--ring-value), 1) * var(--ring-w) / 2)");
    expect(decl(".ring:where(.half)", "--ring-w")).toBe(`${HALF_W}px`);
  });

  it("gives the round ends no size at 0, half a size at 0.5, and a full end from 1 up, never bigger", () => {
    const radius = [0, 0.5, 1, 100, 150].map((v) => calc(cap, v));
    expect(radius).toEqual([0, 3, 6, 6, 6]);
    expect([0, 0.5, 1, 100, 150].map((v) => calc(halfCap, v, HALF_W))).toEqual([0, 3.5, 7, 7, 7]);
    // the half gauge's end is as big as half its thickness: --ring-w 14px, radius 7px
    expect(calc(halfCap, 1, HALF_W)).toBe(HALF_W / 2);
    // and it follows the thickness, whatever an app sets it to
    expect(calc(halfCap, 1, 20)).toBe(10);
  });

  it("turns the end cap exactly as far as the bar reaches, for every value from 0 to 100", () => {
    for (const v of [0, 1, 25, 50, 99.5, 100]) {
      // a full circle is 360 degrees: the bar ends at stop% of it
      expect(calc(rotate, v), `ring ${v}`).toBeCloseTo((calc(fullStop, v) / 100) * 360, 9);
      // the half arc is 180 degrees: its stop is written as half the percentage
      expect(calc(halfRotate, v), `half ${v}`).toBeCloseTo((calc(halfStop, v) / 100) * 360, 9);
    }
  });

  it("stops the end cap at one full turn when the value is over 100", () => {
    expect(calc(rotate, 150)).toBe(360);
    expect(calc(rotate, 100)).toBe(360);
    expect(calc(halfRotate, 150)).toBe(180);
    expect(calc(rotate, 0.5)).toBeCloseTo(1.8, 9);
  });

  it("never draws a cap for a negative value (a negative radius is clamped to nothing)", () => {
    expect(calc(cap, -10)).toBeLessThanOrEqual(0);
    expect(calc(halfCap, -10, HALF_W)).toBeLessThanOrEqual(0);
  });

  // Found by qa as a defect and fixed the same day (the stops are clamped now), so this test is a plain one.
  // What it was: the conic stop was the raw --ring-value. At 150 it is 150%, so the bar's colour fade is stretched
  // to 150% of the circle and ends two thirds of the way from --accent-ink to --accent, while the end cap
  // (clamped to 100) is drawn in full --accent: a seam at the top. A negative value gives a stop below 0.
  // The rotation and the cap are clamped with min(..., 100); the stops should be too, for example
  // calc(min(max(var(--ring-value), 0), 100) * 1%).
  it("keeps the bar's colour stop inside 0 to 100% for any --ring-value (the stops are clamped)", () => {
    for (const v of [-10, 150]) {
      expect(calc(fullStop, v)).toBeGreaterThanOrEqual(0);
      expect(calc(fullStop, v)).toBeLessThanOrEqual(100);
      expect(calc(halfStop, v)).toBeGreaterThanOrEqual(0);
      expect(calc(halfStop, v)).toBeLessThanOrEqual(50);
    }
  });
});

// ---- the fixtures -----------------------------------------------------------------------------------------------

const ROOT = join(process.cwd(), "tests", "fixtures", "kit");
const NAMES = ["tip", "habits", "cards", "quiz"] as const;
const files = (name: string) =>
  Object.fromEntries(
    ["index.html", "style.css", "ui.js"].map((f) => [f, readFileSync(join(ROOT, name, f), "utf8")]),
  );

function open(name: string, theme: (typeof KIT_THEMES)[number]["name"] = "night", scripts = true) {
  const errors: string[] = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (e: Error) => errors.push(String(e.message)));
  virtualConsole.on("error", (e: unknown) => errors.push(String(e)));
  const dom = new JSDOM(themedApp(files(name), theme), {
    ...(scripts ? { runScripts: "dangerously" as const } : {}),
    url: "https://foundry.test/",
    virtualConsole,
  });
  return { dom, doc: dom.window.document, errors };
}
const text = (doc: Document, id: string) => doc.getElementById(id)!.textContent;
const click = (doc: Document, id: string) => (doc.getElementById(id) as HTMLElement).click();

// ---- 4. the fixtures in jsdom -----------------------------------------------------------------------------------

describe("the fixtures: first paint", () => {
  const WATCH = ["aria-label", "aria-pressed", "aria-selected", "hidden", "disabled", "class"];
  const snapshot = (doc: Document, skip: string[]) =>
    Object.fromEntries(
      [...doc.querySelectorAll("[id]")]
        .filter(
          (el) => !skip.includes(el.id) && !skip.some((s) => s !== "app" && el.closest(`#${s}`)),
        )
        .map((el) => [
          el.id,
          {
            text: (el.textContent ?? "").replace(/\s+/g, " ").trim(),
            ...Object.fromEntries(WATCH.map((a) => [a, el.getAttribute(a)])),
            // what the gauge shows: no --ring-value at all is the registered start value, 0
            value: (el as HTMLElement).style?.getPropertyValue("--ring-value") || "0",
          },
        ]),
    );

  it.each(NAMES)(
    "%s: the page as written is what its script makes of it, so nothing jumps when the script runs",
    (name) => {
      const raw = open(name, "night", false).doc;
      const run = open(name, "night", true).doc;
      // habits draws its own list; everything else on the page is written out in the html as well
      const skip = name === "habits" ? ["habits", "app"] : [];
      const before = snapshot(raw, skip);
      const after = snapshot(run, skip);
      expect(Object.keys(before).length).toBeGreaterThan(3);
      for (const id of Object.keys(before)) expect(after[id], `${name} #${id}`).toEqual(before[id]);
    },
  );

  it("habits: the ring is already at 60 in the html, the same as the script works out for 3 of 5", () => {
    const raw = open("habits", "night", false).doc;
    expect((raw.getElementById("ring") as HTMLElement).style.getPropertyValue("--ring-value")).toBe(
      "60",
    );
    const run = open("habits").doc;
    expect((run.getElementById("ring") as HTMLElement).style.getPropertyValue("--ring-value")).toBe(
      "60",
    );
  });
});

describe("the fixtures load without an error in either look", () => {
  it.each(NAMES.flatMap((n) => KIT_THEMES.map((t) => [n, t.name] as const)))(
    "%s in %s",
    (name, theme) => {
      const { doc, errors } = open(name, theme);
      expect(errors).toEqual([]);
      expect(doc.getElementById("app")).toBeTruthy();
      expect(doc.documentElement.getAttribute("data-theme")).toBe(theme === "night" ? null : theme);
    },
  );
});

describe("the fixtures: edge cases", () => {
  it("habits: removing every habit leaves 0 of 0 and an empty ring, with no NaN anywhere", () => {
    const { doc, errors } = open("habits");
    const ring = doc.getElementById("ring") as HTMLElement;
    let guard = 0;
    for (;;) {
      const button = doc.querySelector('#habits [aria-label^="Remove"]') as HTMLElement | null;
      if (!button || guard++ > 20) break;
      button.click();
    }
    expect(doc.querySelectorAll("#habits li")).toHaveLength(0);
    expect(text(doc, "count")).toBe("0 of 0");
    expect(ring.style.getPropertyValue("--ring-value")).toBe("0");
    expect(ring.getAttribute("aria-label")).toBe("0 of 0 habits done today");
    expect(doc.getElementById("app")!.textContent).not.toMatch(/NaN|undefined|Infinity/);
    expect(ring.getAttribute("style")).not.toMatch(/NaN|Infinity/);
    // the keyboard goes to the box for a new habit when the last one is gone
    expect(doc.activeElement?.id).toBe("new-habit");
    // and the page still works: add one habit and tick it
    (doc.getElementById("new-habit") as HTMLInputElement).value = "Walk";
    click(doc, "add");
    expect(text(doc, "count")).toBe("0 of 1");
    (doc.getElementById("habit-0") as HTMLInputElement).click();
    expect(ring.style.getPropertyValue("--ring-value")).toBe("100");
    expect(errors).toEqual([]);
  });

  it("habits: ticking everything is 100, unticking everything is 0, and the label says so", () => {
    const { doc } = open("habits");
    const ring = doc.getElementById("ring") as HTMLElement;
    for (const i of [3, 4]) (doc.getElementById(`habit-${i}`) as HTMLInputElement).click();
    expect(ring.style.getPropertyValue("--ring-value")).toBe("100");
    expect(text(doc, "count")).toBe("5 of 5");
    for (let i = 0; i < 5; i++) (doc.getElementById(`habit-${i}`) as HTMLInputElement).click();
    expect(ring.style.getPropertyValue("--ring-value")).toBe("0");
    expect(ring.getAttribute("aria-label")).toBe("0 of 5 habits done today");
  });

  it("habits: the switch is a real checkbox with a role and a label, on by default", () => {
    const { doc } = open("habits");
    const sw = doc.getElementById("remind") as HTMLInputElement;
    expect([sw.type, sw.getAttribute("role"), sw.checked]).toEqual(["checkbox", "switch", true]);
    expect(sw.classList.contains("switch")).toBe(true);
    expect(doc.querySelector('label[for="remind"]')).toBeTruthy();
  });

  it("cards: the half gauge reaches 100 when all are known, and Start over empties it and the count", () => {
    const { doc } = open("cards");
    const gauge = doc.getElementById("gauge")!;
    expect(gauge.classList.contains("ring") && gauge.classList.contains("half")).toBe(true);
    for (let i = 0; i < 3; i++) click(doc, "got");
    expect(gauge.style.getPropertyValue("--ring-value")).toBe("100");
    expect(text(doc, "known")).toBe("3 of 3");
    click(doc, "flip");
    click(doc, "clear");
    expect(gauge.style.getPropertyValue("--ring-value")).toBe("0");
    expect(gauge.getAttribute("aria-label")).toBe("0 of 3 cards known");
    expect(text(doc, "known")).toBe("0 of 3");
    expect(text(doc, "position")).toBe("Card 1 of 3");
    expect(text(doc, "prompt")).toBe("What does the mitochondrion do?");
    expect(doc.getElementById("flip-card")!.classList.contains("flipped")).toBe(false);
    expect((doc.getElementById("clear") as HTMLButtonElement).disabled).toBe(true);
    expect(text(doc, "flip")).toBe("Show answer");
  });

  it("cards: Start over after a shuffle forgets what was known and starts at the deck's first card", () => {
    const { doc } = open("cards");
    click(doc, "got");
    click(doc, "shuffle");
    click(doc, "clear");
    expect(text(doc, "known")).toBe("0 of 3");
    expect(text(doc, "prompt")).toBe("Capital of Australia"); // the deck's first card after the shuffle
    expect(text(doc, "position")).toBe("Card 1 of 3");
  });

  it("quiz: Try this one again before any answer changes nothing, and keeps the score at 1 point", () => {
    const { doc, errors } = open("quiz");
    click(doc, "again");
    expect(text(doc, "score")).toBe("1");
    expect(doc.getElementById("score-word")!.textContent).toBe("point");
    expect([text(doc, "right"), text(doc, "wrong"), text(doc, "answered")]).toEqual([
      "1",
      "1",
      "2 of 5",
    ]);
    expect(text(doc, "message")).toBe("");
    expect(doc.activeElement).toBe(doc.querySelector("#answers .choice"));
    expect(errors).toEqual([]);
  });

  it("quiz: a right answer cannot be given twice, and a wrong one cannot be turned into a right one", () => {
    const { doc } = open("quiz");
    const [jupiter, saturn] = [...doc.querySelectorAll("#answers .choice")] as HTMLButtonElement[];
    saturn.click();
    saturn.click(); // switched off: the click does nothing
    expect(text(doc, "score")).toBe("2");
    expect(doc.getElementById("score-word")!.textContent).toBe("points");
    jupiter.click();
    expect([text(doc, "score"), text(doc, "wrong"), text(doc, "answered")]).toEqual([
      "2",
      "1",
      "3 of 5",
    ]);
    expect([jupiter.className, saturn.className]).toEqual(["choice", "choice good"]);
    // and the other way round: wrong first, then a click on the right one changes nothing
    const again = open("quiz").doc;
    const [wrongOne, rightOne] = [
      ...again.querySelectorAll("#answers .choice"),
    ] as HTMLButtonElement[];
    wrongOne.click();
    rightOne.click();
    expect([text(again, "score"), text(again, "wrong"), text(again, "answered")]).toEqual([
      "1",
      "2",
      "3 of 5",
    ]);
    expect([wrongOne.className, rightOne.className]).toEqual(["choice bad", "choice good"]);
  });

  it("tip: a head count of hundreds of digits is capped, and the buttons never write Infinity", () => {
    const { doc, dom } = open("tip");
    const people = doc.getElementById("people") as HTMLInputElement;
    people.value = "9".repeat(400);
    people.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    doc.getElementById("more")!.click();
    expect(people.value).toMatch(/^\d{1,3}$/);
    doc.getElementById("copy")!.click();
    expect(text(doc, "message")).not.toMatch(/Infinity|NaN|e\+/);
  });

  it("quiz: after any three clicks the numbers agree, the score never drops below 1, and one answer counts once", () => {
    const actions = ["jupiter", "saturn", "neptune", "again"] as const;
    for (const a of actions) {
      for (const b of actions) {
        for (const c of actions) {
          const { doc } = open("quiz");
          const buttons = [...doc.querySelectorAll("#answers .choice")] as HTMLButtonElement[];
          const press = (what: (typeof actions)[number]) =>
            what === "again"
              ? click(doc, "again")
              : buttons[["jupiter", "saturn", "neptune"].indexOf(what)].click();
          for (const step of [a, b, c]) press(step);
          const answered = buttons.some((x) => x.disabled);
          const right = Number(text(doc, "right"));
          const wrong = Number(text(doc, "wrong"));
          const label = `${a} ${b} ${c}`;
          expect(right, label).toBeGreaterThanOrEqual(1);
          expect(wrong, label).toBeGreaterThanOrEqual(1);
          expect(right + wrong, label).toBe(2 + (answered ? 1 : 0));
          expect(text(doc, "answered"), label).toBe(`${right + wrong} of 5`);
          expect(text(doc, "score"), label).toBe(String(right));
          // (the word beside the score, since Dec 6, 2026: the score is no longer a second live region)
          expect(text(doc, "score-word"), label).toBe(right === 1 ? "point" : "points");
          // this question's own pill tells the same story as the counters
          expect(text(doc, "mark"), label).toBe(
            right + wrong === 2 ? "3 Now" : right === 2 ? "3 Right" : "3 Wrong",
          );
          expect(buttons.filter((x) => x.classList.contains("good")).length, label).toBe(
            answered ? 1 : 0,
          );
          expect(
            buttons.filter((x) => x.classList.contains("bad")).length,
            label,
          ).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("tip: Reset then Sum it up says 1 person, $0.00 each, and puts every setting back", () => {
    const { doc, dom } = open("tip");
    const type = (id: string, value: string) => {
      (doc.getElementById(id) as HTMLInputElement).value = value;
      doc.getElementById(id)!.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    };
    (doc.querySelector('[data-tip="25"]') as HTMLElement).click();
    click(doc, "round");
    type("bill", "80");
    type("people", "4");
    click(doc, "copy");
    expect(text(doc, "message")).toBe("4 people, $25.00 each.");
    click(doc, "reset");
    expect(text(doc, "message")).toBe("");
    click(doc, "copy");
    expect(text(doc, "message")).toBe("1 person, $0.00 each.");
    expect([
      text(doc, "bill-line"),
      text(doc, "tip"),
      text(doc, "total"),
      text(doc, "each"),
    ]).toEqual(["$0.00", "$0.00", "$0.00", "$0.00"]);
    expect((doc.getElementById("people") as HTMLInputElement).value).toBe("1");
    expect((doc.getElementById("custom") as HTMLInputElement).value).toBe("18");
    expect(doc.getElementById("exact")!.getAttribute("aria-pressed")).toBe("true");
    expect(doc.getElementById("round")!.getAttribute("aria-pressed")).toBe("false");
    expect(doc.querySelector('[data-tip="18"]')!.getAttribute("aria-pressed")).toBe("true");
  });

  it("tip: a bill of nothing, or of words, is $0.00 and never NaN", () => {
    const { doc, dom } = open("tip");
    for (const value of ["", "abc", "-"]) {
      (doc.getElementById("bill") as HTMLInputElement).value = value;
      doc.getElementById("bill")!.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      expect(doc.getElementById("each")!.textContent, value).not.toMatch(/NaN|Infinity/);
    }
    (doc.getElementById("bill") as HTMLInputElement).value = "abc";
    doc.getElementById("bill")!.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    expect(text(doc, "each")).toBe("$0.00");
  });
});

// What it was (fixed): parseFloat reads "1e999" as Infinity, so the sums said "$Infinity". Any bill with an
// exponent ("1e5" is 100000) was read as a number, which a money field should not do.
describe("the tip fixture's bill", () => {
  it("never shows Infinity for a bill typed as 1e999", () => {
    const { doc, dom } = open("tip");
    (doc.getElementById("bill") as HTMLInputElement).value = "1e999";
    doc.getElementById("bill")!.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    expect(text(doc, "each")).not.toMatch(/Infinity|NaN/);
  });

  // A bill that is itself finite can still overflow in the sums (307 nines times 18 is past the largest number),
  // and from 22 digits on a number is written as "1e+21". No bill is that large: past a million million it is 0.
  it("never shows Infinity or an exponent for a bill of 22, 307 or 308 digits", () => {
    const { doc, dom } = open("tip");
    for (const digits of [22, 307, 308]) {
      (doc.getElementById("bill") as HTMLInputElement).value = "9".repeat(digits);
      doc.getElementById("bill")!.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      for (const id of ["bill-line", "tip", "total", "each"]) {
        expect(text(doc, id), `${id}, ${digits} digits`).toMatch(/^\$\d+\.\d\d$/);
      }
    }
    // a large but real amount is still read
    (doc.getElementById("bill") as HTMLInputElement).value = "999999999";
    doc.getElementById("bill")!.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    expect(text(doc, "bill-line")).toBe("$999999999.00");
  });

  it("reads a bill written with a currency sign or word", () => {
    const { doc, dom } = open("tip");
    for (const value of ["$48.60", "48.60 €", "48.60 USD", " 48.60 "]) {
      (doc.getElementById("bill") as HTMLInputElement).value = value;
      doc.getElementById("bill")!.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      expect(text(doc, "bill-line"), value).toBe("$48.60");
    }
  });

  // Digits alone can overflow too: 310 of them pass the digits-only check and parseFloat gives Infinity.
  it("never shows Infinity for a bill of 310 digits", () => {
    const { doc, dom } = open("tip");
    (doc.getElementById("bill") as HTMLInputElement).value = "9".repeat(310);
    doc.getElementById("bill")!.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    for (const id of ["bill-line", "tip", "total", "each"]) {
      expect(text(doc, id), id).not.toMatch(/Infinity|NaN/);
    }
  });
});

describe("the tip fixture's bill: more edge cases", () => {
  const each = (value: string) => {
    const { doc, dom } = open("tip");
    (doc.getElementById("bill") as HTMLInputElement).value = value;
    doc.getElementById("bill")!.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    return ["bill-line", "tip", "total", "each"].map((id) => text(doc, id));
  };
  it("a 400-digit decimal part is a small number, not Infinity or NaN", () => {
    const out = each("1." + "5".repeat(400));
    expect(out.join(" ")).not.toMatch(/Infinity|NaN/);
    expect(out[0]).toBe("$1.56");
  });
  it("a decimal comma is a decimal point", () => {
    expect(each("48,60")[0]).toBe("$48.60");
  });
  it("a thousands comma is dropped", () => {
    expect(each("1,250.00")[0]).toBe("$1250.00");
  });
  it("a huge but finite bill (300 digits) stays finite", () => {
    expect(each("9".repeat(300)).join(" ")).not.toMatch(/Infinity|NaN/);
  });
});

describe("themedApp and the default theme", () => {
  const page = {
    "index.html":
      '<html lang="en"><head><link rel="stylesheet" href="base.css"></head><body></body></html>',
  };
  it("writes no data-theme for the default look and one for every other look", () => {
    const [first, ...others] = KIT_THEMES.map((t) => t.name);
    expect(first).toBe(DEFAULT_THEME);
    expect(themedApp(page, DEFAULT_THEME)).toMatch(/<html lang="en">/);
    for (const name of others)
      expect(themedApp(page, name)).toMatch(new RegExp(`<html[^>]*data-theme="${name}"`));
  });
});

describe("the gauge variable name", () => {
  it("no kit CSS rule or fixture uses a bare --value, and each gauge fixture sets --ring-value", () => {
    expect(code).not.toMatch(/--value/);
    for (const name of NAMES) {
      for (const [f, src] of Object.entries(files(name)))
        expect(src.replace(/\/\*[\s\S]*?\*\//g, ""), `${name}/${f}`).not.toMatch(/--value/);
    }
    for (const name of ["habits", "cards"] as const) {
      const f = files(name);
      expect(f["index.html"] + f["ui.js"], name).toContain("--ring-value");
    }
  });
});

// ---- 5. classes and ids -----------------------------------------------------------------------------------------

describe("the classes and ids the fixtures use", () => {
  const definedIn = (css: string) =>
    new Set(
      parseRules(css.replace(/\/\*[\s\S]*?\*\//g, "")).flatMap((r) =>
        [...r.selector.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map(([, name]) => name),
      ),
    );
  const kit = definedIn(BASE_CSS);

  /** Class names the script puts on things: className = ..., and classList.add / remove / contains / toggle. */
  function scriptClasses(js: string): string[] {
    const found: string[] = [];
    const literals = (s: string) =>
      [...s.matchAll(/"([^"]*)"|'([^']*)'|`([^`$]*)`/g)].map((m) => m[1] ?? m[2] ?? m[3]);
    // (\r?\n: git on Windows may hand the fixture over with CRLF, and "." stops at a \r)
    for (const line of js.split(/\r?\n/)) {
      const assign = /\.className\s*=\s*(.*)$/.exec(line);
      if (assign) found.push(...literals(assign[1]).flatMap((s) => s.split(/\s+/)));
      for (const m of line.matchAll(/classList\.(add|remove|contains|toggle)\(([^)]*)\)/g)) {
        const args = literals(m[2]);
        found.push(...(m[1] === "toggle" ? args.slice(0, 1) : args).flatMap((s) => s.split(/\s+/)));
      }
    }
    return found.filter(Boolean);
  }

  it.each(NAMES)(
    "%s: every class in the html and the script is defined by the kit or its own style.css",
    (name) => {
      const { "index.html": html, "style.css": css, "ui.js": js } = files(name);
      const own = definedIn(css);
      const doc = new JSDOM(html).window.document;
      const inHtml = [...doc.querySelectorAll("[class]")].flatMap((el) => [...el.classList]);
      const inScript = scriptClasses(js);
      expect(inHtml.length, name).toBeGreaterThan(5);
      const missing = [...new Set([...inHtml, ...inScript])].filter(
        (c) => !kit.has(c) && !own.has(c),
      );
      expect(missing, `${name}: classes defined nowhere`).toEqual([]);
    },
  );

  it("finds the classes a script adds (so the check above is not looking at nothing)", () => {
    expect(scriptClasses(files("quiz")["ui.js"])).toEqual(
      expect.arrayContaining(["good", "bad", "message"]),
    );
    expect(scriptClasses(files("habits")["ui.js"])).toEqual(
      expect.arrayContaining(["pill", "face", "quiet", "item", "done", "icon", "message"]),
    );
    expect(scriptClasses(files("cards")["ui.js"])).toContain("flipped");
    expect(scriptClasses(files("quiz")["ui.js"])).not.toContain("true");
  });

  it.each(NAMES)("%s: every id the script looks up is in index.html", (name) => {
    const { "index.html": html, "ui.js": js } = files(name);
    const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => id));
    const looked = [
      ...[...js.matchAll(/getElementById\("([^"]+)"\)/g)].map(([, id]) => id),
      ...[...js.matchAll(/\$\("([^"]+)"\)/g)].map(([, id]) => id),
      ...[...js.matchAll(/querySelector(?:All)?\("([^"]+)"\)/g)].flatMap(([, sel]) =>
        [...sel.matchAll(/#([\w-]+)/g)].map(([, id]) => id),
      ),
      ...[...js.matchAll(/\["(tab-[\w-]+)", "(panel-[\w-]+)"\]/g)].flatMap(([, a, b]) => [a, b]),
    ];
    expect(looked.length, name).toBeGreaterThan(3);
    expect(
      looked.filter((id) => !ids.has(id)),
      `${name}: ids not in index.html`,
    ).toEqual([]);
    // no id twice on a page
    const all = [...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => id);
    expect(all.length, `${name}: duplicate ids`).toBe(new Set(all).size);
  });

  it("finds ids written as $(...) and as getElementById(...)", () => {
    // cards looks everything up with $; habits with getElementById
    expect(files("cards")["ui.js"]).toMatch(/\$\("gauge"\)/);
    expect(files("habits")["ui.js"]).toMatch(/getElementById\("ring"\)/);
  });
});
