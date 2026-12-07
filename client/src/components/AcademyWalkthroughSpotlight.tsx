import { useId } from "react";
import { ArrowRight, Play, Video } from "lucide-react";
import { Link } from "wouter";
import { ACADEMY_TOOLS, toolMediaReady } from "@shared/academyToolsCatalog";
import "./academyWalkthroughSpotlight.css";

/** Discovery only: no media elements, progress queries, attempts, or acknowledgments. */
export default function AcademyWalkthroughSpotlight({
  variant = "academy",
  onOpen,
  onBrowse,
}: {
  variant?: "academy";
  onOpen?: (id: string) => void;
  onBrowse?: () => void;
}) {
  const headingId = useId();
  const available = ACADEMY_TOOLS.filter(toolMediaReady).sort((a, b) => a.order - b.order);
  if (!available.length) return null;
  return (
    <section className={`aw-spotlight aw-spotlight-${variant}`} aria-labelledby={headingId}>
      <header className="aw-heading">
        <span className="aw-heading-icon" aria-hidden="true"><Video size={24} /></span>
        <div className="aw-heading-copy">
          <p className="aw-eyebrow">Claims Academy · practical training</p>
          <h2 id={headingId}>Video walkthroughs</h2>
          <p>See the actual clicks in the tools you use every day.</p>
        </div>
        <div className="aw-heading-action">
          <span className="aw-available">{available.length} videos available</span>
          {onBrowse ? (
            <button type="button" className="aw-browse" onClick={onBrowse}>Explore all walkthroughs <ArrowRight size={15} aria-hidden="true" /></button>
          ) : (
            <Link href="/training?collection=tools" className="aw-browse">Explore all walkthroughs <ArrowRight size={15} aria-hidden="true" /></Link>
          )}
        </div>
      </header>
      <ol className="aw-video-list" aria-label="Available video walkthroughs">
        {available.map(module => {
          const content = <><span className="aw-play" aria-hidden="true"><Play size={14} /></span><span className="aw-video-copy"><span className="aw-video-title">{module.title}</span><span className="aw-duration">{Math.ceil(module.media.duration / 60)} min · video</span></span><ArrowRight className="aw-video-arrow" size={15} aria-hidden="true" /></>;
          return <li key={module.id} data-walkthrough-id={module.id}>
            {onOpen ? (
              <button type="button" className="aw-video-link" aria-label={`Watch: ${module.title}`} onClick={() => onOpen(module.id)}>{content}</button>
            ) : (
              <Link href={`/training?collection=tools&video=${encodeURIComponent(module.id)}`} className="aw-video-link" aria-label={`Watch: ${module.title}`}>{content}</Link>
            )}
          </li>;
        })}
      </ol>
      <p className="aw-footnote">Captions, chapters and transcripts included. Videos open in Academy; playback starts when you press Play.</p>
    </section>
  );
}
