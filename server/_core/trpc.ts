import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from '@shared/const';
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";
import { assertClaimsAccess, assertWorkspaceAccess, getApplicationAccess } from "../avowWorkspaceAccess";
import { getAvowOperationDocumentId, isCompanyDocument } from "../avowPrincipal";
import { isCompanyAvowWebRequest } from "./avowCompanyWeb";
import { isCompanyAvowDevelopmentPreview } from "./avowCompanyPreview";

const t = initTRPC.context<TrpcContext>().create({ transformer: superjson });

export type ProcedureApplicationPolicy = "public" | "identity" | "workspace" | "avow" | "claims" | "independent";
const PUBLIC_OPERATIONS = new Set([
  "auth.me", "auth.logout", "auth.access", "avowWorkspace.me", "avowWorkspace.logout", // Neutral identity/access projections, including anonymous sessions.
  "system.health", "errors.report", // Bounded health/ingest only; never private reads.
  "avowprintSigning.open", "avowprintSigning.check", "avowprintSigning.submit", "avowprintSigning.decline",
]);
// Existing handlers enforce shop credentials, native Claims conversion, or
// owner/session-bound presenter capabilities. New methods inherit no exception.
const INDEPENDENT_OPERATIONS = new Set([
  "academyPresenter.access", "academyPresenter.renew",
  ...[
    "session", "signIn", "activate", "signOut", "refreshInventory",
    "connectSharedGmail", "disconnectSharedGmail", "connectSender", "disconnectSender",
    "saveSharedSender", "reminderConfig", "saveReminderConfig", "reminders", "saveReminders",
    "list", "get", "create", "decodeVin", "assignVehicle", "save", "upload", "uploadSupport",
    "complete", "saveReturn", "returnComplete", "confirmSettlement", "close", "newVersion",
    "resend", "saveLocation", "saveVehicle", "saveSettings", "inviteShop", "deactivateShop",
    "listShop", "exportDrafts",
  ].map(method => `rentalHandoff.${method}`),
]);

export function classifyProcedureApplicationAccess(path: string): ProcedureApplicationPolicy {
  if (PUBLIC_OPERATIONS.has(path)) return "public";
  if (INDEPENDENT_OPERATIONS.has(path)) return "independent";
  // Only invitation acceptance can bootstrap membership. All other workspace
  // operations (including future ones) require active membership before handlers.
  if (path === "avowWorkspace.accept") return "identity";
  if (/^avowWorkspace\.[A-Za-z][A-Za-z0-9]*$/.test(path)) return "workspace";
  if (/^(avowprint|avowprintSigning)\.[A-Za-z][A-Za-z0-9]*$/.test(path)) return "avow";
  return "claims";
}

const applicationGate = t.middleware(async ({ ctx, path, next, getRawInput }) => {
  const policy = classifyProcedureApplicationAccess(path);
  const companyHost = isCompanyAvowWebRequest(ctx.req);
  if (isCompanyAvowDevelopmentPreview() && path.startsWith("auth.")) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Not available on this workspace." });
  }
  if (companyHost && !/^(avowWorkspace|avowprint|avowprintSigning)\./.test(path) &&
      !["auth.me", "auth.access", "auth.logout", "system.health", "errors.report"].includes(path)) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Not available on this workspace." });
  }
  if (/^(avowWorkspace|avowprint|avowprintSigning)\./.test(path) || path === "auth.me" || path === "auth.access") ctx.res.setHeader?.("Cache-Control", "private, no-store");
  if (policy === "public") return next();
  if (policy === "independent") {
    const claims = ctx.userClaims ?? ctx.user ?? (ctx.resolveClaimsUser ? await ctx.resolveClaimsUser() : null);
    return next({ ctx: { ...ctx, user: claims, userClaims: claims } });
  }
  if (policy === "identity") {
    const identity = ctx.workspaceUser;
    if (identity?.avowGoogleVerified !== true) throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
    return next({ ctx: { ...ctx, user: identity } });
  }
  if (policy === "claims") {
    const claims = ctx.userClaims ?? ctx.user ?? (ctx.resolveClaimsUser ? await ctx.resolveClaimsUser() : null);
    if (!claims) throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
    await assertClaimsAccess(claims);
    return next({ ctx: { ...ctx, user: claims, userClaims: claims } });
  }
  if (policy === "workspace") {
    const workspace = ctx.workspaceUser;
    if (!workspace) throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
    await assertWorkspaceAccess(workspace);
    return next({ ctx: { ...ctx, user: workspace } });
  }
  if (policy === "avow") {
    const documentId = await getAvowOperationDocumentId(path, await getRawInput());
    const company = documentId !== null && await isCompanyDocument(documentId);
    if (company) {
      const google = ctx.workspaceUser;
      if (google?.avowGoogleVerified !== true) throw new TRPCError({ code: "FORBIDDEN", message: "Google sign-in is required for company files." });
      await assertWorkspaceAccess(google);
      return next({ ctx: { ...ctx, user: google } });
    }
    if (path === "avowprintSigning.readiness" && ctx.workspaceUser?.avowGoogleVerified === true) {
      const access = await getApplicationAccess(ctx.workspaceUser);
      if (access.workspace) return next({ ctx: { ...ctx, user: ctx.workspaceUser } });
    }
    // Only non-resource native setup retains independently verified native-admin
    // privileges. Legacy document/list/create operations never fall back here.
    if (companyHost && (isCompanyAvowDevelopmentPreview() || !["avowprintSigning.readiness", "avowprintSigning.initializeSeal"].includes(path))) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Not available on this workspace." });
    }
    const claims = ctx.userClaims ?? ctx.user ?? (ctx.resolveClaimsUser ? await ctx.resolveClaimsUser() : null);
    if (!claims && !ctx.workspaceUser) throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
    if (claims && !('avowGoogleVerified' in claims && claims.avowGoogleVerified === true)) {
      const access = await getApplicationAccess(claims);
      if (access.claimsDesk) return next({ ctx: { ...ctx, user: claims, userClaims: claims } });
    }
    throw new TRPCError({ code: "FORBIDDEN", message: "AvowPrint access is required." });
  }
  return next({ ctx });
});

export const router = t.router;
// All builders inherit this gate, including publicProcedure and adminProcedure.
// tRPC runs it separately for every operation in a mixed batch.
export const publicProcedure = t.procedure.use(applicationGate);
const requireUser = t.middleware(async ({ ctx, next }) => {
  if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  return next({ ctx: { ...ctx, user: ctx.user } });
});
export const protectedProcedure = publicProcedure.use(requireUser);
export const adminProcedure = publicProcedure.use(
  t.middleware(async ({ ctx, next }) => {
    if (!ctx.user || ctx.user.role !== 'admin') {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }
    return next({ ctx: { ...ctx, user: ctx.user } });
  }),
);
