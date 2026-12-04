import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Request } from "express";
import { parse } from "cookie";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { COOKIE_NAME } from "../shared/const";
import { PRESENTER_MODULE_IDS } from "../shared/academyPresenter";
import { publicProcedure, router } from "./_core/trpc";
import {
  canEditKlutchSignoff,
  requireKlutchSignoffSameOrigin,
} from "./klutchSignoff";

type Owner = Parameters<typeof canEditKlutchSignoff>[0];
export const PRESENTER_TTL_MS = 5 * 60_000;
export const PRESENTER_MAX_MS = 2 * 60 * 60_000;
export const PRESENTER_PREVIEW_COOKIE = "whip_handler_preview";
type Grant = {
  ownerId: number;
  session: string;
  origin: string;
  nonce: string;
  expiresAt: number;
  absoluteExpiresAt: number;
};
const grants = new Map<string, Grant>();
const session = (req: Pick<Request, "headers">) => {
  const cookie = parse(req.headers.cookie || "")[COOKIE_NAME];
  return cookie ? createHash("sha256").update(cookie).digest("hex") : null;
};
export function presenterOwner(user: Owner, req: Pick<Request, "headers">) {
  return (
    !!user &&
    Number.isSafeInteger(user.id) &&
    user.id > 0 &&
    !(user as { isCron?: boolean }).isCron &&
    canEditKlutchSignoff(user, req) &&
    !Object.hasOwn(parse(req.headers.cookie || ""), PRESENTER_PREVIEW_COOKIE) &&
    !Object.hasOwn(req.headers, "x-handler-preview")
  );
}
function requirePresenterScope(
  user: NonNullable<Owner>,
  req: Request,
  origin: string
) {
  if (!presenterOwner(user, req) || !session(req))
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "Presenter is available only in the project owner’s native view.",
    });
  if (req.headers.origin && req.headers.origin !== origin)
    throw new TRPCError({ code: "FORBIDDEN" });
  try {
    requireKlutchSignoffSameOrigin({
      headers: { ...req.headers, origin },
      get: req.get.bind(req),
    } as Request);
  } catch {
    throw new TRPCError({ code: "FORBIDDEN" });
  }
}
function describeGrant(id: string, grant: Grant) {
  return {
    path: `/api/academy-presenter/${id}/index.html`,
    nonce: grant.nonce,
    expiresAt: grant.expiresAt,
    absoluteExpiresAt: grant.absoluteExpiresAt,
    viewerId: grant.ownerId,
  };
}
export function issuePresenterGrant(
  user: NonNullable<Owner>,
  req: Request,
  origin: string
) {
  requirePresenterScope(user, req, origin);
  const now = Date.now();
  for (const [id, grant] of Array.from(grants))
    if (grant.expiresAt <= now || grant.absoluteExpiresAt <= now)
      grants.delete(id);
  // Bound memory; all capabilities are short-lived, in-process and session-bound.
  if (grants.size >= 100) grants.delete(grants.keys().next().value!);
  const id = randomBytes(32).toString("base64url");
  const grant: Grant = {
    ownerId: user.id,
    session: session(req)!,
    origin,
    nonce: randomBytes(32).toString("base64url"),
    expiresAt: now + PRESENTER_TTL_MS,
    absoluteExpiresAt: now + PRESENTER_MAX_MS,
  };
  grants.set(id, grant);
  return describeGrant(id, grant);
}
export function readPresenterGrant(id: string, user: Owner, req: Request) {
  if (!presenterOwner(user, req)) return null;
  const grant = /^[A-Za-z0-9_-]{43}$/.test(id) ? grants.get(id) : undefined;
  if (
    !grant ||
    grant.expiresAt <= Date.now() ||
    grant.absoluteExpiresAt <= Date.now() ||
    grant.ownerId !== user!.id ||
    grant.session !== session(req)
  )
    return null;
  return grant;
}
export function renewPresenterGrant(
  id: string,
  user: NonNullable<Owner>,
  req: Request,
  origin: string
) {
  // A renewal is never an issue fallback: missing/expired/stale bindings deny.
  requirePresenterScope(user, req, origin);
  const grant = readPresenterGrant(id, user, req);
  if (!grant || grant.origin !== origin)
    throw new TRPCError({ code: "FORBIDDEN" });
  grant.expiresAt = Math.min(
    Date.now() + PRESENTER_TTL_MS,
    grant.absoluteExpiresAt
  );
  return describeGrant(id, grant);
}
const scopeInput = z.object({
  origin: z.string().max(200),
  viewerId: z.number().int().positive(),
});
export const academyPresenterRouter = router({
  access: publicProcedure
    // Cache isolation only, never an identity/binding or permission input.
    .input(
      scopeInput.extend({ requestId: z.string().uuid().optional() }).strict()
    )
    .query(({ ctx, input }) => {
      ctx.res.setHeader("Cache-Control", "private, no-store, max-age=0");
      ctx.res.setHeader("Vary", "Cookie, Origin, X-Impersonate-Handler-Id");
      if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
      if (input.viewerId !== ctx.user.id)
        throw new TRPCError({ code: "FORBIDDEN" });
      return issuePresenterGrant(ctx.user, ctx.req, input.origin);
    }),
  renew: publicProcedure
    .input(
      scopeInput
        .extend({ capability: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
        .strict()
    )
    .mutation(({ ctx, input }) => {
      ctx.res.setHeader("Cache-Control", "private, no-store, max-age=0");
      ctx.res.setHeader("Vary", "Cookie, Origin, X-Impersonate-Handler-Id");
      if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
      if (input.viewerId !== ctx.user.id)
        throw new TRPCError({ code: "FORBIDDEN" });
      return renewPresenterGrant(
        input.capability,
        ctx.user,
        ctx.req,
        input.origin
      );
    }),
});

/** Server-only HTML. No trainer source is imported by the client build. */
export async function presenterHtml(grant: Grant) {
  let html = await readFile(
    path.resolve(process.cwd(), "server/academyPresenter/hub.html"),
    "utf8"
  );
  const config = JSON.stringify({
    origin: grant.origin,
    nonce: grant.nonce,
    modules: PRESENTER_MODULE_IDS,
  }).replace(/</g, "\\u003c");
  html = html.replace(
    "/*__PRESENTER_CONFIG__*/",
    `const DESK_CONFIG=${config};`
  );
  return html;
}
export function presenterCsp(origin: string, capability: string) {
  return [
    "default-src 'none'",
    "sandbox allow-scripts",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    `img-src ${origin}/api/academy-presenter/${capability}/img/`,
    "connect-src 'none'",
    "frame-src 'none'",
    "frame-ancestors 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "worker-src 'none'",
  ].join("; ");
}
