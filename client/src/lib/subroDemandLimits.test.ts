import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { PDFDocument, PDFName } from "pdf-lib";
import { assembleSubroDemandPacket, inspectSubroPhotoEvidence, readSubroAttachment, readSubroPhoto, type SubroAttachments, type SubroPhoto } from "./subroDemandPacket";

const empty = (): SubroAttachments => ({ finalBill: null, imageReport: null, photos: null });
const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`./__fixtures__/subro/${name}`, import.meta.url)));
const file = (bytes: Uint8Array, name = "source.pdf", type = "application/pdf"): File => ({ name, type, size: bytes.length, arrayBuffer: async () => Uint8Array.from(bytes).buffer }) as File;
async function resourcePdf(sizes: [number, number][], options: { depth?: number; shared?: boolean; mask?: boolean; objects?: number } = {}) {
  const doc = await PDFDocument.create(), page = doc.addPage([300, 400]);
  const xobjects: Record<string, any> = {};
  const refs = sizes.map(([width, height], index) => {
    // Tiny compressed stream with synthetic declared dimensions: only metadata
    // is inspected. No rasterization or giant fixture allocation is needed.
    const stream = doc.context.flateStream(new Uint8Array([0, 0, 0]), { Type: "XObject", Subtype: "Image", Width: width, Height: height, BitsPerComponent: 8, ColorSpace: "DeviceRGB" });
    const ref = doc.context.register(stream); xobjects[`I${index}`] = ref; return ref;
  });
  if (options.mask && refs.length > 1) {
    const first = doc.context.lookup(refs[0]) as any;
    first.dict.set(PDFName.of("SMask"), refs[1]); delete xobjects.I1;
  }
  if (options.shared) for (let index = 0; index < 20; index++) xobjects[`Shared${index}`] = refs[0];
  let resources = doc.context.obj({ XObject: xobjects });
  for (let depth = 0; depth < (options.depth ?? 0); depth++) {
    const form = doc.context.flateStream(new Uint8Array(), { Type: "XObject", Subtype: "Form", BBox: [0, 0, 300, 400], Resources: resources });
    resources = doc.context.obj({ XObject: { F: doc.context.register(form) } });
  }
  page.node.set(PDFName.of("Resources"), resources);
  for (let index = 0; index < (options.objects ?? 0); index++) doc.context.register(doc.context.obj({ Index: index }));
  return doc.save();
}
const source = (bytes: Uint8Array) => ({ name: "source.pdf", bytes });

describe("Subro early compressed-image and aggregate limits", () => {
  it("rejects the persistent tiny oversized PNG before embedPng", async () => {
    const bytes = fixture("oversized-compressed.png"); expect(bytes.length).toBeLessThan(1000);
    const embed = vi.spyOn(PDFDocument.prototype, "embedPng");
    try { await expect(readSubroPhoto(file(bytes, "bomb.png", "image/png"))).rejects.toThrow("40 megapixels"); expect(embed).not.toHaveBeenCalled(); }
    finally { embed.mockRestore(); }
  });
  it.each(["finalBill", "imageReport", "photos"] as const)("rejects a persistent oversized resource in %s without decoding or changing bytes", async kind => {
    const bytes = fixture("oversized-image-resource.pdf"), before = Uint8Array.from(bytes), cover = await resourcePdf([]);
    expect(bytes.length).toBeLessThan(1500);
    await expect(readSubroAttachment(file(bytes))).rejects.toThrow("40 megapixels");
    await expect(assembleSubroDemandPacket(cover, { ...empty(), [kind]: source(bytes) })).rejects.toThrow("40 megapixels");
    expect(bytes).toEqual(before);
  });
  it.each([[0, 96], [96, 0], [-1, 96], [1.5, 96], [Number.MAX_SAFE_INTEGER, 2]])("rejects invalid PDF image dimensions %s by %s", async (width, height) => {
    await expect(readSubroAttachment(file(await resourcePdf([[width, height]])))).rejects.toThrow(/invalid image dimensions/i);
  });
  it("resolves indirect image dimensions rather than skipping them", async () => {
    const doc = await PDFDocument.load(await resourcePdf([[96, 96]]));
    for (const [, object] of doc.context.enumerateIndirectObjects()) if ((object as any).dict?.get(PDFName.of("Subtype"))?.toString() === "/Image") (object as any).dict.set(PDFName.of("Width"), doc.context.register(doc.context.obj(500000)));
    await expect(readSubroAttachment(file(await doc.save()))).rejects.toThrow("40 megapixels");
  });
  it("accepts exactly 40MP across selected PDF sources and rejects one-pixel overflow before copying pages", async () => {
    const cover = await resourcePdf([]), twenty = await resourcePdf([[5000, 4000]]), plus = await resourcePdf([[1, 1]]);
    const admitted = await readSubroAttachment(file(twenty)); expect(admitted.rasterPixels).toBe(20_000_000);
    expect((await PDFDocument.load(await assembleSubroDemandPacket(cover, { finalBill: source(twenty), imageReport: source(twenty), photos: null }))).getPageCount()).toBe(3);
    const copy = vi.spyOn(PDFDocument.prototype, "copyPages");
    try {
      await expect(assembleSubroDemandPacket(cover, { finalBill: source(twenty), imageReport: source(twenty), photos: source(plus) })).rejects.toThrow("40 megapixels");
      expect(copy).not.toHaveBeenCalled();
    } finally { copy.mockRestore(); }
  });
  it("counts masks and small icons toward the aggregate budget", async () => {
    await expect(readSubroAttachment(file(await resourcePdf([[5000, 5000], [5000, 5000]], { mask: true })))).rejects.toThrow("40 megapixels");
    await expect(readSubroAttachment(file(await resourcePdf([[8000, 5000], [1, 1]])))).rejects.toThrow("40 megapixels");
  });
  it("counts shared streams once and follows deep forms without silently truncating evidence", async () => {
    const bytes = await resourcePdf([[5000, 4000]], { depth: 30, shared: true });
    expect((await readSubroAttachment(file(bytes))).rasterPixels).toBe(20_000_000);
    expect((await inspectSubroPhotoEvidence(source(bytes))).imageCount).toBe(1);
    await expect(readSubroAttachment(file(await resourcePdf([[8001, 5000]], { depth: 30 })))).rejects.toThrow("40 megapixels");
  });
  it("rejects an over-complex unique graph explicitly rather than skipping resources", async () => {
    const bytes = await resourcePdf([], { objects: 11000 });
    await expect(readSubroAttachment(file(bytes))).rejects.toThrow(/too complex.*image resources/i);
  });
  it("runs aggregate photo reservation before PNG embedding and rejects zero dimensions", async () => {
    const bytes = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEklEQVR4nGO8l23CAANMDEgAACSwAYETNb1oAAAAAElFTkSuQmCC", "base64"));
    const embed = vi.spyOn(PDFDocument.prototype, "embedPng");
    try {
      const reserveRaster = vi.fn(() => { throw new Error("aggregate full"); });
      await expect(readSubroPhoto(file(bytes, "photo.png", "image/png"), { reserveRaster })).rejects.toThrow("aggregate full");
      expect(reserveRaster).toHaveBeenCalledWith(8); expect(embed).not.toHaveBeenCalled();
      new DataView(bytes.buffer).setUint32(16, 0);
      await expect(readSubroPhoto(file(bytes, "photo.png", "image/png"))).rejects.toThrow("Invalid image dimensions"); expect(embed).not.toHaveBeenCalled();
    } finally { embed.mockRestore(); }
  });
  it("includes standalone JPEG header dimensions in the budget before assembly embedding, ignoring forged metadata", async () => {
    // Minimal synthetic SOF JPEG: native embedding only reads these headers.
    const bytes = new Uint8Array([255, 216, 255, 192, 0, 17, 8, 19, 136, 15, 160, 3, 1, 17, 0, 2, 17, 0, 3, 17, 0, 255, 217]);
    const photo = await readSubroPhoto(file(bytes, "photo.jpg", "image/jpeg")); expect(photo.rasterPixels).toBe(20_000_000);
    const forged = { ...photo, width: 1, height: 1, rasterPixels: 1 } as SubroPhoto;
    const embed = vi.spyOn(PDFDocument.prototype, "embedJpg");
    try {
      await expect(assembleSubroDemandPacket(await resourcePdf([]), { ...empty(), finalBill: source(await resourcePdf([[5000, 4001]])) }, [forged])).rejects.toThrow("40 megapixels");
      expect(embed).not.toHaveBeenCalled();
    } finally { embed.mockRestore(); }
  });
  it("does not trust a tiny PDF declaration for a native JPEG with oversized encoded dimensions", async () => {
    const doc = await PDFDocument.create(), page = doc.addPage([300, 400]);
    const jpeg = new Uint8Array([255, 216, 255, 192, 0, 17, 8, 19, 136, 39, 16, 3, 1, 17, 0, 2, 17, 0, 3, 17, 0, 255, 217]);
    const image = doc.context.stream(jpeg, { Type: "XObject", Subtype: "Image", Width: 96, Height: 96, Filter: "DCTDecode", ColorSpace: "DeviceRGB", BitsPerComponent: 8 });
    page.node.set(PDFName.of("Resources"), doc.context.obj({ XObject: { Image: doc.context.register(image) } }));
    const bytes = await doc.save();
    await expect(readSubroAttachment(file(bytes))).rejects.toThrow("40 megapixels");
    await expect(inspectSubroPhotoEvidence(source(bytes))).rejects.toThrow("40 megapixels");
  });
  it("preserves the inclusive 100 individual and 100 extracted photo limits", async () => {
    const jpeg = new Uint8Array([255, 216, 255, 192, 0, 17, 8, 0, 96, 0, 96, 3, 1, 17, 0, 2, 17, 0, 3, 17, 0, 255, 217]);
    const photo = await readSubroPhoto(file(jpeg, "photo.jpg", "image/jpeg"));
    const cover = await resourcePdf([]);
    expect((await PDFDocument.load(await assembleSubroDemandPacket(cover, empty(), Array.from({ length: 100 }, () => photo)))).getPageCount()).toBe(101);
    await expect(assembleSubroDemandPacket(cover, empty(), Array.from({ length: 101 }, () => photo))).rejects.toThrow("100 individual photos");
    async function embedded(count: number) {
      const doc = await PDFDocument.create(), page = doc.addPage([300, 400]), xobjects: Record<string, any> = {};
      for (let index = 0; index < count; index++) xobjects[`I${index}`] = doc.context.register(doc.context.stream(jpeg, { Type: "XObject", Subtype: "Image", Width: 96, Height: 96, BitsPerComponent: 8, Filter: "DCTDecode", ColorSpace: "DeviceRGB" }));
      page.node.set(PDFName.of("Resources"), doc.context.obj({ XObject: xobjects })); return doc.save();
    }
    const evidence = await inspectSubroPhotoEvidence(source(await embedded(100)));
    expect(evidence.extracted).toHaveLength(100); expect(evidence.extracted.every(photo => Buffer.from(photo.bytes).equals(Buffer.from(jpeg)))).toBe(true);
    await expect(inspectSubroPhotoEvidence(source(await embedded(101)))).rejects.toThrow("100 extractable images");
  });
  it("checks byte reservations before arrayBuffer and again before PDF inspection", async () => {
    const bytes = await resourcePdf([]), arrayBuffer = vi.fn(async () => Uint8Array.from(bytes).buffer);
    const checkBytes = vi.fn<(size: number) => void>(() => { throw new Error("50 MiB combined input limit"); });
    await expect(readSubroAttachment({ ...file(bytes), arrayBuffer }, { checkBytes })).rejects.toThrow("50 MiB"); expect(arrayBuffer).not.toHaveBeenCalled();
    checkBytes.mockReset().mockImplementationOnce(() => {}).mockImplementationOnce(() => { throw new Error("actual size overflow"); });
    await expect(readSubroAttachment({ ...file(bytes), arrayBuffer }, { checkBytes })).rejects.toThrow("actual size overflow"); expect(arrayBuffer).toHaveBeenCalledTimes(1);
  });
});
