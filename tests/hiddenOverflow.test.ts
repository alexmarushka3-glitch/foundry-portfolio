// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AGENT_SPECS } from "@/lib/pipeline/prompts";
import {
  AFTER_USE_SOURCE,
  HIDDEN_NOTE,
  MEASURE_SOURCE,
  SMOKE_SOURCE,
  afterUseFailures,
  kitFailures,
} from "@/lib/pipeline/sandbox";

type Measured = { wide: number; widest: string; hidden: boolean };

/**
 * jsdom has no layout: an element's right edge comes from its data-right attribute (default 0), and the
 * computed style gets the browser's defaults for the few properties the measure reads.
 */
function run(body: string, { scrollWidth = 390, innerWidth = 390 } = {}): Measured {
  document.body.innerHTML = body;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const right = Number(this.getAttribute("data-right") ?? 0);
    return {
      right,
      left: 0,
      top: 0,
      bottom: 20,
      width: right > 0 ? right : 0,
      height: 20,
    } as DOMRect;
  });
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((el: Element) => {
    const s = real(el);
    const pick = (prop: string, fallback: string) => s.getPropertyValue(prop) || fallback;
    return {
      display: pick("display", "block"),
      visibility: pick("visibility", "visible"),
      opacity: pick("opacity", "1"),
      position: pick("position", "static"),
      transform: pick("transform", "none"),
      overflowX: pick("overflow-x", "visible"),
      textOverflow: pick("text-overflow", "clip"),
      whiteSpace: pick("white-space", "normal"),
    } as unknown as CSSStyleDeclaration;
  });
  Object.defineProperty(window, "innerWidth", { value: innerWidth, configurable: true });
  Object.defineProperty(document.documentElement, "scrollWidth", {
    value: scrollWidth,
    configurable: true,
  });
  return new Function(`return (${MEASURE_SOURCE})()`)() as Measured;
}

const big = (extra = "", tag = "div") =>
  `<${tag} id="big" class="card" data-right="500" ${extra}>too wide</${tag}>`;

describe("MEASURE_SOURCE as source", () => {
  it("is valid JavaScript for a function", () => {
    expect(typeof new Function("return " + MEASURE_SOURCE)()).toBe("function");
  });

  it("is used whole by the smoke test and by the check after use", () => {
    expect(SMOKE_SOURCE).toContain(MEASURE_SOURCE);
    expect(AFTER_USE_SOURCE).toContain(MEASURE_SOURCE);
  });

  it("puts HIDDEN_NOTE into both checks' messages", () => {
    expect(SMOKE_SOURCE).toContain(HIDDEN_NOTE);
    expect(AFTER_USE_SOURCE).toContain(HIDDEN_NOTE);
  });
});

describe("MEASURE_SOURCE in a document", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("a page that fits is not wide", () => {
    expect(run(`<main><p data-right="300">hi</p></main>`)).toEqual({
      wide: 0,
      widest: "",
      hidden: false,
    });
  });

  it("a page that scrolls reports the scroll amount, not hidden", () => {
    const m = run(`<main>${big()}</main>`, { scrollWidth: 520 });
    expect(m).toEqual({ wide: 130, widest: "div#big.card", hidden: false });
  });

  it("a page that does not scroll but has an in-flow element past the edge is hidden", () => {
    const m = run(`<main>${big()}</main>`);
    expect(m).toEqual({ wide: 110, widest: "div#big.card", hidden: true });
  });

  it("names the widest of several cut elements", () => {
    const m = run(
      `<main><div id="a" data-right="450">a</div><div id="b" data-right="600">b</div></main>`,
    );
    expect(m).toMatchObject({ wide: 210, widest: "div#b", hidden: true });
  });

  it("one pixel past the edge is not counted", () => {
    expect(run(`<main><p data-right="391">x</p></main>`).wide).toBe(0);
  });

  it("an element too small to see is not counted", () => {
    expect(run(`<main><p data-right="2" style="display:block">x</p></main>`).hidden).toBe(false);
  });

  it.each([
    ["inside a part that scrolls sideways", `<div style="overflow-x: auto">${big()}</div>`],
    ["inside a part with overflow-x scroll", `<div style="overflow-x: scroll">${big()}</div>`],
    [
      "inside one line cut with nowrap",
      `<div style="overflow-x: hidden; white-space: nowrap">${big()}</div>`,
    ],
    [
      "inside one line cut with an ellipsis",
      `<div style="overflow-x: clip; text-overflow: ellipsis">${big()}</div>`,
    ],
    ["with a fixed ancestor", `<div style="position: fixed">${big()}</div>`],
    ["with an absolute ancestor", `<div style="position: absolute">${big()}</div>`],
    ["when itself placed absolutely", big(`style="position: absolute"`)],
    ["when it has a transform", big(`style="transform: translateX(300px)"`)],
    ["when display none", big(`style="display: none"`)],
    ["inside a display none ancestor", `<div style="display: none">${big()}</div>`],
    ["when not visible", big(`style="visibility: hidden"`)],
    ["when fully transparent", big(`style="opacity: 0"`)],
  ])("is left out %s", (_name, inner) => {
    expect(run(`<main>${inner}</main>`)).toEqual({ wide: 0, widest: "", hidden: false });
  });

  it("a plain overflow-x: hidden wrapper (no nowrap, no ellipsis) does not excuse it", () => {
    const m = run(`<main style="overflow-x: hidden">${big()}</main>`);
    expect(m).toMatchObject({ wide: 110, hidden: true, widest: "div#big.card" });
  });

  it("an excused element does not hide a counted one beside it", () => {
    const m = run(
      `<main><div style="overflow-x: auto"><div id="in" data-right="900">x</div></div><div id="out" data-right="450">y</div></main>`,
    );
    expect(m).toMatchObject({ wide: 60, widest: "div#out", hidden: true });
  });

  it("uses the window's width as the edge", () => {
    expect(
      run(`<main><p data-right="450">x</p></main>`, { innerWidth: 500, scrollWidth: 500 }).wide,
    ).toBe(0);
  });
});

describe("failure lines that carry HIDDEN_NOTE", () => {
  const after = `the page is 110px wider than a 390px phone screen after the test "a"; the element sticking out furthest is div#big.card${HIDDEN_NOTE}. This comes from our own check`;
  const smoke = `the page is 110px wider than a 390px phone screen; the element sticking out furthest is div#big.card${HIDDEN_NOTE}`;

  it("afterUseFailures still returns the after-use line, note included", () => {
    expect(afterUseFailures(`noise\nError: ${after}\nmore`)).toBe(after);
    expect(afterUseFailures(`Error: ${after}`)).toContain("It is hidden, not laid out to fit");
  });

  it("afterUseFailures still ignores the smoke line with the note", () => {
    expect(afterUseFailures(`Error: ${smoke}`)).toBe("");
  });

  it("kitFailures puts the smoke line with the note in front, whole", () => {
    expect(kitFailures(`lots of noise\nError: ${smoke}\nmore`)).toBe(smoke);
  });
});

describe("the Interface engineer's brief", () => {
  it("says not to hide what sticks out", () => {
    const s = AGENT_SPECS.frontend.system;
    expect(s).toContain("never hide it");
    expect(s).toMatch(/no overflow-x: hidden or clip/);
  });

  it("is the only brief that says it", () => {
    for (const [name, spec] of Object.entries(AGENT_SPECS)) {
      if (name === "frontend") continue;
      expect(spec.system, name).not.toMatch(/overflow-x/);
    }
  });
});
