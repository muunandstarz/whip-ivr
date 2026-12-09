import type { Express, RequestHandler, Response } from "express";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { sdk } from "./_core/sdk";
import { storageGetSignedUrl } from "./storage";
import { toolByteRange } from "./academyToolsApi";
import { validToolAsset } from "./academyToolsAssets";
import { ACADEMY_IMAGE_CDN_ORIGIN } from "../shared/trainingAcademySecurity";
import { WALKTHROUGH_ASSETS } from "./avowprintWalkthroughAssets";
import { authenticateAvowGoogleRequest } from "./avowGoogleAuth";
import { getApplicationAccess } from "./avowWorkspaceAccess";
import type { AvowActor } from "./avowprintService";

const VERSION = "avowprint-20261208-v2";
const IDS = new Set(["total-loss", "standalone"]);
const RESOURCES = new Set(["video", "captions", "transcript"]);
const PREFIX = "/api/avowprint/walkthroughs";
const TEXT_LIMIT = 1_000_000;
const TIMEOUT_MS = 120_000;

function privateMedia(res: Response) {
  res.set({
    "Cache-Control": "private, no-store, max-age=0",
    Pragma: "no-cache",
    Vary: "Cookie, Origin, X-Impersonate-Handler-Id",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Frame-Options": "SAMEORIGIN",
    "Content-Security-Policy": "default-src 'none'; sandbox; frame-ancestors 'self'",
  });
}

/** Read-only team help, independent of signing, Academy enrollment and progress. */
export const walkthroughMediaHandler: RequestHandler = async (req, res) => {
  privateMedia(res);
  // Never trust req.user, caller-selected identity headers or cron credentials.
  const id = typeof req.params.id === "string" ? req.params.id : "";
  let user: AvowActor | null = null;
  let admitted = false;
  // Total-loss help must never invoke Google or inherit its workspace admission.
  // Standalone help can use Google alone, but only with current active admission.
  if (id === "standalone") {
    const google = await authenticateAvowGoogleRequest(req).catch(() => null);
    if (google?.avowGoogleVerified === true && Number.isSafeInteger(google.id) && google.id > 0 && !(google as AvowActor).isCron) {
      const access = await getApplicationAccess(google).catch(() => null);
      if (access?.workspace) { user = google; admitted = true; }
    }
  }
  if (!user) {
    const claims = await sdk.authenticateRequest(req).catch(() => null);
    if (claims && (claims as AvowActor & { avowGoogleVerified?: boolean }).avowGoogleVerified !== true) user = claims;
  }
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0 || user.isCron) {
    res.status(401).type("text").send("Sign in to open walkthrough media."); return;
  }
  // Native video cannot send preview headers. As in Academy media, an actual
  // signed-in admin may supply a well-formed preview header for read-only help.
  const preview = req.headers["x-impersonate-handler-id"];
  const flags = user as typeof user & { isImpersonating?: boolean; impersonating?: boolean };
  if (flags.isImpersonating || flags.impersonating || (preview !== undefined &&
    (admitted || user.role !== "admin" || typeof preview !== "string" || !/^[1-9]\d*$/.test(preview) || !Number.isSafeInteger(Number(preview))))) {
    res.status(403).type("text").send("Media unavailable for this identity."); return;
  }
  if (!admitted && !(await getApplicationAccess(user).catch(() => null))?.claimsDesk) {
    res.status(403).type("text").send("Media unavailable for this identity."); return;
  }
  const fetchSite = req.headers["sec-fetch-site"];
  const origin = req.headers.origin;
  // The managed ingress terminates TLS. Match AvowPrint's isolated origin
  // handling without enabling broad Express trust-proxy behavior.
  const forwarded = req.headers["x-forwarded-proto"];
  const protocol = typeof forwarded === "string" && /^(https|http)$/.test(forwarded) ? forwarded : req.protocol;
  if ((fetchSite !== undefined && fetchSite !== "same-origin" && fetchSite !== "none") ||
    (origin !== undefined && origin !== `${protocol}://${req.get("host")}`)) {
    res.status(403).type("text").send("Same-origin media only."); return;
  }

  const resource = typeof req.params.resource === "string" ? req.params.resource : "";
  const set = IDS.has(id) && Object.hasOwn(WALKTHROUGH_ASSETS, id) ? WALKTHROUGH_ASSETS[id] : undefined;
  const asset = set && RESOURCES.has(resource) && Object.hasOwn(set, resource)
    ? set[resource as "video" | "captions" | "transcript"] : undefined;
  if (!set || set.version !== VERSION || !asset || !validToolAsset(asset) ||
    !["GET", "HEAD"].includes(req.method) || req.path !== `${PREFIX}/${id}/${resource}` ||
    Object.keys(req.query).length || req.originalUrl.includes("?")) {
    res.status(404).type("text").send("Approved walkthrough media not found."); return;
  }
  const expectedMime = resource === "video" ? "video/mp4" : resource === "captions" ? "text/vtt" : "text/markdown";
  if (asset.mime !== expectedMime || (resource !== "video" && asset.bytes > TEXT_LIMIT)) {
    res.status(503).type("text").send("Walkthrough media unavailable."); return;
  }
  let range: ReturnType<typeof toolByteRange>;
  try { range = toolByteRange(req.headers.range, asset.bytes); }
  catch { res.set("Content-Range", `bytes */${asset.bytes}`).status(416).end(); return; }
  if (resource !== "video" && range) { res.status(416).end(); return; }

  const controller = new AbortController();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const cancelBody = () => { void reader?.cancel().catch(() => {}); };
  controller.signal.addEventListener("abort", cancelBody, { once: true });
  const stop = () => { if (!res.writableEnded) controller.abort(); };
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  req.once("aborted", stop);
  res.once("close", stop);
  if (req.aborted || res.destroyed) controller.abort();
  try {
    const signed = await storageGetSignedUrl(asset.key);
    controller.signal.throwIfAborted();
    const url = new URL(signed);
    if (url.origin !== ACADEMY_IMAGE_CDN_ORIGIN || url.username || url.password || url.hash) throw new Error("Unapproved storage origin");
    const response = await fetch(signed, {
      method: req.method === "HEAD" ? "HEAD" : "GET",
      redirect: "error",
      signal: controller.signal,
      headers: range ? { Range: `bytes=${range.from}-${range.to}` } : {},
    });
    reader = response.body?.getReader();
    controller.signal.throwIfAborted();
    const size = range ? range.to - range.from + 1 : asset.bytes;
    const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    const contentRange = response.headers.get("content-range");
    const encoding = response.headers.get("content-encoding");
    if (response.status !== (range ? 206 : 200) || response.redirected || mime !== expectedMime ||
      response.headers.get("content-length") !== String(size) ||
      (encoding !== null && encoding !== "identity") ||
      contentRange !== (range ? `bytes ${range.from}-${range.to}/${asset.bytes}` : null)) throw new Error("Unexpected media response");

    const headers = () => {
      res.set("Content-Type", `${expectedMime}${resource === "video" ? "" : "; charset=utf-8"}`);
      res.set("Content-Length", String(size));
      if (resource === "video") res.set("Accept-Ranges", "bytes");
      if (range) res.set("Content-Range", `bytes ${range.from}-${range.to}/${asset.bytes}`);
      if (resource === "transcript") res.set("Content-Disposition", 'inline; filename="AvowPrint-walkthrough-transcript.md"');
      res.status(range ? 206 : 200);
    };
    if (req.method === "HEAD") { headers(); res.end(); return; }
    if (!reader) throw new Error("Media body missing");
    const body = reader;
    const boundedBody = async function* () {
      let received = 0;
      while (true) {
        controller.signal.throwIfAborted();
        const { done, value } = await body.read();
        controller.signal.throwIfAborted();
        if (done) break;
        received += value.byteLength;
        if (received > size) throw new Error("Media exceeded approved size");
        yield value;
      }
      if (received !== size) throw new Error("Media was truncated");
    };
    if (resource !== "video") {
      const chunks: Uint8Array[] = [];
      for await (const chunk of boundedBody()) chunks.push(chunk);
      const bytes = Buffer.concat(chunks);
      if (createHash("sha256").update(bytes).digest("hex") !== asset.sha256) throw new Error("Media verification failed");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (resource === "captions" && !/^WEBVTT(?:[ \t][^\r\n]*)?(?:\r?\n|$)/.test(text)) throw new Error("Invalid captions");
      headers(); res.end(bytes); return;
    }
    // Video ranges cannot be whole-object hash checked. The private approval
    // manifest pins its hash; streamed delivery enforces exact MIME and bounds.
    headers();
    await pipeline(Readable.from(boundedBody()), res);
  } catch {
    controller.abort();
    if (!res.headersSent && !res.destroyed) {
      for (const header of ["Content-Length", "Content-Range", "Content-Disposition", "Accept-Ranges"]) res.removeHeader(header);
      res.status(503).type("text").send("Walkthrough media temporarily unavailable. Please retry.");
    } else if (!res.writableEnded) res.destroy();
  } finally {
    clearTimeout(timer);
    controller.signal.removeEventListener("abort", cancelBody);
    cancelBody();
    req.off("aborted", stop);
    res.off("close", stop);
  }
};

export function registerWalkthroughApi(app: Express) {
  app.get(`${PREFIX}/:id/:resource`, walkthroughMediaHandler);
  app.use(PREFIX, (_req, res) => {
    privateMedia(res);
    res.status(404).type("text").send("Walkthrough media not found.");
  });
}
