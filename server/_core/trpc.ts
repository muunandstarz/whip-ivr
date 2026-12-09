import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from '@shared/const';
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";
import { assertClaimsAccess, assertWorkspaceAccess, getApplicationAccess } from "../avowWorkspaceAccess";

const t = initTRPC.context<TrpcContext>().create({ transformer: superjson });

export type ProcedureApplicationPolicy = "public" | "identity" | "workspace" | "avow" | "claims" | "independent";
const PUBLIC_OPERATIONS = new Set([
  "auth.me", "auth.logout", "auth.access", "avowWorkspace.me", // Neutral identity/access projections, including anonymous sessions.
  "system.health", "errors.report", // Bounded health/ingest only; never private reads.
  "avowprintSigning.open", "avowprintSigning.submit", "avowprintSigning.decline",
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

const applicationGate = t.middleware(async ({ ctx, path, next }) => {
  const policy = classifyProcedureApplicationAccess(path);
  if (policy === "public" || policy === "independent") return next();
  if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  if (policy === "claims") await assertClaimsAccess(ctx.user);
  if (policy === "workspace") await assertWorkspaceAccess(ctx.user);
  if (policy === "avow") {
    const access = await getApplicationAccess(ctx.user);
    if (!access.claimsDesk && !access.workspace) throw new TRPCError({ code: "FORBIDDEN", message: "AvowPrint access is required." });
  }
  return next({ ctx: { ...ctx, user: ctx.user } });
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
