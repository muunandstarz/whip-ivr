import { jsPDF } from "jspdf";
const HEADER = ["Whip Claims Management", "P.O. Box 10622 Rockville, MD 20849-0622", "(855) 906-5949 | claims@drivewhip.com"];
const FOOTER = "Whip Claims Management | PO BOX 10622 Rockville, MD 20850 | (855) 906-5949";
const WIN_ANSI_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ".split(""));
const TABLE_WIDTHS = [180, 65, 65, 65, 141];
const TABLE_LABELS = ["Line", "Demanded", "Supported", "Adjustment", "Reason"];
const TABLE_ROW = /^(.*) \| (\$\d+\.\d{2}) \| (\$\d+\.\d{2}) \| (\$\d+\.\d{2}) \| (.*)$/;

/** Recipient text only; internal SOP notes and source pages never enter this renderer. */
export function createPdSopLetterPdf(text: string, logoBase64: string): Uint8Array {
  if (!text.trim() || text.length > 60_000) throw new Error("The letter is empty or exceeds the five-page limit. Shorten it before generating a PDF.");
  for (const character of text) {
    const code = character.codePointAt(0)!;
    if (!"\n\r\t".includes(character) && !(code >= 32 && code <= 126) && !(code >= 160 && code <= 255 && code !== 173) && !WIN_ANSI_EXTRA.has(character)) throw new Error(`The letter contains a character unsupported by the standard letter font (U+${code.toString(16).toUpperCase()}). No PDF was generated.`);
  }
  if (!logoBase64 || logoBase64.length > 8 * 1024 * 1024) throw new Error("The official Whip logo is required.");
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "letter", compress: true, putOnlyUsedFonts: true });
  const image = doc.getImageProperties(logoBase64);
  if (!Number.isFinite(image.width) || !Number.isFinite(image.height) || image.width <= 0 || image.height <= 0 || !["PNG", "JPEG"].includes(image.fileType.toUpperCase())) throw new Error("The official Whip logo could not be read.");
  doc.setProperties({ title: "Claim correspondence", author: "Whip Claims Management", creator: "Whip Claims Management" });
  function letterhead() {
    const scale = Math.min(95 / image.width, 43 / image.height);
    doc.addImage(logoBase64, image.fileType, 48, 46, image.width * scale, image.height * scale);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(0, 0, 0);
    HEADER.forEach((line, index) => doc.text(line, 564, 54 + index * 12, { align: "right" }));
    doc.setDrawColor(190); doc.setLineWidth(0.5); doc.line(48, 103, 564, 103);
    doc.setFontSize(10);
  }
  letterhead();
  let y = 124;
  function columns() {
    doc.setFontSize(9);
    let x = 48;
    TABLE_LABELS.forEach((label, index) => { doc.text(label, x + 3, y); x += TABLE_WIDTHS[index]; });
    doc.setDrawColor(170); doc.line(48, y + 5, 564, y + 5); y += 19;
  }
  function ensure(height: number, repeatColumns = false) {
    if (y + height <= 716) return;
    if (doc.getNumberOfPages() >= 5) throw new Error("The letter exceeds five pages. Shorten it; no PDF was generated.");
    doc.addPage(); letterhead(); y = 124;
    if (repeatColumns) columns();
    if (y + height > 716) throw new Error("An adjustment row is too long for one page. Shorten the reason without omitting its evidence.");
  }
  const paragraphs = text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n");
  let table = false;
  for (let index = 0; index < paragraphs.length; index++) {
    const paragraph = paragraphs[index];
    if (paragraph === "Line | Demanded | Supported | Adjustment | Reason") { ensure(30); columns(); table = true; continue; }
    const row = table ? TABLE_ROW.exec(paragraph) : null;
    if (row) {
      const cells = row.slice(1);
      // Preserve multiline review-note reasons inside their actual table cell.
      while (index + 1 < paragraphs.length && paragraphs[index + 1] && !TABLE_ROW.test(paragraphs[index + 1])) cells[4] += `\n${paragraphs[++index]}`;
      doc.setFontSize(9);
      const wrapped = cells.map((cell, column) => doc.splitTextToSize(cell, TABLE_WIDTHS[column] - 7) as string[]);
      const height = Math.max(1, ...wrapped.map(lines => lines.length)) * 12 + 7;
      ensure(height, true); doc.setFontSize(9);
      let x = 48;
      wrapped.forEach((lines, column) => {
        lines.forEach((line, offset) => doc.text(line, column > 0 && column < 4 ? x + TABLE_WIDTHS[column] - 4 : x + 3, y + offset * 12, { align: column > 0 && column < 4 ? "right" : "left" }));
        x += TABLE_WIDTHS[column];
      });
      y += height; doc.setDrawColor(210); doc.line(48, y - 10, 564, y - 10); continue;
    }
    table = false; doc.setFontSize(10);
    if (!paragraph) { ensure(7); y += 7; continue; }
    for (const line of doc.splitTextToSize(paragraph, 516) as string[]) { ensure(12); doc.setFontSize(10); doc.text(line, 48, y); y += 12; }
  }
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page); doc.setFontSize(7); doc.setTextColor(65, 65, 65);
    doc.text(FOOTER, 306, 750, { align: "center" });
    if (pages > 1) doc.text(`Page ${page} of ${pages}`, 564, 766, { align: "right" });
  }
  return new Uint8Array(doc.output("arraybuffer"));
}
