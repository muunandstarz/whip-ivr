import { z } from "zod";
import { workspaceDraftSchema } from "../../shared/avowprint";
import { assertAvowActor, avowPrintService } from "../avowprintService";
import { protectedProcedure, router } from "../_core/trpc";
import { avowCccInput, readAvowCcc } from "../avowprintCcc";

const id = z.string().uuid();
const revision = z.number().int().min(1).max(2_147_483_646);
const title = z.string().max(256);
const claimNumber = z.string().max(1000);
const avowProcedure = protectedProcedure.use(({ ctx, next }) => { assertAvowActor(ctx); return next({ ctx }); });

export const avowprintRouter = router({
  readiness: avowProcedure.query(({ ctx }) => avowPrintService.readiness(ctx)),
  list: avowProcedure.input(z.object({ kind: z.enum(["total_loss", "standalone"]).optional(), query: z.string().trim().max(256).optional(), scope: z.enum(["my_files", "team_completed", "team_files"]).optional() }).strict()).query(({ ctx, input }) => avowPrintService.list(ctx, input)),
  create: avowProcedure.input(z.object({ kind: z.enum(["total_loss", "standalone"]), title: title.optional(), claimNumber: claimNumber.optional() }).strict()).mutation(({ ctx, input }) => avowPrintService.create(ctx, input)),
  get: avowProcedure.input(z.object({ id }).strict()).query(({ ctx, input }) => avowPrintService.get(ctx, input)),
  readCccValuation: avowProcedure.input(avowCccInput).mutation(({ ctx, input }) => readAvowCcc(ctx, input)),
  deleteDraft: avowProcedure.input(z.object({ id, revision }).strict()).mutation(({ ctx, input }) => avowPrintService.deleteDraft(ctx, input)),
  save: avowProcedure.input(z.object({ id, revision, draft: workspaceDraftSchema, title: title.optional(), claimNumber: claimNumber.nullable().optional() }).strict()).mutation(({ ctx, input }) => avowPrintService.save(ctx, input)),
  generate: avowProcedure.input(z.object({ id, revision, finalizeFields: z.boolean().optional() }).strict()).mutation(({ ctx, input }) => avowPrintService.generate(ctx, input)),
  send: avowProcedure.input(z.object({ id, revision, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict()).mutation(({ ctx, input }) => avowPrintService.send(ctx, input)),
});
