import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, PDFName, PDFString } from "pdf-lib";
import { addSuggestedTLOwnerFields, emptyAttachments, initialTLDraft, type AvowDraft, type AvowField } from "../shared/avowprint";
import { syncTLHandlerCopyRecipients } from "../shared/tlHandlerCopies";
import type { AvowAssetRow, AvowDocumentRow, AvowVersionRow, AvowEventRow } from "../drizzle/avowprintSchema";
import type { AvowSigningRequestRow, AvowSigningRecipientRow, AvowSigningSubmissionRow, AvowSigningEventRow, AvowSigningKeyRow, AvowSigningDeliveryRow } from "../drizzle/avowprintSigningSchema";
import { createAvowPrintService, decryptAvowBytes, encryptAvowBytes, sha256, validateSelection, type AvowRepository } from "./avowprintService";
import { createAvowPrintSigningService, type AvowSigningRepository, type AvowSigningDependencies } from "./avowprintSigningService";
import { renderTotalLossPacket } from "./tlSettlementPdf";
import { tlSettlementAssets } from "./tlSettlementAssets";
vi.mock("./storage", () => ({ storageGetSignedUrl: async (key: string) => `https://tl-recovery-assets.test/${key}` }));
const clone = <T>(v: T): T => structuredClone(v);
const context = { user: { id: 7, name: "Synthetic requester", role: "user", email: "browser-untrusted@example.test" }, req: { headers: {} } };
const secret = "isolated-TL-recovery-master-not-production";
const now = Date.UTC(2026, 11, 14, 23);
const handlerEmail = "monique.scott@drivewhip.com";
const sourceNames = { stationery: "letter-stationery.pdf", marylandPoa: "maryland-vr470.pdf", regularFont: "LiberationSans-Regular.ttf", boldFont: "LiberationSans-Bold.ttf" };
const temp = mkdtempSync(join(tmpdir(), "tl-native-maryland-artwork-"));
function packetText(bytes: Uint8Array) {
  const path = join(temp, `${randomUUID()}.pdf`);
  writeFileSync(path, bytes);
  return execFileSync("pdftotext", ["-layout", path, "-"], { encoding: "utf8" })
    .split("\f").filter(page => page.trim()).map(page => page.replace(/\s+/g, " "));
}
beforeAll(() => {
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "TIDB_DATABASE_URL", "DB_URL"]) process.env[key] = "";
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.origin !== "https://tl-recovery-assets.test") throw new Error("External network disabled");
    const entry = Object.entries(tlSettlementAssets).find(([, asset]) => url.pathname.slice(1) === asset.key);
    if (!entry) throw new Error("Unrecognized pinned source");
    return new Response(readFileSync(`/home/ubuntu/webdev-static-assets/avowprint/${sourceNames[entry[0] as keyof typeof sourceNames]}`));
  }));
});
afterAll(() => { vi.unstubAllGlobals(); rmSync(temp, { recursive: true, force: true }); });
function draft(variant: "1" | "2" | "3" | "4" = "3"): AvowDraft {
  return { tl: { ...initialTLDraft("2026-12-14"), variant, handlerName: "Monique Scott", claimantName: "Taylor Example", claimantEmail: "taylor@example.test", salutation: "Mx. Example", street: "100 Synthetic Street", city: "Rockville", state: "MD", zip: "20850", claimNumber: "SYNTHETIC-RECOVERY-0199", dateOfLoss: "2026-11-12", vehicle: "2019 Honda Civic", vin: "1HGCV1F14KA123456", adjustedValue: "2000.00", taxRate: "6", dmvFee: "35", salvage: "500", operatorName: "Jordan Sample", storageFacility: "Synthetic Storage Facility", unavailable: { ccc: "Synthetic unavailable", license: "Synthetic unavailable", registration: "Synthetic unavailable", title: "Synthetic unavailable" } }, recipients: [], fields: [], routing: "sequential", attachments: emptyAttachments() };
}
function document(d: AvowDraft): AvowDocumentRow {
  return { id: randomUUID(), avowId: "AVOW-SYNTHETIC-TL", ownerUserId: 7, kind: "total_loss", title: "Total Loss Settlement", claimNumber: d.tl!.claimNumber, revision: 1, draft: clone(d), currentVersionId: null, createdAt: now, updatedAt: now };
}
function generationFixture(d: AvowDraft) {
  const state = { doc: document(d), assets: [] as AvowAssetRow[], versions: [] as AvowVersionRow[], events: [] as AvowEventRow[] };
  const objects = new Map<string, Buffer>();
  const repo: AvowRepository = {
    transaction: async fn => { const backup = clone(state); try { return await fn(repo); } catch (error) { Object.assign(state, backup); throw error; } },
    document: async id => id === state.doc.id ? clone(state.doc) : undefined, documents: async () => [clone(state.doc)],
    assets: async () => clone(state.assets), versions: async () => clone(state.versions), events: async () => clone(state.events), hasSigningRequests: async () => false,
    artifact: async id => clone(state.assets.find(a => a.id === id) ?? state.versions.find(v => v.id === id)),
    insertDocument: async () => { throw new Error("unused"); }, insertAssets: async rows => { state.assets.push(...clone(rows)); }, insertVersion: async row => { state.versions.push(clone(row)); }, event: async row => { state.events.push(clone(row)); },
    cas: async (id, revision, patch) => { if (id !== state.doc.id || revision !== state.doc.revision) return false; Object.assign(state.doc, clone(patch)); return true; },
  };
  const read = vi.fn(async (key: string) => { const bytes = objects.get(key); if (!bytes) throw new Error("No retained original"); return Buffer.from(bytes); });
  const put = vi.fn(async (key: string, bytes: Buffer) => { objects.set(key, Buffer.from(bytes)); return { key }; });
  const render = vi.fn(renderTotalLossPacket);
  const service = createAvowPrintService({ repository: async () => repo, secret: () => secret, read, put, render, now: () => now, id: randomUUID });
  function original(slot: AvowAssetRow["slot"], bytes: Buffer, patch: Partial<AvowAssetRow> = {}) {
    const id = randomUUID(), key = `avowprint-private/${id}.avowenc`;
    const row: AvowAssetRow = { id, documentId: state.doc.id, slot, filename: "retained-synthetic.pdf", mimeType: "application/pdf", pages: 1, size: bytes.length, sha256: sha256(bytes), storageKey: key, createdByUserId: 7, createdAt: now, ...patch };
    state.assets.push(row); objects.set(key, encryptAvowBytes(bytes, id, secret)); state.doc.draft.attachments[slot] = [id]; return row;
  }
  return { state, objects, repo, read, put, render, service, original };
}
async function sourcePdf(unsafe = false) { const pdf = await PDFDocument.create(); pdf.addPage([612, 792]); if (unsafe) pdf.catalog.set(PDFName.of("OpenAction"), pdf.context.obj({ S: "JavaScript", JS: PDFString.of("app.alert('synthetic')") })); return Buffer.from(await pdf.save()); }
describe("native inactive Total Loss POA selection", () => {
  it.each(["2", "3", "4"] as const)("variant %s ignores missing, mismatched and unsafe originals before byte reads and manifest inclusion", async variant => {
    for (const mode of ["missing", "mismatched", "unsafe", "invalid-metadata"]) {
      const b = generationFixture(draft(variant));
      if (mode === "missing") b.state.doc.draft.attachments.poa = ["missing-original-id"];
      else b.original("poa", await sourcePdf(mode === "unsafe"), mode === "mismatched" ? { documentId: randomUUID(), slot: "title" } : mode === "invalid-metadata" ? { mimeType: "application/x-unsafe", size: -1, pages: 999 } : {});
      const originalIds = clone(b.state.doc.draft.attachments.poa), originals = clone(b.state.assets), beforeObjects = new Map(b.objects);
      const saved = await b.service.save(context, { id: b.state.doc.id, revision: 1, draft: b.state.doc.draft });
      const generated = await b.service.generate(context, { id: saved.id, revision: saved.revision });
      expect(b.read).not.toHaveBeenCalled(); expect(b.render.mock.calls[0][1]).not.toHaveProperty("poa");
      expect(b.state.versions[0].manifest.attachments).not.toEqual(expect.arrayContaining([expect.objectContaining({ slot: "poa" })]));
      expect(generated.draft.attachments.poa).toEqual(originalIds); expect(b.state.versions[0].manifest.draft.attachments.poa).toEqual(originalIds); expect(b.state.assets).toEqual(originals);
      for (const [key, bytes] of beforeObjects) expect(b.objects.get(key)).toEqual(bytes);
      expect(generated.currentVersion!.pages).toBe(6);
    }
  });
  it("does not weaken variant-1 selected-source ownership, original integrity or unsafe PDF admission", async () => {
    const missing = generationFixture(draft("1")); missing.state.doc.draft.attachments.poa = ["missing"];
    await expect(missing.service.generate(context, { id: missing.state.doc.id, revision: 1 })).rejects.toMatchObject({ code: "BAD_REQUEST" }); expect(missing.read).not.toHaveBeenCalled();
    const mismatch = generationFixture(draft("1")); mismatch.original("poa", await sourcePdf(), { documentId: randomUUID() });
    expect(() => validateSelection(mismatch.state.doc, mismatch.state.doc.draft, mismatch.state.assets)).toThrow(/belong/);
    const unsafe = generationFixture(draft("1")); unsafe.state.doc.draft.tl!.poaMode = "uploaded"; unsafe.original("poa", await sourcePdf(true));
    await expect(unsafe.service.generate(context, { id: unsafe.state.doc.id, revision: 1 })).rejects.toMatchObject({ code: "BAD_REQUEST" }); expect(unsafe.read).toHaveBeenCalledOnce(); expect(unsafe.put).not.toHaveBeenCalled();
  });
  it("still rejects unrelated stale slots, invalid return labels and manual fields beyond actual page bounds", async () => {
    for (const slot of ["ccc", "license", "registration", "title", "document"] as const) {
      const b = generationFixture(draft()); b.state.doc.draft.attachments[slot] = ["missing"];
      await expect(b.service.generate(context, { id: b.state.doc.id, revision: 1 })).rejects.toMatchObject({ code: "BAD_REQUEST" }); expect(b.read).not.toHaveBeenCalled();
    }
    const b = generationFixture(draft()); b.state.doc.draft.recipients = [{ id: "custom", name: "Custom signer", email: "custom@example.test", role: "signer", order: 1, authentication: "email" }];
    b.state.doc.draft.fields = [{ id: "custom-field", recipientId: "custom", type: "text", page: 7, x: 10, y: 10, width: 20, height: 4, required: true, label: "Custom unrelated manual field" }];
    await expect(b.service.generate(context, { id: b.state.doc.id, revision: 1 })).rejects.toThrow(/outside the generated PDF/); expect(b.put).not.toHaveBeenCalled(); expect(b.state.doc.draft.fields).toHaveLength(1);
  });
  it("permits plain save and working generation for Cabrera without pretending copy readiness", async () => {
    const d = draft(); d.tl!.handlerName = "Giovanni Cabrera"; const b = generationFixture(d);
    const saved = await b.service.save(context, { id: b.state.doc.id, revision: 1, draft: d });
    const generated = await b.service.generate(context, { id: saved.id, revision: saved.revision });
    expect(generated.draft.recipients).toEqual([]); expect(generated.draft.tl!.handlerName).toBe("Giovanni Cabrera");
  });
  it.each([["NJ", "New Jersey"], ["VA", "Virginia"], ["CA", "California"]])("generates actual Maryland VR-470 with a %s release through the native saved/frozen path", async (claimState, jurisdiction) => {
    const d = draft("1");
    Object.assign(d.tl!, {
      claimState, poaMode: "maryland", titleReturnInstructions: undefined,
      state: "NJ", coOwnerState: "VA", taxRate: "6.625", dmvFee: "35.00",
      vehicleMake: "Honda", modelYear: "2019", titleNumber: "SYNTHETIC-TITLE", mileage: "12345",
      edits: { middle: "Literal negotiated POA wording remains unchanged." },
    });
    const b = generationFixture(d), before = clone(d);
    const saved = await b.service.save(context, { id: b.state.doc.id, revision: 1, draft: d });
    const generated = await b.service.generate(context, { id: saved.id, revision: saved.revision });
    const version = b.state.versions[0];
    const artifact = await b.service.artifact(context, { id: version.id });
    const pages = packetText(artifact.bytes);
    expect(generated.currentVersion!.pages).toBe(7);
    expect(pages).toHaveLength(7);
    expect(pages[0]).toContain(d.tl!.edits.middle);
    expect(pages[0]).toContain("Maryland Power of Attorney (VR-470 (12-25))");
    expect(pages[1]).toContain(`laws of the State of ${jurisdiction}`);
    expect(pages[1]).not.toContain("laws of the State of Maryland");
    expect(pages[2]).toContain("Restricted Power of Attorney");
    expect(pages[2]).toContain("VR-470 (12-25)");
    expect(pages[2]).toContain("Whip Inc - Samantha Stone");
    expect(pages[2]).toContain("Title Clerk");
    expect(pages[2]).toContain("14670 Southlawn Lane");
    expect(pages[2]).toContain("Rockville");
    expect(pages[2]).toContain("20850");
    expect(pages[2]).toContain(d.tl!.claimantName);
    expect(pages[2]).toContain(d.tl!.vin);
    expect(pages[2]).toContain("NJ");
    expect(vi.mocked(fetch).mock.calls.some(([input]) => String(input) === `https://tl-recovery-assets.test/${tlSettlementAssets.marylandPoa.key}`)).toBe(true);
    expect((await PDFDocument.load(artifact.bytes)).catalog.has(PDFName.of("AcroForm"))).toBe(false);
    expect(b.render.mock.calls[0][1]).not.toHaveProperty("poa");
    expect(version.manifest.attachments).toEqual([]);
    expect(version.manifest.suggestedFields.filter(field => field.page === 3).map(field => field.type)).toEqual(["signature", "date"]);
    expect(generated.draft).toEqual(before);
    expect(version.manifest.draft).toEqual(before);
    expect(artifact.sha256).toBe(version.sha256);
    expect(b.state.assets).toEqual([]);
  });
  it.each(["unsupported-state", "stale-law", "unconfirmed-law", "stale-manual-state"])("blocks %s on fresh native generation before bytes/storage while preserving manual inputs and plain save", async mode => {
    const d = draft("1");
    if (mode === "unsupported-state") d.tl!.claimState = "Unknown state";
    if (mode === "stale-law") { d.tl!.claimState = "GA"; d.tl!.edits.release6 = "This release is governed by the laws of Maryland."; }
    if (mode === "unconfirmed-law") { d.tl!.claimState = "GA"; d.tl!.edits.release6 = "Literal negotiated legal terms with no reviewed jurisdiction."; }
    if (mode === "stale-manual-state") { d.tl!.claimState = "GA"; d.tl!.edits.release4 = "The reviewed Maryland contract remains literal."; }
    const b = generationFixture(d), saved = await b.service.save(context, { id: b.state.doc.id, revision: 1, draft: d });
    const before = clone(b.state);
    await expect(b.service.generate(context, { id: saved.id, revision: saved.revision })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(b.state).toEqual(before); expect(b.read).not.toHaveBeenCalled(); expect(b.put).not.toHaveBeenCalled(); expect(b.render).not.toHaveBeenCalled();
  });
  it("keeps unsafe active CCC/title originals subject to native PDF admission", async () => {
    for (const slot of ["ccc", "title"] as const) {
      const b = generationFixture(draft()); b.original(slot, await sourcePdf(true)); b.state.doc.draft.tl!.unavailable[slot] = "";
      await expect(b.service.generate(context, { id: b.state.doc.id, revision: 1 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(b.read).toHaveBeenCalledOnce(); expect(b.put).not.toHaveBeenCalled(); expect(b.state.versions).toEqual([]);
    }
  });
});

type SigningState = { documents: AvowDocumentRow[]; versions: AvowVersionRow[]; requests: AvowSigningRequestRow[]; recipients: AvowSigningRecipientRow[]; submissions: AvowSigningSubmissionRow[]; events: AvowSigningEventRow[]; keys: AvowSigningKeyRow[]; deliveries: AvowSigningDeliveryRow[] };
async function signingFixture(mode = "managed", requesterEmail = "requester@example.test") {
  let d = draft();
  const suggestions: Omit<AvowField, "id" | "recipientId">[] = [1, 2].flatMap(page => (["signature", "date", "name"] as const).map((type, i) => ({ type, page, x: 10 + i * 25, y: 55, width: 20, height: 4, required: true, label: `Document ${page} owner ${type}` })));
  d = addSuggestedTLOwnerFields(d, suggestions);
  if (mode === "manual" || mode === "duplicate") d.recipients.push({ id: "manual-copy", name: "Manually entered handler", email: handlerEmail.toUpperCase(), role: "cc", order: 3, authentication: "email" });
  if (mode === "signer" || mode === "duplicate") { d.recipients.push({ id: "handler-signer", name: "Monique Scott", email: handlerEmail, role: "signer", order: 2, authentication: "email" }); d.fields.push({ id: "handler-signature", recipientId: "handler-signer", type: "signature", page: 1, x: 10, y: 80, width: 30, height: 4, required: true, label: "Additional manual signature" }); }
  d = syncTLHandlerCopyRecipients(d, requesterEmail);
  const doc = document(d); doc.revision = 2;
  const pdf = await PDFDocument.create(); for (let i = 0; i < 6; i++) pdf.addPage([612, 792]); const original = Buffer.from(await pdf.save());
  const versionId = randomUUID(), keyId = "00000000-0000-4000-8000-000000000001"; doc.currentVersionId = versionId;
  const version: AvowVersionRow = { id: versionId, documentId: doc.id, number: 1, revision: 2, filename: "synthetic-tl.pdf", mimeType: "application/pdf", pages: 6, size: original.length, sha256: sha256(original), storageKey: "avowprint-private/source.avowenc", manifest: { build: "isolated", draft: clone(d), title: doc.title, claimNumber: doc.claimNumber, kind: "total_loss", sourceRevision: 1, attachments: [], suggestedFields: suggestions, tlFieldCheckpoint: { version: 1, versionId, sha256: sha256(original), sourceRevision: 1, confirmedByUserId: 7, confirmedAt: now } }, inputSha256: "a".repeat(64), createdByUserId: 7, createdAt: now };
  const material = Buffer.from(JSON.stringify({ p12: Buffer.from("synthetic-non-crypto-p12").toString("base64"), passphrase: "isolated" }));
  const key: AvowSigningKeyRow = { id: keyId, encrypted: encryptAvowBytes(material, keyId, secret).toString("base64"), materialSize: material.length, materialSha256: sha256(material), certificatePem: "SYNTHETIC CERTIFICATE", fingerprint: "a".repeat(64), trust: "self-issued", createdAt: now, expiresAt: now + 366 * 86400000, createdByUserId: 7 };
  const state: SigningState = { documents: [doc], versions: [version], keys: [key], requests: [], recipients: [], submissions: [], events: [], deliveries: [] };
  const write = vi.fn();
  const insert = <T>(rows: T[], row: T) => { write(); rows.push(clone(row)); };
  const repo: AvowSigningRepository = {
    transaction: async fn => { const backup = clone(state); try { return await fn(repo); } catch (error) { Object.assign(state, backup); throw error; } },
    document: async id => clone(state.documents.find(r => r.id === id)), version: async id => clone(state.versions.find(r => r.id === id)), ownerEmail: vi.fn(async () => requesterEmail),
    request: async id => clone(state.requests.find(r => r.id === id)), requests: async id => clone(state.requests.filter(r => r.documentId === id)), forVersion: async (id, version) => clone(state.requests.find(r => r.documentId === id && r.versionId === version)),
    token: async hash => clone(state.recipients.find(r => r.tokenHash === hash)), recipients: async id => clone(state.recipients.filter(r => r.requestId === id)), submissions: async id => clone(state.submissions.filter(r => r.requestId === id)), events: async id => clone(state.events.filter(r => r.requestId === id)), deliveries: async id => clone(state.deliveries.filter(r => r.requestId === id)), key: async () => clone(state.keys[0]),
    insertRequest: async row => insert(state.requests, row), insertRecipient: async row => insert(state.recipients, row), insertSubmission: async row => insert(state.submissions, row), insertEvent: async row => insert(state.events, row), insertKey: async row => insert(state.keys, row), insertDelivery: async row => insert(state.deliveries, row),
    patchRequest: async (id, patch) => { write(); Object.assign(state.requests.find(r => r.id === id)!, clone(patch)); }, patchRecipient: async (id, patch) => { write(); Object.assign(state.recipients.find(r => r.id === id)!, clone(patch)); }, patchDelivery: async (id, patch) => { write(); Object.assign(state.deliveries.find(r => r.id === id)!, clone(patch)); },
  };
  const storage = new Map([[version.storageKey, encryptAvowBytes(original, version.id, secret)]]);
  const sealed = Buffer.from("%PDF-isolated-sealed-evidence");
  const notify = vi.fn<AvowSigningDependencies["notify"]>(async () => ({ messageId: randomUUID() }));
  const read = vi.fn(async (key: string) => { const bytes = storage.get(key); if (!bytes) throw new Error("missing"); return Buffer.from(bytes); });
  const put = vi.fn(async (key: string, bytes: Buffer) => { storage.set(key, Buffer.from(bytes)); return { key }; });
  const assemble = vi.fn(async () => ({ bytes: sealed, pages: 7, sha256: sha256(sealed), certificateFingerprint: key.fingerprint }));
  const service = createAvowPrintSigningService({ repository: async () => repo, now: () => now, id: randomUUID, token: () => randomBytes(32).toString("base64url"), secret: () => secret, origin: () => "https://synthetic.test", read, put, notify, notificationReadiness: async () => ({ ready: true, email: "shared-from@example.test" }), validatePdf: async () => ({}), validateValues: async () => undefined, assemble });
  const input = { id: doc.id, revision: 2, versionId: version.id, sha256: version.sha256 };
  const token = (id: string) => { const recipient = state.recipients.find(r => r.recipientId === id)!; return decryptAvowBytes(Buffer.from(recipient.tokenEncrypted, "base64"), `token:${recipient.id}`, secret, recipient.tokenHash, 43).toString(); };
  async function complete() {
    for (const recipient of version.manifest.draft.recipients.filter(r => r.role === "signer")) {
      const values = Object.fromEntries(version.manifest.draft.fields.filter(f => f.recipientId === recipient.id && f.type === "signature").map(f => [f.id, recipient.name]));
      await service.submit({ req: { ip: "192.0.2.11", headers: {} } }, { token: token(recipient.id), sourceSha256: version.sha256, consent: true, values, timeZone: "America/New_York" });
    }
  }
  return { state, repo, write, storage, read, put, notify, assemble, service, input, complete, sealed };
}
describe("native frozen Total Loss handler-copy send", () => {
  it.each(["managed", "manual", "signer", "duplicate", "requester"])("%s uses existing native recipients and exact retained final PDF, with mandatory requester and handler dedup", async mode => {
    const requester = mode === "requester" ? handlerEmail.toUpperCase() : "requester@example.test";
    const b = await signingFixture(mode, requester), frozen = clone(b.state.versions[0]);
    const request = await b.service.send(context, b.input);
    expect(b.state.requests[0].snapshot.source).toEqual(frozen); expect(b.state.requests[0].snapshot.recipients).toEqual(frozen.manifest.draft.recipients); expect(b.state.requests[0].snapshot.senderEmail).toBe(requester);
    expect(b.state.requests[0].snapshot).toMatchObject({ tlHandlerCopiesVersion: 1, tlHandlerCopyEmail: handlerEmail });
    expect(request.recipients.filter(r => r.role === "cc").every(r => !request.fields.some(f => f.recipientId === r.id))).toBe(true);
    expect(b.notify.mock.calls.every(([input]) => input.to.toLowerCase() !== handlerEmail || mode === "signer" || mode === "duplicate")).toBe(true);
    await b.complete();
    const completionCalls = b.notify.mock.calls.map(([input]) => input).filter(input => input.pdfAttachment);
    expect(b.state.requests[0].status).toBe("completed"); expect(completionCalls.filter(input => input.to.toLowerCase() === handlerEmail)).toHaveLength(1);
    expect(completionCalls.filter(input => input.to === requester)).toHaveLength(1); expect(completionCalls.every(input => input.pdfAttachment!.bytes.equals(b.sealed))).toBe(true);
    expect(b.state.deliveries.filter(row => row.kind === "sender_completion")).toHaveLength(1); expect(b.assemble).toHaveBeenCalledOnce(); expect(b.state.versions[0]).toEqual(frozen);
  });
  it("uses Cabrera's owner-confirmed exact mailbox in frozen native completion without post-preview insertions", async () => {
    const b = await signingFixture();
    const d = b.state.versions[0].manifest.draft;
    d.tl!.handlerName = "Giovanni Cabrera";
    const managed = d.recipients.find(recipient => recipient.role === "cc")!;
    Object.assign(managed, { id: "tl-handler-copy:cabrera", name: "Giovanni Cabrera", email: "geovanni.cabrera@drivewhip.com" });
    b.state.documents[0].draft = clone(d);
    const before = clone(d);
    await b.service.send(context, b.input);
    expect(b.state.versions[0].manifest.draft).toEqual(before);
    expect(b.state.requests[0].snapshot).toMatchObject({ tlHandlerCopiesVersion: 1, tlHandlerCopyEmail: "geovanni.cabrera@drivewhip.com" });
    await b.complete();
    const copies = b.notify.mock.calls.map(([input]) => input).filter(input => input.pdfAttachment);
    expect(copies.filter(input => input.to === "geovanni.cabrera@drivewhip.com")).toHaveLength(1);
    expect(copies.filter(input => input.to === "requester@example.test")).toHaveLength(1);
  });
  it("does not apply new handler-copy completion deduplication to historical requests missing the frozen policy", async () => {
    const b = await signingFixture("duplicate"); await b.service.send(context, b.input);
    const snapshot = b.state.requests[0].snapshot as typeof b.state.requests[0]["snapshot"] & { tlHandlerCopiesVersion?: number; tlHandlerCopyEmail?: string };
    delete snapshot.tlHandlerCopiesVersion; delete snapshot.tlHandlerCopyEmail;
    const before = clone(snapshot); await b.complete();
    const copies = b.notify.mock.calls.map(([input]) => input).filter(input => input.pdfAttachment && input.to.toLowerCase() === handlerEmail);
    expect(copies).toHaveLength(2); expect(b.state.requests[0].snapshot).toEqual(before);
  });
  it.each(["missing", "wrong-email", "wrong-role", "missing-cabrera-copy", "unknown-handler", "duplicate-managed", "stale-handler"])("%s blocks before any request/token/event/outbox/storage writes, never repairs frozen preview", async mode => {
    const b = await signingFixture(); const source = b.state.versions[0], d = source.manifest.draft;
    const managed = d.recipients.find(r => r.role === "cc")!;
    if (mode === "missing") d.recipients = d.recipients.filter(r => r !== managed);
    if (mode === "wrong-email") managed.email = "unverified@example.test";
    if (mode === "wrong-role") managed.role = "signer";
    if (mode === "missing-cabrera-copy" || mode === "stale-handler") d.tl!.handlerName = "Gioni Cabrera";
    if (mode === "unknown-handler") d.tl!.handlerName = "Unknown historical handler";
    if (mode === "duplicate-managed") d.recipients.push({ ...managed, id: "tl-handler-copy:cabrera" });
    if (mode !== "stale-handler") b.state.documents[0].draft = clone(d);
    const before = clone(b.state);
    await expect(b.service.send(context, b.input)).rejects.toMatchObject({ code: mode === "stale-handler" ? "CONFLICT" : "BAD_REQUEST" });
    expect(b.state).toEqual(before); expect(b.write).not.toHaveBeenCalled(); expect(b.put).not.toHaveBeenCalled(); expect(b.notify).not.toHaveBeenCalled(); expect(b.read).not.toHaveBeenCalled();
  });
  it("changed handler after preview is stale even while revision/current-version are maliciously unchanged", async () => {
    const b = await signingFixture(); b.state.documents[0].draft.tl!.handlerName = "Gioni Cabrera";
    await expect(b.service.send(context, b.input)).rejects.toMatchObject({ code: "CONFLICT", message: expect.stringContaining("no longer matches") }); expect(b.write).not.toHaveBeenCalled();
  });
  it("never substitutes browser identity or shared From for a missing trusted requesting account", async () => {
    const b = await signingFixture("managed", "");
    await expect(b.service.send(context, b.input)).rejects.toMatchObject({ code: "PRECONDITION_FAILED", message: expect.stringContaining("requesting account") }); expect(b.write).not.toHaveBeenCalled();
  });
  it("blocks more than 20 frozen copies before native writes without dropping manual copies", async () => {
    const b = await signingFixture(), source = b.state.versions[0];
    for (let i = 0; i < 20; i++) source.manifest.draft.recipients.push({ id: `manual${i}`, name: `Manual copy ${i}`, email: `copy${i}@example.test`, role: "cc", order: 100, authentication: "email" });
    b.state.documents[0].draft = clone(source.manifest.draft); const before = clone(b.state);
    await expect(b.service.send(context, b.input)).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("at most 20") });
    expect(b.state).toEqual(before); expect(b.write).not.toHaveBeenCalled(); expect(b.read).not.toHaveBeenCalled();
  });
  it("historical sent-version replay bypasses new handler/source checks and leaves snapshots and evidence untouched", async () => {
    const b = await signingFixture(); const sent = await b.service.send(context, b.input);
    const prior = b.state.requests[0]; delete (prior.snapshot as typeof prior.snapshot & { tlHandlerCopiesVersion?: number }).tlHandlerCopiesVersion;
    prior.snapshot.source.manifest.draft.tl!.handlerName = "Historical unsupported handler";
    prior.snapshot.source.manifest.draft.recipients = prior.snapshot.source.manifest.draft.recipients.filter(r => r.role !== "cc");
    prior.snapshot.recipients = clone(prior.snapshot.source.manifest.draft.recipients);
    b.state.documents[0].draft.tl!.handlerName = "Other unsaved handler"; b.state.documents[0].revision++;
    const before = clone(b.state); b.write.mockClear(); b.notify.mockClear(); b.read.mockClear(); vi.mocked(b.repo.ownerEmail).mockClear();
    const replay = await b.service.send(context, b.input);
    expect(replay.id).toBe(sent.id); expect(b.state).toEqual(before); expect(b.write).not.toHaveBeenCalled(); expect(b.notify).not.toHaveBeenCalled(); expect(b.read).not.toHaveBeenCalled(); expect(b.repo.ownerEmail).not.toHaveBeenCalled();
  });
});
