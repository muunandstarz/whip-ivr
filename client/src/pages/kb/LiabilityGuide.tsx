import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Loader2,
  RotateCcw,
  CheckCircle2,
  XCircle,
  HelpCircle,
  TrendingDown,
  Copy,
  Check,
  Scale,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import WhipLayout from "@/components/WhipLayout";
import ResourcePageFrame from "@/components/ResourcePageFrame";
import LiabilityGuideMatrix from "./LiabilityGuideMatrix";
import LiabilityLawReference from "./LiabilityLawReference";
import { liabilityStateOptions } from "@shared/liabilityKnowledge";
import "./liabilityPresentation.css";
import {
  LIABILITY_MATRIX,
  emptyMatrixInput,
  type MatrixInput,
} from "./LiabilityGuide.matrix";
import {
  emptyLiabilityFacts,
  hydrateLiabilityScene,
  liabilityReadiness,
  liabilityAnalysisInput,
  liabilityFactsKey,
  readLiabilityResponse,
  buildLiabilityPlainText,
  liabilityDraftText,
  readLiabilityProvenance,
  type FaultResult,
  type LiabilityFacts,
  type LiabilityProvenance,
} from "./LiabilityGuide.helpers";

// State names are neutral navigation metadata, not legal conclusions.
const STATES = liabilityStateOptions.map(({ value, name, state }) => ({
  value,
  label: `${name} (${state})`,
}));

const ACCIDENT_TYPES = [
  { value: "auto", label: "Auto-detect from narrative" },
  { value: "rear-end", label: "Rear-End" },
  { value: "merge", label: "Merging / Lane Change" },
  { value: "backing", label: "Backing / Reversing" },
  { value: "left-turn", label: "Left Turn / Intersection" },
  { value: "t-bone", label: "T-Bone / Broadside" },
  { value: "sideswipe", label: "Sideswipe" },
  { value: "parking", label: "Parking Lot / Dooring" },
  { value: "single", label: "Single Vehicle" },
];

const DAMAGE_LOCATIONS = [
  { value: "front", label: "Front" },
  { value: "rear", label: "Rear" },
  { value: "front-left", label: "Front Left" },
  { value: "front-right", label: "Front Right" },
  { value: "driver-side", label: "Driver Side" },
  { value: "passenger-side", label: "Passenger Side" },
  { value: "rear-left", label: "Rear Left" },
  { value: "rear-right", label: "Rear Right" },
  { value: "multiple", label: "Multiple Areas" },
];

const POLICE_REPORT_OPTIONS = [
  { value: "none", label: "No police report" },
  { value: "pending", label: "Report pending" },
  { value: "yes-no-citation", label: "Yes — No citation" },
  { value: "yes-citation-other", label: "Yes — Citation to OTHER driver" },
  { value: "yes-citation-ours", label: "Yes — Citation to OUR driver" },
];

function Accordion({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: string;
  children: ReactNode;
}) {
  return (
    <details className="mb-2 rounded-lg border border-border bg-card text-card-foreground">
      <summary className="cursor-pointer rounded-lg px-4 py-3 text-sm font-medium leading-6 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {icon && (
          <span aria-hidden="true" className="mr-2">
            {icon}
          </span>
        )}
        {title}
      </summary>
      <div className="space-y-2 border-t border-border px-4 py-3 text-sm leading-6">
        {children}
      </div>
    </details>
  );
}

function RecoveryBadge({ likelihood }: { likelihood: string }) {
  const config = {
    Yes: { label: "Recovery Likely", icon: CheckCircle2 },
    No: { label: "No Recovery", icon: XCircle },
    Partial: { label: "Partial Recovery", icon: TrendingDown },
    Uncertain: { label: "Uncertain", icon: HelpCircle },
  }[likelihood] ?? { label: likelihood, icon: HelpCircle };
  const Icon = config.icon;
  return (
    <Badge
      variant="outline"
      className="max-w-full gap-1.5 whitespace-normal bg-muted text-foreground"
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      {config.label}
    </Badge>
  );
}

function StructuredResult({ data }: { data: FaultResult }) {
  return (
    <div className="space-y-4 break-words text-sm leading-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div>
          <p className="text-xs text-muted-foreground">
            Accident type (analysis)
          </p>
          <p className="font-semibold">{data.accidentType}</p>
        </div>
        <RecoveryBadge likelihood={data.recoveryLikelihood} />
      </div>
      <div className="rounded-lg bg-muted p-4 text-foreground">
        <p className="mb-2 flex flex-wrap justify-between gap-2">
          <span>Estimated our-driver fault</span>
          <strong>{data.estimatedFaultPct}%</strong>
        </p>
        <div
          role="meter"
          aria-label="Estimated our-driver fault"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={data.estimatedFaultPct}
          className="h-2.5 overflow-hidden rounded-full border border-border bg-background"
        >
          <div
            className="h-full bg-primary"
            style={{ width: `${data.estimatedFaultPct}%` }}
          />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          AI estimate, not an established finding.
        </p>
      </div>
      <section className="rounded-lg border border-border p-4">
        <h4 className="mb-2 font-semibold">Red flags / inconsistencies</h4>
        {data.redFlags.length ? (
          <ul className="list-disc space-y-1 pl-5">
            {data.redFlags.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        ) : (
          <p>
            No red flags were returned by this analysis. That does not confirm
            all facts are verified.
          </p>
        )}
      </section>
      <section>
        <h4 className="mb-1.5 font-semibold">Fault analysis</h4>
        <p className="whitespace-pre-wrap">{data.faultAnalysis}</p>
      </section>
      <section className="rounded-lg bg-muted p-4 text-foreground">
        <h4 className="mb-1.5 font-semibold">State law impact</h4>
        <p className="whitespace-pre-wrap">{data.stateLawImpact}</p>
      </section>
      <section>
        <h4 className="mb-2 font-semibold">Key evidence needed</h4>
        {data.evidenceNeeded.length ? (
          <ul className="list-disc space-y-1.5 pl-5">
            {data.evidenceNeeded.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        ) : (
          <p>
            No evidence requests were returned. Review the recorded-input gaps
            before documenting a decision.
          </p>
        )}
      </section>
      <section className="rounded-lg border border-border bg-accent p-4 text-accent-foreground">
        <h4 className="mb-1.5 font-semibold">Recommended action</h4>
        <p className="whitespace-pre-wrap">{data.recommendedAction}</p>
      </section>
    </div>
  );
}

const selectClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
function FactSelect({
  id,
  label,
  value,
  options,
  optional = false,
  onChange,
  required = false,
}: {
  id: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  optional?: boolean;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
        {required ? " (required)" : " (optional)"}
      </label>
      <select
        id={id}
        className={selectClass}
        value={value}
        onChange={event => onChange(event.target.value)}
        aria-required={required}
      >
        {(optional || required) && (
          <option value="">
            {required ? "Select state…" : "Unknown / not recorded"}
          </option>
        )}
        {value && !options.some(option => option.value === value) && (
          <option value={value}>{value} — imported; review selection</option>
        )}
        {options.map(option => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export default function LiabilityGuide() {
  const { user } = useAuth();
  const { isImpersonating } = useImpersonation();
  const previewHeader = (
    window as typeof window & { __whipActiveImpersonation?: string }
  ).__whipActiveImpersonation;
  const personalWorkspace = Boolean(user) && !isImpersonating && !previewHeader;
  return (
    <WhipLayout>
      <LiabilityGuideBody
        key={`${user?.id ?? "signed-out"}-${personalWorkspace}`}
        personalWorkspace={personalWorkspace}
        ownerId={user?.id ?? null}
      />
    </WhipLayout>
  );
}

function LiabilityGuideBody({
  personalWorkspace,
  ownerId,
}: {
  personalWorkspace: boolean;
  ownerId: number | null;
}) {
  const [facts, setFacts] = useState<LiabilityFacts>(() => {
    const requested = new URLSearchParams(window.location.search).get("state")?.toUpperCase();
    return { ...emptyLiabilityFacts(), state: STATES.some(item => item.value === requested) ? requested! : "" };
  });
  const currentFacts = useRef(facts);
  const [result, setResult] = useState<FaultResult | null>(null);
  const [rawResult, setRawResult] = useState<string | null>(null);
  const [resultKey, setResultKey] = useState<string | null>(null);
  const [provenance, setProvenance] = useState<LiabilityProvenance | null>(
    null
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [source, setSource] = useState("");
  const [selectedScene, setSelectedScene] = useState("");
  const [sceneImportOpen, setSceneImportOpen] = useState(false);
  const [decision, setDecision] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const [copyBusy, setCopyBusy] = useState(false);
  const copyRevision = useRef(0);
  const [matrix, setMatrix] = useState<MatrixInput>(emptyMatrixInput);
  const initialHydration = useRef(false);
  const generation = useRef(0);
  const pending = useRef(false);
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const workspace = trpc.claimsWorkspace.dashboard.useQuery(undefined, {
    enabled: personalWorkspace && sceneImportOpen,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const analyze = trpc.kb.analyzeFault.useMutation();
  const scenes = personalWorkspace
    ? (workspace.data?.scenes ?? []).filter(scene => scene.userId === ownerId)
    : [];
  const readiness = liabilityReadiness(facts);
  const stale =
    Boolean(result || rawResult) && resultKey !== liabilityFactsKey(facts);
  const draftAvailable =
    Boolean(decision.trim()) && !stale && !loading && !error;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const stopWaiting = () => {
    generation.current++;
    pending.current = false;
    setLoading(false);
    if (timer.current) clearTimeout(timer.current);
  };
  const importScene = (scene: unknown) => {
    stopWaiting();
    const restored = hydrateLiabilityScene(scene);
    copyRevision.current++;
    currentFacts.current = restored.facts;
    setFacts(restored.facts);
    setMatrix(emptyMatrixInput());
    setSource(restored.source || "Saved Claims Workspace scene");
    setProvenance(null);
    setError(null);
    setReviewed(false);
    setCopyStatus("");
    setDecision("");
    setResultKey(null);
    const saved = restored.analysis
      ? readLiabilityResponse(restored.analysis)
      : null;
    setResult(saved?.structured ?? null);
    setRawResult(saved?.raw ?? null);
    setNotice(
      "Recorded facts loaded from the saved scene. Verify the selected version. Any saved analysis is historical and needs a fresh analysis before drafting."
    );
  };
  // Reference browsing and fresh manual facts never depend on a saved scene.
  // Importing a scene is an explicit, local action; background reads do not apply it.

  const edit = <K extends keyof LiabilityFacts>(
    key: K,
    value: LiabilityFacts[K]
  ) => {
    initialHydration.current = true;
    const next = { ...currentFacts.current, [key]: value };
    copyRevision.current++;
    setMatrix(emptyMatrixInput());
    currentFacts.current = next;
    setFacts(next);
    setReviewed(false);
    setError(null);
    setCopyStatus("");
  };
  const confirmReplace = () =>
    (!decision &&
      !Object.entries(currentFacts.current).some(([key, value]) =>
        key === "accidentType" ? value !== "auto" : Boolean(value)
      )) ||
    window.confirm(
      "Replace the facts and local draft on this page? Saved workspace scenes and official claim records will not change."
    );
  const clear = () => {
    if (!confirmReplace()) return;
    initialHydration.current = true;
    stopWaiting();
    copyRevision.current++;
    const empty = emptyLiabilityFacts();
    currentFacts.current = empty;
    setFacts(empty);
    setMatrix(emptyMatrixInput());
    setResult(null);
    setRawResult(null);
    setResultKey(null);
    setProvenance(null);
    setError(null);
    setDecision("");
    setReviewed(false);
    setSource("");
    setCopyStatus("");
    setNotice(
      "Local facts and draft cleared. Saved workspace scenes are unchanged."
    );
    document.getElementById("liability-narrative")?.focus();
  };
  const submit = async () => {
    if (pending.current) return;
    const snapshot = { ...currentFacts.current };
    const ready = liabilityReadiness(snapshot);
    if (!ready.ready) {
      setError(ready.required.join(" "));
      document
        .getElementById(
          snapshot.narrative.trim().length < 10
            ? "liability-narrative"
            : "liability-state"
        )
        ?.focus();
      return;
    }
    const originalDecision = result
      ? buildLiabilityPlainText(result)
      : (rawResult ?? "");
    if (
      decision &&
      decision !== originalDecision &&
      !window.confirm(
        "A new analysis will replace your edited local decision if it succeeds. Copy your draft first if you want to keep it. Continue?"
      )
    )
      return;
    const request = ++generation.current;
    const key = liabilityFactsKey(snapshot);
    copyRevision.current++;
    pending.current = true;
    setLoading(true);
    setError(null);
    setNotice("");
    setReviewed(false);
    setCopyStatus("");
    timer.current = setTimeout(() => {
      if (!mounted.current || request !== generation.current) return;
      stopWaiting();
      setError(
        "Analysis has not responded within 60 seconds. Your facts are unchanged. Retry when ready; the previous server request may still be running."
      );
    }, 60_000);
    try {
      const response = await analyze.mutateAsync(
        liabilityAnalysisInput(snapshot)
      );
      if (!mounted.current || request !== generation.current) return;
      if (timer.current) clearTimeout(timer.current);
      pending.current = false;
      setLoading(false);
      if (key !== liabilityFactsKey(currentFacts.current)) {
        setNotice(
          "Facts changed while analysis was running. The late response was not applied. Analyze the current facts again."
        );
        return;
      }
      const parsed = readLiabilityResponse(response);
      setProvenance(readLiabilityProvenance(response.provenance));
      setResult(parsed.structured);
      setRawResult(parsed.raw);
      setResultKey(key);
      setError(parsed.error);
      setDecision(
        parsed.structured
          ? buildLiabilityPlainText(parsed.structured)
          : parsed.error
            ? ""
            : (parsed.raw ?? "")
      );
      setNotice(
        parsed.error
          ? ""
          : "Analysis returned. Review the evidence, uncertainty and editable decision before copying a draft. Nothing has been saved to an official claim record."
      );
    } catch (cause) {
      if (!mounted.current || request !== generation.current) return;
      if (timer.current) clearTimeout(timer.current);
      pending.current = false;
      setLoading(false);
      setError(
        cause instanceof Error
          ? cause.message
          : "Analysis failed. Your facts are unchanged. Retry analysis."
      );
    }
  };
  const copyDraft = async () => {
    if (!draftAvailable || copyBusy) return;
    const revision = copyRevision.current;
    setCopyBusy(true);
    setCopyStatus("");
    try {
      if (!navigator.clipboard?.writeText)
        throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(
        liabilityDraftText(decision, facts, reviewed, provenance)
      );
      if (mounted.current && revision === copyRevision.current)
        setCopyStatus("Draft copied. No official record was saved.");
    } catch {
      if (mounted.current && revision === copyRevision.current) {
        setCopyStatus(
          "Clipboard unavailable. Select the editable decision and copy it manually; include the recorded facts when documenting."
        );
        draftRef.current?.focus();
        draftRef.current?.select();
      }
    } finally {
      if (mounted.current) setCopyBusy(false);
    }
  };

  return (
    <ResourcePageFrame
      title="Liability Reference Guide"
      description="Look up state rules, review an accident scenario, or enter recorded facts for Claude analysis. No saved scene is required."
      icon={Scale}
      className="liability-resource-page"
    >
      <div className="liability-content space-y-5 break-words [overflow-wrap:anywhere]">
        <nav
          aria-label="Liability reference sections"
          className="flex flex-wrap gap-2 rounded-xl border border-border bg-card p-3 text-sm text-card-foreground"
        >
          {[
            ["#liability-intake-title", "Decision workspace"],
            ["#liability-state-rules", "Negligence rules"],
            ["#liability-traffic-laws", "Traffic laws"],
            ["#liability-before", "Before any determination"],
            ["#liability-scenarios", "Scenarios & evidence"],
            ["/kb/denied-escalation", "Denied / escalation"],
          ].map(([href, label]) => (
            <a
              key={href}
              href={href}
              className="min-h-11 rounded-md px-3 py-2.5 underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {label}
            </a>
          ))}
        </nav>
        <LiabilityLawReference
          state={facts.state}
          onStateChange={value => edit("state", value)}
        />
        <section
          className="overflow-hidden rounded-xl border border-border bg-card text-card-foreground"
          aria-labelledby="liability-intake-title"
        >
          <header className="border-b border-border bg-muted px-4 py-4 text-foreground sm:px-5">
            <h2 id="liability-intake-title" className="font-semibold">
              AI Fault Determination
            </h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              Keep the driver's recorded account separate from intake notes and
              handler interpretation. Only the narrative and state are required
              to request analysis; missing evidence still limits confidence.
            </p>
          </header>
          <form
            className="space-y-5 p-4 sm:p-5"
            onSubmit={event => {
              event.preventDefault();
              void submit();
            }}
            aria-busy={loading}
          >
            <div>
              <label
                htmlFor="liability-fol"
                className="mb-1.5 block text-sm font-medium"
              >
                First of Loss (FOL) Narrative (optional)
              </label>
              <p
                id="liability-fol-help"
                className="mb-2 text-sm text-muted-foreground"
              >
                Recorded initial intake / first notice facts, not assumptions
                about what happened.
              </p>
              <Textarea
                id="liability-fol"
                aria-describedby="liability-fol-help"
                value={facts.folNarrative}
                onChange={event => edit("folNarrative", event.target.value)}
                placeholder="Paste the First of Loss narrative here..."
                className="min-h-[100px] text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="liability-narrative"
                className="mb-1.5 block text-sm font-medium"
              >
                Driver Narrative (required)
              </label>
              <p
                id="liability-narrative-help"
                className="mb-2 text-sm text-muted-foreground"
              >
                In the driver's own words. At least 10 characters; do not turn
                an inference into a recorded statement.
              </p>
              <Textarea
                id="liability-narrative"
                aria-required="true"
                aria-describedby="liability-narrative-help liability-readiness"
                value={facts.narrative}
                onChange={event => edit("narrative", event.target.value)}
                placeholder="Describe the accident in the driver's own words..."
                className="min-h-[130px] text-sm"
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FactSelect
                id="liability-state"
                label="State of Loss"
                required
                value={facts.state}
                options={STATES}
                onChange={value => edit("state", value)}
              />
              <FactSelect
                id="liability-type"
                label="Accident Type"
                value={facts.accidentType}
                options={ACCIDENT_TYPES}
                onChange={value => edit("accidentType", value)}
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FactSelect
                id="liability-damage"
                label="Damage on Whip Vehicle"
                optional
                value={facts.damageLocation}
                options={DAMAGE_LOCATIONS}
                onChange={value => edit("damageLocation", value)}
              />
              <FactSelect
                id="liability-police"
                label="Police Report"
                optional
                value={facts.policeReport}
                options={POLICE_REPORT_OPTIONS}
                onChange={value => edit("policeReport", value)}
              />
            </div>
            <div>
              <label
                htmlFor="liability-context"
                className="mb-1.5 block text-sm font-medium"
              >
                Additional Context (optional)
              </label>
              <p
                id="liability-context-help"
                className="mb-2 text-sm text-muted-foreground"
              >
                Label unverified information and handler interpretation
                explicitly. Record any flags or coverage concerns without
                assuming they are proven.
              </p>
              <Textarea
                id="liability-context"
                aria-describedby="liability-context-help"
                value={facts.additionalContext}
                onChange={event =>
                  edit("additionalContext", event.target.value)
                }
                placeholder="Any additional flags, coverage issues, or context..."
                className="min-h-[90px] text-sm"
              />
            </div>
            <LiabilityGuideMatrix
              key={liabilityFactsKey(facts)}
              facts={facts}
              value={matrix}
              onChange={setMatrix}
              onScenarioChange={value => edit("accidentType", value)}
            />
            <div
              id="liability-readiness"
              className="rounded-lg border border-border bg-muted p-4 text-foreground"
              role="status"
            >
              <p className="font-medium text-sm">
                {readiness.ready
                  ? "Required facts ready for analysis — evidence review still needed"
                  : "Needed facts before analysis"}
              </p>
              {readiness.required.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                  {readiness.required.map(item => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
              {readiness.gaps.length > 0 && (
                <>
                  <p className="mt-3 text-sm font-medium">
                    Recorded-input gaps (not automatic blockers)
                  </p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
                    {readiness.gaps.map(item => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            {error && (
              <div
                role="alert"
                className="rounded-lg border-2 border-border bg-background p-4 text-sm text-foreground"
              >
                <p className="font-semibold">Analysis needs attention</p>
                <p className="mt-1 whitespace-pre-wrap">{error}</p>
                <p className="mt-2">
                  Your facts remain editable. Check them before retrying.
                </p>
              </div>
            )}
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button
                type="submit"
                disabled={loading || !readiness.ready}
                className="min-h-11 sm:flex-1"
              >
                {loading ? (
                  <>
                    <Loader2
                      className="mr-2 h-4 w-4 motion-safe:animate-spin"
                      aria-hidden="true"
                    />
                    Analyzing…
                  </>
                ) : error ? (
                  "Retry analysis"
                ) : (
                  "Get Fault Determination"
                )}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 bg-background text-foreground"
                onClick={clear}
              >
                <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />
                Clear local facts
              </Button>
            </div>
            {loading && (
              <div role="status" className="space-y-2 text-sm">
                <p>
                  Waiting for analysis. You can edit facts; a response for
                  superseded facts will not replace your draft.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    stopWaiting();
                    setNotice(
                      "Stopped waiting locally. The server request may still finish, but its response will not be applied."
                    );
                  }}
                >
                  Stop waiting
                </Button>
              </div>
            )}
          </form>
        </section>
        <div className="liability-optional-import">
          <Button type="button" variant="outline" aria-expanded={sceneImportOpen}
            aria-controls="liability-scene-import" onClick={() => setSceneImportOpen(open => !open)}>
            {sceneImportOpen ? "Hide saved scene import" : "Import a saved scene (optional)"}
          </Button>
          <p className="mt-2 text-sm text-muted-foreground">Not required. Browse laws, enter facts and review the matrix directly on this page.</p>
        </div>
        <section
          id="liability-scene-import"
          hidden={!sceneImportOpen}
          className="rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-5"
          aria-labelledby="liability-workspace-title"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="liability-workspace-title" className="font-semibold">
              Saved Claims Workspace context
            </h2>
            <a
              href="/claims-workspace"
              className="rounded-md py-2 text-sm font-medium underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Return to Claims Workspace
            </a>
          </div>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Nothing is loaded into your facts automatically. Choose a saved version and click Load selected scene if you want to import it. Imports only change this page; scene geometry is not a driver statement or verified evidence.
          </p>
          {!personalWorkspace ? (
            <p role="status" className="mt-3 text-sm">
              Personal scene import is unavailable while signed out or in
              Handler View. No personal workspace data is loaded.
            </p>
          ) : workspace.isLoading ? (
            <p role="status" className="mt-3 flex gap-2 text-sm">
              <Loader2
                className="h-4 w-4 motion-safe:animate-spin"
                aria-hidden="true"
              />
              Loading saved scenes… You may enter facts manually without
              waiting.
            </p>
          ) : workspace.error ? (
            <div role="alert" className="mt-3 space-y-2 text-sm">
              <p>
                Saved scenes could not be loaded: {workspace.error.message}.
                Manual intake remains available.
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => void workspace.refetch()}
              >
                Retry loading scenes
              </Button>
            </div>
          ) : !scenes.length ? (
            <p role="status" className="mt-3 text-sm">
              No saved scenes are available. The manual facts and law lookup above work without Claims Workspace.
            </p>
          ) : (
            <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <div>
                <label
                  htmlFor="liability-scene"
                  className="mb-1.5 block text-sm font-medium"
                >
                  Saved scene version
                </label>
                <select
                  id="liability-scene"
                  value={selectedScene}
                  onChange={event => setSelectedScene(event.target.value)}
                  className={selectClass}
                >
                  <option value="">Choose a scene…</option>
                  {scenes.map(scene => (
                    <option key={scene.id} value={scene.id}>
                      {scene.title} — {scene.versionLabel}
                    </option>
                  ))}
                </select>
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={!selectedScene || loading}
                onClick={() => {
                  const scene = scenes.find(
                    item => String(item.id) === selectedScene
                  );
                  if (scene && confirmReplace()) {
                    initialHydration.current = true;
                    importScene(scene);
                  }
                }}
              >
                Load selected scene
              </Button>
            </div>
          )}
          {source && (
            <p className="mt-3 text-sm">
              <strong>Recorded source:</strong> {source}. Edits below are local
              and do not rewrite the saved source.
            </p>
          )}
        </section>
        {notice && (
          <p
            role="status"
            className="rounded-lg border border-border bg-muted p-4 text-sm leading-6 text-foreground"
          >
            {notice}
          </p>
        )}
        <section
          id="liability-result"
          className="space-y-4 rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-5"
          aria-labelledby="liability-result-title"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="liability-result-title" className="font-semibold">
              Evidence & decision review
            </h2>
            <Badge variant="outline">AI-assisted draft</Badge>
          </div>
          <p className="text-sm leading-6 text-muted-foreground">
            Recorded narratives are statements, not independently verified
            facts. Analysis is an interpretation; estimates and suggested
            recovery remain uncertain until the handler checks the evidence and
            applicable rules.
          </p>
          <p className="text-xs leading-5 text-muted-foreground">
            {provenance
              ? `Claude response: ${provenance.model}; run ${provenance.runAt}. Source basis: ${provenance.sourceBasis}`
              : "Claude-only server analysis requires live catalog availability and response verification. No verified Claude response is present; source matrix text is not AI advice."}
          </p>
          {stale && (
            <p
              role="status"
              className="rounded-lg border-2 border-border p-3 text-sm font-medium"
            >
              Previous / stale analysis: it does not match the current facts or
              has been imported from a saved scene. Run a fresh analysis before
              copying a decision draft.
            </p>
          )}
          {!result && !rawResult && !loading && (
            <p className="rounded-lg bg-muted p-4 text-sm text-foreground">
              No analysis yet. Complete the needed facts and request a
              determination. No liability decision has been made.
            </p>
          )}
          {result && <StructuredResult data={result} />}
          {rawResult && (
            <section className="space-y-2">
              <h3 className="font-semibold text-sm">
                Unstructured original response
              </h3>
              <p className="text-sm text-muted-foreground">
                The server returned text instead of validated structured fields.
                Do not assume omitted evidence or fault percentages.
              </p>
              <pre className="whitespace-pre-wrap break-words rounded-lg border border-border bg-muted p-4 font-sans text-sm leading-6 text-foreground">
                {rawResult}
              </pre>
            </section>
          )}
          {decision && (
            <div className="space-y-3 border-t border-border pt-4">
              <label
                htmlFor="liability-decision"
                className="block font-semibold text-sm"
              >
                Editable decision draft
              </label>
              <p
                id="liability-decision-help"
                className="text-sm leading-6 text-muted-foreground"
              >
                Review and edit this local draft before official documentation.
                Editing it does not change the original analysis above or save a
                claim record.
              </p>
              <Textarea
                ref={draftRef}
                id="liability-decision"
                aria-describedby="liability-decision-help"
                className="min-h-[280px] text-sm leading-6"
                value={decision}
                onChange={event => {
                  copyRevision.current++;
                  setDecision(event.target.value);
                  setReviewed(false);
                  setCopyStatus("");
                }}
              />
              <label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm leading-6">
                <input
                  id="liability-reviewed"
                  type="checkbox"
                  className="mt-1 h-4 w-4 shrink-0 accent-primary focus-visible:ring-2 focus-visible:ring-ring"
                  checked={reviewed}
                  disabled={!draftAvailable}
                  onChange={event => {
                    copyRevision.current++;
                    setReviewed(event.target.checked);
                    setCopyStatus("");
                  }}
                />
                I reviewed the statements, evidence gaps and edited decision.
                This is still a local draft, not official documentation.
              </label>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-full sm:w-auto"
                disabled={!draftAvailable || copyBusy}
                onClick={() => void copyDraft()}
              >
                {copyStatus.startsWith("Draft copied") ? (
                  <Check className="mr-2 h-4 w-4" aria-hidden="true" />
                ) : (
                  <Copy className="mr-2 h-4 w-4" aria-hidden="true" />
                )}
                {copyBusy ? "Copying…" : "Copy decision draft"}
              </Button>
              {copyStatus && (
                <p role="status" className="text-sm leading-6">
                  {copyStatus}
                </p>
              )}
            </div>
          )}
        </section>
        <details className="liability-safeguards rounded-xl border border-border bg-card p-4 text-card-foreground">
          <summary className="cursor-pointer font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Reference scope &amp; decision safeguards</summary>
          <div className="mt-4 space-y-3">
        <p
          role="note"
          className="rounded-xl border-2 border-border bg-background p-4 text-sm leading-6 text-foreground"
        >
          <strong>Selected official-reference snapshot:</strong> The state law
          reference below covers selected checked provisions for the existing
          ten states, not comprehensive or live certification of current or
          claim-applicable law. Read each entry's verification status, dates,
          conditions, exceptions and remaining gaps. Scenario investigation
          prompts are not universal legal rules or automatic fault findings.
          Confirm case-specific application with leadership or counsel before
          official documentation.
        </p>
        <aside className="flex gap-3 rounded-xl border border-border bg-accent p-4 text-accent-foreground">
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0"
            aria-hidden="true"
          />
          <p className="text-sm leading-6">
            <strong>Important:</strong> This guide is a reference tool — not a
            substitute for professional judgment. Every accident is different.
            Use this as a starting point, not a final answer. When facts are
            unclear or the situation is complex, seek guidance from a senior
            team member.
          </p>
        </aside>
          </div>
        </details>
        {/* ── Always Do This First ───────────────────────────────────────────── */}
        <section
          id="liability-before"
          className="rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-5"
        >
          <h2 className="text-lg font-semibold mb-3 flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono bg-muted px-2 py-0.5 rounded uppercase tracking-wide">
              Before Any Determination
            </span>
            Always Do This First
          </h2>
          <ol className="space-y-3">
            {[
              {
                n: 1,
                text: (
                  <>
                    <strong>Pull the location on Google Maps.</strong> Confirm
                    the location is real, the road layout matches the story, and
                    any traffic controls described actually exist there.
                  </>
                ),
              },
              {
                n: 2,
                text: (
                  <>
                    <strong>Read the full driver statement first.</strong> Note
                    what the driver says happened, what they leave out, and
                    whether the account is clear and consistent. A vague
                    narrative is itself a flag.
                  </>
                ),
              },
              {
                n: 3,
                text: (
                  <>
                    <strong>Match the damage photos to the story.</strong> If
                    the driver says they were hit from behind, damage should be
                    on the rear. If photos and story don't match — stop and flag
                    it.
                  </>
                ),
              },
              {
                n: 4,
                text: (
                  <>
                    <strong>Verify date, time, and location together.</strong> A
                    highway accident at a location that is a residential side
                    street doesn't make sense. Confirm the road type on Maps.
                  </>
                ),
              },
              {
                n: 5,
                text: (
                  <>
                    <strong>Check for flags on the intake form.</strong> Review
                    the CSA intake form's fraud/coverage section. If any flags
                    were checked — note them before making any determination.
                  </>
                ),
              },
            ].map(({ n, text }) => (
              <li key={n} className="flex gap-3">
                <span className="flex-shrink-0 w-7 h-7 rounded-full bg-primary text-primary-foreground text-sm font-bold flex items-center justify-center">
                  {n}
                </span>
                <p className="text-sm pt-0.5">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* ── Fault Scenarios ────────────────────────────────────────────────── */}
        <section
          id="liability-scenarios"
          className="rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-5"
        >
          <h2 className="text-lg font-semibold mb-3">
            Scenarios &amp; evidence
          </h2>
          <p className="mb-4 text-sm leading-6 text-muted-foreground">
            Eight investigation routes, not automatic fault rules. Investigate
            the recorded facts and evidence, then check the selected state's
            reference, conditions, dates and exceptions. No fault, coverage,
            denial or recovery finding is made by these prompts.
          </p>
          <div className="space-y-1">
            {Object.entries(LIABILITY_MATRIX).map(([key, scenario]) => (
              <Accordion key={key} title={scenario.title}>
                <p className="font-medium text-muted-foreground text-xs uppercase tracking-wide mb-2">
                  {scenario.condition}
                </p>
                <p>
                  <strong>Investigation prompt:</strong> {scenario.rule}
                </p>
                <p>
                  <strong>
                    Questions / potential exceptions to investigate:
                  </strong>
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  {scenario.exceptions.map(item => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                <p>
                  <strong>Key evidence / recorded guide notes:</strong>{" "}
                  {scenario.evidence}
                </p>
              </Accordion>
            ))}
          </div>
        </section>
      </div>
    </ResourcePageFrame>
  );
}
