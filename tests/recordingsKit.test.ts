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
  it("has three recordings", () => {
    expect(recs).toHaveLength(3);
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
      const css = appFiles(filesOf(r))["style.css"];
      expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(css).not.toMatch(/\brgba?\(/i);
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
    const live = readdirSync(join(root, "recordings-src", "live")).sort();
    expect(names).toEqual(live);
    expect(names).toHaveLength(3);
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

  it("EXAMPLE_REQUESTS equals the shipped recordings' requests, in order", () => {
    expect(EXAMPLE_REQUESTS).toEqual(recs.map((r) => r.request));
    expect(EXAMPLE_REQUESTS).toEqual(summary.map((s) => s.request));
  });
});

function filesOfEvent(e: Ev): Record<string, string> {
  return (e.files ?? {}) as Record<string, string>;
}
