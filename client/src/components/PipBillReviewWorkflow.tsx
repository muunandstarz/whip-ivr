import React, { useEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import { jsPDF } from "jspdf";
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
import PipMedicalAdvicePanel from "@/components/PipMedicalAdvicePanel";
import { createMedicalRequestGate, mergePipUploadQueue, MEDICAL_UPLOAD_MAX_BYTES, PIP_UPLOAD_MAX_FILES } from "@/lib/medicalReviewWorkflow";
import {
  defaultPipLimit, money, parsePipMoney, PIP_STATE_CONFIG, reviewPipBills,
  type PipBillLine, type PipProviderType, type PipReviewResult, type PipState,
} from "@/lib/pipBillReviewRules";

type PdfKind = "payment" | "exhaustion" | "provider-eor" | "internal-eor" | "pip-log";
type PdfPreview = { title: string; filename: string; url: string };

type Props = { addLetterhead: (doc: jsPDF) => number; addFooter: (doc: jsPDF) => void };

const today = () => new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
const safeName = (value: string) => value.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "PIP";
const blankLine = (): PipBillLine => ({
  id: crypto.randomUUID(), provider: "", providerType: "medical", dos: "", pos: "", cpt: "", modifier: "", units: 1, billed: 0, dxPointer: "",
});
const asNumber = (value: string) => Number(value.replace(/[^0-9.-]/g, "")) || 0;

function PdfOutput({ value, emptyText }: { value?: PdfPreview; emptyText: string }) {
  if (!value) return <p className="text-xs text-muted-foreground">{emptyText}</p>;
  return <div className="space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 break-words text-sm font-medium">{value.title}</span><div className="flex shrink-0 gap-3 text-xs"><a href={value.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">Open</a><a href={value.url} download={value.filename} className="underline underline-offset-2">Download</a></div></div><iframe key={value.url} title={value.title} src={value.url} className="h-[360px] w-full rounded border border-border bg-background sm:h-[520px]" /></div>;
}

export default function PipBillReviewWorkflow({ addLetterhead, addFooter }: Props) {
  const { user } = useAuth();
  const { impersonating } = useImpersonation();
  const { data: handlers } = trpc.handlers.list.useQuery();
  const fileInput = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<PipState>("PA");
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
  const [lines, setLines] = useState<PipBillLine[]>([blankLine()]);
  const [result, setResult] = useState<PipReviewResult | null>(null);
  const [previews, setPreviews] = useState<Partial<Record<PdfKind, PdfPreview>>>({});
  const previewUrls = useRef(new Set<string>());
  const extractionGate = useRef(createMedicalRequestGate());
  const intakeGate = useRef(createMedicalRequestGate());
  const [accepting, setAccepting] = useState(false);
  const [extractionError, setExtractionError] = useState(false);
  const [paymentProvider, setPaymentProvider] = useState("");
  const [outputError, setOutputError] = useState("");
  const filesRef = useRef(files);
  filesRef.current = files;

  const config = PIP_STATE_CONFIG[state];
  const effectiveHandler = useMemo(() => {
    if (impersonating) return { name: impersonating.name, email: impersonating.email || "", title: "Claims Handler" };
    const linked = user?.handlerProfileId ? handlers?.find((handler) => handler.id === user.handlerProfileId) : null;
    return { name: linked?.name || user?.name || user?.email || "Assigned Claims Handler", email: linked?.email || user?.email || "", title: "Claims Handler" };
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
    setPreviews({});
    setOutputError("");
  };
  const invalidateReview = () => { setResult(null); clearPreviews(); };
  useEffect(() => { invalidateReview(); }, [state, locality, pipLimit, pipUsed, dateOfLoss, emcStatus, cobStatus, claimNumber, memberName, effectiveHandler.name, effectiveHandler.email]);
  useEffect(() => () => {
    extractionGate.current.invalidate();
    intakeGate.current.invalidate();
    previewUrls.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const updateLine = (id: string, patch: Partial<PipBillLine>) => { setLines((current) => current.map((line) => line.id === id ? { ...line, ...patch } : line)); invalidateReview(); };
  const removeLine = (id: string) => { setLines((current) => current.length === 1 ? [blankLine()] : current.filter((line) => line.id !== id)); invalidateReview(); };
  const addLine = () => {
    setLines(current => {
      const prior = current[current.length - 1];
      return [...current, { ...blankLine(), provider: prior?.provider || "", providerType: prior?.providerType || "medical", dos: prior?.dos || "", pos: prior?.pos || "" }];
    });
    invalidateReview();
  };
  const clearPacket = () => {
    extractionGate.current.invalidate(); intakeGate.current.invalidate();
    setExtracting(false); setAccepting(false); setFiles([]); filesRef.current = [];
    setLines([blankLine()]); invalidateReview(); setExtractionMessage(""); setExtractionError(false);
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
            if (!/\.(pdf|png|jpe?g)$/.test(lower)) continue;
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
    setExtractionError(warnings.length > 0);
    setExtractionMessage(`${merged.added ? `Added ${merged.added} source file${merged.added === 1 ? "" : "s"}. Ready to extract. Files are analyzed in memory and are not saved to document storage.` : "No new supported files were added."} ${warnings.join(" ")}`.trim());
    if (merged.added) invalidateReview();
    intakeGate.current.finish(token); setAccepting(false);
  };

  const extractBills = async () => {
    if (!files.length || accepting) return;
    const token = extractionGate.current.begin();
    if (token === null) return;
    setExtracting(true);
    setExtractionError(false); invalidateReview();
    setExtractionMessage(`Reading ${files.length} source file${files.length === 1 ? "" : "s"}… No bill lines are confirmed until the response is reviewed.`);
    try {
      const body = new FormData();
      body.append("state", state);
      files.forEach((file) => body.append("files", file));
      const response = await fetch("/api/pip-bill-review/extract", { method: "POST", body });
      const payload = await response.json().catch(() => ({})) as {
        lines?: Array<Partial<PipBillLine>>;
        warning?: string;
        error?: string;
      };
      if (!extractionGate.current.current(token)) return;
      if (!response.ok) throw new Error(payload.error || "Could not extract bill lines from this upload.");
      const extracted = (payload.lines ?? []).map((line, index) => ({
        id: `extracted-${index}-${crypto.randomUUID()}`,
        provider: line.provider || "",
        providerType: "medical" as PipProviderType,
        dos: line.dos || "",
        pos: line.pos || "",
        cpt: line.cpt || "",
        modifier: line.modifier || "",
        units: Number(line.units) || 1,
        billed: Number(line.billed) || 0,
        dxPointer: "",
      }));
      if (!extracted.length) {
        const message = payload.warning || "No billed service lines were found. Add or correct bill lines below.";
        setExtractionMessage(message);
        toast.warning(message);
        return;
      }
      setLines(extracted);
      setResult(reviewPipBills({ state, locality, pipLimit: asNumber(pipLimit), pipUsed: asNumber(pipUsed), dateOfLoss, emcStatus, cobStatus, lines: extracted }));
      const message = `Extracted ${extracted.length} bill line${extracted.length === 1 ? "" : "s"}; a provisional PIP review is ready below. Review and correct every line before creating documents.${payload.warning ? ` Source warning: ${payload.warning}` : ""}`;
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

  const runReview = () => { clearPreviews(); setResult(reviewPipBills({ state, locality, pipLimit: asNumber(pipLimit), pipUsed: asNumber(pipUsed), dateOfLoss, emcStatus, cobStatus, lines })); };
  const bodyWidth = (doc: jsPDF) => doc.internal.pageSize.getWidth() - 84;
  const metadata = () => ({ claim: claimNumber || "[Claim Number]", member: memberName || "[Member]", dol: dateOfLoss || "[DOL]" });

  const drawMeta = (doc: jsPDF, y: number, landscape = false) => {
    const meta = metadata(); const x = 42; const pageW = doc.internal.pageSize.getWidth();
    const fields = landscape
      ? [{ label: "Claim number", value: meta.claim }, { label: "Member", value: meta.member }, { label: "Date of loss", value: meta.dol }, { label: "PIP limit", value: money(asNumber(pipLimit)) }]
      : [{ label: "Claim number", value: meta.claim }, { label: "Member", value: meta.member }, { label: "Date of loss", value: meta.dol }];
    const fieldW = (pageW - 84) / fields.length;
    fields.forEach((field, index) => {
      const left = x + fieldW * index;
      doc.setFillColor(248, 248, 248); doc.setDrawColor(224, 224, 224); doc.rect(left, y, fieldW, 30, "FD");
      doc.setFont("helvetica", "bold"); doc.setFontSize(6.5); doc.setTextColor(105); doc.text(field.label.toUpperCase(), left + 7, y + 10);
      doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(35); doc.text(String(field.value).slice(0, 40), left + 7, y + 22);
    });
    return y + 42;
  };
  const footerAllPages = (doc: jsPDF) => { const count = doc.getNumberOfPages(); for (let page = 1; page <= count; page++) { doc.setPage(page); addFooter(doc); doc.setFontSize(7); doc.setTextColor(100); doc.text(`Page ${page} of ${count} · ${config.statute}`, doc.internal.pageSize.getWidth() - 42, doc.internal.pageSize.getHeight() - 32, { align: "right" }); } };
  const createPdf = (kind: PdfKind, provider?: string) => {
    if (!result) return null;
    const landscape = kind === "pip-log";
    const doc = new jsPDF({ unit: "pt", format: "letter", orientation: landscape ? "landscape" : "portrait" });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 42;
    const heading = kind === "payment" ? "PIP PAYMENT DETERMINATION" : kind === "exhaustion" ? "PIP BENEFITS EXHAUSTION NOTICE" : kind === "pip-log" ? "PIP PAYMENT LOG" : "EXPLANATION OF REVIEW";
    const displayLines = provider ? result.lines.filter((line) => (line.provider.trim() || "Unknown Provider") === provider) : result.lines;

    const startDocument = () => {
      let y = addLetterhead(doc);
      doc.setTextColor(25, 25, 25); doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.text(heading, margin, y);
      if (kind === "internal-eor") {
        doc.setFontSize(7.5); doc.setTextColor(90); doc.text("INTERNAL REVIEW — DO NOT DISTRIBUTE", pageW - margin, y, { align: "right" });
      }
      doc.setDrawColor(185, 185, 185); doc.setLineWidth(0.5); doc.line(margin, y + 9, pageW - margin, y + 9); doc.setLineWidth(0.2);
      doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(80); doc.text(today(), margin, y + 25);
      return drawMeta(doc, y + 39, landscape);
    };
    const drawTotals = (y: number) => {
      const totalFields = [
        { label: "TOTAL BILLED", value: money(result.totalBilled) },
        { label: "TOTAL ALLOWED", value: money(result.totalAllowed) },
        { label: "PIP REMAINING", value: money(result.pipRemaining) },
      ];
      const totalW = (pageW - margin * 2) / totalFields.length;
      totalFields.forEach((field, index) => {
        const x = margin + totalW * index;
        doc.setFillColor(246, 246, 246); doc.setDrawColor(224, 224, 224); doc.rect(x, y, totalW, 32, "FD");
        doc.setFont("helvetica", "bold"); doc.setFontSize(6.5); doc.setTextColor(105); doc.text(field.label, x + 8, y + 11);
        doc.setFontSize(10); doc.setTextColor(30); doc.text(field.value, x + 8, y + 24);
      });
      return y + 45;
    };

    let y = startDocument();
    if (kind === "payment" || kind === "exhaustion") {
      const billed = displayLines.reduce((sum, line) => sum + line.billed, 0);
      const allowed = displayLines.reduce((sum, line) => sum + line.allowed, 0);
      const isExhaustion = kind === "exhaustion";
      const recipient = isExhaustion ? memberName || "[Member / Representative]" : provider || "Provider";
      doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(40); doc.text("TO", margin, y);
      doc.setFont("helvetica", "normal"); doc.setFontSize(10.5); doc.text(recipient, margin, y + 16); y += 38;
      const paymentSentence = allowed > 0
        ? `Payment of ${money(allowed)} is being processed under separate cover. A line-by-line Explanation of Review accompanies this determination.`
        : "No payment is issued with this determination. A line-by-line Explanation of Review accompanies this notice.";
      const paymentParagraphs = [
        `Whip Claims Management completed its review of the bills submitted by your office under Personal Injury Protection coverage. ${config.letterClause}`,
        `Bills reviewed: ${displayLines.length} line item${displayLines.length === 1 ? "" : "s"}
Total billed: ${money(billed)}
Total allowed: ${money(allowed)}
Total reduction: ${money(billed - allowed)}`,
        paymentSentence,
        config.paymentInFullClause,
        "For questions about this determination, please contact the assigned claims handler below.",
      ];
      const exhaustionParagraphs = [
        `This letter confirms that the Personal Injury Protection benefits available for the above-referenced claim are fully exhausted as of ${today()}. No additional PIP benefit remains available for payment under this claim, subject to applicable coverage and claim facts.`,
        `PIP benefit limit: ${money(asNumber(pipLimit))}
PIP paid before this review: ${money(asNumber(pipUsed))}
Payment applied in this review: ${money(result.totalAllowed)}
Total PIP benefits applied: ${money(Math.min(asNumber(pipLimit), asNumber(pipUsed) + result.totalAllowed))}
Remaining available PIP: ${money(result.pipRemaining)}`,
        state === "PA"
          ? "This notice concerns first-party medical benefits. Ongoing medical expenses may be submitted to any applicable health insurer, consistent with the claimant's coverage and applicable law."
          : state === "FL"
            ? "This notice concerns Florida personal injury protection benefits. It does not determine or waive any separate claim, coverage, or legal right."
            : state === "MA"
              ? "This notice concerns Massachusetts personal injury protection benefits and does not determine any separate health-insurance, liability, or workers' compensation coverage."
              : "This notice concerns Maryland personal injury protection benefits and does not determine any separate health-insurance or liability coverage.",
        "Please retain this notice with the claim records. For questions regarding the exhaustion calculation, contact the assigned claims handler below.",
      ];
      const paragraphs = isExhaustion ? exhaustionParagraphs : paymentParagraphs;
      doc.setFont("helvetica", "normal"); doc.setFontSize(10.5); doc.setTextColor(40);
      paragraphs.forEach((paragraph) => {
        const text = doc.splitTextToSize(paragraph, bodyWidth(doc)) as string[];
        // Preserve wording and typography, but never print a paragraph through
        // the footer or lose a long approved clause on small printable space.
        text.forEach((line) => {
          if (y + 14.5 > pageH - 82) { doc.addPage(); y = startDocument(); doc.setFont("helvetica", "normal"); doc.setFontSize(10.5); doc.setTextColor(40); }
          doc.text(line, margin, y, { lineHeightFactor: 1.38 }); y += 14.5;
        });
        y += 13;
      });
      if (y + 108 > pageH - 62) { doc.addPage(); y = startDocument(); }
      doc.setDrawColor(205, 205, 205); doc.line(margin, y + 3, margin + 175, y + 3); y += 22;
      doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.text("Sincerely,", margin, y); y += 30;
      doc.setFont("helvetica", "bold"); doc.text(effectiveHandler.name, margin, y); y += 14;
      doc.setFont("helvetica", "normal"); doc.text(effectiveHandler.title, margin, y); if (effectiveHandler.email) { y += 14; doc.text(effectiveHandler.email, margin, y); }
    } else if (landscape) {
      y = drawTotals(y);
      const columns = [
        { label: "DOS", x: margin, w: 66 }, { label: "PROVIDER", x: margin + 66, w: 135 }, { label: "CPT / HCPCS", x: margin + 201, w: 74 }, { label: "UNITS", x: margin + 275, w: 43 }, { label: "BILLED", x: margin + 318, w: 65 }, { label: "PAID", x: margin + 383, w: 65 }, { label: "NOT PAID", x: margin + 448, w: 75 }, { label: "NOTES", x: margin + 523, w: pageW - margin - (margin + 523) },
      ];
      const drawHeader = () => { doc.setFillColor(48, 48, 48); doc.rect(margin, y, pageW - margin * 2, 18, "F"); doc.setFont("helvetica", "bold"); doc.setFontSize(7); doc.setTextColor(255); columns.forEach((column) => doc.text(column.label, column.x + 5, y + 12)); y += 18; };
      const pageBreak = () => { if (y < pageH - 70) return; doc.addPage(); y = startDocument(); y = drawTotals(y); drawHeader(); };
      drawHeader();
      displayLines.forEach((line, index) => {
        pageBreak(); const rowH = 27;
        if (index % 2 === 0) { doc.setFillColor(249, 249, 249); doc.rect(margin, y, pageW - margin * 2, rowH, "F"); }
        doc.setFont("helvetica", "normal"); doc.setFontSize(7.4); doc.setTextColor(42);
        const cells = [line.dos || "—", (line.provider || "—").slice(0, 25), line.cpt || "—", String(line.units), money(line.billed), money(line.allowed), money(line.billed - line.allowed), line.status === "allowed" ? "Paid — see EOR" : line.status === "partial" ? "Reduced — see EOR" : "Denied — see EOR"];
        columns.forEach((column, columnIndex) => doc.text(cells[columnIndex]!, column.x + 5, y + 16)); y += rowH;
      });
    } else {
      y = drawTotals(y);
      const columns = [
        { label: "DOS", x: margin, w: 68 }, { label: "CPT / HCPCS", x: margin + 68, w: 82 }, { label: "BILLED", x: margin + 150, w: 63 }, { label: "ALLOWED", x: margin + 213, w: 66 }, { label: "STATUS", x: margin + 279, w: 65 }, { label: "REASON", x: margin + 344, w: pageW - margin - (margin + 344) },
      ];
      const drawHeader = () => { doc.setFillColor(48, 48, 48); doc.rect(margin, y, pageW - margin * 2, 18, "F"); doc.setFont("helvetica", "bold"); doc.setFontSize(7); doc.setTextColor(255); columns.forEach((column) => doc.text(column.label, column.x + 5, y + 12)); y += 18; };
      const pageBreak = (rowH: number) => { if (y + rowH < pageH - 62) return; doc.addPage(); y = startDocument(); y = drawTotals(y); drawHeader(); };
      drawHeader();
      displayLines.forEach((line, index) => {
        const reasonLines = doc.splitTextToSize(line.reason, columns[5]!.w - 10).slice(0, 3);
        const rowH = Math.max(29, reasonLines.length * 8.5 + 12); pageBreak(rowH);
        if (index % 2 === 0) { doc.setFillColor(249, 249, 249); doc.rect(margin, y, pageW - margin * 2, rowH, "F"); }
        doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(42);
        doc.text(line.dos || "—", columns[0]!.x + 5, y + 15); doc.setFont("helvetica", "bold"); doc.text(line.cpt || "—", columns[1]!.x + 5, y + 15); doc.setFont("helvetica", "normal");
        doc.text(money(line.billed), columns[2]!.x + 5, y + 15); doc.text(money(line.allowed), columns[3]!.x + 5, y + 15); doc.setFont("helvetica", "bold"); doc.text(line.status.toUpperCase(), columns[4]!.x + 5, y + 15); doc.setFont("helvetica", "normal"); doc.text(reasonLines, columns[5]!.x + 5, y + 12, { lineHeightFactor: 1.2 }); y += rowH;
      });
      if (kind === "internal-eor" && result.flags.length) {
        const addNotesHeading = () => { doc.setDrawColor(185, 185, 185); doc.line(margin, y + 7, pageW - margin, y + 7); y += 24; doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(30); doc.text("Internal review notes", margin, y); y += 17; };
        if (y + 70 > pageH - 62) { doc.addPage(); y = startDocument(); } addNotesHeading();
        result.flags.forEach((flag) => {
          const detail = doc.splitTextToSize(flag.detail, bodyWidth(doc) - 14);
          const noteH = detail.length * 9 + 24;
          if (y + noteH > pageH - 62) { doc.addPage(); y = startDocument(); addNotesHeading(); }
          doc.setFont("helvetica", "bold"); doc.setFontSize(8.5); doc.text(`• ${flag.title}`, margin, y); y += 12;
          doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(72); doc.text(detail, margin + 12, y, { lineHeightFactor: 1.25 }); y += detail.length * 9 + 10;
        });
      }
    }
    footerAllPages(doc);
    return doc;
  };
  const storePreview = (kind: PdfKind, value: PdfPreview) => {
    const old = previews[kind]?.url;
    if (old) { URL.revokeObjectURL(old); previewUrls.current.delete(old); }
    previewUrls.current.add(value.url);
    setPreviews(current => ({ ...current, [kind]: value }));
  };
  const build = (kind: PdfKind, download = false) => {
    if (!result?.lines.length || (kind === "exhaustion" && result.pipRemaining > 0.01)) return;
    setOutputError("");
    try {
      if (kind === "payment") {
        const selectedProvider = result.providerSummaries.some(summary => summary.provider === paymentProvider) ? paymentProvider : result.providerSummaries[0]?.provider;
        const summaries = download ? result.providerSummaries : result.providerSummaries.filter(summary => summary.provider === selectedProvider);
        summaries.forEach((summary, index) => {
          const doc = createPdf("payment", summary.provider); if (!doc) return;
          const filename = `PIP_Payment_Letter_${safeName(claimNumber)}_${safeName(summary.provider)}.pdf`;
          if (download) doc.save(filename);
          if (index === 0) storePreview("payment", { title: `Payment Letter — ${summary.provider}`, filename, url: URL.createObjectURL(doc.output("blob")) });
        });
      } else {
        const doc = createPdf(kind); if (!doc) return;
        const label = kind === "exhaustion" ? "PIP Exhaustion Notice" : kind === "provider-eor" ? "Provider EOR" : kind === "internal-eor" ? "Internal EOR" : "Attorney PIP Log";
        const filename = `${kind === "exhaustion" ? "PIP_Exhaustion_Notice" : kind === "provider-eor" ? "Provider_EOR" : kind === "internal-eor" ? "Internal_EOR" : "PIP_Log"}_${safeName(claimNumber)}.pdf`;
        if (download) doc.save(filename);
        storePreview(kind, { title: label, filename, url: URL.createObjectURL(doc.output("blob")) });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not create this PDF. Retry the output action.";
      setOutputError(message); toast.error(message);
    }
  };
  const canGenerateExhaustion = Boolean(result?.lines.length && result.pipRemaining <= 0.01);
  const generateAll = () => {
    (["payment", "provider-eor", "internal-eor", "pip-log"] as PdfKind[]).forEach((kind) => build(kind, true));
    if (canGenerateExhaustion) build("exhaustion", true);
    else toast.info("Exhaustion notice omitted: the reviewed PIP balance has not reached $0.00. Check each output before using it.");
  };

  return <div className="min-w-0 space-y-5 text-foreground" aria-label="PIP bill review workflow">
    <div className="rounded-lg border border-border bg-card p-4 text-card-foreground"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-semibold text-foreground">PIP Bill Review</h2><p className="mt-1 text-sm text-muted-foreground">Five-step bill review, editable before calculation and document output.</p></div><div className="rounded border bg-muted/30 px-3 py-2 text-xs text-muted-foreground"><span className="font-semibold text-foreground">Prepared by:</span> {effectiveHandler.name}{effectiveHandler.email ? ` · ${effectiveHandler.email}` : ""}</div></div></div>
    <section className="rounded-lg border border-border bg-card p-4 text-card-foreground"><fieldset disabled={extracting} className="min-w-0"><div className="mb-3 flex items-center gap-2"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-xs font-bold text-background">1</span><h3 className="font-semibold">Claim setup</h3></div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><div><Label htmlFor="pip-state">State</Label><Select value={state} onValueChange={(value) => setState(value as PipState)}><SelectTrigger id="pip-state"><SelectValue /></SelectTrigger><SelectContent>{(["PA", "MD", "FL", "MA"] as PipState[]).map((value) => <SelectItem key={value} value={value}>{PIP_STATE_CONFIG[value].name}</SelectItem>)}</SelectContent></Select></div><div><Label htmlFor="pip-claim">Claim number</Label><Input id="pip-claim" value={claimNumber} onChange={(event) => setClaimNumber(event.target.value)} placeholder="WH-2026-XXXX" /></div><div><Label htmlFor="pip-member">Member name</Label><Input id="pip-member" value={memberName} onChange={(event) => setMemberName(event.target.value)} placeholder="Last, First" /></div><div><Label htmlFor="pip-dol">Date of loss</Label><Input id="pip-dol" type="date" value={dateOfLoss} onChange={(event) => setDateOfLoss(event.target.value)} /></div><div><Label htmlFor="pip-limit">PIP limit</Label><Input id="pip-limit" inputMode="decimal" value={pipLimit} onChange={(event) => setPipLimit(event.target.value)} /></div><div><Label htmlFor="pip-used">PIP used to date</Label><Input id="pip-used" inputMode="decimal" value={pipUsed} onChange={(event) => setPipUsed(event.target.value)} /></div><div><Label htmlFor="pip-locality">Locality</Label><Select value={locality} onValueChange={setLocality}><SelectTrigger id="pip-locality"><SelectValue /></SelectTrigger><SelectContent>{config.localities.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent></Select></div>{state === "FL" && <div><Label htmlFor="pip-emc">EMC determination</Label><Select value={emcStatus} onValueChange={(value) => setEmcStatus(value as typeof emcStatus)}><SelectTrigger id="pip-emc"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="yes">Yes — full $10,000 PIP</SelectItem><SelectItem value="no">No — $2,500 limit</SelectItem><SelectItem value="unknown">Unknown / pending</SelectItem></SelectContent></Select></div>}{state === "MA" && <div><Label htmlFor="pip-cob">Health-insurance coordination</Label><Select value={cobStatus} onValueChange={(value) => setCobStatus(value as typeof cobStatus)}><SelectTrigger id="pip-cob"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">No health insurance — full PIP</SelectItem><SelectItem value="primary">Health insurance primary above $2,000</SelectItem></SelectContent></Select></div>}</div><p className="mt-3 border-l-2 border-muted-foreground/40 pl-3 text-xs leading-relaxed text-muted-foreground"><span className="font-semibold text-foreground">{config.name} · {config.statute}.</span> {config.notice}</p></fieldset></section>
    <section className="rounded-lg border border-border bg-card p-4 text-card-foreground" aria-busy={extracting || accepting}>
      <h3 className="mb-3 font-semibold">2. Upload bills</h3>
      <input ref={fileInput} aria-label="PIP bill source files" className="hidden" type="file" accept=".pdf,.png,.jpg,.jpeg,.zip" multiple disabled={extracting || accepting} onChange={event => { if (event.target.files) void acceptFiles(event.target.files); event.target.value = ""; }} />
      <button type="button" disabled={extracting || accepting} onClick={() => fileInput.current?.click()} onDrop={event => { event.preventDefault(); void acceptFiles(event.dataTransfer.files); }} onDragOver={event => event.preventDefault()} className="w-full rounded-lg border border-dashed border-border bg-muted px-4 py-5 text-center text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">
        <Upload className="mx-auto h-5 w-5" aria-hidden="true" /><span className="mt-2 block text-sm font-semibold text-foreground">{accepting ? "Reading archive…" : "Choose or drop PIP bills"}</span><span className="mt-1 block text-sm">PDF, PNG, JPG, ZIP · Up to six source files · 50 MB per file</span><span className="mt-2 block text-sm">PDF text extraction is limited to the first 12 pages; scan fallback to the first 8. Split long packets and verify all bill lines manually.</span>
      </button>
      {files.length > 0 && <ul className="mt-3 space-y-2">{files.map((file, index) => <li key={`${file.name}-${index}`} className="flex min-w-0 items-center gap-2 rounded border border-border bg-background px-3 py-2 text-sm text-foreground"><FileText className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="min-w-0 flex-1 break-all">{file.name}</span><Button size="icon" variant="ghost" disabled={extracting || accepting} aria-label={`Remove ${file.name}`} onClick={() => { const next = files.filter((_, candidate) => candidate !== index); filesRef.current = next; setFiles(next); invalidateReview(); setExtractionMessage("Source removed. Extract the remaining packet or review manual lines."); }}><X className="h-4 w-4" aria-hidden="true" /></Button></li>)}</ul>}
      <div className="mt-3 flex flex-wrap gap-2"><Button onClick={extractBills} disabled={!files.length || extracting || accepting} variant="outline">{extracting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}{extracting ? "Extracting bills…" : extractionError ? "Retry extraction" : "Extract uploaded bills"}</Button><Button onClick={clearPacket} variant="ghost">Clear packet and results</Button></div>
      {extractionMessage && <p role="status" aria-live="polite" className={`mt-3 rounded border px-3 py-2 text-sm leading-6 ${extractionError ? "border-destructive text-foreground" : "border-border bg-muted text-muted-foreground"}`}>{extractionMessage}</p>}
      <p className="mt-2 text-sm leading-6 text-muted-foreground">Extraction is a convenience. Review every editable line below before using an output. Clear discards the queued packet, editable lines and previews; claim setup is retained.</p>
    </section>
    <section className="rounded-lg border border-border bg-card p-4 text-card-foreground">
      <h3 className="mb-3 font-semibold">3. Review editable bill lines</h3>
      <PipBillLineEditor lines={lines} disabled={extracting || accepting} onChange={updateLine} onRemove={removeLine} onAdd={addLine} />
      <div className="mt-4"><Button onClick={runReview} disabled={extracting || accepting || !lines.some(line => line.cpt.trim() || line.billed > 0)}><CheckCircle className="h-4 w-4" aria-hidden="true" />Run PIP bill review</Button></div>
      {!result && <p role="status" className="mt-3 text-sm leading-6 text-muted-foreground">{lines.some(line => line.cpt.trim() || line.billed > 0) ? "Run the review after any changes to refresh calculations and document availability." : "No bill lines reviewed yet. Extract a packet or enter a service code / billed amount."}</p>}
    </section>
    <PipMedicalAdvicePanel input={{ state, locality, pipLimit: asNumber(pipLimit), pipUsed: asNumber(pipUsed), dateOfLoss, emcStatus, cobStatus, lines }} disabled={extracting || accepting} />
    {result && <><section className="rounded-lg border border-border bg-card p-4 text-card-foreground"><div className="mb-3 flex items-center gap-2"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-xs font-bold text-background">4</span><h3 className="font-semibold">Bill review results</h3></div><div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><div className="rounded border p-3"><p className="text-[11px] text-muted-foreground">Total billed</p><p className="font-semibold">{money(result.totalBilled)}</p></div><div className="rounded border p-3"><p className="text-[11px] text-muted-foreground">Total allowed</p><p className="font-semibold">{money(result.totalAllowed)}</p></div><div className="rounded border p-3"><p className="text-[11px] text-muted-foreground">Reduced / denied</p><p className="font-semibold">{money(result.totalReduced)}</p></div><div className="rounded border p-3"><p className="text-[11px] text-muted-foreground">PIP remaining</p><p className="font-semibold">{money(result.pipRemaining)}</p></div></div><div className="mt-4 overflow-x-auto rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" tabIndex={0} role="region" aria-label="PIP calculation details; scroll horizontally on small screens"><table className="min-w-[850px] w-full text-sm"><caption className="pb-2 text-left text-sm text-muted-foreground">Provisional line-by-line calculation. Edit the source lines above and rerun to update. Clinical/range advice is provided separately by Claude; this is not a payment ledger.</caption><thead className="border-b text-left text-muted-foreground"><tr><th className="pb-2">Provider</th><th className="pb-2">DOS</th><th className="pb-2">CPT</th><th className="pb-2 text-right">Billed</th><th className="pb-2 text-right">Schedule</th><th className="pb-2 text-right">Allowed</th><th className="pb-2">Status</th><th className="pb-2">Reason</th></tr></thead><tbody>{result.lines.map((line) => <tr key={line.id} className="border-b border-border/60 align-top"><td className="py-2 pr-2">{line.provider || "—"}</td><td className="py-2 pr-2">{line.dos || "—"}</td><td className="py-2 pr-2 font-mono">{line.cpt || "—"}</td><td className="py-2 pr-2 text-right">{money(line.billed)}</td><td className="py-2 pr-2 text-right">{line.scheduleCap === null ? "—" : money(line.scheduleCap)}</td><td className="py-2 pr-2 text-right font-medium">{money(line.allowed)}</td><td className="py-2 pr-2"><span className="rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase">{line.status}</span></td><td className="py-2 text-muted-foreground">{line.reason}</td></tr>)}</tbody></table></div>{result.flags.length > 0 && <div className="mt-4 space-y-2"><h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Flags and notices</h4>{result.flags.map((flag, index) => <div key={`${flag.title}-${index}`} className="flex gap-2 rounded border p-3"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" /><div><p className="text-xs font-semibold">{flag.title}</p><p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{flag.detail}</p></div></div>)}</div>}</section>
    <section className="rounded-lg border border-border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-xs font-bold text-background">5</span><h3 className="font-semibold">Standardized PIP outputs</h3></div>
        <Button variant="outline" onClick={generateAll}><Download className="h-4 w-4" />Generate all</Button>
      </div>
      <p className="mb-4 text-sm leading-6 text-muted-foreground">No payment or letter is sent by this workspace. Confirm claim facts, source evidence and prior payments before using these drafts. Neutral black/gray documents use the approved Whip logo. Every output identifies the active handler, including handler-view context.</p>
      {outputError && <p role="alert" className="mb-3 rounded border border-destructive p-3 text-sm">PDF creation failed: {outputError} Retry Preview or Download.</p>}
      <div className="grid gap-4 xl:grid-cols-2">
        {([
          ["payment", `Payment letter (${result.providerSummaries.length} provider${result.providerSummaries.length === 1 ? "" : "s"})`],
          ["exhaustion", "PIP exhaustion letter"],
          ["provider-eor", "EOR — provider version"],
          ["internal-eor", "EOR — internal version"],
          ["pip-log", "PIP log — attorney version"],
        ] as Array<[PdfKind, string]>).map(([kind, label]) => {
          const exhaustionUnavailable = kind === "exhaustion" && !canGenerateExhaustion;
          return <div key={kind} className="rounded border p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold">{label}</h4><div className="flex gap-1.5">
              <Button size="sm" variant="outline" disabled={exhaustionUnavailable} onClick={() => build(kind)}><Eye className="h-3.5 w-3.5" />Preview</Button>
              <Button size="sm" variant="outline" disabled={exhaustionUnavailable} onClick={() => build(kind, true)}><Download className="h-3.5 w-3.5" />Download</Button>
            </div></div>
            {kind === "payment" && result.providerSummaries.length > 1 && <div className="mb-3"><Label htmlFor="pip-payment-provider">Provider to preview</Label><select id="pip-payment-provider" className="h-10 w-full rounded border border-input bg-background px-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring" value={result.providerSummaries.some(summary => summary.provider === paymentProvider) ? paymentProvider : result.providerSummaries[0]?.provider} onChange={event => { setPaymentProvider(event.target.value); const old = previews.payment?.url; if (old) { URL.revokeObjectURL(old); previewUrls.current.delete(old); } setPreviews(current => ({ ...current, payment: undefined })); }}>{result.providerSummaries.map(summary => <option key={summary.provider} value={summary.provider}>{summary.provider}</option>)}</select><p className="mt-1 text-sm text-muted-foreground">Preview the selected provider. Download creates one letter per provider.</p></div>}
            <PdfOutput value={previews[kind]} emptyText={kind === "exhaustion" && exhaustionUnavailable ? "Unavailable: the reviewed PIP balance is above $0.00. Confirm actual prior payments and coverage, then rerun the review. Do not alter payment facts just to enable a notice." : "Build a preview to review this PDF in the workspace."} />
          </div>;
        })}
      </div>
    </section></>}
  </div>;
}
