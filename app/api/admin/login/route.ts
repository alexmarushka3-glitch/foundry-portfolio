import {
  adminEnabled,
  blockCrossSite,
  sessionCookie,
  sessionValue,
  tokenMatches,
} from "@/lib/server/adminAuth";
import { readJsonBody, visitorAddress } from "@/lib/server/runApi";
import { serverState } from "@/lib/server/state";

export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!adminEnabled()) return new Response("Not found", { status: 404 });
  const crossSite = blockCrossSite(req);
  if (crossSite) return crossSite;

  // Slow down guessing: five tries per address per 15 minutes, counted before the body is read. A locked-out address
  // is refused here whatever it sends, the right token included: otherwise the answer would say whether a guess was right.
  const limiter = serverState().loginLimiter;
  const address = visitorAddress(req.headers);
  if (!(await limiter.hit(address))) {
    return Response.json(
      { error: "Too many attempts. Try again in a few minutes." },
      { status: 429 },
    );
  }

  const read = await readJsonBody(req);
  if (!read.ok) return Response.json({ error: read.error }, { status: read.status });
  const body = read.body as { token?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token : "";
  const session = sessionValue();
  if (!token || !session || !tokenMatches(token)) {
    return Response.json({ error: "That token isn't right." }, { status: 401 });
  }
  // Only failed tries add up to a lockout: signing in clears this address's count, so the owner cannot lock
  // themselves out by signing in.
  await limiter.clear(address);
  return Response.json(
    { ok: true },
    { headers: { "Set-Cookie": sessionCookie(session), "Cache-Control": "no-store" } },
  );
}
