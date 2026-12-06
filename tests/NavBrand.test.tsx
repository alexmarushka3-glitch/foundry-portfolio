// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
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
    // the last reduced-motion block is the page-wide one. Both states must be named in a rule there that drops
    // transitions: the hidden state's own rule is more specific than a bare .brand, so .brand alone would
    // still let it fade out.
    // Only that block, up to its closing brace: the phone blocks after it must not count.
    const start = css.lastIndexOf("@media (prefers-reduced-motion: reduce) {");
    const block = css.slice(start, css.indexOf("\n}", start));
    expect(block).toContain("scroll-behavior: auto"); // it is the page-wide block
    expect(block).not.toContain("@media (max-width");
    for (const state of [".brand", '.brand[data-shown="false"]']) {
      const rules = [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector]) =>
        selector.split(",").some((s) => s.trim() === state),
      );
      expect(rules.length, `a rule naming ${state}`).toBeGreaterThan(0);
      expect(
        rules.some(([, , body]) => /transition:\s*none/.test(body)),
        `${state} drops its transition`,
      ).toBe(true);
    }
  });

  it("measures the nav again when the window is resized, since the nav is taller on a phone", () => {
    const { made, disconnect } = stubObserver();
    const height = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({ height: 64 } as DOMRect);
    const { container } = render(<Page />);
    expect(made).toHaveLength(1);
    expect(made[0].options?.rootMargin).toBe("-64px 0px 0px 0px");

    height.mockReturnValue({ height: 76 } as DOMRect);
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(made).toHaveLength(2);
    expect(disconnect).toHaveBeenCalledTimes(1); // the old one is dropped
    expect(made[1].options?.rootMargin).toBe("-76px 0px 0px 0px");
    expect(made[1].watched).toEqual([container.querySelector(".hero .lockup")]);
    // a resize that leaves the nav as tall as it was changes nothing
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(made).toHaveLength(2);
  });

  it("stops listening for resizes when it is removed", () => {
    const { made } = stubObserver();
    const height = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({ height: 64 } as DOMRect);
    const remove = vi.spyOn(window, "removeEventListener");
    const { unmount } = render(<Page />);
    unmount();
    expect(remove.mock.calls.filter(([type]) => type === "resize")).toHaveLength(1);
    // a new height would make a listener that was left behind build a second observer
    height.mockReturnValue({ height: 76 } as DOMRect);
    window.dispatchEvent(new Event("resize"));
    expect(made).toHaveLength(1);
  });

  it("shows without JavaScript: a noscript style undoes the hidden state", () => {
    stubObserver();
    const { container } = render(<Page />);
    const noscript = container.querySelector("header.nav noscript");
    expect(noscript, "a noscript element next to the link").toBeTruthy();
    // React fills a noscript only on the server, which is where a visitor without JavaScript gets it from
    const html = renderToStaticMarkup(<NavBrand />);
    const style = html.match(/<noscript><style>([^<]*)<\/style><\/noscript>/);
    expect(style, "a style inside the noscript").toBeTruthy();
    expect(style![1]).toContain(".brand[data-shown=");
    expect(style![1]).toMatch(/visibility:\s*visible/);
    expect(style![1]).toMatch(/opacity:\s*1/);
    // and the server sends the link hidden, so it never flashes at the top of the page before the script runs
    expect(html).toContain('data-shown="false"');
  });

  it("stops watching when it is removed", () => {
    const { disconnect } = stubObserver();
    const { unmount } = render(<Page />);
    unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it("watches the nav itself for a change of height where the browser can, not only window resizes", () => {
    const { made, disconnect } = stubObserver();
    const resize: { callback: () => void; watched: Element[]; disconnect: () => void }[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        private record: (typeof resize)[number];
        constructor(callback: () => void) {
          this.record = { callback, watched: [], disconnect: vi.fn() };
          resize.push(this.record);
        }
        observe(el: Element) {
          this.record.watched.push(el);
        }
        disconnect() {
          this.record.disconnect();
        }
      },
    );
    const height = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({ height: 64 } as DOMRect);
    const listen = vi.spyOn(window, "addEventListener");
    const { container, unmount } = render(<Page />);
    expect(resize).toHaveLength(1);
    expect(resize[0].watched).toEqual([container.querySelector("header.nav")]);
    expect(listen.mock.calls.filter(([type]) => type === "resize")).toHaveLength(0);
    // a font loading late makes the phone nav taller, with no window resize
    height.mockReturnValue({ height: 71 } as DOMRect);
    act(() => resize[0].callback());
    expect(made).toHaveLength(2);
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(made[1].options?.rootMargin).toBe("-71px 0px 0px 0px");
    unmount();
    expect(resize[0].disconnect).toHaveBeenCalledTimes(1);
  });

  it("has a pre-paint script in the page's head, so the logo can show before the page's own script has loaded", () => {
    const layout = readFileSync(join(process.cwd(), "app", "layout.tsx"), "utf8");
    const head = layout.slice(layout.indexOf("<head>"), layout.indexOf("</head>"));
    expect(head).toContain("<script dangerouslySetInnerHTML={{ __html: NAV_BRAND_SCRIPT }} />");
    expect(layout).toContain('import { NAV_BRAND_SCRIPT } from "@/lib/navBrandScript";');
    // the link itself carries no script: React would warn about one whenever it draws the link in the browser
    expect(renderToStaticMarkup(<NavBrand />)).not.toContain("<script");
    const css = readFileSync(join(process.cwd(), "app", "globals.css"), "utf8");
    const hidden = css.indexOf('\n.brand[data-shown="false"] {');
    const override = css.match(
      /\nhtml\[data-nav-brand="show"\] \.brand\[data-shown="false"\] \{([^}]*)\}/,
    );
    expect(override, "a rule that shows the link when the script has marked the page").toBeTruthy();
    expect(override![1]).toMatch(/visibility:\s*visible/);
    expect(override![1]).toMatch(/opacity:\s*1/);
    expect(override!.index!).toBeGreaterThan(hidden);
  });

  it("takes over from the pre-paint script only once it knows where the hero is", () => {
    const done = vi.fn();
    (window as { __navBrandDone?: () => void }).__navBrandDone = done;
    try {
      const { made } = stubObserver();
      render(<Page />);
      expect(done).not.toHaveBeenCalled();
      act(() => made[0].callback([{ isIntersecting: false }]));
      expect(done).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("link", { name: "Foundry" }).getAttribute("data-shown")).toBe("true");
      cleanup();
      // with nothing to watch it is shown at once, and takes over at once
      vi.unstubAllGlobals();
      done.mockClear();
      render(<Page />);
      expect(done).toHaveBeenCalledTimes(1);
    } finally {
      delete (window as { __navBrandDone?: () => void }).__navBrandDone;
    }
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
