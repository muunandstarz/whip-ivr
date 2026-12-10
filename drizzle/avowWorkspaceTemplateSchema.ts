import { bigint, index, int, mediumtext, mysqlTable, varchar } from "drizzle-orm/mysql-core";

/** Content snapshots only. No recipients, signatures, native documents or ACLs. */
export const avowWorkspaceTemplates = mysqlTable("avowprint_workspace_templates", {
  id: varchar("id", { length: 36 }).primaryKey(),
  name: varchar("name", { length: 80 }).notNull(),
  title: varchar("title", { length: 256 }).notNull(),
  // A 30,000-character UTF-8 body may exceed MySQL TEXT's 65,535-byte limit.
  body: mediumtext("body").notNull(),
  ownerUserId: int("owner_user_id").notNull(),
  revision: int("revision").notNull().default(1),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
}, t => [index("avow_workspace_templates_name_idx").on(t.name, t.id)]);
