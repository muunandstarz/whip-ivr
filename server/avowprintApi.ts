import type { Express, Request, Response } from "express";
import multer from "multer";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { attachmentSlots } from "../shared/avowprint";
import { assertAvowActor, avowPrintService, MAX_FILE_BYTES, MAX_UPLOAD_BYTES, type AvowActor, type AvowContext } from "./avowprintService";
import { registerWalkthroughApi } from "./avowprintWalkthroughApi";

const idSchema = z.string().uuid();
const multipartSchema = z.object({ slot: z.enum(attachmentSlots), revision: z.string().regex(/^[1-9]\d*$/).transform(Number).refine(n => Number.isSafeInteger(n) && n <= 2_147_483_646) }).strict();
const statuses: Record<string, number> = { UNAUTHORIZED: 401, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, BAD_REQUEST: 400, PRECONDITION_FAILED: 412 };
function apiError(res: Response, error: unknown) {
  if (error instanceof TRPCError) { res.status(statuses[error.code] ?? 500).json({ error: error.code, message: error.message }); return; }
  if (error instanceof multer.MulterError) { res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: "UPLOAD_LIMIT", message: "Upload accepts at most 20 files, 50 MB per file and 100 MB combined, with only slot and revision fields." }); return; }
  if (error instanceof z.ZodError) { res.status(400).json({ error: "BAD_REQUEST", message: "Invalid document ID, slot or revision. Only files, slot and revision are accepted." }); return; }
  // Never reflect storage URLs, object keys, parser internals or key material.
  res.status(500).json({ error: "INTERNAL_SERVER_ERROR", message: "AvowPrint could not complete this request. No signing or sending occurred." });
}
export function assertAvowSameOrigin(req: Pick<Request, "headers" | "protocol">) {
  if (req.headers["sec-fetch-site"] === "cross-site") throw new TRPCError({ code: "FORBIDDEN", message: "Cross-site requests are not accepted." });
  const origin = req.headers.origin;
  if (typeof origin !== "string" || !req.headers.host) throw new TRPCError({ code: "FORBIDDEN", message: "A same-origin browser request is required." });
  try {
    const parsed = new URL(origin);
    // Managed ingress terminates HTTPS; do not require a broad app trust-proxy
    // change merely to preserve the public origin's scheme on this isolated API.
    const forwarded = req.headers["x-forwarded-proto"];
    const protocol = typeof forwarded === "string" && /^(https|http)$/.test(forwarded) ? forwarded : req.protocol;
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.host !== req.headers.host || parsed.protocol !== `${protocol}:` || parsed.origin !== origin) throw new Error("origin");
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
};
export function registerAvowPrintApi(app: Express, overrides: Partial<AvowApiDependencies> = {}) {
  registerWalkthroughApi(app);
  const deps: AvowApiDependencies = {
    async authenticate(req) { const { sdk } = await import("./_core/sdk"); return sdk.authenticateRequest(req).catch(() => null); },
    service: avowPrintService, ...overrides,
  };
  const upload = multer({ storage: boundedMemoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: 20, fields: 2, fieldSize: 256, fieldNameSize: 32, parts: 22 } }).array("files", 20);
  async function context(req: Request): Promise<AvowContext> {
    // Reject preview headers even before authentication performs its own user lookup.
    if (Object.keys(req.headers).some(k => k.toLowerCase() === "x-impersonate-handler-id")) throw new TRPCError({ code: "FORBIDDEN", message: "Exit Handler View before using AvowPrint." });
    const ctx = { user: await deps.authenticate(req), req }; assertAvowActor(ctx); return ctx;
  }
  app.post("/api/avowprint/documents/:id/assets", async (req, res) => {
    try {
      assertAvowSameOrigin(req);
      const ctx = await context(req); const id = idSchema.parse(req.params.id);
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
  app.get("/api/avowprint/artifacts/:id", async (req, res) => {
    try {
      if (req.headers["sec-fetch-site"] === "cross-site") throw new TRPCError({ code: "FORBIDDEN", message: "Cross-site artifact requests are not accepted." });
      const ctx = await context(req); const id = idSchema.parse(req.params.id);
      const artifact = await deps.service.artifact(ctx, { id });
      if (res.destroyed) return;
      const name = artifact.filename.replace(/[^a-zA-Z0-9._ -]/g, "_").slice(0, 240) || "document";
      res.set({ "Cache-Control": "private, no-store, max-age=0", "Pragma": "no-cache", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; sandbox", "Content-Type": artifact.mimeType, "Content-Disposition": `inline; filename="${name}"`, "Content-Length": String(artifact.bytes.length) });
      res.status(200).end(artifact.bytes);
    } catch (error) { apiError(res, error); }
  });
}
