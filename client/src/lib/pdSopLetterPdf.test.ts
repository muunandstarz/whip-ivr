import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createPdSopLetterPdf } from "./pdSopLetterPdf";
const logo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEklEQVR4nGO8l23CAANMDEgAACSwAYETNb1oAAAAAElFTkSuQmCC";
async function inspect(text: string) {
  const bytes = createPdSopLetterPdf(text, logo);
  const pdf = await PDFDocument.load(bytes);
  const task = getDocument({ data: Uint8Array.from(bytes), useSystemFonts: true, isEvalSupported: false });
  const native = await task.promise;
  try {
    const pages = [];
    for (let page = 1; page <= native.numPages; page++) {
      const content = await (await native.getPage(page)).getTextContent();
      pages.push(content.items.filter(item => "str" in item).map(item => (item as { str: string }).str).join(" "));
    }
    return { bytes, pdf, pages };
  } finally { await task.destroy(); }
}
describe("native SOP letter PDF", () => {
  it("renders recipient text and exact approved header/footer on Letter paper", async () => {
    const result = await inspect("December 14, 2026\nSample Carrier\n\nSubject: Response to subrogation demand\n\nRepair line — $100.01 claimed / $80.00 supported\nReason: Documented duplicate operation.\n\nRespectfully,\nGiovanni Cabrera\nClaims Adjuster");
    expect(new TextDecoder().decode(result.bytes.slice(0, 5))).toBe("%PDF-");
    expect(result.pdf.getPageCount()).toBe(1);
    expect(result.pdf.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    for (const value of ["Sample Carrier", "Response to subrogation demand", "$100.01", "$80.00", "Documented duplicate operation", "Giovanni Cabrera", "20849-0622", "20850"]) expect(result.pages.join()).toContain(value);
    expect(result.pages.join()).not.toMatch(/HANDLER NOTES|Third-party property damage SOP/);
  });
  it("wraps long lines and repeats the standard letterhead without dropping content", async () => {
    const text = Array.from({ length: 90 }, (_, index) => `Line ${index + 1}: documented evidence supports this repair operation.`).join("\n");
    const result = await inspect(text);
    expect(result.pages.length).toBeGreaterThan(1);
    expect(result.pages.join()).toContain("Line 90");
    expect(result.pages.every(page => page.includes("20849-0622") && page.includes("20850"))).toBe(true);
  });
  it("renders actual adjustment columns, wraps exact reasons and keeps monetary cells aligned", async () => {
    const bytes = createPdSopLetterPdf("Subject: Response to subrogation demand\n\nLine | Demanded | Supported | Adjustment | Reason\nRepair operation | $100.01 | $80.00 | $20.01 | Exact documented adjustment.\nSecond evidence line retained.\nAllowed operation | $12.34 | $12.34 | $0.00 | No deduction.\n\nTotal demanded $112.35\nGiovanni Cabrera", logo);
    const task = getDocument({ data: Uint8Array.from(bytes), useSystemFonts: true, isEvalSupported: false });
    const native = await task.promise;
    try {
      expect(native.numPages).toBe(1);
      const content = await (await native.getPage(1)).getTextContent();
      const items = content.items.filter(item => "str" in item) as { str: string; width: number; transform: number[] }[];
      for (const text of ["Repair operation", "$100.01", "$80.00", "$20.01", "Second evidence line retained.", "No deduction.", "Total demanded $112.35", "Giovanni Cabrera"]) expect(items.map(item => item.str).join(" ")).toContain(text);
      const money = ["$100.01", "$80.00", "$20.01"].map(value => items.find(item => item.str === value)!);
      expect(money.every(item => item.transform[5] === money[0].transform[5])).toBe(true);
      expect(money.map(item => Math.round(item.transform[4] + item.width))).toEqual([289, 354, 419]);
      expect(items.map(item => item.str).join(" ")).not.toContain("Repair operation | ");
    } finally { await task.destroy(); }
  });
  it("repeats column headings on continuation pages and preserves the final reason", async () => {
    const rows = Array.from({ length: 16 }, (_, index) => `Operation ${index + 1} | $100.01 | $80.00 | $20.01 | ${"Documented evidence supports the exact reduction. ".repeat(2)}Final reason ${index + 1}.`);
    const result = await inspect(`Subject: Response\n\nLine | Demanded | Supported | Adjustment | Reason\n${rows.join("\n")}\n\nPayment issued $3199.99`);
    expect(result.pages.length).toBeGreaterThan(1);
    expect(result.pages.every(page => page.includes("Demanded") && page.includes("Supported"))).toBe(true);
    expect(result.pages.join()).toContain("Final reason 16.");
    expect(result.pages.join()).toContain("Payment issued $3199.99");
  });
  it.each(["", "x".repeat(60_001), "Unsupported 😀", "Control\u0000character"])("rejects incomplete, excessive or unsupported input", value => expect(() => createPdSopLetterPdf(value, logo)).toThrow());
  it("fails instead of truncating more than five pages", () => expect(() => createPdSopLetterPdf("Line\n".repeat(1000), logo)).toThrow(/five pages/));
  it("never invents a replacement logo", () => {
    expect(() => createPdSopLetterPdf("Letter", "")).toThrow(/official Whip logo/);
    expect(() => createPdSopLetterPdf("Letter", "invalid-logo")).toThrow();
  });
});
