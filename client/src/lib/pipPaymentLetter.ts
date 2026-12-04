import { jsPDF } from "jspdf";
import { money, PIP_STATE_CONFIG } from "./pipBillReviewRules";
import { pipBreakdown, pipDate, pipReviewNotes, type PipDocumentInput } from "./pipDocumentModel";
import { pipPreparedByText } from "./pipPreparedBy";

/** Correspondence is claim-wide; the EOR carries individual service determinations. */
export function renderPipPaymentLetter(input: PipDocumentInput, exhaustionOnly = false) {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const c = input.correspondence;
  const width = 528;
  const bottom = 735;
  let y = input.addLetterhead(doc);
  const continued = () => {
    doc.addPage();
    doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(95);
    const text = doc.splitTextToSize(`PIP correspondence · ${input.claimNumber || "[Claim number]"} · continued`, width) as string[];
    doc.text(text, 42, 32); y = 38 + text.length * 10;
  };
  const ensure = (height: number) => { if (y + height > bottom) continued(); };
  const paragraph = (text: string, bold = false, gap = 9) => {
    if (!text.trim()) return;
    doc.setFont("helvetica", bold ? "bold" : "normal"); doc.setFontSize(10); doc.setTextColor(35);
    const wrapped = doc.splitTextToSize(text, width) as string[];
    // Keep ordinary paragraphs together, but split oversized paragraphs without clipping.
    if (wrapped.length * 13 + gap < bottom - 60) ensure(wrapped.length * 13 + gap);
    wrapped.forEach(line => { ensure(13); doc.setFont("helvetica", bold ? "bold" : "normal"); doc.setFontSize(10); doc.setTextColor(35); doc.text(line, 42, y); y += 13; });
    y += gap;
  };
  const identity = (label: string, value: string) => {
    const wrapped = doc.splitTextToSize(value, width - 99) as string[];
    ensure(wrapped.length * 13 + 4);
    doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(35); doc.text(label, 42, y);
    doc.setFont("helvetica", "normal"); doc.text(wrapped, 141, y, { lineHeightFactor: 1.37 });
    y += wrapped.length * 13 + 3;
  };
  paragraph(pipDate(c.preparedDate));
  if (c.delivery.trim()) paragraph(c.delivery.toUpperCase(), true, 7);
  paragraph([c.recipient.trim() || "[Recipient / representative]", c.recipientAddress.trim()].filter(Boolean).join("\n"), false, 5);
  if (c.attention.trim()) paragraph(`Attention: ${c.attention.trim()}`, false, 10);
  identity("Client / member:", input.memberName || "[Member name]");
  identity("Claim number:", input.claimNumber || "[Full Snapsheet claim number]");
  identity("Date of loss:", pipDate(input.dateOfLoss));
  identity("Coverage:", `Personal Injury Protection · ${PIP_STATE_CONFIG[input.state].name} · Limit ${money(input.pipLimit)}`);
  y += 8;
  paragraph(c.greeting.trim() || (c.attention.trim() ? `Dear ${c.attention.trim()}:` : "Dear Recipient:"));
  const b = pipBreakdown(input.result);
  const dates = input.result.lines.map(line => line.dos).filter(value => /^\d{4}-\d{2}-\d{2}$/.test(value)).sort();
  const dateRange = dates.length ? `, with reported dates of service from ${pipDate(dates[0]!)} through ${pipDate(dates[dates.length - 1]!)}` : "";
  paragraph(exhaustionOnly ? "Re: PIP benefits exhaustion" : "Re: PIP bill review and payment determination", true);
  paragraph(`We have reviewed the submitted demand and medical bills for the above-referenced claim${dateRange}. The review includes ${input.result.lines.length} service lines from ${input.result.providerSummaries.length} provider${input.result.providerSummaries.length === 1 ? "" : "s"}, totaling ${money(input.result.totalBilled)} in billed charges. The enclosed Explanation of Review (EOR) and PIP Payment Log show the complete line-by-line findings and allocation.`);
  paragraph(pipReviewNotes(input)[0]!);
  paragraph(`The review reflects ${money(b.chargeAdjustments)} in charge / other review adjustments and ${money(b.bundled)} for services not separately payable. ${money(b.limit)} was not allocated because of the available PIP limit${b.coordination ? `, and ${money(b.coordination)} is subject to health-insurance coordination` : ""}. These categories are separate; amounts unpaid due to the limit are not described as fee reductions.`);
  // Provider totals use fully measured names, never ellipses or sample identities.
  const tableHeader = () => {
    ensure(24);
    doc.setFillColor(242, 242, 242); doc.setDrawColor(190); doc.rect(42, y, width, 22, "FD");
    doc.setFont("helvetica", "bold"); doc.setFontSize(8.5); doc.setTextColor(45);
    doc.text("PROVIDER", 49, y + 14); doc.text("BILLED", 452, y + 14, { align: "right" });
    doc.text(c.issued ? "PAID" : "PAYMENT*", 563, y + 14, { align: "right" }); y += 22;
  };
  tableHeader();
  input.result.providerSummaries.forEach(provider => {
    doc.setFont("helvetica", "normal"); doc.setFontSize(9);
    const name = doc.splitTextToSize(provider.provider, 287) as string[];
    let offset = 0;
    while (offset < name.length) {
      const space = Math.floor((bottom - y - 12) / 12);
      if (space < 1) { continued(); tableHeader(); continue; }
      const piece = name.slice(offset, offset + space); const height = piece.length * 12 + 10;
      doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(35);
      doc.text(piece, 49, y + 14, { lineHeightFactor: 1.33 });
      if (offset === 0) { doc.text(money(provider.billed), 452, y + 14, { align: "right" }); doc.text(money(provider.allowed), 563, y + 14, { align: "right" }); }
      y += height; doc.setDrawColor(220); doc.line(42, y, 570, y); offset += piece.length;
    }
  });
  ensure(25); doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(30);
  doc.text("TOTAL", 49, y + 16); doc.text(money(input.result.totalBilled), 452, y + 16, { align: "right" }); doc.text(money(input.result.totalAllowed), 563, y + 16, { align: "right" }); y += 33;
  if (!c.issued) paragraph("*Proposed payment allocation only; no payment has been issued or transmitted by this workspace.", false, 8);
  if (c.issued) paragraph(`The preparing handler confirms payment of ${money(input.result.totalAllowed)} was issued${c.issuedDate ? ` on ${pipDate(c.issuedDate)}` : ""}.${c.payees.trim() ? ` Payee(s): ${c.payees.trim()}.` : ""}${c.paymentAddress.trim() ? ` Payment destination: ${c.paymentAddress.trim()}.` : ""}`);
  else paragraph(`Payment of ${money(input.result.totalAllowed)} is proposed for this review, subject to final coverage, source and prior-payment verification.${c.payees.trim() ? ` Proposed payee(s): ${c.payees.trim()}.` : ""}${c.paymentAddress.trim() ? ` Proposed payment destination: ${c.paymentAddress.trim()}.` : ""}`);
  paragraph(`PIP limit: ${money(input.pipLimit)}. Prior payments entered: ${money(input.pipUsed)}. Current review allocation: ${money(input.result.totalAllowed)}. Remaining after this review: ${money(input.result.pipRemaining)}.`);
  if (input.result.pipRemaining <= 0.01) paragraph(c.issued ? "Based on the prior payments entered and the current payment confirmed by the handler, the available PIP benefit is exhausted. Additional bills cannot be paid from this exhausted benefit, subject to correction of the payment record or applicable coverage." : "This proposed allocation would exhaust the remaining PIP benefit. This draft does not confirm actual exhaustion until prior payments and issuance of the current payment are verified.");
  paragraph(`Enclosures: Explanation of Review (EOR); PIP Payment Log.`);
  paragraph(pipReviewNotes(input)[3]!);
  paragraph("This determination concerns first-party PIP benefits only. It does not decide bodily injury damages, liability, other coverage or any separate claim. Nothing in this correspondence is intended to waive applicable rights or policy provisions. Any revised determination remains subject to the relevant coverage, claim facts and supporting evidence.");
  paragraph(c.additionalText);
  ensure(78); paragraph("Sincerely,", false, 12);
  paragraph(pipPreparedByText(c.handlerName) || "[Name not provided]", true, 2);
  paragraph(pipPreparedByText(c.handlerTitle) || "[Title not provided]", false, 2);
  paragraph([c.handlerPhone, c.handlerEmail].filter(Boolean).join(" · "), false, 6);
  if (c.cc.trim()) paragraph(`cc: ${c.cc.trim()}`, false, 3);
  const count = doc.getNumberOfPages();
  for (let page = 1; page <= count; page++) {
    doc.setPage(page); input.addFooter(doc); doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(100);
    doc.text(`Page ${page} of ${count}`, 570, 753, { align: "right" });
  }
  return doc;
}
