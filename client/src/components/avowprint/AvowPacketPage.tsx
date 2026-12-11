import React, { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";

export type PacketPageSnapshot = { pdf: PDFDocumentProxy; page: number; src: string; attempt: number };
type Props = PacketPageSnapshot & {
  scroller: React.RefObject<HTMLDivElement | null>;
  registerHost: (page: number, host: HTMLDivElement | null) => void;
  onReady: (snapshot: PacketPageSnapshot, ready: boolean) => void;
  onError: (snapshot: PacketPageSnapshot) => void;
  onSelect: (page: number) => void;
  children: React.ReactNode;
};

/** Every packet page stays in document order; only nearby pages keep a bitmap. */
export default function AvowPacketPage({ pdf, page: pageNumber, src, attempt, scroller, registerHost, onReady, onError, onSelect, children }: Props) {
  const shellRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [nearby, setNearby] = useState(false);
  const [size, setSize] = useState({ width: 612, height: 792 });
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    registerHost(pageNumber, hostRef.current);
    return () => registerHost(pageNumber, null);
  }, [pageNumber, registerHost]);
  useEffect(() => {
    if (!shellRef.current) return;
    if (typeof IntersectionObserver === "undefined") {
      const root = scroller.current;
      const check = () => {
        const viewport = root?.getBoundingClientRect();
        const shell = shellRef.current?.getBoundingClientRect();
        setNearby(Boolean(viewport && shell && shell.bottom >= viewport.top - 800 && shell.top <= viewport.bottom + 800 && (shell.height > 0 || pageNumber === 1)));
      };
      check();
      root?.addEventListener("scroll", check);
      window.addEventListener("resize", check);
      return () => { root?.removeEventListener("scroll", check); window.removeEventListener("resize", check); };
    }
    const observer = new IntersectionObserver(entries => setNearby(entries.some(entry => entry.isIntersecting)), { root: scroller.current, rootMargin: "800px 0px" });
    observer.observe(shellRef.current);
    return () => observer.disconnect();
  }, [scroller, pageNumber]);
  useEffect(() => {
    const snapshot = { pdf, page: pageNumber, src, attempt };
    let disposed = false;
    let task: RenderTask | undefined;
    const canvas = canvasRef.current;
    setRendered(false);
    onReady(snapshot, false);
    if (!nearby || !canvas) return;
    void (async () => {
      const page = await pdf.getPage(pageNumber);
      if (disposed) return;
      const base = page.getViewport({ scale: 1 });
      setSize({ width: base.width, height: base.height });
      const hostWidth = Math.min(1400, Math.max(320, hostRef.current?.clientWidth || 760));
      const density = Math.min(globalThis.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: hostWidth / base.width * density });
      canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas unavailable");
      task = page.render({ canvas, canvasContext: context, viewport, background: "rgb(255,255,255)" });
      await task.promise;
      if (!disposed) { setRendered(true); onReady(snapshot, true); }
    })().catch(() => { if (!disposed) onError(snapshot); });
    return () => {
      disposed = true;
      task?.cancel();
      onReady(snapshot, false);
      // Release offscreen bitmaps, without destroying the shared document.
      canvas.width = 0; canvas.height = 0;
    };
  }, [pdf, pageNumber, src, attempt, nearby, onReady, onError]);

  return <div ref={shellRef} data-packet-page={pageNumber} className="mb-4 last:mb-0">
    <p className="mb-2 text-xs font-medium text-slate-200">Page {pageNumber} of {pdf.numPages}</p>
    <div ref={hostRef} role="application" aria-label={`PDF page ${pageNumber}`} aria-describedby="avow-placement-help" data-page-ready={rendered || undefined}
      className="relative mx-auto w-full max-w-[1400px] bg-white shadow-lg" style={{ aspectRatio: `${size.width} / ${size.height}` }}
      onPointerDownCapture={() => onSelect(pageNumber)} onClick={() => onSelect(pageNumber)} onFocusCapture={() => onSelect(pageNumber)}>
      <canvas ref={canvasRef} role="img" aria-label={`Source PDF page ${pageNumber}`} className="pointer-events-none block h-full w-full" style={{ width: "100%", height: "100%" }} />
      {!rendered && <span role="status" className="pointer-events-none absolute left-3 top-3 text-xs text-slate-600">{nearby ? `Loading page ${pageNumber}…` : `Page ${pageNumber} preview loads as you scroll`}</span>}
      {children}
    </div>
  </div>;
}
