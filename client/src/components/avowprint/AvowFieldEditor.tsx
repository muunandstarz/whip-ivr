import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { loadDocgenPdf } from "@/lib/docgenPdfRenderer";
import type { AvowField, AvowRecipient } from "@shared/avowprint";

export type AvowFieldEditorProps = {
  src: string;
  fields: AvowField[];
  recipients: AvowRecipient[];
  onChange: (fields: AvowField[]) => void;
  disabled?: boolean;
};

type PageSize = { width: number; height: number };
type Drag = { id: string; pointerId: number; x: number; y: number; width: number; height: number; rect: DOMRect };

const MAX_BYTES = 100 * 1024 * 1024;
const MAX_PAGES = 250;
const FIELD_TYPES: AvowField["type"][] = ["signature", "initials", "name", "date", "text", "checkbox"];
const DEFAULT_SIZE: Record<AvowField["type"], { width: number; height: number }> = {
  signature: { width: 28, height: 7 }, initials: { width: 12, height: 7 }, name: { width: 24, height: 6 }, date: { width: 18, height: 6 }, text: { width: 28, height: 8 }, checkbox: { width: 7, height: 7 },
};
const COLORS = ["#2563eb", "#7c3aed", "#0891b2", "#c2410c", "#15803d", "#be123c", "#9333ea"];

function makeId() {
  return `field-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}
function clamp(value: number, min: number, max: number) { return Math.min(max, Math.max(min, value)); }
function signerRecipients(recipients: AvowRecipient[]) { return recipients.filter(recipient => recipient.role === "signer"); }

export default function AvowFieldEditor({ src, fields, recipients, onChange, disabled = false }: AvowFieldEditorProps) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>({ width: 612, height: 792 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedType, setSelectedType] = useState<AvowField["type"]>("signature");
  const [selectedRecipientId, setSelectedRecipientId] = useState("");
  const [selectedRequired, setSelectedRequired] = useState(true);
  const [selectedLabel, setSelectedLabel] = useState("");
  const [drag, setDrag] = useState<Drag | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pageHostRef = useRef<HTMLDivElement>(null);
  const loadGeneration = useRef(0);
  const renderTask = useRef<RenderTask | undefined>(undefined);
  const pdfTask = useRef<PDFDocumentLoadingTask | undefined>(undefined);
  const signers = useMemo(() => signerRecipients(recipients), [recipients]);
  const pageCount = pdf?.numPages ?? 0;
  const currentFields = fields.filter(field => field.page === pageNumber);
  const selectedField = fields.find(field => field.id === selectedId) ?? null;
  const selectedRecipient = signers.find(recipient => recipient.id === (selectedField?.recipientId ?? selectedRecipientId));

  const updateFields = useCallback((next: AvowField[]) => { if (!disabled) onChange(next); }, [disabled, onChange]);
  const updateField = useCallback((id: string, patch: Partial<AvowField>) => {
    if (disabled) return;
    updateFields(fields.map(field => field.id === id ? { ...field, ...patch } : field));
  }, [disabled, fields, updateFields]);

  useEffect(() => {
    if (!selectedField) return;
    setSelectedType(selectedField.type); setSelectedRecipientId(selectedField.recipientId); setSelectedRequired(selectedField.required); setSelectedLabel(selectedField.label);
  }, [selectedField]);

  useEffect(() => {
    const generation = ++loadGeneration.current;
    let disposed = false;
    const abort = new AbortController();
    setPdf(null); setError(false); setLoading(true); setPageNumber(1); setPageSize({ width: 612, height: 792 }); setSelectedId(null);
    renderTask.current?.cancel(); renderTask.current = undefined;
    void (async () => {
      const response = await fetch(src, { signal: abort.signal, credentials: "same-origin" });
      if (!response.ok) throw new Error("PDF unavailable");
      const length = Number(response.headers.get("content-length") || 0);
      if (length > MAX_BYTES) throw new Error("PDF is larger than 100 MiB");
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > MAX_BYTES) throw new Error("PDF is larger than 100 MiB");
      if (disposed || generation !== loadGeneration.current) return;
      const task = await loadDocgenPdf(new Uint8Array(buffer));
      pdfTask.current = task;
      if (disposed || generation !== loadGeneration.current) { await task.destroy(); return; }
      const document = await task.promise;
      if (disposed || generation !== loadGeneration.current) { await task.destroy(); return; }
      if (document.numPages < 1 || document.numPages > MAX_PAGES) { await task.destroy(); throw new Error("PDF must contain between 1 and 250 pages"); }
      setPdf(document); setLoading(false);
    })().catch(() => { if (!disposed && generation === loadGeneration.current) { setPdf(null); setLoading(false); setError(true); } });
    return () => { disposed = true; abort.abort(); renderTask.current?.cancel(); renderTask.current = undefined; const task = pdfTask.current; pdfTask.current = undefined; if (task) void task.destroy(); };
  }, [src, attempt]);

  useEffect(() => {
    if (!pdf || !canvasRef.current || !pageHostRef.current) return;
    let disposed = false;
    const canvas = canvasRef.current;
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
      canvas.style.width = `${Math.ceil(viewport.width / density)}px`; canvas.style.height = `${Math.ceil(viewport.height / density)}px`;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas unavailable");
      const task = page.render({ canvas, canvasContext: context, viewport, background: "rgb(255,255,255)" });
      renderTask.current = task;
      await task.promise;
    })().catch(() => { if (!disposed) setError(true); });
    return () => { disposed = true; renderTask.current?.cancel(); renderTask.current = undefined; };
  }, [pdf, pageNumber]);

  const addField = useCallback((x = 8, y = 8) => {
    if (disabled || !signers.length) return;
    const size = DEFAULT_SIZE[selectedType];
    const width = Math.min(size.width, 100 - x); const height = Math.min(size.height, 100 - y);
    const field: AvowField = { id: makeId(), recipientId: selectedRecipientId || signers[0].id, type: selectedType, page: pageNumber, x: clamp(x, 0, 100 - width), y: clamp(y, 0, 100 - height), width, height, required: selectedRequired, label: selectedLabel || `${selectedType[0].toUpperCase()}${selectedType.slice(1)} field` };
    updateFields([...fields, field]); setSelectedId(field.id);
  }, [disabled, fields, pageNumber, selectedLabel, selectedRequired, selectedRecipientId, selectedType, signers, updateFields]);

  const onPageClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (disabled || !signers.length || event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    addField(clamp(((event.clientX - rect.left) / rect.width) * 100, 0, 99), clamp(((event.clientY - rect.top) / rect.height) * 100, 0, 99));
  };
  const beginDrag = (event: React.PointerEvent<HTMLButtonElement>, field: AvowField) => {
    if (disabled) return;
    event.stopPropagation(); event.currentTarget.setPointerCapture?.(event.pointerId);
    const rect = pageHostRef.current?.getBoundingClientRect(); if (!rect) return;
    setSelectedId(field.id); setDrag({ id: field.id, pointerId: event.pointerId, x: field.x, y: field.y, width: field.width, height: field.height, rect });
  };
  const moveDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const x = clamp(drag.x + ((event.clientX - (drag.rect.left + (drag.x / 100) * drag.rect.width)) / drag.rect.width) * 100, 0, 100 - drag.width);
    const y = clamp(drag.y + ((event.clientY - (drag.rect.top + (drag.y / 100) * drag.rect.height)) / drag.rect.height) * 100, 0, 100 - drag.height);
    updateField(drag.id, { x, y });
  };
  const endDrag = () => setDrag(null);

  const inputNumber = (field: AvowField, key: "page" | "x" | "y" | "width" | "height", raw: string) => {
    if (raw.trim() === "") return;
    const value = Number(raw); if (!Number.isFinite(value)) return;
    if (key === "page") updateField(field.id, { page: Math.round(clamp(value, 1, pageCount || 250)) });
    else if (key === "x" || key === "y") updateField(field.id, { [key]: clamp(value, 0, 100 - (key === "x" ? field.width : field.height)) });
    else updateField(field.id, { [key]: clamp(value, 1, 100 - (key === "width" ? field.x : field.y)) });
  };

  return <section aria-label="AvowPrint field tagging editor" className="flex min-w-0 flex-col gap-3 rounded-xl border border-slate-700 bg-slate-950 p-3 text-slate-100 shadow-sm">
    <header className="flex min-w-0 flex-wrap items-start gap-3 border-b border-slate-800 pb-3">
      <div className="min-w-0 flex-1"><h2 className="text-base font-semibold">Tag signing fields</h2><p className="mt-1 text-xs leading-relaxed text-slate-300">Tagging only — no signatures are collected and no certification preview is created.</p></div>
      <div className="flex max-w-full flex-wrap items-center gap-2 text-xs"><label htmlFor="avow-recipient" className="sr-only">Signing recipient</label><select id="avow-recipient" value={selectedRecipientId || signers[0]?.id || ""} onChange={event => setSelectedRecipientId(event.target.value)} disabled={disabled || !signers.length} className="max-w-[12rem] rounded-md border border-slate-600 bg-slate-900 px-2 py-1.5 text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"><option value="">Choose signer</option>{signers.map(recipient => <option key={recipient.id} value={recipient.id}>{recipient.name}</option>)}</select><label htmlFor="avow-field-type" className="sr-only">Field type</label><select id="avow-field-type" value={selectedType} onChange={event => setSelectedType(event.target.value as AvowField["type"])} disabled={disabled || !signers.length} className="rounded-md border border-slate-600 bg-slate-900 px-2 py-1.5 text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">{FIELD_TYPES.map(type => <option key={type} value={type}>{type[0].toUpperCase() + type.slice(1)}</option>)}</select><button type="button" onClick={() => addField()} disabled={disabled || !signers.length} className="rounded-md bg-violet-600 px-3 py-1.5 font-medium text-white hover:bg-violet-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 disabled:cursor-not-allowed disabled:opacity-50">Add field</button></div>
    </header>
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs text-slate-300"><div className="flex items-center gap-2"><button type="button" aria-label="Previous page" onClick={() => setPageNumber(value => Math.max(1, value - 1))} disabled={disabled || !pdf || pageNumber <= 1} className="rounded border border-slate-600 px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 disabled:opacity-40">Previous</button><label htmlFor="avow-page" className="sr-only">PDF page</label><select id="avow-page" value={pageNumber} onChange={event => setPageNumber(Number(event.target.value))} disabled={disabled || !pdf} className="rounded border border-slate-600 bg-slate-900 px-2 py-1 text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">{Array.from({ length: pageCount }, (_, index) => <option key={index + 1} value={index + 1}>Page {index + 1}</option>)}</select><button type="button" aria-label="Next page" onClick={() => setPageNumber(value => Math.min(pageCount, value + 1))} disabled={disabled || !pdf || pageNumber >= pageCount} className="rounded border border-slate-600 px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 disabled:opacity-40">Next</button></div><span aria-live="polite">{pdf ? `${pageNumber} of ${pageCount} pages` : "PDF preview"}</span></div>
    {error ? <div role="alert" className="rounded-lg border border-rose-400/50 bg-rose-950/40 p-4 text-sm"><p>The PDF could not be displayed. Your draft fields are unchanged.</p><button type="button" onClick={() => setAttempt(value => value + 1)} disabled={disabled} className="mt-3 rounded border border-slate-500 px-3 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 disabled:opacity-50">Retry preview</button></div> : <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="min-w-0 overflow-auto rounded-lg bg-slate-800 p-2" onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}><div ref={pageHostRef} className="relative mx-auto w-full max-w-[1400px] cursor-crosshair bg-white shadow-lg" style={{ aspectRatio: `${pageSize.width} / ${pageSize.height}` }} onClick={onPageClick} aria-label={`PDF page ${pageNumber}`} role="application"><canvas ref={canvasRef} className="pointer-events-none block h-full w-full" aria-label={`Source PDF page ${pageNumber}`} role="img" />{currentFields.map((field, index) => { const recipient = recipients.find(item => item.id === field.recipientId); const color = COLORS[Math.max(0, recipients.findIndex(item => item.id === field.recipientId)) % COLORS.length]; return <button key={field.id} type="button" aria-label={`${field.label || field.type}, ${recipient?.name || "unknown signer"}`} onClick={event => { event.stopPropagation(); setSelectedId(field.id); }} onPointerDown={event => beginDrag(event, field)} className="absolute flex min-h-5 min-w-5 items-center justify-center overflow-hidden rounded border-2 px-1 text-left text-[10px] font-semibold shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" style={{ left: `${field.x}%`, top: `${field.y}%`, width: `${field.width}%`, height: `${field.height}%`, borderColor: color, backgroundColor: `${color}28`, color }} title={`${recipient?.name || "Signer"}: ${field.type}`}><span className="truncate">{field.label || field.type}{index < 3 ? "" : ""}</span></button>; })}</div></div>
      <aside className="min-w-0 rounded-lg border border-slate-700 bg-slate-900 p-3" aria-label="Field inspector">{selectedField ? <><h3 className="text-sm font-semibold">Field inspector</h3><p className="mt-1 text-xs text-slate-300">{selectedRecipient?.name || "Signer"} · {selectedField.type}</p><div className="mt-3 grid grid-cols-2 gap-2">{([ ["page", "Page", selectedField.page], ["x", "X (%)", selectedField.x], ["y", "Y (%)", selectedField.y], ["width", "Width (%)", selectedField.width], ["height", "Height (%)", selectedField.height] ] as const).map(([key, label, value]) => <label key={key} htmlFor={`avow-${key}`} className="text-xs text-slate-300">{label}<input id={`avow-${key}`} type="number" min={key === "page" ? 1 : 0} max={key === "page" ? pageCount || 250 : 100} step="any" value={value} disabled={disabled} onChange={event => inputNumber(selectedField, key, event.target.value)} className="mt-1 w-full rounded border border-slate-600 bg-slate-950 px-2 py-1.5 text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 disabled:opacity-50" /></label>)}</div><label htmlFor="avow-inspector-label" className="mt-3 block text-xs text-slate-300">Label<input id="avow-inspector-label" value={selectedField.label} disabled={disabled} onChange={event => updateField(selectedField.id, { label: event.target.value.slice(0, 256) })} className="mt-1 w-full rounded border border-slate-600 bg-slate-950 px-2 py-1.5 text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 disabled:opacity-50" /></label><label htmlFor="avow-inspector-type" className="mt-3 block text-xs text-slate-300">Field type<select id="avow-inspector-type" value={selectedField.type} disabled={disabled} onChange={event => updateField(selectedField.id, { type: event.target.value as AvowField["type"] })} className="mt-1 w-full rounded border border-slate-600 bg-slate-950 px-2 py-1.5 text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 disabled:opacity-50">{FIELD_TYPES.map(type => <option key={type} value={type}>{type}</option>)}</select></label><label htmlFor="avow-inspector-recipient" className="mt-3 block text-xs text-slate-300">Signer<select id="avow-inspector-recipient" value={selectedField.recipientId} disabled={disabled} onChange={event => updateField(selectedField.id, { recipientId: event.target.value })} className="mt-1 w-full rounded border border-slate-600 bg-slate-950 px-2 py-1.5 text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 disabled:opacity-50">{signers.map(recipient => <option key={recipient.id} value={recipient.id}>{recipient.name}</option>)}</select></label><label htmlFor="avow-inspector-required" className="mt-3 flex items-center gap-2 text-xs text-slate-300"><input id="avow-inspector-required" type="checkbox" checked={selectedField.required} disabled={disabled} onChange={event => updateField(selectedField.id, { required: event.target.checked })} className="size-4 accent-violet-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400" />Required</label><button type="button" onClick={() => { updateFields(fields.filter(field => field.id !== selectedField.id)); setSelectedId(null); }} disabled={disabled} className="mt-4 w-full rounded border border-rose-400/70 px-3 py-1.5 text-rose-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:opacity-50">Remove field</button></> : <p className="text-sm text-slate-300">Select a field or use Add field, then adjust its normalized coordinates here.</p>}</aside>
    </div>}
    {loading && !error && <p role="status" className="text-sm text-slate-300">Loading source PDF…</p>}
    {!loading && !error && !signers.length && <p role="alert" className="text-sm text-amber-200">Add a signing recipient before placing fields. Copy-only recipients cannot receive fields.</p>}
  </section>;
}
