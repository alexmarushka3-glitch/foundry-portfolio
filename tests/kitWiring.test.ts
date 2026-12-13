// The design base wired into the starter kit: the kit's files, what the agents may write, the README's cheat
// sheet (agents see only the first part of a file), the kit's small script, and the fixed browser checks.
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { bundleApp, appFiles } from "@/lib/bundle";
import { AGENT_SPECS } from "@/lib/pipeline/prompts";
import {
  BROWSER_COMMAND,
  kitFailures,
  RUN_CONFIG_SOURCE,
  SMOKE_SOURCE,
} from "@/lib/pipeline/sandbox";
import { MAX_TOOL_RESULT } from "@/lib/pipeline/tools";
import { createWorkspace, STARTER_SOURCE } from "@/lib/pipeline/workspace";
import { MAX_SHARE_BYTES } from "@/lib/share";
import { INTERFACE_FILES, KIT_RECIPES, LOGIC_FILES, STARTER_FILES } from "@/lib/starter";
import { BASE_CSS } from "@/lib/starterBase";

const README = STARTER_FILES["README.md"];
const css = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, "");

describe("the starter kit with the design base", () => {
  it("has the design base and the helper script as files, and its page links them in order", () => {
    expect(STARTER_FILES["base.css"]).toBe(BASE_CSS);
    expect(STARTER_FILES["kit.js"]).toMatch(/countTo/);
    const page = STARTER_FILES["index.html"];
    expect(page).toMatch(
      /<link rel="stylesheet" href="base\.css" \/>\s*<link rel="stylesheet" href="style\.css" \/>/,
    );
    expect(page).toMatch(
      /<script src="app\.js"><\/script>\s*<script src="kit\.js"><\/script>\s*<script src="ui\.js"><\/script>/,
    );
    expect(page).toMatch(/<p class="hint">/);
    // a new version of the kit: recordings made with the old one say v1
    expect(STARTER_SOURCE.commit).toBe("v2");
  });

  it("keeps the app's own stylesheet nearly empty: the look is the base's", () => {
    const own = STARTER_FILES["style.css"];
    expect(own.length).toBeLessThan(400);
    expect(own.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/i);
  });

  it("lets no agent write the design base or the helper script, and lets every agent read them", () => {
    for (const path of ["base.css", "kit.js"]) {
      expect(LOGIC_FILES.test(path), path).toBe(false);
      expect(INTERFACE_FILES.test(path), path).toBe(false);
    }
    const ws = createWorkspace();
    expect(ws.listDir(".")).toEqual(expect.arrayContaining(["base.css", "kit.js"]));
    expect(() => ws.write("base.css", "body{}")).toThrow(/Not allowed/);
    expect(() => ws.write("kit.js", "//")).toThrow(/Not allowed/);
    expect(ws.read("base.css")).toBe(BASE_CSS);
    expect(Object.keys(ws.changes())).toEqual([]);
  });

  it("bundles to one file with the base ahead of the app's own rules, and room left under the share limit", () => {
    const html = bundleApp(appFiles({}));
    const base = html.indexOf("@property --ring-value");
    const own = html.indexOf(STARTER_FILES["style.css"].trim().slice(0, 30));
    expect(base).toBeGreaterThan(0);
    expect(own).toBeGreaterThan(base);
    expect(html).not.toMatch(/<link\b[^>]*stylesheet/);
    expect(html).not.toMatch(/<script src=/);
    expect(html.indexOf("countTo")).toBeGreaterThan(own);
    // the empty kit, bundled, leaves the agents' files (three of at most 16,000 bytes each) plenty of room
    expect(Buffer.byteLength(html)).toBeLessThan(MAX_SHARE_BYTES - 3 * 16_000 - 30_000);
  });
});

describe("the README's cheat sheet", () => {
  it("fits in what one read_file call returns, with room to spare", () => {
    expect(README.length).toBeLessThan(MAX_TOOL_RESULT - 300);
    expect(README).toMatch(/^# Starter kit\n/);
  });

  it("names the five recipes, and the Project Manager's list is the same one", () => {
    expect(KIT_RECIPES.map((r) => r.name)).toEqual([
      "calculator",
      "tracker",
      "timer",
      "quiz",
      "list",
    ]);
    for (const { name } of KIT_RECIPES) {
      expect(README, name).toMatch(new RegExp(`\\n- ${name}: `));
      expect(AGENT_SPECS.pm.system, name).toContain(name);
    }
  });

  it("names only classes and tokens the design base really has", () => {
    const classes = new Set([...css.matchAll(/\.([a-z][\w-]*)/g)].map(([, name]) => name));
    const used = new Set<string>();
    for (const [, list] of README.matchAll(/class="([^"]+)"/g)) {
      for (const name of list.split(/\s+/)) used.add(name);
    }
    for (const [, name] of README.matchAll(/(?<![\w/])\.([a-z][\w-]*)/g)) used.add(name);
    // file names in the text are not classes
    for (const file of ["html", "css", "js", "md", "test"]) used.delete(file);
    expect(used.size).toBeGreaterThan(25);
    for (const name of used) expect(classes.has(name), `.${name}`).toBe(true);
    for (const [, token] of README.matchAll(/var\((--[\w-]+)\)/g)) {
      expect(css, token).toMatch(new RegExp(`\\n\\s*${token}:`));
    }
    expect(README).toContain("--ring-value");
  });

  it("says the look is fixed, and nothing about the spare look", () => {
    expect(README).toMatch(/base\.css[^\n]*read-only/i);
    expect(README).not.toMatch(/data-theme|foundry"/);
  });
});

describe("the prompts", () => {
  it("tell the Project Manager to pick a recipe and a hero, and the Interface engineer to use the kit's parts", () => {
    expect(AGENT_SPECS.pm.system).toMatch(/'Look'/);
    expect(AGENT_SPECS.pm.system).toMatch(/hero/);
    const ui = AGENT_SPECS.frontend.system;
    expect(ui).toMatch(/README\.md/);
    expect(ui).toMatch(/base\.css/);
    expect(ui).toMatch(/never (a )?raw colours?/i);
    expect(ui).toMatch(/390/);
    expect(ui).toMatch(/two stylesheet links/);
    expect(ui).toMatch(/three script tags/);
    // nobody is told the old thing: that style.css holds a base to build on
    for (const { system, name } of Object.values(AGENT_SPECS)) {
      expect(system, name).not.toMatch(/style\.css: build on the base/);
    }
    expect(AGENT_SPECS.researcher.system).toMatch(/base\.css/);
  });

  it("tell the Interface engineer that an empty box does not say where the form is", () => {
    // the tracker recipe puts the add form under the list, the list recipe over it
    expect(AGENT_SPECS.frontend.system).toMatch(/empty[^.]*never[^.]*'above'[^.]*'below'/);
    // the Project Manager often writes those words in the blueprint, which the engineer follows exactly
    expect(AGENT_SPECS.pm.system).toMatch(/empty[^.]*never[^.]*'above'[^.]*'below'/);
  });

  it("tell the Interface engineer that a stepper's box starts with a number and has no placeholder", () => {
    const ui = AGENT_SPECS.frontend.system;
    expect(ui).toMatch(/stepper[^.;]*starting number[^.;]*no placeholder/);
    // the general rule is still there for the other boxes
    expect(ui).toMatch(/every text box and text area gets a placeholder/);
    // the Project Manager, who lists each box's example, says the same
    expect(AGENT_SPECS.pm.system).toMatch(
      /placeholder text \(for a stepper's box a starting number/,
    );
  });

  it("never mention the spare look", () => {
    for (const { system, name } of Object.values(AGENT_SPECS)) {
      expect(system, name).not.toMatch(/data-theme|spare/i);
    }
  });
});

describe("the fixed browser checks", () => {
  it("check the page at a phone's width, that the design base is still linked, and hold animations still", () => {
    expect(SMOKE_SOURCE).toMatch(/width: 390/);
    expect(SMOKE_SOURCE).toMatch(/scrollWidth/);
    expect(SMOKE_SOURCE).toMatch(/base\.css/);
    // One test, so one picture as before, taken at the usual size: the phone width is set and put back inside
    // it. Not test.use({ screenshot }) in a group: Playwright refuses that, and on Dec 7, 2026 it failed every
    // paid run before the app was looked at. `npm run check:smoke` runs this file in a real browser.
    expect(SMOKE_SOURCE.match(/\ntest\(/g)).toHaveLength(1);
    expect(SMOKE_SOURCE).not.toMatch(/test\.use|test\.describe/);
    expect(SMOKE_SOURCE).toMatch(
      /const usual = page\.viewportSize\(\);\n  await page\.setViewportSize\(\{ width: 390, height: 844 \}\);\n  await page\.goto\("\/"\);[\s\S]*if \(usual\) \{\n    await page\.setViewportSize\(usual\);\n    await page\.goto\("\/"\);\n  \}\n  expect\(found\.base/,
    );
    // the look is told by a token an app has no reason to define itself
    expect(SMOKE_SOURCE).toMatch(
      /base: getComputedStyle\([^)]*\)\.getPropertyValue\("--page-art"\)/,
    );
    expect(css).toMatch(/\n\s*--page-art:/);
  });

  it("prints its own messages from the whole output before cutting it, and ends with Playwright's code", () => {
    expect(BROWSER_COMMAND).toMatch(/> \/tmp\/pw-run\.log 2>&1; code=\$\?; /);
    expect(BROWSER_COMMAND).toMatch(
      /grep -a -E 'Error: \(index\\\.html must keep[^']*' \/tmp\/pw-run\.log \| head -4; /,
    );
    expect(BROWSER_COMMAND).toMatch(/tail -c 6000 \/tmp\/pw-run\.log; exit \$code$/);
    // the grep's pattern and kitFailures' pattern find the same two messages
    const pattern = /grep -a -E '([^']*)'/.exec(BROWSER_COMMAND)![1];
    const grep = new RegExp(pattern.replace(/\\\./g, "\\."));
    for (const line of [
      "    Error: index.html must keep the base.css stylesheet link before style.css",
      "    Error: the page is 110px wider than a 390px phone screen; the element sticking out furthest is div#big",
    ]) {
      expect(grep.test(line), line).toBe(true);
      expect(kitFailures(line)).not.toBe("");
    }
    // colour codes between "Error:" and the message do not hide it
    const esc = String.fromCharCode(27);
    expect(
      kitFailures(
        `${esc}[31mError: ${esc}[39mthe page is 12px wider than a 390px phone screen; x${esc}[39m`,
      ),
    ).toBe("the page is 12px wider than a 390px phone screen; x");
    expect(RUN_CONFIG_SOURCE).toMatch(/contextOptions: \{ reducedMotion: "reduce" \}/);
  });

  it("keeps its own messages in front of the output, however long the rest is", () => {
    const wide =
      "Error: the page is 110px wider than a 390px phone screen; the element sticking out furthest is div#big.card";
    const link = "Error: index.html must keep the base.css stylesheet link before style.css";
    const out = `  1) smoke\n    ${wide}\n\n    expect(received)\n${"x".repeat(9_000)}\n  2) feature\n    ${link}\n    ${link}\n`;
    expect(kitFailures(out)).toBe(
      "the page is 110px wider than a 390px phone screen; the element sticking out furthest is div#big.card\n" +
        "index.html must keep the base.css stylesheet link before style.css",
    );
    expect(kitFailures("3 passed (4.1s)")).toBe("");
    // Playwright prints the test file's lines around a failure. The other check's message is in them as source
    // text, and must not be reported as if that check had failed too.
    const frame =
      `    ${wide}\n\n` +
      '      30 |   expect(found.base, "index.html must keep the base.css stylesheet link before style.css").toBe(true);\n' +
      '    > 31 |   expect(found.wide, "the page is " + found.wide + "px wider than a 390px phone screen; ...").toBeLessThanOrEqual(0);\n';
    expect(kitFailures(frame)).toBe(
      "the page is 110px wider than a 390px phone screen; the element sticking out furthest is div#big.card",
    );
  });
});

describe("kit.js", () => {
  function page(reduced: boolean) {
    const dom = new JSDOM(
      `<!doctype html><main><h1>T</h1><p id="n">0</p><div id="b"></div></main>`,
      { runScripts: "outside-only", pretendToBeVisual: true },
    );
    const { window } = dom;
    window.matchMedia = ((query: string) => ({
      matches: reduced && /reduce/.test(query),
    })) as unknown as typeof window.matchMedia;
    window.eval(STARTER_FILES["kit.js"]);
    return window;
  }
  const countTo = (window: unknown) =>
    (window as { countTo: (el: Element, to: number, format?: (n: number) => string) => void })
      .countTo;

  it("shows the number at once when motion is reduced", () => {
    const window = page(true);
    const el = window.document.getElementById("n")!;
    countTo(window)(el, 57.35, (n) => "$" + n.toFixed(2));
    expect(el.textContent).toBe("$57.35");
  });

  it("counts to the number and always ends on exactly it", async () => {
    const window = page(false);
    const el = window.document.getElementById("n")!;
    countTo(window)(el, 40);
    countTo(window)(el, 12); // a second call takes over from the first
    await new Promise((done) => setTimeout(done, 900));
    expect(el.textContent).toBe("12");
    expect(el.hasAttribute("aria-busy")).toBe(false);
  });

  it("hands the format whole numbers on the way to a whole number, and cents on the way to cents", async () => {
    const window = page(false);
    const seen: number[] = [];
    countTo(window)(window.document.getElementById("n")!, 3, (n) => {
      seen.push(n);
      return n + " of 5";
    });
    const cents: number[] = [];
    countTo(window)(window.document.getElementById("b")!, 57.35, (n) => {
      cents.push(n);
      return "$" + n.toFixed(2);
    });
    await new Promise((done) => setTimeout(done, 900));
    expect(seen.length).toBeGreaterThan(2);
    for (const n of seen) expect(Number.isInteger(n), String(n)).toBe(true);
    for (const n of cents)
      expect(Math.abs(n * 100 - Math.round(n * 100)), String(n)).toBeLessThan(1e-6);
    expect(window.document.getElementById("n")!.textContent).toBe("3 of 5");
    expect(window.document.getElementById("b")!.textContent).toBe("$57.35");
  });

  it("reads a number given as text", () => {
    const window = page(true);
    const el = window.document.getElementById("n")!;
    countTo(window)(el, "12" as unknown as number);
    expect(el.textContent).toBe("12");
  });

  it("shows something sensible for a value that is not a number", () => {
    const window = page(false);
    const el = window.document.getElementById("n")!;
    countTo(window)(el, Number.NaN);
    expect(el.textContent).not.toMatch(/NaN|Infinity|undefined/);
  });

  it("is plain browser script with nothing from outside and no eval", () => {
    const source = STARTER_FILES["kit.js"];
    expect(source).not.toMatch(/https?:|import |require\(|eval\(|fetch\(|localStorage/);
    expect(Buffer.byteLength(source)).toBeLessThan(3_000);
  });
});
