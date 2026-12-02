import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { claimsDeskGroups, referenceResources } from "../shared/claimsDeskNavigation";

describe("Klutch coverage navigation", () => {
  const source = fs.readFileSync(path.resolve(process.cwd(), "client/src/pages/DocGenerator.tsx"), "utf8");
  const app = fs.readFileSync(path.resolve(process.cwd(), "client/src/App.tsx"), "utf8");
  const hub = fs.readFileSync(path.resolve(process.cwd(), "client/src/pages/ReferenceHub.tsx"), "utf8");

  it("does not expose the unfinished Klutch Dec Page as an active Document Generator tab", () => {
    expect(source).not.toContain('{ id: "dec-page-klutch", label: "Klutch Dec Page", icon: FileText }');
    expect(source).not.toContain('case "dec-page-klutch":');
  });

  it("keeps the dedicated Klutch route under Reference Hub rather than a direct sidebar or Document Generator tab", () => {
    expect(source).not.toContain('{ id: "klutch-policy-documents", label: "Klutch Policy Documents", icon: FileText }');
    expect(source).not.toContain('case "klutch-policy-documents": return <iframe');
    expect(source).toContain('navigate("/kb/klutch-policy-documents")');
    expect(app).toContain('<Route path="/kb/klutch-policy-documents" component={KlutchPolicyDocuments} />');
    expect(app).toContain('<Route path="/reference-hub" component={ResourceIndex} />');
    expect(hub).toContain('referenceResources({');
    expect(hub).toContain('href={item.href}');
    for (const [admin, isImpersonating] of [[true, false], [true, true], [false, false]]) {
      const items = claimsDeskGroups(admin, isImpersonating).flatMap(group => group.items);
      expect(items.map(item => item.href)).not.toContain("/kb/klutch-policy-documents");
      expect(items).toContainEqual({ href: "/reference-hub", label: "Reference Hub", icon: "reference" });
      expect(referenceResources({ authenticated: true, admin, isImpersonating })).toContainEqual(
        expect.objectContaining({ href: "/kb/klutch-policy-documents", label: "Klutch Policy Documents", group: "Knowledge & policies" })
      );
    }
  });

  it("removes the separate Klutch Dec Page entry and normalizes every legacy link to the dedicated page", () => {
    expect(source).not.toContain('{ id: "dec-page-whip", label: "Klutch — Dec Page", icon: FileText }');
    expect(source).toContain('const LEGACY_KLUTCH_TAB_IDS = new Set(["coverage-tnc", "coi-whip", "coi-klutch", "klutch-policy-declarations", "dec-page-whip"]);');
    expect(source).toContain('if (LEGACY_KLUTCH_TAB_IDS.has(tab ?? "")) return "klutch-policy-documents";');
  });
});
