import { readFile } from "node:fs/promises";
import fontkit from "@pdf-lib/fontkit";
import { TRPCError } from "@trpc/server";
import { compositionSchema } from "../shared/avowWorkspaceTemplates";
import { parseComposition, type AvowComposition, type CompositionRun } from "../shared/avowCompositionFormat";
import { PDFDocument, PDFFont, PDFName, PDFPage, StandardFonts, rgb } from "pdf-lib";
import { z } from "zod";

const WIDTH = 612, HEIGHT = 792, MARGIN = 54, TEXT_WIDTH = WIDTH - 2 * MARGIN;
const BODY_SIZE = 11, BODY_LEADING = 15, TITLE_SIZE = 18, TITLE_LEADING = 23;
const TOP = HEIGHT - 96, BOTTOM = 66, MAX_PAGES = 250, MAX_BYTES = 150 * 1024 * 1024;
const MAX_LOGICAL_LINES = 12_000, MAX_FONT_BYTES = 2 * 1024 * 1024;
const BLACK = rgb(0, 0, 0);
const compositionInput = compositionSchema;
const titleInput = z.string().trim().min(1).max(256);
function bad(message: string) { return new TRPCError({ code: "BAD_REQUEST", message }); }
const UNSUPPORTED_CONTROLS = new RegExp("[\\p{Cc}\\p{Cf}\\p{Cs}\\p{Zl}\\p{Zp}]", "u");
// Fixed local paths only; no URLs, caller-selected font, storage or browser. The
// approved native renderer uses Liberation Sans. A deployment without local
// fonts falls back to native Helvetica with an explicit character-set check.
const LOCAL_FONTS = [
  ["/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"],
  ["/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf", "/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf"],
] as const;
let localFonts: Promise<[Uint8Array, Uint8Array] | null> | undefined;
function fontBytes() {
  return localFonts ??= (async () => {
    for (const [regularPath, boldPath] of LOCAL_FONTS) {
      try {
        const [regular, bold] = await Promise.all([readFile(regularPath), readFile(boldPath)]);
        if (regular.length > 0 && regular.length <= MAX_FONT_BYTES && bold.length > 0 && bold.length <= MAX_FONT_BYTES) return [regular, bold] as [Uint8Array, Uint8Array];
      } catch { /* Portable, explicitly checked native-font fallback below. */ }
    }
    return null;
  })();
}
function controls(text: string, label: string) {
  // Allow only CR/LF paragraph delimiters. Tabs, bidi overrides, zero-width
  // controls, lone surrogates and C0/C1 controls are never replaced or executed.
  for (const char of text) {
    if (char === "\n" || char === "\r") continue;
    if (UNSUPPORTED_CONTROLS.test(char))
      throw bad(`${label} contains unsupported control character U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}. Remove it; no text was rendered or stored.`);
  }
}
function supported(font: PDFFont, text: string, label: string) {
  const allowed = new Set(font.getCharacterSet());
  for (const char of text) {
    if (char === "\n" || char === "\r") continue;
    if (!allowed.has(char.codePointAt(0)!))
      throw bad(`${label} contains unsupported character ${JSON.stringify(char)} (U+${char.codePointAt(0)!.toString(16).toUpperCase()}) for the available document font. Use a supported character; the renderer will not silently replace it.`);
  }
}

/** Wrap without trimming, collapsing spaces, hyphenating or dropping wording.
 * Explicit newline positions become separate lines, including blank lines.
 * Long unbroken words wrap at grapheme boundaries, never truncate overflow. */
function wrap(font: PDFFont, text: string, size: number): string[] {
  const result: string[] = [];
  const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
  const widths = new Map<string, number>();
  for (const paragraph of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (!paragraph) { result.push(""); continue; }
    const characters = Array.from(segmenter.segment(paragraph), segment => segment.segment);
    let start = 0;
    while (start < characters.length) {
      let end = start, width = 0, breakAt = -1;
      while (end < characters.length) {
        const char = characters[end];
        let advance = widths.get(char);
        if (advance === undefined) { advance = font.widthOfTextAtSize(char, size); widths.set(char, advance); }
        if (width + advance > TEXT_WIDTH) break;
        width += advance;
        end++;
        if (char === " ") breakAt = end;
      }
      if (end === start) throw bad("A text character cannot fit within the document margins. No text was truncated.");
      if (end < characters.length && breakAt > start) end = breakAt;
      let line = characters.slice(start, end).join("");
      // Whole-line shaping/kerning can differ from individual advance sums.
      while (font.widthOfTextAtSize(line, size) > TEXT_WIDTH + 0.01 && end > start + 1) {
        end--; line = characters.slice(start, end).join("");
      }
      if (font.widthOfTextAtSize(line, size) > TEXT_WIDTH + 0.01) throw bad("Text cannot fit within the document margins. No text was truncated.");
      result.push(line); start = end;
      if (result.length > MAX_LOGICAL_LINES) throw bad("Document has too many rendered lines. Shorten it; no text was truncated.");
    }
  }
  return result;
}

type FontRun = { text: string; font: PDFFont };
/** Same non-lossy wrapping as the plain renderer, with actual bold font metrics
 * and a narrower measure for hanging list indents. Never wrap raw syntax. */
function wrapFormatted(runs: CompositionRun[], regular: PDFFont, bold: PDFFont, size: number, width: number, heading = false): FontRun[][] {
  const characters: { text: string; font: PDFFont; width: number }[] = [];
  const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
  const metrics = new Map<string, number>();
  for (const run of runs) {
    const font = heading || run.bold ? bold : regular;
    supported(font, run.text, "Document body");
    for (const { segment } of Array.from(segmenter.segment(run.text))) {
      const key = `${font.ref}:${segment}`;
      let advance = metrics.get(key);
      if (advance === undefined) { advance = font.widthOfTextAtSize(segment, size); metrics.set(key, advance); }
      characters.push({ text: segment, font, width: advance });
    }
  }
  const lines: FontRun[][] = [];
  function parts(start: number, end: number) {
    const result: FontRun[] = [];
    for (let index = start; index < end; index++) {
      const character = characters[index], previous = result[result.length - 1];
      if (previous?.font === character.font) previous.text += character.text;
      else result.push({ text: character.text, font: character.font });
    }
    return result;
  }
  function measure(line: FontRun[]) { return line.reduce((sum, run) => sum + run.font.widthOfTextAtSize(run.text, size), 0); }
  for (let start = 0; start < characters.length;) {
    let end = start, advance = 0, breakAt = -1;
    while (end < characters.length && advance + characters[end].width <= width) {
      advance += characters[end].width;
      if (characters[end].text === " ") breakAt = end + 1;
      end++;
    }
    if (end === start) throw bad("A text character cannot fit within the document margins. No text was truncated.");
    if (end < characters.length && breakAt > start) end = breakAt;
    let line = parts(start, end);
    while (measure(line) > width + 0.01 && end > start + 1) { end--; line = parts(start, end); }
    if (measure(line) > width + 0.01) throw bad("Text cannot fit within the document margins. No text was truncated.");
    lines.push(line); start = end;
    if (lines.length > MAX_LOGICAL_LINES) throw bad("Document has too many rendered lines. Shorten it; no text was truncated.");
  }
  return lines.length ? lines : [[]];
}

/** Pure native source renderer: fixed local fonts, no HTML, external assets,
 * database, native document writes, legal text, forms, annotations or actions.
 * Draft saves may retain unfinished text; rendering requires a nonblank body. */
export async function renderWorkspaceComposition(title: string, composition: AvowComposition): Promise<{ bytes: Uint8Array; pages: number; suggestedFields: [] }> {
  const parsedTitle = titleInput.safeParse(title), parsed = compositionInput.safeParse(composition);
  if (!parsedTitle.success) throw bad("Enter a document title of 1–256 characters before rendering.");
  if (!parsed.success) throw bad("Document composition must contain body text up to 30,000 characters and only an optional supported format (formatted-v1).");
  const body = parsed.data.body, documentTitle = parsedTitle.data;
  if (!body.trim()) throw bad("Enter document body text before rendering the preview.");
  controls(documentTitle, "Document title"); controls(body, "Document body");
  if (body.replace(/\r\n?/g, "\n").split("\n").length > MAX_LOGICAL_LINES)
    throw bad("Document has too many paragraph lines. Shorten it; no text was truncated.");
  const formattedBlocks = parsed.data.format ? parseComposition(body, parsed.data.format) : null;
  if (formattedBlocks && !formattedBlocks.some(block => block.runs.some(run => run.text.trim())))
    throw bad("Enter document body text before rendering the preview.");
  const pdf = await PDFDocument.create();
  const available = await fontBytes();
  let regular: PDFFont, bold: PDFFont;
  if (available) {
    pdf.registerFontkit(fontkit);
    [regular, bold] = await Promise.all([pdf.embedFont(available[0], { subset: true }), pdf.embedFont(available[1], { subset: true })]);
  } else {
    [regular, bold] = await Promise.all([pdf.embedFont(StandardFonts.Helvetica), pdf.embedFont(StandardFonts.HelveticaBold)]);
  }
  supported(regular, body, "Document body"); supported(bold, documentTitle, "Document title");
  const titleLines = wrap(bold, documentTitle, TITLE_SIZE), bodyLines = formattedBlocks ? [] : wrap(regular, body, BODY_SIZE);
  pdf.setTitle(documentTitle);
  pdf.setCreator("AvowPrint by Whip");
  pdf.setProducer("AvowPrint native document composer");
  // Stable metadata avoids adding unrelated current-time content to previews.
  pdf.setCreationDate(new Date(0)); pdf.setModificationDate(new Date(0));
  let page: PDFPage, y: number;
  function addPage() {
    if (pdf.getPageCount() >= MAX_PAGES) throw bad("Document exceeds 250 Letter pages. Shorten the text; no text was truncated or stored.");
    page = pdf.addPage([WIDTH, HEIGHT]);
    page.drawText("AvowPrint by Whip", { x: MARGIN, y: HEIGHT - MARGIN, font: regular, size: 9, color: BLACK });
    y = TOP;
  }
  function draw(line: string, font: PDFFont, size: number, leading: number) {
    if (y < BOTTOM) addPage();
    if (line) page.drawText(line, { x: MARGIN, y, font, size, color: BLACK });
    y -= leading;
  }
  addPage();
  for (const line of titleLines) draw(line, bold, TITLE_SIZE, TITLE_LEADING);
  y! -= 10;
  if (!formattedBlocks) {
    // Do not reinterpret or alter the historical plain-text rendering path.
    for (const line of bodyLines) draw(line, regular, BODY_SIZE, BODY_LEADING);
  } else {
    let renderedLines = 0;
    for (const block of formattedBlocks) {
      const heading = block.kind === "heading";
      const size = heading ? (block.level === 1 ? 16 : block.level === 2 ? 14 : 12) : BODY_SIZE;
      const leading = heading ? size + 6 : BODY_LEADING;
      const marker = block.kind === "bullet" ? "•" : block.kind === "numbered" ? `${block.number}.` : "";
      if (marker) supported(regular, marker, "List marker");
      const indent = marker ? Math.max(18, regular.widthOfTextAtSize(marker, size) + 8) : 0;
      const lines = wrapFormatted(block.runs, regular, bold, size, TEXT_WIDTH - indent, heading);
      if (heading) y! -= 6;
      for (const [index, line] of Array.from(lines.entries())) {
        if (++renderedLines > MAX_LOGICAL_LINES) throw bad("Document has too many rendered lines. Shorten it; no text was truncated.");
        if (y! < BOTTOM) addPage();
        if (index === 0 && marker) page!.drawText(marker, { x: MARGIN, y: y!, font: regular, size, color: BLACK });
        let x = MARGIN + indent;
        for (const run of line) {
          page!.drawText(run.text, { x, y: y!, font: run.font, size, color: BLACK });
          x += run.font.widthOfTextAtSize(run.text, size);
        }
        y! -= leading;
      }
      if (heading) y! -= 3;
    }
  }
  const pages = pdf.getPageCount();
  for (const [index, current] of Array.from(pdf.getPages().entries())) {
    const text = `${index + 1} / ${pages}`;
    current.drawText(text, { x: WIDTH - MARGIN - regular.widthOfTextAtSize(text, 9), y: 36, font: regular, size: 9, color: BLACK });
    // pdf-lib initializes an empty annotation array while drawing. This native
    // source contains no annotation, field or action; omit even the empty tree.
    current.node.delete(PDFName.of("Annots"));
  }
  // No getForm(): even an empty AcroForm tree is unnecessary for static source.
  const bytes = await pdf.save();
  if (bytes.length > MAX_BYTES) throw bad("Document exceeds the 150 MB PDF limit. Shorten it; nothing was stored.");
  return { bytes, pages, suggestedFields: [] };
}
