import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { profile } from "@/lib/profile";

// Dec 14, 2026 site review: the tab read "Foundry | Alex Marushka", which says nothing about what the site is.
describe("the home page's tab title", () => {
  it("says what Foundry is, then who built it", () => {
    expect(profile.tabTitle).toBe("Foundry: an eight-agent web app builder | Alex Marushka");
    expect(profile.tabTitle.startsWith(`${profile.headline}: `)).toBe(true);
    expect(profile.tabTitle.endsWith(` | ${profile.name}`)).toBe(true);
  });

  it("is the title the layout gives every page that sets none of its own", () => {
    expect(readFileSync("app/layout.tsx", "utf8")).toMatch(/\n  title: profile\.tabTitle,\r?\n/);
  });

  it("leaves the 404 page, the installed app's name and the share picture as they were", () => {
    expect(readFileSync("app/not-found.tsx", "utf8")).toContain(
      'title: "Page not found | Foundry"',
    );
    expect(readFileSync("app/manifest.ts", "utf8")).toContain(
      "name: `${profile.headline} | ${profile.name}`",
    );
    expect(readFileSync("app/opengraph-image.tsx", "utf8")).not.toContain("tabTitle");
  });
});
