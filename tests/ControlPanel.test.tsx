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

const show = (
  limits?: Parameters<typeof server>[0],
  flags: Partial<AdminOverview["server"]> = {},
) =>
  render(
    <ControlPanel
      server={{ ...server(limits), ...flags }}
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

  const FAILED_AT = Date.UTC(2026, 9, 27, 12, 1);
  const REFUSING =
    "This server's last check of the live-run counter failed (2026-10-27 12:01 UTC), so that run was refused and shown as a simulation. Runs are refused here until a check works. ";
  const status = (container: HTMLElement) => container.querySelector(".live-status");

  it("draws the meter from the real count and says On when nothing is wrong", () => {
    const { container } = show();
    expect(container.querySelector<HTMLElement>(".meter-fill")?.style.width).toBe("25%");
    expect(status(container)?.textContent?.trim()).toBe("On");
    expect(status(container)?.className).toBe("live-status on");
  });

  it("says the count can't be read, without claiming runs are refused, when only the read failed", () => {
    const { container } = show({ usedToday: 0, visitorsTracked: 0, countsUnreadable: true });
    const note = container.querySelector(".meter-note")?.textContent ?? "";
    expect(note).toBe(
      "Today's count can't be read right now, so it is not known. Live runs may still work. The limits are 2 per browser and 6 per network per hour, 12 a day for the site.",
    );
    expect(note).not.toMatch(/used today/);
    expect(note).not.toMatch(/refused/);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe(
      "Today's count can't be read right now, so it is not known",
    );
    // No meter fill drawn from a made-up zero.
    expect(container.querySelector(".meter-fill")).toBeNull();
    // Nothing says this server is refusing runs, so the status stays as it was.
    expect(status(container)?.textContent?.trim()).toBe("On");
  });

  it("says this server is refusing runs, since when, and still shows the real count, when its last check failed", () => {
    const { container } = show({ lastCheckFailedAt: FAILED_AT });
    expect(container.querySelector(".meter-note")?.textContent).toBe(
      REFUSING + "3 of 12 live runs used today. 2 per browser and 6 per network per hour.",
    );
    expect(status(container)?.textContent?.trim()).toBe(
      "Last live-run check on this server failed; the next run checks again",
    );
    expect(status(container)?.textContent).not.toMatch(/\bOn\b/);
    expect(status(container)?.className).toBe("live-status warn");
    expect(container.querySelector<HTMLElement>(".meter-fill")?.style.width).toBe("25%");
  });

  it("says both when the last check failed and the count can't be read", () => {
    const { container } = show({
      usedToday: 0,
      visitorsTracked: 0,
      countsUnreadable: true,
      lastCheckFailedAt: FAILED_AT,
    });
    const note = container.querySelector(".meter-note")?.textContent ?? "";
    expect(note).toBe(
      REFUSING +
        "Today's count can't be read right now, so it is not known. The limits are 2 per browser and 6 per network per hour, 12 a day for the site.",
    );
    expect(note).not.toMatch(/may still work|used today/);
    expect(container.querySelector(".meter-fill")).toBeNull();
    expect(status(container)?.className).toBe("live-status warn");
  });

  it("claims no more than this server knows", () => {
    const { container } = show({ lastCheckFailedAt: FAILED_AT });
    const text = container.textContent ?? "";
    expect(text).toMatch(/This server's last check/);
    expect(text).not.toMatch(/all live runs|every live run|the site is refusing/i);
  });

  it("says Paused, and offers Resume, from the shared pause state", () => {
    const { container } = show({}, { livePaused: true, liveEnabled: false });
    expect(status(container)?.textContent?.trim()).toBe("Paused from this dashboard");
    expect(status(container)?.className).toBe("live-status warn");
    expect(screen.getByRole("button", { name: "Resume live runs" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pause live runs" })).toBeNull();
  });

  it("never says On when the pause switch can't be read", () => {
    const { container } = show(
      { usedToday: 0, visitorsTracked: 0, countsUnreadable: true, pauseUnreadable: true },
      { livePaused: false, liveEnabled: false },
    );
    const text = status(container)?.textContent?.trim() ?? "";
    expect(text).toBe(
      "The pause switch can't be read right now, so it is not known whether live runs are paused",
    );
    expect(text).not.toMatch(/\bOn\b/);
    expect(text).not.toMatch(/^Paused/);
    expect(status(container)?.className).toBe("live-status warn");
    // Pausing is the safe thing to offer while the state is unknown.
    expect(screen.getByRole("button", { name: "Pause live runs" })).toBeTruthy();
  });

  // With the state unknown a real pause may be on, so the admin must be able to lift it as well as to set one.
  it("offers both Pause and Resume when the pause switch can't be read", () => {
    const acted: string[] = [];
    render(
      <ControlPanel
        server={{
          ...server({ pauseUnreadable: true }),
          livePaused: null,
          liveEnabled: false,
        }}
        pending={null}
        onAct={(a) => acted.push(a)}
        onExport={() => {}}
        exportCount={0}
      />,
    );
    const pause = screen.getByRole<HTMLButtonElement>("button", { name: "Pause live runs" });
    const resume = screen.getByRole<HTMLButtonElement>("button", { name: "Resume live runs" });
    expect(pause.disabled).toBe(false);
    expect(resume.disabled).toBe(false);
    resume.click();
    pause.click();
    expect(acted).toEqual(["resume-live", "pause-live"]);
  });

  it("offers one button, never both, when the pause state is known", () => {
    show();
    expect(screen.getByRole("button", { name: "Pause live runs" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Resume live runs" })).toBeNull();
  });

  // A stored pause outlives a redeploy, so it can sit behind "Off" and still be there when live runs come back.
  it("says so when live runs are off and also paused, and keeps Resume usable", () => {
    const { container } = show({}, { liveConfigured: false, livePaused: true, liveEnabled: false });
    const text = status(container)?.textContent?.trim() ?? "";
    expect(text).toMatch(/^Off: no API key, or FOUNDRY_LIVE=off/);
    expect(text).toMatch(/paused from this dashboard/i);
    expect(status(container)?.className).toBe("live-status off");
    const resume = screen.getByRole<HTMLButtonElement>("button", { name: "Resume live runs" });
    expect(resume.disabled).toBe(false);
  });

  it("says only Off when live runs are off and not paused", () => {
    const { container } = show({}, { liveConfigured: false, liveEnabled: false });
    expect(status(container)?.textContent?.trim()).toBe("Off: no API key, or FOUNDRY_LIVE=off");
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Pause live runs" }).disabled,
    ).toBe(true);
  });

  it("says where the pause is kept, without claiming it is only in this server's memory", () => {
    const { container } = show();
    const fine = [...container.querySelectorAll(".fine")].map((p) => p.textContent).join(" ");
    expect(fine).toMatch(/every server instance/);
    expect(fine).toMatch(/FOUNDRY_LIVE=off/);
    expect(fine).not.toMatch(/Pausing is held in memory on this server instance\./);
  });

  it("keeps saying Off or Paused when that is why runs are not live", () => {
    const paused = show({ lastCheckFailedAt: FAILED_AT }, { livePaused: true });
    expect(status(paused.container)?.textContent?.trim()).toBe("Paused from this dashboard");
    cleanup();
    const off = show({ lastCheckFailedAt: FAILED_AT }, { liveConfigured: false });
    expect(status(off.container)?.textContent?.trim()).toMatch(/^Off:/);
  });
});
