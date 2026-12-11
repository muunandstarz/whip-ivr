// @vitest-environment happy-dom
import React, { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PDFDocumentProxy } from "pdfjs-dist";
import AvowPacketPage, { type PacketPageSnapshot } from "./AvowPacketPage";

function deferred() { let resolve!: () => void; let reject!: (error: Error) => void; const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function pdf(rendering = Promise.resolve(), width = 600, height = 800) {
  const cancel = vi.fn();
  const render = vi.fn((_options: { background: string }) => ({ promise: rendering, cancel }));
  return { numPages: 250, getPage: vi.fn(async () => ({ getViewport: ({ scale }: { scale: number }) => ({ width: width * scale, height: height * scale }), render })), render, cancel };
}
let host: HTMLDivElement; let root: Root;
let intersects: (nearby: boolean) => void;
let disconnect: ReturnType<typeof vi.fn>;
const onReady = vi.fn(); const onError = vi.fn(); const registerHost = vi.fn(); const onSelect = vi.fn();
const scroller = createRef<HTMLDivElement>();
let snapshot: PacketPageSnapshot;
async function mount(document = pdf(), patch: Partial<PacketPageSnapshot> = {}) {
  snapshot = { pdf: document as unknown as PDFDocumentProxy, page: 250, src: "blob:packet", attempt: 0, ...patch };
  await act(async () => root.render(<div ref={scroller}><AvowPacketPage {...snapshot} scroller={scroller} registerHost={registerHost} onReady={onReady} onError={onError} onSelect={onSelect}><span data-field-id="last-page" style={{ position: "absolute", left: "10%", top: "20%" }}>Field</span></AvowPacketPage></div>));
}
async function intersect(nearby: boolean) { await act(async () => intersects(nearby)); }

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("devicePixelRatio", 2);
  disconnect = vi.fn();
  vi.stubGlobal("IntersectionObserver", class {
    disconnect = disconnect;
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) { intersects = nearby => callback([{ isIntersecting: nearby }]); }
    observe() {}
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as CanvasRenderingContext2D);
  onReady.mockReset(); onError.mockReset(); registerHost.mockReset(); onSelect.mockReset();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("AvowPacketPage bounded canvas rendering", () => {
  it("always exposes the page shell, label, canvas and page-local overlay before fetching page data", async () => {
    const document = pdf(); await mount(document);
    expect(host.querySelector('[data-packet-page="250"]')).not.toBeNull();
    expect(host.textContent).toContain("Page 250 of 250");
    expect(host.querySelector('[role="application"]')?.getAttribute("aria-label")).toBe("PDF page 250");
    expect(host.querySelector('[data-field-id="last-page"]')).not.toBeNull();
    expect(document.getPage).not.toHaveBeenCalled();
    expect(registerHost).toHaveBeenCalledWith(250, host.querySelector('[role="application"]'));
    expect(onReady).toHaveBeenCalledWith(snapshot, false);
  });
  it("renders nearby pages from the shared proxy, matching the canvas and field CSS rectangle", async () => {
    const document = pdf(Promise.resolve(), 900, 600); await mount(document); await intersect(true);
    expect(document.getPage).toHaveBeenCalledOnce(); expect(document.getPage).toHaveBeenCalledWith(250);
    expect(onReady).toHaveBeenLastCalledWith(snapshot, true);
    const canvas = host.querySelector("canvas")!;
    expect(canvas.style.width).toBe("100%"); expect(canvas.style.height).toBe("100%");
    expect(host.querySelector<HTMLElement>('[role="application"]')!.style.aspectRatio).toBe("900 / 600");
    expect(canvas.width).toBeGreaterThan(0); expect(canvas.height).toBeGreaterThan(0);
    expect(document.render.mock.calls[0][0].background).toBe("rgb(255,255,255)");
  });
  it("releases far-page bitmaps and readiness but keeps all page shells and fields", async () => {
    const document = pdf(); await mount(document); await intersect(true); await intersect(false);
    expect(document.cancel).toHaveBeenCalledOnce();
    expect(host.querySelector("canvas")!.width).toBe(0); expect(host.querySelector("canvas")!.height).toBe(0);
    expect(onReady).toHaveBeenLastCalledWith(snapshot, false);
    expect(host.querySelector('[data-field-id="last-page"]')).not.toBeNull();
    expect(host.textContent).toContain("Page 250 of 250");
    await intersect(true); expect(document.getPage).toHaveBeenCalledTimes(2);
    expect(onReady).toHaveBeenLastCalledWith(snapshot, true);
  });
  it("cancels pending offscreen work and ignores its late render rejection", async () => {
    const pending = deferred(); const document = pdf(pending.promise);
    await mount(document); await intersect(true); await intersect(false);
    await act(async () => pending.reject(new Error("cancelled render")));
    expect(document.cancel).toHaveBeenCalledOnce(); expect(onError).not.toHaveBeenCalled();
    expect(onReady.mock.calls.some(([_, ready]) => ready)).toBe(false);
  });
  it("ignores the old page render after source/retry replacement and only marks the fresh snapshot ready", async () => {
    const pending = deferred(); const old = pdf(pending.promise);
    await mount(old); await intersect(true);
    const oldSnapshot = snapshot; const fresh = pdf();
    await mount(fresh, { src: "blob:new-packet", attempt: 1 });
    await act(async () => pending.resolve());
    expect(old.cancel).toHaveBeenCalledOnce(); expect(onError).not.toHaveBeenCalled();
    expect(onReady.mock.calls.filter(([_, ready]) => ready).map(([value]) => value)).toEqual([snapshot]);
    expect(onReady).not.toHaveBeenCalledWith(oldSnapshot, true);
  });
  it("reports an active render failure with its source/page snapshot and never marks it ready", async () => {
    const pending = deferred(); const document = pdf(pending.promise);
    await mount(document); await intersect(true); await act(async () => pending.reject(new Error("page failure")));
    expect(onError).toHaveBeenCalledWith(snapshot);
    expect(onReady.mock.calls.some(([_, ready]) => ready)).toBe(false);
  });
  it("falls back to bounded scroll checks when IntersectionObserver is unavailable", async () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const document = pdf(); await mount(document);
    expect(document.getPage).not.toHaveBeenCalled();
    const shell = host.querySelector<HTMLElement>('[data-packet-page="250"]')!;
    const rect = { top: 200, bottom: 1000, height: 800 } as DOMRect;
    vi.spyOn(scroller.current!, "getBoundingClientRect").mockReturnValue(rect);
    vi.spyOn(shell, "getBoundingClientRect").mockReturnValue({ ...rect, top: 1200, bottom: 2000 });
    await act(async () => scroller.current!.dispatchEvent(new Event("scroll")));
    expect(document.getPage).toHaveBeenCalledOnce();
    vi.spyOn(shell, "getBoundingClientRect").mockReturnValue({ ...rect, top: 9000, bottom: 9800 });
    await act(async () => scroller.current!.dispatchEvent(new Event("scroll")));
    expect(host.querySelector("canvas")!.width).toBe(0);
  });
});
