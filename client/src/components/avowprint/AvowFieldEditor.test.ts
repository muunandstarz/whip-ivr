// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fieldSchema, type AvowField, type AvowRecipient } from "@shared/avowprint";

const mocks = vi.hoisted(() => ({ load: vi.fn(), fetch: vi.fn() }));
vi.mock("@/lib/docgenPdfRenderer", () => ({ loadDocgenPdf: mocks.load }));
import AvowFieldEditor, { type AvowFieldEditorProps } from "./AvowFieldEditor";

const signer: AvowRecipient = { id: "signer", name: "Signer One", email: "signer@example.com", role: "signer", order: 1, authentication: "email" };
const signer2: AvowRecipient = { ...signer, id: "signer2", name: "Signer Two", email: "two@example.com", order: 2 };
const copy: AvowRecipient = { id: "copy", name: "Copy Only", email: "copy@example.com", role: "cc", order: 3, authentication: "email" };
const baseField = (recipientId = signer.id): AvowField => ({ id: "existing", recipientId, type: "signature", page: 1, x: 10, y: 10, width: 20, height: 8, required: true, label: "Signature" });
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (reason?: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
function pdf(pages = 2, rendering = Promise.resolve()) {
  return { numPages: pages, getPage: vi.fn().mockResolvedValue({ getViewport: () => ({ width: 600, height: 800 }), render: () => ({ promise: rendering, cancel: vi.fn() }) }) };
}
function task(document = pdf()) { return { promise: Promise.resolve(document), destroy: vi.fn().mockResolvedValue(undefined) }; }
function rejectingCleanup(mode: "async" | "sync") {
  const pending = deferred<ReturnType<typeof pdf>>();
  return { promise: pending.promise, destroy: vi.fn(() => {
    pending.reject(new Error("Worker was destroyed"));
    if (mode === "sync") throw new Error("Synchronous worker teardown failed");
    return Promise.reject(new Error("Async worker teardown failed"));
  }) };
}
let host: HTMLDivElement; let root: Root; let changes: AvowField[][]; let props: AvowFieldEditorProps; let unmounted: boolean;
const rect = { left: 100, top: 200, width: 600, height: 800, right: 700, bottom: 1000, x: 100, y: 200, toJSON: () => ({}) } as DOMRect;
function page() { return host.querySelector('[role="application"]') as HTMLDivElement; }
function button(name: string) { const found = [...host.querySelectorAll<HTMLButtonElement>("button")].find(item => item.getAttribute("aria-label") === name || item.textContent === name); if (!found) throw new Error(`Missing button ${name}`); return found; }
function body(label = "Signature") { return button(`${label}, Signer One`); }
function displayed(id = "existing") {
  const element = host.querySelector(`[data-field-id="${id}"]`) as HTMLDivElement;
  return { x: parseFloat(element.style.left), y: parseFloat(element.style.top), width: parseFloat(element.style.width), height: parseFloat(element.style.height) };
}
async function render(patch: Partial<AvowFieldEditorProps> = {}) {
  props = { ...props, ...patch };
  await act(async () => root.render(React.createElement(AvowFieldEditor, props)));
  if (page()) vi.spyOn(page(), "getBoundingClientRect").mockReturnValue(rect);
}
async function mount(patch: Partial<AvowFieldEditorProps> = {}) {
  changes = [];
  props = { src: "blob:synthetic", fields: [], recipients: [signer, copy], onChange: next => { changes.push(next); props = { ...props, fields: next }; root.render(React.createElement(AvowFieldEditor, props)); }, ...patch };
  await render();
}
async function pointer(target: Element, type: string, x: number, y: number, pointerId = 1, more: PointerEventInit = {}) {
  await act(async () => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId, clientX: x, clientY: y, button: 0, isPrimary: true, ...more })));
}
async function click(target: Element, x = 0, y = 0, detail = 0) { await act(async () => target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: x, clientY: y, detail }))); }
async function key(target: Element, name: string, shiftKey = false) { await act(async () => target.dispatchEvent(new KeyboardEvent("keydown", { key: name, shiftKey, bubbles: true, cancelable: true }))); }
async function input(id: string, value: string) {
  const target = host.querySelector(id) as HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(target, value); target.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function select(id: string, value: string) { await act(async () => { const target = host.querySelector(id) as HTMLSelectElement; target.value = value; target.dispatchEvent(new Event("change", { bubbles: true })); }); }
async function drag(target: Element, from: [number, number], to: [number, number], pointerId = 1) { await pointer(target, "pointerdown", ...from, pointerId); await pointer(target, "pointermove", ...to, pointerId); await pointer(target, "pointerup", ...to, pointerId); }
function expectValid() { for (const emitted of changes) for (const field of emitted) expect(fieldSchema.safeParse(field).success).toBe(true); }

beforeEach(() => {
  unmounted = false;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("devicePixelRatio", 1);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as CanvasRenderingContext2D);
  Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: vi.fn() });
  Object.defineProperty(HTMLElement.prototype, "releasePointerCapture", { configurable: true, value: vi.fn() });
  mocks.fetch.mockReset(); mocks.load.mockReset();
  mocks.fetch.mockResolvedValue({ ok: true, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(8) });
  mocks.load.mockResolvedValue(task());
  vi.stubGlobal("fetch", mocks.fetch);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { if (!unmounted) await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("AvowFieldEditor visual field placement", () => {
  it("drops the selected signer's palette chip at a real nonzero PDF rect and preserves existing fields", async () => {
    const existing = { ...baseField(), required: false, label: "Untouched", page: 2 };
    await mount({ fields: [existing], recipients: [signer, signer2, copy] });
    expect([...host.querySelectorAll('[aria-label="Field palette"] button')].map(item => item.textContent)).toEqual(["Signature", "Initials", "Name", "Date", "Text", "Checkbox"]);
    await select("#avow-recipient", signer2.id);
    const palette = button("Place Initials field");
    await pointer(palette, "pointerdown", 40, 50, 7, { pointerType: "touch" });
    expect(palette.setPointerCapture).toHaveBeenCalledWith(7);
    await pointer(palette, "pointermove", 280, 520, 7);
    expect(changes).toHaveLength(0);
    const preview = host.querySelector('[data-placement-preview]') as HTMLElement;
    expect(preview.style.left).toBe("30%"); expect(preview.style.top).toBe("40%");
    await pointer(palette, "pointerup", 280, 520, 7);
    expect(changes).toHaveLength(1);
    expect(changes[0][0]).toEqual(existing);
    expect(changes[0][1]).toMatchObject({ recipientId: signer2.id, type: "initials", page: 1, x: 30, y: 40, width: 12, height: 7, required: true });
    expect(palette.releasePointerCapture).toHaveBeenCalledWith(7);
    // Browsers emit a click after pointerup; it must not arm or add a second field.
    await click(palette, 280, 520, 1); await click(page(), 400, 600, 1);
    expect(changes).toHaveLength(1); expectValid();
  });
  it("supports a chip tap then immediate page tap, and clamps the complete default field near the page edge", async () => {
    await mount(); const chip = button("Place Signature field");
    await pointer(chip, "pointerdown", 10, 10); await pointer(chip, "pointerup", 10, 10); await click(chip, 10, 10, 1);
    expect(host.textContent).toContain("Tap the PDF to place signature");
    await click(page(), 699, 999, 1);
    expect(changes.at(-1)?.[0]).toMatchObject({ x: 72, y: 93, width: 28, height: 7 });
    await click(page(), 400, 400, 1); expect(changes).toHaveLength(1); expectValid();
  });
  it("discards a chip dropped outside the actual page", async () => {
    await mount(); await drag(button("Place Text field"), [10, 10], [701, 700]);
    expect(changes).toHaveLength(0); expect(host.querySelector('[data-placement-preview]')).toBeNull();
    await click(page(), 300, 300, 1); expect(changes).toHaveLength(0);
  });
  it("does not snap the field origin to the grab point and commits the final pointer rather than stale React state", async () => {
    await mount({ fields: [baseField()] }); const target = body();
    await pointer(target, "pointerdown", 220, 312); // Grab 10%/4% inside the field, not its top-left.
    await pointer(target, "pointermove", 220, 312);
    expect(displayed()).toEqual({ x: 10, y: 10, width: 20, height: 8 }); expect(changes).toHaveLength(0);
    await act(async () => {
      target.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: 250, clientY: 352 }));
      target.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: 280, clientY: 392 }));
      target.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: 310, clientY: 432 }));
    });
    expect(changes.at(-1)?.[0]).toMatchObject({ x: 25, y: 25, width: 20, height: 8 });
    await drag(body(), [310, 432], [10000, 10000], 2);
    expect(changes.at(-1)?.[0]).toMatchObject({ x: 80, y: 92, width: 20, height: 8 }); expectValid();
  });
  it("shows four separate semantic corner buttons only for the selected field and keeps page scrolling enabled", async () => {
    await mount({ fields: [baseField(), { ...baseField(), id: "second", label: "Second", x: 40 }] });
    expect(host.querySelectorAll('button[aria-label^="Resize"]')).toHaveLength(0);
    await click(body());
    const handles = [...host.querySelectorAll<HTMLButtonElement>('button[aria-label^="Resize"]')];
    expect(handles).toHaveLength(4);
    expect(host.querySelector("button button")).toBeNull();
    for (const handle of handles) { expect(handle.style.touchAction).toBe("none"); expect(handle.classList.contains("size-8")).toBe(true); expect(handle.style.cursor).toMatch(/resize/); }
    expect(body().style.touchAction).toBe("none"); expect(page().style.touchAction).toBe(""); expect(page().parentElement?.style.touchAction).toBe("");
    await click(button("Second, Signer One"));
    expect(host.querySelectorAll('button[aria-label^="Resize Second"]')).toHaveLength(4);
  });

  const resizeCases: { corner: string; dx: number; dy: number; expected: { x: number; y: number; width: number; height: number } }[] = [
    { corner: "top left", dx: -5, dy: -4, expected: { x: 5, y: 6, width: 25, height: 12 } },
    { corner: "top left", dx: 5, dy: 4, expected: { x: 15, y: 14, width: 15, height: 4 } },
    { corner: "top left", dx: 100, dy: 100, expected: { x: 29, y: 17, width: 1, height: 1 } },
    { corner: "top left", dx: -100, dy: -100, expected: { x: 0, y: 0, width: 30, height: 18 } },
    { corner: "top right", dx: 5, dy: -4, expected: { x: 10, y: 6, width: 25, height: 12 } },
    { corner: "top right", dx: -5, dy: 4, expected: { x: 10, y: 14, width: 15, height: 4 } },
    { corner: "top right", dx: -100, dy: 100, expected: { x: 10, y: 17, width: 1, height: 1 } },
    { corner: "top right", dx: 100, dy: -100, expected: { x: 10, y: 0, width: 90, height: 18 } },
    { corner: "bottom left", dx: -5, dy: 4, expected: { x: 5, y: 10, width: 25, height: 12 } },
    { corner: "bottom left", dx: 5, dy: -4, expected: { x: 15, y: 10, width: 15, height: 4 } },
    { corner: "bottom left", dx: 100, dy: -100, expected: { x: 29, y: 10, width: 1, height: 1 } },
    { corner: "bottom left", dx: -100, dy: 100, expected: { x: 0, y: 10, width: 30, height: 90 } },
    { corner: "bottom right", dx: 5, dy: 4, expected: { x: 10, y: 10, width: 25, height: 12 } },
    { corner: "bottom right", dx: -5, dy: -4, expected: { x: 10, y: 10, width: 15, height: 4 } },
    { corner: "bottom right", dx: -100, dy: -100, expected: { x: 10, y: 10, width: 1, height: 1 } },
    { corner: "bottom right", dx: 100, dy: 100, expected: { x: 10, y: 10, width: 90, height: 90 } },
  ];
  it.each(resizeCases)("$corner resize dx=$dx dy=$dy anchors the opposite corner with 1% and page bounds", async ({ corner, dx, dy, expected }) => {
    const field = { ...baseField(), required: false, label: "Signature" }; await mount({ fields: [field] }); await click(body());
    const handle = button(`Resize Signature ${corner}`);
    const x = rect.left + (corner.endsWith("left") ? field.x : field.x + field.width) / 100 * rect.width;
    const y = rect.top + (corner.startsWith("top") ? field.y : field.y + field.height) / 100 * rect.height;
    await drag(handle, [x, y], [x + dx / 100 * rect.width, y + dy / 100 * rect.height]);
    expect(changes.at(-1)?.[0]).toEqual({ ...field, ...expected }); expectValid();
  });
});

describe("AvowFieldEditor cancellation and lifecycle", () => {
  it("sizes the PDF ink to the same CSS rectangle as the percentage overlay", async () => {
    await mount();
    const canvas = host.querySelector("canvas")!;
    expect(canvas.style.width).toBe("100%");
    expect(canvas.style.height).toBe("100%");
  });
  it.each(["resize", "scroll"])("cancels a transient move on viewport %s before its captured rectangle becomes stale", async event => {
    await mount({ fields: [baseField()] });
    const target = body();
    await pointer(target, "pointerdown", 220, 312, 8);
    await pointer(target, "pointermove", 280, 392, 8);
    expect(displayed()).toMatchObject({ x: 20, y: 20 });
    await act(async () => window.dispatchEvent(new Event(event)));
    expect(displayed()).toMatchObject({ x: 10, y: 10 });
    await pointer(target, "pointerup", 280, 392, 8);
    expect(changes).toHaveLength(0);
  });
  it.each(["pointercancel", "lostpointercapture"])("discards palette and corner previews on %s without extra placement", async event => {
    await mount({ fields: [baseField()] });
    const chip = button("Place Name field");
    await pointer(chip, "pointerdown", 10, 10); await pointer(chip, "pointermove", 300, 400); await pointer(chip, event, 300, 400);
    await pointer(chip, "pointerup", 300, 400); await click(chip, 300, 400, 1); await click(page(), 300, 400, 1);
    expect(host.querySelector('[data-placement-preview]')).toBeNull(); expect(changes).toHaveLength(0);
    await click(body()); const handle = button("Resize Signature bottom right");
    await pointer(handle, "pointerdown", 280, 344, 2); await pointer(handle, "pointermove", 400, 500, 2); await pointer(handle, event, 400, 500, 2);
    await pointer(handle, "pointerup", 400, 500, 2);
    expect(displayed()).toMatchObject({ x: 10, y: 10, width: 20, height: 8 }); expect(changes).toHaveLength(0);
  });
  it("does not emit a no-op move or resize for precise existing coordinates", async () => {
    const field = { ...baseField(), x: 12.3456789, y: 23.4567891, width: 27.8912345, height: 9.8765432 };
    await mount({ fields: [field] }); await drag(body(), [250, 430], [250, 430]);
    await drag(button("Resize Signature top left"), [174, 388], [174, 388], 2);
    expect(changes).toHaveLength(0); expect(displayed()).toEqual({ x: field.x, y: field.y, width: field.width, height: field.height });
  });
  it.each(["pointercancel", "lostpointercapture"])("rolls a transient move back on %s and ignores later release", async event => {
    await mount({ fields: [baseField()] }); const target = body();
    await pointer(target, "pointerdown", 220, 312, 8); await pointer(target, "pointermove", 280, 392, 8);
    expect(displayed()).toMatchObject({ x: 20, y: 20 });
    await pointer(target, event, 280, 392, 8);
    expect(displayed()).toMatchObject({ x: 10, y: 10 });
    await pointer(target, "pointerup", 280, 392, 8); expect(changes).toHaveLength(0);
  });
  it("ignores other pointer IDs, nonprimary contacts and right clicks", async () => {
    await mount({ fields: [baseField()] }); const target = body();
    await pointer(target, "pointerdown", 220, 312, 1, { button: 2 });
    await pointer(target, "pointerup", 280, 392); expect(changes).toHaveLength(0);
    await pointer(target, "pointerdown", 220, 312, 1, { isPrimary: false });
    await pointer(target, "pointerup", 280, 392); expect(changes).toHaveLength(0);
    await pointer(target, "pointerdown", 220, 312, 1);
    await pointer(target, "pointermove", 10000, 10000, 2); await pointer(target, "pointercancel", 10000, 10000, 2); await pointer(target, "pointerup", 10000, 10000, 2);
    expect(displayed()).toMatchObject({ x: 10, y: 10 });
    await pointer(target, "pointerup", 280, 392, 1);
    expect(changes.at(-1)?.[0]).toMatchObject({ x: 20, y: 20 });
  });
  it.each(["disabled", "source", "page", "removed"])("cancels a move across a %s boundary without persisting the preview", async boundary => {
    await mount({ fields: [baseField()] }); const target = body();
    await pointer(target, "pointerdown", 220, 312); await pointer(target, "pointermove", 280, 392);
    if (boundary === "disabled") await render({ disabled: true });
    if (boundary === "source") await render({ src: "blob:new-synthetic" });
    if (boundary === "page") await click(button("Next page"));
    if (boundary === "removed") await render({ fields: [] });
    expect(target.releasePointerCapture).toHaveBeenCalledWith(1);
    await pointer(page(), "pointerup", 300, 400); expect(changes).toHaveLength(0);
    expect(host.querySelector('[data-placement-preview]')).toBeNull();
  });
  it("discards palette preview when its assigned signer is removed or becomes CC", async () => {
    await mount({ recipients: [signer, signer2] }); const chip = button("Place Date field");
    await pointer(chip, "pointerdown", 10, 10); await pointer(chip, "pointermove", 300, 400);
    await render({ recipients: [{ ...signer, role: "cc" }, signer2] });
    await pointer(chip, "pointerup", 300, 400); expect(changes).toHaveLength(0);
    expect((host.querySelector("#avow-recipient") as HTMLSelectElement).value).toBe(signer2.id);
    await drag(button("Place Date field"), [10, 10], [300, 400], 2);
    expect(changes.at(-1)?.[0].recipientId).toBe(signer2.id);
  });
  it("Escape discards both a resize preview and armed click placement", async () => {
    await mount({ fields: [baseField()] }); await click(body()); const handle = button("Resize Signature top left");
    await pointer(handle, "pointerdown", 160, 280); await pointer(handle, "pointermove", 130, 248); await key(handle, "Escape");
    expect(displayed()).toMatchObject({ x: 10, y: 10 }); expect(changes).toHaveLength(0);
    await click(button("Place Name field")); await key(page(), "Escape"); await click(page(), 300, 400, 1); expect(changes).toHaveLength(0);
  });
  it("releases active capture and aborts fetch/destroys PDF on unmount without an emitted edit", async () => {
    const loadingTask = task(); mocks.load.mockResolvedValue(loadingTask);
    await mount({ fields: [baseField()] }); const target = body(); const signal = mocks.fetch.mock.calls[0][1].signal;
    await pointer(target, "pointerdown", 220, 312); await pointer(target, "pointermove", 280, 392);
    await act(async () => root.unmount()); unmounted = true;
    expect(target.releasePointerCapture).toHaveBeenCalledWith(1); expect(signal.aborted).toBe(true); expect(loadingTask.destroy).toHaveBeenCalled(); expect(changes).toHaveLength(0);
  });
  it.each(["async", "sync"] as const)("observes late loading rejection and %s destroy failure after unmount without edits", async mode => {
    const delayed = deferred<any>(); const loadingTask = rejectingCleanup(mode);
    mocks.load.mockReturnValueOnce(delayed.promise);
    await mount({ fields: [baseField()] });
    expect(button("Place Signature field").disabled).toBe(true);
    await act(async () => root.unmount()); unmounted = true;
    await act(async () => { delayed.resolve(loadingTask); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(loadingTask.destroy).toHaveBeenCalledOnce(); expect(host.textContent).toBe(""); expect(changes).toHaveLength(0);
  });
  it("observes pending loading and async destroy rejections on source change without enabling stale edits", async () => {
    const old = rejectingCleanup("async"); const current = task(pdf(1));
    mocks.load.mockResolvedValueOnce(old).mockResolvedValueOnce(current);
    await mount({ fields: [baseField()] }); const oldSignal = mocks.fetch.mock.calls[0][1].signal;
    expect(button("Place Signature field").disabled).toBe(true);
    await drag(body(), [220, 312], [280, 392]); expect(changes).toHaveLength(0);
    await render({ src: "blob:new-source" });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(oldSignal.aborted).toBe(true); expect(old.destroy).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("1 of 1 pages"); expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(button("Place Signature field").disabled).toBe(false); expect(changes).toHaveLength(0);
    await act(async () => root.unmount()); unmounted = true;
    expect(old.destroy).toHaveBeenCalledOnce(); expect(current.destroy).toHaveBeenCalledOnce();
  });
  it("destroys a pending task only once when its document resolves after source replacement", async () => {
    const pending = deferred<ReturnType<typeof pdf>>(); const stale = pdf(7);
    const old = { promise: pending.promise, destroy: vi.fn().mockResolvedValue(undefined) };
    mocks.load.mockResolvedValueOnce(old).mockResolvedValueOnce(task(pdf(1)));
    await mount({ fields: [baseField()] }); await render({ src: "blob:replacement" });
    await act(async () => pending.resolve(stale));
    expect(old.destroy).toHaveBeenCalledOnce(); expect(stale.getPage).not.toHaveBeenCalled();
    expect(host.textContent).toContain("1 of 1 pages"); expect(changes).toHaveLength(0);
  });
  it("still exposes active loading-promise rejection with retry and no draft edits", async () => {
    const pending = deferred<ReturnType<typeof pdf>>();
    const failed = { promise: pending.promise, destroy: vi.fn().mockRejectedValue(new Error("teardown failed")) };
    mocks.load.mockResolvedValueOnce(failed).mockResolvedValueOnce(task());
    await mount({ fields: [baseField()] }); await act(async () => pending.reject(new Error("active parse failed")));
    expect(host.querySelector('[role="alert"]')).not.toBeNull(); expect(button("Place Signature field").disabled).toBe(true);
    await click(button("Retry preview")); expect(failed.destroy).toHaveBeenCalledOnce();
    expect(body().disabled).toBe(false); expect(changes).toHaveLength(0);
  });
  it("still disables edits on an active render failure and retries the unchanged draft", async () => {
    const rendering = deferred<void>(); mocks.load.mockResolvedValueOnce(task(pdf(2, rendering.promise))).mockResolvedValueOnce(task());
    await mount({ fields: [baseField()] }); await act(async () => rendering.reject(new Error("active render failed")));
    expect(host.querySelector('[role="alert"]')).not.toBeNull(); expect(button("Place Signature field").disabled).toBe(true);
    await click(button("Retry preview")); expect(body().disabled).toBe(false); expect(changes).toHaveLength(0);
  });
  it("prevents mutations while disabled or before PDF page rendering completes", async () => {
    const rendering = deferred<void>(); mocks.load.mockResolvedValue(task(pdf(2, rendering.promise)));
    await mount({ fields: [baseField()] }); expect(button("Place Signature field").disabled).toBe(true);
    await drag(body(), [220, 312], [280, 392]); await click(button("Place Name field")); await click(page(), 300, 400);
    expect(changes).toHaveLength(0);
    await act(async () => rendering.resolve()); expect(button("Place Signature field").disabled).toBe(false);
    await render({ disabled: true });
    await drag(body(), [220, 312], [280, 392]); await key(body(), "ArrowRight"); expect(changes).toHaveLength(0);
  });
  it("disallows stale source/page writes while a new render is pending", async () => {
    const document = pdf(); mocks.load.mockResolvedValue(task(document)); await mount({ fields: [baseField()] });
    const nextRender = deferred<void>(); document.getPage.mockResolvedValueOnce({ getViewport: () => ({ width: 600, height: 800 }), render: () => ({ promise: nextRender.promise, cancel: vi.fn() }) });
    await click(button("Next page")); expect(button("Place Signature field").disabled).toBe(true);
    await click(button("Place Signature field")); await click(page(), 300, 400); expect(changes).toHaveLength(0);
    await act(async () => nextRender.resolve());
    await drag(button("Place Checkbox field"), [10, 10], [300, 400]); expect(changes.at(-1)?.[1] ?? changes.at(-1)?.[0]).toMatchObject({ page: 2, type: "checkbox" });
  });
  it("aborts the old source and never mounts a stale document", async () => {
    const first = deferred<Response>(); const second = deferred<Response>(); mocks.fetch.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await mount(); const oldSignal = mocks.fetch.mock.calls[0][1].signal as AbortSignal;
    await render({ src: "blob:new-source" }); expect(oldSignal.aborted).toBe(true);
    await act(async () => second.resolve({ ok: true, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(8) } as Response));
    await act(async () => first.resolve({ ok: true, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(8) } as Response));
    expect(host.textContent).toContain("2 pages"); expect(mocks.load).toHaveBeenCalledTimes(1); expect(changes).toHaveLength(0);
  });
  it("clears a parse error and retries without losing the draft", async () => {
    mocks.load.mockRejectedValueOnce(new Error("synthetic bad PDF")).mockResolvedValueOnce(task()); await mount({ fields: [baseField()] });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("draft fields are unchanged");
    await click(button("Retry preview")); expect(mocks.load).toHaveBeenCalledTimes(2); expect(changes).toHaveLength(0); expect(body()).toBeTruthy();
  });
  it.each([0, 251])("rejects an invalid PDF page count %i", async count => {
    const loadingTask = task(pdf(count)); mocks.load.mockResolvedValue(loadingTask); await mount({ fields: [baseField()] });
    expect(loadingTask.destroy).toHaveBeenCalled(); expect(host.querySelector('[role="alert"]')).not.toBeNull(); expect(changes).toHaveLength(0);
  });
  it("rejects a source larger than the existing byte bound before PDF parsing", async () => {
    mocks.fetch.mockResolvedValue({ ok: true, headers: new Headers({ "content-length": String(101 * 1024 * 1024) }), arrayBuffer: vi.fn() }); await mount();
    expect(mocks.load).not.toHaveBeenCalled(); expect(host.querySelector('[role="alert"]')).not.toBeNull(); expect(changes).toHaveLength(0);
  });
});

describe("AvowFieldEditor precision, keyboard, recipient and page semantics", () => {
  it("keeps precision collapsed and asserts actual emitted numeric clamping, not the local input value", async () => {
    await mount({ fields: [baseField()] }); await click(body());
    const details = host.querySelector("details")!; expect(details.open).toBe(false); expect(details.querySelector("summary")?.textContent).toBe("Precise position (optional)");
    details.open = true;
    await input("#avow-x", "99"); expect(changes.at(-1)?.[0].x).toBe(80);
    await input("#avow-y", "999"); expect(changes.at(-1)?.[0].y).toBe(92);
    await input("#avow-width", "0"); expect(changes.at(-1)?.[0].width).toBe(1);
    await input("#avow-height", "999"); expect(changes.at(-1)?.[0].height).toBe(8);
    await input("#avow-position-page", "999"); expect(changes.at(-1)?.[0].page).toBe(2); expect(host.querySelector("#avow-position-page")).toBeNull(); expectValid();
  });
  it("nudges the focused field cumulatively with arrow keys and Shift and resizes a focused corner", async () => {
    await mount({ fields: [baseField()] }); const target = body(); await act(async () => target.focus());
    expect(document.activeElement).toBe(target); expect(host.querySelectorAll('button[aria-label^="Resize"]')).toHaveLength(4);
    await key(target, "ArrowRight"); await key(target, "ArrowDown", true);
    expect(changes.at(-1)?.[0]).toMatchObject({ x: 11, y: 15 });
    const handle = button("Resize Signature top left"); await act(async () => handle.focus());
    await key(handle, "ArrowLeft", true); await key(handle, "ArrowUp");
    expect(changes.at(-1)?.[0]).toMatchObject({ x: 6, y: 14, width: 25, height: 9 });
    expect(document.activeElement).toBe(handle); expectValid();
  });
  it("honors keyboard chip activation with tap fallback and leaves unrelated keys alone", async () => {
    await mount(); await click(button("Place Name field")); await click(page(), 340, 600);
    expect(changes.at(-1)?.[0]).toMatchObject({ type: "name", x: 40, y: 50 });
    const emitted = changes.length; await key(button("Name field, Signer One"), "a"); expect(changes).toHaveLength(emitted);
  });
  it("never offers or assigns CC and repairs a stale palette signer without silently reassigning existing fields", async () => {
    const field = baseField(signer2.id); await mount({ fields: [field], recipients: [signer, signer2, copy] });
    await select("#avow-recipient", signer2.id); await render({ recipients: [signer, { ...signer2, role: "cc" }, copy] });
    expect((host.querySelector("#avow-recipient") as HTMLSelectElement).value).toBe(signer.id);
    expect(host.querySelector("#avow-recipient")?.textContent).not.toContain("Copy Only"); expect(host.querySelector("#avow-recipient")?.textContent).not.toContain("Signer Two");
    await click(button("Signature, Signer Two"));
    const inspector = host.querySelector("#avow-inspector-recipient") as HTMLSelectElement; expect(inspector.value).toBe(""); expect(inspector.textContent).not.toContain("Signer Two");
    expect(changes).toHaveLength(0);
    await drag(button("Place Date field"), [10, 10], [300, 400]); expect(changes.at(-1)?.[0]).toEqual(field); expect(changes.at(-1)?.[1].recipientId).toBe(signer.id);
  });
  it("cannot place fields with only CC recipients", async () => {
    await mount({ recipients: [copy] }); expect(button("Place Checkbox field").disabled).toBe(true);
    await drag(button("Place Checkbox field"), [10, 10], [300, 400]); await click(page(), 300, 400);
    expect(changes).toHaveLength(0); expect(host.textContent).toContain("Copy-only recipients cannot receive fields");
  });
  it("keeps pages isolated and preserves label/type/recipient/required while moving", async () => {
    const field = { ...baseField(), type: "initials" as const, required: false, label: "Custom initials" };
    const other = { ...baseField(), id: "other", page: 2, label: "Page two" };
    await mount({ fields: [field, other] }); await drag(body("Custom initials"), [220, 312], [280, 392]);
    expect(changes.at(-1)?.[0]).toEqual({ ...field, x: 20, y: 20 }); expect(changes.at(-1)?.[1]).toEqual(other);
    await click(button("Next page")); expect(host.querySelector('[data-field-id="existing"]')).toBeNull(); expect(button("Page two, Signer One")).toBeTruthy();
    await drag(button("Place Checkbox field"), [10, 10], [340, 600]); expect(changes.at(-1)?.[2]).toMatchObject({ page: 2, x: 40, y: 50 }); expectValid();
  });
  it("retains inspector editing through onChange for label/type/recipient/required and removal", async () => {
    await mount({ fields: [baseField()], recipients: [signer, signer2, copy] }); await click(body());
    await input("#avow-inspector-label", "Approval"); await select("#avow-inspector-type", "checkbox"); await select("#avow-inspector-recipient", signer2.id);
    await click(host.querySelector("#avow-inspector-required")!);
    expect(changes.at(-1)?.[0]).toMatchObject({ label: "Approval", type: "checkbox", recipientId: signer2.id, required: false });
    await click(button("Remove field")); expect(changes.at(-1)).toEqual([]);
  });
});
