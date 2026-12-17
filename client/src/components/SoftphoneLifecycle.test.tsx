// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SoftphoneProvider, useSoftphone, type SoftphoneContextValue } from "@/contexts/SoftphoneContext";
import FloatingSoftphone from "./FloatingSoftphone";
import App from "../App";

const mocks = vi.hoisted(() => ({ construct: vi.fn(), send: vi.fn(), check: vi.fn(), fail: false,
  login: null as null | (() => void), logout: null as null | (() => void), handlers: {} as Record<string, (value?: any) => void>,
  query: vi.fn(), mutation: vi.fn(), refresh: vi.fn() }));
vi.mock("aircall-everywhere", () => ({ default: class {
  constructor(options: { domToLoadWorkspace: string; onLogin: () => void; onLogout: () => void }) {
    mocks.construct(); if (mocks.fail) throw new Error("Synthetic initialization failure");
    mocks.login = options.onLogin; mocks.logout = options.onLogout;
    // Inert blank iframe only: no URL, real provider, microphone or call.
    document.querySelector(options.domToLoadWorkspace)?.append(document.createElement("iframe"));
  }
  on(name: string, handler: (value?: any) => void) { mocks.handlers[name] = handler; }
  send = mocks.send;
  isLoggedIn = mocks.check;
} }));
vi.mock("@/components/WhipLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => <main className="flex-1">{children}</main> }));
vi.mock("@/contexts/ThemeContext", () => ({ ThemeProvider: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/contexts/ImpersonationContext", () => ({
  ImpersonationProvider: ({ children }: { children: React.ReactNode }) => children,
  useImpersonation: () => ({ impersonating: null, isImpersonating: false }),
}));
vi.mock("@/components/avowprint/CompanyApplicationAccess", () => ({ CompanyApplicationAccess: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/PolicyLookupTooltip", () => ({ PolicyLookupTooltip: () => null }));
vi.mock("@/hooks/useErrorReporter", () => ({ useErrorReporter: () => {}, reportCaughtError: vi.fn() }));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: { name: "Synthetic Handler", role: "handler" } }) }));
vi.mock("@/lib/trpc", () => ({ trpc: new Proxy({}, { get: () => new Proxy({}, { get: () => ({
  useQuery: (...args: unknown[]) => { mocks.query(...args); return { data: undefined }; },
  useMutation: () => ({ mutate: mocks.mutation, isPending: false }),
}) }) }) }));
vi.mock("@/lib/avowCompanyHost", () => ({ isAvowPrintCompanySurface: () => false }));
vi.mock("@/lib/claimsDeskRoutePreload", () => ({ preloadClaimsDeskRoute: () => undefined }));
vi.mock("@/lib/claimsDeskPwa", () => ({ syncClaimsDeskPwaHead: () => {} }));
vi.mock("@/lib/claimsDeskInstall", () => ({ claimsDeskInstallController: { refresh: mocks.refresh } }));
vi.mock("@/pages/Analytics", () => ({ default: () => <main>Inert other Claims route</main> }));
let root: Root; let host: HTMLDivElement; let state: SoftphoneContextValue;
function Probe() { state = useSoftphone(); return null; }
async function renderProvider() { await act(async () => root.render(<SoftphoneProvider><FloatingSoftphone /><Probe /></SoftphoneProvider>)); }
const route = async (path: string) => { await act(async () => { window.history.pushState(null, "", path); window.dispatchEvent(new PopStateEvent("popstate")); }); };
async function settle(check: () => void) {
  let error: unknown;
  for (let i = 0; i < 100; i++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
    try { check(); return; } catch (value) { error = value; }
  }
  throw error;
}
beforeEach(() => {
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "TIDB_DATABASE_URL", "DB_URL"]) expect(process.env[key] ?? "").toBe("");
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("No live service permitted"); }));
  // happy-dom intentionally disables iframe loading. Suppress only its inert
  // about:blank diagnostic, never a real network/provider error.
  const logError = console.error.bind(console);
  vi.spyOn(console, "error").mockImplementation((...args) => {
    if (args[0] instanceof Error && args[0].message.includes('iframe page "about:blank"')) return;
    logError(...args);
  });
  mocks.construct.mockClear(); mocks.send.mockClear(); mocks.check.mockReset(); mocks.query.mockClear(); mocks.mutation.mockClear();
  mocks.fail = false; mocks.handlers = {}; mocks.login = null; mocks.logout = null;
  window.localStorage.clear(); document.getElementById("aircall-global-phone-container")?.remove();
  window.history.replaceState(null, "", "/softphone");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); document.getElementById("aircall-global-phone-container")?.remove();
  expect(mocks.mutation).not.toHaveBeenCalled(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.history.replaceState(null, "", "/");
});
describe("actual App phone route and persistent lifecycle", () => {
  it("opens the real /softphone page including query/trailing slash; Claims navigation preserves the iframe", async () => {
    window.history.replaceState(null, "", "/softphone/?intakeId=12&phone=synthetic");
    await act(async () => root.render(<App />));
    await settle(() => expect(host.querySelector("#aircall-phone-page-slot")).not.toBeNull());
    expect(host.textContent).not.toMatch(/Page Not Found|Page not found|unexpected error/);
    const frame = document.querySelector("#aircall-global-phone-container iframe"); expect(frame).not.toBeNull();
    await route("/analytics"); await settle(() => expect(host.textContent).toContain("Inert other Claims route"));
    expect(document.querySelector("#aircall-global-phone-container iframe")).toBe(frame);
    await route("/softphone?intakeId=13"); await settle(() => expect(host.querySelector("#aircall-phone-page-slot")).not.toBeNull());
    expect(document.querySelector("#aircall-global-phone-container iframe")).toBe(frame);
    expect(mocks.construct).toHaveBeenCalledTimes(1); expect(mocks.send).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Recheck phone connection");
  });
  it("retains the real NotFound result for an unregistered phone-like path", async () => {
    window.history.replaceState(null, "", "/softphone-not-a-route");
    await act(async () => root.render(<App />));
    await settle(() => expect(host.textContent).toMatch(/Page Not Found|Page not found/));
    expect(host.querySelector("#aircall-phone-page-slot")).toBeNull();
    expect(mocks.construct).toHaveBeenCalledTimes(1); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("recovers a constructor failure on online without refresh, preserving disposition input", async () => {
    mocks.fail = true; await renderProvider(); expect(state.sdkError).toContain("Failed to initialize");
    await act(async () => state.setDispositionNote("Synthetic unsaved disposition"));
    mocks.fail = false;
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(mocks.construct).toHaveBeenCalledTimes(2); expect(state.sdkReady).toBe(false);
    await act(async () => mocks.login!()); expect(state.sdkReady).toBe(true);
    expect(state.dispositionNote).toBe("Synthetic unsaved disposition"); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("does not replace a partially-created frame or repeat failed initialization indefinitely", async () => {
    const partial = document.createElement("div"); partial.id = "aircall-global-phone-container";
    partial.append(document.createElement("iframe")); document.body.append(partial);
    await renderProvider(); await act(async () => { state.recheckPhone(); state.recheckPhone(); state.recheckPhone(); });
    expect(mocks.construct).not.toHaveBeenCalled(); expect(partial.querySelectorAll("iframe")).toHaveLength(1);
    expect(state.sdkError).toContain("retry limit"); expect(state.sdkReady).toBe(false);
  });
  it("deduplicates resume checks, clears offline login honestly and never checks during calls", async () => {
    await renderProvider(); await act(async () => mocks.login!());
    await act(async () => { window.dispatchEvent(new Event("focus")); window.dispatchEvent(new Event("online")); window.dispatchEvent(new Event("pageshow")); });
    expect(mocks.check).toHaveBeenCalledTimes(1);
    await act(async () => mocks.check.mock.calls[0][0](true, true));
    await act(async () => mocks.handlers.incoming_call({ from: "synthetic", call_id: 7 }));
    const frame = document.querySelector("#aircall-global-phone-container iframe");
    await act(async () => state.recheckPhone()); expect(mocks.check).toHaveBeenCalledTimes(1);
    await act(async () => window.dispatchEvent(new Event("offline")));
    expect(state.sdkReady).toBe(false); expect(state.callState).toBe("incoming"); expect(state.activeCallInfo?.aircallCallId).toBe(7);
    expect(document.querySelector("#aircall-global-phone-container iframe")).toBe(frame);
    expect(mocks.construct).toHaveBeenCalledTimes(1); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("connection recheck never replays a queued dial", async () => {
    await renderProvider(); await act(async () => state.setAutoDialPending("synthetic-never-dial"));
    await act(async () => state.recheckPhone()); await act(async () => mocks.check.mock.calls[0][0](true, true));
    expect(state.sdkReady).toBe(true); expect(state.autoDialPending).toBe("synthetic-never-dial"); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("preserves a new explicit auto-call request after a check and direct click-to-call", async () => {
    await renderProvider(); await act(async () => state.recheckPhone());
    await act(async () => mocks.check.mock.calls[0][0](true, true));
    await act(async () => state.setAutoDialPending("+15550100001"));
    expect(mocks.send).toHaveBeenCalledWith("dial_number", { phone_number: "15550100001" }, expect.any(Function));
    await act(async () => state.handleClickToCall("+15550100002"));
    expect(mocks.send).toHaveBeenLastCalledWith("dial_number", { phone_number: "15550100002" }, expect.any(Function));
    expect(mocks.send).toHaveBeenCalledTimes(2);
  });
  it("waits for a delayed page slot and keeps live iframe visible with a closed dock on another route", async () => {
    await renderProvider(); const container = document.getElementById("aircall-global-phone-container")!;
    const slot = document.createElement("div"); slot.id = "aircall-phone-page-slot";
    vi.spyOn(slot, "getBoundingClientRect").mockReturnValue({ top: 120, left: 40, width: 376, height: 666 } as DOMRect);
    await act(async () => { host.append(slot); await Promise.resolve(); });
    expect(container.style.top).toBe("120px"); expect(container.style.width).toBe("376px");
    await act(async () => mocks.handlers.incoming_call({ from: "synthetic", call_id: 7 }));
    await act(async () => state.setWidgetOpen(false)); await route("/analytics");
    expect(container.style.opacity).toBe("1"); expect(container.parentElement).toBe(document.body);
    expect(mocks.construct).toHaveBeenCalledTimes(1); expect(mocks.send).not.toHaveBeenCalled();
  });
});
