import {
  bigint,
  boolean,
  int,
  mysqlTable,
  primaryKey,
  varchar,
} from "drizzle-orm/mysql-core";

/** Self-reported state only. Undo retains the row; no historical data is deleted. */
export const trainingCompletions = mysqlTable(
  "training_completions",
  {
    userId: int("user_id").notNull(),
    moduleId: varchar("module_id", { length: 80 }).notNull(),
    complete: boolean("complete").notNull().default(false),
    completedAt: bigint("completed_at", { mode: "number" }),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  },
  table => [primaryKey({ columns: [table.userId, table.moduleId] })]
);

export type TrainingCompletion = typeof trainingCompletions.$inferSelect;
