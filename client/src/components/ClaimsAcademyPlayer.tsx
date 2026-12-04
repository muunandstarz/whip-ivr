import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  RotateCcw,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { academyPilotPresence } from "./ClaimsAcademyPresence";
import { fetchAcademyDocument } from "./ClaimsAcademyDocument";
import {
  AcademySaveQueue,
  validateAcademyMessage,
  type AcademyModule,
  type SaveState,
} from "./ClaimsAcademyProtocol";

type Target = "next" | "prev" | "index";
const RUN_LOAD_TIMEOUT_MS = 20_000;
interface SavedResult {
  passed: boolean;
  correct: number;
  total: number;
  completedAt: number;
}
export default function ClaimsAcademyPlayer({
  module,
  modules,
  preview,
  canWrite,
  onNavigate,
  onSaved,
}: {
  module: AcademyModule;
  modules: AcademyModule[];
  preview: boolean;
  canWrite: boolean;
  onNavigate: (target: Target) => void;
  onSaved: () => void;
}) {
  const start = trpc.training.startAcademyModule.useMutation();
  const progress = trpc.training.reportAcademyProgress.useMutation();
  const complete = trpc.training.completeAcademyModule.useMutation();
  const iframe = useRef<HTMLIFrameElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const generation = useRef(0);
  const queue = useRef<AcademySaveQueue | null>(null);
  const pendingNavigation = useRef<Target | null>(null);
  const loaded = useRef(false);
  const attemptRun = useRef(0);
  const [restart, setRestart] = useState(0);
  const [attempt, setAttempt] = useState<string | null>(null);
  const [startFailed, setStartFailed] = useState(false);
  const [document, setDocument] = useState<{
    run: number;
    html: string;
  } | null>(null);
  const [documentFailed, setDocumentFailed] = useState(false);
  const [documentRetry, setDocumentRetry] = useState(0);
  const [state, setState] = useState<SaveState>("idle");
  const [result, setResult] = useState<SavedResult | null>(null);
  const [slide, setSlide] = useState(0);
  const [notice, setNotice] = useState("");
  // Latest callbacks without resetting a run on summary refresh.
  const callbacks = useRef({ onNavigate, onSaved });
  callbacks.current = { onNavigate, onSaved };
  const access = useRef({ preview, canWrite });
  access.current = { preview, canWrite };

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [module.id]);

  useEffect(() => {
    const run = ++generation.current;
    let active = true;
    let startExpired = false;
    let startTimer: ReturnType<typeof setTimeout> | undefined;
    loaded.current = false;
    pendingNavigation.current = null;
    setAttempt(null);
    setDocument(null);
    setDocumentFailed(false);
    setResult(null);
    setSlide(0);
    setStartFailed(false);
    setState("idle");
    setNotice("");
    const current = () => active && generation.current === run;
    const begin = async () => {
      if (preview) {
        if (current()) {
          attemptRun.current = run;
          setAttempt(`preview-${run}`);
        }
        return;
      }
      if (!canWrite) {
        setStartFailed(true);
        return;
      }
      startTimer = setTimeout(() => {
        startExpired = true;
        if (current()) setStartFailed(true);
      }, RUN_LOAD_TIMEOUT_MS);
      try {
        const started = await start.mutateAsync({
          moduleId: module.id,
          previewHandlerId: null,
        });
        if (
          startExpired ||
          !current() ||
          access.current.preview ||
          !access.current.canWrite
        )
          return;
        if (
          started.moduleId !== module.id ||
          started.slides !== module.slides ||
          started.quizTotal !== module.quizTotal ||
          !started.attemptId
        )
          throw new Error("Module metadata changed");
        const savedResult: { current: SavedResult | null } = { current: null };
        const saveQueue = new AcademySaveQueue({
          module,
          progress: async nextSlide => {
            if (
              !current() ||
              access.current.preview ||
              !access.current.canWrite
            )
              throw new Error("Run changed");
            return progress.mutateAsync({
              attemptId: started.attemptId,
              slide: nextSlide,
              previewHandlerId: null,
            });
          },
          complete: async score => {
            if (
              !current() ||
              access.current.preview ||
              !access.current.canWrite
            )
              throw new Error("Run changed");
            const saved = await complete.mutateAsync({
              attemptId: started.attemptId,
              correct: score.correct,
              total: score.total,
              previewHandlerId: null,
            });
            if (current()) savedResult.current = saved;
          },
          onCompleted: () => {
            if (!current()) return;
            setResult(savedResult.current);
            callbacks.current.onSaved();
          },
          onState: next => {
            if (!current()) return;
            setState(next);
            if (next === "saved" && pendingNavigation.current) {
              const target = pendingNavigation.current;
              pendingNavigation.current = null;
              callbacks.current.onNavigate(target);
            }
          },
        });
        queue.current = saveQueue;
        attemptRun.current = run;
        setAttempt(started.attemptId);
      } catch {
        if (current()) setStartFailed(true);
      } finally {
        clearTimeout(startTimer);
      }
    };
    void begin();
    return () => {
      active = false;
      clearTimeout(startTimer);
      generation.current++;
      queue.current?.invalidate();
      queue.current = null;
    };
    // A new module / identity is also a new keyed component in the catalog.
  }, [module.id, preview, canWrite, restart]);

  useEffect(() => {
    if (!attempt || attemptRun.current !== generation.current) return;
    const run = generation.current;
    const controller = new AbortController();
    let active = true;
    setDocument(null);
    setDocumentFailed(false);
    const timer = setTimeout(() => {
      controller.abort();
      if (active && generation.current === run) setDocumentFailed(true);
    }, RUN_LOAD_TIMEOUT_MS);
    void fetchAcademyDocument(
      module.id,
      window.location.origin,
      controller.signal
    )
      .then(html => {
        if (active && generation.current === run && !controller.signal.aborted)
          setDocument({ run, html });
      })
      .catch(() => {
        if (active && generation.current === run && !controller.signal.aborted)
          setDocumentFailed(true);
      })
      .finally(() => clearTimeout(timer));
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [attempt, module.id, preview, canWrite, restart, documentRetry]);

  const loadedHTML =
    attemptRun.current === generation.current &&
    document?.run === generation.current
      ? document.html
      : null;
  useEffect(() => {
    if (module.id !== "f-klutch" || !attempt || !loadedHTML || !iframe.current)
      return;
    return academyPilotPresence(iframe.current);
  }, [module.id, attempt, loadedHTML, preview, canWrite]);

  const navigate = (target: Target, native = false) => {
    const activeQueue = queue.current;
    if (!preview && activeQueue) {
      if (native && !activeQueue.hasCompletion) {
        setNotice(
          "Finish every slide and knowledge-check question before using the module’s final navigation. You can return to the catalog at any time."
        );
        return;
      }
      if (activeQueue.pending || activeQueue.state === "failed") {
        pendingNavigation.current = target;
        setNotice(
          "Navigation is paused until your saved progress and completion are confirmed. If saving fails, retry here; the module stays open."
        );
        return;
      }
    }
    callbacks.current.onNavigate(target);
  };
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  useEffect(() => {
    if (!attempt || !loadedHTML) return;
    const run = generation.current;
    const receive = (event: MessageEvent) => {
      if (generation.current !== run) return;
      const message = validateAcademyMessage(
        event,
        iframe.current?.contentWindow ?? null,
        module,
        new Set(modules.map(item => item.id))
      );
      if (!message) return;
      // A native document emits ready once. A second ready means it restarted:
      // bind it to a fresh run, never reuse the previous save queue. iframe load
      // is not a document identity signal (initial about:blank may load too).
      if (message.type === "ready") {
        if (loaded.current) {
          generation.current++;
          queue.current?.invalidate();
          setAttempt(null);
          setDocument(null);
          setRestart(value => value + 1);
          return;
        }
        loaded.current = true;
      }
      if (message.type === "navigate") {
        navigateRef.current(message.target, true);
        return;
      }
      if (message.type === "progress") setSlide(message.slide);
      if (access.current.preview || !access.current.canWrite) return;
      queue.current?.receive(message);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [attempt, loadedHTML, module.id, modules]);

  const trackModules = modules.filter(item => item.track === module.track);
  const index = trackModules.findIndex(item => item.id === module.id);
  return (
    <section
      className="ca-player ca-surface"
      aria-labelledby="academy-player-title"
    >
      <div className="ca-player-toolbar">
        <button
          type="button"
          className="ca-button ca-quiet"
          onClick={() => navigate("index")}
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back to catalog
        </button>
        <span className="ca-kicker">
          {module.track} · module {module.order} · {module.minutes} min
        </span>
      </div>
      <h2 ref={heading} id="academy-player-title" tabIndex={-1}>
        {module.title}
      </h2>
      <p className="ca-muted ca-small">
        Next and previous follow manifest order within {module.track},
        regardless of catalog filters. All modules returns to the full catalog.
        Slide progress is recorded for visibility; reopening restarts the
        module.
      </p>
      {preview && (
        <p className="ca-banner" role="status">
          View only · Handler Preview. You can explore this module, but no
          attempt, slide progress, score or completion will be saved.
        </p>
      )}
      {module.id === "o-pulse" && (
        <p className="ca-source-note">
          Source content gap: two screenshots (pulse-home.png and
          pulse-quality.png) were not included in the supplied module files. The
          original text and activities are unchanged.
        </p>
      )}
      <div className="ca-savebar" aria-live="polite" role="status">
        {preview ? (
          "View only · nothing is recorded"
        ) : startFailed ? (
          "Module could not be started. No attempt has been assumed."
        ) : !attempt ? (
          <>
            <Loader2 size={15} className="animate-spin" aria-hidden="true" />{" "}
            Starting your new attempt…
          </>
        ) : state === "failed" ? (
          "Saving failed. Your latest changes are not confirmed. Keep this module open and retry."
        ) : state === "saving" ? (
          <>
            <Loader2 size={15} className="animate-spin" aria-hidden="true" />{" "}
            Saving…
          </>
        ) : result ? (
          <>
            <CheckCircle2 size={16} aria-hidden="true" /> Saved ·{" "}
            {result.passed ? "Passed" : "Finished, not passed"} ·{" "}
            {result.correct}/{result.total} on the knowledge check
          </>
        ) : state === "saved" ? (
          `Slide progress saved${slide ? ` · slide ${slide} of ${module.slides}` : ""}. Completion is not recorded until the end.`
        ) : (
          "Attempt started · completion is recorded at the end"
        )}
        {state === "failed" && (
          <button
            type="button"
            className="ca-button"
            onClick={() => queue.current?.retry()}
          >
            <RotateCcw size={15} aria-hidden="true" /> Retry saving
          </button>
        )}
        {startFailed && (
          <button
            type="button"
            className="ca-button"
            onClick={() => setRestart(value => value + 1)}
          >
            Retry starting module
          </button>
        )}
      </div>
      {attempt && !loadedHTML && (
        <div className="ca-state" role={documentFailed ? "alert" : "status"}>
          {documentFailed ? (
            <>
              <p>
                Lesson HTML could not be loaded securely. The lesson has not
                opened. No progress or completion has been assumed.
              </p>
              <button
                type="button"
                className="ca-button"
                onClick={() => setDocumentRetry(value => value + 1)}
              >
                <RotateCcw size={15} aria-hidden="true" /> Retry loading lesson
              </button>
            </>
          ) : (
            <>
              <Loader2 size={15} className="animate-spin" aria-hidden="true" />{" "}
              Loading protected lesson…
            </>
          )}
        </div>
      )}
      {notice && (
        <p role="status" className="ca-source-note">
          {notice}
        </p>
      )}
      {module.id === "f-klutch" && (
        <p className="ca-source-note">
          <strong>Read/listen pilot · Klutch only.</strong> Try paced reading or
          optional browser read-aloud inside this lesson. Confirm each section
          yourself; nothing advances automatically. The other 35 lessons keep
          their current format while this pilot is reviewed.
        </p>
      )}
      {attempt && loadedHTML && (
        <iframe
          ref={iframe}
          key={attempt}
          srcDoc={loadedHTML}
          title={`Claims Academy: ${module.title}`}
          className="ca-module-frame"
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          allow="fullscreen"
        />
      )}
      <div className="ca-player-bottom">
        <button
          className="ca-button ca-quiet"
          type="button"
          disabled={index <= 0}
          onClick={() => navigate("prev")}
        >
          <ArrowLeft size={15} aria-hidden="true" /> Previous module
        </button>
        <button
          className="ca-button ca-quiet"
          type="button"
          disabled={index === trackModules.length - 1 || (!preview && !result)}
          onClick={() => navigate("next")}
        >
          Next module in track <ArrowRight size={15} aria-hidden="true" />
        </button>
      </div>
      <p className="ca-muted ca-small">
        Knowledge checks require 70% to pass (zero-question modules pass on
        finishing). A quiz result is a knowledge check, not proof of learning or
        certification.
      </p>
    </section>
  );
}
