import React, { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";
import { type PipReviewInput } from "@/lib/pipBillReviewRules";
import { createMedicalRequestGate } from "@/lib/medicalReviewWorkflow";

import { medicalEvidenceCoverageLabel, type MedicalEvidencePacket, type MedicalSourceCitation, type MedicalClinicalFact } from "@shared/medicalEvidence";
export type PipEditableEvidence = { source: string; quote: string; revenueCode: string; citation?: MedicalSourceCitation; issues?: string[] };
type Evidence = PipEditableEvidence;
export type MedicalAdviceResult = {
  modelId: string;
  clinical?: { chronology: MedicalClinicalFact[]; priorInjuryStatus: string; sourceIncomplete: boolean; missingEvidence: string[] } | null;
  summary: string;
  lines: Array<{
    lineId: string;
    rangeStatus: "in_range" | "out_of_range" | "benchmark_unknown" | "insufficient_source";
    lossRelation: "supported" | "questioned" | "insufficient_source";
    basis: string;
    recommendation: string;
    uncertainty: string;
    evidence: string[];
    missingEvidence: string[];
    citations?: MedicalSourceCitation[];
  }>;
};
export default function PipMedicalAdvicePanel({
  input,
  disabled,
  demandEvidence,
  extractedEvidence = {},
  sourceContextKey = "manual",
  mode = "PIP",
  jurisdiction,
  onAdviceChange,
}: {
  input: PipReviewInput;
  disabled: boolean;
  demandEvidence?: MedicalEvidencePacket;
  extractedEvidence?: Record<string, PipEditableEvidence>;
  sourceContextKey?: string;
  mode?: "PIP" | "BI";
  jurisdiction?: string;
  onAdviceChange?: (advice: MedicalAdviceResult | null) => void;
}) {
  const [injury, setInjury] = useState("");
  const [mechanism, setMechanism] = useState("");
  const [facts, setFacts] = useState("");
  const [evidence, setEvidence] = useState<Record<string, Evidence>>(extractedEvidence);
  useEffect(() => { setEvidence(extractedEvidence); setInjury(""); setMechanism(""); setFacts(""); }, [sourceContextKey]);
  const [result, setResult] = useState<MedicalAdviceResult | null>(null);
  const resultKey = useRef<string | null>(null);
  const adviceCallback = useRef(onAdviceChange);
  adviceCallback.current = onAdviceChange;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const gate = useRef(createMedicalRequestGate());
  const mutation = trpc.docgen.reviewPipWithClaude.useMutation();
  const key = JSON.stringify({ input, injury, mechanism, facts, evidence, sourceContextKey, demandEvidence, mode, jurisdiction, disabled });
  const priorKey = useRef(key);
  const currentKey = useRef(key);
  currentKey.current = key;
  useEffect(() => {
    if (priorKey.current !== key) {
      gate.current.invalidate();
      resultKey.current = null;
      setResult(null);
      setBusy(false);
      setError("");
      priorKey.current = key;
    }
  }, [key]);
  // Callback identity is not a review input: an inline consumer must not cause an effect loop.
  useEffect(() => {
    adviceCallback.current?.(!disabled && resultKey.current === key ? result : null);
  }, [result, key, disabled]);
  useEffect(() => () => {
    gate.current.invalidate();
    adviceCallback.current?.(null);
  }, []);
  const validLines = input.lines.filter(
    line => line.cpt.trim() || line.billed !== 0 || evidence[line.id]?.quote.trim()
  );
  const update = (id: string, patch: Partial<Evidence>) =>
    setEvidence(current => ({
      ...current,
      [id]: {
        ...(current[id] || { source: "", quote: "", revenueCode: "" }),
        ...patch,
        ...(patch.quote !== undefined && current[id]?.citation ? { citation: { ...current[id].citation!, quote: patch.quote } } : {}),
      },
    }));
  const run = async () => {
    if (disabled || (!validLines.length && !demandEvidence)) return;
    const token = gate.current.begin();
    if (token === null) return;
    const requestedKey = key;
    setBusy(true);
    setError("");
    resultKey.current = null;
    setResult(null);
    adviceCallback.current?.(null);
    try {
      const request = {
        ...input,
        mode,
        ...(mode === "BI" ? { state: jurisdiction || input.state } : {}),
        lines: validLines,
        injuryDescription: injury,
        mechanism,
        factsOfLoss: facts,
        evidence: validLines.map(line => ({
          lineId: line.id,
          source: evidence[line.id]?.source || "",
          quote: evidence[line.id]?.quote || "",
          revenueCode: evidence[line.id]?.revenueCode || "",
          ...(evidence[line.id]?.citation ? { citation: evidence[line.id].citation } : {}),
        })),
        ...(demandEvidence ? { demandEvidence } : {}),
      };
      const response = await mutation.mutateAsync(request);
      if (gate.current.current(token) && currentKey.current === requestedKey) {
        resultKey.current = requestedKey;
        setResult(response);
      }
    } catch (cause) {
      if (gate.current.current(token) && currentKey.current === requestedKey)
        setError(
          cause instanceof Error
            ? cause.message
            : "Claude advice unavailable. Retry or review source evidence manually."
        );
    } finally {
      if (gate.current.current(token)) {
        gate.current.finish(token);
        setBusy(false);
      }
    }
  };
  return (
    <section
      className="rounded-lg border border-border bg-card p-4 text-card-foreground"
      aria-label="Claude medical evidence and range review"
      aria-busy={busy}
    >
      <h3 className="text-base font-semibold">
        Loss, injury and range advice · Claude
      </h3>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        {mode === "BI" ? "BI advisory evidence review is distinct from PIP: no benefit caps, PIP schedules, settlement valuations or automatic medical/legal determinations apply. " : "On-demand source-grounded advice is separate from the validated PIP calculation. "} No licensed fee database is connected; unsupported codes
        have an unknown benchmark. A reduction is not a clinical denial. Advice
        never authorizes payment or proves a prior payment.
      </p>
      {demandEvidence && <details className="mt-3 rounded border p-3" open>
        <summary className="cursor-pointer text-sm font-semibold">Demand evidence coverage · {medicalEvidenceCoverageLabel(demandEvidence)}</summary>
        <p className="mt-2 text-sm text-muted-foreground">All available original pages below include injuries, prior history, mechanism and treatment—not just bills. Transcription can be wrong. Review identity, missing pages and quotes before requesting advice; extraction alone is not a clinical conclusion. Prior injuries and aggravation remain unknown unless supported by records.</p>
        {demandEvidence.issues.map((issue,index)=><p key={index} className="mt-2 text-sm">{issue}</p>)}
        {demandEvidence.coverage.map(source=><p key={source.fileId} className="mt-2 text-sm">{source.fileName}: {source.status} · {source.totalPages ?? "unknown"} pages. {source.issues.join(" ")}</p>)}
        {demandEvidence.pages.map(page=><details key={`${page.fileId}-${page.page}`} className="mt-2 rounded border p-2"><summary className="cursor-pointer text-sm">{page.fileName} · original page {page.page} · {page.status}</summary><p className="text-sm">{page.issues.join(" ")}</p><pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words text-xs">{page.text || "No readable text; manual source review required."}</pre></details>)}
      </details>}
      <fieldset disabled={busy || disabled} className="mt-4 min-w-0 space-y-3">
        <legend className="sr-only">Medical evidence for Claude review</legend>
        <div>
          <Label htmlFor="pip-injury">
            Reported injury and clinical evidence
          </Label>
          <textarea
            id="pip-injury"
            className="mt-1 w-full rounded border border-input bg-background p-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            rows={3}
            value={injury}
            onChange={event => setInjury(event.target.value)}
            placeholder="Reported injury; quote the supporting records. Leave unknown facts blank."
          />
        </div>
        <div>
          <Label htmlFor="pip-mechanism">Loss mechanism / impact</Label>
          <Input
            id="pip-mechanism"
            value={mechanism}
            onChange={event => setMechanism(event.target.value)}
            placeholder="Documented mechanism only; do not infer causation."
          />
        </div>
        <div>
          <Label htmlFor="pip-facts">Loss facts and evidence</Label>
          <textarea
            id="pip-facts"
            className="mt-1 w-full rounded border border-input bg-background p-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            rows={3}
            value={facts}
            onChange={event => setFacts(event.target.value)}
          />
        </div>
        <details className="rounded border border-border p-3" open>
          <summary className="cursor-pointer rounded text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Line-level evidence ({validLines.length} billed lines)
          </summary>
          <p className="my-2 text-sm text-muted-foreground">
            Extracted original file/page quotes and revenue codes populate automatically.
            Review and correct them below; source excerpts must match the extracted page.
            Manual entries are unverified handler evidence, not proof of complete demand coverage.
            Evidence remains local until you explicitly request Claude advice.
          </p>
          {!validLines.length && (
            <p className="text-sm text-muted-foreground">
              Add or extract bill lines first.
            </p>
          )}
          {validLines.map((line, index) => (
            <div
              key={line.id}
              className="mt-3 space-y-2 rounded border border-border p-3"
            >
              <h4 className="break-words text-sm font-semibold">
                Line {index + 1}: {line.provider || "Provider not provided"} ·{" "}
                {line.dos || "Date unknown"} · {line.cpt || "Code unknown"}
              </h4>
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <Label htmlFor={`pip-source-${line.id}`}>
                    Document / page reference
                  </Label>
                  <Input
                    id={`pip-source-${line.id}`}
                    value={evidence[line.id]?.source || ""}
                    onChange={event =>
                      update(line.id, { source: event.target.value })
                    }
                  />
                </div>
                <div>
                  <Label htmlFor={`pip-revenue-${line.id}`}>
                    Revenue code (if printed)
                  </Label>
                  <Input
                    id={`pip-revenue-${line.id}`}
                    value={evidence[line.id]?.revenueCode || ""}
                    onChange={event =>
                      update(line.id, { revenueCode: event.target.value })
                    }
                  />
                </div>
              </div>
              {evidence[line.id]?.issues?.map((issue,index)=><p key={index} className="text-sm">Review needed: {issue}</p>)}
              <Label htmlFor={`pip-quote-${line.id}`}>
                Verbatim bill / clinical source excerpt
              </Label>
              <textarea
                id={`pip-quote-${line.id}`}
                rows={3}
                className="w-full rounded border border-input bg-background p-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={evidence[line.id]?.quote || ""}
                onChange={event =>
                  update(line.id, { quote: event.target.value })
                }
              />
            </div>
          ))}
        </details>
      </fieldset>
      <Button
        className="mt-4"
        variant="outline"
        disabled={
          busy || disabled || (!validLines.length && !demandEvidence) || validLines.length > 1000
        }
        onClick={run}
      >
        {busy
          ? "Claude review running…"
          : error
            ? "Retry Claude medical advice"
            : "Request Claude medical advice"}
      </Button>
      {validLines.length > 1000 && (
        <p role="status" className="mt-2 text-sm">
          Claude advice accepts up to 1000 lines per review in bounded batches; split the evidence
          review into smaller packets.
        </p>
      )}
      {busy && (
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          Claude is reviewing the supplied evidence. No recommendation is ready
          yet.
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="mt-3 rounded border border-destructive p-3 text-sm"
        >
          {error}
        </p>
      )}
      {result && (
        <div className="mt-4 space-y-3">
          {result.clinical && <article className="space-y-2 rounded border p-3 text-sm">
            <h4 className="font-semibold">Clinical chronology · clinician and handler review required</h4>
            <p>Prior injury history: {result.clinical.priorInjuryStatus.replaceAll("_", " ")}. Source coverage: {result.clinical.sourceIncomplete ? "INCOMPLETE" : "all declared pages processed, verify extraction"}. Allegations are not documented objective findings; no automatic causal inference.</p>
            {result.clinical.chronology.map(fact=><div key={fact.id} className="border-t pt-2"><p><strong>{fact.date || "Date unknown"} · {fact.category.replaceAll("_", " ")} · {fact.assertion} · {fact.priorStatus.replaceAll("_", " ")}</strong></p><p>{fact.description}</p>{fact.citations.map((citation,index)=><blockquote key={index} className="border-l pl-2">{citation.fileName} · original page {citation.page}: “{citation.quote}”</blockquote>)}</div>)}
            {result.clinical.missingEvidence.map((item,index)=><p key={index}>Review needed: {item}</p>)}
          </article>}
          <p className="text-sm font-semibold">
            Claude advice · {result.modelId} · Human review required
          </p>
          <p className="whitespace-pre-wrap text-sm leading-6">
            {result.summary}
          </p>
          {result.lines.map((row, index) => (
            <article
              key={row.lineId}
              className="rounded border border-border p-3 text-sm leading-6"
            >
              <h4 className="font-semibold">
                Line {index + 1} · {row.rangeStatus.replaceAll("_", " ")} · Loss
                relationship: {row.lossRelation.replaceAll("_", " ")}
              </h4>
              <p>
                <strong>Advice:</strong> {row.recommendation}
              </p>
              <p>
                <strong>Basis:</strong> {row.basis}
              </p>
              <p>
                <strong>Uncertainty:</strong> {row.uncertainty}
              </p>
              <p>
                <strong>Evidence:</strong>{" "}
                {row.evidence.length
                  ? row.evidence.join(" · ")
                  : "No verified source quote returned."}
              </p>
              {row.citations?.map((citation,index)=><blockquote key={index} className="my-2 border-l-2 pl-2">{citation.fileName} · original page {citation.page}: “{citation.quote}”</blockquote>)}
              <p>
                <strong>Evidence needed:</strong>{" "}
                {row.missingEvidence.length
                  ? row.missingEvidence.join(" · ")
                  : "Verify all source facts and coverage before acting."}
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
