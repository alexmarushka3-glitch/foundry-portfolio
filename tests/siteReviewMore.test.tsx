// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Stage from "@/components/Stage";
import ThemeToggle from "@/components/ThemeToggle";
import IdeaForm from "@/components/stage/IdeaForm";
import { profile } from "@/lib/profile";
import { encodeEvent } from "@/lib/ndjson";
import { THEME_COLORS } from "@/lib/themeColor";
import { GET as faviconGet } from "@/app/favicon.ico/route";
import type { FoundryEvent } from "@/lib/types";

vi.mock("@/lib/liveRecordings.json", () => ({ default: { recordings: [] } }));
vi.mock("@/lib/exampleRequests", () => ({
  EXAMPLE_REQUESTS: ["Let users set a due date on tasks"],
}));

beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );
  document.head.querySelectorAll("meta[name=theme-color]").forEach((m) => m.remove());
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("focus on the link box", () => {
  // The finished real run the existing Stage tests use: its events come from the fixture recording.
  const approvedRun = (): FoundryEvent[] => [
    { type: "mode", mode: "live" },
    { type: "start", agent: "researcher", round: 1, model: "m" },
    { type: "done", agent: "researcher", round: 1, ms: 20 },
    {
      type: "files",
      sig: "f".repeat(64),
      files: {
        "index.html":
          "<!doctype html><html><head><title>T</title></head><body><h1>T</h1></body></html>",
      },
    },
    { type: "finish", ms: 100, rounds: 1, approved: true },
  ];
  const stub = (posts: Array<() => Response>) => {
    let n = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/share") {
          if (init?.method === "POST") return posts[Math.min(n++, posts.length - 1)]();
          return Response.json({ available: true });
        }
        return init?.method === "POST"
          ? new Response(approvedRun().map(encodeEvent).join(""), {
              headers: { "content-type": "application/x-ndjson" },
            })
          : Response.json({ live: false });
      }),
    );
  };
  const typeIdea = () => {
    fireEvent.change(screen.getByLabelText(/describe your own web app/i), {
      target: { value: "A tip calculator for friends" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Build it" }));
  };
  const ok = () => Response.json({ id: "x", url: "https://site.test/a/abc", expiresAt: "later" });

  it("is not taken by a link made by itself after a real run", async () => {
    stub([ok]);
    render(<Stage />);
    typeIdea();
    const input = (await screen.findByLabelText("Your link")) as HTMLInputElement;
    expect(document.activeElement).not.toBe(input);
  });

  it("is taken by a link the visitor asked for with Get a link", async () => {
    stub([() => Response.json({ error: "no" }, { status: 500 }), ok]);
    render(<Stage />);
    typeIdea();
    await screen.findByText("no"); // the automatic try failed, the button is back
    fireEvent.click(screen.getByRole("button", { name: "Get a link" }));
    const input = (await screen.findByLabelText("Your link")) as HTMLInputElement;
    await waitFor(() => expect(document.activeElement).toBe(input));
  });
});

describe("ThemeToggle and the browser bar colour", () => {
  const picked = () => document.querySelectorAll('meta[name="theme-color"][data-picked]');

  it("adds one picked tag on the first click and updates the same tag on the next", () => {
    render(<ThemeToggle />);
    const sw = screen.getByRole("switch");
    fireEvent.click(sw);
    expect(picked()).toHaveLength(1);
    expect(picked()[0].getAttribute("content")).toBe(THEME_COLORS.dark);
    fireEvent.click(sw);
    expect(picked()).toHaveLength(1);
    expect(picked()[0].getAttribute("content")).toBe(THEME_COLORS.light);
  });
});

describe("the pre-paint theme script and the JSON-LD in app/layout.tsx", () => {
  const src = readFileSync("app/layout.tsx", "utf8");
  // Not exported, so the script is evaluated from the template literal in the source.
  const literal = /const THEME_SCRIPT = `([\s\S]*?)`;/.exec(src)![1];
  const script = literal.replace(
    /\$\{THEME_COLORS\.(light|dark)\}/g,
    (_m, k: "light" | "dark") => THEME_COLORS[k],
  );
  const run = () => new Function(script)();
  const picked = () => document.head.querySelectorAll('meta[name="theme-color"][data-picked]');

  it("prepends the dark colour for a saved dark theme", () => {
    document.head.appendChild(document.createElement("title"));
    localStorage.setItem("theme", "dark");
    run();
    expect(picked()).toHaveLength(1);
    expect(picked()[0].getAttribute("content")).toBe("#12161A");
    expect(document.head.firstElementChild).toBe(picked()[0]);
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("adds no tag when nothing is saved, and follows the system setting", () => {
    run();
    expect(picked()).toHaveLength(0);
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("has valid JSON-LD that names the person and the site and has no raw <", () => {
    expect(src).toContain('type="application/ld+json"');
    // Evaluate the JSON_LD expression from the source, with the real profile.
    const expr = /const JSON_LD = ([^]*?);[^e]*export default/.exec(src)![1];
    const out = new Function("profile", `return ${expr}`)(profile) as string;
    expect(out).not.toContain("<");
    const data = JSON.parse(out);
    const text = JSON.stringify(data);
    expect(text).toContain(profile.name);
    expect(text).toContain(profile.siteUrl);
    expect(data["@graph"].map((n: { "@type": string }) => n["@type"])).toEqual([
      "WebSite",
      "Person",
    ]);
  });
});

describe("the idea box's Enter hint", () => {
  const note = () => document.getElementById("idea-note")!.textContent!;

  it("is not shown while the server has not said whether live is on", () => {
    render(<IdeaForm onSubmit={() => {}} busy={false} liveAvailable={null} />);
    expect(note()).not.toMatch(/Enter builds it/);
  });

  it("is not shown while an error is shown", () => {
    render(<IdeaForm onSubmit={() => {}} busy={false} liveAvailable />);
    expect(note()).toMatch(/Enter builds it/);
    fireEvent.click(screen.getByRole("button", { name: "Build it" })); // empty idea
    expect(document.querySelector(".idea-error")).toBeTruthy();
    expect(note()).not.toMatch(/Enter builds it/);
  });

  it("is also shown when live is off", () => {
    render(<IdeaForm onSubmit={() => {}} busy={false} liveAvailable={false} />);
    expect(note()).toMatch(/Enter builds it/);
  });
});

describe("/favicon.ico", () => {
  it("answers with a cacheable PNG", async () => {
    const res = faviconGet();
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toContain("max-age=86400");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(bytes.slice(1, 4))).toEqual([0x50, 0x4e, 0x47]);
  });
});
