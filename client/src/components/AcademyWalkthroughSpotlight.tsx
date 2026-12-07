import { useId, useState } from "react";
import { ArrowRight, ArrowUpRight, ChevronDown, Columns2, PictureInPicture2, Play, Video } from "lucide-react";
import { Link } from "wouter";
import { ACADEMY_TOOLS, toolMediaReady } from "@shared/academyToolsCatalog";
import type { AcademyVideoView } from "@shared/academyToolsNavigation";
import "./academyWalkthroughSpotlight.css";

/** Discovery only: no media elements, progress queries, attempts, or acknowledgments. */
export default function AcademyWalkthroughSpotlight({ variant = "academy", onOpen, onBrowse }: {
  variant?: "academy";
  onOpen?: (id: string, view?: AcademyVideoView) => void;
  onBrowse?: () => void;
}) {
  const headingId = useId();
  const listId = useId();
  const [expanded, setExpanded] = useState(true);
  const available = ACADEMY_TOOLS.filter(toolMediaReady).sort((a, b) => a.order - b.order);
  if (!available.length) return null;
  return <section className={`aw-spotlight aw-spotlight-${variant}`} aria-labelledby={headingId}>
    <header className="aw-heading">
      <span className="aw-heading-icon" aria-hidden="true"><Video size={21} /></span>
      <div className="aw-heading-copy">
        <h2 id={headingId}><button type="button" className="aw-collapse" aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded(value => !value)}>
          Video walkthroughs <ChevronDown size={17} aria-hidden="true" />
        </button></h2>
        <p>{available.length} videos available · learn the actual clicks</p>
      </div>
    </header>
    <div id={listId} hidden={!expanded}>
      <ol className="aw-video-list" aria-label="Available video walkthroughs">
        {available.map(module => <li key={module.id} className={module.id === "tools-driveplus" ? "aw-featured" : undefined} data-walkthrough-id={module.id}>
          {onOpen ? <button type="button" className="aw-video-link" aria-label={`Watch: ${module.title}`} onClick={() => onOpen(module.id, "overlay")}>
            {module.id === "tools-driveplus" && <span className="aw-featured-preview" aria-hidden="true"><Video size={32} strokeWidth={1.3} /><span>DrivePlus<span>Video walkthrough</span></span><span className="aw-featured-play"><Play size={19} /></span></span>}
            <span className="aw-play" aria-hidden="true"><Play size={14} /></span><span className="aw-video-copy"><span className="aw-video-title">{module.title}</span><span className="aw-duration">{Math.ceil(module.media.duration / 60)} min · video</span></span>
          </button> : <Link href={`/training?collection=tools&video=${encodeURIComponent(module.id)}`} className="aw-video-link" aria-label={`Watch: ${module.title}`}>
            {module.id === "tools-driveplus" && <span className="aw-featured-preview" aria-hidden="true"><Video size={32} strokeWidth={1.3} /><span>DrivePlus<span>Video walkthrough</span></span><span className="aw-featured-play"><Play size={19} /></span></span>}
            <span className="aw-play" aria-hidden="true"><Play size={14} /></span><span className="aw-video-copy"><span className="aw-video-title">{module.title}</span><span className="aw-duration">{Math.ceil(module.media.duration / 60)} min · video</span></span>
          </Link>}
          {onOpen && <div className="aw-view-options">
            <button type="button" aria-label={`Side panel: ${module.title}`} title="Watch in side panel" onClick={() => onOpen(module.id, "side")}><Columns2 size={15} aria-hidden="true" /></button>
            <button type="button" aria-label={`Corner player: ${module.title}`} title="Watch in corner" onClick={() => onOpen(module.id, "corner")}><PictureInPicture2 size={15} aria-hidden="true" /></button>
            <button type="button" aria-label={`Open training page: ${module.title}`} title="Open full training page" onClick={() => onOpen(module.id, "page")}><ArrowUpRight size={15} aria-hidden="true" /></button>
          </div>}
        </li>)}
      </ol>
      <p className="aw-footnote">Play opens an overlay. Use the icons for a side panel, corner player or full training page. Captions, chapters and transcripts included.</p>
    </div>
    <div className="aw-heading-action">
      {onBrowse ? <button type="button" className="aw-browse" onClick={onBrowse}>View all {available.length} videos <ArrowRight size={15} aria-hidden="true" /></button>
        : <Link href="/training?collection=tools" className="aw-browse">View all {available.length} videos <ArrowRight size={15} aria-hidden="true" /></Link>}
    </div>
  </section>;
}
