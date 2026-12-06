import { vi } from "vitest";

/**
 * A tiny fake of Upstash's REST endpoints (/pipeline and /multi-exec) with the commands the share store and
 * brakes use: SET (with EX, any order of NX and EX), GET, GETEX, DEL (one key or several), SCAN with MATCH (one page), INCR, DECR and EXPIRE (which replaces the lifetime, or with NX sets one only when the key has none). `calls` lists each request's url and commands.
 */
export function fakeUpstash() {
  const data = new Map<string, string | number>();
  const ttls = new Map<string, number>();
  const calls: { url: string; commands: unknown[][] }[] = [];
  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const commands = JSON.parse(String(init?.body)) as unknown[][];
    calls.push({ url: String(url), commands });
    const out = commands.map(([cmd, ...args]) => {
      const key = String(args[0]);
      switch (cmd) {
        case "SET": {
          const options = args.slice(2).map(String);
          if (options.includes("NX") && data.has(key)) return { result: null };
          data.set(key, String(args[1]));
          const ex = options.indexOf("EX");
          if (ex >= 0) ttls.set(key, Number(options[ex + 1]));
          return { result: "OK" };
        }
        case "GET":
          return { result: data.has(key) ? data.get(key) : null };
        case "GETEX": {
          if (!data.has(key)) return { result: null };
          if (args[1] === "EX") ttls.set(key, Number(args[2]));
          return { result: data.get(key) };
        }
        case "DEL": {
          let removed = 0;
          for (const k of args.map(String)) {
            if (data.delete(k)) removed += 1;
            ttls.delete(k);
          }
          return { result: removed };
        }
        case "SCAN": {
          // ["SCAN", cursor, "MATCH", "some:prefix:*", ...]: everything in one page. Only a trailing * is understood.
          const pattern = String(args[2]);
          if (!pattern.endsWith("*") || pattern.indexOf("*") !== pattern.length - 1)
            return { error: `unsupported pattern ${pattern}` };
          const prefix = pattern.slice(0, -1);
          return { result: ["0", [...data.keys()].filter((k) => k.startsWith(prefix))] };
        }
        case "INCR":
        case "DECR": {
          const n = Number(data.get(key) ?? 0) + (cmd === "INCR" ? 1 : -1);
          data.set(key, n);
          return { result: n };
        }
        case "EXPIRE": {
          if (!data.has(key)) return { result: 0 };
          if (args.slice(2).map(String).includes("NX") && ttls.has(key)) return { result: 0 };
          ttls.set(key, Number(args[1]));
          return { result: 1 };
        }
        default:
          return { error: `unknown ${String(cmd)}` };
      }
    });
    return new Response(JSON.stringify(out), { status: 200 });
  });
  return {
    data,
    ttls,
    calls,
    fetchFn,
    config: { url: "https://redis.test", token: "t", fetchFn: fetchFn as unknown as typeof fetch },
  };
}
