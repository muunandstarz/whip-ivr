import { describe, expect, it, vi } from "vitest";
import {
  getVerifiedReferenceContext,
  REFERENCE_JURISDICTIONS,
  REFERENCE_SOURCE_QUALITY,
  getReferenceField,
  referenceValueText,
} from "@shared/referenceKnowledge";
import baseline from "./ReferenceHub.facts.json";

const snapshot = "2026-12-01";
describe("bounded verified statutory reference context", () => {
  it("covers all 50 states and DC, with explicit partial rather than fully verified jurisdiction status", () => {
    expect(Object.keys(REFERENCE_JURISDICTIONS).sort()).toEqual(
      Object.keys(baseline.states).sort()
    );
    expect(REFERENCE_SOURCE_QUALITY.jurisdictions).toBe(51);
    expect(REFERENCE_SOURCE_QUALITY.partial).toBe(51);
    expect(REFERENCE_SOURCE_QUALITY.sourceErrors).toBe(0);
    expect(REFERENCE_SOURCE_QUALITY.sourceRecords).toBe(904);
  });
  it("every source-linked field has resolvable publisher, access, link and effective-date metadata", () => {
    for (const row of Object.values(REFERENCE_JURISDICTIONS)) {
      for (const field of Object.values(row.fields).filter(
        item => item.status === "verified"
      )) {
        expect(field.citations.length).toBeGreaterThan(0);
        expect(field).toHaveProperty("effectiveDates");
        for (const id of field.citations) {
          const source = row.sources.find(
            item => String(item.id) === String(id)
          );
          expect(source?.url).toMatch(/^https?:\/\//);
          expect(source?.publisher).toBeTruthy();
          expect(source?.accessedAt).toMatch(/^2026-12-02/);
          expect(source).toHaveProperty("effectiveDate");
        }
      }
    }
  });
  it.each([
    "2025-01-01",
    "2026-11-30",
    "2026-12-02",
    "2027-10-01",
    "not-a-date",
    "2026-02-30",
  ])("does not project snapshot facts onto unsupported %s", date => {
    const context = getVerifiedReferenceContext("CA", date);
    expect(context.status).toBe("needs-date-verification");
    expect(context.facts).toEqual([]);
    expect(context.unknowns.join(" ")).toContain(
      "Historical and future applicability"
    );
  });
  it("returns useful missing-state status with no fallback to archived numbers", () => {
    const context = getVerifiedReferenceContext("XX", snapshot);
    expect(context.status).toBe("missing-state");
    expect(context.facts).toEqual([]);
    expect(context.unknowns.join(" ")).toContain("State audit missing");
  });
  it("normalizes state codes and retains current-limit transitions in source metadata", () => {
    const context = getVerifiedReferenceContext(" ca ", snapshot);
    expect(context.status).toBe("partial");
    expect(
      context.facts.find(fact => fact.field === "coverage.bi")?.value
    ).toBe("30/60");
    expect(
      JSON.stringify(context.facts.find(fact => fact.field === "coverage.bi"))
    ).toContain("2025-01-01");
    expect(context.unknowns.join(" ")).toContain("issuance/renewal");
  });
  it("omits conflicting Vermont BI, Nevada/New Mexico title and Maryland universal proration", () => {
    for (const [state, path] of [
      ["VT", "coverage.bi"],
      ["NV", "fees.titleAmt"],
      ["NM", "fees.titleAmt"],
      ["MD", "fees.regAmt"],
    ]) {
      expect(getReferenceField(state, path)?.status).toBe("needs-verification");
      expect(
        getVerifiedReferenceContext(state, snapshot).facts.some(
          fact => fact.field === path
        )
      ).toBe(false);
    }
  });
  it("does not treat Texas acquisition fees or legacy flags as insurer total-loss mandates", () => {
    const context = getVerifiedReferenceContext("TX", snapshot);
    expect(
      context.facts.some(
        fact => fact.field === "fees.taxRate" && fact.value === "6.25%"
      )
    ).toBe(true);
    expect(
      context.facts.some(fact =>
        ["fees.tax", "fees.title", "fees.reg"].includes(fact.field)
      )
    ).toBe(false);
    expect(context.unknowns.join(" ")).toContain(
      "Acquisition fees are not reimbursement authority"
    );
  });
  it("excludes internal floors, UAD decisions, unknown values and CPT allowed amounts from facts in every state", () => {
    for (const state of Object.keys(REFERENCE_JURISDICTIONS)) {
      const context = getVerifiedReferenceContext(state, snapshot);
      for (const fact of context.facts) {
        expect(fact.field).not.toMatch(
          /mdfloor|internal|unauthorized|cpt.*amount/i
        );
        expect(fact.value).not.toBeNull();
        expect(fact.citations.length).toBeGreaterThan(0);
      }
    }
  });
  it("excludes future-only Rhode Island UIM property-damage offers from current facts", () => {
    const context = getVerifiedReferenceContext("RI", snapshot);
    expect(context.facts.some(fact => /future/i.test(fact.field))).toBe(false);
    expect(context.omittedFields).toContain(
      "coverage.requirement.underinsuredMotoristPropertyDamage.futureRule"
    );
  });

  it("is side-effect free and returned context cannot mutate the imported snapshot", () => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    const first = getVerifiedReferenceContext("CA", snapshot);
    const bi = first.facts.find(fact => fact.field === "coverage.bi")!;
    bi.value = "mutated";
    bi.citations[0].title = "mutated";
    const second = getVerifiedReferenceContext("CA", snapshot);
    expect(second.facts.find(fact => fact.field === "coverage.bi")?.value).toBe(
      "30/60"
    );
    expect(
      second.facts.find(fact => fact.field === "coverage.bi")?.citations[0]
        .title
    ).not.toBe("mutated");
    expect(network).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
  it("formats nulls as unknown rather than zero or fabricated money", () => {
    expect(referenceValueText(null)).toBe("Not established");
    expect(referenceValueText({ rate: 5, cap: null })).toContain(
      "cap: Not established"
    );
  });
});
