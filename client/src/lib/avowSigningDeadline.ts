export const AVOW_SUBMISSION_RESPONSE_MS = 15_000;
export const AVOW_STATUS_RESPONSE_MS = 10_000;
export const AVOW_DOCUMENT_RESPONSE_MS = 30_000;

export class AvowSigningTimeoutError extends Error {
  constructor() {
    super("AvowPrint response timed out.");
    this.name = "AvowSigningTimeoutError";
  }
}

/** Bound the response wait, not the server's admitted work. Never replay a mutation. */
export function withAvowSigningDeadline<T>(
  work: () => Promise<T>,
  milliseconds: number,
  options: { signal?: AbortSignal; onTimeout?: () => void } = {}
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let finished = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = (finish: () => void) => {
      if (finished) return;
      finished = true;
      if (timer !== undefined) clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
      finish();
    };
    const abort = () =>
      settle(() => reject(new DOMException("Request retired", "AbortError")));
    if (options.signal?.aborted) {
      abort();
      return;
    }
    options.signal?.addEventListener("abort", abort, { once: true });
    timer = setTimeout(() => {
      settle(() => {
        reject(new AvowSigningTimeoutError());
        options.onTimeout?.();
      });
    }, milliseconds);
    // Both settlement handlers remain attached to late responses/rejections.
    // A timed-out signing POST may still commit; only a status check confirms it.
    Promise.resolve()
      .then(() => {
        if (finished || options.signal?.aborted)
          throw new DOMException("Request retired", "AbortError");
        return work();
      })
      .then(
        value => settle(() => resolve(value)),
        error => settle(() => reject(error))
      );
  });
}
