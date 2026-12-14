import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  calculateTL, cents, initialTLDraft, TL_ADJUSTMENT_LABEL_MAX,
  TL_MAX_SETTLEMENT_ADJUSTMENTS, tlDraftSchema, tlMoney, validateTLDraft,
  workspaceDraftSchema, emptyAttachments, type TLDraft, type TLSettlementAdjustment,
} from "../shared/avowprint";
import { buildTLContent } from "../shared/tlSettlementContent";

// Synthetic values only: no database, files, external assets, PDFs, email or provider calls.
const sample = (patch: Partial<TLDraft> = {}): TLDraft => ({
  ...initialTLDraft("2026-12-01"), claimantName: "Synthetic Claimant", street: "10 Example Street",
  city: "Example City", state: "MD", zip: "00000", claimantEmail: "claimant@example.invalid",
  salutation: "Ms. Sample", claimNumber: "SYNTHETIC-FULL-000123-2026", dateOfLoss: "2026-11-01",
  vehicle: "2020 Example Model Trim", vin: "1HGCM82633A004352", operatorName: "Synthetic Operator",
  adjustedValue: "2557.65", taxRate: "6.625", dmvFee: "50.00", salvage: "700.00", ...patch,
});
const adjustments = (): TLSettlementAdjustment[] => [
  { id: "addition", label: "Reviewed towing reimbursement", type: "addition", amount: "125.37" },
  { id: "deduction", label: "Agreed separate deduction", type: "deduction", amount: "20.12" },
];
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

describe("post-tax settlement adjustment calculation", () => {
  it.each([
    ["1", 255765, 16944, 5000, 277709, 288234],
    ["2", 185765, 12307, 0, 198072, 208597],
    ["3", 255765, 16944, 5000, 277709, 288234],
    ["4", 255765, 16944, 5000, 277709, 288234],
  ] as const)("preserves tax basis, DMV and salvage in variant %s", (variant, taxable, tax, fee, subtotal, total) => {
    const draft = sample({ variant, settlementAdjustments: adjustments() });
    const money = calculateTL(draft), base = calculateTL({ ...draft, settlementAdjustments: undefined });
    expect(money).toMatchObject({ value: 255765, cccAdjustedACV: 255765, taxable, tax, fee, subtotal, total, adjustmentNet: 10525 });
    expect(money.salvage).toBe(variant === "2" ? 70000 : 0);
    for (const key of ["value", "cccAdjustedACV", "salvage", "taxable", "tax", "fee", "taxRate"] as const) expect(money[key]).toBe(base[key]);
    expect(money.adjustments.map(row => row.cents)).toEqual([12537, 2012]);
    expect(validateTLDraft({ ...draft, storageFacility: "Synthetic yard address" })).toEqual([]);
  });
  it.each(["1", "2", "3", "4"] as const)("rounds half-up before additions and deductions in variant %s", variant => {
    const draft = sample({ variant, adjustedValue: "0.05", salvage: "0", taxRate: "10", dmvFee: "0", settlementAdjustments: [
      { id: "one", label: "One cent addition", type: "addition", amount: "0.01" },
      { id: "two", label: "One cent deduction", type: "deduction", amount: "0.01" },
    ] });
    expect(calculateTL(draft)).toMatchObject({ taxable: 5, tax: 1, total: 6 });
  });
  it("keeps explicit zero distinct from blank and allows a zero final settlement", () => {
    const draft = sample({ adjustedValue: "0", taxRate: "0", dmvFee: "0", settlementAdjustments: [
      { id: "zero", label: "Explicit reviewed zero", type: "deduction", amount: "0.00" },
    ] });
    expect(calculateTL(draft).total).toBe(0);
    expect(buildTLContent(draft).amountRows).toContainEqual({ label: "Explicit reviewed zero (post-tax)", amount: "−$0.00" });
    draft.settlementAdjustments![0].amount = "";
    expect(() => calculateTL(draft)).toThrow(/nonnegative dollar amount/);
  });
  it("rejects a negative final settlement and reports the same generation validation error", () => {
    const draft = sample({ adjustedValue: "1", taxRate: "0", dmvFee: "0", settlementAdjustments: [
      { id: "deduct", label: "Too much", type: "deduction", amount: "1.01" },
    ] });
    expect(() => calculateTL(draft)).toThrow(/cannot be negative/);
    expect(validateTLDraft(draft)).toContain("Settlement amount cannot be negative. Reduce a post-tax deduction or review the vehicle value.");
    expect(() => buildTLContent(draft)).toThrow(/cannot be negative/);
  });
  it("does not reject a temporary negative intermediate sum when reordered rows yield the same nonnegative final total", () => {
    const rows: TLSettlementAdjustment[] = [
      { id: "deduct", label: "Agreed deduction", type: "deduction", amount: "10" },
      { id: "add", label: "Agreed addition", type: "addition", amount: "10" },
    ];
    const draft = sample({ adjustedValue: "1", taxRate: "0", dmvFee: "0", settlementAdjustments: rows });
    expect(calculateTL(draft).total).toBe(100);
    expect(calculateTL({ ...draft, settlementAdjustments: [...rows].reverse() }).total).toBe(100);
  });
  it("deleting a row removes only that amount, while reordering changes table order but not totals", () => {
    const draft = sample({ settlementAdjustments: adjustments() }), before = structuredClone(draft);
    const reversed = { ...draft, settlementAdjustments: [...draft.settlementAdjustments!].reverse() };
    expect(calculateTL(reversed).total).toBe(calculateTL(draft).total);
    expect(buildTLContent(reversed).amountRows.slice(-3, -1).map(row => row.label)).toEqual(["Agreed separate deduction (post-tax)", "Reviewed towing reimbursement (post-tax)"]);
    expect(calculateTL({ ...draft, settlementAdjustments: draft.settlementAdjustments!.slice(0, 1) }).total).toBe(290246);
    expect(draft).toEqual(before);
  });
  it("uses exact cents at the per-amount limit and rejects unsafe integers instead of rounding", () => {
    expect(cents("100000000.00")).toBe(10000000000);
    expect(() => cents("100000000.01")).toThrow(/too large/);
    expect(() => cents("90071992547409.91")).toThrow(/too large/);
    const rows = Array.from({ length: TL_MAX_SETTLEMENT_ADJUSTMENTS }, (_, i): TLSettlementAdjustment => ({ id: `max-${i}`, label: "Reviewed maximum", type: "addition", amount: "100000000.00" }));
    const money = calculateTL(sample({ adjustedValue: "100000000", taxRate: "30", dmvFee: "100000000", settlementAdjustments: rows }));
    expect(money.total).toBe(63000000000);
    expect(Number.isSafeInteger(money.total)).toBe(true);
    rows[0].amount = "90071992547409.92";
    expect(() => calculateTL(sample({ settlementAdjustments: rows }))).toThrow(/Review settlement adjustments/);
  });
});

describe("strict optional settlement adjustment schema", () => {
  it("does not initialize the optional property and preserves a known HEAD legacy draft hash", () => {
    const draft = sample();
    // This exact historical hash predates the explicit new-draft opt-in.
    delete draft.titleReturnInstructions;
    expect(Object.hasOwn(initialTLDraft(), "settlementAdjustments")).toBe(false);
    expect(Object.hasOwn(tlDraftSchema.parse(draft), "settlementAdjustments")).toBe(false);
    expect(hash(tlDraftSchema.parse(draft))).toBe("5d9b8b83b709bcc3f50f185aeff775e2f891bbb64ef79aefbef16ac647945b9d");
  });
  it("round-trips complete rows and their stable identities through save/reopen JSON", () => {
    const draft = { tl: sample({ settlementAdjustments: adjustments() }), recipients: [], fields: [], routing: "sequential", attachments: emptyAttachments() };
    const reopened = workspaceDraftSchema.parse(JSON.parse(JSON.stringify(draft)));
    expect(reopened).toEqual(draft);
    expect(calculateTL(reopened.tl!).total).toBe(288234);
  });
  it.each(["", " ", "-1", "+1", "1.001", "1e2", ".50", "0.", "NaN", "Infinity", "100000000.01", "9007199254740993", "1,2", "$$1", "1$"])("rejects incomplete or invalid amount %j in schema and calculator", amount => {
    const draft = sample({ settlementAdjustments: [{ ...adjustments()[0], amount }] });
    expect(tlDraftSchema.safeParse(draft).success).toBe(false);
    expect(() => calculateTL(draft)).toThrow(/Review settlement adjustments/);
  });
  it("accepts correctly grouped dollars without normalizing persisted strings", () => {
    const draft = sample({ settlementAdjustments: [{ ...adjustments()[0], amount: " $1,234.50 " }] });
    expect(tlDraftSchema.parse(draft)).toEqual(draft);
    expect(calculateTL(draft).adjustments[0].cents).toBe(123450);
  });
  it.each([
    { id: "", label: "Complete", type: "addition", amount: "1" },
    { id: " one ", label: "Complete", type: "addition", amount: "1" },
    { id: "one", label: " ", type: "addition", amount: "1" },
    { id: "one", label: "Two\nlines", type: "addition", amount: "1" },
    { id: "one", label: "x".repeat(TL_ADJUSTMENT_LABEL_MAX + 1), type: "addition", amount: "1" },
    { id: "one", label: "Complete", type: "other", amount: "1" },
    { id: "one", label: "Complete", type: "addition" },
    { id: "one", label: "Complete", type: "addition", amount: "1", taxable: true },
  ])("rejects incomplete, unbounded, multiline or unknown row data %#", row => {
    expect(tlDraftSchema.safeParse({ ...sample(), settlementAdjustments: [row] }).success).toBe(false);
  });
  it("bounds practical rows in schema and calculator, and rejects duplicate IDs", () => {
    const rows = Array.from({ length: TL_MAX_SETTLEMENT_ADJUSTMENTS }, (_, i) => ({ ...adjustments()[0], id: `row-${i}` }));
    expect(tlDraftSchema.safeParse(sample({ settlementAdjustments: rows })).success).toBe(true);
    rows.push({ ...adjustments()[1], id: "too-many" });
    expect(tlDraftSchema.safeParse(sample({ settlementAdjustments: rows })).success).toBe(false);
    expect(() => calculateTL(sample({ settlementAdjustments: rows }))).toThrow(/at most 4/);
    expect(tlDraftSchema.safeParse(sample({ settlementAdjustments: [adjustments()[0], adjustments()[0]] })).success).toBe(false);
  });
});

describe("adjustment table and generated monetary prose", () => {
  it.each([
    ["1", "50c833862651d6ac101ce96be5e504c0fecdb8783322a4edd69db90b995276e7"],
    ["2", "2a59c98cae76aa9e01684c84728d00011169ea3bb97efe02c5426f946f90ff63"],
    ["3", "8eaa00d8d45b0fcce8cfb20191346c8943f791123c1798e4c85f6875917a9c47"],
    ["4", "7ad5cc29543ff4664ac88396bdf3840629f4822c103eebd83e357d583d469c68"],
  ] as const)("keeps legacy absent/empty content byte-identical to HEAD in variant %s", (variant, expected) => {
    const draft = sample({ variant });
    expect(hash(buildTLContent(draft))).toBe(expected);
    expect(buildTLContent({ ...draft, settlementAdjustments: [] })).toEqual(buildTLContent(draft));
  });
  it.each(["1", "2", "3", "4"] as const)("itemizes signed descriptions after original rows and agrees on every default total in variant %s", variant => {
    const draft = sample({ variant, settlementAdjustments: adjustments() });
    const content = buildTLContent(draft), total = tlMoney(calculateTL(draft).total);
    expect(content.amountRows.slice(-3)).toEqual([
      { label: "Reviewed towing reimbursement (post-tax)", amount: "+$125.37" },
      { label: "Agreed separate deduction (post-tax)", amount: "−$20.12" },
      { label: "Settlement amount", amount: total, total: true },
    ]);
    expect(content.value).toContain(total);
    expect(content.acceptance).toContain(total);
    expect(content.release1).toContain(total);
    expect(content.value).toContain("outside CCC");
    expect(content.value).toContain("the tax basis is unchanged");
    expect(content.amountRows[0].amount).toBe("$2,557.65");
  });
  it("preserves literal monetary prose overrides while recalculating the table", () => {
    const edits = { value: "Literal old $1.00 [AMOUNT]", acceptance: "Literal $1.00 acceptance", release1: "Literal $1.00 release" };
    const draft = sample({ settlementAdjustments: adjustments(), edits });
    const content = buildTLContent(draft);
    for (const [key, text] of Object.entries(edits)) expect(content[key as keyof typeof edits]).toBe(text);
    expect(content.amountRows.at(-1)?.amount).toBe("$2,882.34");
    expect(draft.edits).toEqual(edits);
  });
});
