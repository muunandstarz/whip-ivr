import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { userProvisioningSchema } from "../../shared/userProvisioning";
import { protectedProcedure, router } from "../_core/trpc";
import { addPreAuthorization, deleteUser, linkUserToHandler, listAllUsers, removePreAuthorization, updateUserRole } from "../db";
import { listProvisionedPreAuthorizations, provisionUser } from "../userProvisioning";

/** Authorization is native-admin only, including reads and legacy mutations. */
const nativeAdminProcedure = protectedProcedure.use(({ ctx, next }) => {
  const hasPreviewHeader = Object.keys(ctx.req.headers ?? {}).some(key => key.toLowerCase() === "x-impersonate-handler-id");
  if (ctx.user.role !== "admin" || hasPreviewHeader || ctx.user.handlerProfileId != null) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Exit Handler View and use a native administrator account to manage users." });
  }
  return next();
});

export const userManagementRouter = router({
  list: nativeAdminProcedure.query(() => listAllUsers()),
  create: nativeAdminProcedure.input(userProvisioningSchema).mutation(({ ctx, input }) =>
    provisionUser(input, ctx.user.name ?? ctx.user.email ?? "admin")),
  updateRole: nativeAdminProcedure
    .input(z.object({ userId: z.number(), role: z.enum(["user", "admin"]) }))
    .mutation(async ({ input }) => {
      await updateUserRole(input.userId, input.role);
      return { success: true };
    }),
  remove: nativeAdminProcedure.input(z.object({ userId: z.number() }))
    .mutation(async ({ input }) => {
      await deleteUser(input.userId);
      return { success: true };
    }),
  linkToHandler: nativeAdminProcedure
    .input(z.object({ userId: z.number(), handlerProfileId: z.number().nullable() }))
    .mutation(async ({ input }) => {
      await linkUserToHandler(input.userId, input.handlerProfileId);
      return { success: true };
    }),
  listPreAuths: nativeAdminProcedure.query(() => listProvisionedPreAuthorizations()),
  addPreAuth: nativeAdminProcedure.input(z.object({
    email: z.string().email(),
    role: z.enum(["admin", "user"]),
    handlerProfileId: z.number().nullable().optional(),
  })).mutation(async ({ ctx, input }) => {
    await addPreAuthorization(input.email, input.role, input.handlerProfileId ?? null, ctx.user.name ?? ctx.user.email ?? "admin");
    return { success: true };
  }),
  removePreAuth: nativeAdminProcedure.input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      await removePreAuthorization(input.id);
      return { success: true };
    }),
});
