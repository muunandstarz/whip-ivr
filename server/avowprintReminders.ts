import { TRPCError } from "@trpc/server";
import { parse as parseCookie } from "cookie";
import type { Request, Response } from "express";
import { COOKIE_NAME } from "../shared/const";
import { nativeCancelReminderSchema, nativeSetReminderSchema, type AvowCancelReminderInput, type AvowSetReminderInput, type AvowRequest } from "../shared/avowprintNative";
import type { AvowSigningReminderRow as ReminderRow } from "../drizzle/avowprintReminderSchema";
import type { AvowSigningRequestRow as RequestRow, AvowSigningRecipientRow as RecipientRow, AvowSigningDeliveryRow as DeliveryRow, AvowSigningSubmissionRow as SubmissionRow } from "../drizzle/avowprintSigningSchema";
import type { AvowActor, AvowContext } from "./avowprintService";
import type { AvowSigningRepository } from "./avowprintSigningService";
import { createHeartbeatJob, deleteHeartbeatJob, updateHeartbeatJob } from "./_core/heartbeat";
import { sdk } from "./_core/sdk";

export const AVOW_REMINDER_PATH = "/api/scheduled/avowprintSigningReminder";
export const AVOW_REMINDER_CRON = "0 */5 * * * *";
const DAY = 86_400_000;
const fail = (code: "UNAUTHORIZED" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "PRECONDITION_FAILED" | "BAD_REQUEST", message: string): never => { throw new TRPCError({ code, message }); };
export function avowReminderDeploymentReady() {
  // Production includes this callback code. Review/apply migration, checkpoint,
  // and Publish before schedule actions. Explicit false is an optional kill switch.
  return process.env.NODE_ENV === "production" && process.env.AVOWPRINT_REMINDERS_DEPLOYED !== "false";
}
export async function avowReminderSession(context: AvowContext, actor: AvowActor) {
  const header = context.req?.headers?.cookie;
  const token = parseCookie(typeof header === "string" ? header : "")[COOKIE_NAME];
  const google = (actor as AvowActor & { avowGoogleVerified?: true }).avowGoogleVerified === true;
  const matchingSession = "Reminder scheduling requires a matching Claims application session for this native account. Sign in to Claims with the same account before managing reminders.";
  if (!token) return fail(google ? "PRECONDITION_FAILED" : "UNAUTHORIZED", google ? matchingSession : "Sign in with an application session to manage reminders.");
  let user;
  try { user = await sdk.authenticateRequest(context.req as Request); }
  catch (error) { if (google) return fail("PRECONDITION_FAILED", matchingSession); throw error; }
  if (user.isCron || user.id !== actor.id) return fail(google ? "PRECONDITION_FAILED" : "FORBIDDEN", google ? matchingSession : "Reminder scheduling requires the native account's application session.");
  return token; // Decoded cookie value, never the raw Cookie header or owner fallback.
}
export interface AvowReminderDependencies {
  repository(): Promise<AvowSigningRepository>;
  actor(context: AvowContext): AvowActor;
  origin(context: AvowContext): void;
  now(): number;
  id(): string;
  deployed(): boolean;
  session(context: AvowContext, actor: AvowActor): Promise<string>;
  create: typeof createHeartbeatJob;
  update: typeof updateHeartbeatJob;
  remove: typeof deleteHeartbeatJob;
  blocked(row: RequestRow, recipient: RecipientRow, delivery: DeliveryRow | undefined, recipients: RecipientRow[], submissions: SubmissionRow[], at?: number): string | null;
  dto(repo: AvowSigningRepository, row: RequestRow): Promise<AvowRequest>;
  authorize?(actor: AvowActor, row: RequestRow): Promise<void>;
  authorizedOwner?(repo: AvowSigningRepository, row: RequestRow): Promise<boolean>;
  event(repo: AvowSigningRepository, requestId: string, type: string, description: string, recipientId?: string): Promise<void>;
  flush(requestId: string, deliveryId: string, claim?: { taskUid: string; id: string; revision: number; attempts: number }): Promise<void>;
}
function reminderStore(repo: AvowSigningRepository) {
  if (!repo.reminders || !repo.reminderByTaskUid || !repo.saveReminder) return fail("PRECONDITION_FAILED", "Apply the reviewed additive reminder migration before use.");
  return { rows: repo.reminders.bind(repo), byTask: repo.reminderByTaskUid.bind(repo), save: repo.saveReminder.bind(repo) };
}
async function owned(repo: AvowSigningRepository, id: string, actor: AvowActor) {
  const row = await repo.request(id, true);
  if (!row || (row.ownerUserId !== actor.id && actor.role !== "admin")) return fail("NOT_FOUND", "AvowPrint signing request not found.");
  return row;
}
export function createAvowReminderService(deps: AvowReminderDependencies) {
  async function result(repo: AvowSigningRepository, id: string, actor: AvowActor) {
    return repo.transaction(async tx => {
      const row = await owned(tx, id, actor);
      await deps.authorize?.(actor, row);
      return deps.dto(tx, row);
    });
  }
  return {
    async set(context: AvowContext, raw: AvowSetReminderInput): Promise<AvowRequest> {
      deps.origin(context);
      const actor = deps.actor(context), input = nativeSetReminderSchema.parse(raw);
      if (!deps.deployed()) return fail("PRECONDITION_FAILED", "Reminders require the reviewed migration and a production deployment before scheduling is enabled.");
      const repo = await deps.repository();
      let created: { taskUid: string; session: string } | undefined;
      try { await repo.transaction(async tx => {
        const row = await owned(tx, input.id, actor);
        await deps.authorize?.(actor, row);
        const rr = await tx.recipients(row.id), recipient = rr.find(r => r.recipientId === input.recipientId);
        if (!recipient) return fail("NOT_FOUND", "Signing recipient not found.");
        const delivery = (await tx.deliveries(row.id)).find(d => d.kind === "invitation" && d.recipientId === input.recipientId);
        if (input.firstAt <= deps.now() || input.firstAt >= row.expiresAt) return fail("BAD_REQUEST", "Choose a future UTC reminder time before the signing link expires.");
        const reason = deps.blocked(row, recipient, delivery, rr, await tx.submissions(row.id), input.firstAt);
        if (reason) return fail("CONFLICT", reason);
        if (!delivery || delivery.attempts !== input.invitationAttempts) return fail("CONFLICT", "Invitation delivery changed. Refresh signing history before setting a reminder.");
        const store = reminderStore(tx), old = (await store.rows(row.id)).find(r => r.recipientId === input.recipientId);
        const session = await deps.session(context, actor);
        const id = deps.id(); // Fresh schedule generation fences stale Stop actions.
        let taskUid = old?.status !== "cancelled" ? old?.scheduleCronTaskUid ?? null : null;
        // Ownership and the request lock precede all platform actions. A callback
        // racing creation is an orphan until persistence commits and cannot send.
        await deps.authorize?.(actor, row);
        if (taskUid) await deps.update(taskUid, { enable: true, cron: AVOW_REMINDER_CRON, path: AVOW_REMINDER_PATH }, session);
        else {
          taskUid = (await deps.create({ name: `avow-sign-reminder-${id}`, cron: AVOW_REMINDER_CRON, path: AVOW_REMINDER_PATH, description: "Evaluate an unsigned AvowPrint signer reminder every five minutes." }, session)).taskUid;
          created = { taskUid, session };
        }
        if (!taskUid || taskUid.length > 65) return fail("PRECONDITION_FAILED", "Heartbeat did not return a valid durable task identifier.");
        await deps.authorize?.(actor, row);
        await store.save({ id, requestId: row.id, recipientId: recipient.recipientId, scheduleCronTaskUid: taskUid, status: "scheduled", nextAt: input.firstAt, repeatDays: input.repeatDays, revision: (old?.revision ?? 0) + 1, updatedAt: deps.now() });
        await deps.event(tx, row.id, "reminder_set", `Native account ${actor.id} scheduled an unsigned signer reminder for ${new Date(input.firstAt).toISOString()}, repeating every ${input.repeatDays} days (0 means one time). Frozen signing evidence is unchanged.`, recipient.recipientId);
      }); } catch (error) {
        if (created?.taskUid) {
          // A commit acknowledgement can fail after actual commit. Do not delete
          // a schedule if its exact generation is already durably attached.
          let attached = false;
          try { attached = !!await reminderStore(repo).byTask(created.taskUid); } catch { /* cleanup still required */ }
          if (!attached) {
            try { await deps.remove(created.taskUid, created.session); }
            catch (cleanupError) {
              if (!(cleanupError instanceof TRPCError && cleanupError.code === "NOT_FOUND")) {
                console.error("[AvowPrint reminders] Unattached Heartbeat cleanup required", { taskUid: created.taskUid });
                return fail("PRECONDITION_FAILED", "Reminder persistence failed and Heartbeat cleanup needs administrator review. Unattached callbacks cannot send email.");
              }
            }
          }
        }
        throw error;
      }
      return result(repo, input.id, actor);
    },
    async cancel(context: AvowContext, raw: AvowCancelReminderInput): Promise<AvowRequest> {
      deps.origin(context);
      const actor = deps.actor(context), input = nativeCancelReminderSchema.parse(raw), repo = await deps.repository();
      const cancellation = await repo.transaction(async tx => {
        const row = await owned(tx, input.id, actor);
        await deps.authorize?.(actor, row);
        if (!(await tx.recipients(row.id)).some(r => r.recipientId === input.recipientId)) return fail("NOT_FOUND", "Signing recipient not found.");
        const store = reminderStore(tx), old = (await store.rows(row.id)).find(r => r.recipientId === input.recipientId);
        if (!old) return null;
        if (old.id !== input.reminderId) return fail("CONFLICT", "The reminder changed. Refresh signing history before stopping it.");
        const session = await deps.session(context, actor);
        await deps.authorize?.(actor, row);
        const updated = { ...old, status: "cancelled" as const, nextAt: null, revision: old.revision + 1, updatedAt: deps.now() };
        // Persist the stop BEFORE remote deletion. Failed deletion remains safely
        // cancelled and retains taskUid so an explicit cancellation can retry.
        await store.save(updated);
        if (old.status === "paused") {
          const delivery = (await tx.deliveries(row.id)).find(d => d.kind === "invitation" && d.recipientId === old.recipientId);
          // Only an unsent claim is pending; once network starts the outbox is
          // uncertain and must never be reset by cancellation.
          if (delivery?.status === "pending") {
            await tx.patchDelivery(delivery.id, { status: "failed" });
            const recipient = (await tx.recipients(row.id)).find(r => r.recipientId === old.recipientId);
            if (recipient) await tx.patchRecipient(recipient.id, { signer: { ...recipient.signer, delivery: "failed", deliveryError: "The queued reminder was cancelled before an email attempt." }, revokedAt: recipient.revokedAt });
          }
        }
        if (old.status !== "cancelled") await deps.event(tx, row.id, "reminder_cancelled", `Native account ${actor.id} cancelled this signer's automatic reminders.`, old.recipientId);
        return { row: updated, session };
      });
      if (cancellation?.row.scheduleCronTaskUid) {
        try { await deps.remove(cancellation.row.scheduleCronTaskUid, cancellation.session); }
        catch (error) { if (!(error instanceof TRPCError && error.code === "NOT_FOUND")) throw error; }
        await repo.transaction(async tx => {
          await tx.request(input.id, true);
          const store = reminderStore(tx), current = (await store.rows(input.id)).find(r => r.id === cancellation.row.id);
          if (current?.revision === cancellation.row.revision) await store.save({ ...current, scheduleCronTaskUid: null });
        });
      }
      return result(repo, input.id, actor);
    },
    async sweep(taskUid: string) {
      if (!deps.deployed()) return { skipped: "deployment-disabled" };
      const repo = await deps.repository(), found = await reminderStore(repo).byTask(taskUid);
      if (!found) return { skipped: "orphan" };
      const job = await repo.transaction(async tx => {
        // Resolve business identity exclusively from authenticated taskUid; body,
        // cron name and account-supplied IDs are never consulted.
        const row = await tx.request(found.requestId, true);
        const store = reminderStore(tx), reminder = await store.byTask(taskUid);
        if (!reminder || reminder.id !== found.id || reminder.status !== "scheduled") return null;
        if (row && deps.authorizedOwner && !await deps.authorizedOwner(tx, row)) {
          await store.save({ ...reminder, status: "cancelled", nextAt: null, revision: reminder.revision + 1, updatedAt: deps.now() });
          await deps.event(tx, row.id, "reminder_access_revoked", "Automatic reminder stopped because the sender no longer has current application or file-write access. Frozen signing evidence and recipient links are unchanged.", reminder.recipientId);
          return null;
        }
        const rr = row ? await tx.recipients(row.id) : [], recipient = rr.find(r => r.recipientId === reminder.recipientId);
        const delivery = row ? (await tx.deliveries(row.id)).find(d => d.kind === "invitation" && d.recipientId === reminder.recipientId) : undefined;
        const ss = row ? await tx.submissions(row.id) : [];
        const reason = row && recipient ? deps.blocked(row, recipient, delivery, rr, ss) : "Request or signer is unavailable.";
        const cooldown = !!reason?.startsWith("Wait one minute after the last accepted invitation");
        // A cooldown is temporary. All other blocked states stop automatic sends.
        if (reason && !cooldown) {
          const status = delivery && ["pending", "uncertain"].includes(delivery.status) && row?.status === "active" && row.expiresAt > deps.now() && recipient?.signer.role === "signer" && ["invited", "viewed"].includes(recipient.signer.status) && !recipient.revokedAt && !recipient.signer.declinedAt && !ss.some(s => s.recipientId === reminder.recipientId) ? "paused" as const : "completed" as const;
          await store.save({ ...reminder, status, nextAt: null, revision: reminder.revision + 1, updatedAt: deps.now() });
          if (row) await deps.event(tx, row.id, "reminder_stopped", `Automatic reminders ${status}: ${reason}`, reminder.recipientId);
          return null;
        }
        if (reminder.nextAt == null || reminder.nextAt > deps.now()) return null;
        if (cooldown) {
          await store.save({ ...reminder, nextAt: Math.max(delivery!.lastAttemptAt! + 60_000, deps.now() + 300_000), revision: reminder.revision + 1, updatedAt: deps.now() });
          return null;
        }
        if (!row || !recipient || !delivery) return null;
        // Durable claim before network: crash/ambiguous acceptance never causes a
        // blind retry. The same request lock fences cancel/submit/manual resend.
        const claimed = { ...reminder, status: "paused" as const, nextAt: null, revision: reminder.revision + 1, updatedAt: deps.now() };
        await store.save(claimed);
        await tx.patchDelivery(delivery.id, { status: "pending", messageId: null });
        const signer = { ...recipient.signer, delivery: "pending" as const }; delete signer.deliveryError;
        await tx.patchRecipient(recipient.id, { signer, revokedAt: recipient.revokedAt });
        await deps.event(tx, row.id, "reminder_attempt", "A due unsigned signer reminder claimed the existing invitation outbox. Frozen bytes, private link and signed evidence are unchanged.", recipient.recipientId);
        return { reminder: claimed, deliveryId: delivery.id, attempts: delivery.attempts };
      });
      if (!job) return { skipped: "not-due-or-stopped" };
      await deps.flush(job.reminder.requestId, job.deliveryId, { taskUid, id: job.reminder.id, revision: job.reminder.revision, attempts: job.attempts });
      await repo.transaction(async tx => {
        const row = await tx.request(job.reminder.requestId, true), store = reminderStore(tx), current = await store.byTask(taskUid);
        if (!current || current.revision !== job.reminder.revision || current.status !== "paused") return;
        if (row && deps.authorizedOwner && !await deps.authorizedOwner(tx, row)) {
          await store.save({ ...current, status: "cancelled", nextAt: null, revision: current.revision + 1, updatedAt: deps.now() });
          return;
        }
        const rr = row ? await tx.recipients(row.id) : [], recipient = rr.find(r => r.recipientId === current.recipientId);
        const delivery = (await tx.deliveries(current.requestId)).find(d => d.id === job.deliveryId);
        const reason = row && recipient ? deps.blocked(row, recipient, delivery, rr, await tx.submissions(row.id), deps.now() + 60_000) : "Unavailable";
        const accepted = delivery?.status === "accepted" && delivery.attempts === job.attempts + 1;
        const nextAt = deps.now() + current.repeatDays * DAY;
        const repeat = accepted && !reason && current.repeatDays > 0 && row && nextAt < row.expiresAt;
        const status = repeat ? "scheduled" as const : accepted || (reason && !["pending", "uncertain", "failed"].includes(delivery?.status ?? "")) ? "completed" as const : "paused" as const;
        await store.save({ ...current, status, nextAt: repeat ? nextAt : null, revision: current.revision + 1, updatedAt: deps.now() });
      });
      return { processed: true };
    },
  };
}

export function createAvowReminderHandler(service: Pick<ReturnType<typeof createAvowReminderService>, "sweep">, authenticate: typeof sdk.authenticateRequest = sdk.authenticateRequest.bind(sdk)) {
  return async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    let taskUid: string | undefined;
    try {
      let user;
      try { user = await authenticate(req); }
      catch { res.status(401).json({ error: "unauthenticated" }); return; }
      if (!user.isCron || !user.taskUid) { res.status(403).json({ error: "cron-only" }); return; }
      taskUid = user.taskUid;
      res.json({ ok: true, ...await service.sweep(taskUid) });
    } catch {
      // Never serialize raw provider/database errors, URLs with tokens, or req.body.
      const error = new Error("AvowPrint reminder evaluation failed. Inspect application logs; do not blindly retry email acceptance.");
      res.status(500).json({ error: error.message, stack: error.stack, context: { url: AVOW_REMINDER_PATH, taskUid }, timestamp: Date.now() });
    }
  };
}
