import type { PDFDocumentProxy } from "pdfjs-dist";
import type { AvowField } from "@shared/avowprint";

export type SuggestedField = Omit<AvowField, "id" | "recipientId">;
type NativeText = { str: string; width: number; height: number; transform: number[]; dir?: string };
type Viewport = { width: number; height: number; rotation?: number; transform: number[] };
type Box = { left: number; top: number; width: number; height: number };
type Entry = { item: NativeText; box: Box; index: number };
export const MAX_SUGGESTED_FIELDS = 200;
const MAX_TEXT_ITEMS = 10_000;
const LABEL_NAMES = ["signature", "signer signature", "signature of signer", "initials", "name", "full name", "printed name", "signer name", "date", "date signed", "signature date"];
const LABEL = /^(signature|signer signature|signature of signer|initials|name|full name|printed name|signer name|date|date signed|signature date)\s*:?\s*(_[\s_]*_{2,})?$/i;
const BLANK = /^_{3,}(?:\s+_{3,})*$/;

/** Exact short labels only; neither prose nor an inline filled value is a label. */
export function fieldLabel(text: string): { type: SuggestedField["type"]; label: string; blankStart: number } | null {
  const match = text.trim().match(LABEL);
  if (!match) return null;
  const label = match[1];
  const type = /date/i.test(label) ? "date" : /signature/i.test(label) ? "signature" : /initials/i.test(label) ? "initials" : "name";
  return { type, label, blankStart: match[2] ? text.indexOf("_") : -1 };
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

/** Suppress occupied locations regardless of field type or recipient. */
export function overlapsSuggestedField(a: Pick<AvowField, "page" | "x" | "y" | "width" | "height">, b: Pick<AvowField, "page" | "x" | "y" | "width" | "height">) {
  if (a.page !== b.page) return false;
  const width = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const height = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return width * height > 0 && width * height >= Math.min(a.width * a.height, b.width * b.height) * 0.25;
}

/**
 * Native-text hints, never OCR or unlabeled vector-line recognition. Underscore
 * geometry, split glyph advances and label-only targets all require UI review.
 * A colon suggests an empty area to the right; a bare signing caption suggests
 * an area above it, as in a drawn signature line with its caption underneath.
 */
export function suggestPageFields(items: unknown[], viewport: Viewport, page: number, existing: readonly AvowField[] = [], limit = MAX_SUGGESTED_FIELDS): SuggestedField[] {
  if (!supportedViewport(viewport) || !Number.isInteger(page) || page < 1 || page > 250 || !Number.isFinite(limit) || limit <= 0) return [];
  const native = items.slice(0, MAX_TEXT_ITEMS).filter((item): item is NativeText => !!item && typeof item === "object" && "str" in item && typeof item.str === "string");
  const entries = native.map((item, index) => ({ item, box: textBox(item, viewport), index })).filter((entry): entry is Entry => !!entry.box && !!entry.item.str.trim());
  // Small vertical buckets keep occupancy/blank searches local even on dense pages.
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
  const byIndex = new Map(entries.map(entry => [entry.index, entry]));
  const consumed = new Set<number>();
  const suggestions: SuggestedField[] = [];
  for (const entry of entries) {
    if (suggestions.length >= Math.min(Math.floor(limit), MAX_SUGGESTED_FIELDS)) break;
    if (consumed.has(entry.index) || entry.item.str.length > 160) continue;
    let text = entry.item.str.trim();
    let labelBox = entry.box;
    const parts = [entry];
    // PDF producers often emit "Printed", "Name", ":" as separate items.
    // Join at most four adjacent, same-baseline label fragments, never prose.
    while (parts.length < 4 && !text.includes(":") && !text.includes("_")) {
      let nextIndex = parts[parts.length - 1].index + 1;
      while (nextIndex < Math.min(parts[parts.length - 1].index + 4, native.length) && !native[nextIndex].str.trim()) nextIndex++;
      const next = byIndex.get(nextIndex);
      if (!next || next.item.str.length > 40 || !sameBaseline(labelBox, next.box) || next.box.left < right(labelBox) - 1 || next.box.left - right(labelBox) > labelBox.height * 1.5) break;
      const joined = `${text} ${next.item.str.trim()}`.replace(/\s+:/g, ":");
      const normalized = joined.toLowerCase();
      if (!fieldLabel(joined) && !LABEL_NAMES.some(name => name.startsWith(`${normalized} `))) break;
      text = joined;
      labelBox = { left: labelBox.left, top: Math.min(labelBox.top, next.box.top), width: right(next.box) - labelBox.left, height: Math.max(bottom(labelBox), bottom(next.box)) - Math.min(labelBox.top, next.box.top) };
      parts.push(next);
    }
    const label = fieldLabel(text);
    if (!label) continue;
    parts.forEach(part => consumed.add(part.index));
    const neighbors = nearby(labelBox, labelBox.height * 4);
    const own = (other: Entry) => parts.some(part => other.index === part.index || (other.item.str === part.item.str && Math.abs(other.box.left - part.box.left) < 0.5 && Math.abs(other.box.top - part.box.top) < 0.5 && Math.abs(other.box.width - part.box.width) < 0.5));
    // A separate value/prose immediately after the label is not an empty form area.
    if (neighbors.some(other => !own(other) && !BLANK.test(other.item.str.trim()) && !fieldLabel(other.item.str) && sameBaseline(labelBox, other.box) && other.box.left >= right(labelBox) - 1 && other.box.left - right(labelBox) <= Math.max(40, labelBox.height * 3))) continue;
    let blankBox: Box;
    let approximate = label.blankStart >= 0;
    if (label.blankStart >= 0) {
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
      // Multiple distinct lines are ambiguous; duplicate extraction is harmless.
      const unique = adjacent.filter((candidate, index) => !adjacent.slice(0, index).some(other => Math.abs(other.box.left - candidate.box.left) < 0.5 && Math.abs(other.box.top - candidate.box.top) < 0.5 && Math.abs(other.box.width - candidate.box.width) < 0.5));
      if (unique.length > 1) continue;
      if (unique.length === 1) blankBox = unique[0].box;
      else {
        // Do not invent a nearer location when an actual, but nonadjacent, blank
        // is visible on this row or directly below/above the label.
        if (blanks.some(({ box }) => (sameBaseline(labelBox, box) && box.left >= right(labelBox)) || Math.abs(box.left - labelBox.left) <= labelBox.height ||
          (box.left >= right(labelBox) - 1 && box.left - right(labelBox) <= Math.max(40, labelBox.height * 3)))) continue;
        const signingContext = neighbors.some(other => {
          const hint = fieldLabel(other.item.str);
          return hint && (hint.type === "signature" || hint.type === "initials") && Math.abs(other.box.left - labelBox.left) < viewport.width * 0.5;
        });
        // A generic name or unpunctuated date alone is too ambiguous.
        if ((label.label.toLowerCase() === "name" || (label.type === "date" && !text.includes(":"))) && !signingContext) continue;
        const width = viewport.width * ({ signature: 0.3, name: 0.26, date: 0.16, initials: 0.08 }[label.type as "signature" | "name" | "date" | "initials"]);
        const gap = Math.max(4, labelBox.height / 2);
        const left = text.includes(":") ? right(labelBox) + gap : labelBox.left;
        let availableWidth = Math.min(width, viewport.width - left);
        // Respect a neighboring column's label instead of overlapping its area.
        for (const other of neighbors) {
          if (!own(other) && fieldLabel(other.item.str) && sameBaseline(labelBox, other.box) && other.box.left > left) availableWidth = Math.min(availableWidth, other.box.left - left - gap);
        }
        if (availableWidth < width * 0.5) continue;
        blankBox = { left, top: text.includes(":") ? labelBox.top : labelBox.top - gap - labelBox.height, width: availableWidth, height: labelBox.height };
        approximate = true;
      }
    }
    const height = Math.max(blankBox.height * 2, viewport.height * 0.02);
    const top = bottom(blankBox) - height;
    const target = { ...blankBox, top, height };
    // Refuse clipped/off-page/tiny targets rather than moving them elsewhere.
    if (blankBox.left < 0 || top < 0 || right(blankBox) > viewport.width || top + height > viewport.height || blankBox.width / viewport.width < 0.01) continue;
    if (nearby(target).some(other => !own(other) && !BLANK.test(other.item.str.trim()) && intersects(target, other.box))) continue;
    const field: SuggestedField = { type: label.type, label: `${label.label} (suggested${approximate ? ", approximate" : ""})`, page, x: blankBox.left / viewport.width * 100, y: top / viewport.height * 100, width: blankBox.width / viewport.width * 100, height: height / viewport.height * 100, required: true };
    if (![...existing, ...suggestions].some(other => overlapsSuggestedField(field, other))) suggestions.push(field);
  }
  return suggestions;
}

const yieldToBrowser = () => new Promise<void>(resolve => setTimeout(resolve, 0));
export async function scanPdfFieldSuggestions(pdf: PDFDocumentProxy, cancelled: () => boolean): Promise<{ fields: SuggestedField[]; skippedPages: number; limited: boolean }> {
  const fields: SuggestedField[] = [];
  let skippedPages = 0;
  let limited = false;
  if (pdf.numPages < 1 || pdf.numPages > 250) throw new Error("PDF must contain between 1 and 250 pages");
  for (let pageNumber = 1; pageNumber <= pdf.numPages && fields.length < MAX_SUGGESTED_FIELDS; pageNumber++) {
    await yieldToBrowser();
    if (cancelled()) return { fields: [], skippedPages, limited };
    const page = await pdf.getPage(pageNumber);
    if (cancelled()) return { fields: [], skippedPages, limited };
    const viewport = page.getViewport({ scale: 1 });
    if (!supportedViewport(viewport)) { skippedPages++; continue; }
    const text = await page.getTextContent();
    if (cancelled()) return { fields: [], skippedPages, limited };
    // Collect in yielding chunks, then check complete bounded page occupancy:
    // a filled value may be stored much later than its label in PDF text order.
    const pageItems: unknown[] = [];
    for (let offset = 0; offset < Math.min(text.items.length, MAX_TEXT_ITEMS); offset += 500) {
      await yieldToBrowser();
      if (cancelled()) return { fields: [], skippedPages, limited };
      pageItems.push(...text.items.slice(offset, Math.min(offset + 500, MAX_TEXT_ITEMS)));
    }
    const candidates = suggestPageFields(pageItems, viewport, pageNumber, [], MAX_SUGGESTED_FIELDS - fields.length);
    for (const field of candidates) if (!fields.some(other => overlapsSuggestedField(field, other))) fields.push(field);
    limited ||= text.items.length > MAX_TEXT_ITEMS;
  }
  return { fields, skippedPages, limited: limited || fields.length >= MAX_SUGGESTED_FIELDS };
}
