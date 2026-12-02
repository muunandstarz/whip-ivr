import type { LiabilityJurisdiction, LiabilityState } from "../../shared/liabilityKnowledge";

/** Test-only invented content. No statement in this fixture describes any actual state law. */
export const syntheticLiabilityStates = [
  ["MD", "Maryland"], ["VA", "Virginia"], ["FL", "Florida"], ["GA", "Georgia"],
  ["IL", "Illinois"], ["MA", "Massachusetts"], ["PA", "Pennsylvania"],
  ["TX", "Texas"], ["NC", "North Carolina"], ["NJ", "New Jersey"],
] as const;
export function syntheticLiabilityJurisdiction(state: LiabilityState, name: string): LiabilityJurisdiction {
  return {
    state, name, checkedAt: "2026-12-02", status: "verified",
    negligence: {
      kind: "other",
      thresholdSummary: `SYNTHETIC ${state} threshold; not a legal rule.`,
      damagesSummary: `SYNTHETIC ${state} damages summary; not a legal rule.`,
      exceptions: [`SYNTHETIC ${state} important exception A.`, `SYNTHETIC ${state} important exception B.`],
      applicability: `SYNTHETIC ${state} filing/commencement and effective-date transition requires dates; not a legal rule.`,
      sourceIds: [`${state}-synthetic-negligence`],
    },
    traffic: [{
      id: `${state}-synthetic-following`, title: `SYNTHETIC ${state} selected traffic provision`,
      scenario: "following", section: "SYNTHETIC section T", summary: `SYNTHETIC ${state} traffic summary.`,
      conditions: [`SYNTHETIC ${state} condition A.`, `SYNTHETIC ${state} condition B.`],
      sourceIds: [`${state}-synthetic-traffic`], status: "verified",
    }],
    sources: [
      {
        id: `${state}-synthetic-negligence`, title: `SYNTHETIC ${state} source N`,
        url: `https://legislature.example.invalid/${state}/n`, publisher: "SYNTHETIC official publisher — fixture only",
        checkedAt: "2026-12-02", section: "SYNTHETIC section N", evidenceExcerpt: `SYNTHETIC ${state} source proof N, not actual law.`,
      },
      {
        id: `${state}-synthetic-traffic`, title: `SYNTHETIC ${state} source T`,
        url: `https://legislature.example.invalid/${state}/t`, publisher: "SYNTHETIC official publisher — fixture only",
        checkedAt: "2026-12-02T10:00:00Z", section: "SYNTHETIC section T", evidenceExcerpt: `SYNTHETIC ${state} source proof T, not actual law.`,
      },
    ],
    gaps: [`SYNTHETIC ${state} gap requiring manual review.`],
    cautions: [`SYNTHETIC ${state} caution; verify applicability.`],
  };
}
export function syntheticLiabilitySnapshot(): LiabilityJurisdiction[] {
  return syntheticLiabilityStates.map(([state, name]) => syntheticLiabilityJurisdiction(state, name));
}
