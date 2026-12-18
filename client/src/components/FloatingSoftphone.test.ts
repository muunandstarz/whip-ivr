// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FloatingSoftphone from "./FloatingSoftphone";

const mocks = vi.hoisted(() => ({ state: {} as any, location: "/analytics", navigate: vi.fn() }));
vi.mock("@/contexts/SoftphoneContext", () => ({ useSoftphone: () => mocks.state }));
vi.mock("wouter", () => ({ useLocation: () => [mocks.location, mocks.navigate] }));
let root: Root;
let host: HTMLDivElement;
const render = async () => { await act(async () => root.render(React.createElement(FloatingSoftphone))); };
const click = async (button: HTMLButtonElement) => { await act(async () => button.click()); };
beforeEach(() => {
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "TIDB_DATABASE_URL", "DB_URL"]) expect(process.env[key] ?? "").toBe("");
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("No live service permitted"); }));
  window.localStorage.clear(); document.getElementById("aircall-global-phone-container")?.remove();
  mocks.location = "/analytics"; mocks.navigate.mockClear();
  mocks.state = {
    sdkReady: false, sdkError: null, sdkChecking: false, callState: "idle",
    activeCallInfo: null, wrapUpCallInfo: null, callDuration: 0,
    selectedDisposition: null, dispositionNote: "", linkedIntakeId: null,
    widgetOpen: false, widgetExpanded: false,
    setSelectedDisposition: vi.fn(), setDispositionNote: vi.fn(), handleSaveDisposition: vi.fn(), handleSkipDisposition: vi.fn(),
    setWidgetOpen: vi.fn(), setWidgetExpanded: vi.fn(), recheckPhone: vi.fn(),
    // A custom element is an inert frame placeholder here. The real installed
    // SDK and provider messages are exercised in SoftphoneLifecycle.test.tsx.
    initAircall: vi.fn((container: HTMLDivElement) => container.append(document.createElement("fixture-phone"))),
  };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); document.getElementById("aircall-global-phone-container")?.remove();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe("rendered floating phone controls", () => {
  it("quietly dismisses the launcher and persists that preference without destroying the phone", async () => {
    await render(); const container = document.getElementById("aircall-global-phone-container")!;
    const phone = container.firstElementChild;
    expect(host.querySelector('[aria-label="Open Softphone"]')).not.toBeNull();
    await click(host.querySelector<HTMLButtonElement>('[aria-label="Dismiss quick phone"]')!);
    expect(host.querySelector('[aria-label="Open Softphone"]')).toBeNull();
    expect(window.localStorage.getItem("whip.softphone.launcherDismissed")).toBe("true");
    expect(container.firstElementChild).toBe(phone); expect(container.parentElement).toBe(document.body);
    expect(mocks.state.initAircall).toHaveBeenCalledTimes(1);
    expect(mocks.state.recheckPhone).not.toHaveBeenCalled();
  });
  it("exposes truthful error and manual recheck without resetting input or changing routes", async () => {
    mocks.state.sdkError = "Aircall phone did not answer. This does not confirm a sign-out.";
    mocks.state.dispositionNote = "unsaved fixture";
    await render(); const alert = host.querySelector('[role="alert"]')!;
    expect(alert.textContent).toContain("does not confirm a sign-out");
    const recheck = Array.from(alert.querySelectorAll("button")).find(b => b.textContent === "Recheck phone connection")!;
    await click(recheck); expect(mocks.state.recheckPhone).toHaveBeenCalledTimes(1);
    expect(mocks.state.dispositionNote).toBe("unsaved fixture"); expect(mocks.navigate).not.toHaveBeenCalled();
    expect(mocks.state.setWidgetOpen).not.toHaveBeenCalled();
  });
  it("keeps the same body phone visible during live calls even with closed dock and prevents recheck", async () => {
    mocks.state.callState = "active"; mocks.state.sdkError = "Aircall phone reported sign-out.";
    await render(); const container = document.getElementById("aircall-global-phone-container")!; const phone = container.firstElementChild;
    expect(container.style.opacity).toBe("1"); expect(container.style.pointerEvents).toBe("auto");
    const recheck = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(b => b.textContent === "Recheck phone connection")!;
    expect(recheck.disabled).toBe(true); await click(recheck); expect(mocks.state.recheckPhone).not.toHaveBeenCalled();
    mocks.state.widgetOpen = true; mocks.state.widgetExpanded = true; await render();
    await click(host.querySelector<HTMLButtonElement>('[title="Minimize"]')!);
    mocks.state.widgetExpanded = false; await render();
    expect(container.style.opacity).toBe("1"); expect(container.firstElementChild).toBe(phone);
    expect(mocks.state.initAircall).toHaveBeenCalledTimes(1);
  });
  it("shows login confirmation without pretending it guarantees call availability", async () => {
    mocks.state.sdkReady = true; mocks.state.widgetOpen = true; mocks.state.widgetExpanded = true;
    await render(); expect(host.textContent).toContain("Aircall login confirmed");
    expect(host.textContent).not.toContain("Guaranteed"); expect(mocks.state.recheckPhone).not.toHaveBeenCalled();
  });
});
