import { liveConfigured, liveEnabled, MODELS } from "../pipeline/config";
import type { LiveBrakeSnapshot } from "../server/liveBrake";
import type { RunRecord } from "../server/runLog";
import { serverState } from "../server/state";
import { recordedExamples, type RecordedExample } from "./recorded";

// The payload behind GET /api/admin/stats: recent runs plus how the server is configured.

export type AdminOverview = {
  generatedAt: number;
  runs: RunRecord[];
  logCapacity: number;
  /** True when the run log is kept in a database and survives restarts. */
  logPersistent?: boolean;
  server: {
    uptimeMs: number;
    liveConfigured: boolean;
    livePaused: boolean;
    liveEnabled: boolean;
    models: typeof MODELS;
    limits: LiveBrakeSnapshot;
  };
  recorded: RecordedExample[];
};

/**
 * What POST /api/admin/actions answers: the fresh overview, plus `actionFailed` (a sentence for the admin) when
 * the request itself worked but the action did not happen.
 */
export type AdminActionResult = AdminOverview & { actionFailed?: string };

/** Shown when "Reset visitor limits" could not reach the database that holds the counts. */
export const LIMITS_NOT_RESET =
  "The visitor limits may not have been reset: the live-run counter could not be reached. Try again later.";

export async function buildOverview(now: number = Date.now()): Promise<AdminOverview> {
  const state = serverState();
  return {
    generatedAt: now,
    runs: await state.runLog.list(),
    logCapacity: state.runLog.capacity,
    logPersistent: state.runLog.persistent,
    server: {
      uptimeMs: now - state.startedAt,
      liveConfigured: liveConfigured(),
      livePaused: state.admin.livePaused,
      liveEnabled: liveEnabled(),
      models: MODELS,
      limits: await state.liveLimiter.snapshot(),
    },
    recorded: recordedExamples(),
  };
}
