import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { isPresenterModule } from "@shared/academyPresenter";
import {
  presenterCommand,
  readPresenterEvent,
} from "@shared/academyPresenterProtocol";
import { useAcademyPresenter } from "@/hooks/useAcademyPresenter";
import "./claimsAcademy.css";

export function PresenterFrame({
  access,
  initialHash,
}: {
  access: { path: string; nonce: string };
  initialHash: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [module, setModule] = useState<string | null>(null);
  const [presenting, setPresenting] = useState(false);
  const [failed, setFailed] = useState(false);
  const [fullscreenNote, setFullscreenNote] = useState("");
  const live = useRef(true);
  const send = (
    type: "home" | "exit-present" | "open",
    id?: string,
    present = false
  ) => {
    if (!live.current || !ready) return;
    // Opaque iframe cannot have a targetOrigin other than '*'. It is never a
    // trust wildcard: only this exact live WindowProxy receives a nonce command.
    frame.current?.contentWindow?.postMessage(
      presenterCommand(access.nonce, type, id, present),
      "*"
    );
  };
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => {
    live.current = true;
    const fullscreenContainer = container.current;
    const receive = (event: MessageEvent) => {
      if (!live.current) return;
      const message = readPresenterEvent(
        event,
        frame.current?.contentWindow ?? null,
        access.nonce
      );
      if (!message) return;
      if (message.type === "ready") setReady(true);
      setModule(message.module);
      if (message.type === "present") {
        setPresenting(message.on === true);
        if (!message.on && document.fullscreenElement === container.current)
          void document.exitFullscreen().catch(() => {});
      }
      if (message.type === "module" && message.module === null)
        setPresenting(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        sendRef.current("exit-present");
        if (document.fullscreenElement === container.current)
          void document.exitFullscreen().catch(() => {});
      }
    };
    const fullscreen = () => {
      if (!document.fullscreenElement) sendRef.current("exit-present");
    };
    const timeout = setTimeout(() => setFailed(true), 12_000);
    window.addEventListener("message", receive);
    window.addEventListener("keydown", escape);
    document.addEventListener("fullscreenchange", fullscreen);
    return () => {
      live.current = false;
      clearTimeout(timeout);
      window.removeEventListener("message", receive);
      window.removeEventListener("keydown", escape);
      document.removeEventListener("fullscreenchange", fullscreen);
      if (
        fullscreenContainer &&
        document.fullscreenElement === fullscreenContainer
      )
        void document.exitFullscreen().catch(() => {});
    };
  }, [access.nonce]);
  const start = (fullscreen: boolean) => {
    if (!module || !ready) return;
    // Opening the supplied hub resets its slide. Fullscreen must only resize
    // an already-running presentation, not reopen and restart that module.
    if (!presenting) send("open", module, true);
    if (fullscreen) {
      if (!container.current?.requestFullscreen) {
        setFullscreenNote(
          "Fullscreen is unavailable. Present mode still works below."
        );
        return;
      }
      void container.current
        .requestFullscreen()
        .catch(() =>
          setFullscreenNote(
            "Fullscreen was not allowed. Present mode still works below."
          )
        );
    }
  };
  const exit = () => {
    send("exit-present");
    if (document.fullscreenElement)
      void document.exitFullscreen().catch(() => {});
  };
  return (
    <div
      ref={container}
      className="ca-presenter-stage"
      style={{
        background: "var(--background, #fff)",
        color: "var(--foreground, #171c3d)",
        minWidth: 0,
      }}
    >
      <div
        className="ca-player-toolbar"
        style={{ flexWrap: "wrap", gap: 8, padding: 12 }}
      >
        <button
          type="button"
          className="ca-button"
          disabled={!ready}
          onClick={() => send("home")}
        >
          All presenter modules
        </button>
        <button
          type="button"
          className="ca-button ca-primary"
          disabled={!ready || !module}
          onClick={() => start(false)}
        >
          Present
        </button>
        <button
          type="button"
          className="ca-button"
          disabled={!ready || !module}
          onClick={() => start(true)}
        >
          Fullscreen
        </button>
        <button
          type="button"
          className="ca-button"
          disabled={!ready || !presenting}
          onClick={exit}
        >
          Exit present
        </button>
        <span className="ca-small" role="status">
          {ready
            ? presenting
              ? "Present mode · Escape to exit"
              : "Notes / rehearsal · nothing is recorded"
            : failed
              ? "Presenter did not become ready. Return to Academy and reopen."
              : "Opening private presenter…"}
        </span>
      </div>
      {fullscreenNote && (
        <p role="status" style={{ padding: 12 }}>
          {fullscreenNote}
        </p>
      )}
      <iframe
        ref={frame}
        title="Private Claims Academy presenter"
        src={`${access.path}${initialHash}`}
        sandbox="allow-scripts"
        allow="fullscreen"
        allowFullScreen
        referrerPolicy="no-referrer"
        style={{
          display: "block",
          width: "100%",
          height: "max(650px, calc(100dvh - 235px))",
          border: 0,
        }}
      />
    </div>
  );
}
export default function ClaimsAcademyPresenter() {
  const { access, identity, pending, retry } = useAcademyPresenter({
    renewWhileMounted: true,
  });
  const readHash = () => {
    const raw = window.location.hash.slice(1);
    const [id, suffix, extra] = raw.split("!");
    return isPresenterModule(id) && !extra && (!suffix || suffix === "present")
      ? `#${id}${suffix ? "!present" : ""}`
      : "#home";
  };
  const [initialHash, setInitialHash] = useState(readHash);
  useEffect(() => {
    const changed = () => setInitialHash(readHash());
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  return (
    <main className="claims-academy">
      <div className="ca-inner" style={{ maxWidth: 1600 }}>
        <div className="ca-library-heading">
          <div>
            <p className="ca-kicker">Private owner workspace</p>
            <h1>Academy presenter</h1>
          </div>
          <Link href="/training" className="ca-button">
            Back to learner Academy
          </Link>
        </div>
        <p className="ca-source-note">
          Trainer snapshot · 48 supplied modules: the 36 learner IDs, four
          trainer-only modules and eight Claims Bible entries. This separate
          snapshot has not inherited the learner content review. Two Pulse
          screenshots were not supplied. No attempts, scores or completions are
          saved here.
        </p>
        {access ? (
          <PresenterFrame
            key={`${identity}:${access.nonce}`}
            access={access}
            initialHash={initialHash}
          />
        ) : (
          <section className="ca-surface ca-state" role="status">
            <h2>
              {pending
                ? "Checking private access…"
                : "Presenter unavailable in this view"}
            </h2>
            <p>
              Only the configured project owner in native view can open this
              workspace. Handler Preview, other admins and handlers cannot use
              it. Access is rechecked during presentation, for up to two hours
              per session. Recheck after an interruption or expiry to start
              again.
            </p>
            <button
              type="button"
              className="ca-button"
              onClick={() => void retry()}
            >
              Recheck access
            </button>
          </section>
        )}
      </div>
    </main>
  );
}
