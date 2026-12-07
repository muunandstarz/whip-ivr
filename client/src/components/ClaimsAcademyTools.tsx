import { useState } from "react";
import { ArrowRight, Wrench } from "lucide-react";
import { toolStatus } from "@shared/academyToolsCatalog";
import { availableAcademyTool } from "@shared/academyToolsNavigation";
import ClaimsAcademyToolPlayer from "./ClaimsAcademyToolPlayer";
import type { toolsSummary } from "../../../server/academyTools";
import "./academyTools.css";

export default function ClaimsAcademyTools({
  tools, preview, canWrite, unknown, onSaved, selectedId, onSelect, onBack,
}: {
  tools: ReturnType<typeof toolsSummary> | undefined;
  preview: boolean;
  canWrite: boolean;
  unknown: boolean;
  onSaved: () => void;
  /** Omit to retain the collection's independent, local selection behavior. */
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  onBack?: () => void;
}) {
  const [localSelectedId, setLocalSelectedId] = useState<string | null>(null);
  const controlled = selectedId !== undefined;
  const selected = availableAcademyTool(controlled ? selectedId : localSelectedId, tools?.modules);
  const select = (id: string) => {
    if (!availableAcademyTool(id, tools?.modules)) return;
    if (!controlled) setLocalSelectedId(id);
    onSelect?.(id);
  };
  const back = () => {
    if (!controlled) setLocalSelectedId(null);
    onBack?.();
  };
  if (!tools) return <section className="ca-surface ca-state" role="status">Tools catalog is unavailable. Refresh Academy to load approved media and saved progress; no totals have been assumed.</section>;
  if (selected) return <ClaimsAcademyToolPlayer key={`${selected.id}:${selected.version}:${preview}`} module={selected} preview={preview} canWrite={canWrite} onBack={back} onSaved={onSaved} />;
  return <section className="ca-tools" aria-labelledby="academy-tools-heading">
    <header className="ca-library-heading"><div><p className="ca-kicker"><Wrench size={14} aria-hidden="true" /> Tools collection</p><h2 id="academy-tools-heading">Video walkthroughs · Tools</h2><p className="ca-muted ca-small">Video watching is a module. Separate from the original 36 lessons and their knowledge checks.</p></div><span className="ca-pill">{unknown ? "Progress unknown · no linked account" : `${tools.watched} / ${tools.total} available modules watched`} · {tools.planned - tools.total} awaiting media</span></header>
    <div className="ca-tool-grid">{tools.modules.map(module => {
      const playable = !!availableAcademyTool(module.id, tools.modules);
      return <article className="ca-tool-card ca-surface" key={module.id} aria-labelledby={`tool-card-${module.id}`}>
        <div className="ca-card-top"><span className="ca-pill">{String(module.order).padStart(2, "0")} · Tools</span><span className="ca-status">{unknown && module.available ? "Unknown · no linked account" : toolStatus(module)}</span></div>
        <h3 id={`tool-card-${module.id}`}>{module.title}</h3>
        <p className="ca-muted ca-small">{playable && module.media ? `${Math.ceil(module.media.duration / 60)} min · captions · chapters · transcript` : module.unavailableReason}</p>
        <button type="button" className="ca-button" disabled={!playable} aria-label={`${preview ? "Preview" : "Open"}: ${module.title}`} onClick={() => select(module.id)}>{playable ? preview ? "Preview walkthrough" : module.watched ? "Review walkthrough" : "Open walkthrough" : "Media unavailable"}<ArrowRight size={16} aria-hidden="true" /></button>
      </article>;
    })}</div>
    <p className="ca-learning-note">Only approved media is playable. Seeking does not count as watched. Saved playback plus acknowledgment is not attention certification, and no webcam, microphone or presence monitoring is used.</p>
  </section>;
}
