import { INTAKE_RECENT_MS } from "./intakeAccess";
export const INTAKE_ARCHIVE_REASON =
  "Historical backlog cleanup: intake older than 30 days; no callback is implied.";
export type ArchiveRow = {
  id: number;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  callbackAt: Date | null;
};
export type ArchiveRequest = {
  batchId: string;
  cutoff: Date;
  expectedCount: number;
  actorUserId: number;
  apply?: boolean;
};
export type ArchiveManifest = {
  batchId: string;
  cutoff: Date;
  expectedCount: number;
  actorUserId: number;
  appliedAt: Date;
};
export type ArchiveVerification = {
  totalIntakes: number;
  openIntakes: number;
  closedIntakes: number;
  remainingEligible: number;
  auditRows: number;
  auditedCurrentlyClosed: number;
  auditedCallbackChanged: number;
  auditedCreatedAtChanged: number;
};
export interface IntakeArchiveTransaction {
  requireAdmin(userId: number): Promise<void>;
  manifest(batchId: string): Promise<ArchiveManifest | null>;
  eligible(cutoff: Date, lock: boolean): Promise<ArchiveRow[]>;
  writeManifest(manifest: ArchiveManifest): Promise<void>;
  writeAudit(row: ArchiveRow, manifest: ArchiveManifest): Promise<void>;
  closeStillEligible(
    row: ArchiveRow,
    manifest: ArchiveManifest
  ): Promise<number>;
  verify(batchId: string, cutoff: Date): Promise<ArchiveVerification>;
}
export interface IntakeArchiveStore {
  transaction<T>(
    run: (tx: IntakeArchiveTransaction) => Promise<T>,
    apply: boolean
  ): Promise<T>;
}
export function validateArchiveRequest(request: ArchiveRequest, now: Date) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/.test(request.batchId))
    throw new Error("A stable batch ID is required");
  if (!Number.isSafeInteger(request.expectedCount) || request.expectedCount < 0)
    throw new Error("An exact nonnegative expected count is required");
  if (!Number.isSafeInteger(request.actorUserId) || request.actorUserId < 1)
    throw new Error("An authenticated native admin actor is required");
  if (
    !(request.cutoff instanceof Date) ||
    !Number.isFinite(request.cutoff.getTime()) ||
    request.cutoff.getTime() > now.getTime() - INTAKE_RECENT_MS
  )
    throw new Error(
      "Cutoff must be an explicit instant at least 30 elapsed days before execution; no future cleanup"
    );
}
function sameManifest(manifest: ArchiveManifest, request: ArchiveRequest) {
  return (
    manifest.batchId === request.batchId &&
    manifest.cutoff.getTime() === request.cutoff.getTime() &&
    manifest.expectedCount === request.expectedCount &&
    manifest.actorUserId === request.actorUserId
  );
}
export function isArchiveEligible(row: ArchiveRow, cutoff: Date) {
  return (
    row.status === "open" &&
    Number.isFinite(row.createdAt.getTime()) &&
    row.createdAt.getTime() < cutoff.getTime()
  );
}
/** The only mutation is open -> closed. No callback, SLA, assignment, note,
 * call-history, transcript, or callback-history field is changed or deleted. */
export async function archiveHistoricalIntakes(
  store: IntakeArchiveStore,
  request: ArchiveRequest,
  now = new Date()
) {
  validateArchiveRequest(request, now);
  const apply = request.apply === true;
  return store.transaction(async tx => {
    await tx.requireAdmin(request.actorUserId);
    const oldManifest = await tx.manifest(request.batchId);
    if (oldManifest) {
      if (!sameManifest(oldManifest, request))
        throw new Error(
          "Batch ID already exists with different cutoff/count/actor"
        );
      const verification = await tx.verify(request.batchId, request.cutoff);
      if (verification.auditRows !== request.expectedCount)
        throw new Error("Batch audit count mismatch");
      // Replays never re-close even if a human has since explicitly reopened an intake.
      return {
        mode: apply ? "already_applied" : "dry_run_already_applied",
        batchId: request.batchId,
        cutoff: request.cutoff.toISOString(),
        expectedCount: request.expectedCount,
        changed: 0,
        verification,
      };
    }
    const manifest: ArchiveManifest = {
      batchId: request.batchId,
      cutoff: request.cutoff,
      expectedCount: request.expectedCount,
      actorUserId: request.actorUserId,
      appliedAt: now,
    };
    if (apply) await tx.writeManifest(manifest); // unique PK makes concurrent same-batch runs fail atomically
    const rows = await tx.eligible(request.cutoff, apply);
    if (rows.some(row => !isArchiveEligible(row, request.cutoff)))
      throw new Error("Source returned a noneligible row");
    if (new Set(rows.map(row => row.id)).size !== rows.length)
      throw new Error("Duplicate source intake IDs");
    if (rows.length !== request.expectedCount)
      throw new Error(
        `Expected-count fence failed: expected ${request.expectedCount}, found ${rows.length}; review a new dry run`
      );
    const before = await tx.verify(request.batchId, request.cutoff);
    if (!apply)
      return {
        mode: "dry_run",
        batchId: request.batchId,
        cutoff: request.cutoff.toISOString(),
        expectedCount: request.expectedCount,
        eligibleCount: rows.length,
        eligibleWithoutCallback: rows.filter(row => !row.callbackAt).length,
        eligibleWithCallback: rows.filter(row => row.callbackAt).length,
        changed: 0,
        before,
      };
    for (const row of rows) {
      await tx.writeAudit(row, manifest);
      if ((await tx.closeStillEligible(row, manifest)) !== 1)
        throw new Error(
          `Concurrent change on intake ${row.id}; entire batch rolled back`
        );
    }
    const verification = await tx.verify(request.batchId, request.cutoff);
    if (
      verification.auditRows !== request.expectedCount ||
      verification.auditedCurrentlyClosed !== request.expectedCount ||
      verification.auditedCallbackChanged ||
      verification.auditedCreatedAtChanged ||
      verification.remainingEligible !== 0
    )
      throw new Error("Postverification failed; entire batch rolled back");
    return {
      mode: "applied",
      batchId: request.batchId,
      cutoff: request.cutoff.toISOString(),
      expectedCount: request.expectedCount,
      changed: rows.length,
      appliedAt: now.toISOString(),
      before,
      verification,
    };
  }, apply);
}
