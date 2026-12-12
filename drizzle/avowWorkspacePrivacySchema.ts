import { bigint, boolean, int, mysqlTable, varchar } from "drizzle-orm/mysql-core";

// Access metadata only. No native document, signing evidence or historical rows
// are rewritten. Missing sidecars mean public / revision 0, never query failure.
export const avowWorkspaceDocumentPrivacy = mysqlTable("avowprint_workspace_document_privacy", {
  documentId: varchar("document_id", { length: 36 }).primaryKey(),
  ownerUserId: int("owner_user_id").notNull(),
  confidential: boolean("confidential").notNull().default(false),
  revision: int("revision").notNull().default(1),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});

export const avowWorkspacePrivacyPreferences = mysqlTable("avowprint_workspace_privacy_preferences", {
  userId: int("user_id").primaryKey(),
  confidentialByDefault: boolean("confidential_by_default").notNull().default(false),
  revision: int("revision").notNull().default(1),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
});
