"use client";

import { useState } from "react";
import type { AdminAction } from "@/lib/admin/actions";
import type { AdminOverview } from "@/lib/admin/overview";

type Props = {
  server: AdminOverview["server"];
  pending: AdminAction | null;
  onAct: (a: AdminAction) => void;
  onExport: () => void;
  exportCount: number;
  /** True on the sample-data page. */
  sample?: boolean;
  /** The heading level of the card title: one level below the dashboard title when the dashboard is embedded on the home page. */
  heading?: "h2" | "h4";
};

/** A timestamp as "2026-10-27 12:01 UTC": the same on the server and in every browser. */
const utcMinute = (at: number) =>
  `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`;

/** The dashboard's key actions. Ones that throw data away ask twice. */
export default function ControlPanel({
  server,
  pending,
  onAct,
  onExport,
  exportCount,
  sample = false,
  heading: Heading = "h2",
}: Props) {
  const [confirm, setConfirm] = useState<AdminAction | null>(null);
  const { limits } = server;
  const dayShare = limits.perDay ? Math.min(1, limits.usedToday / limits.perDay) : 1;
  // Two separate facts (see FailClosedLiveBrake). The counts could not be read: don't show a made-up "0 used",
  // and don't claim runs are refused, because a run's own check may still work.
  const usedToday = limits.countsUnreadable
    ? "Today's count can't be read right now, so it is not known"
    : `${limits.usedToday} of ${limits.perDay} live runs used today`;
  // The last check on the server instance that answered this page failed. Other instances may differ, so the
  // wording stays with "this server" and its last check.
  const refusing = limits.lastCheckFailedAt !== undefined;
  const refusingNote = refusing
    ? `This server's last check of the live-run counter failed (${utcMinute(limits.lastCheckFailedAt!)}), so that run was refused and shown as a simulation. Runs are refused here until a check works. `
    : "";

  const destructive = (action: AdminAction, label: string, sure: string) =>
    confirm === action ? (
      <span className="confirm">
        <button
          type="button"
          className="danger"
          disabled={pending !== null}
          onClick={() => {
            setConfirm(null);
            onAct(action);
          }}
        >
          {sure}
        </button>
        <button type="button" onClick={() => setConfirm(null)}>
          Cancel
        </button>
      </span>
    ) : (
      <button type="button" disabled={pending !== null} onClick={() => setConfirm(action)}>
        {label}
      </button>
    );

  // The pause switch could not be read: `livePaused` is null then, so neither "Paused" nor "On" is known.
  const pauseUnknown = limits.pauseUnreadable === true || server.livePaused === null;
  const paused = !pauseUnknown && server.livePaused === true;
  // A stored pause outlives a redeploy, so it is shown behind "Off" too: it will still be there when live runs
  // are set up again.
  const status = !server.liveConfigured
    ? {
        text: paused
          ? "Off: no API key, or FOUNDRY_LIVE=off. Also paused from this dashboard, and the pause stays until you resume"
          : "Off: no API key, or FOUNDRY_LIVE=off",
        tone: "off",
      }
    : pauseUnknown
      ? {
          text: "The pause switch can't be read right now, so it is not known whether live runs are paused",
          tone: "warn",
        }
      : paused
        ? { text: "Paused from this dashboard", tone: "warn" }
        : refusing
          ? {
              text: "Last live-run check on this server failed; the next run checks again",
              tone: "warn",
            }
          : { text: "On", tone: "on" };

  return (
    <section className="card controls" aria-labelledby="controls-title">
      <Heading id="controls-title">Live runs</Heading>
      <p className={`live-status ${status.tone}`}>
        <span className="dot" aria-hidden="true" /> {status.text}
      </p>

      <div className="meter" role="img" aria-label={usedToday}>
        {!limits.countsUnreadable && (
          <div className="meter-fill" style={{ width: `${dayShare * 100}%` }} />
        )}
      </div>
      <p className="meter-note">
        {refusingNote}
        {usedToday}
        {limits.countsUnreadable
          ? `.${refusing ? "" : " Live runs may still work."} The limits are `
          : ". "}
        {limits.perHour} per browser and {limits.perNetworkHour} per network per hour
        {limits.countsUnreadable ? `, ${limits.perDay} a day for the site.` : "."}
      </p>

      <div className="actions">
        {/* Not known whether a pause is on: offer both, so a real pause can be lifted as well as set. */}
        {(pauseUnknown || !paused) && (
          <button
            type="button"
            disabled={pending !== null || !server.liveConfigured}
            onClick={() => onAct("pause-live")}
          >
            Pause live runs
          </button>
        )}
        {/* Resume works with live runs off too: a stored pause would otherwise wait there unseen. */}
        {(pauseUnknown || paused) && (
          <button
            type="button"
            className={pauseUnknown ? undefined : "primary"}
            disabled={pending !== null}
            onClick={() => onAct("resume-live")}
          >
            Resume live runs
          </button>
        )}
        {destructive("reset-limits", "Reset visitor limits", "Yes, reset")}
        <button type="button" onClick={onExport} disabled={exportCount === 0}>
          Export {exportCount} run{exportCount === 1 ? "" : "s"} (CSV)
        </button>
        {destructive("clear-log", "Clear the run log", "Yes, clear it")}
      </div>
      <p className="fine">
        Models: {server.models.fast} (fast), {server.models.build} (build), {server.models.smart}{" "}
        (smart).
      </p>
      <p className="fine">
        {sample ? (
          "In this sample, these buttons only change what is on your screen. Nothing is sent anywhere."
        ) : (
          <>
            A pause stops new live runs; runs already started finish. With a database connected, a
            pause holds on every server instance and after a restart. Runs are refused everywhere at
            once; the public form can take up to a minute to stop offering live runs, and after a
            resume other instances may keep refusing for up to a minute. Without a database the
            pause is held in memory on this server instance. To turn live runs off for good, set{" "}
            <code>FOUNDRY_LIVE=off</code>.
          </>
        )}
      </p>
    </section>
  );
}
