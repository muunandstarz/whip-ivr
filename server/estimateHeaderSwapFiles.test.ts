import { createHash, randomUUID } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import { createHeaderSwapFilesService, type HeaderSwapFileDependencies, type SavedHeaderSwap } from "./estimateHeaderSwapFiles";
import { defaultEstimateHeaderSettings } from "../shared/estimateHeaderSwap";

const bytes = Buffer.from("%PDF-1.7\nsynthetic retained native file\n%%EOF");
const hash = createHash("sha256").update(bytes).digest("hex");
const original = (filename: string) => ({ filename, sha256: hash, size: bytes.length, pages: 2 });
const file = (kind: "estimate" | "imageReport") => ({ ...original(`${kind} - Whip.pdf`), kind, base64: bytes.toString("base64") });
const actor = { id: 41, role: "user", name: "Synthetic Handler", email: "handler@example.invalid" };
const input = { estimate: { filename: "estimate.pdf", base64: bytes.toString("base64") }, imageReport: { filename: "photos.pdf", base64: bytes.toString("base64") }, settings: { ...defaultEstimateHeaderSettings } };
const result = { files: [file("estimate"), { ...file("imageReport"), filename: "photos - Whip.pdf" }], report: { claimNumber: "RCK-TEST-123", originals: [original("estimate.pdf"), original("photos.pdf")], removed: ["shop header"], numericVerified: true as const, photosVerified: true as const } };
const request = { input, expectedHashes: { estimate: hash, imageReport: hash }, reviewed: true as const };
const storageKey = (key: string) => key.replace(/\.pdf$/, `_${randomUUID().replace(/-/g, "").slice(0, 8)}.pdf`);
const withoutSuffix = (key: string) => key.replace(/_[a-f0-9]{8}(?=\.pdf$)/, "");
const foreignRun = (key: string) => key.replace(/\/41\/[^/]+\//, "/41/00000000-0000-4000-8000-000000000000/");
const corruptKeys: Array<[string, "files" | "originals", (key: string) => string]> = [
  ["owner", "files", key => key.replace("/41/", "/42/")],
  ["run", "files", foreignRun],
  ["source-run", "originals", foreignRun],
  ["original-index", "originals", key => key.replace("original-0", "original-1")],
  ["original-role", "originals", key => key.replace("original-0", "estimate")],
  ["output-role", "files", key => key.replace("estimate", "original-0")],
  ["output-kind", "files", key => key.replace("estimate", "imageReport")],
  ["unknown-index", "originals", key => key.replace("original-0", "original-2")],
  ["traversal", "files", key => key.replace("/estimate_", "/../estimate_")],
  ["encoded-traversal", "files", key => key.replace("/estimate_", "/%2e%2e/estimate_")],
  ["backslash", "files", key => key.replace("/estimate_", "/..\\estimate_")],
  ["short-suffix", "files", key => withoutSuffix(key).replace(".pdf", "_1234567.pdf")],
  ["long-suffix", "files", key => withoutSuffix(key).replace(".pdf", "_123456789.pdf")],
  ["nonhex-suffix", "files", key => withoutSuffix(key).replace(".pdf", "_abcdefgz.pdf")],
  ["uppercase-suffix", "files", key => withoutSuffix(key).replace(".pdf", "_ABCDEF12.pdf")],
  ["double-suffix", "files", key => key.replace(".pdf", "_1234abcd.pdf")],
  ["trailing-path", "files", key => key + "/other.pdf"],
  ["trailing-newline", "files", key => key + "\n"],
];
function setup() {
  const rows: Array<{ id: number; userId: number; tabKey: string; status: string; claimNumber: string | null; formData: unknown; createdAt: Date }> = [];
  const stored = new Map<string, Buffer>();
  let settings: Array<{ key: string; value: string }> = [];
  const deps: HeaderSwapFileDependencies = {
    transform: vi.fn(async () => structuredClone(result)),
    put: vi.fn(async (requestedKey, body) => { const key = storageKey(requestedKey); stored.set(key, Buffer.from(body as Buffer)); return { key, url: `/manus-storage/${key}` }; }),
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
    const keys = [...record.originals, ...record.files].map(file => file.storageKey);
    expect(keys).toEqual([...stored.keys()]); expect(keys.every(key => /_[a-f0-9]{8}\.pdf$/.test(key))).toBe(true);
    expect(vi.mocked(deps.put).mock.calls.map(([key]) => key)).toEqual(keys.map(withoutSuffix));
    expect(record.createdBy).toEqual({ id: 41, name: "Synthetic Handler" }); expect(record.createdAt).toBe("2026-12-15T20:00:00.000Z");
    expect(JSON.stringify(record)).not.toContain(bytes.toString("base64"));
    const list = await service.list(actor); expect(list).toHaveLength(1); expect(JSON.stringify(list)).not.toContain("storageKey"); expect(deps.sign).not.toHaveBeenCalled();
    const opened = await service.open(actor, 1); expect(opened.files).toHaveLength(2); expect(opened.originals).toHaveLength(2); expect(deps.sign).toHaveBeenCalledTimes(4);
    expect(vi.mocked(deps.sign).mock.calls.map(([key]) => key)).toEqual(keys);
    expect([...opened.originals, ...opened.files].map(file => file.url)).toEqual(keys.map(key => `https://storage.example.invalid/${key}?expires=300`));
  });
  it.each(["suffixed", "unsuffixed", "mixed"])("lists and opens historical v1 %s keys without rewriting them", async layout => {
    const s = setup(); await s.service.save(actor, request);
    const record = s.rows[0].formData as SavedHeaderSwap;
    [...record.originals, ...record.files].forEach((file, index) => { if (layout === "unsuffixed" || (layout === "mixed" && index % 2 === 0)) file.storageKey = withoutSuffix(file.storageKey); });
    const before = structuredClone(record), keys = [...record.originals, ...record.files].map(file => file.storageKey);
    expect(await s.service.list(actor)).toHaveLength(1); expect(s.deps.sign).not.toHaveBeenCalled();
    await s.service.open(actor, 1); expect(vi.mocked(s.deps.sign).mock.calls.map(([key]) => key)).toEqual(keys); expect(record).toEqual(before);
  });
  it.each([undefined, true] as const)("retains optional v1 protectedVerified=%s for saved readers", async protectedVerified => {
    const s = setup(); await s.service.save(actor, request);
    const record = s.rows[0].formData as SavedHeaderSwap;
    if (protectedVerified === true) record.report.protectedVerified = true;
    expect(await s.service.list(actor)).toHaveLength(1); expect((await s.service.open(actor, 1)).report.protectedVerified).toBe(protectedVerified);
  });
  it.each(corruptKeys)("rejects saved %s keys on list and open before any capability", async (_kind, group, corrupt) => {
    const s = setup(); await s.service.save(actor, request);
    const record = s.rows[0].formData as SavedHeaderSwap;
    record[group][0].storageKey = corrupt(record[group][0].storageKey);
    await expect(s.service.list(actor)).rejects.toThrow(/receipt/); await expect(s.service.open(actor, 1)).rejects.toThrow(/receipt/); expect(s.deps.sign).not.toHaveBeenCalled();
  });
  it.each(corruptKeys)("rejects an invalid %s storage return without indexing", async (_kind, group, corrupt) => {
    const s = setup();
    const target = group === "originals" ? "original-0.pdf" : "estimate.pdf";
    vi.mocked(s.deps.put).mockImplementation(async key => {
      const storedKey = storageKey(key);
      return { key: key.endsWith(target) ? corrupt(storedKey) : storedKey, url: "ignored" };
    });
    await expect(s.service.save(actor, request)).rejects.toThrow(/receipt/); expect(s.deps.insert).not.toHaveBeenCalled(); expect(s.rows).toHaveLength(0);
  });
  it("rejects a storage implementation redirecting the entire run to another valid prefix", async () => {
    const s = setup(); vi.mocked(s.deps.put).mockImplementation(async key => ({ key: foreignRun(storageKey(key)), url: "ignored" }));
    await expect(s.service.save(actor, request)).rejects.toThrow(/receipt/); expect(s.deps.insert).not.toHaveBeenCalled();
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

describe("Classic customer receipt version four storage", () => {
  const details = { sourceSha256: hash, reviewed: true as const, values: { customerName: "Reviewed Name" } };
  const naming = { sourceSha256: hash, reviewed: true as const, lastName: "Smith", vin: "1HGCM82633A004352" };
  function customerRun() {
    const req = { ...structuredClone(request), input: { ...structuredClone(input), customerDetails: { estimate: details }, naming: { estimate: naming } } };
    const output = { ...structuredClone(result), files: [{ ...result.files[0], filename: "Smith_3A004352 - estimate - Whip.pdf", pages: 3 }, structuredClone(result.files[1])], report: { ...structuredClone(result.report), protectedVerified: true as const, customerDetails: [{ id: "estimate", sourceSha256: hash, addedPages: 1 as const, fields: [{ name: "customerName" as const, value: "Reviewed Name", placement: "details-page" as const, page: 3 }], naming: { lastName: "Smith", vin8: "3A004352" } }, { id: "imageReport", sourceSha256: hash, addedPages: 0 as const, fields: [] }] } };
    return { req, output };
  }
  it("saves new receipt runs as4, legacy runs as1 and only lists1/4", async () => {
    const s = setup(), { req, output } = customerRun(); vi.mocked(s.deps.transform).mockResolvedValueOnce(output);
    await s.service.save(actor, req); await s.service.save(actor, request);
    expect((s.rows[0].formData as SavedHeaderSwap).version).toBe(4); expect((s.rows[1].formData as SavedHeaderSwap).version).toBe(1);
    const raw = JSON.stringify(s.rows[0].formData); expect(raw).toContain("Reviewed Name"); expect(raw).not.toContain('"values"'); expect(raw).not.toContain('"base64"'); expect(raw).not.toContain('"reviewed"'); expect(raw).not.toContain('"customerFields"');
    for (const version of [2, 3, 99]) s.rows.push({ ...s.rows[0], id: 10 + version, formData: { version } });
    expect((await s.service.list(actor)).map(row => row.version)).toEqual([4, 1]);
    expect((await s.service.open(actor, 1)).report.customerDetails?.[0].fields[0].value).toBe("Reviewed Name");
  });
  it.each(["suffixed", "unsuffixed", "mixed"])("lists and opens v4 %s storage keys", async layout => {
    const s = setup(), { req, output } = customerRun(); vi.mocked(s.deps.transform).mockResolvedValueOnce(output); await s.service.save(actor, req);
    const record = s.rows[0].formData as SavedHeaderSwap;
    [...record.originals, ...record.files].forEach((file, index) => { if (layout === "unsuffixed" || (layout === "mixed" && index % 2 === 0)) file.storageKey = withoutSuffix(file.storageKey); });
    expect((await s.service.list(actor))[0].version).toBe(4); expect(s.deps.sign).not.toHaveBeenCalled();
    const keys = [...record.originals, ...record.files].map(file => file.storageKey);
    expect((await s.service.open(actor, 1)).report.protectedVerified).toBe(true); expect(vi.mocked(s.deps.sign).mock.calls.map(([key]) => key)).toEqual(keys);
  });
  it.each([undefined, false, null, "true"])("rejects customer protectedVerified=%s before storage and on saved reads", async flag => {
    const s = setup(), { req, output } = customerRun();
    (output.report as { protectedVerified?: unknown }).protectedVerified = flag;
    vi.mocked(s.deps.transform).mockResolvedValueOnce(output);
    await expect(s.service.save(actor, req)).rejects.toThrow(); expect(s.deps.put).not.toHaveBeenCalled(); expect(s.deps.insert).not.toHaveBeenCalled();
    const valid = customerRun(); vi.mocked(s.deps.transform).mockResolvedValueOnce(valid.output); await s.service.save(actor, valid.req);
    const record = s.rows[0].formData as SavedHeaderSwap;
    (record.report as { protectedVerified?: unknown }).protectedVerified = flag;
    await expect(s.service.list(actor)).rejects.toThrow(/receipt/); await expect(s.service.open(actor, 1)).rejects.toThrow(/receipt/); expect(s.deps.sign).not.toHaveBeenCalled();
  });
  it.each(["missing", "order", "sourcehash", "value", "extra-field", "page", "added", "naming", "filename", "outputbytes", "second-original", "expected-extra"])("rejects forged %s before FIRST storage write", async kind => {
    const s = setup(), run = customerRun(), output: any = run.output, req: any = run.req;
    if (kind === "missing") delete output.report.customerDetails;
    if (kind === "order") output.report.customerDetails.reverse();
    if (kind === "sourcehash") output.report.customerDetails[0].sourceSha256 = "a".repeat(64);
    if (kind === "value") output.report.customerDetails[0].fields[0].value = "Forged";
    if (kind === "extra-field") output.report.customerDetails[0].fields.push({ name: "customerPhone", value: "555", page: 1, placement: "existing" });
    if (kind === "page") output.report.customerDetails[0].fields[0].page = 4;
    if (kind === "added") output.report.customerDetails[0].addedPages = 0;
    if (kind === "naming") output.report.customerDetails[0].naming.vin8 = "12345678";
    if (kind === "filename") output.files[0].filename = "Forged.pdf";
    if (kind === "outputbytes") output.files[1].base64 = Buffer.from("not PDF").toString("base64");
    if (kind === "second-original") output.report.originals[1].sha256 = "a".repeat(64);
    if (kind === "expected-extra") req.expectedHashes.other = hash;
    vi.mocked(s.deps.transform).mockResolvedValueOnce(output);
    await expect(s.service.save(actor, req)).rejects.toThrow(); expect(s.deps.put).not.toHaveBeenCalled(); expect(s.deps.insert).not.toHaveBeenCalled();
  });
  it.each(["sourcehash", "duplicate-fields", "page", "added", "naming", "filename", "version", "missing", "pii", "keys", "report-original", "creator"])("rejects corrupted %s saved receipt before any signed URL", async kind => {
    const s = setup(), { req, output } = customerRun(); vi.mocked(s.deps.transform).mockResolvedValueOnce(output); await s.service.save(actor, req);
    const record: any = s.rows[0].formData;
    if (kind === "sourcehash") record.report.customerDetails[0].sourceSha256 = "a".repeat(64);
    if (kind === "duplicate-fields") record.report.customerDetails[0].fields.push(record.report.customerDetails[0].fields[0]);
    if (kind === "page") record.report.customerDetails[0].fields[0].page = 4;
    if (kind === "added") record.report.customerDetails[0].addedPages = 0;
    if (kind === "naming") record.report.customerDetails[0].naming.lastName = "Other";
    if (kind === "filename") record.files[0].filename = "Forged.pdf";
    if (kind === "version") record.version = 1;
    if (kind === "missing") delete record.report.customerDetails;
    if (kind === "pii") record.customerFields = { customerName: "Extracted PII" };
    if (kind === "keys") record.files[1].storageKey = record.files[0].storageKey;
    if (kind === "report-original") record.report.originals[1].pages = 4;
    if (kind === "creator") record.createdBy.id = 42;
    await expect(s.service.open(actor, 1)).rejects.toThrow(/receipt|files/); expect(s.deps.sign).not.toHaveBeenCalled();
  });
  it("rejects unexpected new report data on historical1 and missing new report on4", async () => {
    const s = setup(); await s.service.save(actor, request);
    const record = s.rows[0].formData as SavedHeaderSwap;
    record.report.customerDetails = customerRun().output.report.customerDetails;
    await expect(s.service.open(actor, 1)).rejects.toThrow(/receipt/); expect(s.deps.sign).not.toHaveBeenCalled();
    delete record.report.customerDetails; record.version = 4;
    await expect(s.service.open(actor, 1)).rejects.toThrow(/receipt/); expect(s.deps.sign).not.toHaveBeenCalled();
  });
  it("checks every returned key before indexing and wipes buffers even after a failed private put", async () => {
    const s = setup(); vi.mocked(s.deps.put).mockResolvedValueOnce({ key: "private/foreign.pdf", url: "ignored" });
    await expect(s.service.save(actor, request)).rejects.toThrow(/receipt/); expect(s.deps.insert).not.toHaveBeenCalled();
    for (const fail of [false, true]) {
      const other = setup(), buffers: Buffer[] = []; let calls = 0;
      vi.mocked(other.deps.put).mockImplementation(async (requestedKey, body) => { buffers.push(body as Buffer); if (fail && ++calls === 2) throw new Error("storage failed"); const key = storageKey(requestedKey); return { key, url: key }; });
      if (fail) await expect(other.service.save(actor, request)).rejects.toThrow(/storage/); else await other.service.save(actor, request);
      expect(buffers.length).toBe(fail ? 2 : 4); expect(buffers.every(buffer => buffer.every(byte => byte === 0))).toBe(true);
    }
  });
  it("retains owner-only access to new customer runs including against admin override", async () => {
    const s = setup(), { req, output } = customerRun(); vi.mocked(s.deps.transform).mockResolvedValueOnce(output); await s.service.save(actor, req);
    expect(await s.service.list({ ...actor, id: 42, role: "admin" })).toEqual([]);
    await expect(s.service.open({ ...actor, id: 42, role: "admin" }, 1)).rejects.toThrow(/not found/); expect(s.deps.sign).not.toHaveBeenCalled();
  });
});
