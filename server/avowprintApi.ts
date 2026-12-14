import express, { type Express, type Request, type Response } from "express";
import multer from "multer";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { attachmentSlots } from "../shared/avowprint";
import { assertAvowActor, avowPrintService, MAX_FILE_BYTES, MAX_UPLOAD_BYTES, type AvowActor, type AvowContext } from "./avowprintService";
import { registerWalkthroughApi } from "./avowprintWalkthroughApi";
import { resolveAvowPrincipal, resolveAvowPrincipalForResource } from "./avowPrincipal";
import { AVOW_UPLOAD_CHUNK_BYTES, avowUploadHash, avowUploadManifestSchema } from "../shared/avowUpload";
import { createAvowUploadStaging, type AvowUploadStaging } from "./avowprintUploads";
import { AVOW_ARTIFACT_RANGE_BYTES } from "../shared/avowArtifactTransport";

const idSchema = z.string().uuid();
const multipartSchema = z.object({ slot: z.enum(attachmentSlots), revision: z.string().regex(/^[1-9]\d*$/).transform(Number).refine(n => Number.isSafeInteger(n) && n <= 2_147_483_646), append: z.enum(["true", "false"]).transform(value => value === "true").optional() }).strict().refine(input => input.append === undefined || input.slot === "document", "Appending is available for document sources only.");
const statuses: Record<string, number> = { UNAUTHORIZED: 401, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, BAD_REQUEST: 400, PRECONDITION_FAILED: 412, TOO_MANY_REQUESTS: 429 };
function apiError(res: Response, error: unknown) {
  if (error instanceof TRPCError) { res.status(statuses[error.code] ?? 500).json({ error: error.code, message: error.message }); return; }
  if (error instanceof multer.MulterError) { res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: "UPLOAD_LIMIT", message: "Upload accepts at most 20 files, 50 MB per file and 100 MB combined, with slot, revision and an optional document-only append field." }); return; }
  if (error && typeof error === "object" && "type" in error && error.type === "entity.too.large") { res.status(413).json({ error: "UPLOAD_LIMIT", message: "Upload chunk or manifest exceeds its bounded request limit. No document was changed." }); return; }
  if (error && typeof error === "object" && "type" in error && error.type === "entity.parse.failed") { res.status(400).json({ error: "BAD_REQUEST", message: "Upload metadata must be valid JSON." }); return; }
  if (error instanceof z.ZodError) { res.status(400).json({ error: "BAD_REQUEST", message: "Invalid document ID, slot, revision or append option. Only files, slot, revision and one optional document-only append=true/false field are accepted." }); return; }
  // Never reflect storage URLs, object keys, parser internals or key material.
  res.status(500).json({ error: "INTERNAL_SERVER_ERROR", message: "AvowPrint could not complete this request. No signing or sending occurred." });
}
const productionUploadOrigins = new Set([
  "https://whipclaimsivr.com",
  "https://www.whipclaimsivr.com",
  "https://avowprint.drivewhip.com",
  "https://whipivr-tyswfku7.manus.space",
  "https://whipclaimsdesk.manus.space",
]);
function canonicalOrigin(value: unknown): URL {
  if (typeof value !== "string") throw new Error("origin");
  const parsed = new URL(value);
  // Exact serialization excludes credentials, paths (even /), query, fragment,
  // whitespace, multiple origins and URL-parser normalization surprises.
  if (parsed.origin !== value || parsed.username || parsed.password || !["https:", "http:"].includes(parsed.protocol)) throw new Error("origin");
  // WHATWG URL also accepts comma/semicolon/underscore DNS names. An origin
  // policy must not mistake those malformed or combined values for a hostname.
  const hostname = parsed.hostname;
  if (!hostname.startsWith("[") && (hostname.length > 253 || !hostname.split(".").every(label => /^(?!-)[a-z0-9-]{1,63}(?<!-)$/.test(label)))) throw new Error("origin");
  return parsed;
}
export function assertAvowSameOrigin(req: Pick<Request, "headers" | "protocol">) {
  try {
    const site = req.headers["sec-fetch-site"];
    if (site !== undefined && site !== "same-origin" && site !== "none") throw new Error("fetch-site");
    // Fetch metadata is deny-only. Cookie uploads always require a valid Origin.
    const parsed = canonicalOrigin(req.headers.origin);
    if (process.env.NODE_ENV === "production") {
      // Managed ingress can rewrite Host to an internal service. Only explicit
      // application registration authorizes origins; no forwarded header does.
      // Presence, not truthiness: invalid/empty configuration must fail closed,
      // and an invalid primary must never fall back to PUBLIC_APP_URL/defaults.
      const configured = process.env.AVOWPRINT_PUBLIC_ORIGIN ?? process.env.PUBLIC_APP_URL;
      if (configured !== undefined) {
        const approved = canonicalOrigin(configured);
        if (approved.protocol !== "https:" || parsed.origin !== approved.origin) throw new Error("origin");
      } else if (!productionUploadOrigins.has(parsed.origin)) throw new Error("origin");
      return;
    }
    // Development preview still needs the exact request Host. Accept HTTPS
    // termination only as one protocol token, never a proxy chain or host hint.
    const forwarded = req.headers["x-forwarded-proto"];
    if (forwarded !== undefined && forwarded !== "https" && forwarded !== "http") throw new Error("protocol");
    const protocol = forwarded ?? req.protocol;
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
    if (typeof req.headers.host !== "string" || parsed.host !== req.headers.host || parsed.protocol !== `${protocol}:` || (parsed.protocol === "http:" && !local)) throw new Error("origin");
  } catch { throw new TRPCError({ code: "FORBIDDEN", message: "A same-origin browser request is required." }); }
}

// Bounded while parsing, not just after multer has buffered up to 20 x 50 MB.
function boundedMemoryStorage(): multer.StorageEngine {
  const totals = new WeakMap<Request, number>();
  return {
    _handleFile(req, file, callback) {
      const chunks: Buffer[] = []; let size = 0; let called = false;
      const finish = (err?: Error) => { if (called) return; called = true; callback(err ?? null, err ? undefined : { buffer: Buffer.concat(chunks), size }); };
      file.stream.on("data", (chunk: Buffer) => {
        if (called) return;
        const total = (totals.get(req) ?? 0) + chunk.length; totals.set(req, total); size += chunk.length;
        if (total > MAX_UPLOAD_BYTES) { chunks.length = 0; finish(new TRPCError({ code: "BAD_REQUEST", message: "Combined upload size exceeds 100 MB." })); return; }
        chunks.push(chunk);
      });
      file.stream.on("error", finish); file.stream.on("end", () => finish());
    },
    _removeFile(_req, file, callback) { delete (file as Partial<Express.Multer.File>).buffer; callback(null); },
  };
}
export type AvowApiDependencies = {
  authenticate(req: Request): Promise<AvowActor | null>;
  service: typeof avowPrintService;
  staging: AvowUploadStaging;
};
export function registerAvowPrintApi(app: Express, overrides: Partial<AvowApiDependencies> = {}) {
  registerWalkthroughApi(app);
  const deps: AvowApiDependencies = {
    async authenticate(req) { const { sdk } = await import("./_core/sdk"); return sdk.authenticateRequest(req).catch(() => null); },
    service: avowPrintService, staging: createAvowUploadStaging(), ...overrides,
  };
  const upload = multer({ storage: boundedMemoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: 20, fields: 3, fieldSize: 256, fieldNameSize: 32, parts: 23 } }).array("files", 20);
  async function context(req: Request, documentId?: string): Promise<AvowContext> {
    // Reject preview headers even before authentication performs its own user lookup.
    if (Object.keys(req.headers).some(k => k.toLowerCase() === "x-impersonate-handler-id")) throw new TRPCError({ code: "FORBIDDEN", message: "Exit Handler View before using AvowPrint." });
    const principal = await resolveAvowPrincipal(req, documentId, deps.authenticate);
    const ctx: AvowContext = { user: principal?.actor ?? null, userClaims: principal && !principal.google ? principal.actor : null, workspaceUser: principal?.google ? principal.actor : null, req }; assertAvowActor(ctx); return ctx;
  }
  app.post("/api/avowprint/documents/:id/assets", async (req, res) => {
    try {
      assertAvowSameOrigin(req);
      const id = idSchema.parse(req.params.id); const ctx = await context(req, id);
      await deps.service.authorize(ctx, id); // Before multer consumes ANY file data.
      const contentLength = req.headers["content-length"];
      if (contentLength && Number(contentLength) > MAX_UPLOAD_BYTES + 1024 * 1024) throw new TRPCError({ code: "BAD_REQUEST", message: "Upload request exceeds 100 MB plus multipart overhead." });
      await new Promise<void>((resolve, reject) => upload(req, res, error => error ? reject(error) : resolve()));
      const input = multipartSchema.parse(req.body);
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      const doc = await deps.service.upload(ctx, { id, ...input, files: files.map(f => ({ filename: f.originalname, bytes: f.buffer })) });
      res.setHeader("Cache-Control", "private, no-store"); res.json(doc);
    } catch (error) { apiError(res, error); }
  });
  // Every staging operation repeats the existing exact-origin, persisted scope,
  // principal and WRITE authorization BEFORE consuming incoming private bytes.
  const stagingBase = "/api/avowprint/documents/:id/uploads";
  async function uploadContext(req: Request, res: Response, readOnly = false) {
    res.setHeader("Cache-Control", "private, no-store");
    // Browsers omit Origin on same-origin GET. Status discloses metadata only,
    // like artifact GET; all writes keep the strict original CSRF policy.
    if (readOnly) {
      if (req.headers["sec-fetch-site"] === "cross-site") throw new TRPCError({ code: "FORBIDDEN", message: "Cross-site upload status requests are not accepted." });
    } else assertAvowSameOrigin(req);
    const id = idSchema.parse(req.params.id); const ctx = await context(req, id);
    await deps.service.authorize(ctx, id);
    return { id, ctx };
  }
  function parseBody(req: Request, res: Response, parser: express.RequestHandler) {
    return new Promise<void>((resolve, reject) => parser(req, res, error => error ? reject(error) : resolve()));
  }
  function finishUpload(ctx: AvowContext, id: string, sessionId: string, revision?: number) {
    // The durable claim is already non-replayable. Cleanup must never hold a
    // confirmed response (or a failure response) hostage to a storage outage.
    void Promise.resolve().then(() => deps.staging.finish(ctx, id, sessionId, revision)).catch(() => {
      console.warn("AvowPrint upload staging cleanup failed. The claim remains non-replayable until expiry.");
    });
  }
  app.post(stagingBase, async (req, res) => {
    try {
      const { id, ctx } = await uploadContext(req, res);
      await parseBody(req, res, express.json({ limit: "16kb", strict: true }));
      const manifest = avowUploadManifestSchema.parse(req.body);
      res.status(201).json(await deps.staging.create(ctx, id, manifest));
    } catch (error) { apiError(res, error); }
  });
  app.put(`${stagingBase}/:sessionId/chunks/:index`, async (req, res) => {
    try {
      const { id, ctx } = await uploadContext(req, res);
      const sessionId = idSchema.parse(req.params.sessionId);
      const index = z.string().regex(/^(?:0|[1-9]\d?)$/).transform(Number).parse(req.params.index);
      const digest = avowUploadHash.parse(req.headers["x-avow-chunk-sha256"]);
      // Check the session binding before accepting a body, including cancellation,
      // expiry and actor realm. The state is checked again atomically when stored.
      const state = await deps.staging.status(ctx, id, sessionId);
      if (state.status !== "staging") throw new TRPCError({ code: "CONFLICT", message: "This upload has already been submitted. Refresh before uploading again." });
      if (!req.is("application/octet-stream")) throw new TRPCError({ code: "BAD_REQUEST", message: "Upload chunks require private binary bytes." });
      await parseBody(req, res, express.raw({ type: "application/octet-stream", limit: AVOW_UPLOAD_CHUNK_BYTES }));
      if (!Buffer.isBuffer(req.body)) throw new TRPCError({ code: "BAD_REQUEST", message: "Upload chunk bytes are missing." });
      res.json(await deps.staging.put(ctx, id, sessionId, index, req.body, digest));
    } catch (error) { apiError(res, error); }
  });
  app.post(`${stagingBase}/:sessionId/commit`, async (req, res) => {
    try {
      const { id, ctx } = await uploadContext(req, res);
      const sessionId = idSchema.parse(req.params.sessionId);
      const claimed = await deps.staging.claim(ctx, id, sessionId);
      let doc;
      try { doc = await deps.service.upload(ctx, { id, ...claimed.manifest, files: claimed.files }); }
      catch (error) {
        // Failure may itself be uncertain; final claims are never reset/replayed.
        finishUpload(ctx, id, sessionId);
        throw error;
      }
      // A cleanup outage must not turn a confirmed normal-service result into
      // a retryable mutation. The claimed session remains locked until TTL.
      res.json(doc);
      finishUpload(ctx, id, sessionId, doc.revision);
    } catch (error) { apiError(res, error); }
  });
  app.get(`${stagingBase}/:sessionId`, async (req, res) => {
    try { const { id, ctx } = await uploadContext(req, res, true); res.json(await deps.staging.status(ctx, id, idSchema.parse(req.params.sessionId))); }
    catch (error) { apiError(res, error); }
  });
  app.delete(`${stagingBase}/:sessionId`, async (req, res) => {
    try { const { id, ctx } = await uploadContext(req, res); res.json(await deps.staging.cancel(ctx, id, idSchema.parse(req.params.sessionId))); }
    catch (error) { apiError(res, error); }
  });
  app.get("/api/avowprint/artifacts/:id", async (req, res) => {
    try {
      if (req.headers["sec-fetch-site"] === "cross-site") throw new TRPCError({ code: "FORBIDDEN", message: "Cross-site artifact requests are not accepted." });
      if (Object.keys(req.headers).some(k => k.toLowerCase() === "x-impersonate-handler-id")) throw new TRPCError({ code: "FORBIDDEN", message: "Exit Handler View before using AvowPrint." });
      const id = idSchema.parse(req.params.id); const principal = await resolveAvowPrincipalForResource(req, id, deps.authenticate);
      const ctx: AvowContext = { user: principal?.actor ?? null, userClaims: principal && !principal.google ? principal.actor : null, workspaceUser: principal?.google ? principal.actor : null, req }; assertAvowActor(ctx);
      const artifact = await deps.service.artifact(ctx, { id });
      if (res.destroyed) return;
      const name = artifact.filename.replace(/[^a-zA-Z0-9._ -]/g, "_").slice(0, 240) || "document";
      // The native service has already authorized, decrypted and verified ALL
      // bytes (and rechecked current ACL after decryption). Range is transport
      // only, never an alternate source/integrity or public storage boundary.
      res.set({ "Cache-Control": "private, no-store, max-age=0", "Pragma": "no-cache", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; sandbox", "Content-Type": artifact.mimeType, "Content-Disposition": `inline; filename="${name}"`, "Accept-Ranges": "bytes", "X-Avow-SHA256": artifact.sha256, "ETag": `"${artifact.sha256}"` });
      const range = req.headers.range;
      if (range !== undefined) {
        // One explicit byte interval only: no suffix/multipart/overflow or
        // unbounded response. A longer requested interval is safely clamped.
        const match = /^bytes=(0|[1-9]\d*)-(0|[1-9]\d*)$/.exec(range);
        const start = match ? Number(match[1]) : NaN, requestedEnd = match ? Number(match[2]) : NaN;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(requestedEnd) || start >= artifact.bytes.length || requestedEnd < start) {
          res.set({ "Content-Range": `bytes */${artifact.bytes.length}`, "Content-Length": "0" }); res.status(416).end(); return;
        }
        const end = Math.min(requestedEnd, artifact.bytes.length - 1, start + AVOW_ARTIFACT_RANGE_BYTES - 1);
        const bytes = artifact.bytes.subarray(start, end + 1);
        res.set({ "Content-Range": `bytes ${start}-${end}/${artifact.bytes.length}`, "Content-Length": String(bytes.length) });
        res.status(206).end(bytes); return;
      }
      res.setHeader("Content-Length", String(artifact.bytes.length));
      res.status(200).end(artifact.bytes);
    } catch (error) { apiError(res, error); }
  });
}
