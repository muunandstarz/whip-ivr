import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PDFDocument, PDFName, PDFString } from "pdf-lib";
import sharp from "sharp";
import { initialTLDraft, type TLDraft } from "../shared/avowprint";
import { buildTLTitleReturnContent, isTLTitleReturnApplicable, validateTLTitleReturnLabelSelection } from "../shared/tlTitleReturnContent";
import type { AvowAssetRow, AvowDocumentRow, AvowEventRow, AvowVersionRow } from "../drizzle/avowprintSchema";
import { createAvowPrintService, encryptAvowBytes, sha256, type AvowRepository } from "./avowprintService";
import { renderTotalLossPacket } from "./tlSettlementPdf";
import { tlSettlementAssets } from "./tlSettlementAssets";
import { validateAvowSignablePdf } from "./avowprintSeal";

vi.mock("./storage", () => ({ storageGetSignedUrl: async (key: string) => `https://title-return-service.test/${key}` }));
const assetDir = process.env.TL_TEST_ASSET_DIR ?? "/home/ubuntu/webdev-static-assets/avowprint";
const names = { stationery: "letter-stationery.pdf", marylandPoa: "maryland-vr470.pdf", regularFont: "LiberationSans-Regular.ttf", boldFont: "LiberationSans-Bold.ttf" };
const temp = mkdtempSync(join(tmpdir(), "tl-title-return-service-"));
const secret = "TEST-ONLY-TITLE-RETURN-NOT-DEPLOYED-0001";
const actor = { user: { id: 7, name: "Synthetic test actor", role: "user" }, req: { headers: {} } };
const copy = <T>(value: T): T => structuredClone(value);
let seq = 0;
function text(bytes: Uint8Array) { const path = join(temp, `${++seq}.pdf`); writeFileSync(path, bytes); return execFileSync("pdftotext", ["-layout", path, "-"], { encoding: "utf8" }); }
function draft(): TLDraft { return { ...initialTLDraft("2026-12-14"), claimantName: "Taylor Example", claimantEmail: "taylor@example.invalid", street: "100 Example Street", city: "Rockville", zip: "20850", salutation: "Taylor", claimNumber: "SYNTHETIC-SERVICE-TITLE-RETURN", dateOfLoss: "2026-11-12", vehicle: "2019 Honda Civic", vin: "1HGCV1F14KA123456", adjustedValue: "10000.00", taxRate: "6", operatorName: "Jordan Sample", vehicleMake: "Honda", modelYear: "2019", titleNumber: "SYNTHETIC-TITLE", mileage: "123456", unavailable: { ccc: "Synthetic unavailable", license: "Synthetic unavailable", registration: "Synthetic unavailable", title: "Synthetic unavailable" } }; }
async function label(marker = "SERVICE LABEL FIRST", unsafe = false) {
  const doc = await PDFDocument.create();
  for (const text of [marker, `${marker} SECOND PAGE`]) doc.addPage([612, 792]).drawText(text, { x: 40, y: 700, size: 12 });
  const field = doc.getForm().createTextField("carrier-reference"); field.setText("SERVICE LABEL RETAINED INK"); field.addToPage(doc.getPage(0), { x: 40, y: 600, width: 280, height: 22 });
  if (unsafe) doc.context.register(doc.context.obj({ S: "JavaScript", JS: PDFString.of("app.alert('synthetic')") }));
  return Buffer.from(await doc.save());
}
function backend() {
  const state = { docs: [] as AvowDocumentRow[], assets: [] as AvowAssetRow[], versions: [] as AvowVersionRow[], events: [] as AvowEventRow[] };
  const objects = new Map<string, Buffer>();
  const repo: AvowRepository = {
    document: async (id, user) => copy(state.docs.find(d => d.id === id && d.ownerUserId === user.id)), documents: async () => copy(state.docs),
    assets: async id => copy(state.assets.filter(a => a.documentId === id)), versions: async id => copy(state.versions.filter(v => v.documentId === id)), events: async id => copy(state.events.filter(e => e.documentId === id)), artifact: async id => copy(state.assets.find(a => a.id === id) ?? state.versions.find(v => v.id === id)),
    insertDocument: async row => { state.docs.push(copy(row)); }, insertAssets: async rows => { state.assets.push(...copy(rows)); }, insertVersion: async row => { state.versions.push(copy(row)); }, event: async row => { state.events.push(copy(row)); },
    cas: async (id, revision, patch) => { const d = state.docs.find(d => d.id === id && d.revision === revision); if (!d) return false; Object.assign(d, copy(patch)); return true; },
    transaction: async fn => { const snapshot = copy(state); try { return await fn(repo); } catch (e) { Object.assign(state, snapshot); throw e; } },
  };
  const read = vi.fn(async (key: string) => { if (!objects.has(key)) throw new Error("Missing synthetic object"); return Buffer.from(objects.get(key)!); });
  const put = vi.fn(async (key: string, bytes: Buffer, mime: string) => { expect(mime).toBe("application/octet-stream"); objects.set(key, Buffer.from(bytes)); return { key }; });
  const render = vi.fn(renderTotalLossPacket);
  const service = createAvowPrintService({ repository: async () => repo, read, put, render, secret: () => secret, now: () => Date.UTC(2026, 11, 14, 18), id: randomUUID });
  return { service, state, objects, read, put, render };
}
async function prepared() {
  const b = backend(); let doc = await b.service.create(actor, { kind: "total_loss" });
  doc = await b.service.save(actor, { id: doc.id, revision: doc.revision, draft: { ...doc.draft, tl: draft() } });
  return { ...b, doc };
}
beforeAll(() => {
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
    const u = new URL(String(input)); if (u.origin !== "https://title-return-service.test") throw new Error("External access disabled");
    const entry = Object.entries(tlSettlementAssets).find(([, value]) => u.pathname.slice(1) === value.key);
    if (!entry) throw new Error("Unexpected native approved asset");
    return new Response(readFileSync(join(assetDir, names[entry[0] as keyof typeof names])));
  }));
});
afterAll(() => { vi.unstubAllGlobals(); rmSync(temp, { recursive: true, force: true }); });

describe("shared TL title-return applicability and content", () => {
  it("requires exactly enabled variant 1 and returns null for every other option", () => {
    for (const variant of ["1", "2", "3", "4"] as const) for (const flag of [true, false, undefined]) {
      const d = { variant, titleReturnInstructions: flag }; const applicable = variant === "1" && flag === true;
      expect(isTLTitleReturnApplicable(d)).toBe(applicable);
      expect(buildTLTitleReturnContent(d, true) !== null).toBe(applicable);
      expect(validateTLTitleReturnLabelSelection(d, 0)).toEqual([]);
      expect(validateTLTitleReturnLabelSelection(d, 1).length === 0).toBe(applicable);
    }
    expect(validateTLTitleReturnLabelSelection(draft(), 2)).toHaveLength(1);
    expect(buildTLTitleReturnContent(draft(), false)?.labelStatus).toContain("not included");
    expect(buildTLTitleReturnContent(draft(), true)?.labelStatus).toBe("A return shipping label is included at the end of this packet.");
  });
});

describe("native title-return service generation", () => {
  it("freezes the actual explicitly selected label, all pages last, and exact raw encrypted original provenance", async () => {
    const b = await prepared(), bytes = await label(), original = Buffer.from(bytes);
    const uploaded = await b.service.upload(actor, { id: b.doc.id, revision: b.doc.revision, slot: "document", files: [{ filename: "native-label.pdf", bytes }] });
    expect(uploaded.draft.attachments.document).toEqual([uploaded.assets[0].id]);
    const asset = copy(b.state.assets[0]); expect(asset.mimeType).toBe("application/pdf"); expect(asset.pages).toBe(2); expect(asset.sha256).toBe(sha256(original));
    expect(b.objects.get(asset.storageKey)).not.toEqual(original);
    const frozen = await b.service.generate(actor, { id: uploaded.id, revision: uploaded.revision });
    const preview = await b.service.artifact(actor, { id: frozen.currentVersion!.id });
    await expect(validateAvowSignablePdf(preview.bytes)).resolves.toEqual({ pages: 10 });
    expect(frozen.currentVersion!.pages).toBe(10); expect(frozen.currentVersion!.sha256).toBe(sha256(preview.bytes));
    const rendered = text(preview.bytes).split("\f").filter(p => p.trim());
    expect(rendered[7]).toContain("TITLE RETURN INSTRUCTIONS"); expect(rendered[7]).toContain("A return shipping label is included at the end of this packet.");
    expect(rendered[8]).toContain("SERVICE LABEL FIRST"); expect(rendered[8]).toContain("SERVICE LABEL RETAINED INK"); expect(rendered[9]).toContain("SERVICE LABEL FIRST SECOND PAGE");
    expect((await PDFDocument.load(preview.bytes)).catalog.has(PDFName.of("AcroForm"))).toBe(false);
    expect(b.state.versions[0].manifest.draft).toEqual(uploaded.draft);
    expect(b.state.versions[0].manifest.attachments).toEqual([{ id: asset.id, slot: "document", sha256: asset.sha256, filename: asset.filename, mimeType: asset.mimeType, pages: asset.pages }]);
    expect(b.state.assets[0]).toEqual(asset); expect(bytes).toEqual(original);
    expect((await b.service.artifact(actor, { id: asset.id })).bytes).toEqual(original);
    expect(b.render.mock.calls[0][1].document?.[0].bytes).toEqual(original);
    expect(b.state.events.some(e => ["sent", "signed", "completed"].includes(e.type))).toBe(false);
  });
  it("does not assert inclusion for an unselected retained label and preserves both earlier versions and originals", async () => {
    const b = await prepared(); const first = await b.service.upload(actor, { id: b.doc.id, revision: b.doc.revision, slot: "document", files: [{ filename: "one.pdf", bytes: await label() }] });
    const frozen = await b.service.generate(actor, { id: first.id, revision: first.revision }); const old = copy(b.state.versions[0]); const oldBytes = (await b.service.artifact(actor, { id: old.id })).bytes;
    const cleared = copy(frozen.draft); cleared.attachments.document = [];
    const saved = await b.service.save(actor, { id: frozen.id, revision: frozen.revision, draft: cleared });
    const next = await b.service.generate(actor, { id: saved.id, revision: saved.revision }); const preview = await b.service.artifact(actor, { id: next.currentVersion!.id });
    expect(next.currentVersion!.pages).toBe(8); expect(text(preview.bytes)).toContain("A return shipping label is not included"); expect(text(preview.bytes)).not.toContain("SERVICE LABEL FIRST");
    expect(b.state.versions[1].manifest.attachments).toEqual([]); expect(b.state.versions[0]).toEqual(old); expect(b.state.assets).toHaveLength(1);
    expect((await b.service.artifact(actor, { id: old.id })).bytes).toEqual(oldBytes);
  });
  it("replaces the explicit label selection, not retained originals or prior frozen manifests", async () => {
    const b = await prepared(); const one = await b.service.upload(actor, { id: b.doc.id, revision: b.doc.revision, slot: "document", files: [{ filename: "one.pdf", bytes: await label("LABEL ONE") }] });
    const frozen = await b.service.generate(actor, { id: one.id, revision: one.revision }); const old = copy(b.state.versions[0]);
    const two = await b.service.upload(actor, { id: frozen.id, revision: frozen.revision, slot: "document", files: [{ filename: "two.pdf", bytes: await label("LABEL TWO") }] });
    const next = await b.service.generate(actor, { id: two.id, revision: two.revision }); const preview = text((await b.service.artifact(actor, { id: next.currentVersion!.id })).bytes);
    expect(preview).toContain("LABEL TWO"); expect(preview).not.toContain("LABEL ONE"); expect(b.state.assets).toHaveLength(2); expect(b.state.versions[0]).toEqual(old);
    expect(b.state.versions[1].manifest.attachments[0].id).toBe(two.draft.attachments.document[0]);
  });
  it.each(["2", "3", "4", "disabled", "absent"] as const)("rejects selected labels for %s at save/upload/generate without reading or replacing frozen history", async option => {
    const b = await prepared(); const uploaded = await b.service.upload(actor, { id: b.doc.id, revision: b.doc.revision, slot: "document", files: [{ filename: "label.pdf", bytes: await label() }] });
    const frozen = await b.service.generate(actor, { id: uploaded.id, revision: uploaded.revision }); const before = copy(b.state), changed = copy(frozen.draft);
    if (option === "disabled") changed.tl!.titleReturnInstructions = false; else if (option === "absent") delete changed.tl!.titleReturnInstructions; else changed.tl!.variant = option;
    b.read.mockClear(); b.put.mockClear(); b.render.mockClear();
    await expect(b.service.save(actor, { id: frozen.id, revision: frozen.revision, draft: changed })).rejects.toThrow(/enabled title-return/);
    expect(b.state).toEqual(before);
    b.state.docs[0].draft = changed;
    await expect(b.service.upload(actor, { id: frozen.id, revision: frozen.revision, slot: "document", files: [{ filename: "new.pdf", bytes: await label() }] })).rejects.toThrow(/enabled title-return/);
    await expect(b.service.generate(actor, { id: frozen.id, revision: frozen.revision })).rejects.toThrow(/enabled title-return/);
    expect(b.read).not.toHaveBeenCalled(); expect(b.put).not.toHaveBeenCalled(); expect(b.render).not.toHaveBeenCalled(); expect(b.state.versions).toEqual(before.versions); expect(b.state.docs[0].currentVersionId).toBe(before.docs[0].currentVersionId);
  });
  it("rejects multiple files and append-to-existing label before storage", async () => {
    const b = await prepared(), bytes = await label(); b.put.mockClear();
    await expect(b.service.upload(actor, { id: b.doc.id, revision: b.doc.revision, slot: "document", files: [{ filename: "one", bytes }, { filename: "two", bytes }] })).rejects.toThrow(/exactly one/);
    expect(b.put).not.toHaveBeenCalled();
    const one = await b.service.upload(actor, { id: b.doc.id, revision: b.doc.revision, slot: "document", files: [{ filename: "one", bytes }] }); b.put.mockClear();
    await expect(b.service.upload(actor, { id: one.id, revision: one.revision, slot: "document", append: true, files: [{ filename: "two", bytes }] })).rejects.toThrow(/exactly one/);
    expect(b.put).not.toHaveBeenCalled();
  });
  it("rejects wrong-document/wrong-slot/missing selected IDs and metadata image labels before private reads", async () => {
    const b = await prepared(); const one = await b.service.upload(actor, { id: b.doc.id, revision: b.doc.revision, slot: "document", files: [{ filename: "label.pdf", bytes: await label() }] });
    const base = copy(b.state.assets[0]);
    for (const mutation of [{ documentId: randomUUID() }, { slot: "title" }, { mimeType: "image/png" }, { pages: 0 }, { size: 50 * 1024 * 1024 + 1 }]) {
      b.state.assets[0] = { ...base, ...mutation } as AvowAssetRow; b.read.mockClear(); b.render.mockClear();
      await expect(b.service.generate(actor, { id: one.id, revision: one.revision })).rejects.toThrow(); expect(b.read).not.toHaveBeenCalled(); expect(b.render).not.toHaveBeenCalled();
    }
    b.state.assets[0] = base; const missing = copy(one.draft); missing.attachments.document = [randomUUID()];
    await expect(b.service.save(actor, { id: one.id, revision: one.revision, draft: missing })).rejects.toThrow(/belong to this document/);
  });
  it("rejects actual retained image bytes falsely declared as PDF and mismatched admitted page counts", async () => {
    const b = await prepared(); const one = await b.service.upload(actor, { id: b.doc.id, revision: b.doc.revision, slot: "document", files: [{ filename: "label.pdf", bytes: await label() }] });
    const asset = b.state.assets[0], image = await sharp({ create: { width: 20, height: 10, channels: 3, background: "white" } }).png().toBuffer();
    const original = b.objects.get(asset.storageKey)!; const originalAsset = copy(asset);
    asset.size = image.length; asset.sha256 = sha256(image); b.objects.set(asset.storageKey, encryptAvowBytes(image, asset.id, secret)); b.render.mockClear();
    await expect(b.service.generate(actor, { id: one.id, revision: one.revision })).rejects.toThrow(/must be PDF files/); expect(b.render).not.toHaveBeenCalled();
    Object.assign(asset, originalAsset, { pages: 1 }); b.objects.set(asset.storageKey, original);
    await expect(b.service.generate(actor, { id: one.id, revision: one.revision })).rejects.toThrow(/does not match its retained admission metadata/); expect(b.render).not.toHaveBeenCalled(); expect(b.state.versions).toEqual([]);
  });
  it("rejects image, corrupt, empty, oversized and 251-page label uploads before storage", async () => {
    const b = await prepared(), large = await PDFDocument.create(); for (let i = 0; i < 251; i++) large.addPage();
    const files = [Buffer.alloc(0), Buffer.from("%PDF-corrupt"), Buffer.alloc(50 * 1024 * 1024 + 1), Buffer.from(await large.save()), await sharp({ create: { width: 20, height: 10, channels: 3, background: "white" } }).png().toBuffer()]; b.put.mockClear();
    for (const bytes of files) await expect(b.service.upload(actor, { id: b.doc.id, revision: b.doc.revision, slot: "document", files: [{ filename: "label.pdf", bytes }] })).rejects.toThrow();
    expect(b.put).not.toHaveBeenCalled(); expect(b.state.assets).toEqual([]);
  });
  it("fails unsafe actual label normalization without replacing the current frozen version or retained originals", async () => {
    const b = await prepared(); const frozen = await b.service.generate(actor, { id: b.doc.id, revision: b.doc.revision }); const version = copy(b.state.versions[0]);
    const bytes = await label("UNSAFE SERVICE LABEL", true), id = randomUUID(), storageKey = `avowprint-private/${id}.avowenc`;
    const asset: AvowAssetRow = { id, documentId: frozen.id, slot: "document", filename: "unsafe-label.pdf", mimeType: "application/pdf", size: bytes.length, pages: 2, sha256: sha256(bytes), storageKey, createdByUserId: 7, createdAt: Date.UTC(2026, 11, 14) };
    b.state.assets.push(asset); b.objects.set(storageKey, encryptAvowBytes(bytes, id, secret)); b.state.docs[0].draft.attachments.document = [id];
    const before = copy(b.state); b.put.mockClear();
    await expect(b.service.generate(actor, { id: frozen.id, revision: frozen.revision })).rejects.toThrow(/unsafe-label\.pdf.*Unsupported/);
    expect(b.put).not.toHaveBeenCalled(); expect(b.state).toEqual(before); expect(b.state.versions[0]).toEqual(version);
    expect((await b.service.artifact(actor, { id })).bytes).toEqual(bytes);
  });
});
