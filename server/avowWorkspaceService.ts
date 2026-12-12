import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, inArray, like, or, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { users } from "../drizzle/schema";
import { avowDocuments, avowEvents } from "../drizzle/avowprintSchema";
import { avowSigningRequests } from "../drizzle/avowprintSigningSchema";
import { avowWorkspaceDocuments, avowWorkspaceEvents, avowWorkspaceInvitations, avowWorkspaceMembers } from "../drizzle/avowWorkspaceSchema";
import { avowWorkspaceFolders, avowWorkspaceFileFolders } from "../drizzle/avowWorkspaceFolderSchema";
import type { AvowDraft, AvowSummary } from "../shared/avowprint";
import { classifyCompanyAvowDashboardDocument, type CompanyAvowDashboardCategory, type CompanyAvowDashboardStatus } from "../shared/avowWorkspaceDashboard";
import { assertAvowActor, avowPrintService, type AvowContext } from "./avowprintService";
import { assertWorkspaceAccess, resolveApplicationAccess, resolveEffectiveApplicationAccess, workspaceDb, getWorkspaceDocumentScope, type AppAccess, type AccessActor } from "./avowWorkspaceAccess";
import { ENV } from "./_core/env";
import { getAvowNotificationReadiness, sendAvowNotification } from "./avowprintNotifications";
import { renderWorkspaceInvitation } from "./avowWorkspaceEmail";
import { companyDocumentVisibleToSql, createAvowWorkspacePrivacyService } from "./avowWorkspacePrivacy";

export const invitationHash = (token: string) => createHash("sha256").update(token).digest("hex");
const error = (code: "FORBIDDEN" | "CONFLICT" | "BAD_REQUEST" | "NOT_FOUND", message: string): never => { throw new TRPCError({ code, message }); };
export function mayManageWorkspaceMember(access: AppAccess, actorId: number, target: { userId: number; role: string; openId?: string }, ownerOpenId: string, nextRole: string) {
  if (target.openId === ownerOpenId && ownerOpenId) return false;
  if (access.companyOwner) return true;
  return access.workspaceAdmin && actorId !== target.userId && target.role !== "admin" && nextRole === "member";
}
export function invitationCanBeAccepted(row: { status: string; expiresAt: number; email: string }, email: string | null | undefined, now: number) {
  return ["pending", "uncertain"].includes(row.status) && row.expiresAt > now && !!email && row.email === email.trim().toLowerCase();
}

export function createAvowWorkspaceService(overrides: Partial<{
  database: typeof workspaceDb; now: () => number; id: () => string; token: () => string;
  notify: typeof sendAvowNotification; readiness: typeof getAvowNotificationReadiness;
  /** Construction-only override for isolated tests; never router input. */
  privacyWritesReady: boolean;
}> = {}) {
  const deps = { database: workspaceDb, now: Date.now, id: randomUUID, token: () => randomBytes(32).toString("base64url"), notify: sendAvowNotification, readiness: getAvowNotificationReadiness, ...overrides };
  async function append(db: any, actorId: number, targetId: string, action: string, description: string) {
    await db.insert(avowWorkspaceEvents).values({ id: deps.id(), actorUserId: actorId, targetId, action, description, createdAt: deps.now() });
  }
  async function lockedAccess(db: any, actor: AccessActor) {
    const [member] = await db.select().from(avowWorkspaceMembers).where(eq(avowWorkspaceMembers.userId, actor.id)).for("update");
    return actor.avowGoogleVerified === true ? resolveEffectiveApplicationAccess(actor, member, ENV.ownerOpenId) : resolveApplicationAccess(actor, member, ENV.ownerOpenId);
  }
  async function admin(context: AvowContext) {
    const actor = assertAvowActor(context); const access = await assertWorkspaceAccess(actor);
    if (!access.workspaceAdmin) error("FORBIDDEN", "Workspace administrator access is required.");
    return { actor, access };
  }
  async function requireLockedAdmin(db: any, actor: { id: number; openId?: string }) {
    const access = await lockedAccess(db, actor);
    if (!access.workspaceAdmin) error("FORBIDDEN", "Your administrator access changed. Reload the workspace.");
    return access;
  }
  return {
    ...createAvowWorkspacePrivacyService({ database: deps.database, now: deps.now, id: deps.id, privacyWritesReady: deps.privacyWritesReady }),
    async senderReadiness(context: AvowContext) {
      const actor = assertAvowActor(context); const access = await assertWorkspaceAccess(actor);
      if (!access.workspaceAdmin) error("FORBIDDEN", "Workspace administrator access is required.");
      return { ready: (await deps.readiness()).ready };
    },
    async me(context: AvowContext) {
      const google = context.workspaceUser;
      if (google?.avowGoogleVerified !== true) return { googleAuthenticated: false, authorized: false, role: "none" as const, owner: false, claimsAccess: false, profile: { userId: 0, name: "", email: "", title: "" }, senderReady: false, nativeAdmin: false };
      const actor = assertAvowActor({ ...context, user: google }); const db = await deps.database();
      const [member] = await db.select().from(avowWorkspaceMembers).where(eq(avowWorkspaceMembers.userId, actor.id)).limit(1);
      const access = resolveEffectiveApplicationAccess(google, member, ENV.ownerOpenId);
      const claims = context.userClaims ?? (context.readClaimsUser ? await context.readClaimsUser() : null);
      const sameClaims = claims && claims.id === actor.id ? claims : null;
      const claimsAccess = !!sameClaims && sameClaims.avowGoogleVerified !== true && resolveApplicationAccess(sameClaims, member, ENV.ownerOpenId).claimsDesk;
      return { googleAuthenticated: true, authorized: access.workspace, role: access.workspaceAdmin ? "admin" as const : access.workspace ? "member" as const : "none" as const, owner: access.companyOwner, claimsAccess, profile: { userId: actor.id, name: member?.profileName || google.name || "", email: google.email || "", title: member?.title || "" }, senderReady: false, nativeAdmin: claimsAccess && sameClaims?.role === "admin" };
    },
    async profile(context: AvowContext, input: { name: string; title: string }) {
      const actor = assertAvowActor(context); await assertWorkspaceAccess(actor); const db = await deps.database();
      await db.transaction(async tx => {
        if (!(await lockedAccess(tx, actor)).workspace) error("FORBIDDEN", "A verified company Google session is required.");
        const now = deps.now();
        // This explicit save creates display metadata only. Existing Claims,
        // role and active fields are never changed by the duplicate-key update.
        await tx.insert(avowWorkspaceMembers).values({ userId: actor.id, role: "member", profileName: input.name, title: input.title, createdAt: now, updatedAt: now })
          .onDuplicateKeyUpdate({ set: { profileName: input.name, title: input.title, updatedAt: now, revision: sql`${avowWorkspaceMembers.revision} + 1` } });
        await append(tx, actor.id, String(actor.id), "profile_updated", "AvowPrint display profile updated; Claims profile unchanged.");
      });
      return { success: true as const };
    },
    async members(context: AvowContext) {
      await admin(context); const db = await deps.database();
      return db.select({ userId: users.id, name: sql<string>`coalesce(nullif(${avowWorkspaceMembers.profileName}, ''), ${users.name}, 'Member')`, email: users.email, role: avowWorkspaceMembers.role, active: avowWorkspaceMembers.active, revision: avowWorkspaceMembers.revision, lastSignedIn: users.lastSignedIn }).from(avowWorkspaceMembers).innerJoin(users, eq(users.id, avowWorkspaceMembers.userId)).where(sql`${avowWorkspaceMembers.role} <> 'none'`).orderBy(users.name);
    },
    async changeMember(context: AvowContext, input: { userId: number; role: "member" | "admin"; active: boolean; revision: number }) {
      const { actor } = await admin(context); const db = await deps.database();
      await db.transaction(async tx => {
        const access = await requireLockedAdmin(tx, actor);
        const [target] = await tx.select({ userId: users.id, openId: users.openId, role: avowWorkspaceMembers.role, revision: avowWorkspaceMembers.revision }).from(avowWorkspaceMembers).innerJoin(users, eq(users.id, avowWorkspaceMembers.userId)).where(eq(users.id, input.userId)).for("update");
        if (!target || target.role === "none") error("NOT_FOUND", "Workspace member not found.");
        if (target.revision !== input.revision) error("CONFLICT", "This member changed. Refresh members before trying again.");
        if (!mayManageWorkspaceMember(access, actor.id, target, ENV.ownerOpenId, input.role)) error("FORBIDDEN", "Only the company owner can appoint or manage administrators. The owner account is protected.");
        await tx.update(avowWorkspaceMembers).set({ role: input.role, active: input.active, updatedAt: deps.now(), revision: input.revision + 1 }).where(and(eq(avowWorkspaceMembers.userId, input.userId), eq(avowWorkspaceMembers.revision, input.revision)));
        await append(tx, actor.id, String(input.userId), "member_changed", `Workspace role ${target.role} → ${input.role}; active ${input.active}. Claims permissions unchanged.`);
      });
      return { success: true as const };
    },
    async invitations(context: AvowContext) {
      await admin(context); const db = await deps.database(); const now = deps.now();
      const rows = await db.select({ id: avowWorkspaceInvitations.id, email: avowWorkspaceInvitations.email, name: avowWorkspaceInvitations.name, status: avowWorkspaceInvitations.status, expiresAt: avowWorkspaceInvitations.expiresAt, createdAt: avowWorkspaceInvitations.createdAt }).from(avowWorkspaceInvitations).orderBy(desc(avowWorkspaceInvitations.createdAt));
      return rows.map(row => ({ ...row, status: row.expiresAt <= now && ["pending", "uncertain"].includes(row.status) ? "expired" as const : row.status }));
    },
    async preview(context: AvowContext, input: { name: string; email: string }) {
      const { actor } = await admin(context); const db = await deps.database();
      const [issuer] = await db.select({ name: users.name }).from(users).where(eq(users.id, actor.id));
      const readiness = await deps.readiness();
      return { ...renderWorkspaceInvitation({ ...input, inviterName: issuer?.name || "Your workspace administrator", token: "", expiresAt: deps.now() + 7 * 86_400_000, preview: true }), from: readiness.email };
    },
    async invite(context: AvowContext, input: { name: string; email: string }) {
      const { actor } = await admin(context); const db = await deps.database();
      const readiness = await deps.readiness();
      if (!readiness.ready) error("BAD_REQUEST", "The shared invitation sender is not ready. Contact the company owner.");
      const id = deps.id(); const token = deps.token(); const expiresAt = deps.now() + 7 * 86_400_000;
      await db.transaction(async tx => {
        await requireLockedAdmin(tx, actor);
        // Lock the issuer serializes repeat clicks by that administrator. An
        // active invitation from another administrator is also rejected below.
        await tx.update(avowWorkspaceInvitations).set({ activeEmail: null }).where(and(eq(avowWorkspaceInvitations.email, input.email), sql`${avowWorkspaceInvitations.expiresAt} <= ${deps.now()}`));
        const existing = await tx.select({ id: avowWorkspaceInvitations.id }).from(avowWorkspaceInvitations).where(and(eq(avowWorkspaceInvitations.email, input.email), sql`${avowWorkspaceInvitations.status} in ('pending', 'uncertain')`, sql`${avowWorkspaceInvitations.expiresAt} > ${deps.now()}`)).for("update");
        if (existing.length) error("CONFLICT", "There is already a live invitation for this email. Revoke it before sending another.");
        const member = await tx.select({ id: users.id, role: avowWorkspaceMembers.role, active: avowWorkspaceMembers.active }).from(users).innerJoin(avowWorkspaceMembers, eq(users.id, avowWorkspaceMembers.userId)).where(and(eq(users.email, input.email), sql`${avowWorkspaceMembers.role} <> 'none'`));
        if (member.some(row => row.role === "admin")) error("FORBIDDEN", "Administrator access is managed by the company owner, not member invitations.");
        if (member.some(row => row.active)) error("CONFLICT", "This person already has workspace access.");
        await tx.insert(avowWorkspaceInvitations).values({ id, ...input, tokenHash: invitationHash(token), activeEmail: input.email, issuerUserId: actor.id, status: "uncertain", expiresAt, createdAt: deps.now() });
        await append(tx, actor.id, id, "invitation_reserved", `Member invitation reserved for ${input.email}; no Claims entitlement.`);
      });
      const [issuer] = await db.select({ name: users.name }).from(users).where(eq(users.id, actor.id));
      const email = renderWorkspaceInvitation({ ...input, inviterName: issuer?.name || "Your workspace administrator", token, expiresAt });
      let status: "pending" | "failed" | "uncertain" = "pending";
      try { await deps.notify({ to: input.email, ...email }); }
      catch (err) { status = (err as { deliveryUncertain?: boolean })?.deliveryUncertain ? "uncertain" : "failed"; }
      await db.transaction(async tx => {
        await tx.update(avowWorkspaceInvitations).set({ status, ...(status === "failed" ? { activeEmail: null } : {}) }).where(and(eq(avowWorkspaceInvitations.id, id), eq(avowWorkspaceInvitations.status, "uncertain")));
        await append(tx, actor.id, id, "invitation_delivery", status === "pending" ? "Gmail accepted the invitation; inbox delivery is not confirmed." : status === "uncertain" ? "Delivery outcome is uncertain. No automatic retry." : "Invitation delivery failed. Revoke and prepare a new invitation.");
      });
      return { id, status };
    },
    async revokeInvitation(context: AvowContext, input: { id: string }) {
      const { actor } = await admin(context); const db = await deps.database();
      await db.transaction(async tx => {
        await requireLockedAdmin(tx, actor);
        const [row] = await tx.select().from(avowWorkspaceInvitations).where(eq(avowWorkspaceInvitations.id, input.id)).for("update");
        if (!row || row.status === "accepted") error("CONFLICT", "This invitation is unavailable or already accepted. Manage the member instead.");
        await tx.update(avowWorkspaceInvitations).set({ status: "revoked", activeEmail: null, revision: row.revision + 1 }).where(eq(avowWorkspaceInvitations.id, input.id));
        await append(tx, actor.id, input.id, "invitation_revoked", "Invitation revoked; the previous link cannot grant access.");
      });
      return { success: true as const };
    },
    async accept(context: AvowContext, input: { token: string }) {
      const actor = assertAvowActor(context);
      if (actor.avowGoogleVerified !== true) error("FORBIDDEN", "Sign in with the invited Google workspace account.");
      const db = await deps.database();
      await db.transaction(async tx => {
        // Resolve immutable issuer metadata without a lock, then use the same
        // membership -> invitation -> recipient lock order as administration.
        const [candidate] = await tx.select().from(avowWorkspaceInvitations).where(eq(avowWorkspaceInvitations.tokenHash, invitationHash(input.token)));
        if (!candidate || !["pending", "uncertain"].includes(candidate.status) || candidate.expiresAt <= deps.now()) error("FORBIDDEN", "This invitation is unavailable or expired.");
        const [issuer] = await tx.select().from(users).where(eq(users.id, candidate.issuerUserId));
        if (!issuer || !(await lockedAccess(tx, issuer)).workspaceAdmin) error("FORBIDDEN", "The inviting administrator no longer has access. Request a new invitation.");
        const [row] = await tx.select().from(avowWorkspaceInvitations).where(eq(avowWorkspaceInvitations.id, candidate.id)).for("update");
        const [user] = await tx.select().from(users).where(eq(users.id, actor.id)).for("update");
        if (!row || row.tokenHash !== candidate.tokenHash || row.issuerUserId !== candidate.issuerUserId || !invitationCanBeAccepted(row, user?.email, deps.now())) error("FORBIDDEN", "This invitation is unavailable, expired or belongs to a different email. Sign in with the invited work email.");
        const [current] = await tx.select().from(avowWorkspaceMembers).where(eq(avowWorkspaceMembers.userId, actor.id)).for("update");
        // A member invite cannot reactivate a suspended administrator.
        if (current?.role === "admin" && !current.active) error("FORBIDDEN", "Only the company owner can restore administrator access.");
        // A member invite cannot demote/elevate an existing administrator.
        const role = current?.role === "admin" ? "admin" as const : "member" as const;
        await tx.insert(avowWorkspaceMembers).values({ userId: actor.id, role, active: true, profileName: row.name, createdAt: deps.now(), updatedAt: deps.now() }).onDuplicateKeyUpdate({ set: { role, active: true, profileName: current?.profileName || row.name, updatedAt: deps.now(), revision: (current?.revision ?? 0) + 1 } });
        await tx.update(avowWorkspaceInvitations).set({ status: "accepted", activeEmail: null, acceptedUserId: actor.id, acceptedAt: deps.now(), revision: row.revision + 1 }).where(eq(avowWorkspaceInvitations.id, row.id));
        await append(tx, actor.id, row.id, "invitation_accepted", "Mailbox invitation and matching signed-in identity accepted; AvowPrint membership only.");
      });
      return { success: true as const };
    },
    async document(context: AvowContext, input: { id: string }) {
      const actor = assertAvowActor(context); await assertWorkspaceAccess(actor);
      if (!await getWorkspaceDocumentScope(input.id)) error("NOT_FOUND", "Company workspace file not found.");
      return avowPrintService.get(context, input);
    },
    async create(context: AvowContext, input: { title?: string; folderId?: string; composition?: { body: string }; workflow?: AvowDraft["workflow"]; recipients?: AvowDraft["recipients"]; routing?: AvowDraft["routing"] }) {
      const actor = assertAvowActor(context); await assertWorkspaceAccess(actor);
      return avowPrintService.create({ ...context, workspace: true, workspaceFolderId: input.folderId }, { kind: "standalone", title: input.title, ...(input.composition ? { composition: input.composition } : {}), ...(input.workflow ? { workflow: input.workflow, recipients: input.recipients, routing: input.routing } : {}) });
    },
    async files(context: AvowContext, input: { query?: string; mine?: boolean; folderId?: string | null; dashboardCategory?: CompanyAvowDashboardCategory }): Promise<(AvowSummary & { ownerUserId: number; folderId: string | null; folderName: string | null; dashboardStatus?: CompanyAvowDashboardStatus })[]> {
      const actor = assertAvowActor(context); await assertWorkspaceAccess(actor); const db = await deps.database();
      const read = async (db: Pick<Awaited<ReturnType<typeof workspaceDb>>, "select">) => {
        // The complete registry and batched request history have no page limit.
        // Filter here, never after a truncated client list. One fresh timestamp
        // and snapshot keep current-version/latest-request/expiry rules aligned.
        const asOf = deps.now();
        const conditions = [eq(avowDocuments.kind, "standalone"), companyDocumentVisibleToSql(actor.id), sql`not exists (select 1 from ${avowEvents} where ${avowEvents.documentId} = ${avowDocuments.id} and ${avowEvents.type} = 'draft_deleted')`];
        if (input.mine) conditions.push(eq(avowDocuments.ownerUserId, actor.id));
        if (input.folderId === null) conditions.push(sql`${avowWorkspaceFolders.id} is null`);
        else if (input.folderId !== undefined) conditions.push(eq(avowWorkspaceFolders.id, input.folderId));
        if (input.query) { const term = `%${input.query.replace(/[\\%_]/g, "\\$&")}%`; conditions.push(or(like(avowDocuments.title, term), like(avowDocuments.claimNumber, term), like(users.name, term))!); }
        const docs = await db.select({ id: avowDocuments.id, avowId: avowDocuments.avowId, kind: avowDocuments.kind, title: avowDocuments.title, claimNumber: avowDocuments.claimNumber, revision: avowDocuments.revision, currentVersionId: avowDocuments.currentVersionId, ownerUserId: avowDocuments.ownerUserId, ownerName: users.name, createdAt: avowDocuments.createdAt, updatedAt: avowDocuments.updatedAt, folderId: avowWorkspaceFolders.id, folderName: avowWorkspaceFolders.name, canDeleteDraft: sql<boolean>`not exists (select 1 from ${avowSigningRequests} where ${avowSigningRequests.documentId} = ${avowDocuments.id})`.mapWith(Boolean) }).from(avowDocuments).innerJoin(avowWorkspaceDocuments, and(eq(avowWorkspaceDocuments.documentId, avowDocuments.id), eq(avowWorkspaceDocuments.ownerUserId, avowDocuments.ownerUserId))).leftJoin(users, eq(users.id, avowDocuments.ownerUserId)).leftJoin(avowWorkspaceFileFolders, eq(avowWorkspaceFileFolders.documentId, avowDocuments.id)).leftJoin(avowWorkspaceFolders, eq(avowWorkspaceFolders.id, avowWorkspaceFileFolders.folderId)).where(and(...conditions)).orderBy(desc(avowDocuments.updatedAt));
        if (!docs.length) return [];
        const rows = await db.select({ id: avowSigningRequests.id, documentId: avowSigningRequests.documentId, versionId: avowSigningRequests.versionId, status: avowSigningRequests.status, createdAt: avowSigningRequests.createdAt, expiresAt: avowSigningRequests.expiresAt, completedAt: avowSigningRequests.completedAt, versionNumber: sql<number>`cast(json_unquote(json_extract(${avowSigningRequests.snapshot}, '$.source.number')) as unsigned)`.mapWith(Number), hasCompleted: sql<boolean>`${avowSigningRequests.completed} is not null`.mapWith(Boolean), hasAudit: sql<boolean>`${avowSigningRequests.audit} is not null`.mapWith(Boolean) }).from(avowSigningRequests).where(inArray(avowSigningRequests.documentId, docs.map(d => d.id))).orderBy(desc(avowSigningRequests.createdAt), desc(avowSigningRequests.id));
        const byDoc = new Map<string, typeof rows>(); for (const row of rows) { const group = byDoc.get(row.documentId) ?? []; group.push(row); byDoc.set(row.documentId, group); }
        return docs.flatMap(doc => {
          const history = byDoc.get(doc.id) ?? []; const latest = history[0];
          const classification = classifyCompanyAvowDashboardDocument(doc.currentVersionId, latest, asOf);
          if (input.dashboardCategory && classification.category !== input.dashboardCategory) return [];
          const completed = history.filter(r => r.status === "completed").sort((a, b) => (b.completedAt ?? b.createdAt) - (a.completedAt ?? a.createdAt))[0];
          return [{ id: doc.id, ownerUserId: doc.ownerUserId, folderId: doc.folderId ?? null, folderName: doc.folderName ?? null, avowId: doc.avowId, kind: doc.kind, title: doc.title, claimNumber: doc.claimNumber, revision: doc.revision, createdAt: doc.createdAt, updatedAt: doc.updatedAt, status: doc.currentVersionId ? "preview_ready" as const : "draft" as const, ...(input.dashboardCategory ? { dashboardStatus: classification.status } : {}), ownerName: doc.ownerName || "Member", canDeleteDraft: actor.id === doc.ownerUserId && doc.canDeleteDraft, signing: { awaitingSignatures: history.some(r => r.status === "active" && r.expiresAt > asOf), ...(latest ? { latestRequest: { id: latest.id, versionNumber: latest.versionNumber, status: latest.status, createdAt: latest.createdAt, expiresAt: latest.expiresAt, isCurrentVersion: latest.versionId === doc.currentVersionId } } : {}), ...(completed ? { latestCompleted: { id: completed.id, versionNumber: completed.versionNumber, ...(completed.completedAt ? { completedAt: completed.completedAt } : {}), ...(completed.hasCompleted ? { completedUrl: `/api/avowprint/requests/${completed.id}/completed` } : {}), ...(completed.hasAudit ? { auditUrl: `/api/avowprint/requests/${completed.id}/audit` } : {}) } } : {}) } }];
        });
      };
      // Ordinary/search/folder reads need the SAME boundary as category reads:
      // never combine an initially public row with newer private request history.
      return db.transaction(tx => read(tx), { isolationLevel: "repeatable read", withConsistentSnapshot: true });
    },
  };
}
export const avowWorkspaceService = createAvowWorkspaceService();
