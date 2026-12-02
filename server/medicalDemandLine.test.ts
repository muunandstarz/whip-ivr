import { describe, expect, it } from "vitest";
import { validateMedicalDemandLines } from "./medicalDemandLine";
const line = {
  provider: "Synthetic Care",
  date: "2026-11-01",
  cptCode: "99213",
  description: "Fictional office visit",
  amount: 200,
  allowedAmount: 200,
  applicable: true,
  reason: "Human review required",
  revenueCode: "",
  units: 1,
  benchmarkAmount: null,
  benchmarkSource: "",
  sourceReference: "synthetic.pdf page 1",
  sourceQuote: "Synthetic office visit $200",
  rangeStatus: "in_range",
  lossRelation: "supported",
  uncertainty: "No pricing source",
};
describe("medical demand line normalization", () => {
  it("does not turn a returned allowed amount into a market benchmark", () => {
    const result = validateMedicalDemandLines([line]);
    expect(result[0]).toMatchObject({
      amount: 200,
      allowedAmount: 200,
      benchmarkAmount: null,
      rangeStatus: "benchmark_unknown",
    });
  });
  it("keeps revenue-only bill rows and unknown units without inventing CPT or units", () => {
    const result = validateMedicalDemandLines([
      { ...line, cptCode: "", revenueCode: "0450", units: null },
    ]);
    expect(result[0]).toMatchObject({
      cptCode: "",
      revenueCode: "0450",
      units: null,
    });
  });
  it("requires actual source references and quotes for supported advice", () => {
    expect(
      validateMedicalDemandLines([
        { ...line, sourceReference: "", sourceQuote: "" },
      ])[0]
    ).toMatchObject({
      rangeStatus: "insufficient_source",
      lossRelation: "insufficient_source",
    });
  });
  it("rejects malformed extracted rows rather than reporting successful extraction", () => {
    expect(() =>
      validateMedicalDemandLines([{ provider: "Synthetic" }])
    ).toThrow();
    expect(() =>
      validateMedicalDemandLines([{ ...line, amount: -100 }])
    ).toThrow();
  });
});
