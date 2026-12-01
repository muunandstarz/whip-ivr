import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
const read = (file: string) => readFileSync(file, "utf8");
const page = read("client/src/pages/kb/MetroCarsCOI.tsx");
const original = read("client/src/pages/kb/LegacyMetroCarsCOI.tsx");
const general = read("client/src/pages/kb/AcordCOI.tsx");
const navigation = read("client/src/components/CertificateNavigation.tsx");
const layout = read("client/src/components/WhipLayout.tsx");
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
  it("places the same three correctly highlighted destinations together in the sidebar and each workspace", () => {
    expect(layout).toContain('href === "/doc-generator" && <CertificateNavigation sidebar />');
    for (const source of [page, original, general]) expect(source).toContain("<CertificateNavigation />");
    expect(navigation).toContain('const active = location === item.href');
    expect(navigation).toContain('disabled aria-disabled="true"');
    expect(navigation).toContain("certificateAccess?.viewerId === user?.id");
  });
  it("applies incoming Document Generator query destinations without resetting on background provider updates", () => {
    expect(docgen).toContain('setActiveTab(normalizeDocGeneratorTab(directInitialTab || new URLSearchParams(search).get("tab")))');
    expect(docgen).toContain('}, [search, directInitialTab]);');
  });
});
