import type { PDFDocumentProxy } from "pdfjs-dist";
import type { AvowField } from "@shared/avowprint";
import { AVOW_SIGNATURE_MIN_HEIGHT_POINTS, getAvowSignatureSizeIssue } from "@shared/avowprintFieldSize";
import { extractPdfHorizontalLines, type PdfHorizontalLine } from "./avowPdfLines";

export type SuggestedField = Omit<AvowField, "id" | "recipientId"> & { placement?: "line" | "approximate"; sizeIssue?: string };
type NativeText = { str: string; width: number; height: number; transform: number[]; dir?: string };
type Viewport = { width: number; height: number; rotation?: number; transform: number[] };
type Box = { left: number; top: number; width: number; height: number };
type Entry = { item: NativeText; box: Box; index: number };
type Label = { text: string; box: Box; parts: Entry[]; hint: NonNullable<ReturnType<typeof fieldLabel>> };
export const MAX_SUGGESTED_FIELDS = 200;
const MAX_TEXT_ITEMS = 10_000;
const LABEL_NAMES = ["signature", "signer signature", "signature of signer", "initials", "name", "full name", "printed name", "signer name", "date", "date signed", "signature date"];
const LABEL = /^(signature|signer signature|signature of signer|initials|name|full name|printed name|signer name|date|date signed|signature date)\s*[:.]?\s*(?:(\(\s*optional\s*\)|\[\s*optional\s*\]|optional)\s*[:.]?\s*)?(_[\s_]*_{2,})?$/i;
const BLANK = /^_{3,}(?:\s+_{3,})*$/;
const normalizedText = (text: string) => text.normalize("NFKC").trim().replace(/\s+/g, " ");

/** Exact short labels only; neither prose nor an inline filled value is a label. */
export function fieldLabel(text: string): { type: SuggestedField["type"]; label: string; blankStart: number; required: boolean } | null {
  const match = normalizedText(text).match(LABEL);
  if (!match) return null;
  const label = match[1];
  const type = /date/i.test(label) ? "date" : /signature/i.test(label) ? "signature" : /initials/i.test(label) ? "initials" : "name";
  return { type, label, blankStart: match[3] ? text.indexOf("_") : -1, required: !match[2] };
}

function supportedViewport(viewport: Viewport) {
  if (!Array.isArray(viewport.transform)) return false;
  const [a, b, c, d, e, f] = viewport.transform ?? [];
  return [a, b, c, d, e, f, viewport.width, viewport.height].every(Number.isFinite) &&
    viewport.width > 0 && viewport.height > 0 && (viewport.rotation ?? 0) % 360 === 0 &&
    a > 0 && d < 0 && Math.abs(b) < 0.001 && Math.abs(c) < 0.001;
}
function textBox(item: NativeText, viewport: Viewport): Box | null {
  if (!Array.isArray(item.transform)) return null;
  const [a, b, c, d, x, y] = item.transform ?? [];
  if (![a, b, c, d, x, y, item.width, item.height].every(Number.isFinite) ||
    a <= 0 || d <= 0 || Math.abs(b) > 0.001 || Math.abs(c) > 0.001 || item.width <= 0 || item.height <= 0 || item.dir === "rtl" || item.dir === "ttb") return null;
  const [vx, , , vy, ox, oy] = viewport.transform;
  return { left: vx * x + ox, top: vy * (y + item.height) + oy, width: vx * item.width, height: -vy * item.height };
}
const right = (box: Box) => box.left + box.width;
const bottom = (box: Box) => box.top + box.height;
const sameBaseline = (a: Box, b: Box) => Math.abs(bottom(a) - bottom(b)) <= Math.max(3, a.height / 3);
const intersects = (a: Box, b: Box) => Math.min(right(a), right(b)) - Math.max(a.left, b.left) > 0.5 && Math.min(bottom(a), bottom(b)) - Math.max(a.top, b.top) > 0.5;
const sameBox = (a: Box, b: Box) => Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.width - b.width) < 0.5;

/** Suppress occupied locations regardless of field type or recipient. */
export function overlapsSuggestedField(a: Pick<AvowField, "page" | "x" | "y" | "width" | "height">, b: Pick<AvowField, "page" | "x" | "y" | "width" | "height">) {
  if (a.page !== b.page) return false;
  const width = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const height = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return width * height > 0 && width * height >= Math.min(a.width * a.height, b.width * b.height) * 0.25;
}

const labelPrefix = (text: string) => {
  const prefix = normalizedText(text).toLowerCase().replace(/[:.()[\]]/g, "").replace(/\s+/g, " ").trim();
  return LABEL_NAMES.some(name => [name, `${name} optional`].some(value => value.startsWith(prefix)));
};

/** Join short font fragments by geometry, not PDF extraction order. */
function collectLabels(entries: Entry[], nearby: (box: Box, margin?: number) => Entry[]): Label[] {
  const consumed = new Set<number>();
  const labels: Label[] = [];
  for (const entry of [...entries].sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left)) {
    if (consumed.has(entry.index) || entry.item.str.length > 160) continue;
    let text = normalizedText(entry.item.str);
    if (!fieldLabel(text) && !labelPrefix(text)) continue;
    let box = entry.box;
    const parts = [entry];
    while (parts.length < 8 && !text.includes("_")) {
      const next = nearby(box).filter(other => !consumed.has(other.index) && !parts.includes(other) && other.item.str.length <= 40 &&
        sameBaseline(box, other.box) && other.box.left >= right(box) - 1 && other.box.left - right(box) <= Math.max(4, box.height * 1.5))
        .sort((a, b) => a.box.left - b.box.left)[0];
      if (!next || BLANK.test(next.item.str.trim())) break;
      const variants = [`${text} ${normalizedText(next.item.str)}`, `${text}${normalizedText(next.item.str)}`];
      const joined = variants.find(value => fieldLabel(value)) ?? variants.find(labelPrefix);
      if (!joined) break;
      text = normalizedText(joined).replace(/\s+([:.])/g, "$1");
      box = { left: box.left, top: Math.min(box.top, next.box.top), width: right(next.box) - box.left, height: Math.max(bottom(box), bottom(next.box)) - Math.min(box.top, next.box.top) };
      parts.push(next);
    }
    const hint = fieldLabel(text);
    if (!hint) continue;
    parts.forEach(part => consumed.add(part.index));
    if (!labels.some(label => label.hint.type === hint.type && sameBox(label.box, box))) labels.push({ text, box, parts, hint });
  }
  return labels;
}

/** A line must belong to the caption's column, not merely be somewhere nearby. */
function lineScore(line: PdfHorizontalLine, box: Box): number | null {
  const maxDistance = Math.max(48, box.height * 5);
  const aligned = Math.abs(line.left - box.left) <= Math.max(12, box.height * 2) && line.right >= box.left + Math.min(box.width, box.height);
  if (aligned && line.y >= bottom(box) + 2 && line.y - bottom(box) <= maxDistance) return line.y - bottom(box) + Math.abs(line.left - box.left) * 2;
  if (aligned && line.y <= box.top - 2 && box.top - line.y <= maxDistance) return box.top - line.y + Math.abs(line.left - box.left) * 2;
  const gap = line.left - right(box);
  if (gap >= 2 && gap <= Math.max(40, box.height * 3) && line.y >= box.top && line.y <= bottom(box) + box.height / 2) return Math.abs(line.y - bottom(box)) + gap / 2;
  return null;
}

/**
 * Native text supplies labels; optional painted-line geometry supplies targets.
 * Text-only/underscore placement is always approximate. All results are review
 * candidates, never approved fields or an exhaustive analysis of a PDF.
 */
export function suggestPageFields(items: unknown[], viewport: Viewport, page: number, existing: readonly AvowField[] = [], limit = MAX_SUGGESTED_FIELDS, horizontalLines?: readonly PdfHorizontalLine[], readableSignatures = false): SuggestedField[] {
  if (!supportedViewport(viewport) || !Number.isInteger(page) || page < 1 || page > 250 || !Number.isFinite(limit) || limit <= 0) return [];
  const native = items.slice(0, MAX_TEXT_ITEMS).filter((item): item is NativeText => !!item && typeof item === "object" && "str" in item && typeof item.str === "string");
  const seenEntries = new Set<string>();
  const entries = native.map((item, index) => ({ item, box: textBox(item, viewport), index })).filter((entry): entry is Entry => !!entry.box && !!entry.item.str.trim())
    .filter(entry => entry.box.left >= 0 && entry.box.top >= 0 && right(entry.box) <= viewport.width && bottom(entry.box) <= viewport.height).filter(entry => {
    const key = JSON.stringify([entry.item.str, entry.box.left, entry.box.top, entry.box.width, entry.box.height]);
    if (seenEntries.has(key)) return false;
    seenEntries.add(key); return true;
  });
  // Small vertical buckets keep occupancy/blank searches local on dense pages.
  const rowHeight = Math.max(24, viewport.height * 0.03);
  const rows = new Map<number, Entry[]>();
  for (const entry of entries) {
    if (entry.box.top < 0 || bottom(entry.box) > viewport.height) continue;
    for (let row = Math.floor(entry.box.top / rowHeight); row <= Math.floor(bottom(entry.box) / rowHeight); row++) {
      const bucket = rows.get(row) ?? [];
      bucket.push(entry); rows.set(row, bucket);
    }
  }
  const nearby = (box: Box, margin = 0) => {
    const found = new Set<Entry>();
    for (let row = Math.floor((box.top - margin) / rowHeight); row <= Math.floor((bottom(box) + margin) / rowHeight); row++) {
      for (const entry of rows.get(row) ?? []) found.add(entry);
    }
    return Array.from(found);
  };
  const labels = collectLabels(entries, nearby);
  const lines = (horizontalLines ?? []).filter(line => [line.left, line.right, line.y, line.thickness].every(Number.isFinite) &&
    line.left >= 0 && line.right <= viewport.width && line.y >= 0 && line.y <= viewport.height && line.right - line.left >= viewport.width * 0.01 && line.thickness > 0 && line.thickness <= 3)
    .filter((line, index, all) => !all.slice(0, index).some(other => Math.abs(other.left - line.left) < 0.5 && Math.abs(other.right - line.right) < 0.5 && Math.abs(other.y - line.y) < 0.5));
  const usedLines = new Set<PdfHorizontalLine>();
  const suggestions: SuggestedField[] = [];
  for (const caption of labels) {
    if (suggestions.length >= Math.min(Math.floor(limit), MAX_SUGGESTED_FIELDS)) break;
    const { text, box: labelBox, parts, hint: label } = caption;
    const neighbors = nearby(labelBox, Math.max(60, labelBox.height * 5));
    const own = (other: Entry) => parts.some(part => other.index === part.index || (other.item.str === part.item.str && sameBox(other.box, part.box)));
    // A separate value/prose immediately after a label is not an empty form area.
    if (neighbors.some(other => !own(other) && !BLANK.test(other.item.str.trim()) && !fieldLabel(other.item.str) && sameBaseline(labelBox, other.box) && other.box.left >= right(labelBox) - 1 && other.box.left - right(labelBox) <= Math.max(40, labelBox.height * 3))) continue;
    let blankBox: Box;
    let lineAligned = false;
    const coversCaption = (line: PdfHorizontalLine, box: Box) => line.left <= box.left + 1 && line.right >= box.left + Math.min(box.width, box.height);
    if (lines.some(line => !usedLines.has(line) && coversCaption(line, labelBox) && Math.min(Math.abs(line.y - labelBox.top), Math.abs(line.y - bottom(labelBox))) <= Math.max(48, labelBox.height * 5) &&
      labels.some(other => other !== caption && sameBaseline(labelBox, other.box) && coversCaption(line, other.box)))) continue;
    const plausible = lines.map(line => ({ line, score: lineScore(line, labelBox) })).filter((match): match is { line: PdfHorizontalLine; score: number } => match.score !== null);
    const available = plausible.filter(match => !usedLines.has(match.line)).sort((a, b) => a.score - b.score);
    if (available.length) {
      // Equal/near-equal alternatives and a stroke spanning multiple captions
      // are ambiguous (including table rules); never guess a target in that case.
      if (available.length > 1 && available[1].score - available[0].score <= Math.max(6, labelBox.height * 0.6)) continue;
      const { line } = available[0];
      usedLines.add(line); // Reserve even an occupied/manual target, so the next caption cannot steal it.
      if (labels.some(other => other !== caption && sameBaseline(labelBox, other.box) && line.left <= other.box.left + 1 && line.right >= other.box.left + Math.min(other.box.width, other.box.height))) continue;
      let height = Math.max(labelBox.height * 2, viewport.height * 0.02);
      if (line.y > bottom(labelBox)) height = Math.min(height, line.y - bottom(labelBox) - 2);
      if (height < viewport.height * 0.01) continue;
      blankBox = { left: line.left, top: line.y - height, width: line.right - line.left, height };
      lineAligned = true;
    } else if (plausible.length) {
      // This caption has a real target already claimed by another caption.
      continue;
    } else if (label.blankStart >= 0) {
      // Native text has no per-glyph advances; inline placement is approximate.
      const fraction = label.blankStart / text.length;
      blankBox = { ...labelBox, left: labelBox.left + labelBox.width * fraction, width: labelBox.width * (1 - fraction) };
    } else {
      const blanks = neighbors.filter(other => other.item.str.length <= 160 && BLANK.test(other.item.str.trim()));
      const adjacent = blanks.filter(({ box }) =>
        (sameBaseline(labelBox, box) && box.left >= right(labelBox) - 1 && box.left - right(labelBox) <= Math.max(40, labelBox.height * 3)) ||
        (Math.abs(box.left - labelBox.left) <= labelBox.height &&
          ((bottom(box) <= labelBox.top && labelBox.top - bottom(box) <= labelBox.height * 2) ||
           (box.top >= bottom(labelBox) && box.top - bottom(labelBox) <= labelBox.height * 2))));
      const unique = adjacent.filter((candidate, index) => !adjacent.slice(0, index).some(other => sameBox(other.box, candidate.box)));
      if (unique.length > 1) continue;
      if (unique.length === 1) blankBox = unique[0].box;
      else {
        if (blanks.some(({ box }) => (sameBaseline(labelBox, box) && box.left >= right(labelBox)) || Math.abs(box.left - labelBox.left) <= labelBox.height ||
          (box.left >= right(labelBox) - 1 && box.left - right(labelBox) <= Math.max(40, labelBox.height * 3)))) continue;
        const signingContext = labels.some(other => (other.hint.type === "signature" || other.hint.type === "initials") &&
          Math.abs(other.box.left - labelBox.left) < viewport.width * 0.5 && Math.abs(bottom(other.box) - bottom(labelBox)) <= labelBox.height * 4);
        if ((label.label.toLowerCase() === "name" || (label.type === "date" && !text.includes(":"))) && !signingContext) continue;
        const width = viewport.width * ({ signature: 0.3, name: 0.26, date: 0.16, initials: 0.08 }[label.type as "signature" | "name" | "date" | "initials"]);
        const gap = Math.max(4, labelBox.height / 2);
        const left = text.includes(":") ? right(labelBox) + gap : labelBox.left;
        let availableWidth = Math.min(width, viewport.width - left);
        for (const other of labels) {
          if (other !== caption && sameBaseline(labelBox, other.box) && other.box.left > left) availableWidth = Math.min(availableWidth, other.box.left - left - gap);
        }
        if (availableWidth < width * 0.5) continue;
        blankBox = { left, top: text.includes(":") ? labelBox.top : labelBox.top - gap - labelBox.height, width: availableWidth, height: labelBox.height };
      }
    }
    let height = lineAligned ? blankBox.height : Math.max(blankBox.height * 2, viewport.height * 0.02);
    // A compact signature may occupy a bounded subset of the same real rule.
    // Preserve its actual left edge and baseline, never widen a short rule, and
    // leave non-signature line extents unchanged. Apply never modifies old fields.
    if (readableSignatures && label.type === "signature") {
      blankBox = { ...blankBox, width: Math.min(blankBox.width, 180 * viewport.transform[0]) };
      const minimumHeight = AVOW_SIGNATURE_MIN_HEIGHT_POINTS * Math.abs(viewport.transform[3]);
      if (height < minimumHeight) {
        const grown = { ...blankBox, top: bottom(blankBox) - minimumHeight, height: minimumHeight };
        const printed = nearby(grown).some(other => !BLANK.test(other.item.str.trim()) && intersects(grown, other.box));
        const ruleInside = lines.some(rule => rule.y > grown.top + 0.5 && rule.y < bottom(grown) - 0.5 && rule.right > grown.left && rule.left < right(grown));
        const candidate = { page, x: grown.left / viewport.width * 100, y: grown.top / viewport.height * 100, width: grown.width / viewport.width * 100, height: grown.height / viewport.height * 100 };
        const occupied = [...existing, ...suggestions].some(other => other.page === page && Math.min(candidate.x + candidate.width, other.x + other.width) > Math.max(candidate.x, other.x) && Math.min(candidate.y + candidate.height, other.y + other.height) > Math.max(candidate.y, other.y));
        if (grown.top >= 0 && !printed && !ruleInside && !occupied) height = minimumHeight;
      }
    }
    const top = bottom(blankBox) - height;
    const target = { ...blankBox, top, height };
    if (blankBox.left < 0 || top < 0 || right(blankBox) > viewport.width || top + height > viewport.height || blankBox.width / viewport.width < 0.01) continue;
    if (nearby(target).some(other => !own(other) && !BLANK.test(other.item.str.trim()) && intersects(target, other.box))) continue;
    const field: SuggestedField = { type: label.type, label: `${label.label}${label.required ? "" : " (optional)"} (suggested)`, page, x: blankBox.left / viewport.width * 100, y: top / viewport.height * 100, width: blankBox.width / viewport.width * 100, height: height / viewport.height * 100, required: label.required, placement: lineAligned ? "line" : "approximate" };
    if (readableSignatures) {
      const issue = getAvowSignatureSizeIssue(field, { width: viewport.width / viewport.transform[0], height: viewport.height / Math.abs(viewport.transform[3]) });
      if (issue) field.sizeIssue = `${issue} This blank area is too small; skip it and place a signature in clear space, or use a new source with more room.`;
    }
    if (![...existing, ...suggestions].some(other => overlapsSuggestedField(field, other))) suggestions.push(field);
  }
  return suggestions;
}

export type PdfFieldSuggestionDiagnostics = {
  lineMatchedFields: number;
  approximateFields: number;
  approximatePages: number;
  operatorFailures: number;
  unsupportedLinePages: number;
};
export type PdfFieldSuggestionScan = { fields: SuggestedField[]; skippedPages: number; limited: boolean; lineMatchedFields?: number; approximateFields?: number; geometrySkippedPages?: number; diagnostics?: PdfFieldSuggestionDiagnostics };
const yieldToBrowser = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/** Reuses the caller's PDF proxy; no bytes, providers, OCR, persistence or approval. */
export async function scanPdfFieldSuggestions(pdf: PDFDocumentProxy, cancelled: () => boolean, options: { readableSignatures?: boolean } = {}): Promise<PdfFieldSuggestionScan> {
  const fields: SuggestedField[] = [];
  let skippedPages = 0;
  let failedPages = 0;
  let limited = false;
  const diagnostics: PdfFieldSuggestionDiagnostics = { lineMatchedFields: 0, approximateFields: 0, approximatePages: 0, operatorFailures: 0, unsupportedLinePages: 0 };
  let geometrySkippedPages = 0;
  const result = (aborted = false): PdfFieldSuggestionScan => ({ fields: aborted ? [] : fields, skippedPages, limited: limited || fields.length >= MAX_SUGGESTED_FIELDS, lineMatchedFields: aborted ? 0 : diagnostics.lineMatchedFields, approximateFields: aborted ? 0 : diagnostics.approximateFields, geometrySkippedPages, diagnostics: aborted ? { ...diagnostics, lineMatchedFields: 0, approximateFields: 0 } : diagnostics });
  if (!Number.isInteger(pdf.numPages) || pdf.numPages < 1 || pdf.numPages > 250) throw new Error("PDF must contain between 1 and 250 pages");
  for (let pageNumber = 1; pageNumber <= pdf.numPages && fields.length < MAX_SUGGESTED_FIELDS; pageNumber++) {
    await yieldToBrowser();
    if (cancelled()) return result(true);
    let page;
    let viewport;
    let text;
    try {
      page = await pdf.getPage(pageNumber);
      if (cancelled()) return result(true);
      viewport = page.getViewport({ scale: 1 });
      if (!supportedViewport(viewport)) { skippedPages++; limited = true; continue; }
      text = await page.getTextContent();
    } catch {
      if (cancelled()) return result(true);
      failedPages++; skippedPages++; limited = true; continue;
    }
    if (cancelled()) return result(true);
    // Truncated occupancy is unsafe: a value may be stored after the item cap.
    if (text.items.length > MAX_TEXT_ITEMS) { skippedPages++; limited = true; continue; }
    let lines: PdfHorizontalLine[] | undefined;
    let approximateOnPage = false;
    if (typeof page.getOperatorList === "function") {
      try {
        const operators = await page.getOperatorList();
        if (cancelled()) return result(true);
        const extracted = extractPdfHorizontalLines(operators, viewport);
        lines = extracted.lines;
        limited ||= extracted.limited || extracted.unsupported;
        if (extracted.unsupported) diagnostics.unsupportedLinePages++;
        if (extracted.unsupported || extracted.limited) { geometrySkippedPages++; approximateOnPage = true; }
      } catch {
        if (cancelled()) return result(true);
        diagnostics.operatorFailures++; geometrySkippedPages++; approximateOnPage = true; limited = true;
      }
    } else {
      geometrySkippedPages++; approximateOnPage = true; limited = true;
    }
    const pageItems: unknown[] = [];
    for (let offset = 0; offset < text.items.length; offset += 500) {
      await yieldToBrowser();
      if (cancelled()) return result(true);
      pageItems.push(...text.items.slice(offset, Math.min(offset + 500, MAX_TEXT_ITEMS)));
    }
    const candidates = suggestPageFields(pageItems, viewport, pageNumber, [], MAX_SUGGESTED_FIELDS - fields.length, lines, options.readableSignatures);
    for (const field of candidates) {
      if (fields.some(other => overlapsSuggestedField(field, other))) continue;
      fields.push(field);
      if (field.placement === "line") diagnostics.lineMatchedFields++;
      else { diagnostics.approximateFields++; approximateOnPage = true; }
    }
    if (approximateOnPage) diagnostics.approximatePages++;
  }
  if (failedPages === pdf.numPages) throw new Error("PDF native text could not be analyzed reliably");
  return result();
}
