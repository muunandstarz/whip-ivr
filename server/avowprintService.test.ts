import { beforeAll, describe, expect, it, vi } from "vitest";
// Synthetic legacy entitlement: isolate old lifecycle/SQL contracts from live
// application membership storage. Production authorization is never bypassed.
vi.mock("./avowWorkspaceAccess", () => ({
  getApplicationAccess: async () => ({ claimsDesk: true, workspace: false, workspaceAdmin: false, companyOwner: false }),
  assertClaimsAccess: async () => undefined,
  getWorkspaceDocumentScope: async () => false,
  checkAvowResourceAccess: async () => undefined,
}));
import { randomUUID } from "node:crypto";
import { PDFDocument, PDFName, PDFString } from "pdf-lib";
import sharp from "sharp";
import { AVOWPRINT_PRODUCTION_ENABLED, addSuggestedTLOwnerFields, initialTLDraft, type AvowField } from "../shared/avowprint";
import type { AvowAssetRow, AvowDocumentRow, AvowEventRow, AvowVersionRow } from "../drizzle/avowprintSchema";
import { assertAvowActor, avowPrintService, createAvowPrintService, decryptAvowBytes, encryptAvowBytes, inspectUpload, normalizeAttachment, readBoundedResponse, sha256, type AvowActor, type AvowContext, type AvowRepository, type RenderedPacket } from "./avowprintService";
import { isAvowPrivateStorageKey } from "./_core/storageProxy";
import { validateAvowSignablePdf } from "./avowprintSeal";

beforeAll(() => { for (const name of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) process.env[name] = ""; });
const user = (id = 1): AvowContext => ({ user: { id, name: `Test user ${id}`, role: "user", handlerProfileId: null }, req: { headers: {} } });
const admin: AvowContext = { user: { id: 10, name: "Native admin", role: "admin", handlerProfileId: null }, req: { headers: {} } };
const copy = <T>(x: T): T => x === undefined ? x : JSON.parse(JSON.stringify(x));
function mockBackend() {
  const state = { docs: [] as AvowDocumentRow[], assets: [] as AvowAssetRow[], versions: [] as AvowVersionRow[], events: [] as AvowEventRow[] };
  let casFailure = false;
  const repo: AvowRepository = {
    document: vi.fn(async (id, actor: AvowActor) => copy(state.docs.find(d => d.id === id && (d.ownerUserId === actor.id || actor.role === "admin")))),
    documents: vi.fn(async (actor, filter) => copy(state.docs.filter(d => !state.events.some(e => e.documentId === d.id && e.type === "draft_deleted") && d.ownerUserId === actor.id && (!filter.kind || d.kind === filter.kind) && (!filter.query || `${d.title} ${d.claimNumber} ${d.avowId}`.includes(filter.query))))),
    hasSigningRequests: vi.fn(async () => false),
    assets: vi.fn(async id => copy(state.assets.filter(a => a.documentId === id))),
    versions: vi.fn(async id => copy(state.versions.filter(v => v.documentId === id))),
    events: vi.fn(async id => copy(state.events.filter(e => e.documentId === id))),
    artifact: vi.fn(async id => { const item = state.assets.find(a => a.id === id) ?? state.versions.find(v => v.id === id); return item ? copy(item) : undefined; }),
    insertDocument: vi.fn(async row => { state.docs.push(copy(row)); }),
    insertAssets: vi.fn(async rows => { state.assets.push(...copy(rows)); }),
    insertVersion: vi.fn(async row => { if (state.versions.some(v => v.documentId === row.documentId && v.number === row.number)) throw new Error("unique version"); state.versions.push(copy(row)); }),
    event: vi.fn(async row => { state.events.push(copy(row)); }),
    cas: vi.fn(async (id, revision, patch) => { const doc = state.docs.find(d => d.id === id && d.revision === revision); if (!doc || casFailure) return false; Object.assign(doc, copy(patch)); return true; }),
    transaction: vi.fn(async fn => { const snapshot = copy(state); try { return await fn(repo); } catch (e) { Object.assign(state, snapshot); throw e; } }),
  };
  const objects = new Map<string, Buffer>();
  const repository = vi.fn(async () => repo);
  const put = vi.fn(async (key: string, bytes: Buffer, mime: string) => { expect(mime).toBe("application/octet-stream"); objects.set(key, Buffer.from(bytes)); return { key }; });
  const read = vi.fn(async (key: string) => { const bytes = objects.get(key); if (!bytes) throw new Error("not found"); return Buffer.from(bytes); });
  const render = vi.fn<() => Promise<RenderedPacket>>(async () => ({ bytes: await pdf(), pages: 1, suggestedFields: [{ type: "signature" as const, page: 1, x: 10, y: 10, width: 25, height: 5, required: true, label: "Claimant" }] }));
  const service = createAvowPrintService({ repository, put, read, render, secret: () => "TEST-ONLY-NOT-A-DEPLOYED-KEY-0001", id: randomUUID, now: () => 1_800_000_000_000 });
  return { service, state, repo, objects, repository, put, read, render, failCAS() { casFailure = true; } };
}
async function pdf(pages = 1) { const doc = await PDFDocument.create(); for (let i = 0; i < pages; i++) doc.addPage([300, 400]); return Buffer.from(await doc.save()); }
async function standalone(backend = mockBackend()) {
  const doc = await backend.service.create(user(), { kind: "standalone", claimNumber: "FULL-LOCAL-CLAIM-123" });
  const bytes = await pdf();
  const uploaded = await backend.service.upload(user(), { id: doc.id, revision: doc.revision, slot: "document", files: [{ filename: "test-source.pdf", bytes }] });
  return { ...backend, doc: uploaded, bytes };
}

describe("AvowPrint positive native identity boundary", () => {
  it.each([0, -1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1])("rejects invalid auth ID %s", id => { expect(() => assertAvowActor(user(id))).toThrow(); });
  it("allows an ordinary linked handler but does not use handler identity as owner", async () => { const b = mockBackend(); const ctx = user(); ctx.user!.handlerProfileId = 999; const doc = await b.service.create(ctx, { kind: "total_loss", claimNumber: "2026-FULL-123456" }); expect(b.state.docs[0].ownerUserId).toBe(1); expect(doc.draft.tl?.claimNumber).toBe("2026-FULL-123456"); expect(doc.claimNumber).toBe("2026-FULL-123456"); });
  it("rejects all impersonation, preview admin pattern, cron and unauthenticated callers before ANY DB/storage", async () => {
    const b = mockBackend();
    const invalid: AvowContext[] = [ { user: null }, user(0), { ...user(), req: { headers: { "x-impersonate-handler-id": "" } } }, { ...user(), req: { headers: { "X-Impersonate-Handler-ID": "2" } } }, { user: { ...user().user!, impersonating: true } }, { user: { ...user().user!, isImpersonating: true } }, { user: { ...admin.user!, handlerProfileId: 4 } }, { user: { ...user().user!, isCron: true } } ];
    for (const ctx of invalid) {
      expect(() => b.service.readiness(ctx)).toThrow();
      await expect(b.service.list(ctx)).rejects.toBeDefined();
      await expect(b.service.get(ctx, { id: randomUUID() })).rejects.toBeDefined();
      await expect(b.service.create(ctx, { kind: "standalone" })).rejects.toBeDefined();
      await expect(b.service.authorize(ctx, randomUUID())).rejects.toBeDefined();
      await expect(b.service.save(ctx, { id: randomUUID(), revision: 1, draft: {} as any })).rejects.toBeDefined();
      await expect(b.service.generate(ctx, { id: randomUUID(), revision: 1 })).rejects.toBeDefined();
      await expect(b.service.deleteDraft(ctx, { id: randomUUID(), revision: 1 })).rejects.toBeDefined();
      await expect(b.service.upload(ctx, { id: randomUUID(), revision: 1, slot: "document", files: [] })).rejects.toBeDefined();
      await expect(b.service.artifact(ctx, { id: randomUUID() })).rejects.toBeDefined();
      await expect(b.service.send(ctx, { id: randomUUID(), revision: 1, versionId: randomUUID(), sha256: "0".repeat(64) })).rejects.toBeDefined();
    }
    expect(b.repository).not.toHaveBeenCalled(); expect(b.put).not.toHaveBeenCalled(); expect(b.read).not.toHaveBeenCalled();
  });
  it("isolates cross-owner get/save/upload/generate/send/artifacts, independent of matching claim label", async () => {
    const b = await standalone(); const other = user(2); const id = b.doc.id;
    await b.service.create(other, { kind: "standalone", claimNumber: b.doc.claimNumber! });
    expect(await b.service.list(other)).toHaveLength(1);
    await expect(b.service.get(other, { id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(b.service.save(other, { id, revision: b.doc.revision, draft: b.doc.draft })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(b.service.upload(other, { id, revision: b.doc.revision, slot: "document", files: [{ filename: "a.pdf", bytes: b.bytes }] })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(b.service.generate(other, { id, revision: b.doc.revision })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(b.service.send(other, { id, revision: b.doc.revision, versionId: randomUUID(), sha256: "0".repeat(64) })).rejects.toMatchObject({ code: "NOT_FOUND" });
    b.read.mockClear(); await expect(b.service.artifact(other, { id: b.doc.assets[0].id })).rejects.toMatchObject({ code: "NOT_FOUND" }); expect(b.read).not.toHaveBeenCalled();
  });
  it("permits and audits actual native-admin document/artifact access", async () => { const b = await standalone(); expect((await b.service.get(admin, { id: b.doc.id })).id).toBe(b.doc.id); expect((await b.service.artifact(admin, { id: b.doc.assets[0].id })).bytes).toEqual(b.bytes); expect(b.state.events.map(e => e.type)).toEqual(expect.arrayContaining(["admin_access", "admin_artifact_access"])); expect(await b.service.list(admin)).toEqual([]); });
});

describe("AvowPrint optimistic lifecycle and immutable PDF identity", () => {
  it("automatically prepares a filled outside-party PDF through native upload/generate and retains its original artifact", async () => {
    const b = mockBackend(), source = await PDFDocument.create(), page = source.addPage([400, 600]);
    page.drawText("Synthetic external agreement.", { x: 30, y: 500 });
    const field = source.getForm().createTextField("external-reference");
    field.addToPage(page, { x: 30, y: 300, width: 260, height: 30 }); field.setText("Filled by the outside sender");
    const bytes = Buffer.from(await source.save()), retained = Buffer.from(bytes);
    const created = await b.service.create(user(), { kind: "standalone", title: "External filled PDF" });
    const uploaded = await b.service.upload(user(), { id: created.id, revision: created.revision, slot: "document", files: [{ filename: "external.pdf", bytes }] });
    const asset = copy(b.state.assets[0]);
    const generated = await b.service.generate(user(), { id: created.id, revision: uploaded.revision });
    const preview = await b.service.artifact(user(), { id: generated.currentVersion!.id });
    expect(await validateAvowSignablePdf(preview.bytes)).toEqual({ pages: 1 });
    expect(preview.bytes).not.toEqual(retained);
    expect((await PDFDocument.load(preview.bytes)).catalog.has(PDFName.of("AcroForm"))).toBe(false);
    expect((await b.service.artifact(user(), { id: asset.id })).bytes).toEqual(retained);
    expect(asset.sha256).toBe(sha256(retained)); expect(b.state.assets[0]).toEqual(asset);
    expect(b.state.versions[0].manifest.attachments[0].sha256).toBe(sha256(retained));
    expect(bytes).toEqual(retained); expect(b.render).not.toHaveBeenCalled();
    expect(b.state.events.some(event => ["sent", "signed", "completed"].includes(event.type))).toBe(false);
  });
  it.each([false, true])("prepares a link-bearing native preview while preserving encrypted original provenance; CAS failure=%s", async failure => {
    const b = mockBackend(), pdf = await PDFDocument.create(), page = pdf.addPage([612, 792]);
    page.drawText("Synthetic unsigned agreement wording.", { x: 30, y: 700 });
    const action = pdf.context.register(pdf.context.obj({ Type: "Action", S: "URI", URI: PDFString.of("https://example.invalid/opaque") }));
    page.node.set(PDFName.of("Annots"), pdf.context.obj([pdf.context.register(pdf.context.obj({ Type: "Annot", Subtype: "Link", A: action, Border: [0, 0, 0], Rect: [30, 690, 200, 715] }))]));
    const bytes = Buffer.from(await pdf.save()), original = Buffer.from(bytes);
    const created = await b.service.create(user(), { kind: "standalone", title: "Synthetic link source" });
    const uploaded = await b.service.upload(user(), { id: created.id, revision: created.revision, slot: "document", files: [{ filename: "agreement.pdf", bytes }] });
    const asset = copy(b.state.assets[0]);
    expect(asset.sha256).toBe(sha256(original));
    expect(b.objects.get(asset.storageKey)).not.toEqual(bytes);
    await expect(validateAvowSignablePdf(bytes)).rejects.toThrow("active");
    const before = copy(b.state);
    if (failure) {
      b.failCAS();
      await expect(b.service.generate(user(), { id: created.id, revision: uploaded.revision })).rejects.toMatchObject({ code: "CONFLICT" });
      expect(b.state).toEqual(before); // An unreferenced encrypted object may remain, as before.
    } else {
      const generated = await b.service.generate(user(), { id: created.id, revision: uploaded.revision });
      const result = await b.service.artifact(user(), { id: generated.currentVersion!.id });
      expect(await validateAvowSignablePdf(result.bytes)).toEqual({ pages: 1 });
      expect(result.bytes).not.toEqual(original); expect(b.state.versions[0].manifest.attachments[0].sha256).toBe(sha256(original));
      expect(b.state.events.filter(e => e.type === "version_frozen")).toHaveLength(1);
      expect(b.state.events.some(e => ["sent", "signed", "completed"].includes(e.type))).toBe(false);
    }
    expect(b.state.assets[0]).toEqual(asset);
    expect((await b.service.artifact(user(), { id: asset.id })).bytes).toEqual(original);
    expect(bytes).toEqual(original); expect(b.render).not.toHaveBeenCalled();
  });
  it("creates and freezes written text without uploads, then retains exact earlier bytes when wording changes", async () => {
    const b = mockBackend();
    const doc = await b.service.create(user(), { kind: "standalone", title: "Written agreement", composition: { body: "First paragraph.\n\nSecond paragraph." } });
    expect(doc.assets).toEqual([]); expect(doc.draft.composition?.body).toBe("First paragraph.\n\nSecond paragraph.");
    const frozen = await b.service.generate(user(), { id: doc.id, revision: doc.revision });
    expect(frozen.currentVersion!.pages).toBeGreaterThan(0); expect(b.render).not.toHaveBeenCalled();
    const earlier = copy(b.state.versions[0]); const bytes = (await b.service.artifact(user(), { id: frozen.currentVersion!.id })).bytes;
    expect(sha256(bytes)).toBe(frozen.currentVersion!.sha256);
    const saved = await b.service.save(user(), { id: doc.id, revision: frozen.revision, draft: { ...frozen.draft, composition: { body: "Changed wording for fresh review." } } });
    expect(saved.currentVersion).toBeNull(); expect(b.state.versions[0]).toEqual(earlier);
    const next = await b.service.generate(user(), { id: doc.id, revision: saved.revision });
    expect(next.currentVersion!.number).toBe(2); expect(next.currentVersion!.sha256).not.toBe(frozen.currentVersion!.sha256);
    expect((await b.service.artifact(user(), { id: frozen.currentVersion!.id })).bytes).toEqual(bytes);
  });
  it("combines written and uploaded sources while rejecting composition in Total Loss before writes", async () => {
    const b = await standalone();
    const saved = await b.service.save(user(), { id: b.doc.id, revision: b.doc.revision, draft: { ...b.doc.draft, composition: { body: "A written cover before the retained PDF." } } });
    expect(saved.draft.attachments.document).toEqual(b.doc.draft.attachments.document);
    const frozen = await b.service.generate(user(), { id: saved.id, revision: saved.revision });
    expect(frozen.currentVersion!.pages).toBe(2);
    expect((await b.service.artifact(user(), { id: b.doc.assets[0].id })).bytes).toEqual(b.bytes);
    const before = copy(b.state);
    await expect(b.service.create(user(), { kind: "total_loss", composition: { body: "Wrong kind." } })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(b.state).toEqual(before);
    const written = await b.service.create(user(), { kind: "standalone", composition: { body: "Keep written text." } });
    const uploaded = await b.service.upload(user(), { id: written.id, revision: written.revision, slot: "document", append: true, files: [{ filename: "source.pdf", bytes: b.bytes }] });
    expect(uploaded.draft.composition).toEqual(written.draft.composition);
    expect(uploaded.draft.attachments.document).toHaveLength(1);
  });
  it.each([{ name: "", email: "" }, { name: "  Synthetic partial  ", email: "synthetic@" }])("saves/reloads/freezes unfinished recipient rows unchanged: %j", async contact => {
    const b = await standalone();
    const draft = copy(b.doc.draft);
    draft.recipients = [
      { id: "unfinished", ...contact, role: "signer", order: 1, authentication: "email" },
      { id: "copy", name: "Synthetic copy", email: "copy@", role: "cc", order: 2, authentication: "email" },
    ];
    const saved = await b.service.save(user(), { id: b.doc.id, revision: b.doc.revision, draft });
    expect(saved.draft).toEqual(draft);
    expect((await b.service.get(user(), { id: saved.id })).draft).toEqual(draft);
    const frozen = await b.service.generate(user(), { id: saved.id, revision: saved.revision });
    expect(frozen.status).toBe("preview_ready"); expect(frozen.draft).toEqual(draft);
    expect(b.state.versions[0].manifest.draft).toEqual(draft);
    expect(frozen.currentVersion!.sha256).toBe(sha256(b.bytes)); expect(b.render).not.toHaveBeenCalled();
    const history = copy(b.state.versions[0]);
    const corrected = copy(draft); corrected.recipients[0].name = "Synthetic Signer"; corrected.recipients[0].email = "synthetic@example.invalid";
    const next = await b.service.save(user(), { id: frozen.id, revision: frozen.revision, draft: corrected });
    expect(next.currentVersion).toBeNull(); expect(next.versions).toHaveLength(1); expect(b.state.versions[0]).toEqual(history);
    expect(next.draft.recipients[1]).toEqual(draft.recipients[1]);
  });
  it("rejects malformed draft recipient settings with friendly row messages, preserving existing draft and preview", async () => {
    const b = await standalone(); const frozen = await b.service.generate(user(), { id: b.doc.id, revision: b.doc.revision });
    const before = copy(b.state);
    const badDraft = copy(frozen.draft); badDraft.recipients = [{ id: "bad", name: "Synthetic", email: "synthetic@", role: "signer", order: 1, authentication: "sms" as any }];
    await expect(b.service.save(user(), { id: frozen.id, revision: frozen.revision, draft: badDraft })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("Recipient 1:") });
    expect(b.state).toEqual(before);
    b.state.docs[0].draft = badDraft;
    await expect(b.service.generate(user(), { id: frozen.id, revision: frozen.revision })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("email-link authentication") });
    expect(b.state.versions).toEqual(before.versions);
  });

  it("freezes exact standalone upload bytes without calling the TL renderer; no storage keys leak", async () => {
    const b = await standalone(); const frozen = await b.service.generate(user(), { id: b.doc.id, revision: b.doc.revision });
    expect(frozen.revision).toBe(3); expect(frozen.status).toBe("preview_ready"); expect(frozen.currentVersion?.revision).toBe(3);
    expect(frozen.currentVersion?.sha256).toBe(sha256(b.bytes)); expect(b.render).not.toHaveBeenCalled();
    expect((await b.service.artifact(user(), { id: frozen.currentVersion!.id })).bytes).toEqual(b.bytes);
    expect(JSON.stringify(frozen)).not.toContain("storageKey"); expect(JSON.stringify(frozen)).not.toContain("avowprint-private"); expect(JSON.stringify(frozen)).not.toContain("TEST-ONLY");
    expect(b.state.versions[0].manifest.draft).toEqual(frozen.draft);
  });
  it("invalidates current PDF for draft/recipient/field/title/claim changes, retains version history", async () => {
    const b = await standalone(); const frozen = await b.service.generate(user(), { id: b.doc.id, revision: b.doc.revision });
    const modified = copy(frozen.draft); modified.recipients = [{ id: "a", name: "Test signer", email: "test@example.test", role: "signer", order: 1, authentication: "email" }];
    const saved = await b.service.save(user(), { id: frozen.id, revision: frozen.revision, draft: modified, title: "Changed", claimNumber: "NEW-LOCAL-LABEL" });
    expect(saved.currentVersion).toBeNull(); expect(saved.status).toBe("draft"); expect(saved.versions).toHaveLength(1); expect(saved.claimNumber).toBe("NEW-LOCAL-LABEL"); expect(b.state.versions[0].manifest.draft.recipients).toEqual([]);
    await expect(b.service.send(user(), { id: saved.id, revision: saved.revision, versionId: frozen.currentVersion!.id, sha256: frozen.currentVersion!.sha256 })).rejects.toMatchObject({ code: "CONFLICT" });
    const next = await b.service.generate(user(), { id: saved.id, revision: saved.revision }); expect(next.versions).toHaveLength(2); expect(next.currentVersion?.number).toBe(2);
    const cleared = await b.service.save(user(), { id: next.id, revision: next.revision, draft: next.draft, claimNumber: null }); expect(cleared.claimNumber).toBeNull();
  });
  it("detects stale revision before render/storage and rejects failed CAS without appending metadata", async () => {
    const b = await standalone(); b.put.mockClear();
    await expect(b.service.generate(user(), { id: b.doc.id, revision: 1 })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(b.service.upload(user(), { id: b.doc.id, revision: 1, slot: "document", files: [{ filename: "a.pdf", bytes: b.bytes }] })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(b.service.save(user(), { id: b.doc.id, revision: 1, draft: b.doc.draft })).rejects.toMatchObject({ code: "CONFLICT" }); expect(b.put).not.toHaveBeenCalled();
    b.failCAS(); await expect(b.service.generate(user(), { id: b.doc.id, revision: b.doc.revision })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(b.state.versions).toHaveLength(0); expect(b.state.docs[0].currentVersionId).toBeNull(); expect(b.state.docs[0].revision).toBe(2);
  });
  it("keeps previous versions if render/storage fails", async () => {
    const b = await standalone(); const frozen = await b.service.generate(user(), { id: b.doc.id, revision: b.doc.revision }); b.put.mockRejectedValueOnce(new Error("mock storage unavailable"));
    await expect(b.service.generate(user(), { id: frozen.id, revision: frozen.revision })).rejects.toThrow(); expect(b.state.versions).toHaveLength(1); expect(b.state.docs[0].currentVersionId).toBe(frozen.currentVersion!.id);
  });
  it("replaces only a selected upload slot and retains originals and prior audit", async () => {
    const b = mockBackend(); const doc = await b.service.create(user(), { kind: "total_loss" }); const bytes = await pdf();
    const ccc = await b.service.upload(user(), { id: doc.id, revision: 1, slot: "ccc", files: [{ filename: "ccc.pdf", bytes }] });
    const license = await b.service.upload(user(), { id: doc.id, revision: ccc.revision, slot: "license", files: [{ filename: "license.pdf", bytes }] });
    const replaced = await b.service.upload(user(), { id: doc.id, revision: license.revision, slot: "ccc", files: [{ filename: "new-ccc.pdf", bytes }] });
    expect(replaced.assets).toHaveLength(3); expect(replaced.draft.attachments.license).toEqual(license.draft.attachments.license); expect(replaced.draft.attachments.ccc).not.toEqual(ccc.draft.attachments.ccc);
    const selection = copy(replaced.draft); selection.attachments.ccc = ccc.draft.attachments.ccc; const restored = await b.service.save(user(), { id: doc.id, revision: replaced.revision, draft: selection }); expect(restored.draft.attachments.ccc).toEqual(ccc.draft.attachments.ccc);
    selection.attachments.ccc = license.draft.attachments.license; await expect(b.service.save(user(), { id: doc.id, revision: restored.revision, draft: selection })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const d2 = await b.service.create(user(), { kind: "total_loss" }); selection.attachments.ccc = ccc.draft.attachments.ccc; await expect(b.service.save(user(), { id: d2.id, revision: d2.revision, draft: selection })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    selection.attachments.ccc = []; selection.tl!.unavailable.ccc = "Unavailable"; selection.attachments.license = license.draft.attachments.license; selection.tl!.unavailable.license = "Unavailable";
    await expect(b.service.save(user(), { id: doc.id, revision: restored.revision, draft: selection })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
  it("persists TL renderer suggestions in immutable metadata without inventing recipients or mutating draft", async () => {
    const b = mockBackend(); const doc = await b.service.create(user(), { kind: "total_loss" }); const draft = copy(doc.draft);
    const source = await PDFDocument.create(); const page = source.addPage([300, 400]);
    const fixed = source.getForm().createTextField("Approved POA fixed field"); fixed.setText("Taylor Example"); fixed.enableReadOnly(); fixed.addToPage(page, { x: 20, y: 250, width: 200, height: 20 });
    const original = Buffer.from(await source.save());
    b.render.mockResolvedValueOnce({ bytes: original, pages: 1, suggestedFields: [{ type: "signature", page: 1, x: 10, y: 10, width: 55, height: 5, required: true, label: "Claimant" }] });
    Object.assign(draft.tl!, { claimantName: "Test claimant", street: "1 Test Street", city: "Testville", zip: "00000", claimNumber: "FULL-TEST-12345", dateOfLoss: "2026-12-01", vehicle: "Test Vehicle", vin: "1HGCM82633A004352", operatorName: "Test operator", salutation: "Test claimant", adjustedValue: "10000.00", taxRate: "6", unavailable: { ccc: "Not available", license: "Not available", registration: "Not available", title: "Not available" } });
    const saved = await b.service.save(user(), { id: doc.id, revision: 1, draft, claimNumber: "IGNORED-TL-OVERRIDE" }); expect(saved.claimNumber).toBe("FULL-TEST-12345");
    const frozen = await b.service.generate(user(), { id: saved.id, revision: saved.revision }); expect(b.render).toHaveBeenCalledOnce(); expect(frozen.currentVersion!.suggestedFields).toHaveLength(1); expect(frozen.draft.recipients).toEqual([]); expect(frozen.draft.fields).toEqual([]); expect(b.state.versions[0].manifest.suggestedFields).toEqual(frozen.currentVersion!.suggestedFields);
    const artifact = await b.service.artifact(user(), { id: frozen.currentVersion!.id });
    expect(artifact.bytes).not.toEqual(original); expect(frozen.currentVersion!.sha256).toBe(sha256(artifact.bytes));
    const { validateAvowSignablePdf } = await import("./avowprintSeal");
    await expect(validateAvowSignablePdf(original)).rejects.toThrow();
    await expect(validateAvowSignablePdf(artifact.bytes)).resolves.toEqual({ pages: 1 });
  });
  it("always blocks exact valid send with PRECONDITION_FAILED and never marks sent/signed/completed", async () => {
    const b = await standalone(); const frozen = await b.service.generate(user(), { id: b.doc.id, revision: b.doc.revision }); const version = frozen.currentVersion!;
    expect(AVOWPRINT_PRODUCTION_ENABLED).toBe(false); expect(b.service.readiness(user()).enabled).toBe(false);
    await expect(b.service.send(user(), { id: frozen.id, revision: frozen.revision, versionId: version.id, sha256: "f".repeat(64) })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(b.service.send(user(), { id: frozen.id, revision: frozen.revision, versionId: version.id, sha256: version.sha256 })).rejects.toMatchObject({ code: "PRECONDITION_FAILED", message: expect.stringContaining("Nothing was sent, signed or completed") });
    expect(b.state.events.some(e => e.type === "send_blocked")).toBe(true); expect(b.state.events.some(e => ["sent", "signed", "completed"].includes(e.type))).toBe(false); expect(b.state.docs[0].currentVersionId).toBe(version.id);
  });
});

describe("AvowPrint upload validation", () => {
  it("sniffs bytes instead of trusting names/MIME, rejects non-PDF-only-slot images and malformed files", async () => {
    const image = await sharp({ create: { width: 20, height: 10, channels: 3, background: "white" } }).png().toBuffer();
    expect(await inspectUpload(image, "license")).toEqual({ mimeType: "image/png", pages: 1 });
    for (const slot of ["ccc", "poa", "document"] as const) await expect(inspectUpload(image, slot)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(inspectUpload(Buffer.from("%PDF-corrupted"), "ccc")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(inspectUpload(Buffer.from("<svg>unsafe</svg>"), "license")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(inspectUpload(Buffer.alloc(0), "license")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(inspectUpload(Buffer.alloc(50 * 1024 * 1024 + 1), "document")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(inspectUpload(await pdf(251), "document")).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
  it("normalizes images to JPEG with orientation, no crop or stretch", async () => {
    const image = await sharp({ create: { width: 100, height: 50, channels: 3, background: "white" } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const normalized = await normalizeAttachment(image, "image/jpeg"); const info = await sharp(normalized.bytes).metadata(); expect(normalized.mimeType).toBe("image/jpeg"); expect(info.width).toBe(50); expect(info.height).toBe(100); expect(info.orientation).toBeUndefined();
  });
  it("validates all files before any storage and rejects invalid kind/slot, excessive count/bytes", async () => {
    const b = mockBackend(); const doc = await b.service.create(user(), { kind: "standalone" }); const bytes = await pdf();
    for (const slot of ["license", "ccc", "poa"] as const) await expect(b.service.upload(user(), { id: doc.id, revision: 1, slot, files: [{ filename: "x", bytes }] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(b.service.upload(user(), { id: doc.id, revision: 1, slot: "document", files: [{ filename: "x.pdf", bytes: Buffer.from("no") }] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(b.service.upload(user(), { id: doc.id, revision: 1, slot: "document", files: Array.from({ length: 21 }, () => ({ filename: "x", bytes })) })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(b.put).not.toHaveBeenCalled(); expect(b.state.assets).toHaveLength(0);
  });
});

describe("AvowPrint encrypted container and legacy namespace guard", () => {
  const secret = "TEST-ONLY-NOT-A-DEPLOYED-KEY-0002";
  it("stores ciphertext, unique nonces, artifact-ID AAD, and verifies plaintext hash/length", async () => {
    const bytes = await pdf(); const id = randomUUID(); const a = encryptAvowBytes(bytes, id, secret); const b = encryptAvowBytes(bytes, id, secret);
    expect(a).not.toEqual(b); expect(a.subarray(0, 5).toString()).not.toBe("%PDF-"); expect(a.length).toBe(bytes.length + 36);
    expect(decryptAvowBytes(a, id, secret, sha256(bytes), bytes.length)).toEqual(bytes);
    expect(() => decryptAvowBytes(a, randomUUID(), secret, sha256(bytes), bytes.length)).toThrow();
    expect(() => decryptAvowBytes(a, id, "TEST-ONLY-DIFFERENT-SECRET-0000", sha256(bytes), bytes.length)).toThrow();
    expect(() => decryptAvowBytes(a, id, secret, "0".repeat(64), bytes.length)).toThrow();
    expect(() => decryptAvowBytes(a, id, secret, sha256(bytes), bytes.length + 1)).toThrow();
    const tampered = Buffer.from(a); tampered[40] ^= 1; expect(() => decryptAvowBytes(tampered, id, secret, sha256(bytes), bytes.length)).toThrow();
    expect(() => encryptAvowBytes(bytes, id, "")).toThrow();
  });
  it.each(["avowprint-private/a", "/avowprint-private/a", "avowprint-private\\a", "avowprint-private%2fa", "%61vowprint-private%252fa", "./avowprint-private/a", "public/../avowprint-private/a", "public%2f..%2favowprint-private%2fa", "public%5c..%5cavowprint-private%5ca", "avowprint-private/../public/a", "/manus-storage/avowprint-private/a", "%2e%2e%2favowprint-private%2fa"]) ("denies private namespace variant %s", key => expect(isAvowPrivateStorageKey(key)).toBe(true));
  it.each(["docgen-uploads/test.pdf", "existing-public/file.png", "avowprint-private-other/file", "public/avowprint-private-note.pdf"])("does not broadly change legacy public path %s", key => expect(isAvowPrivateStorageKey(key)).toBe(false));
  it("bounds actual streamed bytes, rejects bad content-length and failed responses", async () => {
    await expect(readBoundedResponse(new Response(new Uint8Array(10)), 9)).rejects.toThrow();
    await expect(readBoundedResponse(new Response("x", { headers: { "content-length": "100" } }), 10)).rejects.toThrow();
    await expect(readBoundedResponse(new Response("x", { status: 500 }), 10)).rejects.toThrow();
    expect(await readBoundedResponse(new Response("test"), 4)).toEqual(Buffer.from("test"));
  });
});


describe("optional deletion hint must not hide confirmed mutations", () => {
  it("returns confirmed create, save, upload and generate DTOs/CAS revisions despite signing-history read failure", async () => {
    const b = mockBackend();
    vi.mocked(b.repo.hasSigningRequests!).mockRejectedValue(new Error("Synthetic optional eligibility failure"));
    let doc = await b.service.create(user(), { kind: "standalone", title: "Confirmed synthetic draft" });
    expect(doc).toMatchObject({ revision: 1, canDeleteDraft: false });
    doc = await b.service.save(user(), { id: doc.id, revision: doc.revision, draft: doc.draft, title: "Confirmed saved title" });
    expect(doc).toMatchObject({ revision: 2, canDeleteDraft: false, title: "Confirmed saved title" });
    const bytes = await pdf();
    doc = await b.service.upload(user(), { id: doc.id, revision: doc.revision, slot: "document", files: [{ filename: "synthetic.pdf", bytes }] });
    expect(doc).toMatchObject({ revision: 3, canDeleteDraft: false, assets: [{ sha256: sha256(bytes) }] });
    doc = await b.service.generate(user(), { id: doc.id, revision: doc.revision });
    expect(doc).toMatchObject({ revision: 4, canDeleteDraft: false, currentVersion: { revision: 4, sha256: sha256(bytes) } });
    expect(b.state.docs[0].revision).toBe(doc.revision); expect(b.repo.cas).toHaveBeenCalledTimes(3);
    expect(b.state.events.map(event => event.type)).toEqual(["created", "draft_saved", "assets_uploaded", "version_frozen"]);
    expect(doc.versions).toHaveLength(1); expect(doc.events).toHaveLength(4);
    expect(JSON.stringify(doc)).not.toMatch(/eligibility failure|storageKey|avowprint-private|TEST-ONLY/);
    // Required destructive eligibility is NOT swallowed or granted.
    await expect(b.service.deleteDraft(user(), { id: doc.id, revision: doc.revision })).rejects.toThrow("Synthetic optional eligibility failure");
    expect(b.state.docs[0].revision).toBe(4); expect(b.state.events.some(event => event.type === "draft_deleted")).toBe(false);
  });

  it("does not bypass native ownership when the optional hint is unavailable", async () => {
    const b = await standalone();
    vi.mocked(b.repo.hasSigningRequests!).mockRejectedValue(new Error("Synthetic optional eligibility failure"));
    vi.mocked(b.repo.hasSigningRequests!).mockClear();
    await expect(b.service.get(user(2), { id: b.doc.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(b.service.save(user(2), { id: b.doc.id, revision: b.doc.revision, draft: b.doc.draft })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(b.repo.hasSigningRequests).not.toHaveBeenCalled(); expect(b.state.docs[0].revision).toBe(b.doc.revision);
  });
});

describe("owner-only never-sent draft deletion", () => {
  it("tombstones a draft with retained encrypted originals and audit, hides it and denies all reads and writes", async () => {
    const b = await standalone(); const before = copy(b.state); const objects = new Map(b.objects);
    expect((await b.service.get(user(), { id: b.doc.id })).canDeleteDraft).toBe(true);
    expect(await b.service.deleteDraft(user(), { id: b.doc.id, revision: b.doc.revision })).toEqual({ id: b.doc.id, deleted: true });
    expect(b.state.docs).toHaveLength(1); expect(b.state.assets).toEqual(before.assets); expect(b.objects).toEqual(objects);
    expect(b.state.events.slice(0, -1)).toEqual(before.events); expect(b.state.events.at(-1)?.type).toBe("draft_deleted");
    expect(await b.service.list(user())).toEqual([]);
    b.read.mockClear();
    for (const ctx of [user(), admin]) {
      await expect(b.service.get(ctx, { id: b.doc.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(b.service.authorize(ctx, b.doc.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(b.service.artifact(ctx, { id: b.doc.assets[0].id })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(b.service.save(ctx, { id: b.doc.id, revision: b.doc.revision, draft: b.doc.draft })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(b.service.generate(ctx, { id: b.doc.id, revision: b.doc.revision })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(b.service.upload(ctx, { id: b.doc.id, revision: b.doc.revision, slot: "document", files: [{ filename: "test.pdf", bytes: b.bytes }] })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(b.service.send(ctx, { id: b.doc.id, revision: b.doc.revision, versionId: randomUUID(), sha256: "0".repeat(64) })).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    expect(b.read).not.toHaveBeenCalled();
    await expect(b.service.deleteDraft(user(), { id: b.doc.id, revision: b.doc.revision })).resolves.toEqual({ id: b.doc.id, deleted: true });
    expect(b.state.events.filter(e => e.type === "draft_deleted")).toHaveLength(1);
  });
  it("does not grant native admins or matching claim users deletion of another owner's draft", async () => {
    const b = await standalone();
    for (const ctx of [user(2), admin]) {
      await expect(b.service.deleteDraft(ctx, { id: b.doc.id, revision: b.doc.revision })).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    expect((await b.service.get(admin, { id: b.doc.id })).canDeleteDraft).toBe(false);
    expect(b.state.events.some(e => e.type === "draft_deleted")).toBe(false);
  });
  it.each([false, true])("deletes an unsent generated standalone preview, including after editing back to draft: %s", async edit => {
    const b = await standalone(); const frozen = await b.service.generate(user(), { id: b.doc.id, revision: b.doc.revision });
    const draft = edit ? await b.service.save(user(), { id: frozen.id, revision: frozen.revision, draft: frozen.draft, title: "New draft" }) : frozen;
    expect(draft.status).toBe(edit ? "draft" : "preview_ready"); expect(draft.canDeleteDraft).toBe(true);
    const before = copy(b.state); const objects = new Map(b.objects); b.read.mockClear(); b.put.mockClear();
    await expect(b.service.deleteDraft(user(), { id: draft.id, revision: draft.revision })).resolves.toEqual({ id: draft.id, deleted: true });
    expect(b.state.versions).toEqual(before.versions); expect(b.state.assets).toEqual(before.assets); expect(b.objects).toEqual(objects);
    expect(b.state.events.slice(0, -1)).toEqual(before.events); expect(b.state.events.at(-1)?.description).toContain("generated previews");
    for (const ctx of [user(), admin]) await expect(b.service.artifact(ctx, { id: frozen.currentVersion!.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(b.read).not.toHaveBeenCalled(); expect(b.put).not.toHaveBeenCalled();
  });
  it.each(["generated", "failed-render", "generated-then-failed-render", "send-blocked-before-request"])("deletes a never-sent TL draft after %s without removing previews or originals", async mode => {
    const b = await tlCheckpointBackend();
    let draft = b.doc;
    if (mode !== "failed-render") draft = await b.service.generate(user(), { id: draft.id, revision: draft.revision });
    if (mode.includes("failed-render")) {
      b.render.mockRejectedValueOnce(new Error("synthetic renderer unavailable"));
      await expect(b.service.generate(user(), { id: draft.id, revision: draft.revision })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    if (mode === "send-blocked-before-request") await expect(b.service.send(user(), { id: draft.id, revision: draft.revision, versionId: draft.currentVersion!.id, sha256: draft.currentVersion!.sha256 })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect((await b.service.get(user(), { id: draft.id })).canDeleteDraft).toBe(true);
    const before = copy(b.state); const objects = new Map(b.objects); b.read.mockClear(); b.put.mockClear();
    await expect(b.service.deleteDraft(user(), { id: draft.id, revision: draft.revision })).resolves.toEqual({ id: draft.id, deleted: true });
    expect(b.state.versions).toEqual(before.versions); expect(b.state.assets).toEqual(before.assets); expect(b.objects).toEqual(objects);
    expect(b.state.events.slice(0, -1)).toEqual(before.events); expect(b.read).not.toHaveBeenCalled(); expect(b.put).not.toHaveBeenCalled();
  });
  it.each(["active", "completing", "completed", "voided", "declined"])("denies any prior %s request even without a current PDF", async () => {
    const b = mockBackend(); const doc = await b.service.create(user(), { kind: "standalone" });
    vi.mocked(b.repo.hasSigningRequests!).mockResolvedValue(true);
    expect((await b.service.get(user(), { id: doc.id })).canDeleteDraft).toBe(false);
    await expect(b.service.deleteDraft(user(), { id: doc.id, revision: doc.revision })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(b.state.events.some(e => e.type === "draft_deleted")).toBe(false);
  });
  it("fails closed without a signing-history adapter and rolls back on audit failure", async () => {
    const b = mockBackend(); const doc = await b.service.create(user(), { kind: "standalone" });
    const history = b.repo.hasSigningRequests; delete b.repo.hasSigningRequests;
    await expect(b.service.deleteDraft(user(), { id: doc.id, revision: doc.revision })).rejects.toMatchObject({ code: "CONFLICT" });
    b.repo.hasSigningRequests = history;
    vi.mocked(b.repo.event).mockRejectedValueOnce(new Error("audit unavailable"));
    await expect(b.service.deleteDraft(user(), { id: doc.id, revision: doc.revision })).rejects.toThrow("audit unavailable");
    expect(b.state.docs[0].revision).toBe(doc.revision); expect(await b.service.list(user())).toHaveLength(1);
  });
  it("retains an unsent generated preview when deletion CAS fails", async () => {
    const b = await standalone(); const frozen = await b.service.generate(user(), { id: b.doc.id, revision: b.doc.revision });
    const before = copy(b.state); const objects = new Map(b.objects); b.failCAS();
    await expect(b.service.deleteDraft(user(), { id: frozen.id, revision: frozen.revision })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(b.state).toEqual(before); expect(b.objects).toEqual(objects);
  });
  it("fences stale saves/deletions and rejects in-flight generation after tombstoning", async () => {
    const b = await standalone(); const saved = await b.service.save(user(), { id: b.doc.id, revision: b.doc.revision, draft: b.doc.draft, title: "Saved next" });
    await expect(b.service.deleteDraft(user(), { id: b.doc.id, revision: b.doc.revision })).rejects.toMatchObject({ code: "CONFLICT" });
    const originalRead = b.read.getMockImplementation()!;
    let reached!: () => void, release!: () => void;
    const waiting = new Promise<void>(r => { reached = r; }); const resume = new Promise<void>(r => { release = r; });
    b.read.mockImplementationOnce(async key => { reached(); await resume; return originalRead(key); });
    const generate = b.service.generate(user(), { id: saved.id, revision: saved.revision });
    await waiting;
    await b.service.deleteDraft(user(), { id: saved.id, revision: saved.revision });
    release(); await expect(generate).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(b.state.versions).toHaveLength(0); expect(b.state.docs[0].currentVersionId).toBeNull();
  });
});

/** Complete synthetic geometry only; no template, customer file or remote source. */
async function tlCheckpointBackend(options: { joint?: boolean; representative?: boolean; unfinished?: boolean } = {}) {
  const b = mockBackend();
  const original = await b.service.create(user(), { kind: "total_loss" });
  const tl = { ...initialTLDraft("2026-12-08"), claimantName: "Taylor Example", claimantEmail: "taylor@example.test", street: "100 Example Street", city: "Rockville", state: "MD", zip: "20850", salutation: "Taylor", claimNumber: "SYNTHETIC-FINALIZATION", dateOfLoss: "2026-11-12", vehicle: "2019 Honda Civic", vin: "1HGCV1F14KA123456", adjustedValue: "10000.00", taxRate: "6", operatorName: "Jordan Sample", unavailable: { ccc: "Synthetic unavailable", license: "Synthetic unavailable", registration: "Synthetic unavailable", title: "Synthetic unavailable" }, ...(options.joint ? { hasCoOwner: true, coOwnerName: "Casey Example", coOwnerEmail: "casey@example.test", coOwnerStreet: "200 Example Road", coOwnerCity: "Rockville", coOwnerState: "MD", coOwnerZip: "20850" } : {}), ...(options.representative ? { poaRepresentativeEmail: "representative@example.test" } : {}) };
  const suggestions: Omit<AvowField, "id" | "recipientId">[] = [];
  for (const page of [1, 2, 3]) for (const co of options.joint ? [false, true] : [false]) for (const type of (page < 3 ? ["signature", "date", "name"] : ["signature", "date"]) as AvowField["type"][]) {
    suggestions.push({ type, page, x: type === "date" ? 65 : 10, y: (co ? 50 : 20) + (type === "name" ? 7 : 0), width: type === "date" ? 25 : 40, height: 3, required: true, label: `${page === 1 ? "Settlement letter" : page === 2 ? "General Release" : "Maryland POA"} — ${co ? "co-owner" : "owner"} ${type}` });
  }
  if (options.representative) for (const [i, type] of (["signature", "date", "text"] as const).entries()) suggestions.push({ type, page: 3, x: 10, y: 75 + i * 5, width: 40, height: 3, required: true, label: `Maryland POA — Representative ${type}` });
  const rendered: RenderedPacket = { bytes: await pdf(3), pages: 3, suggestedFields: suggestions };
  b.render.mockResolvedValue(rendered);
  const draft = addSuggestedTLOwnerFields({ ...original.draft, tl }, suggestions);
  if (options.unfinished) draft.recipients.push({ id: "unfinished-copy", name: "", email: "partial@", role: "cc", order: 10, authentication: "email" });
  const doc = await b.service.save(user(), { id: original.id, revision: original.revision, draft });
  return { ...b, doc, rendered };
}

describe("server-generated TL Place fields finalization", () => {
  it("keeps unfinished working preview contacts and fields exactly as saved and adds no checkpoint", async () => {
    const b = await tlCheckpointBackend({ unfinished: true });
    const draft = copy(b.doc.draft); draft.fields = draft.fields.slice(0, 1);
    const saved = await b.service.save(user(), { id: b.doc.id, revision: b.doc.revision, draft });
    const working = await b.service.generate(user(), { id: saved.id, revision: saved.revision });
    expect(working.draft).toEqual(draft); expect(b.state.versions[0].manifest.draft).toEqual(draft);
    expect(working.currentVersion).not.toHaveProperty("tlFieldCheckpoint"); expect(b.state.versions[0].manifest).not.toHaveProperty("tlFieldCheckpoint");
  });
  it.each([{}, { joint: true }, { representative: true }, { joint: true, representative: true }])("binds finalized immutable metadata to exact version/hash/source revision/actor: %j", async options => {
    const b = await tlCheckpointBackend(options);
    const frozen = await b.service.generate(user(), { id: b.doc.id, revision: b.doc.revision, finalizeFields: true });
    const version = frozen.currentVersion!;
    expect(version.tlFieldCheckpoint).toEqual({ version: 1, versionId: version.id, sha256: version.sha256, sourceRevision: b.doc.revision, confirmedByUserId: 1, confirmedAt: version.createdAt });
    expect(b.state.versions[0].manifest.tlFieldCheckpoint).toEqual(version.tlFieldCheckpoint);
    expect(b.state.versions[0].inputSha256).toBe(sha256(JSON.stringify(b.state.versions[0].manifest)));
    expect((await b.service.get(user(), { id: frozen.id })).currentVersion!.tlFieldCheckpoint).toEqual(version.tlFieldCheckpoint);
    const retained = copy(b.state.versions[0]);
    const working = await b.service.generate(user(), { id: frozen.id, revision: frozen.revision, finalizeFields: false });
    expect(working.currentVersion).not.toHaveProperty("tlFieldCheckpoint"); expect(b.state.versions[1].manifest).not.toHaveProperty("tlFieldCheckpoint"); expect(b.state.versions[0]).toEqual(retained);
  });
  it.each(["missing", "optional", "position", "fresh-suggestions", "blank-signer", "blank-copy", "partial-copy", "spaced-email", "representative", "joint"])("rejects invalid final %s before storage/version/CAS/event writes", async mode => {
    const b = await tlCheckpointBackend({ joint: mode === "joint", representative: mode === "representative" });
    const draft = copy(b.doc.draft);
    if (mode === "missing") draft.fields = draft.fields.filter(f => !(f.page === 2 && f.type === "date"));
    if (mode === "optional") draft.fields.find(f => f.page === 1 && f.type === "name")!.required = false;
    if (mode === "position") draft.fields.find(f => f.page === 3 && f.type === "date")!.x += 3;
    if (mode === "blank-signer") draft.recipients[0].name = "";
    if (mode === "blank-copy" || mode === "partial-copy") draft.recipients.push({ id: "copy", name: "", email: mode === "blank-copy" ? "" : "partial@", role: "cc", order: 10, authentication: "email" });
    if (mode === "spaced-email") draft.recipients[0].email = ` ${draft.recipients[0].email} `;
    if (mode === "representative") draft.fields = draft.fields.filter(f => !(f.recipientId === "poa-representative" && f.type === "text"));
    if (mode === "joint") draft.fields = draft.fields.filter(f => !(f.recipientId === "co-owner" && f.page === 2 && f.type === "name"));
    const saved = await b.service.save(user(), { id: b.doc.id, revision: b.doc.revision, draft });
    if (mode === "fresh-suggestions") b.render.mockResolvedValue({ ...b.rendered, suggestedFields: b.rendered.suggestedFields.map((s, i) => i === 0 ? { ...s, x: s.x + 4 } : s) });
    const before = copy(b.state); b.put.mockClear(); vi.mocked(b.repo.insertVersion).mockClear(); vi.mocked(b.repo.cas).mockClear(); vi.mocked(b.repo.event).mockClear();
    await expect(b.service.generate(user(), { id: saved.id, revision: saved.revision, finalizeFields: true })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(b.render).toHaveBeenCalledOnce(); expect(b.put).not.toHaveBeenCalled(); expect(b.repo.insertVersion).not.toHaveBeenCalled(); expect(b.repo.cas).not.toHaveBeenCalled(); expect(b.repo.event).not.toHaveBeenCalled(); expect(b.state).toEqual(before);
  });
  it("does not accept a checkpoint through ordinary save or allow caller-supplied manifest proof", async () => {
    const b = await tlCheckpointBackend();
    const forged = { version: 1, versionId: randomUUID(), sha256: "a".repeat(64), sourceRevision: b.doc.revision, confirmedByUserId: 1, confirmedAt: 1_800_000_000_000 };
    await expect(b.service.save(user(), { id: b.doc.id, revision: b.doc.revision, draft: { ...b.doc.draft, tlFieldCheckpoint: forged } as any })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const saved = await b.service.save(user(), { id: b.doc.id, revision: b.doc.revision, draft: b.doc.draft, tlFieldCheckpoint: forged } as any);
    const working = await b.service.generate(user(), { id: saved.id, revision: saved.revision, tlFieldCheckpoint: forged } as any);
    expect(working.currentVersion).not.toHaveProperty("tlFieldCheckpoint"); expect(b.state.versions[0].manifest).not.toHaveProperty("tlFieldCheckpoint");
  });
  it("rejects stale and failed-CAS final generation without replacing a retained frozen version", async () => {
    const b = await tlCheckpointBackend();
    const working = await b.service.generate(user(), { id: b.doc.id, revision: b.doc.revision }); const before = copy(b.state);
    b.put.mockClear(); b.render.mockClear();
    await expect(b.service.generate(user(), { id: working.id, revision: b.doc.revision, finalizeFields: true })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(b.put).not.toHaveBeenCalled(); expect(b.render).not.toHaveBeenCalled();
    b.failCAS();
    await expect(b.service.generate(user(), { id: working.id, revision: working.revision, finalizeFields: true })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(b.state).toEqual(before); expect(b.state.versions).toHaveLength(1); expect(b.state.versions[0].manifest).not.toHaveProperty("tlFieldCheckpoint");
  });
  it("omits checkpoint for standalone true finalization while preserving blank preview contacts and exact source bytes", async () => {
    const b = await standalone(); const draft = copy(b.doc.draft);
    draft.recipients.push({ id: "blank", name: "", email: "", role: "signer", order: 1, authentication: "email" });
    const saved = await b.service.save(user(), { id: b.doc.id, revision: b.doc.revision, draft });
    const frozen = await b.service.generate(user(), { id: saved.id, revision: saved.revision, finalizeFields: true });
    expect(frozen.currentVersion).not.toHaveProperty("tlFieldCheckpoint"); expect(b.state.versions[0].manifest).not.toHaveProperty("tlFieldCheckpoint"); expect(frozen.draft).toEqual(draft); expect(frozen.currentVersion!.sha256).toBe(sha256(b.bytes)); expect(b.render).not.toHaveBeenCalled();
  });
  it("never exposes malformed or mismatched persisted checkpoint metadata as public proof", async () => {
    const b = await tlCheckpointBackend(); const frozen = await b.service.generate(user(), { id: b.doc.id, revision: b.doc.revision, finalizeFields: true });
    const retained = copy(b.state.versions[0]);
    b.state.versions[0].manifest.tlFieldCheckpoint!.sha256 = "0".repeat(64);
    expect((await b.service.get(user(), { id: frozen.id })).currentVersion).not.toHaveProperty("tlFieldCheckpoint");
    b.state.versions[0] = retained; delete b.state.versions[0].manifest.tlFieldCheckpoint;
    const before = copy(b.state.versions[0]);
    expect((await b.service.get(user(), { id: frozen.id })).currentVersion).not.toHaveProperty("tlFieldCheckpoint"); expect(b.state.versions[0]).toEqual(before);
  });
  it("strict router accepts only an optional boolean and never a client checkpoint", async () => {
    const { avowprintRouter } = await import("./routers/avowprint");
    const caller = avowprintRouter.createCaller(user() as any);
    const generated = vi.spyOn(avowPrintService, "generate").mockResolvedValue({} as any);
    try {
      const input = { id: randomUUID(), revision: 1 };
      for (const finalizeFields of ["true", 1, null, {}, []]) await expect(caller.generate({ ...input, finalizeFields } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(caller.generate({ ...input, tlFieldCheckpoint: {} } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(generated).not.toHaveBeenCalled();
      await caller.generate(input); expect(generated.mock.calls.at(-1)![1]).not.toHaveProperty("finalizeFields");
      await caller.generate({ ...input, finalizeFields: false }); expect(generated.mock.calls.at(-1)![1]).toEqual({ ...input, finalizeFields: false });
      await caller.generate({ ...input, finalizeFields: true }); expect(generated.mock.calls.at(-1)![1]).toEqual({ ...input, finalizeFields: true });
    } finally { generated.mockRestore(); }
  });
});


describe("native workflows and ordered document sources", () => {
  const workflow = () => ({ id: "10000000-0000-4000-8000-000000000001", revision: 2, name: "Company agreement", steps: [{ id: "agreement", label: "Agreement", required: true, assetIds: [] as string[] }, { id: "support", label: "Supporting material", required: false, assetIds: [] as string[] }] });
  async function sizedPdf(width: number, pages = 1) { const doc = await PDFDocument.create(); for (let i = 0; i < pages; i++) doc.addPage([width + i, 400]); return Buffer.from(await doc.save()); }
  it("appends multiple PDFs, freezes every page in selected order and retains prior exact versions", async () => {
    const b = await standalone();
    const first = await b.service.generate(user(), { id: b.doc.id, revision: b.doc.revision });
    const history = copy(b.state.versions[0]);
    const next = await b.service.upload(user(), { id: first.id, revision: first.revision, slot: "document", append: true, files: [{ filename: "second.pdf", bytes: await sizedPdf(333, 2) }, { filename: "third.pdf", bytes: await sizedPdf(444) }] });
    expect(next.draft.attachments.document).toHaveLength(3); expect(next.currentVersion).toBeNull();
    const ids = next.draft.attachments.document;
    const ordered = await b.service.save(user(), { id: next.id, revision: next.revision, draft: { ...next.draft, attachments: { ...next.draft.attachments, document: [ids[2], ids[0], ids[1]] } } });
    const frozen = await b.service.generate(user(), { id: ordered.id, revision: ordered.revision });
    const bytes = (await b.service.artifact(user(), { id: frozen.currentVersion!.id })).bytes;
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPages().map(page => page.getWidth())).toEqual([444, 300, 333, 334]);
    expect(frozen.currentVersion!.pages).toBe(4);
    expect(b.state.versions[1].manifest.attachments.map(asset => asset.id)).toEqual([ids[2], ids[0], ids[1]]);
    expect(b.state.versions[0]).toEqual(history);
    expect((await b.service.artifact(user(), { id: first.currentVersion!.id })).bytes).toEqual(b.bytes);
    expect(b.render).not.toHaveBeenCalled();
    const replaced = await b.service.upload(user(), { id: frozen.id, revision: frozen.revision, slot: "document", files: [{ filename: "replacement.pdf", bytes: b.bytes }] });
    expect(replaced.draft.attachments.document).toHaveLength(1); expect(replaced.assets).toHaveLength(4);
    expect(b.state.versions[0]).toEqual(history);
  });
  it("keeps missing required workflow attachments as savable drafts but blocks generation before artifact writes", async () => {
    const b = await standalone(); const snapshot = workflow();
    const saved = await b.service.save(user(), { id: b.doc.id, revision: b.doc.revision, draft: { ...b.doc.draft, workflow: snapshot } });
    expect(saved.draft.workflow).toEqual(snapshot); const before = copy(b.state); b.put.mockClear();
    await expect(b.service.generate(user(), { id: saved.id, revision: saved.revision })).rejects.toThrow("Agreement: Add at least one attachment");
    expect(b.put).not.toHaveBeenCalled(); expect(b.state).toEqual(before);
    snapshot.steps[0].assetIds = [...saved.draft.attachments.document];
    const assigned = await b.service.save(user(), { id: saved.id, revision: saved.revision, draft: { ...saved.draft, workflow: snapshot } });
    const frozen = await b.service.generate(user(), { id: assigned.id, revision: assigned.revision });
    expect(frozen.currentVersion!.sha256).toBe(sha256(b.bytes)); expect(b.state.versions[0].manifest.draft.workflow).toEqual(snapshot);
    const history = copy(b.state.versions[0]);
    const changed = await b.service.save(user(), { id: frozen.id, revision: frozen.revision, draft: { ...frozen.draft, workflow: { ...snapshot, name: "Changed snapshot" } } });
    expect(changed.currentVersion).toBeNull(); expect(b.state.versions[0]).toEqual(history);
  });
  it.each(["foreign", "duplicate-step", "duplicate-within-step"])("rejects %s assignments on save without changing stored history", async kind => {
    const b = await standalone(); const snapshot = workflow(); const selected = b.doc.draft.attachments.document[0];
    snapshot.steps[0].assetIds = [kind === "foreign" ? "unselected-original" : selected];
    if (kind === "duplicate-step") snapshot.steps[1].assetIds = [selected];
    if (kind === "duplicate-within-step") snapshot.steps[0].assetIds.push(selected);
    const before = copy(b.state);
    await expect(b.service.save(user(), { id: b.doc.id, revision: b.doc.revision, draft: { ...b.doc.draft, workflow: snapshot } })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(b.state).toEqual(before);
  });
  it("caps append selections before encrypted writes and keeps replacement behavior when append is absent", async () => {
    const b = await standalone();
    const next = await b.service.upload(user(), { id: b.doc.id, revision: b.doc.revision, slot: "document", append: true, files: Array.from({ length: 19 }, (_, i) => ({ filename: `${i}.pdf`, bytes: b.bytes })) });
    expect(next.draft.attachments.document).toHaveLength(20); const before = copy(b.state); b.put.mockClear();
    await expect(b.service.upload(user(), { id: next.id, revision: next.revision, slot: "document", append: true, files: [{ filename: "overflow.pdf", bytes: b.bytes }] })).rejects.toThrow("20 selected PDFs");
    expect(b.put).not.toHaveBeenCalled(); expect(b.state).toEqual(before);
    const replaced = await b.service.upload(user(), { id: next.id, revision: next.revision, slot: "document", files: [{ filename: "replacement.pdf", bytes: b.bytes }] });
    expect(replaced.draft.attachments.document).toHaveLength(1); expect(replaced.assets).toHaveLength(21);
  });
  it("preserves selected workflow assignments on append and clears only deselected assignments on replacement", async () => {
    const b = await standalone(); const snapshot = workflow(); snapshot.steps[0].assetIds = b.doc.draft.attachments.document;
    const saved = await b.service.save(user(), { id: b.doc.id, revision: b.doc.revision, draft: { ...b.doc.draft, workflow: snapshot } });
    const next = await b.service.upload(user(), { id: saved.id, revision: saved.revision, slot: "document", append: true, files: [{ filename: "second.pdf", bytes: b.bytes }] });
    expect(next.draft.workflow).toEqual(snapshot);
    const replacement = await b.service.upload(user(), { id: next.id, revision: next.revision, slot: "document", files: [{ filename: "third.pdf", bytes: b.bytes }] });
    expect(replacement.draft.workflow!.steps[0].assetIds).toEqual([]);
    expect(replacement.draft.workflow!.steps[0].required).toBe(true);
  });
  it("copies trusted blank recipients/routing/workflow into an independent native draft and refuses Total Loss workflow metadata", async () => {
    const b = mockBackend(); const snapshot = workflow(); const recipients = [{ id: "customer", name: "", email: "", role: "signer" as const, order: 1, authentication: "email" as const }];
    const doc = await b.service.create(user(), { kind: "standalone", title: "Copied workflow", workflow: snapshot, recipients, routing: "parallel" });
    expect(doc.draft).toMatchObject({ workflow: snapshot, recipients, routing: "parallel" });
    snapshot.name = "Later recipe edit"; expect(doc.draft.workflow!.name).toBe("Company agreement");
    expect(doc.versions).toEqual([]); expect(doc.assets).toEqual([]); const before = copy(b.state);
    await expect(b.service.create(user(), { kind: "total_loss", workflow: workflow() })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(b.state).toEqual(before);
  });
});
