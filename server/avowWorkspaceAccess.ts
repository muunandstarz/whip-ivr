import { and, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { getDb } from "./db";
import { ENV } from "./_core/env";
import { avowDocuments } from "../drizzle/avowprintSchema";
import { avowWorkspaceDocuments, avowWorkspaceMembers } from "../drizzle/avowWorkspaceSchema";

export type AppAccess = { claimsDesk: boolean; workspace: boolean; workspaceAdmin: boolean; companyOwner: boolean };
export type AccessActor = { id: number; openId?: string; role?: string; isCron?: boolean };
const denied: AppAccess = { claimsDesk: false, workspace: false, workspaceAdmin: false, companyOwner: false };
export function resolveApplicationAccess(user: AccessActor | null | undefined, member: { claimsAccess: boolean; role: string; active: boolean } | undefined, ownerOpenId: string): AppAccess {
  if (!user || user.isCron || user.id <= 0) return { ...denied };
  const owner = !!ownerOpenId && user.openId === ownerOpenId;
  return { claimsDesk: owner || member?.claimsAccess === true, workspace: owner || (member?.active === true && member.role !== "none"), workspaceAdmin: owner || (member?.active === true && member.role === "admin"), companyOwner: owner };
}
export async function workspaceDb() {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "AvowPrint access storage is unavailable." });
  return db;
}
export async function getApplicationAccess(user: AccessActor | null | undefined): Promise<AppAccess> {
  if (!user || user.isCron || user.id <= 0) return { ...denied };
  const db = await workspaceDb();
  const [member] = await db.select().from(avowWorkspaceMembers).where(eq(avowWorkspaceMembers.userId, user.id)).limit(1);
  return resolveApplicationAccess(user, member, ENV.ownerOpenId);
}
export async function assertClaimsAccess(user: AccessActor | null | undefined) {
  if (!(await getApplicationAccess(user)).claimsDesk) throw new TRPCError({ code: "FORBIDDEN", message: "Your account does not have Claims Desk access." });
}
export async function assertWorkspaceAccess(user: AccessActor | null | undefined): Promise<AppAccess> {
  const access = await getApplicationAccess(user);
  if (!access.workspace) throw new TRPCError({ code: "FORBIDDEN", message: "An active AvowPrint workspace invitation is required." });
  return access;
}
export async function grantClaimsAccess(userId: number) {
  const db = await workspaceDb(); const now = Date.now();
  await db.insert(avowWorkspaceMembers).values({ userId, claimsAccess: true, role: "none", active: true, createdAt: now, updatedAt: now })
    .onDuplicateKeyUpdate({ set: { claimsAccess: true, updatedAt: now } });
}
export async function getWorkspaceDocumentScope(documentId: string): Promise<boolean> {
  const db = await workspaceDb();
  const [row] = await db.select({ id: avowWorkspaceDocuments.documentId }).from(avowWorkspaceDocuments).where(eq(avowWorkspaceDocuments.documentId, documentId)).limit(1);
  return !!row;
}
export async function registerWorkspaceDocument(dbOrTx: any, documentId: string, ownerUserId: number): Promise<void> {
  await dbOrTx.insert(avowWorkspaceDocuments).values({ documentId, ownerUserId, createdAt: Date.now() });
}
export function canReadAvowResource(access: AppAccess, company: boolean): boolean { return company ? access.workspace : access.claimsDesk; }
export function canWriteAvowResource(access: AppAccess, company: boolean, actor: AccessActor, ownerUserId: number): boolean {
  return canReadAvowResource(access, company) && (actor.id === ownerUserId || (!company && actor.role === "admin"));
}
export async function checkAvowResourceAccess(actor: AccessActor, documentId: string, mode: "read" | "write"): Promise<void> {
  const db = await workspaceDb();
  const [doc] = await db.select({ ownerUserId: avowDocuments.ownerUserId }).from(avowDocuments).where(eq(avowDocuments.id, documentId)).limit(1);
  const access = await getApplicationAccess(actor);
  const company = await getWorkspaceDocumentScope(documentId);
  const allowed = !!doc && (mode === "write" ? canWriteAvowResource(access, company, actor, doc.ownerUserId) : canReadAvowResource(access, company));
  if (!allowed) throw new TRPCError({ code: "NOT_FOUND", message: "AvowPrint file not found." });
}
