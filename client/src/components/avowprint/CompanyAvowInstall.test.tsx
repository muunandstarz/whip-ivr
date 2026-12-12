// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompanyAvowInstall } from "./CompanyAvowInstall";
import { CompanyAvowHome, type CompanyAvowHomeProps } from "./CompanyAvowHome";

// Synthetic DOM/events only. No backend, database, provider or browser install.
let host: HTMLDivElement;
let root: Root | null;
let mode: MediaQueryList;
let fetchSpy: ReturnType<typeof vi.fn>;
let xhrSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) vi.stubEnv(key, "");
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  mode = Object.assign(new EventTarget(), { matches: false, media: "(display-mode: standalone)", onchange: null }) as MediaQueryList;
  vi.spyOn(window, "matchMedia").mockReturnValue(mode);
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Synthetic desktop browser");
  vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
  vi.spyOn(navigator, "maxTouchPoints", "get").mockReturnValue(0);
  Object.defineProperty(navigator, "standalone", { configurable: true, value: false });
  fetchSpy = vi.fn().mockRejectedValue(new Error("Network forbidden in installation tests"));
  vi.stubGlobal("fetch", fetchSpy);
  xhrSpy = vi.spyOn(XMLHttpRequest.prototype, "open").mockImplementation(() => { throw new Error("XHR forbidden"); });
});
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  host.remove();
  delete (navigator as Navigator & { standalone?: boolean }).standalone;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
async function render(node: React.ReactNode = <CompanyAvowInstall />) {
  await act(async () => root!.render(node));
}
function button() { return host.querySelector<HTMLButtonElement>("button")!; }
async function click() { await act(async () => button().click()); }
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function promptEvent(outcome: "accepted" | "dismissed" = "accepted") {
  return Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt: vi.fn().mockResolvedValue(undefined),
    userChoice: Promise.resolve({ outcome }),
  });
}
async function dispatch(event: Event) {
  await act(async () => { window.dispatchEvent(event); });
}

describe("company AvowPrint install", () => {
  it("has a discoverable keyboard-native entry with no startup network or automatic prompt", async () => {
    await render();
    expect(button().textContent).toBe("Install AvowPrint");
    expect(button().type).toBe("button");
    expect(button().tabIndex).toBe(0);
    button().focus();
    expect(document.activeElement).toBe(button());
    const event = promptEvent();
    await dispatch(event);
    expect(event.defaultPrevented).toBe(true);
    expect(event.prompt).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("Add to Home Screen");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(xhrSpy).not.toHaveBeenCalled();
  });

  it("calls only the browser-supplied prompt directly in the explicit click, not on receipt", async () => {
    await render();
    const event = promptEvent();
    let inClick = false;
    event.prompt.mockImplementation(async () => { expect(inClick).toBe(true); });
    await dispatch(event);
    await act(async () => {
      inClick = true;
      button().click();
      inClick = false;
    });
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(host.querySelector('[role="status"]')?.textContent).toContain("Install request accepted");
    // Browser acceptance is not installation confirmation.
    expect(host.textContent).not.toContain("AvowPrint installed");
    expect(button().disabled).toBe(false);
  });

  it("locks duplicate clicks until the choice resolves and consumes the event exactly once", async () => {
    const choice = deferred<{ outcome: "accepted" | "dismissed" }>();
    const event = Object.assign(promptEvent(), { userChoice: choice.promise });
    await render();
    await dispatch(event);
    await act(async () => { button().click(); button().click(); });
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(button().disabled).toBe(true);
    expect(button().textContent).toBe("Opening install prompt…");
    await act(async () => choice.resolve({ outcome: "accepted" }));
    await dispatch(event); // Even replaying the same object cannot reuse it.
    await click();
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("browser menu");
    expect(host.textContent).not.toContain("AvowPrint installed");
  });

  it("does not capture another deferred event while a prompt is pending", async () => {
    const choice = deferred<{ outcome: "accepted" | "dismissed" }>();
    const first = Object.assign(promptEvent(), { userChoice: choice.promise });
    const second = promptEvent();
    await render();
    await dispatch(first);
    await click();
    await dispatch(second);
    await act(async () => choice.resolve({ outcome: "dismissed" }));
    await click();
    expect(first.prompt).toHaveBeenCalledOnce();
    expect(second.prompt).not.toHaveBeenCalled();
  });

  it("handles dismissal honestly and can use a fresh browser event on a later explicit click", async () => {
    await render();
    const first = promptEvent("dismissed");
    await dispatch(first);
    await click();
    expect(host.querySelector('[role="status"]')?.textContent).toContain("Installation dismissed");
    expect(host.textContent).toContain("browser menu");
    expect(host.textContent).not.toContain("AvowPrint installed");
    await click();
    expect(first.prompt).toHaveBeenCalledOnce();
    const second = promptEvent();
    await dispatch(second);
    expect(second.prompt).not.toHaveBeenCalled();
    await click();
    expect(second.prompt).toHaveBeenCalledOnce();
  });

  it.each(["prompt", "choice"] as const)("handles %s rejection without a fake success or retrying a consumed event", async failure => {
    await render();
    const event = promptEvent();
    if (failure === "prompt") event.prompt.mockRejectedValueOnce(new Error("Synthetic rejected prompt"));
    else event.prompt.mockImplementationOnce(async () => {
      event.userChoice = Promise.reject(new Error("Synthetic rejected choice"));
    });
    await dispatch(event);
    await click();
    expect(host.querySelector('[role="status"]')?.textContent).toContain("could not open");
    expect(button().disabled).toBe(false);
    await click();
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(host.textContent).not.toContain("AvowPrint installed");
  });

  it("gives iPhone/iPad Safari and in-app-browser instructions only after a click", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)");
    await render();
    expect(host.textContent).not.toContain("Tap Share");
    await click();
    expect(host.textContent).toContain("Safari. Tap Share → Add to Home Screen → Add");
    expect(host.textContent).toContain("Open as Web App enabled");
    expect(host.textContent).toContain("Inside another app?");
    expect(host.textContent).toContain("open this page in Safari first");
    expect(host.textContent).not.toContain("AvowPrint installed");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("recognizes iPad desktop user agents for Safari guidance", async () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    vi.spyOn(navigator, "maxTouchPoints", "get").mockReturnValue(5);
    await render();
    await click();
    expect(host.textContent).toContain("Add to Home Screen → Add");
  });

  it("offers manual desktop/Android instructions and open-in-browser guidance when the event is unavailable", async () => {
    await render();
    await dispatch(new Event("beforeinstallprompt")); // No usable prompt method.
    await click();
    expect(host.textContent).toContain("Chrome or Edge");
    expect(host.textContent).toContain("address-bar install icon");
    expect(host.textContent).toContain("On Android, it may say Add to Home screen");
    expect(host.textContent).toContain("On Mac in Safari, choose File → Add to Dock, if available");
    expect(host.textContent).toContain("open this page in your device’s browser first");
    expect(host.textContent).toContain("If no install option is available, keep using AvowPrint in your browser");
    expect(host.querySelector('[role="status"]')).toBeNull();
    expect(host.textContent).not.toContain("AvowPrint installed");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(xhrSpy).not.toHaveBeenCalled();
  });

  it.each(["no matchMedia", "legacy media listener"] as const)("keeps manual help usable with %s support", async support => {
    if (support === "no matchMedia") {
      Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: undefined });
    } else {
      Object.assign(mode, { addEventListener: undefined, removeEventListener: undefined });
    }
    await render();
    await click();
    expect(host.textContent).toContain("If no install option is available");
    expect(button().disabled).toBe(false);
    expect(host.textContent).not.toContain("AvowPrint installed");
  });

  it("can use a browser event arriving after manual help was opened", async () => {
    await render();
    await click();
    const event = promptEvent();
    await dispatch(event);
    expect(event.prompt).not.toHaveBeenCalled();
    await click();
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(host.textContent).not.toContain("Inside another app?");
  });

  it.each(["standalone display mode", "iOS standalone"])("does not offer installation in %s", async state => {
    if (state === "iOS standalone") Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
    else Object.assign(mode, { matches: true });
    await render();
    expect(button().disabled).toBe(true);
    expect(button().textContent).toBe("AvowPrint installed");
    const event = promptEvent();
    await dispatch(event);
    await click();
    expect(event.prompt).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("Inside another app?");
  });

  it("confirms appinstalled, drops any deferred event, and does not let a late choice undo confirmation", async () => {
    const choice = deferred<{ outcome: "accepted" | "dismissed" }>();
    const event = Object.assign(promptEvent(), { userChoice: choice.promise });
    await render();
    await dispatch(event);
    await click();
    await dispatch(new Event("appinstalled"));
    expect(button().textContent).toBe("AvowPrint installed");
    expect(button().disabled).toBe(true);
    await act(async () => choice.resolve({ outcome: "dismissed" }));
    expect(host.querySelector('[role="status"]')).toBeNull();
    expect(host.textContent).not.toContain("Installation dismissed");
    await click();
    expect(event.prompt).toHaveBeenCalledOnce();
  });

  it("responds to entering standalone mode without polling", async () => {
    await render();
    Object.assign(mode, { matches: true });
    await act(async () => { mode.dispatchEvent(new Event("change")); });
    expect(button().disabled).toBe(true);
    expect(button().textContent).toBe("AvowPrint installed");
  });

  it("cleans up all three listeners and ignores late prompt settlement after unmount", async () => {
    const addWindow = vi.spyOn(window, "addEventListener");
    const removeWindow = vi.spyOn(window, "removeEventListener");
    const addMode = vi.spyOn(mode, "addEventListener");
    const removeMode = vi.spyOn(mode, "removeEventListener");
    const choice = deferred<{ outcome: "accepted" | "dismissed" }>();
    const event = Object.assign(promptEvent(), { userChoice: choice.promise });
    await render();
    await dispatch(event);
    await click();
    await act(async () => root!.unmount());
    root = null;
    for (const name of ["beforeinstallprompt", "appinstalled"]) {
      const registration = addWindow.mock.calls.find(([type]) => type === name)!;
      expect(removeWindow).toHaveBeenCalledWith(name, registration[1]);
    }
    expect(removeMode).toHaveBeenCalledWith("change", addMode.mock.calls[0][1]);
    const later = promptEvent();
    await dispatch(later);
    expect(later.defaultPrevented).toBe(false);
    await act(async () => choice.resolve({ outcome: "dismissed" }));
    expect(host.textContent).toBe("");
    expect(later.prompt).not.toHaveBeenCalled();
  });

  it("survives StrictMode listener replay and still prompts once", async () => {
    await render(<React.StrictMode><CompanyAvowInstall /></React.StrictMode>);
    const event = promptEvent();
    await dispatch(event);
    await click();
    expect(event.prompt).toHaveBeenCalledOnce();
  });

  it("puts one install entry in company Home beneath its hero, not in the masthead or a global provider", async () => {
    const props: CompanyAvowHomeProps = {
      name: "Synthetic member", loading: false, refreshing: false, error: null,
      creating: false, createDisabled: false, createError: null, refreshRequired: false,
      onRefresh: vi.fn(), onCreate: vi.fn(), onDocuments: vi.fn(), onTemplates: vi.fn(),
      onWorkflows: vi.fn(), onOpen: vi.fn(),
    };
    await render(<CompanyAvowHome {...props} />);
    const entry = host.querySelector('[aria-label="AvowPrint app installation"]')!;
    expect(entry).not.toBeNull();
    expect(entry.previousElementSibling?.className).toBe("company-home__hero");
    expect(entry.closest(".company-home")).not.toBeNull();
    expect(entry.closest("header")).toBeNull();
    expect(host.querySelectorAll('[aria-label="AvowPrint app installation"]')).toHaveLength(1);
    expect(props.onCreate).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    const app = readFileSync("client/src/App.tsx", "utf8");
    const workspace = readFileSync("client/src/pages/AvowWorkspace.tsx", "utf8");
    const legacy = readFileSync("client/src/pages/AvowPrint.tsx", "utf8");
    for (const source of [app, workspace, legacy]) expect(source).not.toContain("CompanyAvowInstall");
  });

  it("imports no new dependency/provider and contains no timer, request, cache, storage or service-worker work", () => {
    const source = readFileSync("client/src/components/avowprint/CompanyAvowInstall.tsx", "utf8");
    const imports = source.match(/from "[^"]+"/g);
    expect(imports).toEqual(['from "react"', 'from "@/components/ui/button"']);
    expect(source).not.toMatch(/\b(?:fetch|XMLHttpRequest|WebSocket|setInterval|setTimeout|requestIdleCallback|requestAnimationFrame|localStorage|sessionStorage|indexedDB|caches|serviceWorker|useQuery|useMutation|trpc)\b/);
  });
});
