import { describe, expect, it, vi } from "vitest";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFString, StandardFonts, degrees } from "pdf-lib";
import { inspectAvowDocumentPdf, prepareAvowDocumentPdf } from "./avowprintDocumentPdf";
import { assembleWorkspacePacket } from "./avowWorkspacePacket";
import * as seal from "./avowprintSeal";

async function ordinary() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 600]);
  page.drawText("Ordinary outside-party wording.", { x: 30, y: 500 });
  return doc;
}
const save = async (doc: PDFDocument) => Buffer.from(await doc.save({ updateFieldAppearances: false }));

async function filledForm() {
  const doc = await ordinary(), form = doc.getForm();
  const field = form.createTextField("outside-party-reference");
  field.addToPage(doc.getPage(0), { x: 30, y: 300, width: 260, height: 30 });
  field.setText("Completed before upload");
  const check = form.createCheckBox("outside-party-choice");
  check.addToPage(doc.getPage(0), { x: 30, y: 250, width: 20, height: 20 }); check.check();
  form.updateFieldAppearances(await doc.embedFont(StandardFonts.Helvetica));
  return doc;
}

describe("ordinary outside-party PDFs prepare internally, never in place", () => {
  it("retains filled text and checkbox vector appearances in a strict static preview", async () => {
    const original = await save(await filledForm()), retained = Buffer.from(original);
    const plan = await inspectAvowDocumentPdf(original);
    expect(plan.pages).toBe(1); expect(plan.removedLinks).toBe(0);
    const prepared = await plan.prepare(); expect(original).toEqual(retained);
    expect(await seal.validateAvowSignablePdf(prepared)).toEqual({ pages: 1 });
    const output = await PDFDocument.load(prepared);
    expect(output.catalog.has(PDFName.of("AcroForm"))).toBe(false);
    expect(output.getPage(0).node.has(PDFName.of("Annots"))).toBe(false);
    expect(output.getPage(0).node.Resources()!.lookup(PDFName.of("XObject"), PDFDict).keys()).toHaveLength(2);
    expect((await assembleWorkspacePacket([{ filename: "outside-form.pdf", bytes: original, pages: 1 }])).pages).toBe(1);
  });
  it.each([90, 180, 270, -90, 360])("normalizes %s-degree pages internally without changing the upload", async angle => {
    const doc = await ordinary(); doc.getPage(0).setRotation(degrees(angle));
    const bytes = await save(doc), retained = Buffer.from(bytes), result = await prepareAvowDocumentPdf(bytes);
    expect(bytes).toEqual(retained); expect(result.removedLinks).toBe(0);
    expect(await seal.validateAvowSignablePdf(result.bytes)).toEqual({ pages: 1 });
    const page = (await PDFDocument.load(result.bytes)).getPage(0);
    expect(page.getRotation().angle).toBe(0);
    expect([page.getWidth(), page.getHeight()]).toEqual(angle === 180 || angle === 360 ? [400, 600] : [600, 400]);
  });
  it("handles inherited rotation plus visible form data", async () => {
    const doc = await filledForm(); doc.getPage(0).node.delete(PDFName.of("Rotate"));
    doc.getPage(0).node.lookup(PDFName.of("Parent"), PDFDict).set(PDFName.of("Rotate"), PDFNumber.of(90));
    const result = await prepareAvowDocumentPdf(await save(doc));
    const page = (await PDFDocument.load(result.bytes)).getPage(0);
    expect([page.getWidth(), page.getHeight(), page.getRotation().angle]).toEqual([600, 400, 0]);
    expect(await seal.validateAvowSignablePdf(result.bytes)).toEqual({ pages: 1 });
  });
  it("accepts ordinary local opening navigation and harmless catalog metadata", async () => {
    const doc = await ordinary();
    doc.catalog.set(PDFName.of("Lang"), PDFString.of("en-US"));
    doc.catalog.set(PDFName.of("OpenAction"), doc.context.obj([doc.getPage(0).ref, "Fit"]));
    const bytes = await save(doc), result = await prepareAvowDocumentPdf(bytes);
    expect(await seal.validateAvowSignablePdf(result.bytes)).toEqual({ pages: 1 });
    expect((await PDFDocument.load(result.bytes)).catalog.has(PDFName.of("OpenAction"))).toBe(false);
    expect((await PDFDocument.load(bytes)).catalog.has(PDFName.of("OpenAction"))).toBe(true);
  });
  it("accepts an empty ordinary AcroForm without inventing values", async () => {
    const doc = await ordinary(); doc.catalog.set(PDFName.of("AcroForm"), doc.context.obj({ Fields: [] }));
    const result = await prepareAvowDocumentPdf(await save(doc));
    expect(await seal.validateAvowSignablePdf(result.bytes)).toEqual({ pages: 1 });
  });
  it.each(["duplicate stale navigation with visible border", "stale GoTo only", "zero-box painted appearance"])("retains and refuses %s rather than silently discarding unsupported source objects", async kind => {
    const doc = await ordinary();
    const orphan = doc.context.register(doc.context.obj({ Type: "Page", MediaBox: [0, 0, 400, 600], Resources: {} }));
    const destination = doc.context.obj([kind === "zero-box painted appearance" ? doc.getPage(0).ref : orphan, "XYZ", 36, 500, null]);
    const appearance = doc.context.flateStream(kind === "zero-box painted appearance" ? "0 0 10 10 re f" : "q Q", { Type: "XObject", Subtype: "Form", FormType: 1, BBox: [0, 0, 0, 0], Resources: {} });
    const annotation = doc.context.obj({ Type: "Annot", Subtype: "Link", F: 4, Border: [0, 0, 0], BS: { W: kind.startsWith("duplicate") ? 1 : 0 }, Rect: [30, 300, 150, 320],
      A: doc.context.register(doc.context.obj({ S: "GoTo", D: destination })), AP: { N: doc.context.register(appearance) },
      ...(kind.startsWith("duplicate") ? { Dest: destination } : {}),
    });
    doc.getPage(0).node.set(PDFName.of("Annots"), doc.context.obj([doc.context.register(annotation)]));
    const bytes = await save(doc), retained = Buffer.from(bytes);
    const preparation = vi.spyOn(seal, "prepareAvowTLStaticPdf");
    try {
      await expect(prepareAvowDocumentPdf(bytes)).rejects.toThrow();
      await expect(assembleWorkspacePacket([{ filename: "synthetic-source.pdf", bytes, pages: 1 }])).rejects.toThrow("original upload is retained");
      expect(preparation).not.toHaveBeenCalled(); expect(bytes).toEqual(retained);
    } finally { preparation.mockRestore(); }
  });
  it("removes only duplicate local GoTo edges from a proven zero-ink link appearance", async () => {
    const doc = await ordinary();
    const orphan = doc.context.register(doc.context.obj({ Type: "Page", MediaBox: [0, 0, 400, 600], Resources: {} }));
    const destination = doc.context.obj([orphan, "XYZ", 36, 500, null]);
    const appearance = doc.context.flateStream("q Q", { Type: "XObject", Subtype: "Form", FormType: 1, BBox: [0, 0, 0, 0], Resources: {} });
    const annotation = doc.context.obj({ Type: "Annot", Subtype: "Link", F: 4, Border: [0, 0, 0], BS: { W: 0 }, Rect: [30, 300, 150, 320],
      A: doc.context.register(doc.context.obj({ S: "GoTo", D: destination })), Dest: destination, AP: { N: doc.context.register(appearance) } });
    doc.getPage(0).node.set(PDFName.of("Annots"), doc.context.obj([doc.context.register(annotation)]));
    const original = await save(doc), retained = Buffer.from(original);
    const result = await prepareAvowDocumentPdf(original);
    expect(original).toEqual(retained);
    expect(result.pages).toBe(1); expect(result.removedLinks).toBe(1);
    expect(await seal.validateAvowSignablePdf(result.bytes)).toEqual({ pages: 1 });
    expect((await PDFDocument.load(result.bytes)).getPage(0).node.has(PDFName.of("Annots"))).toBe(false);
    const packet = await assembleWorkspacePacket([{ filename: "synthetic-invisible-navigation.pdf", bytes: original, pages: 1 }]);
    expect(packet.pages).toBe(1); expect(await seal.validateAvowSignablePdf(packet.bytes)).toEqual({ pages: 1 });
    expect(original).toEqual(retained);
  });
  it.each(["nonidentity matrix", "extra appearance", "remote action", "JavaScript action", "additional action", "action chain", "oversized appearance", "invalid compression", "joined operators"])("refuses %s instead of extending the zero-ink exception", async kind => {
    const doc = await ordinary();
    const orphan = doc.context.register(doc.context.obj({ Type: "Page", MediaBox: [0, 0, 400, 600], Resources: {} }));
    const destination = doc.context.obj([orphan, "Fit"]);
    const appearance = kind === "invalid compression"
      ? doc.context.stream("q Q", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 0, 0], Filter: "FlateDecode" })
      : doc.context.flateStream(kind === "oversized appearance" ? `${" ".repeat(10000)}q Q` : kind === "joined operators" ? "qQ" : "q Q", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 0, 0] });
    if (kind === "nonidentity matrix") appearance.dict.set(PDFName.of("Matrix"), doc.context.obj([1, 0, 0, 1, 1, 0]));
    const action = doc.context.obj({ S: kind === "remote action" ? "GoToR" : kind === "JavaScript action" ? "JavaScript" : "GoTo", D: destination });
    if (kind === "action chain") action.set(PDFName.of("Next"), doc.context.obj({ S: "GoTo", D: destination }));
    const ap = doc.context.obj({ N: doc.context.register(appearance) });
    if (kind === "extra appearance") ap.set(PDFName.of("R"), doc.context.register(appearance));
    const annotation = doc.context.obj({ Type: "Annot", Subtype: "Link", F: 4, Border: [0, 0, 0], BS: { W: 0 }, Rect: [30, 300, 150, 320], A: doc.context.register(action), Dest: destination, AP: ap });
    if (kind === "additional action") annotation.set(PDFName.of("AA"), doc.context.obj({ E: action }));
    doc.getPage(0).node.set(PDFName.of("Annots"), doc.context.obj([doc.context.register(annotation)]));
    const bytes = await save(doc), retained = Buffer.from(bytes);
    await expect(prepareAvowDocumentPdf(bytes)).rejects.toThrow(); expect(bytes).toEqual(retained);
  });
  it.each(["missing AP", "needs new appearances", "XFA", "signature", "JavaScript"])("does not silently discard %s from a filled form", async kind => {
    const doc = await filledForm(), form = doc.getForm();
    if (kind === "missing AP") form.getTextField("outside-party-reference").acroField.getWidgets()[0].dict.delete(PDFName.of("AP"));
    if (kind === "needs new appearances") form.acroForm.dict.set(PDFName.of("NeedAppearances"), doc.context.obj(true));
    if (kind === "XFA") form.acroForm.dict.set(PDFName.of("XFA"), PDFString.of("not executed"));
    if (kind === "signature") doc.context.register(doc.context.obj({ Type: "Sig", ByteRange: [0, 1, 2, 3] }));
    if (kind === "JavaScript") doc.context.register(doc.context.obj({ Type: "Action", S: "JavaScript", JS: PDFString.of("not executed") }));
    const bytes = await save(doc), retained = Buffer.from(bytes);
    await expect(prepareAvowDocumentPdf(bytes)).rejects.toThrow(); expect(bytes).toEqual(retained);
  });
  it("checks a later member's usable appearances before preparing any source", async () => {
    const good = await save(await filledForm()), bad = await filledForm();
    bad.getForm().getTextField("outside-party-reference").acroField.getWidgets()[0].dict.delete(PDFName.of("AP"));
    const preparation = vi.spyOn(seal, "prepareAvowTLStaticPdf");
    try {
      await expect(assembleWorkspacePacket([{ filename: "good-form.pdf", bytes: good, pages: 1 }, { filename: "bad-form.pdf", bytes: await save(bad), pages: 1 }])).rejects.toThrow("bad-form.pdf");
      expect(preparation).not.toHaveBeenCalled();
    } finally { preparation.mockRestore(); }
  });
});
