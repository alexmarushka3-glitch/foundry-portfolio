import { liveConfigured, MODELS } from "../pipeline/config";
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
    /**
     * An admin paused live runs. With a database this is the shared switch, the same on every server instance.
     * Null when it could not be read (`limits.pauseUnreadable`): not known, which is not the same as false.
     */
    livePaused: boolean | null;
    /** Configured, and known not to be paused. False when the pause can't be read (`limits.pauseUnreadable`). */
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

/**
 * Shown when "Pause live runs" got no confirmation from the database and the state read afterwards is not
 * "paused" (or can't be read). It does not say the pause failed: the write may have been applied.
 */
export const PAUSE_NOT_CONFIRMED =
  "The pause could not be confirmed: the database that holds it could not be reached, so live runs may still be on. Try again, or set FOUNDRY_LIVE=off to turn them off.";

/** The same for "Resume live runs". */
export const RESUME_NOT_CONFIRMED =
  "The resume could not be confirmed: the database that holds the pause could not be reached, so live runs may still be paused. Try again later.";

export async function buildOverview(now: number = Date.now()): Promise<AdminOverview> {
  const state = serverState();
  // One read of the brake gives the counts and the pause switch. The switch goes in `server.livePaused`, where
  // the dashboard has always looked for it; `limits` keeps its shape.
  const { paused, ...limits } = await state.liveLimiter.snapshot();
  const configured = liveConfigured();
  return {
    generatedAt: now,
    runs: await state.runLog.list(),
    logCapacity: state.runLog.capacity,
    logPersistent: state.runLog.persistent,
    server: {
      uptimeMs: now - state.startedAt,
      liveConfigured: configured,
      livePaused: paused,
      liveEnabled: configured && paused === false,
      models: MODELS,
      limits,
    },
    recorded: recordedExamples(),
  };
}
