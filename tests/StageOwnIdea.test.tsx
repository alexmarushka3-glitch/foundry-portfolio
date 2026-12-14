// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Stage from "@/components/Stage";

configure({ asyncUtilTimeout: 4000 });

vi.mock("@/lib/liveRecordings.json", () => ({ default: { recordings: [] } }));
vi.mock("@/lib/liveReplay", async (orig) => {
  const mod = await orig<typeof import("@/lib/liveReplay")>();
  return { ...mod, loadLiveRecording: async () => null };
});
vi.mock("@/lib/exampleRequests", () => ({
  EXAMPLE_REQUESTS: ["Let users set a due date on tasks"],
}));

/** Phone layout: only the stage's own "(max-width: 900px)" query matches. */
function stubScreen(narrow: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((query: string) => ({
      matches: narrow && query === "(max-width: 900px)",
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ live: false })),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const LINK = /^Or describe your own web app$/;

describe("Stage: the 'Or describe your own web app' link", () => {
  it("is the first thing inside #demo-drawing on a phone", () => {
    stubScreen(true);
    const { container } = render(<Stage />);
    const link = screen.getByRole("link", { name: LINK });
    const drawing = container.querySelector("#demo-drawing")!;
    expect(drawing.contains(link)).toBe(true);
    expect(drawing.firstElementChild?.className).toBe("own-idea");
    expect(link.getAttribute("href")).toBe("#idea-box");
  });

  it("moves focus to the idea box and scrolls it into view when clicked", () => {
    stubScreen(true);
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(<Stage />);
    const box = document.getElementById("idea-box")!;
    expect(document.activeElement).not.toBe(box);
    const notPrevented = fireEvent.click(screen.getByRole("link", { name: LINK }));
    expect(notPrevented).toBe(false); // the default jump is replaced by the smooth scroll
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(box);
  });

  it("is not rendered in the wide layout", () => {
    stubScreen(false);
    const { container } = render(<Stage />);
    expect(screen.queryByRole("link", { name: LINK })).toBeNull();
    expect(container.querySelector(".own-idea")).toBeNull();
    expect(container.querySelector("#demo-drawing")).not.toBeNull();
  });
});
