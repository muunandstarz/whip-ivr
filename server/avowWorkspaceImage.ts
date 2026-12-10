import { TRPCError } from "@trpc/server";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { validateAvowSignablePdf } from "./avowprintSeal";

export const MAX_WORKSPACE_IMAGE_BYTES = 50 * 1024 * 1024;
export const MAX_WORKSPACE_IMAGE_PIXELS = 16_000_000;
export const MAX_WORKSPACE_IMAGE_DIMENSION = 16_000;
const MAX_PDF_BYTES = 150 * 1024 * 1024;
const PNG_MAGIC = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
export type WorkspaceImageMime = "image/png" | "image/jpeg";
const bad = (message: string): never => { throw new TRPCError({ code: "BAD_REQUEST", message }); };
const unsupported = "Choose a static PNG or JPEG image (up to 50 MB and 16 megapixels). Animated, truncated, CMYK and other image formats are not supported. Nothing was converted.";

// Validate the complete PNG framing as well as decoding: some decoders accept
// missing IEND or ignore APNG animation chunks when reading only the first page.
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let bit = 0; bit < 8; bit++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes: Buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function staticPng(bytes: Buffer) {
  let offset = 8, chunks = 0, data = false;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const end = offset + 12 + length;
    if (end > bytes.length) throw new Error("PNG chunk bounds");
    const name = bytes.toString("ascii", offset + 4, offset + 8);
    if (!/^[a-zA-Z]{4}$/.test(name) || ["acTL", "fcTL", "fdAT"].includes(name)) throw new Error("PNG animation or invalid chunk");
    if (chunks++ === 0 && (name !== "IHDR" || length !== 13)) throw new Error("PNG header");
    if (crc32(bytes.subarray(offset + 4, end - 4)) !== bytes.readUInt32BE(end - 4)) throw new Error("PNG checksum");
    if (name === "IDAT") data = true;
    if (name === "IEND") {
      if (length !== 0 || !data || end !== bytes.length) throw new Error("PNG end");
      return;
    }
    offset = end;
  }
  throw new Error("Truncated PNG");
}
function staticJpeg(bytes: Buffer) {
  if (bytes.length < 4 || bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) throw new Error("Truncated JPEG");
  let offset = 2, scanned = false;
  while (offset < bytes.length) {
    if (bytes[offset++] !== 0xff) throw new Error("JPEG marker");
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xd9) {
      if (!scanned || offset !== bytes.length) throw new Error("JPEG end or multiple pictures");
      return;
    }
    if (marker === 0xd8 || marker === 0x00) throw new Error("JPEG unexpected marker");
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length - 2) throw new Error("JPEG segment bounds");
    if (marker === 0xe2 && bytes.toString("ascii", offset + 2, offset + 6) === "MPF\u0000") throw new Error("Multi-picture JPEG");
    offset += length;
    if (marker === 0xda) {
      scanned = true;
      // Follow every scan to the real end marker. Skip entropy byte stuffing
      // and restart markers; do not silently accept a second appended image.
      while (offset < bytes.length) {
        if (bytes[offset] !== 0xff) { offset++; continue; }
        const start = offset++;
        while (bytes[offset] === 0xff) offset++;
        if (bytes[offset] === 0x00 || (bytes[offset] >= 0xd0 && bytes[offset] <= 0xd7)) { offset++; continue; }
        offset = start;
        break;
      }
    }
  }
  throw new Error("JPEG end missing");
}
function imageMime(bytes: Buffer): WorkspaceImageMime {
  if (!bytes.length || bytes.length > MAX_WORKSPACE_IMAGE_BYTES) return bad("Each file must be between 1 byte and 50 MB.");
  if (bytes.subarray(0, 8).equals(PNG_MAGIC)) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return bad("Company document uploads accept PDF, PNG or JPEG files only. File contents, not names, determine the format.");
}
async function decode(bytes: Buffer) {
  const mimeType = imageMime(bytes);
  try {
    if (mimeType === "image/png") staticPng(bytes); else staticJpeg(bytes);
    const image = sharp(bytes, { limitInputPixels: MAX_WORKSPACE_IMAGE_PIXELS, failOn: "warning", animated: false });
    const info = await image.metadata();
    const { width, height } = info;
    if (info.format !== (mimeType === "image/png" ? "png" : "jpeg") ||
        !width || !height || width > MAX_WORKSPACE_IMAGE_DIMENSION || height > MAX_WORKSPACE_IMAGE_DIMENSION ||
        width * height > MAX_WORKSPACE_IMAGE_PIXELS || (info.pages ?? 1) !== 1 || info.space === "cmyk") throw new Error("Image bounds or colour space");
    // Full decode at original resolution. Orientation is baked into pixels; no
    // resampling, cropping, enlargement, remote input or original-byte rewrite.
    const decoded = await image.rotate().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
    if (!decoded.info.width || !decoded.info.height || decoded.info.width * decoded.info.height > MAX_WORKSPACE_IMAGE_PIXELS) throw new Error("Decoded image bounds");
    return { mimeType, ...decoded };
  } catch { return bad(unsupported); }
}

/** Only call after native permission scope confirms a company standalone file. */
export async function inspectWorkspaceImage(bytes: Buffer): Promise<{ mimeType: WorkspaceImageMime; pages: 1 }> {
  const { mimeType } = await decode(bytes);
  return { mimeType, pages: 1 };
}

/** Generation only; encrypted original PNG/JPEG assets and their hashes remain unchanged. */
export async function workspaceImagePdf(bytes: Buffer, expectedMime: string): Promise<{ bytes: Buffer; pages: 1 }> {
  const decoded = await decode(bytes);
  if (decoded.mimeType !== expectedMime) return bad("The retained image format does not match its verified original. No frozen version was replaced.");
  try {
    const png = await sharp(decoded.data, { raw: { width: decoded.info.width, height: decoded.info.height, channels: decoded.info.channels } }).png().toBuffer();
    const pdf = await PDFDocument.create();
    pdf.setCreationDate(new Date(0)); pdf.setModificationDate(new Date(0));
    const image = await pdf.embedPng(png);
    const landscape = image.width > image.height;
    const [width, height] = landscape ? [792, 612] : [612, 792];
    const margin = 24;
    const scale = Math.min(1, (width - 2 * margin) / image.width, (height - 2 * margin) / image.height);
    const page = pdf.addPage([width, height]);
    const drawWidth = image.width * scale, drawHeight = image.height * scale;
    page.drawImage(image, { x: (width - drawWidth) / 2, y: (height - drawHeight) / 2, width: drawWidth, height: drawHeight });
    const output = Buffer.from(await pdf.save());
    if (output.length > MAX_PDF_BYTES) throw new Error("PDF bytes");
    const admitted = await validateAvowSignablePdf(output);
    if (admitted.pages !== 1) throw new Error("PDF page count");
    return { bytes: output, pages: 1 };
  } catch { return bad("The image could not be converted to a supported one-page static PDF. No frozen version was replaced."); }
}
