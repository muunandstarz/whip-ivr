import { describe, expect, it } from "vitest";
import { inferInsuranceDirectMarket, initialInsuranceDirectDraft, isFullWhipClaimNumber, validateInsuranceDirectDemand } from "../shared/insuranceDirect";
import { isRecognizedWhipClaimNumber, repairDocumentConflicts } from "../shared/insuranceDirectRepair";
import { isWhipClaimReference } from "./insuranceDirectDvAnalysis";

const fictional = (mode: "lou" | "dv" | "both", claimNumber: string) => ({
  draft: { ...initialInsuranceDirectDraft(), mode, letterDate: "2026-12-03", repairCompleted: "2026-11-20", dvAmount: "1250.00", dvMethod: "Fictional appraisal TEST-DV, final opinion page 1" },
  claimNumber, carrierClaimNumber: "FICTIONAL-CARRIER", carrier: "Fictional Carrier", adjuster: "",
  dateOfLoss: "2026-11-01", vehicle: "2024 Tesla Model 3", vin: "5YJ3E1EA0PF000001", driver: "Fictional Driver", repairFacility: "Total Recon",
  repairStart: "2026-11-10", repairEnd: "2026-11-20", handlerName: "Fictional Handler", handlerTitle: "Claims Specialist", dailyRate: 50, louError: "", louAmount: 500, marketCode: "DC",
});

describe("Insurance Direct full Whip references with four- or five-digit member IDs", () => {
  it.each(["MD-12345-111111-222222", "RCK-12345-111111-222222", "GB-12345-111111-222222", "GA-12345-111111-222222", "RCK-1234-111111-222222", "md-12345-111111-222222", " MD-12345-111111-222222 "])("accepts the entire reference without altering %s", value => {
    expect(isFullWhipClaimNumber(value)).toBe(true);
  });
  it.each(["MD", "MD-12345", "MD-12345-111111", "MD-123-111111-222222", "MD-123456-111111-222222", "MD-12345-11111-222222", "MD-12345-111111-22222", "MD-12345-111111-222222extra", "MD-12A45-111111-222222", "MD-12345-111111-222222/1"])("still rejects incomplete or malformed %s", value => {
    expect(isFullWhipClaimNumber(value)).toBe(false);
  });
  it.each(["lou", "dv", "both"] as const)("unblocks %s without changing identity, money, dates or other facts", mode => {
    const input = fictional(mode, "MD-12345-111111-222222");
    const before = structuredClone(input);
    expect(validateInsuranceDirectDemand(input)).toEqual([]);
    expect(input).toEqual(before);
    expect(validateInsuranceDirectDemand({ ...input, claimNumber: "MD-12345-111111" }).join(" ")).toContain("full Whip claim number");
  });
  it("recognizes Maryland and five-digit references consistently in source readers", () => {
    for (const value of ["MD-12345-111111-222222", "RCK-12345-111111-222222", "MD-1234-111111-222222"]) {
      expect(isRecognizedWhipClaimNumber(value)).toBe(true);
      expect(isWhipClaimReference(value)).toBe(true);
    }
    expect(isRecognizedWhipClaimNumber("TPA-12345-111111-222222")).toBe(false);
    expect(isWhipClaimReference("TPA-12345-111111-222222")).toBe(false);
  });
  it("infers only an approved exact market and does not guess a shop from Maryland", () => {
    expect(inferInsuranceDirectMarket("RCK-12345-111111-222222")).toBe("DC");
    expect(inferInsuranceDirectMarket("GB-12345-111111-222222")).toBe("BWI");
    expect(inferInsuranceDirectMarket("MD-12345-111111-222222")).toBe("");
    expect(validateInsuranceDirectDemand({ ...fictional("lou", "MD-12345-111111-222222"), marketCode: "" }).join(" ")).toContain("Select the claim's market");
  });
  it("preserves cross-claim identity rejection instead of accepting any five-digit reference", () => {
    const facts = { vin: "5YJ3E1EA0PF000001", claimNumber: "MD-54321-111111-222222", claimNumberRole: "our" } as any;
    expect(repairDocumentConflicts({ vin: facts.vin, claimNumber: "MD-12345-111111-222222" }, facts).join(" ")).toContain("does not match");
  });
});
