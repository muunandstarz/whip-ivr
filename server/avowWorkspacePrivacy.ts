import { randomUUID } from "node:crypto";
import { and, eq, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { users } from "../drizzle/schema";
import { avowDocuments, avowEvents } from "../drizzle/avowprintSchema";
import { avowWorkspaceDocuments, avowWorkspaceEvents } from "../drizzle/avowWorkspaceSchema";
import { avowWorkspaceDocumentPrivacy, avowWorkspacePrivacyPreferences } from "../drizzle/avowWorkspacePrivacySchema";
import { assertAvowActor, type AvowContext } from "./avowprintService";
import { assertWorkspaceAccess, checkAvowResourceAccess, workspaceDb, type AccessActor } from "./avowWorkspaceAccess";

export const WORKSPACE_PRIVACY_UNAVAILABLE = "Confidentiality becomes available after this update is published.";
const fail = (code: "BAD_REQUEST" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "PRECONDITION_FAILED", message: string): never => { throw new TRPCError({ code, message }); };
/** Override is construction-only for isolated tests, never environment/request input. */
export function workspacePrivacyWritesAvailable(privacyWritesReady?: boolean): boolean {
  return privacyWritesReady ?? process.env.NODE_ENV === "production";
}
export function assertWorkspacePrivacyWritesReady(privacyWritesReady?: boolean): void {
  if (!workspacePrivacyWritesAvailable(privacyWritesReady)) fail("PRECONDITION_FAILED", WORKSPACE_PRIVACY_UNAVAILABLE);
}

/** SQL-side visibility, applied BEFORE request-history reads/counts/pagination.
 * Registry/native-owner consistency remains mandatory at the calling query.
 * Inconsistent sidecars deny even the owner; SQL errors propagate, never public.
 * Column arguments support aliases without interpolating any client SQL. */
export function companyDocumentVisibleToSql(actorId: number, documentIdColumn: SQLWrapper = avowDocuments.id, ownerColumn: SQLWrapper = avowDocuments.ownerUserId): SQL {
  if (!Number.isSafeInteger(actorId) || actorId <= 0) fail("FORBIDDEN", "A verified company identity is required.");
  return sql`not exists (select 1 from ${avowWorkspaceDocumentPrivacy}
    where ${avowWorkspaceDocumentPrivacy.documentId} = ${documentIdColumn}
      and (${avowWorkspaceDocumentPrivacy.ownerUserId} <> ${ownerColumn}
        or ${avowWorkspaceDocumentPrivacy.ownerUserId} is null
        or ${avowWorkspaceDocumentPrivacy.ownerUserId} <= 0
        or ${avowWorkspaceDocumentPrivacy.ownerUserId} > 9007199254740991
        or ${avowWorkspaceDocumentPrivacy.ownerUserId} <> floor(${avowWorkspaceDocumentPrivacy.ownerUserId})
        or ${avowWorkspaceDocumentPrivacy.confidential} is null
        or ${avowWorkspaceDocumentPrivacy.confidential} not in (0, 1)
        or ${avowWorkspaceDocumentPrivacy.revision} is null
        or ${avowWorkspaceDocumentPrivacy.revision} < 1
        or ${avowWorkspaceDocumentPrivacy.revision} > 9007199254740991
        or ${avowWorkspaceDocumentPrivacy.revision} <> floor(${avowWorkspaceDocumentPrivacy.revision})
        or ${avowWorkspaceDocumentPrivacy.updatedAt} is null
        or ${avowWorkspaceDocumentPrivacy.updatedAt} not between -9007199254740991 and 9007199254740991
        or ${avowWorkspaceDocumentPrivacy.updatedAt} <> floor(${avowWorkspaceDocumentPrivacy.updatedAt})))
    and (${ownerColumn} = ${actorId} or not exists (select 1 from ${avowWorkspaceDocumentPrivacy}
      where ${avowWorkspaceDocumentPrivacy.documentId} = ${documentIdColumn}
        and ${avowWorkspaceDocumentPrivacy.confidential} = true))`;
}
export type WorkspaceDocumentPrivacy = { documentId: string; ownerUserId: number | null; confidential: boolean; revision: number; updatedAt: number | null };
export type WorkspacePrivacyPreferences = { userId: number; confidentialByDefault: boolean; revision: number; updatedAt: number | null };
function validRevision(revision: unknown): revision is number { return Number.isSafeInteger(revision) && Number(revision) >= 1; }
// Raw SQL avoids MySQLBoolean decoding malformed 2/null into a false/public flag.
const documentPrivacySelection = { documentId: avowWorkspaceDocumentPrivacy.documentId, ownerUserId: avowWorkspaceDocumentPrivacy.ownerUserId, confidential: sql<unknown>`${avowWorkspaceDocumentPrivacy.confidential}`, revision: avowWorkspaceDocumentPrivacy.revision, updatedAt: avowWorkspaceDocumentPrivacy.updatedAt };
const preferencesSelection = { userId: avowWorkspacePrivacyPreferences.userId, confidentialByDefault: sql<unknown>`${avowWorkspacePrivacyPreferences.confidentialByDefault}`, revision: avowWorkspacePrivacyPreferences.revision, updatedAt: avowWorkspacePrivacyPreferences.updatedAt };
function validBoolean(value: unknown): boolean { return value === true || value === false || value === 0 || value === 1; }
function documentState(documentId: string, row: any): WorkspaceDocumentPrivacy {
  if (!row) return { documentId, ownerUserId: null, confidential: false, revision: 0, updatedAt: null };
  if (row.documentId !== documentId || !Number.isSafeInteger(row.ownerUserId) || row.ownerUserId <= 0 || !validBoolean(row.confidential) || !validRevision(row.revision) || !Number.isSafeInteger(row.updatedAt))
    return fail("PRECONDITION_FAILED", "Company file privacy metadata is unavailable.");
  return { ...row, confidential: row.confidential === true || row.confidential === 1 };
}
function preferenceState(userId: number, row: any): WorkspacePrivacyPreferences {
  if (!row) return { userId, confidentialByDefault: false, revision: 0, updatedAt: null };
  if (row.userId !== userId || !validBoolean(row.confidentialByDefault) || !validRevision(row.revision) || !Number.isSafeInteger(row.updatedAt))
    return fail("PRECONDITION_FAILED", "Your privacy preferences are unavailable.");
  return { ...row, confidentialByDefault: row.confidentialByDefault === true || row.confidentialByDefault === 1 };
}
export async function getWorkspaceDocumentPrivacy(documentId: string, dbOrTx?: any): Promise<WorkspaceDocumentPrivacy> {
  const db = dbOrTx ?? await workspaceDb();
  const [row] = await db.select(documentPrivacySelection).from(avowWorkspaceDocumentPrivacy).where(eq(avowWorkspaceDocumentPrivacy.documentId, documentId)).limit(1);
  return documentState(documentId, row);
}
export async function getWorkspacePrivacyPreferences(userId: number, dbOrTx?: any): Promise<WorkspacePrivacyPreferences> {
  const db = dbOrTx ?? await workspaceDb();
  const [row] = await db.select(preferencesSelection).from(avowWorkspacePrivacyPreferences).where(eq(avowWorkspacePrivacyPreferences.userId, userId)).limit(1);
  return preferenceState(userId, row);
}
async function lockUser(tx: any, userId: number): Promise<void> {
  const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1).for("update");
  if (!user || user.id !== userId) fail("FORBIDDEN", "Your company account is unavailable.");
}
async function lockedPreferences(tx: any, userId: number): Promise<WorkspacePrivacyPreferences> {
  const [row] = await tx.select(preferencesSelection).from(avowWorkspacePrivacyPreferences).where(eq(avowWorkspacePrivacyPreferences.userId, userId)).limit(1).for("update");
  return preferenceState(userId, row);
}
async function liveCompanyDocument(db: any, documentId: string, lock: boolean) {
  let query = db.select({ id: avowDocuments.id, ownerUserId: avowDocuments.ownerUserId, kind: avowDocuments.kind }).from(avowDocuments).where(eq(avowDocuments.id, documentId)).limit(1);
  if (lock) query = query.for("update");
  const [doc] = await query;
  let scopeQuery = db.select().from(avowWorkspaceDocuments).where(eq(avowWorkspaceDocuments.documentId, documentId)).limit(1);
  if (lock) scopeQuery = scopeQuery.for("update");
  const [scope] = await scopeQuery;
  let tombstoneQuery = db.select({ id: avowEvents.id }).from(avowEvents).where(and(eq(avowEvents.documentId, documentId), eq(avowEvents.type, "draft_deleted"))).limit(1);
  if (lock) tombstoneQuery = tombstoneQuery.for("update");
  const tombstones = await tombstoneQuery;
  if (!doc || doc.id !== documentId || doc.kind !== "standalone" || !scope || scope.documentId !== documentId || scope.ownerUserId !== doc.ownerUserId || tombstones.length)
    return fail("NOT_FOUND", "Company workspace file not found.");
  return doc as { id: string; ownerUserId: number; kind: "standalone" };
}
/** Trusted company-create hook, called by registerWorkspaceDocument in the SAME
 * native creation transaction, after native insertion and scope registration.
 * Locking users serializes preference changes even while the sidecar is absent.
 * Never call as an out-of-transaction follow-up to creation. */
export async function initializeWorkspaceDocumentPrivacy(dbOrTx: any, documentId: string, ownerUserId: number, testOptions?: { privacyWritesReady: boolean }): Promise<void> {
  await lockUser(dbOrTx, ownerUserId);
  const preference = await lockedPreferences(dbOrTx, ownerUserId);
  if (!preference.confidentialByDefault) return;
  assertWorkspacePrivacyWritesReady(testOptions?.privacyWritesReady);
  const doc = await liveCompanyDocument(dbOrTx, documentId, true);
  if (doc.ownerUserId !== ownerUserId) fail("NOT_FOUND", "Company workspace file not found.");
  await dbOrTx.insert(avowWorkspaceDocumentPrivacy).values({ documentId, ownerUserId, confidential: true, revision: 1, updatedAt: Date.now() });
}

const revision = z.number().int().min(0).max(2_147_483_646);
export const workspacePrivacyInput = z.object({ id: z.string().uuid().transform(value => value.toLowerCase()) }).strict();
export const workspaceSetPrivacyInput = workspacePrivacyInput.extend({ confidential: z.boolean(), revision, confirmed: z.literal(true) }).strict();
export const workspaceSetPrivacyPreferencesInput = z.object({ confidentialByDefault: z.boolean(), revision, confirmed: z.literal(true) }).strict();
export type WorkspacePrivacyState = { confidential: boolean; revision: number; canChange: boolean; available: boolean };
export type WorkspacePrivacyPreferencesState = { confidentialByDefault: boolean; revision: number; available: boolean };
type PrivacyDeps = {
  database: typeof workspaceDb;
  resourceCheck: typeof checkAvowResourceAccess;
  workspaceAccess: typeof assertWorkspaceAccess;
  now: () => number;
  id: () => string;
  /** Isolated tests ONLY. This is not exposed by router input. */
  privacyWritesReady?: boolean;
};
function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  return result.success ? result.data : fail("BAD_REQUEST", "Confirm the privacy change and reload its current revision before saving.");
}
function assertSidecarOwner(state: WorkspaceDocumentPrivacy, ownerUserId: number) {
  if (state.ownerUserId !== null && state.ownerUserId !== ownerUserId) fail("NOT_FOUND", "Company workspace file not found.");
}
export function createAvowWorkspacePrivacyService(overrides: Partial<PrivacyDeps> = {}) {
  const deps: PrivacyDeps = { database: workspaceDb, resourceCheck: checkAvowResourceAccess, workspaceAccess: assertWorkspaceAccess, now: Date.now, id: randomUUID, ...overrides };
  const available = () => workspacePrivacyWritesAvailable(deps.privacyWritesReady);
  async function actor(context: AvowContext) {
    // No Claims fallback, even when both identities are present in this context.
    const companyActor = assertAvowActor({ ...context, user: context.workspaceUser ?? null });
    if (companyActor.avowGoogleVerified !== true) fail("FORBIDDEN", "A verified company Google session is required.");
    await deps.workspaceAccess(companyActor);
    return companyActor;
  }
  async function append(tx: any, actorId: number, targetId: string, action: string) {
    await tx.insert(avowWorkspaceEvents).values({ id: deps.id(), actorUserId: actorId, targetId, action,
      description: "Company privacy access metadata updated; document content and signing evidence unchanged.", createdAt: deps.now() });
  }
  function view(state: WorkspaceDocumentPrivacy, ownerUserId: number, user: AccessActor): WorkspacePrivacyState {
    assertSidecarOwner(state, ownerUserId);
    if (state.confidential && ownerUserId !== user.id) fail("NOT_FOUND", "Company workspace file not found.");
    return { confidential: state.confidential, revision: state.revision, canChange: ownerUserId === user.id, available: available() };
  }
  return {
    async privacy(context: AvowContext, input: z.input<typeof workspacePrivacyInput>): Promise<WorkspacePrivacyState> {
      const user = await actor(context); const parsed = parse(workspacePrivacyInput, input);
      await deps.resourceCheck(user, parsed.id, "read");
      const db = await deps.database(); const doc = await liveCompanyDocument(db, parsed.id, false);
      return view(await getWorkspaceDocumentPrivacy(parsed.id, db), doc.ownerUserId, user);
    },
    async setPrivacy(context: AvowContext, input: z.input<typeof workspaceSetPrivacyInput>): Promise<WorkspacePrivacyState> {
      const user = await actor(context); const parsed = parse(workspaceSetPrivacyInput, input);
      await deps.resourceCheck(user, parsed.id, "write");
      assertWorkspacePrivacyWritesReady(deps.privacyWritesReady);
      const db = await deps.database();
      return db.transaction(async tx => {
        const doc = await liveCompanyDocument(tx, parsed.id, true);
        await deps.workspaceAccess(user);
        await deps.resourceCheck(user, parsed.id, "write");
        if (doc.ownerUserId !== user.id) return fail("NOT_FOUND", "Only the document creator can change its privacy.");
        const [row] = await tx.select(documentPrivacySelection).from(avowWorkspaceDocumentPrivacy).where(eq(avowWorkspaceDocumentPrivacy.documentId, parsed.id)).limit(1).for("update");
        const state = documentState(parsed.id, row); assertSidecarOwner(state, doc.ownerUserId);
        if (state.revision !== parsed.revision) return fail("CONFLICT", "This file's privacy changed. Reload before confirming again.");
        if (state.confidential === parsed.confidential) return view(state, doc.ownerUserId, user);
        const next = { documentId: parsed.id, ownerUserId: user.id, confidential: parsed.confidential, revision: state.revision + 1, updatedAt: deps.now() };
        if (row) {
          const result = await tx.update(avowWorkspaceDocumentPrivacy).set({ confidential: next.confidential, revision: next.revision, updatedAt: next.updatedAt })
            .where(and(eq(avowWorkspaceDocumentPrivacy.documentId, parsed.id), eq(avowWorkspaceDocumentPrivacy.ownerUserId, user.id), eq(avowWorkspaceDocumentPrivacy.revision, parsed.revision)));
          if (Number(result[0]?.affectedRows) !== 1) return fail("CONFLICT", "This file's privacy changed. Reload before confirming again.");
        } else await tx.insert(avowWorkspaceDocumentPrivacy).values(next);
        await append(tx, user.id, parsed.id, "document_privacy_changed");
        return view(next, doc.ownerUserId, user);
      });
    },
    async privacyPreferences(context: AvowContext): Promise<WorkspacePrivacyPreferencesState> {
      const user = await actor(context); const state = await getWorkspacePrivacyPreferences(user.id, await deps.database());
      return { confidentialByDefault: state.confidentialByDefault, revision: state.revision, available: available() };
    },
    async setPrivacyPreferences(context: AvowContext, input: z.input<typeof workspaceSetPrivacyPreferencesInput>): Promise<WorkspacePrivacyPreferencesState> {
      const user = await actor(context); const parsed = parse(workspaceSetPrivacyPreferencesInput, input);
      assertWorkspacePrivacyWritesReady(deps.privacyWritesReady);
      const db = await deps.database();
      return db.transaction(async tx => {
        await lockUser(tx, user.id); await deps.workspaceAccess(user);
        const state = await lockedPreferences(tx, user.id);
        if (state.revision !== parsed.revision) return fail("CONFLICT", "Your privacy preference changed. Reload before confirming again.");
        if (state.confidentialByDefault === parsed.confidentialByDefault) return { confidentialByDefault: state.confidentialByDefault, revision: state.revision, available: available() };
        const next = { userId: user.id, confidentialByDefault: parsed.confidentialByDefault, revision: state.revision + 1, updatedAt: deps.now() };
        if (state.revision) {
          const result = await tx.update(avowWorkspacePrivacyPreferences).set({ confidentialByDefault: next.confidentialByDefault, revision: next.revision, updatedAt: next.updatedAt })
            .where(and(eq(avowWorkspacePrivacyPreferences.userId, user.id), eq(avowWorkspacePrivacyPreferences.revision, parsed.revision)));
          if (Number(result[0]?.affectedRows) !== 1) return fail("CONFLICT", "Your privacy preference changed. Reload before confirming again.");
        } else await tx.insert(avowWorkspacePrivacyPreferences).values(next);
        await append(tx, user.id, String(user.id), "privacy_preference_changed");
        return { confidentialByDefault: next.confidentialByDefault, revision: next.revision, available: available() };
      });
    },
  };
}
export const avowWorkspacePrivacyService = createAvowWorkspacePrivacyService();
