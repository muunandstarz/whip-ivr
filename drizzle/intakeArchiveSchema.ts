import { datetime, index, int, mysqlTable, primaryKey, varchar } from "drizzle-orm/mysql-core";

/** Metadata-only historical status audit. intakeId 0 is the immutable batch manifest.
 * Applied through the reviewed intake_status_audit.additive.sql; no source content.
 * DATETIME values are UTC, using the archive connection's explicit UTC session.
 */
export const intakeStatusAudit = mysqlTable(
  "intake_status_audit",
  {
    batchId: varchar("batch_id", { length: 96 }).notNull(),
    intakeId: int("intake_id").notNull(),
    cutoffAt: datetime("cutoff_at", { fsp: 3 }).notNull(),
    expectedCount: int("expected_count").notNull(),
    actorUserId: int("actor_user_id").notNull(),
    actorRole: varchar("actor_role", { length: 16 }).notNull(),
    appliedAt: datetime("applied_at", { fsp: 3 }).notNull(),
    beforeStatus: varchar("before_status", { length: 16 }),
    afterStatus: varchar("after_status", { length: 16 }).notNull(),
    reason: varchar("reason", { length: 255 }).notNull(),
    beforeCreatedAt: datetime("before_created_at", { fsp: 3 }),
    beforeUpdatedAt: datetime("before_updated_at", { fsp: 3 }),
    beforeCallbackAt: datetime("before_callback_at", { fsp: 3 }),
  },
  table => [
    primaryKey({ columns: [table.batchId, table.intakeId] }),
    index("intake_status_audit_intake_idx").on(table.intakeId, table.appliedAt),
  ]
);
