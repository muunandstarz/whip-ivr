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
  DV_REPORT_MAX_BYTES,
  DV_REPORT_MAX_PAGES,
  dvReportMimeType,
} from "@shared/insuranceDirectDv";

export {
  DV_REPORT_MAX_BYTES,
  DV_REPORT_MAX_PAGES,
} from "@shared/insuranceDirectDv";

type ReportMime = "application/pdf" | "image/png" | "image/jpeg" | "image/webp";
const MIME_TYPES: readonly string[] = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
];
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
const REMOVED_KEYS = new Set([
  "AA",
  "OpenAction",
  "AF",
  "EF",
  "EmbeddedFiles",
  "JavaScript",
  "RichMediaContent",
  "RichMediaSettings",
  "3DD",
  "3DA",
  "Movie",
  "Sound",
]);

function reportMime(file: File): ReportMime {
  // Keep this attachment helper's existing empty-type image compatibility.
  // PDF routing is shared with upload analysis; original bytes are still parsed.
  const reportedMime = file.type ||
    (/\.png$/i.test(file.name)
      ? "image/png"
      : /\.jpe?g$/i.test(file.name)
        ? "image/jpeg"
        : /\.webp$/i.test(file.name)
          ? "image/webp"
          : "");
  const mime = dvReportMimeType(file.name, reportedMime);
  if (!MIME_TYPES.includes(mime)) {
    throw new Error("Use a DV report PDF, PNG, JPEG or WEBP image.");
  }
  return mime as ReportMime;
}

function validateBytes(size: number): void {
  if (!size)
    throw new Error("The DV report is empty. Choose a non-empty report.");
  if (size > DV_REPORT_MAX_BYTES) {
    throw new RangeError("The DV report exceeds the 50 MiB upload limit.");
  }
}

function hasPdfEnvelope(bytes: Uint8Array): boolean {
  // A PDF header may follow a short binary prefix. Require a final EOF marker
  // so pdf-lib's recovery mode cannot silently accept a truncated upload.
  const header = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  const tail = new TextDecoder("latin1").decode(
    bytes.subarray(Math.max(0, bytes.length - 1024))
  );
  return /%PDF-\d\.\d/.test(header) && /%%EOF[\s\0]*$/.test(tail);
}

function name(dict: PDFDict, key: string): string | undefined {
  const value = dict.context.lookup(dict.get(PDFName.of(key)));
  return value instanceof PDFName ? value.decodeText() : undefined;
}

/**
 * Disarm only the private source document, before copyPages can bring orphaned
 * attachment streams/actions into the packet. Keep annotation contents and AP
 * appearance streams; interactive actions (including links) are intentionally
 * removed. This is not a general-purpose malicious-PDF/security validator.
 */
function sanitizeSource(source: PDFDocument): void {
  const nodes = new Set<PDFObject>();
  const forbidden = new Set<PDFObject>();
  const pending: PDFObject[] = source.context
    .enumerateIndirectObjects()
    .map(([, object]) => object);
  pending.push(source.catalog);
  while (pending.length) {
    const object = pending.pop()!;
    if (object instanceof PDFRef) {
      const resolved = source.context.lookup(object);
      if (!resolved)
        throw new Error("The DV report PDF is corrupt (missing object).");
      pending.push(resolved);
      continue;
    }
    if (nodes.has(object)) continue;
    nodes.add(object);
    if (object instanceof PDFStream) {
      if (name(object.dict, "Type") === "EmbeddedFile") forbidden.add(object);
      pending.push(object.dict);
    } else if (object instanceof PDFDict) {
      const type = name(object, "Type");
      const action = name(object, "S");
      if (
        type === "Filespec" ||
        object.has(PDFName.of("EF")) ||
        type === "Action" ||
        (action && ACTION_TYPES.has(action)) ||
        object.has(PDFName.of("JS"))
      ) {
        forbidden.add(object);
      }
      pending.push(...object.values());
    } else if (object instanceof PDFArray) {
      pending.push(...object.asArray());
    }
  }
  const unsafe = (value: PDFObject): boolean => {
    const resolved = source.context.lookup(value);
    return resolved !== undefined && forbidden.has(resolved);
  };
  for (const object of Array.from(nodes)) {
    if (forbidden.has(object)) continue;
    if (object instanceof PDFDict) {
      for (const [key, value] of object.entries()) {
        if (REMOVED_KEYS.has(key.decodeText()) || unsafe(value))
          object.delete(key);
      }
    } else if (object instanceof PDFArray) {
      for (let index = object.size() - 1; index >= 0; index--) {
        if (unsafe(object.get(index))) object.remove(index);
      }
    }
  }
}

async function loadReport(bytes: Uint8Array): Promise<PDFDocument> {
  if (!hasPdfEnvelope(bytes))
    throw new Error("The DV report PDF is corrupt or incomplete.");
  try {
    const source = await PDFDocument.load(bytes, {
      updateMetadata: false,
      throwOnInvalidObject: true,
    });
    const pages = source.getPages();
    if (!pages.length) throw new Error("The DV report PDF contains no pages.");
    if (pages.length > DV_REPORT_MAX_PAGES) {
      throw new RangeError(
        "The DV report exceeds the 100-page limit. No pages were attached."
      );
    }
    for (const page of pages) {
      const { width, height } = page.getSize();
      if (
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width <= 0 ||
        height <= 0
      ) {
        throw new Error("The DV report PDF is corrupt (invalid page size).");
      }
    }
    sanitizeSource(source);
    return source;
  } catch (error) {
    // pdf-lib's ES5 Error subclasses do not consistently pass instanceof.
    if (
      error instanceof EncryptedPDFError ||
      (error instanceof Error &&
        error.message.startsWith(
          "Input document to `PDFDocument.load` is encrypted."
        ))
    ) {
      throw new Error(
        "The DV report PDF is encrypted or password-protected. Upload an unencrypted PDF."
      );
    }
    if (error instanceof Error && error.message.startsWith("The DV report"))
      throw error;
    throw new Error(
      "The DV report PDF is corrupt or unreadable. No pages were attached."
    );
  }
}

async function webpToPng(bytes: Uint8Array): Promise<Uint8Array> {
  if (
    typeof createImageBitmap !== "function" ||
    typeof document === "undefined"
  ) {
    throw new Error(
      "WEBP conversion is unavailable. Use a browser with image decoding or upload PNG/JPEG."
    );
  }
  let bitmap: ImageBitmap | undefined;
  let canvas: HTMLCanvasElement | undefined;
  try {
    bitmap = await createImageBitmap(
      new Blob([Uint8Array.from(bytes)], { type: "image/webp" })
    );
    if (!bitmap.width || !bitmap.height)
      throw new Error("Invalid image dimensions");
    canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image conversion unavailable");
    context.drawImage(bitmap, 0, 0);
    const png = await new Promise<Blob>((resolve, reject) => {
      canvas!.toBlob(
        blob =>
          blob ? resolve(blob) : reject(new Error("Image conversion failed")),
        "image/png"
      );
    });
    return new Uint8Array(await png.arrayBuffer());
  } catch {
    throw new Error(
      "The DV report WEBP image is corrupt or could not be decoded. Upload PNG/JPEG instead."
    );
  } finally {
    bitmap?.close();
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

/**
 * Append every DV PDF page (or one complete image page) after the supplied
 * cover + any LOU support pages. Returns new PDF bytes only after a successful
 * save; rejects rather than yielding a partial packet. No upload, storage,
 * logging, filename selection or user-text rendering occurs here.
 *
 * Private parser/image buffers are zeroed after save/failure where practical.
 * JS strings, PDF objects and browser-owned Blob/pixel buffers cannot be
 * guaranteed securely erased and are left for garbage collection.
 */
export async function appendInsuranceDirectDvReport(
  coverBytes: Uint8Array,
  file: File
): Promise<Uint8Array> {
  validateBytes(file.size);
  const mime = reportMime(file);
  let sourceBytes: Uint8Array | undefined;
  let privateCover: Uint8Array | undefined;
  let pngBytes: Uint8Array | undefined;
  try {
    // Uint8Array.from also copies a Node Buffer (whose .slice() would alias).
    // Never clear/mutate the buffer returned by a caller-provided File shim.
    sourceBytes = Uint8Array.from(new Uint8Array(await file.arrayBuffer()));
    validateBytes(sourceBytes.byteLength);
    privateCover = Uint8Array.from(coverBytes);
    let packet: PDFDocument;
    try {
      packet = await PDFDocument.load(privateCover, {
        updateMetadata: false,
        throwOnInvalidObject: true,
      });
      if (!packet.getPageCount()) throw new Error("No cover pages");
    } catch {
      throw new Error(
        "The Insurance Direct cover PDF is unreadable. Regenerate the cover before attaching the DV report."
      );
    }
    if (mime === "application/pdf") {
      const source = await loadReport(sourceBytes);
      const copiedPages = await packet.copyPages(
        source,
        source.getPageIndices()
      );
      for (const page of copiedPages) packet.addPage(page);
    } else {
      try {
        if (mime === "image/webp") {
          if (
            new TextDecoder().decode(sourceBytes.subarray(0, 4)) !== "RIFF" ||
            new TextDecoder().decode(sourceBytes.subarray(8, 12)) !== "WEBP"
          ) {
            throw new Error(
              "The DV report WEBP image is corrupt or unreadable."
            );
          }
          pngBytes = await webpToPng(sourceBytes);
        }
        const image =
          mime === "image/jpeg"
            ? await packet.embedJpg(sourceBytes)
            : await packet.embedPng(pngBytes ?? sourceBytes);
        if (
          !Number.isFinite(image.width) ||
          !Number.isFinite(image.height) ||
          image.width <= 0 ||
          image.height <= 0
        ) {
          throw new Error("Invalid image dimensions");
        }
        // Fit within letter-size bounds without cropping or stretching. The
        // image page itself follows the source aspect ratio; no new layout.
        const scale = Math.min(1, 612 / image.width, 792 / image.height);
        const width = image.width * scale;
        const height = image.height * scale;
        const page = packet.addPage([width, height]);
        page.drawImage(image, { x: 0, y: 0, width, height });
      } catch (error) {
        if (
          error instanceof Error &&
          (error.message.startsWith("The DV report") ||
            error.message.startsWith("WEBP conversion"))
        )
          throw error;
        throw new Error(
          "The DV report image is corrupt or unreadable. Upload a valid PNG, JPEG or WEBP image."
        );
      }
    }
    return await packet.save({
      addDefaultPage: false,
      updateFieldAppearances: false,
    });
  } finally {
    sourceBytes?.fill(0);
    privateCover?.fill(0);
    pngBytes?.fill(0);
  }
}
