// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { NAV_BRAND_SCRIPT } from "@/lib/navBrandScript";

type Handover = { __navBrandDone?: () => void };

/** A nav 64px high and the hero's logo and name, whose bottom edge the test moves. */
function page(lockupBottom: { value: number }) {
  document.body.innerHTML =
    '<header class="nav"><a class="brand" data-shown="false">Foundry</a></header>' +
    '<section class="hero"><div class="lockup"><h1>Foundry</h1></div></section>';
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    return { bottom: this.classList.contains("lockup") ? lockupBottom.value : 64 } as DOMRect;
  });
}

const shown = () => document.documentElement.getAttribute("data-nav-brand");

afterEach(() => {
  (window as Handover).__navBrandDone?.();
  delete (window as Handover).__navBrandDone;
  document.documentElement.removeAttribute("data-nav-brand");
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("the nav brand's pre-paint script", () => {
  it("does nothing until the page scrolls, so the nav logo stays hidden at the top", () => {
    const bottom = { value: 300 };
    page(bottom);
    new Function(NAV_BRAND_SCRIPT)();
    expect(shown()).toBeNull();
    window.dispatchEvent(new Event("scroll"));
    expect(shown()).toBeNull();
  });

  it("marks the page once the hero's logo and name are under the nav, and unmarks it when they are back", () => {
    const bottom = { value: 300 };
    page(bottom);
    new Function(NAV_BRAND_SCRIPT)();
    bottom.value = 64; // just gone under the nav
    window.dispatchEvent(new Event("scroll"));
    expect(shown()).toBe("show");
    bottom.value = 65;
    window.dispatchEvent(new Event("scroll"));
    expect(shown()).toBeNull();
  });

  it("hands over: after __navBrandDone the mark is gone and scrolling no longer sets it", () => {
    const bottom = { value: -500 };
    page(bottom);
    new Function(NAV_BRAND_SCRIPT)();
    window.dispatchEvent(new Event("scroll"));
    expect(shown()).toBe("show");
    (window as Handover).__navBrandDone!();
    expect(shown()).toBeNull();
    window.dispatchEvent(new Event("scroll"));
    expect(shown()).toBeNull();
  });

  it("leaves a page with no hero alone, and never throws", () => {
    document.body.innerHTML = '<header class="nav"></header>';
    expect(() => new Function(NAV_BRAND_SCRIPT)()).not.toThrow();
    expect(() => window.dispatchEvent(new Event("scroll"))).not.toThrow();
    expect(shown()).toBeNull();
  });

  it("cannot close its own script tag", () => {
    expect(NAV_BRAND_SCRIPT).not.toMatch(/<\/?script|<!--/i);
  });
});
