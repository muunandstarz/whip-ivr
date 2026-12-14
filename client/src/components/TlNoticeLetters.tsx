import React, { useCallback, useEffect, useRef, useState } from "react";
import DocgenPdfPreview from "@/components/DocgenPdfPreview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/_core/hooks/useAuth";
import { Copy, Download, Eye, FileText, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { downloadReceipt } from "@/lib/receiptBrowser";
import { appendTlNoticeAttachments, createTlNoticePdf } from "@/lib/tlNoticePdf";
import {
  TL_NOTICE_STATES, buildTlNoticeText, restoreTlNoticeDraft, tlNoticeFilename,
  validateTlNoticeDraft, type TlNoticeDraft,
} from "@shared/tlNoticeLetters";

type Attachment = { name: string; bytes: Uint8Array };
type DraftData = Record<string, unknown>;
type AttachmentKind = "valuation" | "illinois";
const FIELD_META: readonly { key: keyof TlNoticeDraft; label: string; type?: string; multiline?: boolean; maxLength: number }[] = [
  { key: "noticeDate", label: "Letter date", type: "date", maxLength: 10 },
  { key: "claimNumber", label: "Full claim number", maxLength: 100 },
  { key: "claimantName", label: "Claimant name", maxLength: 150 },
  { key: "memberName", label: "Our member", maxLength: 150 },
  { key: "mailingAddress", label: "Claimant mailing address", multiline: true, maxLength: 500 },
  { key: "dateOfLoss", label: "Date of loss", type: "date", maxLength: 10 },
  { key: "vehicleYear", label: "Vehicle year", maxLength: 4 },
  { key: "vehicleMake", label: "Vehicle make", maxLength: 80 },
  { key: "vehicleModel", label: "Vehicle model", maxLength: 100 },
  { key: "vin", label: "VIN", maxLength: 17 },
  { key: "handlerName", label: "Handler name", maxLength: 150 },
];
function initialFields(initialDraft: unknown, handlerName: string) {
  const value = initialDraft && typeof initialDraft === "object" && !Array.isArray(initialDraft) ? initialDraft as DraftData : {};
  return restoreTlNoticeDraft(value.tlNoticeDraft, handlerName);
}

/** Letter preparation only. Enclosures stay in memory; no signing, mail or claim mutations. */
export default function TlNoticeLetters({ initialDraft, onDraftChange, logoBase64 }: {
  initialDraft?: unknown; onDraftChange?: (value: DraftData) => void; logoBase64: string;
}) {
  const { user } = useAuth();
  const [fields, setFields] = useState(() => initialFields(initialDraft, user?.name || ""));
  const [valuation, setValuation] = useState<Attachment | null>(null);
  const [illinois, setIllinois] = useState<Attachment | null>(null);
  const [loadingAttachment, setLoadingAttachment] = useState<AttachmentKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [textView, setTextView] = useState(true);
  const [reviewed, setReviewed] = useState(false);
  const [rendered, setRendered] = useState(false);
  const urlRef = useRef<string | null>(null);
  const alive = useRef(true);
  const revision = useRef(0);
  const operation = useRef(false);
  const attachmentOperation = useRef<AttachmentKind | null>(null);
  const loads = useRef({ valuation: 0, illinois: 0 });
  const state = TL_NOTICE_STATES.find(row => row.code === fields.state);
  const isIllinoisFirstParty = fields.state === "IL" && fields.claimantType === "first-party";
  const validation = validateTlNoticeDraft(fields);
  const errors = [...validation];
  if (fields.valuationIncluded && !valuation) errors.push("Attach the CCC valuation, or explicitly choose a notice without the valuation.");
  if (isIllinoisFirstParty && fields.illinoisNoticeIncluded && !illinois) errors.push("Attach the Illinois ‘Total Loss Automobile Claims’ notice stated in the letter.");
  const text = buildTlNoticeText(fields);
  const filename = tlNoticeFilename(fields);
  const markRendered = useCallback(() => {
    if (pdfUrl && urlRef.current === pdfUrl) setRendered(true);
  }, [pdfUrl]);
  const markPreviewError = useCallback(() => {
    if (pdfUrl && urlRef.current === pdfUrl) { setRendered(false); setReviewed(false); }
  }, [pdfUrl]);

  useEffect(() => { onDraftChange?.({ tlNoticeDraft: fields }); }, [fields, onDraftChange]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      revision.current += 1;
      loads.current.valuation += 1; loads.current.illinois += 1;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    };
  }, []);
  function invalidate() {
    revision.current += 1;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    setPdfUrl(null); setReviewed(false); setRendered(false); setError("");
  }
  function update<K extends keyof TlNoticeDraft>(key: K, value: TlNoticeDraft[K]) {
    invalidate();
    setFields(previous => ({ ...previous, [key]: value }));
  }
  async function chooseAttachment(kind: AttachmentKind, file: File | undefined) {
    if (!file || attachmentOperation.current || operation.current) return;
    attachmentOperation.current = kind;
    const request = ++loads.current[kind];
    invalidate(); setLoadingAttachment(kind);
    if (kind === "valuation") setValuation(null); else setIllinois(null);
    try {
      if (!/\.pdf$/i.test(file.name) || (file.type && file.type !== "application/pdf")) throw new Error("Choose a PDF enclosure.");
      if (!file.size || file.size > 20 * 1024 * 1024) throw new Error("Each enclosure must be a nonempty PDF of 20 MB or less.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!alive.current || loads.current[kind] !== request) return;
      if (!new TextDecoder().decode(bytes.slice(0, 1024)).includes("%PDF-")) throw new Error("The selected file is not a PDF.");
      const attachment = { name: file.name, bytes };
      if (kind === "valuation") setValuation(attachment);
      else { setIllinois(attachment); setFields(previous => ({ ...previous, illinoisNoticeIncluded: true })); }
    } catch (problem) {
      if (alive.current && loads.current[kind] === request) setError(problem instanceof Error ? problem.message : "Could not read this enclosure.");
    } finally {
      if (alive.current && loads.current[kind] === request) {
        attachmentOperation.current = null;
        setLoadingAttachment(null);
      }
    }
  }
  function removeAttachment(kind: AttachmentKind) {
    if (operation.current || attachmentOperation.current) return;
    loads.current[kind] += 1;
    if (attachmentOperation.current === kind) attachmentOperation.current = null;
    invalidate(); setLoadingAttachment(null);
    if (kind === "valuation") setValuation(null);
    else { setIllinois(null); setFields(previous => ({ ...previous, illinoisNoticeIncluded: false })); }
  }
  async function preview() {
    if (operation.current || attachmentOperation.current) return;
    if (errors.length) { setError(errors[0]); return; }
    operation.current = true; setBusy(true); setError("");
    const current = revision.current;
    try {
      const letter = createTlNoticePdf(fields, logoBase64);
      const enclosures = [fields.valuationIncluded ? valuation : null, isIllinoisFirstParty && fields.illinoisNoticeIncluded ? illinois : null].filter((item): item is Attachment => !!item);
      const bytes = await appendTlNoticeAttachments(letter, enclosures.map(item => item.bytes));
      if (!alive.current || revision.current !== current) return;
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "application/pdf" }));
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = url; setPdfUrl(url); setTextView(false); setReviewed(false); setRendered(false);
    } catch (problem) {
      if (alive.current && revision.current === current) setError(problem instanceof Error ? problem.message : "Could not prepare the notice PDF.");
    } finally {
      operation.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(text); toast.success("Notice text copied. Add the selected enclosures separately when delivering it."); }
    catch { setError("Could not copy. Select the letter text and copy it manually."); }
  }
  function enclosure(kind: AttachmentKind, label: string, attachment: Attachment | null) {
    const id = `tl-notice-${kind}`;
    return <div className="space-y-2">
      <Label htmlFor={id} className="text-xs font-semibold">{label}</Label>
      <Input id={id} type="file" accept=".pdf,application/pdf" disabled={busy || !!loadingAttachment} onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; void chooseAttachment(kind, file); }} className="text-xs" />
      {attachment && <div className="flex min-w-0 items-center gap-2 text-xs"><FileText className="h-4 w-4 shrink-0" /><span className="min-w-0 break-all">{attachment.name}</span><Button type="button" variant="ghost" size="sm" aria-label={`Remove ${label}`} disabled={busy || !!loadingAttachment} onClick={() => removeAttachment(kind)}><X className="h-4 w-4" /></Button></div>}
    </div>;
  }

  return <div className="grid min-w-0 grid-cols-1 gap-5 xl:grid-cols-2" aria-label="TL Notice Letters workspace">
    <div className="min-w-0 space-y-4">
      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="text-lg font-semibold">TL Notice Letters</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">Prepare the initial notice from the supplied state templates. Nothing needs to be signed; settlement documents follow separately.</p>
      </section>
      <section className="rounded-xl border border-border bg-card p-4" aria-label="Notice details">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="tl-notice-state">Notice state *</Label><select id="tl-notice-state" value={fields.state} onChange={event => update("state", event.target.value as TlNoticeDraft["state"])} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="">Choose state…</option>{TL_NOTICE_STATES.map(row => <option key={row.code} value={row.code}>{row.name}</option>)}</select></div>
          <div className="space-y-1"><Label htmlFor="tl-notice-claimantType">Claim type{fields.state === "IL" ? " *" : ""}</Label><select id="tl-notice-claimantType" value={fields.claimantType} onChange={event => update("claimantType", event.target.value as TlNoticeDraft["claimantType"])} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="">Choose claim type…</option><option value="first-party">First-party</option><option value="third-party">Third-party</option></select></div>
          {FIELD_META.map(meta => <div key={meta.key} className={`space-y-1 ${meta.multiline ? "sm:col-span-2" : ""}`}>
            <Label htmlFor={`tl-notice-${meta.key}`} className="text-xs font-semibold">{meta.label} *</Label>
            {meta.multiline ? <Textarea id={`tl-notice-${meta.key}`} value={String(fields[meta.key])} rows={3} maxLength={meta.maxLength} onChange={event => update(meta.key, event.target.value as never)} className="resize-y" /> : <Input id={`tl-notice-${meta.key}`} type={meta.type || "text"} value={String(fields[meta.key])} maxLength={meta.maxLength} onChange={event => update(meta.key, (meta.key === "vin" ? event.target.value.toUpperCase() : event.target.value) as never)} />}
          </div>)}
        </div>
      </section>
      <section className="space-y-3 rounded-xl border border-border bg-card p-4" aria-label="Notice enclosures">
        <h3 className="text-sm font-semibold">Enclosures & state options</h3>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={fields.valuationIncluded} onChange={event => update("valuationIncluded", event.target.checked)} className="mt-1" />Enclose the CCC valuation with this notice</label>
        {fields.valuationIncluded ? enclosure("valuation", "CCC valuation PDF", valuation) : <p className="text-xs leading-5 text-muted-foreground">The valuation-enclosure sentence is omitted. For Maryland, the written-request notice block is also omitted here and belongs in the settlement offer instead.</p>}
        {isIllinoisFirstParty && <div className="space-y-3 border-t border-border pt-3"><p className="text-xs leading-5">First-party Illinois notices need the separate “Total Loss Automobile Claims” notice. Attach your approved Exhibit A; its contents are not supplied in these templates.</p>{enclosure("illinois", "Illinois Total Loss Automobile Claims PDF", illinois)}</div>}
        {fields.state === "IL" && fields.claimantType === "third-party" && <p className="text-xs leading-5 text-muted-foreground">The first-party Illinois notice block is excluded.</p>}
        {fields.state === "PA" && <div className="grid grid-cols-1 gap-3 border-t border-border pt-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="tl-notice-appraisalDate">Appraisal date *</Label><Input id="tl-notice-appraisalDate" type="date" value={fields.appraisalDate} onChange={event => update("appraisalDate", event.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="tl-notice-salvageValue">Salvage value ($) *</Label><Input id="tl-notice-salvageValue" inputMode="decimal" value={fields.salvageValue} maxLength={20} placeholder="0.00" onChange={event => update("salvageValue", event.target.value)} /></div>
          <div className="space-y-1 sm:col-span-2"><Label htmlFor="tl-notice-towingStorageCharges">Towing & storage charges ($ or none) *</Label><Input id="tl-notice-towingStorageCharges" value={fields.towingStorageCharges} maxLength={20} placeholder="0.00 or none" onChange={event => update("towingStorageCharges", event.target.value)} /></div>
        </div>}
        {loadingAttachment && <p role="status" className="text-xs">Reading selected enclosure…</p>}
        <p className="text-xs leading-5 text-muted-foreground">PDFs are combined after the letter in this order: valuation, then the Illinois notice when applicable. Enclosures stay in this browser only; saved drafts keep your typed fields, not uploaded PDFs. Reattach files when reopening a draft.</p>
      </section>
      {state && <section aria-label="Handler notes — internal only" className="rounded-xl border border-orange-200 bg-orange-50 p-4 text-slate-900 dark:border-orange-900 dark:bg-orange-950/30 dark:text-slate-100"><h3 className="text-sm font-semibold">Handler notes — {state.name}</h3><p className="mt-2 whitespace-pre-wrap text-xs leading-6">{state.handlerNotes}</p><p className="mt-3 text-xs font-semibold">Internal only. These supplied template notes never appear in the letter or downloaded PDF.</p></section>}
    </div>
    <div className="min-w-0 space-y-3 xl:sticky xl:top-4 xl:self-start">
      <section className="overflow-hidden rounded-xl border border-border bg-card" aria-label="Notice preview">
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <Button type="button" variant="outline" size="sm" onClick={() => void preview()} disabled={busy || !!loadingAttachment} className="gap-2">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}Preview PDF</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setTextView(true)}>Letter text</Button>
          {pdfUrl && <Button type="button" variant="outline" size="sm" onClick={() => setTextView(false)}>PDF</Button>}
          <Button type="button" variant="outline" size="sm" className="gap-2" onClick={() => void copy()}><Copy className="h-4 w-4" />Copy text</Button>
        </div>
        {error && <p role="alert" className="m-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {!textView && pdfUrl ? <DocgenPdfPreview key={pdfUrl} src={pdfUrl} title="TL Notice Letter PDF preview" filename={filename} allowDownload={false} onFirstPageRendered={markRendered} onPreviewError={markPreviewError} className="w-full bg-white" style={{ height: "650px" }} /> : <pre className="max-h-[650px] overflow-auto whitespace-pre-wrap break-words p-4 font-sans text-sm leading-6">{text}</pre>}
        <div className="space-y-3 border-t border-border p-3">
          <label className="flex items-start gap-2 text-xs leading-5"><input type="checkbox" checked={reviewed} disabled={!pdfUrl || !rendered || busy} onChange={event => setReviewed(event.target.checked)} className="mt-1" />I reviewed this PDF and its enclosures for the correct claimant, state and claim.</label>
          <Button type="button" disabled={!pdfUrl || !rendered || !reviewed || !!errors.length || busy || !!loadingAttachment} onClick={() => { if (urlRef.current && pdfUrl === urlRef.current && rendered && reviewed && !errors.length && !operation.current) downloadReceipt(pdfUrl, filename); }} className="gap-2"><Download className="h-4 w-4" />Download notice PDF</Button>
          <p className="text-xs leading-5 text-muted-foreground">Preview accepts only complete required fields and enclosures. Any change clears the old preview and review. Download prepares a copy only—it does not email, sign, close or settle the claim.</p>
          {errors.length > 0 && <details><summary className="cursor-pointer text-xs font-semibold">Complete before PDF preview ({errors.length})</summary><ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5">{errors.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul></details>}
        </div>
      </section>
    </div>
  </div>;
}
