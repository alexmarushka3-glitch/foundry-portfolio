// More checks on the kit wiring: kit.js in a fake page (counting both ways, formats, odd values, no animation
// support), what the agents' tools show of the bigger kit, what the bundle does with a changed index.html,
// and the recipes' class names.
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { appFiles, bundleApp } from "@/lib/bundle";
import { MAX_TOOL_RESULT, runTool } from "@/lib/pipeline/tools";
import { createWorkspace } from "@/lib/pipeline/workspace";
import { KIT_RECIPES, STARTER_FILES } from "@/lib/starter";
import { BASE_CSS } from "@/lib/starterBase";

type Win = Window &
  typeof globalThis & {
    countTo: (el: Element, to: unknown, format?: (n: number) => string) => void;
    step: (ms: number) => void;
  };

type Options = {
  reduced?: boolean;
  noRaf?: boolean;
  animate?: boolean;
  html?: string;
};

/** A page with kit.js loaded, a hand-driven animation clock, and a recorder for element.animate. */
function page({ reduced = false, noRaf = false, animate = false, html }: Options = {}) {
  const dom = new JSDOM(
    html ?? `<!doctype html><main><h1>T</h1><p id="a">0</p><p id="b">0</p></main>`,
    { runScripts: "outside-only", pretendToBeVisual: true },
  );
  const window = dom.window as unknown as Win;
  const calls: { part: Element; keyframes: unknown; options: Record<string, unknown> }[] = [];
  window.matchMedia = ((query: string) => ({
    matches: reduced && /reduce/.test(query),
  })) as unknown as typeof window.matchMedia;
  if (animate) {
    (window.Element.prototype as unknown as { animate: unknown }).animate = function (
      this: Element,
      keyframes: unknown,
      options: Record<string, unknown>,
    ) {
      calls.push({ part: this, keyframes, options });
    };
  }
  // a clock the test moves by hand: every queued frame runs with the new time
  let now = 0;
  let id = 0;
  const queue = new Map<number, (t: number) => void>();
  if (noRaf) {
    delete (window as unknown as Record<string, unknown>).requestAnimationFrame;
    delete (window as unknown as Record<string, unknown>).cancelAnimationFrame;
  } else {
    window.requestAnimationFrame = ((cb: (t: number) => void) => {
      queue.set(++id, cb);
      return id;
    }) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = ((n: number) => {
      queue.delete(n);
    }) as typeof window.cancelAnimationFrame;
  }
  window.step = (ms: number) => {
    now += ms;
    const run = [...queue.entries()];
    queue.clear();
    for (const [, cb] of run) cb(now);
  };
  window.eval(STARTER_FILES["kit.js"]);
  return { window, calls };
}

const el = (w: Win, id: string) => w.document.getElementById(id)!;

describe("countTo", () => {
  it("counts down as well as up, and every shown value is a plain number", () => {
    const { window } = page();
    const n = el(window, "a");
    const seen: string[] = [];
    window.countTo(n, 100);
    window.step(16);
    for (let i = 0; i < 40 && n.hasAttribute("aria-busy"); i++) {
      seen.push(n.textContent!);
      window.step(16);
    }
    expect(n.textContent).toBe("100");
    window.countTo(n, 20);
    for (let i = 0; i < 60 && n.hasAttribute("aria-busy"); i++) {
      seen.push(n.textContent!);
      window.step(16);
    }
    expect(n.textContent).toBe("20");
    expect(seen.length).toBeGreaterThan(5);
    for (const text of seen) expect(text).toMatch(/^\d+$/);
    // on the way down the numbers fall between 100 and 20
    const down = seen.slice(-10).map(Number);
    expect(Math.max(...down)).toBeLessThan(100);
    expect(Math.min(...down)).toBeGreaterThanOrEqual(20);
  });

  it("uses the format function for every frame, and ends on its text for the exact value", () => {
    const { window } = page();
    const n = el(window, "a");
    const seen: string[] = [];
    window.countTo(n, 57.35, (v) => "$" + v.toFixed(2));
    for (let i = 0; i < 60 && n.hasAttribute("aria-busy"); i++) {
      window.step(16);
      seen.push(n.textContent!);
    }
    for (const text of seen) expect(text).toMatch(/^\$\d+\.\d\d$/);
    expect(n.textContent).toBe("$57.35");
    expect(n.hasAttribute("aria-busy")).toBe(false);
  });

  it("keeps two elements apart when both count at once", () => {
    const { window } = page();
    const a = el(window, "a");
    const b = el(window, "b");
    window.countTo(a, 80);
    window.countTo(b, 30);
    expect(a.getAttribute("aria-busy")).toBe("true");
    expect(b.getAttribute("aria-busy")).toBe("true");
    window.step(16);
    window.step(600);
    expect(a.textContent).toBe("80");
    expect(b.textContent).toBe("30");
    expect(a.hasAttribute("aria-busy") || b.hasAttribute("aria-busy")).toBe(false);
  });

  it("ends on the newest value when called again mid-count, with one frame loop left", () => {
    const { window } = page();
    const n = el(window, "a");
    window.countTo(n, 90);
    window.step(16);
    window.step(100);
    window.countTo(n, 10);
    window.step(16);
    window.step(700);
    expect(n.textContent).toBe("10");
    expect(n.hasAttribute("aria-busy")).toBe(false);
    window.step(700);
    expect(n.textContent).toBe("10");
  });

  it("shows the same value at once, without waiting, when it is already shown", () => {
    const { window } = page();
    const n = el(window, "a");
    window.countTo(n, 0);
    expect(n.textContent).toBe("0");
    expect(n.hasAttribute("aria-busy")).toBe(false);
  });

  it("treats Infinity, null and undefined as 0 and never shows NaN or undefined", () => {
    for (const bad of [Infinity, -Infinity, null, undefined, {}, Number.NaN]) {
      const { window } = page();
      const n = el(window, "a");
      window.countTo(n, 50);
      window.step(16);
      window.step(600);
      window.countTo(n, bad);
      for (let i = 0; i < 60 && n.hasAttribute("aria-busy"); i++) {
        expect(n.textContent, String(bad)).not.toMatch(/NaN|Infinity|undefined|null/);
        window.step(16);
      }
      expect(n.textContent, String(bad)).toBe("0");
      expect(n.hasAttribute("aria-busy"), String(bad)).toBe(false);
    }
  });

  it("shows the final value at once, and clears aria-busy, when there is no requestAnimationFrame", () => {
    const { window } = page({ noRaf: true });
    const n = el(window, "a");
    n.setAttribute("aria-busy", "true");
    window.countTo(n, 33, (v) => v + "!");
    expect(n.textContent).toBe("33!");
    expect(n.hasAttribute("aria-busy")).toBe(false);
    // and a second call still works
    window.countTo(n, 5);
    expect(n.textContent).toBe("5");
  });

  it("clears aria-busy with reduced motion, even if it was set before", () => {
    const { window } = page({ reduced: true });
    const n = el(window, "a");
    n.setAttribute("aria-busy", "true");
    window.countTo(n, 7);
    expect(n.textContent).toBe("7");
    expect(n.hasAttribute("aria-busy")).toBe(false);
  });

  it("ends on the number with aria-busy cleared when the same count is started again part-way", () => {
    const { window } = page();
    const n = el(window, "a");
    window.countTo(n, 70);
    window.step(16);
    window.step(100);
    // jump straight to the value being shown by a count of 70 -> 70 is not equal mid-count, so finish via full run
    window.countTo(n, 70);
    window.step(16);
    window.step(700);
    expect(n.textContent).toBe("70");
    expect(n.hasAttribute("aria-busy")).toBe(false);
  });
});

describe("kit.js entrance", () => {
  it("animates nothing with reduced motion, and leaves main's own animation alone", async () => {
    const dom = new JSDOM(
      `<!doctype html><main style="animation: fade 1s"><h1>T</h1><p>x</p></main>`,
      {
        runScripts: "outside-only",
        pretendToBeVisual: true,
      },
    );
    const window = dom.window as unknown as Win;
    const calls: unknown[] = [];
    (window.Element.prototype as unknown as { animate: unknown }).animate = () => calls.push(1);
    window.matchMedia = ((q: string) => ({
      matches: /reduce/.test(q),
    })) as typeof window.matchMedia;
    window.eval(STARTER_FILES["kit.js"]);
    await new Promise((done) => setTimeout(done, 30));
    expect(calls).toHaveLength(0);
    const main = window.document.querySelector("main")!;
    expect(main.style.animation).toContain("fade");
  });

  it("animates each of main's first ten children once with growing delays, and turns main's animation off", async () => {
    const items = Array.from({ length: 14 }, (_, i) => `<p id="p${i}">${i}</p>`).join("");
    const { window, calls } = page({
      animate: true,
      html: `<!doctype html><main style="animation: fade 1s">${items}</main>`,
    });
    await new Promise((done) => setTimeout(done, 30));
    expect(calls).toHaveLength(10);
    const main = window.document.querySelector("main")!;
    expect(main.style.animation).toBe("none");
    calls.forEach((call, i) => {
      expect(call.part).toBe(main.children[i]);
      expect(call.options.delay).toBe(i * 55);
    });
    const delays = calls.map((c) => c.options.delay as number);
    expect([...delays].sort((a, b) => a - b)).toEqual(delays);
    expect(new Set(delays).size).toBe(10);
  });

  it("does not fail on a page with no main", async () => {
    const { window, calls } = page({ animate: true, html: `<!doctype html><div><p>x</p></div>` });
    await new Promise((done) => setTimeout(done, 30));
    expect(calls).toHaveLength(0);
    const n = window.document.querySelector("p")!;
    window.countTo(n, 3);
    window.step(16);
    window.step(700);
    expect(n.textContent).toBe("3");
  });

  it("does not fail when the browser has no element.animate, and leaves main's style alone", async () => {
    const { window } = page({
      html: `<!doctype html><main style="animation: fade 1s"><h1>T</h1></main>`,
    });
    await new Promise((done) => setTimeout(done, 30));
    expect(window.document.querySelector("main")!.style.animation).toContain("fade");
  });
});

describe("the kit's own tests do not need the helper", () => {
  it("app.js and the starter unit tests never mention kit.js or countTo", () => {
    for (const [path, body] of Object.entries(STARTER_FILES)) {
      if (path === "app.js" || /^tests\//.test(path)) {
        expect(body, path).not.toMatch(/kit\.js|countTo/);
      }
    }
  });
});

describe("the tools with the bigger kit", () => {
  const ws = () => createWorkspace();

  it("read_file on base.css returns exactly the first MAX_TOOL_RESULT characters, with no how-to-switch-looks comment", () => {
    expect(BASE_CSS.length).toBeGreaterThan(MAX_TOOL_RESULT);
    const out = runTool(ws(), "researcher", "read_file", { path: "base.css" });
    expect(out.ok).toBe(true);
    expect(out.text).toHaveLength(MAX_TOOL_RESULT);
    expect(out.text).toBe(BASE_CSS.slice(0, MAX_TOOL_RESULT));
    const comments = [...out.text.matchAll(/\/\*[\s\S]*?\*\//g)].map((m) => m[0]);
    for (const c of comments) expect(c).not.toMatch(/data-theme|switch.{0,10}look/i);
  });

  it("grep caps at 40 lines of at most 160 characters, and leaves the design base out", () => {
    const hits = createWorkspace().grep("[{};:]");
    expect(hits).toHaveLength(40);
    // base.css sorts first and has 1,200 lines: searched, it took every hit for a word such as "button"
    for (const pattern of ["[{};:]", "button", "input", "var\\(--"]) {
      for (const hit of createWorkspace().grep(pattern)) expect(hit).not.toMatch(/^base\.css:/);
    }
    // an app's own file is found, whatever the base holds
    const written = createWorkspace();
    written.write("ui.js", 'document.getElementById("add").addEventListener("click", addButton);');
    expect(written.grep("button").some((hit) => hit.startsWith("ui.js:"))).toBe(true);
    for (const hit of hits) {
      const body = hit.replace(/^[\w./-]+:\d+: /, "");
      expect(body.length).toBeLessThanOrEqual(160);
    }
    const out = runTool(ws(), "frontend", "grep", { pattern: "var\\(--" });
    expect(out.text.split("\n").length).toBeLessThanOrEqual(40);
  });

  it("list_dir shows base.css and kit.js to the researcher", () => {
    const out = runTool(ws(), "researcher", "list_dir", { path: "." });
    expect(out.text.split("\n")).toEqual(expect.arrayContaining(["base.css", "kit.js"]));
  });

  it("refuses base.css and kit.js to both engineers, however the path is spelled", () => {
    for (const agent of ["frontend", "backend"] as const) {
      for (const path of ["base.css", "kit.js", "./base.css", "/kit.js", "tests/../base.css"]) {
        const w = ws();
        const out = runTool(w, agent, "write_file", { path, content: "x" });
        expect(out.ok, `${agent} ${path}`).toBe(false);
        expect(out.text, `${agent} ${path}`).toMatch(/may not write/);
        expect(w.changes()).toEqual({});
        expect(w.read("base.css")).toBe(BASE_CSS);
      }
    }
    const out = runTool(ws(), "frontend", "write_file", { path: "style.css", content: "/* ok */" });
    expect(out.ok).toBe(true);
  });
});

describe("bundleApp with an agent-written index.html", () => {
  const own = "/* mine */ .mine { color: red; }";
  const bundle = (html: string) =>
    bundleApp({ "index.html": html, "style.css": own, "ui.js": "/* ui */" });
  const page = (head: string, scripts: string) =>
    `<!doctype html><html><head><title>t</title>${head}</head><body><main><h1>t</h1></main>${scripts}</body></html>`;
  const both = `<link rel="stylesheet" href="base.css"><link rel="stylesheet" href="style.css">`;
  const allScripts = `<script src="app.js"></script><script src="kit.js"></script><script src="ui.js"></script>`;

  it("keeps both stylesheets, base first, and all three scripts", () => {
    const html = bundle(page(both, allScripts));
    expect(html.indexOf("@property --ring-value")).toBeGreaterThan(0);
    expect(html.indexOf("@property --ring-value")).toBeLessThan(html.indexOf("/* mine */"));
    expect(html).toContain("countTo");
    expect(html).not.toMatch(/<link\b[^>]*stylesheet|<script src=/);
  });

  it("leaves the design base out when the base.css link is dropped", () => {
    const html = bundle(page(`<link rel="stylesheet" href="style.css">`, allScripts));
    expect(html).not.toContain("@property --ring-value");
    expect(html).toContain("/* mine */");
  });

  it("puts the app's rules ahead of the base when style.css is linked first", () => {
    const html = bundle(
      page(
        `<link rel="stylesheet" href="style.css"><link rel="stylesheet" href="base.css">`,
        allScripts,
      ),
    );
    expect(html.indexOf("/* mine */")).toBeLessThan(html.indexOf("@property --ring-value"));
  });

  it("leaves the helper out when the kit.js script is dropped", () => {
    const html = bundle(page(both, `<script src="app.js"></script><script src="ui.js"></script>`));
    expect(html).not.toContain("countTo");
    expect(html).toContain("/* ui */");
  });
});

describe("the recipes", () => {
  const classes = new Set(
    [...BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]),
  );

  it("each name only classes that the design base has, and each names at least four", () => {
    for (const { name, parts } of KIT_RECIPES) {
      const used = [...parts.matchAll(/(?<![\w/])\.([a-z][\w-]*)/g)].map((m) => m[1]);
      expect(used.length, name).toBeGreaterThanOrEqual(4);
      for (const c of used) expect(classes.has(c), `${name}: .${c}`).toBe(true);
    }
  });

  it("are all in the README exactly as written, and appFiles({}) still holds every kit file", () => {
    for (const { name, parts } of KIT_RECIPES) {
      expect(STARTER_FILES["README.md"]).toContain(`- ${name}: ${parts}`);
    }
    expect(Object.keys(appFiles({}))).toEqual(
      expect.arrayContaining(["base.css", "kit.js", "index.html", "style.css", "app.js", "ui.js"]),
    );
  });
});
