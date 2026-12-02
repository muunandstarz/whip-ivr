import { describe, expect, it } from "vitest";
import { readAuditedClaimsDeskReferences, auditedClaimsDeskAskDependencies } from "./claimsDeskAskReferences";
import { REFERENCE_AUDIT, REFERENCE_JURISDICTIONS } from "../shared/referenceKnowledge";

describe("Ask audited Reference Hub adapter", () => {
  it("pins the actual audit date and partial status instead of relabeling today", () => {
    expect(auditedClaimsDeskAskDependencies.referenceDate).toBe("2026-12-01");
    expect(auditedClaimsDeskAskDependencies.referenceDate).toBe(REFERENCE_AUDIT.asOfDate);
    expect(auditedClaimsDeskAskDependencies.referenceStatus).toBe("partial");
  });
  it("includes qualified Georgia TAVT and separate first-party reimbursement context", () => {
    const read = readAuditedClaimsDeskReferences("GA", REFERENCE_AUDIT.asOfDate);
    const text = read.facts.map(f => f.text).join(" ");
    expect(text).toContain("7% TAVT");
    expect(text).toContain("First-party");
    expect(text).toContain("personal private-passenger");
    expect(text).toContain("2023-07-01");
    expect(read.sources.some(s => s.url.startsWith("https://dor.georgia.gov/"))).toBe(true);
    expect(read.limitations?.join(" ")).toContain("not automatically total-loss reimbursement");
    expect(read.limitations?.join(" ")).toContain("no jurisdiction is fully certified");
  });
  it.each(["2026-11-30", "2026-12-02", "not-a-date"])("fails closed for unsupported snapshot %s", date => {
    const read = readAuditedClaimsDeskReferences("GA", date);
    expect(read.facts).toEqual([]); expect(read.sources).toEqual([]);
    expect(read.limitations?.join(" ")).toContain("date");
  });
  it("does not export missing jurisdictions, private rules or unverifiable Maryland floors", () => {
    expect(readAuditedClaimsDeskReferences("ZZ", REFERENCE_AUDIT.asOfDate).facts).toEqual([]);
    const read = readAuditedClaimsDeskReferences("MD", REFERENCE_AUDIT.asOfDate);
    expect(read.facts.map(f => f.text).join(" ")).not.toMatch(/mdfloor|unauthorized.*deny\/extend/i);
  });
  it("keeps every jurisdiction within prompt contracts without truncating substantive facts", () => {
    for (const state of Object.keys(REFERENCE_JURISDICTIONS)) {
      const read = readAuditedClaimsDeskReferences(state, REFERENCE_AUDIT.asOfDate);
      expect(read.facts.length).toBeLessThanOrEqual(30); expect(read.sources.length).toBeLessThanOrEqual(20);
      for (const fact of read.facts) {
        expect(fact.text.length).toBeLessThanOrEqual(1800); expect(fact.state).toBe(state);
        expect(fact.verified).toBe(true); expect(read.sources.some(s => s.sourceId === fact.sourceId)).toBe(true);
      }
      for (const source of read.sources) {
        expect(source.url).toMatch(/^https:\/\//); expect(Number.isFinite(Date.parse(source.verifiedAt))).toBe(true);
      }
    }
  });
});
