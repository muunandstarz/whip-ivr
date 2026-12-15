import { createHash } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import { createHeaderSwapFilesService, type HeaderSwapFileDependencies, type SavedHeaderSwap } from "./estimateHeaderSwapFiles";
import { defaultEstimateHeaderSettings } from "../shared/estimateHeaderSwap";

const bytes = Buffer.from("%PDF-1.7\nsynthetic retained native file\n%%EOF");
const hash = createHash("sha256").update(bytes).digest("hex");
const original = (filename: string) => ({ filename, sha256: hash, size: bytes.length, pages: 2 });
const file = (kind: "estimate" | "imageReport") => ({ ...original(`${kind} - Whip.pdf`), kind, base64: bytes.toString("base64") });
const actor = { id: 41, role: "user", name: "Synthetic Handler", email: "handler@example.invalid" };
const input = { estimate: { filename: "estimate.pdf", base64: bytes.toString("base64") }, imageReport: { filename: "photos.pdf", base64: bytes.toString("base64") }, settings: { ...defaultEstimateHeaderSettings } };
const result = { files: [file("estimate"), file("imageReport")], report: { claimNumber: "RCK-TEST-123", originals: [original("estimate.pdf"), original("photos.pdf")], removed: ["shop header"], numericVerified: true as const, photosVerified: true as const } };
const request = { input, expectedHashes: { estimate: hash, imageReport: hash }, reviewed: true as const };
function setup() {
  const rows: Array<{ id: number; userId: number; tabKey: string; status: string; claimNumber: string | null; formData: unknown; createdAt: Date }> = [];
  const stored = new Map<string, Buffer>();
  let settings: Array<{ key: string; value: string }> = [];
  const deps: HeaderSwapFileDependencies = {
    transform: vi.fn(async () => structuredClone(result)),
    put: vi.fn(async (key, body) => { stored.set(key, Buffer.from(body as Buffer)); return { key, url: `/manus-storage/${key}` }; }),
    sign: vi.fn(async key => `https://storage.example.invalid/${key}?expires=300`),
    insert: vi.fn(async (owner, record) => { rows.push({ id: rows.length + 1, userId: owner.id, tabKey: "estimate-header-swap", status: "finalized", claimNumber: record.report.claimNumber, formData: structuredClone(record), createdAt: new Date(record.createdAt) }); return rows.length; }),
    list: vi.fn(async userId => rows.filter(row => row.userId === userId)),
    find: vi.fn(async (userId, id) => rows.find(row => row.userId === userId && row.id === id)),
    settings: vi.fn(async () => settings),
    writeSettings: vi.fn(async entries => { settings = structuredClone(entries); }),
    now: () => new Date("2026-12-15T20:00:00Z"),
  };
  return { deps, service: createHeaderSwapFilesService(deps), rows, stored, setSettings: (value: typeof settings) => { settings = value; } };
}

describe("Estimate header swap preserved Claims Desk files", () => {
  it("stores both byte-exact originals and verified outputs privately before one finalized index", async () => {
    const { service, deps, rows, stored } = setup();
    expect(await service.save(actor, request)).toEqual({ id: 1, claimNumber: "RCK-TEST-123", status: "saved_to_claims_desk" });
    expect(deps.put).toHaveBeenCalledTimes(4); expect(deps.insert).toHaveBeenCalledTimes(1);
    for (const [key, value] of stored) { expect(key).toMatch(/^private\/docgen-header-swap\/41\//); expect(value.equals(bytes)).toBe(true); }
    const record = rows[0].formData as SavedHeaderSwap;
    expect(record.createdBy).toEqual({ id: 41, name: "Synthetic Handler" }); expect(record.createdAt).toBe("2026-12-15T20:00:00.000Z");
    expect(JSON.stringify(record)).not.toContain(bytes.toString("base64"));
    const list = await service.list(actor); expect(list).toHaveLength(1); expect(JSON.stringify(list)).not.toContain("storageKey"); expect(deps.sign).not.toHaveBeenCalled();
    const opened = await service.open(actor, 1); expect(opened.files).toHaveLength(2); expect(opened.originals).toHaveLength(2); expect(deps.sign).toHaveBeenCalledTimes(4);
  });
  it("rejects any stale reviewed output before storing anything", async () => {
    const { service, deps } = setup(); await expect(service.save(actor, { ...request, expectedHashes: { ...request.expectedHashes, imageReport: "f".repeat(64) } })).rejects.toThrow(/changed/);
    expect(deps.put).not.toHaveBeenCalled(); expect(deps.insert).not.toHaveBeenCalled();
  });
  it("requires explicit review even when called outside router validation", async () => {
    const { service, deps } = setup(); await expect(service.save(actor, { ...request, reviewed: false as unknown as true })).rejects.toThrow(/Review/); expect(deps.transform).not.toHaveBeenCalled();
  });
  it("fails native generation before storage and does not index a partially stored run", async () => {
    const a = setup(); vi.mocked(a.deps.transform).mockRejectedValueOnce(new Error("Native invariant mismatch"));
    await expect(a.service.save(actor, request)).rejects.toThrow(/invariant/); expect(a.deps.put).not.toHaveBeenCalled();
    const b = setup(); vi.mocked(b.deps.put).mockRejectedValueOnce(new Error("Private storage unavailable"));
    await expect(b.service.save(actor, request)).rejects.toThrow(/storage/); expect(b.deps.insert).not.toHaveBeenCalled();
    const c = setup(); vi.mocked(c.deps.insert).mockRejectedValueOnce(new Error("Index unavailable"));
    await expect(c.service.save(actor, request)).rejects.toThrow(/Index/); expect(c.rows).toHaveLength(0);
  });
  it("checks original and returned binary hashes before recording success", async () => {
    const { service, deps } = setup(); vi.mocked(deps.transform).mockResolvedValueOnce({ ...result, report: { ...result.report, originals: [{ ...result.report.originals[0], sha256: "a".repeat(64) }, result.report.originals[1]] } });
    await expect(service.save(actor, request)).rejects.toThrow(/original PDF changed/); expect(deps.put).not.toHaveBeenCalled();
    const b = setup(); vi.mocked(b.deps.transform).mockResolvedValueOnce({ ...result, files: [{ ...result.files[0], base64: Buffer.from("tampered").toString("base64") }, result.files[1]] });
    await expect(b.service.save(actor, request)).rejects.toThrow(/output PDF/); expect(b.deps.insert).not.toHaveBeenCalled();
  });
  it("does not expose another user's files or grant an admin override", async () => {
    const { service, deps } = setup(); await service.save(actor, request);
    await expect(service.open({ ...actor, id: 42, role: "admin" }, 1)).rejects.toThrow(/not found/); expect(deps.sign).not.toHaveBeenCalled(); expect(await service.list({ ...actor, id: 42 })).toEqual([]);
  });
  it("validates the complete index and private key prefix before issuing any URL", async () => {
    const { service, deps, rows } = setup(); await service.save(actor, request);
    (rows[0].formData as SavedHeaderSwap).files[1].storageKey = "private/docgen-header-swap/42/foreign.pdf";
    await expect(service.open(actor, 1)).rejects.toThrow(/receipt/); expect(deps.sign).not.toHaveBeenCalled();
  });
  it("blocks generic edit/deletion of saved runs but leaves unrelated drafts alone", async () => {
    const { service } = setup(); await service.save(actor, request); await expect(service.guardDraftMutation(actor, 1)).rejects.toThrow(/not a draft/);
    await expect(service.guardDraftMutation(actor, 2)).resolves.toBeUndefined();
  });
});

describe("Estimate header administrator settings", () => {
  it("defaults without creating rows and permits reads for native handlers", async () => {
    const { service, deps } = setup(); expect(await service.settings(actor)).toEqual({ settings: defaultEstimateHeaderSettings, canEdit: false }); expect(deps.writeSettings).not.toHaveBeenCalled();
  });
  it("allows only admin persistence, in the dedicated namespace, and restores values without rebuild", async () => {
    const { service, deps } = setup(); await expect(service.saveSettings(actor, defaultEstimateHeaderSettings)).rejects.toThrow(/administrator/); expect(deps.writeSettings).not.toHaveBeenCalled();
    const settings = { ...defaultEstimateHeaderSettings, companyName: "Klutch Risk Retention Group" }; await service.saveSettings({ ...actor, role: "admin" }, settings);
    expect((await service.settings(actor)).settings.companyName).toBe(settings.companyName);
    expect(vi.mocked(deps.writeSettings).mock.calls[0][0].every(entry => entry.key.startsWith("docgen.estimateHeader.") && entry.value.length <= 255)).toBe(true);
  });
  it("does not read or overwrite suspended Mailroom controls, or accept a fabricated logo", async () => {
    const { service, deps, setSettings } = setup(); setSettings([{ key: "mailroom_enabled", value: "true" }]); expect((await service.settings(actor)).settings).toEqual(defaultEstimateHeaderSettings);
    await expect(service.saveSettings({ ...actor, role: "admin" }, { ...defaultEstimateHeaderSettings, logoEnabled: true as unknown as false })).rejects.toThrow(); expect(deps.writeSettings).not.toHaveBeenCalled();
  });
  it("does not silently substitute defaults when saved preferences are corrupt", async () => {
    const { service, setSettings } = setup(); setSettings([{ key: "docgen.estimateHeader.companyName", value: "unreadable" }]); await expect(service.settings(actor)).rejects.toThrow(/unreadable/);
  });
});
