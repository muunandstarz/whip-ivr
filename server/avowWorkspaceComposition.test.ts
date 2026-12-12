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

describe("versioned formatted native composition PDF", () => {
  const format = "formatted-v1" as const;
  it("draws headings, inline bold and flat lists as PDF typography rather than literal source markers", async () => {
    const result = await renderWorkspaceComposition("Existing page title", { format, body: "# First heading\n## Second heading\n### Third heading\nOnly **important** words.\n- Bullet wording\n7. Number wording" });
    const extracted = text(result.bytes, true), pdf = await PDFDocument.load(result.bytes), content = streams(pdf);
    for (const phrase of ["First heading", "Second heading", "Third heading", "Only important words.", "• Bullet wording", "7. Number wording"]) expect(extracted).toContain(phrase);
    expect(extracted).not.toMatch(/\*\*|# First|## Second|### Third|- Bullet/);
    expect((extracted.match(/Existing page title/g) ?? []).length).toBe(1);
    for (const size of [18, 16, 14, 12, 11]) expect(content).toMatch(new RegExp(`/LiberationSans-Bold-\\d+ ${size} Tf`));
    expect(result.suggestedFields).toEqual([]);
    expect(pdf.catalog.has(PDFName.of("AcroForm"))).toBe(false);
    expect(pdf.getPages()[0].node.has(PDFName.of("Annots"))).toBe(false);
  });
  it("keeps absent-format markup completely literal in the historical plain body path", async () => {
    const body = "# Literal heading\n**literal bold**\n- Literal bullet\n7. Literal number";
    const result = await renderWorkspaceComposition("Historical document", { body });
    const extracted = text(result.bytes), content = streams(await PDFDocument.load(result.bytes));
    for (const phrase of body.split("\n")) expect(extracted).toContain(phrase);
    expect(content).not.toContain(" 16 Tf");
    expect(content).not.toMatch(/\/LiberationSans-Bold-\d+ 11 Tf/);
  });
  it("preserves visible historic wording when explicitly escaped for formatting opt-in", async () => {
    const { escapeCompositionPlainText } = await import("../shared/avowCompositionFormat");
    const body = "# Literal title\n**not bold**\n- Literal bullet\n8. Literal number\nA \\ path.  Exact wording.";
    const source = { body: escapeCompositionPlainText(body), format };
    const retained = JSON.stringify(source);
    const result = await renderWorkspaceComposition("Opt-in", source);
    for (const line of body.split("\n")) expect(text(result.bytes, true)).toContain(line.replace(/  /g, " "));
    expect(JSON.stringify(source)).toBe(retained);
  });
  it("wraps a maximum-length bold bullet with a hanging indent, losing no wording or margin bounds", async () => {
    const count = 29_994;
    const result = await renderWorkspaceComposition("Bounded bullet", { body: `- **${"Q".repeat(count)}**`, format });
    const extracted = text(result.bytes);
    expect((extracted.match(/Q/g) ?? []).length).toBe(count);
    expect((extracted.match(/•/g) ?? []).length).toBe(1);
    expect(result.pages).toBeGreaterThan(1);
    const bbox = execFileSync("pdftotext", ["-bbox", file(result.bytes), "-"], { encoding: "utf8" });
    const words = Array.from(bbox.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">Q+/g));
    expect(words.length).toBeGreaterThan(400);
    for (const word of words) { expect(Number(word[1])).toBeGreaterThanOrEqual(72); expect(Number(word[3])).toBeLessThanOrEqual(558.1); expect(Number(word[4])).toBeLessThan(730); }
  });
  it("wraps mixed fonts and wide explicit list numbers inside Letter page margins", async () => {
    const body = `999999. Start **${"Wide wording ".repeat(30)}**end.\n# ${"Heading wording ".repeat(20)}\nAfter heading.`;
    const result = await renderWorkspaceComposition("Mixed widths", { body, format });
    const extracted = text(result.bytes), compact = extracted.replace(/\s+/g, " ");
    expect(compact).toContain("999999. Start"); expect(compact).toContain("end."); expect(compact).toContain("After heading.");
    expect((compact.match(/Wide wording/g) ?? []).length).toBe(30);
    expect((compact.match(/Heading wording/g) ?? []).length).toBe(20);
    const bbox = execFileSync("pdftotext", ["-bbox", file(result.bytes), "-"], { encoding: "utf8" });
    for (const match of Array.from(bbox.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">/g))) {
      expect(Number(match[1])).toBeGreaterThanOrEqual(54); expect(Number(match[3])).toBeLessThanOrEqual(558.1); expect(Number(match[4])).toBeLessThan(760);
    }
  });
  it("paginates headings and list items through the final word with stable page numbering", async () => {
    const body = Array.from({ length: 140 }, (_, index) => index % 5 === 0 ? `## Heading ${index}` : `${index + 1}. Exact **wording** ${index}`).join("\n");
    const result = await renderWorkspaceComposition("Formatted pages", { body, format }), extracted = text(result.bytes);
    expect(result.pages).toBeGreaterThan(3);
    expect(extracted).toContain("Exact wording 139");
    expect((extracted.match(/Exact wording/g) ?? []).length).toBe(112);
    expect((extracted.match(/Heading \d/g) ?? []).length).toBe(28);
    for (let page = 1; page <= result.pages; page++) expect(extracted).toMatch(new RegExp(`${page}\\s*/\\s*${result.pages}`));
  });
  it("treats unsupported syntax and HTML as literal wording and creates no links or actions", async () => {
    const body = "<script>fictional()</script> [x](javascript:fictional)\n![image](https://example.invalid)\n#### literal\n+ literal bullet\n**unfinished";
    const result = await renderWorkspaceComposition("Inert formatted wording", { body, format }), extracted = text(result.bytes);
    for (const line of body.split("\n")) expect(extracted).toContain(line);
    const pdf = await PDFDocument.load(result.bytes);
    for (const key of ["AcroForm", "OpenAction", "AA", "Names"]) expect(pdf.catalog.has(PDFName.of(key))).toBe(false);
    expect(pdf.getPages()[0].node.has(PDFName.of("Annots"))).toBe(false);
  });
  it("rejects unknown formats and format-only blank lines before returning any PDF", async () => {
    for (const unknown of ["formatted-v2", "markdown", null, false]) await expect(renderWorkspaceComposition("Title", { body: "# text", format: unknown as any })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringMatching(/supported format/) });
    for (const body of ["# ", "- ", "1. ", "# \n\n- "]) await expect(renderWorkspaceComposition("Title", { body, format })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringMatching(/body text/) });
  });
  it("retains explicit unsupported-control, glyph, line and page overflow failures in formatted mode", async () => {
    await expect(renderWorkspaceComposition("Title", { body: "**bad\u202e**", format })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringMatching(/unsupported control/) });
    await expect(renderWorkspaceComposition("Title", { body: "**🦄**", format })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringMatching(/unsupported character/) });
    await expect(renderWorkspaceComposition("Title", { body: "x" + "\n".repeat(12_000), format })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringMatching(/too many paragraph lines/) });
    await expect(renderWorkspaceComposition("Title", { body: "x" + "\n".repeat(11_200), format })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringMatching(/250 Letter pages/) });
  });
  it("uses the same native no-network boundary for formatted content", async () => {
    const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network prohibited"));
    try { await expect(renderWorkspaceComposition("Offline", { body: "# Heading\n**Exact** wording\n- Local", format })).resolves.toMatchObject({ pages: 1, suggestedFields: [] }); expect(network).not.toHaveBeenCalled(); }
    finally { network.mockRestore(); }
  });
  it("renders bold, list markers and headings with checked standard fonts when local fonts are absent", async () => {
    vi.resetModules();
    vi.doMock("node:fs/promises", () => ({ readFile: vi.fn().mockRejectedValue(new Error("synthetic missing local font")) }));
    const fallback = await import("./avowWorkspaceComposition");
    const result = await fallback.renderWorkspaceComposition("Fallback", { body: "# Heading\n**Exact** wording\n- Bullet", format });
    const extracted = text(result.bytes); expect(extracted).toContain("Heading"); expect(extracted).toContain("Exact wording"); expect(extracted).toContain("• Bullet");
    await expect(fallback.renderWorkspaceComposition("Fallback", { body: "**Ж**", format })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringMatching(/unsupported character/) });
  });
});
