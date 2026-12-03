import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { createConnection } from "mysql2/promise";
import {
  INTAKE_ARCHIVE_REASON,
  type ArchiveManifest,
  type ArchiveRow,
  type IntakeArchiveStore,
  type IntakeArchiveTransaction,
} from "./intakeArchive";
const instant = (value: Date) =>
  value.toISOString().replace("T", " ").replace("Z", "");
const date = (value: Date | string) =>
  value instanceof Date
    ? value
    : new Date(
        value.includes("T")
          ? `${value}${/[zZ]|[+-]\d\d:\d\d$/.test(value) ? "" : "Z"}`
          : `${value.replace(" ", "T")}Z`
      );
function missingTable(error: any): boolean {
  return (
    error?.code === "ER_NO_SUCH_TABLE" ||
    error?.errno === 1146 ||
    (error?.cause && missingTable(error.cause))
  );
}

export async function createIntakeArchiveStore(): Promise<IntakeArchiveStore> {
  if (!process.env.DATABASE_URL)
    throw new Error(
      "Database unavailable; configure DATABASE_URL in the execution environment"
    );
  return {
    async transaction(run, apply) {
      // Isolated connection: UTC session initialization never affects the app pool.
      const connection = await createConnection({
        uri: process.env.DATABASE_URL!,
        timezone: "Z",
      });
      try {
        await connection.query("SET SESSION time_zone = '+00:00'");
        const db = drizzle(connection);
        return await db.transaction(
          async tx => {
            async function rows(query: ReturnType<typeof sql>) {
              return ((await tx.execute(query)) as any)[0] as any[];
            }
            const adapter: IntakeArchiveTransaction = {
              async requireAdmin(userId) {
                const found = await rows(
                  sql`SELECT id, role, @@session.time_zone AS sessionZone FROM users WHERE id = ${userId} LIMIT 1`
                );
                if (found[0]?.role !== "admin")
                  throw new Error(
                    "Actor must be a verified native admin user; preview is not supported by this CLI"
                  );
                // Require the dedicated connection's explicit setting, not a
                // subtraction of independently evaluated database clocks.
                if (found[0].sessionZone !== "+00:00")
                  throw new Error(
                    "Database session must use UTC before archival; do not reinterpret cutoff in local time"
                  );
              },
              async manifest(batchId) {
                try {
                  const found = await rows(
                    sql`SELECT batch_id, cutoff_at, expected_count, actor_user_id, applied_at FROM intake_status_audit WHERE batch_id = ${batchId} AND intake_id = 0 LIMIT 1`
                  );
                  const row = found[0];
                  return row
                    ? {
                        batchId: row.batch_id,
                        cutoff: date(row.cutoff_at),
                        expectedCount: Number(row.expected_count),
                        actorUserId: Number(row.actor_user_id),
                        appliedAt: date(row.applied_at),
                      }
                    : null;
                } catch (error) {
                  // A dry run may precede the separately reviewed additive migration.
                  if (!apply && missingTable(error)) return null;
                  throw error;
                }
              },
              async eligible(cutoff, lock) {
                const found = await rows(
                  sql`SELECT id, status, createdAt, updatedAt, callbackAt FROM intake_records WHERE status = 'open' AND createdAt < ${instant(cutoff)} ORDER BY id ${lock ? sql`FOR UPDATE` : sql``}`
                );
                return found.map(row => ({
                  id: Number(row.id),
                  status: row.status,
                  createdAt: date(row.createdAt),
                  updatedAt: date(row.updatedAt),
                  callbackAt: row.callbackAt ? date(row.callbackAt) : null,
                }));
              },
              async writeManifest(manifest) {
                await tx.execute(
                  sql`INSERT INTO intake_status_audit (batch_id, intake_id, cutoff_at, expected_count, actor_user_id, actor_role, applied_at, before_status, after_status, reason) VALUES (${manifest.batchId}, 0, ${instant(manifest.cutoff)}, ${manifest.expectedCount}, ${manifest.actorUserId}, 'admin', ${instant(manifest.appliedAt)}, NULL, 'closed', ${INTAKE_ARCHIVE_REASON})`
                );
              },
              async writeAudit(row, manifest) {
                await tx.execute(
                  sql`INSERT INTO intake_status_audit (batch_id, intake_id, cutoff_at, expected_count, actor_user_id, actor_role, applied_at, before_status, after_status, reason, before_created_at, before_updated_at, before_callback_at) VALUES (${manifest.batchId}, ${row.id}, ${instant(manifest.cutoff)}, ${manifest.expectedCount}, ${manifest.actorUserId}, 'admin', ${instant(manifest.appliedAt)}, ${row.status}, 'closed', ${INTAKE_ARCHIVE_REASON}, ${instant(row.createdAt)}, ${instant(row.updatedAt)}, ${row.callbackAt ? instant(row.callbackAt) : null})`
                );
              },
              async closeStillEligible(row, manifest) {
                const result = await tx.execute(
                  sql`UPDATE intake_records SET status = 'closed', updatedAt = ${instant(manifest.appliedAt)} WHERE id = ${row.id} AND status = 'open' AND createdAt < ${instant(manifest.cutoff)} AND updatedAt = ${instant(row.updatedAt)}`
                );
                return Number((result as any)[0].affectedRows);
              },
              async verify(batchId, cutoff) {
                const [source] = await rows(
                  sql`SELECT COUNT(*) AS totalIntakes, SUM(status = 'open') AS openIntakes, SUM(status = 'closed') AS closedIntakes, SUM(status = 'open' AND createdAt < ${instant(cutoff)}) AS remainingEligible FROM intake_records`
                );
                let audit = {
                  auditRows: 0,
                  auditedCurrentlyClosed: 0,
                  auditedCallbackChanged: 0,
                  auditedCreatedAtChanged: 0,
                };
                try {
                  const [counts] = await rows(
                    sql`SELECT COUNT(*) AS auditRows, SUM(ir.status = 'closed') AS auditedCurrentlyClosed, SUM(NOT (ir.callbackAt <=> a.before_callback_at)) AS auditedCallbackChanged, SUM(NOT (ir.createdAt <=> a.before_created_at)) AS auditedCreatedAtChanged FROM intake_status_audit a LEFT JOIN intake_records ir ON ir.id = a.intake_id WHERE a.batch_id = ${batchId} AND a.intake_id > 0`
                  );
                  audit = Object.fromEntries(
                    Object.keys(audit).map(key => [
                      key,
                      Number(counts?.[key] ?? 0),
                    ])
                  ) as typeof audit;
                } catch (error) {
                  if (apply || !missingTable(error)) throw error;
                }
                return {
                  totalIntakes: Number(source.totalIntakes),
                  openIntakes: Number(source.openIntakes ?? 0),
                  closedIntakes: Number(source.closedIntakes ?? 0),
                  remainingEligible: Number(source.remainingEligible ?? 0),
                  ...audit,
                };
              },
            };
            return run(adapter);
          },
          { isolationLevel: "repeatable read" }
        );
      } finally {
        await connection.end();
      }
    },
  };
}
