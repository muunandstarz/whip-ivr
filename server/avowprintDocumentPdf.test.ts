import { describe, expect, it, vi } from "vitest";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNull, PDFStream, PDFString, degrees } from "pdf-lib";
import { prepareAvowDocumentPdf } from "./avowprintDocumentPdf";
import { assembleWorkspacePacket } from "./avowWorkspacePacket";
import { validateAvowSignablePdf } from "./avowprintSeal";
import * as seal from "./avowprintSeal";

async function fixture(links = true) {
  const doc = await PDFDocument.create();
  for (const width of [333, 444]) {
    const page = doc.addPage([width, 600]);
    page.drawText("Synthetic agreement wording and signature line.", { x: 24, y: 400, size: 11 });
    if (links) {
      const action = doc.context.obj({ Type: "Action", S: "URI", URI: PDFString.of("https://example.invalid/not-fetched") });
      const annotation = doc.context.obj({ Type: "Annot", Subtype: "Link", A: doc.context.register(action), Border: [0, 0, 0], Rect: [24, 390, 200, 410], F: 28 });
      page.node.set(PDFName.of("Annots"), doc.context.obj([doc.context.register(annotation)]));
    }
  }
  return doc;
}
const save = async (doc: PDFDocument) => Buffer.from(await doc.save({ updateFieldAppearances: false }));
async function firstAnnotation(doc: PDFDocument) {
  return doc.getPage(0).node.lookup(PDFName.of("Annots"), PDFArray).lookup(0, PDFDict);
}

describe("new unsigned preview internal PDF preparation", () => {
  it("keeps strict static originals byte-for-byte unchanged", async () => {
    const bytes = await save(await fixture(false));
    expect(await prepareAvowDocumentPdf(bytes)).toEqual({ bytes, pages: 2, removedLinks: 0 });
    expect((await assembleWorkspacePacket([{ filename: "static.pdf", bytes, pages: 2 }])).bytes).toEqual(bytes);
  });
  it("removes only borderless URI overlays, preserves source bytes and page content, and passes the unchanged validator", async () => {
    const bytes = await save(await fixture()), original = Buffer.from(bytes);
    await expect(validateAvowSignablePdf(bytes)).rejects.toThrow("active");
    const result = await prepareAvowDocumentPdf(bytes);
    expect(result.pages).toBe(2); expect(result.removedLinks).toBe(2);
    expect(result.bytes).not.toEqual(bytes); expect(bytes).toEqual(original);
    expect(await validateAvowSignablePdf(result.bytes)).toEqual({ pages: 2 });
    const before = await PDFDocument.load(bytes), after = await PDFDocument.load(result.bytes);
    expect(after.getPages().map(p => [p.getWidth(), p.getHeight(), p.getRotation().angle])).toEqual([[333, 600, 0], [444, 600, 0]]);
    for (let i = 0; i < 2; i++) {
      expect(after.getPage(i).node.has(PDFName.of("Annots"))).toBe(false);
      const streams = (d: PDFDocument) => {
        const content = d.getPage(i).node.Contents()!;
        return (content instanceof PDFArray ? content.asArray() : [content])
          .map(ref => Buffer.from(d.context.lookup(ref, PDFStream).getContents()));
      };
      expect(streams(after)).toEqual(streams(before));
    }
    const assembled = await assembleWorkspacePacket([{ filename: "link.pdf", bytes, pages: 2 }]);
    expect(await validateAvowSignablePdf(assembled.bytes)).toEqual({ pages: 2 });
    expect(bytes).toEqual(original);
  });
  it("keeps packet/cover order and rejects mismatched page metadata before generating a result", async () => {
    const bytes = await save(await fixture()), staticBytes = await save(await fixture(false));
    const result = await assembleWorkspacePacket([{ filename: "links.pdf", bytes, pages: 2 }, { filename: "static.pdf", bytes: staticBytes, pages: 2 }]);
    expect(result.pages).toBe(4);
    expect((await PDFDocument.load(result.bytes)).getPages().map(p => p.getWidth())).toEqual([333, 444, 333, 444]);
    await expect(assembleWorkspacePacket([{ filename: "stale.pdf", bytes, pages: 3 }])).rejects.toThrow("stale.pdf");
  });
  it.each(["catalog JavaScript", "orphan JavaScript", "signature", "action chain", "auto-open URI", "hidden action reuse"])("never hides %s while removing ordinary links", async kind => {
    const doc = await fixture();
    const evil = doc.context.register(doc.context.obj({ Type: "Action", S: "JavaScript", JS: PDFString.of("not executed") }));
    if (kind === "catalog JavaScript") doc.catalog.set(PDFName.of("OpenAction"), evil);
    if (kind === "signature") doc.context.register(doc.context.obj({ FT: "Sig", ByteRange: [0, 1, 2, 3] }));
    if (kind === "action chain") {
      const annot = await firstAnnotation(doc), action = annot.lookup(PDFName.of("A"), PDFDict);
      action.set(PDFName.of("Next"), evil);
    }
    if (kind === "auto-open URI") doc.catalog.set(PDFName.of("OpenAction"), (await firstAnnotation(doc)).get(PDFName.of("A"))!);
    if (kind === "hidden action reuse") doc.catalog.set(PDFName.of("UntrustedAction"), (await firstAnnotation(doc)).get(PDFName.of("A"))!);
    const bytes = await save(doc), original = Buffer.from(bytes);
    await expect(prepareAvowDocumentPdf(bytes)).rejects.toThrow();
    await expect(assembleWorkspacePacket([{ filename: "unsafe.pdf", bytes, pages: 2 }])).rejects.toThrow("unsafe.pdf");
    expect(bytes).toEqual(original);
  });
  it.each(["border", "appearance", "hidden", "not a link", "form", "rotation", "bad rect", "unknown annotation key"])("rejects unsupported or unrenderable %s without silently changing page appearance", async kind => {
    const doc = await fixture(), annot = await firstAnnotation(doc);
    if (kind === "border") annot.set(PDFName.of("Border"), doc.context.obj([0, 0, 1]));
    if (kind === "appearance") annot.set(PDFName.of("AP"), doc.context.obj({ N: doc.context.register(doc.context.contentStream([])) }));
    if (kind === "hidden") annot.set(PDFName.of("F"), doc.context.obj(2));
    if (kind === "not a link") annot.set(PDFName.of("Subtype"), PDFName.of("Text"));
    if (kind === "form") doc.getForm().createTextField("orphan-without-page-appearance");
    if (kind === "rotation") doc.getPage(0).node.set(PDFName.of("Rotate"), doc.context.obj(45));
    if (kind === "bad rect") annot.set(PDFName.of("Rect"), doc.context.obj([0, 0, 0, 0]));
    if (kind === "unknown annotation key") annot.set(PDFName.of("UntrustedAppearance"), doc.context.obj(1));
    await expect(prepareAvowDocumentPdf(await save(doc))).rejects.toThrow();
  });
  it("rejects malformed bytes and a later unsafe packet member without changing any originals", async () => {
    await expect(prepareAvowDocumentPdf(Buffer.from("not a PDF"))).rejects.toThrow();
    const good = await save(await fixture()), before = Buffer.from(good), unsafe = await fixture(false);
    unsafe.context.register(unsafe.context.obj({ Type: "Action", S: "Launch" }));
    const preparation = vi.spyOn(seal, "prepareAvowTLStaticPdf");
    try {
      await expect(assembleWorkspacePacket([{ filename: "good.pdf", bytes: good, pages: 2 }, { filename: "unsafe.pdf", bytes: await save(unsafe), pages: 2 }])).rejects.toThrow("unsafe.pdf");
      expect(preparation).not.toHaveBeenCalled();
    } finally { preparation.mockRestore(); }
    expect(good).toEqual(before);
  });
  it.each(["OCProperties", "OutputIntents", "StructTreeRoot", "AcroForm"])("does not discard catalog-dependent %s while removing links", async key => {
    const doc = await fixture(); doc.catalog.set(PDFName.of(key), doc.context.obj({}));
    await expect(prepareAvowDocumentPdf(await save(doc))).rejects.toThrow();
  });
  it.each(["AP", "BS", "F", "Border", "Rotate", "Next", "IsMap", "Type"])("rejects an explicit null %s instead of treating it as absent", async key => {
    const doc = await fixture(), annot = await firstAnnotation(doc);
    if (["Next", "IsMap", "Type"].includes(key)) annot.lookup(PDFName.of("A"), PDFDict).set(PDFName.of(key), PDFNull);
    else if (key === "Rotate") doc.getPage(0).node.set(PDFName.of(key), PDFNull);
    else annot.set(PDFName.of(key), PDFNull);
    await expect(prepareAvowDocumentPdf(await save(doc))).rejects.toThrow();
  });
  it("prepares an eleven-page synthetic packet with eight links on pages four, six and eleven", async () => {
    const doc = await PDFDocument.create();
    for (let i = 1; i <= 11; i++) {
      const page = doc.addPage([612, 792]); page.drawText(`Synthetic page ${i}`, { x: 24, y: 700 });
      const count = i === 4 ? 2 : i === 6 ? 1 : i === 11 ? 5 : 0;
      if (!count) continue;
      const refs = [];
      for (let j = 0; j < count; j++) refs.push(doc.context.register(doc.context.obj({
        Type: "Annot", Subtype: "Link", Border: [0, 0, 0], Rect: [24, 600 - j * 20, 180, 615 - j * 20], F: 28,
        A: doc.context.register(doc.context.obj({ Type: "Action", S: "URI", URI: PDFString.of("https://example.invalid/opaque") })),
      })));
      page.node.set(PDFName.of("Annots"), doc.context.obj(refs));
    }
    const original = await save(doc), result = await prepareAvowDocumentPdf(original);
    expect(result.removedLinks).toBe(8); expect(result.pages).toBe(11);
    expect(await validateAvowSignablePdf(result.bytes)).toEqual({ pages: 11 });
    expect((await PDFDocument.load(result.bytes)).getPages().every(p => !p.node.has(PDFName.of("Annots")))).toBe(true);
    await expect(validateAvowSignablePdf(original)).rejects.toThrow("active");
  });
});
