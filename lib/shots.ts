// The rules behind scripts/shots.ts (`npm run shots`): reading its arguments and naming its files.
// Kept apart from the script so they can be tested without a browser (tests/shots.test.ts).

export const DEFAULT_BASE_URL = "http://localhost:3000";
export const USAGE = "Usage: npm run shots -- [--label <name>] [--any-status] [path]";

export type ShotOptions = {
  /** folder under .shots/ */
  label: string;
  /** the page's path, always with one leading slash */
  path: string;
  /** first part of each file name */
  slug: string;
  /** the full address that gets shot */
  url: string;
  /** shoot the page even when it answers non-2xx (the 404 page) */
  anyStatus: boolean;
};

export type ShotArgs = { ok: true; options: ShotOptions } | { ok: false; error: string };

const LABEL_ERROR =
  "--label needs a name made of letters, digits, - or _ that does not start with - (for example: --label before)";

/** Reads the script's arguments (process.argv.slice(2)) and BASE_URL. Never throws: a mistake comes back as one line. */
export function parseShotArgs(argv: string[], env: Record<string, string | undefined>): ShotArgs {
  const args = argv.filter((arg) => arg !== "--"); // npm passes its own "--" through
  let label = "after";
  let path: string | undefined;
  let anyStatus = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--label") {
      const value = args[++i];
      // the label becomes a folder name, so keep it to plain characters; a leading "-" is the next flag, not a name
      if (value === undefined || !/^[A-Za-z0-9_][A-Za-z0-9_-]*$/.test(value)) {
        return { ok: false, error: LABEL_ERROR };
      }
      label = value;
    } else if (arg === "--any-status") {
      anyStatus = true;
    } else if (arg.startsWith("-")) {
      return { ok: false, error: `Unknown argument "${arg}". ${USAGE}` };
    } else {
      // "admin-demo" works as well as "/admin-demo": Git Bash on Windows rewrites an argument that starts with "/".
      // One leading slash only: "//host/x" or "\host" would otherwise be read as another site.
      const given = `/${arg.replace(/^[\s/\\]+/, "")}`;
      if (path !== undefined) {
        return {
          ok: false,
          error: `Give one page path at a time, not "${path}" and "${given}". ${USAGE}`,
        };
      }
      path = given;
    }
  }
  path ??= "/";

  // "||", not "??": an empty BASE_URL (for example `BASE_URL= npm run shots`) means the default
  const base = env.BASE_URL?.trim() || DEFAULT_BASE_URL;
  let url: URL;
  try {
    const parsed = new URL(base);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("not http");
    url = new URL(path, parsed);
    // Belt and braces: whatever the path looks like, the page must be on the site that BASE_URL names.
    if (url.origin !== parsed.origin) return { ok: false, error: OTHER_SITE_ERROR };
  } catch {
    return {
      ok: false,
      error: `BASE_URL "${base}" is not a web address. Give it like http://localhost:3111 (http or https, no path needed).`,
    };
  }

  return { ok: true, options: { label, path, slug: slugFor(path), url: url.href, anyStatus } };
}

const OTHER_SITE_ERROR =
  "The page path points at another site. Give a path on this site, for example admin-demo.";

/**
 * The file-name part for a page: "/" is "home", "/admin-demo" is "admin-demo", "/a/x?y=1" is "a-x-y-1".
 * A real "/home" becomes "home_page" so it never overwrites the root's shots: no other path can give a "_".
 * Paths that differ only in punctuation ("/a-b" and "/a/b") share a name: shoot them under different labels.
 */
export function slugFor(path: string): string {
  if (path === "/") return "home";
  const slug = path.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug === "" || slug === "home" ? `${slug}_page` : slug;
}

export function shotFileName(slug: string, width: number, scheme: "light" | "dark"): string {
  return `${slug}-${width}-${scheme}.png`;
}

/** True for a shot of this page (any width), false for another page's shot, also one whose name starts the same. */
export function isShotOf(slug: string, fileName: string): boolean {
  if (!fileName.startsWith(`${slug}-`)) return false;
  return /^\d+-(light|dark)\.png$/.test(fileName.slice(slug.length + 1));
}
