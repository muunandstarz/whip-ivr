import { beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { createAvowCccReader, avowCccInput } from "./avowprintCcc";
import { createAvowPrintService, type AvowContext, type AvowRepository } from "./avowprintService";
import type { AvowDocumentRow, AvowAssetRow } from "../drizzle/avowprintSchema";
import { avowprintRouter } from "./routers/avowprint";

beforeAll(() => { process.env.DATABASE_URL = ""; });
const context = (id = 1): AvowContext => ({ user: { id, role: "user", name: "Synthetic User" }, req: { headers: {} } });
const TEXT = `CCC ONE Market Valuation\nOwner SAMPLE, TAYLOR\n10 Example Street\nExample City VA 00000\nClaim Reference SYNTHETIC-123\nReport Reference TEST-456\nLoss Vehicle 2020 Example Model\nLoss Incident Date 11/01/2026\nVIN 1HGCM82633A004352\nBase Vehicle Value $10,000.00\nPrior Damage - $500.00\nAdjusted Vehicle Value $9,500.00\nVehicular Tax (6%) + $570.00\nTitle & Registration Fees + $50.00\nSALVAGE / TMU - $1,000.00\nTotal $9,120.00`;
async function pdf() {
  const doc = await PDFDocument.create(); const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  TEXT.split("\n").forEach((line, index) => page.drawText(line, { x: 30, y: 760 - index * 20, font, size: 10 }));
  return Buffer.from(await doc.save());
}
async function setup(kind: "total_loss" | "standalone" = "total_loss", slot: "ccc" | "license" | "document" = "ccc") {
  const docs: AvowDocumentRow[] = []; const assets: AvowAssetRow[] = []; const objects = new Map<string, Buffer>();
  const repo: AvowRepository = {
    document: vi.fn(async (id, actor) => docs.find(doc => doc.id === id && (doc.ownerUserId === actor.id || actor.role === "admin"))),
    documents: vi.fn(async () => docs), assets: vi.fn(async id => assets.filter(asset => asset.documentId === id)),
    versions: vi.fn(async () => []), events: vi.fn(async () => []), artifact: vi.fn(async id => assets.find(asset => asset.id === id)),
    insertDocument: vi.fn(async row => { docs.push(row); }), insertAssets: vi.fn(async rows => { assets.push(...rows); }),
    insertVersion: vi.fn(async () => {}), event: vi.fn(async () => {}),
    cas: vi.fn(async (id, revision, patch) => { const doc = docs.find(doc => doc.id === id && doc.revision === revision); if (!doc) return false; Object.assign(doc, patch); return true; }),
    transaction: vi.fn(async fn => fn(repo)),
  };
  const repository = vi.fn(async () => repo);
  const put = vi.fn(async (key: string, bytes: Buffer) => { objects.set(key, bytes); return { key }; });
  const read = vi.fn(async (key: string) => objects.get(key)!);
  const service = createAvowPrintService({ repository, put, read, secret: () => "SYNTHETIC-NOT-DEPLOYED-KEY-12345" });
  const doc = await service.create(context(), { kind });
  const uploaded = await service.upload(context(), { id: doc.id, revision: doc.revision, slot, files: [{ filename: "synthetic.pdf", bytes: await pdf() }] });
  const extract = vi.fn(async (_bytes: Buffer) => TEXT);
  const reader = createAvowCccReader(service, extract);
  const input = { id: doc.id, assetId: uploaded.assets[0].id };
  put.mockClear(); read.mockClear(); repository.mockClear(); repo.cas = vi.fn(repo.cas); vi.mocked(repo.cas).mockClear(); vi.mocked(repo.insertVersion).mockClear();
  return { reader, input, service, docs, assets, repo, repository, put, read, extract };
}
describe("private retained CCC evidence reader", () => {
  it("parses only the selected private source without saves, versions, public uploads or storage leaks", async () => {
    const b = await setup(); const before = JSON.stringify(b.docs);
    const result = await b.reader(context(), b.input);
    expect(result).toMatchObject({ claimantName: "TAYLOR SAMPLE", adjustedVehicleValue: "9500.00", priorDamage: "500.00", taxRateLabel: "(6%)", titleRegFees: "50.00", salvageDeducted: "1000.00", cccTotal: "9120.00" });
    expect(b.read).toHaveBeenCalledOnce(); expect(b.extract).toHaveBeenCalledOnce(); expect(Buffer.isBuffer(b.extract.mock.calls[0][0])).toBe(true);
    expect(JSON.stringify(b.docs)).toBe(before); expect(b.repo.cas).not.toHaveBeenCalled(); expect(b.repo.insertVersion).not.toHaveBeenCalled(); expect(b.put).not.toHaveBeenCalled();
    for (const secret of ["storageKey", "avowprint-private", "bytes", "base64", "https://", "SYNTHETIC-NOT-DEPLOYED", "url", "sha256"]) expect(JSON.stringify(result)).not.toContain(secret);
  });
  it("reuses the real unchanged local text extractor and deterministic parser on a generated PDF", async () => {
    const b = await setup(); const reader = createAvowCccReader(b.service);
    await expect(reader(context(), b.input)).resolves.toMatchObject({ adjustedVehicleValue: "9500.00", priorDamage: "500.00", salesTax: "570.00" });
  });
  it("does not offer legacy base-value fallback when adjusted value is absent, while preserving explicit adjusted zero", async () => {
    const b = await setup();
    b.extract.mockResolvedValueOnce(TEXT.replace("Adjusted Vehicle Value $9,500.00\n", ""));
    const missing = await b.reader(context(), b.input);
    expect(missing).toMatchObject({ baseVehicleValue: "10000.00", priorDamage: "500.00", adjustedVehicleValue: "" });
    b.extract.mockResolvedValueOnce(TEXT.replace("Adjusted Vehicle Value $9,500.00", "Adjusted Vehicle Value $0.00"));
    await expect(b.reader(context(), b.input)).resolves.toMatchObject({ adjustedVehicleValue: "0.00", priorDamage: "500.00" });
  });
  it.each([
    { user: null },
    { user: { id: 0 } },
    { user: { id: 1, impersonating: true } },
    { user: { id: 1, isCron: true } },
    { user: { id: 1, role: "admin", handlerProfileId: 2 } },
    { ...context(), req: { headers: { "x-impersonate-handler-id": "2" } } },
    { ...context(), req: { headers: { cookie: "whip_handler_preview=1" } } },
  ])("blocks non-native identity before document or byte access %#", async ctx => {
    const b = await setup(); await expect(b.reader(ctx, b.input)).rejects.toBeDefined();
    expect(b.repository).not.toHaveBeenCalled(); expect(b.read).not.toHaveBeenCalled(); expect(b.extract).not.toHaveBeenCalled();
  });
  it("blocks a cross-owner document before bytes or extraction", async () => {
    const b = await setup(); await expect(b.reader(context(2), b.input)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(b.read).not.toHaveBeenCalled(); expect(b.extract).not.toHaveBeenCalled();
  });
  it.each([["standalone", "document"], ["total_loss", "license"]] as const)("rejects %s / %s before bytes", async (kind, slot) => {
    const b = await setup(kind, slot); await expect(b.reader(context(), b.input)).rejects.toMatchObject({ code: "BAD_REQUEST" }); expect(b.read).not.toHaveBeenCalled();
  });
  it.each(["removed", "foreign", "image"])("rejects a %s CCC source before bytes", async mode => {
    const b = await setup();
    if (mode === "removed") b.docs[0].draft.attachments.ccc = [];
    if (mode === "foreign") b.assets[0].documentId = randomUUID();
    if (mode === "image") b.assets[0].mimeType = "image/png";
    await expect(b.reader(context(), b.input)).rejects.toMatchObject({ code: "BAD_REQUEST" }); expect(b.read).not.toHaveBeenCalled();
  });
  it("rejects selection or revision changes during extraction without applying/saving", async () => {
    const b = await setup(); b.extract.mockImplementationOnce(async () => { b.docs[0].revision++; b.docs[0].draft.attachments.ccc = []; return TEXT; });
    await expect(b.reader(context(), b.input)).rejects.toMatchObject({ code: "CONFLICT" }); expect(b.put).not.toHaveBeenCalled(); expect(b.repo.cas).not.toHaveBeenCalled();
  });
  it("sanitizes extraction failures and explains scanned/unsupported reports without leaking internals", async () => {
    const b = await setup(); b.extract.mockRejectedValueOnce(new Error("https://private.invalid/avowprint-private/secret"));
    await expect(b.reader(context(), b.input)).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("not OCR'd") });
    b.extract.mockResolvedValueOnce("Unrelated synthetic document");
    await expect(b.reader(context(), b.input)).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("No supported CCC") }); expect(b.put).not.toHaveBeenCalled();
  });
  it("accepts only two UUIDs and rejects caller material, URLs, keys and base64", () => {
    const input = { id: randomUUID(), assetId: randomUUID() }; expect(avowCccInput.parse(input)).toEqual(input);
    for (const key of ["url", "storageKey", "base64", "bytes", "draft", "text"]) expect(avowCccInput.safeParse({ ...input, [key]: "caller-controlled" }).success).toBe(false);
    expect(avowCccInput.safeParse({ ...input, assetId: "not-uuid" }).success).toBe(false);
  });
  it("the actual router rejects unauthenticated and impersonated callers and extra input", async () => {
    const input = { id: randomUUID(), assetId: randomUUID() };
    await expect(avowprintRouter.createCaller({ ...context(), user: null } as any).readCccValuation(input)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(avowprintRouter.createCaller({ ...context(), user: { id: 1, impersonating: true } } as any).readCccValuation(input)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(avowprintRouter.createCaller(context() as any).readCccValuation({ ...input, url: "https://untrusted.invalid" } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
