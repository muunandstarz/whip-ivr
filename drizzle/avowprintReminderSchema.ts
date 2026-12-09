import { bigint, int, mysqlEnum, mysqlTable, uniqueIndex, varchar } from "drizzle-orm/mysql-core";

// Scheduling metadata only. Never modifies a request snapshot, PDF, token or signature.
export const avowSigningReminders = mysqlTable("avowprint_signing_reminders", {
  id: varchar("id", { length: 36 }).primaryKey(),
  requestId: varchar("request_id", { length: 36 }).notNull(),
  recipientId: varchar("recipient_id", { length: 80 }).notNull(),
  scheduleCronTaskUid: varchar("schedule_cron_task_uid", { length: 65 }),
  status: mysqlEnum("status", ["scheduled", "paused", "completed", "cancelled"]).notNull(),
  nextAt: bigint("next_at", { mode: "number" }),
  repeatDays: int("repeat_days").notNull(),
  revision: int("revision").notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
}, t => [
  uniqueIndex("avow_sign_reminder_recipient_uq").on(t.requestId, t.recipientId),
  uniqueIndex("avow_sign_reminder_task_uq").on(t.scheduleCronTaskUid),
]);
export type AvowSigningReminderRow = typeof avowSigningReminders.$inferSelect;
