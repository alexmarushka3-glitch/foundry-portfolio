// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAdminData } from "@/components/admin/useAdminData";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const NOT_RESET =
  "The visitor limits may not have been reset: the live-run counter could not be reached.";
const overview = { generatedAt: 1, runs: [] };

/** Answers the stats request with the overview and an action with whatever `action` returns. */
function stubFetch(action: () => unknown) {
  const fetchMock = vi.fn(async (url: string) =>
    Response.json(url === "/api/admin/actions" ? action() : overview),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("useAdminData", () => {
  it("shows the server's message when an action answers 200 but did not happen", async () => {
    stubFetch(() => ({ ...overview, generatedAt: 2, actionFailed: NOT_RESET }));
    const { result } = renderHook(() => useAdminData(false));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeNull();

    await act(() => result.current.act("reset-limits"));
    expect(result.current.error).toBe(NOT_RESET);
    expect(result.current.data?.generatedAt).toBe(2); // the fresh overview is still shown

    // A timed refresh that works must not wipe the message before the admin has read it.
    await act(() => result.current.refresh());
    expect(result.current.error).toBe(NOT_RESET);
  });

  it("clears that message when the next action works", async () => {
    let failed = true;
    stubFetch(() => (failed ? { ...overview, actionFailed: NOT_RESET } : overview));
    const { result } = renderHook(() => useAdminData(false));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(() => result.current.act("reset-limits"));
    expect(result.current.error).toBe(NOT_RESET);
    failed = false;
    await act(() => result.current.act("reset-limits"));
    expect(result.current.error).toBeNull();
  });

  it("shows a newer error instead of the old message, and drops the message when the next action throws", async () => {
    let mode: "not-reset" | "refresh-fails" | "action-fails" = "not-reset";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/admin/actions")
          return mode === "action-fails"
            ? Response.json({ error: "Server error" }, { status: 500 })
            : Response.json({ ...overview, actionFailed: NOT_RESET });
        return mode === "refresh-fails"
          ? Response.json({ error: "Stats are unavailable" }, { status: 503 })
          : Response.json(overview);
      }),
    );
    const { result } = renderHook(() => useAdminData(false));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(() => result.current.act("reset-limits"));
    expect(result.current.error).toBe(NOT_RESET);

    mode = "refresh-fails";
    await act(() => result.current.refresh());
    expect(result.current.error).toBe("Stats are unavailable");

    mode = "action-fails";
    await act(() => result.current.act("reset-limits"));
    expect(result.current.error).toBe("Server error");
    mode = "not-reset";
    await act(() => result.current.refresh());
    expect(result.current.error).toBeNull(); // the old "not reset" message did not come back
  });
});
