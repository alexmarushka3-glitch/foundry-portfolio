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

export function planBatch(runs: number): { requests: string[]; maxCostUsd: number } {
  if (!Number.isInteger(runs) || runs < 1)
    throw new Error("Runs must be a whole number of at least 1.");
  if (runs > MAX_EVAL_RUNS) throw new Error(`Run at most ${MAX_EVAL_RUNS} at a time.`);
  return {
    requests: Array.from({ length: runs }, (_, i) => EVAL_REQUESTS[i % EVAL_REQUESTS.length]),
    maxCostUsd: runs * UPPER_COST_PER_RUN_USD,
  };
}
