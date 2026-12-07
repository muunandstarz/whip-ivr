import DocgenPdfPreview from "@/components/DocgenPdfPreview";
import React, { useEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import type { jsPDF } from "jspdf";
import { AlertTriangle, CheckCircle, Download, Eye, FileText, Loader2, Plus, Trash2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { toast } from "sonner";
import PipBillLineEditor from "@/components/PipBillLineEditor";
import PipCorrespondenceEditor from "@/components/PipCorrespondenceEditor";
import { getHandlerExtension } from "@shared/handlerExtensions";
import { renderPipPaymentLetter } from "@/lib/pipPaymentLetter";
import { renderPipEor, renderPipLog } from "@/lib/pipReviewDocuments";
import { type PipCorrespondence, type PipDocumentInput } from "@/lib/pipDocumentModel";
import { type MedicalEvidencePacket, type MedicalSourceCitation } from "@shared/medicalEvidence";
import { PIP_PREPARED_BY_MAX_LENGTH, pipPreparedByText } from "@/lib/pipPreparedBy";
import PipMedicalAdvicePanel, { type MedicalAdviceResult, type PipEditableEvidence } from "@/components/PipMedicalAdvicePanel";
import { createMedicalRequestGate, mergePipUploadQueue, MEDICAL_UPLOAD_MAX_BYTES, PIP_UPLOAD_MAX_FILES } from "@/lib/medicalReviewWorkflow";
import {
  defaultPipLimit, money, PIP_STATE_CONFIG, reviewPipBills,
  type PipBillLine, type PipProviderType, type PipReviewResult, type PipState,
} from "@/lib/pipBillReviewRules";

type PdfKind = "payment" | "exhaustion" | "provider-eor" | "internal-eor" | "pip-log";
type PdfPreview = { title: string; filename: string; url: string };

type Props = { onAdviceChange?: (advice: MedicalAdviceResult | null) => void; onEvidenceInvalidated?: () => void; advisoryOnly?: boolean; addLetterhead: (doc: jsPDF) => number; addFooter: (doc: jsPDF) => void };

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const safeName = (value: string) => value.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "PIP";
const blankLine = (): PipBillLine => ({
  id: crypto.randomUUID(), provider: "", providerType: "medical", dos: "", pos: "", cpt: "", modifier: "", units: 1, billed: 0, dxPointer: "",
});
const asNumber = (value: string) => Number(value.replace(/[^0-9.-]/g, "")) || 0;

function PdfOutput({ value, emptyText }: { value?: PdfPreview; emptyText: string }) {
  if (!value) return <p className="text-xs text-muted-foreground">{emptyText}</p>;
  return <div className="space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 break-words text-sm font-medium">{value.title}</span><div className="flex shrink-0 gap-3 text-xs"><a href={value.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">Open</a><a href={value.url} download={value.filename} className="underline underline-offset-2">Download</a></div></div><DocgenPdfPreview key={value.url} title={value.title} src={value.url} filename={value.filename} className="h-[360px] w-full rounded border border-border bg-background sm:h-[520px]" /></div>;
}

export default function PipBillReviewWorkflow({ addLetterhead, addFooter, advisoryOnly = false, onEvidenceInvalidated, onAdviceChange }: Props) {
  const { user } = useAuth();
  const { impersonating } = useImpersonation();
  const { data: handlers } = trpc.handlers.list.useQuery();
  const fileInput = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<PipState>("PA");
  const [biJurisdiction, setBiJurisdiction] = useState("MD");
  const [claimNumber, setClaimNumber] = useState("");
  const [memberName, setMemberName] = useState("");
  const [dateOfLoss, setDateOfLoss] = useState("");
  const [pipLimit, setPipLimit] = useState("5000");
  const [pipUsed, setPipUsed] = useState("0");
  const [locality, setLocality] = useState("01");
  const [emcStatus, setEmcStatus] = useState<"yes" | "no" | "unknown">("yes");
  const [cobStatus, setCobStatus] = useState<"none" | "primary">("none");
  const [files, setFiles] = useState<File[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [extractionMessage, setExtractionMessage] = useState("");
  const [intakeExclusions, setIntakeExclusions] = useState<string[]>([]);
  const [demandEvidence, setDemandEvidence] = useState<MedicalEvidencePacket | undefined>();
  const [extractedEvidence, setExtractedEvidence] = useState<Record<string, PipEditableEvidence>>({});
  const [sourceRevision, setSourceRevision] = useState(0);
  const invalidateSources = () => { onEvidenceInvalidated?.(); setDemandEvidence(undefined); setExtractedEvidence({}); setSourceRevision(value => value + 1); };
  const [lines, setLines] = useState<PipBillLine[]>([blankLine()]);
  const [result, setResult] = useState<PipReviewResult | null>(null);
  const [previews, setPreviews] = useState<Partial<Record<PdfKind, PdfPreview>>>({});
  const previewUrls = useRef(new Set<string>());
  const extractionGate = useRef(createMedicalRequestGate());
  const intakeGate = useRef(createMedicalRequestGate());
  const [accepting, setAccepting] = useState(false);
  const [extractionError, setExtractionError] = useState(false);
  const [correspondence, setCorrespondence] = useState<PipCorrespondence>(() => ({
    preparedDate: today(), delivery: "VIA EMAIL", recipient: "", recipientAddress: "", attention: "", greeting: "", payees: "", paymentAddress: "", reviewBasis: "", reconsideration: "", additionalText: "", cc: "", issued: false, issuedDate: "", handlerName: "", handlerTitle: "", handlerPhone: "", handlerEmail: "",
  }));
  const manualAttribution = useRef(new Set<keyof PipCorrespondence>());
  const outputRevision = useRef(0);
  const [buildingPackage, setBuildingPackage] = useState(false);
  const [outputError, setOutputError] = useState("");
  const filesRef = useRef(files);
  filesRef.current = files;

  useEffect(() => { invalidateSources(); }, [claimNumber, memberName]);

  const config = PIP_STATE_CONFIG[state];
  // Stable account/preview identity, not mutable display names or a refetched object.
  const handlerIdentityKey = `${user?.id ?? user?.openId ?? user?.email ?? "signed-out"}:${impersonating?.id ?? "self"}`;
  const effectiveHandler = useMemo(() => {
    if (impersonating) {
      const previewProfile = handlers?.find(handler => handler.id === impersonating.id);
      return { name: pipPreparedByText(impersonating.name), email: impersonating.email || "", title: pipPreparedByText(previewProfile?.role) };
    }
    const linked = user?.handlerProfileId ? handlers?.find((handler) => handler.id === user.handlerProfileId) : null;
    return { name: pipPreparedByText(linked?.name || user?.name), email: linked?.email || user?.email || "", title: pipPreparedByText(linked?.role) };
  }, [handlers, impersonating, user]);

  useEffect(() => {
    const nextConfig = PIP_STATE_CONFIG[state];
    setLocality(nextConfig.localities[0]!.value);
    setPipLimit(String(defaultPipLimit(state, emcStatus)));
    setResult(null);
  }, [state]);
  useEffect(() => { if (state === "FL") setPipLimit(String(defaultPipLimit("FL", emcStatus))); }, [emcStatus, state]);
  const clearPreviews = () => {
    previewUrls.current.forEach((url) => URL.revokeObjectURL(url));
    previewUrls.current.clear();
    outputRevision.current += 1;
    setPreviews({});
    setOutputError("");
  };
  const invalidateReview = () => { setResult(null); setCorrespondence(current => ({ ...current, issued: false, issuedDate: "" })); clearPreviews(); };
  useEffect(() => { invalidateReview(); onEvidenceInvalidated?.(); }, [state, locality, pipLimit, pipUsed, dateOfLoss, emcStatus, cobStatus, claimNumber, memberName, handlerIdentityKey]);
  useEffect(() => () => {
    extractionGate.current.invalidate();
    intakeGate.current.invalidate();
    outputRevision.current += 1;
    previewUrls.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  useEffect(() => {
    // A true account / preview switch must not carry another handler's local attribution or packet.
    manualAttribution.current.clear();
    extractionGate.current.invalidate(); intakeGate.current.invalidate();
    setExtracting(false); setAccepting(false); invalidateSources();
    setFiles([]); filesRef.current = []; setLines([blankLine()]);
    const extension = getHandlerExtension(effectiveHandler.name);
    setCorrespondence(current => ({ ...current, handlerName: effectiveHandler.name, handlerTitle: effectiveHandler.title, handlerEmail: effectiveHandler.email, handlerPhone: `(855) 906-5949${extension ? ` ext. ${extension}` : ""}`, issued: false, issuedDate: "" }));
  }, [handlerIdentityKey]);
  useEffect(() => {
    // Late profile data may fill untouched defaults, never replace the handler's edits (even blank edits).
    const extension = getHandlerExtension(effectiveHandler.name);
    const defaults = { handlerName: effectiveHandler.name, handlerTitle: effectiveHandler.title, handlerEmail: effectiveHandler.email, handlerPhone: `(855) 906-5949${extension ? ` ext. ${extension}` : ""}` };
    const patch = Object.fromEntries(Object.entries(defaults).filter(([key, value]) => !manualAttribution.current.has(key as keyof PipCorrespondence) && correspondence[key as keyof PipCorrespondence] !== value));
    if (Object.keys(patch).length) { clearPreviews(); setCorrespondence(current => ({ ...current, ...patch })); }
  }, [effectiveHandler.name, effectiveHandler.title, effectiveHandler.email]);
  const updateCorrespondence = (patch: Partial<PipCorrespondence>) => {
    for (const key of ["handlerName", "handlerTitle", "handlerPhone", "handlerEmail"] as const) {
      if (key in patch) manualAttribution.current.add(key);
    }
    if ("handlerName" in patch) patch.handlerName = pipPreparedByText(patch.handlerName, false);
    if ("handlerTitle" in patch) patch.handlerTitle = pipPreparedByText(patch.handlerTitle, false);
    clearPreviews(); setCorrespondence(current => ({ ...current, ...patch, ...("payees" in patch || "paymentAddress" in patch ? { issued: false, issuedDate: "" } : {}) }));
  };
  const resetPreparedBy = () => {
    manualAttribution.current.delete("handlerName"); manualAttribution.current.delete("handlerTitle");
    clearPreviews(); setCorrespondence(current => ({ ...current, handlerName: effectiveHandler.name, handlerTitle: effectiveHandler.title }));
  };

  const updateLine = (id: string, patch: Partial<PipBillLine>) => { onEvidenceInvalidated?.(); setLines((current) => current.map((line) => line.id === id ? { ...line, ...patch } : line)); invalidateReview(); };
  const removeLine = (id: string) => { onEvidenceInvalidated?.(); setLines((current) => current.length === 1 ? [blankLine()] : current.filter((line) => line.id !== id)); invalidateReview(); };
  const addLine = () => {
    setLines(current => {
      const prior = current[current.length - 1];
      return [...current, { ...blankLine(), provider: prior?.provider || "", providerType: prior?.providerType || "medical", dos: prior?.dos || "", pos: prior?.pos || "" }];
    });
    invalidateReview();
  };
  const clearPacket = () => {
    extractionGate.current.invalidate(); intakeGate.current.invalidate();
    setExtracting(false); setAccepting(false); setIntakeExclusions([]); setFiles([]); filesRef.current = [];
    setLines([blankLine()]); invalidateSources(); invalidateReview(); setExtractionMessage(""); setExtractionError(false);
  };

  const acceptFiles = async (incoming: FileList | File[]) => {
    if (extracting) return;
    const token = intakeGate.current.begin();
    if (token === null) return;
    setAccepting(true);
    const supported: File[] = [];
    const notices: string[] = [];
    for (const file of Array.from(incoming)) {
      if (file.size > MEDICAL_UPLOAD_MAX_BYTES) { notices.push(`${file.name} exceeds the existing 50 MB per-file limit.`); continue; }
      if (file.name.toLowerCase().endsWith(".zip")) {
        try {
          const zip = await JSZip.loadAsync(file);
          for (const entry of Object.values(zip.files)) {
            if (entry.dir || entry.name.startsWith("__MACOSX/") || entry.name.includes("/\.")) continue;
            const lower = entry.name.toLowerCase();
            if (!/\.(pdf|png|jpe?g)$/.test(lower)) { notices.push(`${entry.name} was not processed: unsupported ZIP member type. Convert supporting documents to PDF/PNG/JPG.`); continue; }
            if (supported.length + filesRef.current.length >= PIP_UPLOAD_MAX_FILES) { notices.push("ZIP intake stopped at the existing six-file packet limit. Add remaining sources in a separate packet."); break; }
            const type = lower.endsWith(".pdf") ? "application/pdf" : lower.endsWith(".png") ? "image/png" : "image/jpeg";
            supported.push(new File([await entry.async("blob")], entry.name.split("/").pop() || "bill", { type }));
          }
        } catch { notices.push(`${file.name} could not be read as a ZIP archive. Choose a valid archive or add its documents individually.`); }
      } else if (/\.(pdf|png|jpe?g)$/i.test(file.name)) supported.push(file);
      else notices.push(`${file.name} is not supported. Choose PDF, PNG, JPG, or ZIP.`);
      if (!intakeGate.current.current(token)) return;
    }
    if (!intakeGate.current.current(token)) return;
    const merged = mergePipUploadQueue(filesRef.current, supported);
    filesRef.current = merged.files;
    setFiles(merged.files);
    const warnings = [...notices, ...merged.notices];
    const exclusions = warnings.filter(warning=>!warning.includes("already queued"));
    if (exclusions.length) setIntakeExclusions(current=>[...current,...exclusions]);
    setExtractionError(warnings.length > 0);
    setExtractionMessage(`${merged.added ? `Added ${merged.added} source file${merged.added === 1 ? "" : "s"}. Ready to extract. Files are analyzed in memory and are not saved to document storage.` : "No new supported files were added."} ${warnings.join(" ")}`.trim());
    if (merged.added) { invalidateSources(); invalidateReview(); }
    intakeGate.current.finish(token); setAccepting(false);
  };

  const extractBills = async () => {
    if (!files.length || accepting) return;
    const token = extractionGate.current.begin();
    if (token === null) return;
    setExtracting(true);
    setExtractionError(false); invalidateSources(); invalidateReview();
    setExtractionMessage(`Reading ${files.length} source file${files.length === 1 ? "" : "s"}… No bill lines are confirmed until the response is reviewed.`);
    try {
      const body = new FormData();
      body.append("state", advisoryOnly ? biJurisdiction : state);
      body.append("mode", advisoryOnly ? "BI" : "PIP");
      files.forEach((file) => body.append("files", file));
      const response = await fetch("/api/pip-bill-review/extract", { method: "POST", body });
      const payload = await response.json().catch(() => ({})) as {
        lines?: Array<Partial<PipBillLine> & { source?: MedicalSourceCitation; revenueCode?: string; issues?: string[] }>;
        demandEvidence?: MedicalEvidencePacket;
        warning?: string;
        error?: string;
      };
      if (!extractionGate.current.current(token)) return;
      if (!response.ok) throw new Error(payload.error || "Could not extract bill lines from this upload.");
      const packetEvidence = payload.demandEvidence && intakeExclusions.length ? {
        ...payload.demandEvidence,
        coverage: [...payload.demandEvidence.coverage, {fileId:`excluded-${crypto.randomUUID()}`,fileName:"Submitted intake exclusions",totalPages:null,status:"unsupported" as const,issues:intakeExclusions}],
        issues: [...payload.demandEvidence.issues,...intakeExclusions,"Some submitted sources were excluded at intake; demand evidence is incomplete. Clear and replace the complete packet to resolve."],
      } : payload.demandEvidence;
      setDemandEvidence(packetEvidence);
      const lineEvidence: Record<string, PipEditableEvidence> = {};
      const extracted = (payload.lines ?? []).map((line, index) => {
        const id = `extracted-${index}-${crypto.randomUUID()}`;
        if (line.source) lineEvidence[id] = { source: `${line.source.fileName} · original page ${line.source.page}`, quote: line.source.quote, revenueCode: line.revenueCode || "", citation: line.source, issues: line.issues };
        return ({
        id,
        provider: line.provider || "",
        providerType: "medical" as PipProviderType,
        dos: line.dos || "",
        pos: line.pos || "",
        cpt: line.cpt || "",
        modifier: line.modifier || "",
        description: line.description || "",
        units: Number(line.units) || 1,
        billed: Number(line.billed) || 0,
        dxPointer: "",
      }); });
      setExtractedEvidence(lineEvidence); setSourceRevision(value => value + 1);
      if (!extracted.length) {
        const message = payload.warning || "No billed service lines were found. Add or correct bill lines below.";
        setExtractionMessage(message);
        setLines([blankLine()]);
        toast.warning(message);
        return;
      }
      setLines(extracted);
      if (!advisoryOnly) setResult(reviewPipBills({ state, locality, pipLimit: asNumber(pipLimit), pipUsed: asNumber(pipUsed), dateOfLoss, emcStatus, cobStatus, lines: extracted }));
      const message = `Extracted ${extracted.length} bill line${extracted.length === 1 ? "" : "s"}; ${advisoryOnly ? "source evidence is ready for explicit Claude BI advice" : "a provisional PIP review is ready below"}. Review and correct every line before use.${intakeExclusions.length ? " Submitted source exclusions remain unresolved; evidence coverage is incomplete." : ""}${payload.warning ? ` Source warning: ${payload.warning}` : ""}`;
      setExtractionMessage(message);
      toast.success(message);
    } catch (error) {
      if (!extractionGate.current.current(token)) return;
      const message = error instanceof Error ? error.message : "Could not extract bill lines from this upload.";
      setExtractionError(true);
      setExtractionMessage(message);
      toast.error(message);
    } finally {
      if (extractionGate.current.current(token)) { extractionGate.current.finish(token); setExtracting(false); }
    }
  };

  const runReview = () => { clearPreviews(); setCorrespondence(current => ({ ...current, issued: false, issuedDate: "" })); setResult(reviewPipBills({ state, locality, pipLimit: asNumber(pipLimit), pipUsed: asNumber(pipUsed), dateOfLoss, emcStatus, cobStatus, lines })); };
  const documentInput = (): PipDocumentInput | null => result ? ({
    result, state, claimNumber, memberName, dateOfLoss, pipLimit: asNumber(pipLimit), pipUsed: asNumber(pipUsed), localityLabel: config.localities.find(item => item.value === locality)?.label || locality,
    correspondence, addLetterhead, addFooter,
  }) : null;
  const createPdf = (kind: PdfKind) => {
    const input = documentInput(); if (!input) return null;
    return kind === "payment" || kind === "exhaustion" ? renderPipPaymentLetter(input, kind === "exhaustion") : kind === "pip-log" ? renderPipLog(input) : renderPipEor(input, kind === "internal-eor");
  };
  const labels: Record<PdfKind, string> = { payment: "PIP Payment Letter", "provider-eor": "Explanation of Review (EOR)", "pip-log": "PIP Payment Log", exhaustion: "PIP Exhaustion Notice", "internal-eor": "Internal EOR" };
  const names: Record<PdfKind, string> = { payment: "PIP_Payment_Letter", "provider-eor": "PIP_EOR", "pip-log": "PIP_Payment_Log", exhaustion: "PIP_Exhaustion_Notice", "internal-eor": "Internal_EOR" };
  const filenameFor = (kind: PdfKind) => `${names[kind]}_${safeName(claimNumber)}.pdf`;
  const storePreview = (kind: PdfKind, value: PdfPreview) => {
    const old = previews[kind]?.url;
    if (old) { URL.revokeObjectURL(old); previewUrls.current.delete(old); }
    previewUrls.current.add(value.url); setPreviews(current => ({ ...current, [kind]: value }));
  };
  const build = (kind: PdfKind, download = false) => {
    if (!result?.lines.length || (kind === "exhaustion" && result.pipRemaining > 0.01)) return;
    try {
      setOutputError(""); const doc = createPdf(kind); if (!doc) return;
      const filename = filenameFor(kind); if (download) doc.save(filename);
      storePreview(kind, { title: labels[kind], filename, url: URL.createObjectURL(doc.output("blob")) });
    } catch (error) { if (["payment", "pip-log", "provider-eor"].includes(kind)) clearPreviews(); const message = error instanceof Error ? error.message : "Could not create this PDF."; setOutputError(message); toast.error(message); }
  };
  const buildPackage = async (download = false) => {
    if (!result?.lines.length || (download && buildingPackage)) return;
    const revision = outputRevision.current;
    setOutputError(""); if (download) setBuildingPackage(true);
    const created: PdfPreview[] = [];
    try {
      const kinds: PdfKind[] = ["payment", "pip-log", "provider-eor"];
      // Render all three before exposing any new package; a failure cannot silently omit a document.
      const documents = kinds.map(kind => ({ kind, doc: createPdf(kind)!, filename: filenameFor(kind) }));
      const zip = new JSZip();
      for (const item of documents) zip.file(item.filename, item.doc.output("arraybuffer"));
      const archive = download ? await zip.generateAsync({ type: "blob" }) : null;
      if (revision !== outputRevision.current) return;
      for (const item of documents) created.push({ title: labels[item.kind], filename: item.filename, url: URL.createObjectURL(item.doc.output("blob")) });
      kinds.forEach((kind, index) => storePreview(kind, created[index]!));
      if (archive) {
        const url = URL.createObjectURL(archive); previewUrls.current.add(url);
        const link = document.createElement("a"); link.href = url; link.download = `PIP_Review_Package_${safeName(claimNumber)}.zip`; link.click();
        setTimeout(() => { URL.revokeObjectURL(url); previewUrls.current.delete(url); }, 1000);
      }
    } catch (error) {
      if (revision !== outputRevision.current) return;
      created.forEach(value => { URL.revokeObjectURL(value.url); previewUrls.current.delete(value.url); });
      clearPreviews(); const message = error instanceof Error ? error.message : "Could not create all three PDFs."; setOutputError(message); toast.error(`PIP package failed: ${message}`);
    } finally { if (download) setBuildingPackage(false); }
  };
  // A successful extraction or rerun creates the complete draft set, never an optional EOR/log subset.
  useEffect(() => { if (result?.lines.length) void buildPackage(); }, [result]);
  const canGenerateExhaustion = Boolean(result?.lines.length && result.pipRemaining <= 0.01);

  return <div className="min-w-0 space-y-5 text-foreground" aria-label={advisoryOnly ? "Medical demand BI evidence workflow" : "PIP bill review workflow"}>
    <div className="rounded-lg border border-border bg-card p-4 text-card-foreground"><h2 className="text-lg font-semibold text-foreground">{advisoryOnly ? "Medical Demand · BI Evidence Review" : "PIP Bill Review"}</h2><p className="mt-1 text-sm text-muted-foreground">{advisoryOnly ? "Full demand, bills, injuries, prior history, mechanism and treatment. Claude-only advisory review; no PIP caps or unsupported settlement valuation." : "Five-step bill review, editable before calculation and document output."}</p>
      {advisoryOnly && <p className="mt-3 break-words text-xs text-muted-foreground"><span className="font-semibold text-foreground">Prepared by:</span> {effectiveHandler.name || "Name not provided"}{effectiveHandler.email ? ` · ${effectiveHandler.email}` : ""}</p>}
      {!advisoryOnly && <section className="mt-4 min-w-0 rounded border border-border bg-muted/30 p-3" aria-label="PIP document attribution">
        <p className="break-words text-sm"><span className="font-semibold">Prepared by:</span> {pipPreparedByText(correspondence.handlerName) || "Name not provided"}{pipPreparedByText(correspondence.handlerTitle) ? ` · ${pipPreparedByText(correspondence.handlerTitle)}` : ""}</p>
        <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
          <div className="min-w-0"><Label htmlFor="pip-letter-handlerName">Prepared by name</Label><Input id="pip-letter-handlerName" maxLength={PIP_PREPARED_BY_MAX_LENGTH} value={correspondence.handlerName} onChange={event => updateCorrespondence({ handlerName: event.target.value })} aria-describedby="pip-prepared-by-help" autoComplete="off" /></div>
          <div className="min-w-0"><Label htmlFor="pip-letter-handlerTitle">Prepared by title</Label><Input id="pip-letter-handlerTitle" maxLength={PIP_PREPARED_BY_MAX_LENGTH} value={correspondence.handlerTitle} onChange={event => updateCorrespondence({ handlerTitle: event.target.value })} aria-describedby="pip-prepared-by-help" autoComplete="off" /></div>
        </div>
        <p id="pip-prepared-by-help" className="mt-2 text-sm leading-6 text-muted-foreground">Enter the actual handler's name and title for every PIP output. This is document attribution, not a verified signature or proof of payment; it does not change your account or shared sign-offs. Edits stay for this visit through regeneration and Clear packet; switching account or handler preview resets them.</p>
        <Button type="button" variant="outline" size="sm" className="mt-2 h-auto whitespace-normal text-left" onClick={resetPreparedBy}>Use current handler name and title</Button>
      </section>}
    </div>
    <section className="rounded-lg border border-border bg-card p-4 text-card-foreground"><fieldset disabled={extracting} className="min-w-0"><div className="mb-3 flex items-center gap-2"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-xs font-bold text-background">1</span><h3 className="font-semibold">Claim setup</h3></div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{advisoryOnly ? <div><Label htmlFor="bi-jurisdiction">BI jurisdiction (state / territory)</Label><Input id="bi-jurisdiction" maxLength={60} value={biJurisdiction} onChange={event => { setBiJurisdiction(event.target.value); invalidateSources(); }} /></div> : <div><Label htmlFor="pip-state">State</Label><Select value={state} onValueChange={(value) => setState(value as PipState)}><SelectTrigger id="pip-state"><SelectValue /></SelectTrigger><SelectContent>{(["PA", "MD", "FL", "MA"] as PipState[]).map((value) => <SelectItem key={value} value={value}>{PIP_STATE_CONFIG[value].name}</SelectItem>)}</SelectContent></Select></div>}<div><Label htmlFor="pip-claim">Claim number</Label><Input id="pip-claim" value={claimNumber} onChange={(event) => setClaimNumber(event.target.value)} placeholder="XXX-1234-123456-123456" /></div><div><Label htmlFor="pip-member">Member name</Label><Input id="pip-member" value={memberName} onChange={(event) => setMemberName(event.target.value)} placeholder="Last, First" /></div><div><Label htmlFor="pip-dol">Date of loss</Label><Input id="pip-dol" type="date" value={dateOfLoss} onChange={(event) => setDateOfLoss(event.target.value)} /></div>{!advisoryOnly && <><div><Label htmlFor="pip-limit">PIP limit</Label><Input id="pip-limit" inputMode="decimal" value={pipLimit} onChange={(event) => setPipLimit(event.target.value)} /></div><div><Label htmlFor="pip-used">PIP used to date</Label><Input id="pip-used" inputMode="decimal" value={pipUsed} onChange={(event) => setPipUsed(event.target.value)} /></div></>}{!advisoryOnly && <div><Label htmlFor="pip-locality">Locality</Label><Select value={locality} onValueChange={setLocality}><SelectTrigger id="pip-locality"><SelectValue /></SelectTrigger><SelectContent>{config.localities.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent></Select></div>}{!advisoryOnly && state === "FL" && <div><Label htmlFor="pip-emc">EMC determination</Label><Select value={emcStatus} onValueChange={(value) => setEmcStatus(value as typeof emcStatus)}><SelectTrigger id="pip-emc"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="yes">Yes — full $10,000 PIP</SelectItem><SelectItem value="no">No — $2,500 limit</SelectItem><SelectItem value="unknown">Unknown / pending</SelectItem></SelectContent></Select></div>}{!advisoryOnly && state === "MA" && <div><Label htmlFor="pip-cob">Health-insurance coordination</Label><Select value={cobStatus} onValueChange={(value) => setCobStatus(value as typeof cobStatus)}><SelectTrigger id="pip-cob"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">No health insurance — full PIP</SelectItem><SelectItem value="primary">Health insurance primary above $2,000</SelectItem></SelectContent></Select></div>}</div>{!advisoryOnly && <p className="mt-3 border-l-2 border-muted-foreground/40 pl-3 text-xs leading-relaxed text-muted-foreground"><span className="font-semibold text-foreground">{config.name} · {config.statute}.</span> {config.notice}</p>}</fieldset></section>
    <section className="rounded-lg border border-border bg-card p-4 text-card-foreground" aria-busy={extracting || accepting}>
      <h3 className="mb-3 font-semibold">2. Upload the full demand, bills and medical records</h3>
      <input ref={fileInput} aria-label="PIP bill source files" className="hidden" type="file" accept=".pdf,.png,.jpg,.jpeg,.zip" multiple disabled={extracting || accepting} onChange={event => { if (event.target.files) void acceptFiles(event.target.files); event.target.value = ""; }} />
      <button type="button" disabled={extracting || accepting} onClick={() => fileInput.current?.click()} onDrop={event => { event.preventDefault(); void acceptFiles(event.dataTransfer.files); }} onDragOver={event => event.preventDefault()} className="w-full rounded-lg border border-dashed border-border bg-muted px-4 py-5 text-center text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">
        <Upload className="mx-auto h-5 w-5" aria-hidden="true" /><span className="mt-2 block text-sm font-semibold text-foreground">{accepting ? "Reading archive…" : "Choose or drop PIP bills"}</span><span className="mt-1 block text-sm">PDF, PNG, JPG, ZIP · Up to six source files · 50 MB per file · 100 MB total</span><span className="mt-2 block text-sm">Declared pages are attempted in bounded batches, including mixed text/scanned records. Explicit limits: 1,000 pages per source; 3,000 pages and 12 million extracted characters per combined packet. Coverage identifies unreadable, unsupported or unprocessed pages; no full-demand conclusion is implied. Claude bill advice: up to 1,000 lines and 50,000 characters of verified clinical chronology; larger context fails explicitly without subset advice.</span>
      </button>
      {files.length > 0 && <ul className="mt-3 space-y-2">{files.map((file, index) => <li key={`${file.name}-${index}`} className="flex min-w-0 items-center gap-2 rounded border border-border bg-background px-3 py-2 text-sm text-foreground"><FileText className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="min-w-0 flex-1 break-all">{file.name}</span><Button size="icon" variant="ghost" disabled={extracting || accepting} aria-label={`Remove ${file.name}`} onClick={() => { const next = files.filter((_, candidate) => candidate !== index); filesRef.current = next; setFiles(next); invalidateSources(); invalidateReview(); setExtractionMessage("Source removed. Extract the remaining packet or review manual lines."); }}><X className="h-4 w-4" aria-hidden="true" /></Button></li>)}</ul>}
      <div className="mt-3 flex flex-wrap gap-2"><Button onClick={extractBills} disabled={!files.length || extracting || accepting} variant="outline">{extracting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}{extracting ? "Extracting bills…" : extractionError ? "Retry extraction" : "Extract uploaded bills"}</Button><Button onClick={clearPacket} variant="ghost">Clear packet and results</Button></div>
      {extractionMessage && <p role="status" aria-live="polite" className={`mt-3 rounded border px-3 py-2 text-sm leading-6 ${extractionError ? "border-destructive text-foreground" : "border-border bg-muted text-muted-foreground"}`}>{extractionMessage}</p>}
      <p className="mt-2 text-sm leading-6 text-muted-foreground">Extraction is a convenience. Review every editable line below before using an output. Clear discards the queued packet, editable lines and previews; claim setup is retained.</p>
    </section>
    <section className="rounded-lg border border-border bg-card p-4 text-card-foreground">
      <h3 className="mb-3 font-semibold">3. Review editable bill lines</h3>
      <PipBillLineEditor lines={lines} disabled={extracting || accepting} onChange={updateLine} onRemove={removeLine} onAdd={addLine} />
      {!advisoryOnly && <div className="mt-4"><Button onClick={runReview} disabled={extracting || accepting || !lines.some(line => line.cpt.trim() || line.billed > 0)}><CheckCircle className="h-4 w-4" aria-hidden="true" />Run PIP bill review</Button></div>}
      {!advisoryOnly && !result && <p role="status" className="mt-3 text-sm leading-6 text-muted-foreground">{lines.some(line => line.cpt.trim() || line.billed > 0) ? "Run the review after any changes to refresh calculations and document availability." : "No bill lines reviewed yet. Extract a packet or enter a service code / billed amount."}</p>}
    </section>
    {!advisoryOnly && <PipCorrespondenceEditor value={correspondence} onChange={updateCorrespondence} />}
    <PipMedicalAdvicePanel input={{ state, locality, pipLimit: asNumber(pipLimit), pipUsed: asNumber(pipUsed), dateOfLoss, emcStatus, cobStatus, lines }} mode={advisoryOnly ? "BI" : "PIP"} jurisdiction={advisoryOnly ? biJurisdiction : state} disabled={extracting || accepting} demandEvidence={demandEvidence} extractedEvidence={extractedEvidence} sourceContextKey={`${sourceRevision}:${handlerIdentityKey}:${claimNumber}:${memberName}`} onAdviceChange={onAdviceChange} />
    {!advisoryOnly && result && <><section className="rounded-lg border border-border bg-card p-4 text-card-foreground"><div className="mb-3 flex items-center gap-2"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-xs font-bold text-background">4</span><h3 className="font-semibold">Bill review results</h3></div><div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><div className="rounded border p-3"><p className="text-[11px] text-muted-foreground">Total billed</p><p className="font-semibold">{money(result.totalBilled)}</p></div><div className="rounded border p-3"><p className="text-[11px] text-muted-foreground">Total allowed</p><p className="font-semibold">{money(result.totalAllowed)}</p></div><div className="rounded border p-3"><p className="text-[11px] text-muted-foreground">Reduced / denied</p><p className="font-semibold">{money(result.totalReduced)}</p></div><div className="rounded border p-3"><p className="text-[11px] text-muted-foreground">PIP remaining</p><p className="font-semibold">{money(result.pipRemaining)}</p></div></div><div className="mt-4 overflow-x-auto rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" tabIndex={0} role="region" aria-label="PIP calculation details; scroll horizontally on small screens"><table className="min-w-[850px] w-full text-sm"><caption className="pb-2 text-left text-sm text-muted-foreground">Provisional line-by-line calculation. Edit the source lines above and rerun to update. Clinical/range advice is provided separately by Claude; this is not a payment ledger.</caption><thead className="border-b text-left text-muted-foreground"><tr><th className="pb-2">Provider</th><th className="pb-2">DOS</th><th className="pb-2">CPT</th><th className="pb-2 text-right">Billed</th><th className="pb-2 text-right">Schedule</th><th className="pb-2 text-right">Allowed</th><th className="pb-2">Status</th><th className="pb-2">Reason</th></tr></thead><tbody>{result.lines.map((line) => <tr key={line.id} className="border-b border-border/60 align-top"><td className="py-2 pr-2">{line.provider || "—"}</td><td className="py-2 pr-2">{line.dos || "—"}</td><td className="py-2 pr-2 font-mono">{line.cpt || "—"}</td><td className="py-2 pr-2 text-right">{money(line.billed)}</td><td className="py-2 pr-2 text-right">{line.scheduleCap === null ? "—" : money(line.scheduleCap)}</td><td className="py-2 pr-2 text-right font-medium">{money(line.allowed)}</td><td className="py-2 pr-2"><span className="rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase">{line.status}</span></td><td className="py-2 text-muted-foreground">{line.reason}</td></tr>)}</tbody></table></div>{result.flags.length > 0 && <div className="mt-4 space-y-2"><h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Flags and notices</h4>{result.flags.map((flag, index) => <div key={`${flag.title}-${index}`} className="flex gap-2 rounded border p-3"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" /><div><p className="text-xs font-semibold">{flag.title}</p><p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{flag.detail}</p></div></div>)}</div>}</section>
    <section className="rounded-lg border border-border bg-card p-4 text-card-foreground">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="font-semibold">5. PIP review package · all 3 documents</h3><p className="mt-1 text-sm text-muted-foreground">Payment letter + PIP Payment Log + detailed EOR. Every package contains all three.</p></div>
        <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={buildingPackage} onClick={() => void buildPackage()}><Eye className="h-4 w-4" />Preview all 3</Button><Button disabled={buildingPackage} onClick={() => void buildPackage(true)}><Download className="h-4 w-4" />{buildingPackage ? "Building package…" : "Download all 3 (ZIP)"}</Button></div>
      </div>
      <p className="mb-4 text-sm leading-6 text-muted-foreground">No payment or letter is sent. PAID in the line tables means the proposed review allocation unless you confirm actual issuance above. EOR is landscape; payment log and letter are portrait. Colored logo only, black/gray content, complete lines and footer-safe page breaks.</p>
      {outputError && <p role="alert" className="mb-3 rounded border border-destructive p-3 text-sm">PDF creation failed: {outputError} No incomplete package is available. Retry Preview all 3.</p>}
      <div className="grid gap-4 xl:grid-cols-2">
        {(["payment", "pip-log", "provider-eor"] as PdfKind[]).map(kind => <div key={kind} className="min-w-0 rounded border p-3"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold">{labels[kind]}</h4><Button size="sm" variant="outline" onClick={() => build(kind, true)}><Download className="h-3.5 w-3.5" />Download PDF</Button></div><PdfOutput value={previews[kind]} emptyText="Preview all 3 to refresh the complete package after correspondence edits." /></div>)}
      </div>
      <details className="mt-4 rounded border p-3"><summary className="cursor-pointer text-sm font-semibold">Additional outputs · exhaustion notice and internal EOR</summary><p className="my-3 text-sm text-muted-foreground">These are separate extras; they never replace any of the three package documents. The payment letter includes the correct exhaustion or proposed-exhaustion wording when the remaining allocation is zero.</p><div className="grid gap-4 xl:grid-cols-2">{(["exhaustion", "internal-eor"] as PdfKind[]).map(kind => <div key={kind} className="min-w-0 rounded border p-3"><h4 className="mb-2 text-sm font-semibold">{kind === "exhaustion" ? "PIP exhaustion letter" : labels[kind]}</h4><div className="mb-3 flex gap-2"><Button size="sm" variant="outline" disabled={kind === "exhaustion" && !canGenerateExhaustion} onClick={() => build(kind)}><Eye className="h-3.5 w-3.5" />Preview</Button><Button size="sm" variant="outline" disabled={kind === "exhaustion" && !canGenerateExhaustion} onClick={() => build(kind, true)}><Download className="h-3.5 w-3.5" />Download PDF</Button></div><PdfOutput value={previews[kind]} emptyText={kind === "exhaustion" && !canGenerateExhaustion ? "Unavailable: the remaining PIP allocation is above $0.00. Do not alter payment facts to enable an exhaustion notice." : "Preview this additional output."} /></div>)}</div></details>
    </section></>}
  </div>;
}
