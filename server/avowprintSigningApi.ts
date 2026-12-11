import type { Express, Request, Response } from "express";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { nativeTokenSchema } from "../shared/avowprintNative";
import {
  assertNativeAvowActor,
  assertAvowNativeOrigin,
  avowPrintSigningService,
} from "./avowprintSigningService";
import type { AvowActor, AvowContext } from "./avowprintService";
import { getAvowSigningRequestDocumentId, resolveAvowPrincipal } from "./avowPrincipal";

export type AvowSigningApiDependencies = {
  authenticate(req: Request): Promise<AvowActor | null>;
  service: typeof avowPrintSigningService;
};
function privacy(res: Response) {
  res.set({
    "Cache-Control": "private, no-store, max-age=0",
    Pragma: "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  });
}
function safeError(res: Response, error: unknown) {
  const status: Record<string, number> = {
    BAD_REQUEST: 400,
    UNAUTHORIZED: 401,
    FORBIDDEN: 403,
    NOT_FOUND: 404,
    CONFLICT: 409,
    PRECONDITION_FAILED: 412,
    TOO_MANY_REQUESTS: 429,
  };
  if (error instanceof TRPCError && status[error.code]) {
    res
      .status(status[error.code])
      .json({ error: error.code, message: error.message });
    return;
  }
  if (error instanceof z.ZodError) {
    res
      .status(400)
      .json({
        error: "BAD_REQUEST",
        message: "Invalid native signing request.",
      });
    return;
  }
  // Never log raw error, request body, bearer, IP, storage URLs or key material.
  res
    .status(500)
    .json({
      error: "INTERNAL_SERVER_ERROR",
      message: "The retained private artifact could not be released.",
    });
}
function sendArtifact(
  res: Response,
  artifact: { bytes: Uint8Array; filename: string; mimeType: string }
) {
  if (res.destroyed) return;
  const name = artifact.filename
    .replace(/[^a-zA-Z0-9._ -]/g, "_")
    .slice(0, 240);
  res.set({
    "Content-Type": artifact.mimeType,
    "Content-Length": String(artifact.bytes.length),
    "Content-Disposition": `inline; filename="${name}"`,
  });
  res.status(200).end(Buffer.from(artifact.bytes));
}
export function registerAvowPrintSigningApi(
  app: Express,
  overrides: Partial<AvowSigningApiDependencies> = {}
) {
  const deps: AvowSigningApiDependencies = {
    service: avowPrintSigningService,
    async authenticate(req) {
      const { sdk } = await import("./_core/sdk");
      return sdk.authenticateRequest(req).catch(() => null);
    },
    ...overrides,
  };
  async function context(req: Request, requestId?: string): Promise<AvowContext> {
    if (req.headers["sec-fetch-site"] === "cross-site")
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Cross-site artifact requests are not accepted.",
      });
    // Deny preview even before native account lookup; cookie is deny-only.
    if (
      Object.keys(req.headers).some(
        k => k.toLowerCase() === "x-impersonate-handler-id"
      ) ||
      /(?:^|;\s*)whip_handler_preview=1(?:;|$)/.test(req.headers.cookie ?? "")
    )
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Exit Handler View before using AvowPrint.",
      });
    const documentId = requestId ? await getAvowSigningRequestDocumentId(requestId) : null;
    const principal = await resolveAvowPrincipal(req, documentId ?? undefined, deps.authenticate);
    const ctx: AvowContext = { user: principal?.actor ?? null, userClaims: principal && !principal.google ? principal.actor : null, workspaceUser: principal?.google ? principal.actor : null, req };
    assertNativeAvowActor(ctx);
    return ctx;
  }
  app.post("/api/avowprint/sign/document", async (req, res) => {
    privacy(res);
    try {
      assertAvowNativeOrigin(req.headers);
      if (
        req.headers["sec-fetch-site"] === "cross-site" ||
        Object.keys(req.query).length
      )
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "Use the private same-origin POST document endpoint without URL parameters.",
        });
      const authorization = req.headers.authorization;
      const match =
        typeof authorization === "string"
          ? /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization)
          : null;
      const { token } = nativeTokenSchema.parse({ token: match?.[1] });
      const body = z
        .object({ completed: z.boolean().optional() })
        .strict()
        .parse(req.body ?? {});
      sendArtifact(
        res,
        await deps.service.publicDocument({ req }, { token, ...body })
      );
    } catch (error) {
      safeError(res, error);
    }
  });
  app.get("/api/avowprint/requests/:id/source", async (req, res) => {
    privacy(res);
    try {
      assertAvowNativeOrigin(req.headers);
      if (Object.keys(req.query).length)
        throw new TRPCError({ code: "BAD_REQUEST", message: "Use the authenticated source endpoint without URL parameters." });
      const id = z.string().uuid().parse(req.params.id);
      const ctx = await context(req, id);
      if (ctx.user?.avowGoogleVerified === true || !ctx.userClaims)
        throw new TRPCError({ code: "FORBIDDEN", message: "Native Claims sign-in is required for Team files." });
      sendArtifact(res, await deps.service.teamSource(ctx, { id }));
    } catch (error) {
      safeError(res, error);
    }
  });
  for (const kind of ["completed", "audit"] as const)
    app.get(`/api/avowprint/requests/:id/${kind}`, async (req, res) => {
      privacy(res);
      try {
        const id = z.string().uuid().parse(req.params.id);
        const ctx = await context(req, id);
        sendArtifact(res, await deps.service.ownerArtifact(ctx, { id, kind }));
      } catch (error) {
        safeError(res, error);
      }
    });
  app.get("/api/avowprint/seal/certificate", async (req, res) => {
    privacy(res);
    try {
      sendArtifact(res, await deps.service.certificate(await context(req)));
    } catch (error) {
      safeError(res, error);
    }
  });
}
