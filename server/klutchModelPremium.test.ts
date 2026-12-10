import { describe, expect, it } from "vitest";
import {
  calculateKlutchModelPremium, calculateKlutchPremium, normalizeKlutchVehicleSchedule,
  type KlutchPolicyVehicle, type KlutchState,
} from "@shared/klutchPolicy";

const input = { state: "FL" as const, effectiveOn: "2026-12-12", expiresOn: "2027-12-12" };
const vehicle = (id = "synthetic-turbo", value = 270300): KlutchPolicyVehicle => ({
  id, vehicle: "2026 SYNTHETIC Coupe", vin: "5YJ3E1EA1RF000001", bodyStyle: "Coupe", use: "Personal use",
  valueBasis: "stated", statedValue: value, baseMsrp: value, comprehensiveDeductible: "$1,000", collisionDeductible: "$1,000",
});
const row = (coverages: Array<{ label: string; premium: number }>, label: string) => coverages.find(coverage => coverage.label === label)!.premium;

describe("versioned Klutch declaration premium model (pure, no database)", () => {
  it("uses the exact Becerra ratio and reproduces both model vehicle totals and aggregate cents", () => {
    const result = calculateKlutchModelPremium({ ...input, vehicles: [vehicle(), { ...vehicle("synthetic-gt3", 235800), vin: "5YJ3E1EA1RF000002" }] });
    const [turbo, gt3] = result.vehicles;
    expect(turbo.totalPremium).toBe(10141.55);
    expect(gt3.totalPremium).toBe(8979.11);
    expect(result.totalPremium).toBe(19120.66);
    expect(row(turbo.coverages, "Bodily Injury Liability")).toBe(620.46);
    expect(row(turbo.coverages, "Property Damage Liability")).toBe(248.18);
    expect(row(turbo.coverages, "Personal Injury Protection")).toBe(165.45);
    expect(row(turbo.coverages, "Comprehensive")).toBe(3115.66);
    expect(row(turbo.coverages, "Collision")).toBe(5991.80);
    expect(row(gt3.coverages, "Comprehensive")).toBe(2717.99);
    expect(row(gt3.coverages, "Collision")).toBe(5227.03);
    expect(turbo.coverages.find(coverage => coverage.label === "Uninsured Motorist")).toMatchObject({ limit: "Rejected", premium: 0 });
    for (const priced of result.vehicles) expect(priced.coverages.reduce((sum, coverage) => sum + Math.round(coverage.premium * 100), 0)).toBe(Math.round(priced.totalPremium * 100));
    expect(result.coverages.reduce((sum, coverage) => sum + Math.round(coverage.premium * 100), 0)).toBe(1912066);
  });

  it("prorates using existing whole coverage weeks / 52 and leaves deductibles without credits", () => {
    const dates = { ...input, expiresOn: "2027-06-12" };
    const low = calculateKlutchModelPremium({ ...dates, vehicles: [vehicle()] });
    const high = calculateKlutchModelPremium({ ...dates, vehicles: [{ ...vehicle(), comprehensiveDeductible: "$5,000", collisionDeductible: "$2,500" }] });
    expect(low.coverageWeeks).toBe(26);
    expect(row(low.coverages, "Comprehensive") + row(low.coverages, "Collision")).toBeCloseTo(4553.73, 2);
    expect(row(low.coverages, "Bodily Injury Liability")).toBe(310.23);
    expect(row(low.coverages, "Property Damage Liability")).toBe(124.09);
    expect(row(low.coverages, "Personal Injury Protection")).toBe(82.73);
    expect(low.totalPremium).toBe(high.totalPremium);
  });

  it("uses base MSRP for physical premium, not an invented rate on stated value", () => {
    const result = calculateKlutchModelPremium({ ...input, vehicles: [{ ...vehicle(), statedValue: 400000 }] });
    expect(result.totalPremium).toBe(10141.55);
    expect(result.vehicles[0].statedValue).toBe(400000);
  });

  it("prices explicit ACV plus MSRP schedules without requiring use or stated value", () => {
    const vehicles = [
      { ...vehicle(), valueBasis: "acv" as const, statedValue: undefined, use: undefined },
      { ...vehicle("synthetic-gt3", 235800), vin: "5YJ3E1EA1RF000002", valueBasis: "acv" as const, statedValue: undefined, use: undefined },
    ];
    const result = calculateKlutchModelPremium({ ...input, vehicles });
    expect(result.vehicles.map(vehicle => vehicle.totalPremium)).toEqual([10141.55, 8979.11]);
    expect(result.totalPremium).toBe(19120.66);
    expect(result.vehicles.every(vehicle => vehicle.valueBasis === "acv" && vehicle.statedValue === undefined && vehicle.use === undefined)).toBe(true);
    expect(result.coverages.find(coverage => coverage.label === "Comprehensive")?.limit).toBe("Actual Cash Value");
    expect(result.coverages.find(coverage => coverage.label === "Collision")?.limit).toBe("Actual Cash Value");
  });

  it.each(["acv", "stated"] as const)("treats omitted and empty MSRP as optional for %s without changing supplied values", valueBasis => {
    for (const blank of [undefined, ""]) {
      const unpriced = { ...vehicle(), valueBasis, baseMsrp: blank } as KlutchPolicyVehicle;
      const before = JSON.stringify(unpriced);
      const result = calculateKlutchModelPremium({ ...input, vehicles: [unpriced] });
      const legacy = calculateKlutchPremium({ ...input, comprehensiveDeductible: unpriced.comprehensiveDeductible, collisionDeductible: unpriced.collisionDeductible });
      expect(result.totalPremium).toBe(1820);
      expect(result.vehicles[0].coverages).toEqual(legacy.coverages);
      expect(result.vehicles[0]).toMatchObject({ valueBasis, statedValue: 270300 });
      expect(result.vehicles[0].baseMsrp).toBeUndefined();
      expect(JSON.stringify(unpriced)).toBe(before);
    }
  });

  it("mixes omitted ACV MSRP, blank formerly-stated MSRP, and a positive MSRP without repricing the positive vehicle", () => {
    const result = calculateKlutchModelPremium({ ...input, vehicles: [
      { ...vehicle("optional-acv"), valueBasis: "acv", baseMsrp: undefined, statedValue: undefined },
      { ...vehicle("optional-stated"), vin: "5YJ3E1EA1RF000002", baseMsrp: "" } as unknown as KlutchPolicyVehicle,
      { ...vehicle("priced"), vin: "5YJ3E1EA1RF000003" },
    ] });
    expect(result.vehicles.map(item => item.totalPremium)).toEqual([1820, 1820, 10141.55]);
    expect(result.totalPremium).toBe(13781.55);
    expect(result.vehicles[2]).toEqual(calculateKlutchModelPremium({ ...input, vehicles: [{ ...vehicle("priced"), vin: "5YJ3E1EA1RF000003" }] }).vehicles[0]);
    expect(result.coverages.reduce((sum, coverage) => sum + Math.round(coverage.premium * 100), 0)).toBe(1378155);
  });

  it.each(["MD", "VA", "PA", "FL", "IL", "GA", "MA", "TX"] as KlutchState[])("retains the unchanged $35/week per-vehicle ACV calculation for %s", state => {
    const acv = { ...vehicle(), valueBasis: "acv" as const, statedValue: undefined, baseMsrp: undefined };
    const legacy = calculateKlutchPremium({ ...input, state, comprehensiveDeductible: acv.comprehensiveDeductible, collisionDeductible: acv.collisionDeductible });
    const result = calculateKlutchModelPremium({ ...input, state, vehicles: [acv, { ...acv, id: "second", vin: "5YJ3E1EA1RF000002" }] });
    expect(result.vehicles[0].coverages).toEqual(legacy.coverages);
    expect(result.vehicles.map(item => item.totalPremium)).toEqual([1820, 1820]);
    expect(result.totalPremium).toBe(3640);
    expect(result.vehicles[0].valueBasis).toBe("acv");
  });

  it.each(["MD", "VA", "PA", "FL", "IL", "GA", "MA", "TX"] as KlutchState[])("uses the approved non-MSRP allocation for formerly-stated inputs in %s without changing elections", state => {
    const unpriced = { ...vehicle(), baseMsrp: undefined };
    for (const expiresOn of ["2027-06-12", "2027-12-12"]) {
      const policy = { ...input, state, expiresOn, pipWaived: true, umRejected: true, comprehensiveDeductible: unpriced.comprehensiveDeductible, collisionDeductible: unpriced.collisionDeductible };
      const legacy = calculateKlutchPremium(policy);
      const result = calculateKlutchModelPremium({ ...policy, vehicles: [unpriced] });
      expect(result.vehicles[0].coverages).toEqual(legacy.coverages);
      expect(result.totalPremium).toBe(35 * legacy.coverageWeeks);
      expect(result.vehicles[0]).toMatchObject({ valueBasis: "stated", statedValue: 270300 });
    }
  });

  it("handles mixed value bases without silently changing ACV to stated", () => {
    const result = calculateKlutchModelPremium({ ...input, vehicles: [vehicle(), { ...vehicle("second"), vin: "5YJ3E1EA1RF000002", valueBasis: "acv", baseMsrp: undefined, statedValue: undefined }] });
    expect(result.totalPremium).toBe(11961.55);
    expect(result.coverages.find(coverage => coverage.label === "Comprehensive")?.limit).toBe("See vehicle schedule");
    expect(result.vehicles[1].coverages.find(coverage => coverage.label === "Comprehensive")?.limit).toBe("Actual Cash Value");
  });

  it("ignores caller premium fields, preserves stable IDs and does not mutate the input", () => {
    const terms = { ...input, vehicles: [{ ...vehicle(), totalPremium: 1, coverages: [{ label: "Foreign premium", limit: "Foreign", premium: 1 }] }] };
    const before = JSON.stringify(terms);
    const result = calculateKlutchModelPremium(terms);
    expect(result.vehicles[0].id).toBe("synthetic-turbo");
    expect(result.totalPremium).toBe(10141.55);
    expect(result.coverages.some(coverage => coverage.label === "Foreign premium")).toBe(false);
    expect(JSON.stringify(terms)).toBe(before);
  });

  it.each([
    ["empty schedule", []],
    ["eleven vehicles", Array.from({ length: 11 }, (_, index) => ({ ...vehicle(`vehicle-${index}`), vin: `5YJ3E1EA1RF${String(index).padStart(6, "0")}` }))],
    ["duplicate VIN", [vehicle(), { ...vehicle("second") }]],
    ["duplicate ID", [vehicle(), { ...vehicle(), vin: "5YJ3E1EA1RF000002" }]],
    ["short VIN", [{ ...vehicle(), vin: "SHORT" }]],
    ["invalid VIN letter", [{ ...vehicle(), vin: "5YJ3E1EA1RF00000I" }]],
    ["missing ID", [{ ...vehicle(), id: "" }]],
    ["missing stated value", [{ ...vehicle(), statedValue: undefined }]],
    ["negative stated value", [{ ...vehicle(), statedValue: -1 }]],
    ["zero MSRP", [{ ...vehicle(), baseMsrp: 0 }]],
    ["negative MSRP", [{ ...vehicle(), baseMsrp: -1 }]],
    ["NaN MSRP", [{ ...vehicle(), baseMsrp: NaN }]],
    ["oversized MSRP", [{ ...vehicle(), baseMsrp: 100000001 }]],
    ["whitespace MSRP", [{ ...vehicle(), baseMsrp: " " }]],
    ["null MSRP", [{ ...vehicle(), baseMsrp: null }]],
    ["infinite MSRP", [{ ...vehicle(), baseMsrp: Infinity }]],
    ["string MSRP", [{ ...vehicle(), baseMsrp: "270300" }]],
    ["NaN stated value", [{ ...vehicle(), statedValue: NaN }]],
    ["invalid deductible", [{ ...vehicle(), comprehensiveDeductible: "$-1" }]],
    ["invalid value basis", [{ ...vehicle(), valueBasis: "invented" }]],
  ])("rejects %s", (_label, schedule) => {
    expect(() => normalizeKlutchVehicleSchedule(schedule as KlutchPolicyVehicle[])).toThrow();
  });

  it("accepts ten unique vehicles and canonicalizes VIN and deductible presentation", () => {
    const schedule = Array.from({ length: 10 }, (_, index) => ({ ...vehicle(`vehicle-${index}`), vin: `5YJ3E1EA1RF${String(index).padStart(6, "0")}`.toLowerCase(), comprehensiveDeductible: "1000" }));
    const result = normalizeKlutchVehicleSchedule(schedule);
    expect(result).toHaveLength(10);
    expect(result[0]).toMatchObject({ id: "vehicle-0", vin: "5YJ3E1EA1RF000000", comprehensiveDeductible: "$1,000" });
  });
});
