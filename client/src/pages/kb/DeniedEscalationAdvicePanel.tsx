import { useEffect, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import {
  CHECKLIST_REQUIRED,
  CHECKLIST_OBTAIN,
  CHECKLIST_OPTIONAL,
  type MatrixConditions,
  type ReviewContext,
} from "./deniedEscalationWorkflow";

type AdviceResult = {
  analysis: string;
  provenance: {
    provider: string;
    model: string;
    sourceBasis: string;
    runAt: string;
    humanReviewRequired: boolean;
  };
};
const focus =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const button = `inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-background px-3 py-2 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground disabled:cursor-not-allowed disabled:opacity-60 ${focus}`;
export function hasVerifiedEscalationAdvice(result: AdviceResult): boolean {
  return (
    !!result.analysis.trim() &&
    result.provenance.provider === "anthropic" &&
    /^claude-/.test(result.provenance.model) &&
    !!result.provenance.sourceBasis.trim() &&
    !Number.isNaN(Date.parse(result.provenance.runAt)) &&
    result.provenance.humanReviewRequired === true
  );
}
export default function DeniedEscalationAdvicePanel({
  context,
  matrix,
  checked,
  onCopy,
  copyBusy,
}: {
  context: ReviewContext;
  matrix: MatrixConditions;
  checked: ReadonlySet<string>;
  onCopy: (text: string) => void;
  copyBusy: boolean;
}) {
  const mutation = trpc.kb.analyzeEscalation.useMutation();
  const [state, setState] = useState<{
    phase: "idle" | "running" | "error" | "success";
    message: string;
    result: AdviceResult | null;
  }>({ phase: "idle", message: "", result: null });
  const generation = useRef(0);
  const busy = useRef(false);
  const confirmedChecklist = [
    ...CHECKLIST_REQUIRED,
    ...CHECKLIST_OBTAIN,
    ...CHECKLIST_OPTIONAL,
  ].filter(item => checked.has(item));
  const request = {
    narrative: context.notes.trim(),
    state: context.market,
    claimReference: context.claimReference.trim(),
    carrier: context.carrier.trim(),
    situation: context.situation,
    matrixConditions: matrix,
    confirmedChecklist,
  };
  const fingerprint = JSON.stringify(request);
  const currentFingerprint = useRef(fingerprint);
  currentFingerprint.current = fingerprint;
  useEffect(() => {
    generation.current += 1;
    busy.current = false;
    setState({ phase: "idle", message: "", result: null });
    return () => {
      generation.current += 1;
      busy.current = false;
    };
  }, [fingerprint]);
  const valid =
    request.narrative.length >= 10 &&
    request.narrative.length <= 25_000 &&
    request.claimReference.length <= 128 &&
    request.carrier.length <= 256;
  async function run() {
    if (busy.current) return;
    if (!valid) {
      setState({
        phase: "error",
        message:
          "Enter 10–25,000 characters of recorded facts/questions in Review context; keep claim reference within 128 and carrier within 256 characters.",
        result: null,
      });
      return;
    }
    busy.current = true;
    const token = ++generation.current;
    const startedFingerprint = fingerprint;
    setState({
      phase: "running",
      message:
        "Running Claude escalation review… No official action is being taken.",
      result: null,
    });
    try {
      const result = await mutation.mutateAsync(request);
      if (
        token !== generation.current ||
        startedFingerprint !== currentFingerprint.current
      )
        return;
      if (!hasVerifiedEscalationAdvice(result))
        throw new Error(
          "Claude provenance or usable advice could not be verified. No advice was applied; source facts remain available."
        );
      setState({
        phase: "success",
        message:
          "Claude review complete — advisory only; human review and recorded supervisor approval are still required.",
        result,
      });
    } catch (error) {
      if (
        token !== generation.current ||
        startedFingerprint !== currentFingerprint.current
      )
        return;
      const detail =
        error instanceof Error
          ? error.message
          : "Claude review could not be completed.";
      setState({
        phase: "error",
        message: `${detail} No substitute model, approval, contact, filing, or delivery is inferred. Retry or review the source facts manually.`,
        result: null,
      });
    } finally {
      if (token === generation.current) busy.current = false;
    }
  }
  return (
    <section
      aria-labelledby="escalation-claude-heading"
      className="mt-5 min-w-0 rounded-xl border border-border bg-muted p-4 text-muted-foreground"
    >
      <h3
        id="escalation-claude-heading"
        className="font-semibold text-foreground"
      >
        Claude case-specific review
      </h3>
      <p className="mt-2 text-sm leading-6">
        Case-specific advice requires an explicit Claude run using the preserved
        decision matrix/checklist and your entered facts. It is separate from
        factual source routing. The server verifies the actual Claude model; no
        generic AI fallback is accepted. This sends entered context to the
        existing analysis service, not to a customer or attorney.
      </p>
      <p id="escalation-claude-help" className="mt-2 text-sm leading-6">
        Use Review context above for recorded facts and questions (at least 10
        characters). Claim reference, carrier, market, situation, matrix
        conditions, and locally confirmed checklist items are reused without
        duplicate typing. Edits clear the prior review; old responses cannot
        apply to changed facts.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={button}
          disabled={state.phase === "running" || !valid}
          aria-describedby="escalation-claude-help"
          onClick={() => void run()}
        >
          {state.phase === "running"
            ? "Running Claude review…"
            : state.phase === "error"
              ? "Retry Claude review"
              : "Run Claude review"}
        </button>
      </div>
      <div
        id="escalation-claude-status"
        role={state.phase === "error" ? "alert" : "status"}
        aria-live="polite"
        aria-atomic="true"
        className="mt-3 text-sm leading-6"
      >
        {state.message ||
          (valid
            ? "No Claude review has been run for the current facts."
            : "No case-specific advice yet. Enter recorded facts/questions before running Claude.")}
      </div>
      {state.result && (
        <div
          id="escalation-claude-result"
          className="mt-4 min-w-0 rounded-lg border border-border bg-card p-3 text-card-foreground"
        >
          <h4 className="font-semibold">
            Claude advisory review — not an approval
          </h4>
          <dl className="mt-3 space-y-2 text-sm leading-6">
            <div>
              <dt className="font-semibold">Verified provider / model</dt>
              <dd className="break-words">
                {state.result.provenance.provider} ·{" "}
                {state.result.provenance.model}
              </dd>
            </div>
            <div>
              <dt className="font-semibold">Source basis</dt>
              <dd>{state.result.provenance.sourceBasis}</dd>
            </div>
            <div>
              <dt className="font-semibold">Run time</dt>
              <dd>
                <time dateTime={state.result.provenance.runAt}>
                  {state.result.provenance.runAt}
                </time>
              </dd>
            </div>
          </dl>
          <div className="mt-4 whitespace-pre-wrap break-words text-sm leading-7">
            {state.result.analysis}
          </div>
          <button
            type="button"
            className={`${button} mt-3`}
            disabled={copyBusy}
            onClick={() => {
              const result = state.result!;
              onCopy(
                [
                  "CLAUDE ESCALATION ADVISORY REVIEW — HUMAN REVIEW REQUIRED",
                  `Provider: ${result.provenance.provider}`,
                  `Model: ${result.provenance.model}`,
                  `Run time: ${result.provenance.runAt}`,
                  `Source basis: ${result.provenance.sourceBasis}`,
                  result.analysis,
                  "Not approved correspondence or an authorization. Nothing was sent, filed, saved to a claim, or scheduled.",
                ].join("\n\n")
              );
            }}
          >
            Copy Claude review with provenance
          </button>
        </div>
      )}
    </section>
  );
}
