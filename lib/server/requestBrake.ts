import { SlidingWindowLimiter, type HitAnswer, type LimiterOptions } from "./rateLimit";

// A first, cheap count of requests per address in front of the database work of POST /api/run and POST /api/share.
//
// Both routes count in the database, and every request there costs commands out of its monthly quota (500,000 on
// the free plan when this was written), which the live-run brake depends on: a typed idea costs about 10 to 12
// commands (the live brake's count, its take-back, the run log), a link request two even when it is refused. One
// client sending ten requests a second would use the month up in about an hour. So each address is first counted
// here, in this server instance's memory, and past the limit the route answers without asking the database
// anything.
//
// Like the opens limiter (lib/server/openBrake.ts) this is per instance: a brake on one client, not an exact cap.
// One address held at the run limit for a whole month could still cost about 30 x 12 commands every ten minutes,
// the whole quota in under ten days. It slows a loop down a few hundred times; it does not make the quota safe.
//
// A full counter (`MAX_LIMITER_KEYS` addresses in one window) refuses an address it does not know: these two
// guard the side that costs money and quota, so they fail closed like the other limiters there.

/** Run requests with a typed idea one address may make in one window. The live limit is 2 an hour per browser, so a visitor never meets this. */
export const RUN_REQUESTS_PER_WINDOW = 30;
export const RUN_REQUESTS_WINDOW_MS = 10 * 60_000;
/** Link requests one address may make in one window. The share brake allows 5 links an hour, so a visitor never meets this. */
export const SHARE_REQUESTS_PER_WINDOW = 10;
export const SHARE_REQUESTS_WINDOW_MS = 10 * 60_000;

/** Shown with the labelled simulation a run over the limit gets. */
export const tooManyRuns = "Too many runs from your network just now, so this one is a simulation.";
/** The answer to a link request over the limit. */
export const tooManyLinkRequests =
  "Too many link requests from your network just now. Try again later, or use Save the web app.";

export class RequestBrake {
  private limiter: SlidingWindowLimiter;

  constructor(
    limit: number,
    windowMs: number,
    now: () => number = Date.now,
    options: Pick<LimiterOptions, "maxKeys" | "pruneEveryMs"> = {},
  ) {
    this.limiter = new SlidingWindowLimiter(limit, windowMs, now, options);
  }

  /**
   * Counts one request for this address (the key from `visitorAddress`): "ok" when it may go on to the database,
   * "over" when the address is past its limit, "full" when the counter has no room for an address it does not know.
   */
  check(address: string): HitAnswer {
    return this.limiter.tryHit(address);
  }
}
