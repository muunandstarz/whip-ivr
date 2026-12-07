// @vitest-environment happy-dom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { useDocgenPdfUrl } from "@/hooks/useDocgenPdfUrl";
const mocks = vi.hoisted(() => ({ load: vi.fn(), fetch: vi.fn() }));
vi.mock("@/lib/docgenPdfRenderer", () => ({ loadDocgenPdf: mocks.load }));
import DocgenPdfPreview from "./DocgenPdfPreview";
let host: HTMLDivElement; let root: Root;
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (reason?: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
function pdf(pages = 3) { return { numPages: pages, getPage: vi.fn() }; }
function loading(document = pdf()) { return { promise: Promise.resolve(document), destroy: vi.fn().mockResolvedValue(undefined) }; }
async function mount(src = "blob:fictional", allowDownload = true) { await act(async () => root.render(React.createElement(DocgenPdfPreview, { src, title: "Fictional PDF", allowDownload, className: "h-[600px]" }))); }
beforeEach(() => {
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  mocks.load.mockReset(); mocks.fetch.mockReset();
  mocks.fetch.mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
  mocks.load.mockResolvedValue(loading()); vi.stubGlobal("fetch", mocks.fetch);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe("same-app PDF preview lifecycle", () => {
  it("shows real loading state, then multipage groups without native PDF elements", async () => {
    const request = deferred<any>(); mocks.fetch.mockReturnValue(request.promise);
    await mount(); expect(host.textContent).toContain("Loading PDF preview");
    await act(async () => request.resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
    expect(host.querySelectorAll("[data-pdf-page]")).toHaveLength(3);
    expect(host.textContent).toContain("3 pages");
    expect(host.querySelector("iframe, embed, object")).toBeNull();
    expect(mocks.fetch.mock.calls[0][1].credentials).toBe("same-origin");
    expect(host.querySelector<HTMLAnchorElement>('a[download]')!.href).toBe("blob:fictional");
  });
  it("provides error, retry and original-byte download fallback without logging private URLs", async () => {
    mocks.fetch.mockRejectedValueOnce(new Error("private signed URL must not appear"));
    await mount(); expect(host.querySelector('[role="alert"]')!.textContent).toContain("original PDF is unchanged");
    expect(host.textContent).not.toContain("signed URL");
    expect(host.querySelector<HTMLAnchorElement>('a[download]')!.href).toBe("blob:fictional");
    await act(async () => Array.from(host.querySelectorAll("button")).find(e => e.textContent?.includes("Retry preview"))!.click());
    expect(host.textContent).toContain("3 pages"); expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });
  it("aborts changed and unmounted requests, and never mounts a stale document", async () => {
    const first = deferred<any>(); const current = loading(pdf(2)); mocks.fetch.mockReturnValueOnce(first.promise); mocks.load.mockResolvedValue(current);
    await mount("blob:old"); const signal = mocks.fetch.mock.calls[0][1].signal;
    await mount("blob:new"); expect(signal.aborted).toBe(true); expect(host.textContent).toContain("2 pages");
    await act(async () => first.resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
    expect(mocks.load).toHaveBeenCalledTimes(1); expect(host.querySelector<HTMLAnchorElement>('a[download]')!.href).toBe("blob:new");
    const lastSignal = mocks.fetch.mock.calls[1][1].signal;
    await act(async () => root.unmount()); root = createRoot(host);
    expect(lastSignal.aborted).toBe(true); expect(current.destroy).toHaveBeenCalledOnce();
  });
  it("destroys a late PDF.js task after unmount instead of reviving it", async () => {
    const delayed = deferred<any>(); const task = loading(); mocks.load.mockReturnValue(delayed.promise);
    await mount(); await act(async () => root.unmount()); root = createRoot(host);
    await act(async () => delayed.resolve(task)); expect(task.destroy).toHaveBeenCalledOnce(); expect(host.textContent).toBe("");
  });
  it("respects existing output restrictions on print/download even after render failures", async () => {
    mocks.fetch.mockResolvedValue({ ok: false }); await mount("blob:restricted", false);
    expect(host.querySelector('a[download]')).toBeNull(); expect(host.textContent).not.toContain("Print");
  });
  it("owns generated URLs at the producer, revokes on replacement and unmount only", async () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    let setUrl!: React.Dispatch<React.SetStateAction<string | null>>;
    function Producer() { const [url, set] = useDocgenPdfUrl(); setUrl = set; return React.createElement("span", null, url); }
    await act(async () => root.render(React.createElement(Producer)));
    await act(async () => setUrl("blob:first")); expect(revoke).not.toHaveBeenCalled();
    await act(async () => setUrl("blob:second")); expect(revoke.mock.calls).toEqual([["blob:first"]]);
    await act(async () => root.unmount()); root = createRoot(host);
    expect(revoke.mock.calls).toEqual([["blob:first"], ["blob:second"]]);
  });
  it("covers all DocGen PDF surfaces with a bundled worker and no CDN or PDF iframe", () => {
    const docgen = readFileSync("client/src/pages/DocGenerator.tsx", "utf8");
    expect(docgen.match(/<DocgenPdfPreview /g)).toHaveLength(3);
    expect(docgen.match(/<iframe /g)).toHaveLength(1); // Existing HTML policy workspace, not a PDF.
    expect(docgen).toContain('src="/klutch-policy-declarations.html"');
    for (const name of ["AcordCertificateBuilder", "PendingClosureForm", "TotalReconReceiptForm", "MedicalDemandReviewWorkflow", "PipBillReviewWorkflow"]) {
      const source = readFileSync(`client/src/components/${name}.tsx`, "utf8"); expect(source).toContain("<DocgenPdfPreview "); expect(source).not.toContain("<iframe");
    }
    const adapter = readFileSync("client/src/lib/docgenPdfRenderer.ts", "utf8");
    expect(adapter).toContain('pdfjs-dist/build/pdf.worker.min.mjs?url'); expect(adapter).not.toMatch(/https?:\/\//);
  });
});
