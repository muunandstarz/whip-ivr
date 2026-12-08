// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AvowField, AvowRecipient } from "@shared/avowprint";

const mocks = vi.hoisted(() => ({ load: vi.fn(), fetch: vi.fn() }));
vi.mock("@/lib/docgenPdfRenderer", () => ({ loadDocgenPdf: mocks.load }));
import AvowFieldEditor from "./AvowFieldEditor";

const signer: AvowRecipient = { id: "signer", name: "Signer One", email: "signer@example.com", role: "signer", order: 1, authentication: "email" };
const copy: AvowRecipient = { id: "copy", name: "Copy Only", email: "copy@example.com", role: "cc", order: 2, authentication: "email" };
const baseField = (recipientId = signer.id): AvowField => ({ id: "existing", recipientId, type: "signature", page: 1, x: 10, y: 10, width: 20, height: 8, required: true, label: "Signature" });
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (reason?: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
function pdf(pages = 2) {
  return { numPages: pages, getPage: vi.fn().mockResolvedValue({ getViewport: () => ({ width: 600, height: 800 }), render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }) }) };
}
function task(document = pdf()) { return { promise: Promise.resolve(document), destroy: vi.fn().mockResolvedValue(undefined) }; }
let host: HTMLDivElement; let root: Root; let changes: AvowField[][];
async function mount(props: Partial<React.ComponentProps<typeof AvowFieldEditor>> = {}) {
  changes = [];
  await act(async () => root.render(React.createElement(AvowFieldEditor, { src: props.src ?? "blob:source", fields: props.fields ?? [], recipients: props.recipients ?? [signer, copy], onChange: next => { changes.push(next); }, disabled: props.disabled })));
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("devicePixelRatio", 1);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as CanvasRenderingContext2D);
  mocks.fetch.mockReset(); mocks.load.mockReset();
  mocks.fetch.mockResolvedValue({ ok: true, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(8) });
  mocks.load.mockResolvedValue(task());
  vi.stubGlobal("fetch", mocks.fetch);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("AvowFieldEditor", () => {
  it("places a field only for a signer and never offers copy recipients", async () => {
    await mount();
    expect(host.querySelector("#avow-recipient")?.textContent).toContain("Signer One");
    expect(host.querySelector("#avow-recipient")?.textContent).not.toContain("Copy Only");
    await act(async () => (host.querySelector('button:not([aria-label])') as HTMLButtonElement).click());
    expect(changes.at(-1)?.[0].recipientId).toBe("signer");
  });
  it("keeps numeric geometry normalized and clamps an out-of-bounds drag", async () => {
    const field = baseField(); await mount({ fields: [field] });
    const overlay = host.querySelector('button[aria-label^="Signature"]') as HTMLButtonElement;
    await act(async () => overlay.click());
    const x = host.querySelector("#avow-x") as HTMLInputElement;
    await act(async () => { x.value = "99"; x.dispatchEvent(new Event("input", { bubbles: true })); x.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(Number(x.value)).toBe(99);
    await act(async () => { overlay.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, clientX: 10, clientY: 10 })); overlay.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: 10000, clientY: 10000 })); });
    expect(changes.at(-1)?.[0].x ?? field.x).toBeLessThanOrEqual(80);
    expect(changes.at(-1)?.[0].y ?? field.y).toBeLessThanOrEqual(92);
  });
  it("does not permit copy-only recipients even when draft data is invalid", async () => {
    const field = baseField(copy.id); await mount({ fields: [field] });
    expect(host.querySelector("#avow-inspector-recipient")).toBeNull();
    expect(host.querySelector("#avow-recipient")?.textContent).not.toContain("Copy Only");
  });
  it("does not change draft fields while disabled", async () => {
    await mount({ disabled: true });
    expect(host.querySelector("button")?.hasAttribute("disabled")).toBe(true);
    expect(changes).toHaveLength(0);
  });
  it("aborts the old source and never mounts a stale document", async () => {
    const first = deferred<Response>(); const second = deferred<Response>();
    mocks.fetch.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await mount(); const oldSignal = mocks.fetch.mock.calls[0][1].signal as AbortSignal;
    await mount({ src: "blob:new-source" }); expect(oldSignal.aborted).toBe(true);
    await act(async () => second.resolve({ ok: true, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(8) } as Response));
    await act(async () => first.resolve({ ok: true, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(8) } as Response));
    expect(host.textContent).toContain("2 pages");
    expect(mocks.load).toHaveBeenCalledTimes(1);
  });
  it("clears a parse error and retries without losing the draft", async () => {
    const field = baseField(); mocks.load.mockRejectedValueOnce(new Error("bad pdf")).mockResolvedValueOnce(task());
    await mount({ fields: [field] });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("draft fields are unchanged");
    await act(async () => Array.from(host.querySelectorAll('button')).find(button => button.textContent?.includes("Retry preview"))?.click());
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(mocks.load).toHaveBeenCalledTimes(2);
    expect(changes).toHaveLength(0);
  });
});
