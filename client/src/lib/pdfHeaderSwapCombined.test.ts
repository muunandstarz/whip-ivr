import { afterEach, describe, expect, it, vi } from "vitest";
import { PDFDocument, degrees } from "pdf-lib";
import { combinePdfHeaderSwapPdfs } from "./pdfHeaderSwapCombined";
import { ESTIMATE_HEADER_MAX_OUTPUT_BYTES } from "@shared/estimateHeaderSwap";
async function pdf(widths: number[]) {
  const document = await PDFDocument.create();
  widths.forEach(width => document.addPage([width, 500]));
  return document.save({ addDefaultPage: false });
}
afterEach(() => vi.restoreAllMocks());
describe("combinePdfHeaderSwapPdfs", () => {
  it("copies single and multi-document pages exactly in reviewed order, retaining crop/rotation and caller bytes", async () => {
    const first = await pdf([200]);
    const source = await PDFDocument.load(await pdf([300, 400]));
    source.getPage(0).setCropBox(5, 10, 250, 450);
    source.getPage(1).setRotation(degrees(90));
    const second = await source.save(),
      third = await pdf([500]);
    const originals = [first, second, third].map(bytes =>
      Uint8Array.from(bytes)
    );
    const combined = await PDFDocument.load(
      await combinePdfHeaderSwapPdfs([first, second, third])
    );
    expect(combined.getPages().map(page => page.getWidth())).toEqual([
      200, 300, 400, 500,
    ]);
    expect(combined.getPage(1).getCropBox()).toEqual(
      source.getPage(0).getCropBox()
    );
    expect(combined.getPage(2).getRotation()).toEqual(
      source.getPage(1).getRotation()
    );
    expect([first, second, third]).toEqual(originals);
    expect(
      (
        await PDFDocument.load(await combinePdfHeaderSwapPdfs([first]))
      ).getPageCount()
    ).toBe(1);
  });
  it("accepts all six documents and exactly 150 pages", async () => {
    const bytes = await pdf(Array.from({ length: 25 }, () => 200));
    expect(
      (
        await PDFDocument.load(
          await combinePdfHeaderSwapPdfs(Array.from({ length: 6 }, () => bytes))
        )
      ).getPageCount()
    ).toBe(150);
  });
  it("rejects empty, more than six, and empty-byte inputs before loading any PDF", async () => {
    const load = vi.spyOn(PDFDocument, "load");
    await expect(combinePdfHeaderSwapPdfs([])).rejects.toThrow(/1–6/);
    await expect(
      combinePdfHeaderSwapPdfs(
        Array.from({ length: 7 }, () => new Uint8Array([1]))
      )
    ).rejects.toThrow(/1–6/);
    await expect(combinePdfHeaderSwapPdfs([new Uint8Array()])).rejects.toThrow(
      /non-empty/
    );
    expect(load).not.toHaveBeenCalled();
  });
  it("rejects inputs above 40 MiB before parsing and actual PDFs beyond 150 pages", async () => {
    const load = vi.spyOn(PDFDocument, "load");
    await expect(
      combinePdfHeaderSwapPdfs([
        new Uint8Array(ESTIMATE_HEADER_MAX_OUTPUT_BYTES + 1),
      ])
    ).rejects.toThrow(/40 MiB/);
    expect(load).not.toHaveBeenCalled();
    await expect(
      combinePdfHeaderSwapPdfs([
        await pdf(Array.from({ length: 151 }, () => 200)),
      ])
    ).rejects.toThrow(/150 pages/);
  });
  it("rejects unreadable or zero-page PDFs without publishing partial combined output", async () => {
    await expect(
      combinePdfHeaderSwapPdfs([
        await pdf([200]),
        new TextEncoder().encode("not a PDF"),
      ])
    ).rejects.toThrow(/malformed|unreadable/);
    await expect(combinePdfHeaderSwapPdfs([await pdf([])])).rejects.toThrow(
      /no pages/
    );
  });
  it("keeps Buffer and subarray caller bytes private from parser mutation", async () => {
    const bytes = await pdf([200]);
    const backing = new Uint8Array(bytes.length + 10);
    backing.set(bytes, 5);
    const view = backing.subarray(5, backing.length - 5);
    const before = Uint8Array.from(backing);
    const load = PDFDocument.load.bind(PDFDocument);
    vi.spyOn(PDFDocument, "load").mockImplementation(async (input, options) => {
      expect((input as Uint8Array).buffer).not.toBe(backing.buffer);
      return load(input, options);
    });
    await combinePdfHeaderSwapPdfs([view]);
    expect(backing).toEqual(before);
  });
  it.each(["empty", "oversize", "failure"])(
    "rejects %s serialization without mutating reviewed input",
    async kind => {
      const bytes = await pdf([200]);
      const before = Uint8Array.from(bytes);
      const save = vi.spyOn(PDFDocument.prototype, "save");
      if (kind === "failure")
        save.mockRejectedValueOnce(new Error("Serialization failed"));
      else
        save.mockResolvedValueOnce(
          new Uint8Array(
            kind === "empty" ? 0 : ESTIMATE_HEADER_MAX_OUTPUT_BYTES + 1
          )
        );
      await expect(combinePdfHeaderSwapPdfs([bytes])).rejects.toThrow();
      expect(bytes).toEqual(before);
    }
  );
});
