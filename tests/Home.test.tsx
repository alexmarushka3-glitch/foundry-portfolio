// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "@/app/page";
import { profile } from "@/lib/profile";

beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ live: false })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Home page", () => {
  it("opens with the Foundry title, the longer description and one line that names who built it; the contact links stay in About and the footer", () => {
    const { container } = render(<Home />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Foundry");
    expect(screen.getByText(profile.intro)).toBeTruthy();
    // The byline and its contact links were taken out of the hero on Dec 1, 2026 (Alex: they repeat further down).
    // On Dec 14, 2026 one line came back, on Alex's word after a site review: a recruiter on a phone otherwise reads
    // ten screens before learning who built this. It names Alex and the school and links to About; no contact links.
    const hero = container.querySelector(".hero")!;
    expect(hero.querySelector(".byline")).toBeNull();
    expect(hero.querySelector("a[href^='mailto:']")).toBeNull();
    const by = hero.querySelector(".hero-by")!;
    expect(by.textContent).toBe("Built by Alex Marushka, University of Chicago");
    expect(
      [...by.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]),
    ).toEqual([[profile.name, "#about"]]);
    expect(hero.querySelectorAll("a")).toHaveLength(3); // the two buttons and the name
    expect(container.querySelector(`#about a[href='mailto:${profile.email}']`)).toBeTruthy();
    expect(container.querySelector(`footer a[href='mailto:${profile.email}']`)).toBeTruthy();
    // the "recruiting for consulting and tech roles" line was taken off the page on Dec 1, 2026 (Alex's request)
    expect(container.textContent).not.toMatch(/recruiting/i);
    // About is still the one place on the page with his class year and what he studies
    expect(container.querySelector("#about")!.textContent).toMatch(
      /I'm Alex Marushka, a Business Economics student at the University of Chicago, class of 2029/,
    );
  });

  it("has no closing band: the page ends with About and then the footer", () => {
    const { container } = render(<Home />);
    expect(container.querySelector("section.closing")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Try it yourself" })).toBeNull();
    const main = container.querySelector("main")!;
    expect(main.lastElementChild?.id).toBe("about");
    // The hero's button says what pressing it does: the first example starts playing when the drawing comes into view.
    // "Build a web app" is the demo's own heading, and no link carries that name any more.
    expect(screen.getAllByRole("link", { name: "Watch it build" })).toHaveLength(1);
    expect(screen.queryByRole("link", { name: "Build a web app" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Build a web app" })).toBeTruthy();
  });

  it("has one nav brand link, reachable by its name and shown when the browser cannot watch the hero", () => {
    render(<Home />);
    const link = screen.getByRole("link", { name: "Foundry" });
    expect(link.className).toBe("brand");
    expect(link.getAttribute("href")).toBe("#top");
    expect(link.getAttribute("data-shown")).toBe("true");
  });

  it("shows the logo in the nav and next to the title, hidden from screen readers", () => {
    const { container } = render(<Home />);
    const marks = container.querySelectorAll("svg[aria-hidden='true']");
    expect(container.querySelector(".nav .brand svg")).toBeTruthy();
    // the nav's copy is the first thing in the header, and there is only one
    expect(container.querySelector("header.nav")!.firstElementChild?.className).toBe("brand");
    expect(container.querySelectorAll("a.brand")).toHaveLength(1);
    expect(container.querySelector(".hero .hero-mark")).toBeTruthy();
    expect(marks.length).toBeGreaterThanOrEqual(2);
  });

  it("builds the hero from three direct children: the logo lockup with the only h1, the tagline, and the side column", () => {
    const { container } = render(<Home />);
    const hero = container.querySelector("section.hero")!;
    expect([...hero.children].map((c) => c.className)).toEqual([
      "lockup",
      "hero-tagline",
      "hero-side",
    ]);
    expect(hero.querySelectorAll("h1").length).toBe(1);
    expect(container.querySelectorAll("h1").length).toBe(1);
    expect(hero.querySelector(":scope > .lockup > .hero-mark")).toBeTruthy();
    expect(hero.querySelector(":scope > .lockup > h1")).toBeTruthy();
    expect(hero.querySelector(".hero-main")).toBeNull();
    const side = hero.querySelector(":scope > .hero-side")!;
    expect(side.querySelector(".hero-lede")).toBeTruthy();
    expect(side.querySelector(".hero-actions")).toBeTruthy();
    expect([...side.children].map((c) => c.className)).toEqual([
      "hero-lede",
      "hero-actions",
      "hero-by",
    ]);
  });

  it("has no <mark> element and no duplicate id on the full page, and the steps section is named by its heading", () => {
    const { container } = render(<Home />);
    expect(container.querySelectorAll("mark")).toHaveLength(0);
    const ids = [...container.querySelectorAll("[id]")].map((e) => e.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    expect(container.querySelectorAll("#steps-title")).toHaveLength(1);
    expect(screen.getByRole("region", { name: "What a live run does" })).toBeTruthy();
  });

  it("shows the word Foundry beside the hero logo, as the page's visible h1", () => {
    const { container } = render(<Home />);
    const h1 = container.querySelector(".hero .lockup > h1")!;
    expect(h1.textContent).toBe("Foundry");
    expect(h1.className).toBe("hero-name");
    expect(h1.classList.contains("sr-only")).toBe(false);
    expect(h1.getAttribute("aria-hidden")).toBeNull();
    // the mark comes first, the word after it (side by side)
    expect([...container.querySelector(".hero .lockup")!.children].map((c) => c.tagName)).toEqual([
      "svg",
      "H1",
    ]);
  });

  it("names the site in the nav and links the sections in page order, with no projects or made-up dashboard on the home page", () => {
    render(<Home />);
    const nav = within(screen.getByRole("navigation", { name: "Sections" }));
    expect(nav.getAllByRole("link").map((a) => a.textContent)).toEqual([
      "Demo",
      "Project",
      "Scope",
      "About",
    ]);
    expect(screen.getByRole("link", { name: "Foundry" }).getAttribute("href")).toBe("#top");

    const ids = [...document.querySelectorAll("main > section")].map((s) => s.id);
    expect(ids.indexOf("demo")).toBeLessThan(ids.indexOf("project"));
    expect(ids.indexOf("project")).toBeLessThan(ids.indexOf("reality"));
    expect(ids.indexOf("reality")).toBeLessThan(ids.indexOf("about"));
    expect(ids).not.toContain("projects");
    expect(ids).not.toContain("dashboard");
  });

  it("links the resume PDF from the header, outside the section links", () => {
    const { container } = render(<Home />);
    const resume = container.querySelector(".nav > a.nav-resume");
    expect(resume?.textContent).toBe("Resume");
    expect(resume?.getAttribute("href")).toBe("/Alex-Marushka-Resume.pdf");
  });

  it("has no link to the admin demo page, and every nav link points at a real section", () => {
    const { container } = render(<Home />);
    expect(container.querySelector("a[href='/admin-demo']")).toBeNull();
    for (const a of container.querySelectorAll(".nav nav a")) {
      const id = a.getAttribute("href")!.slice(1);
      expect(container.querySelector(`#${id}`), `section #${id}`).toBeTruthy();
    }
  });

  it("links the Figma file from the footer in a new tab and says only what was designed there", () => {
    const { container } = render(<Home />);
    const link = container.querySelector(
      "footer a[href='https://www.figma.com/design/v5zPLfGAnzLqH8NKEcKDdN']",
    )!;
    expect(link.textContent).toBe("Design in Figma");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toMatch(/noreferrer|noopener/);
    expect(container.querySelector("footer")!.textContent).toContain(
      "The Figma file holds the icons, the diagram and the share picture.",
    );
  });

  it("repeats the contact links in the footer", () => {
    const { container } = render(<Home />);
    const footer = container.querySelector("footer")!;
    expect(footer.querySelector(`a[href='mailto:${profile.email}']`)).toBeTruthy();
    expect(footer.querySelector("a[href='/Alex-Marushka-Resume.pdf']")).toBeTruthy();
  });

  it("has a short case study for recruiters, with the decisions under it", () => {
    render(<Home />);
    const section = within(document.getElementById("project")!);
    expect(section.getByRole("heading", { name: "The project in short" })).toBeTruthy();
    for (const term of ["The question", "What I built", "What happened", "My part"])
      expect(section.getByText(term)).toBeTruthy();
    expect(section.getByRole("heading", { name: "Decisions that mattered" })).toBeTruthy();
  });
});
