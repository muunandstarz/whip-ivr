import { jsPDF } from "jspdf";
import { money, PIP_STATE_CONFIG, type PipReviewLine } from "./pipBillReviewRules";
import { pipPreparedByText } from "./pipPreparedBy";
import {
  pipBreakdown,
  pipDate,
  pipLineAmounts,
  pipLineStatus,
  pipPaymentLabel,
  pipReviewNotes,
  type PipDocumentInput,
} from "./pipDocumentModel";

const MARGIN = 42;
const BODY_BOTTOM_RESERVE = 46;
const FONT = 8;
const LEADING = 10;
const PAD = 3;
const round = (value: number) => Math.round(value * 100) / 100;
const provided = (value: string) => value || "[Not provided]";

type Column = { label: string; width: number; right?: boolean; money?: boolean };
type TableScope = { continuation: () => void; columns: Column[] };

/** Text is measured with the same font used to paint it; even unbroken IDs wrap. */
function wrap(doc: jsPDF, text: string, width: number, size = FONT, bold = false): string[] {
  doc.setFont("helvetica", bold ? "bold" : "normal");
  doc.setFontSize(size);
  const result: string[] = [];
  for (const paragraph of String(text).replace(/\r\n?/g, "\n").split("\n")) {
    if (!paragraph) { result.push(""); continue; }
    // A small safety allowance avoids rounding/kerning clipping in PDF viewers.
    const lines = doc.splitTextToSize(paragraph, width - 0.5) as string[];
    for (const line of lines) {
      if (doc.getTextWidth(line) <= width) { result.push(line); continue; }
      // jsPDF's own long-word splitter can slightly overrun a narrow cell.
      let part = "";
      for (const char of line) {
        if (part && doc.getTextWidth(part + char) > width - 0.5) {
          result.push(part); part = "";
        }
        part += char;
      }
      result.push(part);
    }
  }
  return result.length ? result : [""];
}

class ReviewPdf {
  readonly doc: jsPDF;
  readonly width: number;
  readonly right: number;
  readonly bottom: number;
  y: number;
  scope?: TableScope;

  constructor(readonly input: PipDocumentInput, readonly title: string, landscape: boolean) {
    this.doc = new jsPDF({ orientation: landscape ? "landscape" : "portrait", unit: "pt", format: "letter", compress: true });
    this.width = this.doc.internal.pageSize.getWidth() - 2 * MARGIN;
    this.right = MARGIN + this.width;
    this.bottom = this.doc.internal.pageSize.getHeight() - BODY_BOTTOM_RESERVE;
    this.doc.setProperties({ title, subject: "PIP bill review", author: "Whip Claims Management" });
    // This callback owns the supplied color logo; it is deliberately never repeated.
    this.y = input.addLetterhead(this.doc);
    if (!Number.isFinite(this.y)) this.y = 76;
    this.heading(title, 15);
  }

  text(text: string, x: number, y: number, size = FONT, bold = false, align: "left" | "right" = "left") {
    this.doc.setFont("helvetica", bold ? "bold" : "normal");
    this.doc.setFontSize(size);
    this.doc.setTextColor(35);
    this.doc.text(text, x, y, { align });
  }

  nextPage() {
    this.doc.addPage();
    this.doc.setFont("helvetica", "normal");
    this.doc.setFontSize(9);
    this.doc.setTextColor(100);
    const claim = `Claim: ${provided(this.input.claimNumber)}`;
    // A full, arbitrarily long claim is retained in the opening identity section.
    const shortClaim = this.doc.getTextWidth(claim) <= this.width * 0.55
      ? claim : "Claim: see full identity in opening section";
    this.doc.text(this.title.includes("Internal") ? "PIP EOR - Internal continuation" : this.title.includes("Log") ? "PIP Log - continuation" : "PIP EOR - continuation", MARGIN, 30);
    this.doc.text(shortClaim, this.right, 42, { align: "right" });
    this.doc.setDrawColor(190);
    this.doc.setLineWidth(0.4);
    this.doc.line(MARGIN, 48, this.right, 48);
    this.y = 61;
    if (this.scope) {
      this.scope.continuation();
      this.tableHeader(this.scope.columns);
    }
  }

  ensure(height: number) {
    if (this.y + height > this.bottom) this.nextPage();
  }

  paragraph(value: string, size = 9, bold = false, after = 4) {
    const leading = size * 1.35;
    for (const line of wrap(this.doc, value, this.width, size, bold)) {
      this.ensure(leading);
      this.text(line, MARGIN, this.y + size, size, bold);
      this.y += leading;
    }
    this.y += after;
  }

  heading(value: string, size = 11) {
    this.ensure(size * 1.5 + 20);
    this.paragraph(value, size, true, 6);
  }

  tableHeader(columns: Column[]) {
    const headerLines = columns.map(column => wrap(this.doc, column.label, column.width - PAD * 2, FONT, true));
    const height = Math.max(...headerLines.map(lines => lines.length)) * LEADING + PAD * 2;
    // Only invoked after reserving enough room, or at the top of a continuation.
    this.doc.setFillColor("#ebebeb");
    this.doc.setDrawColor(170);
    this.doc.rect(MARGIN, this.y, this.width, height, "FD");
    let x = MARGIN;
    columns.forEach((column, index) => {
      headerLines[index].forEach((line, row) => this.text(line, x + PAD, this.y + PAD + FONT + row * LEADING, FONT, true));
      x += column.width;
    });
    this.y += height;
  }

  startTable(columns: Column[], continuation: () => void) {
    if (this.y + 65 > this.bottom) { this.nextPage(); continuation(); }
    this.scope = { columns, continuation };
    this.tableHeader(columns);
  }

  endTable() { this.scope = undefined; this.y += 10; }

  row(cells: string[], columns: Column[], number: number, shaded = false) {
    const lines = cells.map((value, index) => {
      if (columns[index].money) {
        this.doc.setFont("helvetica", "normal"); this.doc.setFontSize(FONT);
        if (this.doc.getTextWidth(value) > columns[index].width - PAD * 2 + 0.1) {
          throw new Error("A monetary value exceeds its measured PIP document column.");
        }
        return [value];
      }
      return wrap(this.doc, value, columns[index].width - PAD * 2);
    });
    const lineCount = Math.max(...lines.map(value => value.length));
    const totalHeight = lineCount * LEADING + PAD * 2;
    // Keep ordinary rows intact. Truly oversized rows flow in measured fragments.
    const freshCapacity = this.bottom - 130;
    if (totalHeight <= freshCapacity && this.y + totalHeight > this.bottom) this.nextPage();
    let offset = 0;
    while (offset < lineCount) {
      if (this.bottom - this.y < LEADING + PAD * 2) this.nextPage();
      if (offset > 0) {
        this.ensure(LEADING * 2 + PAD * 2);
        this.text(`Service line ${number} - continued; amounts appear on its first segment.`, MARGIN + PAD, this.y + FONT, FONT);
        this.y += LEADING + 3;
      }
      const count = Math.min(lineCount - offset, Math.floor((this.bottom - this.y - PAD * 2) / LEADING));
      if (count <= 0) { this.nextPage(); continue; }
      const height = count * LEADING + PAD * 2;
      this.doc.setDrawColor(205);
      this.doc.setLineWidth(0.3);
      if (shaded) { this.doc.setFillColor("#f7f7f7"); this.doc.rect(MARGIN, this.y, this.width, height, "F"); }
      this.doc.rect(MARGIN, this.y, this.width, height);
      let x = MARGIN;
      columns.forEach((column, index) => {
        if (index) this.doc.line(x, this.y, x, this.y + height);
        for (let row = 0; row < count; row++) {
          const value = lines[index][offset + row];
          if (value !== undefined && value !== "") this.text(value, column.right ? x + column.width - PAD : x + PAD, this.y + PAD + FONT + row * LEADING, FONT, false, column.right ? "right" : "left");
        }
        x += column.width;
      });
      this.y += height;
      offset += count;
      if (offset < lineCount) this.nextPage();
    }
  }

  finish() {
    this.scope = undefined;
    const pages = this.doc.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
      this.doc.setPage(page);
      this.input.addFooter(this.doc);
      this.doc.setFont("helvetica", "normal");
      this.doc.setFontSize(7.5);
      this.doc.setTextColor(100);
      this.doc.text(`Page ${page} of ${pages}`, this.right, this.doc.internal.pageSize.getHeight() - 32, { align: "right" });
    }
    this.doc.setPage(1);
    return this.doc;
  }
}

function billedTotal(lines: PipReviewLine[]) {
  return lines.reduce((sum, line) => round(sum + line.billed), 0);
}

function benefitIdentity(pdf: ReviewPdf) {
  const input = pdf.input;
  const current = pipBreakdown(input.result).paid;
  pdf.paragraph(`Coverage: Personal injury protection (PIP). Coverage limit: ${money(input.pipLimit)}.`, 9);
  pdf.paragraph(`Prior benefits used: ${money(input.pipUsed)}. Current ${pipPaymentLabel(input).toLowerCase()}: ${money(current)}. Remaining benefit: ${money(input.result.pipRemaining)}.`, 9);
}

function identity(pdf: ReviewPdf) {
  const input = pdf.input;
  pdf.paragraph(`Claim number: ${provided(input.claimNumber)}`, 9.5);
  pdf.paragraph(`Member / claimant: ${provided(input.memberName)}`, 9.5);
  pdf.paragraph(`Date of loss: ${pipDate(input.dateOfLoss)}. Prepared: ${pipDate(input.correspondence.preparedDate)}.`, 9);
  pdf.paragraph(`Jurisdiction: ${PIP_STATE_CONFIG[input.state].name} (${input.state}). Locality / review reference: ${provided(input.localityLabel)}.`, 9);
  benefitIdentity(pdf);
  pdf.paragraph(input.correspondence.issued
    ? `Payment marked issued by preparing handler${input.correspondence.issuedDate ? ` on ${pipDate(input.correspondence.issuedDate)}` : ""}; this workspace does not issue or transmit payment.`
    : "Prepared review - not a payment issuance. PAID means a proposed allocation, not confirmation of actual payment.", 8.5);
  pdf.y += 3;
}

function totals(pdf: ReviewPdf, lines: PipReviewLine[], label: string) {
  const breakdown = pipBreakdown({ ...pdf.input.result, lines });
  const billed = billedTotal(lines);
  const percent = billed ? (breakdown.notPaid / billed * 100).toFixed(2) : "0.00";
  pdf.heading(label, 10);
  pdf.paragraph(`Billed: ${money(billed)}. ${pipPaymentLabel(pdf.input)} (PAID): ${money(breakdown.paid)}. Not paid: ${money(breakdown.notPaid)}.`, 9, true);
  pdf.paragraph(`Not-paid / billed reduction: ${percent}% (includes all adjustment categories, not solely price reductions).`, 8.5);
}

function summaries(pdf: ReviewPdf) {
  const b = pipBreakdown(pdf.input.result);
  pdf.heading("Adjustment and benefit summary");
  const rows: Array<[string, number]> = [
    ["Charge / other review adjustments", b.chargeAdjustments],
    ["Services not separately payable (bundled / NCCI)", b.bundled],
    ["Benefit-limit allocation", b.limit],
    ["Health-insurance coordination", b.coordination],
    ["Total not paid (all categories)", b.notPaid],
    ["Reviewed amount before limit / coordination (Reasonable*)", b.reasonable],
  ];
  rows.forEach(([label, value]) => pdf.paragraph(`${label}: ${money(value)}.`, 9));
  benefitIdentity(pdf);
}

function reviewNotes(pdf: ReviewPdf, internal: boolean) {
  pdf.heading("How these bills were reviewed");
  pdf.paragraph("Reasonable* is the reviewed amount before benefit-limit and coordination reductions when available; otherwise it is the supplied allowed amount. It is not a legal opinion or proof of clinical necessity or an applicable legal fee schedule.", 9);
  pdf.paragraph("MEDICARE is a per-unit internal reference, when supplied, not a source-verified authoritative Medicare rate or a verified current fee schedule. No missing reference is inferred. The line-specific reason records the supplied review basis.", 9);
  pipReviewNotes(pdf.input).forEach(note => pdf.paragraph(note, 9));
  benefitIdentity(pdf);
  const c = pdf.input.correspondence;
  pdf.heading("Prepared by", 10);
  pdf.paragraph(`Handler: ${pipPreparedByText(c.handlerName) || "[Name not provided]"}. Title: ${pipPreparedByText(c.handlerTitle) || "[Title not provided]"}.`, 9);
  pdf.paragraph(`Phone: ${provided(c.handlerPhone)}. Email: ${provided(c.handlerEmail)}.`, 9);
  if (internal) {
    pdf.heading("Internal review details - not for external distribution");
    pdf.input.result.flags.forEach(flag => {
      pdf.paragraph(`${flag.severity}: ${flag.title}`, 9, true);
      pdf.paragraph(flag.detail, 9);
    });
    pdf.input.result.lines.forEach((line, index) => {
      if (!line.appliedReductions.length) return;
      pdf.paragraph(`Service line ${index + 1} | ${provided(line.provider)} | ${pipDate(line.dos)} | ${provided(line.cpt)}`, 9, true);
      line.appliedReductions.forEach(reduction => pdf.paragraph(reduction, 9));
    });
    if (!pdf.input.result.flags.length && !pdf.input.result.lines.some(line => line.appliedReductions.length)) pdf.paragraph("No additional internal flags or reduction details were supplied.", 9);
  }
}

/** Reserve one-line financial cells at readable 8 pt; flexible text takes the balance. */
function moneyWidth(doc: jsPDF, values: string[]) {
  doc.setFont("helvetica", "normal"); doc.setFontSize(FONT);
  return Math.max(56, ...values.map(value => Math.ceil(doc.getTextWidth(value) + PAD * 2 + 1)));
}

function eorColumns(pdf: ReviewPdf): Column[] {
  const rows = pdf.input.result.lines;
  const financial = [
    moneyWidth(pdf.doc, rows.map(line => money(line.billed))),
    moneyWidth(pdf.doc, rows.map(line => line.medicareRate === null ? "N/A" : money(line.medicareRate))),
    Math.max(66, moneyWidth(pdf.doc, rows.map(line => money(pipLineAmounts(line).reasonable)))),
    moneyWidth(pdf.doc, rows.map(line => money(pipLineAmounts(line).paid))),
  ];
  const flexible = pdf.width - 52 - 28 - 34 - 75 - financial.reduce((sum, value) => sum + value, 0);
  if (flexible < 120) throw new Error("PIP EOR amounts are too wide for readable Letter columns.");
  const service = Math.min(112, flexible * 0.42);
  return [
    { label: "DOS", width: 52 }, { label: "CODE / SERVICE", width: service },
    { label: "MOD", width: 28 }, { label: "UNITS", width: 34, right: true },
    { label: "BILLED", width: financial[0], right: true, money: true },
    { label: "MEDICARE", width: financial[1], right: true, money: true },
    { label: "REASONABLE*", width: financial[2], right: true, money: true },
    { label: "PAID", width: financial[3], right: true, money: true },
    { label: "STATUS", width: 75 }, { label: "REASON", width: flexible - service },
  ];
}

/** Provider-facing and explicitly internal variants share the exact same line amounts. */
export function renderPipEor(input: PipDocumentInput, internal = false): jsPDF {
  const pdf = new ReviewPdf(input, internal ? "Explanation of Review - PIP (Internal)" : "Explanation of Review - PIP", true);
  identity(pdf);
  if (internal) pdf.paragraph("INTERNAL REVIEW - not for external distribution.", 9, true);
  totals(pdf, input.result.lines, "Review totals");
  const groups = new Map<string, Array<{ line: PipReviewLine; index: number }>>();
  input.result.lines.forEach((line, index) => {
    const rows = groups.get(line.provider) ?? [];
    rows.push({ line, index }); groups.set(line.provider, rows);
  });
  const columns = eorColumns(pdf);
  let providerNumber = 0;
  for (const [provider, rows] of Array.from(groups.entries())) {
    providerNumber++;
    const number = providerNumber;
    pdf.heading(`Provider group ${number} - ${rows.length} service line${rows.length === 1 ? "" : "s"}`, 10);
    pdf.paragraph(`Provider: ${provided(provider)}`, 9, true);
    const providerLines = wrap(pdf.doc, `Provider group ${number} - continued: ${provided(provider)}`, pdf.width, 8.5, true);
    const continuation = () => {
      // Huge provider names are fully retained above, never sliced or repeated until no row fits.
      pdf.paragraph(providerLines.length * 11.5 <= 60
        ? `Provider group ${number} - continued: ${provided(provider)}`
        : `Provider group ${number} - continued (full provider identity in group heading).`, 8.5, true, 4);
    };
    pdf.startTable(columns, continuation);
    rows.forEach(({ line, index }, rowIndex) => {
      const amount = pipLineAmounts(line);
      pdf.row([
        pipDate(line.dos), `${provided(line.cpt)}\n${line.description || line.codeName || "Description not supplied"}`,
        line.modifier || "-", String(line.units), money(line.billed),
        line.medicareRate === null ? "N/A" : money(line.medicareRate),
        money(amount.reasonable), money(amount.paid), pipLineStatus(line), provided(line.reason),
      ], columns, index + 1, rowIndex % 2 === 1);
    });
    pdf.endTable();
    totals(pdf, rows.map(row => row.line), `Provider group ${number} subtotal - ${rows.length} service line${rows.length === 1 ? "" : "s"}`);
  }
  if (!groups.size) pdf.paragraph("No service lines were supplied for this review.", 9);
  totals(pdf, input.result.lines, "Grand totals - all providers");
  summaries(pdf);
  reviewNotes(pdf, internal);
  return pdf.finish();
}

/** Strict calendar validation keeps invalid/absent DOS at the end, in input order. */
function calendarKey(value: string): number | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (!iso && !us) return null;
  const year = Number(iso ? iso[1] : us![3]);
  const month = Number(iso ? iso[2] : us![1]);
  const day = Number(iso ? iso[3] : us![2]);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day); date.setUTCHours(0, 0, 0, 0);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.getTime() : null;
}

function logNote(line: PipReviewLine) {
  const amounts = pipLineAmounts(line);
  if (!/^(CPT\s|Within\s|Reduced (?:to|as potentially)|Paid as billed|FL PIP pays)/i.test(line.reason)) return `${pipLineStatus(line)}: ${provided(line.reason)}`;
  if (pipLineStatus(line) === "REVIEW REQUIRED") return "Review required - see EOR";
  if (amounts.limit > 0) return amounts.paid > 0 ? "Partial payment - limit reached" : "PIP limit exhausted";
  if (amounts.coordination > 0) return "Health-insurance coordination - see EOR";
  if (amounts.bundled > 0) return "Bundled / not separately payable";
  const knownAdjustment = line.appliedReductions.some(value => ["MD reasonableness benchmark", "Fee schedule cap", "Florida 80% PIP payment", "MA WC fee schedule"].includes(value) || value.startsWith("MUE max "));
  if (knownAdjustment) return "Reduced - see full EOR rationale";
  if (amounts.paid === line.billed && !line.appliedReductions.length) return "Paid as billed*";
  // Preserve unfamiliar supplied reasons; only known deterministic classifications are condensed.
  return `${pipLineStatus(line)}: ${provided(line.reason)}`;
}

export function renderPipLog(input: PipDocumentInput): jsPDF {
  const pdf = new ReviewPdf(input, "PIP Log - chronological benefit review", false);
  identity(pdf);
  pdf.paragraph("Valid dates of service are listed chronologically; missing or invalid dates follow in original order. Amounts are copied from the review, not reallocated by this display order.", 8.5);
  pdf.paragraph("Notes summarize known review categories; the enclosed EOR retains each complete service description and rationale. *PAID / paid as billed means proposed allocation unless actual issuance is confirmed.", 8);
  const widths = [
    moneyWidth(pdf.doc, input.result.lines.map(line => money(line.billed))),
    moneyWidth(pdf.doc, input.result.lines.map(line => money(pipLineAmounts(line).paid))),
    moneyWidth(pdf.doc, input.result.lines.map(line => money(pipLineAmounts(line).notPaid))),
  ];
  const flexible = pdf.width - 52 - 44 - 34 - widths.reduce((sum, width) => sum + width, 0);
  if (flexible < 120) throw new Error("PIP log amounts are too wide for readable Letter columns.");
  const providerWidth = Math.min(96, flexible * 0.42);
  const columns: Column[] = [
    { label: "DOS", width: 52 }, { label: "PROVIDER", width: providerWidth },
    { label: "CODE", width: 44 }, { label: "UNITS", width: 34, right: true },
    { label: "BILLED", width: widths[0], right: true, money: true },
    { label: "PAID", width: widths[1], right: true, money: true },
    { label: "NOT PAID", width: widths[2], right: true, money: true },
    { label: "NOTES", width: flexible - providerWidth },
  ];
  const sorted = input.result.lines.map((line, index) => ({ line, index, date: calendarKey(line.dos) }))
    .sort((a, b) => a.date === null ? b.date === null ? a.index - b.index : 1 : b.date === null ? -1 : a.date - b.date || a.index - b.index);
  pdf.startTable(columns, () => pdf.paragraph("Chronological service log - continued", 8.5, true));
  sorted.forEach(({ line, index }, rowIndex) => {
    const amounts = pipLineAmounts(line);
    pdf.row([
      pipDate(line.dos), provided(line.provider), provided(line.cpt), String(line.units),
      money(line.billed), money(amounts.paid), money(amounts.notPaid),
      logNote(line),
    ], columns, index + 1, rowIndex % 2 === 1);
  });
  pdf.endTable();
  if (!sorted.length) pdf.paragraph("No service lines were supplied for this review.", 9);
  totals(pdf, input.result.lines, "Grand totals - chronological log");
  summaries(pdf);
  pdf.heading("Allocation notes and contact");
  pdf.paragraph("See the enclosed EOR for every complete service description and review rationale. Its Medicare reference is not a source-verified authoritative Medicare rate; Reasonable* is the reviewed amount before benefit-limit or coordination adjustments, not a legal or clinical conclusion.", 8.5);
  if (input.correspondence.reviewBasis.trim()) pdf.paragraph(input.correspondence.reviewBasis, 8.5);
  const notes = pipReviewNotes(input);
  pdf.paragraph(notes[2]!, 8.5);
  pdf.paragraph(notes[3]!, 8.5);
  const c = input.correspondence;
  pdf.paragraph(`Handler: ${pipPreparedByText(c.handlerName) || "[Name not provided]"}. Title: ${pipPreparedByText(c.handlerTitle) || "[Title not provided]"}.`, 9);
  pdf.paragraph(`Phone: ${provided(c.handlerPhone)}. Email: ${provided(c.handlerEmail)}.`, 9);
  return pdf.finish();
}
