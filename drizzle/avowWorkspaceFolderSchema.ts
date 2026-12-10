import { bigint, index, int, mysqlTable, varchar } from "drizzle-orm/mysql-core";

/** Flat shared folders. No private ACL, nesting or native-document fields. */
export const avowWorkspaceFolders = mysqlTable("avowprint_workspace_folders", {
  id: varchar("id", { length: 36 }).primaryKey(),
  name: varchar("name", { length: 80 }).notNull(),
  ownerUserId: int("owner_user_id").notNull(),
  revision: int("revision").notNull().default(1),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
}, t => [index("avow_workspace_folders_name_idx").on(t.name, t.id)]);

/** Absence means Unfiled. The primary key allows at most one folder per file.
 * Retained tombstoned drafts may keep a historical assignment until their empty
 * folder is removed. No foreign-key cascades can delete native files/history. */
export const avowWorkspaceFileFolders = mysqlTable("avowprint_workspace_file_folders", {
  documentId: varchar("document_id", { length: 36 }).primaryKey(),
  folderId: varchar("folder_id", { length: 36 }).notNull(),
  updatedByUserId: int("updated_by_user_id").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
}, t => [index("avow_workspace_file_folders_folder_idx").on(t.folderId, t.documentId)]);
