import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import type { AvowAssetRow, AvowDocumentRow, AvowEventRow, AvowVersionRow } from "../drizzle/avowprintSchema";
import type { AvowSigningDeliveryRow, AvowSigningEventRow, AvowSigningKeyRow, AvowSigningRecipientRow, AvowSigningRequestRow, AvowSigningSubmissionRow } from "../drizzle/avowprintSigningSchema";
import { createAvowPrintService, encryptAvowBytes, sha256, type AvowRepository } from "./avowprintService";
import { createAvowPrintSigningService, type AvowSigningRepository } from "./avowprintSigningService";

const owner = { user: { id: 7, role: "user", name: "Synthetic owner" }, req: { headers: {} } };
const secret = "synthetic-only-native-delete-boundary-secret";
const NOW = 1_800_000_000_000;
const clone = <T>(value: T): T => structuredClone(value);
function gate() {
  let reached!: () => void, release!: () => void;
  const waiting = new Promise<void>(resolve => { reached = resolve; });
  const resume = new Promise<void>(resolve => { release = resolve; });
  return { reached, release, waiting, resume };
}

/** Both services share the same serialized document transaction boundary.
 * All PDFs/keys/storage/notifications are synthetic; no DB or provider is used. */
async function fixture() {
  const state = {
    docs: [] as AvowDocumentRow[], assets: [] as AvowAssetRow[], versions: [] as AvowVersionRow[],
    events: [] as AvowEventRow[], requests: [] as AvowSigningRequestRow[], recipients: [] as AvowSigningRecipientRow[],
    submissions: [] as AvowSigningSubmissionRow[], signingEvents: [] as AvowSigningEventRow[], deliveries: [] as AvowSigningDeliveryRow[],
  };
  let queue = Promise.resolve();
  async function transaction<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const previous = queue;
    queue = new Promise<void>(resolve => { release = resolve; });
    await previous;
    const backup = clone(state);
    try { return await fn(); }
    catch (error) { Object.assign(state, backup); throw error; }
    finally { release(); }
  }
  const deleted = (id: string) => state.events.some(e => e.documentId === id && e.type === "draft_deleted");
  const repository: AvowRepository = {
    document: vi.fn(async (id, actor) => clone(state.docs.find(d => d.id === id && (d.ownerUserId === actor.id || actor.role === "admin")))),
    documents: async actor => clone(state.docs.filter(d => d.ownerUserId === actor.id && !deleted(d.id))),
    hasSigningRequests: vi.fn(async id => state.requests.some(r => r.documentId === id)),
    listDraftDeletionEligibility: async (ids, actor) => state.docs.filter(d => ids.includes(d.id) && d.ownerUserId === actor.id).map(d => ({ documentId: d.id, canDeleteDraft: !deleted(d.id) && !state.requests.some(r => r.documentId === d.id) })),
    assets: async id => clone(state.assets.filter(a => a.documentId === id)),
    versions: async id => clone(state.versions.filter(v => v.documentId === id)),
    events: async id => clone(state.events.filter(e => e.documentId === id)),
    artifact: async id => clone(state.assets.find(a => a.id === id) ?? state.versions.find(v => v.id === id)),
    insertDocument: async row => { state.docs.push(clone(row)); },
    insertAssets: async rows => { state.assets.push(...clone(rows)); },
    insertVersion: async row => { state.versions.push(clone(row)); },
    event: async row => { state.events.push(clone(row)); },
    cas: vi.fn(async (id, revision, patch) => { const doc = state.docs.find(d => d.id === id && d.revision === revision); if (!doc) return false; Object.assign(doc, clone(patch)); return true; }),
    transaction: fn => transaction(() => fn(repository)),
  };
  const material = Buffer.from(JSON.stringify({ p12: Buffer.from("synthetic-p12").toString("base64"), passphrase: "synthetic" }));
  const keyId = "00000000-0000-4000-8000-000000000001";
  const key: AvowSigningKeyRow = {
    id: keyId, encrypted: encryptAvowBytes(material, keyId, secret).toString("base64"),
    materialSha256: sha256(material), materialSize: material.length, certificatePem: "SYNTHETIC CERTIFICATE",
    fingerprint: "a".repeat(64), trust: "self-issued", createdAt: NOW, expiresAt: NOW + 366 * 86400000, createdByUserId: 7,
  };
  const signingRepository: AvowSigningRepository = {
    transaction: fn => transaction(() => fn(signingRepository)),
    document: vi.fn(async id => deleted(id) ? undefined : clone(state.docs.find(d => d.id === id))),
    version: async id => clone(state.versions.find(v => v.id === id)),
    ownerEmail: async () => "owner@example.test",
    request: async id => clone(state.requests.find(r => r.id === id)),
    requests: async id => clone(state.requests.filter(r => r.documentId === id)),
    forVersion: async (id, version) => clone(state.requests.find(r => r.documentId === id && r.versionId === version)),
    token: async hash => clone(state.recipients.find(r => r.tokenHash === hash)),
    recipients: async id => clone(state.recipients.filter(r => r.requestId === id)),
    submissions: async id => clone(state.submissions.filter(r => r.requestId === id)),
    events: async id => clone(state.signingEvents.filter(e => e.requestId === id)),
    deliveries: async id => clone(state.deliveries.filter(d => d.requestId === id)),
    key: async () => clone(key),
    insertRequest: vi.fn(async row => { state.requests.push(clone(row)); }),
    insertRecipient: vi.fn(async row => { state.recipients.push(clone(row)); }),
    insertSubmission: async row => { state.submissions.push(clone(row)); },
    insertEvent: async row => { state.signingEvents.push(clone(row)); },
    insertKey: async () => { throw new Error("No key writes allowed"); },
    insertDelivery: async row => { state.deliveries.push(clone(row)); },
    patchRequest: async (id, patch) => { Object.assign(state.requests.find(r => r.id === id)!, clone(patch)); },
    patchRecipient: async (id, patch) => { Object.assign(state.recipients.find(r => r.id === id)!, clone(patch)); },
    patchDelivery: async (id, patch) => { Object.assign(state.deliveries.find(r => r.id === id)!, clone(patch)); },
  };
  const objects = new Map<string, Buffer>();
  const put = vi.fn(async (key: string, bytes: Buffer) => { objects.set(key, Buffer.from(bytes)); return { key }; });
  const read = vi.fn(async (key: string) => { const bytes = objects.get(key); if (!bytes) throw new Error("Missing synthetic object"); return Buffer.from(bytes); });
  const notify = vi.fn(async () => ({ messageId: "synthetic-accepted" }));
  const notificationReadiness = vi.fn(async () => ({ ready: true, email: "synthetic@example.test" }));
  const validatePdf = vi.fn(async () => ({ pages: 1 }));
  const service = createAvowPrintService({ repository: async () => repository, put, read, secret: () => secret, now: () => NOW });
  const signing = createAvowPrintSigningService({ repository: async () => signingRepository, put, read, secret: () => secret, now: () => NOW, origin: () => "https://synthetic.test", notify, notificationReadiness, validatePdf });
  const pdf = await PDFDocument.create(); pdf.addPage([612, 792]); const bytes = Buffer.from(await pdf.save());
  const created = await service.create(owner, { kind: "standalone", title: "Synthetic generated unsent file" });
  const uploaded = await service.upload(owner, { id: created.id, revision: created.revision, slot: "document", files: [{ filename: "synthetic.pdf", bytes }] });
  const draft = clone(uploaded.draft);
  draft.recipients = [{ id: "signer", name: "Synthetic signer", email: "signer@example.test", role: "signer", order: 1, authentication: "email" }];
  draft.fields = [{ id: "signature", recipientId: "signer", type: "signature", page: 1, x: 10, y: 10, width: 50, height: 8, required: true, label: "Signature" }];
  const saved = await service.save(owner, { id: uploaded.id, revision: uploaded.revision, draft });
  const doc = await service.generate(owner, { id: saved.id, revision: saved.revision });
  const input = { id: doc.id, revision: doc.revision, versionId: doc.currentVersion!.id, sha256: doc.currentVersion!.sha256 };
  return { service, signing, state, repository, signingRepository, objects, notify, notificationReadiness, validatePdf, put, read, doc, input };
}

beforeEach(() => { expect(process.env.DATABASE_URL ?? "").toBe(""); });

describe("native request creation is the deletion protection boundary", () => {
  it.each(["readiness", "PDF validation", "atomic request rollback"])("allows deletion after native send rejects at %s without a committed request", async mode => {
    const b = await fixture();
    if (mode === "readiness") b.notificationReadiness.mockResolvedValueOnce({ ready: false, email: "synthetic@example.test" });
    if (mode === "PDF validation") b.validatePdf.mockRejectedValueOnce(new Error("synthetic unsupported PDF"));
    if (mode === "atomic request rollback") b.signingRepository.insertRecipient = vi.fn(async () => { throw new Error("synthetic recipient persistence failure"); });
    await expect(b.signing.send(owner, b.input)).rejects.toBeDefined();
    expect(b.state.requests).toEqual([]); expect(b.state.recipients).toEqual([]); expect(b.state.deliveries).toEqual([]); expect(b.notify).not.toHaveBeenCalled();
    if (mode === "atomic request rollback") expect(b.signingRepository.insertRequest).toHaveBeenCalledOnce();
    expect((await b.service.get(owner, { id: b.doc.id })).canDeleteDraft).toBe(true);
    expect((await b.service.list(owner))[0].canDeleteDraft).toBe(true);
    const versions = clone(b.state.versions); const objects = new Map(b.objects); b.read.mockClear(); b.put.mockClear();
    await expect(b.service.deleteDraft(owner, { id: b.doc.id, revision: b.doc.revision })).resolves.toEqual({ id: b.doc.id, deleted: true });
    expect(b.state.versions).toEqual(versions); expect(b.objects).toEqual(objects); expect(b.read).not.toHaveBeenCalled(); expect(b.put).not.toHaveBeenCalled();
  });
  it.each(["accepted", "failed", "uncertain"] as const)("protects an existing native request with %s invitation delivery, including after edits", async status => {
    const b = await fixture();
    if (status !== "accepted") b.notify.mockRejectedValueOnce(Object.assign(new Error("synthetic notification rejection"), { deliveryUncertain: status === "uncertain" }));
    const request = await b.signing.send(owner, b.input);
    expect(b.state.requests).toHaveLength(1); expect(b.state.deliveries[0].status).toBe(status); expect(b.notify).toHaveBeenCalledOnce();
    expect((await b.service.get(owner, { id: b.doc.id })).canDeleteDraft).toBe(false);
    expect((await b.service.list(owner))[0].canDeleteDraft).toBe(false);
    const edited = await b.service.save(owner, { id: b.doc.id, revision: b.doc.revision, draft: b.doc.draft, title: "Synthetic edited source" });
    expect(edited.currentVersion).toBeNull(); expect(edited.canDeleteDraft).toBe(false);
    const before = clone(b.state); const objects = new Map(b.objects);
    await expect(b.service.deleteDraft(owner, { id: b.doc.id, revision: edited.revision })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(b.state).toEqual(before); expect(b.objects).toEqual(objects); expect(b.state.requests[0].id).toBe(request.id);
  });
  it.each(["active", "completing", "completed", "declined", "voided"] as const)("retains an expired %s native request regardless of request owner", async status => {
    const b = await fixture(); await b.signing.send(owner, b.input);
    for (const requestOwner of [7, 99]) {
      Object.assign(b.state.requests[0], { status, ownerUserId: requestOwner, expiresAt: NOW - 1 });
      expect((await b.service.get(owner, { id: b.doc.id })).canDeleteDraft).toBe(false);
      expect((await b.service.list(owner))[0].canDeleteDraft).toBe(false);
      const before = clone(b.state);
      await expect(b.service.deleteDraft(owner, { id: b.doc.id, revision: b.doc.revision })).rejects.toMatchObject({ code: "CONFLICT" });
      expect(b.state).toEqual(before);
    }
  });
  it("fails closed without request-check adapter even with a valid list projection and generated preview", async () => {
    const b = await fixture(); delete b.repository.hasSigningRequests;
    expect((await b.service.get(owner, { id: b.doc.id })).canDeleteDraft).toBe(false);
    expect((await b.service.list(owner))[0].canDeleteDraft).toBe(false);
    await expect(b.service.deleteDraft(owner, { id: b.doc.id, revision: b.doc.revision })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(b.state.events.some(e => e.type === "draft_deleted")).toBe(false);
  });
});

describe("generated draft deletion and native send share a transaction fence", () => {
  it("deletion wins: queued native send sees tombstone and creates no request or invitation", async () => {
    const b = await fixture(); const pause = gate(); const cas = b.repository.cas;
    b.repository.cas = vi.fn(async (...args) => { pause.reached(); await pause.resume; return cas(...args); });
    const deletion = b.service.deleteDraft(owner, { id: b.doc.id, revision: b.doc.revision });
    await pause.waiting;
    const sending = b.signing.send(owner, b.input);
    const outcome = expect(sending).rejects.toMatchObject({ code: "NOT_FOUND" });
    pause.release(); await expect(deletion).resolves.toEqual({ id: b.doc.id, deleted: true }); await outcome;
    expect(b.signingRepository.document).toHaveBeenCalledWith(b.doc.id, true);
    expect(b.state.requests).toEqual([]); expect(b.notify).not.toHaveBeenCalled(); expect(b.notificationReadiness).not.toHaveBeenCalled();
  });
  it("request creation wins: queued deletion sees committed request even while delivery is uncertain", async () => {
    const b = await fixture(); const pause = gate(); const notifying = gate(); const insert = b.signingRepository.insertRequest;
    b.signingRepository.insertRequest = vi.fn(async row => { await insert(row); pause.reached(); await pause.resume; });
    b.notify.mockImplementationOnce(async () => { notifying.reached(); await notifying.resume; throw Object.assign(new Error("synthetic acceptance uncertainty"), { deliveryUncertain: true }); });
    const sending = b.signing.send(owner, b.input); await pause.waiting;
    const deletion = b.service.deleteDraft(owner, { id: b.doc.id, revision: b.doc.revision });
    const outcome = expect(deletion).rejects.toMatchObject({ code: "CONFLICT" });
    pause.release(); await outcome; await notifying.waiting;
    expect(b.repository.document).toHaveBeenLastCalledWith(b.doc.id, owner.user, true);
    expect(b.state.requests).toHaveLength(1); expect(b.state.deliveries[0].status).toBe("uncertain");
    expect(b.state.events.some(e => e.type === "draft_deleted")).toBe(false);
    notifying.release(); await sending; expect(b.state.deliveries[0].status).toBe("uncertain");
  });
});
