import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { avowWorkspaceTemplates } from "../drizzle/avowWorkspaceTemplateSchema";
import { avowWorkspaceEvents, avowWorkspaceMembers } from "../drizzle/avowWorkspaceSchema";
import {
  templateCreateInput, templateUpdateInput, templateRemoveInput,
  type WorkspaceTemplate,
} from "../shared/avowWorkspaceTemplates";
import { assertAvowActor, type AvowActor, type AvowContext } from "./avowprintService";
import { assertWorkspaceAccess, resolveApplicationAccess, workspaceDb } from "./avowWorkspaceAccess";
import { ENV } from "./_core/env";

type TemplateRow = typeof avowWorkspaceTemplates.$inferSelect;
export type AvowWorkspaceTemplateDeps = {
  database: typeof workspaceDb;
  now: () => number;
  id: () => string;
};
const fail = (code: "BAD_REQUEST" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT", message: string): never => {
  throw new TRPCError({ code, message });
};
function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) return fail("BAD_REQUEST", "Invalid template request. Enter a name (1–80 characters), title (1–256 characters), and nonblank body (up to 30,000 characters), and reload current template details.");
  return result.data;
}
function changed(): never {
  return fail("CONFLICT", "This template changed. Refresh templates before editing, removing or using it.");
}

/** Construction-only dependencies support synthetic tests; never request input.
 * This service touches only templates and separate workspace activity. Native
 * draft creation, folder assignment, preview, recipients and signing belong to
 * the existing company/native pipeline, not a second template pipeline. */
export function createAvowWorkspaceTemplateService(overrides: Partial<AvowWorkspaceTemplateDeps> = {}) {
  const deps: AvowWorkspaceTemplateDeps = { database: workspaceDb, now: Date.now, id: randomUUID, ...overrides };
  async function admitted(context: AvowContext) {
    const actor = assertAvowActor(context);
    if (actor.avowGoogleVerified !== true) fail("FORBIDDEN", "A verified company Google session is required.");
    const access = await assertWorkspaceAccess(actor);
    return { actor, access };
  }
  async function templateLock(tx: any, id: string): Promise<TemplateRow> {
    const [row] = await tx.select().from(avowWorkspaceTemplates).where(eq(avowWorkspaceTemplates.id, id)).limit(1).for("update");
    if (!row) return fail("NOT_FOUND", "This shared template no longer exists. Refresh templates.");
    return row;
  }
  async function manageable(tx: any, actor: AvowActor, id: string, revision: number) {
    await assertWorkspaceAccess(actor);
    // A CURRENT metadata lock serializes active-admin revocation with this
    // mutation. Neither Claims/global roles nor stale admission projections
    // confer management rights; missing/inactive metadata still allows creators.
    const [member] = await tx.select().from(avowWorkspaceMembers).where(eq(avowWorkspaceMembers.userId, actor.id)).limit(1).for("update");
    const access = resolveApplicationAccess(actor, member, ENV.ownerOpenId);
    const row = await templateLock(tx, id);
    if (row.ownerUserId !== actor.id && !access.workspaceAdmin)
      fail("FORBIDDEN", "Only the template creator or an active workspace administrator can manage this template.");
    if (row.revision !== revision) changed();
    return row;
  }
  async function append(tx: any, actorUserId: number, targetId: string, action: string, details: Record<string, unknown>, createdAt: number) {
    await tx.insert(avowWorkspaceEvents).values({ id: deps.id(), actorUserId, targetId, action, description: JSON.stringify(details), createdAt });
  }
  return {
    async list(context: AvowContext): Promise<WorkspaceTemplate[]> {
      const { actor, access } = await admitted(context);
      const db = await deps.database();
      const rows = await db.select().from(avowWorkspaceTemplates).orderBy(asc(avowWorkspaceTemplates.name), asc(avowWorkspaceTemplates.id));
      return rows.map(row => ({ ...row, canManage: row.ownerUserId === actor.id || access.workspaceAdmin }));
    },
    async create(context: AvowContext, input: z.input<typeof templateCreateInput>): Promise<{ id: string }> {
      const { actor } = await admitted(context);
      const parsed = parse(templateCreateInput, input);
      const db = await deps.database(), id = deps.id();
      await db.transaction(async tx => {
        await assertWorkspaceAccess(actor);
        const now = deps.now();
        await tx.insert(avowWorkspaceTemplates).values({ id, ...parsed, ownerUserId: actor.id, revision: 1, createdAt: now, updatedAt: now });
        await append(tx, actor.id, id, "template_created", { name: parsed.name, title: parsed.title, revision: 1 }, now);
      });
      return { id };
    },
    async update(context: AvowContext, input: z.input<typeof templateUpdateInput>): Promise<{ success: true }> {
      const { actor } = await admitted(context);
      const parsed = parse(templateUpdateInput, input), db = await deps.database();
      await db.transaction(async tx => {
        const row = await manageable(tx, actor, parsed.id, parsed.revision);
        if (row.revision >= 2_147_483_647) fail("CONFLICT", "This template has reached its revision limit. Create a new template instead.");
        const now = deps.now(), revision = row.revision + 1;
        const result = await tx.update(avowWorkspaceTemplates).set({ name: parsed.name, title: parsed.title, body: parsed.body, revision, updatedAt: now })
          .where(and(eq(avowWorkspaceTemplates.id, row.id), eq(avowWorkspaceTemplates.revision, parsed.revision)));
        if (Number(result[0]?.affectedRows) !== 1) changed();
        await append(tx, actor.id, row.id, "template_updated", { name: parsed.name, title: parsed.title, revision }, now);
      });
      return { success: true };
    },
    async remove(context: AvowContext, input: z.input<typeof templateRemoveInput>): Promise<{ success: true }> {
      const { actor } = await admitted(context);
      const parsed = parse(templateRemoveInput, input), db = await deps.database();
      await db.transaction(async tx => {
        const row = await manageable(tx, actor, parsed.id, parsed.revision);
        const result = await tx.delete(avowWorkspaceTemplates).where(and(eq(avowWorkspaceTemplates.id, row.id), eq(avowWorkspaceTemplates.revision, parsed.revision)));
        if (Number(result[0]?.affectedRows) !== 1) changed();
        await append(tx, actor.id, row.id, "template_removed", { name: row.name, title: row.title, revision: row.revision }, deps.now());
      });
      return { success: true };
    },
    async getForUse(context: AvowContext, input: z.input<typeof templateRemoveInput>): Promise<{ title: string; composition: { body: string } }> {
      const { actor } = await admitted(context);
      // Folder input is deliberately handled by the parent's strict templateUse
      // API and SAME native create transaction, not silently ignored here.
      const parsed = parse(templateRemoveInput, input), db = await deps.database();
      return db.transaction(async tx => {
        await assertWorkspaceAccess(actor);
        const row = await templateLock(tx, parsed.id);
        if (row.revision !== parsed.revision) changed();
        // Scalar copy, no live reference, recipients, signatures, history or
        // activity writes. A later edit/removal never mutates the new draft.
        return { title: row.title, composition: { body: row.body } };
      });
    },
  };
}
export const avowWorkspaceTemplateService = createAvowWorkspaceTemplateService();
