import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { avowWorkspaceWorkflows } from "../drizzle/avowWorkspaceWorkflowSchema";
import { avowWorkspaceEvents, avowWorkspaceMembers } from "../drizzle/avowWorkspaceSchema";
import {
  workflowCreateInput, workflowUpdateInput, workflowRemoveInput,
  type WorkflowRole, type WorkflowSnapshot, type WorkspaceWorkflow,
} from "../shared/avowWorkspaceWorkflows";
import { assertAvowActor, type AvowActor, type AvowContext } from "./avowprintService";
import { assertWorkspaceAccess, resolveApplicationAccess, workspaceDb } from "./avowWorkspaceAccess";
import { ENV } from "./_core/env";

type WorkflowRow = typeof avowWorkspaceWorkflows.$inferSelect;
export type AvowWorkspaceWorkflowDeps = {
  database: typeof workspaceDb;
  now: () => number;
  id: () => string;
};
export type AvowWorkspaceWorkflowUse = {
  title: string;
  composition?: { body: string };
  workflow: WorkflowSnapshot;
  recipients: { id: string; name: string; email: string; role: WorkflowRole["role"]; order: number; authentication: "email" }[];
  routing: WorkspaceWorkflow["routing"];
};
const fail = (code: "BAD_REQUEST" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT", message: string): never => {
  throw new TRPCError({ code, message });
};
function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) return fail("BAD_REQUEST", "Invalid workflow request. Enter a name (1–80 characters), title (1–256 characters), optional cover (up to 30,000 characters), unique attachment steps and roles including a signer, and reload current workflow details.");
  return result.data;
}
function changed(): never {
  return fail("CONFLICT", "This workflow changed. Refresh workflows before editing, removing or using it.");
}

/** Construction-only test dependencies, never request input. Native document
 * creation, folder assignment, files, fields and signing remain with the parent
 * native pipeline. This service only stores recipes and copies their content. */
export function createAvowWorkspaceWorkflowService(overrides: Partial<AvowWorkspaceWorkflowDeps> = {}) {
  const deps: AvowWorkspaceWorkflowDeps = { database: workspaceDb, now: Date.now, id: randomUUID, ...overrides };
  async function admitted(context: AvowContext) {
    const actor = assertAvowActor(context);
    if (actor.avowGoogleVerified !== true) fail("FORBIDDEN", "A verified company Google session is required.");
    const access = await assertWorkspaceAccess(actor);
    return { actor, access };
  }
  async function workflowLock(tx: any, id: string): Promise<WorkflowRow> {
    const [row] = await tx.select().from(avowWorkspaceWorkflows).where(eq(avowWorkspaceWorkflows.id, id)).limit(1).for("update");
    if (!row) return fail("NOT_FOUND", "This shared workflow no longer exists. Refresh workflows.");
    return row;
  }
  async function manageable(tx: any, actor: AvowActor, id: string, revision: number) {
    await assertWorkspaceAccess(actor);
    // CURRENT member lock precedes the workflow lock. Neither Claims/global
    // roles nor a stale admission projection confer management authority.
    const [member] = await tx.select().from(avowWorkspaceMembers).where(eq(avowWorkspaceMembers.userId, actor.id)).limit(1).for("update");
    const access = resolveApplicationAccess(actor, member, ENV.ownerOpenId);
    const row = await workflowLock(tx, id);
    if (row.ownerUserId !== actor.id && !access.workspaceAdmin)
      fail("FORBIDDEN", "Only the workflow creator or an active workspace administrator can manage this workflow.");
    if (row.revision !== revision) changed();
    return row;
  }
  async function append(tx: any, actorUserId: number, targetId: string, action: string, details: Record<string, unknown>, createdAt: number) {
    await tx.insert(avowWorkspaceEvents).values({ id: deps.id(), actorUserId, targetId, action, description: JSON.stringify(details), createdAt });
  }
  return {
    async list(context: AvowContext): Promise<WorkspaceWorkflow[]> {
      const { actor, access } = await admitted(context);
      const db = await deps.database();
      const rows = await db.select().from(avowWorkspaceWorkflows).orderBy(asc(avowWorkspaceWorkflows.name), asc(avowWorkspaceWorkflows.id));
      return rows.map(row => ({
        id: row.id, name: row.name, title: row.title, body: row.body,
        steps: row.steps.map(step => ({ ...step })), roles: row.roles.map(role => ({ ...role })), routing: row.routing,
        ownerUserId: row.ownerUserId, revision: row.revision, createdAt: row.createdAt, updatedAt: row.updatedAt,
        canManage: row.ownerUserId === actor.id || access.workspaceAdmin,
      }));
    },
    async create(context: AvowContext, input: z.input<typeof workflowCreateInput>): Promise<{ id: string }> {
      const { actor } = await admitted(context);
      const parsed = parse(workflowCreateInput, input);
      const db = await deps.database(), id = deps.id();
      await db.transaction(async tx => {
        await assertWorkspaceAccess(actor);
        const now = deps.now();
        await tx.insert(avowWorkspaceWorkflows).values({ id, ...parsed, ownerUserId: actor.id, revision: 1, createdAt: now, updatedAt: now });
        await append(tx, actor.id, id, "workflow_created", { name: parsed.name, title: parsed.title, revision: 1 }, now);
      });
      return { id };
    },
    async update(context: AvowContext, input: z.input<typeof workflowUpdateInput>): Promise<{ success: true }> {
      const { actor } = await admitted(context);
      const parsed = parse(workflowUpdateInput, input), db = await deps.database();
      await db.transaction(async tx => {
        const row = await manageable(tx, actor, parsed.id, parsed.revision);
        if (row.revision >= 2_147_483_647) fail("CONFLICT", "This workflow has reached its revision limit. Create a new workflow instead.");
        const now = deps.now(), revision = row.revision + 1;
        const result = await tx.update(avowWorkspaceWorkflows).set({
          name: parsed.name, title: parsed.title, body: parsed.body, steps: parsed.steps, roles: parsed.roles, routing: parsed.routing,
          revision, updatedAt: now,
        }).where(and(eq(avowWorkspaceWorkflows.id, row.id), eq(avowWorkspaceWorkflows.revision, parsed.revision)));
        if (Number(result[0]?.affectedRows) !== 1) changed();
        await append(tx, actor.id, row.id, "workflow_updated", { name: parsed.name, title: parsed.title, revision }, now);
      });
      return { success: true };
    },
    async remove(context: AvowContext, input: z.input<typeof workflowRemoveInput>): Promise<{ success: true }> {
      const { actor } = await admitted(context);
      const parsed = parse(workflowRemoveInput, input), db = await deps.database();
      await db.transaction(async tx => {
        const row = await manageable(tx, actor, parsed.id, parsed.revision);
        const result = await tx.delete(avowWorkspaceWorkflows).where(and(eq(avowWorkspaceWorkflows.id, row.id), eq(avowWorkspaceWorkflows.revision, parsed.revision)));
        if (Number(result[0]?.affectedRows) !== 1) changed();
        await append(tx, actor.id, row.id, "workflow_removed", { name: row.name, title: row.title, revision: row.revision }, deps.now());
      });
      return { success: true };
    },
    async getForUse(context: AvowContext, input: z.input<typeof workflowRemoveInput>): Promise<AvowWorkspaceWorkflowUse> {
      const { actor } = await admitted(context);
      // Strict id/revision only. The parent's workflowUse API owns folder input
      // and native creation; accepting a folder here would silently discard it.
      const parsed = parse(workflowRemoveInput, input), db = await deps.database();
      return db.transaction(async tx => {
        await assertWorkspaceAccess(actor);
        const row = await workflowLock(tx, parsed.id);
        if (row.revision !== parsed.revision) changed();
        return {
          title: row.title,
          ...(row.body.trim() ? { composition: { body: row.body } } : {}),
          workflow: { id: row.id, revision: row.revision, name: row.name, steps: row.steps.map(step => ({ id: step.id, label: step.label, required: step.required, assetIds: [] })) },
          recipients: row.roles.map(role => ({ id: role.id, name: "", email: "", role: role.role, order: role.order, authentication: "email" })),
          routing: row.routing,
        };
      });
    },
  };
}
export const avowWorkspaceWorkflowService = createAvowWorkspaceWorkflowService();
