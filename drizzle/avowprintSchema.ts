import { bigint, index, int, json, mysqlEnum, mysqlTable, text, uniqueIndex, varchar } from "drizzle-orm/mysql-core";
import type { AvowDraft, AvowField, AvowTLFieldCheckpoint, AttachmentSlot } from "../shared/avowprint";

// Local, auth-user-owned files. claimNumber is an unverified display/search label,
// never a claim-system key, assignment, ACL or permission to read another source.
export const avowDocuments = mysqlTable("avowprint_documents", {
  id: varchar("id", { length: 36 }).primaryKey(),
  avowId: varchar("avow_id", { length: 48 }).notNull(),
  ownerUserId: int("owner_user_id").notNull(),
  kind: mysqlEnum("kind", ["total_loss", "standalone"]).notNull(),
  title: varchar("title", { length: 256 }).notNull(),
  claimNumber: varchar("claim_number", { length: 1000 }),
  revision: int("revision").notNull(),
  draft: json("draft").$type<AvowDraft>().notNull(),
  currentVersionId: varchar("current_version_id", { length: 36 }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
}, t => [uniqueIndex("avow_documents_avow_id_uq").on(t.avowId), index("avow_documents_owner_updated_idx").on(t.ownerUserId, t.updatedAt)]);

// Originals are retained, never overwritten/deleted when a selection changes.
// Object keys are server-only. Objects contain an authenticated encrypted container,
// not PDFs/images; neither keys nor presigned URLs are included in any public DTO.
export const avowAssets = mysqlTable("avowprint_assets", {
  id: varchar("id", { length: 36 }).primaryKey(),
  documentId: varchar("document_id", { length: 36 }).notNull(),
  slot: varchar("slot", { length: 24 }).$type<AttachmentSlot>().notNull(),
  filename: varchar("filename", { length: 256 }).notNull(),
  mimeType: varchar("mime_type", { length: 64 }).notNull(),
  size: int("size").notNull(),
  pages: int("pages").notNull(),
  sha256: varchar("sha256", { length: 64 }).notNull(),
  storageKey: varchar("storage_key", { length: 768 }).notNull(),
  createdByUserId: int("created_by_user_id").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, t => [index("avow_assets_document_idx").on(t.documentId, t.createdAt)]);

export type AvowManifest = {
  build: string;
  draft: AvowDraft;
  title: string;
  claimNumber: string | null;
  kind: "total_loss" | "standalone";
  sourceRevision: number;
  attachments: { id: string; slot: AttachmentSlot; sha256: string; filename: string; mimeType: string; pages: number }[];
  suggestedFields: Omit<AvowField, "id" | "recipientId">[];
  tlFieldCheckpoint?: AvowTLFieldCheckpoint;
};
export const avowVersions = mysqlTable("avowprint_versions", {
  id: varchar("id", { length: 36 }).primaryKey(),
  documentId: varchar("document_id", { length: 36 }).notNull(),
  number: int("number").notNull(),
  revision: int("revision").notNull(),
  filename: varchar("filename", { length: 256 }).notNull(),
  mimeType: varchar("mime_type", { length: 64 }).notNull(),
  size: int("size").notNull(),
  pages: int("pages").notNull(),
  sha256: varchar("sha256", { length: 64 }).notNull(),
  storageKey: varchar("storage_key", { length: 768 }).notNull(),
  manifest: json("manifest").$type<AvowManifest>().notNull(),
  inputSha256: varchar("input_sha256", { length: 64 }).notNull(),
  createdByUserId: int("created_by_user_id").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, t => [uniqueIndex("avow_versions_document_number_uq").on(t.documentId, t.number), index("avow_versions_document_idx").on(t.documentId, t.createdAt)]);

// Application audit only, not WORM or a cryptographically tamper-proof certificate.
export const avowEvents = mysqlTable("avowprint_events", {
  id: varchar("id", { length: 36 }).primaryKey(),
  documentId: varchar("document_id", { length: 36 }).notNull(),
  type: varchar("type", { length: 64 }).notNull(),
  description: text("description").notNull(),
  actorUserId: int("actor_user_id").notNull(),
  actorName: varchar("actor_name", { length: 256 }),
  occurredAt: bigint("occurred_at", { mode: "number" }).notNull(),
}, t => [index("avow_events_document_time_idx").on(t.documentId, t.occurredAt)]);

export type AvowDocumentRow = typeof avowDocuments.$inferSelect;
export type AvowAssetRow = typeof avowAssets.$inferSelect;
export type AvowVersionRow = typeof avowVersions.$inferSelect;
export type AvowEventRow = typeof avowEvents.$inferSelect;
