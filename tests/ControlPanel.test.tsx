// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import ControlPanel from "@/components/admin/ControlPanel";
import type { AdminOverview } from "@/lib/admin/overview";
import { MODELS } from "@/lib/pipeline/config";

afterEach(cleanup);

const server = (limits: Partial<AdminOverview["server"]["limits"]> = {}) =>
  ({
    uptimeMs: 1,
    liveConfigured: true,
    livePaused: false,
    liveEnabled: true,
    models: MODELS,
    limits: {
      perHour: 2,
      perNetworkHour: 6,
      perDay: 12,
      usedToday: 3,
      dayResetsAt: 0,
      visitorsTracked: 2,
      ...limits,
    },
  }) satisfies AdminOverview["server"];

const show = (limits?: Parameters<typeof server>[0]) =>
  render(
    <ControlPanel
      server={server(limits)}
      pending={null}
      onAct={() => {}}
      onExport={() => {}}
      exportCount={0}
    />,
  );

describe("ControlPanel live-run count", () => {
  it("shows today's count and the limits", () => {
    const { container } = show();
    expect(container.querySelector(".meter-note")?.textContent).toBe(
      "3 of 12 live runs used today. 2 per browser and 6 per network per hour.",
    );
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("3 of 12 live runs used today");
  });

  it("says the counter can't be reached, instead of a made-up count, when the database is down", () => {
    const { container } = show({ usedToday: 0, visitorsTracked: 0, unreachable: true });
    const note = container.querySelector(".meter-note")?.textContent ?? "";
    expect(note).toBe(
      "The live-run counter can't be reached right now, so live runs are refused and today's count is not known. The limits are 2 per browser and 6 per network per hour, 12 a day for the site.",
    );
    expect(note).not.toMatch(/used today/);
    expect(screen.getByRole("img").getAttribute("aria-label")).not.toMatch(/used today/);
  });
});
