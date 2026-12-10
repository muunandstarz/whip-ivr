import { z } from "zod";

/** Recipes contain requirements and role labels, never contacts or signing data. */
export const workflowStepSchema = z.object({
  id: z.string().min(1).max(80),
  label: z.string().trim().min(1).max(80),
  required: z.boolean(),
}).strict();
export const workflowRoleSchema = z.object({
  id: z.string().min(1).max(80),
  label: z.string().trim().min(1).max(80),
  role: z.enum(["signer", "cc"]),
  order: z.number().int().min(1).max(100),
}).strict();
export type WorkflowStep = z.infer<typeof workflowStepSchema>;
export type WorkflowRole = z.infer<typeof workflowRoleSchema>;

function uniqueIds(items: { id: string }[], ctx: z.RefinementCtx) {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    if (seen.has(item.id)) ctx.addIssue({ code: "custom", path: [index, "id"], message: "Use a unique ID for each item." });
    seen.add(item.id);
  });
}
const workflowId = z.string().uuid().transform(id => id.toLowerCase());
const revision = z.number().int().min(1);
const content = {
  name: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(256),
  // An optional written cover may be blank. Preserve exact entered wording.
  body: z.string().max(30_000),
  steps: z.array(workflowStepSchema).min(1).max(20).superRefine(uniqueIds),
  roles: z.array(workflowRoleSchema).min(1).max(30).superRefine((roles, ctx) => {
    uniqueIds(roles, ctx);
    if (!roles.some(role => role.role === "signer")) ctx.addIssue({ code: "custom", message: "Include at least one signer role." });
  }),
  routing: z.enum(["sequential", "parallel", "mixed"]),
};
export const workflowCreateInput = z.object(content).strict();
export const workflowUpdateInput = z.object({ id: workflowId, revision, ...content }).strict();
export const workflowRemoveInput = z.object({ id: workflowId, revision }).strict();
export const workflowUseInput = z.object({ id: workflowId, revision, folderId: workflowId.optional() }).strict();

export type WorkspaceWorkflow = z.infer<typeof workflowCreateInput> & {
  id: string;
  ownerUserId: number;
  revision: number;
  createdAt: number;
  updatedAt: number;
  canManage: boolean;
};

/** Optional native draft metadata; no defaults alter legacy drafts or hashes. */
export const workflowSnapshotSchema = z.object({
  id: workflowId,
  revision,
  name: z.string().trim().min(1).max(80),
  steps: z.array(workflowStepSchema.extend({
    assetIds: z.array(z.string().min(1).max(80)).max(20).superRefine((assetIds, ctx) => {
      const seen = new Set<string>();
      assetIds.forEach((assetId, index) => {
        if (seen.has(assetId)) ctx.addIssue({ code: "custom", path: [index], message: "Assign an attachment only once within a step." });
        seen.add(assetId);
      });
    }),
  }).strict()).min(1).max(20).superRefine(uniqueIds),
}).strict();
export type WorkflowSnapshot = z.infer<typeof workflowSnapshotSchema>;

/** Readiness only: selected attachment order remains the native document array. */
export function validateWorkflowAttachments(workflow: WorkflowSnapshot | undefined, selected: string[]): string[] {
  if (!workflow) return [];
  const errors: string[] = [], stepIds = new Set<string>();
  const selectedIds = new Set(selected), assignments = new Map<string, number>();
  workflow.steps.forEach((step, index) => {
    const label = `${index + 1}. ${step.label}`;
    if (stepIds.has(step.id)) errors.push(`${label}: Use a unique attachment step ID.`);
    stepIds.add(step.id);
    if (step.required && step.assetIds.length === 0) errors.push(`${label}: Add at least one attachment.`);
    const stepAssets = new Set<string>();
    for (const assetId of step.assetIds) {
      if (stepAssets.has(assetId)) {
        errors.push(`${label}: An attachment is assigned more than once. Keep only one assignment.`);
        continue;
      }
      stepAssets.add(assetId);
      if (!selectedIds.has(assetId)) errors.push(`${label}: An assigned attachment is no longer selected. Select it again or remove its assignment.`);
      const otherStep = assignments.get(assetId);
      if (otherStep !== undefined && otherStep !== index) errors.push(`${label}: An attachment is already assigned to step ${otherStep + 1}. Assign it to only one step.`);
      else assignments.set(assetId, index);
    }
  });
  return errors;
}
