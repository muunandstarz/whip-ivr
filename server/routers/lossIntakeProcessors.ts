import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { router } from "../_core/trpc";
import { retiredLossIntakeProcedure } from "../lossIntakeRetirement";
import {
  createProcessorService, processorDependencies, publicProcessorAccess, resolveProcessorActor,
  type ProcessorDependencies,
} from "../lossIntakeProcessors";

const claimInput = z.object({ claimId: z.number().int().positive() }).strict();
const claimNumber = z.string().trim().min(1, "A claim number is required.").max(128)
  .refine(value => !/[\r\n]/.test(value), "Use a one-line claim number.");
const reason = z.string().trim().min(1, "A Not a claim reason is required.").max(500)
  .refine(value => !/[\r\n]/.test(value), "Use a one-line reason.");

/** Factory keeps every test synthetic; no live DB/source mutations are required. */
export function createLossIntakeProcessorsRouter(deps: ProcessorDependencies = processorDependencies) {
  const service = createProcessorService(deps);
  const authorized = retiredLossIntakeProcedure.use(async ({ ctx, next }) => {
    const processorActor = await resolveProcessorActor(ctx.user, ctx.req.headers["x-impersonate-handler-id"], deps);
    return next({ ctx: { ...ctx, processorActor } });
  });
  return router({
    access: retiredLossIntakeProcedure.query(async ({ ctx }) => {
      try {
        return publicProcessorAccess(await resolveProcessorActor(ctx.user, ctx.req.headers["x-impersonate-handler-id"], deps));
      } catch (error) {
        if (error instanceof TRPCError && error.code === "FORBIDDEN") {
          return { canRead: false, canWrite: false, preview: ctx.req.headers["x-impersonate-handler-id"] !== undefined, actorKey: null, handlerId: null, handlerName: null };
        }
        throw error;
      }
    }),
    list: authorized.query(({ ctx }) => service.list(ctx.processorActor)),
    count: authorized.query(async ({ ctx }) => {
      const queue = await service.list(ctx.processorActor);
      return { available: queue.available, warning: queue.warning, counts: queue.counts, refreshedAt: queue.refreshedAt };
    }),
    claimFiling: authorized.input(claimInput).mutation(({ ctx, input }) =>
      service.update(ctx.processorActor, { kind: "filing", ...input })),
    markFiled: authorized.input(claimInput.extend({ claimNumber }).strict()).mutation(({ ctx, input }) =>
      service.update(ctx.processorActor, { kind: "filed", ...input })),
    markNotAClaim: authorized.input(claimInput.extend({ reason }).strict()).mutation(({ ctx, input }) =>
      service.update(ctx.processorActor, { kind: "not_a_claim", ...input })),
    history: authorized.input(claimInput).query(({ ctx, input }) => service.history(ctx.processorActor, input.claimId)),
  });
}
export const lossIntakeProcessorsRouter = createLossIntakeProcessorsRouter();
