import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { PDFDocument } from "pdf-lib";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { emptyAttachments } from "../shared/avowprint";
import type { AvowDocumentRow } from "../drizzle/avowprintSchema";
import { createAvowPrintService, encryptAvowBytes, sha256, type AvowActor, type AvowContext, type AvowPermissionPolicy, type AvowRepository } from "./avowprintService";
import { createAvowPrintSigningService, type AvowSigningRepository } from "./avowprintSigningService";

const dbMock = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("./db", () => ({ getDb: dbMock.getDb }));
const now = 1_800_000_000_000;
const secret = "synthetic-workspace-acl-not-production";
const owner: AvowContext = { user: { id: 7, role: "user", openId: "owner-native", email: "owner@drivewhip.com", avowGoogleVerified: true } };
const reader: AvowContext = { user: { id: 8, role: "user", openId: "reader-native", avowGoogleVerified: true } };
const admin: AvowContext = { user: { id: 9, role: "admin", openId: "global-admin", avowGoogleVerified: true } };
function manus(context: AvowContext): AvowContext { const { avowGoogleVerified, ...user } = context.user!; return { ...context, user }; }
function fixture(company = true) {
  const active = new Set([7, 8, 9]);
  const claims = new Set([7, 9, 10]);
  const scopes = new Set<string>();
  const doc: AvowDocumentRow = { id: randomUUID(), ownerUserId: 7, avowId: "AVOW-SYNTHETIC", kind: "standalone", title: "Shared synthetic", claimNumber: null, revision: 1, currentVersionId: null, draft: { tl: null, recipients: [], fields: [], routing: "parallel", attachments: emptyAttachments() }, createdAt: now, updatedAt: now };
  if (company) scopes.add(doc.id);
  const documents = [structuredClone(doc)], events: any[] = [], assets: any[] = [], versions: any[] = [];
  const permissions: AvowPermissionPolicy = {
    applications: vi.fn(async actor => ({ claimsDesk: actor.avowGoogleVerified !== true && claims.has(actor.id), workspace: actor.avowGoogleVerified === true && active.has(actor.id), workspaceAdmin: actor.avowGoogleVerified === true && actor.id === 9, companyOwner: actor.id === 7 })),
    scope: vi.fn(async id => scopes.has(id)),
    resource: vi.fn(async (actor, id, mode) => {
      const d = documents.find(d => d.id === id);
      const scope = scopes.has(id), app = scope ? actor.avowGoogleVerified === true && active.has(actor.id) : actor.avowGoogleVerified !== true && claims.has(actor.id);
      if (!d || !app || (mode === "write" && actor.id !== d.ownerUserId && (scope || actor.role !== "admin"))) throw new TRPCError({ code: "NOT_FOUND" });
    }),
  };
  const repo: AvowRepository = {
    document: vi.fn(async (id, actor) => structuredClone(documents.find(d => d.id === id && (actor.id === d.ownerUserId || actor.role === "admin")))),
    documentForRead: vi.fn(async id => structuredClone(documents.find(d => d.id === id))),
    documents: vi.fn(async actor => structuredClone(documents.filter(d => d.ownerUserId === actor.id && !scopes.has(d.id)))),
    listCompletedRequests: vi.fn(async () => []),
    assets: vi.fn(async id => structuredClone(assets.filter(a => a.documentId === id))), versions: vi.fn(async id => structuredClone(versions.filter(v => v.documentId === id))), events: vi.fn(async id => structuredClone(events.filter(e => e.documentId === id))),
    artifact: vi.fn(async id => structuredClone(assets.find(a => a.id === id))),
    insertDocument: vi.fn(async row => { documents.push(structuredClone(row)); }),
    registerWorkspaceDocument: vi.fn(async id => { scopes.add(id); }),
    insertAssets: vi.fn(async rows => { assets.push(...structuredClone(rows)); }), insertVersion: vi.fn(async row => { versions.push(structuredClone(row)); }), event: vi.fn(async row => { events.push(structuredClone(row)); }),
    hasSigningRequests: vi.fn(async () => false),
    cas: vi.fn(async (id, revision, patch) => { const d = documents.find(d => d.id === id && d.revision === revision); if (!d) return false; Object.assign(d, structuredClone(patch)); return true; }),
    transaction: vi.fn(async fn => { const before = structuredClone({ documents, events, assets, versions, scopes: [...scopes] }); try { return await fn(repo); } catch (error) { documents.splice(0, documents.length, ...before.documents); events.splice(0, events.length, ...before.events); assets.splice(0, assets.length, ...before.assets); versions.splice(0, versions.length, ...before.versions); scopes.clear(); before.scopes.forEach(id => scopes.add(id)); throw error; } }),
  };
  const storage = new Map<string, Buffer>();
  const put = vi.fn(async (key: string, bytes: Buffer) => { storage.set(key, bytes); return { key }; });
  const read = vi.fn(async (key: string) => storage.get(key)!);
  const service = createAvowPrintService({ repository: async () => repo, permissions, put, read, secret: () => secret, id: randomUUID, now: () => now });
  return { doc, documents, events, assets, versions, scopes, active, claims, permissions, repo, service, put, read, storage };
}
async function pdf() { const d = await PDFDocument.create(); d.addPage(); return Buffer.from(await d.save()); }
function signing(f: ReturnType<typeof fixture>) {
  const signer = { id: "signer", name: "Synthetic", email: "synthetic@example.test", role: "signer", order: 1, color: "#123456", status: "invited", delivery: "accepted" };
  const artifactId = randomUUID(), bytes = Buffer.from("retained immutable artifact");
  const artifact = { id: artifactId, key: `avowprint-private/${artifactId}.avowenc`, size: bytes.length, sha256: sha256(bytes) };
  f.storage.set(artifact.key, encryptAvowBytes(bytes, artifactId, secret));
  const row: any = { id: randomUUID(), documentId: f.doc.id, ownerUserId: 7, versionId: randomUUID(), status: "completed", completedAt: now, expiresAt: now + 86_400_000, createdAt: now - 1000, keyId: randomUUID(), completed: artifact, audit: artifact, certificateFingerprint: null, snapshot: { avowId: f.doc.avowId, title: f.doc.title, claimNumber: null, source: { number: 1, sha256: "a".repeat(64), manifest: { kind: "standalone" } }, recipients: [signer], fields: [], routing: "parallel" } };
  const delivery: any = { id: randomUUID(), requestId: row.id, recipientId: "signer", kind: "invitation", status: "accepted", attempts: 1, lastAttemptAt: now - 120000 };
  const recipient: any = { id: randomUUID(), requestId: row.id, recipientId: "signer", signer, revokedAt: null };
  const reminders: any[] = [], events: any[] = [];
  const repo: AvowSigningRepository = ({
    document: async id => f.documents.find(d => d.id === id), ownerActor: async id => ({ id, role: "user", openId: "owner-native", email: "owner@drivewhip.com" }),
    request: async id => id === row.id ? structuredClone(row) : undefined, requests: async () => [structuredClone(row)], forVersion: async () => structuredClone(row),
    recipients: async () => [structuredClone(recipient)], events: async () => structuredClone(events), key: async () => undefined, deliveries: async () => [structuredClone(delivery)], submissions: async () => [],
    reminders: async () => structuredClone(reminders), reminderByTaskUid: async uid => structuredClone(reminders.find(r => r.scheduleCronTaskUid === uid)),
    saveReminder: async r => { const index = reminders.findIndex(m => m.requestId === r.requestId && m.recipientId === r.recipientId); if (index < 0) reminders.push(structuredClone(r)); else reminders[index] = structuredClone(r); },
    insertEvent: async r => { events.push(structuredClone(r)); }, patchDelivery: async (_id, patch) => { Object.assign(delivery, patch); }, patchRecipient: async (_id, patch) => { Object.assign(recipient, patch); },
    transaction: async fn => fn(repo),
  } satisfies Partial<AvowSigningRepository>) as unknown as AvowSigningRepository;
  const notify = vi.fn(async () => ({ messageId: "synthetic-accepted" })), create = vi.fn(async () => ({ taskUid: "synthetic-task" })), remove = vi.fn(async () => {});
  const scheduledActor = vi.fn(async (actor: AvowActor) => actor.id === 7 && actor.email === "owner@drivewhip.com" && f.active.has(actor.id) ? { ...actor, avowGoogleVerified: true as const } : undefined);
  const service = createAvowPrintSigningService({ repository: async () => repo, permissions: f.permissions, scheduledActor, read: f.read, notify, secret: () => secret, now: () => now, id: randomUUID, origin: () => "https://synthetic.example.test", reminders: { deployed: () => true, session: async () => "synthetic-session", create, remove } });
  return { row, repo, service, notify, create, remove, delivery, recipient, reminders, events, bytes };
}
beforeEach(() => { process.env.DATABASE_URL = ""; });

describe("native permanent company file ACL (no database or provider writes)", () => {
  it("permits shared detail reads without fabricated admin identity and disables deletion/write capabilities", async () => {
    const f = fixture();
    const dto = await f.service.get(reader, { id: f.doc.id });
    expect(dto).toMatchObject({ ownerUserId: 7, readOnly: true, canWrite: false, canDeleteDraft: false });
    expect(f.repo.documentForRead).toHaveBeenCalledWith(f.doc.id, false);
    expect(f.events[0].type).toBe("workspace_access");
    expect(await f.service.get(owner, { id: f.doc.id })).toMatchObject({ readOnly: false, canWrite: true, canDeleteDraft: true });
  });
  it.each([reader, admin])("denies nonowner writes, including global/workspace admin, before storage or mutation %#", async ctx => {
    const f = fixture(), input = { id: f.doc.id, revision: 1 };
    for (const op of [() => f.service.authorize(ctx, input.id), () => f.service.save(ctx, { ...input, draft: f.doc.draft }), () => f.service.upload(ctx, { ...input, slot: "document", files: [{ filename: "synthetic.pdf", bytes: Buffer.from("%PDF-") }] }), () => f.service.generate(ctx, input), () => f.service.deleteDraft(ctx, input), () => f.service.send(ctx, { ...input, versionId: randomUUID(), sha256: "a".repeat(64) })]) await expect(op()).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.put).not.toHaveBeenCalled(); expect(f.repo.cas).not.toHaveBeenCalled(); expect(f.events).toEqual([]);
  });
  it("uses the marker only for creation, atomically registers scope, and fails closed when registry persistence fails", async () => {
    const f = fixture();
    const created = await f.service.create({ ...reader, workspace: true }, { kind: "standalone" });
    expect(f.scopes.has(created.id)).toBe(true); expect(f.repo.registerWorkspaceDocument).toHaveBeenCalledWith(created.id, 8);
    const count = f.documents.length;
    vi.mocked(f.repo.registerWorkspaceDocument!).mockRejectedValueOnce(new Error("synthetic registration failure"));
    await expect(f.service.create({ ...reader, workspace: true }, { kind: "standalone" })).rejects.toThrow("synthetic registration failure");
    expect(f.documents).toHaveLength(count);
    delete f.repo.registerWorkspaceDocument;
    await expect(f.service.create({ ...reader, workspace: true }, { kind: "standalone" })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(f.documents).toHaveLength(count);
    await expect(f.service.create({ ...reader, workspace: true }, { kind: "total_loss" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(f.service.create(reader, { kind: "standalone" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("passes selected folder registration inside native creation and rolls back every document/scope/event on failure", async () => {
    const f = fixture(); const folderId = randomUUID();
    const created = await f.service.create({ ...reader, workspace: true, workspaceFolderId: folderId }, { kind: "standalone", composition: { body: "Copied template text." } });
    expect(f.repo.registerWorkspaceDocument).toHaveBeenCalledWith(created.id, 8, folderId);
    expect(created.draft.composition).toEqual({ body: "Copied template text." }); expect(created.draft.recipients).toEqual([]);
    const before = structuredClone({ documents: f.documents, scopes: Array.from(f.scopes), events: f.events });
    vi.mocked(f.repo.registerWorkspaceDocument!).mockRejectedValueOnce(new TRPCError({ code: "NOT_FOUND", message: "Selected folder removed." }));
    await expect(f.service.create({ ...reader, workspace: true, workspaceFolderId: folderId }, { kind: "standalone" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect({ documents: f.documents, scopes: Array.from(f.scopes), events: f.events }).toEqual(before); expect(f.put).not.toHaveBeenCalled();
  });
  it("requires Claims for historical detail and keeps owner/admin detail narrower than shared completion", async () => {
    const f = fixture(false);
    await expect(f.service.get(reader, { id: f.doc.id })).rejects.toBeDefined();
    await expect(f.service.get({ user: { id: 10, role: "user" } }, { id: f.doc.id })).rejects.toBeDefined();
    expect(await f.service.get(manus(admin), { id: f.doc.id })).toMatchObject({ canWrite: true, readOnly: false });
    await expect(f.service.list(reader, { scope: "team_completed" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(f.service.list(manus(owner), { scope: "team_completed" })).resolves.toEqual([]);
    await expect(f.service.get({ ...reader, workspace: true }, { id: f.doc.id })).rejects.toBeDefined();
  });
  it("rechecks membership after slow upload preparation under document lock without attaching new assets", async () => {
    const f = fixture(), bytes = await pdf();
    f.put.mockImplementationOnce(async key => { f.active.delete(7); return { key }; });
    await expect(f.service.upload(owner, { id: f.doc.id, revision: 1, slot: "document", files: [{ filename: "synthetic.pdf", bytes }] })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.assets).toEqual([]); expect(f.repo.cas).not.toHaveBeenCalled(); expect(f.documents[0].revision).toBe(1);
  });
  it("rechecks membership after generating/storing exact retained standalone source bytes", async () => {
    const f = fixture(), bytes = await pdf(), id = randomUUID(), key = `avowprint-private/${id}.avowenc`;
    f.assets.push({ id, documentId: f.doc.id, slot: "document", filename: "synthetic.pdf", mimeType: "application/pdf", pages: 1, size: bytes.length, sha256: sha256(bytes), storageKey: key, createdAt: now });
    f.documents[0].draft.attachments.document = [id]; f.storage.set(key, encryptAvowBytes(bytes, id, secret));
    const retained = Buffer.from(f.storage.get(key)!);
    f.put.mockImplementationOnce(async storageKey => { f.active.delete(7); return { key: storageKey }; });
    await expect(f.service.generate(owner, { id: f.doc.id, revision: 1 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.versions).toEqual([]); expect(f.repo.cas).not.toHaveBeenCalled(); expect(f.storage.get(key)).toEqual(retained);
  });
  it("admits active company artifact reads and rejects revoked readers before decrypting bytes", async () => {
    const f = fixture(), bytes = Buffer.from("immutable synthetic original"), id = randomUUID(), key = `avowprint-private/${id}.avowenc`;
    f.assets.push({ id, documentId: f.doc.id, filename: "original.pdf", mimeType: "application/pdf", size: bytes.length, sha256: sha256(bytes), storageKey: key }); f.storage.set(key, encryptAvowBytes(bytes, id, secret));
    expect((await f.service.artifact(reader, { id })).bytes).toEqual(bytes);
    f.read.mockClear(); f.active.delete(8);
    await expect(f.service.artifact(reader, { id })).rejects.toMatchObject({ code: "NOT_FOUND" }); expect(f.read).not.toHaveBeenCalled();
  });
  it("exposes company history read only, while direct mutation/replayed send never use read membership", async () => {
    const f = fixture(), s = signing(f); s.row.status = "active";
    const [dto] = await s.service.requests(reader, { documentId: f.doc.id });
    expect(dto).toMatchObject({ ownerUserId: 7, canWrite: false, readOnly: true });
    expect(dto.recipients[0].resend?.allowed).toBe(false); expect(dto.recipients[0].correction?.allowed).toBe(false);
    for (const ctx of [reader, admin]) {
      await expect(s.service.send(ctx, { id: f.doc.id, versionId: s.row.versionId, revision: 1, sha256: "a".repeat(64) })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(s.service.void(ctx, { id: s.row.id, reason: "synthetic" })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(s.service.resendSigner(ctx, { id: s.row.id, recipientId: "signer", invitationAttempts: 1 })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(s.service.retryDelivery(ctx, { id: s.row.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(s.service.correctRecipient(ctx, { id: s.row.id, recipientId: "signer", expectedName: "Synthetic", expectedEmail: "synthetic@example.test", name: "Synthetic Person", email: "synthetic@example.test", invitationAttempts: 1, confirmSamePerson: true })).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    expect(s.notify).not.toHaveBeenCalled(); expect(s.row.status).toBe("active");
    f.active.delete(8); await expect(s.service.requests(reader, { documentId: f.doc.id })).rejects.toBeDefined();
  });
  it("keeps all-Claims completed downloads for legacy but never admits workspace-only or revoked company readers", async () => {
    const legacy = fixture(false), old = signing(legacy);
    expect((await old.service.ownerArtifact({ user: { id: 10, role: "user" } }, { id: old.row.id, kind: "audit" })).bytes).toEqual(old.bytes);
    await expect(old.service.ownerArtifact(reader, { id: old.row.id, kind: "completed" })).rejects.toBeDefined();
    const company = fixture(), current = signing(company);
    expect((await current.service.ownerArtifact(reader, { id: current.row.id, kind: "audit" })).bytes).toEqual(current.bytes);
    expect(current.events.at(-1).type).toBe("workspace_completed_access");
    company.active.delete(8); company.read.mockClear();
    await expect(current.service.ownerArtifact(reader, { id: current.row.id, kind: "completed" })).rejects.toBeDefined(); expect(company.read).not.toHaveBeenCalled();
    await expect(current.service.ownerArtifact({ user: { id: 10 } }, { id: current.row.id, kind: "completed" })).rejects.toBeDefined();
  });
  it("requires Claims/global admin seal initialization, never workspace administration", async () => {
    const f = fixture(), s = signing(f); f.claims.delete(9);
    await expect(s.service.initializeSeal(admin, { confirm: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("denies shared reminder controls and durably stops scheduled sends after owner removal", async () => {
    const f = fixture(), s = signing(f); s.row.status = "active";
    const input = { id: s.row.id, recipientId: "signer", invitationAttempts: 1, firstAt: now + 300000, repeatDays: 1 as const };
    for (const ctx of [reader, admin]) await expect(s.service.setReminder(ctx, input)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(s.create).not.toHaveBeenCalled();
    await s.service.setReminder(owner, input);
    const scopeBefore = structuredClone(s.row.snapshot);
    f.active.delete(7); await s.service.reminderHeartbeat("synthetic-task");
    expect(s.reminders[0]).toMatchObject({ status: "cancelled", nextAt: null }); expect(s.notify).not.toHaveBeenCalled(); expect(s.row.snapshot).toEqual(scopeBefore);
    await expect(s.service.cancelReminder(owner, { id: s.row.id, recipientId: "signer", reminderId: s.reminders[0].id })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("rechecks owner grant at reminder flush after callback has durably claimed the outbox", async () => {
    const f = fixture(), s = signing(f); s.row.status = "active";
    s.reminders.push({ id: randomUUID(), requestId: s.row.id, recipientId: "signer", scheduleCronTaskUid: "synthetic-task", status: "scheduled", nextAt: now - 1, repeatDays: 1, revision: 1, updatedAt: now });
    let claims = 0; const original = s.repo.transaction;
    s.repo.transaction = async fn => { const result = await original(fn); if (++claims === 1) f.active.delete(7); return result; };
    await s.service.reminderHeartbeat("synthetic-task");
    expect(s.notify).not.toHaveBeenCalled(); expect(s.delivery.attempts).toBe(1); expect(s.reminders[0].status).toBe("cancelled");
  });
  it("keeps TL gated by Claims even if a malformed company registry row exists", async () => {
    const f = fixture(); f.documents[0].kind = "total_loss";
    await expect(f.service.get(reader, { id: f.doc.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const s = signing(f); s.row.snapshot.source.manifest.kind = "total_loss";
    await expect(s.service.ownerArtifact(reader, { id: s.row.id, kind: "audit" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("native legacy SQL privacy fences", () => {
  it.each(["team_completed", "my_files"] as const)("excludes permanent company registry rows inside %s SQL before search/order", async scope => {
    const f = fixture(false), calls: any[] = [];
    const select = vi.fn((fields?: any) => {
      const call: any = { fields }; calls.push(call);
      const builder: any = { from: () => builder, innerJoin: () => builder, leftJoin: () => builder, where: (condition: any) => { call.where = condition; return builder; }, orderBy: async () => [] };
      return builder;
    });
    dbMock.getDb.mockResolvedValue({ select });
    const service = createAvowPrintService({ permissions: f.permissions });
    await service.list(manus(owner), { scope, query: "synthetic%_" });
    expect(calls).toHaveLength(scope === "my_files" ? 2 : 1);
    const query = new MySqlDialect().sqlToQuery(calls[0].where);
    expect(query.sql).toContain("not exists (select 1 from `avowprint_workspace_documents`");
    expect(query.sql).toContain("`avowprint_workspace_documents`.`document_id`");
    expect(query.params.some(p => typeof p === "string" && p.includes("synthetic\\%\\_"))).toBe(true);
    if (scope === "team_completed") expect(query.sql).not.toContain("`avowprint_signing_requests`.`owner_user_id` = ?");
    else {
      expect(query.sql).toContain("`avowprint_documents`.`owner_user_id` = ?");
      const incoming = new MySqlDialect().sqlToQuery(calls[1].where);
      expect(incoming.sql).toContain("not exists (select 1 from `avowprint_workspace_documents`");
      expect(incoming.sql).toContain("`avowprint_workspace_documents`.`document_id`");
      expect(incoming.sql).toContain("`avowprint_signing_requests`.`owner_user_id` <> ?");
      expect(incoming.sql).toContain("exists (select 1 from `avowprint_signing_recipients`");
      expect(incoming.params).toContain("owner@drivewhip.com");
      expect(incoming.params.some(p => typeof p === "string" && p.includes("synthetic\\%\\_"))).toBe(true);
    }
  });
});
