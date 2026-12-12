import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { AVOW_SIGNATURE_MIN_WIDTH_POINTS, AVOW_SIGNATURE_MIN_HEIGHT_POINTS, getAvowSignatureMinimumPercent, getAvowSignatureSizeIssue } from "../shared/avowprintFieldSize";

const signature = (width: number, height: number) => ({ type: "signature" as const, width, height });
const formats = [
  { name: "Letter", width: 612, height: 792 },
  { name: "A4", width: 595.28, height: 841.89 },
  { name: "non-Letter", width: 320, height: 480 },
  { name: "cropped", width: 275.125, height: 405.875 },
];

describe("AvowPrint native physical signature minimum", () => {
  it("retains the authoritative readability minimum", () => {
    expect(AVOW_SIGNATURE_MIN_WIDTH_POINTS).toBe(150);
    expect(AVOW_SIGNATURE_MIN_HEIGHT_POINTS).toBe(15.5);
  });
  it.each(formats)("accepts exact minimum on $name, including percent round-trip noise", size => {
    const field = signature(150 / size.width * 100, 15.5 / size.height * 100);
    const before = { ...field };
    expect(getAvowSignatureSizeIssue(field, size)).toBeNull();
    expect(field).toEqual(before);
    const minimum = getAvowSignatureMinimumPercent(size)!;
    expect(getAvowSignatureSizeIssue(signature(minimum.width, minimum.height), size)).toBeNull();
    expect(minimum.width * size.width / 100).toBeGreaterThanOrEqual(150);
    expect(minimum.height * size.height / 100).toBeGreaterThanOrEqual(15.5);
  });
  it.each(formats)("rejects width or height only 0.01 pt below minimum on $name", size => {
    expect(getAvowSignatureSizeIssue(signature(149.99 / size.width * 100, 15.5 / size.height * 100), size)).toContain("150 by 15.5");
    expect(getAvowSignatureSizeIssue(signature(150 / size.width * 100, 15.49 / size.height * 100), size)).toContain("150 by 15.5");
    expect(getAvowSignatureSizeIssue(signature(90, 15.49 / size.height * 100), size)).not.toBeNull();
  });
  it("explains height-only, width-only and combined problems without blaming an already sufficient dimension", () => {
    const page = formats[0];
    expect(getAvowSignatureSizeIssue(signature(504 / page.width * 100, 12 / page.height * 100), page)).toContain("needs more height; its width is already sufficient");
    expect(getAvowSignatureSizeIssue(signature(120 / page.width * 100, 22 / page.height * 100), page)).toContain("needs more width; its height is already sufficient");
    expect(getAvowSignatureSizeIssue(signature(120 / page.width * 100, 12 / page.height * 100), page)).toContain("needs more width and height");
  });
  it.each(["initials", "name", "date", "text", "checkbox"] as const)("does not change %s size semantics", type => {
    expect(getAvowSignatureSizeIssue({ type, width: 1, height: 1 }, formats[0])).toBeNull();
  });
  it.each([{ width: 0, height: 792 }, { width: 612, height: NaN }, { width: Infinity, height: 792 }])("refuses unknown/nonfinite actual page dimensions", size => {
    expect(getAvowSignatureSizeIssue(signature(90, 90), size)).not.toBeNull();
    expect(getAvowSignatureMinimumPercent(size)).toBeNull();
  });
  it("uses the actual later-page PDF crop rather than assuming the first page or MediaBox", async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([612, 792]);
    const later = pdf.addPage([700, 1000]);
    later.setCropBox(50, 80, 300, 400);
    const field = signature(30, 3);
    expect(getAvowSignatureSizeIssue(field, pdf.getPage(0).getCropBox())).toBeNull();
    expect(getAvowSignatureSizeIssue(field, pdf.getPage(1).getCropBox())).not.toBeNull();
    const min = getAvowSignatureMinimumPercent(pdf.getPage(1).getCropBox())!;
    expect(getAvowSignatureSizeIssue(signature(min.width, min.height), pdf.getPage(1).getCropBox())).toBeNull();
  });
});
