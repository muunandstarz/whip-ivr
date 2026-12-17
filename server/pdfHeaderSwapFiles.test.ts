import { createHash } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import { createPdfHeaderSwapFilesService, type PdfHeaderSwapFileDependencies, type PdfHeaderSwapRow, type SavedPdfHeaderSwap } from "./pdfHeaderSwapFiles";
import { createHeaderSwapFilesService, type HeaderSwapFileDependencies } from "./estimateHeaderSwapFiles";
import { defaultEstimateHeaderSettings } from "../shared/estimateHeaderSwap";

const bytes = Buffer.from("%PDF-1.7\nsynthetic receipt only\n%%EOF");
const hash = createHash("sha256").update(bytes).digest("hex");
const actor = { id: 41, role: "user", name: "Synthetic Handler" };
const receipt = (id: string) => ({ id, filename: `${id}.pdf`, sha256: hash, size: bytes.length, pages: 2 });
const input = { documents: ["parts", "estimate"].map(id => ({ id, filename: `${id}.pdf`, base64: bytes.toString("base64") })), settings: { ...defaultEstimateHeaderSettings } };
const result = { files: input.documents.map(document => ({ ...receipt(document.id), base64: document.base64 })), report: { originals: input.documents.map(document => receipt(document.id)), removed: ["reviewed header"], numericVerified: true as const, photosVerified: true as const, protectedVerified: true as const } };
const request = { input, reviewed: true as const, expectedHashes: { parts: hash, estimate: hash } };
function setup() {
  const rows: PdfHeaderSwapRow[] = [], stored = new Map<string, Buffer>();
  const deps: PdfHeaderSwapFileDependencies = {
    transform: vi.fn(async () => structuredClone(result)),
    put: vi.fn(async (key, body) => { stored.set(key, Buffer.from(body as Buffer)); return { key, url: `/manus-storage/${key}` }; }),
    sign: vi.fn(async key => `https://storage.example.invalid/${key}`),
    insert: vi.fn(async (owner, record) => { rows.push({ id: rows.length + 1, userId: owner.id, tabKey: "estimate-header-swap", status: "finalized", formData: structuredClone(record), createdAt: new Date(record.createdAt) }); return rows.length; }),
    list: vi.fn(async id => rows.filter(row => row.userId === id)), find: vi.fn(async (owner, id) => rows.find(row => row.userId === owner && row.id === id)),
    now: () => new Date("2026-12-17T23:00:00Z"),
  };
  return { service: createPdfHeaderSwapFilesService(deps), deps, rows, stored };
}
describe("Flexible Header Swap immutable owner files", () => {
  it("retransforms exact ordered sources and stores unchanged originals plus outputs privately", async () => {
    const { service, deps, rows, stored } = setup();
    expect(await service.save(actor, request)).toEqual({ id: 1, status: "saved_to_claims_desk" });
    expect(deps.transform).toHaveBeenCalledWith(input); expect(deps.put).toHaveBeenCalledTimes(4); expect(deps.insert).toHaveBeenCalledTimes(1);
    for (const [key, value] of stored) { expect(key).toMatch(/^private\/docgen-header-swap\/41\//); expect(value.equals(bytes)).toBe(true); }
    expect((rows[0].formData as SavedPdfHeaderSwap).version).toBe(2); expect(JSON.stringify(rows)).not.toContain(bytes.toString("base64"));
    const list = await service.list(actor); expect(list[0].files.map(file => file.id)).toEqual(["parts", "estimate"]); expect(JSON.stringify(list)).not.toContain("storageKey"); expect(deps.sign).not.toHaveBeenCalled();
    expect((await service.open(actor, 1)).originals).toHaveLength(2); expect(deps.sign).toHaveBeenCalledTimes(4);
  });
  it("supports one document without forcing an estimate/report pair", async () => {
    const s = setup(); vi.mocked(s.deps.transform).mockResolvedValueOnce({ ...result, files: [result.files[0]], report: { ...result.report, originals: [result.report.originals[0]] } });
    await s.service.save(actor, { ...request, input: { ...input, documents: [input.documents[0]] }, expectedHashes: { parts: hash } }); expect(s.deps.put).toHaveBeenCalledTimes(2);
  });
  it.each(["missing", "extra", "changed", "reordered", "original", "output"])("rejects %s receipts before ANY storage", async kind => {
    const s = setup(); let req = structuredClone(request);
    if (kind === "missing") delete (req.expectedHashes as Record<string, string>).estimate;
    if (kind === "extra") (req.expectedHashes as Record<string, string>).other = hash;
    if (kind === "changed") req.expectedHashes.parts = "f".repeat(64);
    if (kind === "reordered") vi.mocked(s.deps.transform).mockResolvedValueOnce({ ...result, files: [...result.files].reverse() });
    if (kind === "original") vi.mocked(s.deps.transform).mockResolvedValueOnce({ ...result, report: { ...result.report, originals: [{ ...result.report.originals[0], sha256: "a".repeat(64) }, result.report.originals[1]] } });
    if (kind === "output") vi.mocked(s.deps.transform).mockResolvedValueOnce({ ...result, files: [{ ...result.files[0], base64: Buffer.from("not a PDF").toString("base64") }, result.files[1]] });
    await expect(s.service.save(actor, req)).rejects.toThrow(); expect(s.deps.put).not.toHaveBeenCalled(); expect(s.deps.insert).not.toHaveBeenCalled();
  });
  it("requires explicit review outside the router too", async () => {
    const s = setup(); await expect(s.service.save(actor, { ...request, reviewed: false as unknown as true })).rejects.toThrow(); expect(s.deps.transform).not.toHaveBeenCalled();
  });
  it("never creates a successful index after partial storage failure", async () => {
    const s = setup(); vi.mocked(s.deps.put).mockImplementationOnce(async key => ({ key, url: key })).mockRejectedValueOnce(new Error("storage unavailable"));
    await expect(s.service.save(actor, request)).rejects.toThrow(/storage/); expect(s.rows).toHaveLength(0); expect(s.deps.insert).not.toHaveBeenCalled();
  });
  it("does not return another account's records even to an administrator", async () => {
    const s = setup(); await s.service.save(actor, request); expect(await s.service.list({ ...actor, id: 42, role: "admin" })).toEqual([]);
    await expect(s.service.open({ ...actor, id: 42, role: "admin" }, 1)).rejects.toThrow(/not found/); expect(s.deps.sign).not.toHaveBeenCalled();
  });
  it.each(["foreign", "traversal", "duplicate", "hash", "order", "creator", "missing", "version"])("validates all %s saved metadata before signing ANY URL", async kind => {
    const s = setup(); await s.service.save(actor, request); const record = s.rows[0].formData as SavedPdfHeaderSwap;
    if (kind === "foreign") record.files[1].storageKey = record.files[1].storageKey.replace("/41/", "/42/");
    if (kind === "traversal") record.files[1].storageKey = "private/docgen-header-swap/41/../output-1.pdf";
    if (kind === "duplicate") record.files[1].storageKey = record.files[0].storageKey;
    if (kind === "hash") record.originals[0].sha256 = "a".repeat(64);
    if (kind === "order") record.files.reverse();
    if (kind === "creator") record.createdBy.id = 42;
    if (kind === "missing") record.originals.pop();
    if (kind === "version") (record as unknown as { version: number }).version = 3;
    await expect(s.service.open(actor, 1)).rejects.toThrow(/receipt|links|order/); expect(s.deps.sign).not.toHaveBeenCalled();
  });
  it("rejects an unsafe storage-return key without indexing a run", async () => {
    const s = setup(); vi.mocked(s.deps.put).mockResolvedValueOnce({ key: "private/foreign.pdf", url: "ignored" });
    await expect(s.service.save(actor, request)).rejects.toThrow(/receipt/); expect(s.deps.insert).not.toHaveBeenCalled();
  });
  it("keeps classic version-one listings and finalized mutation guards compatible", async () => {
    const s = setup(); await s.service.save(actor, request);
    const classic = createHeaderSwapFilesService({ ...s.deps, settings: async () => [], writeSettings: async () => {}, transform: vi.fn(), insert: vi.fn() } as unknown as HeaderSwapFileDependencies);
    expect(await classic.list(actor)).toEqual([]); await expect(classic.guardDraftMutation(actor, 1)).rejects.toThrow(/not a draft/);
    s.rows.push({ id: 2, userId: actor.id, tabKey: "estimate-header-swap", status: "finalized", formData: { version: 1 }, createdAt: new Date() });
    expect(await s.service.list(actor)).toHaveLength(1); await expect(s.service.open(actor, 2)).rejects.toThrow(/receipt/); expect(s.deps.sign).not.toHaveBeenCalled();
  });
});
