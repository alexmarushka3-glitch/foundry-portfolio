import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Dec 14, 2026: the "pr" event type, the run's `pr` field and EvalCard were removed as dead code. These checks
// keep them from coming back by accident and make sure nothing shipped still carries a "pr" event.

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name === ".next") return [];
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

const sources = ["lib", "app", "components", "scripts"]
  .flatMap(walk)
  .filter((p) => /\.(ts|tsx)$/.test(p) && !p.replace(/\\/g, "/").startsWith("lib/liveRecordings"));

describe("no pull-request event is left in the code", () => {
  it("has no EvalCard component or import", () => {
    expect(sources.filter((p) => /EvalCard/.test(readFileSync(p, "utf8")))).toEqual([]);
  });

  it("declares no event or emits none of type 'pr'", () => {
    const hits = sources.filter((p) =>
      /type\s*[:=]\s*"pr"|type\s*===\s*"pr"|case\s+"pr"\s*:/.test(readFileSync(p, "utf8")),
    );
    expect(hits).toEqual([]);
  });

  it("keeps no `pr` field on the run state", () => {
    for (const f of ["lib/run.ts", "lib/liveRun.ts", "lib/liveReplay.ts"]) {
      expect(readFileSync(f, "utf8")).not.toMatch(/\bpr\s*[:?]/);
    }
  });
});

describe("no recording, shipped or archived, holds a 'pr' event", () => {
  const eventTypes = (file: string): string[] => {
    const json = JSON.parse(readFileSync(file, "utf8"));
    const out: string[] = [];
    const visit = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(visit);
      else if (v && typeof v === "object") {
        const o = v as Record<string, unknown>;
        if (o.event && typeof o.event === "object")
          out.push(String((o.event as { type?: unknown }).type));
        Object.values(o).forEach(visit);
      }
    };
    visit(json);
    return out;
  };

  const files = [
    // every recording, the archive folders too; meta.json in the text-only archive lists models, not events
    ...walk("recordings-src").filter((p) => p.endsWith(".json") && !p.endsWith("meta.json")),
    ...walk("lib/liveRecordings").filter((p) => p.endsWith(".json")),
    "lib/liveRecordings.json",
  ];

  it("finds the recordings it is meant to scan", () => {
    expect(files.length).toBeGreaterThanOrEqual(7);
    for (const f of files) expect(eventTypes(f).length).toBeGreaterThan(0);
  });

  it.each(files)("%s has no 'pr' event", (f) => {
    expect(eventTypes(f)).not.toContain("pr");
  });
});
