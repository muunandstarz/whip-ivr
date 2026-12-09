import { beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { createAvowCccReader, avowCccInput } from "./avowprintCcc";
import { createAvowPrintService, type AvowContext, type AvowRepository } from "./avowprintService";
import type { AvowDocumentRow, AvowAssetRow } from "../drizzle/avowprintSchema";
import { avowprintRouter } from "./routers/avowprint";
import * as applicationAccess from "./avowWorkspaceAccess";
import { router } from "./_core/trpc";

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
    const mounted = router({ avowprint: avowprintRouter });
    const callerContext = (value: AvowContext) => ({ ...value, res: { setHeader: vi.fn() }, userClaims: value.user, workspaceUser: null, resolveClaimsUser: async () => value.user });
    const admission = vi.spyOn(applicationAccess, "getApplicationAccess").mockResolvedValue({ claimsDesk: true, workspace: false, workspaceAdmin: false, companyOwner: false });
    try {
      await expect(mounted.createCaller(callerContext({ ...context(), user: null }) as any).avowprint.readCccValuation(input)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      await expect(mounted.createCaller(callerContext({ ...context(), user: { id: 1, impersonating: true } }) as any).avowprint.readCccValuation(input)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(mounted.createCaller(callerContext(context()) as any).avowprint.readCccValuation({ ...input, url: "https://untrusted.invalid" } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    } finally { admission.mockRestore(); }
  });
});


describe("Avow complete admitted-page text extraction", () => {
  async function report(pages: number) {
    const doc = await PDFDocument.create(); const font = await doc.embedFont(StandardFonts.Helvetica);
    for (let i = 1; i <= pages; i++) {
      const page = doc.addPage([612, 792]);
      if (i === 1) {
        page.drawText("CCC ONE Market Valuation", { x: 30, y: 740, font, size: 10 });
        page.drawText("Adjusted Vehicle Value $10,000.00", { x: 30, y: 720, font, size: 10 });
      }
      if (i === pages) {
        page.drawText("Settlement Summary", { x: 30, y: 740, font, size: 10 });
        page.drawText("Deductible - $500.00", { x: 30, y: 720, font, size: 10 });
        page.drawText("Total $9,500.00", { x: 30, y: 700, font, size: 10 });
      }
    }
    return Buffer.from(await doc.save());
  }
  it.each([21, 250])("extracts all %i admitted pages with rows beyond page 20 and physical-page evidence", async pages => {
    const { extractAvowCccText } = await import("./avowprintCcc");
    const { parseAvowCccText } = await import("./avowprintCccParser");
    const extracted = await extractAvowCccText(await report(pages));
    expect(extracted.pages).toHaveLength(pages); expect(extracted.totalPages).toBe(pages);
    const parsed = parseAvowCccText(extracted)!;
    expect(parsed.adjustmentRows).toHaveLength(1);
    expect(parsed.adjustmentRows![0]).toMatchObject({ signedAmount: "-500.00", applicationEligible: true, evidence: [{ page: pages, line: 2 }] });
    expect(parsed.extraction).toMatchObject({ pagesRead: pages, totalPages: pages, complete: true });
    expect(parsed.extraction!.textlessPages).toHaveLength(pages - 2); expect(parsed.reconciliation?.status).toBe("matches");
  }, 20_000);
  it("rejects 251 pages and empty/oversized bytes before text parsing", async () => {
    const { extractAvowCccText } = await import("./avowprintCcc");
    await expect(extractAvowCccText(await report(251))).rejects.toThrow(/page bound/);
    await expect(extractAvowCccText(Buffer.alloc(0))).rejects.toThrow(/byte bound/);
    await expect(extractAvowCccText(Buffer.alloc(50 * 1024 * 1024 + 1))).rejects.toThrow(/byte bound/);
  });
  it("rejects out-of-bound source metadata before byte reads and mismatched complete coverage without saves", async () => {
    const b = await setup(); b.assets[0].pages = 251;
    await expect(b.reader(context(), b.input)).rejects.toMatchObject({ code: "BAD_REQUEST" }); expect(b.read).not.toHaveBeenCalled();
    b.assets[0].pages = 1;
    const reader = createAvowCccReader(b.service, async () => ({ pages: [{ page: 1, text: TEXT }], totalPages: 2 }));
    await expect(reader(context(), b.input)).rejects.toMatchObject({ code: "BAD_REQUEST" }); expect(b.put).not.toHaveBeenCalled(); expect(b.repo.cas).not.toHaveBeenCalled();
  });
  it("rejects a newly changed source hash after extraction even without a revision change", async () => {
    const b = await setup(); b.extract.mockImplementationOnce(async () => { b.assets[0].sha256 = "new-synthetic-source"; return TEXT; });
    await expect(b.reader(context(), b.input)).rejects.toMatchObject({ code: "CONFLICT" }); expect(b.repo.cas).not.toHaveBeenCalled();
  });
  it("rejects truncated text bounds without returning partial proposals", async () => {
    const b = await setup(); b.extract.mockResolvedValueOnce(`${TEXT}\n${"X".repeat(5_000_001)}`);
    await expect(b.reader(context(), b.input)).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("5-million") }); expect(b.repo.cas).not.toHaveBeenCalled();
  });
});
