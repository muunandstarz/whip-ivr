import { describe, expect, it } from "vitest";
import { CCC_MAX_ROWS, CCC_MAX_TEXT_CHARS, parseAvowCccText } from "./avowprintCccParser";
const HEADER = "CCC ONE Market Valuation\nLoss Vehicle 2020 Example Model\nLoss Incident Date 11/01/2026\nVIN 1HGCM82633A004352\nOdometer: 42,123 miles\nTitle Number: SYN-123\nBase Vehicle Value $10,000.00";
const VALUATION = "Condition Adjustment - $100.00\nOptions Adjustment + $200.00\nMileage Adjustment ($300.00)\nRefurbishment + $50.00\nPrior Damage - $500.00";
const SETTLEMENT = "Adjusted Vehicle Value $9,350.00\nVehicular Tax (6%) + $561.00\nTitle & Registration Fees + $50.00\nSALVAGE / TMU - $1,000.00\nDeductible ($250.00)\nStorage Fee + $100.00\nLien Payment - $50.00\nTotal $8,761.00";
const parse = (text: string) => parseAvowCccText(text)!;
describe("Avow-only explicit CCC row evidence", () => {
  it("retains all valuation and settlement families, signed amounts and source lines without double-counting ACV", () => {
    const result = parseAvowCccText({ totalPages: 2, pages: [{ page: 1, text: `${HEADER}\n${VALUATION}` }, { page: 2, text: SETTLEMENT }] })!;
    expect(result.adjustmentRows).toHaveLength(11);
    expect(result.adjustmentRows!.map(r => r.family)).toEqual(["condition", "options", "mileage", "refurbishment", "prior_damage", "tax", "fees", "salvage", "deductible", "fees", "other"]);
    expect(result.adjustmentRows!.slice(0, 5).every(r => r.stage === "included_in_adjusted" && !r.applicationEligible)).toBe(true);
    expect(result.adjustmentRows!.slice(5).every(r => r.stage === "settlement")).toBe(true);
    expect(result.adjustmentRows!.find(r => r.family === "mileage")).toMatchObject({ signedAmount: "-300.00", evidence: [{ page: 1, line: 10 }] });
    expect(result).toMatchObject({ adjustedVehicleValue: "9350.00", priorDamage: "500.00", salesTax: "561.00", titleRegFees: "50.00", salvageDeducted: "1000.00", taxRateLabel: "(6%)", reconciliation: { status: "matches", calculatedTotal: "8761.00" } });
    expect(result.poaEvidence).toMatchObject({ vehicleMake: { value: "Example" }, modelYear: { value: "2020" }, mileage: { value: "42123" }, titleNumber: { value: "SYN-123" } });
  });
  it.each([["- $100.00", "deduction", "-100.00"], ["($100.00)", "deduction", "-100.00"], ["− $100.00", "deduction", "-100.00"], ["+ $100.00", "addition", "+100.00"], ["100.00+", "addition", "+100.00"], ["$100.00", "unknown", null], ["$0.00", "neutral", "0.00"]])("reads signed settlement token %s without guessing unsigned amounts", (token, direction, signedAmount) => {
    const result = parse(`${HEADER}\nAdjusted Vehicle Value $10,000.00\nSpecial Adjustment ${token}`);
    expect(result.adjustmentRows![0]).toMatchObject({ amount: token.includes("0.00") && token === "$0.00" ? "0.00" : "100.00", direction, signedAmount });
    expect(result.adjustmentRows![0].applicationEligible).toBe(["addition", "deduction"].includes(direction));
  });
  it("groups exact repeated summary/table rows and ignores comparables, headers and summary subtotals", () => {
    const result = parse(`${HEADER}\n${VALUATION}\n${SETTLEMENT}\nSettlement Summary\nStorage Fee + $100.00\nTotal $8,761.00\nComparable Vehicle 1\nCondition Adjustment - $900.00\nAdjusted Vehicle Value $999.00\nOdometer 999 miles\nTitle Number WRONG\nList Price $9,999.00\nLoss Vehicle Adjustments\nTotal Adjustments - $650.00\nAdjustment Amount\nPrior Damage - $500.00`);
    expect(result.adjustmentRows!.find(r => r.label === "Storage Fee")).toMatchObject({ evidence: [{}, {}], applicationEligible: false });
    expect(result.adjustmentRows!.filter(r => r.family === "condition")).toHaveLength(1);
    expect(result.adjustmentRows!.some(r => /Total|List Price|Adjustment Amount/.test(r.label))).toBe(false);
    expect(result.adjustedVehicleValue).toBe("9350.00"); expect(result.poaEvidence?.mileage?.value).toBe("42123");
    expect(result.reconciliation?.status).toBe("unavailable");
  });
  it("does not collapse different amounts or directions and does not offer conflicting anchors", () => {
    const result = parse(`${HEADER}\nCondition - $100.00\nCondition + $100.00\nCondition - $200.00\nAdjusted Vehicle Value $9,900.00\nAdjusted Vehicle Value $9,800.00\nTotal $9,800.00\nTotal $9,900.00`);
    expect(result.adjustmentRows).toHaveLength(3); expect(result.adjustedVehicleValue).toBe(""); expect(result.cccTotal).toBe(""); expect(result.warnings?.join(" ")).toContain("Conflicting");
  });
  it("keeps multiple column amounts, ambiguous signs and intrinsic adjustments after ACV review-only", () => {
    const result = parse(`${HEADER}\nAdjusted Vehicle Value $10,000.00\nCondition Adjustment - $200.00\nSpecial Adjustment + $10.00 - $20.00\nOther Adjustment (-$30.00+)\nTotal $9,800.00`);
    expect(result.adjustmentRows!.every(r => !r.applicationEligible)).toBe(true);
    expect(result.adjustmentRows![0].stage).toBe("unknown"); expect(result.adjustmentRows![1]).toMatchObject({ signedAmount: null, direction: "unknown", stage: "unknown" });
  });
  it("never uses base minus prior as adjusted ACV or deduces tax rate from dollars", () => {
    const result = parse(`${HEADER}\nPrior Damage - $500.00\nSettlement Summary\nSales Tax + $570.00`);
    expect(result.adjustedVehicleValue).toBe(""); expect(result.taxRateLabel).toBe(""); expect(result.reconciliation?.status).toBe("unavailable");
    expect(parse(`${HEADER}\nAdjusted Vehicle Value $0.00`).adjustedVehicleValue).toBe("0.00");
  });
  it("keeps explicit POA evidence only, no VIN/title/mileage exceptions inference and rejects conflicting POA labels", () => {
    const result = parse(`${HEADER.replace("Odometer: 42,123 miles\nTitle Number: SYN-123\n", "")}\nOdometer Unknown\nMileage 100.5 miles\nMileage 500 km\nTitle Number N/A\nAdjusted Vehicle Value $10,000.00`);
    expect(result.poaEvidence?.mileage).toBeUndefined(); expect(result.poaEvidence?.titleNumber).toBeUndefined();
    const conflict = parse(`${HEADER}\nMake: Other\nMileage: 100 miles\nTitle Number OTHER\nAdjusted Vehicle Value $10,000.00`);
    expect(conflict.poaEvidence?.vehicleMake).toBeUndefined(); expect(conflict.poaEvidence?.mileage).toBeUndefined(); expect(conflict.poaEvidence?.titleNumber).toBeUndefined();
  });
  it("supports explicit multiword makes from loss-vehicle evidence without VIN lookup", () => {
    expect(parse(HEADER.replace("2020 Example Model", "2020 Land Rover Discovery")).poaEvidence?.vehicleMake?.value).toBe("Land Rover");
  });
  it("warns on textless pages and on source arithmetic mismatch instead of inventing a balancing row", () => {
    const result = parseAvowCccText({ totalPages: 2, pages: [{ page: 1, text: `${HEADER}\nAdjusted Vehicle Value $10,000.00\nDeductible - $500.00\nTotal $9,499.00` }, { page: 2, text: "" }] })!;
    expect(result.extraction).toEqual({ pagesRead: 2, totalPages: 2, textlessPages: [2], complete: true });
    expect(result.reconciliation).toMatchObject({ status: "differs", difference: "1.00" }); expect(result.adjustmentRows).toHaveLength(1); expect(result.warnings?.join(" ")).toContain("no OCR");
  });
  it("rejects text/row bounds explicitly and does not silently truncate evidence", () => {
    expect(() => parse("X".repeat(CCC_MAX_TEXT_CHARS + 1))).toThrow(/text bound/);
    expect(() => parse(`${HEADER}\nAdjusted Vehicle Value $10,000.00\n${Array.from({ length: CCC_MAX_ROWS + 1 }, (_, i) => `Item ${i} + $1.00`).join("\n")}`)).toThrow(/row bound/);
  });
  it("rejects unrelated and entirely textless sources", () => { expect(parseAvowCccText("Unrelated Report")).toBeNull(); expect(parseAvowCccText({ totalPages: 1, pages: [{ page: 1, text: "" }] })).toBeNull(); });
});


describe("explicit unsigned settlement tax and fee labels", () => {
  it("preserves plain Sales Tax and Transfer Fees after explicit adjusted ACV", () => {
    const result = parseAvowCccText(`${HEADER}\nAdjusted Vehicle Value $10,000.00\nSales Tax (6%) $600.00\nTransfer Fees $50.00\nTotal $10,650.00`)!;
    expect(result).toMatchObject({ salesTax: "600.00", taxRateLabel: "(6%)", titleRegFees: "50.00", reconciliation: { status: "matches" } });
    expect(result.adjustmentRows?.every(r => r.direction === "addition" && r.stage === "settlement" && !r.applicationEligible)).toBe(true);
  });
  it("preserves a sole explicit loss-settlement percentage without dollars and never infers a rate", () => {
    const report = `${HEADER}\nAdjusted Vehicle Value $10,000.00\nSales Tax (6.625%)`;
    expect(parseAvowCccText(report)?.taxRateLabel).toBe("(6.625%)");
    expect(parseAvowCccText(`${HEADER}\nAdjusted Vehicle Value $10,000.00\nSales Tax $662.50`)?.taxRateLabel).toBe("");
    expect(parseAvowCccText(`${report}\nComparable Vehicle 1\nSales Tax (9%)`)?.taxRateLabel).toBe("(6.625%)");
    expect(parseAvowCccText(`${report}\nSales Tax (7%)`)?.taxRateLabel).toBe("");
    expect(parseAvowCccText(`${HEADER}\nAdjusted Vehicle Value $10,000.00\nSales Tax (6% or 7%)`)?.taxRateLabel).toBe("");
  });
  it("honors explicit negative tax/fee signs and never proposes negative adjusted value as positive", () => {
    const result = parseAvowCccText(`${HEADER}\nAdjusted Vehicle Value - $10,000.00\nSettlement Summary\nSales Tax - $600.00\nTransfer Fees ($50.00)`)!;
    expect(result.adjustedVehicleValue).toBe(""); expect(result.salesTax).toBe(""); expect(result.titleRegFees).toBe("");
    expect(result.adjustmentRows?.every(r => r.direction === "deduction")).toBe(true);
  });
});


it("does not normalize malformed currency punctuation or negative tax percentages into positive evidence", () => {
  const report = `${HEADER}\nAdjusted Vehicle Value $10,000.00\nSales Tax (-6%) $600.00\nSpecial Adjustment + $1,00.00`;
  const result = parseAvowCccText(report)!;
  expect(result.taxRateLabel).toBe(""); expect(result.adjustmentRows?.some(r => r.label === "Special Adjustment")).toBe(false);
  expect(result.warnings?.join(" ")).toContain("malformed monetary");
});
