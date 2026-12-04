import { describe, expect, it, vi } from "vitest";
import { jsPDF } from "jspdf";
import { decodePDFRawStream, PDFArray, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { reviewPipBills, type PipBillLine } from "./pipBillReviewRules";
import type { PipDocumentInput } from "./pipDocumentModel";
import { renderPipPaymentLetter } from "./pipPaymentLetter";

function fixture(): PipDocumentInput {
  const lines: PipBillLine[] = [0, 1, 2].map(index => ({ id: String(index), provider: `Synthetic Provider ${index}`, providerType: "medical", dos: "2026-06-03", pos: "11", cpt: "99213", modifier: "", units: 1, billed: 200, dxPointer: "" }));
  const result = reviewPipBills({ state: "MD", locality: "01", pipLimit: 500, pipUsed: 100, emcStatus: "yes", cobStatus: "none", lines });
  return { result, state: "MD", claimNumber: "RCK-9999-900001-900002", memberName: "Synthetic Member", dateOfLoss: "2026-06-01", pipLimit: 500, pipUsed: 100, localityLabel: "Synthetic locality", correspondence: { preparedDate: "2026-12-02", delivery: "VIA EMAIL", recipient: "Synthetic Legal Group", recipientAddress: "100 Example Street\nRockville, MD 20850", attention: "Synthetic Attorney", greeting: "Dear Synthetic Attorney:", payees: "Synthetic Member and Synthetic Legal Group", paymentAddress: "100 Example Street", reviewBasis: "Handler supplied claim-specific evidence and review basis.", reconsideration: "Provide corrected bills and supporting records to the handler.", additionalText: "", cc: "Synthetic Representative", issued: false, issuedDate: "", handlerName: "Synthetic Signer", handlerTitle: "Claims Specialist", handlerPhone: "555-0100 ext. 999", handlerEmail: "handler@example.invalid" }, addLetterhead: vi.fn((doc: jsPDF) => { doc.setFontSize(12); doc.setTextColor(230, 90, 25); doc.text("SYNTHETIC COLOR LOGO", 42, 30); return 76; }), addFooter: vi.fn((doc: jsPDF) => { doc.setFontSize(7); doc.setTextColor(100); doc.text("SYNTHETIC FOOTER", 42, doc.internal.pageSize.getHeight() - 15); }) };
}
async function inspect(doc: jsPDF) {
  const pdf = await PDFDocument.load(doc.output("arraybuffer"));
  const streams = pdf.getPages().map(page => {
    const contents = pdf.context.lookup(page.node.get(PDFName.of("Contents"))!);
    return (contents instanceof PDFArray ? contents.asArray().map(ref => pdf.context.lookup(ref)) : [contents]).map(stream => Buffer.from(decodePDFRawStream(stream as PDFRawStream).decode()).toString("latin1")).join("\n");
  });
  const text = streams.map(stream => Array.from(stream.matchAll(/\(((?:\\[\s\S]|[^\\)])*)\)\s*Tj/g), m => m[1].replace(/\\([()\\])/g, "$1")).join(" ")).join(" ").replace(/\s+/g, " ");
  return { pdf, streams, text };
}
describe("PIP claim-wide payment correspondence real PDF", () => {
  it.each([false, true])("uses the actual edited attribution with wrapping and no invented title (exhaustion %s)", async exhaustion => {
    const input = fixture();
    input.correspondence.handlerName = "Fictional Avery Alexandra Sample " + "Extended Attribution ".repeat(5) + "NameEnd";
    input.correspondence.handlerTitle = "Senior Medical Resolution Coordinator " + "Custom Handler Role ".repeat(5) + "TitleEnd";
    const before = structuredClone(input.result);
    const doc = renderPipPaymentLetter(input, exhaustion); const out = await inspect(doc);
    expect(out.text).toContain(input.correspondence.handlerName); expect(out.text).toContain(input.correspondence.handlerTitle);
    expect(out.text).not.toContain("Synthetic Signer"); expect(input.result).toEqual(before);
    expect(out.text).toContain("no payment has been issued or transmitted");
    for (const [index, stream] of out.streams.entries()) for (const [, block] of stream.matchAll(/BT\n([\s\S]*?)\nET/g)) {
      const position = /(-?[\d.]+) (-?[\d.]+) Td/.exec(block)!;
      const text = /\(((?:\\[\s\S]|[^\\)])*)\)\s*Tj/.exec(block)?.[1].replace(/\\([()\\])/g, "$1") || "";
      if (!/Fictional|Attribution|Custom Handler|TitleEnd|NameEnd|Coordinator/.test(text)) continue;
      const size = Number(/\/F\d+ ([\d.]+) Tf/.exec(block)![1]);
      doc.setFont("helvetica", /\/F2 /.test(block) ? "bold" : "normal"); doc.setFontSize(size);
      expect(Number(position[1]) + doc.getTextWidth(text)).toBeLessThanOrEqual(570.5);
      expect(out.pdf.getPage(index).getHeight() - Number(position[2])).toBeLessThanOrEqual(735);
    }
    input.correspondence.handlerName = " undefined "; input.correspondence.handlerTitle = "\u0000\r\n";
    const missing = await inspect(renderPipPaymentLetter(input, exhaustion));
    expect(missing.text).toContain("[Name not provided]"); expect(missing.text).toContain("[Title not provided]");
    expect(missing.text).not.toMatch(/undefined|Assigned Claims Handler/);
  });

  it("preserves recipient, full identity, all providers, payees, enclosures, reconsideration and complete sign-off", async () => {
    const input = fixture(); const doc = renderPipPaymentLetter(input); const out = await inspect(doc);
    for (const value of ["Synthetic Legal Group", "Synthetic Member", input.claimNumber, "06/01/2026", "12/02/2026", "Synthetic Attorney", "Synthetic Provider 0", "Synthetic Provider 1", "Synthetic Provider 2", "TOTAL", "$600.00", "$400.00", "Synthetic Member and Synthetic Legal Group", "Enclosures: Explanation of Review (EOR); PIP Payment Log.", "Provide corrected bills and supporting records", "Synthetic Signer", "Claims Specialist", "555-0100 ext. 999", "handler@example.invalid", "cc: Synthetic Representative"]) expect(out.text).toContain(value);
    expect(out.text).toContain("would exhaust the remaining PIP benefit"); expect(out.text).toContain("no payment has been issued or transmitted");
    expect(out.text).not.toContain("250%"); expect(out.text).not.toContain("Baltimore");
    expect(input.addLetterhead).toHaveBeenCalledOnce(); expect(input.addFooter).toHaveBeenCalledTimes(out.pdf.getPageCount());
    expect(out.pdf.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
  });
  it("retains every word across long correspondence pages and never repeats the colored first-page letterhead", async () => {
    const input = fixture(); input.correspondence.additionalText = Array.from({ length: 220 }, (_, index) => `Complete statement word${index} with preserved supporting detail.`).join(" ");
    const out = await inspect(renderPipPaymentLetter(input)); expect(out.pdf.getPageCount()).toBeGreaterThan(3);
    for (let i = 0; i < 220; i++) expect(out.text).toContain(`word${i} `);
    expect(out.text).toContain("Synthetic Signer"); expect(out.text).toContain("cc: Synthetic Representative");
    out.streams.forEach((stream, index) => { expect(stream.match(/SYNTHETIC FOOTER/g)).toHaveLength(1); if (index) expect(stream).not.toContain("SYNTHETIC COLOR LOGO"); });
    expect(input.addLetterhead).toHaveBeenCalledOnce();
  });
  it("uses actual-issuance/exhaustion wording only after explicit handler confirmation and preserves ordinary remaining benefits", async () => {
    const input = fixture(); input.correspondence.issued = true; input.correspondence.issuedDate = "2026-12-01";
    const issued = await inspect(renderPipPaymentLetter(input)); expect(issued.text).toContain("was issued on 12/01/2026"); expect(issued.text).toContain("available PIP benefit is exhausted");
    expect(issued.text).not.toContain("would exhaust");
    input.result.pipRemaining = 250; input.correspondence.issued = false;
    const remaining = await inspect(renderPipPaymentLetter(input)); expect(remaining.text).toContain("Remaining after this review: $250.00"); expect(remaining.text).not.toContain("benefit is exhausted"); expect(remaining.text).not.toContain("would exhaust");
  });
});
