import { jsPDF } from "jspdf";
import {
  EncryptedPDFError,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFObject,
  PDFRef,
  PDFStream,
} from "pdf-lib";
import {
  buildTlNoticeText,
  validateTlNoticeDraft,
  type TlNoticeDraft,
} from "@shared/tlNoticeLetters";

const HEADER = [
  "Whip Claims Management",
  "P.O. Box 10622 Rockville, MD 20849-0622",
  "(855) 906-5949 | claims@drivewhip.com",
] as const;
const FOOTER =
  "Whip Claims Management | PO BOX 10622 Rockville, MD 20850 | (855) 906-5949";
const MAX_LETTER_PAGES = 5;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_PACKET_BYTES = 50 * 1024 * 1024;
const MAX_PACKET_PAGES = 250;
// Reused by native Subro enclosures; keep one conservative admission policy.
export { MAX_FILE_BYTES, MAX_PACKET_BYTES, MAX_PACKET_PAGES };
const LEFT = 48;
const RIGHT = 564;
const BODY_TOP = 118;
const BODY_BOTTOM = 718;
const FONT_SIZE = 10;
const LEADING = 13;

// Built-in Helvetica is WinAnsi, not a Unicode font. Reject unsupported glyphs
// rather than silently emitting missing glyphs or changing a recipient's name.
const WIN_ANSI_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ".split(""));
function printable(text: string): void {
  for (const character of text) {
    const code = character.codePointAt(0)!;
    if (
      character === "\n" ||
      character === "\r" ||
      character === "\t" ||
      (code >= 32 && code <= 126) ||
      (code >= 160 && code <= 255 && code !== 173) ||
      WIN_ANSI_EXTRA.has(character)
    )
      continue;
    throw new Error(
      `The total loss notice contains an unsupported character (U+${code.toString(16).toUpperCase().padStart(4, "0")}). Use characters supported by the letter font; no PDF was generated.`
    );
  }
}

/**
 * Render only the recipient letter from the shared, source-faithful text builder.
 * This module never chooses legal language, researches law, or prints handler notes.
 * Dates, claim details, state blocks and the closing all come from that builder.
 */
export function createTlNoticePdf(
  draft: TlNoticeDraft,
  logoBase64: string
): Uint8Array {
  const errors = validateTlNoticeDraft(draft);
  if (errors.length) throw new Error(errors.join("\n"));
  const sourceText = buildTlNoticeText(draft).replace(/\r\n?/g, "\n");
  // A bounded preflight also protects splitTextToSize from unrealistic input.
  if (sourceText.length > 100_000) {
    throw new RangeError(
      "The total loss notice exceeds the five-page letter limit. Shorten the claim details; no PDF was generated."
    );
  }
  printable(sourceText);
  // The copyable letter includes the source contact header/footer. Lay them out
  // separately, once per page, without duplicating them in the recipient body.
  let body = sourceText.trim();
  // The supplied PDF's title/state heading is outside the actual letter.
  if (body.startsWith("Total Loss Notice\n")) {
    const boundary = body.indexOf("\n\n");
    if (boundary < 0)
      throw new Error("The total loss notice text is incomplete.");
    body = body.slice(boundary + 2).trimStart();
  }
  const headerText = HEADER.join("\n");
  if (body.startsWith(headerText))
    body = body.slice(headerText.length).trimStart();
  if (body.endsWith(FOOTER)) body = body.slice(0, -FOOTER.length).trimEnd();
  if (!body)
    throw new Error("The total loss notice contains no recipient letter.");

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "pt",
    format: "letter",
    compress: true,
    putOnlyUsedFonts: true,
  });
  doc.setProperties({
    title: "Total loss notice",
    subject: "Total loss notice",
    author: "Whip Claims Management",
    creator: "Whip Claims Management",
  });
  if (typeof logoBase64 !== "string" || !logoBase64.trim()) {
    throw new Error(
      "The official Whip logo is required to generate the total loss notice."
    );
  }
  let image: ReturnType<jsPDF["getImageProperties"]>;
  try {
    if (logoBase64.length > 8 * 1024 * 1024) throw new Error("Logo too large");
    image = doc.getImageProperties(logoBase64);
    if (
      !Number.isFinite(image.width) ||
      !Number.isFinite(image.height) ||
      image.width <= 0 ||
      image.height <= 0 ||
      !["PNG", "JPEG"].includes(image.fileType.toUpperCase())
    )
      throw new Error("Invalid logo");
  } catch {
    throw new Error(
      "The supplied Whip logo is unreadable. Supply the official PNG or JPEG logo; no substitute is generated."
    );
  }
  const font = (size = FONT_SIZE, bold = false) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(0, 0, 0);
  };
  const letterhead = () => {
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, 612, 792, "F");
    const scale = Math.min(95 / image.width, 43 / image.height);
    try {
      doc.addImage(
        logoBase64,
        image.fileType,
        LEFT,
        38,
        image.width * scale,
        image.height * scale,
        "whip-logo",
        "FAST"
      );
    } catch {
      throw new Error(
        "The supplied Whip logo could not be rendered. No PDF was generated."
      );
    }
    font(10, true);
    doc.text(HEADER[0], RIGHT - 1, 48, { align: "right" });
    font(8.5);
    doc.text(HEADER[1], RIGHT - 1, 62, { align: "right" });
    doc.text(HEADER[2], RIGHT - 1, 75, { align: "right" });
    doc.setDrawColor(175, 175, 175);
    doc.setLineWidth(0.4);
    doc.line(LEFT, 94, RIGHT, 94);
    doc.line(LEFT, 744, RIGHT, 744);
    font(7.5);
    doc.text(FOOTER, 306, 758, { align: "center" });
    font();
  };

  // Pre-wrap all content before drawing. Never shrink text or discard lines to
  // make a long claimant/address fit. Explicit line breaks remain meaningful.
  font();
  type Line = { text: string; bold: boolean; gap: boolean };
  const lines = body.split("\n").flatMap<Line>(raw => {
    if (!raw.trim()) return [{ text: "", bold: false, gap: true }];
    const text = raw.replace(/\t/g, "    ");
    const bold = text.trim() === "Re: Total loss notice";
    font(FONT_SIZE, bold);
    // jsPDF rounds its standard-font metrics; leave four points of breathing
    // room so native PDF readers' exact Helvetica widths stay inside margins.
    const wrapped = doc.splitTextToSize(text, RIGHT - LEFT - 4) as string[];
    for (const line of wrapped) {
      if (doc.getTextWidth(line) > RIGHT - LEFT + 0.1) {
        throw new Error(
          "A total loss notice field cannot be wrapped within the letter margins. Shorten that field; no PDF was generated."
        );
      }
    }
    return wrapped.map(line => ({ text: line, bold, gap: false }));
  });
  const pages: Line[][] = [[]];
  let y = BODY_TOP;
  for (const line of lines) {
    const height = line.gap ? 6 : LEADING;
    // Reserve the font's descenders as well as the baseline.
    if (!line.gap && y + 3 > BODY_BOTTOM) {
      if (pages.length === MAX_LETTER_PAGES) {
        throw new RangeError(
          "The total loss notice exceeds the five-page letter limit. Shorten the claim details; no PDF was generated."
        );
      }
      pages.push([]);
      y = BODY_TOP;
    }
    if (line.gap && (y === BODY_TOP || y + height > BODY_BOTTOM)) continue;
    pages[pages.length - 1].push(line);
    y += height;
  }
  pages.forEach((page, index) => {
    if (index) doc.addPage("letter", "portrait");
    letterhead();
    let baseline = BODY_TOP;
    for (const line of page) {
      if (!line.gap) {
        font(FONT_SIZE, line.bold);
        doc.text(line.text, LEFT, baseline);
      }
      baseline += line.gap ? 6 : LEADING;
    }
  });
  const output = new Uint8Array(doc.output("arraybuffer"));
  // jsPDF always emits this default catalog view destination. Remove only that
  // exact, known line, replacing it with equal-length whitespace so all byte
  // offsets/xref entries remain valid. No content stream or user text is edited.
  // This preserves the synchronous API without retaining an OpenAction.
  const marker = new TextEncoder().encode("/OpenAction [3 0 R /FitH null]\n");
  let removed = false;
  for (let offset = output.length - marker.length; offset >= 0; offset--) {
    if (marker.every((byte, index) => output[offset + index] === byte)) {
      output.fill(32, offset, offset + marker.length - 1);
      removed = true;
      break;
    }
  }
  if (!removed)
    throw new Error(
      "The total loss notice PDF could not be finalized without a view action."
    );
  return output;
}

const ACTION_TYPES = new Set([
  "GoTo",
  "GoToR",
  "GoToE",
  "Launch",
  "Thread",
  "URI",
  "Sound",
  "Movie",
  "Hide",
  "Named",
  "SubmitForm",
  "ResetForm",
  "ImportData",
  "JavaScript",
  "SetOCGState",
  "Rendition",
  "Trans",
  "GoTo3DView",
]);
const ACTIVE_KEYS = new Set([
  "A",
  "AA",
  "OpenAction",
  "JS",
  "JavaScript",
  "AF",
  "EF",
  "EmbeddedFiles",
  "AcroForm",
  "XFA",
  "RichMediaContent",
  "RichMediaSettings",
  "3DD",
  "3DA",
  "Movie",
  "Sound",
  "ByteRange",
  "DocMDP",
  "FieldMDP",
  "Collection",
]);
const ACTIVE_TYPES = new Set([
  "Action",
  "Filespec",
  "EmbeddedFile",
  "Sig",
  "DocTimeStamp",
]);
const APPEARANCE_KEYS = new Set([
  "OCProperties",
  "OC",
  "OutputIntents",
  "Requirements",
  "NeedsRendering",
  "OPI",
  "Ref",
]);
const ACTIVE_SUBTYPES = new Set([
  "Widget",
  "FileAttachment",
  "RichMedia",
  "Screen",
  "Movie",
  "Sound",
  "3D",
]);

function pdfEnvelope(bytes: Uint8Array): boolean {
  const decode = (part: Uint8Array) => new TextDecoder("latin1").decode(part);
  return (
    /%PDF-\d\.\d/.test(decode(bytes.subarray(0, 1024))) &&
    /%%EOF[\s\0]*$/.test(
      decode(bytes.subarray(Math.max(0, bytes.length - 1024)))
    )
  );
}

/**
 * Conservative inspection, not a general-purpose malicious-PDF scanner. Reject
 * actions, embedded files, forms and signatures instead of silently removing
 * them or invalidating a signature. Passive annotation appearances stay intact.
 * Inspect orphaned objects too, so unconventional references cannot bring active
 * objects into copyPages. Strings and visible page streams are never rewritten.
 */
function assertPassivePdf(source: PDFDocument, label: string): void {
  const seen = new Set<PDFObject>();
  const pending: PDFObject[] = source.context
    .enumerateIndirectObjects()
    .map(([, object]) => object);
  pending.push(source.catalog);
  const name = (dict: PDFDict, key: string) => {
    const value = source.context.lookup(dict.get(PDFName.of(key)));
    return value instanceof PDFName ? value.decodeText() : undefined;
  };
  while (pending.length) {
    const object = pending.pop()!;
    if (seen.has(object)) continue;
    seen.add(object);
    if (seen.size > 200_000)
      throw new RangeError(`${label} PDF is too complex to safely attach.`);
    if (object instanceof PDFRef) {
      const resolved = source.context.lookup(object);
      if (!resolved)
        throw new Error(`${label} PDF is corrupt (missing object).`);
      pending.push(resolved);
    } else if (object instanceof PDFStream) {
      // /F on a stream points to an external file rather than inline data.
      if (object.dict.has(PDFName.of("F"))) {
        throw new Error(
          `${label} PDF has external appearance dependencies. Supply a self-contained static PDF; no pages were attached.`
        );
      }
      pending.push(object.dict);
    } else if (object instanceof PDFDict) {
      const type = name(object, "Type");
      const subtype = name(object, "Subtype");
      const action = name(object, "S");
      // copyPages does not import a source catalog's layer visibility settings
      // or output intents. Reject these dependencies, even orphaned OCG/OCMD
      // objects, instead of showing a hidden layer or altering color treatment.
      if (
        type === "OCG" ||
        type === "OCMD" ||
        type === "OutputIntent" ||
        subtype === "PS" ||
        object.keys().some(key => APPEARANCE_KEYS.has(key.decodeText()))
      ) {
        throw new Error(
          `${label} PDF has unsupported catalog-dependent appearances (layers, color output intents or external rendering). Supply a self-contained static PDF without those dependencies; no pages were attached.`
        );
      }
      if (
        (type && ACTIVE_TYPES.has(type)) ||
        (subtype && ACTIVE_SUBTYPES.has(subtype)) ||
        name(object, "FT") === "Sig" ||
        (action && ACTION_TYPES.has(action)) ||
        object.keys().some(key => ACTIVE_KEYS.has(key.decodeText()))
      ) {
        throw new Error(
          `${label} PDF contains active content, embedded files, interactive forms or signatures. Supply a static, unsigned PDF; no pages were attached.`
        );
      }
      pending.push(...object.values());
    } else if (object instanceof PDFArray) {
      pending.push(...object.asArray());
    }
  }
}

export async function loadPassivePdf(
  bytes: Uint8Array,
  label: string
): Promise<PDFDocument> {
  if (!pdfEnvelope(bytes))
    throw new Error(`${label} PDF is corrupt or incomplete.`);
  try {
    const source = await PDFDocument.load(bytes, {
      updateMetadata: false,
      throwOnInvalidObject: true,
    });
    if (source.isEncrypted)
      throw new Error(`${label} PDF is encrypted or password-protected.`);
    const pages = source.getPages();
    if (!pages.length) throw new Error(`${label} PDF contains no pages.`);
    if (pages.length > MAX_PACKET_PAGES)
      throw new RangeError(
        "The total loss notice packet exceeds the 250-page limit. No pages were attached."
      );
    for (const page of pages) {
      for (const box of [
        page.getMediaBox(),
        page.getCropBox(),
        page.getBleedBox(),
        page.getTrimBox(),
        page.getArtBox(),
      ]) {
        if (
          ![box.x, box.y, box.width, box.height].every(Number.isFinite) ||
          box.width <= 0 ||
          box.height <= 0
        ) {
          throw new Error(`${label} PDF is corrupt (invalid page geometry).`);
        }
      }
      const rotation = page.getRotation().angle;
      if (!Number.isFinite(rotation) || rotation % 90 !== 0)
        throw new Error(`${label} PDF is corrupt (invalid page rotation).`);
    }
    assertPassivePdf(source, label);
    return source;
  } catch (error) {
    if (
      error instanceof EncryptedPDFError ||
      (error instanceof Error &&
        error.message.startsWith(
          "Input document to `PDFDocument.load` is encrypted."
        ))
    )
      throw new Error(
        `${label} PDF is encrypted or password-protected. Supply an unencrypted PDF.`
      );
    if (
      error instanceof RangeError ||
      (error instanceof Error && error.message.startsWith(label))
    )
      throw error;
    throw new Error(
      `${label} PDF is corrupt or unreadable. No pages were attached.`
    );
  }
}

/**
 * Append entire static PDFs in order into a fresh document, never mutate caller
 * buffers and never return a partial packet. Limits are inclusive: 20 MiB per
 * PDF, 50 MiB for all input PDFs and output, 250 combined pages, five letter
 * pages. No uploads, embedded attachments, actions, signing or storage occurs.
 */
export async function appendTlNoticeAttachments(
  letterBytes: Uint8Array,
  attachments: readonly Uint8Array[]
): Promise<Uint8Array> {
  if (!Array.isArray(attachments))
    throw new Error(
      "Total loss notice attachments must be an array of PDF bytes."
    );
  const inputs = [letterBytes, ...attachments];
  let totalBytes = 0;
  for (let index = 0; index < inputs.length; index++) {
    const bytes = inputs[index];
    const label = index ? `Attachment ${index}` : "Total loss notice letter";
    if (!(bytes instanceof Uint8Array) || !bytes.byteLength)
      throw new Error(`${label} PDF is empty or invalid.`);
    if (bytes.byteLength > MAX_FILE_BYTES)
      throw new RangeError(`${label} PDF exceeds the 20 MiB per-file limit.`);
    totalBytes += bytes.byteLength;
    if (totalBytes > MAX_PACKET_BYTES)
      throw new RangeError(
        "The total loss notice packet exceeds the 50 MiB total limit. No pages were attached."
      );
  }
  // At least one page per source: this is also an early bound on parser count.
  if (inputs.length > MAX_PACKET_PAGES)
    throw new RangeError(
      "The total loss notice packet exceeds the 250-page limit. No pages were attached."
    );
  const privateBuffers: Uint8Array[] = [];
  try {
    const sources: PDFDocument[] = [];
    let totalPages = 0;
    for (let index = 0; index < inputs.length; index++) {
      const bytes = inputs[index];
      const privateBytes = Uint8Array.from(bytes);
      privateBuffers.push(privateBytes);
      const source = await loadPassivePdf(
        privateBytes,
        index ? `Attachment ${index}` : "Total loss notice letter"
      );
      if (!index && source.getPageCount() > MAX_LETTER_PAGES)
        throw new RangeError(
          "The total loss notice letter exceeds the five-page letter limit."
        );
      totalPages += source.getPageCount();
      if (totalPages > MAX_PACKET_PAGES)
        throw new RangeError(
          "The total loss notice packet exceeds the 250-page limit. No pages were attached."
        );
      sources.push(source);
    }
    const packet = await PDFDocument.create();
    packet.setTitle("Total loss notice");
    packet.setAuthor("Whip Claims Management");
    for (const source of sources) {
      const pages = await packet.copyPages(source, source.getPageIndices());
      for (const page of pages) packet.addPage(page);
    }
    // Catalogs, metadata, name trees and document-level actions from source
    // documents are not copied. Only the inspected pages and their resources are.
    const output = await packet.save({
      addDefaultPage: false,
      updateFieldAppearances: false,
    });
    if (output.byteLength > MAX_PACKET_BYTES)
      throw new RangeError(
        "The total loss notice packet exceeds the 50 MiB output limit. No packet was generated."
      );
    return output;
  } finally {
    privateBuffers.forEach(bytes => bytes.fill(0));
  }
}
