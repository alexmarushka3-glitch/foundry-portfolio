import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pngSize, shotAttributes, SHOT_MAX_HEIGHT } from "@/lib/pngSize";

/** The first bytes of a PNG of the given size, as base64 (signature, IHDR length and name, width, height). */
function pngHead(width: number, height: number): string {
  const bytes = [
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
  ];
  for (const n of [width, height])
    bytes.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
  return Buffer.from([...bytes, 8, 6, 0, 0, 0]).toString("base64") + "AAAA";
}

describe("pngSize", () => {
  it("reads a picture's own width and height", () => {
    expect(pngSize(pngHead(640, 480))).toEqual({ width: 640, height: 480 });
    expect(pngSize(pngHead(390, 800))).toEqual({ width: 390, height: 800 });
    expect(pngSize(pngHead(1280, 2600))).toEqual({ width: 1280, height: 2600 });
  });

  it("falls back to the usual size for anything that is not a readable PNG", () => {
    const usual = { width: 640, height: 480 };
    for (const bad of ["", "AAAA", "not base64 at all !!", pngHead(0, 480), pngHead(640, 50_000)]) {
      expect(pngSize(bad), bad.slice(0, 20)).toEqual(usual);
    }
    // a JPEG's first bytes
    expect(
      pngSize(Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...new Array(30).fill(0)]).toString("base64")),
    ).toEqual(usual);
  });

  /** The size of every picture in a folder of recordings, each checked against the picture's own bytes. */
  function sizesIn(dir: string): string[] {
    const sizes: string[] = [];
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
      const recording = JSON.parse(readFileSync(`${dir}/${file}`, "utf8")) as {
        events: { event?: { type: string; png?: string }; type?: string; png?: string }[];
      };
      for (const entry of recording.events) {
        const e = entry.event ?? entry;
        if (e.type !== "shot" || !e.png) continue;
        const size = pngSize(e.png);
        // really read from the picture: its bytes say so too
        const bytes = Buffer.from(e.png.slice(0, 32), "base64");
        expect(size).toEqual({ width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) });
        sizes.push(`${size.width}x${size.height}`);
      }
    }
    return sizes;
  }

  it("gives every picture in the shipped recordings its real size", () => {
    const sizes = sizesIn("recordings-src/live");
    expect(sizes.length).toBeGreaterThan(4);
    expect(sizes).toContain("640x480");
  });

  // The flashcards take of Dec 7, 2026 ended on a phone-sized picture (390 by 800): drawn with width 640 and
  // height 480 it made the finished card jump when the picture loaded. That take is in the archive since
  // Dec 13, 2026, and every shipped picture is now 640 by 480, the very size the reader falls back to. So the
  // archived take keeps a real recorded picture of another size in this test.
  it("reads the phone-sized picture of the archived second flashcards take", () => {
    expect(sizesIn("recordings-src/archive-flashcards-second-take")).toContain("390x800");
  });
});

describe("shotAttributes", () => {
  const head = (width: number, height: number) => {
    const bytes = [
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
    ];
    for (const n of [width, height])
      bytes.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
    return Buffer.from([...bytes, 8, 6, 0, 0, 0]).toString("base64");
  };

  it("leaves the usual wide picture at its figure's full width (320px)", () => {
    const usual = shotAttributes(head(640, 480));
    expect(usual).toMatchObject({ width: 640, height: 480 });
    // 427px is wider than the 320px figure, so the figure decides
    expect(parseInt(usual.style.maxWidth, 10)).toBeGreaterThanOrEqual(320);
  });

  it("narrows a phone-sized picture so it is never taller than the limit", () => {
    const phone = shotAttributes(head(390, 800));
    expect(phone).toMatchObject({ width: 390, height: 800 });
    const drawnWidth = parseInt(phone.style.maxWidth, 10);
    expect(drawnWidth).toBe(156);
    expect((drawnWidth * 800) / 390).toBeLessThanOrEqual(SHOT_MAX_HEIGHT + 1);
  });
});
