import type { jsPDF } from "jspdf";
import { money, type PipReviewLine, type PipReviewResult, type PipState } from "./pipBillReviewRules";

export type PipCorrespondence = {
  preparedDate: string;
  delivery: string;
  recipient: string;
  recipientAddress: string;
  attention: string;
  greeting: string;
  payees: string;
  paymentAddress: string;
  reviewBasis: string;
  reconsideration: string;
  additionalText: string;
  cc: string;
  issued: boolean;
  issuedDate: string;
  handlerName: string;
  handlerTitle: string;
  handlerPhone: string;
  handlerEmail: string;
};
export type PipDocumentInput = {
  result: PipReviewResult;
  state: PipState;
  claimNumber: string;
  memberName: string;
  dateOfLoss: string;
  pipLimit: number;
  pipUsed: number;
  localityLabel: string;
  correspondence: PipCorrespondence;
  addLetterhead: (doc: jsPDF) => number;
  addFooter: (doc: jsPDF) => void;
};
const round = (n: number) => Math.round(n * 100) / 100;
export function pipLineAmounts(line: PipReviewLine) {
  const reasonable = line.preLimitAllowed ?? line.allowed;
  const limit = line.limitReduction ?? 0;
  const coordination = line.coordinationReduction ?? 0;
  const reviewAdjustment = round(Math.max(0, line.billed - reasonable));
  const bundled = line.appliedReductions.some(value => value === "Bundled service" || value === "NCCI edit") ? reviewAdjustment : 0;
  return { reasonable, paid: line.allowed, notPaid: round(line.billed - line.allowed), chargeAdjustments: round(reviewAdjustment - bundled), bundled, limit, coordination };
}
export function pipBreakdown(result: PipReviewResult) {
  const totals = result.lines.reduce((sum, line) => {
    const value = pipLineAmounts(line);
    for (const key of Object.keys(sum) as Array<keyof typeof sum>) sum[key] = round(sum[key] + value[key]);
    return sum;
  }, { reasonable: 0, paid: 0, notPaid: 0, chargeAdjustments: 0, bundled: 0, limit: 0, coordination: 0 });
  return totals;
}
export function pipLineStatus(line: PipReviewLine) {
  if (/manual review is required/i.test(line.reason)) return "REVIEW REQUIRED";
  const value = pipLineAmounts(line);
  if (value.limit > 0) return value.paid > 0 ? "PARTIAL" : "PIP EXHAUSTED";
  if (value.coordination > 0) return "COORDINATED";
  if (value.paid <= 0 && line.billed > 0) return "DENIED";
  return value.paid < line.billed ? "REDUCED" : "PAID";
}
export function pipDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[2]}/${match[3]}/${match[1]}` : value || "[Date not provided]";
}
export function pipPaymentLabel(input: PipDocumentInput) { return input.correspondence.issued ? "Paid" : "Proposed payment"; }
export function pipReviewNotes(input: PipDocumentInput) {
  const b = pipBreakdown(input.result);
  return [
    input.correspondence.reviewBasis.trim() || "The enclosed EOR records the line-specific review basis. Reference values are internal review references, not a licensed pricing database or a verified current Medicare fee schedule. Confirm applicable policy terms, clinical evidence and benchmark support before relying on the determination.",
    `Charge / other review adjustments: ${money(b.chargeAdjustments)}. Services not separately payable: ${money(b.bundled)}. Benefit-limit allocation: ${money(b.limit)}.${b.coordination ? ` Health-insurance coordination: ${money(b.coordination)}.` : ""} Each amount is shown separately; unpaid charges are not all fee reductions.`,
    input.correspondence.issued ? `Current payment is identified as issued by the preparing handler${input.correspondence.issuedDate ? ` on ${pipDate(input.correspondence.issuedDate)}` : ""}; this workspace does not issue or transmit payment.` : "Amounts labeled PAID in the line tables are proposed allocations for this review, not confirmation of an issued payment. This workspace does not issue or transmit payment.",
    input.correspondence.reconsideration.trim() || "For reconsideration, identify the disputed service line and provide supporting records or corrected billing to the assigned claims handler. No appeal deadline is supplied by this template.",
  ];
}
