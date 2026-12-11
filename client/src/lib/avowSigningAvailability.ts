export type AvowOpeningFailure = "invitation" | "temporary" | "rate_limited";

function code(error: unknown): unknown {
  return (error as { data?: { code?: unknown } } | null)?.data?.code;
}

export function avowOpeningFailure(error: unknown): AvowOpeningFailure {
  if (code(error) === "TOO_MANY_REQUESTS") return "rate_limited";
  const message = (error as { message?: unknown } | null)?.message;
  if (code(error) === "FORBIDDEN" &&
      message === "This private invitation is invalid, expired or revoked.")
    return "invitation";
  // Never expose raw server messages or assume a network/origin error is expiry.
  return "temporary";
}

/** Recover a lost opening response with ONE read-only status check, never replay open. */
export async function recoverAvowOpening<T>(
  open: () => Promise<T>,
  check: () => Promise<T>,
  signal: AbortSignal
): Promise<T> {
  try {
    return await open();
  } catch (error) {
    const failureCode = code(error);
    if (signal.aborted || (failureCode !== undefined &&
        failureCode !== "INTERNAL_SERVER_ERROR" && failureCode !== "TIMEOUT"))
      throw error;
    // Give an interrupted server/connection a brief chance to recover. The
    // caller's existing deadline bounds both attempts and retires this signal.
    await new Promise<void>((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer);
        reject(new DOMException("Request retired", "AbortError"));
      };
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", abort);
        resolve();
      }, 750);
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
    });
    if (signal.aborted) throw new DOMException("Request retired", "AbortError");
    return check();
  }
}
