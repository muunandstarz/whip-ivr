// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fieldSchema, type AvowField, type AvowRecipient } from "@shared/avowprint";
import { getAvowSignatureSizeIssue, type AvowFieldSizeValidation } from "@shared/avowprintFieldSize";
import { AVOW_ARTIFACT_RANGE_BYTES } from "@shared/avowArtifactTransport";
import practice from "./__fixtures__/practice-affirmation-native.json";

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
function page(number?: number) { return host.querySelector(number ? `[role="application"][aria-label="PDF page ${number}"]` : '[role="application"]') as HTMLDivElement; }
function button(name: string) { const found = [...host.querySelectorAll<HTMLButtonElement>("button")].find(item => item.getAttribute("aria-label") === name || item.textContent === name); if (!found) throw new Error(`Missing button ${name}`); return found; }
function body(label = "Signature") { return button(`${label}, Signer One`); }
function displayed(id = "existing") {
  const element = host.querySelector(`[data-field-id="${id}"]`) as HTMLDivElement;
  return { x: parseFloat(element.style.left), y: parseFloat(element.style.top), width: parseFloat(element.style.width), height: parseFloat(element.style.height) };
}
async function render(patch: Partial<AvowFieldEditorProps> = {}) {
  props = { ...props, ...patch };
  await act(async () => root.render(React.createElement(AvowFieldEditor, props)));
  for (const [index, element] of [...host.querySelectorAll<HTMLDivElement>('[role="application"]')].entries()) {
    const offset = props.companyWorkspace ? index * 900 : 0;
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue({ ...rect, top: rect.top + offset, bottom: rect.bottom + offset });
  }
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
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) vi.stubEnv(key, "");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("devicePixelRatio", 1);
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
    observe() { this.callback([{ isIntersecting: true }]); }
    disconnect() {}
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as CanvasRenderingContext2D);
  Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: vi.fn() });
  Object.defineProperty(HTMLElement.prototype, "releasePointerCapture", { configurable: true, value: vi.fn() });
  mocks.fetch.mockReset(); mocks.load.mockReset();
  mocks.fetch.mockResolvedValue({ ok: true, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(8) });
  mocks.load.mockResolvedValue(task());
  vi.stubGlobal("fetch", mocks.fetch);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { if (!unmounted) await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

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
    mocks.fetch.mockResolvedValue({ ok: true, headers: new Headers({ "content-length": String(101 * 1024 * 1024) }), arrayBuffer: async () => new ArrayBuffer(101 * 1024 * 1024) }); await mount();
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

const nativeItem = (str: string, x = 60, y = 700, width = 240) => ({ str, width, height: 12, transform: [12, 0, 0, 12, x, y], dir: "ltr" });
function textPdf(items: unknown[] = [nativeItem("Signature: ________")], pages = 1, textPromise?: Promise<{ items: unknown[] }>) {
  const text = vi.fn(() => textPromise ?? Promise.resolve({ items }));
  const document = { numPages: pages, getPage: vi.fn(async () => ({ getViewport: () => ({ width: 600, height: 800, rotation: 0, transform: [1, 0, 0, -1, 0, 800] }), render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }), getTextContent: text })) };
  return { document, text };
}
async function finishAnalysis() {
  for (let index = 0; index < 100 && host.textContent?.includes("Analyzing PDF labels and drawn lines"); index++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 2)); });
  expect(host.textContent).not.toContain("Analyzing PDF labels and drawn lines");
}
function suggestionSigner(index = 1) { return host.querySelector<HTMLSelectElement>(`[aria-label="Signer for suggestion ${index}"]`)!; }
async function assignSuggestion(index: number, id: string) { await act(async () => { const target = suggestionSigner(index); target.value = id; target.dispatchEvent(new Event("change", { bubbles: true })); }); }

describe("AvowFieldEditor company side-panel interaction", () => {
  it("uses six short icon-led tools with names, tooltips and one placement hint", async () => {
    await mount({ companyWorkspace: true, suggestFields: true, recipients: [signer, signer2, copy] });
    expect(host.querySelector("h2")?.textContent).toBe("Place fields");
    const palette = host.querySelector('[aria-label="Field palette"]')!;
    expect(palette.className).toContain("grid-cols-2");
    const labels = ["Signature", "Initials", "Name", "Date", "Text", "Checkbox"];
    expect([...palette.querySelectorAll("button")].map(tool => tool.textContent)).toEqual(labels);
    for (const label of labels) {
      const tool = button(`Place ${label} field`);
      expect(tool.title).toBe(`Place ${label} field`);
      expect(tool.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      expect(tool.className).toContain("min-h-11");
      expect(tool.disabled).toBe(false);
    }
    expect(host.querySelectorAll("#avow-placement-help")).toHaveLength(1);
    expect(host.querySelector("#avow-placement-help")?.textContent).toContain("arrow keys adjust, Shift for larger steps");
    expect(host.textContent).not.toContain("Tagging only");
    expect(host.textContent).not.toContain("Click a tool in the side panel");
    expect(host.textContent).not.toContain("Click a field tool to add it");
    expect((host.querySelector("#avow-recipient") as HTMLSelectElement).value).toBe(signer.id);
    expect(host.querySelector("#avow-recipient")?.textContent).not.toContain("Copy Only");
    expect(changes).toHaveLength(0);
  });

  it("keeps tools and opt-in suggestions on the right in a purple bounded shell with independently scrolling PDF", async () => {
    const source = textPdf(); mocks.load.mockResolvedValue(task(source.document));
    await mount({ companyWorkspace: true, suggestFields: true });
    const section = host.querySelector("section")!;
    const inspector = host.querySelector("aside")!;
    expect(section.dataset.companyWorkspace).toBe("true");
    expect(section.className).toContain("overflow-hidden"); expect(section.className).toContain("bg-violet-950"); expect(section.className).toContain("100dvh");
    expect(inspector.contains(button("Place Signature field"))).toBe(true);
    expect(inspector.contains(button("Analyze document"))).toBe(true);
    const scroller = host.querySelector('[aria-label="Document scroll area"]')!;
    expect(scroller.className).toContain("overflow-auto"); expect(scroller.className).toContain("min-h-0");
    expect(inspector.className).toContain("overflow-y-auto");
    expect(scroller.parentElement!.className).toContain("md:grid-cols-");
    expect(source.text).not.toHaveBeenCalled(); expect(mocks.fetch).toHaveBeenCalledOnce();
  });
  it("creates one selected editable field on click, with visible-page centering, then supports drag, resize and removal", async () => {
    await mount({ companyWorkspace: true, recipients: [signer, signer2, copy] });
    vi.spyOn(host.querySelector('[aria-label="Document scroll area"]')!, "getBoundingClientRect").mockReturnValue({ ...rect, height: 400, bottom: 600 });
    await select("#avow-recipient", signer2.id);
    const chip = button("Place Date field");
    await pointer(chip, "pointerdown", 800, 300); await pointer(chip, "pointerup", 800, 300);
    expect(changes).toHaveLength(0);
    await click(chip, 800, 300, 1);
    expect(changes).toHaveLength(1);
    const created = changes[0][0];
    expect(created).toMatchObject({ type: "date", recipientId: signer2.id, page: 1, x: 41, y: 22, width: 18, height: 6 });
    expect(host.querySelector("#avow-inspector-label")).not.toBeNull();
    expect(host.querySelectorAll('button[aria-label^="Resize"]')).toHaveLength(4);
    await click(page(), 400, 500, 1); expect(changes).toHaveLength(1);
    await input("#avow-inspector-label", "Execution date");
    await drag(button("Execution date, Signer Two"), [400, 400], [460, 480]);
    expect(changes.at(-1)?.[0]).toMatchObject({ id: created.id, x: 51, y: 32 });
    await key(button("Resize Execution date bottom right"), "ArrowRight");
    expect(changes.at(-1)?.[0].width).toBe(19);
    await click(button("Remove field")); expect(changes.at(-1)).toEqual([]); expectValid();
  });
  it.each(["source", "page", "recipient", "cancel"])("rejects a tool activation that crossed the %s boundary after pointerdown", async boundary => {
    await mount({ companyWorkspace: true, recipients: [signer, signer2] });
    const chip = button("Place Text field"); await pointer(chip, "pointerdown", 800, 300);
    if (boundary === "source") await render({ src: "blob:replacement" });
    if (boundary === "page") await click(page(2));
    if (boundary === "recipient") await select("#avow-recipient", signer2.id);
    if (boundary === "cancel") await pointer(chip, "pointercancel", 800, 300);
    await click(chip, 800, 300, 1); expect(changes).toHaveLength(0);
  });
  it("allows keyboard activation without a long drag and clamps fields to the visible page", async () => {
    await mount({ companyWorkspace: true });
    await key(button("Place Signature field"), "Enter"); await click(button("Place Signature field"));
    expect(changes).toHaveLength(1); expect(host.querySelector('[data-field-id]')).not.toBeNull(); expectValid();
  });
  it.each(["disabled", "cc", "limit", "unrendered"])("does not create company fields when %s", async mode => {
    const pending = deferred<void>();
    if (mode === "unrendered") mocks.load.mockResolvedValue(task(pdf(1, pending.promise)));
    await mount({ companyWorkspace: true, disabled: mode === "disabled", recipients: mode === "cc" ? [copy] : [signer], fields: mode === "limit" ? Array.from({ length: 200 }, (_, index) => ({ ...baseField(), id: `manual-${index}` })) : [] });
    const chip = button("Place Signature field"); expect(chip.disabled).toBe(true);
    await click(chip); expect(changes).toHaveLength(0);
    if (mode === "unrendered") await act(async () => pending.resolve());
  });
});

describe("AvowFieldEditor opt-in native document suggestions", () => {
  it("defaults off and never scans on startup even when enabled", async () => {
    const source = textPdf(); mocks.load.mockResolvedValue(task(source.document));
    await mount(); expect(host.textContent).not.toContain("Suggest fields from this document?");
    expect(source.text).not.toHaveBeenCalled();
    await render({ suggestFields: true }); expect(host.textContent).toContain("Suggest fields from this document?");
    expect(source.text).not.toHaveBeenCalled(); expect(changes).toHaveLength(0); expect(mocks.fetch).toHaveBeenCalledOnce();
  });
  it("requires explicit apply, visibly names the single signer, preserves manual fields, and uses the loaded PDF without fetching again", async () => {
    const source = textPdf(); mocks.load.mockResolvedValue(task(source.document));
    const manual = { ...baseField(), page: 2, label: "Manual field", required: false };
    await mount({ suggestFields: true, fields: [manual] }); await click(button("Analyze document")); await finishAnalysis();
    expect(changes).toHaveLength(0); expect(source.text).toHaveBeenCalledOnce(); expect(mocks.fetch).toHaveBeenCalledOnce(); expect(mocks.load).toHaveBeenCalledOnce();
    expect(suggestionSigner().value).toBe(signer.id); expect(suggestionSigner().textContent).toContain("Signer One (signer@example.com)"); expect(suggestionSigner().textContent).not.toContain("Copy Only");
    expect(host.querySelector("[data-suggested-field]")).not.toBeNull();
    await click(button("Apply suggested fields"));
    expect(changes).toHaveLength(1); expect(changes[0][0]).toEqual(manual);
    expect(changes[0][1]).toMatchObject({ type: "signature", recipientId: signer.id, page: 1, required: true });
    expect(host.querySelector("[data-suggested-field]")).toBeNull(); expectValid();
  });
  it("never silently assigns multiple signers; every included candidate needs an explicit choice or exclusion", async () => {
    const source = textPdf([nativeItem("Signature: ________"), nativeItem("Date: ________", 60, 650)]); mocks.load.mockResolvedValue(task(source.document));
    await mount({ suggestFields: true, recipients: [signer, signer2, copy] }); await select("#avow-recipient", signer2.id);
    await click(button("Analyze document")); await finishAnalysis();
    expect(suggestionSigner(1).value).toBe(""); expect(suggestionSigner(2).value).toBe("");
    expect(button("Apply suggested fields").disabled).toBe(true);
    await assignSuggestion(1, signer2.id); expect(button("Apply suggested fields").disabled).toBe(true);
    await click(host.querySelector('[aria-label="Include suggestion 2"]')!);
    expect(button("Apply suggested fields").disabled).toBe(false);
    await click(button("Apply suggested fields")); expect(changes.at(-1)).toHaveLength(1); expect(changes.at(-1)?.[0].recipientId).toBe(signer2.id);
  });
  it("rechecks current manual fields at apply, avoiding duplicate locations added during review", async () => {
    const source = textPdf(); mocks.load.mockResolvedValue(task(source.document));
    await mount({ suggestFields: true }); await click(button("Analyze document")); await finishAnalysis();
    const candidate = host.querySelector<HTMLElement>("[data-suggested-field]")!;
    const manual = { ...baseField(), type: "text" as const, x: parseFloat(candidate.style.left), y: parseFloat(candidate.style.top), width: parseFloat(candidate.style.width), height: parseFloat(candidate.style.height), label: "Keep my manual field" };
    await render({ fields: [manual] }); await click(button("Apply suggested fields"));
    expect(changes).toHaveLength(0); expect(host.textContent).toContain("already occupied"); expect(props.fields).toEqual([manual]);
  });
  it.each(["source", "identity", "role", "disabled", "opt-out"])("discards a pending scan across a %s change", async boundary => {
    const pending = deferred<{ items: unknown[] }>(); const source = textPdf([], 1, pending.promise);
    mocks.load.mockResolvedValueOnce(task(source.document)).mockResolvedValue(task());
    await mount({ suggestFields: true }); await click(button("Analyze document"));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 3)); });
    expect(source.text).toHaveBeenCalledOnce();
    if (boundary === "source") await render({ src: "blob:new-version" });
    if (boundary === "identity") await render({ recipients: [{ ...signer, email: "replacement@example.com" }, copy] });
    if (boundary === "role") await render({ recipients: [{ ...signer, role: "cc" }, copy] });
    if (boundary === "disabled") await render({ disabled: true });
    if (boundary === "opt-out") await render({ suggestFields: false });
    await act(async () => pending.resolve({ items: [nativeItem("Signature: ________")] }));
    expect(host.querySelector("[data-suggested-field]")).toBeNull(); expect(host.querySelector('[aria-label="Signer for suggestion 1"]')).toBeNull(); expect(changes).toHaveLength(0);
  });
  it.each(["source", "identity", "role"])("invalidates completed approval when the %s changes", async boundary => {
    const source = textPdf(); mocks.load.mockResolvedValue(task(source.document));
    await mount({ suggestFields: true }); await click(button("Analyze document")); await finishAnalysis();
    expect(button("Apply suggested fields").disabled).toBe(false);
    if (boundary === "source") await render({ src: "blob:new-version" });
    if (boundary === "identity") await render({ recipients: [{ ...signer, name: "New Signer", email: "new@example.com" }, copy] });
    if (boundary === "role") await render({ recipients: [{ ...signer, role: "cc" }, copy] });
    expect(host.querySelector('[aria-label="Signer for suggestion 1"]')).toBeNull(); expect(changes).toHaveLength(0);
  });
  it("manual choice cancels a pending scan and late text never adds suggestions", async () => {
    const pending = deferred<{ items: unknown[] }>(); const source = textPdf([], 1, pending.promise); mocks.load.mockResolvedValue(task(source.document));
    await mount({ suggestFields: true }); await click(button("Analyze document")); await click(button("Add manually"));
    await act(async () => pending.resolve({ items: [nativeItem("Signature: ________")] }));
    expect(host.textContent).toContain("Manual placement selected"); expect(host.querySelector("[data-suggested-field]")).toBeNull(); expect(changes).toHaveLength(0);
    await click(button("Place Signature field")); await click(page(), 400, 400); expect(changes).toHaveLength(1);
  });
  it("scan completion after unmount is ignored and does not emit edits or extra fetches", async () => {
    const pending = deferred<{ items: unknown[] }>(); const source = textPdf([], 1, pending.promise); mocks.load.mockResolvedValue(task(source.document));
    await mount({ suggestFields: true }); await click(button("Analyze document"));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 3)); });
    await act(async () => root.unmount()); unmounted = true;
    await act(async () => pending.resolve({ items: [nativeItem("Signature: ________")] }));
    expect(changes).toHaveLength(0); expect(mocks.fetch).toHaveBeenCalledOnce();
  });
  it.each([{ items: [] }, { items: [nativeItem("This agreement was signed by the parties.")] }, { items: [nativeItem("Signature: Alice")] }])("truthfully falls back to manual without inventing fields for %j", async ({ items }) => {
    const source = textPdf(items); mocks.load.mockResolvedValue(task(source.document));
    await mount({ suggestFields: true }); await click(button("Analyze document")); await finishAnalysis();
    expect(host.textContent).toContain("No new reliable labeled blank lines found"); expect(host.textContent).toContain("image-only"); expect(changes).toHaveLength(0);
  });
  it("offers manual fallback on native text failure and never scans or assigns copy-only recipients", async () => {
    const source = textPdf(); source.text.mockRejectedValue(new Error("Native text unavailable")); mocks.load.mockResolvedValue(task(source.document));
    await mount({ suggestFields: true }); await click(button("Analyze document")); await finishAnalysis();
    expect(host.textContent).toContain("could not be analyzed reliably"); expect(changes).toHaveLength(0);
    await render({ recipients: [copy] }); expect(button("Analyze document").disabled).toBe(true);
  });
});


describe("AvowFieldEditor final suggestion safety boundaries", () => {
  it("uses company click instructions and leaves the default legacy instructions intact", async () => {
    await mount({ companyWorkspace: true });
    expect(host.querySelector("aside")?.textContent).toContain("Select a field to edit.");
    expect(host.querySelector("aside")?.textContent).not.toContain("Drag a field from the palette");
    await render({ companyWorkspace: false });
    expect(host.querySelector("aside")?.textContent).toContain("Drag a field from the palette");
  });
  it("suppresses existing occupied locations during analysis without changing their signer, type or geometry", async () => {
    const source = textPdf([nativeItem("Signature:", 60, 700, 80), nativeItem("________", 160, 700, 140)]); mocks.load.mockResolvedValue(task(source.document));
    const manual = { ...baseField(), type: "text" as const, x: 160 / 600 * 100, y: 9.5, width: 140 / 600 * 100, height: 3, label: "Keep this", required: false };
    await mount({ suggestFields: true, fields: [manual] }); await click(button("Analyze document")); await finishAnalysis();
    expect(host.textContent).toContain("No new reliable labeled blank lines found"); expect(props.fields).toEqual([manual]); expect(changes).toHaveLength(0);
  });
  it("uses the fresh field count at apply and preserves all 199 manual fields while capping the total at 200", async () => {
    const source = textPdf([nativeItem("Signature: ________"), nativeItem("Date: ________", 60, 650)]); mocks.load.mockResolvedValue(task(source.document));
    const fields = Array.from({ length: 199 }, (_, index) => ({ ...baseField(), id: `manual-${index}`, page: 2 }));
    await mount({ suggestFields: true, fields }); await click(button("Analyze document")); await finishAnalysis();
    await click(button("Apply suggested fields"));
    expect(changes.at(-1)).toHaveLength(200); expect(changes.at(-1)?.slice(0, 199)).toEqual(fields); expectValid();
  });
  it("invalidates a pending scan when retry replaces the PDF proxy at the same source URL", async () => {
    const pending = deferred<{ items: unknown[] }>(); const source = textPdf([], 2, pending.promise);
    mocks.load.mockResolvedValueOnce(task(source.document)).mockResolvedValueOnce(task(pdf(1)));
    await mount({ suggestFields: true }); await click(button("Analyze document"));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 3)); });
    expect(source.text).toHaveBeenCalledOnce();
    const failedRender = deferred<void>();
    source.document.getPage.mockResolvedValueOnce({ getViewport: () => ({ width: 600, height: 800, rotation: 0, transform: [1, 0, 0, -1, 0, 800] }), render: () => ({ promise: failedRender.promise, cancel: vi.fn() }), getTextContent: source.text });
    await click(button("Next page")); await act(async () => failedRender.reject(new Error("Render failed")));
    await click(button("Retry preview"));
    await act(async () => pending.resolve({ items: [nativeItem("Signature: ________")] }));
    expect(host.textContent).toContain("1 of 1 pages"); expect(host.querySelector("[data-suggested-field]")).toBeNull(); expect(changes).toHaveLength(0);
  });
});

describe("AvowFieldEditor continuous company packet", () => {
  it("prioritizes manual tools and keeps explicitly experimental analysis collapsed without changing fields", async () => {
    await mount({ companyWorkspace: true, suggestFields: true, fields: [baseField()] });
    const inspector = host.querySelector("aside")!;
    expect(inspector.textContent).toContain("Tools");
    const panel = inspector.querySelector('[aria-label="Document field suggestions"]')!;
    const disclosure = panel.parentElement!.closest("details") as HTMLDetailsElement;
    expect(disclosure.open).toBe(false);
    expect(disclosure.querySelector("summary")?.textContent).toBe("Analyze document (experimental)");
    expect(panel.textContent).toContain("All 2 pages · Review suggestions before applying.");
    expect(panel.textContent).not.toContain("Line-aware field suggestions");
    expect(panel.textContent).toContain("Nothing is added until you approve.");
    expect(button("Place Signature field").disabled).toBe(false);
    expect(props.fields).toEqual([baseField()]); expect(changes).toHaveLength(0);
  });
  it("leaves optional legacy suggestions uncollapsed and does not label native tools experimental", async () => {
    await mount({ suggestFields: true });
    expect(host.textContent).toContain("Suggest fields from this document?");
    expect(host.textContent).not.toContain("Analyze document (experimental)");
    expect(host.textContent).not.toContain("Manual placement is recommended.");
    expect(host.querySelector('[aria-label="Document field suggestions"]')?.closest("details")).toBeNull();
    expect(changes).toHaveLength(0);
  });
  function viewport() {
    const scroller = host.querySelector<HTMLDivElement>('[aria-label="Document scroll area"]')!;
    vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue({ ...rect, top: 200, bottom: 600, height: 400 });
    return scroller;
  }
  function positionPage(number: number, top: number, width = 600, height = 800) {
    vi.spyOn(page(number), "getBoundingClientRect").mockReturnValue({ ...rect, top, bottom: top + height, width, right: rect.left + width, height });
  }
  async function scroll(scroller: HTMLDivElement) { await act(async () => scroller.dispatchEvent(new Event("scroll", { bubbles: false }))); }

  it("shows all 250 ordered page shells and labels with no required Next control, using one private fetch and one PDF proxy", async () => {
    const source = pdf(250); mocks.load.mockResolvedValue(task(source));
    await mount({ companyWorkspace: true });
    expect([...host.querySelectorAll<HTMLElement>("[data-packet-page]")].map(item => Number(item.dataset.packetPage))).toEqual(Array.from({ length: 250 }, (_, index) => index + 1));
    expect(host.querySelectorAll('[role="application"]')).toHaveLength(250);
    expect(host.textContent).toContain("Page 250 of 250");
    expect(host.querySelector('[aria-label="Next page"]')).toBeNull();
    expect(host.querySelector('#avow-page')).toBeNull();
    expect(mocks.fetch).toHaveBeenCalledOnce(); expect(mocks.fetch.mock.calls[0][1].credentials).toBe("same-origin");
    expect(mocks.load).toHaveBeenCalledOnce();
    expect(source.getPage).toHaveBeenCalledWith(250);
    expect(changes).toHaveLength(0);
  });

  it("creates on the scrolled third page, then moves and resizes with that page's distinct rectangle", async () => {
    mocks.load.mockResolvedValue(task(pdf(3)));
    const untouched = { ...baseField(), required: false, label: "Original first page" };
    await mount({ companyWorkspace: true, fields: [untouched] });
    const scroller = viewport();
    positionPage(1, -1600); positionPage(2, -700); positionPage(3, 100, 400, 1000);
    await scroll(scroller);
    const inspector = host.querySelector("aside")!;
    await click(button("Place Signature field"));
    const created = changes.at(-1)![1];
    expect(created).toMatchObject({ page: 3, x: 40, y: 28.5, width: 20, height: 3, recipientId: signer.id });
    expect(page(3).querySelector(`[data-field-id="${created.id}"]`)).not.toBeNull();
    expect(page(1).querySelector(`[data-field-id="${created.id}"]`)).toBeNull();
    await drag(button("Signature field, Signer One"), [300, 450], [340, 550]);
    expect(changes.at(-1)![1]).toMatchObject({ page: 3, x: 50, y: 38.5 });
    await key(button("Signature field, Signer One"), "ArrowDown", true);
    await key(button("Resize Signature field bottom right"), "ArrowRight");
    expect(changes.at(-1)![1]).toMatchObject({ page: 3, x: 50, y: 43.5, width: 21 });
    expect(changes.at(-1)![0]).toEqual(untouched);
    expect(host.querySelector("aside")).toBe(inspector); expect(inspector.contains(button("Place Signature field"))).toBe(true);
    expectValid();
  });

  it("keeps selection and inspector editing across page scrolls and page reassignment", async () => {
    mocks.load.mockResolvedValue(task(pdf(3)));
    const third = { ...baseField(), id: "third", page: 3, label: "Third page" };
    await mount({ companyWorkspace: true, fields: [baseField(), third] });
    const scroller = viewport();
    await click(button("Third page, Signer One"));
    positionPage(1, 200); positionPage(2, 1100); positionPage(3, 2000);
    await scroll(scroller);
    expect((host.querySelector("#avow-inspector-label") as HTMLInputElement).value).toBe("Third page");
    await input("#avow-inspector-label", "Later signature");
    expect(changes.at(-1)![1]).toEqual({ ...third, label: "Later signature" });
    await input("#avow-position-page", "2");
    expect(page(2).querySelector('[data-field-id="third"]')).not.toBeNull();
    expect(page(3).querySelector('[data-field-id="third"]')).toBeNull();
    expect(host.querySelector("#avow-position-page")).not.toBeNull();
    await key(button("Later signature, Signer One"), "ArrowRight");
    expect(changes.at(-1)![1]).toMatchObject({ page: 2, x: 11 });
    await click(body());
    expect((host.querySelector("#avow-inspector-label") as HTMLInputElement).value).toBe("Signature");
    expectValid();
  });

  it("analyzes all three pages, prompts for apply versus manual, and preserves manual fields for either choice", async () => {
    const source = textPdf([nativeItem("Signature: ________", 60, 700, 360)], 3); mocks.load.mockResolvedValue(task(source.document));
    const manual = { ...baseField(), type: "text" as const, x: 80, label: "Manual original", required: false };
    await mount({ companyWorkspace: true, suggestFields: true, fields: [manual], recipients: [signer, signer2, copy] });
    await click(button("Analyze document")); await finishAnalysis();
    expect(source.text).toHaveBeenCalledTimes(3);
    const result = host.querySelector('[aria-label="Analysis result"]')!;
    expect(result.textContent).toContain("Apply suggested fields?");
    expect(result.contains(button("Apply suggested fields"))).toBe(true);
    expect(result.contains(button("Add manually"))).toBe(true);
    expect(button("Apply suggested fields").disabled).toBe(true);
    await click(button("Add manually"));
    expect(changes).toHaveLength(0); expect(props.fields).toEqual([manual]);
    expect(host.querySelector('[data-suggested-field]')).toBeNull();
    await click(button("Analyze document")); await finishAnalysis();
    for (let index = 1; index <= 3; index++) await assignSuggestion(index, signer2.id);
    await click(button("Apply suggested fields"));
    expect(changes.at(-1)![0]).toEqual(manual);
    expect(changes.at(-1)!.slice(1).map(field => field.page)).toEqual([1, 2, 3]);
    expect(changes.at(-1)!.slice(1).every(field => field.recipientId === signer2.id)).toBe(true);
    expect(mocks.fetch).toHaveBeenCalledOnce(); expect(mocks.load).toHaveBeenCalledOnce(); expectValid();
  });

  it.each(["empty", "error"])("visibly offers Add manually with a truthful %s analysis reason", async kind => {
    const source = textPdf([], 3);
    if (kind === "error") source.text.mockRejectedValue(new Error("synthetic text failure"));
    mocks.load.mockResolvedValue(task(source.document));
    await mount({ companyWorkspace: true, suggestFields: true, fields: [baseField()] });
    await click(button("Analyze document")); await finishAnalysis();
    expect(host.querySelector('[aria-label="Analysis result"]')?.textContent).toContain(kind === "error" ? "could not be analyzed reliably" : "No new reliable labeled blank lines found");
    expect(button("Add manually").disabled).toBe(false);
    expect(host.textContent).not.toContain("all areas discovered");
    await click(button("Add manually")); expect(props.fields).toEqual([baseField()]); expect(changes).toHaveLength(0);
  });

  it("cancels a later-page move when scroll or signer identity makes its snapshot stale", async () => {
    mocks.load.mockResolvedValue(task(pdf(3)));
    const third = { ...baseField(), page: 3, label: "Third" };
    await mount({ companyWorkspace: true, fields: [third] });
    positionPage(3, 200, 400, 1000);
    const target = body("Third");
    await pointer(target, "pointerdown", 220, 312); await pointer(target, "pointermove", 260, 412);
    await render({ recipients: [{ ...signer, email: "updated@example.com" }, copy] });
    await pointer(target, "pointerup", 260, 412); expect(changes).toHaveLength(0);
    const scroller = viewport();
    await pointer(body("Third"), "pointerdown", 220, 312, 2); await pointer(body("Third"), "pointermove", 260, 412, 2);
    await scroll(scroller); await pointer(body("Third"), "pointerup", 260, 412, 2);
    expect(changes).toHaveLength(0); expect(props.fields).toEqual([third]);
  });
});

function drawnLinePdf(items: unknown[], lines: [number, number, number][], operatorPromise?: Promise<unknown>) {
  const source = textPdf(items);
  const operators = { fnArray: [91], argsArray: [[20, [new Float32Array(lines.flatMap(([left, right, y]) => [0, left, 800 - y, 1, right, 800 - y]))], [0, 0, 600, 800]]] };
  const drawing = vi.fn(() => operatorPromise ?? Promise.resolve(operators));
  source.document.getPage.mockImplementation(async () => ({
    getViewport: () => ({ width: 600, height: 800, rotation: 0, transform: [1, 0, 0, -1, 0, 800] }),
    render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }), getTextContent: source.text, getOperatorList: drawing,
  }));
  return { ...source, drawing, operators };
}

describe("AvowFieldEditor V3 evidence and optionality", () => {
  it("shows line-bound required and optional candidates and persists only approved native fields", async () => {
    const source = drawnLinePdf([nativeItem("Signature:", 60, 700, 70), nativeItem("Initials (optional)", 60, 600, 100)], [[60, 360, 132], [60, 180, 232]]);
    mocks.load.mockResolvedValue(task(source.document));
    const manual = { ...baseField(), page: 2, label: "Preserve manual", required: false };
    await mount({ companyWorkspace: true, suggestFields: true, fields: [manual] });
    await click(button("Analyze document")); await finishAnalysis();
    const result = host.querySelector('[aria-label="Analysis result"]')!;
    expect(result.textContent).toContain("2 line-aligned, 0 approximate");
    expect(result.textContent).toContain("Signature · Page 1 · Required");
    expect(result.textContent).toContain("Initials · Page 1 · Optional");
    expect(result.textContent).toContain("Line-aligned");
    expect(changes).toHaveLength(0);
    const candidates = [...host.querySelectorAll<HTMLElement>("[data-suggested-field]")];
    expect(candidates).toHaveLength(2);
    expect(parseFloat(candidates[0].style.left)).toBeCloseTo(10);
    expect(parseFloat(candidates[0].style.width)).toBeCloseTo(30);
    expect((parseFloat(candidates[0].style.top) + parseFloat(candidates[0].style.height)) * 8).toBeCloseTo(132);
    await click(button("Apply suggested fields"));
    expect(changes).toHaveLength(1); expect(changes[0][0]).toEqual(manual);
    expect(changes[0].slice(1).map(field => [field.type, field.required])).toEqual([["signature", true], ["initials", false]]);
    for (const field of changes[0]) {
      expect(field).not.toHaveProperty("placement"); expect(field).not.toHaveProperty("included");
      expect(Object.keys(field).sort()).toEqual(["id", "recipientId", "type", "page", "x", "y", "width", "height", "required", "label"].sort());
    }
    expect(source.drawing).toHaveBeenCalledOnce(); expect(mocks.fetch).toHaveBeenCalledOnce(); expectValid();
  });
  it("distinguishes approximate text-only positions from drawn-line matches before approval", async () => {
    const source = drawnLinePdf([nativeItem("Signature:", 60, 700, 70), nativeItem("Initials (optional): ________", 60, 500, 240)], [[60, 360, 132]]);
    mocks.load.mockResolvedValue(task(source.document));
    await mount({ suggestFields: true }); await click(button("Analyze document")); await finishAnalysis();
    const result = host.querySelector('[aria-label="Analysis result"]')!;
    expect(result.textContent).toContain("1 line-aligned, 1 approximate");
    expect(result.textContent).toContain("Line-aligned"); expect(result.textContent).toContain("Approximate");
    expect(result.textContent).toContain("Initials · Page 1 · Optional"); expect(changes).toHaveLength(0);
    await click(button("Add manually")); expect(changes).toHaveLength(0);
    expect(host.querySelector("[data-suggested-field]")).toBeNull();
  });
  it("warns when drawing inspection fails and does not label text fallback line-aligned", async () => {
    const source = drawnLinePdf([nativeItem("Signature: ________")], []);
    source.drawing.mockRejectedValue(new Error("Drawing inspection unavailable"));
    mocks.load.mockResolvedValue(task(source.document));
    await mount({ suggestFields: true }); await click(button("Analyze document")); await finishAnalysis();
    const result = host.querySelector('[aria-label="Analysis result"]')!;
    expect(result.textContent).toContain("0 line-aligned, 1 approximate");
    expect(result.textContent).toContain("Drawn-line geometry could not be confirmed on 1 page");
    expect(result.textContent).toContain("Approximate"); expect(changes).toHaveLength(0);
  });
  it.each(["manual", "identity"])("ignores late drawing results after a %s boundary", async boundary => {
    const pending = deferred<unknown>();
    const source = drawnLinePdf([nativeItem("Signature:", 60, 700, 70)], [[60, 360, 132]], pending.promise);
    mocks.load.mockResolvedValue(task(source.document));
    await mount({ suggestFields: true }); await click(button("Analyze document"));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    expect(source.drawing).toHaveBeenCalledOnce();
    if (boundary === "manual") await click(button("Add manually"));
    else await render({ recipients: [{ ...signer, email: "changed@example.com" }, copy] });
    await act(async () => pending.resolve(source.operators));
    expect(changes).toHaveLength(0); expect(host.querySelector("[data-suggested-field]")).toBeNull();
    expect(host.querySelector('[aria-label="Signer for suggestion 1"]')).toBeNull();
  });
});


function physicalPdf(sizes: Array<{ width: number; height: number }> = [{ width: 600, height: 800 }], textItems: unknown[] = []) {
  return {
    numPages: sizes.length,
    getPage: vi.fn(async (number: number) => {
      const size = sizes[number - 1];
      return {
        // Deliberately offset crop and enlarged display viewport: native uses
        // the crop dimensions, not MediaBox, CSS pixels, rotation or UserUnit.
        view: [40, 50, 40 + size.width, 50 + size.height], userUnit: 2,
        getViewport: ({ scale = 1 }: { scale?: number } = {}) => ({ width: size.width * scale * 2, height: size.height * scale * 2, rotation: 0, transform: [2 * scale, 0, 0, -2 * scale, -80 * scale, (100 + size.height * 2) * scale] }),
        render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
        getTextContent: vi.fn(async () => ({ items: textItems })),
      };
    }),
  };
}

describe("company physical signature sizing and explicit repair", () => {
  it.each([{ width: 612, height: 792 }, { width: 595.28, height: 841.89 }, { width: 300, height: 200 }])("creates 120 × 24-point signatures on actual $width × $height crop, not viewport or fixed percentages", async size => {
    mocks.load.mockResolvedValue(task(physicalPdf([size]) as never));
    await mount({ companyWorkspace: true }); await click(button("Place Signature field"));
    expect(changes).toHaveLength(1);
    const field = changes[0][0];
    expect(field.width * size.width / 100).toBeCloseTo(120, 8);
    expect(field.height * size.height / 100).toBeCloseTo(24, 8);
    expect(getAvowSignatureSizeIssue(field, size)).toBeNull();
    expect(field.x + field.width).toBeLessThanOrEqual(100);
    expect(field.y + field.height).toBeLessThanOrEqual(100);
    expectValid();
  });
  it("explains a crop too small to hold the minimum without adding or clipping a field", async () => {
    mocks.load.mockResolvedValue(task(physicalPdf([{ width: 59.99, height: 200 }]) as never));
    await mount({ companyWorkspace: true }); await click(button("Place Signature field"));
    expect(changes).toHaveLength(0); expect(host.textContent).toContain("page is too small"); expect(host.textContent).toContain("new source");
  });
  it.each(["top left", "top right", "bottom left", "bottom right"])("keeps pointer and keyboard %s resizing above actual minimum", async corner => {
    const size = { width: 600, height: 800 };
    const field = { ...baseField(), x: 30, y: 30, width: 35, height: 8 };
    mocks.load.mockResolvedValue(task(physicalPdf([size]) as never));
    await mount({ companyWorkspace: true, fields: [field] }); await click(body());
    const handle = button(`Resize Signature ${corner}`);
    await drag(handle, [300, 500], [corner.endsWith("left") ? 10000 : -10000, corner.startsWith("top") ? 10000 : -10000]);
    expect(getAvowSignatureSizeIssue(props.fields[0], size)).toBeNull();
    const dragged = { ...props.fields[0] };
    expect(dragged.width * size.width / 100).toBeCloseTo(60, 6);
    expect(dragged.height * size.height / 100).toBeCloseTo(12, 6);
    await key(handle, corner.endsWith("left") ? "ArrowRight" : "ArrowLeft", true);
    await key(handle, corner.startsWith("top") ? "ArrowDown" : "ArrowUp", true);
    expect(getAvowSignatureSizeIssue(props.fields[0], size)).toBeNull(); expectValid();
  });
  it("clamps precise dimensions but keeps an impossible anchored box unchanged with reposition help", async () => {
    const size = { width: 600, height: 800 };
    mocks.load.mockResolvedValue(task(physicalPdf([size]) as never));
    await mount({ companyWorkspace: true, fields: [{ ...baseField(), width: 30, height: 5 }] }); await click(body());
    await input("#avow-width", "1"); await input("#avow-height", "0.5");
    expect(getAvowSignatureSizeIssue(props.fields[0], size)).toBeNull();
    expect(props.fields[0].width * size.width / 100).toBeCloseTo(60, 6);
    expect(props.fields[0].height * size.height / 100).toBeCloseTo(12, 6);
    const invalid = { ...baseField(), x: 95, width: 4, height: 1 };
    await render({ fields: [invalid] }); await input("#avow-width", "1");
    expect(props.fields).toEqual([invalid]); expect(host.textContent).toContain("Move the signature into clear space");
  });
  it("retains existing invalid geometry on load, identifies its page, and repairs only after explicit enlargement", async () => {
    const size = { width: 600, height: 800 };
    const original = { ...baseField(), width: 20, height: 1, y: 40, required: false };
    const states: AvowFieldSizeValidation[] = [];
    mocks.load.mockResolvedValue(task(physicalPdf([size]) as never));
    await mount({ companyWorkspace: true, fields: [original], onSizeValidation: state => states.push(state) });
    expect(changes).toHaveLength(0); expect(props.fields).toEqual([original]);
    expect(states.at(-1)).toMatchObject({ src: props.src, fieldsKey: JSON.stringify([original]), pending: false, issues: [{ fieldId: original.id, page: 1 }] });
    expect(host.querySelector('[aria-label="Signature size issues"]')?.textContent).toContain("Page 1");
    await click(body()); await click(button("Enlarge signature field"));
    const repaired = props.fields[0];
    expect(changes).toHaveLength(1); expect(getAvowSignatureSizeIssue(repaired, size)).toBeNull();
    expect(repaired.width).toBe(original.width);
    expect(repaired.x).toBe(original.x); expect(repaired.y + repaired.height).toBeCloseTo(original.y + original.height);
    expect(repaired.required).toBe(false); expect(repaired.recipientId).toBe(original.recipientId); expect(repaired.label).toBe(original.label);
    expect(states.at(-1)?.issues).toEqual([]);
  });
  it("refuses explicit repair through a neighboring field, retains all inputs and explains repositioning", async () => {
    const original = { ...baseField(), width: 20, height: 1, y: 40 };
    const neighbor = { ...baseField(), id: "neighbor", type: "text" as const, label: "Nearby text", x: 15, y: 39.3, width: 10, height: 0.5 };
    mocks.load.mockResolvedValue(task(physicalPdf() as never));
    await mount({ companyWorkspace: true, fields: [original, neighbor] }); await click(body()); await click(button("Enlarge signature field"));
    expect(changes).toHaveLength(0); expect(props.fields).toEqual([original, neighbor]);
    expect(host.textContent).toContain("not enough clear space"); expect(host.textContent).toContain("Nothing was changed");
  });
  it("checks nearby native printed text before repair rather than silently enlarging through it", async () => {
    const original = { ...baseField(), x: 10, y: 40, width: 20, height: 1 };
    // Raw text at x=130 maps to x=15% of the offset crop and occupies
    // the newly added height. Compact repair no longer requires extra width.
    mocks.load.mockResolvedValue(task(physicalPdf(undefined, [{ str: "Occupied", width: 40, height: 10, transform: [10, 0, 0, 10, 130, 524] }]) as never));
    await mount({ companyWorkspace: true, fields: [original] }); await click(body()); await click(button("Enlarge signature field"));
    expect(changes).toHaveLength(0); expect(host.textContent).toContain("not enough clear space");
  });
  it("does not silently resize on type change, and offers explicit repair for a newly typed signature", async () => {
    const original = { ...baseField(), type: "text" as const, width: 5, height: 1 };
    mocks.load.mockResolvedValue(task(physicalPdf() as never));
    await mount({ companyWorkspace: true, fields: [original] }); await click(body()); await select("#avow-inspector-type", "signature");
    expect(props.fields[0]).toEqual({ ...original, type: "signature" });
    expect(button("Enlarge signature field")).toBeTruthy();
    await click(button("Enlarge signature field")); expect(getAvowSignatureSizeIssue(props.fields[0], { width: 600, height: 800 })).toBeNull();
  });
  it("validates unrendered later signature pages from their own crop and reports fresh field keys without emitting edits", async () => {
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe(target: HTMLElement) { this.callback([{ isIntersecting: target.dataset.packetPage === "1" }]); }
      disconnect() {}
    });
    const later = { ...baseField(), page: 3, width: 30, height: 2.99 };
    const states: AvowFieldSizeValidation[] = [];
    const source = physicalPdf([{ width: 612, height: 792 }, { width: 612, height: 792 }, { width: 300, height: 400 }]);
    mocks.load.mockResolvedValue(task(source as never));
    await mount({ companyWorkspace: true, fields: [later], onSizeValidation: state => states.push(state) });
    expect(page(3).dataset.pageReady).toBeUndefined();
    expect(states.at(-1)).toMatchObject({ pending: false, fieldsKey: JSON.stringify([later]), issues: [{ fieldId: later.id, page: 3 }] });
    expect(source.getPage).toHaveBeenCalledWith(3); expect(changes).toHaveLength(0);
    await render({ fields: [{ ...later, width: 60, height: 5 }] });
    expect(states.at(-1)).toMatchObject({ pending: false, fieldsKey: JSON.stringify(props.fields), issues: [] });
  });
  it("does not publish stale dimensions or callbacks after source replacement", async () => {
    const late = deferred<any>();
    const old = physicalPdf(); old.getPage.mockReturnValue(late.promise);
    const states: AvowFieldSizeValidation[] = [];
    mocks.load.mockResolvedValueOnce(task(old as never)).mockResolvedValueOnce(task(physicalPdf([{ width: 300, height: 400 }]) as never));
    await mount({ companyWorkspace: true, fields: [{ ...baseField(), width: 30, height: 2.99 }], onSizeValidation: state => states.push(state) });
    expect(states.at(-1)?.pending).toBe(true);
    await render({ src: "blob:replacement" });
    expect(states.at(-1)).toMatchObject({ src: "blob:replacement", pending: false, issues: [{ fieldId: "existing", page: 1 }] });
    const count = states.length;
    const stalePage = await physicalPdf([{ width: 1000, height: 1000 }]).getPage(1);
    await act(async () => late.resolve(stalePage));
    expect(states).toHaveLength(count); expect(changes).toHaveLength(0);
  });
  it("checks the untouched actual Practice analyzed signature against the native minimum before and after approval", async () => {
    const source = {
      numPages: 1,
      getPage: vi.fn(async () => ({ view: [0, 0, 612, 792], getViewport: () => practice.viewport, getTextContent: async () => ({ items: practice.items }), getOperatorList: async () => practice.operators, render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }) })),
    };
    mocks.load.mockResolvedValue(task(source as never));
    await mount({ companyWorkspace: true, suggestFields: true }); await click(button("Analyze document")); await finishAnalysis();
    expect(button("Apply suggested fields").disabled).toBe(false); expect(changes).toHaveLength(0);
    const before = [...host.querySelectorAll<HTMLElement>("[data-suggested-field]")].find(element => element.textContent?.includes("Signature"))!;
    expect(parseFloat(before.style.left) * 612 / 100).toBeCloseTo(54);
    expect(parseFloat(before.style.width) * 612 / 100).toBeCloseTo(180);
    expect(parseFloat(before.style.height) * 792 / 100).toBeCloseTo(22);
    await click(button("Apply suggested fields"));
    const signature = props.fields.find(field => field.type === "signature")!;
    expect(signature.width * 612 / 100).toBeCloseTo(180);
    expect(getAvowSignatureSizeIssue(signature, { width: 612, height: 792 })).toBeNull();
    expect((signature.y + signature.height) * 792 / 100).toBeCloseTo(401.02255, 5);
    expect(props.fields.find(field => field.type === "initials")?.required).toBe(false);
    expect(signature).not.toHaveProperty("placement"); expect(signature).not.toHaveProperty("sizeIssue");
  });
  it("visibly blocks approval of a too-short suggestion instead of silently widening a real line", async () => {
    const source = textPdf([nativeItem("Signature:", 60, 700, 70)]);
    source.document.getPage.mockImplementation(async () => ({ getViewport: () => ({ width: 600, height: 800, rotation: 0, transform: [1, 0, 0, -1, 0, 800] }), getTextContent: source.text, getOperatorList: async () => ({ fnArray: [2, 91], argsArray: [[0.7], [20, [[0, 145, 700, 1, 204.99, 700]], [145, 700, 204.99, 700]]] }), render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }) }));
    mocks.load.mockResolvedValue(task(source.document));
    await mount({ companyWorkspace: true, suggestFields: true }); await click(button("Analyze document")); await finishAnalysis();
    expect(host.textContent).toContain("blank area is too small"); expect(button("Apply suggested fields").disabled).toBe(true);
    await click(button("Apply suggested fields")); expect(changes).toHaveLength(0);
    expect(button("Add manually").disabled).toBe(false);
  });
});


describe("signature enlargement async safety", () => {
  it.each(["source", "fields", "recipient", "disabled", "unmount"])("discards a pending explicit repair across a %s change", async boundary => {
    const source = physicalPdf();
    const original = { ...baseField(), width: 30, height: 1 };
    mocks.load.mockResolvedValueOnce(task(source as never)).mockResolvedValue(task(physicalPdf() as never));
    await mount({ companyWorkspace: true, fields: [original] }); await click(body());
    const waiting = deferred<any>();
    const originalPage = await source.getPage(1);
    source.getPage.mockReturnValueOnce(waiting.promise);
    await click(button("Enlarge signature field"));
    expect(host.textContent).toContain("Checking clear space");
    if (boundary === "source") await render({ src: "blob:new-source" });
    if (boundary === "fields") await render({ fields: [{ ...original, label: "New field wording" }] });
    if (boundary === "recipient") await render({ recipients: [{ ...signer, email: "new@example.com" }] });
    if (boundary === "disabled") await render({ disabled: true });
    if (boundary === "unmount") { await act(async () => root.unmount()); unmounted = true; }
    await act(async () => waiting.resolve(originalPage));
    expect(changes).toHaveLength(0);
  });
  it("leaves a shallow field unchanged when native layout inspection fails and gives manual recovery", async () => {
    const source = physicalPdf();
    const original = { ...baseField(), width: 30, height: 1 };
    mocks.load.mockResolvedValue(task(source as never));
    await mount({ companyWorkspace: true, fields: [original] }); await click(body());
    const bad = await source.getPage(1);
    bad.getTextContent.mockRejectedValueOnce(new Error("Unavailable native text"));
    source.getPage.mockResolvedValueOnce(bad);
    await click(button("Enlarge signature field"));
    expect(changes).toHaveLength(0); expect(props.fields).toEqual([original]);
    expect(host.textContent).toContain("nearby PDF layout could not be checked safely");
    expect(host.textContent).toContain("new source");
  });
  it("blocks enlargement through another drawn rule while excluding the existing baseline", async () => {
    const source = physicalPdf();
    const original = { ...baseField(), x: 10, y: 40, width: 30, height: 1 };
    mocks.load.mockResolvedValue(task(source as never));
    await mount({ companyWorkspace: true, fields: [original] }); await click(body());
    const originalPage = await source.getPage(1);
    const withRules = { ...originalPage, getOperatorList: async () => ({ fnArray: [2, 91], argsArray: [[0.7], [20, [[0, 100, 532, 1, 280, 532]], [100, 532, 280, 532]]] }) };
    source.getPage.mockResolvedValueOnce(withRules);
    await click(button("Enlarge signature field"));
    expect(changes).toHaveLength(0); expect(host.textContent).toContain("not enough clear space");
  });
});

describe("compact signature default and persisted-field preservation", () => {
  it("uses actual later-page unscaled bounds for a new 120 × 24-point signature", async () => {
    const sizes = [{ width: 612, height: 792 }, { width: 595.28, height: 841.89 }, { width: 275.125, height: 405.875 }];
    mocks.load.mockResolvedValue(task(physicalPdf(sizes) as never));
    const stored = { ...baseField(), width: 504 / 612 * 100, height: 22 / 792 * 100, required: false };
    await mount({ companyWorkspace: true, fields: [stored], recipients: [signer, signer2] });
    const scroller = host.querySelector('[aria-label="Document scroll area"]')!;
    vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue({ ...rect, height: 400, bottom: 600 });
    for (let number = 1; number <= 3; number++) {
      const top = number === 3 ? 200 : -number * 1000;
      vi.spyOn(page(number), "getBoundingClientRect").mockReturnValue({ ...rect, top, bottom: top + rect.height });
    }
    await act(async () => scroller.dispatchEvent(new Event("scroll", { bubbles: false })));
    await select("#avow-recipient", signer2.id);
    await click(button("Place Signature field"));
    expect(props.fields[0]).toEqual(stored);
    const created = props.fields[1];
    expect(created).toMatchObject({ page: 3, recipientId: signer2.id, required: true });
    expect(created.width * sizes[2].width / 100).toBeCloseTo(120, 8);
    expect(created.height * sizes[2].height / 100).toBeCloseTo(24, 8);
    expect(getAvowSignatureSizeIssue(created, sizes[2])).toBeNull();
    expect(mocks.fetch).toHaveBeenCalledOnce(); expectValid();
  });
  it.each([{ width: 80, height: 20 }, { width: 60, height: 12 }])("fits a valid small $width × $height crop without an oversized default", async size => {
    mocks.load.mockResolvedValue(task(physicalPdf([size]) as never));
    await mount({ companyWorkspace: true }); await click(button("Place Signature field"));
    expect(props.fields).toHaveLength(1);
    expect(props.fields[0]).toMatchObject({ x: 0, y: 0, width: 100, height: 100 });
    expect(getAvowSignatureSizeIssue(props.fields[0], size)).toBeNull(); expectValid();
  });
  it("does not silently shrink, move or reassign a placed full-line signature on load or source revalidation", async () => {
    const field = { ...baseField(), x: 54 / 612 * 100, y: (401.02255 - 22) / 792 * 100, width: 504 / 612 * 100, height: 22 / 792 * 100, required: false, recipientId: signer2.id };
    const states: AvowFieldSizeValidation[] = [];
    mocks.load.mockResolvedValue(task(physicalPdf([{ width: 612, height: 792 }]) as never));
    await mount({ companyWorkspace: true, fields: [field], recipients: [signer, signer2], onSizeValidation: state => states.push(state) });
    expect(changes).toHaveLength(0); expect(props.fields).toEqual([field]);
    await click(button("Signature, Signer Two"));
    expect(host.querySelector("aside")?.textContent).toContain("Signature only · Identity details in the completion certificate.");
    await render({ src: "blob:new-exact-preview" });
    expect(states.at(-1)).toMatchObject({ src: "blob:new-exact-preview", pending: false, issues: [] });
    expect(changes).toHaveLength(0); expect(props.fields).toEqual([field]);
    expect(props.recipients).toEqual([signer, signer2]);
  });
});


describe("optional shared new-field signer selection", () => {
  it("uses the controlled signer only for new fields and preserves all existing assignments", async () => {
    const existing = baseField();
    const selected = vi.fn();
    await mount({ recipients: [signer, signer2, copy], fields: [existing], selectedRecipientId: signer2.id, onSelectedRecipientChange: selected });
    expect(host.querySelector<HTMLSelectElement>("#avow-recipient")?.value).toBe(signer2.id);
    await click(button("Place Initials field")); await click(page(), 250, 450);
    expect(props.fields[0]).toEqual(existing);
    expect(props.fields[1]).toMatchObject({ type: "initials", recipientId: signer2.id });
    await select("#avow-recipient", signer.id);
    expect(selected).toHaveBeenCalledWith(signer.id);
    expect(host.querySelector<HTMLSelectElement>("#avow-recipient")?.value).toBe(signer2.id);
    await render({ selectedRecipientId: signer.id });
    expect(host.querySelector<HTMLSelectElement>("#avow-recipient")?.value).toBe(signer.id);
    expect(props.fields[0]).toEqual(existing);
    expect(props.fields[1].recipientId).toBe(signer2.id);
  });

  it("retires a pending placement when the sidebar changes signer before release", async () => {
    await mount({ recipients: [signer, signer2], selectedRecipientId: signer.id });
    const palette = button("Place Initials field");
    await pointer(palette, "pointerdown", 40, 50, 20);
    await pointer(palette, "pointermove", 300, 500, 20);
    expect(host.querySelector("[data-placement-preview]")).not.toBeNull();
    await render({ selectedRecipientId: signer2.id });
    expect(host.querySelector("[data-placement-preview]")).toBeNull();
    await pointer(palette, "pointerup", 300, 500, 20);
    expect(changes).toHaveLength(0);
    expect(palette.releasePointerCapture).toHaveBeenCalledWith(20);
  });

  it("falls back by valid stable signer ID after removal or a change to copy-only, never reassigning existing fields", async () => {
    const existing = baseField();
    await mount({ recipients: [signer, signer2, copy], fields: [existing], selectedRecipientId: signer2.id });
    await render({ recipients: [signer, { ...signer2, role: "cc" }, copy] });
    expect(host.querySelector<HTMLSelectElement>("#avow-recipient")?.value).toBe(signer.id);
    expect(changes).toHaveLength(0);
    await click(button("Place Initials field")); await click(page(), 250, 450);
    expect(props.fields[0]).toEqual(existing);
    expect(props.fields[1].recipientId).toBe(signer.id);
    await render({ recipients: [copy], fields: [] });
    expect(host.querySelector<HTMLSelectElement>("#avow-recipient")?.value).toBe("");
    expect(button("Place Initials field").disabled).toBe(true);
  });

  it("retains local selection for callers supplying only an optional change observer", async () => {
    const selected = vi.fn();
    await mount({ recipients: [signer, signer2], onSelectedRecipientChange: selected });
    await select("#avow-recipient", signer2.id);
    expect(selected).toHaveBeenCalledWith(signer2.id);
    expect(host.querySelector<HTMLSelectElement>("#avow-recipient")?.value).toBe(signer2.id);
    await click(button("Place Initials field")); await click(page(), 250, 450);
    expect(props.fields[0].recipientId).toBe(signer2.id);
  });
});


describe("field editor private artifact byte integration", () => {
  it("assembles same-origin native artifact ranges before PDF parsing without changing saved fields", async () => {
    const chunk = AVOW_ARTIFACT_RANGE_BYTES;
    const total = chunk + 16;
    const first = new Uint8Array(chunk); first[0] = 37;
    const last = new Uint8Array(16); last[15] = 70;
    mocks.fetch.mockReset();
    mocks.fetch.mockResolvedValueOnce({ ok: true, status: 206, headers: new Headers({ "content-range": `bytes 0-${chunk - 1}/${total}`, etag: '"frozen"' }), arrayBuffer: async () => first.buffer });
    mocks.fetch.mockResolvedValueOnce({ ok: true, status: 206, headers: new Headers({ "content-range": `bytes ${chunk}-${total - 1}/${total}`, etag: '"frozen"' }), arrayBuffer: async () => last.buffer });
    const existing = baseField();
    await mount({ src: "/api/avowprint/artifacts/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", fields: [existing] });
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    const requests = mocks.fetch.mock.calls.map(call => call[1] as RequestInit);
    expect(new Headers(requests[0].headers).get("Range")).toBe(`bytes=0-${chunk - 1}`);
    expect(new Headers(requests[1].headers).get("Range")).toBe(`bytes=${chunk}-${total - 1}`);
    expect(requests.every(request => request.credentials === "same-origin" && request.signal instanceof AbortSignal)).toBe(true);
    const parsed = mocks.load.mock.calls[0][0] as Uint8Array;
    expect(parsed.byteLength).toBe(total); expect(parsed[0]).toBe(37); expect(parsed[total - 1]).toBe(70);
    expect(props.fields).toEqual([existing]); expect(changes).toHaveLength(0);
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
});
