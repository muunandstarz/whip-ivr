import { z } from "zod";
import { publicProcedure, router } from "../_core/trpc";
import { assertAvowSameOrigin } from "../avowprintApi";
import { avowWorkspaceService } from "../avowWorkspaceService";
import { clearAvowGoogleSessionCookie } from "../avowGoogleAuth";
import { workspaceInviteInput, workspaceMemberInput, workspaceProfileInput, workspaceTokenInput } from "../../shared/avowWorkspace";
const mutation = publicProcedure.use(({ ctx, next }) => { assertAvowSameOrigin(ctx.req); return next(); });
const id = z.object({ id: z.string().uuid() }).strict();
export const avowWorkspaceRouter = router({
  me: publicProcedure.query(({ ctx }) => avowWorkspaceService.me(ctx)),
  senderReadiness: publicProcedure.query(({ ctx }) => avowWorkspaceService.senderReadiness(ctx)),
  logout: mutation.mutation(({ ctx }) => { clearAvowGoogleSessionCookie(ctx.req, ctx.res); return { success: true as const }; }),
  files: publicProcedure.input(z.object({ query: z.string().trim().max(256).optional(), mine: z.boolean().optional() }).strict()).query(({ ctx, input }) => avowWorkspaceService.files(ctx, input)),
  document: publicProcedure.input(id).query(({ ctx, input }) => avowWorkspaceService.document(ctx, input)),
  create: mutation.input(z.object({ title: z.string().trim().max(256).optional() }).strict()).mutation(({ ctx, input }) => avowWorkspaceService.create(ctx, input)),
  profile: mutation.input(workspaceProfileInput).mutation(({ ctx, input }) => avowWorkspaceService.profile(ctx, input)),
  members: publicProcedure.query(({ ctx }) => avowWorkspaceService.members(ctx)),
  changeMember: mutation.input(workspaceMemberInput).mutation(({ ctx, input }) => avowWorkspaceService.changeMember(ctx, input)),
  invitations: publicProcedure.query(({ ctx }) => avowWorkspaceService.invitations(ctx)),
  preview: publicProcedure.input(workspaceInviteInput).query(({ ctx, input }) => avowWorkspaceService.preview(ctx, input)),
  invite: mutation.input(workspaceInviteInput).mutation(({ ctx, input }) => avowWorkspaceService.invite(ctx, input)),
  revokeInvitation: mutation.input(id).mutation(({ ctx, input }) => avowWorkspaceService.revokeInvitation(ctx, input)),
  accept: mutation.input(workspaceTokenInput).mutation(({ ctx, input }) => avowWorkspaceService.accept(ctx, input)),
});
