// @vitest-environment happy-dom
import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Router, useLocation, useRoute, useSearch } from "wouter";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isAvowPrintCompanyHost, isAvowPrintCompanySurface } from "./avowCompanyHost";
import { companyGoogleError, getCompanyGoogleLoginUrl } from "./avowGoogle";
import { CompanyAvowIntro } from "@/components/avowprint/CompanyAvowIntro";
import App from "@/App";
import { AVOW_COMPANY_FAVICON } from "@shared/avowCompanyBrand";
import { CLAIMS_DESK_HEAD_ATTRIBUTE, CLAIMS_DESK_ICON, CLAIMS_DESK_INSTALL_META, CLAIMS_DESK_MANIFEST, CLAIMS_DESK_TOUCH_ICON } from "@shared/claimsDeskPwa";

// Synthetic routing only: no backend, database, browser automation or network.
const m = vi.hoisted(() => ({
  path: "/",
  search: "",
  workspaceMounts: vi.fn(),
  claimsAccess: vi.fn(),
  impersonation: vi.fn(),
  softphone: vi.fn(),
  floating: vi.fn(),
  policy: vi.fn(),
  reporter: vi.fn(),
}));

vi.mock("@/components/ui/sonner", () => ({ Toaster: () => null }));
vi.mock("@/components/ui/tooltip", () => ({ TooltipProvider: ({ children }: any) => children }));
vi.mock("@/components/ErrorBoundary", () => ({ default: ({ children }: any) => children }));
vi.mock("@/contexts/ThemeContext", () => ({ ThemeProvider: ({ children }: any) => children, useOptionalTheme: () => undefined }));
vi.mock("@/components/avowprint/CompanyApplicationAccess", () => ({
  CompanyApplicationAccess: ({ children }: any) => { m.claimsAccess(); return children; },
}));
vi.mock("@/contexts/ImpersonationContext", () => ({
  ImpersonationProvider: ({ children }: any) => { m.impersonation(); return children; },
}));
vi.mock("@/contexts/SoftphoneContext", () => ({
  SoftphoneProvider: ({ children }: any) => { m.softphone(); return children; },
}));
vi.mock("@/components/FloatingSoftphone", () => ({ default: () => { m.floating(); return null; } }));
vi.mock("@/components/PolicyLookupTooltip", () => ({ PolicyLookupTooltip: () => { m.policy(); return null; } }));
vi.mock("@/hooks/useErrorReporter", () => ({ useErrorReporter: () => m.reporter() }));
vi.mock("@/components/MailFeaturePaused", () => ({ default: () => null }));
vi.mock("@/components/RentalHandoffPwa", () => ({ default: ({ children }: any) => children }));
vi.mock("@/lib/trpc", () => ({ trpc: {} }));
vi.mock("@/pages/NotFound", () => ({ default: () => <div data-not-found /> }));
vi.mock("@/pages/ClaimsDeskHome", () => ({ default: () => <div data-claims-home /> }));
vi.mock("@/pages/AvowSign", () => ({ default: () => <div data-signer /> }));
vi.mock("@/pages/AvowWorkspace", () => ({
  default: function SyntheticWorkspace() {
    const [path] = useLocation();
    const [, params] = useRoute("/avowprint/workspace/:id");
    const search = useSearch();
    useEffect(() => { m.workspaceMounts(); }, []);
    return <section data-workspace data-path={path} data-file-id={params?.id ?? ""} data-search={search}>
      <CompanyAvowIntro loginUrl={getCompanyGoogleLoginUrl()} error={companyGoogleError(search)} />
    </section>;
  },
  AvowWorkspaceJoin: () => <div data-workspace-join />,
}));

let root: Root;
let host: HTMLDivElement;
const routeHook = () => [m.path, vi.fn()] as [string, (path: string) => void];
const searchHook = () => m.search;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Network forbidden in hostname tests"); }));
  m.path = "/";
  m.search = "";
  document.title = "Claims Desk synthetic title";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function render(hostname: string, path = "/", search = "") {
  vi.spyOn(window.location, "hostname", "get").mockReturnValue(hostname);
  m.path = path;
  m.search = search;
  window.history.replaceState(null, "", `${path}${search ? `?${search}` : ""}`);
  await act(async () => root.render(<Router hook={routeHook} searchHook={searchHook}><App /></Router>));
}

function expectNoClaimsProviders() {
  for (const spy of [m.claimsAccess, m.impersonation, m.softphone, m.floating, m.policy, m.reporter]) {
    expect(spy).not.toHaveBeenCalled();
  }
  expect(host.querySelector("[data-claims-home]")).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
}

function expectClaimsIdentity() {
  expect(document.title).toBe("Claims Desk");
  for (const [rel, href] of [["icon", CLAIMS_DESK_ICON], ["apple-touch-icon", CLAIMS_DESK_TOUCH_ICON], ["manifest", CLAIMS_DESK_MANIFEST]]) {
    const links = document.head.querySelectorAll(`link[rel~="${rel}"]`);
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe(href);
    expect(links[0].hasAttribute(CLAIMS_DESK_HEAD_ATTRIBUTE)).toBe(true);
  }
  for (const [name, content] of CLAIMS_DESK_INSTALL_META) {
    const metas = document.head.querySelectorAll(`meta[name="${name}"]`);
    expect(metas).toHaveLength(1); expect(metas[0].getAttribute("content")).toBe(content);
  }
  expect(document.head.querySelector(`link[href="${AVOW_COMPANY_FAVICON}"]`)).toBeNull();
}

describe("exact AvowPrint company hostname", () => {
  it("matches only the literal approved browser hostname", () => {
    expect(isAvowPrintCompanyHost("avowprint.drivewhip.com")).toBe(true);
  });

  it.each([
    "", "whipclaimsivr.com", "drivewhip.com", "localhost", "unknown.example.test",
    "avowprint.drivewhip.com.", "avowprint.drivewhip.com.evil.test",
    "notavowprint.drivewhip.com", "avowprint-drivewhip.com", "avowprint.drivewhip.page",
    "AVOWPRINT.DRIVEWHIP.COM", " avowprint.drivewhip.com", "avowprint.drivewhip.com ",
    "https://avowprint.drivewhip.com", "avowprint.drivewhip.com:443",
  ])("does not normalize or opt in %j", hostname => {
    expect(isAvowPrintCompanyHost(hostname)).toBe(false);
  });

  it("reads the browser hostname and safely defaults off without a browser", () => {
    vi.spyOn(window.location, "hostname", "get").mockReturnValue("avowprint.drivewhip.com");
    expect(isAvowPrintCompanyHost()).toBe(true);
    const browserWindow = window;
    vi.stubGlobal("window", undefined);
    try {
      expect(isAvowPrintCompanyHost()).toBe(false);
    } finally {
      vi.stubGlobal("window", browserWindow);
    }
  });
});

describe("hostname-aware company entry provider isolation", () => {
  it("opens the existing workspace at branded / without Claims providers or a redirect", async () => {
    await render("avowprint.drivewhip.com");
    expect(host.querySelector("[data-workspace]")?.getAttribute("data-path")).toBe("/");
    expect(host.querySelector("[data-workspace]")?.getAttribute("data-file-id")).toBe("");
    expect(host.querySelector("a")?.getAttribute("href")).toBe("/api/avowprint/google/company-start");
    expect(document.title).toBe("AvowPrint by Whip");
    expectNoClaimsProviders();
  });

  it("sets only the A favicon on the company surface and replaces legacy metadata with the Claims PWA identity on exit", async () => {
    const legacy = document.createElement("link");
    legacy.rel = "icon";
    legacy.href = "/synthetic-claims-icon.png";
    document.head.append(legacy);
    try {
      await render("avowprint.drivewhip.com");
      const icons = document.head.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]');
      expect(icons).toHaveLength(1);
      expect(icons[0].getAttribute("href")).toBe(AVOW_COMPANY_FAVICON);
      expect(icons[0].type).toBe("image/png");
      expect(document.head.querySelector(`[${CLAIMS_DESK_HEAD_ATTRIBUTE}]`)).toBeNull();
      expectNoClaimsProviders();
      await render("whipclaimsivr.com");
      expectClaimsIdentity();
      expect(legacy.isConnected).toBe(false);
      expect(host.querySelector("[data-claims-home]")).not.toBeNull();
      expect(host.querySelector("[data-workspace]")).toBeNull();
      expect(m.claimsAccess).toHaveBeenCalled(); expect(m.impersonation).toHaveBeenCalled(); expect(m.softphone).toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
      vi.clearAllMocks();
      await render("avowprint.drivewhip.com");
      expect(document.title).toBe("AvowPrint by Whip");
      expect(document.head.querySelectorAll('link[rel~="icon"]')).toHaveLength(1);
      expect(document.head.querySelector('link[rel~="icon"]')?.getAttribute("href")).toBe(AVOW_COMPANY_FAVICON);
      expect(document.head.querySelector(`[${CLAIMS_DESK_HEAD_ATTRIBUTE}]`)).toBeNull();
      expectNoClaimsProviders();
    } finally {
      legacy.remove();
    }
  });

  it.each([
    "whipclaimsivr.com", "unknown.example.test", "avowprint.drivewhip.com.",
    "avowprint.drivewhip.com.evil.test", "notavowprint.drivewhip.com",
  ])("keeps ClaimsDeskHome and its metadata at / on %s", async hostname => {
    await render(hostname);
    expect(host.querySelector("[data-claims-home]")).not.toBeNull();
    expect(host.querySelector("[data-workspace]")).toBeNull();
    expect(m.claimsAccess).toHaveBeenCalled();
    expect(m.impersonation).toHaveBeenCalled();
    expect(m.softphone).toHaveBeenCalled();
    expectClaimsIdentity();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["avowprint.drivewhip.com", "/avowprint/workspace"],
    ["avowprint.drivewhip.com", "/avowprint/workspace/synthetic-file"],
    ["whipclaimsivr.com", "/avowprint/workspace"],
    ["whipclaimsivr.com", "/avowprint/workspace/synthetic-file"],
    ["unknown.example.test", "/avowprint/workspace"],
    ["unknown.example.test", "/avowprint/workspace/synthetic-file"],
  ])("retains the isolated library/file route on %s at %s", async (hostname, path) => {
    await render(hostname, path);
    const workspace = host.querySelector("[data-workspace]");
    expect(workspace).not.toBeNull();
    expect(workspace?.getAttribute("data-path")).toBe(path);
    expect(workspace?.getAttribute("data-file-id")).toBe(path.endsWith("synthetic-file") ? "synthetic-file" : "");
    expect(host.querySelector("a")?.getAttribute("href")).toBe(hostname === "avowprint.drivewhip.com"
      ? "/api/avowprint/google/company-start"
      : "https://whipclaimsivr.com/api/avowprint/google/start");
    expectNoClaimsProviders();
  });

  it.each(["avowprint.drivewhip.com", "whipclaimsivr.com"])("retains public signing and join isolation on %s", async hostname => {
    await render(hostname, "/avowprint/sign");
    expect(host.querySelector("[data-signer]")).not.toBeNull();
    expectNoClaimsProviders();
    await render(hostname, "/avowprint/join");
    expect(host.querySelector("[data-workspace-join]")).not.toBeNull();
    expectNoClaimsProviders();
  });

  it.each(["denied", "invalid", "link_required"])("retains %s Google query errors at branded root", async code => {
    const search = `googleError=${code}&other=synthetic`;
    await render("avowprint.drivewhip.com", "/", search);
    expect(host.querySelector("[data-workspace]")?.getAttribute("data-search")).toBe(search);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(companyGoogleError(search));
    expect(host.querySelector("a")?.getAttribute("href")).toBe("/api/avowprint/google/company-start");
    expectNoClaimsProviders();
  });

  it("keeps the workspace mounted through root rerenders and company route navigation", async () => {
    await render("avowprint.drivewhip.com");
    await render("avowprint.drivewhip.com", "/", "googleError=denied");
    expect(m.workspaceMounts).toHaveBeenCalledTimes(1);
    await render("avowprint.drivewhip.com", "/avowprint/workspace");
    expect(m.workspaceMounts).toHaveBeenCalledTimes(1);
    await render("avowprint.drivewhip.com", "/avowprint/workspace/synthetic-file");
    expect(m.workspaceMounts).toHaveBeenCalledTimes(1);
    expectNoClaimsProviders();
  });

  it.each(["/not-a-workspace", "/claims-workspace", "/intake", "/ivr-setup", "/doc-generator", "/training", "/settings", "/avowprint", "/avowprint/legacy-file"])("does not mount Claims routes on the company hostname at %s", async path => {
    await render("avowprint.drivewhip.com", path);
    expect(host.querySelector("[data-not-found]")).not.toBeNull();
    expect(host.querySelector("[data-workspace]")).toBeNull();
    expect(document.title).toBe("AvowPrint by Whip");
    expectNoClaimsProviders();
  });
});

describe("explicit task-only company Preview", () => {
  it("uses company root, metadata, fixed live Google entry and no Claims providers", async () => {
    vi.stubEnv("DEV", true);
    vi.stubEnv("VITE_AVOWPRINT_COMPANY_PREVIEW", "true");
    await render("preview.manus.computer");
    expect(isAvowPrintCompanyHost()).toBe(false);
    expect(isAvowPrintCompanySurface()).toBe(true);
    expect(host.querySelector("[data-workspace]")).not.toBeNull();
    expect(document.title).toBe("AvowPrint by Whip");
    expect(host.querySelector("a")?.getAttribute("href")).toBe("https://avowprint.drivewhip.com/api/avowprint/google/company-start");
    expectNoClaimsProviders();
    await render("preview.manus.computer", "/claims-workspace");
    expect(host.querySelector("[data-not-found]")).not.toBeNull();
    expectNoClaimsProviders();
  });
  it.each([undefined, "false", "TRUE", "1"])("does not opt in with marker flag %s", async flag => {
    vi.stubEnv("DEV", true);
    vi.stubEnv("VITE_AVOWPRINT_COMPANY_PREVIEW", flag);
    await render("preview.manus.computer");
    expect(host.querySelector("[data-claims-home]")).not.toBeNull();
    expect(isAvowPrintCompanySurface()).toBe(false);
  });
  it("ignores a stray Preview flag in production", async () => {
    vi.stubEnv("DEV", false);
    vi.stubEnv("VITE_AVOWPRINT_COMPANY_PREVIEW", "true");
    await render("whipclaimsivr.com");
    expect(host.querySelector("[data-claims-home]")).not.toBeNull();
    expect(isAvowPrintCompanySurface()).toBe(false);
    expect(getCompanyGoogleLoginUrl()).toBe("https://whipclaimsivr.com/api/avowprint/google/start");
    vi.clearAllMocks();
    await render("avowprint.drivewhip.com");
    expect(host.querySelector("[data-workspace]")).not.toBeNull();
    expectNoClaimsProviders();
  });
});
