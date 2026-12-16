// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Router, useLocation, useRoute } from "wouter";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isPublicAvowSigningPathname } from "../../../../shared/avowPublicSigningPath";

// Real App/Wouter routing with inert synthetic pages/providers. No backend,
// database, browser automation, external provider or invitation operation.
const m = vi.hoisted(() => ({ path: "/", claims: vi.fn(), impersonation: vi.fn(), softphone: vi.fn(), floating: vi.fn(), policy: vi.fn(), reporter: vi.fn(), preload: vi.fn() }));
vi.mock("@/components/ui/sonner", () => ({ Toaster: () => null }));
vi.mock("@/components/ui/tooltip", () => ({ TooltipProvider: ({ children }: any) => children }));
vi.mock("@/components/ErrorBoundary", () => ({ default: ({ children }: any) => children }));
vi.mock("@/contexts/ThemeContext", () => ({ ThemeProvider: ({ children }: any) => children }));
vi.mock("@/components/avowprint/CompanyApplicationAccess", () => ({ CompanyApplicationAccess: ({ children }: any) => { m.claims(); return children; } }));
vi.mock("@/contexts/ImpersonationContext", () => ({ ImpersonationProvider: ({ children }: any) => { m.impersonation(); return children; } }));
vi.mock("@/contexts/SoftphoneContext", () => ({ SoftphoneProvider: ({ children }: any) => { m.softphone(); return children; } }));
vi.mock("@/components/FloatingSoftphone", () => ({ default: () => { m.floating(); return null; } }));
vi.mock("@/components/PolicyLookupTooltip", () => ({ PolicyLookupTooltip: () => { m.policy(); return null; } }));
vi.mock("@/hooks/useErrorReporter", () => ({ useErrorReporter: () => m.reporter() }));
vi.mock("@/lib/claimsDeskRoutePreload", () => ({ preloadClaimsDeskRoute: m.preload }));
vi.mock("@/lib/trpc", () => ({ trpc: {} }));
vi.mock("@/pages/NotFound", () => ({ default: () => React.createElement("p", { "data-not-found": true }, "Not found") }));
vi.mock("@/pages/AvowSign", () => ({ default: () => React.createElement("p", { "data-public-signer": true }, "Synthetic public signer") }));
vi.mock("@/pages/AvowStandalone", () => ({ default: () => React.createElement("p", { "data-legacy-avow": true }, "Synthetic native editor") }));
vi.mock("@/pages/AvowWorkspace", () => ({
  default: function SyntheticCompanyFile() {
    const [path] = useLocation(); const [, params] = useRoute("/avowprint/workspace/:id");
    return React.createElement("p", { "data-company-file": true, "data-path": path, "data-id": params?.id ?? "" }, "Synthetic company file");
  },
  AvowWorkspaceJoin: () => React.createElement("p", { "data-company-join": true }, "Synthetic company join"),
}));
import App from "../../App";

const workspace = readFileSync(resolve(process.cwd(), "client/src/pages/AvowWorkspace.tsx"), "utf8");
let root: Root, host: HTMLDivElement;
const routeHook = () => [m.path, vi.fn()] as [string, (path: string) => void];
beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Network forbidden in routing tests"); }));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); window.history.replaceState(null, "", "/");
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
});
async function render(hostname: string, path: string) {
  vi.clearAllMocks(); vi.spyOn(window.location, "hostname", "get").mockReturnValue(hostname);
  m.path = path; window.history.replaceState({ synthetic: "kept" }, "", `${path}?utm_source=synthetic#token=synthetic-private-fragment`);
  await act(async () => root.render(React.createElement(Router, { hook: routeHook, children: React.createElement(App) })));
  await vi.waitFor(async () => { await act(async () => {}); expect(host.querySelector('[aria-label="Opening page"]')).toBeNull(); });
}
function noClaimsProviders() {
  for (const spy of [m.claims, m.impersonation, m.softphone, m.floating, m.policy, m.reporter, m.preload]) expect(spy).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled(); expect(host.querySelector("[data-legacy-avow]")).toBeNull();
}

describe("company route and provider isolation", () => {
  it("keeps the canonical public signer and company routes ahead of the legacy dynamic route", async () => {
    const supported = ["/avowprint/sign", "/avowprint/sign/"];
    const rejected = ["/avowprint/sign/child", "/avowprint/sign-extra", "/avowprint/signature", "/avowprint/sign//", "/avowprint//sign", "/Avowprint/sign", "/avowprint/Sign", "/avowprint/%73ign", "/%61vowprint/sign", "/avowprint/sign%2f", "/avowprint%2fsign"];
    for (const hostname of ["avowprint.drivewhip.com", "whipclaimsivr.com"]) {
      for (const path of supported) {
        expect(isPublicAvowSigningPathname(path)).toBe(true); await render(hostname, path);
        expect(host.querySelector("[data-public-signer]")).not.toBeNull();
        expect(host.querySelector("[data-company-file]")).toBeNull(); noClaimsProviders();
        expect(window.location.pathname).toBe(path); expect(window.location.search).toBe("?utm_source=synthetic");
        expect(window.location.hash).toBe("#token=synthetic-private-fragment"); expect(window.history.state).toEqual({ synthetic: "kept" });
      }
      for (const path of rejected) {
        expect(isPublicAvowSigningPathname(path)).toBe(false); await render(hostname, path);
        expect(host.querySelector("[data-public-signer]")).toBeNull();
        expect(window.location.hash).toBe("#token=synthetic-private-fragment"); expect(fetch).not.toHaveBeenCalled();
        if (hostname === "avowprint.drivewhip.com") { expect(host.querySelector("[data-not-found]")).not.toBeNull(); noClaimsProviders(); }
        else expect(m.claims).toHaveBeenCalled();
      }
      for (const path of ["/avowprint/join", "/avowprint/workspace", "/avowprint/workspace/synthetic-file"]) {
        await render(hostname, path); noClaimsProviders(); expect(host.querySelector("[data-public-signer]")).toBeNull();
        if (path === "/avowprint/join") expect(host.querySelector("[data-company-join]")).not.toBeNull();
        else { expect(host.querySelector("[data-company-file]")?.getAttribute("data-path")).toBe(path); expect(host.querySelector("[data-company-file]")?.getAttribute("data-id")).toBe(path.endsWith("synthetic-file") ? "synthetic-file" : ""); }
      }
    }
    for (const path of [...supported.map(path => `${path}?token=synthetic`), ...supported.map(path => `${path}#token=synthetic`), "https://whipclaimsivr.com/avowprint/sign"]) expect(isPublicAvowSigningPathname(path)).toBe(false);
  });
  it("never mounts Claims and softphone providers in the isolated company branch", async () => {
    for (const path of ["/", "/avowprint/workspace", "/avowprint/workspace/synthetic-file", "/avowprint/join", "/avowprint/legacy-file"]) {
      await render("avowprint.drivewhip.com", path); noClaimsProviders();
      if (path === "/avowprint/legacy-file") expect(host.querySelector("[data-not-found]")).not.toBeNull();
      else expect(host.querySelector("[data-company-file], [data-company-join]")).not.toBeNull();
    }
    await render("whipclaimsivr.com", "/avowprint/synthetic-native-file");
    expect(host.querySelector("[data-legacy-avow]")).not.toBeNull(); expect(host.querySelector("[data-company-file]")).toBeNull();
    for (const spy of [m.claims, m.impersonation, m.softphone, m.floating, m.policy, m.reporter]) expect(spy).toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("uses native global role rather than workspace administration for seal controls", () => {
    expect(workspace).toContain('nativeAdmin={access.nativeAdmin}');
    expect(workspace).not.toContain('nativeAdmin={access.role === "admin"}');
    expect(workspace).not.toContain("localStorage"); expect(workspace).not.toContain("console.log");
  });
  it("gates sender readiness to a verified strict administrator members area", () => {
    expect(workspace.replace(/\s+/g, " ")).toContain("enabled: area === \"members\" && me.isFetchedAfterMount && me.data?.authorized === true && (me.data.owner || me.data.role === \"admin\")");
  });
});
