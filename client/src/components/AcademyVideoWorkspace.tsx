import { useEffect, useRef, type ReactNode } from "react";
import { Columns2, Maximize2, PictureInPicture2, X } from "lucide-react";
import type { AcademyVideoView } from "@shared/academyToolsNavigation";
import "./academyVideoWorkspace.css";

const modes = [
  ["overlay", "Overlay", Maximize2],
  ["side", "Side panel", Columns2],
  ["corner", "Corner player", PictureInPicture2],
  ["page", "Full training page", Maximize2],
] as const;

/** Only presentation changes. The child video/attempt stays in one React position. */
export default function AcademyVideoWorkspace({ view, onViewChange, onClose, children }: {
  view: AcademyVideoView;
  onViewChange: (view: AcademyVideoView) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onClose });
  callbacks.current = { onClose };
  useEffect(() => {
    if (view !== "overlay") return;
    const previous = document.activeElement as HTMLElement | null;
    const root = surface.current;
    if (!root) return;
    root.focus({ preventScroll: true });
    const focusable = () => Array.from(root.querySelectorAll<HTMLElement>(
      'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), video, [tabindex="0"]'
    )).filter(element => element.getClientRects().length > 0 && !element.closest("[hidden]"));
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); callbacks.current.onClose(); }
      if (event.key !== "Tab") return;
      const items = focusable();
      const first = items[0], last = items.at(-1);
      if (!first || !last) { event.preventDefault(); root.focus(); return; }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === root)) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    };
    const focusin = (event: FocusEvent) => {
      if (!root.contains(event.target as Node)) (focusable()[0] ?? root).focus({ preventScroll: true });
    };
    document.addEventListener("keydown", keydown);
    document.addEventListener("focusin", focusin);
    return () => {
      document.removeEventListener("keydown", keydown);
      document.removeEventListener("focusin", focusin);
      if (previous?.isConnected && !previous.closest("[inert]")) previous.focus({ preventScroll: true });
    };
  }, [view]);
  return <div className="ca-video-workspace" data-video-view={view}>
    {view === "overlay" && <div className="ca-video-backdrop" aria-hidden="true" onClick={onClose} />}
    <div className="ca-video-surface" ref={surface} tabIndex={-1}
      role={view === "overlay" ? "dialog" : view === "page" ? undefined : "region"}
      aria-modal={view === "overlay" ? true : undefined} aria-labelledby="academy-tool-title">
      <div className="ca-video-modebar">
        <span className="ca-kicker">Watch your way</span>
        <div className="ca-video-modes" aria-label="Video viewing mode">
          {modes.map(([mode, label, Icon]) => <button key={mode} type="button" className="ca-button"
            aria-label={label} title={label} aria-pressed={view === mode} onClick={() => onViewChange(mode)}>
            <Icon size={15} aria-hidden="true" /><span>{label}</span>
          </button>)}
          <button type="button" className="ca-button ca-video-close" aria-label="Close video" title="Close video" onClick={onClose}><X size={17} aria-hidden="true" /></button>
        </div>
      </div>
      {children}
    </div>
  </div>;
}
