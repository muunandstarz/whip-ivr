import type { PDFDocumentProxy } from "pdfjs-dist";
import type { AvowField } from "@shared/avowprint";

export type SuggestedField = Omit<AvowField, "id" | "recipientId">;
type NativeText = { str: string; width: number; height: number; transform: number[]; dir?: string };
type Viewport = { width: number; height: number; rotation?: number; transform: number[] };
type Box = { left: number; top: number; width: number; height: number };
export const MAX_SUGGESTED_FIELDS = 200;
const MAX_TEXT_ITEMS = 10_000;
const LABEL = /^(signature|signer signature|signature of signer|initials|name|full name|printed name|signer name|date|date signed|signature date)\s*:?\s*(_[\s_]*_{2,})?$/i;
const BLANK = /^_{3,}(?:\s+_{3,})*$/;

/** Do not infer a signer, use prose, or guess at scanned/drawn lines. */
export function fieldLabel(text: string): { type: SuggestedField["type"]; label: string; blankStart: number } | null {
  const match = text.trim().match(LABEL);
  if (!match) return null;
  const label = match[1];
  const type = /date/i.test(label) ? "date" : /signature/i.test(label) ? "signature" : /initials/i.test(label) ? "initials" : "name";
  return { type, label, blankStart: match[2] ? text.indexOf("_") : -1 };
}

function supportedViewport(viewport: Viewport) {
  const [a, b, c, d, e, f] = viewport.transform ?? [];
  return [a, b, c, d, e, f, viewport.width, viewport.height].every(Number.isFinite) &&
    viewport.width > 0 && viewport.height > 0 && (viewport.rotation ?? 0) % 360 === 0 &&
    a > 0 && d < 0 && Math.abs(b) < 0.001 && Math.abs(c) < 0.001;
}
function textBox(item: NativeText, viewport: Viewport): Box | null {
  const [a, b, c, d, x, y] = item.transform ?? [];
  if (![a, b, c, d, x, y, item.width, item.height].every(Number.isFinite) ||
    a <= 0 || d <= 0 || Math.abs(b) > 0.001 || Math.abs(c) > 0.001 || item.width <= 0 || item.height <= 0 || item.dir === "rtl" || item.dir === "ttb") return null;
  const [vx, , , vy, ox, oy] = viewport.transform;
  return { left: vx * x + ox, top: vy * (y + item.height) + oy, width: vx * item.width, height: -vy * item.height };
}

/** Suppress occupied locations regardless of field type or recipient. */
export function overlapsSuggestedField(a: Pick<AvowField, "page" | "x" | "y" | "width" | "height">, b: Pick<AvowField, "page" | "x" | "y" | "width" | "height">) {
  if (a.page !== b.page) return false;
  const width = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const height = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return width * height > 0 && width * height >= Math.min(a.width * a.height, b.width * b.height) * 0.25;
}

/** Percentage top-left geometry uses the actual cropped, scale-1 PDF viewport. */
export function suggestPageFields(items: unknown[], viewport: Viewport, page: number, existing: readonly AvowField[] = [], limit = MAX_SUGGESTED_FIELDS): SuggestedField[] {
  if (!supportedViewport(viewport) || page < 1 || page > 250) return [];
  const native = items.slice(0, MAX_TEXT_ITEMS).filter((item): item is NativeText => !!item && typeof item === "object" && "str" in item && typeof item.str === "string");
  const suggestions: SuggestedField[] = [];
  for (let index = 0; index < native.length && suggestions.length < Math.min(limit, MAX_SUGGESTED_FIELDS); index++) {
    const item = native[index];
    // Limit text processing too; unusually long items are not reliable form labels.
    if (item.str.length > 160) continue;
    const label = fieldLabel(item.str);
    const labelBox = label && textBox(item, viewport);
    if (!label || !labelBox) continue;
    let blankBox: Box;
    if (label.blankStart >= 0) {
      // Native text items do not expose per-glyph advances: this inline position is approximate and requires review.
      const fraction = label.blankStart / item.str.length;
      blankBox = { ...labelBox, left: labelBox.left + labelBox.width * fraction, width: labelBox.width * (1 - fraction) };
    } else {
      // Only an immediately adjacent, same-baseline underscore item qualifies.
      let nextIndex = index + 1;
      while (nextIndex < Math.min(index + 4, native.length) && !native[nextIndex].str.trim()) nextIndex++;
      const next = native[nextIndex];
      const box = next && next.str.length <= 160 && BLANK.test(next.str.trim()) ? textBox(next, viewport) : null;
      if (!box || Math.abs(box.top + box.height - labelBox.top - labelBox.height) > Math.max(3, labelBox.height / 3) ||
        box.left < labelBox.left + labelBox.width - 1 || box.left - labelBox.left - labelBox.width > Math.max(40, labelBox.height * 3)) continue;
      blankBox = box;
    }
    const height = Math.max(blankBox.height * 2, viewport.height * 0.02);
    const top = blankBox.top + blankBox.height - height;
    // Refuse clipped/off-page/tiny targets rather than moving them to an invented position.
    if (blankBox.left < 0 || top < 0 || blankBox.left + blankBox.width > viewport.width || top + height > viewport.height || blankBox.width / viewport.width < 0.01) continue;
    const field: SuggestedField = { type: label.type, label: `${label.label} (suggested)`, page, x: blankBox.left / viewport.width * 100, y: top / viewport.height * 100, width: blankBox.width / viewport.width * 100, height: height / viewport.height * 100, required: true };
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
    // Yield between bounded chunks so cancellation and UI input remain responsive on text-heavy PDFs.
    for (let offset = 0; offset < Math.min(text.items.length, MAX_TEXT_ITEMS) && fields.length < MAX_SUGGESTED_FIELDS; offset += 500) {
      await yieldToBrowser();
      if (cancelled()) return { fields: [], skippedPages, limited };
      // Overlap three items to preserve split labels at chunk boundaries; geometry deduplication removes repeats.
      const candidates = suggestPageFields(text.items.slice(Math.max(0, offset - 3), offset + 500), viewport, pageNumber, [], MAX_SUGGESTED_FIELDS - fields.length);
      for (const field of candidates) if (!fields.some(other => overlapsSuggestedField(field, other))) fields.push(field);
    }
    limited ||= text.items.length > MAX_TEXT_ITEMS;
  }
  return { fields, skippedPages, limited: limited || fields.length >= MAX_SUGGESTED_FIELDS };
}
