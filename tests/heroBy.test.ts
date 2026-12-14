import { describe, expect, it } from "vitest";
import { profile } from "@/lib/profile";

// tests/copy.test.ts scans a fixed list of profile fields; `profile.name` and `profile.school` (the hero's
// "Built by" line) are not in it, so they are checked here.
describe("hero byline copy", () => {
  const line = `Built by ${profile.name}, ${profile.school}`;

  it("names the school and carries no email address, link or contact detail", () => {
    expect(profile.school).toBe("University of Chicago");
    expect(line).not.toMatch(/@|https?:|www\.|\.com|\d{3}/i);
  });

  it("makes no review, success or reliability claim", () => {
    expect(line).not.toMatch(/\breviewed\b|passed (code )?review|success rate|\breliabl/i);
    expect(line).not.toMatch(/\bpublished\b|\bhosted by\b/i);
  });
});
