import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { addSuggestedTLOwnerFields, emptyAttachments, initialTLDraft, syncTLOwnerRecipients, validateSigningFields, validateTLRequiredSigning, workspaceDraftSchema, type AvowDraft, type AvowField } from "../shared/avowprint";
import { syncTLHandlerCopyRecipients } from "../shared/tlHandlerCopies";
import { getAvowSignatureSizeIssue } from "../shared/avowprintFieldSize";
import type { AvowDocumentRow, AvowEventRow, AvowVersionRow } from "../drizzle/avowprintSchema";
import { createAvowPrintService, encryptAvowBytes, hasValidTLFieldCheckpoint, sha256, type AvowRepository } from "./avowprintService";
import { createAvowPrintSigningService, type AvowSigningRepository } from "./avowprintSigningService";

type Suggestion = Omit<AvowField, "id" | "recipientId">;
const suggestions: Suggestion[] = [1, 2, 3].flatMap(page => (page < 3 ? ["signature", "date", "name"] as const : ["signature", "date"] as const).map((type, i) => ({ type, page, x: 10 + i * 20, y: 55, width: 18, height: 3, required: true, label: `Document ${page} — owner ${type}` })));
function workspace(): AvowDraft {
  return { tl: { ...initialTLDraft("2026-12-08"), claimantName: "Taylor Example", claimantEmail: "taylor@example.test", state: "MD" }, recipients: [], fields: [], routing: "sequential", attachments: emptyAttachments() };
}
const full = () => addSuggestedTLOwnerFields(workspace(), suggestions);

describe("required Total Loss owner field checkpoint", () => {
  it("accepts all eight required solo-owner lines without changing the draft", () => {
    const d = full(), before = JSON.stringify(d);
    expect(d.fields).toHaveLength(8);
    expect(validateTLRequiredSigning(d, suggestions, 7)).toEqual([]);
    expect(JSON.stringify(d)).toBe(before);
  });
  it.each(suggestions.map(s => [s.page, s.type] as const))("blocks omitted page %s %s even with another signature present", (page, type) => {
    const d = full(); d.fields = d.fields.filter(f => !(f.page === page && f.type === type));
    expect(validateTLRequiredSigning(d, suggestions, 7).join(" ")).toContain(type === "name" ? "printed name" : type);
  });
  it.each(["optional", "other-recipient", "wrong-geometry", "wrong-page", "cc", "ambiguous-owner"])("blocks %s owner-field bypass", mode => {
    const d = full(), f = d.fields[0];
    if (mode === "optional") f.required = false;
    if (mode === "other-recipient") f.recipientId = "other";
    if (mode === "wrong-geometry") f.x += 1;
    if (mode === "wrong-page") f.page = 6;
    if (mode === "cc") d.recipients[0].role = "cc";
    if (mode === "ambiguous-owner") d.recipients.push({ ...d.recipients[0], id: "duplicate" });
    expect(validateTLRequiredSigning(d, suggestions, 7).length).toBeGreaterThan(0);
  });
  it("requires a fresh manifest when required owner suggestions are absent", () => {
    expect(validateTLRequiredSigning(full(), [], 7).join(" ")).toContain("Generate a fresh Total Loss packet");
  });
  it("allows manually placed required signature and date on an uploaded POA, never another page", () => {
    const d = full(); d.tl!.poaMode = "uploaded";
    d.fields.filter(f => f.page === 3).forEach(f => { f.x += 10; });
    const partial = suggestions.filter(s => s.page !== 3);
    expect(validateTLRequiredSigning(d, partial, 7)).toEqual([]);
    d.fields.find(f => f.page === 3 && f.type === "date")!.page = 4;
    expect(validateTLRequiredSigning(d, partial, 7).join(" ")).toContain("approved state form");
  });
  it("accepts the established solo-recipient email fallback in legacy drafts without rewriting them", () => {
    const d = full(); d.tl!.claimantEmail = ""; const before = JSON.stringify(d);
    expect(validateTLRequiredSigning(d, suggestions, 7)).toEqual([]);
    expect(workspaceDraftSchema.parse(d)).toEqual(d);
    expect(JSON.stringify(d)).toBe(before);
  });
  it("does not impose Total Loss lines on standalone signing", () => {
    const d = full(); d.tl = null; d.fields = [];
    expect(validateTLRequiredSigning(d, [], 1)).toEqual([]);
  });
});

/** Manual editor sizes on genuine Letter-page execution areas. No Apply helper. */
function manualPacket(joint = false, representative = false) {
  const tl = { ...initialTLDraft("2026-12-08"), titleReturnInstructions: false, handlerName: "Monique Scott", claimantName: "Taylor Example", claimantEmail: "taylor@example.test", street: "100 Example Street", city: "Rockville", zip: "20850", salutation: "Taylor", claimNumber: "SYNTHETIC-MANUAL-TL", dateOfLoss: "2026-11-12", vehicle: "2019 Honda Civic", vin: "1HGCV1F14KA123456", adjustedValue: "10000.00", taxRate: "6", operatorName: "Jordan Sample", unavailable: { ccc: "Synthetic unavailable", license: "Synthetic unavailable", registration: "Synthetic unavailable", title: "Synthetic unavailable" }, hasCoOwner: joint, ...(joint ? { coOwnerName: "Casey Example", coOwnerEmail: "casey@example.test", coOwnerStreet: "200 Example Road", coOwnerCity: "Rockville", coOwnerState: "MD", coOwnerZip: "20850" } : {}), ...(representative ? { poaRepresentativeEmail: "representative@example.test" } : {}) };
  const areas: Suggestion[] = [];
  for (const page of [1, 2, 3]) for (const coOwner of joint ? [false, true] : [false]) for (const type of page < 3 ? ["signature", "date", "name"] as const : ["signature", "date"] as const) {
    areas.push({ type, page, x: type === "date" ? 65 : 10, y: (coOwner ? 45 : 20) + (type === "name" ? 7 : 0), width: type === "date" ? 18 : 25, height: (page === 3 ? 15.84 : 19) / 792 * 100, required: true, label: `Document ${page} — ${coOwner ? "co-owner" : "owner"} ${type}` });
  }
  if (representative) for (const [index, type] of Array.from((["signature", "date", "text"] as const).entries())) areas.push({ type, page: 3, x: 10, y: 70 + index * 6, width: 25, height: 15.84 / 792 * 100, required: true, label: `Maryland POA — Representative ${type}` });
  const draft = syncTLHandlerCopyRecipients(syncTLOwnerRecipients({ tl, recipients: [], fields: [], routing: "sequential", attachments: emptyAttachments() }));
  draft.fields = areas.map((area, index) => {
    const signature = area.type === "signature", height = signature ? 24 / 792 * 100 : area.height - 0.2;
    return { ...area, id: `field-manual-${index}`, label: `${area.type[0].toUpperCase() + area.type.slice(1)} field`, recipientId: /representative/i.test(area.label) ? "poa-representative" : /co-owner/i.test(area.label) ? "co-owner" : "claimant", x: area.x + 0.5, y: signature ? area.y + area.height - height : area.y + 0.2, width: signature ? 120 / 612 * 100 : area.width - 1, height };
  });
  draft.fields.push({ id: "custom-field", label: "Retained custom initials", recipientId: "claimant", type: "initials", page: 3, x: 10, y: 90, width: 8, height: 3, required: false });
  return { draft, areas };
}

describe("manual TL physical execution areas", () => {
  it.each([[false, false], [true, false], [false, true], [true, true]])("accepts manual generic fields including default 120 x 24 point signatures joint=%s representative=%s without mutation", (joint, representative) => {
    const { draft, areas } = manualPacket(joint, representative), before = JSON.stringify(draft);
    expect(workspaceDraftSchema.safeParse(draft).success).toBe(true);
    expect(validateSigningFields(draft.recipients, draft.fields, 3)).toEqual([]);
    expect(validateTLRequiredSigning(draft, areas, 3)).toEqual([]);
    draft.fields.filter(field => field.type === "signature").forEach(field => expect(getAvowSignatureSizeIssue(field, { width: 612, height: 792 })).toBeNull());
    expect(JSON.stringify(draft)).toBe(before);
  });
  it.each(["top", "center", "baseline"])("accepts unchanged palette signatures at the genuine native %s anchor, including 15.84-point POA lines", anchor => {
    const { draft, areas } = manualPacket(true, true);
    draft.fields.filter(field => field.type === "signature").forEach(field => {
      const index = draft.fields.indexOf(field), area = areas[index];
      const extraHeight = field.height - area.height;
      field.y = area.y - (anchor === "top" ? 0 : anchor === "center" ? extraHeight / 2 : extraHeight);
    });
    expect(validateTLRequiredSigning(draft, areas, 3)).toEqual([]);
  });
  it.each(["claimant", "co-owner", "poa-representative"])("requires every %s manual execution area, not a signature elsewhere", recipientId => {
    const { draft, areas } = manualPacket(true, true);
    for (const field of draft.fields.filter(field => field.required && field.recipientId === recipientId)) {
      const missing = { ...draft, fields: draft.fields.filter(candidate => candidate.id !== field.id) };
      expect(validateTLRequiredSigning(missing, areas, 3).length).toBeGreaterThan(0);
    }
  });
  it.each(["optional", "wrong-owner", "wrong-page", "outside-right", "outside-left", "below-line", "above-line", "giant-overlap", "nonfinite", "copy-only", "invalid-email", "duplicate-id", "outside-pdf", "off-page"])("rejects manual %s instead of turning coverage into arbitrary overlap", mode => {
    const { draft, areas } = manualPacket(true, true), field = draft.fields[0], area = areas[0];
    if (mode === "optional") field.required = false;
    if (mode === "wrong-owner") field.recipientId = "co-owner";
    if (mode === "wrong-page") field.page = 2;
    if (mode === "outside-right") field.x = area.x + area.width - field.width + 0.1;
    if (mode === "outside-left") field.x = area.x - 0.1;
    if (mode === "below-line") field.y = area.y + area.height;
    if (mode === "above-line") field.y = area.y - field.height;
    if (mode === "giant-overlap") { field.y = area.y - 2; field.height = area.height * 3; }
    if (mode === "nonfinite") field.x = NaN;
    if (mode === "copy-only") draft.recipients[0].role = "cc";
    if (mode === "invalid-email") draft.recipients[0].email = "unfinished@";
    if (mode === "duplicate-id") draft.fields[1].id = field.id;
    if (mode === "outside-pdf") field.page = 4;
    if (mode === "off-page") field.x = 99;
    const errors = [...validateSigningFields(draft.recipients, draft.fields, 3), ...validateTLRequiredSigning(draft, areas, 3)];
    expect(errors.length > 0 || !workspaceDraftSchema.safeParse(draft).success).toBe(true);
  });
  it("keeps the compact physical minimum separate from area coverage", () => {
    const { draft, areas } = manualPacket();
    const field = draft.fields[0]; field.y = areas[0].y; field.width = 59 / 612 * 100; field.height = 11 / 792 * 100;
    expect(validateTLRequiredSigning(draft, areas, 3)).toEqual([]);
    expect(getAvowSignatureSizeIssue(field, { width: 612, height: 792 })).toContain("at least 60 by 12");
  });
});

const actor = { user: { id: 7, name: "Synthetic Owner", role: "user" }, req: { headers: {} } };
const secret = "manual-field-tests-only-not-a-live-key";
const now = Date.UTC(2026, 11, 8);
async function nativeManualPacket(joint = false, representative = false) {
  const packet = manualPacket(joint, representative);
  let doc: AvowDocumentRow = { id: randomUUID(), avowId: "AVOW-SYNTHETIC-MANUAL", ownerUserId: 7, kind: "total_loss", title: "Manual fields packet", claimNumber: "SYNTHETIC-MANUAL-TL", revision: 1, draft: structuredClone(packet.draft), currentVersionId: null, createdAt: now, updatedAt: now };
  const versions: AvowVersionRow[] = [], events: AvowEventRow[] = [], objects = new Map<string, Buffer>();
  let failCAS = false;
  const repo: AvowRepository = {
    document: async id => id === doc.id ? structuredClone(doc) : undefined,
    documents: async () => [structuredClone(doc)], assets: async () => [], versions: async () => structuredClone(versions), events: async () => structuredClone(events), artifact: async id => structuredClone(versions.find(version => version.id === id)),
    insertDocument: async row => { doc = structuredClone(row); }, insertAssets: async () => { throw new Error("Unexpected source write"); },
    insertVersion: vi.fn(async row => { versions.push(structuredClone(row)); }), event: vi.fn(async row => { events.push(structuredClone(row)); }),
    cas: vi.fn(async (id, revision, patch) => { if (failCAS || id !== doc.id || revision !== doc.revision) return false; Object.assign(doc, structuredClone(patch)); return true; }),
    transaction: async fn => { const before = structuredClone({ doc, versions, events }); try { return await fn(repo); } catch (error) { doc = before.doc; versions.splice(0, versions.length, ...before.versions); events.splice(0, events.length, ...before.events); throw error; } },
  };
  const pdf = await PDFDocument.create(); for (const page of [1, 2, 3]) pdf.addPage([612, 792]);
  const bytes = Buffer.from(await pdf.save());
  const render = vi.fn(async () => ({ bytes, pages: 3, suggestedFields: structuredClone(packet.areas) }));
  const put = vi.fn(async (key: string, value: Buffer) => { objects.set(key, Buffer.from(value)); return { key }; });
  const read = vi.fn(async (key: string) => { const value = objects.get(key); if (!value) throw new Error("Unexpected artifact read"); return Buffer.from(value); });
  const service = createAvowPrintService({ repository: async () => repo, render, put, read, secret: () => secret, now: () => now, id: randomUUID });
  return { ...packet, service, repo, render, put, read, versions, events, state: () => structuredClone(doc), failCAS: () => { failCAS = true; }, replaceDraft: (draft: AvowDraft) => { doc.draft = structuredClone(draft); } };
}

describe("native manual TL finalization", () => {
  it.each([[false, false], [true, false], [false, true], [true, true]])("freezes manually placed fields and retained extras joint=%s representative=%s only under server finalization", async (joint, representative) => {
    const fixture = await nativeManualPacket(joint, representative), before = fixture.state();
    const working = await fixture.service.generate(actor, { id: before.id, revision: before.revision });
    expect(working.currentVersion!.tlFieldCheckpoint).toBeUndefined();
    expect(working.draft).toEqual(before.draft);
    const final = await fixture.service.generate(actor, { id: before.id, revision: working.revision, finalizeFields: true });
    const version = final.currentVersion!, row = fixture.versions[1];
    expect(final.draft).toEqual(before.draft); expect(row.manifest.draft.fields).toEqual(before.draft.fields);
    expect(version.tlFieldCheckpoint).toEqual({ version: 1, versionId: version.id, sha256: version.sha256, sourceRevision: working.revision, confirmedByUserId: 7, confirmedAt: now });
    expect(hasValidTLFieldCheckpoint(row)).toBe(true);
    expect(row.inputSha256).toBe(sha256(JSON.stringify(row.manifest)));
    expect(fixture.versions[0].manifest.tlFieldCheckpoint).toBeUndefined();
    expect((await fixture.service.get(actor, { id: final.id })).currentVersion!.tlFieldCheckpoint).toEqual(version.tlFieldCheckpoint);
  });
  it.each(["missing-owner", "missing-co-owner", "missing-representative", "wrong-geometry", "invalid-recipient", "fresh-render-area"])("rejects manual %s before native version/storage/CAS/event writes", async mode => {
    const fixture = await nativeManualPacket(true, true), draft = structuredClone(fixture.draft);
    if (mode.startsWith("missing-")) { const id = mode === "missing-owner" ? "claimant" : mode === "missing-co-owner" ? "co-owner" : "poa-representative"; const index = draft.fields.findIndex(field => field.recipientId === id && field.type === "signature"); draft.fields.splice(index, 1); }
    if (mode === "wrong-geometry") draft.fields[0].y += 10;
    if (mode === "invalid-recipient") draft.recipients[0].email = "unfinished@";
    fixture.replaceDraft(draft);
    if (mode === "fresh-render-area") fixture.areas[0].x += 4;
    const before = fixture.state();
    await expect(fixture.service.generate(actor, { id: before.id, revision: before.revision, finalizeFields: true })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(fixture.render).toHaveBeenCalledOnce(); expect(fixture.put).not.toHaveBeenCalled(); expect(fixture.repo.insertVersion).not.toHaveBeenCalled(); expect(fixture.repo.cas).not.toHaveBeenCalled(); expect(fixture.repo.event).not.toHaveBeenCalled(); expect(fixture.state()).toEqual(before);
  });
  it("retains stale revision and failed-CAS fences for a valid manual finalization", async () => {
    const fixture = await nativeManualPacket(), before = fixture.state();
    await expect(fixture.service.generate(actor, { id: before.id, revision: before.revision + 1, finalizeFields: true })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(fixture.render).not.toHaveBeenCalled(); expect(fixture.put).not.toHaveBeenCalled();
    fixture.failCAS();
    await expect(fixture.service.generate(actor, { id: before.id, revision: before.revision, finalizeFields: true })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(fixture.versions).toHaveLength(0); expect(fixture.events).toHaveLength(0); expect(fixture.state()).toEqual(before);
  });
  it.each(["accepted-manual", "absent-checkpoint", "wrong-checkpoint-hash", "missing-co-owner", "missing-representative", "wrong-position"])("revalidates manual %s through the real native request gate, stopping before all dispatch/storage writes", async mode => {
    const fixture = await nativeManualPacket(true, true), initial = fixture.state();
    await fixture.service.generate(actor, { id: initial.id, revision: initial.revision, finalizeFields: true });
    const source = structuredClone(fixture.versions[0]), doc = fixture.state();
    if (mode === "absent-checkpoint") delete source.manifest.tlFieldCheckpoint;
    if (mode === "wrong-checkpoint-hash") source.manifest.tlFieldCheckpoint!.sha256 = "0".repeat(64);
    if (mode === "missing-co-owner" || mode === "missing-representative") { const recipientId = mode === "missing-co-owner" ? "co-owner" : "poa-representative"; source.manifest.draft.fields = source.manifest.draft.fields.filter(field => !(field.recipientId === recipientId && field.type === "signature")); }
    if (mode === "wrong-position") source.manifest.draft.fields[0].y += 10;
    doc.draft = structuredClone(source.manifest.draft);
    const keyId = randomUUID(), material = Buffer.from(JSON.stringify({ p12: Buffer.from("synthetic-p12").toString("base64"), passphrase: "test-only" }));
    const key = { id: keyId, encrypted: encryptAvowBytes(material, keyId, secret).toString("base64"), materialSha256: sha256(material), materialSize: material.length, certificatePem: "SYNTHETIC CERTIFICATE", fingerprint: "a".repeat(64), trust: "self-issued" as const, createdAt: now, expiresAt: now + 86400000, createdByUserId: 7 };
    // First account read establishes readiness. The second is immediately after
    // mandatory field+checkpoint validation: a deliberate pre-dispatch barrier.
    const barrier = new Error("Synthetic pre-dispatch barrier: manual coverage and native checkpoint passed");
    const ownerEmail = vi.fn().mockResolvedValueOnce("owner@example.test").mockRejectedValue(barrier);
    const write = vi.fn(async () => { throw new Error("Unexpected native write"); });
    const repo: AvowSigningRepository = { transaction: async fn => fn(repo), document: async () => structuredClone(doc), version: async () => structuredClone(source), ownerEmail, key: async () => key, forVersion: async () => undefined, request: async () => undefined, requests: async () => [], token: async () => undefined, recipients: async () => [], submissions: async () => [], events: async () => [], deliveries: async () => [], insertRequest: write, insertRecipient: write, insertSubmission: write, insertEvent: write, insertKey: write, insertDelivery: write, patchRequest: write, patchRecipient: write, patchDelivery: write };
    const notify = vi.fn(), read = vi.fn(), put = vi.fn();
    const native = createAvowPrintSigningService({ repository: async () => repo, secret: () => secret, now: () => now, origin: () => "https://synthetic.test", notificationReadiness: async () => ({ ready: true, email: "sender@example.test" }), notify, read, put });
    const operation = native.send(actor, { id: doc.id, revision: doc.revision, versionId: source.id, sha256: source.sha256 });
    if (mode === "accepted-manual") { await expect(operation).rejects.toBe(barrier); expect(ownerEmail).toHaveBeenCalledTimes(2); }
    else { await expect(operation).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining(mode.includes("checkpoint") ? "Complete Step 2 Place fields" : "needs a required") }); expect(ownerEmail).toHaveBeenCalledOnce(); }
    expect(write).not.toHaveBeenCalled(); expect(notify).not.toHaveBeenCalled(); expect(read).not.toHaveBeenCalled(); expect(put).not.toHaveBeenCalled();
  });
});
