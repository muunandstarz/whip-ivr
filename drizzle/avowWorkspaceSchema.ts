import { bigint, boolean, index, int, mysqlEnum, mysqlTable, text, varchar } from "drizzle-orm/mysql-core";

// Independent of global Claims roles and handler profiles. Existing Claims
// admission is explicitly captured at cutover; workspace invitations never set it.
export const avowWorkspaceMembers = mysqlTable("avowprint_workspace_members", {
  userId: int("user_id").primaryKey(),
  claimsAccess: boolean("claims_access").notNull().default(false),
  role: mysqlEnum("workspace_role", ["none", "member", "admin"]).notNull().default("none"),
  active: boolean("active").notNull().default(true),
  profileName: varchar("profile_name", { length: 128 }).notNull().default(""),
  title: varchar("title", { length: 128 }).notNull().default(""),
  revision: int("revision").notNull().default(1),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
}, t => [index("avow_workspace_members_role_idx").on(t.role, t.active)]);

export const avowWorkspaceInvitations = mysqlTable("avowprint_workspace_invitations", {
  id: varchar("id", { length: 36 }).primaryKey(),
  email: varchar("email", { length: 320 }).notNull(),
  name: varchar("name", { length: 128 }).notNull(),
  tokenHash: varchar("token_hash", { length: 64 }).notNull(),
  activeEmail: varchar("active_email", { length: 320 }).unique("avow_workspace_invitation_active_email_uq"),
  issuerUserId: int("issuer_user_id").notNull(),
  status: mysqlEnum("status", ["pending", "accepted", "revoked", "failed", "uncertain"]).notNull(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  acceptedUserId: int("accepted_user_id"),
  acceptedAt: bigint("accepted_at", { mode: "number" }),
  revision: int("revision").notNull().default(1),
}, t => [index("avow_workspace_invite_email_idx").on(t.email, t.status), index("avow_workspace_invite_hash_idx").on(t.tokenHash)]);

// Permanent scope: an absent row identifies legacy Claims files only because
// every new company creation inserts this row in the native document transaction.
export const avowWorkspaceDocuments = mysqlTable("avowprint_workspace_documents", {
  documentId: varchar("document_id", { length: 36 }).primaryKey(),
  ownerUserId: int("owner_user_id").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, t => [index("avow_workspace_docs_owner_idx").on(t.ownerUserId, t.createdAt)]);

export const avowWorkspaceEvents = mysqlTable("avowprint_workspace_events", {
  id: varchar("id", { length: 36 }).primaryKey(),
  actorUserId: int("actor_user_id").notNull(),
  targetId: varchar("target_id", { length: 128 }).notNull(),
  action: varchar("action", { length: 48 }).notNull(),
  description: text("description").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, t => [index("avow_workspace_events_created_idx").on(t.createdAt)]);
