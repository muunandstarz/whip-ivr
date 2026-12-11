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
  it("allows inline labeled blank lines but never standalone bare labels or unlabeled underscores", () => {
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
});
