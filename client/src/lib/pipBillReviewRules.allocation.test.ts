import { describe, expect, it } from "vitest";
import {
  reviewPipBills,
  type PipBillLine,
  type PipReviewInput,
  type PipReviewLine,
  type PipReviewResult,
} from "./pipBillReviewRules";

const line = (patch: Partial<PipBillLine> = {}): PipBillLine => ({
  id: "line-1",
  provider: "Test Provider",
  providerType: "therapy",
  dos: "2026-07-01",
  pos: "11",
  cpt: "97110",
  modifier: "",
  units: 1,
  billed: 100.13,
  dxPointer: "1",
  ...patch,
});
const review = (patch: Partial<PipReviewInput> = {}) => reviewPipBills({
  state: "PA",
  locality: "01",
  pipLimit: 5000,
  pipUsed: 0,
  emcStatus: "yes",
  cobStatus: "none",
  lines: [line()],
  ...patch,
});
const integerCents = (value: number) => Math.round(value * 100);

// Mirror the document-facing categories without depending on the document module.
// Post-edit charge adjustments include pricing, FL coinsurance and MUE; bundled
// services are separated from those adjustments, never from limit/coordination.
function amounts(item: PipReviewLine) {
  expect(item.preLimitAllowed).toBeDefined();
  expect(item.limitReduction).toBeDefined();
  expect(item.coordinationReduction).toBeDefined();
  const beforeLimits = integerCents(item.preLimitAllowed!);
  const reviewAdjustment = integerCents(item.billed) - beforeLimits;
  const bundle = item.appliedReductions.some(value => value === "Bundled service" || value === "NCCI edit")
    ? reviewAdjustment : 0;
  return {
    billed: integerCents(item.billed),
    paid: integerCents(item.allowed),
    priceOther: reviewAdjustment - bundle,
    bundle,
    limit: integerCents(item.limitReduction!),
    coordination: integerCents(item.coordinationReduction!),
    beforeLimits,
  };
}

function expectAccounting(result: PipReviewResult) {
  const totals = { billed: 0, paid: 0, priceOther: 0, bundle: 0, limit: 0, coordination: 0 };
  for (const item of result.lines) {
    const value = amounts(item);
    expect(value.billed).toBe(value.paid + value.priceOther + value.bundle + value.limit + value.coordination);
    expect(value.beforeLimits).toBe(value.paid + value.limit + value.coordination);
    for (const key of Object.keys(totals) as Array<keyof typeof totals>) {
      expect(value[key]).toBeGreaterThanOrEqual(0);
      totals[key] += value[key];
    }
    for (const amount of [item.billed, item.allowed, item.preLimitAllowed!, item.limitReduction!, item.coordinationReduction!]) {
      expect(amount).toBe(integerCents(amount) / 100);
    }
  }
  expect(totals.billed).toBe(totals.paid + totals.priceOther + totals.bundle + totals.limit + totals.coordination);
  expect(integerCents(result.totalBilled)).toBe(totals.billed);
  expect(integerCents(result.totalAllowed)).toBe(totals.paid);
  expect(integerCents(result.totalReduced)).toBe(totals.priceOther + totals.bundle + totals.limit + totals.coordination);
  expect(result.providerSummaries.reduce((sum, provider) => sum + integerCents(provider.allowed), 0)).toBe(totals.paid);
  expect(result.providerSummaries.reduce((sum, provider) => sum + integerCents(provider.billed), 0)).toBe(totals.billed);
}

const exhaustionFlags = (result: PipReviewResult) => result.flags.filter(flag => /PIP limit exhausted/i.test(flag.title));

describe("PIP post-edit and payment allocation accounting", () => {
  it.each([
    ["fully paid MD charge", { state: "MD", locality: "01", lines: [line({ billed: 80.13 })] }, 80.13],
    ["PA fee-schedule reduction", {}, 35.42],
    ["MD reasonableness reduction", { state: "MD", locality: "01" }, 82.25],
    ["FL fee schedule and coinsurance", { state: "FL", locality: "MIA", pipLimit: 10000 }, 56.4],
    ["FL within-schedule coinsurance", { state: "FL", locality: "MIA", lines: [line({ billed: 50.15 })] }, 40.12],
    ["MA WC fee-schedule reduction", { state: "MA", locality: "STATE", pipLimit: 8000 }, 38.3],
    ["manual-review unsupported CPT", { lines: [line({ cpt: "XXXXX", billed: 123.45 })] }, 0],
  ] satisfies Array<[string, Partial<PipReviewInput>, number]>)("accounts for %s without limit or coordination reductions", (_label, patch, expected) => {
    const result = review(patch);
    expect(result.lines[0]).toMatchObject({ allowed: expected, preLimitAllowed: expected, limitReduction: 0, coordinationReduction: 0 });
    expectAccounting(result);
  });

  it("separates bundled services and NCCI denials from price and benefit-limit reductions", () => {
    const result = review({
      pipLimit: 20.17,
      lines: [
        line({ id: "hot-cold", cpt: "97010", billed: 25.13 }),
        line({ id: "ncci", cpt: "98940" }),
        line({ id: "manual", cpt: "97140" }),
      ],
    });
    expect(result.lines[0]).toMatchObject({ preLimitAllowed: 0, allowed: 0, limitReduction: 0, coordinationReduction: 0 });
    expect(result.lines[1]).toMatchObject({ preLimitAllowed: 0, allowed: 0, limitReduction: 0, coordinationReduction: 0 });
    expect(result.lines[1].appliedReductions).toContain("NCCI edit");
    expect(amounts(result.lines[0])).toMatchObject({ bundle: 2513, priceOther: 0 });
    expect(amounts(result.lines[1])).toMatchObject({ bundle: 10013, priceOther: 0 });
    expect(result.lines[2]).toMatchObject({ preLimitAllowed: 33.55, allowed: 20.17 });
    expectAccounting(result);
  });

  it("preserves post-MUE pricing before allocating the benefit limit", () => {
    const result = review({
      pipUsed: 4979.83,
      lines: [line({ units: 5, billed: 1000.13 })],
    });
    expect(result.lines[0]).toMatchObject({
      scheduleCap: 177.1,
      preLimitAllowed: 141.68,
      allowed: 20.17,
      limitReduction: 121.51,
      coordinationReduction: 0,
      status: "partial",
    });
    expect(result.lines[0].appliedReductions).toContain("MUE max 4 units/day");
    expect(result.lines[0].reason).toContain("MUE:");
    expect(result.lines[0].reason).toContain("PIP partial");
    expect(amounts(result.lines[0]).priceOther).toBe(85845);
    expect(result.pipRemaining).toBe(0);
    expectAccounting(result);
  });

  it("preserves per-line cents after same-provider/date/code MUE proration", () => {
    const result = review({
      pipLimit: 100.13,
      lines: [
        line({ id: "first", units: 3, billed: 300.01 }),
        line({ id: "second", units: 3, billed: 300.02 }),
      ],
    });
    expect(result.lines.map(item => item.preLimitAllowed)).toEqual([70.84, 70.84]);
    expect(result.lines.map(item => item.allowed)).toEqual([70.84, 29.29]);
    expect(result.lines.map(item => item.limitReduction)).toEqual([0, 41.55]);
    expectAccounting(result);
  });

  it("respects modifier 59 and does not invent a bundled reduction", () => {
    const result = review({ lines: [line({ id: "chiro", cpt: "98940", modifier: "59" }), line({ id: "manual", cpt: "97140" })] });
    expect(result.lines[0]).toMatchObject({ preLimitAllowed: 35.7, allowed: 35.7 });
    expect(result.lines[0].appliedReductions).not.toContain("NCCI edit");
    expect(amounts(result.lines[0]).bundle).toBe(0);
    expectAccounting(result);
  });

  it("accounts for partial payment and later exhaustion using prior paid cents", () => {
    const result = review({
      pipLimit: 100,
      pipUsed: 79.83,
      lines: [line({ id: "partial" }), line({ id: "exhausted", dos: "2026-07-02" })],
    });
    expect(result.lines[0]).toMatchObject({ preLimitAllowed: 35.42, allowed: 20.17, limitReduction: 15.25, coordinationReduction: 0, status: "partial" });
    expect(result.lines[1]).toMatchObject({ preLimitAllowed: 35.42, allowed: 0, limitReduction: 35.42, coordinationReduction: 0, status: "denied" });
    expect(result.lines[1].appliedReductions).toContain("PIP exhausted");
    expect(result.pipRemaining).toBe(0);
    expect(exhaustionFlags(result)).toHaveLength(1);
    expectAccounting(result);
  });

  it.each([5000, 5000.01])("accounts for already exhausted benefits with %s in prior payments", pipUsed => {
    const result = review({ pipUsed });
    expect(result.lines[0]).toMatchObject({ preLimitAllowed: 35.42, allowed: 0, limitReduction: 35.42, coordinationReduction: 0 });
    expect(result.pipRemaining).toBe(0);
    expect(exhaustionFlags(result)).toHaveLength(1);
    expectAccounting(result);
  });

  it("preserves source service descriptions without using them to calculate amounts", () => {
    const source = line({ description: "Source wording only; no benchmark is supplied here." });
    const result = review({ lines: [source] });
    const withoutDescription = review({ lines: [line()] });
    const { description, ...reviewed } = result.lines[0];
    expect(description).toBe(source.description);
    expect(reviewed).toEqual(withoutDescription.lines[0]);
    expect(source).not.toHaveProperty("preLimitAllowed");
    expectAccounting(result);
  });
});

describe("MA coordination versus actual PIP benefit exhaustion", () => {
  const maReview = (patch: Partial<PipReviewInput> = {}) => review({ state: "MA", locality: "STATE", pipLimit: 8000, cobStatus: "primary", ...patch });

  it("records threshold coordination, not benefit exhaustion, while full benefits remain", () => {
    const result = maReview({
      pipUsed: 1968.83,
      lines: [line({ id: "partial-layer" }), line({ id: "above-layer", dos: "2026-07-02" })],
    });
    expect(result.lines[0]).toMatchObject({ preLimitAllowed: 38.3, allowed: 31.17, limitReduction: 0, coordinationReduction: 7.13, status: "partial" });
    expect(result.lines[1]).toMatchObject({ preLimitAllowed: 38.3, allowed: 0, limitReduction: 0, coordinationReduction: 38.3, status: "denied" });
    expect(result.lines.every(item => item.appliedReductions.includes("MA health-insurance coordination"))).toBe(true);
    expect(result.lines.every(item => !/PIP (?:partial|exhausted)/.test(item.reason))).toBe(true);
    expect(result.pipRemaining).toBe(6000);
    expect(exhaustionFlags(result)).toEqual([]);
    expectAccounting(result);
  });

  it("applies the first $2,000 layer to a line that crosses the threshold without prior payments", () => {
    const result = maReview({ lines: [line({ cpt: "99204", units: 12, billed: 3000.13 })] });
    expect(result.lines[0]).toMatchObject({ preLimitAllowed: 2326.2, allowed: 2000, coordinationReduction: 326.2, limitReduction: 0 });
    expect(result.pipRemaining).toBe(6000);
    expect(exhaustionFlags(result)).toEqual([]);
    expectAccounting(result);
  });

  it.each([2000, 2000.01, 7999.99])("does not call coordination-only withholding exhaustion with %s in prior payments", pipUsed => {
    const result = maReview({ pipUsed });
    expect(result.lines[0]).toMatchObject({ preLimitAllowed: 38.3, allowed: 0, limitReduction: 0, coordinationReduction: 38.3 });
    expect(result.pipRemaining).toBeGreaterThan(0);
    expect(result.lines[0].appliedReductions).not.toContain("PIP exhausted");
    expect(exhaustionFlags(result)).toEqual([]);
    expectAccounting(result);
  });

  it.each([8000, 8000.01])("classifies real full-limit exhaustion with %s prior paid as a limit reduction", pipUsed => {
    const result = maReview({ pipUsed });
    expect(result.lines[0]).toMatchObject({ preLimitAllowed: 38.3, allowed: 0, limitReduction: 38.3, coordinationReduction: 0, status: "denied" });
    expect(result.lines[0].appliedReductions).toContain("PIP exhausted");
    expect(result.lines[0].appliedReductions).not.toContain("MA health-insurance coordination");
    expect(result.lines[0].reason).toContain("PIP limit exhausted");
    expect(result.pipRemaining).toBe(0);
    expect(exhaustionFlags(result)).toHaveLength(1);
    expectAccounting(result);
  });

  it("uses the actual smaller full benefit limit rather than the MA primary marker", () => {
    const result = maReview({
      pipLimit: 1500,
      pipUsed: 1495.73,
      lines: [line({ id: "partial-limit" }), line({ id: "full-limit", dos: "2026-07-02" })],
    });
    expect(result.lines[0]).toMatchObject({ preLimitAllowed: 38.3, allowed: 4.27, limitReduction: 34.03, coordinationReduction: 0 });
    expect(result.lines[0].appliedReductions).toContain("PIP partial");
    expect(result.lines[1]).toMatchObject({ preLimitAllowed: 38.3, allowed: 0, limitReduction: 38.3, coordinationReduction: 0 });
    expect(result.lines[1].appliedReductions).toContain("PIP exhausted");
    expect(result.lines.every(item => !item.appliedReductions.includes("MA health-insurance coordination"))).toBe(true);
    expect(exhaustionFlags(result)).toHaveLength(1);
    expectAccounting(result);
  });

  it("attributes tied benefit and primary thresholds to real full-limit allocation without double counting", () => {
    const result = maReview({ pipLimit: 2000, pipUsed: 1968.83 });
    expect(result.lines[0]).toMatchObject({ preLimitAllowed: 38.3, allowed: 31.17, limitReduction: 7.13, coordinationReduction: 0 });
    expect(result.lines[0].appliedReductions).toContain("PIP partial");
    expect(result.pipRemaining).toBe(0);
    expectAccounting(result);
  });

  it("uses the full MA limit when health insurance is not primary", () => {
    const result = maReview({ cobStatus: "none", pipUsed: 7968.83 });
    expect(result.lines[0]).toMatchObject({ preLimitAllowed: 38.3, allowed: 31.17, limitReduction: 7.13, coordinationReduction: 0 });
    expect(result.lines[0].appliedReductions).toContain("PIP partial");
    expect(result.pipRemaining).toBe(0);
    expectAccounting(result);
  });
});

describe("PIP allocation DOS chronology", () => {
  it("allocates ascending valid DOS with stable same-day ties rather than source order", () => {
    const sources = [
      line({ id: "later", dos: "2026-08-01", cpt: "XXXXX", billed: 40.17 }),
      line({ id: "tie-a", dos: "2026-07-02", cpt: "XXXXX", billed: 40.17 }),
      line({ id: "invalid", dos: "2026-02-30", cpt: "XXXXX", billed: 40.17 }),
      line({ id: "first", dos: "2026-06-01", cpt: "XXXXX", billed: 40.17 }),
      line({ id: "tie-b", dos: "2026-07-02", cpt: "XXXXX", billed: 40.17 }),
      line({ id: "missing", dos: "", cpt: "XXXXX", billed: 40.17 }),
      line({ id: "non-iso", dos: "07/01/2026", cpt: "XXXXX", billed: 40.17 }),
    ];
    const original = structuredClone(sources);
    sources.forEach(Object.freeze);
    Object.freeze(sources);
    const result = review({ state: "MD", locality: "01", pipLimit: 100, pipUsed: 19.65, lines: sources });
    expect(result.lines.map(item => item.id)).toEqual(["first", "tie-a", "tie-b", "later", "invalid", "missing", "non-iso"]);
    expect(result.lines.map(item => item.allowed)).toEqual([40.17, 40.17, 0.01, 0, 0, 0, 0]);
    expect(result.lines.map(item => item.preLimitAllowed)).toEqual(Array(7).fill(40.17));
    expect(sources).toEqual(original);
    expect(result.flags).toContainEqual(expect.objectContaining({ severity: "warn", title: "Cannot verify allocation chronology" }));
    expectAccounting(result);
  });

  it("validates calendar dates including leap years and leaves malformed or missing dates unchanged at the end", () => {
    const invalidDates = [
      "", "not-a-date", "2026-02-30", "2026-02-29", "2026-13-01", "2026-00-01",
      "2026-01-00", "2026-04-31", "2026-7-01", "07/01/2026", "2026-07-01T00:00:00Z", " 2026-07-01 ",
    ];
    const sources = [
      ...invalidDates.map((dos, index) => line({ id: `invalid-${index}`, dos, cpt: "XXXXX", billed: 1.01 })),
      line({ id: "valid-later", dos: "2026-12-31", cpt: "XXXXX", billed: 1.01 }),
      line({ id: "valid-leap", dos: "2024-02-29", cpt: "XXXXX", billed: 1.01 }),
    ];
    const result = review({ state: "MD", locality: "01", lines: sources });
    expect(result.lines.map(item => item.id)).toEqual(["valid-leap", "valid-later", ...invalidDates.map((_dos, index) => `invalid-${index}`)]);
    expect(result.lines.slice(2).map(item => item.dos)).toEqual(invalidDates);
    expect(result.flags.find(flag => flag.title === "Cannot verify allocation chronology")?.detail).toContain("12 lines have a missing or invalid DOS");
    expectAccounting(result);
  });

  it("preserves source order when every DOS is unknown and warns without inventing a date", () => {
    const sources = [line({ id: "missing", dos: "" }), line({ id: "invalid", dos: "unknown" })];
    const result = review({ pipLimit: 20.17, lines: sources });
    expect(result.lines.map(item => item.id)).toEqual(["missing", "invalid"]);
    expect(result.lines.map(item => item.dos)).toEqual(["", "unknown"]);
    expect(result.lines.map(item => item.allowed)).toEqual([20.17, 0]);
    expect(result.flags.some(flag => flag.title === "Cannot verify allocation chronology")).toBe(true);
    expectAccounting(result);
  });

  it("does not warn about chronology when all DOS are valid", () => {
    const result = review({ lines: [line({ dos: "2026-07-02" }), line({ dos: "2026-07-01", id: "earlier" })] });
    expect(result.lines.map(item => item.id)).toEqual(["earlier", "line-1"]);
    expect(result.flags.some(flag => flag.title === "Cannot verify allocation chronology")).toBe(false);
    expectAccounting(result);
  });

  it("does not assert a verified first-treatment gap when some DOS cannot be verified", () => {
    const result = review({
      state: "FL", locality: "MIA", pipLimit: 10000, dateOfLoss: "2026-06-01",
      lines: [line({ id: "unknown-first", dos: "" }), line({ id: "dated", dos: "2026-06-20" })],
    });
    expect(result.flags.some(flag => flag.title === "Cannot verify allocation chronology")).toBe(true);
    expect(result.flags.some(flag => flag.title.includes("14-day rule:"))).toBe(false);
    expectAccounting(result);
  });
});
