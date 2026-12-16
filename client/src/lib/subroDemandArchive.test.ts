import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import sharp from "sharp";
import { PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import { assembleSubroDemandPacket, createSubroDemandZip, inspectSubroPhotoEvidence, readSubroPhoto, subroZipRequired, type SubroAttachments } from "./subroDemandPacket";
const empty = (): SubroAttachments => ({ finalBill: null, imageReport: null, photos: null });
async function image(kind: "png" | "jpeg" = "png", width = 96, height = 96) {
  const pipeline = sharp({ create: { width, height, channels: 3, background: "#cf7b14" } });
  return new Uint8Array(await (kind === "png" ? pipeline.png() : pipeline.jpeg()).toBuffer());
}
async function pdf(bytes?: Uint8Array, kind = "png") {
  const doc = await PDFDocument.create(), page = doc.addPage([300, 400]);
  const font = await doc.embedFont(StandardFonts.Helvetica); page.drawText("Native source", { x: 20, y: 30, font });
  if (bytes) { const raster = kind === "jpeg" ? await doc.embedJpg(bytes) : await doc.embedPng(bytes); page.drawImage(raster, { x: 20, y: 50, width: 150, height: 150 }); }
  return doc.save();
}
function file(bytes: Uint8Array, name = "photo.png", type = "image/png", size = bytes.length): File {
  return { name, type, size, arrayBuffer: async () => Uint8Array.from(bytes).buffer } as File;
}

describe("Subro full archive and photo evidence", () => {
  it.each([["", false], ["4999.99", false], ["5000", false], ["5000.00", false], ["5000.01", true], ["9000", true]])("estimate %s strict ZIP threshold is %s", (amount, result) => {
    expect(subroZipRequired(amount as string)).toBe(result);
  });
  it("preserves every source/photo and exact reviewed packet byte in the ZIP with collision-safe paths", async () => {
    const bytes = await image(), photo = await readSubroPhoto(file(bytes, "../same.png")), letter = await pdf();
    const bill = await pdf(), report = await pdf(), photos = await pdf(bytes);
    const sources = { finalBill: { name: "../same.pdf", bytes: bill }, imageReport: { name: "../same.pdf", bytes: report }, photos: { name: "../same.pdf", bytes: photos } };
    const packet = await assembleSubroDemandPacket(letter, sources, [photo]);
    const originals = [packet, letter, bill, report, photos, bytes].map(source => Uint8Array.from(source));
    const archive = await createSubroDemandZip(packet, letter, sources, [photo, photo], [], "../packet.pdf");
    const zip = await JSZip.loadAsync(archive);
    const entries = Object.values(zip.files).filter(entry => !entry.dir);
    expect(entries).toHaveLength(8); expect(entries.every(entry => !entry.name.includes("../"))).toBe(true);
    const root = entries.find(entry => !entry.name.includes("/") && entry.name.endsWith(".pdf"))!;
    expect(await root.async("uint8array")).toEqual(packet);
    expect(await zip.file("sources/00-demand-and-lou.pdf")!.async("uint8array")).toEqual(letter);
    for (const [kind, source] of Object.entries(sources)) {
      const entry = entries.find(entry => entry.name.includes(`-${kind}-`))!; expect(await entry.async("uint8array")).toEqual(source.bytes);
    }
    for (const entry of entries.filter(entry => entry.name.startsWith("photos/"))) expect(await entry.async("uint8array")).toEqual(bytes);
    expect(await zip.file("README.txt")!.async("string")).toContain("not page renders");
    [packet, letter, bill, report, photos, bytes].forEach((source, index) => expect(source).toEqual(originals[index]));
  });
  it("extracts byte-identical self-contained JPEG originals only from the photo PDF and deduplicates shared images", async () => {
    const jpeg = await image("jpeg"); const source = await pdf(jpeg, "jpeg");
    const before = Uint8Array.from(source);
    const evidence = await inspectSubroPhotoEvidence({ name: "photos.pdf", bytes: source });
    expect(evidence.imageCount).toBe(1); expect(evidence.extracted).toHaveLength(1); expect(evidence.extracted[0].bytes).toEqual(jpeg); expect(source).toEqual(before);
    const archive = await createSubroDemandZip(await pdf(), await pdf(), { ...empty(), photos: { name: "photos.pdf", bytes: source } }, [], evidence.extracted, "packet.pdf");
    const zip = await JSZip.loadAsync(archive);
    expect(await zip.file("photos/extracted-001-embedded-photo-001.jpg")!.async("uint8array")).toEqual(jpeg);
  });
  it("supports eleven exact JPEG photos from the image-report source without requiring a duplicate photos-PDF upload", async () => {
    const doc = await PDFDocument.create();
    const originals: Uint8Array[] = [];
    for (let pageIndex = 0; pageIndex < 2; pageIndex++) {
      const page = doc.addPage([612, 792]);
      for (let index = 0; index < (pageIndex === 0 ? 6 : 5); index++) {
        const jpeg = await image("jpeg", index < 2 ? 300 : 400, index < 2 ? 400 : 300);
        originals.push(jpeg);
        const raster = await doc.embedJpg(jpeg);
        page.drawImage(raster, { x: 20 + index % 2 * 270, y: 530 - Math.floor(index / 2) * 240, width: 240, height: 180 });
      }
    }
    const bytes = await doc.save(), before = Uint8Array.from(bytes);
    const source = { name: "synthetic-image-report.pdf", bytes };
    const evidence = await inspectSubroPhotoEvidence(source);
    expect(evidence.imageCount).toBe(11); expect(evidence.extracted).toHaveLength(11);
    const exactPhotoSet = (items: readonly Uint8Array[]) => items.map(item => Buffer.from(item).toString("base64")).sort();
    expect(exactPhotoSet(evidence.extracted.map(photo => photo.bytes))).toEqual(exactPhotoSet(originals));
    const sources = { ...empty(), imageReport: source }, letter = await pdf();
    const packet = await assembleSubroDemandPacket(letter, sources);
    expect((await PDFDocument.load(packet)).getPageCount()).toBe(3);
    const zip = await JSZip.loadAsync(await createSubroDemandZip(packet, letter, sources, [], evidence.extracted, "packet.pdf"));
    expect(await zip.file("packet.pdf")!.async("uint8array")).toEqual(packet);
    expect(await zip.file("sources/02-imageReport-synthetic-image-report.pdf")!.async("uint8array")).toEqual(before);
    const entries = Object.values(zip.files).filter(entry => !entry.dir && entry.name.startsWith("photos/"));
    expect(entries).toHaveLength(11);
    for (let index = 0; index < entries.length; index++) expect(await entries[index].async("uint8array")).toEqual(evidence.extracted[index].bytes);
    expect(bytes).toEqual(before);
  });
  it("recognizes PNG photo evidence but refuses to label decoded/page PNGs as original files", async () => {
    const source = { name: "photos.pdf", bytes: await pdf(await image()) };
    const evidence = await inspectSubroPhotoEvidence(source); expect(evidence.imageCount).toBe(1); expect(evidence.extracted).toEqual([]);
    await expect(createSubroDemandZip(await pdf(), await pdf(), { ...empty(), photos: source }, [], [], "packet.pdf")).rejects.toThrow("individual JPEG/PNG");
    const textOnly = await inspectSubroPhotoEvidence({ name: "photos.pdf", bytes: await pdf() }); expect(textOnly.imageCount).toBe(0);
  });
  it("skips tiny logo/icon candidates and refuses masks/decode transforms as exact extracted photos", async () => {
    expect((await inspectSubroPhotoEvidence({ name: "photos.pdf", bytes: await pdf(await image("jpeg", 32, 32), "jpeg") })).imageCount).toBe(0);
    const doc = await PDFDocument.load(await pdf(await image("jpeg"), "jpeg"));
    for (const [, object] of doc.context.enumerateIndirectObjects()) if ("dict" in object && (object as any).dict.get(PDFName.of("Subtype"))?.toString() === "/Image") (object as any).dict.set(PDFName.of("Decode"), doc.context.obj([0, 1, 0, 1, 0, 1]));
    const evidence = await inspectSubroPhotoEvidence({ name: "photos.pdf", bytes: await doc.save() }); expect(evidence.imageCount).toBe(1); expect(evidence.extracted).toEqual([]);
  });
  it.each(["png", "jpeg"] as const)("admits and preserves actual individual %s originals and adds one complete image page", async kind => {
    const bytes = await image(kind); const photo = await readSubroPhoto(file(bytes, `photo.${kind === "jpeg" ? "jpg" : "png"}`, `image/${kind}`));
    expect(photo.bytes).toEqual(bytes); expect(photo.width).toBe(96); expect(photo.height).toBe(96); expect(photo.bytes.buffer).not.toBe(bytes.buffer);
    expect((await PDFDocument.load(await assembleSubroDemandPacket(await pdf(), empty(), [photo]))).getPageCount()).toBe(2);
  });
  it("rejects unsupported, forged, empty, oversized and over-dimension individual photos", async () => {
    for (const fixture of [file(new Uint8Array([1])), file(new Uint8Array([1]), "photo.gif", "image/gif"), file(new Uint8Array([1]), "photo.jpg", "image/jpeg"), file(new Uint8Array([1]), "photo.png", "image/png", 0), file(new Uint8Array([1]), "photo.png", "image/png", 20 * 1024 * 1024 + 1)]) await expect(readSubroPhoto(fixture)).rejects.toThrow(/PNG|JPEG|20 MiB/);
    const bytes = await image(); new DataView(bytes.buffer).setUint32(16, 1_000_000); await expect(readSubroPhoto(file(bytes))).rejects.toThrow("40 megapixels");
  });
  it("rejects ZIP output over 50 MiB instead of returning a partial archive", async () => {
    const bytes = await image(); const photo = await readSubroPhoto(file(bytes));
    await expect(createSubroDemandZip(new Uint8Array(50 * 1024 * 1024), await pdf(), empty(), [photo], [], "packet.pdf")).rejects.toThrow("50 MiB");
  });
});
