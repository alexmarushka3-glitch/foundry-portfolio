import { describe, expect, it, vi } from "vitest";
import { FailClosedLiveBrake, PAUSE_HINT_MS, type SharedBrake } from "@/lib/server/liveBrake";
import { livePausedReason } from "@/lib/server/rateLimit";

// The pause hint when a slow read of the pause and a pause change on the same instance overlap. A read that
// started before the change must never put an old "not paused" back.

const limits = { perHour: 2, perNetworkHour: 6, perDay: 12 };

/** A promise the test settles by hand. */
function gate<T>() {
  let open!: (value: T) => void;
  const promise = new Promise<T>((resolve) => (open = resolve));
  return { promise, open };
}

function setup() {
  let t = 1_000_000;
  const reads: ReturnType<typeof gate<boolean>>[] = [];
  const writes: ReturnType<typeof gate<boolean>>[] = [];
  const primary = {
    check: vi.fn(async () => null),
    reset: vi.fn(async () => true),
    setPaused: vi.fn(() => {
      const g = gate<boolean>();
      writes.push(g);
      return g.promise;
    }),
    readPaused: vi.fn(() => {
      const g = gate<boolean>();
      reads.push(g);
      return g.promise;
    }),
    readCounts: vi.fn(async () => ({ usedToday: 0, visitorsTracked: 0 })),
  } satisfies SharedBrake;
  const brake = new FailClosedLiveBrake(
    primary,
    limits,
    () => {},
    () => t,
  );
  return { brake, primary, reads, writes, advance: (ms: number) => (t += ms) };
}

describe("the pause hint when a read and a pause change overlap", () => {
  it("a slow read that began before a pause does not put 'not paused' back", async () => {
    const { brake, primary, reads, writes } = setup();
    const asked = brake.pauseHint(); // the read starts; the database is slow
    const pausing = brake.setPaused(true);
    writes[0].open(true); // the pause is stored
    expect(await pausing).toBe(true);
    reads[0].open(false); // the old read now answers "not paused"
    expect(await asked).toBe(true);
    expect(await brake.pauseHint()).toBe(true);
    // And the run is refused from the hint, without asking the database.
    expect(await brake.check("203.0.113.1", "b1")).toBe(livePausedReason);
    expect(primary.check).not.toHaveBeenCalled();
  });

  it("while a pause is still being stored, an overtaken read answers 'not known', never an old 'not paused'", async () => {
    const { brake, reads, writes, advance } = setup();
    const first = brake.pauseHint();
    reads[0].open(false);
    expect(await first).toBe(false); // learned: not paused

    advance(PAUSE_HINT_MS + 1); // that hint is now too old to use
    const asked = brake.pauseHint(); // a new read starts
    const pausing = brake.setPaused(true); // the admin presses pause; the write is still in flight
    reads[1].open(false); // the read answers with the state from before the pause
    expect(await asked).toBeNull(); // so the form says "off", it does not promise a live run

    writes[0].open(true);
    expect(await pausing).toBe(true);
    expect(await brake.pauseHint()).toBe(true);
  });

  it("many callers during one slow read share that read", async () => {
    const { brake, primary, reads } = setup();
    const asked = Array.from({ length: 25 }, () => brake.pauseHint());
    expect(primary.readPaused).toHaveBeenCalledTimes(1);
    reads[0].open(false);
    expect(await Promise.all(asked)).toEqual(Array.from({ length: 25 }, () => false));
    expect(await brake.pauseHint()).toBe(false);
    expect(primary.readPaused).toHaveBeenCalledTimes(1);
  });
});
