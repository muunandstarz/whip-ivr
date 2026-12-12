import { AVOW_ARTIFACT_RANGE_BYTES as RANGE_BYTES } from "@shared/avowArtifactTransport";

const MAX_ARTIFACT_BYTES = 150 * 1024 * 1024;
const nativeArtifact = /^\/api\/avowprint\/artifacts\/[a-f0-9-]{36}$/i;

/** Exact same-origin native artifact URLs only; unrelated PDF consumers retain
 * their current fetch semantics. Never send authenticated ranges to a new host. */
export function isAvowArtifactUrl(src: string): boolean {
  try {
    const base = typeof location === "undefined" ? "http://localhost" : location.origin;
    const url = new URL(src, base);
    return url.origin === base && nativeArtifact.test(url.pathname) && !url.hash;
  } catch { return false; }
}
function unavailable(): never { throw new Error("The private PDF could not be loaded completely. Refresh access and try again."); }

async function boundedBody(response: Response, maximum: number, signal?: AbortSignal | null): Promise<ArrayBuffer> {
  const reader = response.body?.getReader?.();
  if (!reader) {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maximum) return unavailable();
    return buffer;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      signal?.throwIfAborted();
      const result = await reader.read();
      if (result.done) break;
      size += result.value.byteLength;
      if (size > maximum) { await reader.cancel(); return unavailable(); }
      chunks.push(result.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes.buffer;
}

/** Read-only sequential ranges keep each response below the deployed gateway
 * ceiling without multiplying whole-artifact reads for ordinary <=20 MiB PDFs.
 * The server reauthorizes every range and releases immutable bytes.
 * No document, signing, upload, or storage mutation is performed here. */
export async function fetchAvowPdfBytes(src: string, options: RequestInit = {}): Promise<ArrayBuffer> {
  if (!isAvowArtifactUrl(src)) {
    const response = await fetch(src, options);
    if (!response.ok) return unavailable();
    return response.arrayBuffer();
  }
  let output: Uint8Array | undefined;
  let total = 0, offset = 0, etag: string | null = null, digest: string | null = null;
  while (!output || offset < total) {
    options.signal?.throwIfAborted();
    const end = output ? Math.min(offset + RANGE_BYTES, total) - 1 : RANGE_BYTES - 1;
    const headers = new Headers(options.headers);
    headers.set("Range", `bytes=${offset}-${end}`);
    const response = await fetch(src, { ...options, method: "GET", headers, credentials: "same-origin", cache: "no-store" });
    if (response.status === 200 && offset === 0) {
      // Compatibility with older servers is restricted to one genuinely small
      // response, never a silent full-file fallback after a failed range.
      const length = Number(response.headers.get("content-length") || 0);
      if (length > RANGE_BYTES) { await response.body?.cancel(); return unavailable(); }
      const bytes = await boundedBody(response, RANGE_BYTES, options.signal);
      if (!bytes.byteLength || bytes.byteLength > RANGE_BYTES) return unavailable();
      return bytes;
    }
    if (response.status !== 206) return unavailable();
    const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get("content-range") || "");
    if (!match) return unavailable();
    const start = Number(match[1]), stop = Number(match[2]), size = Number(match[3]);
    if (![start, stop, size].every(Number.isSafeInteger) || size < 1 || size > MAX_ARTIFACT_BYTES ||
      start !== offset || stop !== Math.min(end, size - 1) || stop < start || stop - start + 1 > RANGE_BYTES ||
      (output && size !== total)) return unavailable();
    const currentEtag = response.headers.get("etag"), currentDigest = response.headers.get("x-avow-sha256");
    if (output && (currentEtag !== etag || currentDigest !== digest)) return unavailable();
    if (!output) {
      if (currentDigest && !/^[a-f0-9]{64}$/i.test(currentDigest)) return unavailable();
      total = size; etag = currentEtag; digest = currentDigest;
      output = new Uint8Array(total);
    }
    const bytes = new Uint8Array(await boundedBody(response, stop - start + 1, options.signal));
    if (bytes.byteLength !== stop - start + 1) return unavailable();
    output.set(bytes, offset); offset += bytes.length;
  }
  options.signal?.throwIfAborted();
  if (digest && globalThis.crypto?.subtle) {
    const hash = await crypto.subtle.digest("SHA-256", output!.buffer as ArrayBuffer);
    const actual = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
    if (actual !== digest.toLowerCase()) return unavailable();
  }
  return output!.buffer as ArrayBuffer;
}
