import type { PDFDocumentProxy } from "pdfjs-dist";
import { describe, expect, it, vi } from "vitest";
import { fieldSchema, type AvowField } from "@shared/avowprint";
import { fieldLabel, overlapsSuggestedField, scanPdfFieldSuggestions, suggestPageFields } from "./avowFieldSuggestions";

const viewport = { width: 600, height: 800, rotation: 0, transform: [1, 0, 0, -1, 0, 800] };
const item = (str: string, x = 60, y = 700, width = 240) => ({ str, transform: [12, 0, 0, 12, x, y], width, height: 12, dir: "ltr" });
const manual = (patch: Partial<AvowField> = {}): AvowField => ({ id: "manual", recipientId: "signer", type: "text", page: 1, x: 26.6666666667, y: 9.5, width: 23.3333333333, height: 3, label: "Manual", required: false, ...patch });
const document = (pages: number, items: unknown[], view = viewport) => ({ numPages: pages, getPage: vi.fn(async () => ({ getViewport: () => view, getTextContent: vi.fn(async () => ({ items })) })) }) as unknown as PDFDocumentProxy;

describe("conservative native PDF field suggestions", () => {
  it.each([["Signature: ________", "signature"], ["Initials ___", "initials"], ["Printed Name: ____", "name"], ["Date signed: ___", "date"], ["Signature date: ___", "date"]])("recognizes only complete form label %s", (label, type) => {
    expect(fieldLabel(label)?.type).toBe(type);
    expect(fieldLabel(label)?.blankStart).toBe(label.indexOf("_"));
  });
  it.each(["This agreement was signed by the parties.", "The signature date shall be binding.", "Name of this agreement", "Signature: Alice Jones", "Date: 12/11/2026", "Signature: __", "Please sign here ______", "Date of birth: ____"])('refuses prose, filled values and unsupported labels: %s', label => {
    expect(fieldLabel(label)).toBeNull();
  });
  it("uses percentage top-left viewport geometry for separate same-baseline label and underscore items", () => {
    const [field] = suggestPageFields([item("Signature:", 60, 700, 80), item("________", 160, 700, 140)], viewport, 1);
    expect(field).toMatchObject({ type: "signature", page: 1, x: 160 / 600 * 100, y: 76 / 800 * 100, width: 140 / 600 * 100, height: 3 });
    expect(fieldSchema.safeParse({ ...field, id: "one", recipientId: "signer" }).success).toBe(true);
  });
  it("uses actual crop offsets and viewport scale rather than assumed letter dimensions", () => {
    const cropped = { width: 1000, height: 1400, rotation: 0, transform: [2, 0, 0, -2, -100, 1500] };
    const [field] = suggestPageFields([item("Name:", 60, 700, 80), item("________", 160, 700, 140)], cropped, 2);
    expect(field).toMatchObject({ page: 2, x: 22, y: 52 / 1400 * 100, height: 48 / 1400 * 100 });
    expect(field.width).toBeCloseTo(28, 8);
  });
  it("allows inline labeled blank lines but rejects collocated ambiguous labels or unlabeled underscores", () => {
    expect(suggestPageFields([item("Signature: ________")], viewport, 1)).toHaveLength(1);
    expect(suggestPageFields([item("Signature:"), item("Date:"), item("________", 60, 650)], viewport, 1)).toEqual([]);
    expect(suggestPageFields([item("________")], viewport, 1)).toEqual([]);
  });
  it("refuses nonadjacent or filled native label areas", () => {
    expect(suggestPageFields([item("Signature:", 60, 700, 80), item("________", 160, 650, 140)], viewport, 1)).toEqual([]);
    expect(suggestPageFields([item("Signature:", 60, 700, 80), item("Alice"), item("________", 160, 700, 140)], viewport, 1)).toEqual([]);
    expect(suggestPageFields([item("Signature:", 60, 700, 80), item("________", 450, 700, 140)], viewport, 1)).toEqual([]);
  });
  it.each([90, 180, 270])("safely refuses page rotation %i instead of guessing incorrect geometry", rotation => {
    expect(suggestPageFields([item("Signature: ________")], { ...viewport, rotation }, 1)).toEqual([]);
  });
  it("refuses vertical/rotated text, malformed transforms, off-page blanks and tiny targets", () => {
    const label = item("Signature: ________");
    expect(suggestPageFields([{ ...label, transform: [0, 12, -12, 0, 60, 700] }, { ...label, transform: [] }, item(label.str, 590), item(label.str, 60, 799), item(label.str, 60, 700, 1)], viewport, 1)).toEqual([]);
  });
  it("deduplicates overlapping existing locations across signer/type and repeated extracted items", () => {
    const labels = [item("Signature:", 60, 700, 80), item("________", 160, 700, 140)];
    expect(suggestPageFields([...labels, ...labels], viewport, 1)).toHaveLength(1);
    expect(suggestPageFields(labels, viewport, 1, [manual()])).toEqual([]);
    expect(suggestPageFields(labels, viewport, 2, [manual()])).toHaveLength(1);
    expect(overlapsSuggestedField(manual(), manual({ x: 70 }))).toBe(false);
  });
  it("returns no invented fields for image-only or unlabeled documents", async () => {
    expect((await scanPdfFieldSuggestions(document(2, []), () => false)).fields).toEqual([]);
    expect((await scanPdfFieldSuggestions(document(1, [item("This contract was signed.")]), () => false)).fields).toEqual([]);
  });
  it("checks cancellation after text extraction and stops before accessing another page", async () => {
    let cancelled = false;
    const pdf = document(3, []);
    vi.mocked(pdf.getPage).mockImplementation(async () => ({ getViewport: () => viewport, getTextContent: async () => { cancelled = true; return { items: [item("Signature: ________")] }; } }) as never);
    const result = await scanPdfFieldSuggestions(pdf, () => cancelled);
    expect(result.fields).toEqual([]); expect(pdf.getPage).toHaveBeenCalledTimes(1);
  });
  it("never scans more than 250 pages or returns more than 200 candidates", async () => {
    await expect(scanPdfFieldSuggestions(document(251, []), () => false)).rejects.toThrow("250 pages");
    const pdf = document(250, [item("Signature: ________")]);
    const result = await scanPdfFieldSuggestions(pdf, () => false);
    expect(result.fields).toHaveLength(200); expect(result.limited).toBe(true); expect(pdf.getPage).toHaveBeenCalledTimes(200);
  });
  it("reports skipped rotated pages and bounded text-heavy pages", async () => {
    expect((await scanPdfFieldSuggestions(document(2, [], { ...viewport, rotation: 90 }), () => false)).skippedPages).toBe(2);
    const result = await scanPdfFieldSuggestions(document(1, Array.from({ length: 10_001 }, () => item("Ordinary prose"))), () => false);
    expect(result.fields).toEqual([]); expect(result.limited).toBe(true);
  });
  it.each([["Signature:", "signature"], ["Date:", "date"], ["Printed name:", "name"], ["Full name:", "name"], ["Initials:", "initials"]])("suggests an explicitly approximate empty area for standalone %s without underscores", (text, type) => {
    const [field] = suggestPageFields([item(text, 60, 700, 90)], viewport, 7);
    expect(field).toMatchObject({ type, page: 7, x: 26, y: 9.5, required: true });
    expect(field.label).toContain("approximate");
    expect(fieldSchema.safeParse({ ...field, id: "standalone", recipientId: "signer" }).success).toBe(true);
  });
  it("handles a drawn-line signature block whose native text contains only captions, not the lines", () => {
    // A stroked PDF path has no text item. These are its selectable captions;
    // line geometry is intentionally neither supplied nor claimed to be known.
    const fields = suggestPageFields([
      item("Signature", 60, 660, 70), item("Date", 350, 660, 30),
      item("Printed Name", 60, 605, 90),
      { fn: "stroke", args: [60, 678, 240, 678] },
    ], viewport, 12);
    expect(fields.map(field => [field.type, field.page])).toEqual([["signature", 12], ["date", 12], ["name", 12]]);
    expect(fields[0].x).toBe(10);
    expect(fields[0].y + fields[0].height).toBeLessThan((800 - 672) / 800 * 100);
    expect(fields.every(field => field.label.includes("approximate"))).toBe(true);
    expect(suggestPageFields([{ fn: "stroke", args: [60, 678, 240, 678] }], viewport, 12)).toEqual([]);
  });
  it("joins adjacent short label fragments and punctuation without duplicating the suffix", () => {
    const fields = suggestPageFields([
      item("Printed", 60, 700, 42), item("Name", 106, 700, 32), item(":", 140, 700, 3),
      item("________", 155, 700, 140),
    ], viewport, 4);
    expect(fields).toHaveLength(1);
    expect(fields[0]).toMatchObject({ type: "name", page: 4, x: 155 / 600 * 100 });
    const [signature] = suggestPageFields([item("Signer", 60, 700, 36), item("Signature", 100, 700, 60), item(":", 162, 700, 3)], viewport, 5);
    expect(signature.type).toBe("signature");
    expect(signature.label).toContain("approximate");
  });
  it("finds nearby underscore items by geometry, including a line above or below its caption", () => {
    const above = suggestPageFields([item("________", 60, 724, 180), item("Signature", 60, 700, 70)], viewport, 8);
    const below = suggestPageFields([item("Printed name:", 60, 700, 90), item("________", 60, 676, 180)], viewport, 9);
    expect(above[0]).toMatchObject({ type: "signature", page: 8, x: 10, width: 30 });
    expect(below[0]).toMatchObject({ type: "name", page: 9, x: 10, width: 30 });
    expect(suggestPageFields([item("Signature:", 60, 700, 80), item("Unrelated note", 60, 500, 90), item("________", 160, 700, 140)], viewport, 10)).toHaveLength(1);
  });
  it("rejects more than one plausible native blank instead of choosing an arbitrary line", () => {
    expect(suggestPageFields([item("Signature", 60, 700, 70), item("________", 60, 724, 180), item("________", 60, 676, 180)], viewport, 1)).toEqual([]);
  });
  it("keeps adjacent signature and date columns separate", () => {
    const fields = suggestPageFields([item("Signature:", 60, 700, 80), item("Date:", 280, 700, 30)], viewport, 1);
    expect(fields).toHaveLength(2);
    expect(fields[0].x + fields[0].width).toBeLessThan(280 / 600 * 100);
    expect(overlapsSuggestedField(fields[0], fields[1])).toBe(false);
  });
  it.each(["Signature: Alice Jones", "Printed Name: Alice Jones", "Full Name: Alice", "Initials: AJ", "Date: 12/11/2026", "The signature date shall be binding.", "Please sign here", "Signature of company representative", "Name:", "Name", "Date", "Date of birth:"])("does not guess fields from filled, generic, or unsupported text: %s", text => {
    expect(suggestPageFields([item(text, 60, 700, 180)], viewport, 1)).toEqual([]);
  });
  it("rejects separate filled values, split legal prose, and content occupying a caption's inferred line", () => {
    expect(suggestPageFields([item("Signature:", 60, 700, 80), item("Alice Jones", 160, 700, 80)], viewport, 1)).toEqual([]);
    expect(suggestPageFields([item("Date:", 60, 700, 30), item("12/11/2026", 100, 700, 70)], viewport, 1)).toEqual([]);
    expect(suggestPageFields([item("Signature", 60, 700, 70), item("shall be binding.", 136, 700, 100)], viewport, 1)).toEqual([]);
    expect(suggestPageFields([item("Signature", 60, 700, 70), item("Alice Jones", 60, 724, 80)], viewport, 1)).toEqual([]);
    expect(suggestPageFields([item("Signature:", 60, 700, 80), item("________", 160, 700, 140), item("Alice Jones", 165, 700, 80)], viewport, 1)).toEqual([]);
  });
  it("deduplicates inferred targets and respects occupied areas on the correct packet page", () => {
    const labels = [item("Signature:", 60, 700, 80)];
    const [field] = suggestPageFields(labels, viewport, 11);
    expect(suggestPageFields([...labels, ...labels], viewport, 11)).toHaveLength(1);
    expect(suggestPageFields(labels, viewport, 11, [manual({ ...field })])).toEqual([]);
    expect(suggestPageFields(labels, viewport, 12, [manual({ ...field })])).toHaveLength(1);
  });
  it("rejects malformed, unsupported or clipped label-only geometry", () => {
    expect(suggestPageFields([item("Signature:", 570, 700, 25)], viewport, 1)).toEqual([]);
    expect(suggestPageFields([item("Signature", 60, 795, 70)], viewport, 1)).toEqual([]);
    expect(suggestPageFields([{ ...item("Signature:"), transform: 2 }, { ...item("Signature:"), dir: "rtl" }], viewport, 1)).toEqual([]);
    expect(suggestPageFields([item("Signature:")], { ...viewport, transform: [] }, 1)).toEqual([]);
    for (const page of [0, 1.5, 251, NaN]) expect(suggestPageFields([item("Signature:")], viewport, page)).toEqual([]);
    for (const limit of [0, -1, NaN, Infinity]) expect(suggestPageFields([item("Signature:")], viewport, 1, [], limit)).toEqual([]);
  });
  it("caps helper input and output without reaching later out-of-budget text", () => {
    const wide = { ...viewport, width: 1200 };
    const labels = Array.from({ length: 220 }, (_, index) => item("Initials:", 10 + (index % 10) * 118, 770 - Math.floor(index / 10) * 32, 48));
    expect(suggestPageFields(labels, wide, 1, [], 2)).toHaveLength(2);
    expect(suggestPageFields(labels, wide, 1, [], 999)).toHaveLength(200);
    expect(suggestPageFields([...Array.from({ length: 10_000 }, () => item("Ordinary prose")), item("Signature:")], viewport, 1)).toEqual([]);
  });
  it("preserves later packet page numbers when earlier pages have no signing areas", async () => {
    const pdf = document(8, []);
    vi.mocked(pdf.getPage).mockImplementation(async page => ({
      getViewport: () => viewport,
      getTextContent: async () => ({ items: page === 7 ? [item("Signature:", 60, 700, 80)] : page === 8 ? [item("Printed Name:", 60, 700, 90)] : [item("Ordinary contract text")] }),
    }) as never);
    const result = await scanPdfFieldSuggestions(pdf, () => false);
    expect(result.fields.map(field => [field.type, field.page])).toEqual([["signature", 7], ["name", 8]]);
    expect(pdf.getPage).toHaveBeenCalledTimes(8);
  });
  it("retains split labels and rejects filled values across scan chunk boundaries", async () => {
    const padding = Array.from({ length: 498 }, () => item("Ordinary contract text", 60, 400, 100));
    const parts = [item("Printed", 60, 700, 42), item("Name", 106, 700, 32), item(":", 140, 700, 3)];
    expect((await scanPdfFieldSuggestions(document(1, [...padding, ...parts]), () => false)).fields).toHaveLength(1);
    expect((await scanPdfFieldSuggestions(document(1, [...padding, ...parts, item("Alice Jones", 150, 700, 90)]), () => false)).fields).toEqual([]);
  });
  it("checks later native values and neighboring columns across the entire bounded page context", async () => {
    const padding = Array.from({ length: 600 }, () => item("Ordinary contract text", 60, 400, 100));
    const filled = [item("Signature:", 60, 700, 80), ...padding, item("Alice Jones", 160, 700, 90)];
    expect((await scanPdfFieldSuggestions(document(1, filled), () => false)).fields).toEqual([]);
    const columns = [item("Signature", 60, 700, 80), ...padding, item("Date", 350, 700, 30)];
    expect((await scanPdfFieldSuggestions(document(1, columns), () => false)).fields.map(field => field.type)).toEqual(["signature", "date"]);
  });
});
