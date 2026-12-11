import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  nativeCorrectRecipientSchema,
  nativeCancelReminderSchema,
  nativeSetReminderSchema,
  nativeSendSchema,
  nativeSubmitSchema,
  nativeTokenSchema,
} from "../../shared/avowprintNative";
import {
  assertNativeAvowActor,
  assertAvowNativeOrigin,
  avowPrintSigningService,
} from "../avowprintSigningService";
import { publicProcedure, router } from "../_core/trpc";

const privacy = publicProcedure.use(async ({ ctx, next }) => {
  ctx.res?.setHeader("Cache-Control", "private, no-store, max-age=0");
  ctx.res?.setHeader("X-Content-Type-Options", "nosniff");
  ctx.res?.setHeader("Referrer-Policy", "no-referrer");
  assertAvowNativeOrigin(ctx.req.headers);
  const result = await next();
  if (
    !result.ok &&
    !(result.error.cause instanceof z.ZodError) &&
    result.error.code === "INTERNAL_SERVER_ERROR"
  ) {
    // Never let raw DB/storage/parser errors expose token bodies or key material.
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message:
        "Native signing could not complete this operation. Retained evidence was not replaced.",
    });
  }
  return result;
});
const native = privacy.use(({ ctx, next }) => {
  assertNativeAvowActor(ctx);
  return next({ ctx });
});
const id = z.string().uuid();
export const avowprintSigningRouter = router({
  readiness: native.query(({ ctx }) => avowPrintSigningService.readiness(ctx)),
  initializeSeal: native
    .input(z.object({ confirm: z.literal(true) }).strict())
    .mutation(({ ctx, input }) =>
      avowPrintSigningService.initializeSeal(ctx, input)
    ),
  requests: native
    .input(z.object({ documentId: id }).strict())
    .query(({ ctx, input }) => avowPrintSigningService.requests(ctx, input)),
  teamRequest: native
    .input(z.object({ id }).strict())
    .query(({ ctx, input }) => avowPrintSigningService.teamRequest(ctx, input)),
  send: native
    .input(nativeSendSchema)
    .mutation(({ ctx, input }) => avowPrintSigningService.send(ctx, input)),
  void: native
    .input(
      z.object({ id, reason: z.string().trim().min(1).max(1000) }).strict()
    )
    .mutation(({ ctx, input }) => avowPrintSigningService.void(ctx, input)),
  resendSigner: native
    .input(z.object({ id, recipientId: z.string().min(1).max(80), invitationAttempts: z.number().int().min(0).max(2_147_483_646) }).strict())
    .mutation(({ ctx, input }) => avowPrintSigningService.resendSigner(ctx, input)),
  correctRecipient: native
    .input(nativeCorrectRecipientSchema)
    .mutation(({ ctx, input }) => avowPrintSigningService.correctRecipient(ctx, input)),
  setReminder: native
    .input(nativeSetReminderSchema)
    .mutation(({ ctx, input }) => avowPrintSigningService.setReminder(ctx, input)),
  cancelReminder: native
    .input(nativeCancelReminderSchema)
    .mutation(({ ctx, input }) => avowPrintSigningService.cancelReminder(ctx, input)),
  retryDelivery: native
    .input(z.object({ id }).strict())
    .mutation(({ ctx, input }) =>
      avowPrintSigningService.retryDelivery(ctx, input)
    ),
  // Mutations only. Tokens must never be sent as GET query/path parameters.
  open: privacy
    .input(nativeTokenSchema)
    .mutation(({ ctx, input }) => avowPrintSigningService.open(ctx, input)),
  // POST keeps the private capability out of URLs; service check is read-only.
  check: privacy
    .input(nativeTokenSchema)
    .mutation(({ ctx, input }) => avowPrintSigningService.check(ctx, input)),
  submit: privacy
    .input(nativeSubmitSchema)
    .mutation(({ ctx, input }) => avowPrintSigningService.submit(ctx, input)),
  decline: privacy
    .input(
      nativeTokenSchema
        .extend({ reason: z.string().trim().min(1).max(1000) })
        .strict()
    )
    .mutation(({ ctx, input }) => avowPrintSigningService.decline(ctx, input)),
});
