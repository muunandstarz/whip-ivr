import { z } from "zod";
import { publicProcedure, router } from "../_core/trpc";
import { assertAvowSameOrigin } from "../avowprintApi";
import { avowWorkspaceService } from "../avowWorkspaceService";
import { clearAvowGoogleSessionCookie } from "../avowGoogleAuth";
import { avowWorkspaceFolderService } from "../avowWorkspaceFolders";
import { folderCreateInput, folderRenameInput, folderRemoveInput, folderMoveInput } from "../../shared/avowWorkspaceFolders";
import { avowWorkspaceTemplateService } from "../avowWorkspaceTemplates";
import { avowWorkspaceWorkflowService } from "../avowWorkspaceWorkflows";
import { workflowCreateInput, workflowUpdateInput, workflowRemoveInput, workflowUseInput } from "../../shared/avowWorkspaceWorkflows";
import { compositionSchema, templateCreateInput, templateUpdateInput, templateRemoveInput, templateUseInput } from "../../shared/avowWorkspaceTemplates";
import { workspaceInviteInput, workspaceMemberInput, workspaceProfileInput, workspaceTokenInput } from "../../shared/avowWorkspace";
import { COMPANY_AVOW_DASHBOARD_CATEGORIES } from "../../shared/avowWorkspaceDashboard";
import { workspacePrivacyInput, workspaceSetPrivacyInput, workspaceSetPrivacyPreferencesInput } from "../avowWorkspacePrivacy";
const mutation = publicProcedure.use(({ ctx, next }) => { assertAvowSameOrigin(ctx.req); return next(); });
const id = z.object({ id: z.string().uuid() }).strict();
export const avowWorkspaceRouter = router({
  me: publicProcedure.query(({ ctx }) => avowWorkspaceService.me(ctx)),
  senderReadiness: publicProcedure.query(({ ctx }) => avowWorkspaceService.senderReadiness(ctx)),
  logout: mutation.mutation(({ ctx }) => { clearAvowGoogleSessionCookie(ctx.req, ctx.res); return { success: true as const }; }),
  files: publicProcedure.input(z.object({ query: z.string().trim().max(256).optional(), mine: z.boolean().optional(), folderId: z.string().uuid().nullable().optional(), dashboardCategory: z.enum(COMPANY_AVOW_DASHBOARD_CATEGORIES).optional() }).strict()).query(({ ctx, input }) => avowWorkspaceService.files(ctx, input)),
  folders: publicProcedure.query(({ ctx }) => avowWorkspaceFolderService.list(ctx)),
  createFolder: mutation.input(folderCreateInput).mutation(({ ctx, input }) => avowWorkspaceFolderService.create(ctx, input)),
  renameFolder: mutation.input(folderRenameInput).mutation(({ ctx, input }) => avowWorkspaceFolderService.rename(ctx, input)),
  removeFolder: mutation.input(folderRemoveInput).mutation(({ ctx, input }) => avowWorkspaceFolderService.remove(ctx, input)),
  moveFile: mutation.input(folderMoveInput).mutation(({ ctx, input }) => avowWorkspaceFolderService.move(ctx, input)),
  templates: publicProcedure.query(({ ctx }) => avowWorkspaceTemplateService.list(ctx)),
  createTemplate: mutation.input(templateCreateInput).mutation(({ ctx, input }) => avowWorkspaceTemplateService.create(ctx, input)),
  updateTemplate: mutation.input(templateUpdateInput).mutation(({ ctx, input }) => avowWorkspaceTemplateService.update(ctx, input)),
  removeTemplate: mutation.input(templateRemoveInput).mutation(({ ctx, input }) => avowWorkspaceTemplateService.remove(ctx, input)),
  useTemplate: mutation.input(templateUseInput).mutation(async ({ ctx, input }) => {
    const source = await avowWorkspaceTemplateService.getForUse(ctx, { id: input.id, revision: input.revision });
    return avowWorkspaceService.create(ctx, { ...source, folderId: input.folderId });
  }),
  workflows: publicProcedure.query(({ ctx }) => avowWorkspaceWorkflowService.list(ctx)),
  createWorkflow: mutation.input(workflowCreateInput).mutation(({ ctx, input }) => avowWorkspaceWorkflowService.create(ctx, input)),
  updateWorkflow: mutation.input(workflowUpdateInput).mutation(({ ctx, input }) => avowWorkspaceWorkflowService.update(ctx, input)),
  removeWorkflow: mutation.input(workflowRemoveInput).mutation(({ ctx, input }) => avowWorkspaceWorkflowService.remove(ctx, input)),
  useWorkflow: mutation.input(workflowUseInput).mutation(async ({ ctx, input }) => {
    const source = await avowWorkspaceWorkflowService.getForUse(ctx, { id: input.id, revision: input.revision });
    return avowWorkspaceService.create(ctx, { ...source, folderId: input.folderId });
  }),
  document: publicProcedure.input(id).query(({ ctx, input }) => avowWorkspaceService.document(ctx, input)),
  create: mutation.input(z.object({ title: z.string().trim().max(256).optional(), folderId: z.string().uuid().transform(value => value.toLowerCase()).optional(), composition: compositionSchema.optional() }).strict()).mutation(({ ctx, input }) => avowWorkspaceService.create(ctx, input)),
  profile: mutation.input(workspaceProfileInput).mutation(({ ctx, input }) => avowWorkspaceService.profile(ctx, input)),
  privacy: publicProcedure.input(workspacePrivacyInput).query(({ ctx, input }) => avowWorkspaceService.privacy(ctx, input)),
  setPrivacy: mutation.input(workspaceSetPrivacyInput).mutation(({ ctx, input }) => avowWorkspaceService.setPrivacy(ctx, input)),
  privacyPreferences: publicProcedure.input(z.void()).query(({ ctx }) => avowWorkspaceService.privacyPreferences(ctx)),
  setPrivacyPreferences: mutation.input(workspaceSetPrivacyPreferencesInput).mutation(({ ctx, input }) => avowWorkspaceService.setPrivacyPreferences(ctx, input)),
  members: publicProcedure.query(({ ctx }) => avowWorkspaceService.members(ctx)),
  changeMember: mutation.input(workspaceMemberInput).mutation(({ ctx, input }) => avowWorkspaceService.changeMember(ctx, input)),
  invitations: publicProcedure.query(({ ctx }) => avowWorkspaceService.invitations(ctx)),
  preview: publicProcedure.input(workspaceInviteInput).query(({ ctx, input }) => avowWorkspaceService.preview(ctx, input)),
  invite: mutation.input(workspaceInviteInput).mutation(({ ctx, input }) => avowWorkspaceService.invite(ctx, input)),
  revokeInvitation: mutation.input(id).mutation(({ ctx, input }) => avowWorkspaceService.revokeInvitation(ctx, input)),
  accept: mutation.input(workspaceTokenInput).mutation(({ ctx, input }) => avowWorkspaceService.accept(ctx, input)),
});
