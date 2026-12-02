import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  liabilityMatrixRoute,
  type MatrixInput,
} from "./LiabilityGuide.matrix";
import type { LiabilityFacts } from "./LiabilityGuide.helpers";

const selectClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
export default function LiabilityGuideMatrix({
  facts,
  value,
  onChange,
}: {
  facts: LiabilityFacts;
  value: MatrixInput;
  onChange: (value: MatrixInput) => void;
}) {
  const route = liabilityMatrixRoute(facts, value);
  const [copyStatus, setCopyStatus] = useState("");
  const [copyBusy, setCopyBusy] = useState(false);
  const fallback = useRef<HTMLTextAreaElement>(null);
  const currentSummary = useRef(route.summary);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (copyStatus.startsWith("Clipboard unavailable")) {
      fallback.current?.focus();
      fallback.current?.select();
    }
  }, [copyStatus]);
  currentSummary.current = route.summary;
  const copy = async () => {
    if (copyBusy) return;
    const snapshot = route.summary;
    setCopyBusy(true);
    setCopyStatus("");
    try {
      if (!navigator.clipboard?.writeText)
        throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(snapshot);
      if (mounted.current && snapshot === currentSummary.current)
        setCopyStatus(
          "Reference matrix copied. This is not a decision or official documentation."
        );
    } catch {
      if (mounted.current && snapshot === currentSummary.current)
        setCopyStatus(
          "Clipboard unavailable. Use the reference text below for manual copying."
        );
    } finally {
      if (mounted.current) setCopyBusy(false);
    }
  };
  return (
    <section
      id="liability-matrix"
      className="space-y-4 rounded-xl border-2 border-border bg-background p-4 text-foreground"
      aria-labelledby="liability-matrix-title"
    >
      <h3 id="liability-matrix-title" className="font-semibold">
        If this → then this reference
      </h3>
      <p className="text-sm leading-6 text-muted-foreground">
        Choose the accident type above, then route the recorded condition and
        evidence below. This matrix locates the existing guide's source rules;
        it does not infer fault, calculate recovery or generate next-action
        advice. Unknown is the starting state, not no fault.
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
            onChange={event => {
              setCopyStatus("");
              onChange({
                ...value,
                path: event.target.value as MatrixInput["path"],
              });
            }}
          >
            <option value="unknown">Unknown / not established</option>
            <option value="general">General scenario condition recorded</option>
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
            onChange={event => {
              setCopyStatus("");
              onChange({
                ...value,
                evidence: event.target.value as MatrixInput["evidence"],
              });
            }}
          >
            <option value="unknown">Unknown / not reviewed</option>
            <option value="consistent">
              Handler reports consistent evidence
            </option>
            <option value="conflicting">Missing / conflicting evidence</option>
          </select>
        </div>
      </div>
      <dl className="grid gap-3 text-sm leading-6">
        <div className="rounded-lg border border-border p-3">
          <dt className="font-semibold">If: selected source condition</dt>
          <dd>
            {route.scenario
              ? `${route.scenario.title}: ${route.scenario.condition}`
              : "Unknown / auto-detect. Select a scenario to locate its source condition; no scenario is inferred from the narrative."}
          </dd>
        </div>
        <div className="rounded-lg bg-muted p-3 text-foreground">
          <dt className="font-semibold">
            Then: existing guide rule (source excerpt, not a finding)
          </dt>
          <dd>{route.scenario?.rule ?? "No scenario source selected."}</dd>
        </div>
        <div className="rounded-lg border border-border p-3">
          <dt className="font-semibold">
            Evidence / exceptions / unresolved questions in the source
          </dt>
          <dd>
            {route.scenario?.evidence ??
              "See the existing Before Any Determination section below."}
          </dd>
          {route.scenario && (
            <dd className="mt-2">
              <ul className="list-disc space-y-1 pl-5">
                {route.scenario.exceptions.map(item => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </dd>
          )}
        </div>
        <div className="rounded-lg border border-border p-3">
          <dt className="font-semibold">
            State rule (existing guide, not a recovery finding)
          </dt>
          <dd>{route.state}</dd>
        </div>
        <div
          role="status"
          className="rounded-lg bg-accent p-3 text-accent-foreground"
        >
          <dt className="font-semibold">Reference route / needed facts</dt>
          <dd>{route.referencePath}</dd>
        </div>
      </dl>
      <p className="text-sm leading-6">
        <strong>Case-specific fault, recovery and next-action advice:</strong>{" "}
        only an actual AI response appears in Evidence & decision review.
        Claude-only server analysis must verify live availability and response
        provenance. This matrix is not AI and must not be described as Claude
        advice.
      </p>
      <p className="text-xs leading-5 text-muted-foreground">
        Provenance: existing Liability Reference Guide scenario and state-rule
        sections; no new legal research. Source content is retained internal
        Whip guidance, not independently verified current or date-of-loss state
        law.
      </p>
      <Button
        type="button"
        variant="outline"
        disabled={copyBusy}
        className="min-h-11 w-full whitespace-normal sm:w-auto"
        onClick={() => void copy()}
      >
        {copyBusy ? "Copying reference…" : "Copy reference matrix"}
      </Button>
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
            className="min-h-[200px] text-sm"
          />
        </div>
      )}
    </section>
  );
}
