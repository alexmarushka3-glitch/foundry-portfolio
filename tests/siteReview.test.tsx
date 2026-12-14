// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import NotFound, { metadata as notFoundMetadata } from "@/app/not-found";
import sitemap from "@/app/sitemap";
import IdeaForm from "@/components/stage/IdeaForm";
import PlayerControls from "@/components/stage/PlayerControls";
import { profile } from "@/lib/profile";
import { REALITY } from "@/lib/reality";
import { THEME_COLORS, applyThemeColor } from "@/lib/themeColor";

// What the Dec 14, 2026 review of the live site found, each pinned so it does not come back.
afterEach(cleanup);

const css = readFileSync("app/globals.css", "utf8");
const source = (path: string) => readFileSync(path, "utf8");

describe("the result card's secondary buttons", () => {
  it("are written in the stage's light text, not the page's ink, which is dark on the dark window in the light theme", () => {
    expect(css).toMatch(/\.stage \.btn-ghost \{[^}]*color:\s*var\(--on-iron\);/);
  });
});

describe("the line under the idea box", () => {
  it("says about a minute, like the hero and the scope lines", () => {
    render(<IdeaForm onSubmit={() => {}} busy={false} liveAvailable />);
    const note = document.getElementById("idea-note")!.textContent!;
    expect(note).toContain("takes about a minute");
    expect(note).not.toContain("two minutes");
  });

  it("says that Enter builds and Shift+Enter makes a new line", () => {
    render(<IdeaForm onSubmit={() => {}} busy={false} liveAvailable />);
    expect(document.getElementById("idea-note")!.textContent).toMatch(
      /Enter builds it; Shift\+Enter makes a new line/,
    );
    expect(
      screen.getByLabelText(/describe your own web app/i).getAttribute("aria-keyshortcuts"),
    ).toBe("Enter");
  });
});

describe("the browser the page names", () => {
  it("is Chromium, the one the sandbox runs", () => {
    expect(profile.facts.join(" ")).toMatch(/headless Chromium/);
    expect(JSON.stringify(REALITY)).toMatch(/headless Chromium/);
    expect(profile.facts.join(" ") + JSON.stringify(REALITY)).not.toMatch(/Chrome\b/);
  });
});

describe("the 404 page", () => {
  it("has a tab title of its own and the contact links it talks about", () => {
    expect(notFoundMetadata.title).toBe("Page not found | Foundry");
    render(<NotFound />);
    expect(screen.getByRole("link", { name: profile.email }).getAttribute("href")).toBe(
      `mailto:${profile.email}`,
    );
    expect(screen.getByRole("link", { name: "LinkedIn" })).toBeTruthy();
  });
});

describe("the site's own manifest and sitemap", () => {
  it("names the site and offers the two icon sizes a home screen asks for", () => {
    const m = manifest();
    expect(m.name).toContain("Foundry");
    expect(m.start_url).toBe("/");
    expect(m.icons?.map((i) => i.src)).toEqual(["/pwa-icon/192", "/pwa-icon/512"]);
  });

  it("gives the home page a date", () => {
    expect(sitemap()[0].lastModified).toBeTruthy();
  });
});

describe("the replay slider", () => {
  it("is read out as a time, not as milliseconds", () => {
    render(
      <PlayerControls
        total={17000}
        t={5000}
        playing={false}
        speed={1}
        running={false}
        onTogglePlay={() => {}}
        onSpeed={() => {}}
        onSeek={() => {}}
      />,
    );
    expect(screen.getByRole("slider").getAttribute("aria-valuetext")).toBe("0:05 of 0:17");
  });
});

describe("the browser bar colour", () => {
  it("follows the theme the visitor picked, with one tag of its own in front of the page's two", () => {
    document.head.innerHTML =
      '<meta name="theme-color" media="(prefers-color-scheme: light)" content="#EEF0F0"><meta name="theme-color" media="(prefers-color-scheme: dark)" content="#12161A">';
    applyThemeColor("dark");
    applyThemeColor("light");
    applyThemeColor("dark");
    const metas = [...document.querySelectorAll('meta[name="theme-color"]')];
    expect(metas).toHaveLength(3);
    expect(metas[0].hasAttribute("media")).toBe(false);
    expect(metas.map((m) => m.getAttribute("content"))).toEqual([
      THEME_COLORS.dark,
      "#EEF0F0",
      "#12161A",
    ]);
  });

  it("is also set by the script that runs before first paint", () => {
    const layout = source("app/layout.tsx");
    expect(layout).toMatch(/theme-color/);
    expect(layout).toMatch(/THEME_SCRIPT = `[^`]*THEME_COLORS\.dark/);
  });
});

describe("small wording", () => {
  it("does not say 'our server' about a hosted link", () => {
    expect(source("components/stage/AppPreview.tsx")).not.toMatch(/our\s+server/);
  });
});
