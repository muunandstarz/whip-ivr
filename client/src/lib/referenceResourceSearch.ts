import type { ReferenceResource } from "@shared/claimsDeskNavigation";
import { LIABILITY_JURISDICTIONS, isLiabilityNegligenceVerified, type LiabilityJurisdiction } from "@shared/liabilityKnowledge";
import { REFERENCE_JURISDICTIONS, referenceValueText } from "@shared/referenceKnowledge";
import { TOTAL_RECON_PITCH, TOTAL_RECON_SHOPS } from "./totalRecon";
import staticContent from "./referenceStaticContent.generated.json";

export const NEGLIGENCE_RESOURCE_HREF = "/kb/liability-guide?reference=negligence#liability-state-rules";
export const TRAFFIC_RESOURCE_HREF = "/kb/liability-guide?reference=traffic#liability-traffic-laws";
export type ResourceSearchPassage = { label: string; text: string; source: string; href?: string };
export type ResourceContentMatch = { label: string; excerpt: string; source: string; href?: string };
export type ResourceSearchIndex = Readonly<Record<string, readonly ResourceSearchPassage[]>>;

export function normalizeResourceSearch(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
function sourceLabel(entry: LiabilityJurisdiction, ids: readonly string[]) {
  const source = entry.sources.find(item => ids.includes(item.id));
  return source ? `${source.publisher} · ${source.section} · checked ${source.checkedAt}` : `Selected reference snapshot · checked ${entry.checkedAt}`;
}
const NEGLIGENCE_FRAMEWORK_LABELS: Record<LiabilityJurisdiction["negligence"]["kind"], string> = {
  contributory: "Contributory negligence",
  pure_comparative: "Pure comparative negligence",
  modified_50_bar: "Modified comparative negligence — 50% or more bar",
  modified_51_bar: "Modified comparative negligence — greater-than-50% bar",
  other: "Other negligence framework — review sourced details",
};

/** Add selection before the fragment, preserving the existing reference mode and anchor. */
export function liabilityContentHref(href: string, state: string) {
  if (![NEGLIGENCE_RESOURCE_HREF, TRAFFIC_RESOURCE_HREF].includes(href) || !/^[A-Z]{2}$/.test(state)) return undefined;
  const [pathAndQuery, hash] = href.split("#");
  return `${pathAndQuery}&state=${encodeURIComponent(state)}#${hash}`;
}

/** A content hit cannot redirect to an external origin, another tool, arbitrary query or anchor. */
export function safeResourceContentHref(resource: ReferenceResource, candidate?: string): string | undefined {
  if (resource.external || !candidate || !/^\/(?!\/)/.test(candidate) || /[\\\s\u0000-\u001f\u007f]/.test(candidate)) return undefined;
  try {
    const base = new URL(resource.href, "https://reference.local");
    const target = new URL(candidate, base.origin);
    if (target.origin !== base.origin || target.pathname !== base.pathname || target.username || target.password) return undefined;
    const legal = base.pathname === "/kb/liability-guide";
    for (const [key, value] of Array.from(target.searchParams.entries())) {
      if (target.searchParams.getAll(key).length !== 1) return undefined;
      if (legal && key === "state" && /^[A-Z]{2}$/.test(value) && LIABILITY_JURISDICTIONS.some(entry => entry.state === value)) continue;
      if (legal && key === "reference" && ["traffic", "negligence"].includes(value)) continue;
      if (base.searchParams.get(key) !== value) return undefined;
    }
    for (const [key, value] of Array.from(base.searchParams.entries())) if (target.searchParams.get(key) !== value) return undefined;
    if (legal) {
      const expectedHash = target.searchParams.get("reference") === "traffic" ? "#liability-traffic-laws" : "#liability-state-rules";
      if (target.hash !== expectedHash) return undefined;
    } else if (target.hash !== base.hash) return undefined;
    return candidate;
  } catch {
    return undefined;
  }
}

/** Read-only discovery, not a recovery or coverage finding. Never index caller/workspace records. */
export function buildLiabilityResourcePassages(entries: readonly LiabilityJurisdiction[]) {
  const negligence: ResourceSearchPassage[] = [];
  const traffic: ResourceSearchPassage[] = [];
  for (const entry of entries) {
    if (isLiabilityNegligenceVerified(entry)) {
      const rule = entry.negligence;
      const source = sourceLabel(entry, rule.sourceIds);
      // Keep the complete recorded rule searchable; the result preview is an exact bounded excerpt.
      negligence.push({ label: `${entry.name} (${entry.state}) · ${NEGLIGENCE_FRAMEWORK_LABELS[rule.kind]}`, text: [rule.thresholdSummary, rule.damagesSummary, rule.applicability, ...rule.exceptions].join("\n"), source, href: liabilityContentHref(NEGLIGENCE_RESOURCE_HREF, entry.state) });
    }
    if (entry.status === "unavailable") continue;
    for (const provision of entry.traffic) {
      if (provision.status !== "verified") continue;
      traffic.push({ label: `${entry.name} (${entry.state}) · ${provision.title} · ${provision.section}`, text: [provision.summary, ...provision.conditions].join("\n"), source: sourceLabel(entry, provision.sourceIds), href: liabilityContentHref(TRAFFIC_RESOURCE_HREF, entry.state) });
    }
  }
  return { negligence, traffic };
}
const liability = buildLiabilityResourcePassages(LIABILITY_JURISDICTIONS);
const coverage: ResourceSearchPassage[] = Object.values(REFERENCE_JURISDICTIONS).flatMap(entry => {
  const summaries: ResourceSearchPassage[] = [entry.coverageSummary, entry.feeSummary].filter((text): text is string => !!text).map(text => ({ label: `${entry.name} (${entry.state}) · coverage reference`, text, source: "Local reference summary — review individual fact status, sources and applicability" }));
  return [...summaries, ...Object.entries(entry.fields).flatMap(([field, fact]) => {
    if (fact.value === null || fact.value === undefined) return [];
    const citations = fact.citations.map(id => entry.sources.find(source => String(source.id) === String(id))).filter(Boolean);
    return [{ label: `${entry.name} (${entry.state}) · ${field}`, text: referenceValueText(fact.value), source: fact.status === "verified" && citations.length ? `${citations[0]!.publisher} · ${citations[0]!.title}` : "Internal baseline — needs verification; review the page" }];
  })];
});
const totalRecon: ResourceSearchPassage[] = [
  { label: "Total Recon · claimant pitch", text: TOTAL_RECON_PITCH, source: "Existing approved claimant pitch · verify eligibility and claim context" },
  ...TOTAL_RECON_SHOPS.map(shop => ({ label: shop.name, text: [shop.address, shop.phone, shop.hours, shop.contact, shop.markets].join(" · "), source: "Existing Total Recon shop directory" })),
];
const generated: ResourceSearchIndex = staticContent.passages;
const localHelp = (href: string) => generated[href] ?? [];
// Market legal copy stays on the central verification gate, never legacy JSX/data law strings.
const marketNegligence: ResourceSearchPassage[] = LIABILITY_JURISDICTIONS.filter(entry => ["MD", "VA", "PA", "FL", "IL", "GA", "MA", "TX"].includes(entry.state) && isLiabilityNegligenceVerified(entry)).map(entry => ({
  label: `${entry.name} (${entry.state}) · market negligence reference`,
  text: [entry.negligence.thresholdSummary, entry.negligence.applicability].join("\n"),
  source: sourceLabel(entry, entry.negligence.sourceIds),
}));
export const REFERENCE_RESOURCE_SEARCH_INDEX: ResourceSearchIndex = {
  ...generated,
  [NEGLIGENCE_RESOURCE_HREF]: [...liability.negligence, ...localHelp(NEGLIGENCE_RESOURCE_HREF)],
  [TRAFFIC_RESOURCE_HREF]: [...liability.traffic, ...localHelp(TRAFFIC_RESOURCE_HREF)],
  "/kb/liability-guide": [...liability.negligence, ...liability.traffic, ...localHelp("/kb/liability-guide")],
  "/kb/reference-hub": [...coverage, ...localHelp("/kb/reference-hub")],
  "/kb/total-recon": [...totalRecon, ...localHelp("/kb/total-recon")],
  "/kb/markets": [...marketNegligence, ...localHelp("/kb/markets")],
};

function boundedExcerpt(text: string, words: readonly string[], maxLength = 240) {
  // Work on display whitespace first so normalization cannot move the excerpt away from a hit.
  const display = text.replace(/\s+/g, " ").trim();
  const normalized = normalizeResourceSearch(display);
  const positions = words.map(word => normalized.indexOf(word)).filter(position => position >= 0);
  const matchAt = positions.length ? Math.min(...positions) : 0;
  const start = Math.max(0, matchAt - 65);
  const end = Math.min(display.length, start + maxLength);
  return `${start ? "…" : ""}${display.slice(start, end).trim()}${end < display.length ? "…" : ""}`;
}

export function findResourceContentMatch(resource: ReferenceResource, query: string, index: ResourceSearchIndex = REFERENCE_RESOURCE_SEARCH_INDEX): ResourceContentMatch | undefined {
  const words = normalizeResourceSearch(query).trim().split(/\s+/).filter(Boolean);
  if (!words.length || resource.external) return undefined;
  const metadata = normalizeResourceSearch(`${resource.label} ${resource.description}`);
  const passages = index[resource.href] ?? [];
  let passage: ResourceSearchPassage | undefined;
  let bestLabelScore = -1;
  for (const item of passages) {
    const content = normalizeResourceSearch(`${item.label} ${item.text}`);
    if (!words.every(word => metadata.includes(word) || content.includes(word)) || !words.some(word => content.includes(word))) continue;
    // A named framework/state/definition beats incidental prose or an applicability caveat.
    // Keep source order for equal scores; never discard or rewrite complete recorded rules.
    const label = normalizeResourceSearch(item.label);
    const labelScore = words.filter(word => label.includes(word)).length;
    if (labelScore > bestLabelScore) { passage = item; bestLabelScore = labelScore; }
  }
  if (!passage) return undefined;
  const href = safeResourceContentHref(resource, passage.href);
  return { label: passage.label, excerpt: boundedExcerpt(passage.text, words), source: passage.source, ...(href ? { href } : {}) };
}

/** All words must match metadata and/or one passage, never unrelated states or documents. */
export function searchReferenceResources(resources: ReferenceResource[], query: string, category = "All", index: ResourceSearchIndex = REFERENCE_RESOURCE_SEARCH_INDEX) {
  const words = normalizeResourceSearch(query).trim().split(/\s+/).filter(Boolean);
  return resources.filter(resource => {
    if (category !== "All" && resource.group !== category) return false;
    const metadata = normalizeResourceSearch(`${resource.label} ${resource.description}`);
    return words.every(word => metadata.includes(word)) || !!findResourceContentMatch(resource, query, index);
  });
}

/** Preserve the existing metadata-only utility contract for other callers. The Hub uses content search. */
export function filterReferenceResources(resources: ReferenceResource[], query: string, category = "All") {
  return searchReferenceResources(resources, query, category, {});
}
