import { ADMIN_ACTIONS } from "@/lib/admin/actions";
import { LIMITS_NOT_RESET, buildOverview, type AdminActionResult } from "@/lib/admin/overview";
import { requireAdmin } from "@/lib/server/adminAuth";
import { readJsonBody } from "@/lib/server/runApi";
import { serverState } from "@/lib/server/state";

export const runtime = "nodejs";

/**
 * The dashboard's key actions. Each returns the fresh overview so the page can update in one round trip, with
 * `actionFailed` added when the action did not happen (a limits reset while the counter can't be reached).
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
      state.admin.livePaused = true;
      break;
    case "resume-live":
      state.admin.livePaused = false;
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
