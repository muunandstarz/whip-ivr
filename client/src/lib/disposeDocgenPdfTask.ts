import type { PDFDocumentLoadingTask } from "pdfjs-dist";

/** Observe cancellation rejections without changing the original loading promise. */
export function createDocgenPdfTaskDisposer(task: Pick<PDFDocumentLoadingTask, "promise" | "destroy">): () => void {
  // A late task may be disposed before any caller awaits its loading promise.
  void task.promise.catch(() => {});
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    try {
      void Promise.resolve(task.destroy()).catch(() => {});
    } catch { /* Cleanup is best-effort, including synchronous worker teardown errors. */ }
  };
}
