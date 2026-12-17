import { jsPDF } from "jspdf";
import type { buildStandardRelease } from "../../../shared/standardRelease";
import regularFontUrl from "../assets/fonts/LiberationSans-Regular.ttf?url";
import boldFontUrl from "../assets/fonts/LiberationSans-Bold.ttf?url";

export type StandardReleaseFonts = { regular: string; bold: string };
type ReleaseContent = ReturnType<typeof buildStandardRelease>;
type FontStyle = "normal" | "bold";
type SignatureRole = "claimant" | "witness" | "attorney";

/** Coordinates are points from the top-left of Letter; page numbers are 1-based. */
export type StandardReleasePdfLayout = {
  pageWidth: 612;
  pageHeight: 792;
  pageCount: number;
  basePageLimit: number;
  pageLimit: number;
  margins: { left: 72; right: 72; top: 64.8; bottom: 64.8 };
  lines: Array<{
    page: number; text: string; x: number; baseline: number; width: number;
    size: 11 | 12; style: FontStyle; section: "title" | "body" | "signature";
    paragraph?: number; role?: SignatureRole;
  }>;
  rules: Array<{ page: number; x: number; y: number; width: 216 | 210.75 | 105.75; role: SignatureRole }>;
  signatureGroups: Array<{ page: number; role: SignatureRole; firstBaseline: number; lastBaseline: number; labelAbove: boolean }>;
};

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const LEFT = 72;
const WIDTH = 468;
const TOP = 64.8;
const BOTTOM = 727.2;
const BODY_SIZE = 11;
const TITLE_SIZE = 12;
const LEADING = 13.2;
const PARAGRAPH_GAP = 6.6;
const TITLE_LEADING = 14.25;
const FAMILY = "LiberationSans";
const ATTORNEY_SIGNING_CLEARANCE = 36; // Blank room above the signing row, not a detached caption.
const EPSILON = 0.001;
const EXECUTION = "IN WITNESS WHEREOF, Claimant has executed this Release on the date set forth below.";
const FONT_ERROR = "The release fonts could not be loaded. Your entries have been kept. Please try generating the PDF again.";
const CAPTIONS = { claimant: "Claimant Signature:", witness: "Witness Signature:", attorney: "Attorney for Claimant Signature:" };

function pageError(limit: number): Error {
  return new Error(`This release does not fit the required ${limit}-page limit at 11 pt with the example's margins and signature spacing. No PDF was generated. Review the entered details or ask counsel to resolve the layout requirements; text and signature lines have not been shortened.`);
}

function prepareDocument(fonts: StandardReleaseFonts): jsPDF {
  if (!fonts || ![fonts.regular, fonts.bold].every(value => typeof value === "string" && value.length > 1000 && /^[A-Za-z0-9+/=]+$/.test(value))) throw new Error(FONT_ERROR);
  // A private document may be used for metrics; no document leaves this function
  // until all text and layout checks pass. No standard font may be emitted.
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "letter", putOnlyUsedFonts: true, compress: true, floatPrecision: 6 });
  try {
    for (const [style, data, file] of [
      ["normal", fonts.regular, "LiberationSans-Regular.ttf"],
      ["bold", fonts.bold, "LiberationSans-Bold.ttf"],
    ] as const) {
      doc.addFileToVFS(file, data);
      doc.addFont(file, FAMILY, style, "Identity-H");
      doc.setFont(FAMILY, style);
      const metadata = doc.getFont().metadata;
      if (typeof metadata?.characterToGlyph !== "function" || typeof metadata?.widthOfString !== "function" || !metadata?.head?.unitsPerEm || !Number.isFinite(metadata.ascender) || !Number.isFinite(metadata.decender)) throw new Error(FONT_ERROR);
    }
  } catch { throw new Error(FONT_ERROR); }
  return doc;
}

/** jsPDF can silently omit unsupported glyphs and the rest of a line: preflight them. */
function checkCoverage(doc: jsPDF, text: string, style: FontStyle): void {
  doc.setFont(FAMILY, style);
  const metadata = doc.getFont().metadata;
  for (const character of Array.from(text)) {
    const code = character.codePointAt(0)!;
    if (code > 0xffff || metadata.characterToGlyph(code) === 0) throw new Error(`The release font cannot display the character “${character}” (U+${code.toString(16).toUpperCase().padStart(4, "0")}). No PDF was generated. Review that character or ask counsel for an approved font; your entries have not been changed.`);
  }
}

function measure(doc: jsPDF, text: string, size: number, style: FontStyle): number {
  doc.setFont(FAMILY, style);
  doc.setFontSize(size);
  return doc.getTextWidth(text);
}

/** Only existing spaces are wrap opportunities; never shrink, split or truncate words. */
function wrap(doc: jsPDF, text: string, size: number, style: FontStyle): string[] {
  const words = Array.from(text.matchAll(/\S+/g));
  const lines: string[] = [];
  let line = "";
  let previousEnd = 0;
  for (const word of words) {
    if (measure(doc, word[0], size, style) > WIDTH + EPSILON) throw new Error("A word or entered name is too wide for the release's 468 pt text area at the required font size. No PDF was generated. Review the long entry or ask counsel; words have not been split or shortened.");
    const candidate = line + text.slice(previousEnd, word.index) + word[0];
    if (line && measure(doc, candidate, size, style) > WIDTH + EPSILON) { lines.push(line); line = word[0]; }
    else line = candidate;
    previousEnd = word.index! + word[0].length;
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Owner-approved resolution (December 16, 2026): match example geometry, permit
 * ONE extra page only for optional signature blocks, and put an overlong attorney
 * caption above its rule. Base legal text + execution + claimant must still pass
 * its original 1/1/2-page cap before optional blocks are planned. No autoshrinking.
 */
export function createStandardReleasePdf(content: ReleaseContent, fonts: StandardReleaseFonts): { doc: jsPDF; layout: StandardReleasePdfLayout } {
  if (!content || !["pd", "bi", "limited"].includes(content.kind) || typeof content.title !== "string" || !Array.isArray(content.paragraphs) || content.paragraphs.length < 2 || content.paragraphs.at(-1) !== EXECUTION) throw new Error("The release text is incomplete. Review the release details before generating a PDF.");
  if (typeof content.witness !== "boolean" || typeof content.attorney !== "boolean" || typeof content.entityClaimant !== "boolean") throw new Error("Confirm the release signature choices before generating a PDF.");
  if ([content.title, ...content.paragraphs].some(text => typeof text !== "string" || !text.trim() || /[\[\]\u0000-\u001f\u007f\u2028\u2029]/.test(text))) throw new Error("The release contains an unresolved field or unsupported control character. Complete the release details before generating a PDF.");
  if (content.title !== content.title.toUpperCase()) throw new Error("The release title must use the supplied uppercase wording.");
  const doc = prepareDocument(fonts);
  checkCoverage(doc, content.title, "bold");
  for (const paragraph of content.paragraphs) checkCoverage(doc, paragraph, "normal");
  checkCoverage(doc, Object.values(CAPTIONS).join(" ") + " Date: Printed Name and Title:", "normal");
  const basePageLimit = content.kind === "limited" ? 2 : 1;
  const pageLimit = basePageLimit + (content.witness || content.attorney ? 1 : 0);
  const layout: StandardReleasePdfLayout = {
    pageWidth: PAGE_WIDTH, pageHeight: PAGE_HEIGHT, pageCount: 1, basePageLimit, pageLimit,
    margins: { left: LEFT, right: LEFT, top: TOP, bottom: TOP }, lines: [], rules: [], signatureGroups: [],
  };
  doc.setFont(FAMILY, "normal");
  const ascent = doc.getFont().metadata.ascender * BODY_SIZE / 1000;
  const descent = -doc.getFont().metadata.decender * BODY_SIZE / 1000;
  const rowPitch = content.kind === "pd" ? 32.25 : 33;
  const executionToSignature = content.kind === "bi" ? 32.25 : 33;
  let page = 1;
  let baseline = 75.75; // All supplied examples: title baseline 75.75.
  const titleLines = wrap(doc, content.title, TITLE_SIZE, "bold");
  const allowedTitleLines = content.kind === "limited" ? 2 : 1;
  if (titleLines.length > allowedTitleLines) throw new Error(`The release title does not fit its required ${allowedTitleLines}-line limit at 12 pt. No PDF was generated.`);
  for (const text of titleLines) {
    const width = measure(doc, text, TITLE_SIZE, "bold");
    layout.lines.push({ page, text, x: (PAGE_WIDTH - width) / 2, baseline, width, size: TITLE_SIZE, style: "bold", section: "title" });
    baseline += TITLE_LEADING;
  }
  // Examples: one title line -> body 99; two -> 113.25.
  baseline = 99 + (titleLines.length - 1) * TITLE_LEADING;
  const newPage = (limit: number) => {
    if (page >= limit) throw pageError(limit);
    page += 1;
    baseline = TOP + ascent; // Full ink inside margin, including continuation pages.
  };
  const addBodyLine = (text: string, paragraph: number) => {
    if (baseline + descent > BOTTOM + EPSILON) newPage(basePageLimit);
    layout.lines.push({ page, text, x: LEFT, baseline, width: measure(doc, text, BODY_SIZE, "normal"), size: BODY_SIZE, style: "normal", section: "body", paragraph });
    baseline += LEADING;
  };
  const paragraphs = content.paragraphs.map(text => wrap(doc, text, BODY_SIZE, "normal"));
  const executionIndex = paragraphs.length - 1;
  for (let index = 0; index < executionIndex; index += 1) {
    const lines = paragraphs[index];
    const height = (lines.length - 1) * LEADING + descent;
    if (baseline + height > BOTTOM + EPSILON && TOP + ascent + height <= BOTTOM + EPSILON) newPage(basePageLimit);
    for (const text of lines) addBodyLine(text, index);
    baseline += PARAGRAPH_GAP;
  }
  const executionLines = paragraphs[executionIndex];
  const claimantHeight = (executionLines.length - 1) * LEADING + executionToSignature + rowPitch + descent;
  if (baseline + claimantHeight > BOTTOM + EPSILON) newPage(basePageLimit);
  if (baseline + claimantHeight > BOTTOM + EPSILON) throw pageError(basePageLimit);
  for (const text of executionLines) addBodyLine(text, executionIndex);
  baseline = baseline - LEADING + executionToSignature;

  const addSignatureGroup = (role: SignatureRole) => {
    const labelAbove = LEFT + measure(doc, CAPTIONS[role], BODY_SIZE, "normal") + 4.5 > 173.25;
    const captionClearance = labelAbove ? (role === "attorney" ? ATTORNEY_SIGNING_CLEARANCE : LEADING) : 0;
    const addLabel = (text: string, x: number) => layout.lines.push({ page, text, x, baseline, width: measure(doc, text, BODY_SIZE, "normal"), size: BODY_SIZE, style: "normal", section: "signature", role });
    const firstBaseline = baseline + (role === "attorney" && labelAbove ? captionClearance - LEADING : 0);
    if (role === "attorney" && labelAbove) {
      // Keep the full caption in its label column, connected to the row it labels.
      baseline = firstBaseline;
      addLabel("Attorney for", LEFT);
      baseline += LEADING;
      addLabel("Claimant Signature:", LEFT);
    } else {
      addLabel(CAPTIONS[role], LEFT);
      baseline += captionClearance;
    }
    addLabel("Date:", 399.164);
    const signatureRuleOffset = content.kind === "pd" ? 0 : 0.75;
    layout.rules.push(
      { page, x: 173.25, y: baseline + signatureRuleOffset, width: 210.75, role },
      { page, x: 429.75, y: baseline + signatureRuleOffset, width: 105.75, role },
    );
    baseline += rowPitch;
    const printedCaption = role === "claimant" && content.entityClaimant ? "Printed Name and Title:" : "Printed Name:";
    addLabel(printedCaption, LEFT);
    // The example's x147 rule is retained for a person. An entity's longer
    // caption instead gets explicit padding, never a rule under the label.
    const printedX = Math.max(147, LEFT + measure(doc, printedCaption, BODY_SIZE, "normal") + 4.5);
    layout.rules.push({ page, x: printedX, y: baseline + (content.kind === "limited" ? 0 : 0.75), width: 216, role });
    layout.signatureGroups.push({ page, role, firstBaseline, lastBaseline: baseline, labelAbove });
  };
  addSignatureGroup("claimant");
  // Base-cap validation is complete before optional flags can allow any page.
  // Each optional two-row block (plus the attorney's raised caption) is atomic.
  for (const role of [content.witness ? "witness" as const : null, content.attorney ? "attorney" as const : null]) {
    if (!role) continue;
    baseline += rowPitch;
    const labelAbove = LEFT + measure(doc, CAPTIONS[role], BODY_SIZE, "normal") + 4.5 > 173.25;
    const captionClearance = labelAbove ? (role === "attorney" ? ATTORNEY_SIGNING_CLEARANCE : LEADING) : 0;
    const height = captionClearance + rowPitch + descent;
    if (baseline + height > BOTTOM + EPSILON) newPage(pageLimit);
    if (baseline + height > BOTTOM + EPSILON) throw pageError(pageLimit);
    addSignatureGroup(role);
  }
  layout.pageCount = page;
  for (const line of layout.lines) {
    doc.setFont(FAMILY, line.style);
    const metadata = doc.getFont().metadata;
    if (line.x < LEFT - EPSILON || line.x + line.width > LEFT + WIDTH + EPSILON || line.baseline - metadata.ascender * line.size / 1000 < TOP - EPSILON || line.baseline - metadata.decender * line.size / 1000 > BOTTOM + EPSILON) throw pageError(pageLimit);
  }
  for (const rule of layout.rules) if (rule.x < LEFT || rule.x + rule.width > LEFT + WIDTH + EPSILON || rule.y - 0.375 < TOP || rule.y + 0.375 > BOTTOM) throw pageError(pageLimit);
  // Draw only after the COMPLETE plan has passed all coverage/width/page checks.
  doc.setTextColor(0, 0, 0);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.75);
  for (let number = 1; number <= page; number += 1) {
    if (number > 1) doc.addPage("letter", "portrait");
    for (const line of layout.lines.filter(line => line.page === number)) {
      doc.setFont(FAMILY, line.style);
      doc.setFontSize(line.size);
      doc.text(line.text, line.x, line.baseline, { baseline: "alphabetic" });
    }
    for (const rule of layout.rules.filter(rule => rule.page === number)) doc.line(rule.x, rule.y, rule.x + rule.width, rule.y);
  }
  return { doc, layout };
}

let fontPromise: Promise<StandardReleaseFonts> | undefined;
async function loadFont(url: string): Promise<string> {
  // Only bundled static font URLs are fetched. No release data is sent.
  const response = await fetch(url);
  if (!response.ok) throw new Error(FONT_ERROR);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length < 1000) throw new Error(FONT_ERROR);
  let binary = "";
  for (let index = 0; index < bytes.length; index += 8192) binary += String.fromCharCode(...Array.from(bytes.subarray(index, index + 8192)));
  return btoa(binary);
}

/** Browser entry: successful font loads are shared; failed/corrupt loads can retry. */
export async function generateStandardReleasePdf(content: ReleaseContent): Promise<{ doc: jsPDF; layout: StandardReleasePdfLayout }> {
  if (!fontPromise) {
    fontPromise = Promise.all([loadFont(regularFontUrl), loadFont(boldFontUrl)])
      .then(([regular, bold]) => { const fonts = { regular, bold }; prepareDocument(fonts); return fonts; })
      .catch(() => { fontPromise = undefined; throw new Error(FONT_ERROR); });
  }
  return createStandardReleasePdf(content, await fontPromise);
}
