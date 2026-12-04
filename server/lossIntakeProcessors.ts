import { assertLossIntakeDispatchActive } from "./lossIntakeRetirement";
import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { asc, eq } from "drizzle-orm";
import {
  handlers, lossIntakeClaims, lossIntakeEvents, lossIntakeProcessorVinExclusions,
  type InsertLossIntakeClaim, type InsertLossIntakeEvent, type LossIntakeClaim, type User,
} from "../drizzle/schema";
import { getDb, getUserByOpenId } from "./db";
import { getLossIntakeSettings } from "./lossIntakeDb";
import { clearClaimsTrackerCache, getClaimsTrackerIndex, type TrackerIndex } from "./claimsTrackerCorroboration";
import {
  compareProcessorLossDate, isProcessorSource, nextEasternMidnight, processorVin,
  PROCESSOR_HANDLER_IDS, PROCESSOR_HANDLER_NAMES,
  type ProcessorAccess, type ProcessorQueue, type ProcessorSourceSettings,
} from "../shared/lossIntakeProcessors";

type RosterHandler = { id: number; name: string; active: boolean };
export type ProcessorActor = ProcessorAccess & { userId: number; actorKey: string; actorName: string };
type Exclusion = { vinLastSix: string; reason: string };
export interface ProcessorTransaction {
  /** A COMPLETE lock/read ensures VIN duplicates and competing owners serialize together. */
  lockRows(): Promise<LossIntakeClaim[]>;
  exclusions(): Promise<Exclusion[]>;
  update(id: number, patch: Partial<InsertLossIntakeClaim>): Promise<void>;
  exclude(input: { vinLastSix: string; reason: string; markedByHandlerId: number | null; markedByName: string; markedAt: Date }): Promise<void>;
  audit(event: InsertLossIntakeEvent): Promise<void>;
}
export interface ProcessorRepository {
  rows(): Promise<LossIntakeClaim[]>;
  exclusions(): Promise<Exclusion[]>;
  history(claimId: number): Promise<typeof lossIntakeEvents.$inferSelect[]>;
  transaction<T>(work: (tx: ProcessorTransaction) => Promise<T>): Promise<T>;
}
export type ProcessorDependencies = {
  reloadUser(openId: string): Promise<User | undefined>;
  roster(): Promise<RosterHandler[]>;
  settings(): Promise<ProcessorSourceSettings>;
  tracker(fresh: boolean): Promise<TrackerIndex>;
  repo: ProcessorRepository;
  now(): Date;
};
const forbidden = (message = "Processor access is restricted.") => new TRPCError({ code: "FORBIDDEN", message });
const unavailable = (message: string) => new TRPCError({ code: "PRECONDITION_FAILED", message });

/** Context may already have a preview's handler ID; ALWAYS reload the native identity. */
export async function resolveProcessorActor(
  user: Pick<User, "openId">, previewHeader: unknown, deps: Pick<ProcessorDependencies, "reloadUser" | "roster">,
): Promise<ProcessorActor> {
  const native = await deps.reloadUser(user.openId);
  if (!native) throw new TRPCError({ code: "UNAUTHORIZED", message: "Sign in again to restore your server identity." });
  const preview = previewHeader !== undefined;
  if (preview && (native.role !== "admin" || typeof previewHeader !== "string" || !/^[1-9]\d*$/.test(previewHeader))) {
    throw forbidden("Invalid or unauthorized handler preview.");
  }
  const handlerId = preview ? Number(previewHeader) : native.handlerProfileId ?? null;
  const nativeAdmin = native.role === "admin" && !preview;
  // Gate BEFORE roster, settings, tracker or board DB reads. Only identity reload is necessary first.
  if (!nativeAdmin && !PROCESSOR_HANDLER_IDS.includes(handlerId as 3 | 30002)) throw forbidden();
  let handlerName: string | null = null;
  if (handlerId !== null && PROCESSOR_HANDLER_IDS.includes(handlerId as 3 | 30002)) {
    const row = (await deps.roster()).find(h => h.id === handlerId && h.active);
    const expected = PROCESSOR_HANDLER_NAMES[handlerId];
    if (!row || !(row.name === expected || (handlerId === 3 && row.name === "MJ Badua"))) throw forbidden("The configured processor profile is unavailable.");
    handlerName = expected;
  }
  const actorName = handlerName ?? native.name ?? native.email ?? "Administrator";
  return {
    canRead: true, canWrite: !preview, preview,
    handlerId: handlerName ? handlerId : null, handlerName,
    userId: native.id,
    actorKey: handlerName ? `handler:${handlerId}` : `user:${native.id}`,
    actorName,
  };
}
export function publicProcessorAccess(actor: ProcessorActor): ProcessorAccess {
  const { canRead, canWrite, preview, actorKey, handlerId, handlerName } = actor;
  return { canRead, canWrite, preview, actorKey, handlerId, handlerName };
}

/** Any Tracker row for the VIN excludes work. No member, DOL, filingState or link check. */
export function deriveProcessorQueue(input: {
  rows: LossIntakeClaim[]; exclusions: Exclusion[]; tracker: TrackerIndex;
  settings: ProcessorSourceSettings; access: ProcessorAccess; now: Date;
}): ProcessorQueue {
  const { tracker, settings, access, now } = input;
  const excluded = new Set(input.exclusions.map(row => processorVin(row.vinLastSix)).filter(Boolean));
  // Board closures are VIN-scoped for anti-resurrection, even after daily visibility expires.
  const closed = new Set(input.rows.filter(r => r.processorStatus === "filed" || r.processorStatus === "not_a_claim").map(r => processorVin(r.vinLastSix)).filter(Boolean));
  const candidates = input.rows.filter(r => isProcessorSource(r, settings) && !r.isDuplicate);
  const reviewItems: ProcessorQueue["reviewItems"] = [];
  const groups = new Map<string, LossIntakeClaim[]>();
  for (const row of candidates) {
    const vin = processorVin(row.vinLastSix);
    if (!vin) {
      reviewItems.push({ record: row, reason: "A usable six-digit VIN is missing; eligibility is unavailable for this notice." });
      continue;
    }
    if (excluded.has(vin) || row.processorStatus === "not_a_claim") continue;
    if (!tracker.available) {
      reviewItems.push({ record: row, reason: "Tracker source unavailable; this notice is not confirmed eligible." });
      continue;
    }
    const retainedFiled = row.processorStatus === "filed" && row.processorFiledVisibleUntil && new Date(row.processorFiledVisibleUntil).getTime() > now.getTime();
    if (row.processorStatus === "filed" && !retainedFiled) continue;
    if (!retainedFiled && (tracker.filedVins.has(vin) || closed.has(vin))) continue;
    groups.set(vin, [...(groups.get(vin) ?? []), row]);
  }
  const items = Array.from(groups.values()).map(group => group.sort((a, b) => {
    // Preserve an already claimed/closed workflow over a duplicate unclaimed notice.
    const priority = (r: LossIntakeClaim) => r.processorStatus === "filed" ? 0 : r.processorStatus === "filing" ? 1 : 2;
    return priority(a) - priority(b) || compareProcessorLossDate(a, b);
  })[0]).sort(compareProcessorLossDate);
  reviewItems.sort((a, b) => compareProcessorLossDate(a.record, b.record));
  return {
    items, reviewItems, available: tracker.available,
    warning: tracker.available ? null : tracker.warning ?? "Claims Tracker is unavailable; an empty queue cannot be established.",
    counts: tracker.available ? {
      total: items.length,
      not_started: items.filter(r => r.processorStatus === "not_started").length,
      filing: items.filter(r => r.processorStatus === "filing").length,
      filed: items.filter(r => r.processorStatus === "filed").length,
      review: reviewItems.length,
    } : null,
    access, refreshedAt: now,
  };
}
export type ProcessorAction =
  | { kind: "filing"; claimId: number }
  | { kind: "filed"; claimId: number; claimNumber: string }
  | { kind: "not_a_claim"; claimId: number; reason: string };
export function validateProcessorAction(action: ProcessorAction): ProcessorAction {
  if (action.kind === "filed") {
    const claimNumber = action.claimNumber.trim();
    if (!claimNumber || claimNumber.length > 128 || /[\r\n]/.test(claimNumber)) throw new TRPCError({ code: "BAD_REQUEST", message: "Filed requires a nonblank, one-line claim number (maximum 128 characters)." });
    return { ...action, claimNumber };
  }
  if (action.kind === "not_a_claim") {
    const reason = action.reason.trim();
    if (!reason || reason.length > 500 || /[\r\n]/.test(reason)) throw new TRPCError({ code: "BAD_REQUEST", message: "Not a claim requires a one-line reason (maximum 500 characters)." });
    return { ...action, reason };
  }
  return action;
}

export function createProcessorService(deps: ProcessorDependencies) {
  return {
    async list(actor: ProcessorActor): Promise<ProcessorQueue> {
      if (deps === processorDependencies) assertLossIntakeDispatchActive();
      if (!actor.canRead) throw forbidden();
      const [rows, exclusions, tracker, settings] = await Promise.all([
        deps.repo.rows(), deps.repo.exclusions(), deps.tracker(false), deps.settings(),
      ]);
      return deriveProcessorQueue({ rows, exclusions, tracker, settings, access: publicProcessorAccess(actor), now: deps.now() });
    },
    async history(actor: ProcessorActor, claimId: number) {
      if (deps === processorDependencies) assertLossIntakeDispatchActive();
      if (!actor.canRead) throw forbidden();
      const rows = await deps.repo.rows();
      const settings = await deps.settings();
      const row = rows.find(r => r.id === claimId && isProcessorSource(r, settings));
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "The processor source record no longer exists." });
      return deps.repo.history(claimId);
    },
    async update(actor: ProcessorActor, raw: ProcessorAction) {
      if (deps === processorDependencies) assertLossIntakeDispatchActive();
      if (!actor.canWrite || actor.preview) throw forbidden("Handler preview is read-only. Return to your native account to update processor work.");
      const action = validateProcessorAction(raw);
      // Re-read source membership immediately before each write, bypassing the source cache.
      const [tracker, settings] = await Promise.all([deps.tracker(true), deps.settings()]);
      if (!tracker.available) throw unavailable(tracker.warning ?? "Tracker unavailable; no workflow changes were made.");
      return deps.repo.transaction(async tx => {
        const rows = await tx.lockRows();
        const exclusions = await tx.exclusions();
        const row = rows.find(r => r.id === action.claimId);
        if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "The processor source record no longer exists." });
        const vin = processorVin(row.vinLastSix);
        if (!vin) throw unavailable("A usable six-digit VIN is required before processor work can be updated.");
        const queue = deriveProcessorQueue({ rows, exclusions, tracker, settings, access: publicProcessorAccess(actor), now: deps.now() });
        if (!queue.items.some(r => r.id === row.id) || tracker.filedVins.has(vin) || row.processorStatus === "filed") {
          throw new TRPCError({ code: "CONFLICT", message: "This notice is no longer eligible or is already filed. Refresh the processor queue." });
        }
        const ownerKey = row.processorTakenByHandlerId !== null
          ? `handler:${row.processorTakenByHandlerId}` : row.processorStatusUpdatedBy;
        if (row.processorStatus === "filing" && ownerKey !== actor.actorKey) {
          throw new TRPCError({ code: "CONFLICT", message: `Another processor (${row.processorTakenByName ?? "unknown owner"}) already claimed this notice. Refresh before continuing.` });
        }
        if (action.kind !== "filing" && (row.processorStatus !== "filing" || ownerKey !== actor.actorKey)) {
          throw new TRPCError({ code: "CONFLICT", message: "Claim Filing and save your ownership before completing this notice." });
        }
        if (action.kind === "filing" && row.processorStatus === "filing") return { claimId: row.id, status: "filing" as const };
        const now = deps.now();
        const patch: Partial<InsertLossIntakeClaim> = {
          processorStatus: action.kind,
          processorStatusUpdatedAt: now,
          processorStatusUpdatedBy: actor.actorKey,
        };
        if (action.kind === "filing") Object.assign(patch, {
          processorTakenByHandlerId: actor.handlerId, processorTakenByName: actor.actorName, processorTakenAt: now,
        });
        if (action.kind === "filed") Object.assign(patch, {
          processorClaimNumber: action.claimNumber, processorFiledVisibleUntil: nextEasternMidnight(now),
        });
        if (action.kind === "not_a_claim") {
          patch.processorNotAClaimReason = action.reason;
          await tx.exclude({ vinLastSix: vin, reason: action.reason, markedByHandlerId: actor.handlerId, markedByName: actor.actorName, markedAt: now });
        }
        await tx.update(row.id, patch);
        await tx.audit({
          slackEventKey: `processor:${randomUUID()}`, claimId: row.id,
          slackEventTs: String(now.getTime() / 1000), occurredAt: now,
          actorSlackUserId: null, actorName: actor.actorName, eventType: "other",
          body: `Processor board: ${row.processorStatus} → ${action.kind}. ${action.kind === "filed" ? `Claim number: ${action.claimNumber}. Board status only; no Snapsheet file is created.` : action.kind === "not_a_claim" ? `VIN ${vin} excluded: ${action.reason}` : "Ownership saved before filing work."}`,
          metadata: { domain: "loss_intake_processors", action: action.kind, fromStatus: row.processorStatus, actorUserId: actor.userId, actorHandlerId: actor.handlerId, vinLastSix: vin, claimNumber: action.kind === "filed" ? action.claimNumber : null, reason: action.kind === "not_a_claim" ? action.reason : null },
        });
        return { claimId: row.id, status: action.kind };
      });
    },
  };
}
async function database() {
  const db = await getDb();
  if (!db) throw unavailable("Processor board data is unavailable; this is not an empty queue.");
  return db;
}
export const processorRepository: ProcessorRepository = {
  async rows() { return (await database()).select().from(lossIntakeClaims); },
  async exclusions() { return (await database()).select().from(lossIntakeProcessorVinExclusions); },
  async history(claimId) {
    return (await database()).select().from(lossIntakeEvents)
      .where(eq(lossIntakeEvents.claimId, claimId)).orderBy(asc(lossIntakeEvents.occurredAt))
      .then(rows => rows.filter(r => r.slackEventKey.startsWith("processor:")));
  },
  async transaction(work) {
    return (await database()).transaction(async tx => work({
      async lockRows() { return tx.select().from(lossIntakeClaims).orderBy(asc(lossIntakeClaims.id)).for("update"); },
      async exclusions() { return tx.select().from(lossIntakeProcessorVinExclusions).for("update"); },
      async update(id, patch) { await tx.update(lossIntakeClaims).set(patch).where(eq(lossIntakeClaims.id, id)); },
      async exclude(input) {
        await tx.insert(lossIntakeProcessorVinExclusions).values(input).onDuplicateKeyUpdate({ set: { vinLastSix: input.vinLastSix } });
      },
      async audit(event) { await tx.insert(lossIntakeEvents).values(event); },
    }));
  },
};
export const processorDependencies: ProcessorDependencies = {
  reloadUser: getUserByOpenId,
  async roster() { return (await database()).select({ id: handlers.id, name: handlers.name, active: handlers.active }).from(handlers); },
  settings: getLossIntakeSettings,
  async tracker(fresh) { if (fresh) clearClaimsTrackerCache(); return getClaimsTrackerIndex(); },
  repo: processorRepository,
  now: () => new Date(),
};
export const lossIntakeProcessorsService = createProcessorService(processorDependencies);
