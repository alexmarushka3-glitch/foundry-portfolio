// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AboutSection, ProjectSection, ScopeSection, SiteFooter } from "@/components/home/Lower";
import { profile } from "@/lib/profile";
import { REALITY } from "@/lib/reality";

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
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const BANNED = /\breviewed\b|passed (code )?review|reliab|success rate/i;
const webApps = (text: string) => (text.match(/web app/gi) ?? []).length;

describe("lower home sections", () => {
  it("keeps the project section id and heading, with the case rows, the diagram and the decisions", () => {
    const { container } = render(<ProjectSection />);
    const section = container.querySelector("section#project")!;
    expect(section).toBeTruthy();
    expect(
      within(section as HTMLElement).getByRole("heading", {
        level: 2,
        name: "The project in short",
      }),
    ).toBeTruthy();
    expect(section.querySelectorAll("dl.case dt")).toHaveLength(profile.caseStudy.length);
    expect(section.querySelector("figure, .hiw")).toBeTruthy();
    expect(section.querySelectorAll("ul.lessons > li")).toHaveLength(profile.lessons.length);
    for (const l of profile.lessons) {
      expect(
        within(section as HTMLElement).getByRole("heading", { level: 4, name: l.title }),
      ).toBeTruthy();
    }
  });

  it("keeps the scope section id, one expandable line per item, and the hint", () => {
    const { container } = render(<ScopeSection />);
    const section = container.querySelector("section#reality")!;
    expect(section).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Scope and limits" })).toBeTruthy();
    expect(section.textContent).toContain("Select any line for the detail.");
    const total = REALITY.reduce((n, c) => n + c.items.length, 0);
    expect(section.querySelectorAll("details > summary")).toHaveLength(total);
    for (const col of REALITY) {
      expect(
        within(section as HTMLElement).getByRole("heading", { level: 3, name: col.heading }),
      ).toBeTruthy();
    }
  });

  it("keeps the about section id with every paragraph and the contact links", () => {
    const { container } = render(<AboutSection />);
    const section = container.querySelector("section#about")!;
    expect(section).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "About" })).toBeTruthy();
    for (const para of profile.about) expect(section.textContent).toContain(para);
    expect(section.querySelector(`a[href='mailto:${profile.email}']`)).toBeTruthy();
  });

  // Dec 14, 2026 site review: on a desktop the right half of About was empty. The contact links now sit there
  // under a heading of their own; the words and the links are the same.
  it("puts the contact links in a block of their own after the paragraphs, under a 'Get in touch' heading", () => {
    const { container } = render(<AboutSection />);
    const block = container.querySelector("#about .about-contact")!;
    expect(block).toBeTruthy();
    const heading = screen.getByRole("heading", { level: 3, name: "Get in touch" });
    expect(block.contains(heading)).toBe(true);
    expect([...block.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([
      `mailto:${profile.email}`,
      ...profile.links.map((l) => l.href),
    ]);
    const text = container.querySelector("#about .about")!;
    expect(text.querySelector("a")).toBeNull();
    // the paragraphs come first, then the links
    expect(text.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // The closing band ("Try it yourself") was removed on Dec 1, 2026 at Alex's request. What it linked is still
  // on the page: the resume from About and the footer, the demo from the hero.
  it("keeps the resume link in About and the footer now that the closing band is gone", () => {
    expect(profile.resume).toBe("/Alex-Marushka-Resume.pdf");
    expect("closing" in profile).toBe(false);
    // `title` was read by nothing (the page description comes from `pitch`); removed Dec 1, 2026
    expect("title" in profile).toBe(false);
    const about = render(<AboutSection />).container;
    expect(about.querySelector(`a[href='${profile.resume}']`)).toBeTruthy();
    expect(about.textContent).not.toMatch(BANNED);
    expect(webApps(about.textContent ?? "")).toBeLessThanOrEqual(1); // "web app" once per section
    cleanup();
    const footer = render(<SiteFooter />).container;
    expect(footer.querySelector(`a[href='${profile.resume}']`)).toBeTruthy();
  });

  it("keeps the footer text, the site-code link and the Figma link with its note", () => {
    const { container } = render(<SiteFooter />);
    const footer = container.querySelector("footer")!;
    expect(footer.textContent).toContain("Built with Claude Code.");
    expect(footer.textContent).toContain("Vercel Web Analytics, without cookies");
    expect(
      footer.querySelector("a[href='https://github.com/alexmarushka3-glitch/foundry-portfolio']"),
    ).toBeTruthy();
    const figma = footer.querySelector(`a[href='${profile.figma.href}']`)!;
    expect(figma.getAttribute("target")).toBe("_blank");
    expect(figma.getAttribute("rel")).toContain("noreferrer");
    expect(footer.textContent).toContain(profile.figma.note);
    expect(footer.querySelector(`a[href='mailto:${profile.email}']`)).toBeTruthy();
  });
});
