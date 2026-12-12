import type { PDFDocumentProxy } from "pdfjs-dist";
import { describe, expect, it, vi } from "vitest";
import { fieldSchema, type AvowField } from "@shared/avowprint";
import { getAvowSignatureSizeIssue } from "@shared/avowprintFieldSize";
import { fieldLabel, overlapsSuggestedField, scanPdfFieldSuggestions, suggestPageFields, type SuggestedField } from "./avowFieldSuggestions";
import { extractPdfHorizontalLines, type PdfHorizontalLine } from "./avowPdfLines";
import practice from "./__fixtures__/practice-affirmation-native.json";

const viewport = { width: 600, height: 800, rotation: 0, transform: [1, 0, 0, -1, 0, 800] };
const item = (str: string, x = 60, y = 700, width = 240) => ({ str, transform: [12, 0, 0, 12, x, y], width, height: 12, dir: "ltr" });
const manual = (patch: Partial<AvowField> = {}): AvowField => ({ id: "manual", recipientId: "signer", type: "text", page: 1, x: 26.6666666667, y: 9.5, width: 23.3333333333, height: 3, label: "Manual", required: false, ...patch });
const document = (pages: number, items: unknown[], view = viewport) => ({ numPages: pages, getPage: vi.fn(async () => ({ getViewport: () => view, getTextContent: vi.fn(async () => ({ items })) })) }) as unknown as PDFDocumentProxy;
const persisted = ({ placement: _placement, ...field }: SuggestedField) => field;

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
    expect(fieldSchema.safeParse({ ...persisted(field), id: "one", recipientId: "signer" }).success).toBe(true);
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
    expect(field.placement).toBe("approximate");
    expect(fieldSchema.safeParse({ ...persisted(field), id: "standalone", recipientId: "signer" }).success).toBe(true);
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
    expect(fields.every(field => field.placement === "approximate")).toBe(true);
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
    expect(signature.placement).toBe("approximate");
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

const line = (left = 60, right = 240, y = 124): PdfHorizontalLine => ({ left, right, y, thickness: 0.7 });
const operatorsFor = (lines: PdfHorizontalLine[]) => ({
  fnArray: lines.flatMap(() => [2, 91]),
  argsArray: lines.flatMap(rule => [[rule.thickness], [20, [[0, rule.left, 800 - rule.y, 1, rule.right, 800 - rule.y]], [rule.left, 800 - rule.y, rule.right, 800 - rule.y]]]),
});
const nativePracticeFields = (page = 1) => {
  const extracted = extractPdfHorizontalLines(practice.operators, practice.viewport);
  expect(extracted.limited).toBe(false);
  expect(extracted.unsupported).toBe(false);
  return suggestPageFields(practice.items, practice.viewport, page, [], 200, extracted.lines);
};

describe("V3 painted PDF-line field evidence", () => {
  it("matches exactly four real Practice affirmation strokes, not header/footer/prose", () => {
    const fields = nativePracticeFields();
    // Independent pypdf content-stream oracle, not a second call to the matcher.
    const expected = [
      { type: "name", left: 54, right: 558, baseline: 327.45468, required: true },
      { type: "signature", left: 54, right: 558, baseline: 401.02255, required: true },
      { type: "date", left: 54, right: 288, baseline: 466.59042, required: true },
      { type: "initials", left: 324, right: 558, baseline: 466.59042, required: false },
    ];
    expect(fields).toHaveLength(4);
    fields.forEach((field, index) => {
      const oracle = expected[index];
      expect(field).toMatchObject({ type: oracle.type, page: 1, required: oracle.required, placement: "line" });
      expect(field.label).toContain("(suggested)");
      expect(field.label).not.toMatch(/line-aligned|approximate/);
      expect(field.x * 612 / 100).toBeCloseTo(oracle.left, 5);
      expect((field.x + field.width) * 612 / 100).toBeCloseTo(oracle.right, 5);
      expect((field.y + field.height) * 792 / 100).toBeCloseTo(oracle.baseline, 5);
      expect(field.height * 792 / 100).toBeCloseTo(22, 5);
      const caption = practice.items.find(value => fieldLabel(value.str)?.type === field.type)!;
      expect(field.y * 792 / 100).toBeGreaterThan(792 - caption.transform[5] + 1.9);
      expect(fieldSchema.safeParse({ ...persisted(field), id: `candidate-${index}`, recipientId: "manual-review" }).success).toBe(true);
      expect(field).not.toHaveProperty("id");
      expect(field).not.toHaveProperty("recipientId");
    });
  });

  it("uses actual page text and operators without mutating either or depending on the title/coordinates", () => {
    const before = JSON.stringify(practice);
    const extracted = extractPdfHorizontalLines(practice.operators, practice.viewport);
    const translated = practice.items.map(value => ({ ...value, str: value.str === "Practice affirmation" ? "Unrelated form title" : value.str, transform: [...value.transform.slice(0, 4), value.transform[4] + 10, value.transform[5] - 12] }));
    const fields = suggestPageFields(translated, practice.viewport, 14, [], 200, extracted.lines.map(rule => ({ ...rule, left: rule.left + 10, right: rule.right + 10, y: rule.y + 12 })));
    const baseline = nativePracticeFields(14);
    expect(fields).toHaveLength(4);
    fields.forEach((field, index) => {
      expect((field.x - baseline[index].x) * 612 / 100).toBeCloseTo(10);
      expect((field.y - baseline[index].y) * 792 / 100).toBeCloseTo(12);
    });
    expect(JSON.stringify(practice)).toBe(before);
  });

  it("scans the real full native fixture and reports confirmed line evidence without creating fields", async () => {
    const getTextContent = vi.fn(async () => ({ items: practice.items }));
    const getOperatorList = vi.fn(async () => practice.operators);
    const pdf = { numPages: 1, getPage: vi.fn(async () => ({ getViewport: () => practice.viewport, getTextContent, getOperatorList })) } as unknown as PDFDocumentProxy;
    const result = await scanPdfFieldSuggestions(pdf, () => false);
    expect(result.fields).toEqual(nativePracticeFields());
    expect(result).toMatchObject({ lineMatchedFields: 4, approximateFields: 0, geometrySkippedPages: 0, skippedPages: 0, limited: false });
    expect(getTextContent).toHaveBeenCalledTimes(1);
    expect(getOperatorList).toHaveBeenCalledTimes(1);
    expect(pdf.getPage).toHaveBeenCalledWith(1);
  });

  it.each([" INITIALS ( optional ) : ", "Initials [OPTIONAL].", "Initials optional", "INITIALS: (Optional)"])("preserves optional initials in normalized label %s", text => {
    expect(fieldLabel(text)).toMatchObject({ type: "initials", required: false, blankStart: -1 });
    const [field] = suggestPageFields([item(text, 60, 700, 100)], viewport, 1, [], 200, [line()]);
    expect(field).toMatchObject({ type: "initials", required: false, placement: "line" });
  });

  it("joins shuffled short font fragments and optional modifiers by baseline geometry", () => {
    const fields = suggestPageFields([
      item("(optional)", 114, 640, 56), item("name", 107, 700, 35), item("ed", 89, 700, 15),
      item("Print", 60, 700, 28), item("Initials", 60, 640, 50), item(":", 172, 640, 3),
    ], viewport, 1, [], 200, [line(), line(60, 240, 184)]);
    expect(fields).toHaveLength(2);
    expect(fields[0]).toMatchObject({ type: "name", placement: "line" });
    expect(fields[1]).toMatchObject({ type: "initials", required: false, placement: "line" });
  });

  it.each([
    ["below", item("Signature", 60, 700, 70), line(60, 300, 130)],
    ["above", item("Signature", 60, 640, 70), line(60, 300, 142)],
    ["inline", item("Signature:", 60, 700, 70), line(145, 310, 100)],
  ] as const)("anchors a %s target to the line's actual left, extent and baseline", (_kind, caption, rule) => {
    const [field] = suggestPageFields([caption], viewport, 3, [], 200, [rule]);
    expect(field).toMatchObject({ page: 3, type: "signature", placement: "line" });
    expect(field.x * 600 / 100).toBeCloseTo(rule.left);
    expect(field.width * 600 / 100).toBeCloseTo(rule.right - rule.left);
    expect((field.y + field.height) * 800 / 100).toBeCloseTo(rule.y);
  });

  it("fits field height into the real gap below a label rather than overlapping it", () => {
    const [field] = suggestPageFields([item("Printed name", 60, 700, 90)], viewport, 1, [], 200, [line(60, 300, 114)]);
    expect(field.y * 800 / 100).toBeCloseTo(102);
    expect(field.height * 800 / 100).toBeCloseTo(12);
    expect(suggestPageFields([item("Printed name", 60, 700, 90)], viewport, 1, [], 200, [line(60, 300, 106)])).toEqual([]);
  });

  it("allows explicit drawn Date and Name lines independently of signing context", () => {
    expect(suggestPageFields([item("Date", 60, 700, 30)], viewport, 1, [], 200, [line()])[0]).toMatchObject({ type: "date", placement: "line" });
    expect(suggestPageFields([item("Name", 60, 700, 30)], viewport, 1, [], 200, [line()])[0]).toMatchObject({ type: "name", placement: "line" });
    expect(suggestPageFields([item("Date", 60, 700, 30)], viewport, 1)).toEqual([]);
  });

  it("keeps independent vector columns and never assigns one rule to both captions", () => {
    const fields = suggestPageFields([item("Signature", 60, 700, 70), item("Date", 350, 700, 30)], viewport, 1, [], 200, [line(350, 490, 130), line(60, 300, 130)]);
    expect(fields.map(field => field.type)).toEqual(["signature", "date"]);
    expect(fields[0].x).toBe(10);
    expect(fields[1].x).toBeCloseTo(350 / 600 * 100);
    expect(overlapsSuggestedField(fields[0], fields[1])).toBe(false);
    expect(suggestPageFields([item("Signature", 60, 700, 70), item("Date", 60, 700, 30)], viewport, 1, [], 200, [line()])).toEqual([]);
  });

  it("skips equally plausible multiple targets and rules spanning multiple/table captions", () => {
    expect(suggestPageFields([item("Signature", 60, 700, 70)], viewport, 1, [], 200, [line(60, 240, 76), line(60, 240, 112)])).toEqual([]);
    expect(suggestPageFields([item("Signature", 60, 700, 70), item("Date", 350, 700, 30)], viewport, 1, [], 200, [line(60, 500, 130)])).toEqual([]);
  });

  it("chooses the uniquely nearest plausible target instead of an arbitrary later rule", () => {
    const [field] = suggestPageFields([item("Signature", 60, 700, 70)], viewport, 1, [], 200, [line(60, 240, 150), line(60, 300, 124)]);
    expect((field.y + field.height) * 800 / 100).toBeCloseTo(124);
    expect(field.width * 600 / 100).toBeCloseTo(240);
  });

  it("does not suggest occupied/prose/filled vector signing areas", () => {
    for (const text of ["Signature: Alice Jones", "My signature acknowledges this document.", "The signature date shall be binding.", "Date of birth", "Please sign here"]) {
      expect(suggestPageFields([item(text, 60, 700, 130)], viewport, 1, [], 200, [line()])).toEqual([]);
    }
    expect(suggestPageFields([item("Signature", 60, 700, 70), item("Alice Jones", 60, 680, 90)], viewport, 1, [], 200, [line()])).toEqual([]);
    expect(suggestPageFields([item("Signature:", 60, 700, 70), item("Alice", 140, 700, 50)], viewport, 1, [], 200, [line(145, 300, 100)])).toEqual([]);
  });

  it("deduplicates repeated labels/strokes and reserves overlapping manual field locations", () => {
    const captions = [item("Signature", 60, 700, 70)];
    const [field] = suggestPageFields(captions, viewport, 1, [], 200, [line()]);
    expect(suggestPageFields([...captions, ...captions], viewport, 1, [], 200, [line(), line()])).toHaveLength(1);
    expect(suggestPageFields(captions, viewport, 1, [manual(persisted(field))], 200, [line()])).toEqual([]);
    expect(suggestPageFields(captions, viewport, 2, [manual(persisted(field))], 200, [line()])).toHaveLength(1);
    const real = nativePracticeFields();
    const rules = extractPdfHorizontalLines(practice.operators, practice.viewport).lines;
    const remaining = suggestPageFields(practice.items, practice.viewport, 1, [manual(persisted(real[0]))], 200, rules);
    expect(remaining.map(value => value.type)).toEqual(["signature", "date", "initials"]);
    expect((remaining[0].y + remaining[0].height) * 792 / 100).toBeCloseTo(401.02255, 5);
  });

  it("uses crop translation/scale from PDF.js for both vector and text geometry", () => {
    const cropped = { width: 1000, height: 1400, rotation: 0, transform: [2, 0, 0, -2, -100, 1500] };
    const rules = extractPdfHorizontalLines(operatorsFor([line()]), cropped).lines;
    const [field] = suggestPageFields([item("Printed name", 60, 700, 90)], cropped, 6, [], 200, rules);
    expect(field).toMatchObject({ page: 6, type: "name", placement: "line", x: 2, width: 36 });
    expect((field.y + field.height) * 1400 / 100).toBeCloseTo(148);
  });

  it("refuses rotated/sheared text or page geometry even when supplied drawn lines", () => {
    for (const rotation of [90, 180, 270]) expect(suggestPageFields([item("Signature", 60, 700, 70)], { ...viewport, rotation }, 1, [], 200, [line()])).toEqual([]);
    expect(suggestPageFields([{ ...item("Signature"), transform: [12, 1, 0, 12, 60, 700] }], viewport, 1, [], 200, [line()])).toEqual([]);
    expect(suggestPageFields([item("Signature")], { ...viewport, transform: [1, 0.2, 0, -1, 0, 800] }, 1, [], 200, [line()])).toEqual([]);
  });

  it("marks every text-only/underscore fallback approximate, retaining optionality", () => {
    for (const items of [[item("Initials (optional):", 60, 700, 100)], [item("Signature: ________")], [item("Signature:", 60, 700, 70), item("________", 140, 700, 160)]]) {
      const [field] = suggestPageFields(items, viewport, 1);
      expect(field.placement).toBe("approximate");
      expect(field.label).not.toMatch(/line-aligned|approximate/);
    }
    expect(suggestPageFields([item("Initials (optional):", 60, 700, 100)], viewport, 1)[0].required).toBe(false);
  });

  it("reports missing or failed operator extraction without falsely claiming confirmed alignment", async () => {
    const missing = await scanPdfFieldSuggestions(document(1, [item("Signature:", 60, 700, 70)]), () => false);
    expect(missing).toMatchObject({ lineMatchedFields: 0, approximateFields: 1, geometrySkippedPages: 1, limited: true });
    const failed = document(1, []);
    vi.mocked(failed.getPage).mockImplementation(async () => ({ getViewport: () => viewport, getTextContent: async () => ({ items: [item("Signature:", 60, 700, 70)] }), getOperatorList: async () => { throw new Error("operators unavailable"); } }) as never);
    const result = await scanPdfFieldSuggestions(failed, () => false);
    expect(result).toMatchObject({ lineMatchedFields: 0, approximateFields: 1, geometrySkippedPages: 1, skippedPages: 0, limited: true, diagnostics: { operatorFailures: 1 } });
    expect(result.fields[0].placement).toBe("approximate");
  });

  it("reports unsupported operators, skips failed text pages and continues to later pages", async () => {
    const pdf = document(3, []);
    vi.mocked(pdf.getPage).mockImplementation(async page => ({ getViewport: () => viewport, getTextContent: async () => { if (page === 1) throw new Error("failed text"); return { items: [item("Signature:", 60, 700, 70)] }; }, getOperatorList: async () => page === 2 ? { fnArray: [91], argsArray: [null] } : operatorsFor([line()]) }) as never);
    const result = await scanPdfFieldSuggestions(pdf, () => false);
    expect(result).toMatchObject({ skippedPages: 1, geometrySkippedPages: 1, limited: true, approximateFields: 1, lineMatchedFields: 1, diagnostics: { unsupportedLinePages: 1 } });
    expect(result.fields.map(field => [field.page, field.placement])).toEqual([[2, "approximate"], [3, "line"]]);
  });

  it("checks cancellation immediately after operators and discards all earlier page candidates", async () => {
    let cancelled = false;
    const pdf = document(3, []);
    vi.mocked(pdf.getPage).mockImplementation(async page => ({ getViewport: () => viewport, getTextContent: async () => ({ items: [item("Signature:", 60, 700, 70)] }), getOperatorList: async () => { if (page === 2) cancelled = true; return operatorsFor([line()]); } }) as never);
    const result = await scanPdfFieldSuggestions(pdf, () => cancelled);
    expect(result.fields).toEqual([]);
    expect(result.lineMatchedFields).toBe(0);
    expect(pdf.getPage).toHaveBeenCalledTimes(2);
    expect((await scanPdfFieldSuggestions(pdf, () => true)).fields).toEqual([]);
    expect(pdf.getPage).toHaveBeenCalledTimes(2);
  });

  it("yields during bounded text collection and cancels before the next page", async () => {
    let checks = 0;
    const pdf = document(2, Array.from({ length: 1000 }, () => item("Ordinary text")));
    const result = await scanPdfFieldSuggestions(pdf, () => ++checks >= 5);
    expect(result.fields).toEqual([]);
    expect(pdf.getPage).toHaveBeenCalledTimes(1);
  });

  it("skips truncated occupancy rather than aligning to a field whose value is outside the text cap", async () => {
    const pdf = document(1, []);
    const getOperatorList = vi.fn(async () => operatorsFor([line()]));
    vi.mocked(pdf.getPage).mockImplementation(async () => ({ getViewport: () => viewport, getTextContent: async () => ({ items: [item("Signature", 60, 700, 70), ...Array.from({ length: 9999 }, () => item("Ordinary text")), item("Alice Jones", 60, 680, 90)] }), getOperatorList }) as never);
    expect(await scanPdfFieldSuggestions(pdf, () => false)).toMatchObject({ fields: [], limited: true, skippedPages: 1 });
    expect(getOperatorList).not.toHaveBeenCalled();
  });

  it("preserves mixed later packet page numbering and evidence on different viewport formats", async () => {
    const cropped = { width: 1000, height: 1400, rotation: 0, transform: [2, 0, 0, -2, -100, 1500] };
    const pdf = document(9, []);
    const operators = vi.fn(async (page: number) => page === 7 ? practice.operators : page === 9 ? operatorsFor([line()]) : { fnArray: [], argsArray: [] });
    vi.mocked(pdf.getPage).mockImplementation(async page => ({ getViewport: () => page === 7 ? practice.viewport : page === 9 ? cropped : viewport, getTextContent: async () => ({ items: page === 7 ? practice.items : page === 8 ? [item("Signature: ________")] : page === 9 ? [item("Printed name", 60, 700, 90)] : [item("Ordinary contract text")] }), getOperatorList: () => operators(page) }) as never);
    const result = await scanPdfFieldSuggestions(pdf, () => false);
    expect(result.fields.map(field => [field.page, field.type, field.placement])).toEqual([[7, "name", "line"], [7, "signature", "line"], [7, "date", "line"], [7, "initials", "line"], [8, "signature", "approximate"], [9, "name", "line"]]);
    expect(result).toMatchObject({ lineMatchedFields: 5, approximateFields: 1, geometrySkippedPages: 0, limited: false });
    expect(operators).toHaveBeenCalledTimes(9);
    expect(pdf.getPage).toHaveBeenCalledTimes(9);
  });
});


describe("company analyzer native signature readability", () => {
  const small = { width: 600, height: 400, rotation: 0, transform: [1, 0, 0, -1, 0, 400] };
  const caption = { str: "Signature", width: 70, height: 4, transform: [4, 0, 0, 4, 60, 300], dir: "ltr" };
  const rule = { left: 60, right: 300, y: 124, thickness: 0.7 };
  it("grows only undersized height into blank room and uses a bounded portion of the actual rule", () => {
    const [old] = suggestPageFields([caption], small, 1, [], 200, [rule]);
    expect(old.height * small.height / 100).toBe(8);
    const [field] = suggestPageFields([caption], small, 1, [], 200, [rule], true);
    expect(field.x * small.width / 100).toBe(rule.left);
    expect(field.width * small.width / 100).toBe(180);
    expect(field.height * small.height / 100).toBeCloseTo(12);
    expect((field.y + field.height) * small.height / 100).toBeCloseTo(rule.y);
    expect(field.placement).toBe("line"); expect(field.sizeIssue).toBeUndefined();
    expect(getAvowSignatureSizeIssue(field, small)).toBeNull();
  });
  it("does not widen a too-short real rule or claim it is valid for Apply", () => {
    const [field] = suggestPageFields([caption], small, 1, [], 200, [{ ...rule, right: 119.99 }], true);
    expect(field.placement).toBe("line"); expect(field.width * small.width / 100).toBeCloseTo(59.99);
    expect(field.sizeIssue).toContain("blank area is too small");
    expect(getAvowSignatureSizeIssue(field, small)).not.toBeNull();
  });
  it("retains an explicitly invalid candidate rather than growing through occupied native text", () => {
    const filled = { str: "Nearby text", width: 40, height: 4, transform: [4, 0, 0, 4, 65, 285], dir: "ltr" };
    const [field] = suggestPageFields([caption, filled], small, 1, [], 200, [rule], true);
    expect(field.height * small.height / 100).toBe(8);
    expect((field.y + field.height) * small.height / 100).toBeCloseTo(rule.y);
    expect(field.sizeIssue).toContain("too small");
  });
  it("never grows through its own caption when the actual caption-to-line gap is insufficient", () => {
    const [field] = suggestPageFields([caption], small, 1, [], 200, [{ ...rule, y: 110 }], true);
    expect(field.height * small.height / 100).toBe(8);
    expect(field.sizeIssue).toContain("too small");
    expect(field.y * small.height / 100).toBeGreaterThanOrEqual(102);
  });
  it("uses unscaled point dimensions for a cropped/scaled page rather than viewport pixels", () => {
    const scaled = { width: 1200, height: 800, rotation: 0, transform: [2, 0, 0, -2, -80, 900] };
    const scaledRule = { left: 40, right: 520, y: 348, thickness: 1.4 };
    const [field] = suggestPageFields([caption], scaled, 7, [], 200, [scaledRule], true);
    expect(field.page).toBe(7);
    expect(field.width * 600 / 100).toBe(180);
    expect(field.height * 400 / 100).toBeCloseTo(12);
    expect(getAvowSignatureSizeIssue(field, { width: 600, height: 400 })).toBeNull();
    expect((field.y + field.height) * 800 / 100).toBeCloseTo(scaledRule.y);
  });
  it("revises new Practice signatures to 180 × 22 points at the same left and baseline, leaving other fields unchanged", () => {
    const rules = extractPdfHorizontalLines(practice.operators, practice.viewport).lines;
    const fields = suggestPageFields(practice.items, practice.viewport, 1, [], 200, rules, true);
    const signature = fields.find(field => field.type === "signature")!;
    const fullLine = nativePracticeFields();
    expect(fields.filter(field => field.type !== "signature")).toEqual(fullLine.filter(field => field.type !== "signature"));
    expect(signature).toEqual({ ...fullLine.find(field => field.type === "signature"), width: 180 / 612 * 100 });
    expect(signature.x * 612 / 100).toBeCloseTo(54, 6);
    expect(signature.width * 612 / 100).toBeCloseTo(180, 6);
    expect(signature.height * 792 / 100).toBeCloseTo(22, 6);
    expect((signature.y + signature.height) * 792 / 100).toBeCloseTo(401.02255, 5);
    expect(getAvowSignatureSizeIssue(signature, { width: 612, height: 792 })).toBeNull();
    expect(fields.find(field => field.type === "initials")?.required).toBe(false);
  });
});

describe("compact signature Analyze contract", () => {
  it.each([60, 100, 179.99, 180, 504])("uses at most 180 points of a %s-point actual rule without moving its baseline", width => {
    const rule = line(60, 60 + width, 130);
    const [field] = suggestPageFields([item("Signature", 60, 700, 70)], viewport, 9, [], 200, [rule], true);
    expect(field).toMatchObject({ type: "signature", page: 9, placement: "line" });
    expect(field.x * 600 / 100).toBeCloseTo(rule.left, 8);
    expect(field.width * 600 / 100).toBeCloseTo(Math.min(180, width), 8);
    expect((field.y + field.height) * 800 / 100).toBeCloseTo(rule.y, 8);
    expect(getAvowSignatureSizeIssue(field, { width: 600, height: 800 })).toBeNull();
  });
  it("never grows a shallow candidate into an existing field or another printed rule", () => {
    const small = { width: 600, height: 400, rotation: 0, transform: [1, 0, 0, -1, 0, 400] };
    const caption = { str: "Signature", width: 70, height: 4, transform: [4, 0, 0, 4, 60, 300], dir: "ltr" };
    const rule = { left: 60, right: 300, y: 124, thickness: 0.7 };
    const occupied = manual({ x: 15, y: 28, width: 2, height: 0.5 });
    const [blockedByField] = suggestPageFields([caption], small, 1, [occupied], 200, [rule], true);
    expect(blockedByField.height * 400 / 100).toBe(8);
    expect(blockedByField.sizeIssue).toContain("too small");
    // This stroke intersects only the proposed growth and is not itself a
    // plausible caption target (its left edge belongs to another column).
    const [blockedByRule] = suggestPageFields([caption], small, 1, [], 200, [rule, { left: 150, right: 250, y: 114, thickness: 0.7 }], true);
    expect(blockedByRule.height * 400 / 100).toBe(8);
    expect(blockedByRule.sizeIssue).toContain("too small");
  });
});
