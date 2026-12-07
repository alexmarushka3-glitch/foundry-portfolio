// Small pieces of the run API, kept out of the route file so they can be tested on their own.

import { MAX_INPUT } from "../limits";
import { findServerRecording } from "./liveRecordings";
import { validateIdea } from "../spec";

type Parsed = { ok: true; request: string } | { ok: false; error: string };

/**
 * Turn the browser's body into the request the agents get. An `idea` (the visitor's own sentence) is cleaned and
 * checked here; the agents are told it is data, not instructions. A plain `request` is only accepted if it is one of
 * the recorded examples, which replay for free.
 */
export function parseRequest(body: unknown): Parsed {
  const b = (body ?? {}) as { request?: unknown; idea?: unknown };
  if (b.idea !== undefined) {
    const checked = validateIdea(b.idea);
    return checked.ok ? { ok: true, request: checked.idea } : checked;
  }
  const raw =
    typeof b.request === "string"
      ? b.request
          .replace(/[\u0000-\u001f\u007f]/g, " ")
          .replace(/\s+/g, " ")
          .trim()
      : "";
  if (!raw) return { ok: false, error: "Describe an app first, or pick an example." };
  if (raw.length > MAX_INPUT) return { ok: false, error: `Keep it under ${MAX_INPUT} characters.` };
  if (!findServerRecording(raw))
    return { ok: false, error: "Describe an app in the box, or pick one of the examples." };
  return { ok: true, request: raw };
}

/** The largest request body any route here reads. The real ones are a few hundred bytes. */
export const MAX_BODY_BYTES = 4096;

type JsonBody = { ok: true; body: unknown } | { ok: false; status: number; error: string };

/** Read a JSON body with a size cap, so a huge or endless body cannot be used to tie up the server. */
export async function readJsonBody(req: Request, max = MAX_BODY_BYTES): Promise<JsonBody> {
  const tooLarge: JsonBody = { ok: false, status: 413, error: "That request is too large." };
  if (Number(req.headers.get("content-length") ?? 0) > max) return tooLarge;
  const text = await req.text().catch(() => null);
  if (text === null) return { ok: false, status: 400, error: "Invalid JSON" };
  if (new TextEncoder().encode(text).length > max) return tooLarge;
  try {
    return { ok: true, body: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON" };
  }
}

const BROWSER_COOKIE = "foundry_b";
const BROWSER_ID = /^[A-Za-z0-9-]{16,64}$/;

/**
 * The random id this browser keeps in a cookie, so people sharing one Wi-Fi (one address) each get their own
 * hourly live runs. It identifies nothing but the browser and is used only for the limits. `setCookie` is the
 * header to send when the browser had no valid id yet.
 */
export function browserId(headers: Headers): { id: string; setCookie?: string } {
  const sent = (headers.get("cookie") ?? "")
    .split(";")
    .map((c) => c.trim().split("="))
    .find(([k]) => k === BROWSER_COOKIE)?.[1];
  if (sent && BROWSER_ID.test(sent)) return { id: sent };
  const id = crypto.randomUUID();
  return {
    id,
    setCookie: `${BROWSER_COOKIE}=${id}; Path=/api; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`,
  };
}

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** The four numbers of a dotted IPv4 address, or null when the text is not one. */
function ipv4Parts(text: string): number[] | null {
  const m = IPV4.exec(text);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
}

/** The eight 16-bit groups of an IPv6 address, or null when the text is not one. */
function ipv6Groups(text: string): number[] | null {
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const groupsOf = (half: string, last: boolean): number[] | null => {
    if (half === "") return [];
    const out: number[] = [];
    const parts = half.split(":");
    for (const [i, part] of parts.entries()) {
      // The last 32 bits may be written as a dotted IPv4 address (::ffff:192.0.2.1).
      if (last && i === parts.length - 1 && part.includes(".")) {
        const v4 = ipv4Parts(part);
        if (!v4) return null;
        const [a, b, c, d] = v4 as [number, number, number, number];
        out.push(a * 256 + b, c * 256 + d);
      } else if (/^[0-9a-f]{1,4}$/.test(part)) out.push(parseInt(part, 16));
      else return null;
    }
    return out;
  };
  const head = groupsOf(halves[0] as string, halves.length === 1);
  if (!head) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const tail = groupsOf(halves[1] as string, true);
  // "::" stands for at least one group of zeros.
  if (!tail || head.length + tail.length > 7) return null;
  return [...head, ...new Array<number>(8 - head.length - tail.length).fill(0), ...tail];
}

/**
 * The key an address is counted under by every limit that counts by address.
 *
 * - An IPv4 address is its own key.
 * - An IPv6 address is counted by its /64 block: the key is its first four groups in lower case without leading
 *   zeros, then "::/64" (2001:db8:0:1::/64). One internet customer usually holds a whole /64 (often more), and a
 *   device changes its address inside it freely, so a limit on single IPv6 addresses would limit nothing.
 *   Every way of writing one address gives the same key: "::" is filled in, a zone id (%eth0) is dropped, and
 *   brackets with or without a port ([2001:db8::1]:443) are accepted.
 * - An IPv4 address carried inside IPv6 (::ffff:192.0.2.1) is that IPv4 address.
 * - Anything that is not an address ("unknown" included) is returned as it came, trimmed and in lower case.
 *
 * It is pure and never throws.
 */
export function addressKey(address: string): string {
  const text = address.trim().toLowerCase();
  let inner = text;
  const bracketed = /^\[([^\]]*)\](?::\d{1,5})?$/.exec(text);
  if (bracketed) inner = bracketed[1] as string;
  if (!inner.includes(":")) return text; // IPv4, or not an address
  const zone = inner.indexOf("%");
  if (zone >= 0) inner = inner.slice(0, zone);
  const groups = ipv6Groups(inner);
  if (!groups) return text;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff)
    return `${g6 >> 8}.${g6 & 255}.${g7 >> 8}.${g7 & 255}`;
  return `${[g0, g1, g2, g3].map((g) => g.toString(16)).join(":")}::/64`;
}

/**
 * Who is asking, as the key the limits count under (see `addressKey`): an IPv4 address, or an IPv6 /64 block. So
 * two IPv6 addresses in one block are one visitor to the live-run, link, sign-in and hosted-link limits, and one
 * visitor in the run log (the hash stored there is the hash of this key).
 *
 * It trusts the first `x-forwarded-for` entry. That is right on Vercel, which overwrites the header with the
 * address it saw, so a visitor cannot choose their own. On a host that passes the header through as sent, anyone
 * could pick a new address for every request, and this would need a trusted-proxy setting first.
 */
export function visitorAddress(headers: Headers): string {
  return addressKey(
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      headers.get("x-real-ip")?.trim() ||
      "unknown",
  );
}

type ApiError = {
  name?: string;
  status?: number;
  message?: string;
  error?: { error?: { type?: string } };
};

/** Log why a run failed for the site owner: error type, status, and a trimmed message with anything key-shaped removed. */
export function logRunFailure(err: unknown): void {
  const e = err as ApiError;
  console.error(
    "run failed:",
    e?.name ?? typeof err,
    e?.status ?? "",
    e?.error?.error?.type ?? "",
    String(e?.message ?? "")
      .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[key]")
      .slice(0, 200),
  );
  // Describe the key's shape (never its value) so a bad paste is easy to spot.
  const k = process.env.ANTHROPIC_API_KEY ?? "";
  console.error("key shape:", {
    set: k.length > 0,
    length: k.length,
    startsWithSkAnt: k.startsWith("sk-ant-"),
    hasWhitespace: /\s/.test(k),
    hasQuotes: /["']/.test(k),
    hasEqualsSign: k.includes("="),
    hasAuthTokenVar: Boolean(process.env.ANTHROPIC_AUTH_TOKEN),
    hasBaseUrlVar: Boolean(process.env.ANTHROPIC_BASE_URL),
    hasProfileVar: Boolean(process.env.ANTHROPIC_PROFILE),
  });
}

const GENERIC_FAILURE = "The run stopped before it finished. Try again in a moment.";

/** What the visitor sees. Our own short messages pass through; raw API errors, which can include request details, never do. */
export function visitorMessage(err: unknown): string {
  if (err instanceof Error && err.message.length < 140 && !/api|key|auth|token/i.test(err.message))
    return err.message;
  return GENERIC_FAILURE;
}
