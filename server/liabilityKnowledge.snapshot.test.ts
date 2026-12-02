import { describe, expect, it } from "vitest";
import {
  LIABILITY_JURISDICTIONS,
  LIABILITY_STATE_CODES,
  LIABILITY_CONTEXT_WITHHELD_PREFIX,
  MAX_LIABILITY_LAW_CONTEXT_CHARS,
  buildLiabilityLawContext,
  findLiabilityJurisdiction,
  formatLiabilityStateReference,
  isLiabilityNegligenceVerified,
  liabilityStateOptions,
  validateLiabilityKnowledge,
} from "../shared/liabilityKnowledge";

/** Structural release gate only. This does not independently verify legal accuracy,
 * official publisher identity, completeness, currentness or case applicability.
 * Unlike the synthetic helper/router tests, this deliberately uses the parent aggregate.
 */
describe("reviewed liability snapshot release gate — no network or model calls", () => {
  it("has exactly the ten distinct supported states and clean recorded source/fact integrity", () => {
    expect(validateLiabilityKnowledge(LIABILITY_JURISDICTIONS)).toEqual([]);
    expect(LIABILITY_JURISDICTIONS).toHaveLength(10);
    expect(LIABILITY_JURISDICTIONS.map(entry => entry.state).sort()).toEqual([...LIABILITY_STATE_CODES].sort());
    expect(liabilityStateOptions.map(option => option.state).sort()).toEqual([...LIABILITY_STATE_CODES].sort());
    expect(LIABILITY_JURISDICTIONS.flatMap(entry => entry.sources)).toHaveLength(167);
    expect(LIABILITY_JURISDICTIONS.flatMap(entry => entry.traffic)).toHaveLength(111);
  });
  it("records independently verified negligence in all ten states without promoting partial overall snapshots", () => {
    for (const entry of LIABILITY_JURISDICTIONS) {
      expect(entry.negligence.status, `${entry.state} independent negligence proof`).toBe("verified");
      expect(isLiabilityNegligenceVerified(entry)).toBe(true);
      const option = liabilityStateOptions.find(option => option.state === entry.state)!;
      expect(option.status).toBe(entry.status);
      expect(option.label).not.toContain("Negligence rule not verified");
      if (entry.status === "partial") expect(option.label).toContain("partial snapshot");
    }
    for (const state of ["MA", "NC", "NJ"]) {
      const entry = findLiabilityJurisdiction(state)!;
      expect(entry?.status).toBe("partial");
      expect(entry?.gaps.length).toBeGreaterThan(0);
    }
  });
  it.each(LIABILITY_STATE_CODES)("can dispatch %s without stale state aliases or partial context truncation", state => {
    const entry = findLiabilityJurisdiction(state);
    expect(entry, `Missing or integrity-invalid ${state} record`).toBeDefined();
    if (!entry) return;
    const context = buildLiabilityLawContext(state);
    expect(context.length).toBeLessThanOrEqual(MAX_LIABILITY_LAW_CONTEXT_CHARS);
    // A failure here means explicitly review the source aggregate/size; never slice
    // applicability, important exceptions, provision conditions or source evidence to pass.
    expect(context.startsWith(LIABILITY_CONTEXT_WITHHELD_PREFIX), `Complete ${state} context was withheld; retain fail-closed behavior and review aggregate`).toBe(false);
    const parsed = JSON.parse(context.slice(context.indexOf("{\n")));
    expect(parsed.state).toBe(state);
    expect(parsed.name).toBe(entry.name);
    expect(parsed.status).toBe(entry.status);
    expect(parsed.checkedAt).toBe(entry.checkedAt);
    expect(parsed.traffic).toEqual(entry.traffic.filter(provision => provision.status === "verified"));
    expect(parsed.withheldTrafficIds).toEqual(entry.traffic.filter(provision => provision.status !== "verified").map(provision => provision.id));
    expect(parsed.negligence).toEqual({ verification: "verified_in_selected_snapshot", ...entry.negligence });
    expect(parsed.gaps).toEqual(entry.gaps);
    expect(parsed.cautions).toEqual(entry.cautions);
    const display = formatLiabilityStateReference(state);
    for (const text of [entry.negligence.thresholdSummary, entry.negligence.damagesSummary,
      entry.negligence.applicability, ...entry.negligence.exceptions, ...entry.gaps, ...entry.cautions]) {
      expect(display).toContain(text);
    }
    if (entry.status === "partial") {
      expect(display).toContain("Negligence rule independently verified in this partial snapshot");
      expect(display).not.toContain("Negligence rule not verified");
    }
    const usedIds = new Set([
      ...entry.negligence.sourceIds,
      ...entry.traffic.filter(provision => provision.status === "verified").flatMap(provision => provision.sourceIds),
    ]);
    // Exact equality includes complete evidence excerpts, URLs, sections, publishers and dates.
    expect(parsed.sources).toEqual(entry.sources.filter(source => usedIds.has(source.id)));
  });
});
