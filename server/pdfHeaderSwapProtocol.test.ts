import { describe, it, expect } from "vitest";
import { pdfHeaderSwapInputSchema, pdfHeaderRectSchema, savePdfHeaderSwapSchema } from "../shared/pdfHeaderSwap";
import { defaultEstimateHeaderSettings } from "../shared/estimateHeaderSwap";
const document = { id: "parts", filename: "Parts List.pdf", base64: Buffer.from("%PDF-1.7\nfixture\n%%EOF").toString("base64") };
const input = { documents: [document], settings: { ...defaultEstimateHeaderSettings } };
describe("Flexible PDF Header Swap shared contract", () => {
  it("accepts one arbitrary-titled PDF and up to six ordered documents without inventing a role", () => {
    expect(pdfHeaderSwapInputSchema.parse(input).documents[0].filename).toBe("Parts List.pdf");
    const six = Array.from({ length: 6 }, (_, index) => ({ ...document, id: `document-${index}` })); expect(pdfHeaderSwapInputSchema.parse({ ...input, documents: six }).documents).toHaveLength(6);
    expect(pdfHeaderSwapInputSchema.safeParse({ ...input, documents: [...six, { ...document, id: "seventh" }] }).success).toBe(false);
  });
  it.each(["../parts.pdf", "part\\parts.pdf", "parts\n.pdf", "parts.docx"])("rejects unsafe filename %s", filename => { expect(pdfHeaderSwapInputSchema.safeParse({ ...input, documents: [{ ...document, filename }] }).success).toBe(false); });
  it("rejects duplicate IDs, unknown fields and noncanonical payloads", () => {
    expect(pdfHeaderSwapInputSchema.safeParse({ ...input, documents: [document, document] }).success).toBe(false);
    expect(pdfHeaderSwapInputSchema.safeParse({ ...input, documents: [{ ...document, signed: true }] }).success).toBe(false);
    expect(pdfHeaderSwapInputSchema.safeParse({ ...input, documents: [{ ...document, base64: `data:application/pdf;base64,${document.base64}` }] }).success).toBe(false);
  });
  it("binds explicit manual page selections to original SHA and reviewed consent", () => {
    const selection = { sourceSha256: "a".repeat(64), reviewed: true, pages: [{ page: 1, rect: { x: 0.03, y: 0.02, width: 0.9, height: 0.18 } }, { page: 2, rect: null }] };
    expect(pdfHeaderSwapInputSchema.safeParse({ ...input, documents: [{ ...document, selection }] }).success).toBe(true);
    expect(pdfHeaderSwapInputSchema.safeParse({ ...input, documents: [{ ...document, selection: { ...selection, reviewed: false } }] }).success).toBe(false);
    expect(pdfHeaderSwapInputSchema.safeParse({ ...input, documents: [{ ...document, selection: { ...selection, pages: [selection.pages[0], selection.pages[0]] } }] }).success).toBe(false);
  });
  it.each([{ x: 0, y: 0.2, width: 1, height: 0.2 }, { x: 0.9, y: 0, width: 0.2, height: 0.1 }, { x: -1, y: 0, width: 1, height: 0.1 }, { x: 0, y: 0, width: 1, height: 0 }, { x: 0, y: Number.NaN, width: 1, height: 0.1 }])("rejects nonfinite, empty or out-of-header geometry %#", rect => { expect(pdfHeaderRectSchema.safeParse(rect).success).toBe(false); });
  it("keeps title optional and rejects multiline or oversized overrides", () => {
    expect(pdfHeaderSwapInputSchema.parse(input).documents[0].title).toBeUndefined();
    expect(pdfHeaderSwapInputSchema.safeParse({ ...input, documents: [{ ...document, title: "Supplement 3" }] }).success).toBe(true);
    expect(pdfHeaderSwapInputSchema.safeParse({ ...input, documents: [{ ...document, title: "Parts\nList" }] }).success).toBe(false);
    expect(pdfHeaderSwapInputSchema.safeParse({ ...input, documents: [{ ...document, title: "x".repeat(81) }] }).success).toBe(false);
  });
  it("requires explicit current-output review and hash map to save", () => {
    expect(savePdfHeaderSwapSchema.safeParse({ input, reviewed: true, expectedHashes: { parts: "a".repeat(64) } }).success).toBe(true);
    expect(savePdfHeaderSwapSchema.safeParse({ input, reviewed: false, expectedHashes: { parts: "a".repeat(64) } }).success).toBe(false);
    expect(savePdfHeaderSwapSchema.safeParse({ input, reviewed: true, expectedHashes: { parts: "bad" } }).success).toBe(false);
  });
  it("rejects combined uploads over 30 MiB", () => {
    const base64 = Buffer.alloc(16 * 1024 * 1024, 65).toString("base64");
    expect(pdfHeaderSwapInputSchema.safeParse({ ...input, documents: [{ ...document, id: "a", base64 }, { ...document, id: "b", base64 }] }).success).toBe(false);
  });
});
