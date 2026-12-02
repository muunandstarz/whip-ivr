// @vitest-environment happy-dom
// @vitest-environment-options {"happyDOM":{"settings":{"disableJavaScriptFileLoading":true}}}
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
let root: Root, node: HTMLDivElement;
let module: typeof import("./Map");
beforeEach(async () => {
  vi.resetModules(); vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); window.google = undefined;
  const append = document.head.appendChild.bind(document.head);
  vi.spyOn(document.head, "appendChild").mockImplementation((child: any) => {
    if (child instanceof HTMLScriptElement && child.src.includes("maps/proxy")) child.type = "application/json";
    return append(child);
  });
  module = await import("./Map"); node = document.createElement("div"); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); for (const script of document.querySelectorAll('script[src*="maps/proxy"]')) script.remove(); window.google = undefined; vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function script() { return document.querySelector<HTMLScriptElement>('script[src*="maps/proxy"]')!; }
function sdk() { const construct = vi.fn(); class FakeMap { constructor(...args: any[]) { construct(...args); } } const clear = vi.fn(); window.google = { maps: { Map: FakeMap, event: { clearInstanceListeners: clear } } } as any; return { construct, clear }; }
describe("Shared map safely handles missing SDK", () => {
  it("shares one SDK request and validates readiness before resolving", async () => {
    const a = module.loadMapScript(), b = module.loadMapScript(); expect(a).toBe(b); expect(document.querySelectorAll('script[src*="maps/proxy"]')).toHaveLength(1);
    sdk(); script().dispatchEvent(new Event("load")); await expect(a).resolves.toBeUndefined(); expect(script()).toBeNull();
  });
  it("rejects a loaded but invalid SDK and allows a fresh request", async () => {
    const a = module.loadMapScript(); const failed = expect(a).rejects.toThrow("could not initialize"); script().dispatchEvent(new Event("load")); await failed;
    const b = module.loadMapScript(); expect(b).not.toBe(a); sdk(); script().dispatchEvent(new Event("load")); await b;
  });
  it("rejects network failure instead of leaving loading pending", async () => {
    const a = module.loadMapScript(); const failed = expect(a).rejects.toThrow("could not load"); script().dispatchEvent(new Event("error")); await failed;
  });
  it("times out a silent request with a retryable error", async () => {
    vi.useFakeTimers(); const a = module.loadMapScript(); const failed = expect(a).rejects.toThrow("did not respond"); await vi.advanceTimersByTimeAsync(15000); await failed;
  });
  it("renders an accessible failure state and retry can create the real SDK map", async () => {
    const ready = vi.fn(); await act(async () => root.render(React.createElement(module.MapView, { onMapReady: ready })));
    await act(async () => script().dispatchEvent(new Event("load"))); expect(node.textContent).toContain("Map unavailable"); expect(node.querySelector('[role="status"]')).not.toBeNull();
    expect(node.querySelector('[role="status"]')?.className).toContain("z-30");
    await act(async () => node.querySelector<HTMLButtonElement>("button")!.click()); const fake = sdk();
    await act(async () => script().dispatchEvent(new Event("load"))); expect(ready).toHaveBeenCalledOnce(); expect(fake.construct).toHaveBeenCalledOnce(); expect(node.querySelector('[role="status"]')).toBeNull();
  });
  it("does not create a map or invoke a parent after unmount during load", async () => {
    const ready = vi.fn(); await act(async () => root.render(React.createElement(module.MapView, { onMapReady: ready })));
    await act(async () => root.render(null)); const fake = sdk(); await act(async () => script().dispatchEvent(new Event("load")));
    expect(fake.construct).not.toHaveBeenCalled(); expect(ready).not.toHaveBeenCalled();
  });
  it("keeps one map on parent rerenders and cleans instance listeners on unmount", async () => {
    const fake = sdk(); const first = vi.fn(), second = vi.fn(); await act(async () => root.render(React.createElement(module.MapView, { onMapReady: first })));
    await act(async () => root.render(React.createElement(module.MapView, { onMapReady: second, initialZoom: 10 })));
    expect(fake.construct).toHaveBeenCalledOnce(); await act(async () => root.render(null)); expect(fake.clear).toHaveBeenCalledOnce();
  });
});
