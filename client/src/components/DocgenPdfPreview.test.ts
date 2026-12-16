// @vitest-environment happy-dom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { useDocgenPdfUrl } from "@/hooks/useDocgenPdfUrl";
import { AVOW_ARTIFACT_RANGE_BYTES } from "@shared/avowArtifactTransport";
const mocks = vi.hoisted(() => ({ load: vi.fn(), fetch: vi.fn() }));
vi.mock("@/lib/docgenPdfRenderer", () => ({ loadDocgenPdf: mocks.load }));
import DocgenPdfPreview, {
  type DocgenPdfPreviewProps,
} from "./DocgenPdfPreview";
let host: HTMLDivElement;
let root: Root;
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}
function pdf(pages = 3) {
  return { numPages: pages, getPage: vi.fn() };
}
function loading(document = pdf()) {
  return {
    promise: Promise.resolve(document),
    destroy: vi.fn().mockResolvedValue(undefined),
  };
}
function rejectingCleanup(mode: "async" | "sync") {
  const pending = deferred<ReturnType<typeof pdf>>();
  return {
    promise: pending.promise,
    destroy: vi.fn(() => {
      pending.reject(new Error("Worker was destroyed"));
      if (mode === "sync")
        throw new Error("Synchronous worker teardown failed");
      return Promise.reject(new Error("Async worker teardown failed"));
    }),
  };
}
async function mount(
  src = "blob:fictional",
  allowDownload = true,
  callbacks: Partial<DocgenPdfPreviewProps> = {}
) {
  await act(async () =>
    root.render(
      React.createElement(DocgenPdfPreview, {
        src,
        title: "Fictional PDF",
        allowDownload,
        className: "h-[600px]",
        ...callbacks,
      })
    )
  );
}
beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    }
  );
  mocks.load.mockReset();
  mocks.fetch.mockReset();
  mocks.fetch.mockResolvedValue({
    ok: true,
    arrayBuffer: async () => new ArrayBuffer(8),
  });
  mocks.load.mockResolvedValue(loading());
  vi.stubGlobal("fetch", mocks.fetch);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe("same-app PDF preview lifecycle", () => {
  it("shows real loading state, then multipage groups without native PDF elements", async () => {
    const request = deferred<any>();
    mocks.fetch.mockReturnValue(request.promise);
    await mount();
    expect(host.textContent).toContain("Loading PDF preview");
    await act(async () =>
      request.resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })
    );
    expect(host.querySelectorAll("[data-pdf-page]")).toHaveLength(3);
    expect(host.textContent).toContain("3 pages");
    expect(host.querySelector("iframe, embed, object")).toBeNull();
    expect(mocks.fetch.mock.calls[0][1].credentials).toBe("same-origin");
    expect(host.querySelector<HTMLAnchorElement>("a[download]")!.href).toBe(
      "blob:fictional"
    );
  });
  it("loads and freshly authorizes native artifact downloads using bounded ranges with single-flight protection", async () => {
    const source = "/api/avowprint/artifacts/10000000-0000-4000-8000-000000000001";
    const response = () => new Response(new Uint8Array([1, 2, 3]), { status: 206, headers: { "Content-Range": "bytes 0-2/3", ETag: '"immutable"' } });
    mocks.fetch.mockImplementation(async () => response());
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:native-download");
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await mount(source);
    expect(new Headers(mocks.fetch.mock.calls[0][1].headers).get("Range")).toBe(`bytes=0-${AVOW_ARTIFACT_RANGE_BYTES - 1}`);
    const delayed = deferred<Response>(); mocks.fetch.mockReturnValueOnce(delayed.promise);
    await act(async () => {
      host.querySelector<HTMLAnchorElement>("a[download]")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      host.querySelector<HTMLAnchorElement>("a[download]")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain("Preparing download");
    await act(async () => delayed.resolve(response()));
    expect(create).toHaveBeenCalledOnce(); expect(click).toHaveBeenCalledOnce();
    expect((create.mock.calls[0][0] as Blob).type).toBe("application/pdf");
  });
  it("does not release a stale native download after changing document source", async () => {
    const source = "/api/avowprint/artifacts/10000000-0000-4000-8000-000000000001";
    mocks.fetch.mockResolvedValueOnce(new Response(new Uint8Array([1]), { status: 206, headers: { "Content-Range": "bytes 0-0/1" } }));
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:never");
    await mount(source);
    const delayed = deferred<Response>(); mocks.fetch.mockReturnValueOnce(delayed.promise);
    await act(async () => host.querySelector<HTMLAnchorElement>("a[download]")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    const signal = mocks.fetch.mock.calls[1][1].signal;
    mocks.fetch.mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) });
    await mount("blob:new"); expect(signal.aborted).toBe(true);
    await act(async () => delayed.resolve(new Response(new Uint8Array([1]), { status: 206, headers: { "Content-Range": "bytes 0-0/1" } })));
    expect(create).not.toHaveBeenCalled();
    expect(host.querySelector<HTMLAnchorElement>("a[download]")!.href).toBe("blob:new");
  });
  it("shows a safe native download failure without opening a partial blob or exposing transport details", async () => {
    const source = "/api/avowprint/artifacts/10000000-0000-4000-8000-000000000001";
    mocks.fetch.mockResolvedValueOnce(new Response(new Uint8Array([1]), { status: 206, headers: { "Content-Range": "bytes 0-0/1" } }));
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:never");
    await mount(source);
    mocks.fetch.mockResolvedValueOnce(new Response("<html>private gateway</html>", { status: 502 }));
    await act(async () => host.querySelector<HTMLAnchorElement>("a[download]")!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    expect(host.textContent).toContain("private PDF download could not be completed");
    expect(host.textContent).not.toContain("private gateway"); expect(create).not.toHaveBeenCalled();
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });
  it("provides error, retry and original-byte download fallback without logging private URLs", async () => {
    mocks.fetch.mockRejectedValueOnce(
      new Error("private signed URL must not appear")
    );
    await mount();
    expect(host.querySelector('[role="alert"]')!.textContent).toContain(
      "original PDF is unchanged"
    );
    expect(host.textContent).not.toContain("signed URL");
    expect(host.querySelector<HTMLAnchorElement>("a[download]")!.href).toBe(
      "blob:fictional"
    );
    await act(async () =>
      Array.from(host.querySelectorAll("button"))
        .find(e => e.textContent?.includes("Retry preview"))!
        .click()
    );
    expect(host.textContent).toContain("3 pages");
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });
  it("aborts changed and unmounted requests, and never mounts a stale document", async () => {
    const first = deferred<any>();
    const current = loading(pdf(2));
    mocks.fetch.mockReturnValueOnce(first.promise);
    mocks.load.mockResolvedValue(current);
    await mount("blob:old");
    const signal = mocks.fetch.mock.calls[0][1].signal;
    await mount("blob:new");
    expect(signal.aborted).toBe(true);
    expect(host.textContent).toContain("2 pages");
    await act(async () =>
      first.resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })
    );
    expect(mocks.load).toHaveBeenCalledTimes(1);
    expect(host.querySelector<HTMLAnchorElement>("a[download]")!.href).toBe(
      "blob:new"
    );
    const lastSignal = mocks.fetch.mock.calls[1][1].signal;
    await act(async () => root.unmount());
    root = createRoot(host);
    expect(lastSignal.aborted).toBe(true);
    expect(current.destroy).toHaveBeenCalledOnce();
  });
  it("destroys a late PDF.js task after unmount instead of reviving it", async () => {
    const delayed = deferred<any>();
    const task = loading();
    mocks.load.mockReturnValue(delayed.promise);
    await mount();
    await act(async () => root.unmount());
    root = createRoot(host);
    await act(async () => delayed.resolve(task));
    expect(task.destroy).toHaveBeenCalledOnce();
    expect(host.textContent).toBe("");
  });
  it.each(["async", "sync"] as const)(
    "observes both late loading rejection and %s destroy failure after unmount",
    async mode => {
      const delayed = deferred<any>();
      const task = rejectingCleanup(mode);
      const onFirstPageRendered = vi.fn();
      const onPreviewError = vi.fn();
      mocks.load.mockReturnValueOnce(delayed.promise);
      await mount("blob:late", true, { onFirstPageRendered, onPreviewError });
      await act(async () => root.unmount());
      root = createRoot(host);
      await act(async () => {
        delayed.resolve(task);
        await new Promise(resolve => setTimeout(resolve, 0));
      });
      expect(task.destroy).toHaveBeenCalledOnce();
      expect(host.textContent).toBe("");
      expect(onFirstPageRendered).not.toHaveBeenCalled();
      expect(onPreviewError).not.toHaveBeenCalled();
    }
  );
  it("observes pending-task cleanup failures on source change without reviving the old preview", async () => {
    const old = rejectingCleanup("async");
    const current = loading(pdf(1));
    const onFirstPageRendered = vi.fn();
    const onPreviewError = vi.fn();
    mocks.load.mockResolvedValueOnce(old).mockResolvedValueOnce(current);
    await mount("blob:old", true, { onFirstPageRendered, onPreviewError });
    expect(host.textContent).toContain("Loading PDF preview");
    const oldSignal = mocks.fetch.mock.calls[0][1].signal;
    await mount("blob:new", true, { onFirstPageRendered, onPreviewError });
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(oldSignal.aborted).toBe(true);
    expect(old.destroy).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("1 page");
    expect(host.querySelectorAll("[data-pdf-page]")).toHaveLength(1);
    expect(onFirstPageRendered).not.toHaveBeenCalled();
    expect(onPreviewError).not.toHaveBeenCalled();
    await act(async () => root.unmount());
    root = createRoot(host);
    expect(old.destroy).toHaveBeenCalledOnce();
    expect(current.destroy).toHaveBeenCalledOnce();
  });
  it("still reports an active loading-promise error and allows retry", async () => {
    const pending = deferred<any>();
    const failed = {
      promise: pending.promise,
      destroy: vi.fn().mockRejectedValue(new Error("teardown failed")),
    };
    const onPreviewError = vi.fn();
    mocks.load
      .mockResolvedValueOnce(failed)
      .mockResolvedValueOnce(loading(pdf(1)));
    await mount("blob:active", true, { onPreviewError });
    await act(async () => pending.reject(new Error("active parse failed")));
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    expect(onPreviewError).toHaveBeenCalledOnce();
    await act(async () =>
      Array.from(host.querySelectorAll("button"))
        .find(e => e.textContent?.includes("Retry preview"))!
        .click()
    );
    expect(failed.destroy).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("1 page");
  });
  it("still reports active page-render errors to reset review and retains retry", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    vi.stubGlobal("IntersectionObserver", undefined);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      {} as CanvasRenderingContext2D
    );
    const document = pdf(1);
    const render = vi.fn(() => ({
      promise: Promise.reject(new Error("active render failed")),
      cancel: vi.fn(),
    }));
    document.getPage.mockResolvedValue({
      getViewport: () => ({ width: 600, height: 800 }),
      render,
    });
    mocks.load.mockResolvedValueOnce(loading(document));
    const onPreviewError = vi.fn();
    const onFirstPageRendered = vi.fn();
    await mount("blob:render-error", true, {
      onPreviewError,
      onFirstPageRendered,
    });
    expect(render).toHaveBeenCalledOnce();
    expect(onPreviewError).toHaveBeenCalledOnce();
    expect(onFirstPageRendered).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    expect(host.textContent).toContain("Retry preview");
  });
  it("respects existing output restrictions on print/download even after render failures", async () => {
    mocks.fetch.mockResolvedValue({ ok: false });
    await mount("blob:restricted", false);
    expect(host.querySelector("a[download]")).toBeNull();
    expect(host.textContent).not.toContain("Print");
  });
  it("owns generated URLs at the producer, revokes on replacement and unmount only", async () => {
    const revoke = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});
    let setUrl!: React.Dispatch<React.SetStateAction<string | null>>;
    function Producer() {
      const [url, set] = useDocgenPdfUrl();
      setUrl = set;
      return React.createElement("span", null, url);
    }
    await act(async () => root.render(React.createElement(Producer)));
    await act(async () => setUrl("blob:first"));
    expect(revoke).not.toHaveBeenCalled();
    await act(async () => setUrl("blob:second"));
    expect(revoke.mock.calls).toEqual([["blob:first"]]);
    await act(async () => root.unmount());
    root = createRoot(host);
    expect(revoke.mock.calls).toEqual([["blob:first"], ["blob:second"]]);
  });
  it("covers all DocGen PDF surfaces with a bundled worker and no CDN or PDF iframe", () => {
    const docgen = readFileSync("client/src/pages/DocGenerator.tsx", "utf8");
    expect(docgen.match(/<DocgenPdfPreview /g)).toHaveLength(3);
    expect(docgen.match(/<iframe /g)).toHaveLength(1); // Existing HTML policy workspace, not a PDF.
    expect(docgen).toContain('src="/klutch-policy-declarations.html"');
    for (const name of [
      "AcordCertificateBuilder",
      "PendingClosureForm",
      "TotalReconReceiptForm",
      "MedicalDemandReviewWorkflow",
      "PipBillReviewWorkflow",
    ]) {
      const source = readFileSync(`client/src/components/${name}.tsx`, "utf8");
      expect(source).toContain("<DocgenPdfPreview ");
      expect(source).not.toContain("<iframe");
    }
    const adapter = readFileSync("client/src/lib/docgenPdfRenderer.ts", "utf8");
    expect(adapter).toContain("pdfjs-dist/build/pdf.worker.min.mjs?url");
    expect(adapter).not.toMatch(/https?:\/\//);
  });
});

describe("optional rendered-page display overlays", () => {
  function enableRendering() {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    vi.stubGlobal("IntersectionObserver", undefined);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      {} as CanvasRenderingContext2D
    );
  }
  function renderedDocument(pages = 2) {
    const document = pdf(pages);
    document.getPage.mockResolvedValue({
      getViewport: ({ scale }: { scale: number }) => ({
        width: 600 * scale,
        height: 800 * scale,
      }),
      render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
    });
    return document;
  }
  it("does not call an optional overlay until the actual page render finishes", async () => {
    enableRendering();
    const pending = deferred<void>();
    const document = pdf(1);
    document.getPage.mockResolvedValue({
      getViewport: ({ scale }: { scale: number }) => ({
        width: 600 * scale,
        height: 800 * scale,
      }),
      render: () => ({ promise: pending.promise, cancel: vi.fn() }),
    });
    mocks.load.mockResolvedValueOnce(loading(document));
    const renderPageOverlay = vi.fn(page =>
      React.createElement(
        "button",
        { type: "button" },
        `Synthetic field ${page.pageNumber}`
      )
    );
    await mount("blob:overlay", false, { renderPageOverlay });
    expect(renderPageOverlay).not.toHaveBeenCalled();
    expect(host.querySelector("[data-pdf-page-overlay]")).toBeNull();
    await act(async () => pending.resolve());
    expect(renderPageOverlay).toHaveBeenCalledWith({
      pageNumber: 1,
      pageCount: 1,
      width: 768,
      height: 1024,
    });
    expect(host.querySelector('[data-pdf-page-host="1"]')?.className).toContain(
      "relative"
    );
    expect(
      host.querySelector('[data-pdf-page-overlay="1"] button')?.textContent
    ).toBe("Synthetic field 1");
    expect(host.querySelector('canvas[data-rendered="true"]')).not.toBeNull();
  });
  it("updates dimensions with zoom and removes stale overlays until the new render is ready", async () => {
    enableRendering();
    const document = renderedDocument(2);
    mocks.load.mockResolvedValueOnce(loading(document));
    const renderPageOverlay = vi.fn(page =>
      React.createElement("span", null, `Page ${page.pageNumber}`)
    );
    await mount("blob:zoom-overlay", false, { renderPageOverlay });
    expect(host.querySelectorAll("[data-pdf-page-overlay]")).toHaveLength(2);
    const pending = deferred<void>();
    document.getPage.mockResolvedValue({
      getViewport: ({ scale }: { scale: number }) => ({
        width: 600 * scale,
        height: 800 * scale,
      }),
      render: () => ({ promise: pending.promise, cancel: vi.fn() }),
    });
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>('button[aria-label="Zoom in"]')!
        .click()
    );
    expect(host.querySelector("[data-pdf-page-overlay]")).toBeNull();
    await act(async () => pending.resolve());
    expect(renderPageOverlay).toHaveBeenCalledWith({
      pageNumber: 2,
      pageCount: 2,
      width: 960,
      height: 1280,
    });
    expect(mocks.fetch).toHaveBeenCalledOnce();
  });
  it("keeps ordinary viewers unchanged and discards overlays after source replacement or page failure", async () => {
    enableRendering();
    mocks.load.mockResolvedValueOnce(loading(renderedDocument()));
    await mount("blob:ordinary", false);
    expect(host.querySelectorAll('canvas[data-rendered="true"]')).toHaveLength(
      2
    );
    expect(host.querySelector("[data-pdf-page-overlay]")).toBeNull();
    const failed = renderedDocument(1);
    failed.getPage.mockRejectedValue(new Error("synthetic page failure"));
    mocks.load.mockResolvedValueOnce(loading(failed));
    const renderPageOverlay = vi.fn(() => "NEVER DISPLAY");
    await mount("blob:failed-overlay", false, { renderPageOverlay });
    expect(renderPageOverlay).not.toHaveBeenCalled();
    expect(host.querySelector("[data-pdf-page-overlay]")).toBeNull();
    expect(host.textContent).toContain("original PDF is unchanged");
    expect(host.querySelector("a[download]")).toBeNull();
  });
});

describe("opt-in PDF preview load timeout", () => {
  const loadTimeoutMs = 30_000;

  async function withLoadTimers(test: () => Promise<void>) {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await test();
    } finally {
      // Do not let a failed assertion leave a deadline for the shared cleanup.
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  }

  async function advanceLoadTime(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  function enableRendering() {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    vi.stubGlobal("IntersectionObserver", undefined);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      {} as CanvasRenderingContext2D
    );
  }

  function renderableDocument(renderPromise = Promise.resolve()) {
    const document = pdf(1);
    document.getPage.mockResolvedValue({
      getViewport: ({ scale }: { scale: number }) => ({
        width: 600 * scale,
        height: 800 * scale,
      }),
      render: () => ({ promise: renderPromise, cancel: vi.fn() }),
    });
    return document;
  }

  function expectTimeout(src: string) {
    const alert = host.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert!.textContent).toMatch(/took too long/i);
    expect(alert!.textContent).toContain("original PDF is unchanged");
    expect(alert!.textContent).toContain("Retry preview");
    for (const link of host.querySelectorAll<HTMLAnchorElement>("a[download]")) {
      expect(link.href).toBe(src);
    }
    expect(host.querySelector<HTMLAnchorElement>("a[download]")!.href).toBe(src);
    expect(host.querySelector("[data-pdf-page]")).toBeNull();
  }

  const stalledStages = ["fetch", "module", "task"] as const;
  const lateOutcomes = ["resolve", "reject"] as const;

  it.each(
    stalledStages.flatMap(stage =>
      lateOutcomes.map(outcome => ({ stage, outcome }))
    )
  )(
    "times out pending $stage and ignores its late $outcome without unlocking review",
    async ({ stage, outcome }) => {
      await withLoadTimers(async () => {
        enableRendering();
        const pending = deferred<any>();
        const lateDocument = renderableDocument();
        const task = {
          promise: stage === "task" ? pending.promise : Promise.resolve(lateDocument),
          destroy: vi.fn().mockResolvedValue(undefined),
        };
        if (stage === "fetch") mocks.fetch.mockReturnValueOnce(pending.promise);
        else if (stage === "module") mocks.load.mockReturnValueOnce(pending.promise);
        else mocks.load.mockResolvedValueOnce(task);
        const onFirstPageRendered = vi.fn();
        const onPreviewError = vi.fn();
        const src = `blob:subro-timeout-${stage}-${outcome}`;

        await mount(src, true, {
          loadTimeoutMs,
          onFirstPageRendered,
          onPreviewError,
        });
        const signal = mocks.fetch.mock.calls[0][1].signal as AbortSignal;
        expect(host.textContent).toContain("Loading PDF preview");
        expect(onFirstPageRendered).not.toHaveBeenCalled();
        await advanceLoadTime(loadTimeoutMs - 1);
        expect(signal.aborted).toBe(false);
        expect(onPreviewError).not.toHaveBeenCalled();
        expect(task.destroy).not.toHaveBeenCalled();

        await advanceLoadTime(1);
        expect(signal.aborted).toBe(true);
        expect(onPreviewError).toHaveBeenCalledOnce();
        expectTimeout(src);
        expect(task.destroy).toHaveBeenCalledTimes(stage === "task" ? 1 : 0);
        expect(vi.getTimerCount()).toBe(0);

        await act(async () => {
          if (outcome === "reject") {
            pending.reject(new Error("late private loading failure"));
          } else if (stage === "fetch") {
            pending.resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
          } else {
            pending.resolve(stage === "module" ? task : lateDocument);
          }
        });
        expectTimeout(src);
        expect(host.textContent).not.toContain("late private loading failure");
        expect(onFirstPageRendered).not.toHaveBeenCalled();
        expect(onPreviewError).toHaveBeenCalledOnce();
        expect(lateDocument.getPage).not.toHaveBeenCalled();
        expect(mocks.load).toHaveBeenCalledTimes(stage === "fetch" ? 0 : 1);
        expect(task.destroy).toHaveBeenCalledTimes(
          stage === "task" || (stage === "module" && outcome === "resolve") ? 1 : 0
        );

        await act(async () => root.unmount());
        root = createRoot(host);
        expect(task.destroy).toHaveBeenCalledTimes(
          stage === "task" || (stage === "module" && outcome === "resolve") ? 1 : 0
        );
      });
    }
  );

  it.each(lateOutcomes)(
    "retries with a fresh task and waits for page 1 to render despite the retired task's late %s",
    async outcome => {
      await withLoadTimers(async () => {
        enableRendering();
        const retired = deferred<ReturnType<typeof pdf>>();
        const oldDocument = renderableDocument();
        const oldTask = {
          promise: retired.promise,
          destroy: vi.fn().mockResolvedValue(undefined),
        };
        const rendered = deferred<void>();
        const currentDocument = renderableDocument(rendered.promise);
        const currentTask = loading(currentDocument);
        mocks.load.mockResolvedValueOnce(oldTask).mockResolvedValueOnce(currentTask);
        const onFirstPageRendered = vi.fn();
        const onPreviewError = vi.fn();
        const src = "blob:subro-retry";

        await mount(src, true, { loadTimeoutMs, onFirstPageRendered, onPreviewError });
        const oldSignal = mocks.fetch.mock.calls[0][1].signal as AbortSignal;
        await advanceLoadTime(loadTimeoutMs);
        expectTimeout(src);
        expect(oldTask.destroy).toHaveBeenCalledOnce();
        expect(onPreviewError).toHaveBeenCalledOnce();
        await act(async () =>
          Array.from(host.querySelectorAll("button"))
            .find(button => button.textContent?.includes("Retry preview"))!
            .click()
        );
        expect(mocks.fetch).toHaveBeenCalledTimes(2);
        expect(mocks.fetch.mock.calls.map(call => call[0])).toEqual([src, src]);
        expect(mocks.load).toHaveBeenCalledTimes(2);
        expect(oldSignal.aborted).toBe(true);
        expect(mocks.fetch.mock.calls[1][1].signal).not.toBe(oldSignal);
        expect(mocks.fetch.mock.calls[1][1].signal.aborted).toBe(false);
        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect(currentDocument.getPage).toHaveBeenCalledWith(1);
        expect(host.querySelector('canvas[data-rendered="true"]')).toBeNull();
        expect(onFirstPageRendered).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);

        await act(async () => {
          if (outcome === "resolve") retired.resolve(oldDocument);
          else retired.reject(new Error("retired parse failed"));
        });
        expect(oldDocument.getPage).not.toHaveBeenCalled();
        expect(onFirstPageRendered).not.toHaveBeenCalled();
        await advanceLoadTime(loadTimeoutMs);
        expect(onPreviewError).toHaveBeenCalledOnce();
        expect(host.querySelector('[role="alert"]')).toBeNull();

        await act(async () => rendered.resolve());
        expect(host.querySelector('canvas[data-pdf-page="1"][data-rendered="true"]')).not.toBeNull();
        expect(onFirstPageRendered).toHaveBeenCalledOnce();
        expect(oldTask.destroy).toHaveBeenCalledOnce();
        expect(currentTask.destroy).not.toHaveBeenCalled();
        expect(host.querySelector<HTMLAnchorElement>("a[download]")!.href).toBe(src);
        await act(async () => root.unmount());
        root = createRoot(host);
        expect(oldTask.destroy).toHaveBeenCalledOnce();
        expect(currentTask.destroy).toHaveBeenCalledOnce();
      });
    }
  );

  it("clears a replaced source's timer and gives the new source its full deadline", async () => {
    await withLoadTimers(async () => {
      const oldRequest = deferred<any>();
      const newRequest = deferred<any>();
      const onPreviewError = vi.fn();
      const onFirstPageRendered = vi.fn();
      mocks.fetch.mockReturnValueOnce(oldRequest.promise).mockReturnValueOnce(newRequest.promise);
      const callbacks = { loadTimeoutMs, onPreviewError, onFirstPageRendered };
      await mount("blob:subro-old", true, callbacks);
      const oldSignal = mocks.fetch.mock.calls[0][1].signal as AbortSignal;
      await advanceLoadTime(loadTimeoutMs / 2);
      await mount("blob:subro-new", true, callbacks);
      expect(oldSignal.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(1);
      await advanceLoadTime(loadTimeoutMs / 2);
      expect(onPreviewError).not.toHaveBeenCalled();
      expect(host.querySelector('[role="alert"]')).toBeNull();
      expect(host.textContent).toContain("Loading PDF preview");
      await advanceLoadTime(loadTimeoutMs / 2 - 1);
      expect(onPreviewError).not.toHaveBeenCalled();
      await advanceLoadTime(1);
      expectTimeout("blob:subro-new");
      expect(onPreviewError).toHaveBeenCalledOnce();
      expect(onFirstPageRendered).not.toHaveBeenCalled();
      expect(mocks.fetch.mock.calls[1][1].signal.aborted).toBe(true);
    });
  });

  it("clears the deadline on unmount and disposes the pending task only once", async () => {
    await withLoadTimers(async () => {
      enableRendering();
      const pending = deferred<ReturnType<typeof pdf>>();
      const document = renderableDocument();
      const task = { promise: pending.promise, destroy: vi.fn().mockResolvedValue(undefined) };
      const onPreviewError = vi.fn();
      const onFirstPageRendered = vi.fn();
      mocks.load.mockResolvedValueOnce(task);
      await mount("blob:subro-unmount", true, { loadTimeoutMs, onPreviewError, onFirstPageRendered });
      const signal = mocks.fetch.mock.calls[0][1].signal as AbortSignal;
      expect(vi.getTimerCount()).toBe(1);
      await act(async () => root.unmount());
      root = createRoot(host);
      expect(vi.getTimerCount()).toBe(0);
      expect(signal.aborted).toBe(true);
      expect(task.destroy).toHaveBeenCalledOnce();
      await advanceLoadTime(loadTimeoutMs * 2);
      await act(async () => pending.resolve(document));
      expect(host.textContent).toBe("");
      expect(document.getPage).not.toHaveBeenCalled();
      expect(onPreviewError).not.toHaveBeenCalled();
      expect(onFirstPageRendered).not.toHaveBeenCalled();
      expect(task.destroy).toHaveBeenCalledOnce();
    });
  });

  it.each(stalledStages)(
    "does not impose a deadline on pending %s when the optional prop is omitted",
    async stage => {
      await withLoadTimers(async () => {
        enableRendering();
        const pending = deferred<any>();
        const document = renderableDocument();
        const task = {
          promise: stage === "task" ? pending.promise : Promise.resolve(document),
          destroy: vi.fn().mockResolvedValue(undefined),
        };
        if (stage === "fetch") {
          mocks.fetch.mockReturnValueOnce(pending.promise);
          mocks.load.mockResolvedValueOnce(task);
        } else if (stage === "module") mocks.load.mockReturnValueOnce(pending.promise);
        else mocks.load.mockResolvedValueOnce(task);
        const onPreviewError = vi.fn();
        const onFirstPageRendered = vi.fn();
        await mount("blob:ordinary-no-deadline", true, { onPreviewError, onFirstPageRendered });
        const signal = mocks.fetch.mock.calls[0][1].signal as AbortSignal;
        expect(vi.getTimerCount()).toBe(0);
        await advanceLoadTime(loadTimeoutMs * 3);
        expect(signal.aborted).toBe(false);
        expect(task.destroy).not.toHaveBeenCalled();
        expect(host.textContent).toContain("Loading PDF preview");
        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect(onPreviewError).not.toHaveBeenCalled();
        expect(onFirstPageRendered).not.toHaveBeenCalled();
        await act(async () => {
          pending.resolve(stage === "fetch"
            ? { ok: true, arrayBuffer: async () => new ArrayBuffer(8) }
            : stage === "module" ? task : document);
        });
        expect(host.querySelector('canvas[data-pdf-page="1"][data-rendered="true"]')).not.toBeNull();
        expect(onFirstPageRendered).toHaveBeenCalledOnce();
        expect(onPreviewError).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
      });
    }
  );
});
