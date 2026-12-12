import { bigint, index, int, json, mediumtext, mysqlTable, primaryKey, varchar } from "drizzle-orm/mysql-core";
import type { AvowUploadManifest } from "../shared/avowUpload";

// Temporary encrypted staging only. Not a document/artifact ACL or source index.
export const avowUploadQuota = mysqlTable("avowprint_upload_quota", {
  id: int("id").primaryKey(),
});
export const avowUploadSessions = mysqlTable("avowprint_upload_sessions", {
  id: varchar("id", { length: 36 }).primaryKey(),
  documentId: varchar("document_id", { length: 36 }).notNull(),
  actorKey: varchar("actor_key", { length: 96 }).notNull(),
  manifest: json("manifest").$type<AvowUploadManifest>().notNull(),
  size: int("size").notNull(),
  status: varchar("status", { length: 16 }).$type<"staging" | "committing" | "completed" | "failed">().notNull(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  committedRevision: int("committed_revision"),
}, table => [index("avow_upload_expiry").on(table.expiresAt), index("avow_upload_actor").on(table.actorKey)]);
export const avowUploadChunksTable = mysqlTable("avowprint_upload_chunks", {
  sessionId: varchar("session_id", { length: 36 }).notNull(),
  chunkIndex: int("chunk_index").notNull(),
  // <=4 MiB plaintext plus AES-GCM overhead, base64 encoded. Never a URL.
  ciphertext: mediumtext("ciphertext").notNull(),
  size: int("size").notNull(),
  sha256: varchar("sha256", { length: 64 }).notNull(),
}, table => [primaryKey({ columns: [table.sessionId, table.chunkIndex] })]);
