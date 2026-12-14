import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { CalendarDays, CaseSensitive, ScanLine, Signature, SquareCheck, Trash2, Type, UserRound, type LucideIcon } from "lucide-react";
import { loadDocgenPdf } from "@/lib/docgenPdfRenderer";
import { createDocgenPdfTaskDisposer } from "@/lib/disposeDocgenPdfTask";
import { fetchAvowPdfBytes } from "@/lib/avowArtifactBytes";
import type { AvowField, AvowRecipient } from "@shared/avowprint";
import { getAvowSignatureMinimumPercent, getAvowSignatureSizeIssue, type AvowFieldSizeValidation } from "@shared/avowprintFieldSize";
import { clamp, enlargeField, moveField, newSignatureSize, resizeField, type FieldCorner, type FieldGeometry } from "./avowFieldGeometry";
import { MAX_SUGGESTED_FIELDS, overlapsSuggestedField, scanPdfFieldSuggestions, type SuggestedField } from "./avowFieldSuggestions";
import { extractPdfHorizontalLines } from "./avowPdfLines";
import AvowPacketPage, { type PacketPageSnapshot } from "./AvowPacketPage";
import AvowFieldPageOverlay from "./AvowFieldPageOverlay";

export type AvowFieldEditorProps = {
  src: string;
  fields: AvowField[];
  recipients: AvowRecipient[];
  onChange: (fields: AvowField[]) => void;
  disabled?: boolean;
  suggestFields?: boolean;
  companyWorkspace?: boolean;
  onSizeValidation?: (state: AvowFieldSizeValidation) => void;
  selectedRecipientId?: string;
  onSelectedRecipientChange?: (id: string) => void;
};

type PageSize = { width: number; height: number };
type SuggestionSnapshot = { pdf: PDFDocumentProxy; src: string; attempt: number; recipientKey: string };
type SuggestionChoice = SuggestedField & { included: boolean; recipientId: string };
type Suggestions = { status: "idle" | "scanning" | "review" | "manual" | "done"; choices: SuggestionChoice[]; snapshot?: SuggestionSnapshot; message?: string };
type Interaction = {
  kind: "place" | "move" | "resize";
  pointerId: number;
  target: HTMLButtonElement;
  startX: number;
  startY: number;
  rect: DOMRect;
  src: string;
  page: number;
  attempt: number;
  pdf: PDFDocumentProxy | null;
  recipientKey: string;
  field: AvowField;
  corner?: FieldCorner;
  moved: boolean;
};
const MAX_BYTES = 100 * 1024 * 1024;
const MAX_PAGES = 250;
const FIELD_TYPES: AvowField["type"][] = ["signature", "initials", "name", "date", "text", "checkbox"];
const FIELD_ICONS: Record<AvowField["type"], LucideIcon> = { signature: Signature, initials: CaseSensitive, name: UserRound, date: CalendarDays, text: Type, checkbox: SquareCheck };
const DEFAULT_SIZE: Record<AvowField["type"], { width: number; height: number }> = {
  signature: { width: 28, height: 7 }, initials: { width: 12, height: 7 }, name: { width: 24, height: 6 }, date: { width: 18, height: 6 }, text: { width: 28, height: 8 }, checkbox: { width: 7, height: 7 },
};
const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400";
const control = `min-h-11 rounded border border-slate-600 bg-slate-950 px-2 py-1.5 text-slate-100 disabled:opacity-50 ${focusRing}`;
const typeLabel = (type: AvowField["type"]) => type[0].toUpperCase() + type.slice(1);
function makeId() { return `field-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`; }
function sameGeometry(a: FieldGeometry, b: FieldGeometry) { return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height; }
function release(interaction: Interaction) {
  try { interaction.target.releasePointerCapture?.(interaction.pointerId); } catch { /* Capture may already be lost. */ }
}

export default function AvowFieldEditor({ src, fields, recipients, onChange, disabled = false, suggestFields = false, companyWorkspace = false, onSizeValidation, selectedRecipientId, onSelectedRecipientChange }: AvowFieldEditorProps) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>({ width: 612, height: 792 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [rendered, setRendered] = useState<{ pdf: PDFDocumentProxy; page: number; src: string; attempt: number } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedType, setSelectedType] = useState<AvowField["type"]>("signature");
  const [localRecipientId, setLocalRecipientId] = useState("");
  const [armedType, setArmedType] = useState<AvowField["type"] | null>(null);
  const [preview, setPreview] = useState<AvowField | null>(null);
  const [interacting, setInteracting] = useState(false);
  const interactionRef = useRef<Interaction | null>(null);
  const suppressClickUntil = useRef(0);
  const suppressClickTarget = useRef<HTMLButtonElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pageHostRef = useRef<HTMLDivElement>(null);
  const pageScrollerRef = useRef<HTMLDivElement>(null);
  const packetHosts = useRef(new Map<number, HTMLDivElement>());
  const loadedSource = useRef<{ pdf: PDFDocumentProxy; src: string; attempt: number } | null>(null);
  const [packetRendered, setPacketRendered] = useState<Record<number, PacketPageSnapshot>>({});
  const companyToolPress = useRef<{ src: string; page: number; attempt: number; recipientKey: string; recipientId: string; pdf: PDFDocumentProxy | null; cancelled: boolean } | null>(null);
  const loadGeneration = useRef(0);
  const renderTask = useRef<RenderTask | undefined>(undefined);
  const scanGeneration = useRef(0);
  const suggestionResultRef = useRef<HTMLDivElement>(null);
  const [suggestions, setSuggestions] = useState<Suggestions>({ status: "idle", choices: [] });
  const [dimensions, setDimensions] = useState<{ pdf: PDFDocumentProxy; src: string; attempt: number; sizes: Record<number, PageSize>; complete: boolean } | null>(null);
  const [sizeActionMessage, setSizeActionMessage] = useState<string | null>(null);
  const [repairing, setRepairing] = useState(false);
  const repairGeneration = useRef(0);
  const validationCallback = useRef(onSizeValidation);
  validationCallback.current = onSizeValidation;
  const fieldsKey = JSON.stringify(fields);
  const pageSizes = dimensions?.pdf === pdf && dimensions.src === src && dimensions.attempt === attempt ? dimensions.sizes : {};
  const dimensionsComplete = dimensions?.pdf === pdf && dimensions.src === src && dimensions.attempt === attempt && dimensions.complete;
  const sizeValidation = useMemo<AvowFieldSizeValidation>(() => ({
    src, fieldsKey, pending: !error && (!pdf || loading || !dimensionsComplete),
    issues: fields.filter(field => field.type === "signature").flatMap(field => {
      const size = pageSizes[field.page];
      const message = size ? getAvowSignatureSizeIssue(field, size) : dimensionsComplete || error ? "This signature's PDF page size could not be checked. Retry the preview or choose a valid page before continuing." : null;
      return message ? [{ fieldId: field.id, page: field.page, message }] : [];
    }),
  }), [src, fieldsKey, pdf, loading, error, dimensionsComplete, dimensions]);
  useEffect(() => { if (companyWorkspace) validationCallback.current?.(sizeValidation); }, [companyWorkspace, sizeValidation]);
  useEffect(() => {
    repairGeneration.current++;
    setRepairing(false); setSizeActionMessage(null);
  }, [src, attempt, fieldsKey, JSON.stringify(recipients), disabled]);
  useEffect(() => {
    if (!companyWorkspace || !["review", "done", "manual"].includes(suggestions.status)) return;
    const result = suggestionResultRef.current;
    const panel = result?.closest("aside");
    if (!result || !panel) return;
    // Reveal the decision in this panel only; never scroll the document or PDF.
    panel.scrollTop += result.getBoundingClientRect().top - panel.getBoundingClientRect().top - 12;
    result.focus({ preventScroll: true });
  }, [companyWorkspace, suggestions.status]);
  // Include identities, not just IDs: changing an email/name/role invalidates approval.
  const recipientKey = JSON.stringify(recipients);
  const signers = useMemo(() => recipients.filter(recipient => recipient.role === "signer"), [recipients]);
  // A removed signer (or one changed to CC) must never remain the palette assignee.
  const paletteRecipientId = signers.find(recipient => recipient.id === (selectedRecipientId ?? localRecipientId))?.id ?? signers[0]?.id ?? "";
  const selectPaletteRecipient = (id: string) => {
    if (!signers.some(recipient => recipient.id === id)) return;
    if (selectedRecipientId === undefined) setLocalRecipientId(id);
    onSelectedRecipientChange?.(id);
  };
  const pageCount = pdf?.numPages ?? 0;
  const activeRender = companyWorkspace ? packetRendered[pageNumber] : rendered;
  const ready = !disabled && !loading && !error && (!companyWorkspace || !!pageSizes[pageNumber]) && activeRender?.pdf === pdf && activeRender?.src === src && activeRender?.page === pageNumber && activeRender?.attempt === attempt;
  const latest = useRef({ fields, onChange, ready, src, pageNumber, attempt, signers, paletteRecipientId, pdf, recipientKey, suggestFields, disabled, error, loading, companyWorkspace, packetRendered, pageSizes });
  latest.current = { fields, onChange, ready, src, pageNumber, attempt, signers, paletteRecipientId, pdf, recipientKey, suggestFields, disabled, error, loading, companyWorkspace, packetRendered, pageSizes };
  // PDF.js view is the unscaled, unrotated crop rectangle. A viewport may be
  // scaled/rotated or include UserUnit; never measure physical limits in CSS.
  useEffect(() => {
    if (!companyWorkspace || !pdf) return;
    let disposed = false;
    const sizes: Record<number, PageSize> = {};
    const fresh = () => !disposed && latest.current.pdf === pdf && latest.current.src === src && latest.current.attempt === attempt;
    setDimensions({ pdf, src, attempt, sizes: {}, complete: false });
    void (async () => {
      for (let number = 1; number <= pdf.numPages; number++) {
        try {
          const page = await pdf.getPage(number);
          if (!fresh()) return;
          const view = page.view;
          const viewport = !view ? page.getViewport({ scale: 1, rotation: 0 }) : null;
          const size = view ? { width: view[2] - view[0], height: view[3] - view[1] } : { width: viewport!.width / (page.userUnit || 1), height: viewport!.height / (page.userUnit || 1) };
          if ([size.width, size.height].every(value => Number.isFinite(value) && value > 0)) sizes[number] = size;
        } catch { /* Missing metadata remains a visible blocking issue, not a guessed Letter page. */ }
        if (fresh()) setDimensions({ pdf, src, attempt, sizes: { ...sizes }, complete: number === pdf.numPages });
      }
    })();
    return () => { disposed = true; repairGeneration.current++; };
  }, [companyWorkspace, pdf, src, attempt]);
  const pageReady = useCallback((page: number) => {
    const current = latest.current;
    if (!current.companyWorkspace) return current.ready && page === current.pageNumber;
    const snapshot = current.packetRendered[page];
    return !current.disabled && !current.loading && !current.error && !!current.pageSizes[page] && snapshot?.pdf === current.pdf && snapshot?.src === current.src && snapshot?.attempt === current.attempt;
  }, []);
  const registerPacketHost = useCallback((page: number, host: HTMLDivElement | null) => {
    if (host) packetHosts.current.set(page, host); else packetHosts.current.delete(page);
  }, []);
  const freshPacket = useCallback((snapshot: PacketPageSnapshot) => {
    const current = latest.current;
    const loaded = loadedSource.current;
    return current.companyWorkspace && current.pdf === snapshot.pdf && current.src === snapshot.src && current.attempt === snapshot.attempt &&
      loaded?.pdf === snapshot.pdf && loaded.src === snapshot.src && loaded.attempt === snapshot.attempt;
  }, []);
  const packetPageReady = useCallback((snapshot: PacketPageSnapshot, isReady: boolean) => {
    if (!freshPacket(snapshot)) return;
    setPacketRendered(previous => {
      if (isReady) return { ...previous, [snapshot.page]: snapshot };
      if (!previous[snapshot.page]) return previous;
      const next = { ...previous }; delete next[snapshot.page]; return next;
    });
  }, [freshPacket]);
  const packetPageError = useCallback((snapshot: PacketPageSnapshot) => { if (freshPacket(snapshot)) setError(true); }, [freshPacket]);
  const visiblePacketPage = () => {
    const scroller = pageScrollerRef.current?.getBoundingClientRect();
    if (!scroller || scroller.width <= 0 || scroller.height <= 0) return latest.current.pageNumber;
    let best = 0; let area = 0;
    for (const [page, host] of Array.from(packetHosts.current)) {
      const rect = host.getBoundingClientRect();
      const visible = Math.max(0, Math.min(rect.right, scroller.right) - Math.max(rect.left, scroller.left)) * Math.max(0, Math.min(rect.bottom, scroller.bottom) - Math.max(rect.top, scroller.top));
      if (page === latest.current.pageNumber && selectedId && visible > 0) return page;
      if (visible > area) { best = page; area = visible; }
    }
    return best || latest.current.pageNumber;
  };
  const viewPage = (page: number) => {
    setPageNumber(page);
    if (companyWorkspace) packetHosts.current.get(page)?.scrollIntoView?.({ block: "start", behavior: "auto" });
  };

  const updateFields = useCallback((next: AvowField[]) => {
    const current = latest.current;
    if (current.companyWorkspace ? current.disabled || current.loading || current.error || loadedSource.current?.pdf !== current.pdf || loadedSource.current?.src !== current.src || loadedSource.current?.attempt !== current.attempt : !current.ready) return;
    latest.current.fields = next;
    latest.current.onChange(next);
  }, []);
  const updateField = useCallback((id: string, patch: Partial<AvowField>) => {
    const field = latest.current.fields.find(item => item.id === id);
    if (!field || !pageReady(field.page)) return;
    updateFields(latest.current.fields.map(field => field.id === id ? { ...field, ...patch } : field));
  }, [updateFields, pageReady]);
  const cancelInteraction = useCallback(() => {
    const active = interactionRef.current;
    interactionRef.current = null;
    if (active) { suppressClickUntil.current = Date.now() + 500; suppressClickTarget.current = active.target; release(active); }
    setPreview(null); setInteracting(false);
  }, []);

  const freshSuggestions = (snapshot: SuggestionSnapshot) => {
    const current = latest.current;
    return current.suggestFields && !current.disabled && !current.error && current.pdf === snapshot.pdf &&
      current.src === snapshot.src && current.attempt === snapshot.attempt && current.recipientKey === snapshot.recipientKey;
  };
  const useManualFields = () => {
    scanGeneration.current++;
    setSuggestions({ status: "manual", choices: [], message: "Manual placement selected. Your fields are unchanged." });
  };
  useEffect(() => {
    scanGeneration.current++;
    setSuggestions({ status: "idle", choices: [] });
    return () => { scanGeneration.current++; };
  }, [src, attempt, pdf, recipientKey, suggestFields, disabled, error]);
  const analyzeFields = async () => {
    const current = latest.current;
    if (!current.ready || !current.pdf || !current.suggestFields || !current.signers.length || interactionRef.current || current.fields.length >= MAX_SUGGESTED_FIELDS) return;
    const snapshot: SuggestionSnapshot = { pdf: current.pdf, src: current.src, attempt: current.attempt, recipientKey: current.recipientKey };
    const generation = ++scanGeneration.current;
    const cancelled = () => generation !== scanGeneration.current || !freshSuggestions(snapshot);
    setSuggestions({ status: "scanning", choices: [], snapshot });
    try {
      const result = await scanPdfFieldSuggestions(snapshot.pdf, cancelled, { readableSignatures: current.companyWorkspace });
      if (cancelled()) return;
      const choices = result.fields.filter(field => !latest.current.fields.some(other => overlapsSuggestedField(field, other)))
        .map(field => ({ ...field, included: true, recipientId: current.signers.length === 1 ? current.paletteRecipientId : "" }));
      const lineCount = choices.filter(choice => choice.placement === "line").length;
      const approximateCount = choices.length - lineCount;
      const geometrySkippedPages = "geometrySkippedPages" in result ? Number(result.geometrySkippedPages) : 0;
      const notes = `${result.skippedPages ? ` ${result.skippedPages} rotated or unsupported ${result.skippedPages === 1 ? "page was" : "pages were"} skipped.` : ""}${geometrySkippedPages ? ` Drawn-line geometry could not be confirmed on ${geometrySkippedPages} ${geometrySkippedPages === 1 ? "page" : "pages"}; check those areas manually.` : ""}${result.limited ? " Analysis reached a safety limit; check remaining areas manually." : ""}`;
      setSuggestions({ status: choices.length ? "review" : "done", choices, snapshot, message: choices.length ?
        `${lineCount} line-aligned, ${approximateCount} approximate. Check every location, signer and required setting before applying.${notes}` :
        result.skippedPages === snapshot.pdf.numPages ? `This document could not be analyzed reliably. Use manual placement; your fields are unchanged.${notes}` :
        `No new reliable labeled blank lines found. Scanned, image-only, filled, or unlabeled areas need manual placement; existing fields are unchanged.${notes}` });
    } catch {
      if (!cancelled()) setSuggestions({ status: "done", choices: [], message: "This document could not be analyzed reliably. Use manual placement; your fields are unchanged." });
    }
  };
  const applySuggestions = () => {
    const current = latest.current;
    if (!current.ready || interactionRef.current || !suggestions.snapshot || !freshSuggestions(suggestions.snapshot) || suggestions.status !== "review") return;
    const chosen = suggestions.choices.filter(choice => choice.included);
    if (!chosen.length || chosen.some(choice => !current.signers.some(signer => signer.id === choice.recipientId))) return;
    if (current.companyWorkspace && chosen.some(choice => choice.sizeIssue || !current.pageSizes[choice.page] || getAvowSignatureSizeIssue(choice, current.pageSizes[choice.page]))) return;
    const added: AvowField[] = [];
    for (const { included: _included, placement: _placement, sizeIssue: _sizeIssue, ...choice } of chosen) {
      if (current.fields.length + added.length >= MAX_SUGGESTED_FIELDS) break;
      if (![...current.fields, ...added].some(field => overlapsSuggestedField(choice, field))) added.push({ ...choice, id: makeId() });
    }
    if (added.length) updateFields([...current.fields, ...added]);
    setSuggestions({ status: "done", choices: [], message: added.length ? `${added.length} approved fields added. Existing fields were preserved. Check positions and required settings on the PDF; any remaining areas need manual placement.` : "No new fields added: these locations are already occupied or the 200-field limit is reached. Your fields are unchanged." });
  };

  useEffect(() => {
    const cancelForViewportChange = () => { if (interactionRef.current) cancelInteraction(); };
    window.addEventListener("resize", cancelForViewportChange);
    window.addEventListener("scroll", cancelForViewportChange, true);
    return () => {
      window.removeEventListener("resize", cancelForViewportChange);
      window.removeEventListener("scroll", cancelForViewportChange, true);
    };
  }, [cancelInteraction]);

  useEffect(() => {
    const generation = ++loadGeneration.current;
    let disposed = false;
    let disposeTask: (() => void) | undefined;
    const abort = new AbortController();
    loadedSource.current = null; setPacketRendered({});
    setPdf(null); setRendered(null); setError(false); setLoading(true); setPageNumber(1); setPageSize({ width: 612, height: 792 }); setSelectedId(null); setArmedType(null);
    renderTask.current?.cancel(); renderTask.current = undefined;
    void (async () => {
      const buffer = await fetchAvowPdfBytes(src, { signal: abort.signal, credentials: "same-origin" });
      if (buffer.byteLength > MAX_BYTES) throw new Error("PDF is larger than 100 MiB");
      if (disposed || generation !== loadGeneration.current) return;
      const task = await loadDocgenPdf(new Uint8Array(buffer));
      disposeTask = createDocgenPdfTaskDisposer(task);
      if (disposed || generation !== loadGeneration.current) { disposeTask(); return; }
      const document = await task.promise;
      if (disposed || generation !== loadGeneration.current) { disposeTask(); return; }
      if (document.numPages < 1 || document.numPages > MAX_PAGES) { disposeTask(); throw new Error("PDF must contain between 1 and 250 pages"); }
      loadedSource.current = { pdf: document, src, attempt };
      setPdf(document); setLoading(false);
    })().catch(() => { if (!disposed && generation === loadGeneration.current) { setPdf(null); setLoading(false); setError(true); } });
    return () => { disposed = true; abort.abort(); renderTask.current?.cancel(); renderTask.current = undefined; disposeTask?.(); };
  }, [src, attempt]);

  useEffect(() => {
    if (companyWorkspace || !pdf || !canvasRef.current || !pageHostRef.current) return;
    let disposed = false;
    const canvas = canvasRef.current;
    setRendered(null);
    renderTask.current?.cancel();
    void (async () => {
      const page = await pdf.getPage(pageNumber);
      if (disposed) return;
      const base = page.getViewport({ scale: 1 });
      setPageSize({ width: base.width, height: base.height });
      const hostWidth = Math.min(1400, Math.max(320, pageHostRef.current?.clientWidth || 760));
      const cssScale = hostWidth / base.width;
      const density = Math.min(globalThis.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: cssScale * density });
      canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      // The bitmap may be oversampled, but ink and percent-based fields must
      // share the same CSS rectangle, including hosts narrower than 320px.
      canvas.style.width = "100%"; canvas.style.height = "100%";
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas unavailable");
      const task = page.render({ canvas, canvasContext: context, viewport, background: "rgb(255,255,255)" });
      renderTask.current = task;
      await task.promise;
      if (!disposed) setRendered({ pdf, page: pageNumber, src, attempt });
    })().catch(() => { if (!disposed) setError(true); });
    return () => { disposed = true; renderTask.current?.cancel(); renderTask.current = undefined; };
  }, [pdf, pageNumber, src, attempt, companyWorkspace]);

  const validInteraction = useCallback((active: Interaction) => {
    const current = latest.current;
    return pageReady(active.page) && current.src === active.src && (current.companyWorkspace || current.pageNumber === active.page) && current.attempt === active.attempt &&
      current.pdf === active.pdf && current.recipientKey === active.recipientKey &&
      (active.kind === "place" ? current.paletteRecipientId === active.field.recipientId && current.signers.some(signer => signer.id === active.field.recipientId) : current.fields.some(field => field.id === active.field.id && field.page === active.page));
  }, [pageReady]);
  useEffect(() => {
    const active = interactionRef.current;
    if (active && !validInteraction(active)) cancelInteraction();
    if (selectedId && !fields.some(field => field.id === selectedId && (companyWorkspace || field.page === pageNumber))) setSelectedId(null);
    if (!ready) setArmedType(null);
  }, [fields, pageNumber, ready, src, attempt, signers, selectedId, validInteraction, cancelInteraction, companyWorkspace, packetRendered, paletteRecipientId]);
  useEffect(() => () => {
    const active = interactionRef.current;
    interactionRef.current = null;
    if (active) release(active);
  }, []);

  const fieldMinimum = (field: Pick<AvowField, "type" | "page">) => latest.current.companyWorkspace && field.type === "signature" ? getAvowSignatureMinimumPercent(latest.current.pageSizes[field.page] ?? { width: 0, height: 0 }) : null;
  const newField = (type: AvowField["type"], page = latest.current.pageNumber): AvowField => {
    const minimum = fieldMinimum({ type, page });
    const size = latest.current.companyWorkspace && type === "signature"
      ? newSignatureSize(latest.current.pageSizes[page] ?? { width: 0, height: 0 }) ?? { width: 101, height: 101 }
      : DEFAULT_SIZE[type];
    return {
      id: makeId(), recipientId: latest.current.paletteRecipientId, type, page,
      x: 0, y: 0, width: Math.max(size.width, minimum?.width ?? 0), height: Math.max(size.height, minimum?.height ?? 0), required: true, label: `${typeLabel(type)} field`,
    };
  };
  const createCompanyField = (type: AvowField["type"]) => {
    const current = latest.current;
    const page = visiblePacketPage();
    const press = companyToolPress.current;
    companyToolPress.current = null;
    if (press && (press.cancelled || press.src !== current.src || press.page !== page || press.attempt !== current.attempt || press.pdf !== current.pdf || press.recipientKey !== current.recipientKey || press.recipientId !== current.paletteRecipientId)) return;
    if (!pageReady(page) || !current.signers.some(signer => signer.id === current.paletteRecipientId) || interactionRef.current || current.fields.length >= MAX_SUGGESTED_FIELDS) return;
    const rect = packetHosts.current.get(page)?.getBoundingClientRect();
    const scrollRect = pageScrollerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const left = Math.max(rect.left, scrollRect?.width ? scrollRect.left : 0);
    const right = Math.min(rect.right, scrollRect?.width ? scrollRect.right : window.innerWidth);
    const top = Math.max(rect.top, scrollRect?.height ? scrollRect.top : 0);
    const bottom = Math.min(rect.bottom, scrollRect?.height ? scrollRect.bottom : window.innerHeight);
    if (right <= left || bottom <= top) return;
    const field = newField(type, page);
    if (field.width > 100 || field.height > 100) { setSizeActionMessage("This PDF page is too small for a readable signature. Use a new source with more room; the field was not added."); return; }
    field.x = clamp(((left + right) / 2 - rect.left) / rect.width * 100 - field.width / 2, 0, 100 - field.width);
    field.y = clamp(((top + bottom) / 2 - rect.top) / rect.height * 100 - field.height / 2, 0, 100 - field.height);
    updateFields([...current.fields, field]);
    setPageNumber(page); setSelectedType(type); setSelectedId(field.id); setArmedType(null);
  };
  const placedField = (field: AvowField, rect: DOMRect, clientX: number, clientY: number): AvowField | null => {
    if (rect.width <= 0 || rect.height <= 0 || clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
    return { ...field, x: clamp((clientX - rect.left) / rect.width * 100, 0, 100 - field.width), y: clamp((clientY - rect.top) / rect.height * 100, 0, 100 - field.height) };
  };
  const geometryAt = (active: Interaction, clientX: number, clientY: number): AvowField | null => {
    if (active.kind === "place") return placedField(active.field, active.rect, clientX, clientY);
    const dx = (clientX - active.startX) / active.rect.width * 100;
    const dy = (clientY - active.startY) / active.rect.height * 100;
    return { ...active.field, ...(active.kind === "resize" ? resizeField(active.field, active.corner!, dx, dy, fieldMinimum(active.field) ?? undefined) : moveField(active.field, dx, dy)) };
  };
  const beginInteraction = (event: React.PointerEvent<HTMLButtonElement>, kind: Interaction["kind"], field: AvowField, corner?: FieldCorner) => {
    if (!pageReady(field.page) || interactionRef.current || event.button !== 0 || event.isPrimary === false || (kind === "place" && !latest.current.paletteRecipientId)) return;
    const rect = (companyWorkspace ? packetHosts.current.get(field.page) : pageHostRef.current)?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    event.preventDefault(); event.stopPropagation();
    event.currentTarget.focus({ preventScroll: true });
    const active: Interaction = { kind, field: { ...field }, corner, pointerId: event.pointerId, target: event.currentTarget, startX: event.clientX, startY: event.clientY, rect, src, page: field.page, attempt, pdf, recipientKey, moved: false };
    interactionRef.current = active;
    if (companyWorkspace) setPageNumber(field.page);
    setInteracting(true); setArmedType(null);
    if (kind === "place") { setSelectedType(field.type); setSelectedId(null); } else setSelectedId(field.id);
    setPreview(geometryAt(active, event.clientX, event.clientY));
    try { event.currentTarget.setPointerCapture?.(event.pointerId); } catch { cancelInteraction(); }
  };
  const moveInteraction = (event: React.PointerEvent<HTMLElement>) => {
    const active = interactionRef.current;
    if (!active || event.pointerId !== active.pointerId) return;
    if (!validInteraction(active)) { cancelInteraction(); return; }
    event.preventDefault();
    active.moved ||= Math.hypot(event.clientX - active.startX, event.clientY - active.startY) > 3;
    setPreview(geometryAt(active, event.clientX, event.clientY));
  };
  const endInteraction = (event: React.PointerEvent<HTMLElement>) => {
    const active = interactionRef.current;
    if (!active || event.pointerId !== active.pointerId) return;
    event.preventDefault();
    if (!validInteraction(active)) { cancelInteraction(); return; }
    // Calculate from the final pointer position, even when React has not rendered the last move.
    const final = geometryAt(active, event.clientX, event.clientY);
    interactionRef.current = null;
    suppressClickUntil.current = Date.now() + 500;
    suppressClickTarget.current = active.target;
    active.moved ||= Math.hypot(event.clientX - active.startX, event.clientY - active.startY) > 3;
    release(active); setInteracting(false); setPreview(null);
    if (active.kind === "place") {
      if (final) { updateFields([...latest.current.fields, final]); setSelectedId(final.id); }
      else if (!active.moved) setArmedType(active.field.type);
    } else if (final && !sameGeometry(final, active.field)) updateField(final.id, { x: final.x, y: final.y, width: final.width, height: final.height });
  };
  const cancelPointer = (event: React.PointerEvent<HTMLElement>) => {
    if (interactionRef.current?.pointerId === event.pointerId) cancelInteraction();
  };
  const onPageClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!latest.current.ready || !armedType || !latest.current.paletteRecipientId || event.target !== event.currentTarget || interactionRef.current) return;
    const field = placedField(newField(armedType), event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY);
    if (field) { updateFields([...latest.current.fields, field]); setSelectedId(field.id); setArmedType(null); }
  };
  const keyboardGeometry = (event: React.KeyboardEvent<HTMLButtonElement>, id: string, corner?: FieldCorner) => {
    if (event.key === "Escape") { cancelInteraction(); setArmedType(null); return; }
    const directions: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const direction = directions[event.key];
    const field = latest.current.fields.find(item => item.id === id);
    if (!direction || !field || !pageReady(field.page) || interactionRef.current) return;
    event.preventDefault(); event.stopPropagation(); setSelectedId(id);
    if (companyWorkspace) setPageNumber(field.page);
    const step = event.shiftKey ? 5 : 1;
    const geometry = corner ? resizeField(field, corner, direction[0] * step, direction[1] * step, fieldMinimum(field) ?? undefined) : moveField(field, direction[0] * step, direction[1] * step);
    if (!sameGeometry(field, geometry)) updateField(id, geometry);
  };
  const inputNumber = (field: AvowField, key: "page" | "x" | "y" | "width" | "height", raw: string) => {
    if (raw.trim() === "" || interactionRef.current) return;
    const value = Number(raw); if (!Number.isFinite(value)) return;
    if (key === "page") updateField(field.id, { page: Math.round(clamp(value, 1, pageCount || 250)) });
    else if (key === "x" || key === "y") updateField(field.id, { [key]: clamp(value, 0, 100 - (key === "x" ? field.width : field.height)) });
    else {
      const minimum = Math.max(1, fieldMinimum(field)?.[key] ?? 1);
      const available = 100 - (key === "width" ? field.x : field.y);
      if (minimum > available) { setSizeActionMessage("There is not enough room at this position. Move the signature into clear space or use Enlarge signature field; use a new source if the page is too small."); return; }
      updateField(field.id, { [key]: clamp(value, minimum, available) });
    }
  };
  const currentFields = fields.filter(field => field.page === pageNumber).map(field => preview?.id === field.id ? preview : field);
  const selectedField = (companyWorkspace ? fields.map(field => preview?.id === field.id ? preview : field) : currentFields).find(field => field.id === selectedId) ?? null;
  const selectedRecipient = signers.find(recipient => recipient.id === selectedField?.recipientId);
  const inspectorDisabled = (selectedField ? !pageReady(selectedField.page) : !ready) || interacting || repairing;
  const selectedSizeIssue = companyWorkspace && selectedField ? sizeValidation.issues.find(issue => issue.fieldId === selectedField.id) : null;
  const repairSignature = async () => {
    const current = latest.current;
    const field = current.fields.find(item => item.id === selectedField?.id);
    if (!field || !current.companyWorkspace || !current.pdf || !pageReady(field.page) || interactionRef.current || repairing) return;
    const minimum = fieldMinimum(field);
    if (!minimum) return;
    const generation = ++repairGeneration.current;
    const snapshot = { pdf: current.pdf, src: current.src, attempt: current.attempt, fieldsKey: JSON.stringify(current.fields), recipientKey: current.recipientKey };
    const fresh = () => generation === repairGeneration.current && latest.current.pdf === snapshot.pdf && latest.current.src === snapshot.src && latest.current.attempt === snapshot.attempt && JSON.stringify(latest.current.fields) === snapshot.fieldsKey && latest.current.recipientKey === snapshot.recipientKey && pageReady(field.page);
    setRepairing(true); setSizeActionMessage(null);
    try {
      const occupied: FieldGeometry[] = current.fields.filter(other => other.id !== field.id && other.page === field.page);
      const page = await snapshot.pdf.getPage(field.page);
      if (!fresh()) return;
      const viewport = page.getViewport({ scale: 1, rotation: 0 });
      const text = await page.getTextContent();
      if (!fresh()) return;
      const [a, b, c, d, ox, oy] = viewport.transform;
      if (text.items.length > 10_000 || a <= 0 || d >= 0 || Math.abs(b) > 0.001 || Math.abs(c) > 0.001) throw new Error("Unsupported layout");
      for (const item of text.items) {
        if (!("str" in item) || !item.str.trim() || /^[_\s]+$/.test(item.str)) continue;
        const [ta, tb, tc, td, x, y] = item.transform;
        if (![ta, tb, tc, td, x, y, item.width, item.height].every(Number.isFinite) || Math.abs(tb) > 0.001 || Math.abs(tc) > 0.001 || ta <= 0 || td <= 0) throw new Error("Unsupported text geometry");
        occupied.push({ x: (a * x + ox) / viewport.width * 100, y: (d * (y + item.height) + oy) / viewport.height * 100, width: a * item.width / viewport.width * 100, height: -d * item.height / viewport.height * 100 });
      }
      if (typeof page.getOperatorList === "function") {
        const operators = await page.getOperatorList();
        if (!fresh()) return;
        const extracted = extractPdfHorizontalLines(operators, viewport);
        if (extracted.limited || extracted.unsupported) throw new Error("Uncertain drawn geometry");
        for (const rule of extracted.lines) {
          // The field's existing bottom rule is its baseline, not an obstacle.
          if (Math.abs(rule.y / viewport.height * 100 - (field.y + field.height)) < 1e-5) continue;
          occupied.push({ x: rule.left / viewport.width * 100, y: (rule.y - rule.thickness / 2) / viewport.height * 100, width: (rule.right - rule.left) / viewport.width * 100, height: rule.thickness / viewport.height * 100 });
        }
      }
      const geometry = enlargeField(field, minimum, occupied);
      if (!fresh()) return;
      if (!geometry) {
        setSizeActionMessage("There is not enough clear space to enlarge this signature safely. Move it away from nearby text or fields, then try again; use a new source if the page is too small. Nothing was changed.");
      } else {
        updateField(field.id, geometry);
      }
    } catch {
      if (fresh()) setSizeActionMessage("The nearby PDF layout could not be checked safely. Reposition and resize the signature in clear space, or use a new source with more room. Nothing was changed.");
    } finally { if (generation === repairGeneration.current) setRepairing(false); }
  };

  const fieldPalette = <div role="group" aria-label="Field palette" aria-describedby="avow-placement-help" className={companyWorkspace ? "grid grid-cols-2 gap-2" : "flex flex-wrap gap-2"}>{FIELD_TYPES.map(type => <button key={type} type="button" aria-label={`Place ${typeLabel(type)} field`} title={`Place ${typeLabel(type)} field`} aria-pressed={armedType === type} disabled={!ready || !signers.length || (companyWorkspace && fields.length >= MAX_SUGGESTED_FIELDS)}
    onPointerDown={event => { if (!companyWorkspace) beginInteraction(event, "place", newField(type)); else { const current = latest.current; const page = visiblePacketPage(); companyToolPress.current = { src: current.src, page, attempt: current.attempt, recipientKey: current.recipientKey, recipientId: current.paletteRecipientId, pdf: current.pdf, cancelled: !pageReady(page) || event.button !== 0 || event.isPrimary === false }; } }}
    onPointerCancel={() => { if (companyToolPress.current) companyToolPress.current.cancelled = true; }}
    onKeyDown={() => { if (companyWorkspace) companyToolPress.current = null; }}
    onClick={() => { if (companyWorkspace) createCompanyField(type); else if (latest.current.ready && latest.current.paletteRecipientId) { setSelectedType(type); setArmedType(type); setSelectedId(null); } }}
    className={`min-h-11 min-w-0 rounded-lg border px-3 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40 ${companyWorkspace ? "flex items-center gap-2 text-left" : ""} ${focusRing} ${armedType === type ? "border-violet-300 bg-violet-700" : "border-violet-500/60 bg-violet-950/70 hover:bg-violet-900"}`}
    style={{ touchAction: companyWorkspace ? "auto" : "none", cursor: companyWorkspace ? "pointer" : "grab" }}>{companyWorkspace && React.createElement(FIELD_ICONS[type], { size: 18, "aria-hidden": true, className: "shrink-0" })}{typeLabel(type)}</button>)}</div>;
  const reviewCurrent = suggestions.snapshot && freshSuggestions(suggestions.snapshot);
  const includedSuggestions = suggestions.choices.filter(choice => choice.included);
  const canApplySuggestions = ready && !interacting && reviewCurrent && includedSuggestions.length > 0 &&
    includedSuggestions.every(choice => signers.some(signer => signer.id === choice.recipientId) && (!companyWorkspace || !choice.sizeIssue && !!pageSizes[choice.page] && !getAvowSignatureSizeIssue(choice, pageSizes[choice.page])));
  const suggestionPanel = suggestFields && <div aria-label="Document field suggestions" className="min-w-0 rounded-lg border border-violet-400/50 bg-violet-950/60 p-3">
    {!companyWorkspace && <h3 className="text-sm font-semibold">Suggest fields from this document?</h3>}
    <p className="mt-1 text-xs text-slate-300">{companyWorkspace ? `All ${pageCount || "PDF"} pages · Review suggestions before applying.` : `Analyze all ${pageCount || "PDF"} pages. Review every suggestion; missed or unclear areas still need manual placement.`}</p>
    <details className="mt-2 text-xs text-slate-300"><summary className={`cursor-pointer ${focusRing}`}>How suggestions work</summary><p className="mt-1">Suggestions match selectable PDF labels to drawn blank lines where possible, not external AI. Line-aligned signatures may use a compact portion of a longer line, keeping its left edge and baseline. Approximate placements are marked separately. Scanned, image-only, rotated or unclear areas may need manual placement. Nothing is added until you approve.</p></details>
    <div className="mt-2 flex flex-wrap gap-2"><button type="button" onClick={() => void analyzeFields()} disabled={!ready || interacting || !signers.length || suggestions.status === "scanning" || fields.length >= MAX_SUGGESTED_FIELDS} className={control}>{suggestions.status === "scanning" ? "Analyzing…" : "Analyze document"}</button>{suggestions.status !== "review" && <button type="button" onClick={useManualFields} disabled={disabled} className={control}>Add manually</button>}</div>
    {suggestions.status === "scanning" && <p role="status" className="mt-2 text-xs">Analyzing PDF labels and drawn lines across the packet. Add manually cancels analysis; your fields stay unchanged.</p>}
    {(suggestions.status === "review" && reviewCurrent || suggestions.message) && <div ref={suggestionResultRef} tabIndex={-1} role="region" aria-label="Analysis result" className={`mt-3 space-y-2 rounded-lg border-2 border-violet-300 bg-violet-900 p-3 ${focusRing}`}>
      <h4 className="text-sm font-semibold">{suggestions.status === "review" ? "Apply suggested fields?" : suggestions.status === "manual" ? "Add fields manually" : "Analysis result"}</h4>
      {suggestions.message && <p role="status" className="text-xs text-slate-200">{suggestions.message}</p>}
    {suggestions.status === "review" && reviewCurrent && <>
      <p className="text-xs">{suggestions.choices.length} suggested fields. Nothing has been added yet.</p>
      <p className="text-xs font-medium">{companyWorkspace ? "Choose signers or uncheck fields to skip." : "Review each candidate; choose its signer or uncheck it to skip. Copy-only recipients are never offered."}</p>
      <div className="max-h-64 space-y-2 overflow-y-auto">{suggestions.choices.map((choice, index) => <div key={index} className="rounded border border-violet-400/30 p-2 text-xs">
        <label className="flex min-h-11 items-start gap-2"><input type="checkbox" aria-label={`Include suggestion ${index + 1}`} checked={choice.included} disabled={!ready || interacting} onChange={event => { const included = event.target.checked; setSuggestions(previous => ({ ...previous, choices: previous.choices.map((item, i) => i === index ? { ...item, included } : item) })); }} /><span>{typeLabel(choice.type)} · Page {choice.page} · {choice.required ? "Required" : "Optional"}<br />X {choice.x.toFixed(1)}%, Y {choice.y.toFixed(1)}% · {choice.placement === "line" ? "Line-aligned" : "Approximate"}</span></label>
        {companyWorkspace && choice.sizeIssue && <p role="alert" className="mt-2 text-amber-100">{choice.sizeIssue}</p>}
        <label className="mt-2 block">Assign suggestion {index + 1} to<select aria-label={`Signer for suggestion ${index + 1}`} value={choice.recipientId} disabled={!ready || interacting || !choice.included} onChange={event => { const id = event.target.value; if (!id || latest.current.signers.some(signer => signer.id === id)) setSuggestions(previous => ({ ...previous, choices: previous.choices.map((item, i) => i === index ? { ...item, recipientId: id } : item) })); }} className={`mt-1 w-full ${control}`}><option value="">Choose signer explicitly</option>{signers.map(signer => <option key={signer.id} value={signer.id}>{signer.name} ({signer.email})</option>)}</select></label>
        <button type="button" onClick={() => viewPage(choice.page)} disabled={disabled} className={`mt-2 ${control}`}>View page {choice.page}</button>
      </div>)}</div>
      {!canApplySuggestions && includedSuggestions.length > 0 && signers.length > 1 && <p className="text-xs text-amber-100">Choose a signer for every included field before applying.</p>}
      {companyWorkspace && includedSuggestions.some(choice => choice.sizeIssue) && <p className="text-xs text-amber-100">An included signature area is too small. Uncheck it and add a signature manually in clear space, or use a new source with a larger signing area.</p>}
      <button type="button" onClick={applySuggestions} disabled={!canApplySuggestions} className={`w-full border-violet-300 bg-violet-700 ${control}`}>Apply suggested fields</button>
      <button type="button" onClick={useManualFields} disabled={disabled} className={`w-full ${control}`}>Add manually</button>
    </>}
    </div>}
  </div>;
  const pageContents = (page: number) => <AvowFieldPageOverlay page={page} fields={fields} recipients={recipients} suggestions={suggestions.status === "review" && reviewCurrent ? suggestions.choices : []}
    selectedId={selectedId} ready={pageReady(page)} interacting={interacting} preview={preview} placing={interactionRef.current?.kind === "place"}
    onSelect={field => { setSelectedId(field.id); setArmedType(null); if (companyWorkspace) setPageNumber(field.page); }} onBegin={beginInteraction} onKeyboard={keyboardGeometry} />;

  return <section aria-label="AvowPrint field tagging editor" data-company-workspace={companyWorkspace || undefined} className={`flex min-w-0 flex-col gap-3 rounded-xl border p-3 text-slate-100 shadow-sm ${companyWorkspace ? "h-[min(48rem,calc(100dvh-10rem))] min-h-[24rem] overflow-hidden border-violet-500 bg-violet-950" : "border-slate-700 bg-slate-950"}`}
    onPointerMove={moveInteraction} onPointerUp={endInteraction} onPointerCancel={cancelPointer} onLostPointerCapture={cancelPointer}
    onKeyDown={event => { if (event.key === "Escape") { cancelInteraction(); setArmedType(null); if (suggestions.status === "scanning") useManualFields(); } }}
    onClickCapture={event => { if (event.detail !== 0 && Date.now() < suppressClickUntil.current && suppressClickTarget.current?.contains(event.target as Node)) { event.preventDefault(); event.stopPropagation(); } }}>
    <header className="flex min-w-0 flex-wrap items-start gap-2 border-b border-slate-800 pb-2">
      <div className="min-w-0 flex-1"><h2 className="text-base font-semibold">{companyWorkspace ? "Place fields" : "Place signing fields"}</h2><p id="avow-placement-help" className="mt-1 text-xs leading-relaxed text-slate-300">{companyWorkspace ? "Choose a tool. Drag or resize fields; arrow keys adjust, Shift for larger steps." : "Drag a field onto the PDF. Drag its body to move it, then pull a corner to resize. You can also tap a field type, then tap the PDF to place it."}</p>{!companyWorkspace && <p className="mt-1 text-xs text-slate-400">Tagging only — no signatures are collected and no certification preview is created.</p>}</div>
      <label htmlFor="avow-recipient" className="text-xs text-slate-300">{companyWorkspace ? "New fields for" : "Assign new fields to"}<select id="avow-recipient" value={paletteRecipientId} onChange={event => selectPaletteRecipient(event.target.value)} disabled={!ready || !signers.length || interacting} className={`mt-1 block max-w-[12rem] ${control}`}>{!signers.length && <option value="">Choose signer</option>}{signers.map(recipient => <option key={recipient.id} value={recipient.id}>{recipient.name}</option>)}</select></label>
    </header>
    {!companyWorkspace && <>{fieldPalette}{suggestionPanel}</>}
    {!companyWorkspace && <p role="status" className="text-xs text-slate-300">{interacting ? "Release on the PDF to finish. Press Escape to cancel." : armedType ? `Tap the PDF to place ${typeLabel(armedType).toLowerCase()}.` : `${typeLabel(selectedType)} and other fields are ready to drag when the preview is loaded.`}</p>}
    {companyWorkspace ? <p className="text-xs text-slate-300" aria-live="polite">{pdf ? `${pageCount} pages · Scroll to review the full packet` : "PDF preview"}</p> : <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs text-slate-300"><div className="flex items-center gap-2"><button type="button" aria-label="Previous page" onClick={() => setPageNumber(value => Math.max(1, value - 1))} disabled={disabled || !pdf || pageNumber <= 1} className={control}>Previous</button><label htmlFor="avow-page" className="sr-only">PDF page</label><select id="avow-page" value={pageNumber} onChange={event => setPageNumber(Number(event.target.value))} disabled={disabled || !pdf} className={control}>{Array.from({ length: pageCount }, (_, index) => <option key={index + 1} value={index + 1}>Page {index + 1}</option>)}</select><button type="button" aria-label="Next page" onClick={() => setPageNumber(value => Math.min(pageCount, value + 1))} disabled={disabled || !pdf || pageNumber >= pageCount} className={control}>Next</button></div><span aria-live="polite">{pdf ? `${pageNumber} of ${pageCount} pages` : "PDF preview"}</span></div>}
    {error ? <div role="alert" className="rounded-lg border border-rose-400/50 bg-rose-950/40 p-4 text-sm"><p>The PDF could not be displayed. Your draft fields are unchanged.</p><button type="button" onClick={() => setAttempt(value => value + 1)} disabled={disabled} className={`mt-3 ${control}`}>Retry preview</button></div> : <div className={`grid min-w-0 gap-3 ${companyWorkspace ? "min-h-0 flex-1 grid-rows-[minmax(0,1fr)_minmax(0,0.7fr)] md:grid-cols-[minmax(0,1fr)_18rem] md:grid-rows-1" : "lg:grid-cols-[minmax(0,1fr)_18rem]"}`}>
      <div ref={pageScrollerRef} aria-label="Document scroll area" onScroll={() => { if (companyWorkspace) setPageNumber(visiblePacketPage()); }} className={`min-w-0 overflow-auto rounded-lg bg-slate-800 p-2 ${companyWorkspace ? "min-h-0 overscroll-contain" : ""}`}>
        {companyWorkspace ? pdf && Array.from({ length: pageCount }, (_, index) => <AvowPacketPage key={`${src}:${attempt}:${index + 1}`} pdf={pdf} page={index + 1} src={src} attempt={attempt} scroller={pageScrollerRef}
          registerHost={registerPacketHost} onReady={packetPageReady} onError={packetPageError} onSelect={setPageNumber}>{pageContents(index + 1)}</AvowPacketPage>) : <div ref={pageHostRef} className="relative mx-auto w-full max-w-[1400px] bg-white shadow-lg" style={{ aspectRatio: `${pageSize.width} / ${pageSize.height}`, cursor: armedType && ready ? "crosshair" : "auto" }} onClick={onPageClick} aria-label={`PDF page ${pageNumber}`} role="application" aria-describedby="avow-placement-help"><canvas ref={canvasRef} className="pointer-events-none block h-full w-full" aria-label={`Source PDF page ${pageNumber}`} role="img" />{pageContents(pageNumber)}</div>}
      </div>
      <aside className={`min-w-0 rounded-lg border border-slate-700 bg-slate-900 p-3 ${companyWorkspace ? "min-h-0 space-y-3 overflow-y-auto overscroll-contain" : ""}`} aria-label="Field inspector">{companyWorkspace && <><h3 className="text-sm font-semibold">Tools</h3>{fieldPalette}{fields.length >= MAX_SUGGESTED_FIELDS && <p className="text-xs text-amber-200">200-field limit reached. Remove a field before adding another.</p>}{suggestFields && <details className="rounded-lg border border-violet-400/50 p-2"><summary className={`min-h-11 cursor-pointer text-sm font-medium ${focusRing}`}><ScanLine size={16} aria-hidden="true" className="mr-2 inline-block" />Analyze document (experimental)</summary><div className="mt-2">{suggestionPanel}</div></details>}</>}
        {companyWorkspace && sizeValidation.pending && <p role="status" className="text-xs text-slate-300">Checking signature sizes against actual PDF pages…</p>}
        {companyWorkspace && sizeValidation.issues.length > 0 && <div role="alert" aria-label="Signature size issues" className="rounded border border-amber-400/60 p-2 text-xs text-amber-100"><p>Adjust undersized signature fields before continuing. Existing fields have not been changed.</p>{sizeValidation.issues.map(issue => <button key={issue.fieldId} type="button" disabled={disabled} className={`mt-2 block text-left underline ${focusRing}`} onClick={() => { setSelectedId(issue.fieldId); viewPage(issue.page); }}>{fields.find(field => field.id === issue.fieldId)?.label || "Signature"} · Page {issue.page}: {issue.message}</button>)}</div>}
        {sizeActionMessage && <p role="status" className="rounded border border-amber-400/60 p-2 text-xs text-amber-100">{sizeActionMessage}</p>}
        {selectedField ? <><h3 className="text-sm font-semibold">{companyWorkspace ? "Edit field" : "Field inspector"}</h3><p className="mt-1 text-xs text-slate-300">{selectedRecipient?.name || "Choose a signer"} · {selectedField.type}</p>{!companyWorkspace && <p className="mt-2 text-xs text-slate-400">Drag to move. Pull any corner to resize. Arrow keys adjust the focused field or corner; hold Shift for larger steps.</p>}
        {companyWorkspace && selectedField.type === "signature" && <p className="mt-2 text-xs text-slate-300">Signature only · Identity details in the completion certificate.</p>}
        {selectedSizeIssue && <div className="mt-2 rounded border border-amber-400/60 p-2 text-xs text-amber-100"><p>{selectedSizeIssue.message} Enlarge in clear space, or reposition it. The original baseline is preserved where possible; review any correction.</p><button type="button" onClick={() => void repairSignature()} disabled={inspectorDisabled} className={`mt-2 w-full ${control}`}>{repairing ? "Checking clear space…" : "Enlarge signature field"}</button></div>}
        <label htmlFor="avow-inspector-label" className="mt-3 block text-xs text-slate-300">Label<input id="avow-inspector-label" value={selectedField.label} disabled={inspectorDisabled} onChange={event => updateField(selectedField.id, { label: event.target.value.slice(0, 256) })} className={`mt-1 w-full ${control}`} /></label>
        <label htmlFor="avow-inspector-type" className="mt-3 block text-xs text-slate-300">Field type<select id="avow-inspector-type" value={selectedField.type} disabled={inspectorDisabled} onChange={event => updateField(selectedField.id, { type: event.target.value as AvowField["type"] })} className={`mt-1 w-full ${control}`}>{FIELD_TYPES.map(type => <option key={type} value={type}>{typeLabel(type)}</option>)}</select></label>
        <label htmlFor="avow-inspector-recipient" className="mt-3 block text-xs text-slate-300">Signer<select id="avow-inspector-recipient" value={selectedRecipient?.id ?? ""} disabled={inspectorDisabled || !signers.length} onChange={event => { if (signers.some(signer => signer.id === event.target.value)) updateField(selectedField.id, { recipientId: event.target.value }); }} className={`mt-1 w-full ${control}`}>{!selectedRecipient && <option value="">Choose signer</option>}{signers.map(recipient => <option key={recipient.id} value={recipient.id}>{recipient.name}</option>)}</select></label>
        <label htmlFor="avow-inspector-required" className="mt-3 flex min-h-11 items-center gap-2 text-xs text-slate-300"><input id="avow-inspector-required" type="checkbox" checked={selectedField.required} disabled={inspectorDisabled} onChange={event => updateField(selectedField.id, { required: event.target.checked })} className={`size-4 accent-violet-500 ${focusRing}`} />Required</label>
        <details className="mt-4 rounded border border-slate-700 p-2"><summary className={`cursor-pointer text-xs text-slate-300 ${focusRing}`}>Precise position (optional)</summary><div className="mt-3 grid grid-cols-2 gap-2">{([ ["page", "Page", selectedField.page], ["x", "X (%)", selectedField.x], ["y", "Y (%)", selectedField.y], ["width", "Width (%)", selectedField.width], ["height", "Height (%)", selectedField.height] ] as const).map(([key, label, value]) => <label key={key} htmlFor={`avow-${key === "page" ? "position-page" : key}`} className="text-xs text-slate-300">{label}<input id={`avow-${key === "page" ? "position-page" : key}`} type="number" min={key === "width" || key === "height" ? Math.max(1, fieldMinimum(selectedField)?.[key] ?? 1) : key === "page" ? 1 : 0} max={key === "page" ? pageCount || 250 : 100} step={key === "page" ? 1 : "any"} value={value} disabled={inspectorDisabled} onChange={event => inputNumber(selectedField, key, event.target.value)} className={`mt-1 w-full ${control}`} /></label>)}</div></details>
        <button type="button" aria-label="Remove field" title="Remove field" onClick={() => { updateFields(latest.current.fields.filter(field => field.id !== selectedField.id)); setSelectedId(null); }} disabled={inspectorDisabled} className={`mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded border border-rose-400/70 px-3 py-1.5 text-rose-200 disabled:opacity-50 ${focusRing}`}>{companyWorkspace && <Trash2 size={16} aria-hidden="true" />}{companyWorkspace ? "Remove" : "Remove field"}</button>
      </> : <p className="text-sm text-slate-300">{companyWorkspace ? "Select a field to edit." : "Drag a field from the palette onto the PDF, or tap a field type and then its position. Select an existing field to move it or resize its corners. Optional numeric controls appear under Precise position."}</p>}</aside>
    </div>}
    {(!companyWorkspace && !rendered || loading) && !error && <p role="status" className="text-sm text-slate-300">Loading source PDF…</p>}
    {!loading && !error && !signers.length && <p role="alert" className="text-sm text-amber-200">Add a signing recipient before placing fields. Copy-only recipients cannot receive fields.</p>}
  </section>;
}
