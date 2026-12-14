import type { AttachmentSlot, AvowDocument } from "@shared/avowprint";
import { AVOW_UPLOAD_CHUNK_BYTES, AVOW_UPLOAD_MULTIPART_BYTES, avowUploadChunks, avowUploadManifestSchema, type AvowUploadProgress } from "@shared/avowUpload";

export type UploadAvowAssetsInput = {
  id: string; revision: number; slot: AttachmentSlot; files: File[]; append?: boolean;
  signal?: AbortSignal; onProgress?: (progress: AvowUploadProgress) => void;
};
export class AvowUploadError extends Error {
  constructor(message: string, public readonly uncertain: boolean, public readonly status?: number) { super(message); this.name = "AvowUploadError"; }
}
export const AVOW_UPLOAD_REQUEST_TIMEOUT_MS = 120_000;
const CHUNK_ATTEMPT_TIMEOUT_MS = 40_000, CHUNK_MAX_ATTEMPTS = 3;
const transientStatuses = new Set([408, 429, 500, 502, 503, 504, 522, 524]);
const checkMessage = "Check retained files and refresh the document before uploading again. The final document upload was not retried automatically.";
async function responseJson(response: Response, uncertain: boolean): Promise<any> {
  let value: any;
  try { value = await response.json(); }
  catch { throw new AvowUploadError(`The upload gateway returned an unreadable response (HTTP ${response.status}). ${checkMessage}`, uncertain, response.status); }
  if (!response.ok) {
    const message = typeof value?.message === "string" && value.message.length <= 1200 && !/[<>]|https?:\/\//i.test(value.message) ? value.message : `The upload request failed (HTTP ${response.status}).`;
    throw new AvowUploadError(uncertain && (response.status >= 500 || response.status === 408) ? `${message} ${checkMessage}` : message, uncertain, response.status);
  }
  return value;
}
/** Abort the actual transport, including response-body consumption. Never unlock
 * by racing a timer against a still-running document mutation. */
async function requestJson(url: string, options: RequestInit, uncertain: boolean, parent?: AbortSignal, timeoutMs = AVOW_UPLOAD_REQUEST_TIMEOUT_MS): Promise<any> {
  parent?.throwIfAborted();
  const controller = new AbortController();
  const abort = () => controller.abort(parent?.reason);
  parent?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(new DOMException("The upload request timed out.", "TimeoutError")), timeoutMs);
  try { return await responseJson(await fetch(url, { ...options, signal: controller.signal }), uncertain); }
  catch (error) {
    // A stalled error body must not disguise a known 403/409/integrity/expiry
    // response as a transient network timeout eligible for a chunk retry.
    const fatalResponse = error instanceof AvowUploadError && error.status !== undefined && error.status >= 400 && !transientStatuses.has(error.status) && !parent?.aborted;
    if (controller.signal.aborted && !fatalResponse) throw controller.signal.reason;
    throw error;
  }
  finally { clearTimeout(timer); parent?.removeEventListener("abort", abort); }
}
function transientChunkError(error: unknown) {
  if (error instanceof AvowUploadError) return error.status !== undefined && transientStatuses.has(error.status);
  return error instanceof TypeError || (error instanceof DOMException && ["NetworkError", "TimeoutError"].includes(error.name));
}
function retryDelay(ms: number, signal?: AbortSignal) {
  signal?.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => { clearTimeout(timer); signal?.removeEventListener("abort", abort); };
    const abort = () => { cleanup(); reject(signal?.reason); };
    const timer = setTimeout(() => { cleanup(); resolve(); }, ms);
    signal?.addEventListener("abort", abort, { once: true });
  });
}
async function uploadChunk(url: string, options: RequestInit, signal?: AbortSignal): Promise<void> {
  // Three sequential attempts share one 120-second chunk budget. The exact Blob,
  // session/index and digest are reused; no new session or document is created.
  const deadline = Date.now() + AVOW_UPLOAD_REQUEST_TIMEOUT_MS;
  for (let attempt = 0; attempt < CHUNK_MAX_ATTEMPTS; attempt++) {
    try {
      const accepted = await requestJson(url, options, false, signal, Math.min(CHUNK_ATTEMPT_TIMEOUT_MS, Math.max(1, deadline - Date.now())));
      if (accepted?.accepted !== true) throw new AvowUploadError("A private upload chunk was not confirmed. No document was submitted.", false);
      return;
    } catch (error) {
      if (signal?.aborted || !transientChunkError(error)) throw error;
      if (attempt === CHUNK_MAX_ATTEMPTS - 1 || Date.now() >= deadline) {
        throw new AvowUploadError(`A private upload chunk could not be confirmed after ${attempt + 1} attempts. No document was submitted. Unused staging expires within 30 minutes; refresh before uploading again.`, false);
      }
      await retryDelay(Math.min(250 * (attempt + 1), deadline - Date.now()), signal);
    }
  }
}
function confirmedDocument(value: any, input: UploadAvowAssetsInput): AvowDocument {
  if (!value || value.id !== input.id || !Number.isSafeInteger(value.revision) || value.revision <= input.revision || !value.draft || !Array.isArray(value.assets))
    throw new AvowUploadError(`The upload response did not confirm the saved document. ${checkMessage}`, true);
  return value as AvowDocument;
}
async function digest(bytes: ArrayBuffer) {
  if (!globalThis.crypto?.subtle) throw new Error("Secure upload integrity checks require an HTTPS browser context.");
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), byte => byte.toString(16).padStart(2, "0")).join("");
}
/** Only identical staging chunks may be retried. Session creation, multipart and
 * final commit are one-shot. An uncertain final mutation never falls back to
 * multipart, cancels staging or creates another session. Original bytes stay intact.
 */
export async function uploadAvowAssets(input: UploadAvowAssetsInput): Promise<AvowDocument> {
  const { id, revision, slot, files, append, signal } = input;
  const totalBytes = files.reduce((n, file) => n + file.size, 0);
  if (!files.length || files.length > 20 || files.some(file => file.size < 1 || file.size > 50 * 1024 * 1024) || totalBytes > 100 * 1024 * 1024 || (append !== undefined && slot !== "document"))
    throw new AvowUploadError("Choose 1–20 files, 50 MB per file and 100 MB per upload. Appending is available for document sources only.", false);
  let uploadedBytes = 0;
  const progress = (phase: AvowUploadProgress["phase"]) => { try { input.onProgress?.({ phase, uploadedBytes, totalBytes }); } catch { /* UI feedback must never change mutation semantics. */ } };
  const base = `/api/avowprint/documents/${encodeURIComponent(id)}`;
  progress("preparing");
  if (totalBytes <= AVOW_UPLOAD_MULTIPART_BYTES) {
    const body = new FormData(); body.set("slot", slot); body.set("revision", String(revision));
    files.forEach(file => body.append("files", file));
    if (append !== undefined) body.set("append", String(append));
    progress("uploading");
    try {
      const value = await requestJson(`${base}/assets`, { method: "POST", credentials: "same-origin", body }, true, signal);
      progress("processing");
      const doc = confirmedDocument(value, input);
      uploadedBytes = totalBytes; progress("processing"); return doc;
    } catch (error) {
      if (error instanceof AvowUploadError) throw error;
      throw new AvowUploadError(`The upload could not be confirmed. ${checkMessage}`, true);
    }
  }
  let sessionId: string | undefined, submitted = false;
  try {
    const manifest = avowUploadManifestSchema.parse({ revision, slot, ...(append !== undefined ? { append } : {}), files: await Promise.all(files.map(async file => ({ filename: file.name.slice(0, 240) || "document", size: file.size, sha256: await digest(await file.arrayBuffer()) }))) });
    signal?.throwIfAborted();
    const session = await requestJson(`${base}/uploads`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(manifest) }, false, signal);
    if (typeof session?.id !== "string" || !/^[a-f0-9-]{36}$/i.test(session.id)) throw new AvowUploadError("The private upload session could not be confirmed. No document was submitted.", false);
    sessionId = session.id;
    const plan = avowUploadChunks(manifest);
    progress("uploading");
    for (let index = 0; index < plan.length; index++) {
      signal?.throwIfAborted();
      const part = plan[index];
      const body = files[part.fileIndex].slice(part.offset, part.offset + part.size);
      const hash = await digest(await body.arrayBuffer());
      await uploadChunk(`${base}/uploads/${sessionId}/chunks/${index}`, { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/octet-stream", "X-Avow-Chunk-SHA256": hash }, body }, signal);
      uploadedBytes += part.size; progress("uploading");
    }
    signal?.throwIfAborted();
    // This is the sole final mutation. No cancellation/retry after this point:
    // abort/network failure does not establish whether the server committed.
    submitted = true; progress("processing");
    return confirmedDocument(await requestJson(`${base}/uploads/${sessionId}/commit`, { method: "POST", credentials: "same-origin" }, true, signal), input);
  } catch (error) {
    if (sessionId && !submitted) {
      // Best effort cleanup has its own short deadline, not the aborted signal.
      await fetch(`${base}/uploads/${sessionId}`, { method: "DELETE", credentials: "same-origin", signal: AbortSignal.timeout(5000) }).catch(() => undefined);
    }
    if (error instanceof AvowUploadError) throw error;
    throw new AvowUploadError(submitted ? `The final upload could not be confirmed. ${checkMessage}` : "The private upload did not finish staging. No document was submitted. Unused staging expires within 30 minutes; refresh before uploading again.", submitted);
  }
}
export { AVOW_UPLOAD_CHUNK_BYTES };
