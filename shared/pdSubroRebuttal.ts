import { z } from "zod";
import { isFullWhipClaimNumber } from "./insuranceDirect";

export const PD_SUBRO_MAX_BYTES = 3 * 1024 * 1024;
export const PD_SUBRO_MAX_BASE64 = 4 * 1024 * 1024;
export const PD_SUBRO_MAX_TEXT = 60_000;
export const PD_SUBRO_MAX_PAGES = 80;
export const PD_SUBRO_MAX_LINES = 60;
const moneyPattern = /^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/;
export const pdSubroAmountSchema = z
  .string()
  .max(12)
  .refine(
    value => value === "" || moneyPattern.test(value),
    "Enter an unsigned dollar amount with at most two decimal places, no commas or currency symbols."
  );
export function pdSubroCents(value: string): number {
  if (!moneyPattern.test(value))
    throw new Error(
      "A required amount is missing or invalid; use exact dollars and cents."
    );
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
export const pdSubroDollars = (cents: number): string => {
  if (!Number.isSafeInteger(cents) || cents < 0)
    throw new Error("Invalid cent total.");
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
};
export const pdSubroLineSchema = z
  .object({
    id: z.string().min(1).max(80),
    description: z.string().max(240),
    demanded: pdSubroAmountSchema,
    supported: pdSubroAmountSchema,
    decision: z.enum(["allow", "reduce", "exclude", "needs_review"]),
    decisionSource: z.enum(["manual", "coverage_note"]).optional(),
    reason: z.string().max(1200),
    evidence: z.string().max(1200),
    evidenceConfirmed: z.boolean(),
    sourcePage: z.string().max(80),
    aiReasoning: z.string().max(1200),
  })
  .strict();
export type PdSubroLine = z.infer<typeof pdSubroLineSchema>;
export const pdSubroLinesSchema = z
  .array(pdSubroLineSchema)
  .max(PD_SUBRO_MAX_LINES)
  .refine(
    lines => new Set(lines.map(line => line.id)).size === lines.length,
    "Line IDs must be unique."
  );
export function newPdSubroLine(id: string): PdSubroLine {
  return {
    id,
    description: "",
    demanded: "",
    supported: "",
    decision: "needs_review",
    reason: "",
    evidence: "",
    evidenceConfirmed: false,
    sourcePage: "manual",
    aiReasoning: "",
  };
}
const text = z.string().max(240);
export const pdSubroFormSchema = z
  .object({
    date: text,
    carrier: text,
    adjuster: text,
    carrierAddress: z.string().max(600),
    carrierClaimNumber: text,
    whipClaimNumber: text,
    dateOfLoss: text,
    insured: text,
    vehicle: text,
    demandDate: text,
    liabilityPosition: z.string().max(1200),
    payee: text,
    paymentAddress: z.string().max(600),
    handler: text,
    reviewNote: z.string().max(8000),
    instructions: z.string().max(4000),
    headerDemanded: pdSubroAmountSchema,
    priorPayments: pdSubroAmountSchema,
    approvedAmount: pdSubroAmountSchema,
  })
  .strict();
export type PdSubroForm = z.infer<typeof pdSubroFormSchema>;
export const emptyPdSubroForm = (): PdSubroForm => ({
  date: "",
  carrier: "",
  adjuster: "",
  carrierAddress: "",
  carrierClaimNumber: "",
  whipClaimNumber: "",
  dateOfLoss: "",
  insured: "",
  vehicle: "",
  demandDate: "",
  liabilityPosition: "",
  payee: "",
  paymentAddress: "",
  handler: "Giovanni Cabrera",
  reviewNote: "",
  instructions: "",
  headerDemanded: "",
  priorPayments: "",
  approvedAmount: "",
});
export function pdSubroTotals(
  lines: PdSubroLine[],
  headerDemanded: string,
  priorPayments: string
) {
  const blockers: string[] = [];
  const warnings: string[] = [];
  let demanded = 0,
    supported = 0,
    prior = 0;
  const parsed = pdSubroLinesSchema.safeParse(lines);
  if (!parsed.success)
    blockers.push("Line data is invalid or IDs are duplicated.");
  if (!lines.length) blockers.push("Add at least one meaningful demand line.");
  for (let index = 0; index < lines.length; index++) {
    const row = lines[index];
    const label = `Line ${index + 1}`;
    if (!row.description.trim())
      blockers.push(`${label}: operation/description is required.`);
    if (!row.sourcePage.trim())
      blockers.push(
        `${label}: source page or manual source reference is required.`
      );
    let d: number, s: number;
    try {
      d = pdSubroCents(row.demanded);
      demanded += d;
    } catch {
      blockers.push(
        `${label}: demanded amount is required and must be exact cents.`
      );
      continue;
    }
    try {
      s = pdSubroCents(row.supported);
      supported += s;
    } catch {
      blockers.push(
        `${label}: supported amount is required and must be exact cents.`
      );
      continue;
    }
    if (s > d)
      blockers.push(
        `${label}: supported amount cannot exceed demanded amount.`
      );
    if (row.decision === "needs_review")
      blockers.push(
        `${label}: choose allow, reduce or exclude after handler review.`
      );
    if (row.decision === "allow" && s !== d)
      blockers.push(`${label}: an allowed item must not be deducted.`);
    if (row.decision === "exclude" && s !== 0)
      blockers.push(
        `${label}: a not-covered item must have exactly zero supported charges.`
      );
    if (
      (row.decision === "reduce" || row.decision === "exclude") &&
      (!row.reason.trim() || !row.evidence.trim() || !row.evidenceConfirmed)
    )
      blockers.push(
        `${label}: a reduction or exclusion requires the exact handler reason and confirmed documented evidence.`
      );
    if (row.decision === "reduce" && s === d)
      blockers.push(`${label}: choose allow when no adjustment is proposed.`);
    if (row.sourcePage === "manual")
      warnings.push(
        `${label}: manually supplied source; verify against the actual demand/estimate.`
      );
  }
  try {
    prior = pdSubroCents(priorPayments);
  } catch {
    blockers.push(
      "Enter explicit prior payments, including 0.00 when verified none."
    );
  }
  let headerMismatch = false;
  try {
    headerMismatch = pdSubroCents(headerDemanded) !== demanded;
    if (headerMismatch)
      warnings.push(
        "The source/header demand total does not match the sum of entered lines. Reconcile omitted charges, taxes, or repeated lines manually; no deduction is inferred."
      );
  } catch {
    blockers.push("Enter the explicit source/header demanded total.");
  }
  if (prior > supported)
    blockers.push(
      "Prior payments exceed supported charges; reconcile payments before preparing the letter."
    );
  return {
    demanded,
    supported,
    adjustments: Math.max(0, demanded - supported),
    priorPayments: prior,
    payment: Math.max(0, supported - prior),
    headerMismatch,
    blockers,
    warnings,
  };
}
export const pdSubroInputSchema = z
  .object({
    mode: z.enum(["extract", "review", "coverage"]),
    upload: z
      .object({
        fileName: z.string().min(1).max(180),
        mimeType: z.enum([
          "application/pdf",
          "image/png",
          "image/jpeg",
          "image/webp",
        ]),
        base64: z.string().min(4).max(PD_SUBRO_MAX_BASE64),
      })
      .strict()
      .optional(),
    manualSource: z.string().max(PD_SUBRO_MAX_TEXT),
    reviewNote: z.string().max(8000),
    instructions: z.string().max(4000),
    lines: pdSubroLinesSchema,
    headerDemanded: pdSubroAmountSchema,
  })
  .strict()
  .superRefine((input, ctx) => {
    if (!input.upload && !input.manualSource.trim())
      ctx.addIssue({
        code: "custom",
        message: "Upload a demand or estimate, or enter manual source text.",
      });
    if (input.upload && input.manualSource.trim())
      ctx.addIssue({
        code: "custom",
        message: "Select one source: upload OR manual text, not both.",
      });
    if (input.mode === "review" && !input.lines.length)
      ctx.addIssue({
        code: "custom",
        message:
          "Extract or enter meaningful lines before reviewing adjustments.",
      });
    if (input.mode === "coverage" && !input.reviewNote.trim())
      ctx.addIssue({
        code: "custom",
        message:
          "Enter a nonempty handler coverage note before classifying coverage.",
      });
    if (JSON.stringify(input).length > PD_SUBRO_MAX_BASE64 + 100_000)
      ctx.addIssue({
        code: "custom",
        message:
          "The total request is too large. No partial packet will be analyzed.",
      });
  });
export type PdSubroInput = z.infer<typeof pdSubroInputSchema>;
export const pdSubroProposalSchema = z
  .object({
    status: z.literal("pending_proposal"),
    lines: pdSubroLinesSchema,
    headerDemanded: pdSubroAmountSchema,
    warnings: z.array(z.string().max(1200)).max(100),
    sourceBasis: z.string().max(600),
    modelId: z.literal("claude-sonnet-4-6"),
    humanReviewRequired: z.literal(true),
  })
  .strict();
export type PdSubroProposal = z.infer<typeof pdSubroProposalSchema>;
const savedSchema = z
  .object({
    version: z.literal(1),
    form: pdSubroFormSchema,
    lines: pdSubroLinesSchema,
  })
  .strict();
export function restorePdSubroDraft(draft?: Record<string, unknown>): {
  form: PdSubroForm;
  lines: PdSubroLine[];
} {
  try {
    const raw = draft?.pdSubroRebuttalDraft;
    if (typeof raw !== "string" || raw.length > 200_000)
      throw new Error("Invalid saved draft");
    const saved = savedSchema.parse(JSON.parse(raw));
    // Saved authority, payment and review confirmations are never restored.
    return {
      form: saved.form,
      lines: saved.lines.map(row => ({ ...row, evidenceConfirmed: false })),
    };
  } catch {
    return { form: emptyPdSubroForm(), lines: [] };
  }
}
export function serializePdSubroDraft(
  form: PdSubroForm,
  lines: PdSubroLine[]
): Record<string, string> {
  return {
    pdSubroRebuttalDraft: JSON.stringify(
      savedSchema.parse({
        version: 1,
        form,
        lines: lines.map(row => ({ ...row, evidenceConfirmed: false })),
      })
    ),
  };
}
export type PdSubroReview = {
  handlerReviewed: boolean;
  authorityApproved: boolean;
  paymentIssuedConfirmed: boolean;
};
export function buildPdSubroLetter(
  form: PdSubroForm,
  lines: PdSubroLine[],
  review: PdSubroReview,
  final: boolean
): string {
  pdSubroFormSchema.parse(form);
  const totals = pdSubroTotals(lines, form.headerDemanded, form.priorPayments);
  const required: (keyof PdSubroForm)[] = [
    "date",
    "carrier",
    "adjuster",
    "carrierAddress",
    "carrierClaimNumber",
    "whipClaimNumber",
    "dateOfLoss",
    "insured",
    "vehicle",
    "demandDate",
    "liabilityPosition",
    "handler",
    "payee",
    "paymentAddress",
  ];
  const blockers = [
    ...totals.blockers,
    ...required.filter(key => !form[key].trim()).map(key => `Complete ${key}.`),
  ];
  if (!review.handlerReviewed)
    blockers.push("Explicit handler review is required.");
  for (const key of ["date", "demandDate", "dateOfLoss"] as const) {
    const value = form[key];
    const date = new Date(`${value}T00:00:00Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== value
    )
      blockers.push(`Enter a valid calendar date (YYYY-MM-DD) for ${key}.`);
  }
  if (!isFullWhipClaimNumber(form.whipClaimNumber))
    blockers.push(
      "Enter the full Whip claim number including the member number and both six-digit suffixes."
    );
  if (/\bJasmine\b/i.test(form.handler))
    blockers.push(
      "Page 17 requires a handler signature other than Jasmine; default signing handler is Giovanni Cabrera."
    );
  if (final) {
    if (totals.headerMismatch)
      blockers.push("Reconcile the header demand total before final export.");
    if (!review.authorityApproved || !review.paymentIssuedConfirmed)
      blockers.push(
        "Final payment-issued wording requires approved authority and explicit handler confirmation that payment is being issued."
      );
    try {
      if (pdSubroCents(form.approvedAmount) !== totals.payment)
        blockers.push(
          "Approved payment amount must equal the exact calculated payment."
        );
    } catch {
      blockers.push("Enter the explicit approved payment amount.");
    }
  }
  if (blockers.length) throw new Error(blockers.join("\n"));
  const usd = (amount: number) => `$${pdSubroDollars(amount)}`;
  const payment = final
    ? `Payment of ${usd(totals.payment)} is being issued to ${form.payee} and will be sent to ${form.paymentAddress}.`
    : `Proposed payment of ${usd(totals.payment)} to ${form.payee} at ${form.paymentAddress} remains pending payment authority and handler confirmation. This draft does not state that payment has been issued.`;
  return `${final ? "" : "DRAFT — NOT FINAL; PAYMENT NOT CONFIRMED\n\n"}${form.date}\n${form.carrier}\nAttn: ${form.adjuster}\n${form.carrierAddress}\n\nSubject                       Response to subrogation demand\nYour claim no.                ${form.carrierClaimNumber}\nOur claim no.                 ${form.whipClaimNumber}\nDate of loss                  ${form.dateOfLoss}\nYour insured / vehicle        ${form.insured} / ${form.vehicle}\n\nDear ${form.adjuster},\n\nWe received your demand dated ${form.demandDate} for ${usd(totals.demanded)} for repairs to your insured's ${form.vehicle}. Our review of the supplied demand or repair estimate and handler-verified documented evidence supports ${usd(totals.supported)} of the ${usd(totals.demanded)} in claimed charges. ${form.liabilityPosition}\nThe adjustments are as follows.\n\nLine | Demanded | Supported | Adjustment | Reason\n${lines.map(row => `${row.description} | ${usd(pdSubroCents(row.demanded))} | ${usd(pdSubroCents(row.supported))} | ${usd(pdSubroCents(row.demanded) - pdSubroCents(row.supported))} | ${row.decision === "exclude" ? "Not covered: " : ""}${row.reason}`).join("\n")}\n\nTotal demanded                ${usd(totals.demanded)}\nLess adjustments              ${usd(totals.adjustments)}\nLess prior payments           ${usd(totals.priorPayments)}\n${final ? "Payment issued" : "Proposed payment (pending)"}          ${usd(totals.payment)}\n${totals.headerMismatch ? "\nDRAFT REVIEW FLAG: source/header total differs from entered lines; reconcile before final export.\n" : ""}\n${payment} If you dispute any adjusted line, send the documentation supporting that line and we will review it. This letter does not waive any right or defense.\n\nRespectfully,\n${form.handler}\nClaims Adjuster\nWhip Claims Management`;
}
