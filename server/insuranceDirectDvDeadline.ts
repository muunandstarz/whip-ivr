export class DvReadStopped extends Error {
  constructor(public readonly reason: "timeout" | "cancelled") {
    super(reason);
    this.name = "DvReadStopped";
  }
}

/** Observe late rejections; a retired operation cannot resume the reader pipeline. */
export async function withinDvDeadline<T>(operation: () => Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw new DvReadStopped(signal.reason === "timeout" ? "timeout" : "cancelled");
  let stop!: () => void;
  const interrupted = new Promise<never>((_resolve, reject) => {
    stop = () => reject(new DvReadStopped(signal.reason === "timeout" ? "timeout" : "cancelled"));
    signal.addEventListener("abort", stop, { once: true });
  });
  try {
    return await Promise.race([operation(), interrupted]);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}
