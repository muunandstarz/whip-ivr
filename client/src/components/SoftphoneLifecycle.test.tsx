// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SoftphoneProvider, useSoftphone, type SoftphoneContextValue } from "@/contexts/SoftphoneContext";
import FloatingSoftphone from "./FloatingSoftphone";
import App from "../App";

const mocks = vi.hoisted(() => ({ construct: vi.fn(), send: vi.fn(), check: vi.fn(), fail: false,
  login: null as null | (() => void), logout: null as null | (() => void), handlers: {} as Record<string, (value?: any) => void>,
  instances: [] as any[],
  query: vi.fn(), mutation: vi.fn(), refresh: vi.fn() }));
vi.mock("aircall-everywhere", async (importOriginal) => {
  const module: any = await importOriginal();
  const SDK = typeof module.default === "function" ? module.default : module.default.default;
  return { default: class extends SDK {
  constructor(options: any) {
    mocks.construct(); if (mocks.fail) throw new Error("Synthetic initialization failure");
    super(options);
    mocks.instances.push(this);
    mocks.login = this.onLogin;
    mocks.logout = () => { this._resetData(); this.onLogout(); };
  }
  _createWorkspaceIframe() {
    // Inert blank iframe only: no URL, real provider, microphone or call.
    const frame = document.createElement("iframe");
    Object.defineProperty(frame, "contentWindow", { value: { postMessage: vi.fn() } });
    document.querySelector(this.domToLoadWorkspace)?.append(frame);
  }
  on(name: string, handler: (value?: any) => void) { mocks.handlers[name] = handler; super.on(name, handler); }
  send(...args: any[]) { mocks.send(...args); return super.send(...args); }
  isLoggedIn(callback: any) { mocks.check(callback); return super.isLoggedIn(callback); }
} };
});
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
vi.mock("@/pages/AvowSign", () => ({ default: () => <main>Inert public signing route</main> }));
vi.mock("@/pages/AvowWorkspace", () => ({
  default: () => <main>Inert company workspace</main>, AvowWorkspaceJoin: () => <main>Inert company join</main>,
}));
let root: Root; let host: HTMLDivElement; let state: SoftphoneContextValue;
function Probe() { state = useSoftphone(); return null; }
async function renderProvider() { await act(async () => root.render(<SoftphoneProvider><FloatingSoftphone /><Probe /></SoftphoneProvider>)); }
const route = async (path: string) => { await act(async () => { window.history.pushState(null, "", path); window.dispatchEvent(new PopStateEvent("popstate")); }); };
const emit = async (name: string, value?: unknown, overrides: Partial<MessageEventInit> = {}) => {
  const frame = document.querySelector<HTMLIFrameElement>("#aircall-global-phone-container iframe")!;
  await act(async () => window.dispatchEvent(new MessageEvent("message", {
    source: frame.contentWindow, origin: "https://workspace.aircall.io", data: { name: `apm_phone_${name}`, value }, ...overrides,
  })));
};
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
  mocks.instances = [];
  mocks.fail = false; mocks.handlers = {}; mocks.login = null; mocks.logout = null;
  window.localStorage.clear(); document.getElementById("aircall-global-phone-container")?.remove();
  vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
  window.history.replaceState(null, "", "/softphone");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => {
    for (const phone of mocks.instances) {
      for (const [name, handler] of Object.entries(phone.eventsRegistered)) {
        if (name.endsWith("_response")) (handler as Function)({ success: false, errorCode: "fixture_cleanup" });
      }
    }
  });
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
    await renderProvider(); await emit("loaded", { email: "fixture@example.invalid" });
    await act(async () => { window.dispatchEvent(new Event("focus")); window.dispatchEvent(new Event("online")); window.dispatchEvent(new Event("pageshow")); });
    expect(mocks.check).toHaveBeenCalledTimes(1);
    await emit("is_logged_in_response", { success: true, data: true });
    await act(async () => mocks.handlers.incoming_call({ from: "synthetic", call_id: 7 }));
    const frame = document.querySelector("#aircall-global-phone-container iframe");
    await act(async () => state.recheckPhone()); expect(mocks.check).toHaveBeenCalledTimes(1);
    await act(async () => window.dispatchEvent(new Event("offline")));
    expect(state.sdkReady).toBe(false); expect(state.callState).toBe("incoming"); expect(state.activeCallInfo?.aircallCallId).toBe(7);
    expect(document.querySelector("#aircall-global-phone-container iframe")).toBe(frame);
    expect(mocks.construct).toHaveBeenCalledTimes(1); expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send.mock.calls[0][0]).toBe("is_logged_in");
  });
  it("connection recheck never replays a queued dial", async () => {
    await renderProvider(); await emit("loaded"); await emit("logout");
    await act(async () => state.setAutoDialPending("synthetic-never-dial"));
    await act(async () => state.recheckPhone()); await emit("loaded");
    expect(state.sdkReady).toBe(true); expect(state.autoDialPending).toBe("synthetic-never-dial");
    expect(mocks.send.mock.calls.every(([name]) => name === "is_logged_in")).toBe(true);
  });
  it("preserves a new explicit auto-call request after a check and direct click-to-call", async () => {
    await renderProvider(); await emit("loaded"); await act(async () => state.recheckPhone());
    await emit("is_logged_in_response", { success: true, data: true });
    await act(async () => state.setAutoDialPending("+15550100001"));
    expect(mocks.send).toHaveBeenCalledWith("dial_number", { phone_number: "15550100001" }, expect.any(Function));
    await emit("dial_number_response", { success: true });
    await act(async () => state.handleClickToCall("+15550100002"));
    expect(mocks.send).toHaveBeenLastCalledWith("dial_number", { phone_number: "15550100002" }, expect.any(Function));
    await emit("dial_number_response", { success: true });
    expect(mocks.send.mock.calls.filter(([name]) => name === "dial_number")).toHaveLength(2);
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
  it("recovers a repeated loaded handshake suppressed by the real SDK's login gate", async () => {
    await renderProvider(); await emit("loaded", { email: "fixture@example.invalid" });
    expect(state.sdkReady).toBe(true);
    await act(async () => state.setDispositionNote("keep this unsaved note"));
    await act(async () => state.recheckPhone());
    await emit("is_logged_in_response", { success: false, errorCode: "no_answer" });
    expect(state.sdkReady).toBe(false); expect(state.sdkError).toContain("does not confirm a sign-out");
    const phone = mocks.instances[0]; expect(phone.workspaceLoginState).toBe(true);
    const frame = document.querySelector("#aircall-global-phone-container iframe");
    await emit("loaded", { email: "fixture@example.invalid" });
    expect(mocks.check).toHaveBeenCalledTimes(2); expect(state.sdkReady).toBe(false);
    await emit("is_logged_in_response", { success: true, data: true });
    expect(state.sdkReady).toBe(true); expect(state.sdkError).toBeNull();
    expect(state.dispositionNote).toBe("keep this unsaved note");
    expect(mocks.construct).toHaveBeenCalledTimes(1);
    expect(document.querySelector("#aircall-global-phone-container iframe")).toBe(frame);
    expect(mocks.send.mock.calls.every(([name]) => name === "is_logged_in")).toBe(true);
  });
  it("recovers after the installed SDK's actual timeout, but never probes a healthy repeated handshake", async () => {
    vi.useFakeTimers();
    try {
      await renderProvider(); await emit("loaded"); await emit("loaded");
      expect(mocks.check).not.toHaveBeenCalled();
      await act(async () => state.recheckPhone());
      await act(async () => vi.advanceTimersByTimeAsync(2_001));
      expect(state.sdkReady).toBe(false); expect(state.sdkError).toContain("does not confirm a sign-out");
      await emit("loaded"); await emit("loaded");
      expect(mocks.check).toHaveBeenCalledTimes(2);
      await emit("is_logged_in_response", { success: true, data: true });
      expect(state.sdkReady).toBe(true);
      await act(async () => vi.advanceTimersByTimeAsync(60_000));
      expect(mocks.check).toHaveBeenCalledTimes(2); expect(mocks.construct).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
  it("distinguishes actual false login from request success without boolean data", async () => {
    await renderProvider(); await emit("loaded");
    await act(async () => state.recheckPhone()); await emit("is_logged_in_response", { success: true, data: false });
    expect(state.sdkReady).toBe(false); expect(state.sdkError).toContain("reports that you are signed out");
    await act(async () => state.recheckPhone()); await emit("is_logged_in_response", { success: true });
    expect(state.sdkReady).toBe(false); expect(state.sdkError).toContain("unrecognized login status");
  });
  it("filters ALL SDK messages by the mounted iframe and official origin", async () => {
    await renderProvider(); await emit("loaded", undefined, { source: window });
    await emit("loaded", undefined, { origin: "https://untrusted.example.invalid" });
    expect(state.sdkReady).toBe(false); expect(mocks.instances[0].workspaceWindow).toBeNull();
    await emit("loaded"); await act(async () => state.recheckPhone());
    await emit("is_logged_in_response", { success: true, data: true }, { source: window });
    expect(state.sdkChecking).toBe(true);
    await emit("logout", undefined, { origin: "https://untrusted.example.invalid" });
    expect(state.sdkReady).toBe(true);
    await emit("is_logged_in_response", { success: true, data: true });
    await emit("incoming_call", { from: "fixture", call_id: 91 }, { source: window });
    expect(state.callState).toBe("idle");
    await emit("logout"); expect(state.sdkReady).toBe(false); expect(state.sdkError).toContain("reported sign-out");
  });
  it("retires a stale request at logout, preserves a live call and uses real inbound/wrap-up events", async () => {
    await renderProvider(); await emit("loaded"); await act(async () => state.recheckPhone());
    await emit("incoming_call", { from: "fixture caller", to: "fixture desk", call_id: 92 });
    await emit("call_end_ringtone", { answer_status: "answered", call_id: 92 });
    expect(state.callState).toBe("active");
    const frame = document.querySelector("#aircall-global-phone-container iframe");
    await emit("logout"); await emit("is_logged_in_response", { success: true, data: true });
    expect(state.sdkReady).toBe(false); expect(state.sdkError).toContain("reported sign-out");
    expect(state.callState).toBe("active"); expect(state.activeCallInfo?.aircallCallId).toBe(92);
    await emit("loaded"); await emit("loaded"); await act(async () => state.recheckPhone());
    expect(mocks.check).toHaveBeenCalledTimes(1);
    await route("/analytics"); expect(document.getElementById("aircall-global-phone-container")!.style.opacity).toBe("1");
    await emit("call_ended", { call_id: 92, duration: 31 });
    expect(state.wrapUpCallInfo?.name).toBe("fixture caller"); expect(state.wrapUpCallInfo?.aircallCallId).toBe(92);
    expect(state.callState).toBe("wrap_up"); expect(state.callDuration).toBe(31);
    expect(document.querySelector("#aircall-global-phone-container iframe")).toBe(frame);
    expect(mocks.construct).toHaveBeenCalledTimes(1);
  });
  it("ends a refused incoming ringtone without leaving recovery blocked as incoming", async () => {
    await renderProvider(); await emit("loaded");
    await emit("incoming_call", { from: "fixture", call_id: 93 });
    await emit("call_end_ringtone", { answer_status: "refused", call_id: 999 });
    expect(state.callState).toBe("incoming");
    await emit("call_end_ringtone", { answer_status: "refused", call_id: 93 });
    expect(state.callState).toBe("idle"); expect(state.activeCallInfo).toBeNull();
    await act(async () => state.recheckPhone()); expect(mocks.check).toHaveBeenCalledTimes(1);
    await emit("is_logged_in_response", { success: true, data: true });
  });
  it.each([true, false, undefined])("queues one fresh loaded check behind the installed SDK timeout and keeps strict confirmation (%s)", data => {
    return (async () => {
      vi.useFakeTimers();
      try {
        await renderProvider(); await emit("loaded");
        await act(async () => state.setDispositionNote("unsaved ordering fixture"));
        await act(async () => window.dispatchEvent(new Event("offline")));
        await act(async () => state.setAutoDialPending("synthetic-never-replay"));
        await act(async () => state.recheckPhone());
        const phone = mocks.instances[0]; const firstSlot = phone.eventsRegistered.is_logged_in_response;
        const frame = document.querySelector("#aircall-global-phone-container iframe");
        await emit("loaded"); await emit("loaded");
        expect(phone.workspaceLoginState).toBe(true); expect(state.sdkReady).toBe(false);
        expect(mocks.check).toHaveBeenCalledTimes(1);
        expect(phone.eventsRegistered.is_logged_in_response).toBe(firstSlot);
        await act(async () => vi.advanceTimersByTimeAsync(2_001));
        expect(mocks.check).toHaveBeenCalledTimes(2); expect(state.sdkChecking).toBe(true);
        expect(phone.eventsRegistered.is_logged_in_response).not.toBe(firstSlot);
        await emit("loaded"); await emit("loaded");
        await emit("is_logged_in_response", { success: true, data });
        expect(state.sdkReady).toBe(data === true);
        expect(state.sdkError).toEqual(data === true ? null : expect.any(String));
        expect(state.dispositionNote).toBe("unsaved ordering fixture");
        expect(state.autoDialPending).toBe("synthetic-never-replay");
        await act(async () => vi.advanceTimersByTimeAsync(60_000));
        expect(mocks.check).toHaveBeenCalledTimes(2); expect(mocks.construct).toHaveBeenCalledTimes(1);
        expect(document.querySelector("#aircall-global-phone-container iframe")).toBe(frame);
        expect(mocks.send.mock.calls.every(([name]) => name === "is_logged_in")).toBe(true);
      } finally { vi.useRealTimers(); }
    })();
  });
  it("waits for the old SDK response slot even when a fresh login retires its application result", async () => {
    await renderProvider(); await emit("loaded"); await act(async () => state.recheckPhone());
    const phone = mocks.instances[0]; const oldSlot = phone.eventsRegistered.is_logged_in_response;
    await emit("logout"); await emit("loaded");
    expect(state.sdkReady).toBe(true);
    await act(async () => state.recheckPhone());
    expect(mocks.check).toHaveBeenCalledTimes(1); expect(phone.eventsRegistered.is_logged_in_response).toBe(oldSlot);
    await emit("is_logged_in_response", { success: true, data: false });
    expect(state.sdkReady).toBe(true);
    await act(async () => state.recheckPhone()); expect(mocks.check).toHaveBeenCalledTimes(2);
    await emit("is_logged_in_response", { success: true, data: true });
  });
  it.each([
    ["/avowprint/sign", "Inert public signing route"],
    ["/avowprint/workspace", "Inert company workspace"],
  ])("retires the actual App SDK adapter on %s while preserving the body iframe", async (path, label) => {
    await act(async () => root.render(<App />));
    await settle(() => expect(host.querySelector("#aircall-phone-page-slot")).not.toBeNull());
    await emit("loaded");
    const phone = mocks.instances[0]; const frame = document.querySelector<HTMLIFrameElement>("#aircall-global-phone-container iframe")!;
    const init = vi.spyOn(phone, "_handleInitMessage"); const reset = vi.spyOn(phone, "_resetData");
    const incoming = vi.spyOn(phone.eventsRegistered, "incoming_call");
    // No check was requested on a healthy handshake, so register one explicitly.
    phone.isLoggedIn(() => {});
    const response = vi.spyOn(phone.eventsRegistered, "is_logged_in_response");
    const remove = vi.spyOn(window, "removeEventListener");
    await route(path); await settle(() => expect(host.textContent).toContain(label));
    expect(remove.mock.calls.some(([type]) => type === "message")).toBe(true);
    expect(document.querySelector("#aircall-global-phone-container iframe")).toBe(frame);
    const posts = vi.mocked(frame.contentWindow!.postMessage).mock.calls.length;
    const checks = mocks.check.mock.calls.length;
    await emit("loaded"); await emit("incoming_call", { call_id: 601, from: "retired fixture" });
    await emit("is_logged_in_response", { success: true, data: true }); await emit("logout");
    expect(init).not.toHaveBeenCalled(); expect(reset).not.toHaveBeenCalled(); expect(incoming).not.toHaveBeenCalled();
    expect(response).not.toHaveBeenCalled(); expect(phone.workspaceLoginState).toBe(true);
    expect(vi.mocked(frame.contentWindow!.postMessage).mock.calls).toHaveLength(posts);
    expect(mocks.check).toHaveBeenCalledTimes(checks);
    await route("/softphone"); await settle(() => expect(host.querySelector("#aircall-phone-page-slot")).not.toBeNull());
    await emit("logout"); await emit("loaded");
    expect(init).not.toHaveBeenCalled(); expect(reset).not.toHaveBeenCalled();
    expect(mocks.construct).toHaveBeenCalledTimes(1); expect(document.querySelector("#aircall-global-phone-container iframe")).toBe(frame);
  });
  it("disables retired SDK dispatch and late recovery results and stops its live timer on provider unmount", async () => {
    vi.useFakeTimers();
    try {
      await renderProvider(); await emit("loaded"); await act(async () => state.recheckPhone());
      await emit("incoming_call", { call_id: 602, from: "retired live fixture" });
      await emit("call_end_ringtone", { call_id: 602, answer_status: "answered" });
      await act(async () => vi.advanceTimersByTimeAsync(1_000));
      expect(state.callDuration).toBe(1);
      const phone = mocks.instances[0]; const init = vi.spyOn(phone, "_handleInitMessage");
      const reset = vi.spyOn(phone, "_resetData"); const ended = vi.spyOn(phone.eventsRegistered, "call_ended");
      const before = state;
      await act(async () => root.render(null));
      await emit("loaded"); await emit("logout"); await emit("call_ended", { call_id: 602, duration: 99 });
      await act(async () => vi.advanceTimersByTimeAsync(60_000));
      expect(init).not.toHaveBeenCalled(); expect(reset).not.toHaveBeenCalled(); expect(ended).not.toHaveBeenCalled();
      expect(state).toBe(before); expect(vi.getTimerCount()).toBe(0); expect(mocks.check).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
  it("ignores mismatched/absent answers and duplicate matching answers without restarting the current timer", async () => {
    vi.useFakeTimers();
    try {
      await renderProvider(); await emit("loaded");
      await emit("outgoing_call", { call_id: 202, to: "current fixture" });
      await emit("outgoing_answered", { call_id: 101 }); await emit("outgoing_answered");
      expect(state.callState).toBe("ringing"); expect(state.callDuration).toBe(0);
      await emit("outgoing_answered", { call_id: 202 });
      await act(async () => vi.advanceTimersByTimeAsync(2_000));
      await emit("outgoing_answered", { call_id: 101 }); await emit("outgoing_answered", { call_id: 202 });
      expect(state.callDuration).toBe(2); await act(async () => vi.advanceTimersByTimeAsync(1_000));
      expect(state.callDuration).toBe(3); expect(state.callState).toBe("active");
      await emit("call_ended", { call_id: 202, duration: 3 });
      await emit("outgoing_answered", { call_id: 202 });
      expect(state.callState).toBe("wrap_up"); expect(state.callDuration).toBe(3);
    } finally { vi.useRealTimers(); }
  });
  it("rejects delayed/duplicate ended events before any state/timer mutation, preserving a newer live call", async () => {
    vi.useFakeTimers();
    try {
      await renderProvider(); await emit("loaded");
      await emit("outgoing_call", { call_id: 101, to: "old fixture" });
      await emit("outgoing_answered", { call_id: 101 }); await emit("call_ended", { call_id: 101, duration: 11 });
      await emit("incoming_call", { call_id: 202, from: "current fixture" });
      await emit("call_end_ringtone", { call_id: 202, answer_status: "answered" });
      await act(async () => { state.setSelectedDisposition("keep fixture"); state.setDispositionNote("keep unsaved fixture"); });
      const lookup = state.lookupPhone; const wrapup = state.wrapUpCallInfo;
      await act(async () => vi.advanceTimersByTimeAsync(2_000));
      await emit("call_ended", { call_id: 101, duration: 999 }); await emit("call_ended", { duration: 999 });
      expect(state.callState).toBe("active"); expect(state.activeCallInfo?.aircallCallId).toBe(202);
      expect(state.callDuration).toBe(2); expect(state.wrapUpCallInfo).toBe(wrapup); expect(state.lookupPhone).toBe(lookup);
      expect(state.selectedDisposition).toBe("keep fixture"); expect(state.dispositionNote).toBe("keep unsaved fixture");
      await act(async () => window.dispatchEvent(new Event("offline")));
      await act(async () => state.recheckPhone()); expect(mocks.check).not.toHaveBeenCalled();
      await route("/analytics"); expect(document.getElementById("aircall-global-phone-container")!.style.opacity).toBe("1");
      await act(async () => vi.advanceTimersByTimeAsync(1_000)); expect(state.callDuration).toBe(3);
      await act(async () => {
        const frame = document.querySelector<HTMLIFrameElement>("#aircall-global-phone-container iframe")!;
        for (const duration of [31, 999]) window.dispatchEvent(new MessageEvent("message", {
          source: frame.contentWindow, origin: "https://workspace.aircall.io", data: { name: "apm_phone_call_ended", value: { call_id: 202, duration } },
        }));
      });
      expect(state.callState).toBe("wrap_up"); expect(state.callDuration).toBe(31);
      expect(state.wrapUpCallInfo?.aircallCallId).toBe(202); expect(state.wrapUpCallInfo?.name).toBe("current fixture");
      await act(async () => { state.setSelectedDisposition("new fixture"); state.setDispositionNote("new unsaved fixture"); });
      await emit("call_ended", { call_id: 202, duration: 999 });
      expect(state.callDuration).toBe(31); expect(state.dispositionNote).toBe("new unsaved fixture"); expect(state.selectedDisposition).toBe("new fixture");
      await act(async () => vi.advanceTimersByTimeAsync(60_000)); expect(state.callDuration).toBe(31);
    } finally { vi.useRealTimers(); }
  });
  it("requires a present current call ID and rejects answer/end messages while idle or without an ID", async () => {
    await renderProvider(); await emit("loaded");
    await emit("call_ended", { call_id: 303, duration: 99 }); await emit("outgoing_answered", { call_id: 303 });
    expect(state.callState).toBe("idle"); expect(state.wrapUpCallInfo).toBeNull();
    await emit("outgoing_call", { to: "missing-ID fixture" });
    await emit("outgoing_answered", {}); await emit("call_ended", { duration: 99 });
    expect(state.callState).toBe("ringing"); expect(state.callDuration).toBe(0); expect(state.wrapUpCallInfo).toBeNull();
  });
  it("does not queue forged loaded handshakes behind a real outstanding SDK request", async () => {
    vi.useFakeTimers();
    try {
      await renderProvider(); await emit("loaded");
      await act(async () => window.dispatchEvent(new Event("offline")));
      await act(async () => state.recheckPhone());
      const slot = mocks.instances[0].eventsRegistered.is_logged_in_response;
      await emit("loaded", undefined, { source: window });
      await emit("loaded", undefined, { origin: "https://untrusted.example.invalid" });
      expect(mocks.instances[0].eventsRegistered.is_logged_in_response).toBe(slot);
      await act(async () => vi.advanceTimersByTimeAsync(60_000));
      expect(state.sdkReady).toBe(false); expect(mocks.check).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
  it("bounds a burst of loaded messages to one follow-up even when both real SDK requests time out", async () => {
    vi.useFakeTimers();
    try {
      await renderProvider(); await emit("loaded");
      await act(async () => window.dispatchEvent(new Event("offline")));
      await act(async () => state.recheckPhone()); await emit("loaded"); await emit("loaded");
      await act(async () => vi.advanceTimersByTimeAsync(2_001));
      await emit("loaded"); await emit("loaded");
      await act(async () => vi.advanceTimersByTimeAsync(60_000));
      expect(state.sdkReady).toBe(false); expect(state.sdkChecking).toBe(false);
      expect(state.sdkError).toContain("does not confirm a sign-out");
      expect(mocks.check).toHaveBeenCalledTimes(2); expect(mocks.construct).toHaveBeenCalledTimes(1);
      expect(mocks.instances[0].eventsRegistered.is_logged_in_response).toBeUndefined();
    } finally { vi.useRealTimers(); }
  });
});
