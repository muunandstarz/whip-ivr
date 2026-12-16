import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decodePDFRawStream,
  degrees,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  StandardFonts,
  type PDFPage,
} from "pdf-lib";
import { ESTIMATE_HEADER_MAX_OUTPUT_BYTES } from "@shared/estimateHeaderSwap";
import { combineHeaderSwapPdfs } from "./headerSwapCombined";

// A genuine password-encrypted, one-page PDF (pypdf fixture).
const ENCRYPTED_PDF =
  "JVBERi0xLjMKJeLjz9MKMSAwIG9iago8PAovUHJvZHVjZXIgPGVjNGRmY2UzMjE+Cj4+CmVuZG9iagoyIDAgb2JqCjw8Ci9UeXBlIC9QYWdlcwovQ291bnQgMQovS2lkcyBbIDQgMCBSIF0KPj4KZW5kb2JqCjMgMCBvYmoKPDwKL1R5cGUgL0NhdGFsb2cKL1BhZ2VzIDIgMCBSCj4+CmVuZG9iago0IDAgb2JqCjw8Ci9UeXBlIC9QYWdlCi9SZXNvdXJjZXMgPDwKPj4KL01lZGlhQm94IFsgMC4wIDAuMCAyMDAgMzAwIF0KL1BhcmVudCAyIDAgUgo+PgplbmRvYmoKNSAwIG9iago8PAovViAyCi9SIDMKL0xlbmd0aCAxMjgKL1AgNDI5NDk2NzI5MgovRmlsdGVyIC9TdGFuZGFyZAovTyA8MGU1MjI5MjVhM2U0ZTg3NGMzY2ZhY2JlZjUxMWE3M2FjNGVjMmJkODY1ZGNkM2Q0NjI3NjE0OTE3YWJmZDdlND4KL1UgPGE3Y2JiNDEwZTUwY2E3YTZkNzRiN2ViMzBlZjZiMTQ5MjhiZjRlNWU0ZTc1OGE0MTY0MDA0ZTU2ZmZmYTAxMDg+Cj4+CmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMTUgMDAwMDAgbiAKMDAwMDAwMDA1OSAwMDAwMCBuIAowMDAwMDAwMTE4IDAwMDAwIG4gCjAwMDAwMDAxNjcgMDAwMDAgbiAKMDAwMDAwMDI2MSAwMDAwMCBuIAp0cmFpbGVyCjw8Ci9TaXplIDYKL1Jvb3QgMyAwIFIKL0luZm8gMSAwIFIKL0lEIFsgPDYyMzE2MzY1NjYzMDMzNjYzNDY1MzczNTM3Mzc2MjY2MzMzOTM2MzE2NDY1NjQ2MTM5MzYzNDM0Mzk2NTYxMzA+IDw2MjMxNjM2NTY2MzAzMzY2MzQ2NTM3MzUzNzM3NjI2NjMzMzkzNjMxNjQ2NTY0NjEzOTM2MzQzNDM5NjU2MTMwPiBdCi9FbmNyeXB0IDUgMCBSCj4+CnN0YXJ0eHJlZgo0NzYKJSVFT0YK";

async function pdf(markers: string[]): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  markers.forEach((marker, index) => {
    const page = document.addPage([300 + index * 100, 500 + index * 50]);
    page.drawText(marker, { x: 20, y: 30, font, size: 12 });
  });
  return document.save({ addDefaultPage: false });
}

function content(page: PDFPage): string[] {
  const contents = page.node.Contents();
  const streams = contents instanceof PDFArray
    ? contents.asArray().map(object => page.doc.context.lookup(object))
    : [contents];
  return streams
    .filter((stream): stream is PDFRawStream => stream instanceof PDFRawStream)
    .map(stream => Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1"));
}

function markerHex(marker: string): string {
  return Buffer.from(marker).toString("hex").toUpperCase();
}

function paddedPdf(source: Uint8Array, length: number): Uint8Array {
  const output = new Uint8Array(length);
  output.fill(32);
  output.set(source);
  return output;
}

afterEach(() => vi.restoreAllMocks());

describe("combineHeaderSwapPdfs", () => {
  it("copies a real 1-page estimate then both report pages, preserving textual markers, dimensions, crop boxes, rotation, and bytes", async () => {
    const estimate = await pdf(["ESTIMATE FIRST"]);
    const reportDocument = await PDFDocument.load(await pdf(["REPORT FIRST", "REPORT FINAL"]));
    reportDocument.getPage(0).setCropBox(5, 10, 280, 470);
    reportDocument.getPage(1).setRotation(degrees(90));
    const report = await reportDocument.save();
    const beforeEstimate = Uint8Array.from(estimate);
    const beforeReport = Uint8Array.from(report);
    const output = await combineHeaderSwapPdfs(estimate, report);
    const combined = await PDFDocument.load(output);
    const originals = [
      ...(await PDFDocument.load(estimate)).getPages(),
      ...(await PDFDocument.load(report)).getPages(),
    ];
    expect(combined.getPageCount()).toBe(3);
    originals.forEach((page, index) => {
      const copied = combined.getPage(index);
      expect(content(copied)).toEqual(content(page));
      expect(copied.getSize()).toEqual(page.getSize());
      expect(copied.getMediaBox()).toEqual(page.getMediaBox());
      expect(copied.getCropBox()).toEqual(page.getCropBox());
      expect(copied.getRotation()).toEqual(page.getRotation());
    });
    ["ESTIMATE FIRST", "REPORT FIRST", "REPORT FINAL"].forEach((marker, index) => {
      expect(content(combined.getPage(index)).join("\n")).toContain(markerHex(marker));
    });
    expect(estimate).toEqual(beforeEstimate);
    expect(report).toEqual(beforeReport);
    expect(output.buffer).not.toBe(estimate.buffer);
    expect(output.buffer).not.toBe(report.buffer);
  });

  it("preserves static nested Form XObject content rather than flattening or stripping it", async () => {
    const report = await PDFDocument.create();
    const [embedded] = await report.embedPdf(await pdf(["STATIC PHOTO REPORT FORM"]));
    report.addPage([600, 800]).drawPage(embedded, { x: 10, y: 20 });
    const combined = await PDFDocument.load(await combineHeaderSwapPdfs(
      await pdf(["ESTIMATE"]),
      await report.save()
    ));
    const resources = combined.getPage(1).node.Resources()!;
    const xobjects = resources.lookup(PDFName.of("XObject"), PDFDict);
    const form = combined.context.lookup(xobjects.values()[0]);
    expect(form).toBeInstanceOf(PDFRawStream);
    if (!(form instanceof PDFRawStream)) throw new Error("Missing static Form");
    expect(form.dict.lookup(PDFName.of("Subtype"))).toBe(PDFName.of("Form"));
    expect(Buffer.from(decodePDFRawStream(form).decode()).toString("latin1"))
      .toContain(markerHex("STATIC PHOTO REPORT FORM"));
  });

  it("keeps every page beyond 250 or 500 without adding an arbitrary page cap", async () => {
    const estimate = await pdf(Array.from({ length: 251 }, (_, index) => `ESTIMATE ${index + 1}`));
    const report = await pdf(Array.from({ length: 250 }, (_, index) => `REPORT ${index + 1}`));
    const result = await PDFDocument.load(await combineHeaderSwapPdfs(estimate, report));
    expect(result.getPageCount()).toBe(501);
    expect(content(result.getPage(250)).join("\n")).toContain(markerHex("ESTIMATE 251"));
    expect(content(result.getPage(251)).join("\n")).toContain(markerHex("REPORT 1"));
    expect(content(result.getPage(500)).join("\n")).toContain(markerHex("REPORT 250"));
  });

  it("protects Buffer/subarray inputs even if a parser mutates its private copy", async () => {
    const estimate = Buffer.from(await pdf(["ESTIMATE"]));
    const reportBytes = await pdf(["REPORT"]);
    const backing = new Uint8Array(reportBytes.length + 10);
    backing.set(reportBytes, 5);
    const report = backing.subarray(5, backing.length - 5);
    const estimateBefore = Buffer.from(estimate);
    const backingBefore = Uint8Array.from(backing);
    const load = PDFDocument.load.bind(PDFDocument);
    vi.spyOn(PDFDocument, "load").mockImplementation(async (input, options) => {
      expect(options?.ignoreEncryption).not.toBe(true);
      expect(input).toBeInstanceOf(Uint8Array);
      const privateBytes = input as Uint8Array;
      expect(privateBytes.buffer).not.toBe(estimate.buffer);
      expect(privateBytes.buffer).not.toBe(report.buffer);
      privateBytes[10] ^= 1; // A binary header comment, not PDF structure.
      return load(privateBytes, options);
    });
    const result = await combineHeaderSwapPdfs(estimate, report);
    expect((await load(result)).getPageCount()).toBe(2);
    expect(estimate).toEqual(estimateBefore);
    expect(backing).toEqual(backingBefore);
  });

  it.each(["estimate", "imageReport"] as const)("rejects an empty %s before parsing", async kind => {
    const valid = await pdf(["VALID"]);
    const load = vi.spyOn(PDFDocument, "load");
    await expect(combineHeaderSwapPdfs(
      kind === "estimate" ? new Uint8Array() : valid,
      kind === "imageReport" ? new Uint8Array() : valid
    )).rejects.toThrow(/non-empty/i);
    expect(load).not.toHaveBeenCalled();
  });

  it.each([
    ["estimate", "not a PDF"],
    ["imageReport", "not a PDF"],
    ["estimate", "%PDF-1.7\ncorrupt\n%%EOF"],
    ["imageReport", "%PDF-1.7\ncorrupt\n%%EOF"],
  ])("rejects malformed %s (%s) without altering the valid source", async (kind, text) => {
    const valid = await pdf(["VALID"]);
    const before = Uint8Array.from(valid);
    const invalid = new TextEncoder().encode(text);
    await expect(combineHeaderSwapPdfs(
      kind === "estimate" ? invalid : valid,
      kind === "imageReport" ? invalid : valid
    )).rejects.toThrow(/malformed|unreadable/i);
    expect(valid).toEqual(before);
  });

  it.each(["estimate", "imageReport"] as const)("rejects a genuinely encrypted %s without ignoring encryption", async kind => {
    const valid = await pdf(["VALID"]);
    const encrypted = Uint8Array.from(Buffer.from(ENCRYPTED_PDF, "base64"));
    const before = Uint8Array.from(encrypted);
    await expect(PDFDocument.load(encrypted)).rejects.toThrow(/encrypted/i);
    await expect(combineHeaderSwapPdfs(
      kind === "estimate" ? encrypted : valid,
      kind === "imageReport" ? encrypted : valid
    )).rejects.toThrow(/encrypted|password/i);
    expect(encrypted).toEqual(before);
  });

  it.each(["estimate", "imageReport"] as const)("rejects a real zero-page %s instead of dropping it", async kind => {
    const valid = await pdf(["VALID"]);
    const empty = await (await PDFDocument.create()).save({ addDefaultPage: false });
    await expect(combineHeaderSwapPdfs(
      kind === "estimate" ? empty : valid,
      kind === "imageReport" ? empty : valid
    )).rejects.toThrow(/no pages/i);
  });

  it("rejects combined inputs above the shared 40 MiB cap before parsing either PDF", async () => {
    expect(ESTIMATE_HEADER_MAX_OUTPUT_BYTES).toBe(40 * 1024 * 1024);
    const first = new Uint8Array(ESTIMATE_HEADER_MAX_OUTPUT_BYTES / 2);
    const second = new Uint8Array(ESTIMATE_HEADER_MAX_OUTPUT_BYTES / 2 + 1);
    const load = vi.spyOn(PDFDocument, "load");
    await expect(combineHeaderSwapPdfs(first, second)).rejects.toThrow(/inputs.*40 MiB/i);
    expect(load).not.toHaveBeenCalled();
  });

  it("accepts combined input bytes exactly at the shared cap", async () => {
    const estimate = await pdf(["ESTIMATE"]);
    const report = paddedPdf(await pdf(["REPORT"]), ESTIMATE_HEADER_MAX_OUTPUT_BYTES - estimate.byteLength);
    expect(estimate.byteLength + report.byteLength).toBe(ESTIMATE_HEADER_MAX_OUTPUT_BYTES);
    const combined = await PDFDocument.load(await combineHeaderSwapPdfs(estimate, report));
    expect(combined.getPageCount()).toBe(2);
    expect(content(combined.getPage(1)).join("\n")).toContain(markerHex("REPORT"));
  }, 15000);

  it("rejects oversized serialized output instead of returning or truncating it", async () => {
    const estimate = await pdf(["ESTIMATE"]);
    const report = await pdf(["REPORT"]);
    const oversized = new Uint8Array(ESTIMATE_HEADER_MAX_OUTPUT_BYTES + 1);
    oversized[oversized.length - 1] = 99;
    vi.spyOn(PDFDocument.prototype, "save").mockResolvedValueOnce(oversized);
    await expect(combineHeaderSwapPdfs(estimate, report)).rejects.toThrow(/PDF exceeds the 40 MiB/i);
    expect(oversized.byteLength).toBe(ESTIMATE_HEADER_MAX_OUTPUT_BYTES + 1);
    expect(oversized[oversized.length - 1]).toBe(99);
  });

  it("accepts serialized output exactly at the cap without slicing it", async () => {
    const estimate = await pdf(["ESTIMATE"]);
    const report = await pdf(["REPORT"]);
    const exact = paddedPdf(await pdf(["SERIALIZED OUTPUT"]), ESTIMATE_HEADER_MAX_OUTPUT_BYTES);
    vi.spyOn(PDFDocument.prototype, "save").mockResolvedValueOnce(exact);
    const output = await combineHeaderSwapPdfs(estimate, report);
    expect(output).toBe(exact);
    expect(output.byteLength).toBe(ESTIMATE_HEADER_MAX_OUTPUT_BYTES);
  });

  it("rejects empty serialization", async () => {
    const estimate = await pdf(["ESTIMATE"]);
    const report = await pdf(["REPORT"]);
    vi.spyOn(PDFDocument.prototype, "save").mockResolvedValueOnce(new Uint8Array());
    await expect(combineHeaderSwapPdfs(estimate, report)).rejects.toThrow(/empty/i);
  });

  it("rejects save failure without returning partial bytes or mutating either source", async () => {
    const estimate = await pdf(["ESTIMATE"]);
    const report = await pdf(["REPORT"]);
    const beforeEstimate = Uint8Array.from(estimate);
    const beforeReport = Uint8Array.from(report);
    vi.spyOn(PDFDocument.prototype, "save").mockRejectedValueOnce(new Error("Serialization failed"));
    await expect(combineHeaderSwapPdfs(estimate, report)).rejects.toThrow("Serialization failed");
    expect(estimate).toEqual(beforeEstimate);
    expect(report).toEqual(beforeReport);
  });
});
