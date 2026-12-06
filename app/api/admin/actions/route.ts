import { ADMIN_ACTIONS } from "@/lib/admin/actions";
import {
  LIMITS_NOT_RESET,
  PAUSE_NOT_CONFIRMED,
  RESUME_NOT_CONFIRMED,
  buildOverview,
  type AdminActionResult,
} from "@/lib/admin/overview";
import { requireAdmin } from "@/lib/server/adminAuth";
import { readJsonBody } from "@/lib/server/runApi";
import { serverState } from "@/lib/server/state";

export const runtime = "nodejs";

/**
 * The dashboard's key actions. Each returns the fresh overview so the page can update in one round trip, with
 * `actionFailed` added when the action did not happen (a pause, a resume or a limits reset while the database that
 * holds them can't be reached). A pause is never reported as done unless it was stored.
 *
 * A pause or resume whose write failed may still have been applied (the write went through and only its answer
 * was lost). The overview read right after shows what is stored: when that is readable and already what was
 * asked for, no failure is reported; otherwise the message says the change could not be confirmed.
 */
export async function POST(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;

  const read = await readJsonBody(req);
  if (!read.ok) return Response.json({ error: read.error }, { status: read.status });
  const action = ADMIN_ACTIONS.find(
    (a) => a === (read.body as { action?: unknown } | null)?.action,
  );
  if (!action) return Response.json({ error: "Unknown action." }, { status: 400 });

  const state = serverState();
  let actionFailed: string | undefined;
  /** Set when a pause (true) or resume (false) got no confirmation from the database. */
  let unconfirmed: boolean | undefined;
  switch (action) {
    case "pause-live":
      if (!(await state.liveLimiter.setPaused(true))) unconfirmed = true;
      break;
    case "resume-live":
      if (!(await state.liveLimiter.setPaused(false))) unconfirmed = false;
      break;
    case "reset-limits":
      if (!(await state.liveLimiter.reset())) actionFailed = LIMITS_NOT_RESET;
      break;
    case "clear-log":
      await state.runLog.clear();
      break;
  }
  const overview = await buildOverview();
  // `livePaused` is null when it could not be read, which matches neither, so the message is sent then.
  if (unconfirmed !== undefined && overview.server.livePaused !== unconfirmed)
    actionFailed = unconfirmed ? PAUSE_NOT_CONFIRMED : RESUME_NOT_CONFIRMED;
  const result: AdminActionResult = { ...overview, ...(actionFailed && { actionFailed }) };
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
