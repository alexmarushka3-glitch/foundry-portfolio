import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import liveRecordings from "@/lib/liveRecordings.json";
import summary from "@/lib/liveRecordingsSummary.json";
import { appFiles, bundleApp } from "@/lib/bundle";
import { EXAMPLE_REQUESTS } from "@/lib/eval/plan";

type Ev = { type: string; [k: string]: unknown };
type Rec = {
  request: string;
  recordedAt: string;
  totalMs: number;
  approved: boolean;
  rounds: number;
  events: { at: number; event: Ev }[];
};

const recs = liveRecordings.recordings as unknown as Rec[];
const root = join(__dirname, "..");
const filesOf = (r: Rec) =>
  (r.events.find((e) => e.event.type === "files")?.event.files ?? {}) as Record<string, string>;

describe("shipped recordings use the kit", () => {
  it("has a recording for every example idea, three or more", () => {
    expect(recs.length).toBeGreaterThanOrEqual(3);
    expect(recs).toHaveLength(EXAMPLE_REQUESTS.length);
  });

  it.each(recs.map((r) => [r.request, r] as const))(
    "%s: page links base.css before style.css and loads kit.js between app.js and ui.js",
    (_name, r) => {
      const html = filesOf(r)["index.html"];
      expect(html).toBeTruthy();
      const at = (s: string) => html.indexOf(s);
      expect(at('href="base.css"')).toBeGreaterThan(-1);
      expect(at('href="base.css"')).toBeLessThan(at('href="style.css"'));
      expect(at('src="app.js"')).toBeGreaterThan(-1);
      expect(at('src="app.js"')).toBeLessThan(at('src="kit.js"'));
      expect(at('src="kit.js"')).toBeLessThan(at('src="ui.js"'));
    },
  );

  it.each(recs.map((r) => [r.request, r] as const))(
    "%s: bundled page carries the design base and its style.css has no raw colour",
    (_name, r) => {
      const page = bundleApp(filesOf(r));
      expect(page).toContain("@property --ring-value");
      expect(page).not.toMatch(/<link[^>]+href=["'](base|style)\.css/);
      // Only a stylesheet the run itself wrote is the recording's: without one, style.css is the kit's own
      // file. Colours are looked for in values (after a colon), so an id such as #add-card is not taken for one.
      const css = filesOf(r)["style.css"];
      if (css !== undefined) {
        expect(css).not.toMatch(/:[^;{}]*#[0-9a-fA-F]{3,8}\b/);
        expect(css).not.toMatch(/:[^;{}]*\brgba?\(/i);
      }
      expect(appFiles(filesOf(r))["style.css"]).toBeDefined();
    },
  );

  it.each(recs.map((r) => [r.request, r] as const))(
    "%s: approved in round 1, no error event, no answer cut off",
    (_name, r) => {
      expect(r.approved).toBe(true);
      expect(r.rounds).toBe(1);
      const evs = r.events.map((e) => e.event);
      expect(evs.filter((e) => e.type === "error")).toEqual([]);
      expect(evs.filter((e) => JSON.stringify(e).includes("output limit reached"))).toEqual([]);
      expect(evs.some((e) => e.type === "verdict" && e.approved === false)).toBe(false);
    },
  );
});

describe("recordings archive and request list", () => {
  it("archive-kit-v1 holds exactly the three old files, none of them shipped", () => {
    const dir = join(root, "recordings-src", "archive-kit-v1");
    const names = readdirSync(dir).sort();
    // a fixed list, not "the same names as live/": the next example added to live/ has no old recording
    expect(names).toEqual([
      "01-a-tip-calculator-that-splits-the-bill-be.json",
      "02-a-habit-tracker-where-i-check-off-habits.json",
      "03-flashcards-for-studying-add-cards-flip-t.json",
    ]);
    const shipped = new Set(recs.map((r) => r.recordedAt));
    const shippedMs = new Set(summary.map((s) => s.totalMs));
    for (const n of names) {
      const old = JSON.parse(readFileSync(join(dir, n), "utf8")) as Rec;
      expect(shipped.has(old.recordedAt)).toBe(false);
      expect(shippedMs.has(old.totalMs)).toBe(false);
      expect(
        old.events.some((e) => e.event.type === "files" && "index.html" in filesOfEvent(e.event)),
      ).toBe(true);
      expect(
        filesOfEvent(old.events.find((e) => e.event.type === "files")!.event)["index.html"],
      ).not.toContain("kit.js");
    }
  });

  it("keeps the first flashcards take of Dec 7 apart from the one that is shipped", () => {
    const dir = join(root, "recordings-src", "archive-flashcards-first-take");
    expect(readdirSync(dir)).toEqual(["03-flashcards-for-studying-add-cards-flip-t.json"]);
    const first = JSON.parse(
      readFileSync(join(dir, "03-flashcards-for-studying-add-cards-flip-t.json"), "utf8"),
    ) as Rec;
    const shippedTake = recs.find((r) => r.request === first.request)!;
    expect(shippedTake).toBeDefined();
    expect(first.recordedAt).not.toBe(shippedTake.recordedAt);
    expect(new Date(first.recordedAt).getTime()).toBeLessThan(
      new Date(shippedTake.recordedAt).getTime(),
    );
  });

  it("keeps the second flashcards take of Dec 7 apart too, and the page says the shipped one is a third take", () => {
    const dir = join(root, "recordings-src", "archive-flashcards-second-take");
    expect(readdirSync(dir)).toEqual(["03-flashcards-for-studying-add-cards-flip-t.json"]);
    const name = "03-flashcards-for-studying-add-cards-flip-t.json";
    const second = JSON.parse(readFileSync(join(dir, name), "utf8")) as Rec;
    const first = JSON.parse(
      readFileSync(join(root, "recordings-src", "archive-flashcards-first-take", name), "utf8"),
    ) as Rec;
    const shippedTake = recs.find((r) => r.request === second.request)!;
    expect(shippedTake).toBeDefined();
    const at = (r: Rec) => new Date(r.recordedAt).getTime();
    expect(at(first)).toBeLessThan(at(second));
    expect(at(second)).toBeLessThan(at(shippedTake));
    expect(second.recordedAt.slice(0, 10)).toBe("2026-12-07");
    // the page says how often it was recorded and when: Dec 13, 2026, a third take (it said "a second take"
    // until that day, which was true of the take now in this archive folder)
    expect(shippedTake.recordedAt.slice(0, 10)).toBe("2026-12-13");
    const copy = readFileSync(join(root, "lib", "reality.ts"), "utf8");
    // "since Dec 7": the count is of takes on the current kit; archive-kit-v1 holds one more, from Nov 5
    expect(copy).toMatch(
      /two recorded on Dec 7, 2026 and the flashcards one on Dec 13, 2026 \(its third take since Dec 7\)/,
    );
    // and the other two shipped examples are the ones from Dec 7
    const others = recs.filter((r) => r.request !== second.request);
    expect(others).toHaveLength(2);
    for (const r of others) expect(r.recordedAt.slice(0, 10), r.request).toBe("2026-12-07");
    expect(copy).not.toMatch(/second take|once each/);
  });

  it("EXAMPLE_REQUESTS equals the shipped recordings' requests, in order", () => {
    expect(EXAMPLE_REQUESTS).toEqual(recs.map((r) => r.request));
    expect(EXAMPLE_REQUESTS).toEqual(summary.map((s) => s.request));
  });
});

function filesOfEvent(e: Ev): Record<string, string> {
  return (e.files ?? {}) as Record<string, string>;
}
