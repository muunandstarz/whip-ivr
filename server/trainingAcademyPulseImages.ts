import { createHash } from "node:crypto";
import registry from "./trainingAcademyPulseAssets.json";
import { storageGetSignedUrl } from "./storage";
import { ACADEMY_IMAGE_CDN_ORIGIN } from "../shared/trainingAcademySecurity";

// Server-only fixed inventory. No request-supplied key, URL, image ID or file path.
const approved = {
  "pulse-home": { keySha256: "14992a2219f251a62876fee59ad638156c325dfdde3e646be619a48ec63c0773", marker: "__ACADEMY_PRIVATE_PULSE_HOME_PNG__", bytes: 455561, sha256: "9e6bc97353936b787d45db3c097cf4350a0ab5580a609b651fae2e282c0a107a" },
  "pulse-quality": { keySha256: "384ec6628a039043f9c6551510cb70f371f8dd1f4f73866d5c63d039860d9700", marker: "__ACADEMY_PRIVATE_PULSE_QUALITY_PNG__", bytes: 500468, sha256: "07ffc6747d677a896328065ec02a7cfadc8ec4a32c748281b0ffc33b9e31cee9" },
} as const;
export const PULSE_IMAGE_TIMEOUT_MS = 10_000;
const pngMagic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** Bound even the signing step; storage errors/URLs are never returned or logged. */
function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const stop = () => reject(new Error("Pulse image request stopped"));
    signal.addEventListener("abort", stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

async function verifiedImage(id: keyof typeof approved, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  const asset = registry[id];
  const expected = approved[id];
  if (!asset || !/^private\/[A-Za-z0-9_/-]+\.png$/.test(asset.key) || asset.key.includes("..") ||
    createHash("sha256").update(asset.key).digest("hex") !== expected.keySha256 ||
    asset.mime !== "image/png" || asset.bytes !== expected.bytes || asset.bytes > 600_000 ||
    asset.sha256 !== expected.sha256 || asset.width !== 1280 || asset.height !== 942)
    throw new Error("Unapproved Pulse image registry");
  const signed = await abortable(storageGetSignedUrl(asset.key), signal);
  signal.throwIfAborted();
  const url = new URL(signed);
  if (url.origin !== ACADEMY_IMAGE_CDN_ORIGIN || url.username || url.password || url.hash)
    throw new Error("Unapproved Pulse image origin");
  const response = await abortable(fetch(signed, { method: "GET", redirect: "error", cache: "no-store", signal }), signal);
  let consumed = false;
  try {
    if (response.status !== 200 || response.redirected || (response.url && response.url !== signed) ||
      response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "image/png" ||
      response.headers.get("content-length") !== String(expected.bytes) || !response.body)
      throw new Error("Unexpected Pulse image response");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    try {
      while (true) {
        const { done, value } = await abortable(reader.read(), signal);
        if (done) break;
        received += value.byteLength;
        if (received > expected.bytes) throw new Error("Pulse image exceeded approved size");
        chunks.push(value);
      }
      consumed = true;
    } finally {
      if (!consumed) await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    signal.throwIfAborted();
    const bytes = Buffer.concat(chunks);
    if (received !== expected.bytes || !bytes.subarray(0, 8).equals(pngMagic) ||
      bytes.toString("ascii", 12, 16) !== "IHDR" || bytes.readUInt32BE(16) !== 1280 || bytes.readUInt32BE(20) !== 942 ||
      createHash("sha256").update(bytes).digest("hex") !== expected.sha256)
      throw new Error("Pulse image verification failed");
    return "data:image/png;base64," + bytes.toString("base64");
  } finally {
    if (!consumed && response.body && !response.body.locked) await response.body.cancel().catch(() => {});
  }
}

/** Called only after the existing module authentication/catalog check. Failure
 * sets just the relevant fixed src to empty; its native renderer shows guidance
 * instead of constructing an image. Never cache private bytes across requests. */
export async function hydratePulseLessonImages(html: string, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  const single = /\bconst SINGLE=(\{[^\r\n]*?\});/.exec(html);
  if (!single || JSON.parse(single[1]).id !== "o-pulse" ||
    !html.includes("/* academy-owner-pulse-images: compatible rendering only */"))
    throw new Error("Pulse image lesson identity mismatch");
  const ids = Object.keys(approved) as (keyof typeof approved)[];
  for (const id of ids) if (html.split(approved[id].marker).length !== 2)
    throw new Error("Pulse image marker mismatch");
  const values = await Promise.all(ids.map(async id => {
    const controller = new AbortController();
    const stop = () => controller.abort();
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) controller.abort();
    const timer = setTimeout(stop, PULSE_IMAGE_TIMEOUT_MS);
    try { return await verifiedImage(id, controller.signal); }
    catch { return ""; }
    finally { clearTimeout(timer); signal.removeEventListener("abort", stop); }
  }));
  signal.throwIfAborted();
  return ids.reduce((result, id, index) => result.replace(approved[id].marker, () => values[index]), html);
}
