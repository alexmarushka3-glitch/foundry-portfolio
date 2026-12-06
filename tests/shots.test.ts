import { describe, expect, it } from "vitest";
import { DEFAULT_BASE_URL, isShotOf, parseShotArgs, shotFileName, slugFor } from "@/lib/shots";

// what `npm run shots -- <args>` hands the script: npm's own "--" comes through as an argument
const parse = (args: string[], env: Record<string, string | undefined> = {}) =>
  parseShotArgs(["--", ...args], env);

function options(args: string[], env: Record<string, string | undefined> = {}) {
  const result = parse(args, env);
  if (!result.ok) throw new Error(`expected options, got the error: ${result.error}`);
  return result.options;
}

function error(args: string[], env: Record<string, string | undefined> = {}) {
  const result = parse(args, env);
  if (result.ok) throw new Error(`expected an error, got ${JSON.stringify(result.options)}`);
  return result.error;
}

describe("parseShotArgs: defaults", () => {
  it("shoots the home page of the local dev server into the 'after' folder", () => {
    expect(options([])).toEqual({
      label: "after",
      path: "/",
      slug: "home",
      url: "http://localhost:3000/",
      anyStatus: false,
    });
  });

  it("works without npm's leading --", () => {
    expect(parseShotArgs([], {})).toEqual(parse([]));
    expect(parseShotArgs(["admin-demo"], {})).toEqual(parse(["admin-demo"]));
  });

  it("gives every error as one line", () => {
    for (const args of [["--label"], ["--oops"], ["a", "b"], ["--label", "a b"]]) {
      expect(error(args)).not.toContain("\n");
    }
    expect(error([], { BASE_URL: "nonsense" })).not.toContain("\n");
  });
});

describe("parseShotArgs: --label", () => {
  it("takes the next argument as the folder name", () => {
    expect(options(["--label", "before"]).label).toBe("before");
    expect(options(["admin-demo", "--label", "before_2"]).label).toBe("before_2");
  });

  it("refuses a missing value", () => {
    expect(error(["--label"])).toMatch(/--label needs a name/);
  });

  it("refuses a value that starts with -, so the next flag is never taken as the name", () => {
    expect(error(["--label", "--oops"])).toMatch(/--label needs a name/);
    expect(error(["--label", "--any-status"])).toMatch(/--label needs a name/);
    expect(error(["--label", "-x"])).toMatch(/--label needs a name/);
  });

  it.each(["a b", "../up", "a/b", "a.b", ""])("refuses the name %j", (name) => {
    expect(error(["--label", name])).toMatch(/--label needs a name/);
  });
});

describe("parseShotArgs: the page path", () => {
  it("takes a path with or without a leading slash (Git Bash rewrites one that starts with /)", () => {
    expect(options(["admin-demo"]).path).toBe("/admin-demo");
    expect(options(["/admin-demo"]).path).toBe("/admin-demo");
    expect(options(["admin-demo"])).toEqual(options(["/admin-demo"]));
    expect(options(["admin-demo"]).url).toBe("http://localhost:3000/admin-demo");
    expect(options(["/"]).path).toBe("/");
  });

  it("never lets extra leading slashes point the shot at another host", () => {
    expect(options(["//example.com/x"]).url).toBe("http://localhost:3000/example.com/x");
  });

  it("never lets a backslash, a tab or a newline point the shot at another host", () => {
    // A URL parser reads "\" as "/" and drops tabs and newlines, so "/\example.com" would be another site.
    for (const arg of [
      "\\example.com",
      "\\/example.com/x",
      "\\\\example.com",
      "/\\example.com",
      "\t/example.com",
      "\n\\example.com",
      "/\t/example.com",
    ]) {
      const result = parseShotArgs([arg], {});
      if (result.ok) expect(new URL(result.options.url).origin).toBe("http://localhost:3000");
      else expect(result.error).toMatch(/another site/);
    }
  });

  it("refuses two paths instead of silently taking the last", () => {
    const message = error(["admin-demo", "other"]);
    expect(message).toMatch(/one page/i);
    expect(message).toContain("admin-demo");
    expect(message).toContain("other");
  });

  it("refuses an unknown flag and shows the usage", () => {
    const message = error(["--oops"]);
    expect(message).toContain('"--oops"');
    expect(message).toMatch(/Usage: npm run shots/);
    expect(message).toContain("--any-status");
  });
});

describe("parseShotArgs: --any-status", () => {
  it("is off unless asked for", () => {
    expect(options(["nope"]).anyStatus).toBe(false);
  });

  it("is switched on by the flag, before or after the path", () => {
    expect(options(["--any-status", "nope"]).anyStatus).toBe(true);
    expect(options(["nope", "--any-status"])).toEqual(options(["--any-status", "nope"]));
    expect(options(["nope", "--any-status", "--label", "before"])).toMatchObject({
      anyStatus: true,
      label: "before",
      path: "/nope",
    });
  });
});

describe("parseShotArgs: BASE_URL", () => {
  it("uses BASE_URL when it is set", () => {
    expect(options(["admin-demo"], { BASE_URL: "http://localhost:3111" }).url).toBe(
      "http://localhost:3111/admin-demo",
    );
    expect(options([], { BASE_URL: "https://alexmarushka.vercel.app/" }).url).toBe(
      "https://alexmarushka.vercel.app/",
    );
  });

  it.each([undefined, "", "   "])("falls back to the default when BASE_URL is %j", (value) => {
    expect(options([], { BASE_URL: value }).url).toBe(`${DEFAULT_BASE_URL}/`);
  });

  it.each(["nonsense", "localhost:3111", "http://", "ftp://example.com", "file:///C:/x"])(
    "answers with its own message when BASE_URL is %j",
    (value) => {
      const message = error([], { BASE_URL: value });
      expect(message).toMatch(/^BASE_URL /);
      expect(message).toContain(value);
      expect(message).toContain("http://localhost:3111");
    },
  );
});

describe("slugFor", () => {
  it("names the root 'home' and other pages after their path", () => {
    expect(slugFor("/")).toBe("home");
    expect(slugFor("/admin-demo")).toBe("admin-demo");
    expect(slugFor("/a/x?y=1")).toBe("a-x-y-1");
  });

  it("keeps / and a real /home apart", () => {
    expect(slugFor("/home")).not.toBe(slugFor("/"));
    expect(slugFor("/home/")).not.toBe(slugFor("/"));
    expect(slugFor("/home")).toBe("home_page");
  });

  it("keeps / apart from a path with nothing nameable in it", () => {
    expect(slugFor("/--")).not.toBe(slugFor("/"));
    expect(slugFor("/--")).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("gives a path no other path can reach when it dodges 'home'", () => {
    // every other slug is letters, digits and "-" only
    expect(slugFor("/home")).toContain("_");
    expect(slugFor("/home_page")).not.toBe(slugFor("/home"));
    expect(slugFor("/home-page")).not.toBe(slugFor("/home"));
  });

  it("is what parseShotArgs reports", () => {
    expect(options([]).slug).toBe("home");
    expect(options(["home"]).slug).toBe("home_page");
    expect(options(["admin-demo"]).slug).toBe("admin-demo");
  });
});

describe("shotFileName and isShotOf", () => {
  it("names a shot <slug>-<width>-<scheme>.png", () => {
    expect(shotFileName("home", 390, "dark")).toBe("home-390-dark.png");
    expect(shotFileName("admin-demo", 1280, "light")).toBe("admin-demo-1280-light.png");
  });

  it("recognises this page's own shots, at any width", () => {
    expect(isShotOf("home", "home-1280-light.png")).toBe(true);
    expect(isShotOf("home", "home-390-dark.png")).toBe(true);
    expect(isShotOf("home", "home-768-dark.png")).toBe(true);
    expect(isShotOf("admin-demo", shotFileName("admin-demo", 390, "light"))).toBe(true);
  });

  it("leaves other pages' shots alone, also when their name starts the same", () => {
    expect(isShotOf("admin", "admin-demo-1280-light.png")).toBe(false);
    expect(isShotOf("home", "home_page-1280-light.png")).toBe(false);
    expect(isShotOf("home", "admin-demo-1280-light.png")).toBe(false);
    expect(isShotOf("a", "a-390-1280-light.png")).toBe(false);
  });

  it("leaves files that are not shots alone", () => {
    expect(isShotOf("home", "home-1280-light.jpg")).toBe(false);
    expect(isShotOf("home", "home-notes.png")).toBe(false);
    expect(isShotOf("home", "xhome-1280-light.png")).toBe(false);
    expect(isShotOf("home", "home-1280-light.png.bak")).toBe(false);
  });
});
