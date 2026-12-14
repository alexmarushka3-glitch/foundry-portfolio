import { describe, expect, it } from "vitest";
import { BASE_CSS } from "@/lib/starterBase";

// The browser tests (e2e/kit.spec.ts, @kit) prove a long word cannot widen a phone page. These check the
// two rules that do it are still in the sheet, so a trim of the stylesheet cannot drop them unnoticed.
const code = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, "");

function ruleBody(selector: string): string {
  const start = code.indexOf(`\n${selector} {`);
  expect(start, `rule "${selector}" exists`).toBeGreaterThanOrEqual(0);
  return code.slice(start, code.indexOf("}", start));
}

describe("the kit breaks a very long word", () => {
  it("lets body break a word or address anywhere", () => {
    expect(ruleBody("body")).toMatch(/overflow-wrap:\s*anywhere;/);
  });

  it("keeps a short pill on one line without nowrap: it keeps its width and wraps only past its box", () => {
    const pill = ruleBody(".badge,\n.pill");
    expect(pill).not.toMatch(/white-space:\s*nowrap/);
    expect(pill).toMatch(/flex:\s*none;/);
    expect(pill).toMatch(/max-width:\s*100%;/);
  });
});
