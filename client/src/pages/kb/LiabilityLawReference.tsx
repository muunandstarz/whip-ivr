import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  liabilityStateOptions,
  isSafeLiabilitySourceUrl,
  isLiabilityNegligenceVerified,
  findLiabilityJurisdiction,
  type LiabilityJurisdiction,
} from "@shared/liabilityKnowledge";

export interface LiabilityLawReferenceProps {
  state: string;
  onStateChange: (state: string) => void;
}

type ReferenceMode = "negligence" | "traffic";
type TrafficRule = LiabilityJurisdiction["traffic"][number];
type Source = LiabilityJurisdiction["sources"][number];
type ScenarioFilter = "all" | TrafficRule["scenario"];

// Neutral scope metadata is centralized; all legal content comes from supplied records.
const COVERAGE = liabilityStateOptions;

const SCENARIOS: ReadonlyArray<{
  value: ScenarioFilter;
  label: string;
}> = [
  { value: "all", label: "All scenarios" },
  { value: "following", label: "Following / rear-end" },
  { value: "lane_change", label: "Lane change / merging" },
  { value: "left_turn", label: "Left turn" },
  { value: "traffic_control", label: "Traffic controls" },
  { value: "backing", label: "Backing / reversing" },
  { value: "parking", label: "Parking" },
  { value: "other", label: "Other" },
];

const RECORD_STATUS: Record<LiabilityJurisdiction["status"], string> = {
  verified: "Verified selected-reference snapshot",
  partial: "Partial reference",
  unavailable: "Reference unavailable",
};
const TRAFFIC_STATUS: Record<TrafficRule["status"], string> = {
  verified: "Verified selected provision",
  needs_verification: "Needs verification",
};
const NEGLIGENCE_KIND_LABELS: Record<LiabilityJurisdiction["negligence"]["kind"], string> = {
  contributory: "Contributory negligence",
  pure_comparative: "Pure comparative negligence",
  modified_50_bar: "Modified comparative negligence — 50% or more bar",
  modified_51_bar: "Modified comparative negligence — greater-than-50% bar",
  other: "Other negligence framework — review the sourced details",
};
const SNAPSHOT_NOTE =
  "Checked dates describe a selected-provision source-check snapshot, not live-law certification or comprehensive coverage. Confirm the authority applicable to the loss, filing date and venue.";
const APPLICATION_NOTE =
  "Traffic citations are not a final civil-fault determination. Duties, causation, evidence, applicable dates, venue and exceptions matter. Review case-specific application with leadership or counsel.";
const REFERENCE_NOTE =
  "REFERENCE ONLY — NOT A LIABILITY DETERMINATION. This reference does not recommend a fault percentage, calculate recovery or authorize an automatic denial.";
const controlClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const focusClass =
  "rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function modeFromHash(): ReferenceMode | undefined {
  if (typeof window === "undefined") return undefined;
  if (window.location.hash === "#liability-traffic-laws") return "traffic";
  if (window.location.hash === "#liability-state-rules") return "negligence";
  return undefined;
}

function initialMode(): ReferenceMode {
  if (typeof window === "undefined") return "negligence";
  const requested = new URLSearchParams(window.location.search).get(
    "reference"
  );
  if (requested === "traffic" || requested === "negligence") return requested;
  return modeFromHash() ?? "negligence";
}

function scenarioLabel(scenario: TrafficRule["scenario"]): string {
  return SCENARIOS.find(item => item.value === scenario)?.label ?? scenario;
}

// Shared validation checks URL safety, not publisher identity or legal completeness.
// Preserve official HTTP links exactly; never invent an HTTPS equivalent.
function safeSourceUrl(value: string): string | undefined {
  return isSafeLiabilitySourceUrl(value) ? value : undefined;
}

function negligenceStatus(jurisdiction: LiabilityJurisdiction): string {
  return isLiabilityNegligenceVerified(jurisdiction)
    ? "Verified selected-reference snapshot"
    : "Needs verification";
}

function CheckedDate({ value }: { value: string }) {
  // Preserve the source's exact snapshot date rather than timezone-shifting a
  // date-only string into a different calendar day.
  return value ? <time dateTime={value}>{value}</time> : <>Not supplied</>;
}

function ReferenceList({ items, empty }: { items: string[]; empty: string }) {
  return items.length ? (
    <ul className="list-disc space-y-1.5 pl-5">
      {items.map((item, index) => (
        <li key={index} className="whitespace-pre-wrap">
          {item}
        </li>
      ))}
    </ul>
  ) : (
    <p>{empty}</p>
  );
}

function SourceReferences({
  jurisdiction,
  sourceIds,
}: {
  jurisdiction: LiabilityJurisdiction;
  sourceIds: string[];
}) {
  const ids = Array.from(new Set(sourceIds));
  return (
    <section
      className="liability-source-details space-y-3 border-t border-border pt-4"
      aria-label="Supporting sources"
    >
      <details>
      <summary className="cursor-pointer py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Sources in this record ({ids.length}) · open authority &amp; excerpts</summary>
      {!ids.length && (
        <p className="text-sm">
          No supporting source is supplied for this entry. Verify authority
          before relying on this text.
        </p>
      )}
      <ul className="space-y-3">
        {ids.map(id => {
          const source = jurisdiction.sources.find(item => item.id === id);
          if (!source) {
            return (
              <li
                key={id}
                className="rounded-lg border-2 border-dashed border-border p-3 text-sm"
              >
                Source ID “{id}” is missing from this snapshot. Verify authority
                before relying on this text.
              </li>
            );
          }
          const href = safeSourceUrl(source.url);
          return (
            <li
              key={id}
              className="min-w-0 rounded-lg border border-border p-3 text-sm leading-6"
            >
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  referrerPolicy="no-referrer"
                  className={`${focusClass} font-medium underline underline-offset-4 [overflow-wrap:anywhere]`}
                >
                  {source.title}
                  {href.startsWith("http:") && " — HTTP (not secure)"}
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              ) : (
                <p className="font-medium">
                  {source.title} — source link not opened: a safe HTTP(S) URL
                  without credentials is required.
                </p>
              )}
              <p className="mt-1 whitespace-pre-wrap">
                <strong>Publisher:</strong> {source.publisher || "Not supplied"}
              </p>
              <p className="whitespace-pre-wrap">
                <strong>Source section:</strong>{" "}
                {source.section || "Not supplied"}
              </p>
              <p>
                <strong>Source checked:</strong>{" "}
                <CheckedDate value={source.checkedAt} />
              </p>
              <p className="mt-1 text-xs [overflow-wrap:anywhere]">
                {source.url}
              </p>
              <details className="mt-2">
                <summary
                  className={`${focusClass} cursor-pointer py-2 font-medium`}
                >
                  Evidence excerpt
                </summary>
                <blockquote className="mt-1 whitespace-pre-wrap border-l-2 border-border pl-3">
                  {source.evidenceExcerpt || "No evidence excerpt supplied."}
                </blockquote>
              </details>
            </li>
          );
        })}
      </ul>
      </details>
    </section>
  );
}

function sourceText(source: Source): string {
  return [
    `Source ID: ${source.id}`,
    `Title: ${source.title}`,
    `Publisher: ${source.publisher}`,
    `Section: ${source.section}`,
    `URL: ${source.url}`,
    ...(safeSourceUrl(source.url)
      ? source.url.startsWith("http:")
        ? ["HTTP source link (not secure); original official URL preserved."]
        : []
      : ["URL not opened: invalid or unsafe HTTP(S) link."]),
    `Source checked: ${source.checkedAt || "Not supplied"}`,
    `Evidence excerpt: ${source.evidenceExcerpt || "Not supplied"}`,
  ].join("\n");
}

function supportingText(
  jurisdiction: LiabilityJurisdiction,
  ids: string[]
): string {
  if (!ids.length)
    return "No supporting source supplied. Verify authority before relying on this text.";
  return Array.from(new Set(ids))
    .map(id => {
      const source = jurisdiction.sources.find(item => item.id === id);
      return source
        ? sourceText(source)
        : `Source ID “${id}” is missing from this snapshot. Verify authority before relying on this text.`;
    })
    .join("\n\n");
}

function listText(items: string[], empty: string): string {
  return items.length ? items.map(item => `- ${item}`).join("\n") : empty;
}

function copyPreamble(jurisdiction: LiabilityJurisdiction): string[] {
  return [
    REFERENCE_NOTE,
    `Jurisdiction: ${jurisdiction.name} (${jurisdiction.state})`,
    `Record status: ${RECORD_STATUS[jurisdiction.status]}`,
    `Record checked: ${jurisdiction.checkedAt || "Not supplied"}`,
    SNAPSHOT_NOTE,
  ];
}

function copyCautions(jurisdiction: LiabilityJurisdiction): string[] {
  return [
    "Known gaps:",
    listText(
      jurisdiction.gaps,
      "No gaps listed in the supplied record; this is not a completeness guarantee."
    ),
    "Cautions:",
    listText(
      jurisdiction.cautions,
      "No additional cautions supplied; case-specific review is still required."
    ),
    APPLICATION_NOTE,
    "Copied locally on request. No official claim record is saved and no customer message is sent by this reference tool.",
  ];
}

function negligenceText(jurisdiction: LiabilityJurisdiction): string {
  const rule = jurisdiction.negligence;
  return [
    ...copyPreamble(jurisdiction),
    "NEGLIGENCE RULES",
    `Negligence status: ${negligenceStatus(jurisdiction)}`,
    `Rule type: ${rule.kind}`,
    `Threshold: ${rule.thresholdSummary}`,
    `Damages: ${rule.damagesSummary}`,
    "Important exceptions:",
    listText(
      rule.exceptions,
      "No exceptions supplied; do not assume none apply."
    ),
    `Applicability / dates: ${rule.applicability || "Not supplied. Verify applicable dates and scope."}`,
    "SUPPORTING SOURCES",
    supportingText(jurisdiction, rule.sourceIds),
    ...copyCautions(jurisdiction),
  ].join("\n\n");
}

function trafficText(
  jurisdiction: LiabilityJurisdiction,
  rule: TrafficRule
): string {
  return [
    ...copyPreamble(jurisdiction),
    "TRAFFIC LAW REFERENCE",
    `Title: ${rule.title}`,
    `Entry ID: ${rule.id}`,
    `Entry status: ${TRAFFIC_STATUS[rule.status]}`,
    `Scenario: ${rule.scenario} (${scenarioLabel(rule.scenario)})`,
    `Section: ${rule.section}`,
    `Summary: ${rule.summary}`,
    "Conditions / limitations:",
    listText(
      rule.conditions,
      "No conditions supplied; do not assume unconditional application."
    ),
    "SUPPORTING SOURCES",
    supportingText(jurisdiction, rule.sourceIds),
    ...copyCautions(jurisdiction),
  ].join("\n\n");
}

function CopyReference({ text, label }: { text: string; label: string }) {
  const [status, setStatus] = useState<
    "idle" | "pending" | "copied" | "fallback"
  >("idle");
  const id = useId();
  const fallback = useRef<HTMLTextAreaElement>(null);
  const mounted = useRef(false);
  const revision = useRef(0);
  const busy = useRef(false);
  const currentText = useRef(text);
  currentText.current = text;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      revision.current++;
    };
  }, []);
  useEffect(() => {
    revision.current++;
    busy.current = false;
    setStatus("idle");
  }, [text]);
  useEffect(() => {
    if (status === "fallback") {
      fallback.current?.focus();
      fallback.current?.select();
    }
  }, [status]);

  const copy = async () => {
    if (busy.current) return;
    busy.current = true;
    const request = ++revision.current;
    const snapshot = text;
    const stillCurrent = () =>
      mounted.current &&
      request === revision.current &&
      snapshot === currentText.current;
    setStatus("pending");
    try {
      if (!navigator.clipboard?.writeText)
        throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(snapshot);
      if (stillCurrent()) setStatus("copied");
    } catch {
      if (stillCurrent()) setStatus("fallback");
    } finally {
      if (stillCurrent()) busy.current = false;
    }
  };

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        className="h-auto min-h-11 w-full whitespace-normal bg-background text-foreground sm:w-auto"
        disabled={status === "pending"}
        onClick={() => void copy()}
      >
        {status === "pending" ? "Copying reference…" : label}
      </Button>
      <p
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="text-sm leading-6"
      >
        {status === "copied" &&
          "Reference copied to your clipboard. No claim record was saved and nothing was sent."}
        {status === "pending" &&
          "Waiting for clipboard access. Nothing has been confirmed copied yet."}
        {status === "fallback" &&
          "Clipboard unavailable. Select the reference text below and copy it manually. Nothing has been confirmed copied."}
      </p>
      {status === "fallback" && (
        <div>
          <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
            Reference text for manual copy
          </label>
          <textarea
            ref={fallback}
            id={id}
            readOnly
            value={text}
            rows={10}
            className={`${controlClass} min-h-[220px] resize-y font-sans leading-6`}
            spellCheck={false}
          />
        </div>
      )}
    </div>
  );
}

export default function LiabilityLawReference({
  state,
  onStateChange,
}: LiabilityLawReferenceProps) {
  const [mode, setMode] = useState<ReferenceMode>(initialMode);
  const [query, setQuery] = useState(() => typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("q") || "");
  const [scenario, setScenario] = useState<ScenarioFilter>("all");
  const searchRef = useRef<HTMLInputElement>(null);
  const stateCode = state.trim().toUpperCase();
  const coveredState = COVERAGE.find(item => item.state === stateCode);
  const jurisdiction = coveredState
    ? findLiabilityJurisdiction(stateCode)
    : undefined;
  const available = jurisdiction && jurisdiction.status !== "unavailable";
  const negligenceAvailable =
    available && isLiabilityNegligenceVerified(jurisdiction);

  useEffect(() => {
    const onHashChange = () => {
      const next = modeFromHash();
      if (next) setMode(next);
    };
    const onPopState = () => setMode(initialMode());
    // Same-anchor clicks must reveal the view even after the local view buttons changed it.
    const onReferenceLink = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const href = event.target.closest("a")?.getAttribute("href");
      if (href === "#liability-state-rules") setMode("negligence");
      if (href === "#liability-traffic-laws") setMode("traffic");
    };
    document.addEventListener("click", onReferenceLink);
    window.addEventListener("hashchange", onHashChange);
    window.addEventListener("popstate", onPopState);
    return () => {
      document.removeEventListener("click", onReferenceLink);
      window.removeEventListener("hashchange", onHashChange);
      window.removeEventListener("popstate", onPopState);
    };
  }, []);
  const priorState = useRef(stateCode);
  useEffect(() => {
    if (priorState.current === stateCode) return;
    priorState.current = stateCode;
    setQuery("");
    setScenario("all");
  }, [stateCode]);

  const needle = query.trim().toLowerCase();
  const traffic = available
    ? jurisdiction.traffic.filter(rule => {
        const matchesScenario =
          scenario === "all" || rule.scenario === scenario;
        const searchable = [
          rule.title,
          rule.section,
          rule.summary,
          scenarioLabel(rule.scenario),
          ...rule.conditions,
        ]
          .join("\n")
          .toLowerCase();
        return matchesScenario && (!needle || searchable.includes(needle));
      })
    : [];

  const emptyMessage = !stateCode
    ? "Select a state to view its reference. No jurisdiction or legal rule is assumed."
    : !coveredState
      ? `“${stateCode}” is outside this 10-state reference coverage. No legal rule is inferred for an unsupported state.`
      : `No usable reference is available for ${coveredState.name} (${stateCode}) in this snapshot. Verify authority with leadership or counsel; no rule is inferred.`;

  return (
    <section
      aria-labelledby="liability-law-reference-title"
      className="liability-law-browser min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 text-card-foreground [overflow-wrap:anywhere] sm:p-5"
    >
      <header className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="mb-1 text-xs font-medium uppercase tracking-wide">
              10-state reference
            </p>
            <h2
              id="liability-law-reference-title"
              className="text-lg font-semibold"
            >
              State law reference
            </h2>
          </div>
          <span className="rounded-md border border-border bg-accent px-2.5 py-1 text-xs font-medium text-accent-foreground">
            Reference, not a determination
          </span>
        </div>
        <p className="text-sm leading-6">
          Select the loss state, then browse its negligence rules or search traffic laws by topic. No scene, claim form or AI run is required.
        </p>
        <div className="max-w-md">
          <label
            htmlFor="liability-reference-state"
            className="mb-1.5 block text-sm font-medium"
          >
            Reference state
          </label>
          <select
            id="liability-reference-state"
            value={stateCode}
            className={controlClass}
            aria-describedby="liability-reference-state-help"
            onChange={event => onStateChange(event.target.value)}
          >
            <option value="">Select a state…</option>
            {stateCode && !coveredState && (
              <option value={stateCode}>
                {stateCode} — outside reference coverage
              </option>
            )}
            {COVERAGE.map(item => (
              <option key={item.state} value={item.state}>
                {item.name} ({item.state})
              </option>
            ))}
          </select>
          <p
            id="liability-reference-state-help"
            className="mt-1.5 text-sm leading-6"
          >
            Shares the selected state with the loss-facts form. Reference
            browsing and copying do not run analysis, save a claim record or
            send a customer message.
          </p>
        </div>
      </header>

      {negligenceAvailable && mode === "traffic" && <aside className="liability-primary-rule rounded-lg border border-border p-3" aria-label={`${jurisdiction.name} negligence framework summary`}>
        <p className="text-xs font-medium">{jurisdiction.name} · selected negligence framework</p>
        <p className="liability-negligence-kind mt-1 text-lg font-semibold">{NEGLIGENCE_KIND_LABELS[jurisdiction.negligence.kind] || jurisdiction.negligence.kind}</p>
        <p className="mt-1 text-sm leading-6">{jurisdiction.negligence.thresholdSummary}</p>
        <Button type="button" variant="link" className="mt-1 h-auto whitespace-normal px-0 text-sm" onClick={() => setMode("negligence")}>View full negligence rule, dates &amp; exceptions</Button>
      </aside>}

      <div
        role="group"
        aria-label="Law reference view"
        className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-muted p-1.5 text-foreground min-[390px]:grid-cols-2 sm:max-w-lg"
      >
        <Button
          type="button"
          variant={mode === "negligence" ? "default" : "ghost"}
          className="h-auto min-h-11 whitespace-normal"
          aria-pressed={mode === "negligence"}
          aria-controls="liability-state-rules"
          onClick={() => setMode("negligence")}
        >
          Negligence rules
        </Button>
        <Button
          type="button"
          variant={mode === "traffic" ? "default" : "ghost"}
          className="h-auto min-h-11 whitespace-normal"
          aria-pressed={mode === "traffic"}
          aria-controls="liability-traffic-laws"
          onClick={() => setMode("traffic")}
        >
          Traffic laws
        </Button>
      </div>



      {!available && (
        <p
          role="status"
          className="rounded-lg border border-border bg-muted p-4 text-sm leading-6 text-foreground"
        >
          {emptyMessage}
        </p>
      )}

      <section
        id="liability-state-rules"
        hidden={mode !== "negligence"}
        aria-labelledby="liability-negligence-title"
        tabIndex={-1}
        className="scroll-mt-24 space-y-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <h3 id="liability-negligence-title" className="font-semibold">
          Negligence rules
        </h3>
        {available && !negligenceAvailable && (
          <p role="status" className="text-sm leading-6">
            Negligence reference not verified in this snapshot. No threshold or
            recovery rule is inferred; review the record gaps and seek verified
            authority.
          </p>
        )}
        {negligenceAvailable && (
          <article
            className="liability-primary-rule space-y-4 rounded-lg border border-border p-4 text-sm leading-6"
            aria-label={`${jurisdiction.name} negligence reference`}
          >
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="rounded-md border border-border bg-accent px-2 py-1 text-accent-foreground">{jurisdiction.name} · Negligence status: {negligenceStatus(jurisdiction)}</span>
              <span className="rounded-md border border-border px-2 py-1">{RECORD_STATUS[jurisdiction.status]} · checked <CheckedDate value={jurisdiction.checkedAt} /></span>
            </div>
            <p className="liability-negligence-kind whitespace-pre-wrap text-xl font-semibold leading-7">
              {NEGLIGENCE_KIND_LABELS[jurisdiction.negligence.kind] || jurisdiction.negligence.kind || "Rule type not supplied"}
            </p>
            <dl className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg bg-muted p-3 text-foreground">
                <dt className="font-semibold">Threshold</dt>
                <dd className="mt-1 whitespace-pre-wrap">
                  {jurisdiction.negligence.thresholdSummary ||
                    "Not supplied. Verify the applicable threshold."}
                </dd>
              </div>
              <div className="rounded-lg bg-muted p-3 text-foreground">
                <dt className="font-semibold">Damages / recovery effect</dt>
                <dd className="mt-1 whitespace-pre-wrap">
                  {jurisdiction.negligence.damagesSummary ||
                    "Not supplied. No recovery result is inferred."}
                </dd>
              </div>
            </dl>
            <section
              className="rounded-lg border-l-4 border-primary bg-muted p-4 text-foreground"
              aria-label="Applicability and dates"
            >
              <h4 className="font-semibold">
                Applicability / dates — check before applying
              </h4>
              <p className="mt-1 whitespace-pre-wrap">
                {jurisdiction.negligence.applicability ||
                  "Not supplied. Verify applicable dates and scope before applying this reference."}
              </p>
            </section>
            <section aria-label="Important negligence exceptions">
              <h4 className="mb-1 font-semibold">Important exceptions</h4>
              <ReferenceList
                items={jurisdiction.negligence.exceptions}
                empty="No exceptions supplied in this record. Do not assume none apply."
              />
            </section>
            <p className="text-xs font-medium">Selected-reference snapshot; reference only, not a determination. Review the dates and exceptions above before applying.</p>
            <SourceReferences
              jurisdiction={jurisdiction}
              sourceIds={jurisdiction.negligence.sourceIds}
            />
            <CopyReference
              key={`${stateCode}-negligence`}
              text={negligenceText(jurisdiction)}
              label="Copy negligence reference"
            />
          </article>
        )}
      </section>

      <section
        id="liability-traffic-laws"
        hidden={mode !== "traffic"}
        aria-labelledby="liability-traffic-title"
        tabIndex={-1}
        className="scroll-mt-24 space-y-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <h3 id="liability-traffic-title" className="font-semibold">
          Traffic laws
        </h3>
        {available && (
          <>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]">
              <div className="min-w-0">
                <label
                  htmlFor="liability-reference-search"
                  className="mb-1.5 block text-sm font-medium"
                >
                  Search traffic references
                </label>
                <input
                  ref={searchRef}
                  id="liability-reference-search"
                  type="search"
                  value={query}
                  className={controlClass}
                  placeholder="Topic, statute section or summary"
                  aria-controls="liability-traffic-results"
                  aria-describedby="liability-traffic-count"
                  onChange={event => setQuery(event.target.value)}
                />
              </div>
              <div className="min-w-0">
                <label
                  htmlFor="liability-reference-scenario"
                  className="mb-1.5 block text-sm font-medium"
                >
                  Scenario
                </label>
                <select
                  id="liability-reference-scenario"
                  className={controlClass}
                  value={scenario}
                  aria-controls="liability-traffic-results"
                  onChange={event =>
                    setScenario(event.target.value as ScenarioFilter)
                  }
                >
                  {SCENARIOS.map(item => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p
                id="liability-traffic-count"
                role="status"
                aria-live="polite"
                aria-atomic="true"
                className="text-sm leading-6"
              >
                Showing {traffic.length} of {jurisdiction.traffic.length}{" "}
                traffic references for {jurisdiction.name}.
              </p>
              <Button
                type="button"
                variant="outline"
                className="h-auto min-h-11 whitespace-normal bg-background text-foreground"
                disabled={!query && scenario === "all"}
                onClick={() => {
                  setQuery("");
                  setScenario("all");
                  searchRef.current?.focus();
                }}
              >
                Reset filters
              </Button>
            </div>
            <div id="liability-traffic-results" className="space-y-4">
              {!traffic.length && (
                <p className="rounded-lg border border-dashed border-border p-4 text-sm leading-6">
                  {jurisdiction.traffic.length
                    ? "No traffic references match these filters. Reset filters or try a different topic or statute section."
                    : "No traffic references are supplied for this state in this snapshot. This does not mean no traffic law applies."}
                </p>
              )}
              {traffic.map(rule => (
                <article
                  key={`${stateCode}-${rule.id}`}
                  className="min-w-0 space-y-4 rounded-lg border border-border p-4 text-sm leading-6"
                  aria-label={rule.title}
                >
                  <header className="space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h4 className="min-w-0 font-semibold">{rule.title}</h4>
                      <span
                        className={`rounded-md border border-border px-2 py-1 text-xs font-medium ${rule.status === "needs_verification" ? "border-2 border-dashed" : "bg-muted text-foreground"}`}
                      >
                        {TRAFFIC_STATUS[rule.status]}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap">
                      <strong>Section:</strong> {rule.section || "Not supplied"}
                    </p>
                    <p>{scenarioLabel(rule.scenario)}</p>
                  </header>
                  <p className="whitespace-pre-wrap">
                    {rule.summary ||
                      "No summary supplied. Verify the source text."}
                  </p>
                  <section aria-label="Conditions and limitations">
                    <h5 className="mb-1 font-semibold">
                      Conditions / limitations
                    </h5>
                    <ReferenceList
                      items={rule.conditions}
                      empty="No conditions supplied in this record. Do not assume unconditional application."
                    />
                  </section>
                  <SourceReferences
                    jurisdiction={jurisdiction}
                    sourceIds={rule.sourceIds}
                  />
                  <CopyReference
                    text={trafficText(jurisdiction, rule)}
                    label={`Copy reference: ${rule.title}`}
                  />
                </article>
              ))}
            </div>
          </>
        )}
      </section>

      {jurisdiction && (
        <details className="liability-record-cautions space-y-3 rounded-lg border border-border p-3">
          <summary className="cursor-pointer font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Record dates, known gaps &amp; cautions</summary>
          <div className="mt-3 space-y-3">
          <p className="text-sm">Coverage does not mean every issue is verified or complete.</p>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <strong>
              {jurisdiction.name} ({jurisdiction.state})
            </strong>
            <span
              className={`rounded-md border border-border px-2 py-1 font-medium ${jurisdiction.status === "verified" ? "bg-muted text-foreground" : "border-2 border-dashed bg-background text-foreground"}`}
            >
              Record status: {RECORD_STATUS[jurisdiction.status]}
            </span>
            <span>
              Record checked: <CheckedDate value={jurisdiction.checkedAt} />
            </span>
          </div>
          <p className="text-sm leading-6">{SNAPSHOT_NOTE}</p>
          {jurisdiction.status === "partial" && (
            <p className="text-sm font-medium leading-6">
              This record has partial coverage. A verified negligence rule or
              traffic entry does not verify the whole record or resolve missing
              authority. Each entry's status is separate from these record-level
              gaps.
            </p>
          )}
          {jurisdiction.gaps.length > 0 && (
            <section
              className="text-sm leading-6"
              aria-label="Known reference gaps"
            >
              <h3 className="mb-1 font-semibold">
                Known gaps — review before relying
              </h3>
              <ReferenceList items={jurisdiction.gaps} empty="" />
            </section>
          )}
          {jurisdiction.cautions.length > 0 && (
            <section
              className="text-sm leading-6"
              aria-label="Reference cautions"
            >
              <h3 className="mb-1 font-semibold">Cautions</h3>
              <ReferenceList items={jurisdiction.cautions} empty="" />
            </section>
          )}
          </div>
        </details>
      )}

      <p role="note" className="border-t border-border pt-4 text-sm leading-6">
        <strong>Case-specific review:</strong> {APPLICATION_NOTE} This reference
        makes no fault or recovery determination.
      </p>
    </section>
  );
}
