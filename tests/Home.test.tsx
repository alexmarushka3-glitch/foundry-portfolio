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
  it("opens with the Foundry title, the longer description, and who built it", () => {
    const { container } = render(<Home />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Foundry");
    expect(screen.getByText(profile.intro)).toBeTruthy();
    expect(container.querySelector(".hero .byline")?.textContent).toMatch(
      /Alex Marushka, Business Economics student at the University of Chicago, class of 2029/,
    );
  });

  it("shows the logo in the nav and next to the title, hidden from screen readers", () => {
    const { container } = render(<Home />);
    const marks = container.querySelectorAll("svg[aria-hidden='true']");
    expect(container.querySelector(".nav .brand svg")).toBeTruthy();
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
    expect(side.querySelector(".byline")).toBeTruthy();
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
