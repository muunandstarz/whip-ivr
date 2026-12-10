import { afterEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFArray, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { renderWorkspaceComposition } from "./avowWorkspaceComposition";

const directories: string[] = [];
function file(bytes: Uint8Array) {
  const directory = mkdtempSync(join(tmpdir(), "avow-synthetic-composition-")); directories.push(directory);
  const path = join(directory, "synthetic.pdf"); writeFileSync(path, bytes); return path;
}
function text(bytes: Uint8Array, layout = false) {
  return execFileSync("pdftotext", [...(layout ? ["-layout"] : []), file(bytes), "-"], { encoding: "utf8" });
}
function streams(pdf: PDFDocument) {
  return pdf.getPages().flatMap(page => {
    const content = page.node.lookup(PDFName.of("Contents"), PDFArray);
    return Array.from({ length: content.size() }, (_, i) => Buffer.from(decodePDFRawStream(content.lookup(i, PDFRawStream)).decode()).toString("latin1"));
  }).join("\n");
}
function exactBodyLines(pdf: PDFDocument) {
  const mappings = Array.from(pdf.context.enumerateIndirectObjects()).filter(([, object]) => object instanceof PDFRawStream)
    .map(([, object]) => Buffer.from(decodePDFRawStream(object as PDFRawStream).decode()).toString("latin1"));
  const regular = mappings.find(value => value.includes("beginbfchar") && value.includes("<0001> <0041>"))!;
  const map = new Map(Array.from(regular.matchAll(/<([0-9A-Fa-f]{4})>\s+<([0-9A-Fa-f]+)>/g), match => [match[1], String.fromCharCode(Number.parseInt(match[2], 16))]));
  return Array.from(streams(pdf).matchAll(/\/[^\s]+ 11 Tf[\s\S]*?<([0-9A-Fa-f]+)> Tj/g), match =>
    match[1].match(/.{4}/g)!.map(code => map.get(code) ?? "?").join(""));
}
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }); vi.doUnmock("node:fs/promises"); });

describe("native static workspace composition PDF", () => {
  it("renders real Letter pages, black 11pt body, title, masthead and page numbers with no fields or actions", async () => {
    const result = await renderWorkspaceComposition("Synthetic title", { body: "Only synthetic body wording.\n\nParagraph two." });
    expect(result.suggestedFields).toEqual([]); expect(result.pages).toBe(1); expect(result.bytes.length).toBeLessThanOrEqual(150 * 1024 * 1024);
    expect(Buffer.from(result.bytes).subarray(0, 5).toString()).toBe("%PDF-");
    const pdf = await PDFDocument.load(result.bytes);
    expect(pdf.getPages().map(p => [p.getWidth(), p.getHeight()])).toEqual([[612, 792]]);
    for (const key of ["AcroForm", "OpenAction", "AA", "Names", "Outlines"]) expect(pdf.catalog.has(PDFName.of(key))).toBe(false);
    for (const page of pdf.getPages()) for (const key of ["Annots", "AA", "A"]) expect(page.node.has(PDFName.of(key))).toBe(false);
    expect(streams(pdf)).toMatch(/\/\S+ 11 Tf/); expect(streams(pdf)).toContain("0 0 0 rg");
    const extracted = text(result.bytes, true);
    expect(extracted).toContain("AvowPrint by Whip"); expect(extracted).toContain("Synthetic title");
    expect(extracted).toContain("Only synthetic body wording."); expect(extracted).toContain("Paragraph two."); expect(extracted).toMatch(/1\s*\/\s*1/);
  });
  it("preserves body wording, repeated spaces and explicit blank paragraphs without inventing legal content", async () => {
    const body = "  First   exact wording.\r\n\r\nSecond paragraph.\rThird line.";
    const result = await renderWorkspaceComposition("Wording", { body }); const extracted = text(result.bytes, true);
    expect(extracted).toContain("First exact wording."); expect(extracted).toMatch(/First exact wording\.\s*\n\s*\n\s*Second paragraph\./);
    expect(exactBodyLines(await PDFDocument.load(result.bytes))).toEqual(["  First   exact wording.", "Second paragraph.", "Third line."]);
    expect(extracted).toContain("Third line."); expect(extracted).not.toMatch(/agreement|witness|notary|signature/i);
    // The source object is unchanged; CR/LF are only PDF paragraph delimiters.
    expect(body).toBe("  First   exact wording.\r\n\r\nSecond paragraph.\rThird line.");
  });
  it("treats HTML/script-like input as inert literal text", async () => {
    const result = await renderWorkspaceComposition("<b>Literal title</b>", { body: "<script>alert('synthetic')</script> https://example.invalid No actions." });
    expect(text(result.bytes)).toContain("<script>alert('synthetic')</script>");
    const pdf = await PDFDocument.load(result.bytes); expect(pdf.catalog.has(PDFName.of("OpenAction"))).toBe(false); expect(pdf.getPages()[0].node.has(PDFName.of("Annots"))).toBe(false);
  });
  it("wraps a maximum-length body and long unbroken words without losing a character", async () => {
    const body = "Q".repeat(30_000), result = await renderWorkspaceComposition("Long word", { body });
    expect(result.pages).toBeGreaterThan(1); expect(result.pages).toBeLessThanOrEqual(250);
    const extracted = text(result.bytes); expect((extracted.match(/Q/g) ?? []).length).toBe(30_000);
    const pdf = await PDFDocument.load(result.bytes); expect(pdf.getPageCount()).toBe(result.pages);
    const bbox = execFileSync("pdftotext", ["-bbox", file(result.bytes), "-"], { encoding: "utf8" });
    const words = Array.from(bbox.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">Q+/g));
    expect(words.length).toBeGreaterThan(400);
    for (const word of words) { expect(Number(word[1])).toBeGreaterThanOrEqual(54); expect(Number(word[3])).toBeLessThanOrEqual(558.1); expect(Number(word[4])).toBeLessThan(730); }
  });
  it("paginates explicit lines and shows consistent page numbering without clipping the last word", async () => {
    const body = Array.from({ length: 140 }, (_, i) => `Synthetic line ${String(i + 1).padStart(3, "0")}.`).join("\n");
    const result = await renderWorkspaceComposition("Pagination", { body }); const extracted = text(result.bytes, true);
    expect(result.pages).toBeGreaterThanOrEqual(4); expect(extracted).toContain("Synthetic line 140.");
    for (let page = 1; page <= result.pages; page++) expect(extracted).toMatch(new RegExp(`${page}\\s*/\\s*${result.pages}`));
    expect((extracted.match(/AvowPrint by Whip/g) ?? []).length).toBe(result.pages);
    expect((extracted.match(/Synthetic line/g) ?? []).length).toBe(140);
  });
  it("supports local native-font Unicode with an embedded mapping rather than replacement", async () => {
    const result = await renderWorkspaceComposition("Résumé – Ω", { body: "Synthetic café: naïve, £50, ©, Ω and Ж." });
    const extracted = text(result.bytes); expect(extracted).toContain("Résumé – Ω"); expect(extracted).toContain("Synthetic café: naïve, £50, ©, Ω and Ж.");
  });
  it.each(["", " ", "\n\r\n  "])("rejects blank rendering but not draft-save text %j", async body => {
    await expect(renderWorkspaceComposition("Title", { body })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringMatching(/body text/) });
  });
  it.each(["\u0000", "\u0001", "\t", "\u000b", "\u000c", "\u007f", "\u0085", "\u202e", "\u200b", "\u2028", "\ud800"])("rejects unsupported body controls %j before returning bytes", async control => {
    await expect(renderWorkspaceComposition("Title", { body: `Before${control}After` })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringMatching(/unsupported control character/) });
  });
  it("rejects unsupported title controls and unsupported glyphs explicitly", async () => {
    await expect(renderWorkspaceComposition("Title\u202e", { body: "Body" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(renderWorkspaceComposition("Title", { body: "Synthetic 🦄" })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringMatching(/unsupported character/) });
    await expect(renderWorkspaceComposition("🦄", { body: "Body" })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringMatching(/unsupported character/) });
  });
  it("bounds body, title, logical lines, unknown fields and page overflow without truncation", async () => {
    await expect(renderWorkspaceComposition("Title", { body: "x".repeat(30_001) })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(renderWorkspaceComposition("x".repeat(257), { body: "Body" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(renderWorkspaceComposition(" ", { body: "Body" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(renderWorkspaceComposition("Title", { body: "Body", html: "<b>ignored?</b>" } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(renderWorkspaceComposition("Title", { body: "x" + "\n".repeat(12_000) })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringMatching(/too many paragraph lines/) });
    await expect(renderWorkspaceComposition("Title", { body: "x" + "\n".repeat(11_200) })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringMatching(/250 Letter pages/) });
  });
  it("has no network/provider/storage effects", async () => {
    const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network prohibited"));
    try { await expect(renderWorkspaceComposition("Offline", { body: "Synthetic offline wording." })).resolves.toMatchObject({ pages: 1, suggestedFields: [] }); expect(network).not.toHaveBeenCalled(); }
    finally { network.mockRestore(); }
  });
  it("uses checked standard native fonts when local font files are absent", async () => {
    vi.resetModules();
    vi.doMock("node:fs/promises", () => ({ readFile: vi.fn().mockRejectedValue(new Error("synthetic missing local font")) }));
    const fallback = await import("./avowWorkspaceComposition");
    const result = await fallback.renderWorkspaceComposition("Fallback", { body: "Synthetic plain text – café." }); expect(text(result.bytes)).toContain("Synthetic plain text – café.");
    await expect(fallback.renderWorkspaceComposition("Fallback", { body: "Unsupported Ж" })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringMatching(/unsupported character/) });
  });
});
