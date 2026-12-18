import { createHash, randomUUID } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import { createPdfHeaderSwapFilesService, type PdfHeaderSwapFileDependencies, type PdfHeaderSwapRow, type SavedPdfHeaderSwap } from "./pdfHeaderSwapFiles";
import { createHeaderSwapFilesService, type HeaderSwapFileDependencies } from "./estimateHeaderSwapFiles";
import { defaultEstimateHeaderSettings } from "../shared/estimateHeaderSwap";

const bytes = Buffer.from("%PDF-1.7\nsynthetic receipt only\n%%EOF");
const hash = createHash("sha256").update(bytes).digest("hex");
const actor = { id: 41, role: "user", name: "Synthetic Handler" };
const receipt = (id: string) => ({ id, filename: `${id}.pdf`, sha256: hash, size: bytes.length, pages: 2 });
const input = { documents: ["parts", "estimate"].map(id => ({ id, filename: `${id}.pdf`, base64: bytes.toString("base64") })), settings: { ...defaultEstimateHeaderSettings } };
const result = { files: input.documents.map(document => ({ ...receipt(document.id), filename: `${document.id} - Whip.pdf`, base64: document.base64 })), report: { originals: input.documents.map(document => receipt(document.id)), removed: ["reviewed header"], numericVerified: true as const, photosVerified: true as const, protectedVerified: true as const } };
const request = { input, reviewed: true as const, expectedHashes: { parts: hash, estimate: hash } };
const storageKey = (key: string) => key.replace(/\.pdf$/, `_${randomUUID().replace(/-/g, "").slice(0, 8)}.pdf`);
const withoutSuffix = (key: string) => key.replace(/_[a-f0-9]{8}(?=\.pdf$)/, "");
const foreignRun = (key: string) => key.replace(/\/41\/[^/]+\//, "/41/00000000-0000-4000-8000-000000000000/");
const corruptKeys: Array<[string, "files" | "originals", (key: string) => string]> = [
  ["owner", "files", key => key.replace("/41/", "/42/")],
  ["run", "files", foreignRun],
  ["source-run", "originals", foreignRun],
  ["original-index", "originals", key => key.replace("original-0", "original-1")],
  ["original-role", "originals", key => key.replace("original-0", "output-0")],
  ["output-role", "files", key => key.replace("output-0", "original-0")],
  ["output-index", "files", key => key.replace("output-0", "output-1")],
  ["leading-zero-index", "files", key => key.replace("output-0", "output-00")],
  ["unknown-index", "files", key => key.replace("output-0", "output-6")],
  ["traversal", "files", key => key.replace("/output-0_", "/../output-0_")],
  ["encoded-traversal", "files", key => key.replace("/output-0_", "/%2e%2e/output-0_")],
  ["backslash", "files", key => key.replace("/output-0_", "/..\\output-0_")],
  ["short-suffix", "files", key => withoutSuffix(key).replace(".pdf", "_1234567.pdf")],
  ["long-suffix", "files", key => withoutSuffix(key).replace(".pdf", "_123456789.pdf")],
  ["nonhex-suffix", "files", key => withoutSuffix(key).replace(".pdf", "_abcdefgz.pdf")],
  ["uppercase-suffix", "files", key => withoutSuffix(key).replace(".pdf", "_ABCDEF12.pdf")],
  ["double-suffix", "files", key => key.replace(".pdf", "_1234abcd.pdf")],
  ["trailing-path", "files", key => key + "/other.pdf"],
  ["trailing-newline", "files", key => key + "\n"],
];
function setup() {
  const rows: PdfHeaderSwapRow[] = [], stored = new Map<string, Buffer>();
  const deps: PdfHeaderSwapFileDependencies = {
    transform: vi.fn(async () => structuredClone(result)),
    put: vi.fn(async (requestedKey, body) => { const key = storageKey(requestedKey); stored.set(key, Buffer.from(body as Buffer)); return { key, url: `/manus-storage/${key}` }; }),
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
    const record = rows[0].formData as SavedPdfHeaderSwap;
    const putKeys = record.originals.flatMap((original, index) => [original.storageKey, record.files[index].storageKey]);
    expect(putKeys).toEqual([...stored.keys()]); expect(putKeys.every(key => /_[a-f0-9]{8}\.pdf$/.test(key))).toBe(true);
    expect(vi.mocked(deps.put).mock.calls.map(([key]) => key)).toEqual(putKeys.map(withoutSuffix));
    const list = await service.list(actor); expect(list[0].files.map(file => file.id)).toEqual(["parts", "estimate"]); expect(JSON.stringify(list)).not.toContain("storageKey"); expect(deps.sign).not.toHaveBeenCalled();
    const opened = await service.open(actor, 1); expect(opened.originals).toHaveLength(2); expect(deps.sign).toHaveBeenCalledTimes(4);
    const keys = [...record.originals, ...record.files].map(file => file.storageKey);
    expect(vi.mocked(deps.sign).mock.calls.map(([key]) => key)).toEqual(keys);
    expect([...opened.originals, ...opened.files].map(file => file.url)).toEqual(keys.map(key => `https://storage.example.invalid/${key}`));
  });
  it.each(["suffixed", "unsuffixed", "mixed"])("lists and opens historical v2 %s keys without rewriting them", async layout => {
    const s = setup(); await s.service.save(actor, request);
    const record = s.rows[0].formData as SavedPdfHeaderSwap;
    [...record.originals, ...record.files].forEach((file, index) => { if (layout === "unsuffixed" || (layout === "mixed" && index % 2 === 0)) file.storageKey = withoutSuffix(file.storageKey); });
    const before = structuredClone(record), keys = [...record.originals, ...record.files].map(file => file.storageKey);
    expect(await s.service.list(actor)).toHaveLength(1); expect(s.deps.sign).not.toHaveBeenCalled();
    await s.service.open(actor, 1); expect(vi.mocked(s.deps.sign).mock.calls.map(([key]) => key)).toEqual(keys); expect(record).toEqual(before);
  });
  it.each(corruptKeys)("rejects saved %s keys on list and open before any capability", async (_kind, group, corrupt) => {
    const s = setup(); await s.service.save(actor, request);
    const record = s.rows[0].formData as SavedPdfHeaderSwap;
    record[group][0].storageKey = corrupt(record[group][0].storageKey);
    await expect(s.service.list(actor)).rejects.toThrow(/receipt/); await expect(s.service.open(actor, 1)).rejects.toThrow(/receipt/); expect(s.deps.sign).not.toHaveBeenCalled();
  });
  it.each(corruptKeys)("rejects an invalid %s storage return without indexing", async (_kind, group, corrupt) => {
    const s = setup(), target = group === "originals" ? "original-0.pdf" : "output-0.pdf";
    vi.mocked(s.deps.put).mockImplementation(async key => { const storedKey = storageKey(key); return { key: key.endsWith(target) ? corrupt(storedKey) : storedKey, url: "ignored" }; });
    await expect(s.service.save(actor, request)).rejects.toThrow(/receipt/); expect(s.deps.insert).not.toHaveBeenCalled(); expect(s.rows).toHaveLength(0);
  });
  it("rejects a storage implementation redirecting the entire run to another valid prefix", async () => {
    const s = setup(); vi.mocked(s.deps.put).mockImplementation(async key => ({ key: foreignRun(storageKey(key)), url: "ignored" }));
    await expect(s.service.save(actor, request)).rejects.toThrow(/receipt/); expect(s.deps.insert).not.toHaveBeenCalled();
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
    const s = setup(); vi.mocked(s.deps.put).mockImplementationOnce(async key => ({ key: storageKey(key), url: key })).mockRejectedValueOnce(new Error("storage unavailable"));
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

describe("Flexible customer receipt version three storage", () => {
  const details = { sourceSha256: hash, reviewed: true as const, values: { customerName: "Reviewed Name" } };
  const naming = { sourceSha256: hash, reviewed: true as const, lastName: "Smith", vin: "1HGCM82633A004352" };
  function customerRun() {
    const req = { ...structuredClone(request), input: { ...structuredClone(input), documents: [{ ...input.documents[0], customerDetails: details, naming }, input.documents[1]] } };
    const output = { ...structuredClone(result), files: [{ ...result.files[0], filename: "Smith_3A004352 - parts - Whip.pdf", pages: 3 }, structuredClone(result.files[1])], report: { ...structuredClone(result.report), customerDetails: [{ id: "parts", sourceSha256: hash, addedPages: 1 as const, fields: [{ name: "customerName" as const, value: "Reviewed Name", placement: "details-page" as const, page: 3 }], naming: { lastName: "Smith", vin8: "3A004352" } }, { id: "estimate", sourceSha256: hash, addedPages: 0 as const, fields: [] }] } };
    return { req, output };
  }
  it("writes only minimal approved receipt values in version3, preserves historical2 and excludes classic1/4", async () => {
    const s = setup(), { req, output } = customerRun();
    vi.mocked(s.deps.transform).mockResolvedValueOnce(output);
    await s.service.save(actor, req); await s.service.save(actor, request);
    expect((s.rows[0].formData as SavedPdfHeaderSwap).version).toBe(3);
    expect((s.rows[1].formData as SavedPdfHeaderSwap).version).toBe(2);
    const raw = JSON.stringify(s.rows[0].formData);
    expect(raw).toContain("Reviewed Name"); expect(raw).not.toContain('"values"'); expect(raw).not.toContain('"base64"'); expect(raw).not.toContain('"reviewed"'); expect(raw).not.toContain('"customerFields"');
    for (const version of [1, 4, 99]) s.rows.push({ ...s.rows[0], id: 10 + version, formData: { version } });
    expect((await s.service.list(actor)).map(row => row.version)).toEqual([3, 2]);
    const opened = await s.service.open(actor, 1); expect(opened.version).toBe(3); expect("customerDetails" in opened.report && opened.report.customerDetails[0].fields[0].value).toBe("Reviewed Name");
  });
  it.each(["suffixed", "unsuffixed", "mixed"])("lists and opens v3 %s storage keys", async layout => {
    const s = setup(), { req, output } = customerRun(); vi.mocked(s.deps.transform).mockResolvedValueOnce(output); await s.service.save(actor, req);
    const record = s.rows[0].formData as SavedPdfHeaderSwap;
    [...record.originals, ...record.files].forEach((file, index) => { if (layout === "unsuffixed" || (layout === "mixed" && index % 2 === 0)) file.storageKey = withoutSuffix(file.storageKey); });
    expect((await s.service.list(actor))[0].version).toBe(3); expect(s.deps.sign).not.toHaveBeenCalled();
    const keys = [...record.originals, ...record.files].map(file => file.storageKey);
    expect((await s.service.open(actor, 1)).version).toBe(3); expect(vi.mocked(s.deps.sign).mock.calls.map(([key]) => key)).toEqual(keys);
  });
  it.each(["missing", "omitted-document", "sourcehash", "fieldvalue", "unknown-field", "page", "added", "naming", "filename", "pages", "sourcebytes"])("rejects forged %s before ANY storage or index", async kind => {
    const s = setup(), run = customerRun(); const output: any = run.output, req: any = run.req;
    if (kind === "missing") delete output.report.customerDetails;
    if (kind === "omitted-document") output.report.customerDetails.pop();
    if (kind === "sourcehash") output.report.customerDetails[0].sourceSha256 = "b".repeat(64);
    if (kind === "fieldvalue") output.report.customerDetails[0].fields[0].value = "Forged Name";
    if (kind === "unknown-field") output.report.customerDetails[0].fields[0].name = "policy";
    if (kind === "page") output.report.customerDetails[0].fields[0].page = 4;
    if (kind === "added") output.report.customerDetails[0].addedPages = 0;
    if (kind === "naming") output.report.customerDetails[0].naming.vin8 = "12345678";
    if (kind === "filename") output.files[0].filename = "Forged.pdf";
    if (kind === "pages") output.files[0].pages = 2;
    if (kind === "sourcebytes") req.input.documents[0].base64 = Buffer.from("%PDF-1.7\nchanged\n%%EOF").toString("base64");
    vi.mocked(s.deps.transform).mockResolvedValueOnce(output);
    await expect(s.service.save(actor, req)).rejects.toThrow(); expect(s.deps.put).not.toHaveBeenCalled(); expect(s.deps.insert).not.toHaveBeenCalled();
  });
  it.each(["sourcehash", "fields", "page", "added", "naming", "filename", "new-in-historical", "old-in-new", "extra-pii"])("rejects %s saved metadata before ANY signed URL", async kind => {
    const s = setup(), { req, output } = customerRun(); vi.mocked(s.deps.transform).mockResolvedValueOnce(output); await s.service.save(actor, req);
    const record: any = s.rows[0].formData;
    if (kind === "sourcehash") record.report.customerDetails[0].sourceSha256 = "a".repeat(64);
    if (kind === "fields") record.report.customerDetails[0].fields.push(record.report.customerDetails[0].fields[0]);
    if (kind === "page") record.report.customerDetails[0].fields[0].page = 4;
    if (kind === "added") record.report.customerDetails[0].addedPages = 0;
    if (kind === "naming") record.report.customerDetails[0].naming.lastName = "Other";
    if (kind === "filename") record.files[0].filename = "Forged.pdf";
    if (kind === "new-in-historical") record.version = 2;
    if (kind === "old-in-new") delete record.report.customerDetails;
    if (kind === "extra-pii") record.customerFields = { customerName: "Extracted PII" };
    await expect(s.service.open(actor, 1)).rejects.toThrow(/receipt|links|order/); expect(s.deps.sign).not.toHaveBeenCalled();
  });
  it("wipes every passed buffer after successful save and failed private put", async () => {
    for (const fail of [false, true]) {
      const s = setup(), buffers: Buffer[] = []; let calls = 0;
      vi.mocked(s.deps.put).mockImplementation(async (requestedKey, body) => { buffers.push(body as Buffer); if (fail && ++calls === 2) throw new Error("storage failed"); const key = storageKey(requestedKey); return { key, url: key }; });
      if (fail) await expect(s.service.save(actor, request)).rejects.toThrow(/storage/); else await s.service.save(actor, request);
      expect(buffers.length).toBe(fail ? 2 : 4); expect(buffers.every(buffer => buffer.every(byte => byte === 0))).toBe(true);
    }
  });
});
