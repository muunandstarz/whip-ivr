import React, { useCallback, useEffect, useRef, useState } from "react";
import DocgenPdfPreview from "@/components/DocgenPdfPreview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Copy, Download, Eye, Loader2, X } from "lucide-react";
import { downloadSubroBytes } from "@/lib/subroDownload";
import { assembleSubroDemandPacket, checkSubroFileSize, createSubroDemandZip, inspectSubroPhotoEvidence, readSubroAttachment, readSubroPhoto, SUBRO_MAX_PHOTOS, SUBRO_MAX_RASTER_PIXELS, SUBRO_MAX_SOURCE_BYTES, subroPdfDataUrl, subroZipRequired, type SubroAttachment, type SubroAttachments, type SubroPhoto, type SubroPhotoEvidence, type SubroReadBudget } from "@/lib/subroDemandPacket";

type Kind = keyof SubroAttachments;
type LoadKind = Kind | "individualPhotos";
const kinds: Kind[] = ["finalBill", "imageReport", "photos"];
const loadKinds: LoadKind[] = [...kinds, "individualPhotos"];
const labels: Record<Kind, string> = { finalBill: "Final bill PDF", imageReport: "Image report PDF", photos: "Photos PDF" };
const empty = (): SubroAttachments => ({ finalBill: null, imageReport: null, photos: null });
type Packet = { url: string; bytes: Uint8Array; letter: Uint8Array; fingerprint: string; revision: number; sources: SubroAttachments; photos: SubroPhoto[]; evidence: SubroPhotoEvidence | null };

/** Native Subro only. Source bytes and review never enter drafts or storage. */
export default function SubroDemandPacket({ text, fingerprint, filename, buildLetter, estimateAmount }: {
  text: string; fingerprint: string; filename: string; buildLetter: () => Uint8Array; estimateAmount: string;
}) {
  const [attachments, setAttachments] = useState<SubroAttachments>(empty);
  const sources = useRef(attachments);
  const [photos, setPhotos] = useState<SubroPhoto[]>([]);
  const individualPhotos = useRef(photos);
  const evidenceSources = useRef<Partial<Record<Kind, SubroPhotoEvidence>>>({});
  const [evidenceBySource, setEvidenceBySource] = useState<Partial<Record<Kind, SubroPhotoEvidence>>>({});
  const evidence = Object.values(evidenceBySource).reduce<SubroPhotoEvidence>((all, item) => ({ imageCount: all.imageCount + item.imageCount, extracted: [...all.extracted, ...item.extracted] }), { imageCount: 0, extracted: [] });
  const photoEvidence = useRef(evidence);
  const [loading, setLoading] = useState<Partial<Record<LoadKind, boolean>>>({});
  const pending = useRef<Partial<Record<LoadKind, boolean>>>({});
  const loads = useRef<Record<LoadKind, number>>({ finalBill: 0, imageReport: 0, photos: 0, individualPhotos: 0 });
  const reservations = useRef<Partial<Record<LoadKind, { request: number; bytes: number; pixels: number }>>>({});
  const [packet, setPacket] = useState<Packet | null>(null);
  const livePacket = useRef<Packet | null>(null);
  const [rendered, setRendered] = useState<Packet | null>(null);
  const [reviewed, setReviewed] = useState<Packet | null>(null);
  const proof = useRef({ rendered, reviewed });
  proof.current = { rendered, reviewed };
  const [busy, setBusy] = useState(false);
  const [zipBusy, setZipBusy] = useState(false);
  const [error, setError] = useState("");
  const [showText, setShowText] = useState(true);
  const alive = useRef(true);
  const revision = useRef(0);
  const operation = useRef<number | null>(null);
  const archiveOperation = useRef<number | null>(null);
  const currentFingerprint = useRef(fingerprint);
  if (currentFingerprint.current !== fingerprint) {
    currentFingerprint.current = fingerprint;
    revision.current += 1;
    livePacket.current = null;
  }
  const current = packet?.fingerprint === fingerprint && packet.revision === revision.current ? packet : null;
  livePacket.current = current;
  const hasLoads = loadKinds.some(kind => loading[kind]);
  const hasEvidence = photos.length > 0 || (evidence?.imageCount ?? 0) > 0;
  const zipAvailable = photos.length > 0 || (!!evidence?.imageCount && evidence.extracted.length === evidence.imageCount);
  const zipRequired = subroZipRequired(estimateAmount);
  const ready = !!current && current === rendered && current === reviewed && !busy && !zipBusy && !hasLoads && hasEvidence;
  const markRendered = useCallback(() => { if (current && livePacket.current === current) setRendered(current); }, [current]);
  const markFailed = useCallback(() => {
    if (current && livePacket.current === current) { proof.current = { rendered: null, reviewed: null }; setRendered(null); setReviewed(null); }
  }, [current]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false; revision.current += 1;
      loadKinds.forEach(kind => { loads.current[kind] += 1; });
      reservations.current = {};
      livePacket.current = null; sources.current = empty(); evidenceSources.current = {}; individualPhotos.current = []; photoEvidence.current = { imageCount: 0, extracted: [] };
    };
  }, []);
  function invalidate() {
    revision.current += 1; livePacket.current = null;
    proof.current = { rendered: null, reviewed: null };
    setPacket(null); setRendered(null); setReviewed(null); setError("");
  }
  function put(kind: Kind, attachment: SubroAttachment | null) {
    sources.current = { ...sources.current, [kind]: attachment }; setAttachments(sources.current);
  }
  function setPhotoEvidence(kind: Kind, value: SubroPhotoEvidence | null) {
    const next = { ...evidenceSources.current };
    if (value) next[kind] = value; else delete next[kind];
    evidenceSources.current = next;
    photoEvidence.current = Object.values(next).reduce<SubroPhotoEvidence>((all, item) => ({ imageCount: all.imageCount + item.imageCount, extracted: [...all.extracted, ...item.extracted] }), { imageCount: 0, extracted: [] });
    setEvidenceBySource(next);
  }
  function setIndividualPhotos(value: SubroPhoto[]) { individualPhotos.current = value; setPhotos(value); }
  function releaseReservation(kind: LoadKind, request: number) {
    if (reservations.current[kind]?.request === request) delete reservations.current[kind];
  }
  function assertBudget(kind: LoadKind, bytes: number, pixels: number) {
    const retained = [...kinds.map(key => sources.current[key]), ...individualPhotos.current].filter((value): value is SubroAttachment => !!value);
    let totalBytes = bytes, totalPixels = pixels;
    for (const value of retained) { totalBytes += value.bytes.byteLength; totalPixels += value.rasterPixels ?? 0; }
    for (const key of loadKinds) {
      if (key === kind) continue;
      const value = reservations.current[key];
      if (value) { totalBytes += value.bytes; totalPixels += value.pixels; }
    }
    if (totalBytes > SUBRO_MAX_SOURCE_BYTES) throw new Error("Selected sources and pending uploads exceed the 50 MiB combined input limit. Remove a source or select smaller files; other inputs were kept.");
    if (totalPixels > SUBRO_MAX_RASTER_PIXELS) throw new Error("Selected sources exceed the 40 megapixels aggregate raster limit across all PDFs and individual photos. Reduce image dimensions or select fewer sources; other inputs were kept.");
  }
  function reserveUpload(kind: LoadKind, request: number, files: File[]) {
    let bytes = 0;
    for (const file of files) { checkSubroFileSize(file.size); bytes += file.size; }
    assertBudget(kind, bytes, 0);
    reservations.current[kind] = { request, bytes, pixels: 0 };
  }
  function readBudget(kind: LoadKind, request: number, file: File): SubroReadBudget {
    let accountedBytes = file.size;
    const active = () => {
      const reservation = reservations.current[kind];
      if (!alive.current || loads.current[kind] !== request || reservation?.request !== request) throw new Error("This upload was replaced or removed.");
      return reservation;
    };
    return {
      checkBytes: size => {
        const value = active(), bytes = value.bytes + size - accountedBytes;
        assertBudget(kind, bytes, value.pixels); value.bytes = bytes; accountedBytes = size;
      },
      reserveRaster: pixels => {
        const value = active(), total = value.pixels + pixels;
        assertBudget(kind, value.bytes, total); value.pixels = total;
      },
    };
  }
  function finishLoad(kind: LoadKind, request: number) {
    releaseReservation(kind, request);
    if (alive.current && loads.current[kind] === request) {
      pending.current[kind] = false; setLoading(previous => ({ ...previous, [kind]: false }));
    }
  }
  async function choose(kind: Kind, file: File | undefined) {
    if (!file) return;
    releaseReservation(kind, loads.current[kind]);
    const request = ++loads.current[kind];
    invalidate(); put(kind, null);
    if (kind === "photos" || kind === "imageReport") setPhotoEvidence(kind, null);
    pending.current[kind] = true; setLoading(previous => ({ ...previous, [kind]: true }));
    try {
      reserveUpload(kind, request, [file]);
      const attachment = await readSubroAttachment(file, readBudget(kind, request, file));
      if (!alive.current || loads.current[kind] !== request) return;
      const inspected = kind === "photos" || kind === "imageReport" ? await inspectSubroPhotoEvidence(attachment) : null;
      if (!alive.current || loads.current[kind] !== request) return;
      invalidate(); put(kind, attachment);
      if (kind === "photos" || kind === "imageReport") setPhotoEvidence(kind, inspected);
    } catch (failure) {
      if (alive.current && loads.current[kind] === request) setError(failure instanceof Error ? failure.message : "Could not read this enclosure.");
    } finally { finishLoad(kind, request); }
  }
  async function chooseIndividual(files: File[]) {
    if (!files.length) return;
    const kind = "individualPhotos";
    releaseReservation(kind, loads.current[kind]);
    const request = ++loads.current[kind];
    invalidate(); setIndividualPhotos([]);
    pending.current[kind] = true; setLoading(previous => ({ ...previous, [kind]: true }));
    try {
      if (files.length > SUBRO_MAX_PHOTOS) throw new Error("Use at most 100 individual photos.");
      reserveUpload(kind, request, files);
      const next: SubroPhoto[] = [];
      for (const file of files) {
        if (!alive.current || loads.current[kind] !== request) return;
        next.push(await readSubroPhoto(file, readBudget(kind, request, file)));
      }
      if (!alive.current || loads.current[kind] !== request) return;
      invalidate(); setIndividualPhotos(next);
    } catch (failure) {
      if (alive.current && loads.current[kind] === request) setError(failure instanceof Error ? failure.message : "Could not read individual photos.");
    } finally { finishLoad(kind, request); }
  }
  function choosePhotoEvidence(files: File[]) {
    if (!files.length) return;
    if (files.every(file => /\.(jpe?g|png)$/i.test(file.name) || /^image\/(jpeg|png)$/i.test(file.type))) {
      void chooseIndividual(files);
    } else if (files.length === 1 && (/\.pdf$/i.test(files[0].name) || files[0].type === "application/pdf")) {
      void choose("photos", files[0]);
    } else {
      invalidate();
      setError("Select a batch of JPEG/PNG photos or one photos PDF, not a mixed selection. Previously attached sources are retained.");
    }
  }
  function remove(kind: LoadKind) {
    releaseReservation(kind, loads.current[kind]);
    loads.current[kind] += 1; pending.current[kind] = false;
    setLoading(previous => ({ ...previous, [kind]: false })); invalidate();
    if (kind === "individualPhotos") setIndividualPhotos([]);
    else { put(kind, null); if (kind === "photos" || kind === "imageReport") setPhotoEvidence(kind, null); }
  }
  function isCurrent(value: Packet) {
    return alive.current && livePacket.current === value && value.revision === revision.current && value.fingerprint === currentFingerprint.current && operation.current === null && !loadKinds.some(kind => pending.current[kind]);
  }
  async function generate() {
    if (operation.current !== null || archiveOperation.current !== null || loadKinds.some(kind => pending.current[kind])) return;
    if (!individualPhotos.current.length && !photoEvidence.current?.imageCount) {
      setError("Photo evidence is required: attach an image report or photos PDF containing claim photos, or individual JPEG/PNG photos. A text-only PDF, checkbox or filename is not photo evidence."); return;
    }
    invalidate();
    const request = revision.current, inputFingerprint = currentFingerprint.current;
    operation.current = request; setBusy(true);
    try {
      const letter = buildLetter(), frozenSources = sources.current, frozenPhotos = individualPhotos.current, frozenEvidence = photoEvidence.current;
      const bytes = await assembleSubroDemandPacket(letter, frozenSources, frozenPhotos);
      if (!alive.current || revision.current !== request || currentFingerprint.current !== inputFingerprint) return;
      const next = { url: subroPdfDataUrl(bytes), bytes, letter, sources: frozenSources, photos: frozenPhotos, evidence: frozenEvidence, fingerprint: inputFingerprint, revision: request };
      livePacket.current = next; setPacket(next); setShowText(false);
    } catch (failure) {
      if (alive.current && revision.current === request) setError(failure instanceof Error ? failure.message : "Could not prepare the Subro demand packet.");
    } finally {
      if (operation.current === request) operation.current = null;
      if (alive.current) setBusy(false);
    }
  }
  async function downloadZip() {
    if (!ready || !current || !zipAvailable || !isCurrent(current) || archiveOperation.current !== null) return;
    const request = current.revision;
    archiveOperation.current = request; setZipBusy(true); setError("");
    try {
      const bytes = await createSubroDemandZip(current.bytes, current.letter, current.sources, current.photos, current.evidence?.extracted ?? [], filename);
      if (!isCurrent(current) || proof.current.rendered !== current || proof.current.reviewed !== current) return;
      // Exactly one explicit download; the PDF is inside the ZIP. No claim of a
      // completed OS save, no second automatic download or retained object URL.
      downloadSubroBytes(bytes, "application/zip", filename.replace(/\.pdf$/i, ".zip"));
    } catch (failure) {
      if (isCurrent(current)) setError(failure instanceof Error ? failure.message : "Could not prepare the ZIP. The reviewed PDF remains available.");
    } finally {
      if (archiveOperation.current === request) archiveOperation.current = null;
      if (alive.current) setZipBusy(false);
    }
  }
  return <section aria-label="Subro demand packet" className="min-w-0 space-y-4 rounded-lg border border-border bg-card p-4">
    <div className="space-y-3" aria-label="Subro PDF enclosures">
      <h3 className="text-sm font-semibold">Demand packet enclosures</h3>
      <div id="sd-packet-photo-dropzone" className="space-y-2 rounded-lg border-2 border-dashed border-primary/40 bg-primary/5 p-3" onDragOver={event => event.preventDefault()} onDrop={event => {
        event.preventDefault();
        const files = Array.from(event.dataTransfer.files);
        choosePhotoEvidence(files);
      }}>
        <Label htmlFor="sd-packet-individualPhotos" className="text-sm font-semibold">Upload photos — JPEG / PNG or one PDF</Label>
        <p id="sd-packet-photo-help" className="text-xs text-muted-foreground">Select one photo or a batch, including 20+ photos, or one photos PDF in the same chooser. On a computer, use Shift or Command/Ctrl to select several files. You can also drop JPEG/PNG photos or one PDF here. Do not mix photos and PDFs in one selection.</p>
        <Input id="sd-packet-individualPhotos" type="file" multiple accept=".jpg,.jpeg,.png,image/jpeg,image/png,.pdf,application/pdf" aria-describedby="sd-packet-photo-help" className="min-h-11 text-xs" onChange={event => {
          const files = Array.from(event.target.files ?? []); event.target.value = ""; choosePhotoEvidence(files);
        }} />
        {(photos.length > 0 || loading.individualPhotos) && <div className="text-xs"><span role="status">{loading.individualPhotos ? "Checking individual photos…" : `${photos.length} original photos selected: ${photos.map(photo => photo.name).join(", ")}`}</span><Button type="button" variant="ghost" size="sm" aria-label="Remove individual photos" onClick={() => remove("individualPhotos")}><X className="h-4 w-4" /></Button></div>}
        {(attachments.photos || loading.photos) && <div className="flex min-w-0 items-center gap-2 text-xs">
          <span role="status" className="min-w-0 break-all">{loading.photos ? "Checking PDF…" : attachments.photos?.name}</span>
          <Button type="button" variant="ghost" size="sm" aria-label="Remove Photos PDF" onClick={() => remove("photos")}><X className="h-4 w-4" /></Button>
        </div>}
      </div>
      {kinds.filter(kind => kind !== "photos").map(kind => <div key={kind} className="space-y-1">
        <Label htmlFor={`sd-packet-${kind}`} className="text-xs font-semibold">{labels[kind]} (optional)</Label>
        <Input id={`sd-packet-${kind}`} type="file" accept=".pdf,application/pdf" className="text-xs" onChange={event => {
          const files = Array.from(event.target.files ?? []); event.target.value = "";
          void choose(kind, files[0]);
        }} />
        {(attachments[kind] || loading[kind]) && <div className="flex min-w-0 items-center gap-2 text-xs">
          <span role="status" className="min-w-0 break-all">{loading[kind] ? "Checking PDF…" : attachments[kind]?.name}</span>
          <Button type="button" variant="ghost" size="sm" aria-label={`Remove ${labels[kind]}`} onClick={() => remove(kind)}><X className="h-4 w-4" /></Button>
        </div>}
      </div>)}
      <p id="sd-packet-photo-status" role="status" className="text-xs leading-5">{hasEvidence ? "Photo evidence attached. Verify these are actual claim photos during review." : "Photo evidence required: upload an image report or photos PDF with actual claim photos, or individual JPEG/PNG files."} {evidence && `${evidence.imageCount} qualifying raster images across image report / photos PDF; ${evidence.extracted.length} exact JPEG streams extractable.`}</p>
      {!zipAvailable && <p className="text-xs leading-5 text-amber-700 dark:text-amber-300">For the full ZIP, add individual original JPEG/PNG files covering the photo evidence. Only self-contained embedded JPEGs can be extracted from a photo PDF; other raster formats, masks or transforms need individual originals. PDF page renders are not original individual photos.</p>}
      <p className="text-xs leading-5 text-muted-foreground"><strong>Packet order:</strong> demand letter and enabled LOU support → final bill → image report → photos PDF → individually uploaded photos, in selection order. All selected pages are included. Other checked exhibits must be supplied separately.</p>
      <p className="text-xs leading-5 text-muted-foreground">Static, unsigned PDFs and original JPEG/PNG photos only: 20 MiB per file, 50 MiB combined inputs/PDF/ZIP output, 250 combined pages, 100 individual photos, 40 megapixels aggregate across images in every selected PDF and individual photo (including masks and logos). Resize photos or select smaller sources if rejected. Files remain in browser memory; these caps do not guarantee performance on every phone. Reattach after clearing, reopening or reload. Sources do not change demand amounts or run estimate prefill.</p>
      <p id="sd-packet-zip-policy" role="status" className="text-xs font-semibold">{zipRequired ? "Estimate exceeds $5,000: the full ZIP is required for production download. The exact reviewed PDF is inside the ZIP." : "Download the reviewed PDF or full ZIP. Full ZIP is required when the estimate exceeds $5,000; exactly $5,000 does not require it."} ZIP includes the exact combined PDF, generated demand/LOU, all selected original PDFs and individual photos. Review extracted JPEGs for claim photos versus source artwork.</p>
    </div>
    <div className="flex flex-wrap gap-2 border-t border-border pt-3">
      <Button id="sd-packet-preview" type="button" variant="outline" size="sm" disabled={busy || zipBusy || hasLoads || !hasEvidence} onClick={() => void generate()} className="gap-1.5">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}Preview demand packet</Button>
      <Button id="sd-packet-download" type="button" variant="outline" size="sm" disabled={!ready || zipRequired} onClick={() => { if (ready && current && !zipRequired && isCurrent(current) && archiveOperation.current === null) { try { downloadSubroBytes(current.bytes, "application/pdf", filename); } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not start the PDF download. The reviewed packet is retained."); } } }} className="gap-1.5"><Download className="h-3.5 w-3.5" />Download reviewed PDF</Button>
      <Button id="sd-packet-download-zip" type="button" size="sm" disabled={!ready || !zipAvailable} onClick={() => void downloadZip()} className="gap-1.5"><Download className="h-3.5 w-3.5" />{zipBusy ? "Preparing ZIP…" : zipRequired ? "Download required full ZIP" : "Download full ZIP"}</Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => void navigator.clipboard.writeText(text).catch(() => setError("Could not copy. Select the letter text instead."))}><Copy className="mr-1 h-3.5 w-3.5" />Copy letter text</Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => setShowText(value => !value)}>{showText ? "Hide text" : "Show text"}</Button>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {showText && <pre className="max-h-[600px] overflow-auto whitespace-pre-wrap break-words font-sans text-xs leading-5">{text}</pre>}
    {current && <>
      <DocgenPdfPreview key={`${current.revision}:${current.fingerprint}`} src={current.url} title="Subro demand packet PDF preview" filename={filename} allowDownload={false} loadTimeoutMs={30_000} onFirstPageRendered={markRendered} onPreviewError={markFailed} className="w-full h-[600px]" />
      <label className="flex items-start gap-2 text-xs leading-5"><input id="sd-packet-review" type="checkbox" checked={reviewed === current} disabled={rendered !== current || busy || zipBusy || hasLoads} onChange={event => { if (livePacket.current === current && rendered === current) setReviewed(event.target.checked ? current : null); }} />I reviewed this exact demand PDF and all enclosures, confirmed actual claim photos, and verified any individual files cover the photo evidence.</label>
    </>}
    <p className="text-xs leading-5 text-muted-foreground">Any demand or source change requires a new preview and review. Each download starts one browser download only; confirm the saved file in your browser. Download does not email, sign or settle the claim.</p>
  </section>;
}
