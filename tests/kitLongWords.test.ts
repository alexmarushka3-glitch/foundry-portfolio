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

  it("still gives text boxes, selects and buttons the page's font and colour", () => {
    // one rule for all four: a rule added in the middle of this list once took the first three out of it
    expect(code).toMatch(
      /\ninput,\s*select,\s*textarea,\s*button \{[^}]*font:\s*inherit;[^}]*color:\s*inherit;/,
    );
  });

  it("does not break a button's label to make room for its neighbours", () => {
    expect(ruleBody("button")).toMatch(/overflow-wrap:\s*break-word;/);
  });

  it("keeps a pill on one line and cuts one that is wider than its box", () => {
    const pill = ruleBody(".badge,\n.pill");
    expect(pill).toMatch(/white-space:\s*nowrap;/);
    expect(pill).toMatch(/max-width:\s*100%;/);
    expect(pill).toMatch(/overflow:\s*clip;/);
    // without this Safari squeezes a clipped pill beside a long name
    expect(pill).toMatch(/flex-shrink:\s*0;/);
  });

  it("caps every element at the width of its box, at no specificity, so an app's own rule wins", () => {
    expect(ruleBody(":where(body *)")).toMatch(/max-width:\s*100%;/);
    // a rule of its own, straight after the end of another: nothing but :where() in its selector, so
    // any class or element rule of an app beats it
    expect(code).toMatch(/\}\s*\n:where\(body \*\) \{/);
  });

  it("keeps a capped picture in shape and wraps a long line of code", () => {
    expect(ruleBody(":where(img, video)")).toMatch(/height:\s*auto;/);
    expect(ruleBody("pre")).toMatch(/white-space:\s*pre-wrap;/);
  });

  it("wraps a list row only when it holds more than one pill", () => {
    expect(ruleBody(".item:has(> :where(.badge, .pill) ~ :where(.badge, .pill))")).toMatch(
      /flex-wrap:\s*wrap;/,
    );
    expect(ruleBody(".item")).not.toMatch(/flex-wrap/);
  });

  it("caps a pill in a list row, so the name and the × beside it keep their room", () => {
    expect(ruleBody(".item > :where(.badge, .pill)")).toMatch(/max-width:\s*60%;/);
  });

  it("lets an amount in a dotted row keep its own width, and wraps one that is wider than most of the row", () => {
    const amount = ruleBody(".line > :last-child");
    expect(amount).toMatch(/flex:\s*none;/);
    expect(amount).toMatch(/max-width:\s*70%;/);
    expect(amount).toMatch(/overflow-wrap:\s*anywhere;/);
    expect(amount).toMatch(/text-align:\s*end;/);
    // a cut amount would show a wrong number
    expect(amount).not.toMatch(/white-space:\s*nowrap/);
    expect(amount).not.toMatch(/overflow:\s*(clip|hidden)/);
  });

  it("keeps the total row and every media block from cutting or squeezing an amount again", () => {
    const total = ruleBody(".line.total");
    expect(total).not.toMatch(/white-space:\s*nowrap/);
    expect(total).not.toMatch(/overflow(-x)?:\s*(clip|hidden)/);
    expect(total).not.toMatch(/text-overflow/);
    // only these rules may name a .line; a later one could undo the wrap
    const selectors = [...code.matchAll(/(^|\n)([^\n{}@]*\.line[^\n{]*)\{/g)].map((m) =>
      m[2].trim(),
    );
    expect(selectors.sort()).toEqual(
      [".line", ".line.total", ".line::before", ".line > :last-child"].sort(),
    );
    // a media block (forced colours, reduced motion, ...) must not restyle a row
    for (const m of code.matchAll(/@media[^{]*\{/g)) {
      let depth = 1;
      let end = m.index! + m[0].length;
      while (depth > 0 && end < code.length)
        (depth += code[end] === "{" ? 1 : code[end] === "}" ? -1 : 0), end++;
      expect(code.slice(m.index!, end)).not.toMatch(/\.line/);
    }
  });
});
