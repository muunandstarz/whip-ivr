// @vitest-environment happy-dom
import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ admitted: false, company: false, imported: [] as string[], mounted: [] as string[], editorImported: vi.fn() }));
// These factories execute only when the corresponding actual dynamic import is
// requested. Mounted pages/providers are recorded separately from code downloads.
vi.mock("@/pages/AvowStandalone", () => {
  state.imported.push("AvowPrint");
  return { default: () => { useEffect(() => { state.mounted.push("AvowPrint"); }, []); return <div>Real route fixture: AvowPrint</div>; } };
});
vi.mock("@/pages/AvowPrint", () => {
  state.editorImported();
  return { AvowEditor: () => <div>Native editor fixture</div> };
});
vi.mock("@/pages/ClaimsDeskHome", () => {
  state.imported.push("ClaimsDeskHome");
  return { default: () => <div>Claims home fixture</div> };
});
vi.mock("@/pages/DocGenerator", () => {
  state.imported.push("DocGenerator");
  return { default: () => <div>Document generator fixture</div> };
});
vi.mock("@/pages/IntakeWorkspace", () => {
  state.imported.push("IntakeWorkspace");
  const Page = () => <div>Intake fixture</div>;
  return { default: Page, HandlerQueueWorkspaceRoute: Page, CallbackHistoryWorkspaceRoute: Page };
});
vi.mock("@/pages/ClaimsWorkspace", () => {
  state.imported.push("ClaimsWorkspace");
  return { default: () => <div>Claims workspace fixture</div> };
});
vi.mock("@/pages/ReferenceHub", () => {
  state.imported.push("ReferenceHub");
  return { default: () => <div>Reference Hub fixture</div> };
});
vi.mock("@/pages/AvowSign", () => ({ default: () => <div>Public signer fixture</div> }));
vi.mock("@/pages/AvowWorkspace", () => ({ default: () => <div>Company workspace fixture</div>, AvowWorkspaceJoin: () => <div>Company join fixture</div> }));
vi.mock("@/pages/RentalHandoff", () => ({ default: () => <div>Rental workspace fixture</div> }));
vi.mock("@/lib/avowCompanyHost", () => ({ isAvowPrintCompanyHost: () => state.company, isAvowPrintCompanySurface: () => state.company }));
vi.mock("@/pages/NotFound", () => ({ default: () => <div>Not found fixture</div> }));
vi.mock("@/components/ui/sonner", () => ({ Toaster: () => null }));
vi.mock("@/components/ui/tooltip", () => ({ TooltipProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/ErrorBoundary", () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/contexts/ThemeContext", () => ({ ThemeProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/avowprint/CompanyApplicationAccess", () => ({
  CompanyApplicationAccess: ({ children }: { children: React.ReactNode }) => state.admitted ? children : <p role="status">Checking application access…</p>,
}));
vi.mock("@/contexts/ImpersonationContext", () => ({ ImpersonationProvider: ({ children }: { children: React.ReactNode }) => {
  useEffect(() => { state.mounted.push("ImpersonationProvider"); }, []); return children;
} }));
vi.mock("@/contexts/SoftphoneContext", () => ({ SoftphoneProvider: ({ children }: { children: React.ReactNode }) => {
  useEffect(() => { state.mounted.push("SoftphoneProvider"); }, []); return children;
} }));
vi.mock("@/components/FloatingSoftphone", () => ({ default: () => null }));
vi.mock("@/components/PolicyLookupTooltip", () => ({ PolicyLookupTooltip: () => null }));
vi.mock("@/hooks/useErrorReporter", () => ({ useErrorReporter: () => {} }));
vi.mock("@/components/MailFeaturePaused", () => ({ default: () => <div>Mail paused fixture</div> }));
vi.mock("@/lib/trpc", () => ({ trpc: { settings: { getMailFeatureControls: { useQuery: () => ({ data: null }) } } } }));

let root: Root; let host: HTMLDivElement;
beforeEach(() => {
  vi.resetModules(); state.admitted = false; state.company = false; state.imported = []; state.mounted = [];
  state.editorImported.mockClear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("React", React);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function render(path: string) {
  window.history.replaceState(null, "", path);
  const routeModule = await import("@/lib/claimsDeskRoutePreload");
  const preload = vi.spyOn(routeModule, "preloadClaimsDeskRoute");
  const { default: App } = await import("./App");
  await act(async () => { root.render(<App />); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  return { App, preload };
}

describe("code-only Claims route preload", () => {
  it("downloads the actual AvowPrint route during admission without mounting Claims providers or the page", async () => {
    const { App, preload } = await render("/avowprint");
    expect(preload).toHaveBeenCalledOnce();
    expect(state.imported).toEqual(["AvowPrint"]);
    expect(state.mounted).toEqual([]);
    expect(state.editorImported).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Checking application access");
    state.admitted = true;
    await act(async () => root.render(<App />));
    expect(host.textContent).toContain("Real route fixture: AvowPrint");
    expect(host.textContent).not.toContain("Opening page");
    expect(state.imported).toEqual(["AvowPrint"]);
    expect(state.mounted).toEqual(expect.arrayContaining(["AvowPrint", "ImpersonationProvider", "SoftphoneProvider"]));
  });
  it("overlaps only an exact native saved-file editor import with fresh admission without mounting it", async () => {
    const { preload } = await render("/avowprint/11111111-1111-4111-8111-111111111111");
    const code = await preload.mock.results[0].value;
    const expected = await import("@/pages/AvowStandalone");
    expect(state.editorImported).toHaveBeenCalledOnce();
    expect(code.default).toBe(expected.default);
    expect(state.mounted).toEqual([]);
    expect(host.textContent).toContain("Checking application access");
  });
  it.each([
    ["/", "ClaimsDeskHome"], ["/my-dashboard", "ClaimsDeskHome"],
    ["/doc-generator?tab=tl-settlement", "DocGenerator"], ["/medical-bill-review", "DocGenerator"], ["/pip-bill-review", "DocGenerator"],
    ["/intake", "IntakeWorkspace"], ["/handler-queue", "IntakeWorkspace"], ["/callback-log", "IntakeWorkspace"],
    ["/claims-workspace", "ClaimsWorkspace"], ["/avowprint/11111111-1111-4111-8111-111111111111", "AvowPrint"],
    ["/reference-hub", "ReferenceHub"], ["/reference-hub/?category=Liability%20%26%20recovery", "ReferenceHub"],
  ])("preloads only the existing matching chunk for %s", async (path, chunk) => {
    const { preload } = await render(path);
    expect(preload).toHaveBeenCalledOnce();
    const code = await preload.mock.results[0].value as { default: unknown };
    const chunks: Record<string, () => Promise<{ default: unknown }>> = {
      ClaimsDeskHome: () => import("@/pages/ClaimsDeskHome"),
      DocGenerator: () => import("@/pages/DocGenerator"),
      IntakeWorkspace: () => import("@/pages/IntakeWorkspace"),
      ClaimsWorkspace: () => import("@/pages/ClaimsWorkspace"),
      AvowPrint: () => import("@/pages/AvowStandalone"),
      ReferenceHub: () => import("@/pages/ReferenceHub"),
    };
    const expected = await chunks[chunk]();
    expect(code.default).toBe(expected.default);
    expect(state.mounted).toEqual([]);
  });
  it.each(["/avowprint/sign", "/avowprint/sign/", "/avowprint/join", "/avowprint/workspace", "/avowprint/workspace/11111111-1111-4111-8111-111111111111"])("does not preload Claims or mount internal providers on %s", async path => {
    const { preload } = await render(path); expect(preload).not.toHaveBeenCalled(); expect(state.imported).toEqual([]); expect(state.mounted).toEqual([]);
  });
  it("does not preload Claims home on a company hostname root", async () => {
    state.company = true; const { preload } = await render("/"); expect(preload).not.toHaveBeenCalled(); expect(state.imported).toEqual([]); expect(state.mounted).toEqual([]);
    expect(host.textContent).toContain("Company workspace fixture");
  });
  it("switches from AvowPrint to Claims and Rental install metadata without leaking AvowPrint identity", async () => {
    document.title = "Claims Desk";
    const claimsManifest = document.createElement("link"); claimsManifest.rel = "manifest"; claimsManifest.href = "/__manus/pwa/manifest.webmanifest";
    document.head.append(claimsManifest);
    try {
      const { App } = await render("/avowprint/workspace");
      expect(document.title).toBe("AvowPrint by Whip");
      expect(document.head.querySelectorAll('link[rel="manifest"]')).toHaveLength(1);
      expect(document.head.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe("/avowprint-workspace.webmanifest");
      await act(async () => { window.history.pushState(null, "", "/"); root.render(<App />); });
      expect(document.title).toBe("Claims Desk");
      expect(document.head.querySelectorAll('link[rel="manifest"]')).toHaveLength(1);
      expect(document.head.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe("/claims-desk.webmanifest");
      expect(document.head.querySelectorAll('link[href^="/avowprint"]')).toHaveLength(0);
      await act(async () => { window.history.pushState(null, "", "/avowprint/join"); root.render(<App />); });
      expect(document.title).toBe("AvowPrint by Whip");
      state.admitted = true;
      await act(async () => { window.history.pushState(null, "", "/rental-handoff"); root.render(<App />); });
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
      expect(host.textContent).toContain("Rental workspace fixture");
      expect(document.title).toBe("MetroCars Rental Handoff");
      expect(document.head.querySelector('link[href="/rental-handoff.webmanifest"]')).not.toBeNull();
      expect(document.head.querySelectorAll('link[rel="manifest"]')).toHaveLength(1);
      expect(document.head.querySelectorAll('link[rel="apple-touch-icon"]')).toHaveLength(1);
      expect(document.head.querySelector('[data-claims-pwa]')).toBeNull();
      expect(document.head.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href")).toBe("/manus-storage/metrocars-actual-icon-192_59bbbf43.png");
      expect(document.head.querySelectorAll('link[href^="/avowprint"]')).toHaveLength(0);
      await act(async () => { window.history.pushState(null, "", "/"); root.render(<App />); });
      expect(document.title).toBe("Claims Desk");
      expect(document.head.querySelectorAll('link[rel="manifest"]')).toHaveLength(1);
      expect(document.head.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe("/claims-desk.webmanifest");
      expect(document.head.querySelectorAll('link[rel="apple-touch-icon"]')).toHaveLength(1);
      expect(document.head.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href")).toBe("/claims-desk/icon-180.png");
    } finally { claimsManifest.remove(); }
  });
  it.each(["/avowprint/workspace/extra/nested", "/intake/new", "/mailroom", "/training/presenter"])("does not guess a chunk or eagerly load unrelated pages for %s", async path => {
    const { preload } = await render(path); expect(preload.mock.results.every(result => result.value === undefined)).toBe(true); expect(state.imported).toEqual([]); expect(state.mounted).toEqual([]);
  });
  it("handles a speculative code-download failure without mounting a page or bypassing admission", async () => {
    const { preloadClaimsDeskRoute } = await import("@/lib/claimsDeskRoutePreload");
    const routeModule = await import("@/lib/claimsDeskRoutePreload");
    vi.spyOn(routeModule, "preloadClaimsDeskRoute").mockImplementation(() => Promise.reject(new Error("Synthetic chunk download failure")));
    window.history.replaceState(null, "", "/avowprint");
    const { default: App } = await import("./App");
    await act(async () => root.render(<App />));
    expect(host.textContent).toContain("Checking application access");
    expect(state.mounted).toEqual([]);
    expect(state.imported).toEqual([]);
    expect(preloadClaimsDeskRoute).toBeTypeOf("function");
  });
});
