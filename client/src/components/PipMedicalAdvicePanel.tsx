import React, { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";
import { type PipReviewInput } from "@/lib/pipBillReviewRules";
import { createMedicalRequestGate } from "@/lib/medicalReviewWorkflow";

type Evidence = { source: string; quote: string; revenueCode: string };
export default function PipMedicalAdvicePanel({
  input,
  disabled,
}: {
  input: PipReviewInput;
  disabled: boolean;
}) {
  const [injury, setInjury] = useState("");
  const [mechanism, setMechanism] = useState("");
  const [facts, setFacts] = useState("");
  const [evidence, setEvidence] = useState<Record<string, Evidence>>({});
  const [result, setResult] = useState<{
    modelId: string;
    summary: string;
    lines: Array<{
      lineId: string;
      rangeStatus: string;
      lossRelation: string;
      basis: string;
      recommendation: string;
      uncertainty: string;
      evidence: string[];
      missingEvidence: string[];
    }>;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const gate = useRef(createMedicalRequestGate());
  const mutation = trpc.docgen.reviewPipWithClaude.useMutation();
  const key = JSON.stringify({ input, injury, mechanism, facts, evidence });
  const priorKey = useRef(key);
  const currentKey = useRef(key);
  currentKey.current = key;
  useEffect(() => {
    if (priorKey.current !== key) {
      gate.current.invalidate();
      setResult(null);
      setBusy(false);
      setError("");
      priorKey.current = key;
    }
  }, [key]);
  useEffect(() => () => gate.current.invalidate(), []);
  const validLines = input.lines.filter(
    line => line.cpt.trim() || line.billed > 0
  );
  const update = (id: string, patch: Partial<Evidence>) =>
    setEvidence(current => ({
      ...current,
      [id]: {
        ...(current[id] || { source: "", quote: "", revenueCode: "" }),
        ...patch,
      },
    }));
  const run = async () => {
    if (disabled || !validLines.length) return;
    const token = gate.current.begin();
    if (token === null) return;
    const requestedKey = key;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const response = await mutation.mutateAsync({
        ...input,
        lines: validLines,
        injuryDescription: injury,
        mechanism,
        factsOfLoss: facts,
        evidence: validLines.map(line => ({
          lineId: line.id,
          source: evidence[line.id]?.source || "",
          quote: evidence[line.id]?.quote || "",
          revenueCode: evidence[line.id]?.revenueCode || "",
        })),
      });
      if (gate.current.current(token) && currentKey.current === requestedKey)
        setResult(response);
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
        On-demand source-grounded advice is separate from the validated PIP
        calculation. No licensed fee database is connected; unsupported codes
        have an unknown benchmark. A reduction is not a clinical denial. Advice
        never authorizes payment or proves a prior payment.
      </p>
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
            The current extractor does not return per-line page citations or
            revenue codes. Record verified source references here; no source
            quote is invented. This evidence remains local until you request
            Claude advice.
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
          busy || disabled || !validLines.length || validLines.length > 100
        }
        onClick={run}
      >
        {busy
          ? "Claude review running…"
          : error
            ? "Retry Claude medical advice"
            : "Request Claude medical advice"}
      </Button>
      {validLines.length > 100 && (
        <p role="status" className="mt-2 text-sm">
          Claude advice accepts up to 100 lines per review; split the evidence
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
