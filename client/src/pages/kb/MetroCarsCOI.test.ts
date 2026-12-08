import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { claimsDeskGroups, referenceResources } from "@shared/claimsDeskNavigation";
const read = (file: string) => readFileSync(file, "utf8");
const page = read("client/src/pages/kb/MetroCarsCOI.tsx");
const original = read("client/src/pages/kb/LegacyMetroCarsCOI.tsx");
const general = read("client/src/pages/kb/AcordCOI.tsx");
const navigation = read("client/src/components/CertificateNavigation.tsx");
const layout = read("client/src/components/WhipLayout.tsx");
const sidebar = read("client/src/components/ClaimsDeskSidebar.tsx");
const documentNavigation = read("client/src/components/DocumentWorkspaceNavigation.tsx");
const hub = read("client/src/pages/ReferenceHub.tsx");
const routes = read("client/src/App.tsx");
const docgen = read("client/src/pages/DocGenerator.tsx");

describe("distinct grouped Klutch, MetroCars ACORD and Native certificates", () => {
  it("keeps the staff URL locked to MetroCars without PIP and exposes a separate Klutch-only ACORD route", () => {
    expect(routes).toContain('path="/kb/metrocars-coi" component={MetroCarsCOI}');
    expect(routes).toContain('path="/kb/acord-coi" component={AcordCOI}');
    expect(page).toContain('<AcordCertificateBuilder initialPreset="metrocars-minimum" lockedPreset="metrocars-minimum" initialState="MD" />');
    expect(general).toContain("<AcordCertificateBuilder allowedPresets={KLUTCH_COI_PRESETS} />");
    expect(general).toContain('KLUTCH_COI_PRESETS = ["klutch-fl-uber-black", "klutch-minimum"]');
    expect(general).not.toContain("lockedPreset=");
    expect(page).not.toContain("UnifiedCOITab");
    expect(page).toContain("PIP is not included in this liability certificate.");
  });
  it("preserves Liability scope and does not turn owner oversight into handler-preview privileges", () => {
    expect(page).toContain('(user?.role === "admin" && !isImpersonating) ||');
    expect(page).toContain("LIABILITY_COI_HANDLER_IDS");
    expect(navigation).toContain("viewer.admin && !viewer.isImpersonating");
    expect(navigation).toContain("impersonating?.id");
  });
  it("preserves the custom renderer at a distinct server-checked Liability/native-admin route", () => {
    expect(routes).toContain('path="/kb/metrocars-coi-original" component={LegacyMetroCarsCOI}');
    expect(original).toContain('carrierMode="metrocars"');
    expect(original).toContain("trpc.kb.originalMetroCarsCoiAccess.useQuery");
    expect(original).toContain("canUseLiabilityCoi");
    expect(original).toContain("matchesCertificateViewer");
    expect(original).toContain("!isError && access?.allowed === true");
    expect(original).toContain("access.viewerId === user?.id");
    expect(original).toContain("if (!hasNativeAccess)");
  });
  it("keeps the same three correctly highlighted destinations grouped under Document Generator and in each workspace, not Reference Hub or top-level sidebar entries", () => {
    expect(routes).toContain('path="/reference-hub" component={ResourceIndex}');
    for (const source of [page, original, general]) expect(source).toContain("<CertificateNavigation />");
    expect(hub).not.toContain("<CertificateNavigation");
    expect(hub).not.toContain('id="reference-hub-certificates"');
    expect(hub).toContain('aria-label="Document workspace location"');
    expect(hub).toContain('href="/doc-generator"');
    expect(docgen.match(/<DocumentWorkspaceNavigation \/>/g)).toHaveLength(2);
    expect(documentNavigation).toContain('<CertificateNavigation sidebar={sidebar} stacked onNavigate={onNavigate} />');
    expect(sidebar).toContain('const documents = item.href === "/doc-generator";');
    expect(sidebar).toContain('{documents &&');
    expect(sidebar).toMatch(/<DocumentWorkspaceNavigation\s+sidebar\s+onNavigate=\{onNavigate\}\s*\/>/);
    for (const source of [layout, sidebar]) expect(source).not.toContain("<CertificateNavigation");
    for (const [admin, isImpersonating] of [[true, false], [true, true], [false, false]]) {
      const paths = claimsDeskGroups(admin, isImpersonating).flatMap(group => group.items).map(item => item.href);
      expect(paths).toContain("/reference-hub");
      expect(paths).toContain("/doc-generator");
      const resources = referenceResources({ authenticated: true, admin, isImpersonating }).map(item => item.href);
      for (const path of ["/kb/acord-coi", "/kb/metrocars-coi", "/kb/metrocars-coi-original"]) {
        expect(paths).not.toContain(path);
        expect(resources).not.toContain(path);
        expect(navigation).toContain(`href: "${path}"`);
      }
    }
    expect(navigation).toContain('{ href: "/kb/acord-coi", label: "Klutch COIs", audience: "Management/Admin Only", access: "claims", note: null }');
    expect(navigation).toContain('{ href: "/kb/metrocars-coi", label: "MetroCars ACORD", audience: "Liability Team + Admin", access: "liability", note: null }');
    expect(navigation).toContain('{ href: "/kb/metrocars-coi-original", label: "Native MetroCars COI", audience: "Liability Only", access: "native", note: "Use only as permitted." }');
    expect(navigation).toContain("claims: viewer.authenticated");
    expect(navigation).toContain("native: liability && viewer.nativeAllowed");
    expect(navigation).toContain("matchesCertificateViewer(certificateAccess, { viewerId: user?.id, effectiveHandlerId, isImpersonating })");
    expect(navigation).toContain('const active = location === item.href');
    expect(navigation).toContain('disabled aria-disabled="true"');
    expect(navigation).toContain("certificateAccess?.viewerId === user?.id");
  });
  it("applies incoming Document Generator query destinations without resetting on background provider updates", () => {
    expect(docgen).toContain('setActiveTab(normalizeDocGeneratorTab(directInitialTab || new URLSearchParams(search).get("tab")))');
    expect(docgen).toContain('}, [search, directInitialTab]);');
  });
});
