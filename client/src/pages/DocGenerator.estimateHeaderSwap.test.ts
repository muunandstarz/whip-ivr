import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./DocGenerator.tsx", import.meta.url), "utf8");
const groups = source.slice(source.indexOf("const NAV_GROUPS:"), source.indexOf("const LEGACY_KLUTCH_TAB_IDS"));
const policyNavigation = readFileSync(new URL("../components/DocumentWorkspaceNavigation.tsx", import.meta.url), "utf8");

describe("Estimate Header Swap Insurance Direct placement", () => {
  it("moves the single tool registry entry from Subrogation into Insurance Direct", () => {
    const subrogation = groups.slice(groups.indexOf('label: "Subrogation"'), groups.indexOf('label: "Insurance Direct"'));
    const insuranceDirect = groups.slice(groups.indexOf('label: "Insurance Direct"'), groups.indexOf('label: "Coverage"'));
    expect(subrogation).not.toContain('id: "estimate-header-swap"');
    for (const id of ["lou-calculator", "dv-calculator", "estimate-header-swap"])
      expect(insuranceDirect).toContain(`id: "${id}"`);
    expect(groups.match(/id: "estimate-header-swap"/g)).toHaveLength(1);
    for (const id of ["subro-demand", "subro-rebuttal", "carrier-rebuttal", "payment-receipt", "urgently-invoice"])
      expect(subrogation).toContain(`id: "${id}"`);
  });

  it("preserves the stable query tab, lazy render case, original draft isolation, and saved-record reopen", () => {
    expect(source).toContain('const EstimateHeaderSwap = lazy(() => import("@/components/EstimateHeaderSwap"))');
    expect(source).toContain('case "estimate-header-swap": return <EstimateHeaderSwap initialDraft={currentFormData} onDraftChange={setCurrentFormData} />');
    expect(source).toContain('"subro-rebuttal","estimate-header-swap","carrier-rebuttal"');
    expect(source).toContain('const finalizedHeader = next === "estimate-header-swap" && (draft.status === "finalized" || data.version === 1)');
    expect(source).toContain('setCurrentFormData(finalizedHeader ? { savedHeaderSwapId: draft.id } : data)');
    expect(source).toContain('genericDraftIdentity.current = finalizedHeader ? undefined : { tabKey: next, id: draft.id }');
    expect(source).toContain('draft.tabKey === "estimate-header-swap" && draft.status === "finalized"');
  });

  it("removes the unrelated prominent shortcut but preserves policy/certificate tools", () => {
    expect(policyNavigation).not.toContain("estimate-header-swap");
    expect(policyNavigation).toContain('/kb/klutch-policy-documents');
    expect(policyNavigation).toContain('<CertificateNavigation sidebar={sidebar} stacked onNavigate={onNavigate} />');
  });
});
