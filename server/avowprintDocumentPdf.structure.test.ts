import { describe, expect, it, vi } from "vitest";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNull, PDFStream, PDFString } from "pdf-lib";
import { inspectAvowDocumentPdf, prepareAvowDocumentPdf } from "./avowprintDocumentPdf";
import { inspectAvowPdfStructure } from "./avowprintPdfStructure";
import { assembleWorkspacePacket } from "./avowWorkspacePacket";
import { assertAvowTLSourcePdf, prepareAvowTLStaticPdf, validateAvowSignablePdf } from "./avowprintSeal";

// All wording and objects are generated here. Never read actual claims uploads.
async function tagged(options: { attributes?: boolean; open?: boolean; attributeArray?: boolean } = {}) {
  const doc = await PDFDocument.create(), page = doc.addPage([612, 792]);
  page.drawText("Synthetic tagged agreement: visible wording unchanged.", { x: 72, y: 700, size: 11 });
  page.drawLine({ start: { x: 72, y: 650 }, end: { x: 540, y: 650 }, thickness: 0.5 });
  page.node.normalize();
  page.node.wrapContentStreams(doc.context.register(doc.context.flateStream("/P << /MCID 0 >> BDC\n")),
    doc.context.register(doc.context.flateStream("\nEMC\n")));
  const root = doc.context.obj({ Type: "StructTreeRoot", RoleMap: { Standard: "P" } }), rootRef = doc.context.register(root);
  const document = doc.context.obj({ Type: "StructElem", S: "Document", P: rootRef, Pg: page.ref }), documentRef = doc.context.register(document);
  const attributes = doc.context.obj({ O: "Layout", Placement: "Block", TextAlign: "Center", BBox: [72, 650, 540, 720], SpaceBefore: 0.131 });
  const attributeRef = doc.context.register(attributes);
  const paragraph = doc.context.obj({ Type: "StructElem", S: "Standard", P: documentRef, Pg: page.ref, K: [0] }), paragraphRef = doc.context.register(paragraph);
  if (options.attributes !== false) paragraph.set(PDFName.of("A"), options.attributeArray ? doc.context.obj([attributeRef, 0]) : attributeRef);
  document.set(PDFName.of("K"), doc.context.obj([paragraphRef]));
  root.set(PDFName.of("K"), doc.context.obj([documentRef]));
  const parentTree = doc.context.obj({ Nums: [0, [paragraphRef]] });
  root.set(PDFName.of("ParentTree"), doc.context.register(parentTree));
  doc.catalog.set(PDFName.of("StructTreeRoot"), rootRef);
  doc.catalog.set(PDFName.of("MarkInfo"), doc.context.obj({ Marked: true }));
  doc.catalog.set(PDFName.of("Lang"), PDFString.of("en-US"));
  page.node.set(PDFName.of("StructParents"), doc.context.obj(0)); page.node.set(PDFName.of("Tabs"), PDFName.of("S"));
  if (options.open !== false) doc.catalog.set(PDFName.of("OpenAction"), doc.context.obj([page.ref, "XYZ", null, null, 0]));
  return { doc, root, rootRef, document, documentRef, paragraph, paragraphRef, attributes, attributeRef, parentTree };
}
const save = async (doc: PDFDocument) => Buffer.from(await doc.save({ updateFieldAppearances: false }));
const content = (doc: PDFDocument) => {
  const contents = doc.getPage(0).node.Contents()!;
  return (contents instanceof PDFArray ? contents.asArray() : [contents]).map(ref => Buffer.from(doc.context.lookup(ref, PDFStream).getContents()));
};

describe("bounded passive accessibility roles in new PDF source preparation", () => {
  it.each([false, true])("admits Layout attribute A (array=%s) and ordinary opening navigation without weakening strict validation", async attributeArray => {
    const { doc } = await tagged({ attributeArray }); const bytes = await save(doc), retained = Buffer.from(bytes);
    await expect(validateAvowSignablePdf(bytes)).rejects.toThrow("active");
    await expect(assertAvowTLSourcePdf(bytes, "synthetic tagged source")).resolves.toBeUndefined();
    const plan = await inspectAvowDocumentPdf(bytes); expect(plan.pages).toBe(1); expect(plan.removedLinks).toBe(0);
    const prepared = await plan.prepare(), before = await PDFDocument.load(bytes), after = await PDFDocument.load(prepared);
    expect(bytes).toEqual(retained); expect(content(after)).toEqual(content(before));
    expect(after.getPage(0).getSize()).toEqual(before.getPage(0).getSize());
    expect(after.catalog.has(PDFName.of("StructTreeRoot"))).toBe(false);
    expect(after.catalog.has(PDFName.of("OpenAction"))).toBe(false);
    expect(after.getPage(0).node.has(PDFName.of("StructParents"))).toBe(false);
    expect(after.getPage(0).node.has(PDFName.of("Tabs"))).toBe(false);
    expect(await validateAvowSignablePdf(prepared)).toEqual({ pages: 1 });
    expect(await validateAvowSignablePdf(await prepareAvowTLStaticPdf(bytes, "synthetic tagged source"))).toEqual({ pages: 1 });
    const single = await assembleWorkspacePacket([{ filename: "tagged.pdf", bytes, pages: 1 }]);
    const multi = await assembleWorkspacePacket([{ filename: "first.pdf", bytes, pages: 1 }, { filename: "second.pdf", bytes, pages: 1 }]);
    expect(await validateAvowSignablePdf(single.bytes)).toEqual({ pages: 1 });
    expect(await validateAvowSignablePdf(multi.bytes)).toEqual({ pages: 2 }); expect(bytes).toEqual(retained);
  });
  it("preserves exact strict-safe tagged originals when no copy is needed, and normalizes only a fresh merged copy", async () => {
    const { doc } = await tagged({ attributes: false, open: false }), bytes = await save(doc);
    expect(await validateAvowSignablePdf(bytes)).toEqual({ pages: 1 });
    expect((await prepareAvowDocumentPdf(bytes)).bytes).toEqual(bytes);
    const result = await assembleWorkspacePacket([{ filename: "one.pdf", bytes, pages: 1 }, { filename: "two.pdf", bytes, pages: 1 }]);
    expect(await validateAvowSignablePdf(result.bytes)).toEqual({ pages: 2 });
    expect((await PDFDocument.load(result.bytes)).getPages().every(page => !page.node.has(PDFName.of("StructParents")))).toBe(true);
  });
  it.each(["empty root", "null root", "empty children", "wrong parent", "cycle", "duplicate element", "orphan element", "missing role", "cyclic role", "unknown root key", "missing parent tree", "wrong parent tree", "duplicate MCID", "invalid attribute owner", "action attribute", "null attribute", "nested attribute action", "invalid attribute revision", "unknown attribute key", "attribute reused as catalog data", "element reused as catalog data", "attribute-array reuse", "attribute-number-array reuse"])("rejects %s before any original graph can be discarded", async kind => {
    const f = await tagged({ attributeArray: kind.includes("attribute-array") }); const { doc, root, document, paragraph, attributes } = f;
    if (kind === "empty root") doc.catalog.set(PDFName.of("StructTreeRoot"), doc.context.obj({}));
    if (kind === "null root") doc.catalog.set(PDFName.of("StructTreeRoot"), PDFNull);
    if (kind === "empty children") root.set(PDFName.of("K"), doc.context.obj([]));
    if (kind === "wrong parent") paragraph.set(PDFName.of("P"), f.rootRef);
    if (kind === "cycle") paragraph.set(PDFName.of("K"), doc.context.obj([f.documentRef]));
    if (kind === "duplicate element") document.set(PDFName.of("K"), doc.context.obj([f.paragraphRef, f.paragraphRef]));
    if (kind === "orphan element") doc.context.register(doc.context.obj({ Type: "StructElem", S: "P", P: f.rootRef, A: { O: "Layout" } }));
    if (kind === "missing role") paragraph.set(PDFName.of("S"), PDFName.of("UnknownRole"));
    if (kind === "cyclic role") root.set(PDFName.of("RoleMap"), doc.context.obj({ Standard: "Cycle", Cycle: "Standard" }));
    if (kind === "unknown root key") root.set(PDFName.of("Unknown"), doc.context.obj(1));
    if (kind === "missing parent tree") root.delete(PDFName.of("ParentTree"));
    if (kind === "wrong parent tree") f.parentTree.set(PDFName.of("Nums"), doc.context.obj([0, [f.documentRef]]));
    if (kind === "duplicate MCID") paragraph.set(PDFName.of("K"), doc.context.obj([0, 0]));
    if (kind === "invalid attribute owner") attributes.set(PDFName.of("O"), PDFName.of("Unknown"));
    if (kind === "action attribute") paragraph.set(PDFName.of("A"), doc.context.obj({ Type: "Action", S: "GoTo", D: [doc.getPage(0).ref, "Fit"] }));
    if (kind === "null attribute") paragraph.set(PDFName.of("A"), PDFNull);
    if (kind === "nested attribute action") attributes.set(PDFName.of("Color"), doc.context.obj([{ S: "JavaScript", JS: PDFString.of("not executed") }]));
    if (kind === "invalid attribute revision") paragraph.set(PDFName.of("A"), doc.context.obj([0, f.attributeRef]));
    if (kind === "unknown attribute key") attributes.set(PDFName.of("Next"), doc.context.obj(1));
    if (kind === "attribute reused as catalog data") doc.catalog.set(PDFName.of("Unknown"), f.attributeRef);
    if (kind === "element reused as catalog data") doc.catalog.set(PDFName.of("Unknown"), f.paragraphRef);
    if (kind === "attribute-array reuse") doc.catalog.set(PDFName.of("Unknown"), paragraph.get(PDFName.of("A"))!);
    if (kind === "attribute-number-array reuse") doc.catalog.set(PDFName.of("Unknown"), attributes.get(PDFName.of("BBox"))!);
    const bytes = await save(doc), retained = Buffer.from(bytes), copying = vi.spyOn(PDFDocument.prototype, "copyPages");
    try {
      await expect(prepareAvowDocumentPdf(bytes)).rejects.toThrow();
      await expect(assembleWorkspacePacket([{ filename: "malformed.pdf", bytes, pages: 1 }])).rejects.toThrow("malformed.pdf");
      expect(copying).not.toHaveBeenCalled(); expect(bytes).toEqual(retained);
    } finally { copying.mockRestore(); }
  });
  it.each(["orphan A", "JavaScript", "action chain", "signed", "encrypted", "XFA", "embedded file", "OLE", "opening URI", "shared safe action"])("never lets tagged attributes hide %s anywhere in the original object graph", async kind => {
    const f = await tagged(), { doc } = f;
    const evil = doc.context.obj({ S: "JavaScript", JS: PDFString.of("not executed") });
    if (kind === "orphan A") doc.context.register(doc.context.obj({ A: f.attributeRef }));
    if (kind === "JavaScript") doc.context.register(evil);
    if (kind === "action chain") doc.catalog.set(PDFName.of("OpenAction"), doc.context.obj({ S: "GoTo", D: [doc.getPage(0).ref, "Fit"], Next: evil }));
    if (kind === "signed") doc.context.register(doc.context.obj({ Type: "Sig", ByteRange: [0, 1, 2, 3] }));
    if (kind === "encrypted") doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({ Filter: "Standard", V: 1, R: 2, O: PDFHexString.of("00".repeat(32)), U: PDFHexString.of("00".repeat(32)), P: -4 }));
    if (kind === "XFA") doc.context.register(doc.context.obj({ XFA: PDFString.of("not interpreted") }));
    if (kind === "embedded file" || kind === "OLE") doc.context.register(doc.context.obj({ EmbeddedFiles: { Names: [PDFString.of("synthetic.bin"), doc.context.obj({ Type: "Filespec", EF: { F: doc.context.register(doc.context.stream("synthetic")) } })] } }));
    if (kind === "opening URI") doc.catalog.set(PDFName.of("OpenAction"), doc.context.obj({ S: "URI", URI: PDFString.of("https://example.invalid/not-fetched") }));
    if (kind === "shared safe action") {
      const action = doc.context.register(doc.context.obj({ S: "GoTo", D: [doc.getPage(0).ref, "Fit"] }));
      doc.catalog.set(PDFName.of("OpenAction"), action); doc.context.register(doc.context.obj({ Hidden: action }));
    }
    const bytes = await save(doc), retained = Buffer.from(bytes), copying = vi.spyOn(PDFDocument.prototype, "copyPages");
    try {
      await expect(assertAvowTLSourcePdf(bytes, "synthetic unsafe graph")).rejects.toThrow();
      await expect(prepareAvowDocumentPdf(bytes)).rejects.toThrow(); expect(copying).not.toHaveBeenCalled(); expect(bytes).toEqual(retained);
    } finally { copying.mockRestore(); }
  });
  it.each(["depth", "node count", "attribute nesting", "reference cycle", "parent-tree cycle"])("bounds %s rather than recursively trusting arbitrary structure", async kind => {
    const f = await tagged(), { doc } = f;
    if (kind === "depth") {
      let parent = f.paragraph, parentRef = f.paragraphRef;
      for (let i = 0; i < 70; i++) { const child = doc.context.obj({ Type: "StructElem", S: "Span", P: parentRef, Pg: doc.getPage(0).ref }); const ref = doc.context.register(child); parent.set(PDFName.of("K"), doc.context.obj([ref])); parent = child; parentRef = ref; }
    }
    if (kind === "node count") f.document.set(PDFName.of("K"), doc.context.obj(Array(10001).fill(f.paragraphRef)));
    if (kind === "attribute nesting") { let nested = doc.context.obj([1]); for (let i = 0; i < 6; i++) nested = doc.context.obj([nested]); f.attributes.set(PDFName.of("Padding"), nested); }
    if (kind === "reference cycle") { const ref = doc.context.nextRef(); doc.context.assign(ref, ref); f.paragraph.set(PDFName.of("A"), ref); }
    if (kind === "parent-tree cycle") { f.parentTree.delete(PDFName.of("Nums")); f.parentTree.set(PDFName.of("Kids"), doc.context.obj([doc.context.getObjectRef(f.parentTree)!])); }
    expect(() => inspectAvowPdfStructure(doc)).toThrow("accessibility structure");
  });
  it.each(["OCProperties", "OutputIntents"])("never discards visible %s dependencies to make a tagged source pass", async key => {
    const { doc } = await tagged(); doc.catalog.set(PDFName.of(key), doc.context.obj({}));
    const bytes = await save(doc), copying = vi.spyOn(PDFDocument.prototype, "copyPages");
    try {
      await expect(prepareAvowDocumentPdf(bytes)).rejects.toThrow();
      await expect(prepareAvowTLStaticPdf(bytes, "tagged dependency")).rejects.toThrow("dependency");
      expect(copying).not.toHaveBeenCalled();
    } finally { copying.mockRestore(); }
  });
  it("accepts bounded nested parent number trees and inherited local page roles", async () => {
    const f = await tagged(); f.paragraph.delete(PDFName.of("Pg"));
    const leaf = f.doc.context.obj({ Nums: [0, [f.paragraphRef]], Limits: [0, 0] });
    f.parentTree.delete(PDFName.of("Nums"));
    f.parentTree.set(PDFName.of("Kids"), f.doc.context.obj([f.doc.context.register(leaf)]));
    f.root.set(PDFName.of("ParentTreeNextKey"), f.doc.context.obj(1));
    const bytes = await save(f.doc), result = await prepareAvowDocumentPdf(bytes);
    expect(await validateAvowSignablePdf(result.bytes)).toEqual({ pages: 1 });
  });
  it("preserves strict-safe single-source tags and global layer dependencies without copying them", async () => {
    const f = await tagged({ attributes: false, open: false });
    const layer = f.doc.context.register(f.doc.context.obj({ Type: "OCG", Name: PDFString.of("Synthetic hidden layer") }));
    f.doc.catalog.set(PDFName.of("OCProperties"), f.doc.context.obj({ OCGs: [layer], D: { OFF: [layer] } }));
    const bytes = await save(f.doc), retained = Buffer.from(bytes);
    expect((await prepareAvowDocumentPdf(bytes)).bytes).toEqual(retained);
    await expect(assembleWorkspacePacket([{ filename: "one.pdf", bytes, pages: 1 }, { filename: "two.pdf", bytes, pages: 1 }])).rejects.toThrow();
    expect(bytes).toEqual(retained);
  });
  it("admits all originals before preparing even a valid tagged first packet member", async () => {
    const good = await save((await tagged()).doc), bad = await tagged(); bad.doc.context.register(bad.doc.context.obj({ A: bad.attributeRef }));
    const copying = vi.spyOn(PDFDocument.prototype, "copyPages");
    try { await expect(assembleWorkspacePacket([{ filename: "good.pdf", bytes: good, pages: 1 }, { filename: "unsafe.pdf", bytes: await save(bad.doc), pages: 1 }])).rejects.toThrow("unsafe.pdf"); expect(copying).not.toHaveBeenCalled(); } finally { copying.mockRestore(); }
  });
});
