import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock3,
  GraduationCap,
  Play,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import ClaimsAcademyLegacy from "./ClaimsAcademyLegacy";
import ClaimsAcademyPlayer from "./ClaimsAcademyPlayer";
import ClaimsAcademyTeam from "./ClaimsAcademyTeam";
import ClaimsAcademyTools from "./ClaimsAcademyTools";
import AcademyWalkthroughSpotlight from "./AcademyWalkthroughSpotlight";
import { academyCollectionHref, availableAcademyTool, readAcademyToolsNavigation, type AcademyCollection } from "@shared/academyToolsNavigation";
import { academyStatus, type AcademyModule } from "./ClaimsAcademyProtocol";
import "./claimsAcademy.css";
import { useAcademyPresenter } from "@/hooks/useAcademyPresenter";
import { isPresenterModule } from "@shared/academyPresenter";
import { Link, useLocation, useSearch } from "wouter";

const trackNotes: Record<string, string> = {
  Orientation: "Get to know Whip, our members and the way we work.",
  "Injury Track":
    "Build confidence handling injury claims, from coverage to settlement.",
  "Property Damage Track":
    "Work through coverage, estimates, repairs and total loss.",
  "First Party Track": "Connect the First Party workflow, packets and boards.",
};
export default function ClaimsAcademy({
  previewHandlerId,
  preview,
  previewName,
  signedIn,
  nativeAdmin,
}: {
  previewHandlerId: number | null;
  preview: boolean;
  previewName?: string;
  signedIn: boolean;
  nativeAdmin: boolean;
}) {
  const presenter = useAcademyPresenter();
  const canPresent = signedIn && nativeAdmin && !preview && !!presenter.access;
  const input = useMemo(() => ({ previewHandlerId }), [previewHandlerId]);
  const summary = trpc.training.academySummary.useQuery(input, {
    enabled: signedIn,
    retry: false,
  });
  const utils = trpc.useUtils();
  const [search, setSearch] = useState("");
  const [track, setTrack] = useState("all");
  const [status, setStatus] = useState("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const [legacyOpen, setLegacyOpen] = useState(false);
  const query = useSearch();
  const [, navigateLocation] = useLocation();
  const navigation = readAcademyToolsNavigation(query);
  const collection = navigation.collection;
  // Browser history can change the collection without clicking either tab.
  useEffect(() => { setSelected(null); }, [collection]);
  const changeCollection = (target: AcademyCollection, videoId?: string | null) => {
    setSelected(null);
    navigateLocation(academyCollectionHref(target, query, videoId));
  };
  // Never display stale native-account progress as the previewed teammate.
  const matchesViewer =
    summary.data?.viewer.isPreview === preview &&
    (!preview || !previewName || summary.data.viewer.name === previewName);
  const data =
    signedIn && !summary.error && !summary.isLoading && !summary.isPending && matchesViewer ? summary.data : undefined;
  const modules: AcademyModule[] = data?.modules ?? [];
  const tracks = Array.from(new Set(modules.map(module => module.track)));
  const needle = search.trim().toLocaleLowerCase();
  const filtered = modules.filter(
    module =>
      (track === "all" || module.track === track) &&
      (!needle ||
        `${module.title} ${module.track}`
          .toLocaleLowerCase()
          .includes(needle)) &&
      (status === "all" ||
        (status === "passed"
          ? module.passed
          : status === "finished"
            ? module.finished && !module.passed
            : status === "progress"
              ? !module.finished && !module.passed && (module.slide ?? 0) > 0
              : !module.finished && !module.passed && !(module.slide ?? 0)))
  );
  const unknown = !!data && preview && !data.viewer.accountLinked;
  const canWrite = !preview && data?.viewer.canWrite === true;
  const selectedModule = collection === "lessons" ? modules.find(module => module.id === selected) : undefined;
  const selectedTool = availableAcademyTool(navigation.videoId, data?.tools?.modules);
  const inScope = modules.filter(
    module => track === "all" || module.track === track
  );
  const continueModule =
    inScope.find(module => !module.passed && (module.slide ?? 0) > 0) ??
    inScope.find(module => !module.passed);
  const open = (id: string) => {
    setSelected(id);
    setRun(value => value + 1);
  };
  const navigate = (target: "next" | "prev" | "index") => {
    if (target === "index") {
      setSelected(null);
      setSearch("");
      setTrack("all");
      setStatus("all");
      return;
    }
    if (!selectedModule) return;
    const sameTrack = modules.filter(
      module => module.track === selectedModule.track
    );
    const index = sameTrack.findIndex(
      module => module.id === selectedModule.id
    );
    const next = sameTrack[index + (target === "next" ? 1 : -1)];
    if (next) open(next.id);
  };
  const saved = () => {
    void utils.training.academySummary.invalidate(input);
    if (nativeAdmin) void utils.training.academyTeam.invalidate();
  };
  return (
    <div className="ca-inner">
      <header className="ca-hero">
        <div className="ca-hero-copy">
          <p className="ca-kicker">
            <Sparkles size={14} aria-hidden="true" /> Your learning space
          </p>
          <h1>Claims Academy</h1>
          <p>
            Build your confidence.
            <br className="ca-hero-break" /> One module at a time.
          </p>
          <span className="ca-hero-description">
            Practical, interactive learning for the work you do every day.
          </span>
        </div>
        <div className="ca-hero-art" aria-hidden="true">
          <span className="ca-orbit ca-orbit-one" />
          <span className="ca-orbit ca-orbit-two" />
          <div className="ca-cap">
            <GraduationCap size={55} strokeWidth={1.35} />
          </div>
          <span className="ca-art-label">
            <BookOpen size={14} /> 36 modules · 4 tracks
          </span>
          <span className="ca-art-star">
            <Sparkles size={21} />
          </span>
        </div>
      </header>
      {canPresent && <div className="ca-library-heading"><p className="ca-muted ca-small">Private presenter · separate trainer snapshot · no saved progress</p><Link href="/training/presenter#home" className="ca-button">Open presenter hub</Link></div>}
      {preview && (
        <div className="ca-banner" role="status">
          <ShieldCheck size={19} aria-hidden="true" />
          <span>
            <strong>View only · {previewName ?? "Handler"}’s training</strong>
            <br />
            Handler Preview is read-only. No attempts or progress can be saved,
            and your own admin progress is never used here.
          </span>
        </div>
      )}
      {collection === "lessons" && !selected && (
        <AcademyWalkthroughSpotlight
          variant="academy"
          onOpen={id => changeCollection("tools", id)}
          onBrowse={() => changeCollection("tools")}
        />
      )}
      {!data && !summary.error && (
        <section className="ca-surface ca-state" role="status">
          {signedIn
            ? "Loading saved academy progress…"
            : "Sign in to view academy modules and your saved progress."}
        </section>
      )}
      {summary.error && (
        <section className="ca-surface ca-state" role="alert">
          <h2>Academy progress unavailable</h2>
          <p>
            No progress has been assumed. Try again to load the module catalog
            and saved results.
          </p>
          <button
            className="ca-button"
            type="button"
            onClick={() => void summary.refetch()}
          >
            Retry academy
          </button>
        </section>
      )}
      {data && (
        <>
          {!selectedModule && <nav className="ca-collections" aria-label="Academy collections">
            <button type="button" className={`ca-button ${collection === "lessons" ? "ca-primary" : ""}`} aria-pressed={collection === "lessons"} onClick={() => changeCollection("lessons")}>Lessons · 36 modules</button>
            <button type="button" className={`ca-button ${collection === "tools" ? "ca-primary" : ""}`} aria-pressed={collection === "tools"} onClick={() => changeCollection("tools")}>Video walkthroughs · Tools</button>
          </nav>}
          {collection === "tools" ? <>
            {navigation.videoRequested && !selectedTool && <p className="ca-source-note" role="status">This video walkthrough is unavailable. Choose approved media from the Tools collection; no playback or watched progress has been assumed.</p>}
            <ClaimsAcademyTools tools={data.tools} preview={preview} canWrite={canWrite} unknown={unknown} onSaved={saved} selectedId={selectedTool?.id ?? null} onSelect={id => changeCollection("tools", id)} onBack={() => changeCollection("tools")} />
          </> : <>
          <section
            className="ca-progress ca-surface"
            aria-label={
              preview
                ? `${data.viewer.name} saved academy progress`
                : "Your saved academy progress"
            }
          >
            <div className="ca-progress-icon">
              <CheckCircle2 size={22} aria-hidden="true" />
            </div>
            <div className="ca-progress-text">
              <span className="ca-kicker">
                {preview
                  ? `${data.viewer.name} · saved progress`
                  : "Your academy progress"}
              </span>
              <h2>
                {unknown ? (
                  "Progress unknown"
                ) : (
                  <>
                    <strong>{data.completed}</strong> / {data.total} passed
                  </>
                )}
              </h2>
              <p>
                {unknown
                  ? "No linked account. No saved progress can be attributed to this member."
                  : `${data.finished} finished · ${data.completed} passed · 70% knowledge-check threshold`}
              </p>
            </div>
            {!unknown && (
              <div className="ca-progress-meter">
                <span>
                  {Math.round((data.completed / (data.total || 1)) * 100)}%
                  passed
                </span>
                <progress
                  aria-label={`${data.completed} of ${data.total} academy modules passed`}
                  max={data.total || 1}
                  value={data.completed}
                />
                <small>Finished is not always passed.</small>
              </div>
            )}
          </section>
          {selectedModule ? (
            <ClaimsAcademyPlayer
              key={`${selectedModule.id}:${run}:${previewHandlerId ?? "self"}`}
              module={selectedModule}
              modules={modules}
              preview={preview}
              canWrite={canWrite}
              onNavigate={navigate}
              onSaved={saved}
            />
          ) : (
            <>
              <div className="ca-library-heading">
                <div>
                  <p className="ca-kicker">Learn at your pace</p>
                  <h2>Your module library</h2>
                  <p className="ca-muted ca-small">
                    Start with Orientation, then explore the track that fits
                    your role. Catalog order follows the supplied manifest.
                  </p>
                </div>
                {continueModule && (
                  <button
                    className="ca-button ca-primary"
                    type="button"
                    onClick={() => open(continueModule.id)}
                  >
                    <Play size={15} aria-hidden="true" />
                    {preview
                      ? "Explore modules"
                      : (continueModule.slide ?? 0) > 0
                        ? "Continue learning"
                        : "Start learning"}
                    <ArrowRight size={15} aria-hidden="true" />
                  </button>
                )}
              </div>
              {continueModule && (
                <p className="ca-continue-note">
                  {track === "all" ? "Across all tracks" : `Within ${track}`} ·{" "}
                  {continueModule.title}
                  {!preview && (continueModule.slide ?? 0) > 0
                    ? " · reopening starts at slide 1"
                    : ""}
                  . Search and status filters do not change this suggestion.
                </p>
              )}
              <div className="ca-filters ca-surface">
                <label className="ca-search">
                  <Search size={17} aria-hidden="true" />
                  <span className="sr-only">Search academy modules</span>
                  <input
                    type="search"
                    value={search}
                    onChange={event => setSearch(event.target.value)}
                    placeholder="Search modules or tracks…"
                  />
                </label>
                <label>
                  <span>Track</span>
                  <select
                    value={track}
                    onChange={event => setTrack(event.target.value)}
                    aria-label="Filter by track"
                  >
                    <option value="all">All tracks ({modules.length})</option>
                    {tracks.map(name => (
                      <option key={name} value={name}>
                        {name} (
                        {modules.filter(module => module.track === name).length}
                        )
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Status</span>
                  <select
                    value={status}
                    onChange={event => setStatus(event.target.value)}
                    aria-label="Filter by status"
                    disabled={unknown}
                  >
                    <option value="all">All statuses</option>
                    <option value="new">Not started</option>
                    <option value="progress">In progress</option>
                    <option value="finished">Finished, not passed</option>
                    <option value="passed">Passed</option>
                  </select>
                </label>
              </div>
              <p className="ca-result-count" role="status">
                {filtered.length} of {modules.length} modules shown
                {track !== "all" ? ` · ${track} only` : " · all tracks"}
              </p>
              {filtered.length === 0 && (
                <div className="ca-surface ca-state">
                  <h3>No modules match these filters</h3>
                  <p>Try another title, track or status.</p>
                  <button
                    className="ca-button"
                    type="button"
                    onClick={() => {
                      setSearch("");
                      setTrack("all");
                      setStatus("all");
                    }}
                  >
                    Clear filters
                  </button>
                </div>
              )}
              {tracks
                .filter(name => filtered.some(module => module.track === name))
                .map((name, trackIndex) => (
                  <section
                    key={name}
                    className={`ca-track ca-track-${tracks.indexOf(name)}`}
                    aria-labelledby={`academy-track-${trackIndex}`}
                  >
                    <header className="ca-track-heading">
                      <span className="ca-track-icon">
                        <BookOpen size={19} aria-hidden="true" />
                      </span>
                      <div>
                        <h3 id={`academy-track-${trackIndex}`}>
                          {name}
                          <span>
                            {
                              modules.filter(module => module.track === name)
                                .length
                            }{" "}
                            modules
                          </span>
                        </h3>
                        <p>
                          {trackNotes[name] ?? "Interactive claims learning."}
                        </p>
                      </div>
                      <span className="ca-track-stat">
                        {unknown
                          ? "Progress unknown"
                          : `${modules.filter(module => module.track === name && module.passed).length} passed`}
                      </span>
                    </header>
                    <div className="ca-module-grid">
                      {filtered
                        .filter(module => module.track === name)
                        .map(module => {
                          const label = unknown
                            ? "Unknown · no linked account"
                            : academyStatus(module);
                          return (
                            <article
                              className={`ca-module ca-surface ${module.passed && !unknown ? "ca-module-passed" : ""}`}
                              key={module.id}
                              aria-labelledby={`academy-module-${module.id}`}
                            >
                              <div className="ca-card-top">
                                <span className="ca-module-number">
                                  {String(module.order).padStart(2, "0")}
                                </span>
                                <span
                                  className={`ca-status ${!unknown && module.passed ? "ca-status-passed" : ""}`}
                                >
                                  {!unknown && module.passed && (
                                    <CheckCircle2
                                      size={12}
                                      aria-hidden="true"
                                    />
                                  )}
                                  {label}
                                </span>
                              </div>
                              <h4 id={`academy-module-${module.id}`}>
                                {module.title}
                              </h4>
                              <div className="ca-card-meta">
                                <span>
                                  <Clock3 size={13} aria-hidden="true" />{" "}
                                  {module.minutes} min
                                </span>
                                <span>{module.slides} slides</span>
                              </div>
                              {!unknown &&
                                module.finished &&
                                module.correct !== null &&
                                module.total !== null && (
                                  <p className="ca-card-score">
                                    Knowledge check: {module.correct}/
                                    {module.total}
                                    {module.passed
                                      ? " · passed"
                                      : " · below 70%"}
                                  </p>
                                )}
                              {!unknown &&
                                !module.finished &&
                                (module.slide ?? 0) > 0 && (
                                  <p className="ca-card-score">
                                    Last run: slide {module.slide}/
                                    {module.slides} · restarts on opening
                                  </p>
                                )}
                              <button
                                className="ca-card-action"
                                type="button"
                                aria-label={`${preview ? "View" : module.passed ? "Review" : module.finished ? "Retry" : "Open"}: ${module.title}`}
                                onClick={() => open(module.id)}
                              >
                                {preview
                                  ? "View module"
                                  : module.passed
                                    ? "Review module"
                                    : module.finished
                                      ? "Retry knowledge check"
                                      : (module.slide ?? 0) > 0
                                        ? "Reopen module"
                                        : "Start module"}
                                <ArrowRight size={16} aria-hidden="true" />
                              </button>
                              {canPresent && isPresenterModule(module.id) && <Link className="ca-card-action" href={`/training/presenter#${module.id}!present`} aria-label={`Present: ${module.title}`}>Present <Play size={16} aria-hidden="true" /></Link>}
                            </article>
                          );
                        })}
                    </div>
                  </section>
                ))}
              <div className="ca-learning-note">
                <ShieldCheck size={19} aria-hidden="true" />
                <p>
                  Slide progress is recorded for visibility; reopening restarts
                  the module. Finish every slide and question to save an
                  attempt. A score of 70% passes the knowledge check; this is
                  not proof of learning or certification.
                </p>
              </div>
            </>
          )}
          </>}
          {nativeAdmin && data.canViewTeam && !selectedModule && (
            <ClaimsAcademyTeam />
          )}
        </>
      )}
      {!selectedModule && (
        <details
          className="ca-legacy ca-surface"
          open={legacyOpen}
          onToggle={event => setLegacyOpen(event.currentTarget.open)}
        >
          <summary>
            <span>
              <BookOpen size={17} aria-hidden="true" />
              <strong>Legacy training</strong>
              <span className="ca-pill">3 self-reported items</span>
            </span>
            <small>
              Original controls & history · separate from the 36 academy modules
            </small>
          </summary>
          {legacyOpen && <ClaimsAcademyLegacy />}
        </details>
      )}
    </div>
  );
}
