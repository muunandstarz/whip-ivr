import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { nativeCancelReminderSchema, nativeSetReminderSchema, type AvowRequest } from "../shared/avowprintNative";
import type { AvowSigningReminderRow } from "../drizzle/avowprintReminderSchema";
import type { AvowSigningDependencies, AvowSigningRepository } from "./avowprintSigningService";
import { assertNativeAvowActor, assertAvowNativeOrigin, createAvowPrintSigningService } from "./avowprintSigningService";
import { AVOW_REMINDER_CRON, AVOW_REMINDER_PATH, avowReminderDeploymentReady, avowReminderSession, createAvowReminderService, createAvowReminderHandler, type AvowReminderDependencies } from "./avowprintReminders";
import { AVOW_CONSENT } from "../shared/avowprintNative";
import { encryptAvowBytes, sha256, type AvowActor, type AvowPermissionPolicy } from "./avowprintService";

const dbMock = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("./db", () => ({ getDb: dbMock.getDb }));
vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest: vi.fn() } }));
const copy = <T>(value: T): T => structuredClone(value);
const owner = { user: { id: 7, role: "user" }, req: { headers: { cookie: "app_session_id=end%2Buser; unrelated=abc" } } };
const admin = { user: { id: 9, role: "admin" }, req: owner.req };
const googleOwner = { ...owner, user: { ...owner.user, email: "owner@drivewhip.com", avowGoogleVerified: true as const } };
const secret = "synthetic-reminder-key-not-production";
function fixture(company = false) {
  let now = Date.UTC(2026, 11, 8, 12), queue = Promise.resolve();
  const id = randomUUID(), doc = randomUUID(), token = "t".repeat(43), recipientRowId = randomUUID();
  const signer = { id: "signer", name: "Synthetic Signer", email: "signer@example.test", role: "signer" as const, order: 1, color: "#123456", status: "invited" as const, delivery: "accepted" as const };
  let state = {
    request: { id, documentId: doc, versionId: randomUUID(), ownerUserId: 7, status: "active" as any, createdAt: now - 1_000, expiresAt: now + 30 * 86_400_000, keyId: randomUUID(), completedAt: null, completed: null, audit: null, certificateFingerprint: null,
      snapshot: { avowId: "AVOW-SYNTHETIC", title: "Synthetic Total Loss", claimNumber: "TEST", source: { id: randomUUID(), number: 1, sha256: "a".repeat(64), size: 123, storageKey: "avowprint-private/test", filename: "synthetic.pdf", manifest: { kind: "total_loss", title: "Synthetic Total Loss", claimNumber: "TEST" } }, recipients: [signer], fields: [], routing: "parallel" as const, senderEmail: "owner@example.test", consent: { version: "test", text: AVOW_CONSENT, sha256: "b".repeat(64) } } },
    recipients: [{ id: recipientRowId, requestId: id, recipientId: "signer", signer: copy(signer) as any, tokenHash: sha256(token), tokenEncrypted: encryptAvowBytes(Buffer.from(token), `token:${recipientRowId}`, secret).toString("base64"), revokedAt: null as number | null }],
    deliveries: [{ id: randomUUID(), requestId: id, recipientId: "signer", kind: "invitation" as const, status: "accepted" as any, attempts: 1, messageId: "original-accepted", lastAttemptAt: now - 120_000 }],
    submissions: [] as any[], events: [] as any[], reminders: [] as AvowSigningReminderRow[],
  };
  if (company) state.request.snapshot.source.manifest.kind = "standalone";
  const ownerActor = { id: 7, role: "user", openId: "synthetic-owner", email: " Owner@DriveWhip.COM " };
  let binding: { identity: { userId: number; sub: string; email: string; hd: string }; member: { active: boolean; role: string; claimsAccess: boolean } } | undefined = {
    identity: { userId: 7, sub: "verified-synthetic-google", email: "owner@drivewhip.com", hd: "drivewhip.com" },
    member: { active: true, role: "member", claimsAccess: false },
  };
  const lookup = vi.fn(async () => binding ? [copy(binding)] : []);
  const query: any = { from: () => query, leftJoin: () => query, where: () => query, limit: lookup };
  const database = { select: vi.fn(() => query) };
  if (company) dbMock.getDb.mockResolvedValue(database);
  const marked = (actor: AvowActor) => (actor as AvowActor & { avowGoogleVerified?: true }).avowGoogleVerified === true;
  const permissions: AvowPermissionPolicy = {
    scope: vi.fn(async requested => company && requested === doc),
    applications: vi.fn(async actor => ({ claimsDesk: !marked(actor), workspace: marked(actor), workspaceAdmin: false, companyOwner: false })),
    resource: vi.fn(async (actor, requested, mode) => {
      const allowed = company ? marked(actor) : !marked(actor);
      if (requested !== doc || !allowed || (mode === "write" && actor.id !== 7)) throw new TRPCError({ code: "NOT_FOUND" });
    }),
  };
  const repo: AvowSigningRepository = {
    transaction: async fn => { let release!: () => void; const previous = queue; queue = new Promise<void>(r => { release = r; }); await previous; const before = copy(state); try { return await fn(repo); } catch (e) { state = before; throw e; } finally { release(); } },
    ownerActor: async requested => requested === ownerActor.id ? copy(ownerActor) : undefined,
    request: async requested => requested === id ? copy(state.request) as any : undefined,
    recipients: async () => copy(state.recipients), deliveries: async () => copy(state.deliveries), submissions: async () => copy(state.submissions), events: async () => copy(state.events), key: async () => undefined,
    reminders: async () => copy(state.reminders), reminderByTaskUid: async task => copy(state.reminders.find(r => r.scheduleCronTaskUid === task)),
    saveReminder: async row => { const index = state.reminders.findIndex(r => r.requestId === row.requestId && r.recipientId === row.recipientId); if (index < 0) state.reminders.push(copy(row)); else state.reminders[index] = copy(row); },
    insertEvent: async row => { state.events.push(copy(row)); },
    patchDelivery: async (deliveryId, patch) => { Object.assign(state.deliveries.find(d => d.id === deliveryId)!, copy(patch)); },
    patchRecipient: async (recipientId, patch) => { Object.assign(state.recipients.find(r => r.id === recipientId)!, copy(patch)); },
  } as AvowSigningRepository;
  const create = vi.fn(async () => ({ taskUid: `task-${randomUUID()}` })), update = vi.fn(async () => ({})), remove = vi.fn(async () => {}), session = vi.fn(async () => "end+user"), deployed = vi.fn(() => true), notify = vi.fn(async (_input: Parameters<AvowSigningDependencies["notify"]>[0]) => ({ messageId: "reminder-accepted" }));
  const dependencies = { repository: async () => repo, ...(company ? { permissions } : {}), secret: () => secret, now: () => now, id: randomUUID, origin: () => "https://app.example.test", notify, reminders: { create, update, remove, session, deployed } };
  const native = createAvowPrintSigningService(dependencies);
  const input = { id, recipientId: "signer", invitationAttempts: 1, firstAt: now + 300_000, repeatDays: 1 as 0 | 1 | 3 | 7 };
  return { native, dependencies, repo, ownerActor, binding: () => binding!, unbind: () => { binding = undefined; }, lookup, database, permissions, state: () => state, create, update, remove, session, deployed, notify, input, token, now: () => now, clock: (value: number) => { now = value; }, cancel: () => ({ id, recipientId: "signer", reminderId: state.reminders[0].id }), due: () => { now = state.reminders[0].nextAt!; }, task: () => state.reminders[0].scheduleCronTaskUid! };
}

describe("durable unsigned signer reminders (synthetic only)", () => {
  it("validates exact strict contracts, including one-time scheduling and schedule-generation cancellation", () => {
    const f = fixture(); expect(nativeSetReminderSchema.parse({ ...f.input, repeatDays: 0 })).toMatchObject({ repeatDays: 0 });
    for (const patch of [{ repeatDays: 2 }, { firstAt: "tomorrow" }, { firstAt: NaN }, { firstAt: 1.5 }, { taskUid: "attacker" }, { reminderId: randomUUID() }, { invitationAttempts: -1 }]) expect(() => nativeSetReminderSchema.parse({ ...f.input, ...patch })).toThrow();
    expect(() => nativeCancelReminderSchema.parse({ id: f.input.id, recipientId: "signer" })).toThrow();
  });
  it("creates end-user five-minute Heartbeat, returns private DTO and leaves frozen evidence and private tokens intact", async () => {
    const f = fixture(), before = copy(f.state()); const result = await f.native.setReminder(owner, f.input);
    expect(f.create).toHaveBeenCalledWith(expect.objectContaining({ cron: AVOW_REMINDER_CRON, path: AVOW_REMINDER_PATH }), "end+user");
    expect(f.create.mock.calls[0][0]).not.toHaveProperty("payload");
    expect(result.recipients[0].reminder).toMatchObject({ status: "scheduled", nextAt: f.input.firstAt, repeatDays: 1 });
    expect(f.state().request).toEqual(before.request); expect(f.state().recipients).toEqual(before.recipients); expect(f.state().submissions).toEqual(before.submissions); expect(f.state().deliveries).toEqual(before.deliveries);
    expect(JSON.stringify(result)).not.toContain(f.token); expect(JSON.stringify(result)).not.toContain(f.task()); expect(JSON.stringify(result)).not.toContain("tokenEncrypted"); expect(f.notify).not.toHaveBeenCalled();
  });
  it("fails before platform actions for undeployed, unauthorized, cross-origin, stale, expired or invalid-time requests", async () => {
    const f = fixture(); f.deployed.mockReturnValue(false); await expect(f.native.setReminder(owner, f.input)).rejects.toMatchObject({ code: "PRECONDITION_FAILED" }); f.deployed.mockReturnValue(true);
    for (const context of [{ user: null }, { ...owner, user: { id: 7, role: "user", isCron: true } }, { ...owner, user: { id: 8, role: "user" } }, { ...owner, req: { headers: { cookie: "whip_handler_preview=1" } } }, { ...owner, req: { headers: { origin: "https://evil.test" } } }]) await expect(f.native.setReminder(context, f.input)).rejects.toBeDefined();
    await expect(f.native.setReminder(owner, { ...f.input, invitationAttempts: 0 })).rejects.toMatchObject({ code: "CONFLICT" });
    for (const firstAt of [f.now(), f.state().request.expiresAt]) await expect(f.native.setReminder(owner, { ...f.input, firstAt })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(f.create).not.toHaveBeenCalled(); expect(f.update).not.toHaveBeenCalled(); expect(f.state().reminders).toHaveLength(0);
  });
  it.each(["signed", "signed-time", "submission", "cc", "waiting", "revoked", "declined-recipient", "voided", "declined", "completing", "completed", "expired", "pending", "uncertain"])("rejects %s at set without resetting outbox", async kind => {
    const f = fixture(); const signer = f.state().recipients[0];
    if (["signed", "waiting"].includes(kind)) signer.signer.status = kind;
    else if (kind === "signed-time") signer.signer.signedAt = f.now();
    else if (kind === "submission") f.state().submissions.push({ recipientId: "signer" });
    else if (kind === "cc") signer.signer.role = "cc";
    else if (kind === "revoked") signer.revokedAt = f.now();
    else if (kind === "declined-recipient") signer.signer.declinedAt = f.now();
    else if (kind === "expired") f.clock(f.state().request.expiresAt + 1);
    else if (["pending", "uncertain"].includes(kind)) f.state().deliveries[0].status = kind;
    else f.state().request.status = kind;
    const before = copy(f.state()); await expect(f.native.setReminder(owner, f.input)).rejects.toBeDefined(); expect(f.state()).toEqual(before); expect(f.create).not.toHaveBeenCalled();
  });
  it("evaluates due-time independent of page openness and fences duplicate/concurrent callbacks", async () => {
    const f = fixture(); await f.native.setReminder(owner, f.input); expect(await f.native.reminderHeartbeat("unknown-task")).toMatchObject({ skipped: "orphan" });
    await f.native.reminderHeartbeat(f.task()); expect(f.notify).not.toHaveBeenCalled(); f.due();
    await Promise.all([f.native.reminderHeartbeat(f.task()), f.native.reminderHeartbeat(f.task()), f.native.reminderHeartbeat(f.task())]);
    expect(f.notify).toHaveBeenCalledTimes(1); expect(f.notify.mock.calls[0][0].text).toContain(f.token); expect(f.state().deliveries[0].attempts).toBe(2); expect(f.state().reminders[0]).toMatchObject({ status: "scheduled", nextAt: f.now() + 86_400_000 });
    expect(f.notify.mock.calls[0][0].subject).toBe("AvowPrint: Synthetic Total Loss");
    expect(f.notify.mock.calls[0][0].html).toContain("Total Loss settlement packet");
    expect(f.notify.mock.calls[0][0].html).toContain("avowprint-official-wordmark_49d55a0f.png");
    expect(f.notify.mock.calls[0][0].html).toContain("whip-official-email_e2c32253.png");
    await f.native.reminderHeartbeat(f.task()); expect(f.notify).toHaveBeenCalledTimes(1);
  });
  it("handles one-time reminders without replay on platform retries", async () => {
    const f = fixture(); await f.native.setReminder(owner, { ...f.input, repeatDays: 0 }); f.due(); await f.native.reminderHeartbeat(f.task());
    expect(f.state().reminders[0]).toMatchObject({ status: "completed", nextAt: null }); await f.native.reminderHeartbeat(f.task()); expect(f.notify).toHaveBeenCalledTimes(1);
  });
  it.each(["signed", "signed-time", "submission", "cc", "waiting", "voided", "declined", "completed", "completing", "expired"])("automatically stops a %s recipient before due without sending", async kind => {
    const f = fixture(); await f.native.setReminder(owner, f.input);
    if (["signed", "waiting"].includes(kind)) f.state().recipients[0].signer.status = kind;
    else if (kind === "signed-time") f.state().recipients[0].signer.signedAt = f.now();
    else if (kind === "submission") f.state().submissions.push({ recipientId: "signer" });
    else if (kind === "cc") f.state().recipients[0].signer.role = "cc";
    else if (kind === "expired") f.clock(f.state().request.expiresAt + 1);
    else f.state().request.status = kind;
    await f.native.reminderHeartbeat(f.task()); expect(f.state().reminders[0]).toMatchObject({ status: "completed", nextAt: null }); expect(f.notify).not.toHaveBeenCalled();
  });
  it.each(["uncertain", "pending"])("pauses %s delivery without blind retry", async status => {
    const f = fixture(); await f.native.setReminder(owner, f.input); f.state().deliveries[0].status = status; f.due(); await f.native.reminderHeartbeat(f.task()); await f.native.reminderHeartbeat(f.task());
    expect(f.notify).not.toHaveBeenCalled(); expect(f.state().reminders[0].status).toBe("paused"); expect(f.state().deliveries[0].status).toBe(status);
  });
  it.each(["definite failure", "ambiguous acceptance"])("keeps a %s reminder paused and never automatically retries it", async kind => {
    const f = fixture(); await f.native.setReminder(owner, f.input); f.due(); f.notify.mockRejectedValueOnce(Object.assign(new Error("synthetic provider failure"), { deliveryUncertain: kind === "ambiguous acceptance" }));
    await f.native.reminderHeartbeat(f.task()); expect(f.state().reminders[0].status).toBe("paused"); expect(f.state().deliveries[0].status).toBe(kind === "ambiguous acceptance" ? "uncertain" : "failed");
    f.clock(f.now() + 10 * 86_400_000); await f.native.reminderHeartbeat(f.task()); expect(f.notify).toHaveBeenCalledTimes(1);
  });
  it("respects accepted-invitation cooldown and sends only the selected recipient", async () => {
    const f = fixture(); await f.native.setReminder(owner, f.input); f.due(); f.state().deliveries[0].lastAttemptAt = f.now() - 1_000;
    f.state().deliveries.push({ ...copy(f.state().deliveries[0]), id: randomUUID(), recipientId: "other", status: "failed" });
    await f.native.reminderHeartbeat(f.task()); expect(f.notify).not.toHaveBeenCalled(); expect(f.state().reminders[0].status).toBe("scheduled"); f.due(); await f.native.reminderHeartbeat(f.task()); expect(f.notify).toHaveBeenCalledTimes(1); expect(f.state().deliveries[1].status).toBe("failed");
  });
  it("cancels durably, fences replacement generations and permits native admin", async () => {
    const f = fixture(); const first = await f.native.setReminder(owner, f.input), oldId = first.recipients[0].reminder!.id;
    const replacement = await f.native.setReminder(admin, { ...f.input, repeatDays: 3 }); expect(replacement.recipients[0].reminder!.id).not.toBe(oldId); expect(f.create).toHaveBeenCalledTimes(1); expect(f.update).toHaveBeenCalledTimes(1);
    await expect(f.native.cancelReminder(owner, { ...f.cancel(), reminderId: oldId })).rejects.toMatchObject({ code: "CONFLICT" }); expect(f.remove).not.toHaveBeenCalled();
    const task = f.task(); const stopped = await f.native.cancelReminder(owner, f.cancel()); expect(stopped.recipients[0].reminder?.status).toBe("cancelled"); expect(f.remove).toHaveBeenCalledWith(task, "end+user"); expect(f.state().reminders[0].scheduleCronTaskUid).toBeNull(); expect(await f.native.reminderHeartbeat(task)).toMatchObject({ skipped: "orphan" });
  });
  it("keeps cancellation durable if platform deletion fails; replacement uses a fresh task UID", async () => {
    const f = fixture(); await f.native.setReminder(owner, f.input); const oldTask = f.task(); f.remove.mockRejectedValueOnce(new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "synthetic" }));
    await expect(f.native.cancelReminder(owner, f.cancel())).rejects.toBeDefined(); expect(f.state().reminders[0]).toMatchObject({ status: "cancelled", scheduleCronTaskUid: oldTask }); await f.native.reminderHeartbeat(oldTask); expect(f.notify).not.toHaveBeenCalled();
    await f.native.setReminder(owner, f.input); expect(f.task()).not.toBe(oldTask); expect(f.create).toHaveBeenCalledTimes(2); expect(await f.native.reminderHeartbeat(oldTask)).toMatchObject({ skipped: "orphan" });
  });
  it("rolls back failed schedule persistence and never lets an orphan callback send", async () => {
    const f = fixture(); const write = vi.spyOn(f.repo, "saveReminder").mockRejectedValueOnce(new Error("synthetic persistence failure")); await expect(f.native.setReminder(owner, f.input)).rejects.toThrow("synthetic persistence failure"); write.mockRestore();
    expect(f.state().reminders).toHaveLength(0); const created = await f.create.mock.results[0].value; expect(f.remove).toHaveBeenCalledWith(created.taskUid, "end+user"); expect(await f.native.reminderHeartbeat(created.taskUid)).toMatchObject({ skipped: "orphan" }); expect(f.notify).not.toHaveBeenCalled();
  });
  it("cancels a claimed reminder before its outbox network claim without sending or incrementing attempts", async () => {
    const f = fixture(); await f.native.setReminder(owner, f.input); f.due(); const task = f.task();
    const lookup = f.repo.deliveries!; let release!: () => void, signal!: () => void;
    const claimed = new Promise<void>(r => { signal = r; }); const barrier = new Promise<void>(r => { release = r; }); let blocked = false;
    vi.spyOn(f.repo, "deliveries").mockImplementation(async request => { if (!blocked && f.state().reminders[0].status === "paused") { blocked = true; signal(); await barrier; } return lookup(request); });
    const sweep = f.native.reminderHeartbeat(task); await claimed;
    const cancelled = await f.native.cancelReminder(owner, f.cancel()); expect(cancelled.recipients[0].reminder?.status).toBe("cancelled"); release(); await sweep;
    expect(f.notify).not.toHaveBeenCalled(); expect(f.state().deliveries[0].attempts).toBe(1); expect(f.state().deliveries[0].status).toBe("failed");
  });
  it("never resets an uncertain in-flight outbox when cancellation races an already-started email", async () => {
    const f = fixture(); await f.native.setReminder(owner, f.input); f.due(); const task = f.task(); let release!: () => void, signal!: () => void;
    const sending = new Promise<void>(r => { signal = r; }), barrier = new Promise<void>(r => { release = r; });
    f.notify.mockImplementationOnce(async () => { signal(); await barrier; return { messageId: "accepted-after-cancel" }; });
    const sweep = f.native.reminderHeartbeat(task); await sending; expect(f.state().deliveries[0]).toMatchObject({ status: "uncertain", attempts: 2 });
    await f.native.cancelReminder(owner, f.cancel()); expect(f.state().deliveries[0].status).toBe("uncertain"); release(); await sweep;
    expect(f.state().reminders[0].status).toBe("cancelled"); expect(f.state().deliveries[0].status).toBe("accepted"); expect(f.notify).toHaveBeenCalledTimes(1);
  });
  it("attempt CAS skips a reminder candidate that was already claimed by a concurrent outbox worker", async () => {
    const f = fixture(); await f.native.setReminder(owner, f.input); f.due(); const lookup = f.repo.deliveries!; let calls = 0;
    vi.spyOn(f.repo, "deliveries").mockImplementation(async request => { if (f.state().reminders[0].status === "paused" && ++calls === 2) { f.state().deliveries[0].status = "uncertain"; f.state().deliveries[0].attempts++; } return lookup(request); });
    await f.native.reminderHeartbeat(f.task()); expect(f.notify).not.toHaveBeenCalled(); expect(f.state().reminders[0].status).toBe("paused"); expect(f.state().deliveries[0]).toMatchObject({ status: "uncertain", attempts: 2 });
  });
  it("stops a signed signer even if their previous invitation is inside cooldown", async () => {
    const f = fixture(); await f.native.setReminder(owner, f.input); f.state().recipients[0].signer.status = "signed"; f.state().deliveries[0].lastAttemptAt = f.now();
    await f.native.reminderHeartbeat(f.task()); expect(f.state().reminders[0].status).toBe("completed"); expect(f.notify).not.toHaveBeenCalled();
  });
  it("surfaces compensating cleanup failure rather than silently leaving an enabled orphan", async () => {
    const f = fixture(); vi.spyOn(f.repo, "saveReminder").mockRejectedValueOnce(new Error("synthetic persistence failure")); f.remove.mockRejectedValueOnce(new Error("synthetic cleanup failure")); const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(f.native.setReminder(owner, f.input)).rejects.toMatchObject({ code: "PRECONDITION_FAILED", message: expect.stringContaining("cleanup needs administrator review") }); expect(f.state().reminders).toHaveLength(0); expect(log).toHaveBeenCalled(); log.mockRestore();
  });
});

describe("persisted Google owner proof is internal to scheduled company reminders", () => {
  it("sends a due company reminder without a live Google cookie and preserves frozen evidence", async () => {
    const f = fixture(true);
    await f.native.setReminder(googleOwner, f.input);
    expect(f.lookup).not.toHaveBeenCalled();
    const before = copy(f.state().request), ownerBefore = copy(f.ownerActor);
    f.session.mockClear(); f.due();
    await f.native.reminderHeartbeat(f.task());
    expect(f.notify).toHaveBeenCalledTimes(1);
    expect(f.lookup).toHaveBeenCalledTimes(4); // sweep, flush claim, pre-send, final schedule.
    expect(f.session).not.toHaveBeenCalled();
    expect(f.ownerActor).toEqual(ownerBefore);
    expect(f.ownerActor).not.toHaveProperty("avowGoogleVerified");
    expect(f.state().request).toEqual(before);
    expect(f.state().reminders[0].status).toBe("scheduled");
  });
  it("never upgrades an ordinary public company actor or consults the scheduled proof", async () => {
    const f = fixture(true), before = copy(f.state());
    await expect(f.native.setReminder(owner, f.input)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.state()).toEqual(before); expect(f.create).not.toHaveBeenCalled(); expect(f.lookup).not.toHaveBeenCalled();
  });
  it.each(["inactive", "no-role"])("keeps due reminders admitted with sound Google binding and %s metadata", async kind => {
    const f = fixture(true); await f.native.setReminder(googleOwner, f.input);
    if (kind === "inactive") f.binding().member.active = false;
    else f.binding().member.role = "none";
    const before = copy(f.state().request); f.due(); await f.native.reminderHeartbeat(f.task());
    expect(f.notify).toHaveBeenCalledTimes(1); expect(f.state().reminders[0].status).toBe("scheduled"); expect(f.state().request).toEqual(before);
  });
  it.each(["missing-binding", "different-id", "different-email", "missing-owner-email", "suffix-domain", "subdomain", "hd-suffix", "hd-subdomain", "empty-sub", "storage-unavailable", "storage-error"])('stops on %s before any delivery claim', async kind => {
    const f = fixture(true); await f.native.setReminder(googleOwner, f.input); f.due();
    if (kind === "missing-binding") f.unbind();
    else if (kind === "different-id") f.binding().identity.userId = 8;
    else if (kind === "different-email") f.binding().identity.email = "other@drivewhip.com";
    else if (kind === "missing-owner-email") f.ownerActor.email = "";
    else if (kind === "suffix-domain" || kind === "subdomain") {
      const email = kind === "suffix-domain" ? "owner@drivewhip.com.evil.test" : "owner@sub.drivewhip.com";
      f.ownerActor.email = email; f.binding().identity.email = email;
    } else if (kind === "hd-suffix") f.binding().identity.hd = "drivewhip.com.evil.test";
    else if (kind === "hd-subdomain") f.binding().identity.hd = "sub.drivewhip.com";
    else if (kind === "empty-sub") f.binding().identity.sub = "";
    else if (kind === "storage-unavailable") dbMock.getDb.mockResolvedValue(undefined);
    else f.lookup.mockRejectedValue(new Error("synthetic identity query error"));
    await f.native.reminderHeartbeat(f.task());
    expect(f.state().reminders[0]).toMatchObject({ status: "cancelled", nextAt: null });
    expect(f.state().deliveries[0]).toMatchObject({ status: "accepted", attempts: 1 });
    expect(f.notify).not.toHaveBeenCalled();
  });
  it("accepts the other exact company domain and normalized owner email", async () => {
    const f = fixture(true); await f.native.setReminder(googleOwner, f.input);
    f.ownerActor.email = " OWNER@DriveWhip.PAGE "; f.binding().identity.email = "owner@drivewhip.page"; f.binding().identity.hd = "drivewhip.page";
    f.due(); await f.native.reminderHeartbeat(f.task()); expect(f.notify).toHaveBeenCalledTimes(1);
  });
  it.each([2, 3])("revalidates persisted binding at scheduled authorization check %s before sending", async revokedCheck => {
    const f = fixture(true); await f.native.setReminder(googleOwner, f.input); f.due();
    let checks = 0;
    f.lookup.mockImplementation(async () => { if (++checks >= revokedCheck) return []; return [copy(f.binding())]; });
    await f.native.reminderHeartbeat(f.task());
    expect(f.notify).not.toHaveBeenCalled(); expect(f.state().reminders[0].status).toBe("cancelled");
    expect(f.state().deliveries[0].attempts).toBe(revokedCheck === 2 ? 1 : 2);
  });
  it("checks exact task attachment before resolving the scheduled company actor", async () => {
    const f = fixture(true); await f.native.setReminder(googleOwner, f.input);
    await f.native.reminderHeartbeat("attacker-task"); expect(f.lookup).not.toHaveBeenCalled();
    await f.native.cancelReminder(googleOwner, f.cancel());
    await f.native.reminderHeartbeat("attacker-task"); expect(f.lookup).not.toHaveBeenCalled(); expect(f.notify).not.toHaveBeenCalled();
  });
  it("keeps legacy owner authorization unmarked and never reads Google binding storage", async () => {
    const f = fixture();
    const service = createAvowPrintSigningService({ ...f.dependencies, permissions: f.permissions });
    await service.setReminder(owner, f.input); f.due(); await service.reminderHeartbeat(f.task());
    expect(f.notify).toHaveBeenCalledTimes(1); expect(f.lookup).not.toHaveBeenCalled();
    expect(f.permissions.resource).toHaveBeenCalledWith(expect.not.objectContaining({ avowGoogleVerified: true }), f.state().request.documentId, "write");
  });
  it("rejects Google-only public set before any Heartbeat action and accepts only the matching native cookie", async () => {
    const f = fixture(true), { sdk } = await import("./_core/sdk");
    const service = createAvowPrintSigningService({ ...f.dependencies, reminders: { ...f.dependencies.reminders, session: avowReminderSession } });
    const googleOnly = { ...googleOwner, req: { headers: { cookie: "avow_google_session=google-jwt" } } };
    vi.mocked(sdk.authenticateRequest).mockClear();
    await expect(service.setReminder(googleOnly, f.input)).rejects.toMatchObject({ code: "PRECONDITION_FAILED", message: expect.stringContaining("matching Claims application session") });
    expect(sdk.authenticateRequest).not.toHaveBeenCalled(); expect(f.create).not.toHaveBeenCalled(); expect(f.state().reminders).toHaveLength(0);
    vi.mocked(sdk.authenticateRequest).mockResolvedValue({ id: 7 } as any);
    await service.setReminder(googleOwner, f.input);
    expect(f.create).toHaveBeenCalledWith(expect.anything(), "end+user"); expect(f.lookup).not.toHaveBeenCalled();
  });
});

describe("persisted scope reminder email links (synthetic only)", () => {
  it.each([true, false])("uses persisted company=%s scope without changing the issued invitation or signing evidence", async company => {
    const f = fixture(company);
    const native = createAvowPrintSigningService({ ...f.dependencies, permissions: f.permissions });
    const context = {
      ...(company ? googleOwner : owner),
      workspaceUser: { id: 91, avowGoogleVerified: true as const },
      req: { headers: { ...owner.req.headers, host: company ? "whipclaimsivr.com" : "avowprint.drivewhip.com", "x-forwarded-host": "untrusted.example.test" } },
    };
    const before = copy(f.state());
    await native.setReminder(context, f.input); f.due();
    await native.reminderHeartbeat(f.task());
    expect(f.notify).toHaveBeenCalledTimes(1);
    const message = f.notify.mock.calls[0][0];
    const origin = company ? "https://avowprint.drivewhip.com" : "https://app.example.test";
    const url = `${origin}/avowprint/sign#token=${f.token}`;
    expect(message.text).toContain(url); expect(message.html).toContain(`href="${url}"`);
    expect(message.text).not.toContain(company ? "https://app.example.test/avowprint/" : "https://avowprint.drivewhip.com/avowprint/");
    expect(f.permissions.scope).toHaveBeenCalledWith(f.state().request.documentId);
    expect(f.state().request).toEqual(before.request);
    expect(f.state().submissions).toEqual(before.submissions);
    expect(f.state().recipients[0].tokenHash).toBe(before.recipients[0].tokenHash);
    expect(f.state().recipients[0].tokenEncrypted).toBe(before.recipients[0].tokenEncrypted);
    expect(f.state().recipients[0].revokedAt).toBe(before.recipients[0].revokedAt);
    expect(f.state().deliveries[0].attempts).toBe(2);
    if (company) expect(message.html).not.toContain("whipclaimsivr.com");
    if (!company) expect(f.lookup).not.toHaveBeenCalled();
  });
});

describe("authenticated Heartbeat boundary", () => {
  function response() { const res = { code: 200, body: null as any, setHeader: vi.fn(), status(code: number) { this.code = code; return this; }, json(body: unknown) { this.body = body; return this; } }; return res; }
  it("rejects real users and unauthenticated callbacks; authentic taskUid is the only sweep input", async () => {
    const sweep = vi.fn(async () => ({ skipped: "orphan" }));
    for (const user of [null, { id: 7, isCron: false, taskUid: "fake" }, { isCron: true }]) { const authenticate = vi.fn(async () => { if (!user) throw new Error("invalid"); return user as any; }); const res = response(); await createAvowReminderHandler({ sweep }, authenticate)({ body: { id: "attacker", taskUid: "attacker" } } as any, res as any); expect(res.code).toBe(user ? 403 : 401); }
    expect(sweep).not.toHaveBeenCalled(); const res = response(); await createAvowReminderHandler({ sweep }, vi.fn(async () => ({ isCron: true, taskUid: "authenticated-task" }) as any))({ body: { taskUid: "attacker" } } as any, res as any); expect(sweep).toHaveBeenCalledWith("authenticated-task"); expect(res.code).toBe(200);
  });
  it("JSON-encodes sanitized errors and never leaks raw tokens or request body", async () => {
    const res = response(); await createAvowReminderHandler({ sweep: vi.fn(async () => { throw new Error("token=private-secret db password"); }) }, vi.fn(async () => ({ isCron: true, taskUid: "test-task" }) as any))({ body: { token: "also-private" } } as any, res as any);
    expect(res.code).toBe(500); expect(res.body).toHaveProperty("stack"); expect(res.body.context.taskUid).toBe("test-task"); expect(JSON.stringify(res.body)).not.toMatch(/private-secret|also-private|db password/);
  });
  it("requires a decoded native app session and never falls back to project-owner scheduling", async () => {
    const { sdk } = await import("./_core/sdk"); vi.mocked(sdk.authenticateRequest).mockResolvedValue({ id: 7 } as any);
    expect(await avowReminderSession(owner, owner.user)).toBe("end+user"); await expect(avowReminderSession({ ...owner, req: { headers: {} } }, owner.user)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    vi.mocked(sdk.authenticateRequest).mockResolvedValue({ id: 8 } as any); await expect(avowReminderSession(owner, owner.user)).rejects.toMatchObject({ code: "FORBIDDEN" });
    vi.mocked(sdk.authenticateRequest).mockResolvedValue({ id: 7, isCron: true } as any); await expect(avowReminderSession(owner, owner.user)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("never substitutes Google JWT, another account, or cron credentials for the matching Manus session", async () => {
    const { sdk } = await import("./_core/sdk");
    for (const user of [{ id: 8 }, { id: 7, isCron: true }]) {
      vi.mocked(sdk.authenticateRequest).mockResolvedValue(user as any);
      await expect(avowReminderSession(googleOwner, googleOwner.user)).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    }
    vi.mocked(sdk.authenticateRequest).mockRejectedValue(new Error("invalid Manus cookie"));
    await expect(avowReminderSession(googleOwner, googleOwner.user)).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(avowReminderSession({ ...googleOwner, req: { headers: { cookie: "avow_google_session=google-jwt; app_session_id=" } } }, googleOwner.user)).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    vi.mocked(sdk.authenticateRequest).mockResolvedValue({ id: 7 } as any);
    expect(await avowReminderSession(googleOwner, googleOwner.user)).toBe("end+user");
  });
  it("fails closed outside production and supports an optional explicit false kill switch", () => {
    const env = { node: process.env.NODE_ENV, flag: process.env.AVOWPRINT_REMINDERS_DEPLOYED };
    try { process.env.NODE_ENV = "test"; process.env.AVOWPRINT_REMINDERS_DEPLOYED = "true"; expect(avowReminderDeploymentReady()).toBe(false); process.env.NODE_ENV = "production"; process.env.AVOWPRINT_REMINDERS_DEPLOYED = "false"; expect(avowReminderDeploymentReady()).toBe(false); delete process.env.AVOWPRINT_REMINDERS_DEPLOYED; expect(avowReminderDeploymentReady()).toBe(true); }
    finally { if (env.node === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = env.node; if (env.flag === undefined) delete process.env.AVOWPRINT_REMINDERS_DEPLOYED; else process.env.AVOWPRINT_REMINDERS_DEPLOYED = env.flag; }
  });
});
