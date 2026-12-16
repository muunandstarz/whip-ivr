import JSZip from "jszip";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFObject, PDFRawStream, PDFRef, PDFStream } from "pdf-lib";
import { loadPassivePdf, MAX_FILE_BYTES, MAX_PACKET_BYTES, MAX_PACKET_PAGES } from "./tlNoticePdf";

export type SubroAttachment = { name: string; bytes: Uint8Array; rasterPixels?: number };
export type SubroAttachments = { finalBill: SubroAttachment | null; imageReport: SubroAttachment | null; photos: SubroAttachment | null };
export type SubroPhoto = SubroAttachment & { mime: "image/jpeg" | "image/png"; width: number; height: number };
export type ExtractedPhoto = SubroAttachment;
export type SubroPhotoEvidence = { imageCount: number; extracted: ExtractedPhoto[] };
export const SUBRO_MAX_PHOTOS = 100;
export const SUBRO_MAX_RASTER_PIXELS = 40_000_000;
export const SUBRO_MAX_SOURCE_BYTES = MAX_PACKET_BYTES;
const MAX_RESOURCE_OBJECTS = 20_000;
export const subroZipRequired = (estimateAmount: string): boolean => Number(estimateAmount) > 5000;

/** Upload callbacks reserve actual bytes and raster pixels before parsing/decoding.
 * The owner also checks that this is still the current selection. */
export type SubroReadBudget = { checkBytes?: (size: number) => void; reserveRaster?: (pixels: number) => void };
export function checkSubroFileSize(size: number): void {
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_FILE_BYTES) throw new Error("Each source must be nonempty and 20 MiB or less.");
}
function checkRaster(pixels: number): void {
  if (pixels > SUBRO_MAX_RASTER_PIXELS) throw new Error("Selected sources exceed the 40 megapixels aggregate raster limit. Reduce image dimensions or select fewer sources; no images were omitted.");
}
function imagePixels(width: number, height: number): number {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || !Number.isSafeInteger(width * height)) throw new Error("Invalid image dimensions. Supply a valid image with positive, finite dimensions.");
  const pixels = width * height;
  checkRaster(pixels);
  return pixels;
}
async function inspect(bytes: Uint8Array, label: string): Promise<PDFDocument> {
  try { return await loadPassivePdf(bytes, label); }
  catch (failure) {
    throw new Error(failure instanceof Error ? failure.message.replace(/total loss notice/g, "Subro demand") : "Could not inspect this PDF.");
  }
}

/** Walk a bounded unique object graph, including forms, masks, patterns,
 * annotation appearances and orphan resources. Never decode raster streams or
 * silently truncate a deep graph. Shared resources count once per source PDF. */
function inspectRasterResources(doc: PDFDocument): { rasterPixels: number; images: PDFRawStream[] } {
  const visited = new Set<PDFObject>();
  const pending: PDFObject[] = [];
  const tooComplex = () => new Error("This PDF is too complex to safely inspect its image resources. Supply a simpler static PDF; no images were omitted.");
  const add = (value: PDFObject | undefined) => {
    if (!value || visited.has(value)) return;
    if (visited.size >= MAX_RESOURCE_OBJECTS) throw tooComplex();
    visited.add(value); pending.push(value);
  };
  // Avoid an unbounded initial queue or recursive descent.
  for (const [, object] of doc.context.enumerateIndirectObjects()) add(object);
  add(doc.catalog);
  let rasterPixels = 0;
  const images: PDFRawStream[] = [];
  while (pending.length) {
    const object = pending.pop()!;
    if (object instanceof PDFRef) {
      const resolved = doc.context.lookup(object);
      if (!resolved) throw new Error("This PDF has an unreadable image resource (missing object).");
      add(resolved);
    } else if (object instanceof PDFStream) {
      const subtype = doc.context.lookup(object.dict.get(PDFName.of("Subtype")));
      if (subtype?.toString() === "/Image") {
        const width = doc.context.lookup(object.dict.get(PDFName.of("Width")));
        const height = doc.context.lookup(object.dict.get(PDFName.of("Height")));
        if (!(width instanceof PDFNumber) || !(height instanceof PDFNumber)) throw new Error("This PDF has invalid image dimensions. Supply a simpler valid PDF.");
        let pixels = imagePixels(width.asNumber(), height.asNumber());
        const filter = doc.context.lookup(object.dict.get(PDFName.of("Filter")));
        const nativeJpeg = filter?.toString() === "/DCTDecode" || (filter instanceof PDFArray && filter.size() === 1 && doc.context.lookup(filter.get(0))?.toString() === "/DCTDecode");
        // Native JPEG decoding uses its encoded dimensions, which must not hide
        // behind a smaller resource declaration. Other PDF filters stay encoded.
        if (nativeJpeg && object instanceof PDFRawStream) pixels = Math.max(pixels, photoDimensions(object.contents, "image/jpeg").pixels);
        rasterPixels += pixels;
        checkRaster(rasterPixels);
        if (object instanceof PDFRawStream) images.push(object);
      }
      add(object.dict);
    } else if (object instanceof PDFDict) {
      for (const value of object.values()) add(value);
    } else if (object instanceof PDFArray) {
      for (let index = 0; index < object.size(); index++) add(object.get(index));
    }
  }
  return { rasterPixels, images };
}

/** Original bytes stay in memory; one existing conservative PDF policy. */
export async function readSubroAttachment(file: File, budget: SubroReadBudget = {}): Promise<SubroAttachment> {
  if (!/\.pdf$/i.test(file.name) || (file.type && file.type !== "application/pdf")) throw new Error("Choose a PDF enclosure.");
  checkSubroFileSize(file.size); budget.checkBytes?.(file.size);
  const buffer = await file.arrayBuffer();
  checkSubroFileSize(buffer.byteLength); budget.checkBytes?.(buffer.byteLength);
  const bytes = Uint8Array.from(new Uint8Array(buffer));
  const doc = await inspect(bytes, "Enclosure");
  const { rasterPixels } = inspectRasterResources(doc);
  budget.reserveRaster?.(rasterPixels);
  return { name: file.name, bytes, rasterPixels };
}

/** Read JPEG/PNG dimensions from headers only, before embedPng can inflate a
 * compressed image. JPEG embedding is native and does not rasterize. */
function photoDimensions(bytes: Uint8Array, mime: SubroPhoto["mime"]): { width: number; height: number; pixels: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0, height = 0;
  if (mime === "image/png") {
    const png = [137, 80, 78, 71, 13, 10, 26, 10];
    if (bytes.length < 33 || !png.every((value, index) => bytes[index] === value) || view.getUint32(8) !== 13 || String.fromCharCode(...Array.from(bytes.subarray(12, 16))) !== "IHDR") throw new Error("The PNG photo is corrupt or unreadable.");
    width = view.getUint32(16); height = view.getUint32(20);
  } else {
    if (bytes.length < 4 || bytes[0] !== 255 || bytes[1] !== 216 || bytes[bytes.length - 2] !== 255 || bytes[bytes.length - 1] !== 217) throw new Error("The JPEG photo is corrupt or incomplete.");
    let offset = 2;
    while (offset + 4 <= bytes.length) {
      if (bytes[offset] !== 255) break;
      const marker = bytes[offset + 1], length = view.getUint16(offset + 2);
      if (length < 2 || offset + 2 + length > bytes.length) break;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        if (length < 8) break;
        height = view.getUint16(offset + 5); width = view.getUint16(offset + 7); break;
      }
      offset += 2 + length;
    }
    if (!width && !height) throw new Error("The JPEG photo has invalid image dimensions or unreadable headers.");
  }
  return { width, height, pixels: imagePixels(width, height) };
}

export async function readSubroPhoto(file: File, budget: SubroReadBudget = {}): Promise<SubroPhoto> {
  const mime = /\.jpe?g$/i.test(file.name) ? "image/jpeg" : /\.png$/i.test(file.name) ? "image/png" : null;
  if (!mime || (file.type && file.type !== mime)) throw new Error("Individual photos must be JPEG or PNG files.");
  checkSubroFileSize(file.size); budget.checkBytes?.(file.size);
  const buffer = await file.arrayBuffer();
  checkSubroFileSize(buffer.byteLength); budget.checkBytes?.(buffer.byteLength);
  const bytes = Uint8Array.from(new Uint8Array(buffer));
  const dimensions = photoDimensions(bytes, mime);
  budget.reserveRaster?.(dimensions.pixels);
  try {
    const doc = await PDFDocument.create();
    const image = mime === "image/jpeg" ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
    if (image.width !== dimensions.width || image.height !== dimensions.height) throw new Error("Invalid photo dimensions");
    return { name: file.name, bytes, mime, width: image.width, height: image.height, rasterPixels: dimensions.pixels };
  } catch { throw new Error("The photo is corrupt, unsupported or exceeds 40 megapixels. Supply a valid JPEG or PNG."); }
}

/** Extract ONLY exact, self-contained embedded JPEG streams from a photo-bearing
 * image report or photos PDF selected by the caller.
 * PNG/JPX/filtered raster streams are not original image files, and page renders
 * are never mislabeled as photos. Do not extract the letter/bill/report logos. */
export async function inspectSubroPhotoEvidence(photos: SubroAttachment): Promise<SubroPhotoEvidence> {
  const doc = await inspect(photos.bytes, "Photos");
  const { images } = inspectRasterResources(doc);
  const found: ExtractedPhoto[] = [];
  let imageCount = 0;
  // Evidence still comes only from reachable page/form XObjects. The safety scan
  // above includes all resources, but orphan resources are not claim evidence.
  const visited = new Set<PDFDict>();
  const reachable = new Set<PDFRawStream>();
  const pending: PDFDict[] = [];
  const add = (resources: PDFDict | undefined) => {
    if (!resources || visited.has(resources)) return;
    if (visited.size >= MAX_RESOURCE_OBJECTS) throw new Error("The photos PDF is too complex to safely inspect. Supply a simpler PDF; no images were omitted.");
    visited.add(resources); pending.push(resources);
  };
  for (const page of doc.getPages()) add(page.node.Resources());
  while (pending.length) {
    const resources = pending.pop()!;
    const xobjects = resources.lookupMaybe(PDFName.of("XObject"), PDFDict);
    for (const ref of xobjects?.values() ?? []) {
      const object = doc.context.lookup(ref);
      if (!(object instanceof PDFRawStream)) continue;
      const subtype = object.dict.get(PDFName.of("Subtype"))?.toString();
      if (subtype === "/Form") add(object.dict.lookupMaybe(PDFName.of("Resources"), PDFDict));
      if (subtype === "/Image") reachable.add(object);
    }
  }
  for (const object of images) {
    if (!reachable.has(object)) continue;
    const width = (doc.context.lookup(object.dict.get(PDFName.of("Width"))) as PDFNumber).asNumber();
    const height = (doc.context.lookup(object.dict.get(PDFName.of("Height"))) as PDFNumber).asNumber();
    // Tiny icons/logos consume the raster budget but are not photo evidence.
    if (width < 64 || height < 64) continue;
    imageCount += 1;
    const filter = object.dict.get(PDFName.of("Filter"));
    const jpeg = filter?.toString() === "/DCTDecode" || (filter instanceof PDFArray && filter.size() === 1 && filter.get(0)?.toString() === "/DCTDecode");
    const color = object.dict.get(PDFName.of("ColorSpace"))?.toString();
    if (!jpeg || !["/DeviceRGB", "/DeviceGray"].includes(color ?? "") || ["SMask", "Mask", "Decode", "ImageMask"].some(key => object.dict.has(PDFName.of(key)))) continue;
    const bytes = Uint8Array.from(object.contents);
    if (!bytes.length || bytes.length > MAX_FILE_BYTES || bytes[0] !== 255 || bytes[1] !== 216 || bytes[bytes.length - 2] !== 255 || bytes[bytes.length - 1] !== 217) continue;
    if (found.length === SUBRO_MAX_PHOTOS) throw new Error("The photos PDF contains more than 100 extractable images. Supply a smaller source.");
    found.push({ name: `embedded-photo-${String(found.length + 1).padStart(3, "0")}.jpg`, bytes });
  }
  return { imageCount, extracted: found };
}

/** Demand + existing LOU support, final bill, image report, photos PDF, then
 * individually uploaded photos. Optional PDF enclosures never become required. */
export async function assembleSubroDemandPacket(letter: Uint8Array, sources: SubroAttachments, photos: readonly SubroPhoto[] = []): Promise<Uint8Array> {
  const attachments = [sources.finalBill, sources.imageReport, sources.photos].filter((source): source is SubroAttachment => source !== null);
  const inputs = [letter, ...attachments.map(source => source.bytes), ...photos.map(photo => photo.bytes)];
  if (photos.length > SUBRO_MAX_PHOTOS) throw new Error("Use at most 100 individual photos.");
  let totalBytes = 0;
  for (const bytes of inputs) {
    checkSubroFileSize(bytes.byteLength); totalBytes += bytes.byteLength;
    if (totalBytes > MAX_PACKET_BYTES) throw new Error("The Subro demand packet exceeds the 50 MiB total limit. No pages were attached.");
  }
  // Recheck actual source headers/resources; never trust caller-supplied metadata
  // or wait until embedding to discover aggregate compressed-image overflow.
  let rasterPixels = 0;
  for (const photo of photos) { rasterPixels += photoDimensions(photo.bytes, photo.mime).pixels; checkRaster(rasterPixels); }
  const cover = await PDFDocument.load(Uint8Array.from(letter), { updateMetadata: false, throwOnInvalidObject: true });
  let totalPages = cover.getPageCount() + photos.length;
  if (!cover.getPageCount() || totalPages > MAX_PACKET_PAGES) throw new Error("The Subro demand packet must contain 1–250 pages.");
  if (!attachments.length && !photos.length) return Uint8Array.from(letter);
  cover.catalog.delete(PDFName.of("OpenAction"));
  const documents = [cover];
  for (const attachment of attachments) {
    const source = await inspect(attachment.bytes, attachment.name);
    rasterPixels += inspectRasterResources(source).rasterPixels; checkRaster(rasterPixels);
    totalPages += source.getPageCount();
    if (totalPages > MAX_PACKET_PAGES) throw new Error("The Subro demand packet exceeds the 250-page limit. No pages were attached.");
    documents.push(source);
  }
  const packet = await PDFDocument.create(); packet.setTitle("Subrogation demand"); packet.setAuthor("Whip Claims Management");
  for (const source of documents) {
    const pages = await packet.copyPages(source, source.getPageIndices()); pages.forEach(page => packet.addPage(page));
  }
  for (const photo of photos) {
    const image = photo.mime === "image/jpeg" ? await packet.embedJpg(Uint8Array.from(photo.bytes)) : await packet.embedPng(Uint8Array.from(photo.bytes));
    const scale = Math.min(1, 612 / image.width, 792 / image.height);
    const page = packet.addPage([image.width * scale, image.height * scale]);
    page.drawImage(image, { x: 0, y: 0, width: image.width * scale, height: image.height * scale });
  }
  const output = await packet.save({ addDefaultPage: false, updateFieldAppearances: false });
  if (output.byteLength > MAX_PACKET_BYTES) throw new Error("The Subro demand packet exceeds the 50 MiB output limit. No packet was generated.");
  return output;
}

const safeName = (name: string): string => name.replace(/[^a-zA-Z0-9._ -]/g, "_").replace(/^\.+/, "_").slice(0, 160) || "source";
/** ZIP contains the exact reviewed PDF, generated letter/LOU and original files.
 * Return bytes, not an automatic download or a claim that a file was saved. */
export async function createSubroDemandZip(packet: Uint8Array, letter: Uint8Array, sources: SubroAttachments, photos: readonly SubroPhoto[], extracted: readonly ExtractedPhoto[], filename: string): Promise<Uint8Array> {
  if (!photos.length && !extracted.length) throw new Error("Add individual JPEG/PNG photos for the full ZIP. The selected image report or photos PDF has no safely extractable JPEG originals; PDF page exports are not individual original photos.");
  if (photos.length > SUBRO_MAX_PHOTOS || extracted.length > SUBRO_MAX_PHOTOS) throw new Error("Use at most 100 individual and 100 extracted photos.");
  const originals = [sources.finalBill, sources.imageReport, sources.photos].filter((source): source is SubroAttachment => source !== null);
  const totalBytes = [packet, letter, ...originals.map(source => source.bytes), ...photos.map(photo => photo.bytes), ...extracted.map(photo => photo.bytes)].reduce((total, bytes) => total + bytes.byteLength, 0);
  if (totalBytes > MAX_PACKET_BYTES) throw new Error("The full ZIP exceeds the 50 MiB output limit. Reduce the source files; no ZIP is available.");
  const zip = new JSZip();
  zip.file(safeName(filename), packet); zip.file("sources/00-demand-and-lou.pdf", letter);
  (["finalBill", "imageReport", "photos"] as const).forEach((kind, index) => {
    const source = sources[kind]; if (source) zip.file(`sources/0${index + 1}-${kind}-${safeName(source.name)}`, source.bytes);
  });
  photos.forEach((photo, index) => zip.file(`photos/original-${String(index + 1).padStart(3, "0")}-${safeName(photo.name)}`, photo.bytes));
  extracted.forEach((photo, index) => zip.file(`photos/extracted-${String(index + 1).padStart(3, "0")}-${safeName(photo.name)}`, photo.bytes));
  zip.file("README.txt", "The root PDF is the exact reviewed combined demand packet. sources/ retains the generated demand/LOU and every selected original PDF. photos/original-* are separately uploaded original JPEG/PNG files. photos/extracted-* are unchanged embedded JPEG streams extracted from the selected image report and/or photos PDF, not page renders; review them for actual claim photos versus source artwork. Unsupported embedded formats are not reconstructed. No PDF page image is labeled an original photo.\n");
  const output = await zip.generateAsync({ type: "uint8array", compression: "STORE" });
  if (output.byteLength > MAX_PACKET_BYTES) throw new Error("The full ZIP exceeds the 50 MiB output limit. Reduce the source files; no ZIP is available.");
  return output;
}

export function subroPdfDataUrl(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 0x8000) chunks.push(String.fromCharCode(...Array.from(bytes.subarray(offset, offset + 0x8000))));
  return `data:application/pdf;base64,${btoa(chunks.join(""))}`;
}
