import React, { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import {
  Download,
  Loader2,
  Minus,
  Plus,
  Printer,
  RefreshCw,
} from "lucide-react";
import { loadDocgenPdf } from "@/lib/docgenPdfRenderer";
import { createDocgenPdfTaskDisposer } from "@/lib/disposeDocgenPdfTask";
import { fetchAvowPdfBytes, isAvowArtifactUrl } from "@/lib/avowArtifactBytes";

/** CSS-pixel dimensions of the successfully rendered page, including zoom. */
export type DocgenPdfPageOverlayContext = {
  pageNumber: number;
  pageCount: number;
  width: number;
  height: number;
};

export type DocgenPdfPreviewProps = {
  src: string;
  title: string;
  className?: string;
  style?: React.CSSProperties;
  filename?: string;
  allowDownload?: boolean;
  onFirstPageRendered?: () => void;
  onPreviewError?: () => void;
  /** Optional deadline for fetching and opening a PDF; retry keeps source bytes. */
  loadTimeoutMs?: number;
  /** Display only; never included in printing, downloading, or source bytes. */
  renderPageOverlay?: (page: DocgenPdfPageOverlayContext) => React.ReactNode;
};

type LoadedPdf = { src: string; document: PDFDocumentProxy };

function PdfPage({
  pdf,
  number,
  width,
  zoom,
  onError,
  onRendered,
  renderPageOverlay,
}: {
  pdf: PDFDocumentProxy;
  number: number;
  width: number;
  zoom: number;
  onError: () => void;
  onRendered?: () => void;
  renderPageOverlay?: DocgenPdfPreviewProps["renderPageOverlay"];
}) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [ratio, setRatio] = useState(11 / 8.5);
  const [renderedSize, setRenderedSize] = useState<{
    width: number;
    zoom: number;
  } | null>(null);
  const ready = renderedSize?.width === width && renderedSize.zoom === zoom;
  useEffect(() => {
    const node = host.current;
    if (!node) return;
    if (!globalThis.IntersectionObserver) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { root: node.closest("[data-pdf-scroll]"), rootMargin: "600px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || width <= 0) return;
    let disposed = false;
    let task: RenderTask | undefined;
    const target = canvas.current!;
    setRenderedSize(null);
    void (async () => {
      const page = await pdf.getPage(number);
      if (disposed) return;
      const original = page.getViewport({ scale: 1 });
      setRatio(original.height / original.width);
      const cssWidth = Math.max(160, width - 32) * zoom;
      // Cap resolution for very large pages/zoom, not the readable CSS dimensions.
      const density = Math.min(
        window.devicePixelRatio || 1,
        2,
        Math.sqrt(
          12_000_000 /
            ((cssWidth * cssWidth * original.height) / original.width)
        )
      );
      const viewport = page.getViewport({
        scale: (cssWidth / original.width) * density,
      });
      const context = target.getContext("2d");
      if (!context) throw new Error("Canvas unavailable");
      target.width = Math.ceil(viewport.width);
      target.height = Math.ceil(viewport.height);
      task = page.render({
        canvas: target,
        canvasContext: context,
        viewport,
        background: "rgb(255,255,255)",
      });
      await task.promise;
      if (!disposed) {
        setRenderedSize({ width, zoom });
        onRendered?.();
      }
    })().catch(() => {
      if (!disposed) onError();
    });
    return () => {
      disposed = true;
      task?.cancel();
    };
  }, [pdf, number, visible, width, zoom, onError, onRendered]);
  const cssWidth = Math.max(160, width - 32) * zoom;
  return (
    <div
      ref={host}
      data-pdf-page-host={number}
      className="relative mx-auto mb-4 bg-white shadow-sm"
      style={{ width: cssWidth, minHeight: cssWidth * ratio }}
      role="group"
      aria-label={`Page ${number} of ${pdf.numPages}`}
    >
      <canvas
        ref={canvas}
        role="img"
        aria-label={`Page ${number} of ${pdf.numPages}`}
        data-pdf-page={number}
        data-rendered={ready ? "true" : "false"}
        className="block"
        style={{ width: "100%", height: "auto" }}
      />
      {ready && renderPageOverlay && (
        <div
          data-pdf-page-overlay={number}
          className="pointer-events-none absolute inset-0"
          style={{ height: cssWidth * ratio }}
        >
          {renderPageOverlay({
            pageNumber: number,
            pageCount: pdf.numPages,
            width: cssWidth,
            height: cssWidth * ratio,
          })}
        </div>
      )}
      {!ready && (
        <p className="p-3 text-center text-xs text-slate-600" role="status">
          Loading page {number}…
        </p>
      )}
    </div>
  );
}

/** Same-app preview only. The producer retains ownership of the original URL/bytes. */
export default function DocgenPdfPreview({
  src,
  title,
  filename,
  allowDownload = true,
  className = "",
  style,
  onFirstPageRendered,
  onPreviewError,
  loadTimeoutMs,
  renderPageOverlay,
}: DocgenPdfPreviewProps) {
  const [loaded, setLoaded] = useState<LoadedPdf | null>(null);
  const [error, setError] = useState(false);
  const [loadTimedOut, setLoadTimedOut] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const [width, setWidth] = useState(0);
  const scroll = useRef<HTMLDivElement>(null);
  const printWindow = useRef<Window | null>(null);
  const downloadRequest = useRef<AbortController | null>(null);
  const downloadSource = useRef({ src, allowDownload });
  downloadSource.current = { src, allowDownload };
  const pdf = loaded?.src === src ? loaded.document : null;
  const fail = React.useCallback(() => setError(true), []);
  useEffect(() => {
    if (error) onPreviewError?.();
  }, [error, onPreviewError]);
  useEffect(() => {
    const node = scroll.current!;
    const measure = () => setWidth(node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    let disposed = false;
    let disposeTask: (() => void) | undefined;
    const abort = new AbortController();
    setLoaded(null);
    setError(false);
    setLoadTimedOut(false);
    setPrintError(false);
    setPrinting(false);
    setDownloading(false);
    setDownloadError(false);
    setZoom(1);
    scroll.current?.scrollTo?.(0, 0);
    // A stalled module/worker/fetch must not leave Subro on an endless spinner.
    // Retire this attempt before abort/destroy: even a late success is obsolete.
    const deadline = loadTimeoutMs !== undefined && Number.isFinite(loadTimeoutMs) && loadTimeoutMs > 0
      ? setTimeout(() => {
          disposed = true;
          abort.abort();
          disposeTask?.();
          setLoadTimedOut(true);
          setError(true);
        }, loadTimeoutMs)
      : undefined;
    const clearDeadline = () => { if (deadline !== undefined) clearTimeout(deadline); };
    void (async () => {
      // Native AvowPrint artifacts use bounded authenticated read-only ranges.
      const buffer = await fetchAvowPdfBytes(src, {
        signal: abort.signal,
        credentials: "same-origin",
      });
      const bytes = new Uint8Array(buffer);
      if (disposed) return;
      const task = await loadDocgenPdf(bytes);
      disposeTask = createDocgenPdfTaskDisposer(task);
      if (disposed) {
        disposeTask();
        return;
      }
      const document = await task.promise;
      if (!disposed) {
        clearDeadline();
        setLoaded({ src, document });
      }
    })().catch(() => {
      if (!disposed) {
        clearDeadline();
        setError(true);
      }
    });
    return () => {
      disposed = true;
      clearDeadline();
      abort.abort();
      downloadRequest.current?.abort();
      downloadRequest.current = null;
      disposeTask?.();
      printWindow.current?.close();
      printWindow.current = null;
    };
  }, [src, attempt, loadTimeoutMs]);

  async function download(event: React.MouseEvent<HTMLAnchorElement>) {
    if (!isAvowArtifactUrl(src)) return;
    event.preventDefault();
    if (downloadRequest.current || !allowDownload) return;
    const controller = new AbortController();
    downloadRequest.current = controller;
    setDownloading(true); setDownloadError(false);
    try {
      // Reauthorize each read rather than downloading a cached private source.
      const bytes = await fetchAvowPdfBytes(src, { signal: controller.signal });
      if (controller.signal.aborted || downloadSource.current.src !== src || !downloadSource.current.allowDownload) return;
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url; link.download = filename || "document.pdf";
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      if (!controller.signal.aborted && downloadSource.current.src === src) setDownloadError(true);
    } finally {
      if (downloadRequest.current === controller) {
        downloadRequest.current = null;
        setDownloading(false);
      }
    }
  }

  const print = async () => {
    if (!pdf) return;
    // Print rendered pages as same-app HTML, not another embedded PDF plugin.
    const popup = window.open("", "_blank");
    if (!popup) {
      setPrintError(true);
      return;
    }
    popup.opener = null;
    printWindow.current = popup;
    setPrintError(false);
    setPrinting(true);
    const doc = popup.document;
    doc.title = filename || title;
    const css = doc.createElement("style");
    css.textContent =
      "@page{margin:0}body{margin:0}img{display:block;width:100%;break-after:page;page-break-after:always}img:last-child{break-after:auto;page-break-after:auto}";
    doc.head.append(css);
    const status = doc.createElement("p");
    status.textContent = "Preparing document for printing…";
    doc.body.append(status);
    try {
      for (let number = 1; number <= pdf.numPages; number++) {
        if (popup.closed || printWindow.current !== popup) return;
        const page = await pdf.getPage(number);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({
          scale: Math.min(
            2,
            Math.sqrt(12_000_000 / (base.width * base.height))
          ),
        });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({
          canvas,
          canvasContext: canvas.getContext("2d")!,
          viewport,
          background: "rgb(255,255,255)",
        }).promise;
        if (popup.closed || printWindow.current !== popup) return;
        const image = doc.createElement("img");
        image.alt = `Page ${number} of ${pdf.numPages}`;
        image.src = canvas.toDataURL("image/png");
        const pageName = `pdf-page-${number}`;
        css.textContent += `@page ${pageName}{size:${base.width}pt ${base.height}pt;margin:0}`;
        image.style.page = pageName;
        doc.body.append(image);
        await image.decode();
        canvas.width = canvas.height = 0;
      }
      status.remove();
      popup.addEventListener(
        "afterprint",
        () => {
          popup.close();
          if (printWindow.current === popup) printWindow.current = null;
        },
        { once: true }
      );
      setPrinting(false);
      popup.focus();
      popup.print();
    } catch {
      popup.close();
      if (printWindow.current === popup) setPrintError(true);
    } finally {
      if (printWindow.current === popup) setPrinting(false);
    }
  };

  return (
    <section
      aria-label={title}
      data-docgen-pdf-preview
      className={`flex min-h-0 flex-col overflow-hidden rounded border border-border bg-muted/30 text-foreground ${className}`}
      style={style}
    >
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-background px-3 py-2 text-xs">
        <span className="mr-auto" role="status">
          {error
            ? "Preview unavailable"
            : pdf
              ? `${pdf.numPages} ${pdf.numPages === 1 ? "page" : "pages"}`
              : "Loading PDF…"}
        </span>
        <button
          type="button"
          aria-label="Zoom out"
          disabled={!pdf || zoom <= 0.5}
          onClick={() => setZoom(value => Math.max(0.5, value - 0.25))}
          className="rounded border px-2 py-1 focus-visible:ring-2 disabled:opacity-40"
        >
          <Minus className="h-4 w-4" />
        </button>
        <span aria-live="polite">{Math.round(zoom * 100)}%</span>
        <button
          type="button"
          aria-label="Zoom in"
          disabled={!pdf || zoom >= 2.5}
          onClick={() => setZoom(value => Math.min(2.5, value + 0.25))}
          className="rounded border px-2 py-1 focus-visible:ring-2 disabled:opacity-40"
        >
          <Plus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setZoom(1)}
          disabled={!pdf}
          className="rounded border px-2 py-1 focus-visible:ring-2 disabled:opacity-40"
        >
          Fit width
        </button>
        {allowDownload && (
          <>
            <button
              type="button"
              onClick={() => void print()}
              disabled={!pdf || error || printing}
              className="inline-flex items-center gap-1 rounded border px-2 py-1 focus-visible:ring-2 disabled:opacity-40"
            >
              <Printer className="h-3.5 w-3.5" />
              {printing ? "Preparing…" : "Print"}
            </button>
            <a
              href={src}
              download={filename || "document.pdf"}
              onClick={event => void download(event)}
              aria-disabled={downloading}
              className="inline-flex items-center gap-1 rounded border px-2 py-1 focus-visible:ring-2"
            >
              <Download className="h-3.5 w-3.5" />
              {downloading ? "Preparing download…" : "Download PDF"}
            </a>
          </>
        )}
      </div>
      {downloadError && <p role="alert" className="px-3 py-2 text-xs text-red-700 dark:text-red-300">The private PDF download could not be completed. Refresh access and try again.</p>}
      {printError && (
        <p role="alert" className="bg-background p-3 text-xs">
          Printing could not open. Allow pop-ups for this app and try again, or
          download the original PDF to print.
        </p>
      )}
      <div
        ref={scroll}
        data-pdf-scroll
        tabIndex={0}
        aria-label={`${title} pages`}
        className="min-h-0 flex-1 overflow-auto p-4 focus-visible:ring-2"
      >
        {error ? (
          <div
            role="alert"
            className="mx-auto max-w-md space-y-3 rounded border bg-background p-5 text-sm"
          >
            <p>
              {loadTimedOut
                ? "PDF loading took too long. Your original PDF is unchanged. Retry the preview; your selected files and form entries are retained."
                : "The PDF could not be displayed. Your original PDF is unchanged."}
            </p>
            <button
              type="button"
              onClick={() => setAttempt(value => value + 1)}
              className="inline-flex items-center gap-2 rounded border px-3 py-2 focus-visible:ring-2"
            >
              <RefreshCw className="h-4 w-4" />
              Retry preview
            </button>
            {allowDownload && (
              <p>
                <a
                  href={src}
                  download={filename || "document.pdf"}
                  onClick={event => void download(event)}
                  aria-disabled={downloading}
                  className="underline"
                >
                  {downloading ? "Preparing download…" : "Download the original PDF instead"}
                </a>
              </p>
            )}
          </div>
        ) : !pdf ? (
          <p
            role="status"
            className="flex items-center justify-center gap-2 p-8 text-sm"
          >
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            Loading PDF preview…
          </p>
        ) : (
          Array.from({ length: pdf.numPages }, (_, index) => (
            <PdfPage
              key={`${src}-${attempt}-${index}`}
              pdf={pdf}
              number={index + 1}
              width={width}
              zoom={zoom}
              onError={fail}
              onRendered={index === 0 ? onFirstPageRendered : undefined}
              renderPageOverlay={renderPageOverlay}
            />
          ))
        )}
      </div>
    </section>
  );
}
