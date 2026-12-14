import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray, like, or, sql, type SQL } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { z } from "zod";
import sharp from "sharp";
import { prepareAvowTLStaticPdf } from "./avowprintSeal";
import {
  AVOWPRINT_BUILD, avowDraftValidationMessage, emptyAttachments, initialTLDraft, isTLPoaRequired, signingReadiness, validateTLDraft, validateSigningFields, validateTLRequiredSigning, workspaceDraftSchema,
  type AttachmentSlot, type AvowDocument, type AvowDraft, type AvowField, type AvowSummary, type AvowVersion, type AvowLibraryScope,
} from "../shared/avowprint";
import {
  avowDocuments, avowAssets, avowVersions, avowEvents,
  type AvowDocumentRow, type AvowAssetRow, type AvowVersionRow, type AvowEventRow, type AvowManifest,
} from "../drizzle/avowprintSchema";
import { avowSigningRequests, avowSigningRecipients } from "../drizzle/avowprintSigningSchema";
import { avowWorkspaceDocuments } from "../drizzle/avowWorkspaceSchema";
import type { AvowRequestStatus } from "../shared/avowprintNative";
import { validateWorkflowAttachments } from "../shared/avowWorkspaceWorkflows";
import { validateTLTitleReturnLabelSelection } from "../shared/tlTitleReturnContent";
import { tlPacketStateReviewIssues } from "../shared/tlPacketOptions";
import { assembleWorkspacePacket } from "./avowWorkspacePacket";
import { inspectWorkspaceImage, workspaceImagePdf } from "./avowWorkspaceImage";
import { inspectWorkspaceDocx, workspaceDocxPdf, WORKSPACE_DOCX_MIME } from "./avowWorkspaceDocx";
import { inspectWorkspaceWord, workspaceWordPdf, WORKSPACE_DOC_MIME, isLegacyWord } from "./avowWorkspaceDoc";

export const AVOW_PRIVATE_PREFIX = "avowprint-private/";
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
export const MAX_ARTIFACT_BYTES = 150 * 1024 * 1024;
export const MAX_PAGES = 250;
export type AvowActor = { id: number; openId?: string; name?: string | null; email?: string | null; role?: string; handlerProfileId?: number | null; impersonating?: boolean; isImpersonating?: boolean; isCron?: boolean; avowGoogleVerified?: true };
export type AvowContext = { user: AvowActor | null; userClaims?: AvowActor | null; workspaceUser?: (AvowActor & { avowGoogleVerified?: true }) | null; resolveClaimsUser?: () => Promise<AvowActor | null>; readClaimsUser?: () => Promise<AvowActor | null>; req?: { headers?: Record<string, unknown> }; /** Trusted server create marker; never read from request input. */ workspace?: boolean; /** Set only by authenticated company creation after strict input validation. */ workspaceFolderId?: string };

export type AvowApplicationAccess = { claimsDesk: boolean; workspace: boolean; workspaceAdmin: boolean; companyOwner: boolean };
/** Injectable only at service construction, never from a native request. */
export interface AvowPermissionPolicy {
  applications(actor: AvowActor): Promise<AvowApplicationAccess>;
  scope(documentId: string): Promise<boolean>;
  resource(actor: AvowActor, documentId: string, mode: "read" | "write"): Promise<void>;
}
export const nativeAvowPermissionPolicy: AvowPermissionPolicy = {
  async applications(actor) { const { getApplicationAccess } = await import("./avowWorkspaceAccess"); return getApplicationAccess(actor); },
  async scope(id) { const { getWorkspaceDocumentScope } = await import("./avowWorkspaceAccess"); return getWorkspaceDocumentScope(id); },
  async resource(actor, id, mode) { const { checkAvowResourceAccess } = await import("./avowWorkspaceAccess"); await checkAvowResourceAccess(actor, id, mode); },
};
export async function assertAvowApplicationAccess(policy: AvowPermissionPolicy | undefined, actor: AvowActor, required: "claims" | "workspace" | "either" = "either") {
  // Existing injected legacy repositories need no live database. Production
  // always installs the persisted policy; workspace creation never allows this.
  if (!policy) {
    if (required === "workspace") throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Workspace access policy is unavailable." });
    return;
  }
  const access = await policy.applications(actor);
  if (!(required === "claims" ? access.claimsDesk : required === "workspace" ? access.workspace : access.claimsDesk || access.workspace))
    throw new TRPCError({ code: "FORBIDDEN", message: "Application access is unavailable for this native account." });
}

export function assertAvowActor(context: AvowContext): AvowActor {
  const user = context.user;
  if (!user) throw new TRPCError({ code: "UNAUTHORIZED", message: "Sign in to use AvowPrint." });
  const headers = context.req?.headers ?? {};
  const cookie = Object.entries(headers).find(([name]) => name.toLowerCase() === "cookie")?.[1];
  if (!Number.isSafeInteger(user.id) || user.id <= 0 || user.isCron || user.impersonating || user.isImpersonating ||
      Object.keys(headers).some(k => k.toLowerCase() === "x-impersonate-handler-id") ||
      /(?:^|;\s*)whip_handler_preview=1(?:;|$)/.test(String(cookie ?? "")) ||
      (user.role === "admin" && user.handlerProfileId != null)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "AvowPrint is unavailable in Handler View or impersonation. Exit preview and use your native account." });
  }
  return user;
}
const bad = (message: string): never => { throw new TRPCError({ code: "BAD_REQUEST", message }); };
const missing = (): never => { throw new TRPCError({ code: "NOT_FOUND", message: "AvowPrint document or artifact not found." }); };
const conflict = (): never => { throw new TRPCError({ code: "CONFLICT", message: "This document changed. Reload before saving, uploading, generating or sending." }); };
export const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
export function assertDocumentAccess(actor: AvowActor, doc: AvowDocumentRow | null | undefined): asserts doc is AvowDocumentRow {
  if (!doc || (doc.ownerUserId !== actor.id && actor.role !== "admin")) missing();
}
/** Only generated TL packets: bake the renderer's existing approved appearances
 * into the immutable preview. Never rewrite standalone originals or sent PDFs. */
export async function freezeTLFormAppearances(bytes: Uint8Array): Promise<Buffer> {
  return prepareAvowTLStaticPdf(bytes, "Generated total-loss packet");
}
export function assertRevision(doc: AvowDocumentRow, revision: number) { if (doc.revision !== revision) conflict(); }
export function assertCurrentVersion(doc: AvowDocumentRow, version: AvowVersionRow | null | undefined, input: { revision: number; versionId: string; sha256: string }) {
  assertRevision(doc, input.revision);
  if (!version || version.documentId !== doc.id || doc.currentVersionId !== input.versionId || version.id !== input.versionId || version.revision !== doc.revision || version.sha256 !== input.sha256) {
    throw new TRPCError({ code: "CONFLICT", message: "The selected PDF is stale or does not match the current frozen version. Generate and review the current PDF." });
  }
}

// Prototype policy: HKDF domain-separated key from JWT_SECRET, unique random GCM
// nonce per object, artifact ID bound as AAD. NOT KMS; JWT secret rotation makes
// old files unreadable unless an approved offline decrypt/re-encrypt migration is
// performed with the old key. Never rotate blindly or discard the old key first.
const MAGIC = Buffer.from("AVOWENC1");
function encryptionKey(secret: string) {
  if (!secret || secret.length < 16) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Private artifact encryption is unavailable. A stable application signing secret is required." });
  return Buffer.from(hkdfSync("sha256", secret, "AvowPrint prototype private artifacts v1", "AES-256-GCM bytes only", 32));
}
export function encryptAvowBytes(bytes: Uint8Array, artifactId: string, secret: string): Buffer {
  const nonce = randomBytes(12); const cipher = createCipheriv("aes-256-gcm", encryptionKey(secret), nonce);
  cipher.setAAD(Buffer.from(artifactId));
  const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([MAGIC, nonce, cipher.getAuthTag(), ciphertext]);
}
export function decryptAvowBytes(container: Uint8Array, artifactId: string, secret: string, expectedHash: string, expectedSize: number): Buffer {
  try {
    const input = Buffer.from(container);
    if (input.length !== expectedSize + 36 || !input.subarray(0, 8).equals(MAGIC)) throw new Error("container");
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(secret), input.subarray(8, 20));
    decipher.setAAD(Buffer.from(artifactId)); decipher.setAuthTag(input.subarray(20, 36));
    const bytes = Buffer.concat([decipher.update(input.subarray(36)), decipher.final()]);
    if (bytes.length !== expectedSize || sha256(bytes) !== expectedHash) throw new Error("integrity");
    return bytes;
  } catch {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The private artifact could not be verified or decrypted. No bytes were released." });
  }
}
export async function readBoundedResponse(response: Response, max: number): Promise<Buffer> {
  if (!response.ok || !response.body) throw new Error("Artifact download unavailable");
  const length = response.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > max)) throw new Error("Artifact exceeds size limit");
  const reader = response.body.getReader(); const chunks: Buffer[] = []; let size = 0;
  try {
    while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > max) throw new Error("Artifact exceeds size limit"); chunks.push(Buffer.from(value)); }
    return Buffer.concat(chunks);
  } finally { await reader.cancel().catch(() => undefined); }
}
export async function inspectUpload(bytes: Buffer, slot: AttachmentSlot): Promise<{ mimeType: string; pages: number }> {
  if (!bytes.length || bytes.length > MAX_FILE_BYTES) bad("Each file must be between 1 byte and 50 MB.");
  let mimeType: string;
  if (bytes.subarray(0, 5).toString("ascii") === "%PDF-") mimeType = "application/pdf";
  else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) mimeType = "image/jpeg";
  else if (bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) mimeType = "image/png";
  else if (bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP") mimeType = "image/webp";
  else return bad("Only validated PDF, JPEG, PNG or WebP files are accepted.");
  if (["ccc", "poa", "document"].includes(slot) && mimeType !== "application/pdf") bad("CCC, power-of-attorney and standalone document uploads must be PDF files.");
  try {
    if (mimeType === "application/pdf") {
      const pdf = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
      const pages = pdf.getPageCount();
      if (pdf.isEncrypted || pages < 1 || pages > MAX_PAGES) throw new Error("PDF bounds");
      return { mimeType, pages };
    }
    const image = sharp(bytes, { limitInputPixels: 40_000_000, failOn: "warning" });
    const info = await image.metadata();
    if (!info.width || !info.height || (info.pages ?? 1) !== 1) throw new Error("Image bounds");
    // Decode fully now so malformed image data is rejected before storage.
    await image.rotate().resize({ width: 2400, height: 3200, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 86 }).toBuffer();
    return { mimeType, pages: 1 };
  } catch { return bad("The file is unreadable, encrypted, malformed, animated or exceeds the 250-page / 40-megapixel limit."); }
}
export async function normalizeAttachment(bytes: Buffer, mimeType: string): Promise<{ bytes: Buffer; mimeType: string }> {
  if (mimeType === "application/pdf") return { bytes, mimeType };
  return { bytes: await sharp(bytes, { limitInputPixels: 40_000_000, failOn: "warning" }).rotate().resize({ width: 2400, height: 3200, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 86 }).toBuffer(), mimeType: "image/jpeg" };
}
export const safeFilename = (name: string) => name.replace(/[^a-zA-Z0-9._ -]/g, "_").replace(/^\.+/, "").slice(0, 240) || "document";

type DocumentPatch = Partial<Pick<AvowDocumentRow, "draft" | "title" | "claimNumber" | "revision" | "currentVersionId" | "updatedAt">>;
export type AvowListSigningRow = {
  id: string;
  documentId: string;
  versionId: string;
  versionNumber: number;
  status: AvowRequestStatus;
  createdAt: number;
  expiresAt: number;
  completedAt: number | null;
  hasCompleted: boolean;
  hasAudit: boolean;
};
export type AvowCompletedListRow = Pick<AvowListSigningRow, "id" | "documentId" | "versionNumber" | "createdAt" | "completedAt" | "hasCompleted" | "hasAudit"> & {
  avowId: string;
  kind: "total_loss" | "standalone";
  title: string;
  claimNumber: string | null;
  ownerName: string | null;
};
export type AvowTeamListRow = AvowCompletedListRow & { status: AvowRequestStatus; expiresAt: number };
export interface AvowRepository {
  document(id: string, actor: AvowActor, lock?: boolean): Promise<AvowDocumentRow | undefined>;
  /** Unrestricted lookup used ONLY after persisted resource read permission. */
  documentForRead?(id: string, lock?: boolean): Promise<AvowDocumentRow | undefined>;
  /** Bound to the caller's SQL transaction; no separate registry transaction. */
  registerWorkspaceDocument?(documentId: string, ownerUserId: number, folderId?: string): Promise<void>;
  documents(actor: AvowActor, filter: { kind?: "total_loss" | "standalone"; query?: string }): Promise<AvowDocumentRow[]>;
  // Optional for legacy adapters; absence leaves signing metadata unknown.
  listSigningRequests?(ids: string[], actor: AvowActor): Promise<AvowListSigningRow[]>;
  // Optional list-only projection. Absence must never advertise deletion.
  listDraftDeletionEligibility?(ids: string[], actor: AvowActor): Promise<{ documentId: string; canDeleteDraft: boolean }[]>;
  hasSigningRequests?(id: string): Promise<boolean>;
  listCompletedRequests?(filter: { kind?: "total_loss" | "standalone"; query?: string }): Promise<AvowCompletedListRow[]>;
  /** Incoming selector is server-only, never accepted from RPC input. */
  listTeamRequests?(filter: { kind?: "total_loss" | "standalone"; query?: string; incoming?: { email: string; actorId: number } }): Promise<AvowTeamListRow[]>;
  assets(id: string): Promise<AvowAssetRow[]>;
  versions(id: string): Promise<AvowVersionRow[]>;
  events(id: string): Promise<AvowEventRow[]>;
  artifact(id: string): Promise<AvowAssetRow | AvowVersionRow | undefined>;
  insertDocument(row: AvowDocumentRow): Promise<void>;
  insertAssets(rows: AvowAssetRow[]): Promise<void>;
  insertVersion(row: AvowVersionRow): Promise<void>;
  event(row: AvowEventRow): Promise<void>;
  cas(id: string, revision: number, patch: DocumentPatch): Promise<boolean>;
  transaction<T>(fn: (tx: AvowRepository) => Promise<T>): Promise<T>;
}
function mysqlRepository(db: any, inTransaction = false): AvowRepository {
  const fresh = (query: any) => inTransaction ? query.for("update") : query;
  return {
    async document(id, actor, lock) {
      const where = actor.role === "admin" ? eq(avowDocuments.id, id) : and(eq(avowDocuments.id, id), eq(avowDocuments.ownerUserId, actor.id));
      const q = db.select().from(avowDocuments).where(where).limit(1);
      return (await (lock ? q.for("update") : q))[0];
    },
    async documentForRead(id, lock) {
      const q = db.select().from(avowDocuments).where(eq(avowDocuments.id, id)).limit(1);
      return (await (lock ? q.for("update") : q))[0];
    },
    async registerWorkspaceDocument(id, ownerUserId, folderId) {
      const { registerWorkspaceDocument } = await import("./avowWorkspaceAccess");
      await registerWorkspaceDocument(db, id, ownerUserId, folderId);
    },
    async documents(actor, filter) {
      // List remains personal even for admins; direct native-admin access is audited.
      const conditions: (SQL | undefined)[] = [eq(avowDocuments.ownerUserId, actor.id), sql`not exists (select 1 from ${avowWorkspaceDocuments} where ${avowWorkspaceDocuments.documentId} = ${avowDocuments.id})`, sql`not exists (select 1 from ${avowEvents} where ${avowEvents.documentId} = ${avowDocuments.id} and ${avowEvents.type} = 'draft_deleted')`];
      if (filter.kind) conditions.push(eq(avowDocuments.kind, filter.kind));
      if (filter.query) { const term = `%${filter.query.replace(/[\\%_]/g, "\\$&")}%`; conditions.push(or(like(avowDocuments.title, term), like(avowDocuments.claimNumber, term), like(avowDocuments.avowId, term))); }
      return db.select().from(avowDocuments).where(and(...conditions)).orderBy(desc(avowDocuments.updatedAt));
    },
    async listDraftDeletionEligibility(ids, actor) {
      if (!ids.length) return [];
      // Mirror deletable: owner only, no request of ANY owner/status and no
      // deletion tombstone. Generated previews are still unsent drafts; native
      // request creation is the atomic send boundary. Never fetch payloads.
      return db.select({
        documentId: avowDocuments.id,
        canDeleteDraft: sql<boolean>`not exists (select 1 from ${avowSigningRequests} where ${avowSigningRequests.documentId} = ${avowDocuments.id})
          and not exists (select 1 from ${avowEvents} where ${avowEvents.documentId} = ${avowDocuments.id} and ${avowEvents.type} = 'draft_deleted')`.mapWith(Boolean),
      }).from(avowDocuments).where(and(inArray(avowDocuments.id, ids), eq(avowDocuments.ownerUserId, actor.id)));
    },
    async listSigningRequests(ids, actor) {
      if (!ids.length) return [];
      // Do not fetch request snapshots (recipient PII/private source keys) or
      // artifact JSON. Even native admins only enrich their personal LIST scope.
      return db
        .select({
          id: avowSigningRequests.id,
          documentId: avowSigningRequests.documentId,
          versionId: avowSigningRequests.versionId,
          versionNumber:
            sql<number>`cast(json_unquote(json_extract(${avowSigningRequests.snapshot}, '$.source.number')) as unsigned)`.mapWith(
              Number
            ),
          status: avowSigningRequests.status,
          createdAt: avowSigningRequests.createdAt,
          expiresAt: avowSigningRequests.expiresAt,
          completedAt: avowSigningRequests.completedAt,
          hasCompleted:
            sql<boolean>`${avowSigningRequests.completed} is not null`.mapWith(
              Boolean
            ),
          hasAudit:
            sql<boolean>`${avowSigningRequests.audit} is not null`.mapWith(
              Boolean
            ),
        })
        .from(avowSigningRequests)
        .innerJoin(
          avowDocuments,
          eq(avowSigningRequests.documentId, avowDocuments.id)
        )
        .where(
          and(
            inArray(avowSigningRequests.documentId, ids),
            eq(avowDocuments.ownerUserId, actor.id),
            eq(avowSigningRequests.ownerUserId, actor.id)
          )
        )
        .orderBy(
          desc(avowSigningRequests.createdAt),
          desc(avowSigningRequests.id)
        );
    },
    async listCompletedRequests(filter) {
      const { users } = await import("../drizzle/schema");
      // Project scalar frozen metadata only: never fetch snapshots, recipients,
      // source documents, artifact JSON, storage keys or signer capabilities.
      const avowId = sql<string>`json_unquote(json_extract(${avowSigningRequests.snapshot}, '$.avowId'))`;
      const title = sql<string>`json_unquote(json_extract(${avowSigningRequests.snapshot}, '$.title'))`;
      const claimNumber = sql<string | null>`nullif(json_unquote(json_extract(${avowSigningRequests.snapshot}, '$.claimNumber')), 'null')`;
      const conditions: (SQL | undefined)[] = [eq(avowSigningRequests.status, "completed"), sql`not exists (select 1 from ${avowWorkspaceDocuments} where ${avowWorkspaceDocuments.documentId} = ${avowSigningRequests.documentId})`];
      if (filter.kind) conditions.push(eq(avowDocuments.kind, filter.kind));
      if (filter.query) {
        const term = `%${filter.query.replace(/[\\%_]/g, "\\$&")}%`;
        conditions.push(or(like(title, term), like(claimNumber, term), like(avowId, term), like(users.name, term)));
      }
      return db.select({
        id: avowSigningRequests.id,
        documentId: avowSigningRequests.documentId,
        avowId, title, claimNumber,
        kind: avowDocuments.kind,
        ownerName: users.name,
        versionNumber: sql<number>`cast(json_unquote(json_extract(${avowSigningRequests.snapshot}, '$.source.number')) as unsigned)`.mapWith(Number),
        createdAt: avowSigningRequests.createdAt,
        completedAt: avowSigningRequests.completedAt,
        hasCompleted: sql<boolean>`${avowSigningRequests.completed} is not null`.mapWith(Boolean),
        hasAudit: sql<boolean>`${avowSigningRequests.audit} is not null`.mapWith(Boolean),
      }).from(avowSigningRequests)
        .innerJoin(avowDocuments, and(eq(avowSigningRequests.documentId, avowDocuments.id), eq(avowSigningRequests.ownerUserId, avowDocuments.ownerUserId)))
        .leftJoin(users, eq(users.id, avowSigningRequests.ownerUserId))
        .where(and(...conditions))
        .orderBy(desc(avowSigningRequests.completedAt), desc(avowSigningRequests.createdAt), desc(avowSigningRequests.id));
    },
    async listTeamRequests(filter) {
      const { users } = await import("../drizzle/schema");
      const avowId = sql<string>`json_unquote(json_extract(${avowSigningRequests.snapshot}, '$.avowId'))`;
      const title = sql<string>`json_unquote(json_extract(${avowSigningRequests.snapshot}, '$.title'))`;
      const claimNumber = sql<string | null>`nullif(json_unquote(json_extract(${avowSigningRequests.snapshot}, '$.claimNumber')), 'null')`;
      const conditions: (SQL | undefined)[] = [sql`not exists (select 1 from ${avowWorkspaceDocuments} where ${avowWorkspaceDocuments.documentId} = ${avowSigningRequests.documentId})`];
      if (filter.incoming) {
        // Current corrected signer email, not stale frozen recipient identity.
        // EXISTS avoids duplicate rows when the account is addressed twice.
        conditions.push(sql`${avowSigningRequests.ownerUserId} <> ${filter.incoming.actorId}`,
          sql`exists (select 1 from ${avowSigningRecipients}
            where ${avowSigningRecipients.requestId} = ${avowSigningRequests.id}
            and json_unquote(json_extract(${avowSigningRecipients.signer}, '$.role')) = 'signer'
            and lower(trim(json_unquote(json_extract(${avowSigningRecipients.signer}, '$.email')))) = ${filter.incoming.email})`);
      }
      if (filter.kind) conditions.push(eq(avowDocuments.kind, filter.kind));
      if (filter.query) {
        const term = `%${filter.query.replace(/[\\%_]/g, "\\$&")}%`;
        conditions.push(or(like(title, term), like(claimNumber, term), like(avowId, term), like(users.name, term)));
      }
      return db.select({
        id: avowSigningRequests.id, documentId: avowSigningRequests.documentId, avowId, title, claimNumber,
        kind: avowDocuments.kind, ownerName: users.name, status: avowSigningRequests.status,
        versionNumber: sql<number>`cast(json_unquote(json_extract(${avowSigningRequests.snapshot}, '$.source.number')) as unsigned)`.mapWith(Number),
        createdAt: avowSigningRequests.createdAt, expiresAt: avowSigningRequests.expiresAt,
        completedAt: avowSigningRequests.completedAt,
        hasCompleted: sql<boolean>`${avowSigningRequests.completed} is not null`.mapWith(Boolean),
        hasAudit: sql<boolean>`${avowSigningRequests.audit} is not null`.mapWith(Boolean),
      }).from(avowSigningRequests)
        .innerJoin(avowDocuments, and(eq(avowSigningRequests.documentId, avowDocuments.id), eq(avowSigningRequests.ownerUserId, avowDocuments.ownerUserId)))
        .leftJoin(users, eq(users.id, avowSigningRequests.ownerUserId))
        .where(and(...conditions))
        .orderBy(desc(avowSigningRequests.createdAt), desc(avowSigningRequests.id));
    },
    async hasSigningRequests(id) { return (await fresh(db.select({ id: avowSigningRequests.id }).from(avowSigningRequests).where(eq(avowSigningRequests.documentId, id)).limit(1))).length > 0; },
    assets: id => db.select().from(avowAssets).where(eq(avowAssets.documentId, id)).orderBy(asc(avowAssets.createdAt)),
    versions: id => fresh(db.select().from(avowVersions).where(eq(avowVersions.documentId, id)).orderBy(desc(avowVersions.number))),
    events: id => fresh(db.select().from(avowEvents).where(eq(avowEvents.documentId, id)).orderBy(desc(avowEvents.occurredAt))),
    async artifact(id) { return (await db.select().from(avowAssets).where(eq(avowAssets.id, id)).limit(1))[0] ?? (await db.select().from(avowVersions).where(eq(avowVersions.id, id)).limit(1))[0]; },
    async insertDocument(row) { await db.insert(avowDocuments).values(row); },
    async insertAssets(rows) { if (rows.length) await db.insert(avowAssets).values(rows); },
    async insertVersion(row) { await db.insert(avowVersions).values(row); },
    async event(row) { await db.insert(avowEvents).values(row); },
    async cas(id, revision, patch) { const result = await db.update(avowDocuments).set(patch).where(and(eq(avowDocuments.id, id), eq(avowDocuments.revision, revision))); return Number(result[0]?.affectedRows) === 1; },
    // Use TiDB/MySQL-supported defaults, never request SERIALIZABLE.
    transaction: fn => db.transaction((tx: any) => fn(mysqlRepository(tx, true))),
  };
}
export type RenderedPacket = { bytes: Uint8Array; pages: number; suggestedFields: Omit<AvowField, "id" | "recipientId">[] };
export type RenderAttachments = Partial<Record<AttachmentSlot, { filename: string; mimeType: string; bytes: Uint8Array }[]>>;
export interface AvowDependencies {
  repository(): Promise<AvowRepository>;
  permissions?: AvowPermissionPolicy;
  put(key: string, bytes: Buffer, mime: string): Promise<{ key: string }>;
  read(key: string, maximum: number): Promise<Buffer>;
  secret(): string;
  render(draft: NonNullable<AvowDraft["tl"]>, attachments: RenderAttachments): Promise<RenderedPacket>;
  now(): number;
  id(): string;
}
const defaults: AvowDependencies = {
  async repository() { const { getDb } = await import("./db"); const db = await getDb(); if (!db) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "AvowPrint database is unavailable. Preview workspace requires its reviewed migration." }); return mysqlRepository(db); },
  async put(key, bytes, mime) { const { storagePut } = await import("./storage"); return storagePut(key, bytes, mime); },
  async read(key, maximum) {
    if (!key.startsWith(AVOW_PRIVATE_PREFIX)) throw new Error("Invalid private namespace");
    const { storageGetSignedUrl } = await import("./storage");
    const url = await storageGetSignedUrl(key);
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 30_000);
    try { return await readBoundedResponse(await fetch(url, { redirect: "error", signal: controller.signal }), maximum); }
    finally { clearTimeout(timer); }
  },
  secret: () => process.env.JWT_SECRET ?? "",
  async render(draft, attachments) { const { renderTotalLossPacket } = await import("./tlSettlementPdf"); return renderTotalLossPacket(draft, attachments); },
  now: Date.now,
  id: randomUUID,
};
const artifactUrl = (id: string) => `/api/avowprint/artifacts/${encodeURIComponent(id)}`;
/** This proof is never accepted from draft/save/generate input or backfilled for history. */
export function hasValidTLFieldCheckpoint(source: AvowVersionRow): boolean {
  const checkpoint = source.manifest.tlFieldCheckpoint;
  return source.manifest.kind === "total_loss" && !!source.manifest.draft.tl &&
    !!checkpoint && typeof checkpoint === "object" && !Array.isArray(checkpoint) &&
    checkpoint.version === 1 && checkpoint.versionId === source.id &&
    /^[a-f0-9]{64}$/.test(checkpoint.sha256) && checkpoint.sha256 === source.sha256 &&
    Number.isSafeInteger(checkpoint.sourceRevision) && checkpoint.sourceRevision > 0 &&
    checkpoint.sourceRevision === source.manifest.sourceRevision && checkpoint.sourceRevision === source.revision - 1 &&
    Number.isSafeInteger(checkpoint.confirmedByUserId) && checkpoint.confirmedByUserId > 0 &&
    checkpoint.confirmedByUserId === source.createdByUserId &&
    Number.isFinite(checkpoint.confirmedAt) && checkpoint.confirmedAt > 0 && checkpoint.confirmedAt === source.createdAt;
}
function versionDto(v: AvowVersionRow): AvowVersion {
  return { id: v.id, number: v.number, sha256: v.sha256, size: v.size, pages: v.pages, filename: v.filename, url: artifactUrl(v.id), revision: v.revision, createdAt: v.createdAt, build: v.manifest.build, suggestedFields: v.manifest.suggestedFields ?? [], ...(hasValidTLFieldCheckpoint(v) ? { tlFieldCheckpoint: clone(v.manifest.tlFieldCheckpoint!) } : {}) };
}
function summary(d: AvowDocumentRow): AvowSummary & { status: AvowDocument["status"] } {
  return { id: d.id, avowId: d.avowId, kind: d.kind, title: d.title, claimNumber: d.claimNumber, revision: d.revision, status: d.currentVersionId ? "preview_ready" : "draft", createdAt: d.createdAt, updatedAt: d.updatedAt };
}
export function validateSelection(doc: AvowDocumentRow, draft: AvowDraft, assets: AvowAssetRow[]): AvowAssetRow[] {
  if ((doc.kind === "total_loss") !== (draft.tl !== null)) bad("Total-loss files require a TL draft; standalone documents must not contain one.");
  if (Buffer.byteLength(JSON.stringify(draft)) > 2 * 1024 * 1024) bad("Draft exceeds the 2 MB metadata limit.");
  if ((draft.composition || draft.workflow) && doc.kind !== "standalone") bad("Written covers and company workflows are available for standalone documents only. Total Loss uses its existing packet forms.");
  if (draft.tl) {
    const errors = validateTLTitleReturnLabelSelection(draft.tl, draft.attachments.document.length);
    if (errors.length) bad(errors.join(" "));
  }
  const selected: AvowAssetRow[] = []; const seen = new Set<string>();
  for (const [slot, ids] of Object.entries(draft.attachments)) {
    // Retain cached IDs/originals, but an inactive POA is not a packet source.
    // Skip before dereferencing IDs, metadata, bytes or manifest inclusion.
    if (draft.tl && slot === "poa" && !isTLPoaRequired(draft.tl)) continue;
    if (ids.length && doc.kind === "standalone" && slot !== "document") bad("Attachment slot is not available for this document kind.");
    for (const id of ids) {
      const asset = assets.find(a => a.id === id && a.documentId === doc.id && a.slot === slot);
      if (!asset || seen.has(id)) bad("Every selected attachment must belong to this document and slot, without duplicates.");
      if (draft.tl && slot === "document" && (asset!.mimeType !== "application/pdf" || !Number.isSafeInteger(asset!.pages) || asset!.pages < 1 || asset!.pages > MAX_PAGES || !Number.isSafeInteger(asset!.size) || asset!.size < 1 || asset!.size > MAX_FILE_BYTES)) bad("The return shipping label must be one validated PDF within the 50-MB / 250-page source limits.");
      seen.add(id); selected.push(asset!);
    }
    if (draft.tl && ["ccc", "license", "registration", "title"].includes(slot) && ids.length && draft.tl.unavailable[slot as keyof typeof draft.tl.unavailable].trim()) bad("A slot cannot have both selected files and an unavailable note.");
  }
  if (draft.workflow) {
    const structural = validateWorkflowAttachments({ ...draft.workflow, steps: draft.workflow.steps.map(step => ({ ...step, required: false })) }, draft.attachments.document);
    if (structural.length) bad(structural.join(" "));
  }
  const recipientIds = new Set(draft.recipients.map(r => r.id));
  if (recipientIds.size !== draft.recipients.length || new Set(draft.fields.map(f => f.id)).size !== draft.fields.length) bad("Recipient and field IDs must be unique.");
  if (draft.fields.some(f => !draft.recipients.some(r => r.id === f.recipientId && r.role === "signer"))) bad("Every field must belong to a signing recipient.");
  return selected;
}

export function createAvowPrintService(overrides: Partial<AvowDependencies> = {}) {
  const deps = { ...defaults, ...overrides };
  const permissions = overrides.permissions ?? (overrides.repository ? undefined : nativeAvowPermissionPolicy);
  function event(doc: AvowDocumentRow, actor: AvowActor, type: string, description: string): AvowEventRow {
    return { id: deps.id(), documentId: doc.id, type, description, actorUserId: actor.id, actorName: actor.name?.slice(0, 256) ?? null, occurredAt: deps.now() };
  }
  async function owned(repo: AvowRepository, id: string, actor: AvowActor, lock = false, mode: "read" | "write" = "write") {
    // A lock-stage call repeats current grant checks after slow upload/render work.
    await permissions?.resource(actor, id, mode);
    const company = !!permissions && await permissions.scope(id);
    const doc = mode === "read" && permissions && repo.documentForRead
      ? await repo.documentForRead(id, lock) : await repo.document(id, actor, lock);
    await permissions?.resource(actor, id, mode);
    if (company) {
      if (!doc || (mode === "write" && doc.ownerUserId !== actor.id)) missing();
    } else assertDocumentAccess(actor, doc);
    if ((await repo.events(id)).some(e => e.type === "draft_deleted")) missing();
    // TL is never a workspace-only product, including any malformed registry row.
    if (doc!.kind === "total_loss") await assertAvowApplicationAccess(permissions, actor, "claims");
    return doc!;
  }
  async function standaloneSourceFormats(doc: AvowDocumentRow, actor: AvowActor) {
    // Called only after native resource/owner/revision checks. Missing policy
    // cannot establish non-company scope; caller workspace flags grant nothing.
    if (!permissions || doc.kind !== "standalone") return { docx: false, word: false, images: false };
    const company = await permissions.scope(doc.id);
    if (company) {
      const verified = actor.avowGoogleVerified === true;
      return { docx: verified, word: verified, images: verified };
    }
    // Never fall back to Claims for a persisted company document or a Google
    // workspace principal. Native Claims admission and resource policy are both
    // required, even for injected repositories with permissive resource hooks.
    const claims = actor.avowGoogleVerified !== true && (await permissions.applications(actor)).claimsDesk;
    return { docx: claims, word: claims, images: false };
  }
  async function deletable(repo: AvowRepository, doc: AvowDocumentRow, actor: AvowActor) {
    if (doc.ownerUserId !== actor.id || !repo.hasSigningRequests) return false;
    // Any native request protects the file, including failed or uncertain
    // invitation delivery. Preview generation alone never crosses that boundary.
    return !await repo.hasSigningRequests(doc.id) && !(await repo.events(doc.id)).some(e => e.type === "draft_deleted");
  }
  async function detail(repo: AvowRepository, doc: AvowDocumentRow, actor?: AvowActor): Promise<AvowDocument & { ownerUserId: number; readOnly: boolean; canWrite: boolean }> {
    // Independent metadata may overlap, but authorization still runs after ALL
    // reads. No result or private artifact bytes are released by this batching.
    const [assets, versions, company, noSigningRequests] = await Promise.all([
      repo.assets(doc.id),
      repo.versions(doc.id),
      permissions ? permissions.scope(doc.id) : false,
      actor && doc.ownerUserId === actor.id && repo.hasSigningRequests
        // This optional UI hint must not hide a confirmed mutation. Unknown
        // signing history never grants deletion; deleteDraft still checks under
        // its native lock. Required metadata and the final ACL fence still fail.
        ? repo.hasSigningRequests(doc.id).then(exists => !exists).catch(() => false) : false,
    ]);
    // Keep the deletion-history read AFTER eligibility, as before. Reuse that
    // same current history for the returned DTO instead of loading it twice.
    // deleteDraft itself still uses deletable() under its native document lock.
    const events = await repo.events(doc.id);
    const dtoVersions = versions.map(versionDto);
    const canDeleteDraft = noSigningRequests && !events.some(e => e.type === "draft_deleted");
    // Recheck after every async metadata read, not before eligibility/history.
    if (actor) await permissions?.resource(actor, doc.id, "read");
    const canWrite = !!actor && (doc.ownerUserId === actor.id || (!company && actor.role === "admin"));
    return { ...summary(doc), ownerUserId: doc.ownerUserId, readOnly: !canWrite, canWrite, canDeleteDraft, draft: clone(doc.draft), assets: assets.map(a => ({ id: a.id, slot: a.slot, filename: a.filename, mimeType: a.mimeType, size: a.size, pages: a.pages, sha256: a.sha256, url: artifactUrl(a.id), createdAt: a.createdAt })), versions: dtoVersions, currentVersion: dtoVersions.find(v => v.id === doc.currentVersionId) ?? null, events: events.map(e => ({ id: e.id, type: e.type, description: e.description, occurredAt: e.occurredAt, actorName: e.actorName })) };
  }
  async function writeBytes(id: string, bytes: Buffer) {
    const container = encryptAvowBytes(bytes, id, deps.secret());
    try {
      const stored = await deps.put(`${AVOW_PRIVATE_PREFIX}${id}.avowenc`, container, "application/octet-stream");
      if (!stored.key.startsWith(AVOW_PRIVATE_PREFIX)) throw new Error("Private storage namespace mismatch");
      return stored.key;
    } catch {
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The private artifact could not be stored. No draft or version was replaced." });
    }
  }
  async function readBytes(artifact: AvowAssetRow | AvowVersionRow) {
    if (artifact.size <= 0 || artifact.size > MAX_ARTIFACT_BYTES) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Artifact size is invalid." });
    try { const bytes = await deps.read(artifact.storageKey, artifact.size + 36); return decryptAvowBytes(bytes, artifact.id, deps.secret(), artifact.sha256, artifact.size); }
    catch { throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Private artifact retrieval or integrity verification failed." }); }
  }
  return {
    readiness(context: AvowContext) { const actor = assertAvowActor(context); return permissions ? assertAvowApplicationAccess(permissions, actor).then(() => signingReadiness) : signingReadiness; },
    async authorize(context: AvowContext, id: string) { const actor = assertAvowActor(context); const repo = await deps.repository(); await owned(repo, id, actor); },
    async list(
      context: AvowContext,
      filter: { kind?: "total_loss" | "standalone"; query?: string; scope?: AvowLibraryScope } = {}
    ): Promise<AvowSummary[]> {
      const actor = assertAvowActor(context);
      await assertAvowApplicationAccess(permissions, actor, "claims");
      const repo = await deps.repository();
      const sentSummary = (row: AvowTeamListRow): AvowSummary => ({
        id: row.id, avowId: row.avowId, kind: row.kind, title: row.title,
        claimNumber: row.claimNumber, revision: 0,
        status: row.status === "completed" ? "completed" : "preview_ready",
        viewOnly: true, ownerName: row.ownerName?.trim() || "Handler",
        createdAt: row.createdAt, updatedAt: row.completedAt ?? row.createdAt,
        signing: {
          // Finalization retains valid signatures and may finish after expiry.
          // It stays pending, never completed without the retained completion.
          awaitingSignatures: row.status === "completing" || (row.status === "active" && row.expiresAt > deps.now()),
          latestRequest: { id: row.id, versionNumber: row.versionNumber, status: row.status, createdAt: row.createdAt, expiresAt: row.expiresAt, isCurrentVersion: false },
          ...(row.status === "completed" ? { latestCompleted: {
            id: row.id, versionNumber: row.versionNumber,
            ...(row.completedAt != null ? { completedAt: row.completedAt } : {}),
            ...(row.hasCompleted ? { completedUrl: `/api/avowprint/requests/${encodeURIComponent(row.id)}/completed` } : {}),
            ...(row.hasAudit ? { auditUrl: `/api/avowprint/requests/${encodeURIComponent(row.id)}/audit` } : {}),
          } } : {}),
        },
      });
      if (filter.scope === "team_files") {
        if (!repo.listTeamRequests) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Team files are unavailable. Retry when the library connection is ready." });
        const rows = await repo.listTeamRequests({ kind: filter.kind, query: filter.query });
        await assertAvowApplicationAccess(permissions, actor, "claims");
        return rows.map(sentSummary);
      }
      if (filter.scope === "team_completed") {
        if (!repo.listCompletedRequests) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Team completed files are unavailable. Retry when the library connection is ready." });
        const rows = await repo.listCompletedRequests({ kind: filter.kind, query: filter.query });
        await assertAvowApplicationAccess(permissions, actor, "claims");
        // One read-only row per immutable completion, not just the most recent
        // request or current draft. Request IDs cannot open editable documents.
        return rows.map(row => ({
          id: row.id, avowId: row.avowId, kind: row.kind, title: row.title,
          claimNumber: row.claimNumber, revision: 0, status: "completed" as const,
          viewOnly: true as const, ownerName: row.ownerName?.trim() || "Handler",
          createdAt: row.createdAt, updatedAt: row.completedAt ?? row.createdAt,
          signing: { awaitingSignatures: false, latestCompleted: {
            id: row.id, versionNumber: row.versionNumber,
            ...(row.completedAt != null ? { completedAt: row.completedAt } : {}),
            ...(row.hasCompleted ? { completedUrl: `/api/avowprint/requests/${encodeURIComponent(row.id)}/completed` } : {}),
            ...(row.hasAudit ? { auditUrl: `/api/avowprint/requests/${encodeURIComponent(row.id)}/audit` } : {}),
          } },
        }));
      }
      const docs = await repo.documents(actor, filter);
      await assertAvowApplicationAccess(permissions, actor, "claims");
      const email = actor.email?.trim().toLowerCase();
      const canReadIncoming = !!permissions && actor.avowGoogleVerified !== true &&
        z.string().email().max(320).safeParse(email).success;
      const incoming = canReadIncoming && repo.listTeamRequests
        ? await repo.listTeamRequests({ kind: filter.kind, query: filter.query, incoming: { email: email!, actorId: actor.id } }) : [];
      await assertAvowApplicationAccess(permissions, actor, "claims");
      // Deduplicate incoming request rows and any owned-document overlap; incoming
      // requests are never fed to document detail or draft deletion eligibility.
      const ownedIds = new Set(docs.map(doc => doc.id));
      const seenIncoming = new Set<string>();
      const incomingSummaries = incoming.filter(row => {
        if (ownedIds.has(row.documentId) || seenIncoming.has(row.id)) return false;
        seenIncoming.add(row.id); return true;
      }).map(sentSummary);
      if (!docs.length) return incomingSummaries;
      const ids = docs.map(d => d.id);
      const [eligibility, rows] = await Promise.all([
        repo.listDraftDeletionEligibility && repo.hasSigningRequests
          ? repo.listDraftDeletionEligibility(ids, actor) : [],
        repo.listSigningRequests ? repo.listSigningRequests(ids, actor) : [],
      ]);
      const canDelete = new Map(eligibility.map(row => [row.documentId, row.canDeleteDraft]));
      const personalSummary = (doc: AvowDocumentRow) => ({
        ...summary(doc),
        canDeleteDraft: doc.ownerUserId === actor.id && canDelete.get(doc.id) === true,
      });
      if (!repo.listSigningRequests) return [...docs.map(personalSummary), ...incomingSummaries];
      const byDocument = new Map<string, AvowListSigningRow[]>();
      for (const row of rows) {
        const group = byDocument.get(row.documentId) ?? [];
        group.push(row);
        byDocument.set(row.documentId, group);
      }
      const now = deps.now();
      const personal = docs.map(doc => {
        const history = (byDocument.get(doc.id) ?? []).sort(
          (a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id)
        );
        const latest = history[0];
        // Completion is independent of the most recent request/current preview:
        // later edits, declines and voids must never hide an older signed packet.
        const completed = history
          .filter(r => r.status === "completed")
          .sort(
            (a, b) =>
              (b.completedAt ?? b.createdAt) - (a.completedAt ?? a.createdAt) ||
              b.createdAt - a.createdAt ||
              b.id.localeCompare(a.id)
          )[0];
        return {
          ...personalSummary(doc),
          signing: {
            awaitingSignatures: history.some(
              r => r.status === "completing" || (r.status === "active" && r.expiresAt > now)
            ),
            ...(latest
              ? {
                  latestRequest: {
                    id: latest.id,
                    versionNumber: latest.versionNumber,
                    status: latest.status,
                    createdAt: latest.createdAt,
                    expiresAt: latest.expiresAt,
                    isCurrentVersion: latest.versionId === doc.currentVersionId,
                  },
                }
              : {}),
            ...(completed
              ? {
                  latestCompleted: {
                    id: completed.id,
                    versionNumber: completed.versionNumber,
                    ...(completed.completedAt != null
                      ? { completedAt: completed.completedAt }
                      : {}),
                    ...(completed.hasCompleted
                      ? {
                          completedUrl: `/api/avowprint/requests/${encodeURIComponent(completed.id)}/completed`,
                        }
                      : {}),
                    ...(completed.hasAudit
                      ? {
                          auditUrl: `/api/avowprint/requests/${encodeURIComponent(completed.id)}/audit`,
                        }
                      : {}),
                  },
                }
              : {}),
          },
        };
      });
      return incomingSummaries.length
        ? [...personal, ...incomingSummaries].sort((a, b) => b.updatedAt - a.updatedAt || b.id.localeCompare(a.id))
        : personal;
    },
    async create(context: AvowContext, input: { kind: "total_loss" | "standalone"; title?: string; claimNumber?: string; composition?: AvowDraft["composition"]; workflow?: AvowDraft["workflow"]; recipients?: AvowDraft["recipients"]; routing?: AvowDraft["routing"] }) {
      const actor = assertAvowActor(context);
      if (context.workspace && input.kind !== "standalone") bad("Company workspace creation supports standalone documents only.");
      if ((input.composition || input.workflow) && input.kind !== "standalone") bad("Written document text and company workflows are available for standalone files only.");
      await assertAvowApplicationAccess(permissions, actor, context.workspace ? "workspace" : "claims");
      const repo = await deps.repository(); const id = deps.id(); const now = deps.now();
      const tl = input.kind === "total_loss" ? initialTLDraft() : null; if (tl) tl.claimNumber = input.claimNumber?.trim() ?? "";
      const initialDraft = workspaceDraftSchema.parse({ tl, recipients: input.recipients ?? [], fields: [], routing: input.routing ?? "sequential", attachments: emptyAttachments(), ...(input.composition ? { composition: input.composition } : {}), ...(input.workflow ? { workflow: input.workflow } : {}) });
      const doc: AvowDocumentRow = { id, avowId: `AVOW-${id.toUpperCase()}`, ownerUserId: actor.id, kind: input.kind, title: input.title?.trim() || (tl ? "Total Loss Settlement" : "Untitled document"), claimNumber: input.claimNumber?.trim() || null, revision: 1, draft: initialDraft, currentVersionId: null, createdAt: now, updatedAt: now };
      await repo.transaction(async tx => {
        if (context.workspace && !tx.registerWorkspaceDocument) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Atomic company file registration is unavailable. No document was created." });
        // Revalidate active creation grant under the native transaction.
        await assertAvowApplicationAccess(permissions, actor, context.workspace ? "workspace" : "claims");
        await tx.insertDocument(doc);
        if (context.workspace) {
          if (context.workspaceFolderId) await tx.registerWorkspaceDocument!(doc.id, actor.id, context.workspaceFolderId);
          else await tx.registerWorkspaceDocument!(doc.id, actor.id);
        }
        await tx.event(event(doc, actor, "created", context.workspace ? "Company workspace file created. Visibility follows its confidentiality setting; only the creator may modify it." : "Local user-owned file created. Claim references are metadata only; no claim lookup or signing occurred."));
      });
      return detail(repo, doc, actor);
    },
    async get(context: AvowContext, input: { id: string }) { const actor = assertAvowActor(context); const repo = await deps.repository(); const doc = await owned(repo, input.id, actor, false, "read"); if (doc.ownerUserId !== actor.id) {
        const company = !!permissions && await permissions.scope(doc.id);
        await repo.event(event(doc, actor, company ? "workspace_access" : "admin_access", company ? "Active company workspace member accessed a shared document read only." : "Native administrator accessed another user's local document."));
      } return detail(repo, doc, actor); },
    async deleteDraft(context: AvowContext, input: { id: string; revision: number }) {
      const actor = assertAvowActor(context); const repo = await deps.repository();
      return repo.transaction(async tx => {
        // Same document lock as save/upload/generate/native send. A deletion is a
        // retained audit tombstone, never a SQL DELETE or storage cleanup.
        await permissions?.resource(actor, input.id, "write");
        const doc = await tx.document(input.id, actor, true);
        await permissions?.resource(actor, input.id, "write");
        if (!doc || doc.ownerUserId !== actor.id) return missing();
        if (doc.kind === "total_loss") await assertAvowApplicationAccess(permissions, actor, "claims");
        if ((await tx.events(doc.id)).some(e => e.type === "draft_deleted")) return { id: doc.id, deleted: true as const };
        assertRevision(doc, input.revision);
        if (!await deletable(tx, doc, actor)) throw new TRPCError({ code: "CONFLICT", message: "Only your never-sent draft can be deleted. Files with any signing request or attempted invitation delivery must be retained." });
        if (!await tx.cas(doc.id, input.revision, { revision: doc.revision + 1, updatedAt: deps.now() })) conflict();
        await tx.event(event(doc, actor, "draft_deleted", "Owner deleted a never-sent draft from the workspace. Draft metadata, uploaded originals, generated previews and audit history are retained privately; no storage objects were removed."));
        return { id: doc.id, deleted: true as const };
      });
    },
    async save(context: AvowContext, input: { id: string; revision: number; draft: AvowDraft; title?: string; claimNumber?: string | null }) {
      const actor = assertAvowActor(context); const parsed = workspaceDraftSchema.safeParse(input.draft);
      if (!parsed.success) return bad(avowDraftValidationMessage(parsed.error));
      const draft = parsed.data; const repo = await deps.repository();
      const doc = await repo.transaction(async tx => {
        const current = await owned(tx, input.id, actor, true); assertRevision(current, input.revision); validateSelection(current, draft, await tx.assets(current.id));
        const patch: DocumentPatch = { draft: clone(draft), revision: current.revision + 1, currentVersionId: null, updatedAt: deps.now(), claimNumber: draft.tl ? draft.tl.claimNumber.trim() || null : input.claimNumber === undefined ? current.claimNumber : input.claimNumber?.trim() || null };
        if (input.title !== undefined) patch.title = input.title.trim() || (current.kind === "total_loss" ? "Total Loss Settlement" : "Untitled document");
        if (!await tx.cas(current.id, input.revision, patch)) conflict();
        await tx.event(event(current, actor, "draft_saved", "Draft and signing configuration saved; previous frozen PDF is no longer current.")); return { ...current, ...patch } as AvowDocumentRow;
      }); return detail(repo, doc, actor);
    },
    async upload(context: AvowContext, input: { id: string; revision: number; slot: AttachmentSlot; files: { filename: string; bytes: Buffer }[]; append?: boolean }) {
      const actor = assertAvowActor(context); const repo = await deps.repository(); const originalDoc = await owned(repo, input.id, actor); assertRevision(originalDoc, input.revision);
      if (!input.files.length || input.files.length > 20 || input.files.reduce((n, f) => n + f.bytes.length, 0) > MAX_UPLOAD_BYTES) bad("Upload 1–20 files, no more than 100 MB combined.");
      if (input.append !== undefined && typeof input.append !== "boolean") bad("Choose whether to append document sources using true or false.");
      if (input.append !== undefined && input.slot !== "document") bad("Appending is available for document sources only.");
      if (input.slot === "poa" && input.files.length !== 1) bad("This slot accepts exactly one PDF.");
      if (originalDoc.kind === "standalone" && input.slot !== "document") bad("Attachment slot is not available for this document kind.");
      if (originalDoc.kind === "total_loss" && input.slot === "document") {
        if (!originalDoc.draft.tl) bad("Total-loss files require a TL draft.");
        const count = (input.append === true ? originalDoc.draft.attachments.document.length : 0) + input.files.length;
        const errors = validateTLTitleReturnLabelSelection(originalDoc.draft.tl!, count);
        if (errors.length) bad(errors.join(" "));
      }
      const formats = input.slot === "document" ? await standaloneSourceFormats(originalDoc, actor) : { docx: false, word: false, images: false };
      const selectedCount = input.append === true ? originalDoc.draft.attachments.document.length : 0;
      if (input.slot === "document" && selectedCount + input.files.length > 20) bad(`A signing document can contain at most 20 selected ${formats.docx || formats.images ? "source files" : "PDFs"}. Remove a source before adding more.`);
      // Validate the entire request before storing anything; retained originals are
      // normalized only for rendering so source provenance is preserved.
      // Admit sequentially so one valid 20-file request cannot exhaust the
      // converter's bounded queue before reaching the storage/transaction phase.
      type UploadInfo = Awaited<ReturnType<typeof inspectUpload>> | Awaited<ReturnType<typeof inspectWorkspaceDocx>> | Awaited<ReturnType<typeof inspectWorkspaceImage>>;
      const inspected: { file: (typeof input.files)[number]; info: UploadInfo }[] = [];
      for (const f of input.files) {
        let info: UploadInfo;
        if (f.bytes.subarray(0, 5).toString("ascii") === "%PDF-") info = await inspectUpload(f.bytes, input.slot);
        else if (formats.docx && f.bytes.subarray(0, 4).equals(Buffer.from([80, 75, 3, 4]))) info = await inspectWorkspaceDocx(f.bytes);
        else if (formats.word && isLegacyWord(f.bytes)) info = await inspectWorkspaceWord(f.bytes);
        else if (formats.images) info = await inspectWorkspaceImage(f.bytes);
        else info = await inspectUpload(f.bytes, input.slot);
        inspected.push({ file: f, info });
      }
      const rows: AvowAssetRow[] = [];
      for (const { file, info } of inspected) { const id = deps.id(); rows.push({ id, documentId: originalDoc.id, slot: input.slot, filename: safeFilename(file.filename), ...info, size: file.bytes.length, sha256: sha256(file.bytes), storageKey: await writeBytes(id, file.bytes), createdByUserId: actor.id, createdAt: deps.now() }); }
      const doc = await repo.transaction(async tx => {
        const current = await owned(tx, input.id, actor, true); assertRevision(current, input.revision);
        const draft = clone(current.draft);
        draft.attachments[input.slot] = [...(input.append === true ? draft.attachments.document : []), ...rows.map(a => a.id)];
        if (draft.attachments[input.slot].length > 20) bad(`A document can contain at most 20 selected ${formats.docx || formats.images ? "source files" : "PDFs"}.`);
        if (input.slot === "document" && draft.workflow) for (const step of draft.workflow.steps) step.assetIds = step.assetIds.filter(id => draft.attachments.document.includes(id));
        if (draft.tl && ["ccc", "license", "registration", "title"].includes(input.slot)) draft.tl.unavailable[input.slot as keyof typeof draft.tl.unavailable] = "";
        if (current.kind === "total_loss" && input.slot === "document") validateSelection(current, draft, [...await tx.assets(current.id), ...rows]);
        const patch: DocumentPatch = { draft, currentVersionId: null, revision: current.revision + 1, updatedAt: deps.now() };
        if (!await tx.cas(current.id, input.revision, patch)) conflict(); await tx.insertAssets(rows);
        await tx.event(event(current, actor, "assets_uploaded", `${rows.length} original file(s) retained in ${input.slot}; only that slot's selection ${input.append === true ? "appended" : "replaced"}. No signing occurred.`)); return { ...current, ...patch } as AvowDocumentRow;
      }); return detail(repo, doc, actor);
    },
    async generate(context: AvowContext, input: { id: string; revision: number; finalizeFields?: boolean }) {
      const actor = assertAvowActor(context); const repo = await deps.repository(); const source = await owned(repo, input.id, actor); assertRevision(source, input.revision);
      if (input.finalizeFields !== undefined && typeof input.finalizeFields !== "boolean") bad("Choose whether to finalize fields using true or false.");
      const parsed = workspaceDraftSchema.safeParse(source.draft);
      if (!parsed.success) return bad(avowDraftValidationMessage(parsed.error));
      const draft = parsed.data; const selected = validateSelection(source, draft, await repo.assets(source.id));
      let rendered: RenderedPacket;
      if (source.kind === "standalone") {
        const missing = validateWorkflowAttachments(draft.workflow, draft.attachments.document);
        if (missing.length) bad(`${missing.join(" ")} Complete the workflow attachment steps before generating; no frozen version was replaced.`);
        const formats = await standaloneSourceFormats(source, actor);
        // Reject every ineligible retained source before reading even an earlier
        // PDF in a mixed packet; missing policy must not release original bytes.
        for (const asset of selected) {
          if (asset.slot !== "document") bad("Document sources must belong to this document.");
          if (asset.mimeType !== "application/pdf" &&
              !(formats.docx && asset.mimeType === WORKSPACE_DOCX_MIME) &&
              !(formats.word && asset.mimeType === WORKSPACE_DOC_MIME) &&
              !(formats.images && ["image/png", "image/jpeg"].includes(asset.mimeType) && asset.pages === 1))
            bad("Document sources must be PDFs, authorized Claims or verified company Word originals, or verified company PNG/JPEG originals.");
        }
        let cover: RenderedPacket | undefined;
        if (draft.composition) {
          const { renderWorkspaceComposition } = await import("./avowWorkspaceComposition");
          try { cover = await renderWorkspaceComposition(source.title, draft.composition); }
          catch (error) {
            if (error instanceof TRPCError) throw error;
            const detail = error instanceof Error && /character|text|blank|exceeds|too large|unsupported|cannot fit/i.test(error.message) && !/https?:\/\//i.test(error.message) ? `${error.message.slice(0, 500)} ` : "";
            return bad(`${detail}The written document could not be rendered. Review its text; no frozen version was replaced.`);
          }
        }
        const parts = [];
        for (const asset of selected) {
          if (asset.slot !== "document") bad("Document sources must belong to this document.");
          if (asset.mimeType === "application/pdf") {
            // Single static PDF without a cover still returns these exact bytes.
            parts.push({ filename: asset.filename, bytes: await readBytes(asset), pages: asset.pages });
          } else if (formats.images && ["image/png", "image/jpeg"].includes(asset.mimeType) && asset.pages === 1) {
            const normalized = await workspaceImagePdf(await readBytes(asset), asset.mimeType);
            parts.push({ filename: asset.filename, ...normalized });
          } else if (formats.docx && asset.mimeType === WORKSPACE_DOCX_MIME) {
            const normalized = await workspaceDocxPdf(await readBytes(asset), asset.mimeType);
            if (normalized.pages !== asset.pages) bad("The Word conversion page count changed. Upload the original again and review a fresh PDF; no frozen version was replaced.");
            parts.push({ filename: asset.filename, ...normalized });
          } else if (formats.word && asset.mimeType === WORKSPACE_DOC_MIME) {
            const normalized = await workspaceWordPdf(await readBytes(asset), asset.mimeType);
            if (normalized.pages !== asset.pages) bad("The Word conversion page count changed. Upload the original again and review a fresh PDF; no frozen version was replaced.");
            parts.push({ filename: asset.filename, ...normalized });
          } else bad("Document sources are not authorized for conversion.");
        }
        rendered = await assembleWorkspacePacket(parts, cover);
      } else {
        const errors = [...validateTLDraft(draft.tl!), ...tlPacketStateReviewIssues(draft.tl!)]; if (errors.length) bad(errors.join(" "));
        for (const slot of ["ccc", "license", "registration", "title"] as const) if (!draft.attachments[slot].length && !draft.tl!.unavailable[slot].trim()) bad(`Upload ${slot} files or enter a reviewed unavailable note.`);
        const attachments: RenderAttachments = {};
        for (const asset of selected) {
          const original = await readBytes(asset);
          if (asset.slot === "document") {
            // Recheck actual original bytes BEFORE generic image normalization.
            const admitted = await inspectUpload(original, "document");
            if (admitted.mimeType !== "application/pdf" || admitted.pages !== asset.pages) bad("The selected return shipping-label PDF does not match its retained admission metadata. Upload it again; no frozen version was replaced.");
          }
          const normalized = await normalizeAttachment(original, asset.mimeType);
          (attachments[asset.slot] ??= []).push({ filename: asset.filename, ...normalized });
        }
        // Rendering and storage deliberately occur outside the transaction/lock.
        try {
          rendered = await deps.render(draft.tl!, attachments);
          rendered.bytes = await freezeTLFormAppearances(rendered.bytes);
          if (rendered.bytes.length > 18 * 1024 * 1024) throw new Error("The finished total-loss packet exceeds 18 MiB. Reduce attachment size without removing required evidence.");
        }
        catch (error) {
          const detail = error instanceof Error && /cannot fit|does not support character|exceeds|requires|must be|cannot have|cannot be relabeled|unsupported|too large/i.test(error.message) && !/https?:\/\//i.test(error.message) ? `${error.message.slice(0, 900)} ` : "";
          throw new TRPCError({ code: "BAD_REQUEST", message: `${detail}The total-loss packet could not be rendered. Review the required draft fields and attachments; no frozen version was replaced.` });
        }
      }
      const bytes = Buffer.from(rendered.bytes);
      if (!bytes.length || bytes.length > MAX_ARTIFACT_BYTES || rendered.pages < 1 || rendered.pages > MAX_PAGES) bad("Generated PDF exceeds the 250-page / 150 MB packet limit.");
      try { const pdf = await PDFDocument.load(bytes, { updateMetadata: false }); if (pdf.isEncrypted || pdf.getPageCount() !== rendered.pages) throw new Error("invalid PDF"); }
      catch { return bad("The generated PDF could not be validated."); }
      if (draft.fields.some(f => f.page > rendered.pages)) bad("A configured signing field is outside the generated PDF.");
      const finalizeTL = source.kind === "total_loss" && input.finalizeFields === true;
      if (finalizeTL) {
        // Compare the exact saved configuration to THIS render, never an earlier
        // preview's suggestions or a browser's declaration of readiness.
        const errors = [...validateSigningFields(draft.recipients, draft.fields, rendered.pages), ...validateTLRequiredSigning(draft, rendered.suggestedFields, rendered.pages)];
        if (errors.length) bad(`${Array.from(new Set(errors)).join(" ")} Complete Step 2 Place fields before generating the final preview. No frozen version was replaced.`);
      }
      const id = deps.id(); const hash = sha256(bytes); const createdAt = deps.now();
      const manifest: AvowManifest = { build: AVOWPRINT_BUILD, draft: clone(draft), kind: source.kind, title: source.title, claimNumber: source.claimNumber, sourceRevision: source.revision, attachments: selected.map(a => ({ id: a.id, slot: a.slot, sha256: a.sha256, filename: a.filename, mimeType: a.mimeType, pages: a.pages })), suggestedFields: clone(rendered.suggestedFields), ...(finalizeTL ? { tlFieldCheckpoint: { version: 1 as const, versionId: id, sha256: hash, sourceRevision: source.revision, confirmedByUserId: actor.id, confirmedAt: createdAt } } : {}) };
      const storageKey = await writeBytes(id, bytes);
      const doc = await repo.transaction(async tx => {
        const current = await owned(tx, input.id, actor, true); assertRevision(current, input.revision);
        const versions = await tx.versions(current.id); const number = versions.reduce((n, v) => Math.max(n, v.number), 0) + 1;
        const filename = current.kind === "total_loss" ? `${safeFilename(draft.tl!.claimNumber).slice(0, 218)} Total Loss Package.pdf` : `${safeFilename(current.title).slice(0, 236)}.pdf`;
        const version: AvowVersionRow = { id, documentId: current.id, number, revision: current.revision + 1, filename, mimeType: "application/pdf", size: bytes.length, pages: rendered.pages, sha256: hash, storageKey, manifest, inputSha256: sha256(JSON.stringify(manifest)), createdByUserId: actor.id, createdAt };
        const patch: DocumentPatch = { currentVersionId: id, revision: version.revision, updatedAt: deps.now() };
        if (!await tx.cas(current.id, input.revision, patch)) conflict(); await tx.insertVersion(version);
        await tx.event(event(current, actor, "version_frozen", `Immutable preview PDF version ${number} frozen with exact bytes, recipients and field snapshot. Not sent, signed or completed.`)); return { ...current, ...patch } as AvowDocumentRow;
      }); return detail(repo, doc, actor);
    },
    async send(context: AvowContext, input: { id: string; revision: number; versionId: string; sha256: string }): Promise<never> {
      const actor = assertAvowActor(context); const repo = await deps.repository();
      await repo.transaction(async tx => { const doc = await owned(tx, input.id, actor, true); const version = (await tx.versions(doc.id)).find(v => v.id === input.versionId); assertCurrentVersion(doc, version, input); await tx.event(event(doc, actor, "send_blocked", "Native signing setup is incomplete: signer-link authentication, consent evidence, signature assembly, completion certificate and certificate-backed PDF seal are not enabled. No invitation or signing operation occurred.")); });
      // Constant fail-closed phase 1; there is no dispatch/signing implementation.
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Native AvowPrint signing setup is incomplete. Secure signer links, authentication/consent evidence, native signature assembly, completion certificate and a configured certificate-backed PDF seal must be validated before launch. Nothing was sent, signed or completed." });
    },
    async artifact(context: AvowContext, input: { id: string }) {
      const actor = assertAvowActor(context); const repo = await deps.repository(); const artifact = await repo.artifact(input.id); if (!artifact) return missing();
      const doc = await owned(repo, artifact.documentId, actor, false, "read");
      await repo.event(event(doc, actor, actor.id === doc.ownerUserId ? "artifact_access" : permissions && await permissions.scope(doc.id) ? "workspace_artifact_access" : "admin_artifact_access", "Authorized native account accessed a private source or frozen PDF artifact."));
      await permissions?.resource(actor, doc.id, "read");
      const bytes = await readBytes(artifact);
      await permissions?.resource(actor, doc.id, "read");
      return { bytes, filename: artifact.filename, mimeType: artifact.mimeType, sha256: artifact.sha256 };
    },
  };
}
export const avowPrintService = createAvowPrintService();
