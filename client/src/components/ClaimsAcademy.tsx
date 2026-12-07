import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, BookOpen, CheckCircle2, ChevronDown, Circle, CircleAlert, Clock3, Compass, FileCheck2, GraduationCap, HeartPulse, Play, Search, ShieldCheck, Video, Car } from "lucide-react";
import { trpc } from "@/lib/trpc";
import ClaimsAcademyLegacy from "./ClaimsAcademyLegacy";
import ClaimsAcademyPlayer from "./ClaimsAcademyPlayer";
import ClaimsAcademyTeam from "./ClaimsAcademyTeam";
import ClaimsAcademyTools from "./ClaimsAcademyTools";
import ClaimsAcademyToolPlayer from "./ClaimsAcademyToolPlayer";
import AcademyWalkthroughSpotlight from "./AcademyWalkthroughSpotlight";
import { academyCollectionHref, academyVideoHref, availableAcademyTool, readAcademyToolsNavigation, readAcademyVideoView, type AcademyCollection, type AcademyVideoView } from "@shared/academyToolsNavigation";
import { academyStatus, type AcademyModule } from "./ClaimsAcademyProtocol";
import "./claimsAcademy.css";
import "./academyCleanLayout.css";
import { useAcademyPresenter } from "@/hooks/useAcademyPresenter";
import { isPresenterModule } from "@shared/academyPresenter";
import { Link, useLocation, useSearch } from "wouter";

// Optional decoration only. Set to null to retain the complete image-free layout.
const ACADEMY_HERO_IMAGE: string | null = "/manus-storage/public/academy-learning-hero-20261207_26a298fd.webp";

const trackNotes: Record<string, string> = {
  Orientation: "Get to know Whip, our members and the way we work.",
  "Injury Track": "Coverage, injury claims and settlement.",
  "Property Damage Track": "Coverage, estimates, repairs and total loss.",
  "First Party Track": "First Party workflows, packets and boards.",
};
const trackIcons: Record<string, typeof Compass> = {
  Orientation: Compass,
  "Injury Track": HeartPulse,
  "Property Damage Track": Car,
  "First Party Track": FileCheck2,
};
export default function ClaimsAcademy({ previewHandlerId, preview, previewName, signedIn, nativeAdmin }: {
  previewHandlerId: number | null; preview: boolean; previewName?: string; signedIn: boolean; nativeAdmin: boolean;
}) {
  const presenter = useAcademyPresenter();
  const canPresent = signedIn && nativeAdmin && !preview && !!presenter.access;
  const input = useMemo(() => ({ previewHandlerId }), [previewHandlerId]);
  const summary = trpc.training.academySummary.useQuery(input, { enabled: signedIn, retry: false });
  const utils = trpc.useUtils();
  const [search, setSearch] = useState("");
  const [track, setTrack] = useState("all");
  const [status, setStatus] = useState("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const [legacyOpen, setLegacyOpen] = useState(false);
  const [trackOpen, setTrackOpen] = useState<Record<string, boolean>>({});
  const [videoBackground, setVideoBackground] = useState<AcademyCollection>("lessons");
  const videoOpener = useRef<{ element: HTMLElement | null; label: string | null } | null>(null);
  const restoreFocusFrame = useRef<number | null>(null);
  useEffect(() => () => { if (restoreFocusFrame.current !== null) cancelAnimationFrame(restoreFocusFrame.current); }, []);
  const query = useSearch();
  const [, navigateLocation] = useLocation();
  const navigation = readAcademyToolsNavigation(query);
  const collection = navigation.collection;
  const videoView = readAcademyVideoView(query);
  useEffect(() => { setSelected(null); }, [collection]);
  const changeCollection = (target: AcademyCollection, videoId?: string | null) => {
    setSelected(null);
    navigateLocation(academyCollectionHref(target, query, videoId));
  };
  const matchesViewer = summary.data?.viewer.isPreview === preview && (!preview || !previewName || summary.data.viewer.name === previewName);
  const data = signedIn && !summary.error && !summary.isLoading && !summary.isPending && matchesViewer ? summary.data : undefined;
  const modules: AcademyModule[] = data?.modules ?? [];
  const tracks = Array.from(new Set(modules.map(module => module.track)));
  const needle = search.trim().toLocaleLowerCase();
  const filtered = modules.filter(module =>
    (track === "all" || module.track === track) &&
    (!needle || `${module.title} ${module.track}`.toLocaleLowerCase().includes(needle)) &&
    (status === "all" || (status === "passed" ? module.passed : status === "finished" ? module.finished && !module.passed : status === "progress" ? !module.finished && !module.passed && (module.slide ?? 0) > 0 : !module.finished && !module.passed && !(module.slide ?? 0)))
  );
  const unknown = !!data && preview && !data.viewer.accountLinked;
  const canWrite = !preview && data?.viewer.canWrite === true;
  const selectedTool = availableAcademyTool(navigation.videoId, data?.tools?.modules);
  const floating = !!selectedTool && videoView !== "page";
  const displayCollection = floating ? videoBackground : collection;
  const selectedModule = displayCollection === "lessons" ? modules.find(module => module.id === selected) : undefined;
  const inScope = modules.filter(module => track === "all" || module.track === track);
  const continueModule = inScope.find(module => !module.passed && (module.slide ?? 0) > 0) ?? inScope.find(module => !module.passed);
  const open = (id: string) => { setSelected(id); setRun(value => value + 1); };
  const openVideo = (id: string, view: AcademyVideoView = "page") => {
    if (!availableAcademyTool(id, data?.tools?.modules)) return;
    const element = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    videoOpener.current = { element, label: element?.getAttribute("aria-label") ?? null };
    setVideoBackground(displayCollection);
    navigateLocation(academyVideoHref(id, view, query));
  };
  const closeVideo = () => {
    const opener = videoOpener.current;
    changeCollection(floating ? videoBackground : "tools");
    // Full-page mode can recreate discovery. Restore its exact accessible action,
    // not a detached old element or a retired button inside the video workspace.
    if (restoreFocusFrame.current !== null) cancelAnimationFrame(restoreFocusFrame.current);
    restoreFocusFrame.current = requestAnimationFrame(() => {
      restoreFocusFrame.current = null;
      const target = opener?.element?.isConnected ? opener.element : opener?.label
        ? Array.from(document.querySelectorAll<HTMLElement>(".ca-page-content [aria-label]")).find(element => element.getAttribute("aria-label") === opener.label)
        : null;
      if (target?.isConnected && !target.closest("[inert], [hidden]")) target.focus({ preventScroll: true });
    });
  };
  const browse = (target: AcademyCollection) => {
    setSelected(null);
    if (floating) setVideoBackground(target); else changeCollection(target);
  };
  const navigate = (target: "next" | "prev" | "index") => {
    if (target === "index") { setSelected(null); setSearch(""); setTrack("all"); setStatus("all"); return; }
    if (!selectedModule) return;
    const sameTrack = modules.filter(module => module.track === selectedModule.track);
    const index = sameTrack.findIndex(module => module.id === selectedModule.id);
    const next = sameTrack[index + (target === "next" ? 1 : -1)];
    if (next) open(next.id);
  };
  const saved = () => { void utils.training.academySummary.invalidate(input); if (nativeAdmin) void utils.training.academyTeam.invalidate(); };
  const filterChanged = () => setTrackOpen({});
  const expandTracks = (expanded: boolean) => setTrackOpen(Object.fromEntries(tracks.map(name => [name, expanded])));
  const showingLibrary = displayCollection === "lessons" && !selectedModule;
  const passedPercent = data ? Math.round((data.completed / (data.total || 1)) * 100) : null;
  return <div className="ca-inner ca-clean ca-dashboard">
    <div className={`ca-page-content ${floating && videoView === "side" ? "ca-content-with-side" : ""}`} inert={!!selectedTool && videoView === "overlay"}>
      <header className="ca-hero ca-hero-compact">
        <div className="ca-heading-mark" aria-hidden="true"><GraduationCap size={29} strokeWidth={1.6} /></div>
        <div className="ca-hero-copy"><h1>Claims <span className="ca-title-accent">Academy</span></h1><p><span className="ca-catalog-meta">36 modules across 4 tracks</span><span>Practical learning for your everyday work.</span></p></div>
        {canPresent && <Link href="/training/presenter#home" className="ca-button ca-presenter-link">Presenter hub <ArrowRight size={14} aria-hidden="true" /></Link>}
      </header>
      {preview && <div className="ca-banner" role="status"><ShieldCheck size={19} aria-hidden="true" /><span><strong>View only · {previewName ?? "Handler"}’s training</strong><br />Handler Preview is read-only. No attempts or progress can be saved, and your own admin progress is never used here.</span></div>}
      {!data && !summary.error && <section className="ca-surface ca-state" role="status">{signedIn ? "Loading saved academy progress…" : "Sign in to view academy modules and your saved progress."}</section>}
      {summary.error && <section className="ca-surface ca-state" role="alert"><h2>Academy progress unavailable</h2><p>No progress has been assumed. Try again to load the module catalog and saved results.</p><button className="ca-button" type="button" onClick={() => void summary.refetch()}>Retry academy</button></section>}
      {data && <>
        {displayCollection === "lessons" && <section className="ca-progress ca-surface ca-continue-hero" style={ACADEMY_HERO_IMAGE ? { "--academy-hero-image": `url("${ACADEMY_HERO_IMAGE}")` } as CSSProperties : undefined} aria-label={preview ? `${data.viewer.name} saved academy progress` : "Your saved academy progress"}>
          <div className="ca-progress-text">
            <span className="ca-kicker">{preview ? `${data.viewer.name} · saved progress` : "Continue learning"}</span>
            <h2>{unknown ? "Explore the module library" : continueModule ? continueModule.title : track === "all" ? "All modules passed" : "All modules in this track passed"}</h2>
            <p className="ca-continue-scope">{track === "all" ? "Across all tracks" : `Within ${track}`}{continueModule ? ` · ${continueModule.minutes} min` : ""}</p>
            <div className="ca-saved-progress"><strong>{unknown ? "Progress unknown" : `${data.completed} / ${data.total} passed`}</strong>{!unknown && <span>{passedPercent}% passed</span>}</div>
            {!unknown && <progress aria-label={`${data.completed} of ${data.total} academy modules passed`} max={data.total || 1} value={data.completed} />}
            <p className="ca-progress-detail">{unknown ? "No linked account. No saved progress can be attributed to this member." : `${data.finished} finished · ${data.completed} passed · 70% knowledge-check threshold`}</p>
            {continueModule && !selectedModule && <div className="ca-progress-continue"><button className="ca-button ca-primary" type="button" onClick={() => open(continueModule.id)}><Play size={15} aria-hidden="true" />{preview ? "Explore modules" : (continueModule.slide ?? 0) > 0 ? "Resume lesson" : "Start lesson"}<ArrowRight size={15} aria-hidden="true" /></button>{!unknown && (continueModule.slide ?? 0) > 0 && <small>Reopening starts the lesson from the beginning.</small>}</div>}
          </div>
          {/* Optional hosted decoration: ACADEMY_HERO_IMAGE sets --academy-hero-image.
              No image is requested when absent; this is never lesson or video evidence. */}
          <div className="ca-continue-art" aria-hidden="true" />
        </section>}
      </>}
      {data && <>
        {!selectedModule && <nav className="ca-collections" aria-label="Academy collections"><button type="button" className={`ca-button ${displayCollection === "lessons" ? "ca-primary" : ""}`} aria-pressed={displayCollection === "lessons"} onClick={() => browse("lessons")}><BookOpen size={16} aria-hidden="true" />Lessons · 36 modules</button><button type="button" className={`ca-button ${displayCollection === "tools" ? "ca-primary" : ""}`} aria-pressed={displayCollection === "tools"} onClick={() => browse("tools")}><Video size={16} aria-hidden="true" />Video walkthroughs · Tools</button></nav>}
        {navigation.videoRequested && !selectedTool && <p className="ca-source-note" role="status">This video walkthrough is unavailable. Choose approved media from the Tools collection; no playback or watched progress has been assumed.</p>}
      </>}
      <div className={showingLibrary ? "ca-learning-layout" : "ca-collection-content"}>
        {data && <section className="ca-module-library" aria-label={displayCollection === "tools" ? "Tools collection" : selectedModule ? "Selected lesson" : "Module library"}>
        {displayCollection === "tools" ? (!selectedTool || floating) && <ClaimsAcademyTools tools={data.tools} preview={preview} canWrite={canWrite} unknown={unknown} onSaved={saved} selectedId={null} onSelect={id => openVideo(id)} onBack={() => changeCollection("tools")} /> : selectedModule ? <ClaimsAcademyPlayer key={`${selectedModule.id}:${run}:${previewHandlerId ?? "self"}`} module={selectedModule} modules={modules} preview={preview} canWrite={canWrite} onNavigate={navigate} onSaved={saved} /> : <>
          <div className="ca-library-heading"><div><h2>Module library</h2><p className="ca-muted ca-small">Start with Orientation, then choose the track that fits your role.</p></div><div className="ca-track-controls"><button type="button" className="ca-button" onClick={() => expandTracks(true)}>Expand all</button><button type="button" className="ca-button" onClick={() => expandTracks(false)}>Collapse all</button></div></div>
          <div className="ca-filters ca-surface"><label className="ca-search"><Search size={17} aria-hidden="true" /><span className="sr-only">Search academy modules</span><input type="search" value={search} onChange={event => { setSearch(event.target.value); filterChanged(); }} placeholder="Search modules or tracks…" /></label>
            <label><span>Track</span><select value={track} onChange={event => { setTrack(event.target.value); filterChanged(); }} aria-label="Filter by track"><option value="all">All tracks ({modules.length})</option>{tracks.map(name => <option key={name} value={name}>{name} ({modules.filter(module => module.track === name).length})</option>)}</select></label>
            <label><span>Status</span><select value={status} onChange={event => { setStatus(event.target.value); filterChanged(); }} aria-label="Filter by status" disabled={unknown}><option value="all">All statuses</option><option value="new">Not started</option><option value="progress">In progress</option><option value="finished">Finished, not passed</option><option value="passed">Passed</option></select></label>
          </div>
          <p className="ca-result-count" role="status">{filtered.length} of {modules.length} modules shown{track !== "all" ? ` · ${track} only` : " · all tracks"}</p>
          {filtered.length === 0 && <div className="ca-surface ca-state"><h3>No modules match these filters</h3><p>Try another title, track or status.</p><button className="ca-button" type="button" onClick={() => { setSearch(""); setTrack("all"); setStatus("all"); filterChanged(); }}>Clear filters</button></div>}
          {tracks.filter(name => filtered.some(module => module.track === name)).map((name, trackIndex) => <details key={name} className={`ca-track ca-track-${tracks.indexOf(name)} ca-surface`} open={trackOpen[name] ?? (name === "Orientation" || track === name || !!needle || status !== "all")} onToggle={event => { const expanded = event.currentTarget.open; setTrackOpen(current => current[name] === expanded ? current : { ...current, [name]: expanded }); }}>
            <summary className="ca-track-heading"><span className="ca-track-identity" aria-hidden="true">{(() => { const Icon = trackIcons[name] ?? BookOpen; return <Icon size={22} strokeWidth={1.7} />; })()}</span><div><h3 id={`academy-track-${trackIndex}`}>{name}<span>{modules.filter(module => module.track === name).length} modules</span></h3><p>{trackNotes[name] ?? "Interactive claims learning."}</p></div><span className="ca-track-stat">{unknown ? "Progress unknown" : `${modules.filter(module => module.track === name && module.passed).length} passed`}</span><ChevronDown className="ca-track-chevron" size={18} aria-hidden="true" /></summary>
            <div className="ca-module-list">{filtered.filter(module => module.track === name).map(module => <article className={`ca-module ca-module-row ${module.passed && !unknown ? "ca-module-passed" : ""}`} key={module.id} aria-labelledby={`academy-module-${module.id}`}>
              <span className="ca-row-state" aria-hidden="true" title={unknown ? "Unknown · no linked account" : academyStatus(module)}>{module.passed && !unknown ? <CheckCircle2 size={20} /> : module.finished && !unknown ? <CircleAlert size={19} /> : (module.slide ?? 0) > 0 && !unknown ? <Play size={19} /> : <Circle size={19} />}</span>
              <div className="ca-row-copy"><h4 id={`academy-module-${module.id}`} title={module.title}>{module.title}</h4>{!unknown && module.finished && module.correct !== null && module.total !== null && <p className="ca-row-detail sr-only">Knowledge check: {module.correct}/{module.total}{module.passed ? " · passed" : " · below 70%"}</p>}{!unknown && !module.finished && (module.slide ?? 0) > 0 && <p className="ca-row-detail sr-only">Last run: slide {module.slide}/{module.slides} · restarts on opening</p>}</div>
              <span className={`ca-status sr-only ${!unknown && module.passed ? "ca-status-passed" : ""}`}>{unknown ? "Unknown · no linked account" : academyStatus(module)}</span>
              <span className="ca-row-time"><Clock3 size={12} aria-hidden="true" />{module.minutes} min</span>
              <button className="ca-row-action" type="button" aria-label={`${preview ? "View" : module.passed ? "Review" : module.finished ? "Retry" : "Open"}: ${module.title}`} onClick={() => open(module.id)}><Play size={15} aria-hidden="true" /><span className="sr-only">{preview ? "View module" : module.passed ? "Review module" : module.finished ? "Retry knowledge check" : (module.slide ?? 0) > 0 ? "Reopen module" : "Start module"}</span></button>
              {canPresent && isPresenterModule(module.id) && <Link className="ca-row-present" href={`/training/presenter#${module.id}!present`} aria-label={`Present: ${module.title}`}>Present</Link>}
            </article>)}</div>
          </details>)}
          <details className="ca-learning-disclosure"><summary><ShieldCheck size={15} aria-hidden="true" /> How progress is saved</summary><p className="ca-learning-note">Slide progress is recorded for visibility; reopening restarts the module. Finish every slide and question to save an attempt. A score of 70% passes the knowledge check; this is not proof of learning or certification.</p></details>
        </>}
        </section>}
        {showingLibrary && <aside className="ca-walkthrough-rail" aria-label="Video walkthroughs"><AcademyWalkthroughSpotlight variant="academy" onOpen={openVideo} onBrowse={() => browse("tools")} /></aside>}
      </div>
      {data && <>
        {nativeAdmin && data.canViewTeam && !selectedModule && <details className="ca-admin-disclosure ca-surface"><summary><BookOpen size={16} aria-hidden="true" /> Team learning progress</summary><ClaimsAcademyTeam /></details>}
      </>}
      {!selectedModule && <details className="ca-legacy ca-surface" open={legacyOpen} onToggle={event => setLegacyOpen(event.currentTarget.open)}><summary><span><BookOpen size={17} aria-hidden="true" /><strong>Legacy training</strong><span className="ca-pill">3 self-reported items</span></span><small>Original controls & history · separate from the 36 academy modules</small></summary>{legacyOpen && <ClaimsAcademyLegacy />}</details>}
    </div>
    {selectedTool && <ClaimsAcademyToolPlayer key={`${selectedTool.id}:${selectedTool.version}:${preview}`} module={selectedTool} preview={preview} canWrite={canWrite} onSaved={saved} onBack={closeVideo} presentation={{ view: videoView, onViewChange: view => navigateLocation(academyVideoHref(selectedTool.id, view, query)), backLabel: floating && videoBackground === "lessons" ? "Back to Training" : "Back to Tools" }} />}
  </div>;
}
