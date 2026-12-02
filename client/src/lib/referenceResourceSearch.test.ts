import { describe, expect, it } from "vitest";
import { referenceResources } from "@shared/claimsDeskNavigation";
import { LIABILITY_JURISDICTIONS, isLiabilityNegligenceVerified } from "@shared/liabilityKnowledge";
import { TOTAL_RECON_SHOPS } from "./totalRecon";
import { buildLiabilityResourcePassages, filterReferenceResources, findResourceContentMatch, liabilityContentHref, safeResourceContentHref, NEGLIGENCE_RESOURCE_HREF, REFERENCE_RESOURCE_SEARCH_INDEX, searchReferenceResources, TRAFFIC_RESOURCE_HREF } from "./referenceResourceSearch";
import staticContent from "./referenceStaticContent.generated.json";

const resources = referenceResources({ authenticated: true, admin: true, isImpersonating: false });
const negligence = resources.find(resource => resource.href === NEGLIGENCE_RESOURCE_HREF)!;
const resourceAt = (href: string) => resources.find(resource => resource.href === href)!;
function exactExcerpt(href: string, query: string) {
  const match = findResourceContentMatch(resourceAt(href), query)!;
  expect(match).toBeDefined();
  expect(REFERENCE_RESOURCE_SEARCH_INDEX[href].some(passage => passage.label === match.label && passage.text.replace(/\s+/g, " ").includes(match.excerpt.replace(/^…|…$/g, "")))).toBe(true);
  expect(match.excerpt.length).toBeLessThanOrEqual(242);
  return match;
}
describe("Reference Hub local content search", () => {
  it("finds pure language in the actual recorded negligence content rather than only card metadata", () => {
    expect(`${negligence.label} ${negligence.description}`.toLowerCase()).not.toContain("pure");
    expect(searchReferenceResources(resources, "  PURE  ", "Liability & recovery")).toContain(negligence);
    const match = exactExcerpt(NEGLIGENCE_RESOURCE_HREF, "pure");
    expect(match.excerpt.toLowerCase()).toContain("pure");
    expect(match.source).toContain("checked");
    // The recorded pure-language filing-date caveat belongs to Florida; do not invent a pure state.
    expect(match.href).toBe("/kb/liability-guide?reference=negligence&state=FL#liability-state-rules");
  });
  it("prioritizes an actually pure framework label over an earlier incidental pure caveat without rewriting law", () => {
    const current = buildLiabilityResourcePassages(LIABILITY_JURISDICTIONS);
    const florida = current.negligence.find(passage => passage.href?.includes("state=FL#"))!;
    const candidate = structuredClone(LIABILITY_JURISDICTIONS.find(entry => entry.state === "MA")!);
    // Synthetic ranking input only; the real Massachusetts record remains modified comparative.
    candidate.negligence.kind = "pure_comparative";
    candidate.negligence.thresholdSummary = "Synthetic pure comparative framework for search ranking only.";
    candidate.negligence.damagesSummary = "Synthetic proportional damages.";
    candidate.negligence.applicability = "Synthetic test applicability.";
    candidate.negligence.exceptions = [];
    const pure = buildLiabilityResourcePassages([candidate]).negligence[0];
    const index = { [NEGLIGENCE_RESOURCE_HREF]: [florida, pure] };
    for (const query of ["pure", "pure comparative"]) {
      const match = findResourceContentMatch(negligence, query, index)!;
      expect(match.href).toBe("/kb/liability-guide?reference=negligence&state=MA#liability-state-rules");
      expect(match.label).toContain("Pure comparative negligence");
    }
    expect(index[NEGLIGENCE_RESOURCE_HREF][0].text).toBe(florida.text);
    expect(findResourceContentMatch(negligence, "Florida pure", index)?.href).toBe(florida.href);
    expect(LIABILITY_JURISDICTIONS.find(entry => entry.state === "MA")?.negligence.kind).toBe("modified_51_bar");
    expect(current.negligence.some(passage => passage.label.includes("Pure comparative negligence"))).toBe(false);
    expect(findResourceContentMatch(negligence, "pure comparative")?.href).toBe(florida.href);
  });
  it("retains every complete recorded verified negligence rule, including exceptions and date caveats", () => {
    const index = buildLiabilityResourcePassages(LIABILITY_JURISDICTIONS);
    expect(index.negligence).toHaveLength(LIABILITY_JURISDICTIONS.filter(isLiabilityNegligenceVerified).length);
    for (const entry of LIABILITY_JURISDICTIONS.filter(isLiabilityNegligenceVerified)) {
      expect(index.negligence.find(passage => passage.href?.includes(`state=${entry.state}#`))?.text).toBe([entry.negligence.thresholdSummary, entry.negligence.damagesSummary, entry.negligence.applicability, ...entry.negligence.exceptions].join("\n"));
    }
  });
  it("supports a state plus content words in one passage and never matches unrelated states", () => {
    expect(findResourceContentMatch(negligence, "Maryland slight")?.label).toContain("Maryland");
    expect(findResourceContentMatch(negligence, "Maryland Texas")).toBeUndefined();
    expect(searchReferenceResources(resources, "pure", "Featured calculators")).toEqual([]);
    expect(searchReferenceResources(resources, "no-such-content")).toEqual([]);
    expect(findResourceContentMatch(negligence, "Pennsylvania causal")?.href).toBe("/kb/liability-guide?reference=negligence&state=PA#liability-state-rules");
  });
  it("searches recorded traffic provisions and selects the matching state before the hash", () => {
    const traffic = resourceAt(TRAFFIC_RESOURCE_HREF);
    const passage = REFERENCE_RESOURCE_SEARCH_INDEX[TRAFFIC_RESOURCE_HREF][0];
    expect(searchReferenceResources(resources, passage.label, "Liability & recovery")).toContain(traffic);
    const match = findResourceContentMatch(traffic, passage.label)!;
    expect(match.source).toContain("checked");
    expect(match.href).toBe(passage.href);
    const url = new URL(match.href!, "https://reference.local");
    expect(url.searchParams.get("state")).toBe(LIABILITY_JURISDICTIONS[0].state);
    expect(url.searchParams.get("reference")).toBe("traffic");
    expect(url.hash).toBe("#liability-traffic-laws");
  });
  it("rejects unsafe or cross-tool content destinations while preserving exact original routes", () => {
    const paHref = liabilityContentHref(NEGLIGENCE_RESOURCE_HREF, "PA")!;
    expect(safeResourceContentHref(negligence, paHref)).toBe(paHref);
    expect(safeResourceContentHref(resourceAt("/kb/liability-guide"), paHref)).toBe(paHref);
    for (const bad of ["https://evil.example/", "//evil.example/x", "/\\evil.example/x", "javascript:alert(1)", "/analytics", "/kb/liability-guide?reference=traffic&state=PA#liability-traffic-laws", "/kb/liability-guide?reference=negligence&state=ZZ#liability-state-rules", "/kb/liability-guide?reference=negligence&state=PA&state=FL#liability-state-rules", "/kb/liability-guide?reference=negligence&state=PA&redirect=bad#liability-state-rules", "/kb/liability-guide?reference=negligence#liability-state-rules&state=PA"]) expect(safeResourceContentHref(negligence, bad)).toBeUndefined();
    expect(liabilityContentHref(NEGLIGENCE_RESOURCE_HREF, "PA#oops")).toBeUndefined();
    const lou = resourceAt("/doc-generator?tab=lou-calculator");
    expect(safeResourceContentHref(lou, lou.href)).toBe(lou.href);
    expect(safeResourceContentHref(lou, "/doc-generator?tab=tl-settlement")).toBeUndefined();
    expect(safeResourceContentHref(resources.find(resource => resource.external)!, "/kb/glossary")).toBeUndefined();
  });
  it("finds real glossary definitions, anatomy parts and resource-link access help", () => {
    expect(exactExcerpt("/kb/glossary", "ERISA employer-sponsored").excerpt).toContain("Employee Retirement Income Security Act");
    expect(exactExcerpt("/kb/vehicle-anatomy", "rear window defroster").excerpt.toLowerCase()).toContain("defroster");
    expect(exactExcerpt("/kb/resources", "request access team lead").excerpt).toContain("access through your team lead");
    expect(exactExcerpt("/kb/resources", "coverage reference guide").excerpt).toContain("ask team lead for link");
    expect(findResourceContentMatch(resourceAt("/kb/glossary"), "ERISA odometer")).toBeUndefined();
    expect(findResourceContentMatch(resourceAt("/kb/vehicle-anatomy"), "rocker defroster")).toBeUndefined();
  });
  it("indexes each calculator's own visible subtree rather than unrelated Doc Generator tabs", () => {
    expect(exactExcerpt("/pro-rata", "claimant amounts").excerpt).toContain("claimant amounts");
    expect(exactExcerpt("/doc-generator?tab=lou-calculator", "rentable-fleet denominator").excerpt).toContain("rentable-fleet denominator");
    expect(exactExcerpt("/doc-generator?tab=subro-demand", "repair estimate").excerpt.toLowerCase()).toContain("repair estimate");
    expect(exactExcerpt("/doc-generator?tab=tl-settlement", "CCC Market Valuation").excerpt).toContain("CCC Market Valuation");
    expect(findResourceContentMatch(resourceAt("/doc-generator?tab=lou-calculator"), "CCC Market Valuation")).toBeUndefined();
    expect(findResourceContentMatch(resourceAt("/doc-generator?tab=tl-settlement"), "rentable-fleet denominator")).toBeUndefined();
  });
  it("indexes only static workspace, rental, medical and analytics help, never runtime content", () => {
    for (const [href, query] of [["/claims-workspace", "notebook page"], ["/rental-handoff", "saved packets"], ["/medical-bill-review", "diagnosis pointer"], ["/analytics", "zero denominator"]]) expect(exactExcerpt(href, query).source).toContain("Static local help only");
    for (const query of ["PRIVATE_RUNTIME_CALLER_SENTINEL", "BUILT_IN_FORGE_API_KEY", "draftMedicalResponseWithClaude", "sessionStorage", "system prompt", "tailwindcss", "lou_calc_state"]) expect(searchReferenceResources(resources, query)).toEqual([]);
    const external = resources.find(resource => resource.external)!;
    expect(findResourceContentMatch(external, "PRIVATE", { [external.href]: [{ label: "PRIVATE", text: "PRIVATE", source: "forbidden external" }] })).toBeUndefined();
  });
  it("searches local coverage and real shop contacts without live data", () => {
    expect(searchReferenceResources(resources, "Georgia coverage.bi").map(resource => resource.href)).toContain("/kb/reference-hub");
    const shop = TOTAL_RECON_SHOPS[0];
    expect(searchReferenceResources(resources, shop.streetAddress).map(resource => resource.href)).toContain("/kb/total-recon");
    expect(findResourceContentMatch(resourceAt("/kb/total-recon"), "Sebastian")?.excerpt).toContain("Sebastian");
    const baseline = REFERENCE_RESOURCE_SEARCH_INDEX["/kb/reference-hub"].find(passage => passage.source.startsWith("Internal baseline"))!;
    expect(baseline.source).toContain("needs verification");
  });
  it("preserves all resources, audience/category filters and metadata-only helper contract", () => {
    expect(searchReferenceResources(resources, "   ")).toEqual(resources);
    expect(searchReferenceResources(resources, "", "Featured calculators")).toHaveLength(5);
    expect(filterReferenceResources(resources, "50 STATE").map(resource => resource.href)).toEqual(["/kb/reference-hub"]);
    const preview = referenceResources({ authenticated: true, admin: true, isImpersonating: true });
    expect(searchReferenceResources(preview, "denominator").some(resource => resource.adminOnly)).toBe(false);
    expect(searchReferenceResources([], "pure")).toEqual([]);
  });
  it("never promotes unverified or unavailable legal records or generic prose into legal excerpts", () => {
    const entry = structuredClone(LIABILITY_JURISDICTIONS[0]);
    entry.status = "partial"; entry.negligence.status = "needs_verification";
    entry.traffic.forEach(provision => { provision.status = "needs_verification"; provision.summary = "UNVERIFIED_TRAFFIC_SENTINEL"; });
    expect(buildLiabilityResourcePassages([entry])).toEqual({ negligence: [], traffic: [] });
    entry.negligence.status = "verified";
    expect(buildLiabilityResourcePassages([entry]).negligence).toHaveLength(1);
    entry.status = "unavailable";
    expect(buildLiabilityResourcePassages([entry])).toEqual({ negligence: [], traffic: [] });
    for (const href of [NEGLIGENCE_RESOURCE_HREF, TRAFFIC_RESOURCE_HREF, "/kb/liability-guide"]) {
      expect(staticContent.passages[href as keyof typeof staticContent.passages].map(p => p.text).join(" ")).not.toMatch(/pure comparative|contributory|50%|51%|UNVERIFIED_TRAFFIC_SENTINEL/i);
    }
    expect(JSON.stringify(staticContent)).not.toContain("Pure contributory negligence — any claimant fault bars BI recovery entirely.");
  });
});
