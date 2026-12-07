import DocgenPdfPreview from "@/components/DocgenPdfPreview";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { jsPDF } from "jspdf";
import { trpc } from "@/lib/trpc";
import { createMedicalRequestGate } from "@/lib/medicalReviewWorkflow";
import type { MedicalAdviceResult } from "./PipMedicalAdvicePanel";
import PipBillReviewWorkflow from "./PipBillReviewWorkflow";
import { Button } from "./ui/button";

type Props = { addLetterhead?: (doc: jsPDF) => number; addFooter?: (doc: jsPDF) => void };
const RESPONSE_MODEL = "claude-sonnet-4-6";
/** BI advice and explicitly requested response drafts remain editable, local and subject to human review. */
export default function MedicalDemandReviewWorkflow({ addLetterhead, addFooter }: Props) {
  const [advice, setAdvice] = useState<MedicalAdviceResult | null>(null);
  const currentAdvice = useRef<MedicalAdviceResult | null>(null);
  const [letter, setLetter] = useState("");
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const [draftError, setDraftError] = useState("");
  const [drafting, setDrafting] = useState(false);
  const letterInput = useRef<HTMLTextAreaElement>(null);
  const liveUrl = useRef("");
  const revision = useRef(0);
  const draftGate = useRef(createMedicalRequestGate());
  const draftMutation = trpc.docgen.draftMedicalResponseWithClaude.useMutation();

  const clearPreview = useCallback(() => {
    if (liveUrl.current) URL.revokeObjectURL(liveUrl.current);
    liveUrl.current = "";
    setPreview("");
    setError("");
  }, []);
  const invalidateDraftRequest = useCallback(() => {
    revision.current += 1;
    draftGate.current.invalidate();
    setDrafting(false);
    setDraftError("");
  }, []);
  const clearResponse = useCallback(() => {
    invalidateDraftRequest();
    clearPreview();
    setLetter("");
  }, [clearPreview, invalidateDraftRequest]);
  const reset = useCallback(() => {
    currentAdvice.current = null;
    setAdvice(null);
    clearResponse();
  }, [clearResponse]);
  const onAdviceChange = useCallback((next: MedicalAdviceResult | null) => {
    if (next !== null && currentAdvice.current === next) return;
    currentAdvice.current = next;
    setAdvice(next);
    clearResponse();
  }, [clearResponse]);
  useEffect(() => () => {
    draftGate.current.invalidate();
    revision.current += 1;
    if (liveUrl.current) URL.revokeObjectURL(liveUrl.current);
  }, []);

  const draftResponse = async () => {
    const review = currentAdvice.current;
    if (!review || review.modelId !== RESPONSE_MODEL) return;
    const token = draftGate.current.begin();
    if (token === null) return;
    const requestedRevision = revision.current;
    const isCurrent = () => draftGate.current.current(token)
      && requestedRevision === revision.current && currentAdvice.current === review;
    setDrafting(true);
    setDraftError("");
    // Keep the existing manual draft/preview until a valid, still-current response is ready.
    try {
      const response = await draftMutation.mutateAsync({
        review: {
          modelId: review.modelId,
          summary: review.summary,
          lines: review.lines.map(({ lineId, rangeStatus, lossRelation, recommendation, basis, uncertainty, evidence, missingEvidence }) => ({
            lineId, rangeStatus, lossRelation, recommendation, basis, uncertainty, evidence, missingEvidence,
          })),
          ...(review.clinical === undefined ? {} : {
            clinical: review.clinical === null ? null : {
              chronology: review.clinical.chronology,
              missingEvidence: review.clinical.missingEvidence,
              sourceIncomplete: review.clinical.sourceIncomplete,
              priorInjuryStatus: review.clinical.priorInjuryStatus,
            },
          }),
        },
      });
      if (!isCurrent()) return;
      if (!response.draft?.trim() || response.modelId !== RESPONSE_MODEL || response.humanReviewRequired !== true)
        throw new Error("Claude returned no usable response draft.");
      clearPreview();
      setLetter(response.draft);
      letterInput.current?.focus();
    } catch (cause) {
      if (isCurrent()) setDraftError(`Claude response draft unavailable. ${cause instanceof Error ? cause.message : "Retry when available."} Your existing draft is unchanged; manual editing, preview and download remain available.`);
    } finally {
      if (draftGate.current.current(token)) {
        draftGate.current.finish(token);
        setDrafting(false);
      }
    }
  };

  const build = (download: boolean) => {
    if (!letter.trim()) return;
    clearPreview();
    try {
      const doc = new jsPDF(); const width = doc.internal.pageSize.getWidth(); const height = doc.internal.pageSize.getHeight();
      let y = addLetterhead?.(doc) ?? 20;
      doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(20,20,20);
      for (const paragraph of letter.split("\n")) {
        const rows: string[] = doc.splitTextToSize(paragraph || " ", width - 28);
        for (const row of rows) {
          if (y + 5 > height - 22) { addFooter?.(doc); doc.addPage(); y = 20; doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(20,20,20); }
          doc.text(row, 14, y); y += 5;
        }
      }
      addFooter?.(doc); if (download) doc.save("Whip_MedicalResponse_Draft.pdf");
      const url = URL.createObjectURL(doc.output("blob")); liveUrl.current = url; setPreview(url);
    } catch { setError("Medical response PDF could not be created. No new preview is ready. Retry after checking the draft."); }
  };
  return <div className="min-w-0 space-y-4">
    <PipBillReviewWorkflow advisoryOnly addLetterhead={() => 0} addFooter={() => {}} onEvidenceInvalidated={reset} onAdviceChange={onAdviceChange} />
    <section className="space-y-3 rounded border border-border bg-card p-4 text-card-foreground" aria-label="Editable medical response letter" aria-busy={drafting}>
      <h3 className="font-semibold">Medical response letter · editable draft</h3>
      <p className="text-sm leading-6 text-muted-foreground">Write or paste a verified response, or explicitly ask Claude to draft from the current completed medical advice. Claude uses {RESPONSE_MODEL}; no response is generated automatically. No automatic causal findings, applicability decisions, settlement ranges or unverified valuation are inserted. Verify every statement and obtain clinician/handler review before use. Preview and download stay local; no history is saved and no letter is sent. Source, claim, handler or medical review changes clear this draft and preview.</p>
      <Button variant="outline" disabled={drafting || !advice || advice.modelId !== RESPONSE_MODEL} onClick={() => void draftResponse()} aria-describedby="mbr-draft-status">{drafting ? "Drafting response with Claude…" : "Draft response with Claude"}</Button>
      <p id="mbr-draft-status" role="status" className="text-sm text-muted-foreground">{drafting ? "Claude is drafting from the current medical advice. Your existing letter remains available; editing or clearing it cancels application of this pending response." : advice?.modelId === RESPONSE_MODEL ? "Current medical advice is ready. Any Claude response requires human review and remains editable." : "Complete a current Claude medical advice review to enable response drafting. Manual drafting remains available."}</p>
      {draftError && <p role="alert" className="text-sm">{draftError}</p>}
      <label htmlFor="mbr-letter-draft" className="block text-sm font-semibold">Editable response letter draft</label>
      <textarea ref={letterInput} id="mbr-letter-draft" rows={12} className="w-full rounded border border-input bg-background p-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" value={letter} onChange={event => { invalidateDraftRequest(); clearPreview(); setLetter(event.target.value); }} />
      <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={!letter.trim()} onClick={() => build(false)}>Preview PDF</Button><Button disabled={!letter.trim()} onClick={() => build(true)}>Download PDF</Button><Button variant="ghost" onClick={() => { clearResponse(); letterInput.current?.focus(); }}>Clear response draft</Button></div>
      {error && <p role="alert" className="text-sm">{error}</p>}
      {preview && <div><DocgenPdfPreview title="Medical response letter PDF preview" src={preview} className="h-[420px] w-full rounded border" /><a href={preview} target="_blank" rel="noreferrer" className="text-sm underline">Open current formatted PDF</a></div>}
    </section>
  </div>;
}
