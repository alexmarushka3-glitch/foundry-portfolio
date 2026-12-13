/**
 * Four app ideas, the kind a visitor types. Batches cycle through them in order. None is a recorded example:
 * the pipeline replays those instead of running them, so they would measure nothing (a test checks this).
 */
export const EVAL_REQUESTS: string[] = [
  "A savings goal calculator: how much to put aside each month to reach a target",
  "A water tracker: tap to log a glass and see today's total against my goal",
  "A countdown timer for workouts with rounds and rest",
  "A times tables quiz that keeps my score and my best streak",
];

export const MAX_EVAL_RUNS = 20;

/** A safe upper bound for one live run of the app builder, used for the spend cap. */
export const UPPER_COST_PER_RUN_USD = 0.45;

/**
 * The ideas of the recorded examples, in the order they are recorded (scripts/record-live-runs.ts takes the
 * first N). Not the eval's list: a recorded idea is replayed, so it cannot be measured.
 */
export const EXAMPLE_REQUESTS: string[] = [
  "A tip calculator that splits the bill between friends",
  "A habit tracker where I check off habits each day and see my streak",
  "Flashcards for studying: add cards, flip them, and shuffle",
];

export function planBatch(
  runs: number,
  from: string[] = EVAL_REQUESTS,
  /** Which idea in the list the batch begins with, counted from 1: one run of a chosen idea is `(1, list, n)`. */
  first = 1,
): { requests: string[]; maxCostUsd: number } {
  if (!Number.isInteger(runs) || runs < 1)
    throw new Error("Runs must be a whole number of at least 1.");
  if (runs > MAX_EVAL_RUNS) throw new Error(`Run at most ${MAX_EVAL_RUNS} at a time.`);
  if (!Number.isInteger(first) || first < 1 || first > from.length)
    throw new Error(`Start at an idea from 1 to ${from.length}.`);
  return {
    requests: Array.from({ length: runs }, (_, i) => from[(first - 1 + i) % from.length]),
    maxCostUsd: runs * UPPER_COST_PER_RUN_USD,
  };
}
