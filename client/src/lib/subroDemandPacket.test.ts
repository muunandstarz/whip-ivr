import { describe, expect, it } from "vitest";
import { jsPDF } from "jspdf";
import { decodePDFRawStream, degrees, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFString, StandardFonts, type PDFPage } from "pdf-lib";
import { assembleSubroDemandPacket, readSubroAttachment, subroPdfDataUrl, type SubroAttachment, type SubroAttachments } from "./subroDemandPacket";

async function pdf(markers: string[], photo = false): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const image = photo ? await doc.embedPng(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEklEQVR4nGO8l23CAANMDEgAACSwAYETNb1oAAAAAElFTkSuQmCC", "base64")) : null;
  markers.forEach((marker, index) => {
    const page = doc.addPage([300 + index * 10, 400 + index * 20]);
    page.setCropBox(3, 5, 290 + index * 10, 390 + index * 20);
    page.setRotation(degrees(index % 2 ? 90 : 0));
    page.drawText(marker, { x: 20, y: 30, size: 11, font });
    if (image) page.drawImage(image, { x: 15, y: 50, width: 200, height: 100 });
  });
  return doc.save({ addDefaultPage: false });
}
function file(bytes: Uint8Array, extra: Partial<File> = {}): File {
  return { name: "source.pdf", type: "application/pdf", size: bytes.byteLength, arrayBuffer: async () => Uint8Array.from(bytes).buffer, ...extra } as File;
}
const attachment = (bytes: Uint8Array, name = "source.pdf"): SubroAttachment => ({ name, bytes });
const empty = (): SubroAttachments => ({ finalBill: null, imageReport: null, photos: null });
function streams(page: PDFPage): string[] {
  const contents = page.node.Contents();
  const objects = contents instanceof PDFArray ? contents.asArray().map(ref => page.doc.context.lookup(ref)) : [contents];
  return objects.filter((object): object is PDFRawStream => object instanceof PDFRawStream).map(stream => Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1"));
}
function generatedCover(): Uint8Array {
  const doc = new jsPDF(); doc.text("Native demand $123.45", 18, 45);
  doc.addPage(); doc.text("Existing LOU support", 18, 45);
  return new Uint8Array(doc.output("arraybuffer"));
}
async function unsafe(kind: string): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await pdf(["unsafe"]));
  if (kind === "active") doc.catalog.set(PDFName.of("OpenAction"), doc.context.obj({ S: "JavaScript", JS: PDFString.of("app.alert('unsafe')") }));
  if (kind === "embedded") await doc.attach(new Uint8Array([1, 2, 3]), "hidden.txt");
  if (kind === "form") doc.getForm().createTextField("field").addToPage(doc.getPage(0));
  if (kind === "signature") doc.context.register(doc.context.obj({ Type: "Sig", ByteRange: [0, 1, 2, 3] }));
  if (kind === "layers") doc.context.register(doc.context.obj({ Type: "OCG", Name: PDFString.of("hidden") }));
  if (kind === "external") doc.context.register(doc.context.stream(new Uint8Array([1]), { F: PDFString.of("external.bin") }));
  return doc.save();
}

describe("native Subro demand packet PDF bytes", () => {
  it("includes every final bill, image report and genuine image/photo page in order after demand/LOU, preserving source bytes and geometry", async () => {
    const cover = generatedCover();
    const bill = await pdf(["FINAL BILL 1", "FINAL BILL 2"]);
    const report = await pdf(["IMAGE REPORT 1"], true);
    const photos = await pdf(["PHOTOS 1", "PHOTOS 2"], true);
    const inputs = [cover, bill, report, photos]; const originals = inputs.map(bytes => Uint8Array.from(bytes));
    const output = await assembleSubroDemandPacket(cover, { finalBill: attachment(bill), imageReport: attachment(report), photos: attachment(photos) });
    const packet = await PDFDocument.load(output);
    expect(packet.getPageCount()).toBe(7);
    const sourceDocs = await Promise.all(inputs.map(bytes => PDFDocument.load(bytes)));
    let index = 0;
    for (const source of sourceDocs) for (const page of source.getPages()) {
      const copied = packet.getPage(index++);
      expect(streams(copied)).toEqual(streams(page));
      expect(copied.getMediaBox()).toEqual(page.getMediaBox()); expect(copied.getCropBox()).toEqual(page.getCropBox());
      expect(copied.getRotation()).toEqual(page.getRotation());
      const originalImages = page.node.Resources()?.lookup(PDFName.of("XObject"), PDFDict);
      if (originalImages) expect(copied.node.Resources()?.lookup(PDFName.of("XObject"), PDFDict).keys()).toHaveLength(originalImages.keys().length);
    }
    inputs.forEach((bytes, i) => expect(bytes).toEqual(originals[i]));
    expect(packet.catalog.has(PDFName.of("OpenAction"))).toBe(false);
    expect(Buffer.from(subroPdfDataUrl(output).split(",")[1], "base64")).toEqual(Buffer.from(output));
  });
  it("does not require photos and retains bill/report order with no photo page", async () => {
    const cover = generatedCover(); const bill = await pdf(["BILL"]); const report = await pdf(["REPORT"]);
    const packet = await PDFDocument.load(await assembleSubroDemandPacket(cover, { finalBill: attachment(bill), imageReport: attachment(report), photos: null }));
    expect(packet.getPageCount()).toBe(4);
    expect(streams(packet.getPage(2))).toEqual(streams((await PDFDocument.load(bill)).getPage(0)));
    expect(streams(packet.getPage(3))).toEqual(streams((await PDFDocument.load(report)).getPage(0)));
  });
  it("preserves the exact native generated bytes when all optional enclosures are empty", async () => {
    const cover = generatedCover();
    const output = await assembleSubroDemandPacket(cover, empty());
    expect(output).toEqual(cover); expect(output).not.toBe(cover);
  });
  it("can append photos alone without requiring a bill, report or AI parsing", async () => {
    const photos = await pdf(["PHOTOS"], true);
    expect((await PDFDocument.load(await assembleSubroDemandPacket(generatedCover(), { ...empty(), photos: attachment(photos) }))).getPageCount()).toBe(3);
  });
  it("retains original source bytes at admission without aliasing a caller-owned buffer", async () => {
    const bytes = await pdf(["ORIGINAL"]); const before = Uint8Array.from(bytes);
    const admitted = await readSubroAttachment(file(bytes, { type: "" }));
    expect(admitted.bytes).toEqual(before); expect(admitted.bytes.buffer).not.toBe(bytes.buffer);
    expect(bytes).toEqual(before);
  });
  it.each(["active", "embedded", "form", "signature", "layers", "external"])("rejects %s PDFs at admission and assembly without altering original bytes", async kind => {
    const bytes = await unsafe(kind); const original = Uint8Array.from(bytes);
    await expect(readSubroAttachment(file(bytes))).rejects.toThrow(/active|dependencies|appearances/);
    await expect(assembleSubroDemandPacket(generatedCover(), { ...empty(), photos: attachment(bytes) })).rejects.toThrow(/active|dependencies|appearances/);
    expect(bytes).toEqual(original);
  });
  it.each([
    { name: "photos.jpg", type: "image/jpeg" }, { name: "photos.pdf", type: "application/octet-stream" },
    { size: 0 }, { size: 20 * 1024 * 1024 + 1 },
  ])("rejects invalid file admission metadata %j before reading", async extra => {
    let read = false;
    const bad = file(new Uint8Array([1]), { ...extra, arrayBuffer: async () => { read = true; return new ArrayBuffer(1); } });
    await expect(readSubroAttachment(bad)).rejects.toThrow(/PDF|20 MiB/); expect(read).toBe(false);
  });
  it("rejects truncated, forged, encrypted and zero-page PDF bytes", async () => {
    const valid = await pdf(["VALID"]);
    const zero = await (await PDFDocument.create()).save({ addDefaultPage: false });
    const encryptedDoc = await PDFDocument.load(valid);
    encryptedDoc.context.trailerInfo.Encrypt = encryptedDoc.context.register(encryptedDoc.context.obj({ Filter: "Standard", V: 1, R: 2 }));
    const encrypted = await encryptedDoc.save();
    for (const bytes of [valid.subarray(0, valid.length - 10), new TextEncoder().encode("%PDF-1.7 fake\n%%EOF"), zero, encrypted]) {
      await expect(readSubroAttachment(file(bytes))).rejects.toThrow(/corrupt|unreadable|no pages|encrypted/);
    }
  });
  it("checks actual byte size as well as declared file size", async () => {
    await expect(readSubroAttachment(file(new Uint8Array(20 * 1024 * 1024 + 1), { size: 100 }))).rejects.toThrow("20 MiB");
  });
  it("accepts exactly 250 combined pages and rejects overflow without truncation", async () => {
    const cover = await pdf(["COVER"]); const photos = await pdf(Array.from({ length: 249 }, (_, i) => `PHOTO ${i + 1}`));
    expect((await PDFDocument.load(await assembleSubroDemandPacket(cover, { ...empty(), photos: attachment(photos) }))).getPageCount()).toBe(250);
    await expect(assembleSubroDemandPacket(generatedCover(), { ...empty(), photos: attachment(photos) })).rejects.toThrow("250-page");
    await expect(readSubroAttachment(file(await pdf(Array.from({ length: 251 }, () => "PHOTO"))))).rejects.toThrow("250-page");
  });
  it("rejects per-file and combined input byte overflow before parsing", async () => {
    await expect(assembleSubroDemandPacket(new Uint8Array(20 * 1024 * 1024 + 1), empty())).rejects.toThrow("20 MiB");
    const huge = new Uint8Array(20 * 1024 * 1024);
    await expect(assembleSubroDemandPacket(new Uint8Array([1]), { finalBill: attachment(huge), imageReport: attachment(huge), photos: attachment(huge) })).rejects.toThrow("50 MiB");
  });
});
