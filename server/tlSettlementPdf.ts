import { createHash } from "node:crypto";
import fontkit from "@pdf-lib/fontkit";
import sharp from "sharp";
import { PDFDict, PDFDocument, PDFFont, PDFName, PDFPage, PDFTextField, rgb } from "pdf-lib";
import { hasTLCoOwner, hasTLPoaRepresentative, isTLPoaRequired, MARYLAND_POA_FORM, packetSlots, resolveTLPoaMode, slotLabels, validateTLDraft, type AttachmentSlot, type AvowField, type TLDraft } from "../shared/avowprint";
import { buildTLContent, type TLContent } from "../shared/tlSettlementContent";
import { buildTLTitleReturnContent, isTLTitleReturnApplicable, validateTLTitleReturnLabelSelection } from "../shared/tlTitleReturnContent";
import { tlSettlementAssets } from "./tlSettlementAssets";
import { storageGetSignedUrl } from "./storage";
import { assertAvowTLSourcePdf, prepareAvowTLApprovedMarylandTemplate, prepareAvowTLStaticPdf } from "./avowprintSeal";

export type TLAttachment = { filename: string; mimeType: string; bytes: Uint8Array };
export type TLAttachments = Partial<Record<AttachmentSlot, TLAttachment[]>>;
type SuggestedField = Omit<AvowField, "id" | "recipientId">;
const W = 612, H = 792, LEFT = 54.1, RIGHT = 557.95, WIDTH = RIGHT - LEFT;
const BODY = 9.5, AFTER = 7;
const GRAY = rgb(119 / 255, 119 / 255, 119 / 255), RULE = rgb(187 / 255, 187 / 255, 187 / 255);
/** TL output stays within the specification's emailable budget; native invitations use links. */
export const TL_PACKET_MAX_BYTES = 18 * 1024 * 1024;
const TL_SOURCE_MAX_BYTES = 50 * 1024 * 1024;
const MAX_PAGES = 250, MAX_IMAGE_PIXELS = 80_000_000;
const approvedCache = new Map<keyof typeof tlSettlementAssets, Promise<Uint8Array>>();

async function approvedAsset(id: keyof typeof tlSettlementAssets): Promise<Uint8Array> {
  const existing = approvedCache.get(id);
  if (existing) return existing;
  const promise = (async () => {
    const asset = tlSettlementAssets[id];
    const signedUrl = await storageGetSignedUrl(asset.key);
    if (new URL(signedUrl).protocol !== "https:") throw new Error("Approved asset storage must use HTTPS.");
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const response = await fetch(signedUrl, { signal: controller.signal });
      if (!response.ok || !response.body) throw new Error(`Unable to load approved ${id} source asset.`);
      const reader = response.body.getReader(), chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > asset.size) { await reader.cancel(); throw new Error(`Approved ${id} asset exceeds its manifest size.`); }
        chunks.push(value);
      }
      const bytes = Buffer.concat(chunks);
      if (size !== asset.size || createHash("sha256").update(bytes).digest("hex") !== asset.sha256) throw new Error(`Approved ${id} asset integrity check failed.`);
      return new Uint8Array(bytes);
    } finally { clearTimeout(timer); }
  })();
  approvedCache.set(id, promise);
  promise.catch(() => approvedCache.delete(id));
  return promise;
}

function overflow(section: string): never {
  throw new Error(`${section} cannot fit on one Letter page at the approved font size. Shorten the edited text or merge values; no text was clipped, shrunk, or moved to an extra page.`);
}
function textSupported(font: PDFFont, text: string) {
  const allowed = new Set(font.getCharacterSet());
  for (const char of text) if (char !== "\n" && !allowed.has(char.codePointAt(0)!)) throw new Error(`The approved template font does not support character ${JSON.stringify(char)}. Use a supported character; the renderer will not silently replace it.`);
}
function line(page: PDFPage, font: PDFFont, text: string, x: number, y: number, size = BODY, color = rgb(0, 0, 0), maxWidth = RIGHT - x) {
  if (/[\r\n\t\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) throw new Error("A single-line settlement field contains a line break or control character.");
  textSupported(font, text);
  if (font.widthOfTextAtSize(text, size) > maxWidth + 0.01) overflow("Settlement field");
  if (text) page.drawText(text, { x, y, font, size, color });
}
function wrapped(font: PDFFont, text: string, size: number, width: number): { text: string; last: boolean }[] {
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) throw new Error("Settlement text contains an unsupported control character.");
  textSupported(font, text);
  const result: { text: string; last: boolean }[] = [];
  for (const paragraph of text.replace(/\r\n?/g, "\n").split("\n")) {
    let current = "";
    for (const word of paragraph.trim().split(/\s+/).filter(Boolean)) {
      if (font.widthOfTextAtSize(word, size) > width) overflow("Settlement text (unbroken word)");
      const next = current ? `${current} ${word}` : word;
      if (current && font.widthOfTextAtSize(next, size) > width) { result.push({ text: current, last: false }); current = word; }
      else current = next;
    }
    result.push({ text: current, last: true });
  }
  return result;
}
function paragraph(page: PDFPage, font: PDFFont, text: string, y: number, options: { size?: number; justify?: boolean; section?: string; minY?: number } = {}) {
  const size = options.size ?? BODY, leading = size * 1.15;
  const lines = wrapped(font, text, size, WIDTH);
  if (y - (lines.length - 1) * leading < (options.minY ?? 36)) overflow(options.section ?? "Settlement paragraph");
  for (const ln of lines) {
    const words = ln.text.split(" "), natural = font.widthOfTextAtSize(ln.text, size);
    if (options.justify && !ln.last && words.length > 1) {
      const gap = (WIDTH - natural) / (words.length - 1) + font.widthOfTextAtSize(" ", size);
      let x = LEFT;
      for (const word of words) { line(page, font, word, x, y, size); x += font.widthOfTextAtSize(word, size) + gap; }
    } else line(page, font, ln.text, LEFT, y, size);
    y -= leading;
  }
  return y - AFTER;
}
function rule(page: PDFPage, y: number, x1 = LEFT, x2 = RIGHT, gray = true) {
  page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: gray ? 0.5 : 0.75, color: gray ? RULE : rgb(0, 0, 0) });
}
function suggested(type: SuggestedField["type"], page: number, x: number, y: number, width: number, height: number, label: string): SuggestedField {
  // PDF points have a bottom-left origin; the editor contract uses top-left percentages.
  return { type, page, x: x / W * 100, y: (H - y - height) / H * 100, width: width / W * 100, height: height / H * 100, required: true, label };
}
function signatureBlock(page: PDFPage, regular: PDFFont, y: number, pageNumber: number, label: string, coOwner = false): SuggestedField[] {
  if (y - 46 < 36) overflow(label);
  rule(page, y, 54, 386.3, false); rule(page, y, 402.9, 558, false); rule(page, y - 33.3, 54, 386.3, false);
  line(page, regular, coOwner ? "Co-owner signature" : "Signature", 59.5, y - 11.2, 7.5, GRAY);
  line(page, regular, coOwner ? "Co-owner date" : "Date", 408.4, y - 11.2, 7.5, GRAY);
  line(page, regular, coOwner ? "Co-owner printed name" : "Printed name", 59.5, y - 44.5, 7.5, GRAY);
  const owner = coOwner ? "co-owner" : "owner";
  return [suggested("signature", pageNumber, 54, y + 1, 332.3, 19, `${label} — ${owner} signature`), suggested("date", pageNumber, 402.9, y + 1, 155.1, 19, `${label} — ${owner} date`), suggested("name", pageNumber, 54, y - 32.3, 332.3, 18, `${label} — ${owner} printed name`)];
}
function jointLetterSignatures(page: PDFPage, draft: TLDraft, regular: PDFFont, y: number): SuggestedField[] {
  // Two source-style columns reserve a 160 × 19 pt signature (including the native
  // metadata stamp), a separate date and a printed-name field for each owner.
  const signatureY = y - 25, columnWidth = 244, signatureWidth = 160, dateWidth = 76;
  if (signatureY - 46 < 36) overflow("Settlement letter signatures");
  const fields: SuggestedField[] = [];
  for (const [coOwner, x, name] of [[false, 54, draft.claimantName], [true, 314, draft.coOwnerName]] as const) {
    const owner = coOwner ? "co-owner" : "owner", dateX = x + signatureWidth + 8;
    line(page, regular, `${coOwner ? "Co-owner" : "Owner"}: ${name}`, x, y, 8.5, rgb(0, 0, 0), columnWidth);
    rule(page, signatureY, x, x + signatureWidth, false);
    rule(page, signatureY, dateX, dateX + dateWidth, false);
    rule(page, signatureY - 33.3, x, x + signatureWidth, false);
    line(page, regular, coOwner ? "Co-owner signature" : "Signature", x + 5.5, signatureY - 11.2, 7.5, GRAY, signatureWidth - 5.5);
    line(page, regular, coOwner ? "Co-owner date" : "Date", dateX + 5.5, signatureY - 11.2, 7.5, GRAY, dateWidth - 5.5);
    line(page, regular, coOwner ? "Co-owner printed name" : "Printed name", x + 5.5, signatureY - 44.5, 7.5, GRAY, signatureWidth - 5.5);
    fields.push(suggested("signature", 1, x, signatureY + 1, signatureWidth, 19, `Settlement letter — ${owner} signature`), suggested("date", 1, dateX, signatureY + 1, dateWidth, 19, `Settlement letter — ${owner} date`), suggested("name", 1, x, signatureY - 32.3, signatureWidth, 18, `Settlement letter — ${owner} printed name`));
  }
  return fields;
}
function renderLetter(page: PDFPage, draft: TLDraft, c: TLContent, regular: PDFFont, bold: PDFFont): SuggestedField[] {
  line(page, regular, c.letterDate, LEFT, 690.3);
  line(page, regular, draft.claimantName, LEFT, 669.5);
  line(page, regular, draft.street, LEFT, 655.7);
  line(page, regular, `${draft.city}, ${draft.state} ${draft.zip}`, LEFT, 641.9);
  [draft.claimNumber, c.dateOfLoss, draft.vehicle, draft.vin].forEach((v, i) => line(page, regular, v, 154.1, 618.7 - 13 * i, 9));
  line(page, regular, `Dear ${draft.salutation}:`, LEFT, 556.1);
  let y = paragraph(page, regular, c.opening, 535.3, { section: "Settlement letter" });
  y = paragraph(page, regular, c.value, y, { section: "Settlement letter" });
  // Added monetary rows use only the table's optional surrounding whitespace.
  // Keep no-adjustment output, approved fonts/leading and signing blocks intact.
  const hasAdjustments = !!draft.settlementAdjustments?.length;
  y -= hasAdjustments ? 0 : 4;
  for (const row of c.amountRows) {
    if (row.total) { rule(page, y + 12.5, LEFT, RIGHT, false); y -= 2.75; }
    const font = row.total ? bold : regular;
    const amountWidth = font.widthOfTextAtSize(row.amount, BODY);
    line(page, font, row.label, LEFT, y, BODY, rgb(0, 0, 0), WIDTH - amountWidth - 18);
    line(page, font, row.amount, RIGHT - amountWidth, y);
    y -= 15;
  }
  y -= hasAdjustments ? 1 : 15.8;
  y = paragraph(page, regular, c.middle, y, { section: "Settlement letter" });
  y = paragraph(page, regular, c.instructions, y, { section: "Settlement letter" });
  line(page, regular, "Sincerely,", LEFT, y); y -= 16.8;
  line(page, regular, c.handlerName, LEFT, y); y -= 13.8;
  line(page, regular, "Claims Adjuster", LEFT, y); y -= 13.8;
  line(page, regular, "Whip Claims Management", LEFT, y); y -= 16.8;
  const enclosureLines = wrapped(regular, c.enclosures, 8.5, WIDTH);
  for (const ln of enclosureLines) { line(page, regular, ln.text, LEFT, y, 8.5, GRAY); y -= 8.5 * 1.15; }
  y -= 9.5; rule(page, y); y -= 17.2;
  line(page, bold, "SETTLEMENT ACCEPTANCE", LEFT, y, 9); y -= 16.8;
  y = paragraph(page, regular, c.acceptance, y, { size: 9, minY: 115, section: "Settlement letter acceptance" });
  // Keep a meaningful signing gap without moving the fixed source footer.
  return hasTLCoOwner(draft) ? jointLetterSignatures(page, draft, regular, y) : signatureBlock(page, regular, y - 18, 1, "Settlement letter");
}
function renderRelease(page: PDFPage, draft: TLDraft, c: TLContent, regular: PDFFont, bold: PDFFont): SuggestedField[] {
  const title = "GENERAL RELEASE OF ALL CLAIMS – PROPERTY DAMAGE";
  line(page, bold, title, (W - bold.widthOfTextAtSize(title, 11)) / 2, 731.7, 11);
  const coOwner = hasTLCoOwner(draft);
  let y = 708.35;
  for (const key of ["release1", "release2", "release3", "release4", "release5", "release6", "release7"] as const) y = paragraph(page, regular, c[key], y, { justify: true, minY: coOwner ? 230 : 145, section: "General Release" });
  if (coOwner) line(page, regular, `Owner: ${draft.claimantName}`, LEFT, y - 20, 8.5);
  const fields = signatureBlock(page, regular, y - 45, 2, "General Release");
  if (coOwner) {
    // Keep the second signature and its metadata below the first printed-name label.
    line(page, regular, `Co-owner: ${draft.coOwnerName}`, LEFT, y - 105, 8.5);
    fields.push(...signatureBlock(page, regular, y - 130, 2, "General Release", true));
  }
  return fields;
}

const BLANK_POA_FIELDS = ["Owner's Signature", "Owner's Signature Date", "Co-Owner's Signature", "co-Owner's Signature Date", "Representative Signature", "Capcaity 2", "Owner's Signature Date 5"];
const FIXED_POA = { "Legal First Name": "Whip Inc - Samantha Stone", "Business Name": "Whip Inc.", Representative: "Samantha Stone", Capacity: "Title Clerk", "Power of Attorney Street Address": "14670 Southlawn Lane", "Power of Attorney City": "Rockville", "Power of Attorney State": "MD", "Power of Attorney Zip Code": "20850" };
function populateMarylandPoa(doc: PDFDocument, draft: TLDraft, font: PDFFont): SuggestedField[] {
  const form = doc.getForm();
  const resources = form.acroForm.dict.lookupMaybe(PDFName.of("DR"), PDFDict) ?? doc.context.obj({});
  const fonts = resources.lookupMaybe(PDFName.of("Font"), PDFDict) ?? doc.context.obj({});
  fonts.set(PDFName.of(font.name), font.ref); resources.set(PDFName.of("Font"), fonts);
  form.acroForm.dict.set(PDFName.of("DR"), resources);
  const coOwner = hasTLCoOwner(draft);
  const values: Record<string, string> = {
    "Owner's First Name": draft.claimantName, "Owner's Street Address": draft.street, "Owner's City": draft.city, "Owner's State": draft.state, "Owner's Zip Code": draft.zip,
    "Co-Owner's First Name": coOwner ? draft.coOwnerName : "", "co-Owner's Street Address": coOwner ? draft.coOwnerStreet : "", "Co-Owner's City": coOwner ? draft.coOwnerCity : "", "Co-Owner's State": coOwner ? draft.coOwnerState : "", "Co-Owner's Zip Code": coOwner ? draft.coOwnerZip : "",
    "Vehicle Make": draft.vehicleMake, "Model Year": draft.modelYear, "Vehicle Identification Number": draft.vin, "Title Number": draft.titleNumber, "Vehicle Mileage": draft.mileage,
  };
  for (const [name, value] of Object.entries(values)) {
    const field = form.getTextField(name), rect = field.acroField.getWidgets()[0].getRectangle();
    textSupported(font, value);
    if (/[\r\n\t]/.test(value) || font.widthOfTextAtSize(value, 10) > rect.width - 4) overflow(`Maryland POA field ${name}`);
    // Some genuine source fields inherit an empty /DA; install an explicit default only for
    // claim-variable fields before sizing. updateAppearances registers the embedded font.
    field.acroField.setDefaultAppearance(`/${font.name} 10 Tf 0 g`);
    field.setText(value); field.setFontSize(10); field.updateAppearances(font); field.enableReadOnly();
  }
  // Fixed source appearances remain intact: check, lock and never regenerate their typography.
  for (const [name, expected] of Object.entries(FIXED_POA)) {
    const field = form.getTextField(name);
    if (field.getText() !== expected) throw new Error(`Approved Maryland POA fixed field ${name} does not match.`);
    field.enableReadOnly();
  }
  if (!form.getCheckBox("Titling Check Box").isChecked()) throw new Error("Approved Maryland POA must have Titling selected.");
  form.getCheckBox("Titling Check Box").enableReadOnly();
  for (const [name, selected] of [["Mileage in Excess of Mechanical Limits Check Box", draft.excessMileage], ["Odometer Discrepancy Check Box", draft.notActualMileage]] as const) {
    const field = form.getCheckBox(name); selected ? field.check() : field.uncheck(); field.enableReadOnly();
  }
  for (const field of form.getFields()) {
    if (BLANK_POA_FIELDS.includes(field.getName())) {
      if (field instanceof PDFTextField) field.setText("");
      field.disableReadOnly();
    } else field.enableReadOnly();
  }
  const result: SuggestedField[] = [];
  for (const name of ["Owner's Signature", "Owner's Signature Date", ...(coOwner ? ["Co-Owner's Signature", "co-Owner's Signature Date"] : [])]) {
    const rect = form.getField(name).acroField.getWidgets()[0].getRectangle();
    result.push(suggested(name.includes("Date") ? "date" : "signature", 3, rect.x, rect.y, rect.width, rect.height, `Maryland POA — ${name}`));
  }
  if (hasTLPoaRepresentative(draft)) {
    for (const [name, type, label] of [
      ["Representative Signature", "signature", "Representative signature"],
      ["Capcaity 2", "text", "Representative execution capacity"],
      ["Owner's Signature Date 5", "date", "Representative date"],
    ] as const) {
      const rect = form.getField(name).acroField.getWidgets()[0].getRectangle();
      result.push(suggested(type, 3, rect.x, rect.y, rect.width, rect.height, `Maryland POA — ${label}`));
    }
  }
  return result;
}

/** Pure fit calculation: no crop and no distorted aspect ratio, including EXIF-rotated photos. */
export function fitTLImage(width: number, height: number, box: { x: number; y: number; width: number; height: number }) {
  if (![width, height, box.width, box.height].every(v => Number.isFinite(v) && v > 0)) throw new Error("Invalid attachment image dimensions.");
  const scale = Math.min(box.width / width, box.height / height);
  return { x: box.x + (box.width - width * scale) / 2, y: box.y + (box.height - height * scale) / 2, width: width * scale, height: height * scale };
}
export async function normalizeTLImage(bytes: Uint8Array): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  // rotate() without an angle applies EXIF orientation, and metadata is stripped from the normalized JPEG.
  const result = await sharp(bytes, { limitInputPixels: MAX_IMAGE_PIXELS, animated: false }).rotate().flatten({ background: "#ffffff" }).resize({ width: 2200, height: 2200, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toBuffer({ resolveWithObject: true });
  return { bytes: result.data, width: result.info.width, height: result.info.height };
}
function pdfFile(file: TLAttachment) { return file.mimeType.toLowerCase().split(";")[0] === "application/pdf"; }
function imageFile(file: TLAttachment) { return ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/tiff"].includes(file.mimeType.toLowerCase().split(";")[0]); }
async function appendPdf(doc: PDFDocument, file: TLAttachment) {
  const prepared = await prepareAvowTLStaticPdf(file.bytes, `Attachment ${file.filename}`);
  const source = await PDFDocument.load(prepared, { updateMetadata: false, throwOnInvalidObject: true });
  if (!source.getPageCount() || doc.getPageCount() + source.getPageCount() > MAX_PAGES) throw new Error(`Attachment ${file.filename} exceeds the packet page limit.`);
  // Existing vector/text appearances, all pages and displayed orientation survive;
  // no PDF-to-image round trip and no active catalog objects silently discarded.
  for (const page of await doc.copyPages(source, source.getPageIndices())) doc.addPage(page);
  return source.getPageCount();
}
async function imageOnPage(doc: PDFDocument, page: PDFPage, file: TLAttachment, box: { x: number; y: number; width: number; height: number }) {
  let normalized: Awaited<ReturnType<typeof normalizeTLImage>>;
  try { normalized = await normalizeTLImage(file.bytes); }
  catch { throw new Error(`Attachment ${file.filename} could not be decoded as an approved image format.`); }
  const image = await doc.embedJpg(normalized.bytes);
  page.drawImage(image, fitTLImage(normalized.width, normalized.height, box));
}
function validateAttachments(draft: TLDraft, attachments: TLAttachments) {
  let bytes = 0;
  for (const [slot, files] of Object.entries(attachments)) {
    // An obsolete selected POA is inactive for non-acquisition packets. Do not
    // inspect its bytes, MIME, count or size, or let it block otherwise valid work.
    if (slot === "poa" && !isTLPoaRequired(draft)) continue;
    if ((files?.length ?? 0) > 20) throw new Error(`Too many files in ${slot}.`);
    for (const file of files ?? []) {
      bytes += file.bytes.byteLength;
      if (!file.bytes.byteLength || file.bytes.byteLength > TL_SOURCE_MAX_BYTES) throw new Error(`Attachment ${file.filename} is empty or exceeds the 50-MB source limit.`);
      if (!pdfFile(file) && !imageFile(file)) throw new Error(`Attachment ${file.filename} must be a supported image or PDF.`);
    }
  }
  if (bytes > 100 * 1024 * 1024) throw new Error("Attachment sources exceed the 100-MB preparation limit.");
  for (const slot of packetSlots) {
    const files = attachments[slot] ?? [], note = draft.unavailable[slot].trim();
    if (!files.length && !note) throw new Error(`${slotLabels[slot]} requires an upload or an explicit unavailable note.`);
    if (files.length && note) throw new Error(`${slotLabels[slot]} cannot have both uploads and an unavailable note.`);
    if (slot === "ccc" && files.some(file => !pdfFile(file))) throw new Error("CCC valuation accepts PDF only.");
  }
  const labels = attachments.document ?? [];
  const errors = validateTLTitleReturnLabelSelection(draft, labels.length);
  if (errors.length) throw new Error(errors.join(" "));
  // Never turn an image into a label PDF or trust its filename / selected count.
  if (labels.some(file => !pdfFile(file))) throw new Error("The return shipping label must be a PDF file, not an image.");
}

function renderTitleReturnInstructions(page: PDFPage, draft: TLDraft, regular: PDFFont, bold: PDFFont, includedLabel: boolean) {
  const content = buildTLTitleReturnContent(draft, includedLabel);
  if (!content) return;
  // The official letter stationery includes blank claim-detail captions. Mask
  // that area on this NEW page only; retain its approved header and footer.
  page.drawRectangle({ x: LEFT, y: 568, width: WIDTH, height: 62, color: rgb(1, 1, 1) });
  line(page, bold, content.title, LEFT, 690.3, 13);
  let y = paragraph(page, regular, content.introduction, 667, { size: 10, minY: 60, section: "Title return instructions" });
  for (const section of content.sections) {
    y -= 7;
    line(page, bold, section.heading, LEFT, y, 10.5);
    y -= 17;
    for (const text of section.paragraphs) y = paragraph(page, regular, text, y, { size: 10, minY: 60, section: "Title return instructions" });
  }
}

/** Production Node/TS entrypoint. No local fixture paths, database access, signing, or production sends. */
export async function renderTotalLossPacket(draft: TLDraft, attachments: TLAttachments): Promise<{ bytes: Uint8Array; pages: number; suggestedFields: SuggestedField[] }> {
  const errors = validateTLDraft(draft);
  if (errors.length) throw new Error(errors.join(" "));
  validateAttachments(draft, attachments);
  const poaRequired = isTLPoaRequired(draft), maryland = poaRequired && resolveTLPoaMode(draft) === "maryland";
  if (poaRequired && !maryland && (attachments.poa?.length !== 1 || !pdfFile(attachments.poa[0]))) throw new Error("Uploaded POA mode requires one uploaded approved state POA PDF; the Maryland form cannot be relabeled.");
  if (poaRequired && !maryland && (!draft.poaFormName.trim() || !draft.poaFormNumber.trim() || /VR[-– ]?470/i.test(draft.poaFormNumber))) throw new Error("Enter the approved uploaded POA form name and number; do not relabel VR-470.");
  if (maryland && attachments.poa?.length) throw new Error("Maryland POA mode uses the supplied approved VR-470, not an uploaded replacement.");
  if (maryland && (draft.poaFormName !== MARYLAND_POA_FORM.poaFormName || draft.poaFormNumber !== MARYLAND_POA_FORM.poaFormNumber)) throw new Error("Maryland POA mode must identify the supplied Restricted Power of Attorney VR-470 (12-25) accurately.");
  const [stationery, poa, regularBytes, boldBytes] = await Promise.all([approvedAsset("stationery"), !poaRequired ? Promise.resolve(undefined) : maryland ? approvedAsset("marylandPoa") : Promise.resolve(attachments.poa![0].bytes), approvedAsset("regularFont"), approvedAsset("boldFont")]);
  if (poaRequired && !maryland && createHash("sha256").update(poa!).digest("hex") === tlSettlementAssets.marylandPoa.sha256) throw new Error("The uploaded form is the Maryland VR-470; it cannot be relabeled as a different POA.");
  const preparedPoa = maryland ? await prepareAvowTLApprovedMarylandTemplate(poa!) : poa;
  if (poaRequired && !maryland) await assertAvowTLSourcePdf(poa!, `Attachment ${attachments.poa![0].filename}`);
  const staticStationery = await prepareAvowTLStaticPdf(stationery, "Approved settlement stationery");
  // Acquisition starts with the actual form to preserve its AcroForm tree.
  // Other variants start empty: no cached POA source or page enters this packet.
  const doc = preparedPoa ? await PDFDocument.load(preparedPoa, { updateMetadata: false }) : await PDFDocument.create();
  if (poaRequired && (doc.getPageCount() !== 1 || doc.getPages()[0].getWidth() !== W || doc.getPages()[0].getHeight() !== H)) throw new Error("The approved POA must be one US Letter page.");
  if (poaRequired && !maryland && doc.getForm().getFieldMaybe("Legal First Name") && doc.getForm().getFieldMaybe("Titling Check Box") && doc.getForm().getFieldMaybe("Capcaity 2")) throw new Error("The uploaded form is the Maryland VR-470; it cannot be relabeled as a different POA.");
  doc.registerFontkit(fontkit);
  const regular = await doc.embedFont(regularBytes, { subset: true }), bold = await doc.embedFont(boldBytes, { subset: true });
  const source = await PDFDocument.load(staticStationery, { updateMetadata: false });
  const [letter] = await doc.copyPages(source, [0]); doc.insertPage(0, letter);
  const release = doc.insertPage(1, [W, H]), content = buildTLContent(draft);
  const suggestedFields = [...renderLetter(letter, draft, content, regular, bold), ...renderRelease(release, draft, content, regular, bold)];
  if (maryland) suggestedFields.push(...populateMarylandPoa(doc, draft, regular));
  // Uploaded forms remain exactly uploaded. No guessed field map or fabricated state art/signature positions.
  for (const slot of packetSlots) {
    const files = attachments[slot] ?? [];
    if (!files.length) {
      const page = doc.addPage([W, H]);
      line(page, regular, `${slotLabels[slot]} — not available: ${draft.unavailable[slot].trim()}`, LEFT, H - 72, BODY);
    } else if (slot === "license" && files.length === 2 && files.every(imageFile)) {
      const page = doc.addPage([W, H]);
      await imageOnPage(doc, page, files[0], { x: 36, y: 408, width: 540, height: 348 });
      await imageOnPage(doc, page, files[1], { x: 36, y: 36, width: 540, height: 348 });
    } else {
      for (const file of files) {
        if (pdfFile(file)) await appendPdf(doc, file);
        else await imageOnPage(doc, doc.addPage([W, H]), file, { x: 36, y: 36, width: 540, height: 720 });
      }
    }
    if (doc.getPageCount() > MAX_PAGES) throw new Error("The packet exceeds 250 pages.");
  }
  if (isTLTitleReturnApplicable(draft)) {
    if (doc.getPageCount() + 1 > MAX_PAGES) throw new Error("The title-return instructions exceed the packet's 250-page limit.");
    const [instructions] = await doc.copyPages(source, [0]);
    doc.addPage(instructions);
    const label = attachments.document?.[0];
    // Successful strict preparation and copying of the actual selected PDF is
    // the ONLY basis for asserting inclusion. Failures return no packet/version.
    const includedLabelPages = label ? await appendPdf(doc, label) : 0;
    renderTitleReturnInstructions(instructions, draft, regular, bold, includedLabelPages > 0);
  }
  doc.setTitle(`${draft.claimNumber} Total Loss Package`); doc.setAuthor("Whip Claims Management");
  doc.setSubject("Total loss settlement packet — unsigned preview"); doc.setProducer("Whip AvowPrint / pdf-lib");
  // No completion certificate, seal, witness, or simulated signature is added.
  const bytes = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
  if (bytes.byteLength > TL_PACKET_MAX_BYTES) throw new Error("The packet exceeds the 18-MB emailable PDF budget. Reduce attachment sizes; PDF fine print was not rasterized or recompressed.");
  return { bytes, pages: doc.getPageCount(), suggestedFields };
}
