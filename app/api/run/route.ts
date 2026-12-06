import { encodeEvent } from "@/lib/ndjson";
import { liveConfigured, runPipeline } from "@/lib/pipeline";
import { findServerRecording } from "@/lib/server/liveRecordings";
import { createRecorder, hashVisitor } from "@/lib/server/runLog";
import {
  browserId,
  logRunFailure,
  parseRequest,
  readJsonBody,
  visitorAddress,
  visitorMessage,
} from "@/lib/server/runApi";
import { shareEnabled } from "@/lib/server/env";
import { limiterFull } from "@/lib/server/rateLimit";
import { tooManyRuns } from "@/lib/server/requestBrake";
import { prepareWithin } from "@/lib/server/shareSigner";
import { serverState } from "@/lib/server/state";
import type { FoundryEvent } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300; // a live run takes about 1 to 2 minutes; a second round adds about as much

/**
 * Tells the page whether a typed idea can run live right now, so the form does not promise a live run it may not
 * give. True only when live runs are set up AND the admin's pause is known to be off. While paused, or while the
 * pause state is not known (never read, or the read failed), it answers false.
 *
 * This route is public and has no rate limit, so it does not ask the database per request: the brake keeps what
 * this instance last learned about the pause and reads it again at most once a minute (see `pauseHint` in
 * lib/server/liveBrake.ts). So the flag follows a pause or a resume within about a minute. It is a hint for the
 * form only: whether a run really goes live is decided by the brake's check in POST below.
 */
export async function GET() {
  const live = liveConfigured() && (await serverState().liveLimiter.pauseHint()) === false;
  return Response.json({ live }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const read = await readJsonBody(req);
  if (!read.ok) return Response.json({ error: read.error }, { status: read.status });
  const parsed = parseRequest(read.body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const { request } = parsed;

  const state = serverState();
  const address = visitorAddress(req.headers);
  const browser = browserId(req.headers);

  // Recorded examples never cost anything, so only other requests count against the limits. The same check
  // answers whether an admin has paused live runs (and refuses the run if that cannot be read).
  const typedIdea = !findServerRecording(request);
  const couldGoLive = liveConfigured() && typedIdea;
  let allowLive = true;
  let reason: string | undefined;
  // A typed idea costs database commands (the live brake's counters, the run log), so its address is counted in
  // memory first (lib/server/requestBrake.ts). Past that limit the run is the labelled simulation with the reason,
  // exactly as when the live brake refuses, and the database is asked and told nothing: no brake counters, and no
  // run-log entry (see `finally` below). Recorded examples are not counted here.
  // Only with a database connected: without one there is no quota to protect, and a developer (or the browser
  // tests) typing ideas on one machine would otherwise run into the limit.
  const early = typedIdea && state.runLog.persistent ? state.runRequests.check(address) : "ok";
  if (early !== "ok") {
    allowLive = false;
    reason = early === "over" ? tooManyRuns : limiterFull;
  } else if (couldGoLive) {
    reason = (await state.liveLimiter.check(address, browser.id)) ?? undefined;
    allowLive = !reason;
  }

  // When links are on, a live run's finished app is signed so the link endpoint can tell it came from a real run.
  // Recorded examples and simulations need no signature (a recording is matched by its content), and the key is only
  // waited for briefly: a slow database means this run just has no link.
  const signing =
    allowLive &&
    couldGoLive &&
    shareEnabled() &&
    state.shares.persistent &&
    (await prepareWithin(state.shareSigner, 1500));
  const recorder = createRecorder({ request, visitor: hashVisitor(address) });
  const abort = new AbortController();
  let closed = false;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const emit = (e: FoundryEvent) => {
        recorder.observe(e);
        if (closed) return;
        let out = e;
        if (e.type === "files" && signing) {
          const sig = state.shareSigner.sign(e.files);
          if (sig) out = { ...e, sig };
        }
        controller.enqueue(encoder.encode(encodeEvent(out)));
      };
      try {
        await runPipeline(request, emit, { allowLive, reason, signal: abort.signal });
      } catch (err) {
        if (!abort.signal.aborted) {
          logRunFailure(err);
          emit({ type: "error", message: visitorMessage(err) });
        }
      } finally {
        // A run refused by the request limit is not logged: the log is in the database, and a write for every
        // request of a client that is hammering is what the limit exists to prevent. So the admin's run counts
        // leave these out.
        const record = recorder.close(abort.signal.aborted);
        if (early === "ok") await state.runLog.add(record);
        if (!closed) {
          closed = true;
          controller.close();
        }
      }
    },
    // The visitor left: stop the agents so a live run stops spending.
    cancel() {
      closed = true;
      abort.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      ...(browser.setCookie ? { "Set-Cookie": browser.setCookie } : {}),
    },
  });
}
