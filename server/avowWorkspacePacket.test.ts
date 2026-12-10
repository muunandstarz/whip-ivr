import { describe, expect, it, vi } from "vitest";
import { PDFDocument, PDFName } from "pdf-lib";
import { assembleWorkspacePacket } from "./avowWorkspacePacket";
import { validateAvowSignablePdf } from "./avowprintSeal";
async function source(widths: number[]) {
  const pdf = await PDFDocument.create();
  widths.forEach(width => pdf.addPage([width, 400]));
  return { filename: "source.pdf", bytes: Buffer.from(await pdf.save()), pages: widths.length };
}
describe("native ordered static signing packet", () => {
  it("returns exactly the original single-PDF bytes, not a rewritten graph", async () => {
    const part = await source([333, 444]); const result = await assembleWorkspacePacket([part]);
    expect(result.bytes).toEqual(part.bytes); expect(result.pages).toBe(2); expect(result.suggestedFields).toEqual([]);
  });
  it("retains an exact single-source layer catalog but rejects combining it before any page copy", async () => {
    const good = await source([300]); const layered = await PDFDocument.load(good.bytes);
    const layer = layered.context.register(layered.context.obj({ Type: "OCG", Name: "Hidden layer" }));
    layered.catalog.set(PDFName.of("OCProperties"), layered.context.obj({ OCGs: [layer], D: { BaseState: "ON", OFF: [layer], Order: [layer] } }));
    layered.getPage(0).node.set(PDFName.of("Resources"), layered.context.obj({ Properties: { Hidden: layer } }));
    layered.getPage(0).node.set(PDFName.of("Contents"), layered.context.register(layered.context.flateStream("/OC /Hidden BDC 1 0 0 rg 20 20 200 200 re f EMC")));
    const part = { ...good, filename: "layered.pdf", bytes: Buffer.from(await layered.save()) };
    const retained = Buffer.from(part.bytes);
    expect(await validateAvowSignablePdf(part.bytes)).toEqual({ pages: 1 });
    expect((await assembleWorkspacePacket([part])).bytes).toEqual(retained);
    const copying = vi.spyOn(PDFDocument.prototype, "copyPages");
    try {
      await expect(assembleWorkspacePacket([good, part])).rejects.toThrow("layered.pdf");
      await expect(assembleWorkspacePacket([part], good)).rejects.toThrow("layered.pdf");
      expect(copying).not.toHaveBeenCalled(); expect(part.bytes).toEqual(retained);
    } finally { copying.mockRestore(); }
  });
  it.each(["OutputIntents", "StructTreeRoot"])("rejects a strict-valid %s catalog dependency before multi-source copying", async key => {
    const good = await source([300]); const pdf = await PDFDocument.load(good.bytes);
    pdf.catalog.set(PDFName.of(key), key === "OutputIntents" ? pdf.context.obj([]) : pdf.context.obj({ Type: "StructTreeRoot", K: [] }));
    const part = { ...good, filename: "dependent.pdf", bytes: Buffer.from(await pdf.save()) };
    expect(await validateAvowSignablePdf(part.bytes)).toEqual({ pages: 1 });
    await expect(assembleWorkspacePacket([good, part])).rejects.toThrow("dependent.pdf");
  });
  it("preserves all pages, source order and cover-first order in one admitted static document", async () => {
    const first = await source([333, 334]), second = await source([444, 445, 446]), cover = await source([612]);
    const result = await assembleWorkspacePacket([second, first], cover);
    const pdf = await PDFDocument.load(result.bytes);
    expect(pdf.getPages().map(page => page.getWidth())).toEqual([612, 444, 445, 446, 333, 334]);
    expect(result.pages).toBe(6); expect(await validateAvowSignablePdf(result.bytes)).toEqual({ pages: 6 });
    expect(first.bytes).toEqual((await assembleWorkspacePacket([first])).bytes);
  });
  it.each(["catalog", "orphan"])("rejects active %s objects before page copying can drop them", async where => {
    const good = await source([300]); const unsafe = await PDFDocument.load(good.bytes);
    const action = unsafe.context.obj({ Type: "Action", S: "JavaScript", JS: "app.alert('not executed')" });
    const ref = unsafe.context.register(action);
    if (where === "catalog") unsafe.catalog.set(PDFName.of("OpenAction"), ref);
    const bad = { ...good, filename: "active.pdf", bytes: Buffer.from(await unsafe.save()) };
    await expect(assembleWorkspacePacket([good, bad])).rejects.toThrow("active.pdf");
    expect((await assembleWorkspacePacket([good])).bytes).toEqual(good.bytes);
  });
  it("prepares ordinary rotated sources with the displayed orientation and original bytes retained", async () => {
    const part = await source([300]); const pdf = await PDFDocument.load(part.bytes);
    pdf.getPage(0).node.set(PDFName.of("Rotate"), pdf.context.obj(90));
    const bytes = Buffer.from(await pdf.save()), original = Buffer.from(bytes);
    const result = await assembleWorkspacePacket([{ ...part, bytes }]);
    expect(bytes).toEqual(original); expect(result.bytes).not.toEqual(bytes);
    const prepared = (await PDFDocument.load(result.bytes)).getPage(0);
    expect([prepared.getWidth(), prepared.getHeight(), prepared.getRotation().angle]).toEqual([400, 300, 0]);
    expect(await validateAvowSignablePdf(result.bytes)).toEqual({ pages: 1 });
  });
  it("still rejects non-right-angle rotations instead of guessing the page appearance", async () => {
    const part = await source([300]); const pdf = await PDFDocument.load(part.bytes);
    pdf.getPage(0).node.set(PDFName.of("Rotate"), pdf.context.obj(45));
    await expect(assembleWorkspacePacket([{ ...part, bytes: Buffer.from(await pdf.save()) }])).rejects.toThrow("supported static");
  });
  it("admits exactly 250 complete pages and fails 251 without truncation", async () => {
    const all = await source(Array(250).fill(300));
    expect((await assembleWorkspacePacket([all])).pages).toBe(250);
    await expect(assembleWorkspacePacket([all, await source([301])])).rejects.toThrow("250 pages");
  });
  it("requires a source and limits selected PDFs to 20", async () => {
    await expect(assembleWorkspacePacket([])).rejects.toThrow("Add a written cover");
    const part = await source([300]); await expect(assembleWorkspacePacket(Array(21).fill(part))).rejects.toThrow("1–20 PDFs");
    expect((await assembleWorkspacePacket(Array(20).fill(part))).pages).toBe(20);
  });
  it("rejects stale page metadata and unreadable source bytes", async () => {
    const part = await source([300]);
    await expect(assembleWorkspacePacket([{ ...part, pages: 2 }])).rejects.toThrow("supported static");
    await expect(assembleWorkspacePacket([{ ...part, bytes: Buffer.from("not a PDF") }])).rejects.toThrow("supported static");
  });
});
