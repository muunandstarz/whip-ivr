import { bigint, index, int, json, mediumtext, mysqlTable, varchar } from "drizzle-orm/mysql-core";
import type { WorkflowRole, WorkflowStep, WorkspaceWorkflow } from "../shared/avowWorkspaceWorkflows";

/** Shared recipe content only, separate from native drafts and signing history. */
export const avowWorkspaceWorkflows = mysqlTable("avowprint_workspace_workflows", {
  id: varchar("id", { length: 36 }).primaryKey(),
  name: varchar("name", { length: 80 }).notNull(),
  title: varchar("title", { length: 256 }).notNull(),
  body: mediumtext("body").notNull(),
  steps: json("steps").$type<WorkflowStep[]>().notNull(),
  roles: json("roles").$type<WorkflowRole[]>().notNull(),
  routing: varchar("routing", { length: 16 }).$type<WorkspaceWorkflow["routing"]>().notNull(),
  ownerUserId: int("owner_user_id").notNull(),
  revision: int("revision").notNull().default(1),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
}, t => [index("avow_workspace_workflows_name_idx").on(t.name, t.id)]);
