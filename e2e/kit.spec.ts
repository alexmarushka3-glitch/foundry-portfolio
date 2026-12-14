// The starter kit's design base in a real browser (@kit: Chrome, and Firefox and WebKit with test:ui:browsers).
// The unit tests only read the stylesheet's text; these check what it draws. The pages are the hand-written
// design samples in tests/fixtures/kit (not agent output) and the empty kit, set straight into the page: no
// request to the site is made.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { appFiles, bundleApp } from "../lib/bundle";
import { themedApp } from "../lib/kitSheet";
import { SMOKE_SOURCE } from "../lib/pipeline/sandbox";

const ROOT = join(process.cwd(), "tests", "fixtures", "kit");
const sample = (name: string) =>
  themedApp(
    Object.fromEntries(
      readdirSync(join(ROOT, name)).map((file) => [
        file,
        readFileSync(join(ROOT, name, file), "utf8"),
      ]),
    ),
    "night",
  );
const tooWide = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test.use({ contextOptions: { reducedMotion: "reduce" } });

for (const width of [320, 390]) {
  test(`@kit no sample scrolls sideways at ${width}px, at any gauge value`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const name of ["tip", "habits", "cards", "quiz"]) {
      await page.setContent(sample(name));
      expect(await tooWide(page), name).toBeLessThanOrEqual(0);
      if (!(await page.locator(".ring").count())) continue;
      const worst = await page.evaluate(() => {
        const ring = document.querySelector<HTMLElement>(".ring")!;
        let most = 0;
        for (let value = 0; value <= 100; value += 1) {
          ring.style.setProperty("--ring-value", String(value));
          most = Math.max(most, document.documentElement.scrollWidth - window.innerWidth);
        }
        return most;
      });
      expect(worst, `${name}: the gauge at some value`).toBeLessThanOrEqual(0);
    }
  });
}

test("@kit the half gauge keeps its shape and width in every kind of parent", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.setContent(sample("cards"));
  const ring = await page.evaluate(() =>
    document.querySelector(".ring.half")!.outerHTML.replace(/id="[^"]*"/g, ""),
  );
  const cases: [string, string, number][] = [
    [
      "a plain wrapper in the hero",
      `<div class="hero"><div>${ring}<p>Card 1 of 3</p></div></div>`,
      240,
    ],
    [
      "a wrapper in a row",
      `<div class="row"><div><span class="label">Progress</span>${ring}</div></div>`,
      240,
    ],
    ["an inline-block", `<div style="display:inline-block">${ring}</div>`, 240],
    ["a 150px column", `<div style="width:150px">${ring}</div>`, 150],
    [
      "a stretching flex row",
      `<div style="display:flex;align-items:stretch;width:180px;height:200px">${ring}</div>`,
      180,
    ],
  ];
  for (const [label, html, wide] of cases) {
    const box = await page.evaluate((markup) => {
      document.getElementById("probe")?.remove();
      const probe = document.createElement("div");
      probe.id = "probe";
      probe.innerHTML = markup;
      document.querySelector("main")!.prepend(probe);
      const rect = probe.querySelector(".ring")!.getBoundingClientRect();
      return { w: rect.width, h: rect.height };
    }, html);
    expect(box.w, label).toBeCloseTo(wide, 0);
    // half a circle as wide as the box, plus half the bar's width (7px) for the round ends
    expect(Math.abs(box.h - (box.w / 2 + 7)), `${label}: ${box.w} by ${box.h}`).toBeLessThan(1);
    expect(await tooWide(page), label).toBeLessThanOrEqual(0);
  }
});

test("@kit the gauge's round end sits on the end of its bar", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.setContent(sample("habits"));
  for (const value of [25, 50, 75]) {
    const off = await page.evaluate((v) => {
      const ring = document.querySelector<HTMLElement>(".ring")!;
      ring.style.setProperty("--ring-value", String(v));
      const box = ring.getBoundingClientRect();
      const hand = getComputedStyle(ring, "::after");
      // the hand is a thin box from the rim to the centre, turned about the centre by the value
      const matrix = new DOMMatrixReadOnly(hand.transform);
      const angle = (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI;
      return { angle: (angle + 360) % 360, centre: box.width / 2, height: parseFloat(hand.height) };
    }, value);
    expect(off.angle, `value ${value}`).toBeCloseTo(value * 3.6, 0);
    // from 6px inside the rim (plus the 2px dotted border) down to the centre
    expect(off.height, `value ${value}`).toBeCloseTo(off.centre - 8, 0);
  }
});

test("@kit a tick box, a radio button and a switch stay in the line of their words", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.setContent(sample("habits"));
  const rows = await page.evaluate(() => {
    const box = document.createElement("div");
    box.className = "card";
    box.innerHTML =
      '<label id="l1"><input type="checkbox" checked /> <span>Remember me</span></label>' +
      '<p id="l2"><input type="radio" checked aria-label="r" /> <span>Pick this</span></p>' +
      '<label id="l3"><input type="checkbox" class="switch" role="switch" checked /> <span>Remind me</span></label>';
    document.querySelector("main")!.prepend(box);
    return ["l1", "l2", "l3"].map((id) => {
      const el = document.getElementById(id)!;
      const control = el.querySelector("input")!.getBoundingClientRect();
      const words = el.querySelector("span")!.getBoundingClientRect();
      return (
        words.left > control.right - 1 && words.top < control.bottom && words.bottom > control.top
      );
    });
  });
  expect(rows).toEqual([true, true, true]);
});

test("@kit × keeps its full width beside a long name", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.setContent(sample("habits"));
  await page
    .getByLabel("New habit")
    .fill("A habit with a very long name that goes on and on past the edge");
  await page.getByRole("button", { name: "Add habit" }).click();
  const widths = await page.evaluate(() =>
    [...document.querySelectorAll("button.icon")].map((b) => b.getBoundingClientRect().width),
  );
  expect(widths.length).toBeGreaterThan(3);
  for (const w of widths) expect(w).toBeGreaterThanOrEqual(44);
  expect(await tooWide(page)).toBeLessThanOrEqual(0);
});

// A web address or one very long word has no place to break. Without `overflow-wrap` on the page it runs past
// the edge of a phone screen (seen on Dec 14, 2026 in apps the agents built, typed into by a script).
const UNBROKEN =
  "https://example.com/" + "averyveryverylongunbrokenaddresswithoutanyspaces".repeat(2);
for (const width of [320, 390]) {
  test(`@kit one very long word typed into a sample does not push the page past ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const typed: string[] = [];
    for (const name of ["tip", "habits", "cards", "quiz"]) {
      await page.setContent(sample(name));
      for (const box of await page.locator('input[type="text"], input:not([type]), textarea').all())
        if (await box.isVisible()) await box.fill(UNBROKEN);
      for (const button of await page.getByRole("button", { name: /^(add|save)/i }).all())
        if (await button.isVisible()) await button.click();
      if (await page.getByText(UNBROKEN).count()) typed.push(name);
      expect(await tooWide(page), name).toBeLessThanOrEqual(0);
    }
    // the word did reach a page: a sample with a list took it
    expect(typed).toContain("habits");
  });
}

test("@kit a long word in the kit's own parts stays on the page, and short labels beside long text stay whole", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.setContent(
    bundleApp(
      appFiles({
        "index.html": appFiles({})["index.html"].replace(
          "</main>",
          `<section class="card"><h2>${UNBROKEN}</h2><p id="plain">Ordinary words stay whole here</p>
           <ul class="list"><li class="item"><span class="grow">${UNBROKEN}</span><button class="icon" aria-label="Remove">×</button></li><li class="item"><span>A fairly long ordinary title that needs more than one line on a phone screen</span><span class="pill" id="short">Due today</span><button id="remove">Remove</button></li></ul>
           <p><span class="pill">${UNBROKEN}</span></p></section></main>`,
        ),
      }),
    ),
  );
  expect(await tooWide(page)).toBeLessThanOrEqual(0);
  // one line each: a short sentence, and a short pill and a button beside a long title that is not .grow
  for (const id of ["#plain", "#short", "#remove"]) {
    const lines = await page.locator(id).evaluate((el) => {
      const style = getComputedStyle(el);
      const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      return (el.getBoundingClientRect().height - padding) / parseFloat(style.lineHeight);
    });
    expect(lines, id).toBeLessThan(1.5);
  }
});

for (const width of [320, 390]) {
  test(`@kit a long pill in a list row and a long amount in a dotted row stay on a ${width}px page`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.setContent(
      bundleApp(
        appFiles({
          "index.html": appFiles({})["index.html"].replace(
            "</main>",
            `<section class="card">
             <ul class="list"><li class="item"><span class="grow">Milk</span><span class="pill" id="longpill">${UNBROKEN}</span><button class="icon" aria-label="Remove">×</button></li>
             <li class="item"><span class="grow">A fairly long ordinary title that needs more than one line</span><span class="pill" id="tag">Due today</span><button class="icon" aria-label="Remove">×</button></li></ul>
             <div class="line"><span>Paid to</span><span id="longamount">${UNBROKEN}</span></div>
             <div class="line"><span>Rent for the flat on the second floor</span><span id="amount">$1,248.60</span></div>
             <div class="line total"><span>Answered</span><span id="count">2 of 5</span></div>
             </section></main>`,
          ),
        }),
      ),
    );
    expect(await tooWide(page)).toBeLessThanOrEqual(0);
    // the long ones are really on the page, inside the card
    const card = (await page.locator("section.card").last().boundingBox())!;
    for (const id of ["#longpill", "#longamount"]) {
      const box = (await page.locator(id).boundingBox())!;
      expect(box.width, id).toBeGreaterThan(40);
      expect(box.x + box.width, id).toBeLessThanOrEqual(card.x + card.width + 0.5);
    }
    // the × beside the long pill is still on the page
    const remove = (await page.getByRole("button", { name: "Remove" }).first().boundingBox())!;
    expect(remove.x + remove.width).toBeLessThanOrEqual(width);
    // one line each: an ordinary pill, an ordinary amount, and a count with spaces in it
    for (const id of ["#tag", "#amount", "#count"]) {
      const lines = await page.locator(id).evaluate((el) => {
        const style = getComputedStyle(el);
        const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
        return (el.getBoundingClientRect().height - padding) / parseFloat(style.lineHeight);
      });
      expect(lines, id).toBeLessThan(1.5);
    }
    // an ordinary pill is not cut: all of its text fits its box
    const cut = await page.locator("#tag").evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(cut).toBeLessThanOrEqual(0);
    // a too-long amount is not cut either (a cut amount shows a wrong number): it wraps, every character in its box
    const long = await page.locator("#longamount").evaluate((el) => {
      const style = getComputedStyle(el);
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      // the last, shorter line ends at the box's right edge only if the amount is set against the end
      const rects = [...range.getClientRects()];
      const last = rects[rects.length - 1];
      return {
        lines: box.height / parseFloat(style.lineHeight),
        overflow: style.overflowX,
        textLeft: text.left - box.left,
        textRight: text.right - box.right,
        lastLineEnd: box.right - last.right,
        lastLineShorter: box.width - last.width,
      };
    });
    expect(long.lastLineShorter).toBeGreaterThan(4);
    expect(Math.abs(long.lastLineEnd)).toBeLessThanOrEqual(1);
    expect(long.lines).toBeGreaterThan(1.5);
    expect(long.overflow).toBe("visible");
    expect(long.textLeft).toBeGreaterThanOrEqual(-0.5);
    expect(long.textRight).toBeLessThanOrEqual(0.5);
  });
}

test("@kit a text box, a select and a button are written in the page's own font, at the page's size", async ({
  page,
}) => {
  await page.setContent(
    bundleApp(
      appFiles({
        "index.html": appFiles({})["index.html"].replace(
          "</main>",
          `<section class="card" id="form"><input id="box" value="Read 10 pages"><select id="pick"><option>One</option></select>
           <textarea id="area">Notes</textarea><button id="go">Add</button></section></main>`,
        ),
      }),
    ),
  );
  const body = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  for (const id of ["#box", "#pick", "#area", "#go"]) {
    const font = await page.locator(id).evaluate((el) => {
      const style = getComputedStyle(el);
      return { family: style.fontFamily, size: parseFloat(style.fontSize) };
    });
    expect(font.family, id).toBe(body);
    // 16px or more: a smaller text box makes an iPhone zoom the page when it is tapped
    expect(font.size, id).toBeGreaterThanOrEqual(16);
  }
});

for (const width of [320, 390]) {
  test(`@kit a wide picture, code block, table, fixed-width box and a row of pills stay on a ${width}px page`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const picture =
      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='200'%3E%3Crect width='800' height='200' fill='%2359f'/%3E%3C/svg%3E";
    const cells = (tag: string, words: string[]) =>
      `<tr>${words.map((word) => `<${tag}>${word}</${tag}>`).join("")}</tr>`;
    await page.setContent(
      bundleApp(
        appFiles({
          "index.html": appFiles({})["index.html"].replace(
            "</main>",
            `<section class="card" id="parts">
             <img id="pic" alt="" width="800" height="200" src="${picture}">
             <pre id="code">const aVeryLongLineOfCode = someFunction(withManyArguments, andMore, andEvenMore, untilItIsWiderThanAnyPhone);</pre>
             <table id="table">${cells("th", ["Exercise", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday"])}${cells("td", ["Squats", "Twelve", "Fifteen", "Eighteen", "Twenty", "Resting"])}</table>
             <div id="fixed" style="width: 500px">A box with a fixed width</div>
             <ul class="list">
             <li class="item"><span class="grow">Milk</span><span class="pill">High priority</span><span class="pill">Due tomorrow</span><span class="pill">Shopping</span><button class="icon" aria-label="Remove milk">×</button></li>
             <li class="item"><span class="grow">Bread</span><span class="pill" id="one">Due today</span><button class="icon" id="x" aria-label="Remove bread">×</button></li>
             </ul></section></main>`,
          ),
        }),
      ),
    );
    await expect(page.locator("#pic")).toBeVisible();
    expect(await tooWide(page)).toBeLessThanOrEqual(0);
    // nothing reaches past its card, so nothing is merely hidden
    const card = (await page.locator("#parts").boundingBox())!;
    const inside = ["#pic", "#code", "#table", "#fixed", "#parts .pill", "#parts .icon"];
    for (const selector of inside) {
      for (const part of await page.locator(selector).all()) {
        const box = (await part.boundingBox())!;
        expect(box.x + box.width, selector).toBeLessThanOrEqual(card.x + card.width + 0.5);
        expect(box.width, selector).toBeGreaterThan(20);
      }
    }
    // the picture keeps its shape, and no pill is cut
    const pic = (await page.locator("#pic").boundingBox())!;
    expect(pic.height / pic.width).toBeCloseTo(0.25, 1);
    for (const pill of await page.locator("#parts .pill").all())
      expect(await pill.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    // a row with one pill is still one row: the pill and the × sit beside the name
    const [name, one, x] = await Promise.all(
      ["#one >> xpath=preceding-sibling::span", "#one", "#x"].map(async (selector) => {
        const box = (await page.locator(selector).boundingBox())!;
        return box.y + box.height / 2;
      }),
    );
    expect(Math.abs(one - name)).toBeLessThan(12);
    expect(Math.abs(x - name)).toBeLessThan(12);
  });
}

test("@kit the empty kit opens in the night look with no errors, and countTo ends on its number", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setContent(bundleApp(appFiles({})));
  await expect(page.locator("h1")).toBeVisible();
  const look = await page.evaluate(() => ({
    scheme: getComputedStyle(document.documentElement).colorScheme,
    accent: getComputedStyle(document.documentElement).getPropertyValue("--accent").trim(),
  }));
  expect(look.scheme).toBe("dark");
  expect(look.accent).not.toBe("");
  await page.evaluate(() => {
    const hint = document.querySelector(".hint")!;
    (
      window as unknown as { countTo: (el: Element, n: number, f: (n: number) => string) => void }
    ).countTo(hint, 57.35, (n) => "$" + n.toFixed(2));
  });
  await expect(page.locator(".hint")).toHaveText("$57.35");
  await expect(page.locator(".hint")).not.toHaveAttribute("aria-busy", "true");
  expect(errors).toEqual([]);
});

// The fixed checks every live run's app must pass (lib/pipeline/sandbox.ts) are plain Playwright code. The part
// that looks at the page is run here against pages that should pass and pages that should not.
test("@kit the live run's phone-width check passes the samples and catches a page that is too wide", async ({
  page,
}) => {
  const body = /const found = await page\.evaluate\(\(\) => \{([\s\S]*?)\n  \}\);/.exec(
    SMOKE_SOURCE,
  );
  expect(body, "the check's page code").not.toBeNull();
  const check = new Function(body![1]) as () => { wide: number; widest: string; base: boolean };
  await page.setViewportSize({ width: 390, height: 844 });
  for (const name of ["tip", "habits", "cards", "quiz"]) {
    await page.setContent(sample(name));
    expect(await page.evaluate(check), name).toMatchObject({ wide: 0, base: true });
  }
  await page.setContent(
    bundleApp(
      appFiles({
        "index.html": appFiles({})["index.html"].replace(
          "</main>",
          '<div id="big" class="card" style="min-width: 500px">too wide</div></main>',
        ),
      }),
    ),
  );
  const found = await page.evaluate(check);
  expect(found.wide).toBeGreaterThan(50);
  expect(found.widest).toBe("div#big.card");
  // without the base.css link the look is gone, and the check says so
  await page.setContent(
    bundleApp(
      appFiles({
        "index.html": appFiles({})["index.html"].replace(
          /\s*<link rel="stylesheet" href="base\.css" \/>/,
          "",
        ),
      }),
    ),
  );
  expect((await page.evaluate(check)).base).toBe(false);
});
