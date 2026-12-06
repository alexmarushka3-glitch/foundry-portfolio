import { ADMIN_ACTIONS } from "@/lib/admin/actions";
import {
  LIMITS_NOT_RESET,
  PAUSE_NOT_SAVED,
  RESUME_NOT_SAVED,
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
  switch (action) {
    case "pause-live":
      if (!(await state.liveLimiter.setPaused(true))) actionFailed = PAUSE_NOT_SAVED;
      break;
    case "resume-live":
      if (!(await state.liveLimiter.setPaused(false))) actionFailed = RESUME_NOT_SAVED;
      break;
    case "reset-limits":
      if (!(await state.liveLimiter.reset())) actionFailed = LIMITS_NOT_RESET;
      break;
    case "clear-log":
      await state.runLog.clear();
      break;
  }
  const result: AdminActionResult = {
    ...(await buildOverview()),
    ...(actionFailed && { actionFailed }),
  };
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
