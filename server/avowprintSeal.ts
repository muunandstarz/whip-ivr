import {
  createHash,
  generateKeyPair,
  randomBytes,
  X509Certificate,
} from "node:crypto";
import { promisify } from "node:util";
import { inflateSync } from "node:zlib";
import forge from "node-forge";
import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFFont,
  PDFHexString,
  PDFInvalidObject,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFObject,
  PDFObjectParser,
  PDFPage,
  PDFRef,
  PDFStream,
  PDFString,
  StandardFonts,
  concatTransformationMatrix,
  drawObject,
  degrees,
  popGraphicsState,
  pushGraphicsState,
  rgb,
} from "pdf-lib";
import { pdflibAddPlaceholder } from "@signpdf/placeholder-pdf-lib";
import { P12Signer } from "@signpdf/signer-p12";
import { SignPdf } from "@signpdf/signpdf";
import { fieldSchema, type AvowField } from "../shared/avowprint";
import { AVOWPRINT_WORDMARK_PNG_BASE64 } from "./avowprintBrandAsset";
import { getAvowSignatureSizeIssue } from "../shared/avowprintFieldSize";
import { assertAvowSignatureAppearance, type AvowSignatureAppearance } from "./avowprintSignatureAppearance";
import {
  createAvowTypedSignatureMeasurer,
  embedAvowTypedSignatureFont,
  planAvowTypedSignatureAppearance,
  planAvowCompactTypedSignature,
  type AvowTypedSignatureAppearance,
} from "./avowprintTypedSignature";
import {
  AVOW_DRAWN_ASPECT,
  isAvowDrawnSignature,
  parseAvowDrawnSignature,
  type AvowDrawnSignature,
} from "../shared/avowprintSignature";

import { inspectAvowPdfStructure } from "./avowprintPdfStructure";

export const AVOW_SEAL_MAX_BYTES = 150 * 1024 * 1024;
export const AVOW_SEAL_MAX_PAGES = 250;
/** Historical inline-metadata appearance ONLY. Do not lower these legacy guards. */
export const AVOW_SIGNATURE_MIN_WIDTH_PT = 150;
export const AVOW_SIGNATURE_MIN_HEIGHT_PT = 15.5;
const MAX_PNG_BYTES = 256 * 1024;
const MIN_FONT = 8;
const PAD = 1.5;
const TYPED_NAME = new RegExp("^[\\p{L}\\p{M}\\p{N} .,'’\\-()]+$", "u");
const sha = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const fail = (message: string): never => {
  throw new Error(`AvowPrint: ${message}`);
};
const appearanceText = (stream: PDFStream): string => {
  const bytes = Buffer.from(stream.getContents());
  if (bytes.length > 512 || stream.dict.has(PDFName.of("DecodeParms"))) return "";
  const filter = stream.dict.lookupMaybe(PDFName.of("Filter"), PDFName);
  if (!filter) return bytes.toString("latin1");
  if (filter.decodeText() !== "FlateDecode") return "";
  try { return inflateSync(bytes, { maxOutputLength: 512 }).toString("latin1"); }
  catch { return ""; }
};

export type AvowCompletionRecipient = {
  id: string;
  name: string;
  email: string;
  role: string;
  authentication: string;
  authenticatedAt?: number;
  consentedAt?: number;
  signedAt?: number;
  ip?: string | null;
  timeZone?: string;
};
export type AvowCompletionInput = {
  original: Uint8Array;
  avowId: string;
  title: string;
  sourceSha256: string;
  completedAt: number;
  signatureAppearance?: AvowSignatureAppearance;
  consent?: { version: string; text: string; sha256: string };
  recipients: AvowCompletionRecipient[];
  fields: AvowField[];
  submissions: {
    recipientId: string;
    values: Record<string, string | boolean>;
    signedAt: number;
    receiptSha256: string;
  }[];
  events: { type: string; occurredAt: number; description: string }[];
  p12: Uint8Array;
  passphrase: string;
  certificatePem: string;
  trust: "self-issued" | "organization-configured";
};

function timestamp(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > 8640000000000000)
    fail(`${label} must be UTC epoch milliseconds.`);
  return value;
}
function utc(value: number) {
  return `${new Date(value).toISOString().replace("T", " ").replace("Z", "")} UTC`;
}
function text(
  value: string,
  label: string,
  max = 1000,
  allowEmpty = false
): string {
  if (
    typeof value !== "string" ||
    value.length > max ||
    (!allowEmpty && !value.trim()) ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)
  )
    fail(`${label} is invalid or too long.`);
  return value;
}
function digest(value: string, label: string) {
  if (!/^[a-fA-F0-9]{64}$/.test(value))
    fail(`${label} must be a SHA-256 hex digest.`);
  return value.toLowerCase();
}

// Inspect the parsed model, including compressed objects and escaped PDF names.
// Refuse rather than "sanitize"/rewrite active or already signed source documents.
const ACTIVE_KEYS = new Set([
  "A",
  "AA",
  "OpenAction",
  "JS",
  "JavaScript",
  "AcroForm",
  "XFA",
  "EmbeddedFiles",
  "AF",
  "RichMediaContent",
  "RichMediaSettings",
  "Collection",
  "Perms",
  "DocMDP",
  "UR3",
]);
const ACTIVE_NAMES = new Set([
  "JavaScript",
  "Launch",
  "SubmitForm",
  "ImportData",
  "GoToR",
  "GoToE",
  "URI",
  "Rendition",
  "Movie",
  "Sound",
  "RichMedia",
  "Screen",
  "3D",
  "FileAttachment",
  "Widget",
  "Action",
]);
function inspectObject(object: PDFObject, seen: Set<PDFObject>) {
  if (seen.has(object)) return;
  seen.add(object);
  if (object instanceof PDFInvalidObject)
    fail("Unsupported malformed PDF object.");
  if (object instanceof PDFStream) inspectObject(object.dict, seen);
  else if (object instanceof PDFArray)
    object.asArray().forEach(item => inspectObject(item, seen));
  else if (object instanceof PDFDict) {
    for (const [key, value] of object.entries()) {
      const name = key.decodeText();
      if (
        name === "ByteRange" ||
        ((name === "FT" || name === "Type") &&
          value instanceof PDFName &&
          value.decodeText() === "Sig")
      )
        fail(
          "Existing digitally signed PDFs or signature fields are not supported; the original seal must not be invalidated."
        );
      if (ACTIVE_KEYS.has(name))
        fail(
          `Source PDF contains active content or forms (${name}); supply a reviewed static original.`
        );
      inspectObject(value, seen);
    }
  } else if (object instanceof PDFName && ACTIVE_NAMES.has(object.decodeText()))
    fail(
      "Source PDF contains actions, interactive forms or active annotations."
    );
}
async function loadSignable(bytes: Uint8Array): Promise<PDFDocument> {
  if (
    !(bytes instanceof Uint8Array) ||
    !bytes.length ||
    bytes.length > AVOW_SEAL_MAX_BYTES
  )
    fail("PDF exceeds the 150 MB limit or is empty.");
  if (Buffer.from(bytes.subarray(0, 5)).toString("ascii") !== "%PDF-")
    fail("A PDF original is required.");
  if (
    /\/ByteRange\b|\/(?:FT|Type)\s*\/Sig\b/.test(
      Buffer.from(bytes).toString("latin1")
    )
  )
    fail(
      "Existing digitally signed PDFs or signature fields are not supported."
    );
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, {
      updateMetadata: false,
      throwOnInvalidObject: true,
    });
  } catch {
    return fail("PDF is malformed, encrypted or unreadable.");
  }
  if (
    doc.isEncrypted ||
    doc.getPageCount() < 1 ||
    doc.getPageCount() > AVOW_SEAL_MAX_PAGES
  )
    fail("PDF must be unencrypted and contain 1–250 pages.");
  const seen = new Set<PDFObject>();
  for (const [, object] of doc.context.enumerateIndirectObjects())
    inspectObject(object, seen);
  for (const page of doc.getPages()) {
    // getRotation/getCropBox/getMediaBox resolve inherited page-tree attributes.
    if (page.getRotation().angle !== 0)
      fail(
        "Rotated PDF pages are unsupported. Supply a reviewed unrotated original before collecting signatures."
      );
    const unit = page.node.lookupMaybe(PDFName.of("UserUnit"), PDFNumber);
    if (unit && unit.asNumber() !== 1)
      fail("Non-default PDF UserUnit is unsupported.");
    const crop = page.getCropBox(),
      media = page.getMediaBox();
    if (
      ![
        crop.x,
        crop.y,
        crop.width,
        crop.height,
        media.x,
        media.y,
        media.width,
        media.height,
      ].every(Number.isFinite) ||
      crop.width <= 0 ||
      crop.height <= 0 ||
      media.width <= 0 ||
      media.height <= 0 ||
      media.width > 14400 ||
      media.height > 14400 ||
      crop.x < media.x ||
      crop.y < media.y ||
      crop.x + crop.width > media.x + media.width ||
      crop.y + crop.height > media.y + media.height
    )
      fail("Unsupported PDF crop/media box geometry.");
  }
  return doc;
}

/** Call BEFORE invitations/consent. Validation never modifies or returns rewritten bytes. */
export async function validateAvowSignablePdf(
  bytes: Uint8Array
): Promise<{ pages: number }> {
  if (!(bytes instanceof Uint8Array) || bytes.length > AVOW_SEAL_MAX_BYTES)
    fail("PDF exceeds the 150 MB limit or is not a byte array.");
  const doc = await loadSignable(Buffer.from(bytes));
  return { pages: doc.getPageCount() };
}

/** A shared bounded proof of a truly zero-ink Link appearance, not admission by itself. */
export function isAvowInvisibleNavigationAppearance(doc: PDFDocument, dict: PDFDict): boolean {
  const resolve = (input: PDFObject | undefined): PDFObject | undefined => {
    const seen = new Set<PDFRef>();
    while (input instanceof PDFRef) {
      if (seen.has(input) || seen.size >= 64) return undefined;
      seen.add(input); input = doc.context.lookup(input);
    }
    return input;
  };
  const get = (object: PDFDict, key: string) => resolve(object.get(PDFName.of(key), true));
  const zeros = (object: PDFObject | undefined, count: number) => object instanceof PDFArray && object.size() === count &&
    object.asArray().every(value => resolve(value) instanceof PDFNumber && (resolve(value) as PDFNumber).asNumber() === 0);
  const border = get(dict, "Border"), bs = get(dict, "BS");
  if (!zeros(border, 3) || !(bs instanceof PDFDict) || bs.entries().some(([key]) => key.decodeText() !== "W") ||
      !(get(bs, "W") instanceof PDFNumber) || (get(bs, "W") as PDFNumber).asNumber() !== 0) return false;
  const ap = get(dict, "AP");
  if (!(ap instanceof PDFDict) || ap.entries().some(([key]) => key.decodeText() !== "N")) return false;
  const normal = get(ap, "N");
  if (!(normal instanceof PDFStream) || !(get(normal.dict, "Subtype") instanceof PDFName) ||
      (get(normal.dict, "Subtype") as PDFName).decodeText() !== "Form" || !zeros(get(normal.dict, "BBox"), 4)) return false;
  const matrix = get(normal.dict, "Matrix");
  if (matrix !== undefined && (!(matrix instanceof PDFArray) || matrix.size() !== 6 ||
      matrix.asArray().some((value, index) => !(resolve(value) instanceof PDFNumber) ||
        (resolve(value) as PDFNumber).asNumber() !== [1, 0, 0, 1, 0, 0][index]))) return false;
  return /^\s*q\s+Q\s*$/.test(appearanceText(normal));
}

/** Generated TL preparation ONLY, before preview/hash. No frozen/standalone PDF
 * is repaired by validation or send. Inspect ALL objects before copying pages:
 * copyPages alone can silently discard malicious catalog or orphan objects. */
async function loadTLSource(bytes: Uint8Array): Promise<PDFDocument> {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > AVOW_SEAL_MAX_BYTES)
    return fail("Unsupported PDF size (1 byte–150 MB required).");
  if (Buffer.from(bytes.subarray(0, 5)).toString("ascii") !== "%PDF-")
    return fail("Unsupported non-PDF source.");
  if (/\/ByteRange\b|\/(?:FT|Type)\s*\/Sig\b/.test(Buffer.from(bytes).toString("latin1")))
    return fail("Unsupported signed PDF or signature field; obtain the unsigned original. Signatures are never stripped.");
  let doc: PDFDocument;
  try { doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true }); }
  catch { return fail("Unsupported encrypted, malformed or unreadable PDF; replace it with an unencrypted reviewed original."); }
  if (doc.isEncrypted || doc.context.trailerInfo.Encrypt || doc.getPageCount() < 1 || doc.getPageCount() > AVOW_SEAL_MAX_PAGES)
    return fail("Unsupported encrypted PDF or page count (1–250 unencrypted pages required).");
  // Name tokens alone are not executable: /Dest /URI can name a local page,
  // while /S /URI is an action. Admit ONLY checked roles, never all uses of a
  // shared/indirect name or dictionary. Resolve reference chains fail-closed.
  const resolve = (value: PDFObject | undefined): PDFObject | undefined => {
    const refs = new Set<PDFRef>();
    while (value instanceof PDFRef) {
      if (refs.has(value) || refs.size >= 64) return fail("Unsupported cyclic PDF reference.");
      refs.add(value); value = doc.context.lookup(value);
      if (!value) return fail("Unsupported missing PDF reference.");
    }
    return value;
  };
  const get = (dict: PDFDict, key: string) => resolve(dict.get(PDFName.of(key), true));
  const nameOf = (value: PDFObject | undefined) => value instanceof PDFName ? value.decodeText() : undefined;
  const isString = (value: PDFObject | undefined) => value instanceof PDFString || value instanceof PDFHexString;
  // /StructElem /A means passive accessibility attributes, not an action.
  // Prove the bounded complete tree and each attribute occurrence first; the
  // full original-object scan below remains mandatory before any page copying.
  const structure = inspectAvowPdfStructure(doc);
  if (structure.present && ["OCProperties", "OutputIntents"].some(key => doc.catalog.has(PDFName.of(key))))
    return fail("Unsupported tagged PDF layer or color-profile dependency; preserve it in a reviewed static original.");
  const passiveNameRefs = new Set<PDFRef>();
  const markNameRefs = (input: PDFObject | undefined) => {
    if (!(resolve(input) instanceof PDFName)) return;
    while (input instanceof PDFRef) { passiveNameRefs.add(input); input = doc.context.lookup(input); }
  };
  const roles = new Map<PDFObject, Set<string>>();
  const allow = (dict: PDFDict, key: string) => {
    const keys = roles.get(dict) ?? new Set<string>(); keys.add(key); roles.set(dict, keys);
    markNameRefs(dict.get(PDFName.of(key), true));
  };
  const pageObjects = new Set<PDFObject>(doc.getPages().map(page => page.node));
  const annotations = new Set<PDFObject>(), widgets = new Set<PDFObject>(), actions = new Set<PDFObject>();
  const navigation: { dict: PDFDict; key: string }[] = [];
  const destinations = new Map<string, PDFObject>();
  const destinationKey = (value: PDFObject | undefined): string | undefined =>
    value instanceof PDFName ? value.decodeText() : isString(value) ? (value as PDFString | PDFHexString).decodeText() : undefined;
  const addDestination = (key: string | undefined, value: PDFObject | undefined) => {
    if (key === undefined || !value || destinations.has(key)) return fail("Unsupported malformed or duplicate PDF destination.");
    destinations.set(key, value);
  };
  const oldDests = get(doc.catalog, "Dests");
  if (oldDests !== undefined) {
    if (!(oldDests instanceof PDFDict)) return fail("Unsupported malformed PDF destinations.");
    for (const [key, value] of oldDests.entries()) { addDestination(key.decodeText(), value); allow(oldDests, key.decodeText()); }
  }
  const names = get(doc.catalog, "Names");
  if (names !== undefined && !(names instanceof PDFDict)) return fail("Unsupported malformed PDF name tree.");
  const treeSeen = new Set<PDFObject>();
  const readDestinationTree = (value: PDFObject | undefined) => {
    const node = resolve(value);
    if (!(node instanceof PDFDict) || treeSeen.has(node) || treeSeen.size >= 10000 ||
        node.entries().some(([key]) => !["Names", "Kids", "Limits"].includes(key.decodeText())))
      return fail("Unsupported malformed PDF destination tree.");
    treeSeen.add(node);
    const pairs = get(node, "Names"), kids = get(node, "Kids"), limits = get(node, "Limits");
    if ((pairs === undefined) === (kids === undefined) || (limits !== undefined &&
        (!(limits instanceof PDFArray) || limits.size() !== 2 || limits.asArray().some(item => !isString(resolve(item))))))
      return fail("Unsupported malformed PDF destination tree.");
    if (pairs !== undefined) {
      if (!(pairs instanceof PDFArray) || pairs.size() % 2) return fail("Unsupported malformed PDF destinations.");
      for (let i = 0; i < pairs.size(); i += 2) {
        const key = resolve(pairs.get(i));
        if (!isString(key)) return fail("Unsupported malformed PDF destination name.");
        addDestination(destinationKey(key), pairs.get(i + 1));
        const keys = roles.get(pairs) ?? new Set<string>(); keys.add(String(i + 1)); roles.set(pairs, keys);
        markNameRefs(pairs.get(i + 1));
      }
    } else {
      if (!(kids instanceof PDFArray) || !kids.size()) return fail("Unsupported malformed PDF destination tree.");
      kids.asArray().forEach(readDestinationTree);
    }
  };
  if (names instanceof PDFDict && names.has(PDFName.of("Dests"))) readDestinationTree(names.get(PDFName.of("Dests")));
  const validateDestination = (input: PDFObject | undefined, chain = new Set<PDFObject>(), allowOrphanPage = false) => {
    const value = resolve(input);
    if (!value || chain.has(value) || chain.size >= 64) return fail("Unsupported cyclic or missing PDF destination.");
    chain.add(value);
    const key = destinationKey(value);
    if (key !== undefined) {
      validateDestination(destinations.get(key), chain, allowOrphanPage); return;
    }
    if (value instanceof PDFDict) {
      if (value.entries().length !== 1 || !value.has(PDFName.of("D"))) return fail("Unsupported malformed PDF destination.");
      allow(value, "D"); validateDestination(get(value, "D"), chain, allowOrphanPage); return;
    }
    if (!(value instanceof PDFArray) || value.size() < 2)
      return fail("Unsupported non-local or malformed PDF destination.");
    const target = resolve(value.get(0));
    if (
        (!pageObjects.has(target!) && !(allowOrphanPage && target instanceof PDFDict && nameOf(get(target, "Type")) === "Page")))
      return fail("Unsupported non-local or malformed PDF destination.");
    const mode = nameOf(resolve(value.get(1)));
    const lengths: Record<string, number> = { XYZ: 5, Fit: 2, FitH: 3, FitV: 3, FitR: 6, FitB: 2, FitBH: 3, FitBV: 3 };
    if (!mode || value.size() !== lengths[mode] || value.asArray().slice(2).some(item => {
      const n = resolve(item); return !(n instanceof PDFNumber && Number.isFinite(n.asNumber())) && !(n === PDFNull && mode !== "FitR");
    })) return fail("Unsupported malformed PDF destination geometry.");
  };
  for (const value of Array.from(destinations.values())) validateDestination(value);
  const admitAction = (input: PDFObject | undefined, allowOrphanPage = false) => {
    const action = resolve(input);
    if (!(action instanceof PDFDict)) return fail("Unsupported malformed PDF navigation action.");
    const subtype = nameOf(get(action, "S")), type = get(action, "Type");
    const keys = subtype === "URI" ? ["Type", "S", "URI", "IsMap"] : subtype === "GoTo" ? ["Type", "S", "D"] : subtype === "Named" ? ["Type", "S", "N"] : [];
    // /Next, even another passive action, is deliberately not supported. A
    // malicious successor must not disappear just because its parent is safe.
    if (!keys.length || (type !== undefined && nameOf(type) !== "Action") ||
        action.entries().some(([key]) => !keys.includes(key.decodeText())))
      return fail("Unsupported active PDF action or action chain; obtain a reviewed static original.");
    if (subtype === "URI") {
      if (!isString(get(action, "URI")) || (get(action, "IsMap") !== undefined && !(get(action, "IsMap") instanceof PDFBool)))
        return fail("Unsupported malformed PDF URI action.");
      // The URI is opaque data: never fetched, opened, evaluated or logged.
    } else if (subtype === "GoTo") { validateDestination(get(action, "D"), new Set<PDFObject>(), allowOrphanPage); allow(action, "D"); }
    else if (!["FirstPage", "LastPage", "NextPage", "PrevPage"].includes(nameOf(get(action, "N")) ?? ""))
      return fail("Unsupported non-navigation named PDF action.");
    actions.add(action);
    allow(action, "S"); if (type !== undefined) allow(action, "Type");
  };
  const admitNavigation = (dict: PDFDict, allowOrphanPage = false) => {
    const hasAction = dict.has(PDFName.of("A")), hasDestination = dict.has(PDFName.of("Dest"));
    if (allowOrphanPage && (!hasAction || !hasDestination)) return fail("Unsupported invisible navigation exception.");
    if (hasAction && hasDestination && !allowOrphanPage) return fail("Unsupported ambiguous PDF navigation.");
    if (allowOrphanPage) {
      const action = resolve(dict.get(PDFName.of("A"), true));
      if (!(action instanceof PDFDict) || nameOf(get(action, "S")) !== "GoTo") return fail("Unsupported invisible navigation exception.");
    }
    if (hasAction) { admitAction(get(dict, "A"), allowOrphanPage); allow(dict, "A"); navigation.push({ dict, key: "A" }); }
    if (hasDestination) { validateDestination(get(dict, "Dest"), new Set<PDFObject>(), allowOrphanPage); allow(dict, "Dest"); navigation.push({ dict, key: "Dest" }); }
  };
  const outlines = get(doc.catalog, "Outlines"), outlineSeen = new Set<PDFObject>();
  const readOutline = (input: PDFObject | undefined) => {
    const node = resolve(input);
    if (!(node instanceof PDFDict) || outlineSeen.has(node) || outlineSeen.size >= 10000) return fail("Unsupported malformed PDF outlines.");
    outlineSeen.add(node); admitNavigation(node);
    if (node.has(PDFName.of("First"))) readOutline(get(node, "First"));
    if (node.has(PDFName.of("Next"))) readOutline(get(node, "Next"));
  };
  if (outlines !== undefined) {
    if (!(outlines instanceof PDFDict) || (get(outlines, "Type") !== undefined && nameOf(get(outlines, "Type")) !== "Outlines")) return fail("Unsupported malformed PDF outlines.");
    if (outlines.has(PDFName.of("First"))) readOutline(get(outlines, "First"));
  }
  if (doc.catalog.has(PDFName.of("OpenAction"))) {
    const opening = get(doc.catalog, "OpenAction");
    if (opening instanceof PDFDict) {
      // Auto-open URLs are not ordinary local page navigation.
      if (nameOf(get(opening, "S")) !== "GoTo") return fail("Unsupported active PDF opening action.");
      admitAction(opening);
    } else validateDestination(opening);
    allow(doc.catalog, "OpenAction"); navigation.push({ dict: doc.catalog, key: "OpenAction" });
  }
  const staticSubtypes = new Set(["Link", "Widget", "Text", "FreeText", "Line", "Square", "Circle", "Polygon", "PolyLine", "Highlight", "Underline", "Squiggly", "StrikeOut", "Stamp", "Caret", "Ink"]);
  for (const page of doc.getPages()) {
    const annots = get(page.node, "Annots");
    if (annots !== undefined && !(annots instanceof PDFArray)) return fail("Unsupported malformed annotations.");
    for (const item of annots?.asArray() ?? []) {
      const annot = resolve(item);
      if (!(annot instanceof PDFDict)) return fail("Unsupported malformed annotation.");
      const subtype = nameOf(get(annot, "Subtype"));
      if (!subtype || !staticSubtypes.has(subtype) || (get(annot, "Type") !== undefined && nameOf(get(annot, "Type")) !== "Annot"))
        return fail("Unsupported active or unknown PDF annotation.");
      annotations.add(annot);
      if (subtype === "Widget") { widgets.add(annot); allow(annot, "Subtype"); }
      if (subtype === "Link") {
        // A producer may leave duplicate local GoTo edges to an orphan page leaf.
        // Admit this only when the annotation is provably non-painting and both
        // edges are removed from the fresh static review copy below.
        const invisibleNavigation = isAvowInvisibleNavigationAppearance(doc, annot);
        admitNavigation(annot, invisibleNavigation);
      }
      // These are labels, not action selectors. They disappear with the
      // annotation; only the two passive reserved tokens need an exception.
      for (const key of ["NM", "T", "Contents"]) if (["URI", "Action"].includes(nameOf(get(annot, key)) ?? "")) allow(annot, key);
    }
    const crop = page.getCropBox(), media = page.getMediaBox(), rotation = page.getRotation().angle;
    const unit = page.node.lookupMaybe(PDFName.of("UserUnit"), PDFNumber);
    if (!Number.isFinite(rotation) || rotation % 90 !== 0 || (unit && unit.asNumber() !== 1) ||
        ![crop.x, crop.y, crop.width, crop.height, media.x, media.y, media.width, media.height].every(Number.isFinite) ||
        crop.width <= 0 || crop.height <= 0 || media.width <= 0 || media.height <= 0 || media.width > 14400 || media.height > 14400 ||
        crop.x < media.x || crop.y < media.y || crop.x + crop.width > media.x + media.width || crop.y + crop.height > media.y + media.height)
      return fail("Unsupported page rotation, UserUnit or crop/media geometry.");
  }
  const info = resolve(doc.context.trailerInfo.Info);
  if (info instanceof PDFDict) for (const [key] of info.entries())
    if (["URI", "Action"].includes(nameOf(get(info, key.decodeText())) ?? "")) allow(info, key.decodeText());
  const seen = new Set<PDFObject>();
  const inspect = (input: PDFObject, parent?: PDFDict | PDFArray, key?: string) => {
    const object = resolve(input)!;
    structure.assertOccurrence(object, parent, key);
    // Check names BEFORE memoization: PDFName instances are interned/shared.
    // A benign label must never approve the same token as an orphan action.
    if (object instanceof PDFName) {
      if ((ACTIVE_NAMES.has(object.decodeText()) || ["GoTo", "Named"].includes(object.decodeText())) &&
          !(parent && key && roles.get(parent)?.has(key)) &&
          !(parent && widgets.has(parent) && key === "Subtype" && object.decodeText() === "Widget") &&
          !(parent === undefined && input instanceof PDFRef && passiveNameRefs.has(input)))
        return fail("Unsupported active PDF action or annotation; obtain a reviewed static original.");
      return;
    }
    // A safe action reused under a hidden catalog/unknown role is not a safe
    // edge. Check every occurrence before the all-object memoization shortcut.
    if (object instanceof PDFDict && actions.has(object) && parent !== undefined &&
        !(key && ["A", "OpenAction"].includes(key) && roles.get(parent)?.has(key)))
      return fail("Unsupported PDF action outside passive navigation.");
    if (seen.has(object)) return; seen.add(object);
    if (object instanceof PDFInvalidObject) return fail("Unsupported malformed PDF object.");
    if (object instanceof PDFStream) inspect(object.dict);
    else if (object instanceof PDFArray) object.asArray().forEach((item, index) => inspect(item, object, String(index)));
    else if (object instanceof PDFDict) {
      if ((nameOf(get(object, "Type")) === "Annot" || staticSubtypes.has(nameOf(get(object, "Subtype")) ?? "")) && !annotations.has(object))
        return fail("Unsupported orphan PDF annotation.");
      for (const [key, value] of object.entries()) {
        const name = key.decodeText(), resolved = resolve(value);
        if (name === "ByteRange" || ((name === "FT" || name === "Type") && nameOf(resolved) === "Sig"))
          return fail("Unsupported signed PDF or signature field; obtain the unsigned original. Signatures are never stripped.");
        if (ACTIVE_KEYS.has(name) && !(name === "AcroForm" && object === doc.catalog) &&
            !(["A", "OpenAction"].includes(name) && roles.get(object)?.has(name)) && !structure.allowsAttribute(object, name))
          return fail(`Unsupported active PDF content (${name}); obtain a reviewed static original.`);
        inspect(value, object, name);
      }
    }
  };
  for (const [ref] of doc.context.enumerateIndirectObjects()) inspect(ref);
  // getForm() silently deletes XFA in pdf-lib. It is forbidden until AFTER the
  // full unsafe-object scan, including unreachable dictionaries, has passed.
  if (doc.catalog.has(PDFName.of("AcroForm"))) {
    const form = doc.getForm();
    if (String(get(form.acroForm.dict, "NeedAppearances")) === "true")
      return fail("Unsupported form requesting new appearances; obtain a flattened reviewed original.");
    for (const field of form.getFields()) {
      if (!["PDFTextField", "PDFCheckBox", "PDFRadioGroup", "PDFDropdown", "PDFOptionList", "PDFButton"].includes(field.constructor.name))
        return fail("Unsupported form or signature field; obtain the unsigned static original.");
      const fieldWidgets = field.acroField.getWidgets();
      if (!fieldWidgets.length || fieldWidgets.some(widget => !widgets.has(widget.dict)))
        return fail("Unsupported orphan form field or widget without a visible page appearance.");
    }
  }
  // No admission decisions occur after this point. Removing only validated
  // navigation also prevents it being copied through tagged annotation refs.
  for (const { dict, key } of navigation) dict.delete(PDFName.of(key));
  return doc;
}

const APPROVED_MD_EMPTY_SIGNATURE_SHA256 = "ea0a14d044775016b08ded76e5bb5378bf4dddbcb72f5675914588756a2d94c7";
/** Exact pinned VR-470 source only. The original has three empty signature
 * widgets (no /V, /ByteRange or signed dictionary). Convert their field role to
 * ordinary text before rendering so obsolete structure-tree references cannot
 * retain /FT /Sig after flattening. No uploaded/frozen PDF uses this exception. */
export async function prepareAvowTLApprovedMarylandTemplate(bytes: Uint8Array): Promise<Buffer> {
  const label = "Approved Maryland POA";
  if (sha(bytes) !== APPROVED_MD_EMPTY_SIGNATURE_SHA256) {
    // Synthetic sources and future reviewed unsigned templates use strict rules;
    // an unreviewed hash never gets the signature-placeholder exception.
    await assertAvowTLSourcePdf(bytes, label);
    return Buffer.from(bytes);
  }
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
    const allowed = new Set<PDFDict>(), names = ["Owner's Signature", "Co-Owner's Signature", "Representative Signature"];
    for (const name of names) {
      const field = doc.getForm().getField(name), dict = field.acroField.dict;
      if (String(dict.get(PDFName.of("FT"))) !== "/Sig" || dict.has(PDFName.of("V")) || dict.has(PDFName.of("ByteRange")))
        fail("Unsupported signed approved template; obtain the reviewed unsigned source.");
      const widgets = field.acroField.getWidgets();
      if (widgets.length !== 1 || !(widgets[0].dict.lookup(PDFName.of("AP"), PDFDict).lookup(PDFName.of("N")) instanceof PDFStream))
        fail("Unsupported approved template with missing signature placeholder appearances.");
      allowed.add(dict);
    }
    // Conversion is safe only at this fixed hash and for those empty fields. Run
    // the complete unsafe-object scan again on the converted static-role model.
    allowed.forEach(dict => dict.set(PDFName.of("FT"), PDFName.of("Tx")));
    // This pinned template carries stale /NeedAppearances true despite having
    // normal appearances for EVERY widget. Never clear it on caller uploads.
    for (const field of doc.getForm().getFields()) for (const widget of field.acroField.getWidgets()) {
      let normal = widget.dict.lookup(PDFName.of("AP"), PDFDict).lookup(PDFName.of("N"));
      if (normal instanceof PDFDict) {
        const state = widget.dict.lookup(PDFName.of("AS"), PDFName);
        normal = normal.lookup(state);
      }
      if (!(normal instanceof PDFStream)) fail("Unsupported approved template with missing usable appearances.");
    }
    doc.getForm().acroForm.dict.delete(PDFName.of("NeedAppearances"));
    const result = Buffer.from(await doc.save({ updateFieldAppearances: false }));
    await loadTLSource(result);
    return result;
  } catch (error) { return tlPreparationError(label, error); }
}

function tlPreparationError(label: string, error: unknown): never {
  // Labels are filenames/slots, never source text or URI/action payloads.
  const safeLabel = label.replace(/[^a-zA-Z0-9 ._()\-]/g, "_").slice(0, 240);
  const reason = error instanceof Error && error.message.startsWith("AvowPrint:")
    ? error.message.slice("AvowPrint: ".length) : "Unsupported malformed PDF or missing usable appearances; obtain a reviewed static original.";
  return fail(`${safeLabel}: ${reason}`);
}

/** Fail before a renderer can discard catalog/signature evidence. Forms stay
 * intact for the approved POA's explicit population step. */
export async function assertAvowTLSourcePdf(bytes: Uint8Array, label: string): Promise<void> {
  try { await loadTLSource(bytes); } catch (error) { tlPreparationError(label, error); }
}

/** Bake existing annotation/form appearances into vector content. Never invent
 * missing appearances, execute links, rasterize fine print, or strip signatures.
 * A fresh page-only document removes obsolete indirect form/action graphs AFTER
 * the complete input has passed the unsafe-content scan above. */
export async function prepareAvowTLStaticPdf(bytes: Uint8Array, label: string): Promise<Buffer> {
  try {
    const source = await loadTLSource(bytes);
    for (const page of source.getPages()) {
      const annots = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
      for (const item of annots?.asArray() ?? []) {
        const annot = source.context.lookup(item, PDFDict), subtype = annot.lookup(PDFName.of("Subtype"), PDFName).decodeText();
        const flags = annot.lookupMaybe(PDFName.of("F"), PDFNumber)?.asNumber() ?? 0;
        if (!Number.isSafeInteger(flags) || flags < 0 || flags > 0xffffffff)
          fail("Unsupported annotation flags.");
        // Hidden/no-view widgets can hold values not represented by visible ink.
        if (flags & (1 | 2 | 32)) fail("Unsupported hidden annotation; obtain a reviewed static original without hidden values.");
        const rect = annot.lookup(PDFName.of("Rect"), PDFArray).asArray().map(v => source.context.lookup(v, PDFNumber).asNumber());
        if (rect.length !== 4 || !rect.every(Number.isFinite) || rect[2] <= rect[0] || rect[3] <= rect[1])
          fail("Unsupported annotation rectangle.");
        const ap = annot.lookupMaybe(PDFName.of("AP"), PDFDict);
        let normal = ap?.lookup(PDFName.of("N"));
        if (normal instanceof PDFDict) {
          const state = annot.lookupMaybe(PDFName.of("AS"), PDFName);
          if (!state || !normal.has(state)) return fail("Unsupported annotation with missing selected appearance; obtain a flattened reviewed original.");
          normal = normal.lookup(state);
        }
        if (!(normal instanceof PDFStream)) {
          // A borderless URL overlay has no visible appearance to lose. Its
          // underlying page text remains untouched; no clickable action survives.
          const border = annot.lookupMaybe(PDFName.of("Border"), PDFArray), bs = annot.lookupMaybe(PDFName.of("BS"), PDFDict);
          const width = bs?.lookupMaybe(PDFName.of("W"), PDFNumber)?.asNumber() ?? (border && border.size() >= 3 ? border.lookup(2, PDFNumber).asNumber() : 1);
          if (subtype === "Link" && width === 0 && !ap) continue;
          return fail("Unsupported annotation or form with missing usable appearances; obtain a flattened reviewed original.");
        }
        const opacity = annot.lookupMaybe(PDFName.of("CA"), PDFNumber);
        if ((opacity && opacity.asNumber() !== 1) || annot.has(PDFName.of("BM")) || flags & (8 | 16) ||
            normal.dict.lookupMaybe(PDFName.of("Subtype"), PDFName)?.decodeText() !== "Form")
          fail("Unsupported annotation appearance rendering properties; obtain a flattened reviewed original.");
        const bbox = normal.dict.lookup(PDFName.of("BBox"), PDFArray).asArray().map(v => source.context.lookup(v, PDFNumber).asNumber());
        if (subtype === "Link" && isAvowInvisibleNavigationAppearance(source, annot)) continue;
        const matrix = normal.dict.lookupMaybe(PDFName.of("Matrix"), PDFArray)?.asArray().map(v => source.context.lookup(v, PDFNumber).asNumber()) ?? [1, 0, 0, 1, 0, 0];
        if (rect.length !== 4 || bbox.length !== 4 || matrix.length !== 6 || ![...rect, ...bbox, ...matrix].every(Number.isFinite)) fail("Unsupported annotation appearance geometry.");
        const [a, b, c, d, e, f] = matrix;
        const corners = [[bbox[0], bbox[1]], [bbox[0], bbox[3]], [bbox[2], bbox[1]], [bbox[2], bbox[3]]].map(([x, y]) => [a*x+c*y+e, b*x+d*y+f]);
        const xs = corners.map(p => p[0]), ys = corners.map(p => p[1]), left = Math.min(...xs), bottom = Math.min(...ys);
        const width = Math.max(...xs) - left, height = Math.max(...ys) - bottom;
        if (width <= 0 || height <= 0 || a*d-b*c === 0) fail("Unsupported annotation appearance dimensions.");
        const sx = (rect[2]-rect[0])/width, sy = (rect[3]-rect[1])/height;
        const ref = source.context.getObjectRef(normal) ?? source.context.register(normal), key = page.node.newXObject("StaticAppearance", ref);
        page.pushOperators(pushGraphicsState(), concatTransformationMatrix(sx, 0, 0, sy, rect[0]-sx*left, rect[1]-sy*bottom), drawObject(key), popGraphicsState());
      }
      page.node.delete(PDFName.of("Annots"));
    }
    source.catalog.delete(PDFName.of("AcroForm"));
    const output = await PDFDocument.create();
    const pages = source.getPages();
    for (let index = 0; index < pages.length; index++) {
      const page = pages[index];
      const angle = ((page.getRotation().angle % 360) + 360) % 360;
      if (!angle) continue;
      // Preserve vector/text content and the displayed CropBox orientation. Use
      // a CTM around existing streams, preserving groups/resources and content
      // outside the crop instead of re-embedding or rasterizing the page.
      const media = page.getMediaBox(), crop = page.getCropBox();
      const transform = (x: number, y: number): [number, number] => angle === 90 ? [y-media.y, media.width-(x-media.x)] : angle === 180 ? [media.width-(x-media.x), media.height-(y-media.y)] : [media.height-(y-media.y), x-media.x];
      const points = [[crop.x, crop.y], [crop.x+crop.width, crop.y], [crop.x, crop.y+crop.height], [crop.x+crop.width, crop.y+crop.height]].map(([x,y]) => transform(x,y));
      const matrix: [number, number, number, number, number, number] = angle === 90 ? [0, -1, 1, 0, -media.y, media.width+media.x] : angle === 180 ? [-1, 0, 0, -1, media.width+media.x, media.height+media.y] : [0, 1, -1, 0, media.height+media.y, -media.x];
      page.node.normalize();
      const start = source.context.register(source.context.contentStream([pushGraphicsState(), concatTransformationMatrix(...matrix)]));
      const end = source.context.register(source.context.contentStream([popGraphicsState()]));
      page.node.wrapContentStreams(start, end);
      page.setRotation(degrees(0));
      page.setMediaBox(0, 0, angle === 180 ? media.width : media.height, angle === 180 ? media.height : media.width);
      page.setCropBox(Math.min(...points.map(p=>p[0])), Math.min(...points.map(p=>p[1])), angle === 180 ? crop.width : crop.height, angle === 180 ? crop.height : crop.width);
    }
    // One copier preserves shared font/image resources across multi-page CCCs.
    for (const page of await output.copyPages(source, source.getPageIndices())) output.addPage(page);
    const result = Buffer.from(await output.save({ updateFieldAppearances: false }));
    await validateAvowSignablePdf(result);
    return result;
  } catch (error) { return tlPreparationError(label, error); }
}

/** Explicit key-setup utility only; importing this module never generates or persists keys. */
export async function makeSelfIssuedAvowCertificate(input: {
  commonName: string;
  now?: number | Date;
}): Promise<{
  p12: Buffer;
  passphrase: string;
  certificatePem: string;
  fingerprint: string;
  expiresAt: number;
}> {
  const commonName = text(input.commonName, "Certificate common name", 256);
  const now = timestamp(
    input.now instanceof Date ? input.now.getTime() : (input.now ?? Date.now()),
    "Certificate creation time"
  );
  const pair = await promisify(generateKeyPair)("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const privateKey = forge.pki.privateKeyFromPem(pair.privateKey);
  const cert = forge.pki.createCertificate();
  cert.publicKey = forge.pki.publicKeyFromPem(pair.publicKey);
  cert.serialNumber = `01${randomBytes(15).toString("hex")}`;
  cert.validity.notBefore = new Date(Math.max(0, now - 60_000));
  cert.validity.notAfter = new Date(now + 365 * 24 * 60 * 60 * 1000);
  cert.setSubject([{ name: "commonName", value: commonName }]);
  cert.setIssuer(cert.subject.attributes);
  cert.setExtensions([
    { name: "basicConstraints", cA: false },
    { name: "keyUsage", digitalSignature: true, nonRepudiation: true },
  ]);
  cert.sign(privateKey, forge.md.sha256.create());
  const passphrase = randomBytes(32).toString("base64url");
  const p12 = Buffer.from(
    forge.asn1
      .toDer(
        forge.pkcs12.toPkcs12Asn1(privateKey, [cert], passphrase, {
          algorithm: "aes256",
        })
      )
      .getBytes(),
    "binary"
  );
  const certificatePem = forge.pki.certificateToPem(cert);
  return {
    p12,
    passphrase,
    certificatePem,
    fingerprint: sha(new X509Certificate(certificatePem).raw),
    expiresAt: cert.validity.notAfter.getTime(),
  };
}

function checkKey(input: AvowCompletionInput): string {
  try {
    if (
      !input.p12.length ||
      input.p12.length > 1024 * 1024 ||
      input.passphrase.length > 1024
    )
      throw new Error("key size");
    const p12 = forge.pkcs12.pkcs12FromAsn1(
      forge.asn1.fromDer(Buffer.from(input.p12).toString("binary")),
      true,
      input.passphrase
    );
    const keys =
      p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[
        forge.pki.oids.pkcs8ShroudedKeyBag
      ] ?? [];
    const certs =
      p12.getBags({ bagType: forge.pki.oids.certBag })[
        forge.pki.oids.certBag
      ] ?? [];
    if (keys.length !== 1 || !keys[0].key)
      throw new Error("one private key required");
    const key = keys[0].key as forge.pki.rsa.PrivateKey;
    if (key.n.bitLength() < 2048) throw new Error("RSA2048 required");
    const matching = certs.filter(bag => {
      const publicKey = bag.cert?.publicKey as
        | forge.pki.rsa.PublicKey
        | undefined;
      return (
        publicKey?.n &&
        key.n.compareTo(publicKey.n) === 0 &&
        key.e.compareTo(publicKey.e) === 0
      );
    });
    if (matching.length !== 1 || !matching[0].cert)
      throw new Error("ambiguous certificate");
    const cert = matching[0].cert;
    const actual = Buffer.from(
      forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes(),
      "binary"
    );
    const expected = new X509Certificate(input.certificatePem);
    if (
      !actual.equals(expected.raw) ||
      input.completedAt < cert.validity.notBefore.getTime() ||
      input.completedAt > cert.validity.notAfter.getTime()
    )
      throw new Error("certificate mismatch or expired");
    const usage = cert.getExtension("keyUsage") as {
      digitalSignature?: boolean;
    } | null;
    if (usage && !usage.digitalSignature)
      throw new Error("digitalSignature usage required");
    // checkIssued() also applies CA/keyCertSign policy; a self-issued end-entity
    // document-signing certificate deliberately is NOT a certification authority.
    if (
      input.trust === "self-issued" &&
      (expected.subject !== expected.issuer ||
        !expected.verify(expected.publicKey))
    )
      throw new Error("not self issued");
    return sha(actual);
  } catch {
    return fail(
      "The supplied P12, passphrase and certificate must match one valid RSA2048+ signing key. No seal was produced."
    );
  }
}

// Only a bounded, non-interlaced, 8-bit RGB/RGBA PNG is accepted. Parse chunk
// lengths/CRCs, bound inflation, validate scanlines, and disallow ancillary data,
// animation, SVG, URLs, polyglots and trailing bytes before pdf-lib sees it.
function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index++) {
    crc ^= bytes[index];
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function signaturePng(value: string): Buffer {
  const prefix = "data:image/png;base64,";
  if (
    !value.startsWith(prefix) ||
    value.length > prefix.length + Math.ceil(MAX_PNG_BYTES / 3) * 4
  )
    fail("Signature image must be a PNG data URL of at most 256 KiB.");
  const encoded = value.slice(prefix.length);
  if (
    !encoded ||
    encoded.length % 4 !== 0 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
      encoded
    )
  )
    fail("Invalid signature PNG base64.");
  const png = Buffer.from(encoded, "base64");
  if (
    png.length > MAX_PNG_BYTES ||
    png.toString("base64") !== encoded ||
    !png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    fail("Invalid signature PNG bytes.");
  let offset = 8,
    width = 0,
    height = 0,
    channels = 0,
    ended = false,
    dataEnded = false;
  const data: Buffer[] = [];
  while (offset < png.length) {
    if (offset + 12 > png.length) fail("Truncated signature PNG.");
    const length = png.readUInt32BE(offset),
      type = png.toString("ascii", offset + 4, offset + 8),
      end = offset + 12 + length;
    if (
      end > png.length ||
      crc32(png.subarray(offset + 4, end - 4)) !== png.readUInt32BE(end - 4)
    )
      fail("Invalid signature PNG chunk or CRC.");
    const chunk = png.subarray(offset + 8, end - 4);
    if (type === "IHDR" && offset === 8 && length === 13) {
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      channels = chunk[9] === 6 ? 4 : chunk[9] === 2 ? 3 : 0;
      if (
        !width ||
        !height ||
        width > 2048 ||
        height > 512 ||
        width * height > 1_000_000 ||
        !channels ||
        chunk[8] !== 8 ||
        chunk[10] !== 0 ||
        chunk[11] !== 0 ||
        chunk[12] !== 0
      )
        fail(
          "Signature PNG must be non-interlaced 8-bit RGB/RGBA, at most 2048 × 512 and one megapixel."
        );
    } else if (type === "IDAT" && width && !dataEnded) data.push(chunk);
    else if (
      type === "IEND" &&
      length === 0 &&
      data.length &&
      end === png.length
    ) {
      ended = true;
      dataEnded = true;
    } else fail("Unsupported signature PNG chunk, animation or trailing data.");
    offset = end;
  }
  if (!ended) fail("Signature PNG has no valid end.");
  const expected = (width * channels + 1) * height;
  let raw: Buffer;
  try {
    const compressed = Buffer.concat(data);
    const result = inflateSync(compressed, {
      maxOutputLength: expected,
      info: true,
    }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } };
    raw = result.buffer;
    if (result.engine.bytesWritten !== compressed.length)
      fail("Trailing compressed PNG data.");
  } catch {
    return fail("Signature PNG image data is invalid or oversized.");
  }
  if (raw.length !== expected) fail("Invalid signature PNG scanline size.");
  for (let row = 0; row < height; row++)
    if (raw[row * (width * channels + 1)] > 4)
      fail("Invalid signature PNG scanline filter.");
  return png;
}

function supported(font: PDFFont, value: string) {
  try {
    font.encodeText(value);
  } catch {
    fail(
      "A value contains characters unsupported by the built-in PDF font. Supply a reviewed supported spelling; characters are never silently replaced."
    );
  }
}
function textWidth(font: PDFFont, value: string, size: number) {
  // StandardFonts.widthOfTextAtSize includes pair kerning, while drawText's Tj
  // operator does not apply it. Sum glyph advances to avoid under-measuring.
  return Array.from(value).reduce(
    (width, char) => width + font.widthOfTextAtSize(char, size),
    0
  );
}
function wrap(
  font: PDFFont,
  value: string,
  size: number,
  width: number,
  preferWords = false
): string[] {
  supported(font, value.replace(/[\r\n]/g, ""));
  if (width <= 0) fail("Field has no usable text width.");
  const lines: string[] = [];
  for (const paragraph of value.replace(/\r\n?/g, "\n").split("\n")) {
    let line = "";
    // Character wrapping also handles long source/receipt digests without overlap.
    for (const char of paragraph) {
      if (textWidth(font, char, size) > width)
        fail("Field is too narrow for its text.");
      if (textWidth(font, line + char, size) > width) {
        const boundary = preferWords ? line.lastIndexOf(" ") : -1;
        if (boundary > 0) {
          lines.push(line.slice(0, boundary));
          line = line.slice(boundary + 1) + char;
        } else {
          lines.push(line);
          line = char;
        }
      } else line += char;
    }
    lines.push(line);
  }
  return lines;
}
type Bounds = { x: number; y: number; width: number; height: number };
function bounds(page: PDFPage, field: AvowField): Bounds {
  const crop = page.getCropBox();
  return {
    x: crop.x + (crop.width * field.x) / 100,
    y: crop.y + (crop.height * (100 - field.y - field.height)) / 100,
    width: (crop.width * field.width) / 100,
    height: (crop.height * field.height) / 100,
  };
}
function renderLines(
  page: PDFPage,
  font: PDFFont,
  lines: string[],
  box: Bounds,
  size: number,
  startOffset = 0
) {
  const leading = size * 1.25;
  if (startOffset + lines.length * leading > box.height - PAD * 2 + 0.001)
    fail(
      `Field text overflows its bounds (needs ${Math.ceil(startOffset + lines.length * leading + PAD * 2)} pt height). Enlarge the field; nothing was clipped or overlapped.`
    );
  const ascender = font.heightAtSize(size, { descender: false });
  lines.forEach((line, index) =>
    page.drawText(line, {
      x: box.x + PAD,
      y: box.y + box.height - PAD - startOffset - ascender - index * leading,
      font,
      size,
      color: rgb(0, 0, 0),
    })
  );
}
/** Coordinates only: no SVG parser, URL fetch, upload or caller-supplied PDF
 * operators. The padded ink box keeps even edge strokes inside frozen bounds. */
function renderDrawnSignature(
  page: PDFPage,
  drawing: AvowDrawnSignature,
  box: Bounds
) {
  const thickness = Math.min(0.8, Math.max(0.35, box.height / 18));
  const inset = thickness / 2 + 0.25;
  const width = box.width - 2 * inset,
    height = box.height - 2 * inset;
  if (width <= 0 || height <= 0)
    fail("Drawn signature has no usable ink area.");
  const { minX, minY, maxX, maxY } = drawing.bounds;
  const inkWidth = (maxX - minX) * AVOW_DRAWN_ASPECT,
    inkHeight = maxY - minY;
  const scale = Math.min(
    inkWidth ? width / inkWidth : Infinity,
    inkHeight ? height / inkHeight : Infinity
  );
  const x = box.x + inset + (width - inkWidth * scale) / 2;
  const y = box.y + inset + (height - inkHeight * scale) / 2;
  const transform = ([px, py]: [number, number]) => ({
    x: x + (px - minX) * AVOW_DRAWN_ASPECT * scale,
    y: y + (maxY - py) * scale,
  });
  for (const path of drawing.paths)
    for (let index = 1; index < path.length; index++) {
      page.drawLine({
        start: transform(path[index - 1]),
        end: transform(path[index]),
        thickness,
        color: rgb(0, 0, 0),
      });
    }
}
type SignatureLayout = {
  metadataSize: number;
  metadataWidth: number;
  metadataLeading: number;
  idFont: PDFFont;
  nameFont: PDFFont;
  nameSize: number;
  nameLines: string[];
  nameLeading: number;
  leftWidth: number;
  availableHeight: number;
  drawingHeight: number;
};

/** Plan before emitting any marks. The first candidate is the historical layout,
 * including its font sizes, spacing and coordinates. Compact candidates change
 * only the derived appearance, never the frozen rectangle, source or evidence.
 * Times-Roman is a native readable alternative, not horizontal text scaling.
 * Courier bounds the width of arbitrary ID glyphs without dropping characters.
 */
async function signatureLayout(
  doc: PDFDocument,
  font: PDFFont,
  metadata: string[],
  names: string,
  box: Bounds,
  drawing: boolean,
  image: boolean,
  fieldId: string,
  accept?: (layout: SignatureLayout) => boolean
): Promise<SignatureLayout> {
  const inset = 0.5;
  metadata.forEach(line => supported(font, line));
  supported(font, names.replace(/[\r\n]/g, ""));
  const availableHeight = box.height - inset * 2 - (image ? 16 : 0);
  const candidate = (
    metadataSize: number,
    metadataLeading: number,
    idFont: PDFFont,
    nameFont: PDFFont,
    nameGap: number,
    columnAllowance = 2
  ): SignatureLayout | undefined => {
    const metadataWidth = Math.max(
      ...metadata.map((line, index) =>
        textWidth(index === 2 ? idFont : font, line, metadataSize)
      )
    );
    // Both outer insets are 0.5 pt. An allowance of 2 preserves the old 1 pt
    // column gutter; compact candidates retain a positive 0.5 pt gutter.
    const leftWidth = box.width - metadataWidth - columnAllowance;
    if (
      leftWidth < 40 ||
      Math.max(
        font.heightAtSize(metadataSize),
        idFont.heightAtSize(metadataSize)
      ) +
        2 * metadataLeading +
        inset * 2 >
        box.height + 0.001
    )
      return;
    for (let nameSize = 10; nameSize >= MIN_FONT; nameSize--) {
      const nameLines = wrap(nameFont, names, nameSize, leftWidth);
      const nameHeight =
        nameLines.length * nameFont.heightAtSize(nameSize) +
        (nameLines.length - 1) * nameGap;
      if (nameHeight > availableHeight + 0.001) continue;
      const drawingHeight = drawing
        ? Math.min(24, availableHeight - nameHeight - 1)
        : 0;
      if (drawing && drawingHeight < 4) continue;
      const layout = {
        metadataSize,
        metadataWidth,
        metadataLeading,
        idFont,
        nameFont,
        nameSize,
        nameLines,
        nameLeading: nameFont.heightAtSize(nameSize) + nameGap,
        leftWidth,
        availableHeight,
        drawingHeight,
      };
      if (!accept || accept(layout)) return layout;
    }
  };
  const legacy = candidate(5, 4.9, font, font, 1);
  if (legacy) return legacy;
  // Legacy PNGs keep their historical reserved image area. Do not squeeze or
  // reinterpret retained image evidence to make an otherwise invalid field fit.
  if (!image) {
    const compact = await doc.embedFont(StandardFonts.TimesRoman);
    const id = await doc.embedFont(StandardFonts.Courier);
    for (const metadataSize of [5, 4.75, 4.5, 4.25, 4]) {
      for (const idFont of [font, id]) {
        for (const nameFont of [font, compact]) {
          for (const gap of [1, 0.25]) {
            const layout = candidate(
              metadataSize,
              metadataSize * 0.98,
              idFont,
              nameFont,
              gap,
              1.5
            );
            if (layout) return layout;
          }
        }
      }
    }
  }
  return fail(
    `Signature ${fieldId} does not fit the full signer/adopted name at 8 pt${drawing ? " and drawing" : ""}, full AvowPrint ID and metadata at 4 pt minimum. Enlarge the field width/height; nothing was clipped or truncated.`
  );
}

async function renderFields(
  doc: PDFDocument,
  font: PDFFont,
  input: AvowCompletionInput
) {
  for (const field of input.fields) {
    const page = doc.getPage(field.page - 1),
      box = bounds(page, field);
    const signer = input.recipients.find(r => r.id === field.recipientId)!;
    const submission = input.submissions.find(
      s => s.recipientId === field.recipientId
    )!;
    const value = submission.values[field.id];
    if (value === undefined || value === "") continue;
    if (field.type === "checkbox") {
      const size = Math.min(12, box.width - PAD * 2, box.height - PAD * 2);
      if (size < MIN_FONT)
        fail(`Checkbox ${field.id} is too small (minimum 11 × 11 pt).`);
      const x = box.x + PAD,
        y = box.y + PAD;
      page.drawRectangle({
        x,
        y,
        width: size,
        height: size,
        borderWidth: 0.7,
        borderColor: rgb(0, 0, 0),
      });
      if (value === true) {
        page.drawLine({
          start: { x: x + 2, y: y + 2 },
          end: { x: x + size - 2, y: y + size - 2 },
          thickness: 1,
        });
        page.drawLine({
          start: { x: x + 2, y: y + size - 2 },
          end: { x: x + size - 2, y: y + 2 },
          thickness: 1,
        });
      }
    } else if (field.type === "signature") {
      if (input.signatureAppearance === "compact-v2") {
        const issue = getAvowSignatureSizeIssue(field, page.getCropBox());
        if (issue) fail(`Signature ${field.id}: ${issue}`);
        const mark = value as string;
        if (isAvowDrawnSignature(mark)) {
          // The full field is available to ink; the same uniform fit and stroke
          // inset keep all vector edges inside the frozen rectangle.
          renderDrawnSignature(page, parseAvowDrawnSignature(mark), box);
        } else {
          if (mark.startsWith("data:"))
            fail("Retained PNG signatures require their historical appearance policy, not compact-v2.");
          const plan = planAvowCompactTypedSignature({ value: mark, width: box.width, height: box.height, fieldId: field.id });
          page.drawText(mark, {
            x: box.x + plan.x,
            y: box.y + plan.y,
            font: await embedAvowTypedSignatureFont(doc),
            size: plan.size,
            color: rgb(0, 0, 0),
          });
        }
        continue;
      }
      if (
        box.width < AVOW_SIGNATURE_MIN_WIDTH_PT - 0.001 ||
        box.height < AVOW_SIGNATURE_MIN_HEIGHT_PT - 0.001
      )
        fail(
          `Signature ${field.id} needs at least 150 × 15.5 pt, and more space for long names/IDs or drawings.`
        );
      const string = value as string;
      const drawing = isAvowDrawnSignature(string)
        ? parseAvowDrawnSignature(string)
        : undefined;
      // Retained legacy PNG evidence remains renderable; public submissions only
      // accept typed names or the bounded vector format, never image uploads.
      const image = string.startsWith("data:")
        ? await doc.embedPng(signaturePng(string))
        : undefined;
      const metadata = [
        "Electronically signed via AvowPrint",
        utc(submission.signedAt),
        `ID: ${input.avowId}`,
      ];
      const names =
        image || drawing || string === signer.name
          ? signer.name
          : `${string}\n${signer.name}`;
      let layout = await signatureLayout(
        doc,
        font,
        metadata,
        names,
        box,
        !!drawing,
        !!image,
        field.id
      );
      // Keep the historical capacity/character guard above. This new appearance
      // only styles the adopted typed name, not a differing authoritative identity
      // or any metadata, drawn vectors, retained PNGs, source bytes or evidence.
      let typed: AvowTypedSignatureAppearance | undefined;
      if (!drawing && !image) {
        const measure = createAvowTypedSignatureMeasurer();
        layout = await signatureLayout(
          doc,
          font,
          metadata,
          names,
          box,
          false,
          false,
          field.id,
          candidate => {
            typed = planAvowTypedSignatureAppearance({
              value: string,
              identity: signer.name,
              identityFont: candidate.nameFont,
              identityMaxSize: candidate.nameSize,
              width: candidate.leftWidth,
              height: box.height,
              wrapIdentity: size =>
                wrap(
                  candidate.nameFont,
                  signer.name,
                  size,
                  candidate.leftWidth
                ),
              fieldId: field.id,
              measure,
            });
            return !!typed;
          }
        );
      }
      const scriptFont = typed
        ? await embedAvowTypedSignatureFont(doc)
        : undefined;
      const {
        metadataSize,
        metadataWidth,
        metadataLeading,
        idFont,
        nameFont,
        nameSize,
        nameLines,
        nameLeading,
        leftWidth,
        availableHeight,
        drawingHeight,
      } = layout;
      const inset = 0.5;
      const metadataX = box.x + box.width - metadataWidth - inset;
      metadata.forEach((line, index) => {
        const chosen = index === 2 ? idFont : font;
        page.drawText(line, {
          x: metadataX,
          y:
            box.y +
            box.height -
            inset -
            chosen.heightAtSize(metadataSize, { descender: false }) -
            index * metadataLeading,
          font: chosen,
          size: metadataSize,
        });
      });
      const nameTop =
        box.y + availableHeight + inset - (drawing ? drawingHeight + 1 : 0);
      if (typed && scriptFont) {
        let top = box.y + box.height - 0.25;
        for (const line of typed.scriptLines) {
          page.drawText(line.value, {
            x: box.x + inset - line.metrics.minX * typed.scriptSize,
            y: top - line.metrics.maxY * typed.scriptSize,
            font: scriptFont,
            size: typed.scriptSize,
          });
          top -= line.metrics.height * typed.scriptSize + 0.25;
        }
        for (const line of typed.identityLines) {
          page.drawText(line, {
            x: box.x + inset,
            y:
              top -
              nameFont.heightAtSize(typed.identitySize, { descender: false }),
            font: nameFont,
            size: typed.identitySize,
          });
          top -= nameFont.heightAtSize(typed.identitySize) + 0.25;
        }
      } else {
        nameLines.forEach((line, index) =>
          page.drawText(line, {
            x: box.x + inset,
            y:
              nameTop -
              nameFont.heightAtSize(nameSize, { descender: false }) -
              index * nameLeading,
            font: nameFont,
            size: nameSize,
          })
        );
      }
      if (drawing)
        renderDrawnSignature(page, drawing, {
          x: box.x + inset,
          y: box.y + box.height - inset - drawingHeight,
          width: leftWidth - inset,
          height: drawingHeight,
        });
      if (image) {
        const scale = Math.min(leftWidth / image.width, 14 / image.height);
        page.drawImage(image, {
          x: box.x + inset,
          y: box.y + box.height - inset - image.height * scale,
          width: image.width * scale,
          height: image.height * scale,
        });
      }
    } else {
      const string = value as string;
      let size = 11,
        lines = wrap(font, string, size, box.width - 2 * PAD);
      while (
        size > MIN_FONT &&
        lines.length * size * 1.25 > box.height - 2 * PAD
      ) {
        size--;
        lines = wrap(font, string, size, box.width - 2 * PAD);
      }
      renderLines(page, font, lines, box, size);
    }
  }
}

async function addCertificate(
  doc: PDFDocument,
  font: PDFFont,
  bold: PDFFont,
  input: AvowCompletionInput,
  fingerprint: string
) {
  // Exact official email/UI wordmark, bundled locally. Embed once and reuse on
  // overflow pages; never fetch a brand asset while assembling immutable evidence.
  const wordmark = await doc.embedPng(
    Buffer.from(AVOWPRINT_WORDMARK_PNG_BASE64, "base64")
  );
  const logo = wordmark.scale(170 / wordmark.width);
  const navy = rgb(20 / 255, 45 / 255, 78 / 255);
  const certificatePages: PDFPage[] = [];
  let page: PDFPage,
    y = 0;
  const newPage = () => {
    if (doc.getPageCount() >= AVOW_SEAL_MAX_PAGES)
      fail("Completed PDF including the certificate exceeds 250 pages.");
    page = doc.addPage([612, 792]);
    certificatePages.push(page);
    y = 714;
    page.drawImage(wordmark, {
      x: 42,
      y: 742,
      width: logo.width,
      height: logo.height,
    });
    const heading = "Certificate of Completion";
    page.drawText(heading, {
      x: 570 - textWidth(bold, heading, 16),
      y: 750,
      font: bold,
      size: 16,
      color: navy,
    });
    page.drawText("by Whip", {
      x: 42,
      y: 731,
      font,
      size: 8,
      color: rgb(100 / 255, 116 / 255, 139 / 255),
    });
    page.drawRectangle({
      x: 42,
      y: 725,
      width: 528,
      height: 0.75,
      color: rgb(219 / 255, 227 / 255, 237 / 255),
    });
    page.drawRectangle({
      x: 42,
      y: 725,
      width: 34,
      height: 1.5,
      color: navy,
    });
  };
  newPage();
  const paragraph = (value: string, heading = false) => {
    const chosen = heading ? bold : font,
      size = heading ? 11 : 9,
      leading = heading ? 15 : 12;
    // Reserve 6 pt for reader/font metric differences at the right margin.
    for (const line of wrap(chosen, value, size, 522, true)) {
      if (y - leading < 48) newPage();
      page.drawText(line, { x: 42, y, font: chosen, size });
      y -= leading;
    }
    y -= 5;
  };
  paragraph(`AvowPrint ID: ${input.avowId}`);
  paragraph(`Title: ${input.title}`);
  paragraph(`Completed: ${utc(input.completedAt)}`);
  paragraph(`Frozen original SHA-256: ${input.sourceSha256.toLowerCase()}`);
  if (input.signatureAppearance === "compact-v2") {
    paragraph("Signature appearance: compact-v2 (mark-only fields; complete signing details below).");
    paragraph("Electronic-record consent", true);
    if (input.consent) {
      paragraph(`Consent version: ${input.consent.version}`);
      paragraph(`Consent disclosure: ${input.consent.text}`);
      paragraph(`Consent disclosure SHA-256: ${input.consent.sha256}`);
    } else paragraph("Upstream consent disclosure: unavailable; no disclosure wording inferred.");
  }
  paragraph("Seal and identity limitations", true);
  paragraph(
    "The visible human signatures are electronic signature records, not individual PKI certificates. One organizational PKCS7 seal covers the assembled document and every page of this completion certificate. The retained frozen original and immutable signer submissions are held separately upstream; this completed PDF is a derived artifact."
  );
  paragraph(
    "Authentication method/result: email-link access only. Access to a recipient email link does not independently prove legal identity. Missing authentication, consent, IP or timezone data is explicitly marked unavailable, not inferred."
  );
  paragraph(`Seal certificate SHA-256 fingerprint: ${fingerprint}`);
  paragraph(
    input.trust === "self-issued"
      ? "Trust: self-issued organizational certificate. It is not publicly trusted or independently identity-validated; PDF readers may report unknown/untrusted issuer. Cryptographic integrity is distinct from trust in the signer."
      : "Trust: organization-configured certificate. This setting is not a claim of public trust or independent identity validation; relying parties must validate its issuer chain and trust policy."
  );
  paragraph(
    "Times are recorded in UTC. The seal time is application-supplied, not an independently trusted timestamp. No TSA, revocation status or long-term validation evidence is asserted. No changes may be made after this final seal."
  );
  for (const recipient of input.recipients) {
    paragraph(`Recipient: ${recipient.name}`, true);
    paragraph(`Recipient ID: ${recipient.id} | Role: ${recipient.role}`);
    paragraph(`Email: ${recipient.email}`);
    if (recipient.role === "cc") {
      paragraph(
        "Copy-only recipient; no human signature or authentication result asserted."
      );
      continue;
    }
    paragraph(
      "Authentication: email-link access only; independent legal identity proof: not performed."
    );
    paragraph(
      `Authenticated: ${recipient.authenticatedAt === undefined ? "unavailable" : utc(recipient.authenticatedAt)}`
    );
    paragraph(
      `Consent recorded: ${recipient.consentedAt === undefined ? "unavailable" : utc(recipient.consentedAt)}`
    );
    const submission = input.submissions.find(
      s => s.recipientId === recipient.id
    )!;
    paragraph(`Signed: ${utc(submission.signedAt)}`);
    paragraph(
      `Available IP: ${recipient.ip || "unavailable"} | Reported timezone: ${recipient.timeZone || "unavailable"}`
    );
    paragraph(
      `Immutable submission receipt SHA-256: ${submission.receiptSha256.toLowerCase()}`
    );
    paragraph(
      `Completed fields: ${input.fields
        .filter(f => f.recipientId === recipient.id)
        .map(f => f.id)
        .join(", ")}`
    );
    if (input.signatureAppearance === "compact-v2") {
      for (const field of input.fields.filter(f => f.recipientId === recipient.id && f.type === "signature")) {
        paragraph(`Signature field: ${field.id} | Page: ${field.page}`, true);
        paragraph(`Frozen rectangle (% of page CropBox, top-left origin): x=${field.x}, y=${field.y}, width=${field.width}, height=${field.height}`);
        const value = submission.values[field.id];
        if (typeof value !== "string" || !value) {
          paragraph("Optional signature field: not applied.");
          continue;
        }
        paragraph(`Signed: ${utc(submission.signedAt)}`);
        if (isAvowDrawnSignature(value)) {
          paragraph("Adopted mark kind: hand-drawn vector ink.");
          paragraph(`Retained drawn mark SHA-256: ${sha(Buffer.from(value))}`);
        } else {
          paragraph("Adopted mark kind: typed signature.");
          paragraph(`Complete adopted typed mark: ${value}`);
        }
      }
    }
  }
  paragraph("Recorded event history (UTC)", true);
  if (!input.events.length) paragraph("No upstream events supplied.");
  for (const event of [...input.events].sort(
    (a, b) => a.occurredAt - b.occurredAt
  ))
    paragraph(
      `${utc(event.occurredAt)} | ${event.type} | ${event.description}`
    );
  certificatePages.forEach((p, index) => {
    p.drawText(
      `Completion certificate ${index + 1} of ${certificatePages.length}`,
      { x: 42, y: 25, font, size: 8 }
    );
    const label = `AvowPrint ID: ${input.avowId}`;
    // Long IDs are in the body already. Do not let a footer overlap the counter.
    if (textWidth(font, label, 8) <= 280)
      p.drawText(label, { x: 290, y: 25, font, size: 8 });
  });
  return certificatePages[0];
}

/** Read-only layout reservation before NEW near-limit signing requests. Uses the
 * exact native certificate renderer, but never renders signatures, seals, stores
 * evidence or modifies a frozen PDF. Reserve a conservative routine event budget
 * and one extra continuation page; repeated later administrative history remains
 * subject to the existing final 250-page limit. */
export async function reserveAvowCompletionPages(input: Pick<AvowCompletionInput, "avowId" | "title" | "recipients" | "fields" | "signatureAppearance" | "consent">): Promise<number> {
  assertAvowSignatureAppearance(input.signatureAppearance);
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const at = Date.UTC(2026, 0, 1);
  const recipients = input.recipients.map(recipient => ({ ...recipient, authenticatedAt: at, consentedAt: at, signedAt: at, ip: "W".repeat(80), timeZone: "W".repeat(80) }));
  const preview: AvowCompletionInput = {
    original: new Uint8Array(), avowId: input.avowId, title: input.title,
    sourceSha256: "f".repeat(64), completedAt: at, recipients,
    fields: input.fields.map(field => ({ ...field })),
    signatureAppearance: input.signatureAppearance,
    consent: input.consent ? { ...input.consent } : undefined,
    submissions: recipients.filter(recipient => recipient.role === "signer").map(recipient => ({
      recipientId: recipient.id,
      // Unknown future marks must NOT be budgeted as empty. Sixteen wide-word
      // lines conservatively exceed a 256-character mark's advances AND worst
      // word-wrap overhead at 9 pt, and also cover the shorter drawn hash record.
      values: input.signatureAppearance === "compact-v2" ? Object.fromEntries(input.fields
        .filter(field => field.recipientId === recipient.id && field.type === "signature")
        .map(field => [field.id, ("W".repeat(40) + " ").repeat(16)])) : {},
      signedAt: at, receiptSha256: "f".repeat(64),
    })),
    // Bounded layout budget only, not actual audit events or signing records.
    events: recipients.flatMap(() => Array.from({ length: 12 }, () => ({ type: "recipient_signing_event", occurredAt: at, description: "W".repeat(400) }))),
    p12: new Uint8Array(), passphrase: "", certificatePem: "", trust: "self-issued",
  };
  await addCertificate(doc, font, bold, preview, "f".repeat(64));
  return doc.getPageCount() + 1;
}

function validateRecords(input: AvowCompletionInput, doc: PDFDocument) {
  assertAvowSignatureAppearance(input.signatureAppearance);
  text(input.avowId, "AvowPrint ID", 128);
  text(input.title, "Title", 1000);
  timestamp(input.completedAt, "Completion time");
  if (
    sha(input.original) !== digest(input.sourceSha256, "Frozen original hash")
  )
    fail("Frozen original does not match sourceSha256.");
  if (!["self-issued", "organization-configured"].includes(input.trust))
    fail("Unknown certificate trust setting.");
  if (
    input.recipients.length < 1 ||
    input.recipients.length > 30 ||
    input.fields.length > 200 ||
    input.events.length > 5000
  )
    fail("Record limits exceeded (30 recipients, 200 fields, 5000 events).");
  const recipients = new Map<string, AvowCompletionRecipient>();
  for (const r of input.recipients) {
    text(r.id, "Recipient ID", 80);
    text(r.name, "Recipient name", 256);
    text(r.email, "Recipient email", 320);
    if (
      recipients.has(r.id) ||
      !["signer", "cc"].includes(r.role) ||
      !["email", "email-link"].includes(r.authentication)
    )
      fail("Duplicate recipient or unsupported role/authentication method.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email))
      fail("Invalid recipient email.");
    for (const key of ["authenticatedAt", "consentedAt", "signedAt"] as const)
      if (r[key] !== undefined && timestamp(r[key]!, key) > input.completedAt)
        fail("Recipient evidence occurs after completion.");
    if (
      r.authenticatedAt !== undefined &&
      r.consentedAt !== undefined &&
      r.authenticatedAt > r.consentedAt
    )
      fail("Consent precedes authentication.");
    if (r.ip) text(r.ip, "IP address", 80);
    if (r.timeZone) text(r.timeZone, "Reported timezone", 80);
    recipients.set(r.id, r);
  }
  const signers = input.recipients.filter(r => r.role === "signer");
  if (!signers.length || input.submissions.length !== signers.length)
    fail("Exactly one completed immutable submission is required per signer.");
  const submissions = new Map<
    string,
    AvowCompletionInput["submissions"][number]
  >();
  for (const s of input.submissions) {
    const recipient = recipients.get(s.recipientId);
    if (!recipient) throw new Error("AvowPrint: Unknown submission recipient.");
    if (recipient.role !== "signer" || submissions.has(s.recipientId))
      fail("Submission recipient is copy-only or duplicated.");
    timestamp(s.signedAt, "Submission time");
    digest(s.receiptSha256, "Receipt hash");
    if (
      s.signedAt > input.completedAt ||
      (recipient.signedAt !== undefined && recipient.signedAt !== s.signedAt) ||
      (recipient.consentedAt !== undefined &&
        recipient.consentedAt > s.signedAt) ||
      (recipient.authenticatedAt !== undefined &&
        recipient.authenticatedAt > s.signedAt)
    )
      fail("Submission/evidence timestamps are inconsistent.");
    submissions.set(s.recipientId, s);
  }
  const ids = new Set<string>();
  for (let i = 0; i < input.fields.length; i++) {
    const field = fieldSchema.parse(input.fields[i]);
    if (
      ids.has(field.id) ||
      recipients.get(field.recipientId)?.role !== "signer" ||
      field.page > doc.getPageCount() ||
      field.x + field.width > 100 ||
      field.y + field.height > 100
    )
      fail("Duplicate, unassigned or out-of-page field.");
    ids.add(field.id);
    const box = bounds(doc.getPage(field.page - 1), field);
    for (const earlier of input.fields
      .slice(0, i)
      .filter(f => f.page === field.page)) {
      const other = bounds(doc.getPage(field.page - 1), earlier);
      if (
        box.x < other.x + other.width - 0.001 &&
        box.x + box.width > other.x + 0.001 &&
        box.y < other.y + other.height - 0.001 &&
        box.y + box.height > other.y + 0.001
      )
        fail(
          "Configured field bounds overlap. Move fields before collecting signatures."
        );
    }
    const submission = submissions.get(field.recipientId)!;
    const value = Object.hasOwn(submission.values, field.id)
      ? submission.values[field.id]
      : undefined;
    if (
      field.required &&
      (value === undefined ||
        value === "" ||
        (field.type === "checkbox" && value !== true))
    )
      fail(`Required field ${field.id} is incomplete.`);
    if (value !== undefined) {
      if (field.type === "checkbox") {
        if (typeof value !== "boolean")
          fail("Checkbox values must be booleans.");
      } else {
        if (typeof value !== "string")
          fail("Text/signature field values must be strings.");
        const string = value as string;
        text(
          string,
          "Field value",
          string.startsWith("data:") ? 360000 : 12000,
          !field.required
        );
        if (field.type === "signature" && string) {
          if (isAvowDrawnSignature(string)) parseAvowDrawnSignature(string);
          else if (string.startsWith("data:")) signaturePng(string);
          else if (
            /^(?:https?:|\/\/|<svg|<img|file:|blob:)/i.test(string.trim())
          )
            fail(
              "Signature must be a typed name or strictly validated PNG data URL; remote images/SVG are forbidden."
            );
          else if (string.length > 256 || !TYPED_NAME.test(string))
            fail(
              "A typed signature must be a name of at most 256 characters, not encoded image/markup data."
            );
        } else if (string.startsWith("data:"))
          fail("Images are only allowed in signature fields.");
        else if (isAvowDrawnSignature(string))
          fail("Drawn signatures are only allowed in signature fields.");
        if (
          field.type === "date" &&
          string &&
          (!/^\d{4}-\d{2}-\d{2}$/.test(string) ||
            !Number.isFinite(Date.parse(`${string}T00:00:00Z`)) ||
            new Date(`${string}T00:00:00Z`).toISOString().slice(0, 10) !==
              string)
        )
          fail("Date field must be a valid YYYY-MM-DD date.");
      }
    }
  }
  for (const signer of signers) {
    if (
      !input.fields.some(
        f => f.recipientId === signer.id && f.type === "signature" && f.required
      )
    )
      fail("Each signer needs a completed required signature field.");
    for (const key of Object.keys(submissions.get(signer.id)!.values))
      if (!input.fields.some(f => f.id === key && f.recipientId === signer.id))
        fail("Submission contains unknown or another signer's fields.");
  }
  for (const event of input.events) {
    text(event.type, "Event type", 100);
    text(event.description, "Event description", 4000, true);
    if (timestamp(event.occurredAt, "Event time") > input.completedAt)
      fail("Event occurs after completion.");
    if (
      /https?:\/\/\S+|\b(?:token|passphrase|password|secret|authorization|bearer)\s*[:=]\s*\S+/i.test(
        event.description
      )
    )
      fail("Event descriptions must omit URLs and credentials/tokens.");
  }
}

/**
 * Exact pre-commit appearance check for ONE recipient. The lifecycle must call
 * this with its frozen original/fields/ID and proposed values BEFORE retaining
 * the immutable submission. No keys, storage or network access are involved.
 * It uses the same frozen appearance policy/planner as final assembly. Missing
 * policy preserves the historical 8 pt/inline-metadata and PNG capacity guards;
 * compact-v2 fits only complete ink at >=6 pt and checks readable certificate
 * records too. Reject at submit, never after retaining an impossible mark.
 */
export async function validateAvowFieldValues(raw: {
  original: Uint8Array;
  avowId: string;
  signatureAppearance?: AvowSignatureAppearance;
  consent?: AvowCompletionInput["consent"];
  recipient: AvowCompletionRecipient;
  fields: AvowField[];
  values: Record<string, string | boolean>;
  signedAt: number;
}): Promise<void> {
  if (
    !(raw.original instanceof Uint8Array) ||
    raw.original.length > AVOW_SEAL_MAX_BYTES
  )
    fail("Original PDF exceeds 150 MB or is not a byte array.");
  const original = Buffer.from(raw.original);
  const recipient = { ...raw.recipient };
  const fields = raw.fields
    .filter(field => field.recipientId === recipient.id)
    .map(field => ({ ...field }));
  const input: AvowCompletionInput = {
    original,
    avowId: raw.avowId,
    signatureAppearance: raw.signatureAppearance,
    consent: raw.consent ? { ...raw.consent } : undefined,
    title: "Appearance preflight only",
    sourceSha256: sha(original),
    completedAt: raw.signedAt,
    recipients: [recipient],
    fields,
    submissions: [
      {
        recipientId: recipient.id,
        values: { ...raw.values },
        signedAt: raw.signedAt,
        receiptSha256: sha(
          Buffer.from("appearance preflight, not an evidence receipt")
        ),
      },
    ],
    events: [],
    p12: new Uint8Array(),
    passphrase: "",
    certificatePem: "",
    trust: "self-issued",
  };
  const doc = await loadSignable(original);
  validateRecords(input, doc);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  await renderFields(doc, font, input);
  if (input.signatureAppearance === "compact-v2")
    await addCertificate(doc, font, await doc.embedFont(StandardFonts.HelveticaBold), input, "f".repeat(64));
}

/** Native no-change certification, applied ONLY to the unsigned placeholder.
 * Certification-aware readers enforce DocMDP P=1; malicious editors can ignore
 * permissions or strip the seal, but cannot preserve its signed-byte integrity.
 * No password/encryption scheme can make a recipient's copied bytes uneditable.
 */
function certifyNoChanges(doc: PDFDocument) {
  const acroForm = doc.catalog.lookup(PDFName.of("AcroForm"), PDFDict);
  const fields = acroForm.lookup(PDFName.of("Fields"), PDFArray);
  if (fields.size() !== 1 || doc.catalog.has(PDFName.of("Perms")))
    return fail(
      "Final certification requires exactly one new signature field."
    );
  const widget = fields.lookup(0, PDFDict);
  const signatureRef = widget.get(PDFName.of("V"));
  if (
    widget.lookup(PDFName.of("FT"), PDFName).decodeText() !== "Sig" ||
    !(signatureRef instanceof PDFRef)
  )
    return fail(
      "Final certification requires an indirect signature dictionary."
    );
  const signatureObject = doc.context.lookup(signatureRef);
  let signature: PDFObject | undefined = signatureObject;
  // @signpdf/placeholder-pdf-lib 4.1.0 wraps the unsigned dictionary in a
  // PDFInvalidObject solely to keep it out of object streams. Parse its bytes
  // with pdf-lib (never string-splice a dictionary), then replace at SAME ref.
  if (signatureObject instanceof PDFInvalidObject) {
    const unsigned = new Uint8Array(signatureObject.sizeInBytes());
    signatureObject.copyBytesInto(unsigned, 0);
    signature = PDFObjectParser.forBytes(unsigned, doc.context).parseObject();
  }
  if (
    !(signature instanceof PDFDict) ||
    signature.lookup(PDFName.of("Type"), PDFName).decodeText() !== "Sig" ||
    signature.lookup(PDFName.of("ByteRange"), PDFArray).size() !== 4 ||
    !(signature.lookup(PDFName.of("Contents")) instanceof PDFHexString)
  )
    return fail(
      "Unsupported unsigned signature placeholder; no seal was produced."
    );

  // P is explicit: omitting it defaults to P=2 (form filling/signing allowed).
  // V is a PDF NAME /1.2, not a number. Replace any library default Reference
  // rather than accidentally retaining a second, weaker DocMDP permission.
  signature.set(
    PDFName.of("Reference"),
    doc.context.obj([
      {
        Type: "SigRef",
        TransformMethod: "DocMDP",
        TransformParams: { Type: "TransformParams", P: 1, V: "1.2" },
      },
    ])
  );
  const certified = new Uint8Array(signature.sizeInBytes());
  signature.copyBytesInto(certified, 0);
  doc.context.assign(signatureRef, PDFInvalidObject.of(certified));
  doc.catalog.set(
    PDFName.of("Perms"),
    doc.context.obj({ DocMDP: signatureRef })
  );
  // Ff ReadOnly is the form-field control; annotation ReadOnly is ignored for
  // widgets. Also lock widget deletion, geometry and contents (F bits 8/10).
  const fieldFlags = widget.lookupMaybe(PDFName.of("Ff"), PDFNumber);
  widget.set(PDFName.of("Ff"), PDFNumber.of((fieldFlags?.asNumber() ?? 0) | 1));
  const annotationFlags = widget.lookupMaybe(PDFName.of("F"), PDFNumber);
  widget.set(
    PDFName.of("F"),
    PDFNumber.of((annotationFlags?.asNumber() ?? 0) | 128 | 512)
  );
}

/**
 * Upstream owns immutable originals, field snapshots and evidence receipts. This
 * pure assembly boundary performs no DB/network/key-persistence side effects.
 * Render every record and certificate and certify no changes FIRST, save once,
 * then seal ONCE. Never load/save/append the returned PDF: rewrites break seals.
 * Human stamps are flattened native PDF graphics, not individual PKI signatures.
 */
export async function assembleAvowCompletion(
  raw: AvowCompletionInput
): Promise<{
  bytes: Buffer;
  pages: number;
  sha256: string;
  certificateFingerprint: string;
}> {
  if (
    !(raw.original instanceof Uint8Array) ||
    raw.original.length > AVOW_SEAL_MAX_BYTES
  )
    fail("Original PDF exceeds 150 MB or is not a byte array.");
  // Snapshot all inputs before awaiting: callers cannot mutate evidence midway.
  const input: AvowCompletionInput = {
    ...raw,
    original: Buffer.from(raw.original),
    p12: Buffer.from(raw.p12),
    recipients: raw.recipients.map(r => ({ ...r })),
    fields: raw.fields.map(f => ({ ...f })),
    submissions: raw.submissions.map(s => ({ ...s, values: { ...s.values } })),
    events: raw.events.map(e => ({ ...e })),
    consent: raw.consent ? { ...raw.consent } : undefined,
  };
  if (input.original.length > AVOW_SEAL_MAX_BYTES)
    fail("Original PDF exceeds 150 MB.");
  const doc = await loadSignable(input.original);
  validateRecords(input, doc);
  const certificateFingerprint = checkKey(input);
  const font = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold);
  await renderFields(doc, font, input);
  const certificatePage = await addCertificate(
    doc,
    font,
    bold,
    input,
    certificateFingerprint
  );
  doc.setProducer("AvowPrint native completion assembler");
  doc.setModificationDate(new Date(input.completedAt));
  pdflibAddPlaceholder({
    pdfDoc: doc,
    pdfPage: certificatePage,
    reason:
      "Organizational seal of completed AvowPrint records and completion certificate; not individual signer PKI",
    contactInfo: "",
    name: "AvowPrint organizational final seal",
    location: "UTC",
    signingTime: new Date(input.completedAt),
    signatureLength: 32768,
    appName: "AvowPrint",
    widgetRect: [0, 0, 0, 0],
  });
  certifyNoChanges(doc);
  const prepared = Buffer.from(
    await doc.save({
      useObjectStreams: false,
      addDefaultPage: false,
      updateFieldAppearances: false,
    })
  );
  if (prepared.length > AVOW_SEAL_MAX_BYTES)
    fail("Completed PDF exceeds 150 MB.");
  const pages = doc.getPageCount();
  const bytes = await new SignPdf().sign(
    prepared,
    new P12Signer(input.p12, {
      passphrase: input.passphrase,
      asn1StrictParsing: true,
    }),
    new Date(input.completedAt)
  );
  // Final operation is signing. Inspect raw envelope only; NEVER serialize again.
  const matches = Array.from(
    bytes
      .toString("latin1")
      .matchAll(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g)
  );
  if (
    matches.length !== 1 ||
    Number(matches[0][1]) !== 0 ||
    Number(matches[0][3]) + Number(matches[0][4]) !== bytes.length ||
    bytes.length > AVOW_SEAL_MAX_BYTES
  )
    fail("Final seal does not cover the complete artifact.");
  return { bytes, pages, sha256: sha(bytes), certificateFingerprint };
}
