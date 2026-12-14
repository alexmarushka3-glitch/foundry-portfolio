"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import IdeaForm from "./stage/IdeaForm";
import OutputPanel from "./stage/OutputPanel";
import PlayerControls from "./stage/PlayerControls";
import EvidenceCard from "./stage/EvidenceCard";
import AgentList from "./stage/AgentList";
import AppPreview from "./stage/AppPreview";
import { howToUse } from "@/lib/howTo";
import { runEvidence } from "@/lib/evidence";
import { useLiveAvailability, useMediaQuery, useOnceInView, usePlayback } from "./stage/hooks";
import { useLiveRun } from "./stage/useLiveRun";
import PipelineSvg from "./PipelineSvg";
import { AGENT_BY_ID } from "@/lib/agents";
import { framesFrom, maxRound, viewsAt, type AgentFrame, type Run, type StepView } from "@/lib/run";
import { EXAMPLE_REQUESTS } from "@/lib/exampleRequests";
import { buildLiveReplayRun, loadLiveRecording } from "@/lib/liveReplay";
import { profile } from "@/lib/profile";
import { runSummary } from "@/lib/summary";
import type { AgentName, Mode } from "@/lib/types";

const MODE_COPY: Record<Mode, { label: string; detail: string }> = {
  replay: {
    label: "Replay of a real run",
    detail: "Genuine Claude output from a run I recorded, played back faster than it ran.",
  },
  live: {
    label: "Live",
    detail: "Real Claude models, answering now.",
  },
  simulated: {
    label: "Simulated",
    detail: "Scripted text. No model was called.",
  },
};

const LIVE_REPLAY_COPY = {
  label: "Replay of a real live run",
  detail: "A recording of a real run, sped up: real AI output, real tests and a real browser test.",
};

/**
 * The live agent view. A recorded example replays in the browser (free, scrubbable); any other idea is sent
 * to the server and streamed back; a finished run, from either source, can be paused, sped up and scrubbed.
 */
export default function Stage() {
  const [run, setRun] = useState<Run | null>(null);
  const [selected, setSelected] = useState<AgentName | null>(null);

  const narrow = useMediaQuery("(max-width: 900px)"); // a phone or small tablet: the stage is one column
  // Up to 1200px the wide drawing would be scaled below 11px text beside the sidebar, so the tall one is drawn instead.
  const tall = useMediaQuery("(max-width: 1200px)");
  const liveAvailable = useLiveAvailability();
  const { t, playing, speed, setPlaying, setSpeed, seek } = usePlayback(run?.total ?? 0);

  const sectionRef = useRef<HTMLElement>(null);
  const pipelineRef = useRef<HTMLDivElement>(null);
  const touchedRef = useRef(false);

  const showFinished = useCallback(
    (finished: Run) => {
      setRun(finished);
      seek(finished.total);
    },
    [seek],
  );
  const {
    live,
    error,
    start: startLive,
    cancel: cancelLive,
    clearError,
  } = useLiveRun(showFinished);
  const busy = live !== null;
  const idea = live?.request || run?.request || "New build"; // named in the window's title bar

  const resetView = useCallback(() => {
    setSelected(null);
    clearError();
  }, [clearError]);

  /** Play a recorded example in the browser. Resolves false if the request isn't a recorded one. */
  const startReplay = useCallback(
    async (request: string, onlyIfUntouched = false) => {
      const rec = await loadLiveRecording(request);
      if (!rec) return false;
      // The autoplay loads in the background; if the visitor started something meanwhile, leave their run alone.
      if (onlyIfUntouched && touchedRef.current) return true;
      cancelLive();
      resetView();
      setRun(buildLiveReplayRun(rec));
      seek(0);
      setPlaying(true);
      return true;
    },
    [cancelLive, resetView, seek, setPlaying],
  );

  /** On a phone the drawing sits above the form, so a run started from the form would play off screen. */
  const showPipeline = useCallback(() => {
    const el = pipelineRef.current;
    if (!narrow || !el) return;
    const box = el.getBoundingClientRect();
    if (box.top >= 0 && box.bottom <= window.innerHeight) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [narrow]);

  const go = useCallback(
    (request: string, typed?: boolean) => {
      const q = request.trim();
      if (!q || busy) return;
      touchedRef.current = true;
      showPipeline();
      void (async () => {
        if (!typed && (await startReplay(q))) return;
        setRun(null);
        setPlaying(false);
        resetView();
        void startLive(q, typed);
      })();
    },
    [busy, resetView, setPlaying, showPipeline, startLive, startReplay],
  );

  /* One orchestrated moment: when the stage scrolls into view, the first example plays once. */
  useOnceInView(
    narrow ? pipelineRef : sectionRef,
    () => {
      const first = EXAMPLE_REQUESTS[0];
      if (!first) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        void loadLiveRecording(first).then((rec) => {
          if (touchedRef.current) return;
          if (rec) showFinished(buildLiveReplayRun(rec));
        });
      } else {
        void startReplay(first, true);
      }
    },
    () => !touchedRef.current,
  );

  /* What to draw. */
  const views: StepView[] = useMemo(
    () => (live ? live.steps : run ? viewsAt(run, t) : []),
    [live, run, t],
  );
  const frames = useMemo(() => framesFrom(views), [views]);
  const mode: Mode | null = live ? live.mode : (run?.mode ?? null);
  const modeCopy = mode
    ? mode === "replay" && run?.source === "live-run" && !live
      ? LIVE_REPLAY_COPY
      : MODE_COPY[mode]
    : null;
  const reason = live ? live.reason : run?.reason;
  const atEnd = run !== null && t >= run.total - 1;
  const evidence = useMemo(() => (run && atEnd ? runEvidence(run) : null), [run, atEnd]);

  const byId = Object.fromEntries(frames.map((f) => [f.agent, f])) as Record<AgentName, AgentFrame>;
  const active = frames.filter((f) => f.status === "active");
  const lastDone = [...frames].reverse().find((f) => f.status === "done");
  const focus: AgentFrame[] = selected
    ? [byId[selected]]
    : active.length
      ? active
      : lastDone
        ? [lastDone]
        : [];

  const announce = active.length
    ? `${active.map((a) => AGENT_BY_ID[a.agent].label).join(" and ")} ${active.length > 1 ? "are" : "is"} working.`
    : atEnd
      ? "Run finished."
      : "";

  return (
    <section ref={sectionRef} className="stage" id="demo" aria-labelledby="stage-title">
      <div className="stage-bar">
        <p className="crumb">
          <span>Build</span>
          <span className="crumb-sep" aria-hidden="true">
            {" › "}
          </span>
          <span className="crumb-idea" title={idea}>
            {idea}
          </span>
        </p>
        {modeCopy && (
          <p className={`badge ${mode}`} role="status">
            <span className="dot" aria-hidden="true" />
            {modeCopy.label}
          </p>
        )}
      </div>
      <div className="stage-body">
        <AgentList frames={frames} />
        <div className="stage-main">
          <div className="stage-head">
            <h2 id="stage-title">Build a web app</h2>
          </div>

          <IdeaForm
            onSubmit={go}
            busy={busy}
            activeExample={run?.request}
            liveAvailable={liveAvailable}
          />

          {narrow && active.length > 0 && (
            // On a phone the drawing and the panel above it don't fit on one screen; this keeps who is working in view.
            // It sits between the panel and the drawing, so it only sticks once the panel (which names the same agent) has
            // scrolled away and never covers the panel's title.
            // Screen readers already hear it from the live region above, so it is hidden from them.
            <p className="now-strip" aria-hidden="true">
              <span className="dot" />
              {announce}
            </p>
          )}

          <div ref={pipelineRef} className="pipeline-wrap" id="demo-drawing">
            {narrow && (
              <p className="own-idea">
                <a
                  href="#idea-box"
                  onClick={(e) => {
                    const box = document.getElementById("idea-box") as HTMLTextAreaElement | null;
                    // while a run is on, the box is switched off and cannot take the cursor: leave it to the plain link
                    if (!box || box.disabled) return;
                    e.preventDefault();
                    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                    box.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
                    box.focus({ preventScroll: true });
                  }}
                >
                  Or describe your own web app
                </a>
              </p>
            )}
            <PipelineSvg
              frames={frames}
              layout={tall ? "narrow" : "wide"}
              selected={selected}
              onSelect={(a) => setSelected((cur) => (cur === a ? null : a))}
              sentBack={maxRound(views) > 1}
            />
          </div>
          <p className="pipeline-note">{profile.how} Select any agent to see its work.</p>

          <p className="sr-only" aria-live="polite">
            {announce}
          </p>

          {modeCopy && (
            <p className="mode-detail">
              {modeCopy.detail}
              {reason ? ` ${reason}` : ""}
            </p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}

          <div className="panels">
            {focus.length === 0 ? (
              <p className="empty">
                Pick an example or describe your own. You can watch the agents work.
              </p>
            ) : (
              focus.map((f) => <OutputPanel key={f.agent} frame={f} />)
            )}
          </div>
          {selected && (
            <button className="follow" type="button" onClick={() => setSelected(null)}>
              Follow the action again
            </button>
          )}

          <PlayerControls
            total={run ? run.total : null}
            t={t}
            playing={playing}
            speed={speed}
            running={busy}
            onTogglePlay={() => {
              if (atEnd) seek(0);
              setPlaying(!playing || atEnd);
            }}
            onSpeed={setSpeed}
            onSeek={(v) => {
              setPlaying(false);
              seek(v);
            }}
          />
          {run && atEnd && (
            <div className="summary">
              <p>{runSummary(run)}</p>
              {run.files && run.approved && (
                <AppPreview files={run.files} sig={run.filesSig} howTo={howToUse(run)} />
              )}
              {evidence && <EvidenceCard evidence={evidence} />}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
