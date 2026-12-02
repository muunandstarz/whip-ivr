import {
  getVerifiedReferenceContext,
  REFERENCE_AUDIT,
  referenceValueText,
} from "../shared/referenceKnowledge";
import type { ClaimsDeskAskVerifiedReferenceContext } from "../shared/claimsDeskAsk";
import type { ClaimsDeskAskDependencies } from "./claimsDeskAsk";

/** Audited facts only; no baseline/private policy rules, live lookup or date inference. */
export function readAuditedClaimsDeskReferences(
  state: string,
  date: string
): ClaimsDeskAskVerifiedReferenceContext {
  const context = getVerifiedReferenceContext(state, date);
  const sources = new Map<string, ClaimsDeskAskVerifiedReferenceContext["sources"][number]>();
  const facts: ClaimsDeskAskVerifiedReferenceContext["facts"] = [];
  // Keep tax basis and reimbursement qualifications together before ancillary fees.
  const priority = (field: string) => /totalLossSettlement/.test(field) ? 0
    : /taxRate|taxExplanation|taxType|specialRates/.test(field) ? 1
    : field.startsWith("fees.") ? 2 : 3;
  for (const fact of [...context.facts].sort((a, b) => priority(a.field) - priority(b.field))) {
    const text = `${fact.field}: ${referenceValueText(fact.value)}. Audited snapshot: ${context.asOfDate}. Effective-date context: ${referenceValueText(fact.effectiveDates)}.`;
    // Never truncate substantive qualifications to fit the prompt budget.
    if (text.length > 1800 || facts.length >= 30) continue;
    const source = fact.citations.find(item => {
      try {
        const url = new URL(item.url);
        return url.protocol === "https:" && !url.username && !url.password &&
          Boolean(item.accessedAt && Number.isFinite(Date.parse(item.accessedAt)));
      } catch { return false; }
    });
    if (!source) continue;
    const sourceId = `reference:${context.state}:${source.id}`;
    if (!sources.has(sourceId) && sources.size >= 20) continue;
    sources.set(sourceId, {
      sourceId,
      title: source.title.slice(0, 200),
      url: source.url,
      verified: true,
      verifiedAt: new Date(source.accessedAt!).toISOString(),
    });
    facts.push({ sourceId, text, state: context.state, verified: true });
  }
  return {
    facts,
    sources: Array.from(sources.values()),
    limitations: [
      `Partial jurisdiction audit as of ${context.asOfDate}; no jurisdiction is fully certified. This is not a live current-law lookup or a loss-date determination.`,
      "Vehicle acquisition taxes/fees are not automatically total-loss reimbursement. Confirm policy/claim type, transaction/loss dates, applicable exceptions and tax basis.",
      `Bounded context includes ${facts.length} facts; ${context.omittedFields.length} audit fields and any over-budget facts are withheld, not assumed false. Reference Hub contains the full qualified audit.`,
      ...context.unknowns.slice(0, 6).map(text => text.slice(0, 800)),
    ],
  };
}

export const auditedClaimsDeskAskDependencies: ClaimsDeskAskDependencies = {
  referenceDate: REFERENCE_AUDIT.asOfDate,
  referenceStatus: "partial",
  referenceReader: readAuditedClaimsDeskReferences,
};
