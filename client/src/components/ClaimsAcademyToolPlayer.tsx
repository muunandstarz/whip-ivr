import { useEffect, useRef, useState } from "react";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { toolMediaReady, TOOL_COVERAGE_REQUIRED, type ToolModule } from "@shared/academyToolsCatalog";
import { ToolPlaybackTracker } from "./AcademyToolPlayback";
import AcademyVideoWorkspace from "./AcademyVideoWorkspace";
import type { AcademyVideoView } from "@shared/academyToolsNavigation";

type Run = { attemptId: string; moduleId: string; version: string; ranges: [number, number][]; position: number; ended: boolean; coveredSeconds: number; watched: boolean; completedAt: number | null };
type Report = { segment: [number, number] | null; position: number; ended: boolean };
const time = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
export default function ClaimsAcademyToolPlayer({ module, preview, canWrite, onBack, onSaved, presentation }: {
  module: ToolModule; preview: boolean; canWrite: boolean; onBack: () => void; onSaved: () => void;
  presentation?: { view: AcademyVideoView; onViewChange: (view: AcademyVideoView) => void; backLabel?: string };
}) {
  const start = trpc.training.startToolModule.useMutation();
  const report = trpc.training.reportToolPlayback.useMutation();
  const acknowledge = trpc.training.acknowledgeToolModule.useMutation();
  const video = useRef<HTMLVideoElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const live = useRef(false);
  const access = useRef({ preview, canWrite });
  access.current = { preview, canWrite };
  const currentRun = useRef<Run | null>(null);
  const tracker = useRef<ToolPlaybackTracker | null>(null);
  const reports = useRef<Report[]>([]);
  const saving = useRef(false);
  const failed = useRef(false);
  const pendingBack = useRef(false);
  const callbacks = useRef({ onBack, onSaved });
  callbacks.current = { onBack, onSaved };
  const [run, setRun] = useState<Run | null>(null);
  const [state, setState] = useState("Starting saved video progress…");
  const [startFailed, setStartFailed] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const [captionsError, setCaptionsError] = useState(false);
  const [restart, setRestart] = useState(0);
  const [mediaRetry, setMediaRetry] = useState(0);
  const ready = toolMediaReady(module);
  useEffect(() => {
    let active = true;
    let expired = false;
    live.current = true;
    title.current?.focus({ preventScroll: true });
    tracker.current = ready ? new ToolPlaybackTracker(module.media.duration) : null;
    currentRun.current = null;
    reports.current = [];
    saving.current = false;
    failed.current = false;
    pendingBack.current = false;
    setRun(null); setStartFailed(false); setSaveFailed(false); setBusy(false);
    if (preview || !ready) {
      setState(preview ? "View only · nothing is recorded" : "Approved media unavailable");
      return () => { active = false; live.current = false; };
    }
    if (!canWrite) {
      setStartFailed(true);
      setState("This identity cannot save progress.");
      return () => { active = false; live.current = false; };
    }
    setState("Starting saved video progress…");
    const timer = setTimeout(() => {
      expired = true;
      if (active) { setStartFailed(true); setState("Video progress could not be started. Retry; no completion has been assumed."); }
    }, 20_000);
    void start.mutateAsync({ moduleId: module.id, previewHandlerId: null }).then(result => {
      if (!active || expired || access.current.preview || !access.current.canWrite) return;
      if (result.moduleId !== module.id || result.version !== module.version || !result.attemptId) throw new Error("Video revision changed");
      currentRun.current = result;
      setRun(result);
      setState(result.watched ? "Saved · Watched" : "Progress loaded · press Play when ready");
    }).catch(() => {
      if (active && !expired) { setStartFailed(true); setState("Video progress could not be started. Retry; no completion has been assumed."); }
    }).finally(() => clearTimeout(timer));
    return () => { active = false; live.current = false; clearTimeout(timer); reports.current = []; tracker.current?.reset(); };
  }, [module.id, module.version, preview, canWrite, restart]);

  const drain = async () => {
    const identityRun = currentRun.current;
    if (saving.current || failed.current || !identityRun || !live.current || access.current.preview || !access.current.canWrite) return;
    saving.current = true; setBusy(true);
    try {
      while (reports.current.length && live.current && currentRun.current === identityRun) {
        const next = reports.current[0];
        const result = await report.mutateAsync({ attemptId: identityRun.attemptId, ...next, previewHandlerId: null });
        if (!live.current || currentRun.current !== identityRun || access.current.preview || !access.current.canWrite) return;
        if (result.attemptId !== identityRun.attemptId || result.moduleId !== module.id || result.version !== module.version) throw new Error("Run identity changed");
        reports.current.shift();
        // Keep the identity object stable throughout the queue drain.
        Object.assign(identityRun, result);
        setRun({ ...result });
        setState(result.watched ? "Saved · Watched" : `Playback saved · ${Math.floor(result.coveredSeconds / (ready ? module.media.duration : 1) * 100)}% coverage`);
        callbacks.current.onSaved();
      }
      if (live.current && currentRun.current === identityRun && !access.current.preview && access.current.canWrite && pendingBack.current) { pendingBack.current = false; callbacks.current.onBack(); }
    } catch {
      if (live.current && currentRun.current === identityRun) {
        failed.current = true; setSaveFailed(true);
        video.current?.pause();
        setState("Saving failed. Keep this module open and retry; completion is not assumed.");
      }
    } finally {
      if (live.current && currentRun.current === identityRun) {
        saving.current = false;
        setBusy(false);
      }
    }
  };
  const enqueue = (next: Report) => {
    if (preview || !canWrite || !live.current || !currentRun.current || currentRun.current.watched) return;
    reports.current.push(next);
    void drain();
  };
  const flush = (ended = false) => {
    const element = video.current;
    if (!element) return;
    const segment = tracker.current?.take() ?? null;
    if (segment) enqueue({ segment, position: segment[1], ended: false });
    enqueue({ segment: null, position: element.currentTime, ended });
  };
  const sample = () => {
    const element = video.current;
    if (!element || mediaError || captionsError) return;
    const segment = tracker.current?.sample(element.currentTime, performance.now(), !element.paused, element.seeking, element.playbackRate);
    if (segment) enqueue({ segment, position: segment[1], ended: false });
  };
  const seek = (position: number) => {
    flush(); tracker.current?.reset();
    if (video.current) video.current.currentTime = position;
  };
  const back = () => {
    video.current?.pause(); flush();
    if (reports.current.length || saving.current || failed.current) {
      pendingBack.current = true;
      setState("Waiting for saved playback before leaving. Retry if saving fails.");
      void drain();
    } else callbacks.current.onBack();
  };
  const complete = async () => {
    const identityRun = currentRun.current;
    if (!identityRun || !eligible || preview || !canWrite || busy) return;
    setBusy(true);
    try {
      const result = await acknowledge.mutateAsync({ attemptId: identityRun.attemptId, acknowledged: true, previewHandlerId: null });
      if (!live.current || currentRun.current !== identityRun || access.current.preview || !access.current.canWrite) return;
      if (result.attemptId !== identityRun.attemptId || result.moduleId !== module.id || result.version !== module.version || !result.watched) throw new Error("Unconfirmed completion");
      Object.assign(identityRun, result); setRun({ ...result }); setState("Saved · Watched"); callbacks.current.onSaved();
    } catch { if (live.current && currentRun.current === identityRun) setState("Watched acknowledgment was not confirmed. Retry when ready."); }
    finally { if (live.current && currentRun.current === identityRun) setBusy(false); }
  };
  const eligible = ready && !!run && run.ended && run.coveredSeconds >= module.media.duration * TOOL_COVERAGE_REQUIRED && !run.watched && !mediaError && !captionsError && !saveFailed && !busy && reports.current.length === 0;
  const player = <section className="ca-player ca-surface ca-tool-player" aria-labelledby="academy-tool-title">
    <div className="ca-player-toolbar"><button type="button" className="ca-button" onClick={back}><ArrowLeft size={16} aria-hidden="true" /> {presentation?.backLabel ?? "Back to Tools"}</button><span className="ca-kicker">Tools · video module</span></div>
    <h2 id="academy-tool-title" ref={title} tabIndex={-1}>{module.title}</h2>
    <p className="ca-muted ca-small">Use the native Play, pause, volume, captions and full-screen controls. Nothing plays automatically. Chapter jumps and seeking do not count as watched.</p>
    <div className="ca-savebar" role="status" aria-live="polite">{state}
      {startFailed && <button className="ca-button" type="button" onClick={() => setRestart(value => value + 1)}>Retry starting video</button>}
      {saveFailed && <button className="ca-button" type="button" onClick={() => { failed.current = false; setSaveFailed(false); void drain(); }}>Retry saving</button>}
    </div>
    {ready && (preview || run) && <>
      {(mediaError || captionsError) && <p className="ca-source-note" role="alert">{mediaError ? "Video could not be loaded." : "Captions could not be loaded."} Completion is disabled. <button type="button" className="ca-button" onClick={() => { setMediaError(false); setCaptionsError(false); tracker.current?.reset(); setMediaRetry(value => value + 1); }}>Retry media</button></p>}
      <video key={mediaRetry} ref={video} className="ca-tool-video" controls playsInline preload="metadata" aria-label={`${module.title} walkthrough`} aria-describedby="tool-watch-rule"
        src={module.media.videoUrl} onError={() => { setMediaError(true); tracker.current?.reset(); }}
        onLoadedMetadata={() => { if (video.current && Math.abs(video.current.duration - module.media.duration) > 2) setMediaError(true); }}
        onPlaying={() => { if (video.current) tracker.current?.reset(video.current.currentTime, performance.now()); }}
        onTimeUpdate={sample} onPause={() => { flush(); tracker.current?.reset(); }}
        onSeeking={() => { flush(); tracker.current?.reset(); }}
        onSeeked={() => { if (video.current) tracker.current?.reset(video.current.currentTime, performance.now()); }}
        onRateChange={() => { flush(); tracker.current?.reset(); }}
        onEnded={() => { flush(true); tracker.current?.reset(); }}>
        <track kind="captions" src={module.media.captionsUrl} srcLang="en" label="English" default onError={() => setCaptionsError(true)} />
        Your browser does not support native video. Read the transcript below.
      </video>
      {!preview && run && run.position > 0 && !run.watched && <button className="ca-button" type="button" onClick={() => seek(run.position)}>Resume at {time(run.position)} (press Play)</button>}
      <nav className="ca-tool-chapters" aria-label="Video chapters"><h3>Chapters</h3><ol>{module.media.chapters.map(chapter => <li key={chapter.start}><button type="button" className="ca-button" onClick={() => seek(chapter.start)}>{time(chapter.start)} · {chapter.title}</button></li>)}</ol></nav>
      <details className="ca-tool-transcript"><summary>Read transcript</summary>{module.media.transcript.map(section => <section key={section.title}><h3>{section.title}</h3><p>{section.text}</p></section>)}<a className="ca-button" href={module.media.transcriptUrl} target="_blank" rel="noopener noreferrer">Open approved transcript</a></details>
      <p id="tool-watch-rule" className="ca-muted ca-small">Watched requires at least 95% actual playback coverage, reaching the end, and your acknowledgment. Saved coverage resumes for this video revision only. Playback and quiz tracking are not attention certification or proof of learning. No webcam, microphone or presence tracking is used.</p>
      {!preview && <div className="ca-savebar">{run?.watched ? <span><CheckCircle2 size={16} aria-hidden="true" /> Saved · Watched</span> : <button className="ca-button ca-primary" type="button" disabled={!eligible} onClick={() => void complete()}>I watched this walkthrough · save module</button>}</div>}
    </>}
    {!ready && <p className="ca-source-note" role="status">{module.unavailableReason} No playable media or completion has been assumed.</p>}
  </section>;
  return presentation ? <AcademyVideoWorkspace view={presentation.view} onViewChange={presentation.onViewChange} onClose={back}>{player}</AcademyVideoWorkspace> : player;
}
