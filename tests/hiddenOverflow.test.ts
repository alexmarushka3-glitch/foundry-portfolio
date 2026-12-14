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
 * jsdom has no layout: an element's right edge comes from its data-right attribute (default 0, so an
 * ancestor without one ends left of everything), and the computed style gets the browser's defaults for the
 * few properties the measure reads. bodyStyle and htmlStyle set the inline style of body and html.
 */
function run(
  body: string,
  { scrollWidth = 390, innerWidth = 390, bodyStyle = "", htmlStyle = "" } = {},
): Measured {
  document.body.innerHTML = body;
  document.body.setAttribute("style", bodyStyle);
  document.documentElement.setAttribute("style", htmlStyle);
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
const h1 = `<h1 data-right="100">Title</h1>`;
const HIDE = "overflow-x: hidden";
const CLIP = "overflow-x: clip";
const BIG = { wide: 110, widest: "div#big.card", hidden: true };
const NONE = { wide: 0, widest: "", hidden: false };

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
    document.body.removeAttribute("style");
    document.documentElement.removeAttribute("style");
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

  it("a page that does not scroll and has nothing cutting it does not count what sticks out", () => {
    expect(run(`<main>${h1}${big()}</main>`)).toEqual(NONE);
  });

  describe("hidden by the page itself or by a part around the h1", () => {
    it("body with overflow-x hidden", () => {
      expect(run(`<main>${big()}</main>`, { bodyStyle: HIDE })).toEqual(BIG);
    });

    it("body with overflow-x clip", () => {
      expect(run(`<main>${big()}</main>`, { bodyStyle: CLIP })).toEqual(BIG);
    });

    it("html with overflow-x hidden, body visible", () => {
      expect(run(`<main>${big()}</main>`, { htmlStyle: HIDE })).toEqual(BIG);
    });

    it("html with overflow-x clip, body visible", () => {
      expect(run(`<main>${big()}</main>`, { htmlStyle: CLIP })).toEqual(BIG);
    });

    it.each([HIDE, CLIP])("a wrapper that holds the h1 with %s", (style) => {
      const m = run(`<div style="${style}" data-right="390">${h1}${big()}</div>`);
      expect(m).toEqual(BIG);
    });

    it("the h1 may sit deeper than the element's own cutting ancestor chain", () => {
      const m = run(
        `<div style="${HIDE}" data-right="390"><header>${h1}</header><section>${big()}</section></div>`,
      );
      expect(m).toEqual(BIG);
    });

    it("names the furthest of several cut elements", () => {
      const m = run(
        `<main><div id="a" data-right="450">a</div><div id="b" data-right="600">b</div></main>`,
        { bodyStyle: HIDE },
      );
      expect(m).toEqual({ wide: 210, widest: "div#b", hidden: true });
    });

    it("names the furthest of several elements cut by a wrapper around the h1", () => {
      const m = run(
        `<div style="${HIDE}" data-right="390">${h1}<p id="a" data-right="450">a</p><p id="b" data-right="700">b</p></div>`,
      );
      expect(m).toEqual({ wide: 310, widest: "p#b", hidden: true });
    });

    it("an inner part that does not cut the element (its edge is not left of it) is skipped", () => {
      // The track ends at 600, past the element's 500: it cuts nothing, so the body decides.
      const m = run(`<div id="in" style="${HIDE}" data-right="600">${big()}</div>`, {
        bodyStyle: HIDE,
      });
      // the track itself sticks out to 600 and is cut by the body: it is what is named
      expect(m).toEqual({ wide: 210, widest: "div#in", hidden: true });
    });

    it("an inner part with the same right edge as the element does not cut it either", () => {
      const m = run(`<div id="in" style="${HIDE}" data-right="500">${big()}</div>`, {
        bodyStyle: HIDE,
      });
      expect(m).toEqual({ wide: 110, widest: "div#in", hidden: true });
    });

    it("an inner non-cutting part is skipped and a wrapper around the h1 decides", () => {
      const m = run(
        `<div style="${HIDE}" data-right="390">${h1}<div id="in" style="${HIDE}" data-right="600">${big()}</div></div>`,
      );
      expect(m).toEqual({ wide: 210, widest: "div#in", hidden: true });
    });
  });

  describe("a small part cutting its own inside does not count", () => {
    const track = (inner: string) => `<div style="${HIDE}" data-right="390">${inner}</div>`;

    it("a progress track that does not hold the h1", () => {
      expect(run(`<main>${h1}${track(big())}</main>`)).toEqual(NONE);
    });

    it("the same with clip", () => {
      const m = run(`<main>${h1}<div style="${CLIP}" data-right="390">${big()}</div></main>`);
      expect(m).toEqual(NONE);
    });

    it("even when body also hides overflow: the nearest cutter wins", () => {
      expect(run(`<main>${h1}${track(big())}</main>`, { bodyStyle: HIDE })).toEqual(NONE);
    });

    it("even when html also hides overflow", () => {
      expect(run(`<main>${h1}${track(big())}</main>`, { htmlStyle: HIDE })).toEqual(NONE);
    });

    it("a page with no h1 and a cutting wrapper", () => {
      expect(run(`<main>${track(big())}</main>`)).toEqual(NONE);
    });

    it("no cutting ancestor at all", () => {
      expect(run(`<main><section>${h1}${big()}</section></main>`)).toEqual(NONE);
    });

    it("a track inside the h1 wrapper still wins as the nearest cutter", () => {
      const m = run(`<div style="${HIDE}" data-right="390">${h1}${track(big())}</div>`);
      expect(m).toEqual(NONE);
    });
  });

  it("one pixel past the edge is not counted", () => {
    expect(run(`<main><p data-right="391">x</p></main>`).wide).toBe(0);
  });

  it("an element too small to see is not counted", () => {
    expect(run(`<main><p data-right="2" style="display:block">x</p></main>`).hidden).toBe(false);
  });

  // Each of these would count under a hidden body or a hidden wrapper around the h1, so the result of 0
  // shows the exclusion, not the lack of a cutter.
  it.each([
    ["inside a part that scrolls sideways", `<div style="overflow-x: auto">${big()}</div>`],
    ["inside a part with overflow-x scroll", `<div style="overflow-x: scroll">${big()}</div>`],
    [
      "inside one line cut with nowrap",
      `<div style="${HIDE}; white-space: nowrap" data-right="390">${h1}${big()}</div>`,
    ],
    [
      "inside one line cut with an ellipsis",
      `<div style="${CLIP}; text-overflow: ellipsis" data-right="390">${h1}${big()}</div>`,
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
    expect(run(`<main>${inner}</main>`, { bodyStyle: HIDE })).toEqual(NONE);
  });

  it("an element inside a part that scrolls does not stop a counted one beside it", () => {
    const m = run(
      `<main><div style="overflow-x: auto"><div id="in" data-right="900">x</div></div><div id="out" data-right="450">y</div></main>`,
      { bodyStyle: HIDE },
    );
    expect(m).toEqual({ wide: 60, widest: "div#out", hidden: true });
  });

  it("an excused element does not hide a counted one beside it, with an h1 wrapper", () => {
    const m = run(
      `<div style="${HIDE}" data-right="390">${h1}<div style="position: fixed"><div id="in" data-right="900">x</div></div><div id="out" data-right="450">y</div></div>`,
    );
    expect(m).toEqual({ wide: 60, widest: "div#out", hidden: true });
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
