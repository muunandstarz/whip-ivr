import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { avowWorkspaceFolders, avowWorkspaceFileFolders } from "../drizzle/avowWorkspaceFolderSchema";
import { avowWorkspaceDocuments, avowWorkspaceEvents, avowWorkspaceMembers } from "../drizzle/avowWorkspaceSchema";
import { avowDocuments, avowEvents, type AvowDocumentRow } from "../drizzle/avowprintSchema";
import { folderCreateInput, folderRenameInput, folderRemoveInput, folderMoveInput, type WorkspaceFolder } from "../shared/avowWorkspaceFolders";
import { assertAvowActor, type AvowActor, type AvowContext } from "./avowprintService";
import { assertWorkspaceAccess, resolveApplicationAccess, workspaceDb } from "./avowWorkspaceAccess";
import { ENV } from "./_core/env";
import { companyDocumentVisibleToSql } from "./avowWorkspacePrivacy";

type FolderRow = typeof avowWorkspaceFolders.$inferSelect;
type FolderDeps = {
  database: typeof workspaceDb;
  now: () => number;
  id: () => string;
  /** Construction-only injection for synthetic tests, never request input. */
  lockDocument: (tx: any, documentId: string) => Promise<AvowDocumentRow | undefined>;
};
const fail = (code: "BAD_REQUEST" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT", message: string): never => { throw new TRPCError({ code, message }); };
function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) return fail("BAD_REQUEST", "Invalid folder request. Use a name of 1–80 characters and reload current folder details.");
  return result.data;
}
/** Only native, live company files contribute to shared folder occupancy. */
function liveCompanyAssignment(actorId?: number) {
  return sql`exists (select 1 from ${avowDocuments}
    inner join ${avowWorkspaceDocuments} on ${avowWorkspaceDocuments.documentId} = ${avowDocuments.id}
      and ${avowWorkspaceDocuments.ownerUserId} = ${avowDocuments.ownerUserId}
    where ${avowDocuments.id} = ${avowWorkspaceFileFolders.documentId}
      and ${avowDocuments.kind} = 'standalone'
      ${actorId === undefined ? sql`` : sql`and ${companyDocumentVisibleToSql(actorId)}`}
      and not exists (select 1 from ${avowEvents} where ${avowEvents.documentId} = ${avowDocuments.id}
        and ${avowEvents.type} = 'draft_deleted'))`;
}

/** Trusted native company-create hook, called only AFTER document insertion and
 * company scope registration in that SAME transaction. Caller has authenticated
 * the Google actor; this is not an independently exposed API or inferred scope.
 * Throwing here rolls back the new native document as well as the sidecar. */
export async function assignWorkspaceFolderOnCreate(dbOrTx: any, documentId: string, actorUserId: number, folderId: string): Promise<void> {
  // The internal marker is carried across the trusted company registration
  // boundary, never accepted from client input. Recheck effective admission.
  await assertWorkspaceAccess({ id: actorUserId, avowGoogleVerified: true });
  const [folder] = await dbOrTx.select().from(avowWorkspaceFolders).where(eq(avowWorkspaceFolders.id, folderId)).limit(1).for("update");
  if (!folder) fail("NOT_FOUND", "The selected shared folder no longer exists. Refresh and choose a folder before creating the file.");
  const now = Date.now();
  await dbOrTx.insert(avowWorkspaceFileFolders).values({ documentId, folderId, updatedByUserId: actorUserId, createdAt: now, updatedAt: now });
  await dbOrTx.insert(avowWorkspaceEvents).values({ id: randomUUID(), actorUserId, targetId: documentId, action: "file_folder_moved", description: JSON.stringify({ documentId, previousFolderId: null, folderId, onCreate: true }), createdAt: now });
}

export function createAvowWorkspaceFolderService(overrides: Partial<FolderDeps> = {}) {
  const deps: FolderDeps = {
    database: workspaceDb, now: Date.now, id: randomUUID,
    async lockDocument(tx, id) {
      // Exact native lock used by mysqlSigningRepository.document(id, true)
      // and mysqlRepository.document(id, actor, true); no process-local locks.
      const [doc] = await tx.select().from(avowDocuments).where(eq(avowDocuments.id, id)).limit(1).for("update");
      if (!doc) return undefined;
      const tombstone = await tx.select({ id: avowEvents.id }).from(avowEvents)
        .where(and(eq(avowEvents.documentId, id), eq(avowEvents.type, "draft_deleted"))).limit(1).for("update");
      return tombstone.length ? undefined : doc;
    },
    ...overrides,
  };
  async function admitted(context: AvowContext) {
    const actor = assertAvowActor(context);
    // Never accept Claims/global roles, a client scope flag, or an unmarked user.
    if (actor.avowGoogleVerified !== true) fail("FORBIDDEN", "A verified company Google session is required.");
    const access = await assertWorkspaceAccess(actor);
    return { actor, access };
  }
  async function currentAccess(tx: any, actor: AvowActor) {
    await assertWorkspaceAccess(actor);
    // Current read serializes administrator revocation with a manage mutation.
    // A missing/inactive metadata row never bars an ordinary Google creator.
    const [member] = await tx.select().from(avowWorkspaceMembers).where(eq(avowWorkspaceMembers.userId, actor.id)).limit(1).for("update");
    return resolveApplicationAccess(actor, member, ENV.ownerOpenId);
  }
  async function folderLock(tx: any, id: string): Promise<FolderRow> {
    const [folder] = await tx.select().from(avowWorkspaceFolders).where(eq(avowWorkspaceFolders.id, id)).limit(1).for("update");
    if (!folder) return fail("NOT_FOUND", "This shared folder no longer exists. Refresh the workspace.");
    return folder;
  }
  async function manageable(tx: any, actor: AvowActor, id: string, revision: number) {
    const access = await currentAccess(tx, actor);
    const folder = await folderLock(tx, id);
    if (folder.ownerUserId !== actor.id && !access.workspaceAdmin) fail("FORBIDDEN", "Only the folder creator or an active workspace administrator can manage this folder.");
    if (folder.revision !== revision) fail("CONFLICT", "This folder changed. Refresh before renaming or removing it.");
    return folder;
  }
  async function append(tx: any, actorId: number, targetId: string, action: string, details: Record<string, unknown>) {
    await tx.insert(avowWorkspaceEvents).values({ id: deps.id(), actorUserId: actorId, targetId, action, description: JSON.stringify(details), createdAt: deps.now() });
  }
  return {
    async list(context: AvowContext): Promise<WorkspaceFolder[]> {
      const { actor, access } = await admitted(context);
      const db = await deps.database();
      const rows = await db.select({
        id: avowWorkspaceFolders.id, name: avowWorkspaceFolders.name,
        ownerUserId: avowWorkspaceFolders.ownerUserId, revision: avowWorkspaceFolders.revision,
        createdAt: avowWorkspaceFolders.createdAt, updatedAt: avowWorkspaceFolders.updatedAt,
        documentCount: sql<number>`(select count(*) from ${avowWorkspaceFileFolders}
          where ${avowWorkspaceFileFolders.folderId} = ${avowWorkspaceFolders.id}
          and ${liveCompanyAssignment(actor.id)})`.mapWith(Number),
      }).from(avowWorkspaceFolders).orderBy(asc(avowWorkspaceFolders.name), asc(avowWorkspaceFolders.id));
      return rows.map(row => ({ ...row, documentCount: Number(row.documentCount), canManage: row.ownerUserId === actor.id || access.workspaceAdmin }));
    },
    async create(context: AvowContext, input: z.input<typeof folderCreateInput>): Promise<{ id: string }> {
      const { actor } = await admitted(context); const parsed = parse(folderCreateInput, input);
      const db = await deps.database(); const id = deps.id();
      await db.transaction(async tx => {
        await assertWorkspaceAccess(actor);
        const now = deps.now();
        await tx.insert(avowWorkspaceFolders).values({ id, name: parsed.name, ownerUserId: actor.id, revision: 1, createdAt: now, updatedAt: now });
        await append(tx, actor.id, id, "folder_created", { name: parsed.name });
      });
      return { id };
    },
    async rename(context: AvowContext, input: z.input<typeof folderRenameInput>): Promise<{ success: true }> {
      const { actor } = await admitted(context); const parsed = parse(folderRenameInput, input); const db = await deps.database();
      await db.transaction(async tx => {
        const folder = await manageable(tx, actor, parsed.id, parsed.revision);
        await tx.update(avowWorkspaceFolders).set({ name: parsed.name, revision: folder.revision + 1, updatedAt: deps.now() }).where(and(eq(avowWorkspaceFolders.id, folder.id), eq(avowWorkspaceFolders.revision, parsed.revision)));
        await append(tx, actor.id, folder.id, "folder_renamed", { previousName: folder.name, name: parsed.name, revision: folder.revision + 1 });
      });
      return { success: true };
    },
    async remove(context: AvowContext, input: z.input<typeof folderRemoveInput>): Promise<{ success: true }> {
      const { actor } = await admitted(context); const parsed = parse(folderRemoveInput, input); const db = await deps.database();
      await db.transaction(async tx => {
        const folder = await manageable(tx, actor, parsed.id, parsed.revision);
        // This is the transaction's FIRST consistent read, after acquiring the
        // folder lock. It sees all committed moves preceding that lock. Do NOT
        // lock native-document rows here: moves lock document then folders then
        // assignment, and inverse native locking would create a deadlock.
        // Unlike display counts, include confidential assignments in this guard:
        // removal must not silently unfile somebody else's file. The generic
        // conflict exposes no hidden document IDs, titles, or counts.
        const occupied = await tx.select({ documentId: avowWorkspaceFileFolders.documentId }).from(avowWorkspaceFileFolders)
          .where(and(eq(avowWorkspaceFileFolders.folderId, folder.id), liveCompanyAssignment())).limit(1);
        if (occupied.length) fail("CONFLICT", "This folder is not empty. Its senders must move all files to another folder or Unfiled before it can be removed. No files were deleted.");
        // Only stale/tombstoned sidecars can remain; no native file, PDF, request,
        // revision, snapshot, signing event, certificate or seal is touched.
        await tx.delete(avowWorkspaceFileFolders).where(eq(avowWorkspaceFileFolders.folderId, folder.id));
        await tx.delete(avowWorkspaceFolders).where(and(eq(avowWorkspaceFolders.id, folder.id), eq(avowWorkspaceFolders.revision, parsed.revision)));
        await append(tx, actor.id, folder.id, "folder_removed", { name: folder.name, revision: folder.revision });
      });
      return { success: true };
    },
    async move(context: AvowContext, input: z.input<typeof folderMoveInput>): Promise<{ success: true }> {
      const { actor } = await admitted(context); const parsed = parse(folderMoveInput, input); const db = await deps.database();
      await db.transaction(async tx => {
        // Reuse the real native signing lock AND current tombstone read. This
        // MUST precede persisted scope/owner checks and any sidecar/folder lock.
        const doc = await deps.lockDocument(tx, parsed.documentId);
        await assertWorkspaceAccess(actor);
        if (!doc) return fail("NOT_FOUND", "Company file not found or its draft was deleted.");
        const [scope] = await tx.select().from(avowWorkspaceDocuments).where(eq(avowWorkspaceDocuments.documentId, parsed.documentId)).limit(1).for("update");
        if (!scope || doc.kind !== "standalone" || scope.ownerUserId !== doc.ownerUserId || doc.ownerUserId !== actor.id)
          fail("NOT_FOUND", "Company file not found. Only its sender can move it.");
        // First consistent read occurs AFTER the native document lock, which
        // serializes all moves for this document, including absent-row inserts.
        // Do not take the assignment lock until source/target folder locks:
        // removal holds its folder lock before cleaning stale assignments.
        const [assignment] = await tx.select().from(avowWorkspaceFileFolders).where(eq(avowWorkspaceFileFolders.documentId, doc.id)).limit(1);
        const sourceId: string | null = assignment?.folderId ?? null;
        if (sourceId !== parsed.expectedFolderId) fail("CONFLICT", "This file's folder changed. Refresh before moving it again.");
        // All moves lock source and target in the same bytewise ID order.
        const folderIds = Array.from(new Set([sourceId, parsed.folderId].filter((id): id is string => id !== null))).sort();
        for (const id of folderIds) await folderLock(tx, id);
        const [current] = await tx.select().from(avowWorkspaceFileFolders).where(eq(avowWorkspaceFileFolders.documentId, doc.id)).limit(1).for("update");
        if ((current?.folderId ?? null) !== sourceId) fail("CONFLICT", "This file's folder changed. Refresh before moving it again.");
        if (sourceId === parsed.folderId) return;
        const now = deps.now();
        if (parsed.folderId === null) {
          await tx.delete(avowWorkspaceFileFolders).where(eq(avowWorkspaceFileFolders.documentId, doc.id));
        } else if (assignment) {
          await tx.update(avowWorkspaceFileFolders).set({ folderId: parsed.folderId, updatedByUserId: actor.id, updatedAt: now }).where(eq(avowWorkspaceFileFolders.documentId, doc.id));
        } else {
          await tx.insert(avowWorkspaceFileFolders).values({ documentId: doc.id, folderId: parsed.folderId, updatedByUserId: actor.id, createdAt: now, updatedAt: now });
        }
        await append(tx, actor.id, doc.id, "file_folder_moved", { documentId: doc.id, previousFolderId: sourceId, folderId: parsed.folderId });
      });
      return { success: true };
    },
  };
}
export const avowWorkspaceFolderService = createAvowWorkspaceFolderService();
