import type { Express, RequestHandler } from "express";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createHash } from "node:crypto";
import { sdk } from "./_core/sdk";
import { storageGetSignedUrl } from "./storage";
import { TOOL_ASSETS, validToolAsset } from "./academyToolsAssets";
import { getToolModule, toolMediaReady } from "../shared/academyToolsCatalog";
import { ACADEMY_IMAGE_CDN_ORIGIN } from "../shared/trainingAcademySecurity";
export function toolByteRange(value: unknown, size: number): { from: number; to: number } | null {
  if (value === undefined) return null;
  if (typeof value !== "string") throw new Error("Invalid range");
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) throw new Error("Invalid range");
  const from = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const to = match[1] ? match[2] ? Math.min(size - 1, Number(match[2])) : size - 1 : size - 1;
  if (![from, to].every(Number.isSafeInteger) || from < 0 || from >= size || to < from) throw new Error("Invalid range");
  return { from, to };
}
export const toolMediaHandler: RequestHandler = async (req, res) => {
  res.set({ "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie, Origin, X-Impersonate-Handler-Id",
    "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cross-Origin-Resource-Policy": "same-origin", "X-Frame-Options": "SAMEORIGIN" });
  const user = await sdk.authenticateRequest(req).catch(() => null);
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0 || (user as typeof user & { isCron?: boolean }).isCron) { res.status(401).type("text").send("Sign in to open Tools media."); return; }
  // Same-origin native video cannot send preview headers; media is read-only for
  // every signed-in team account. A supplied malformed/non-admin preview fails closed.
  const preview = req.headers["x-impersonate-handler-id"];
  const flags = user as typeof user & { isImpersonating?: boolean; impersonating?: boolean };
  if (flags.isImpersonating || flags.impersonating || (preview !== undefined && (user.role !== "admin" || typeof preview !== "string" || !/^[1-9]\d*$/.test(preview) || !Number.isSafeInteger(Number(preview))))) {
    res.status(403).type("text").send("Media unavailable for this identity."); return;
  }
  if (req.headers["sec-fetch-site"] === "cross-site") { res.status(403).type("text").send("Same-origin media only."); return; }
  if (req.headers.origin) {
    const expected = `${req.protocol}://${req.get("host")}`;
    if (req.headers.origin !== expected) { res.status(403).type("text").send("Same-origin media only."); return; }
  }
  const id = typeof req.params.id === "string" ? req.params.id : "";
  const module = getToolModule(id);
  const resource = typeof req.params.resource === "string" ? req.params.resource : "";
  const set = Object.hasOwn(TOOL_ASSETS, id) ? TOOL_ASSETS[id] : undefined;
  const asset = set && ["video", "captions", "transcript"].includes(resource) ? set[resource as "video" | "captions" | "transcript"] : undefined;
  if (!module || !toolMediaReady(module) || !set || set.version !== module.version || !asset || !validToolAsset(asset) || Object.keys(req.query).length) {
    res.status(404).type("text").send("Approved Tools media not found."); return;
  }
  const expectedMime = resource === "video" ? "video/mp4" : resource === "captions" ? "text/vtt" : "text/markdown";
  if (asset.mime !== expectedMime || (resource !== "video" && asset.bytes > 1_000_000)) { res.status(503).type("text").send("Tools media unavailable."); return; }
  let range: ReturnType<typeof toolByteRange>;
  try { range = toolByteRange(req.headers.range, asset.bytes); }
  catch { res.set("Content-Range", `bytes */${asset.bytes}`).status(416).end(); return; }
  if (resource !== "video" && range) { res.status(416).end(); return; }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  const stop = () => { if (!res.writableEnded) controller.abort(); };
  res.once("close", stop);
  try {
    const signed = await storageGetSignedUrl(asset.key);
    const url = new URL(signed);
    if (url.origin !== ACADEMY_IMAGE_CDN_ORIGIN || url.username || url.password || url.hash) throw new Error("Unapproved storage origin");
    const response = await fetch(signed, { method: req.method === "HEAD" ? "HEAD" : "GET", redirect: "error", signal: controller.signal,
      headers: range ? { Range: `bytes=${range.from}-${range.to}` } : {} });
    const size = range ? range.to - range.from + 1 : asset.bytes;
    const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (response.status !== (range ? 206 : 200) || mime !== expectedMime || Number(response.headers.get("content-length")) !== size ||
      (range && response.headers.get("content-range") !== `bytes ${range.from}-${range.to}/${asset.bytes}`)) throw new Error("Unexpected media response");
    res.set("Content-Type", `${expectedMime}${resource === "video" ? "" : "; charset=utf-8"}`);
    res.set("Content-Length", String(size));
    if (resource === "video") res.set("Accept-Ranges", "bytes");
    if (range) res.set("Content-Range", `bytes ${range.from}-${range.to}/${asset.bytes}`);
    if (resource === "transcript") res.set("Content-Disposition", 'inline; filename="Tools-transcript.md"');
    if (req.method === "HEAD") { res.status(range ? 206 : 200).end(); return; }
    if (!response.body) throw new Error("Media body missing");
    const body = response.body;
    const boundedBody = async function* () {
      let received = 0;
      for await (const chunk of body as any) {
        received += chunk.byteLength;
        if (received > size) throw new Error("Media exceeded approved size");
        yield chunk as Uint8Array;
      }
      if (received !== size) throw new Error("Media was truncated");
    };
    if (resource !== "video") {
      const chunks: Uint8Array[] = [];
      for await (const chunk of boundedBody()) chunks.push(chunk);
      const bytes = Buffer.concat(chunks);
      if (bytes.length !== size || createHash("sha256").update(bytes).digest("hex") !== asset.sha256 || (resource === "captions" && !bytes.toString("utf8").startsWith("WEBVTT"))) throw new Error("Media verification failed");
      res.status(200).send(bytes); return;
    }
    // Range video is streamed without exposing the signed URL or caching member data.
    // Approval hashes are in the server manifest; ranged streams enforce MIME/size.
    res.status(range ? 206 : 200);
    await pipeline(Readable.from(boundedBody()), res);
  } catch {
    if (!res.headersSent) {
      res.removeHeader("Content-Length");
      res.status(503).type("text").send("Tools media temporarily unavailable. Retry in Academy.");
    }
    else res.destroy();
  } finally { clearTimeout(timer); res.off("close", stop); }
};
export function registerAcademyToolsApi(app: Express) {
  app.get("/api/academy-tools/:id/:resource", toolMediaHandler);
  app.use("/api/academy-tools", (_req, res) => res.set("Cache-Control", "private, no-store").status(404).type("text").send("Tools media not found."));
}
