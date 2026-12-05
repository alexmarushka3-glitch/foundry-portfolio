// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import NavBrand from "@/components/NavBrand";

type Callback = (entries: { isIntersecting: boolean }[]) => void;

/** A stand-in IntersectionObserver that records what it was given and lets the test fire it. */
function stubObserver() {
  const made: { callback: Callback; options?: IntersectionObserverInit; watched: Element[] }[] = [];
  const disconnect = vi.fn();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      private record: (typeof made)[number];
      constructor(callback: Callback, options?: IntersectionObserverInit) {
        this.record = { callback, options, watched: [] };
        made.push(this.record);
      }
      observe(el: Element) {
        this.record.watched.push(el);
      }
      disconnect = disconnect;
    },
  );
  return { made, disconnect };
}

/** The page around the nav brand: a nav 64px high and the hero's logo and name. */
function Page() {
  return (
    <>
      <header className="nav">
        <NavBrand />
      </header>
      <section className="hero">
        <div className="lockup">
          <h1>Foundry</h1>
        </div>
      </section>
    </>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("NavBrand", () => {
  it("links to the top of the page with the logo and the site's name", () => {
    stubObserver();
    const { container } = render(<Page />);
    const link = container.querySelector("a.brand")!;
    expect(link.getAttribute("href")).toBe("#top");
    expect(link.textContent).toBe("Foundry");
    expect(link.querySelector("svg[aria-hidden='true']")).toBeTruthy();
  });

  it("starts hidden and watches the hero's logo and name", () => {
    const { made } = stubObserver();
    const { container } = render(<Page />);
    expect(container.querySelector("a.brand")!.getAttribute("data-shown")).toBe("false");
    expect(made).toHaveLength(1);
    expect(made[0].watched).toEqual([container.querySelector(".hero .lockup")]);
  });

  it("shows once the hero's logo and name have scrolled away, and hides again when they are back", () => {
    const { made } = stubObserver();
    const { container } = render(<Page />);
    const link = container.querySelector("a.brand")!;
    act(() => made[0].callback([{ isIntersecting: false }]));
    expect(link.getAttribute("data-shown")).toBe("true");
    act(() => made[0].callback([{ isIntersecting: true }]));
    expect(link.getAttribute("data-shown")).toBe("false");
  });

  it("goes by the newest report when the browser hands over several at once", () => {
    const { made } = stubObserver();
    const { container } = render(<Page />);
    const link = container.querySelector("a.brand")!;
    // oldest first: on screen, then gone
    act(() => made[0].callback([{ isIntersecting: true }, { isIntersecting: false }]));
    expect(link.getAttribute("data-shown")).toBe("true");
    act(() => made[0].callback([{ isIntersecting: false }, { isIntersecting: true }]));
    expect(link.getAttribute("data-shown")).toBe("false");
    // nothing to go by: it stays as it was
    act(() => made[0].callback([]));
    expect(link.getAttribute("data-shown")).toBe("false");
  });

  it("counts the hero as gone once it is under the sticky nav, not only past the top of the window", () => {
    const { made } = stubObserver();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      height: 63.6,
    } as DOMRect);
    render(<Page />);
    expect(made[0].options?.rootMargin).toBe("-64px 0px 0px 0px");
  });

  it("does not fade for visitors who asked for reduced motion", () => {
    const css = readFileSync(join(process.cwd(), "app", "globals.css"), "utf8").replace(
      /\/\*[\s\S]*?\*\//g,
      "",
    );
    // the last reduced-motion block is the page-wide one; .brand must be in a rule there that drops transitions
    const block = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce) {"));
    const rules = [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector]) =>
      selector.split(",").some((s) => s.trim() === ".brand"),
    );
    expect(rules.length, "a rule naming .brand").toBeGreaterThan(0);
    expect(rules.some(([, , body]) => /transition:\s*none/.test(body))).toBe(true);
  });

  it("stops watching when it is removed", () => {
    const { disconnect } = stubObserver();
    const { unmount } = render(<Page />);
    unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it("is simply shown when there is no hero to wait for, or the browser cannot watch one", () => {
    // no IntersectionObserver in this jsdom
    const first = render(<Page />);
    expect(first.container.querySelector("a.brand")!.getAttribute("data-shown")).toBe("true");
    first.unmount();
    // an observer, but no hero on the page
    const { made } = stubObserver();
    render(<NavBrand />);
    expect(screen.getByRole("link", { name: "Foundry" }).getAttribute("data-shown")).toBe("true");
    expect(made).toHaveLength(0);
  });
});
