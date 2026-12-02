import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  LIABILITY_MATRIX,
  MATRIX_COLLECTION_STATUSES,
  MATRIX_EVIDENCE_ITEMS,
  emptyMatrixInput,
  liabilityMatrixRoute,
  matrixEvidenceItems,
  type MatrixCollectionStatus,
  type MatrixInput,
} from "./LiabilityGuide.matrix";
import type { LiabilityFacts } from "./LiabilityGuide.helpers";

const selectClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const stepClass =
  "min-w-0 space-y-3 rounded-lg border border-border bg-background p-3 text-foreground";
const tealClass =
  "border-border bg-teal-50 text-foreground dark:bg-muted [.high-contrast_&]:bg-background";
const lavenderClass =
  "border-border bg-violet-50 text-foreground dark:bg-muted [.high-contrast_&]:bg-background";

export default function LiabilityGuideMatrix({
  facts,
  value,
  onChange,
  onScenarioChange,
}: {
  facts: LiabilityFacts;
  value: MatrixInput;
  onChange: (value: MatrixInput) => void;
  onScenarioChange?: (value: string) => void;
}) {
  // Older callers can still use the scenario control locally. Connected callers
  // keep accidentType controlled by the parent, which also invalidates analysis.
  const [localScenario, setLocalScenario] = useState<{
    source: string;
    value: string;
  } | null>(null);
  const accidentType =
    !onScenarioChange && localScenario?.source === facts.accidentType
      ? localScenario.value
      : facts.accidentType;
  const route = liabilityMatrixRoute({ ...facts, accidentType }, value);
  const evidenceItems = matrixEvidenceItems(accidentType);
  const markedCount = evidenceItems.filter(
    item => (value.evidenceChecklist?.[item] ?? "unknown") !== "unknown"
  ).length;
  const [copyStatus, setCopyStatus] = useState("");
  const [copyBusy, setCopyBusy] = useState(false);
  const fallback = useRef<HTMLTextAreaElement>(null);
  const currentSummary = useRef(route.summary);
  const copyRevision = useRef(0);
  const pendingCopy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    setCopyStatus("");
  }, [route.summary]);
  useEffect(() => {
    if (copyStatus.startsWith("Clipboard unavailable")) {
      fallback.current?.focus();
      fallback.current?.select();
    }
  }, [copyStatus]);
  if (currentSummary.current !== route.summary) copyRevision.current++;
  currentSummary.current = route.summary;
  const invalidateCopy = () => {
    copyRevision.current++;
    setCopyStatus("");
  };
  const update = (next: MatrixInput) => {
    invalidateCopy();
    onChange(next);
  };
  const copy = async () => {
    if (pendingCopy.current) return;
    const snapshot = route.summary;
    const revision = copyRevision.current;
    pendingCopy.current = true;
    setCopyBusy(true);
    setCopyStatus("");
    try {
      if (!navigator.clipboard?.writeText)
        throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(snapshot);
      if (
        mounted.current &&
        revision === copyRevision.current &&
        snapshot === currentSummary.current
      )
        setCopyStatus(
          "Reference matrix copied. This is not a decision or official documentation. Nothing was saved or sent."
        );
    } catch {
      if (
        mounted.current &&
        revision === copyRevision.current &&
        snapshot === currentSummary.current
      )
        setCopyStatus(
          "Clipboard unavailable. Use the reference text below for manual copying."
        );
    } finally {
      pendingCopy.current = false;
      if (mounted.current) setCopyBusy(false);
    }
  };
  return (
    <section
      id="liability-matrix"
      className="space-y-4 rounded-xl border-2 border-border bg-background p-4 text-foreground"
      aria-labelledby="liability-matrix-title"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id="liability-matrix-title" className="font-semibold">
            If this → then this reference
          </h3>
          <p className="mt-1 text-sm leading-6">
            Change the scenario and review selections here to update the route.
          </p>
        </div>
        <p
          className={`rounded-md border px-3 py-2 text-sm font-semibold ${lavenderClass}`}
        >
          Reference, not determination
        </p>
      </header>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <fieldset className={`${stepClass} ${tealClass}`}>
          <legend className="px-1 text-sm font-semibold">
            1 · Select scenario
          </legend>
          <label
            htmlFor="liability-matrix-scenario"
            className="block text-sm font-medium"
          >
            Accident scenario
          </label>
          <select
            id="liability-matrix-scenario"
            value={accidentType}
            className={selectClass}
            aria-describedby="liability-matrix-scenario-help"
            onChange={event => {
              invalidateCopy();
              if (onScenarioChange) onScenarioChange(event.target.value);
              else {
                setLocalScenario({
                  source: facts.accidentType,
                  value: event.target.value,
                });
                onChange(emptyMatrixInput());
              }
            }}
          >
            <option value="auto">Unknown / auto-detect</option>
            {accidentType !== "auto" &&
              !Object.prototype.hasOwnProperty.call(
                LIABILITY_MATRIX,
                accidentType
              ) && (
                <option value={accidentType}>
                  {accidentType || "Unknown"} — review selection
                </option>
              )}
            {Object.entries(LIABILITY_MATRIX).map(([key, scenario]) => (
              <option key={key} value={key}>
                {scenario.title}
              </option>
            ))}
          </select>
          <p id="liability-matrix-scenario-help" className="text-xs leading-5">
            Unknown is the starting state, not no fault. This matrix does not
            infer a scenario from the narrative.
            {!onScenarioChange && " Scenario changes stay within this matrix."}
          </p>
        </fieldset>
        <fieldset className={`${stepClass} ${lavenderClass}`}>
          <legend className="px-1 text-sm font-semibold">
            2 · Route recorded evidence
          </legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="liability-matrix-path"
                className="mb-1.5 block text-sm font-medium"
              >
                Condition review path
              </label>
              <select
                id="liability-matrix-path"
                value={value.path}
                className={selectClass}
                onChange={event =>
                  update({
                    ...value,
                    path: event.target.value as MatrixInput["path"],
                  })
                }
              >
                <option value="unknown">Unknown / not established</option>
                <option value="general">
                  General scenario condition recorded
                </option>
                <option value="exception">
                  Exception / key question needs review
                </option>
              </select>
            </div>
            <div>
              <label
                htmlFor="liability-matrix-evidence"
                className="mb-1.5 block text-sm font-medium"
              >
                Evidence review status
              </label>
              <select
                id="liability-matrix-evidence"
                value={value.evidence}
                className={selectClass}
                aria-describedby="liability-matrix-evidence-help"
                onChange={event =>
                  update({
                    ...value,
                    evidence: event.target.value as MatrixInput["evidence"],
                  })
                }
              >
                <option value="unknown">Unknown / not reviewed</option>
                <option value="consistent">
                  Handler reports consistent evidence
                </option>
                <option value="conflicting">
                  Missing / conflicting evidence
                </option>
              </select>
            </div>
          </div>
          <p id="liability-matrix-evidence-help" className="text-xs leading-5">
            Handler-selected status, not independently verified. Collection
            checklist marks below do not set evidence consistency.
          </p>
        </fieldset>
      </div>
      <div
        id="liability-matrix-route"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={`space-y-1 rounded-lg border-2 p-4 ${tealClass}`}
      >
        <h4 className="text-sm font-semibold">
          Live reference route / needed facts
        </h4>
        <p className="text-base font-medium leading-6">{route.referencePath}</p>
      </div>
      <dl className="grid gap-3 text-sm leading-6 sm:grid-cols-2">
        <div className="rounded-lg border border-border p-3">
          <dt className="font-semibold">
            If: selected investigation condition
          </dt>
          <dd>
            {route.scenario
              ? `${route.scenario.title}: ${route.scenario.condition}`
              : "Unknown / auto-detect. Select a scenario to locate its investigation condition; no scenario is inferred from the narrative."}
          </dd>
        </div>
        <div className="rounded-lg bg-muted p-3 text-foreground">
          <dt className="font-semibold">
            Then: investigation prompt (not a universal rule or case finding)
          </dt>
          <dd>
            {route.scenario?.rule ?? "No investigation scenario selected."}
          </dd>
        </div>
      </dl>
      <fieldset className={stepClass}>
        <legend className="px-1 text-sm font-semibold">
          3 · Track evidence locally
        </legend>
        <p id="liability-matrix-local-help" className="text-sm leading-6">
          Local / handler-entered only. Nothing is saved or sent, including to
          AI analysis. Statuses are handler-marked, not independently verified.
        </p>
        <div
          className={`rounded-lg border p-3 text-sm leading-6 ${lavenderClass}`}
        >
          <h4 className="font-semibold">
            Existing scenario evidence reference
          </h4>
          <p>
            {route.scenario?.evidence ??
              "See the existing Before Any Determination section below."}
          </p>
        </div>
        {evidenceItems.length > 0 ? (
          <div className="space-y-2">
            <p className="text-xs font-medium">
              {markedCount} of {evidenceItems.length} collection statuses marked
              by handler — not a completeness or verification score
            </p>
            <ul
              aria-label="Evidence collection checklist"
              className="grid gap-2 sm:grid-cols-2"
            >
              {evidenceItems.map(item => (
                <li
                  key={item}
                  className="min-w-0 rounded-md border border-border p-3"
                >
                  <label
                    htmlFor={`liability-matrix-collection-${item}`}
                    className="mb-1.5 block text-sm font-medium"
                  >
                    {MATRIX_EVIDENCE_ITEMS[item]}
                  </label>
                  <select
                    id={`liability-matrix-collection-${item}`}
                    className={selectClass}
                    value={value.evidenceChecklist?.[item] ?? "unknown"}
                    aria-describedby="liability-matrix-local-help"
                    onChange={event =>
                      update({
                        ...value,
                        evidenceChecklist: {
                          ...value.evidenceChecklist,
                          [item]: event.target.value as MatrixCollectionStatus,
                        },
                      })
                    }
                  >
                    {Object.entries(MATRIX_COLLECTION_STATUSES).map(
                      ([status, label]) => (
                        <option key={status} value={status}>
                          {label}
                        </option>
                      )
                    )}
                  </select>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-sm">
            Select a scenario to track its existing evidence categories. No
            collection status is inferred.
          </p>
        )}
        <div>
          <label
            htmlFor="liability-matrix-notes"
            className="mb-1.5 block text-sm font-medium"
          >
            Evidence notes (local / handler-entered)
          </label>
          <Textarea
            id="liability-matrix-notes"
            value={value.evidenceNotes ?? ""}
            aria-describedby="liability-matrix-local-help"
            onChange={event =>
              update({ ...value, evidenceNotes: event.target.value })
            }
            placeholder="Record source, what is supplied, and unresolved questions. Label unverified statements."
            className="min-h-[96px] bg-background text-sm text-foreground"
          />
        </div>
        {route.scenario && (
          <details className="rounded-lg border border-border text-sm leading-6">
            <summary className="min-h-11 cursor-pointer rounded-lg p-3 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Existing potential exceptions / unresolved questions to
              investigate
            </summary>
            <ul className="list-disc space-y-1 border-t border-border p-3 pl-8">
              {route.scenario.exceptions.map(item => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </details>
        )}
      </fieldset>
      <details className="rounded-lg border border-border text-sm leading-6">
        <summary className="min-h-11 cursor-pointer rounded-lg p-3 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Selected checked state reference (not a recovery finding)
        </summary>
        <p className="border-t border-border p-3">{route.state}</p>
      </details>
      <details className="rounded-lg border border-border text-sm leading-6">
        <summary className="min-h-11 cursor-pointer rounded-lg p-3 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Reference limits & source basis
        </summary>
        <div className="space-y-2 border-t border-border p-3">
          <p>
            This matrix locates investigation prompts and selected checked state
            references; it does not infer fault, calculate recovery or generate
            next-action advice. Unknown is the starting state, not no fault.
          </p>
          <p>
            <strong>
              Case-specific fault, recovery and next-action advice:
            </strong>{" "}
            only an actual AI response appears in Evidence & decision review.
            Claude-only server analysis must verify live availability and
            response provenance. This matrix is not AI and must not be described
            as Claude advice.
          </p>
          <p>
            Source basis: scenario investigation prompts plus the selected
            checked official-reference snapshot, with its dates, conditions,
            exceptions and gaps. Selected provisions are not comprehensive or
            live certification of current or date-of-loss law. Verify
            case-specific applicability with leadership or counsel; no automatic
            finding is made.
          </p>
        </div>
      </details>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={copyBusy}
          className="min-h-11 w-full whitespace-normal bg-background text-foreground sm:w-auto"
          onClick={() => void copy()}
        >
          {copyBusy ? "Copying reference…" : "Copy reference matrix"}
        </Button>
        <p className="text-xs leading-5">
          Includes local notes and handler-marked statuses. Clipboard only.
        </p>
      </div>
      {copyStatus && (
        <p role="status" className="text-sm">
          {copyStatus}
        </p>
      )}
      {copyStatus.startsWith("Clipboard unavailable") && (
        <div>
          <label
            htmlFor="liability-matrix-copy"
            className="mb-1.5 block text-sm font-medium"
          >
            Reference matrix text for manual copy
          </label>
          <Textarea
            ref={fallback}
            id="liability-matrix-copy"
            readOnly
            value={route.summary}
            className="min-h-[200px] bg-background text-sm text-foreground"
          />
        </div>
      )}
    </section>
  );
}
