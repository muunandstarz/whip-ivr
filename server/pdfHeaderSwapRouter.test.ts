import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ analyze: vi.fn(), transform: vi.fn(), save: vi.fn(), list: vi.fn(), open: vi.fn(), classicTransform: vi.fn(), classicSave: vi.fn(), claimsAccess: true }));
vi.mock("./pdfHeaderSwap", () => ({ analyzePdfHeaders: m.analyze, transformPdfHeaders: m.transform }));
vi.mock("./pdfHeaderSwapFiles", () => ({ pdfHeaderSwapFilesService: { save: m.save, list: m.list, open: m.open } }));
vi.mock("./estimateHeaderSwap", () => ({ transformEstimateHeaders: m.classicTransform }));
vi.mock("./estimateHeaderSwapFiles", () => ({ headerSwapFilesService: { save: m.classicSave } }));
vi.mock("./db", () => ({ getDb: vi.fn(async () => ({ select: () => ({ from: (table: unknown) => {
  expect(table).toBe(avowWorkspaceMembers);
  return { where: () => ({ limit: async () => [{ claimsAccess: m.claimsAccess, role: "none", active: true }] }) };
} }) })) }));
import { docgenRouter } from "./routers/docgen";
import { avowWorkspaceMembers } from "../drizzle/avowWorkspaceSchema";
import { defaultEstimateHeaderSettings } from "../shared/estimateHeaderSwap";
import type { TrpcContext } from "./_core/context";
const user = { id: 42, name: "Synthetic Claims handler", role: "user" };
const ctx = { user, req: {}, res: {} } as TrpcContext;
const input = { documents: [{ id: "parts", filename: "Parts List.pdf", base64: Buffer.from("%PDF-1.7\nfixture\n%%EOF").toString("base64") }], settings: { ...defaultEstimateHeaderSettings } };
const saveInput = { input, reviewed: true as const, expectedHashes: { parts: "a".repeat(64) } };
beforeEach(() => { vi.clearAllMocks(); m.claimsAccess = true; m.analyze.mockResolvedValue({ documents: [] }); m.transform.mockResolvedValue({ files: [] }); m.save.mockResolvedValue({ id: 9, status: "saved_to_claims_desk" }); m.list.mockResolvedValue([]); m.open.mockResolvedValue({ id: 9 }); });
describe("Protected flexible PDF Header Swap endpoints", () => {
  it.each(["anonymous", "company"])("excludes %s sessions before processing, storage or signing", async kind => {
    const context = { ...ctx, user: null, ...(kind === "company" ? { workspaceUser: { ...user, avowGoogleVerified: true } } : {}) } as unknown as TrpcContext;
    const caller = docgenRouter.createCaller(context);
    for (const action of [() => caller.inspectPdfHeaders(input), () => caller.swapPdfHeaders(input), () => caller.savePdfHeaderSwap(saveInput), () => caller.savedPdfHeaderSwaps(), () => caller.openPdfHeaderSwap({ id: 9 })]) await expect(action()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    for (const fn of [m.analyze, m.transform, m.save, m.list, m.open]) expect(fn).not.toHaveBeenCalled();
  });
  it("retains the native Claims membership gate", async () => {
    m.claimsAccess = false; const caller = docgenRouter.createCaller(ctx);
    await expect(caller.inspectPdfHeaders(input)).rejects.toMatchObject({ code: "FORBIDDEN" }); await expect(caller.savedPdfHeaderSwaps()).rejects.toMatchObject({ code: "FORBIDDEN" }); expect(m.analyze).not.toHaveBeenCalled(); expect(m.list).not.toHaveBeenCalled();
  });
  it("passes exact validated ordered input to pure analyze/transform and actor only to owner services", async () => {
    const caller = docgenRouter.createCaller(ctx);
    await caller.inspectPdfHeaders(input); await caller.swapPdfHeaders(input); await caller.savePdfHeaderSwap(saveInput); await caller.savedPdfHeaderSwaps(); await caller.openPdfHeaderSwap({ id: 9 });
    expect(m.analyze).toHaveBeenCalledWith(input); expect(m.transform).toHaveBeenCalledWith(input); expect(m.save).toHaveBeenCalledWith(user, saveInput); expect(m.list).toHaveBeenCalledWith(user); expect(m.open).toHaveBeenCalledWith(user, 9);
  });
  it.each(["no-documents", "duplicate-id", "unknown-field", "unreviewed"])("rejects %s input before native processing or storage", async kind => {
    const caller = docgenRouter.createCaller(ctx); let value: any = structuredClone(input);
    if (kind === "no-documents") value.documents = [];
    if (kind === "duplicate-id") value.documents.push(value.documents[0]);
    if (kind === "unknown-field") value.claimNumber = "do-not-invent";
    if (kind === "unreviewed") await expect(caller.savePdfHeaderSwap({ ...saveInput, reviewed: false } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    else await expect(caller.swapPdfHeaders(value)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(m.transform).not.toHaveBeenCalled(); expect(m.save).not.toHaveBeenCalled();
  });
  it.each([0, -1, 1.2])("rejects invalid saved record ID %s before signing", async id => { await expect(docgenRouter.createCaller(ctx).openPdfHeaderSwap({ id })).rejects.toMatchObject({ code: "BAD_REQUEST" }); expect(m.open).not.toHaveBeenCalled(); });
});

describe("Protected reviewed customer protocol passthrough", () => {
  const details = { sourceSha256: "a".repeat(64), reviewed: true as const, values: { customerName: "Approved Person", customerPhone: "555-0100" } };
  const naming = { sourceSha256: "a".repeat(64), reviewed: true as const, lastName: "Smith", vin: "1HGCM82633A004352" };
  it("passes exact customer values/hash/review to analyze, transform and save with no generic draft write", async () => {
    const caller = docgenRouter.createCaller(ctx);
    const flexible = { ...input, documents: [{ ...input.documents[0], customerDetails: details, naming }] };
    await caller.inspectPdfHeaders(flexible); await caller.swapPdfHeaders(flexible); await caller.savePdfHeaderSwap({ ...saveInput, input: flexible });
    expect(m.analyze).toHaveBeenCalledWith(flexible); expect(m.transform).toHaveBeenCalledWith(flexible); expect(m.save).toHaveBeenCalledWith(user, { ...saveInput, input: flexible });
    const classic = { estimate: input.documents[0], imageReport: input.documents[0], customerDetails: { estimate: details }, naming: { imageReport: naming }, settings: input.settings };
    const cleanClassic = { ...classic, estimate: { filename: classic.estimate.filename, base64: classic.estimate.base64 }, imageReport: { filename: classic.imageReport.filename, base64: classic.imageReport.base64 } };
    await caller.swapEstimateHeaders(cleanClassic);
    const save = { input: cleanClassic, reviewed: true as const, expectedHashes: { estimate: "a".repeat(64), imageReport: "b".repeat(64) } };
    await caller.saveEstimateHeaderSwap(save);
    expect(m.classicTransform).toHaveBeenCalledWith(cleanClassic); expect(m.classicSave).toHaveBeenCalledWith(user, save);
  });
  it.each(["unreviewed", "bad-hash", "empty-values", "unknown-key", "nonascii", "phone-length", "bad-vin", "empty-safe-name"])("rejects %s before native/service invocation", async kind => {
    const caller = docgenRouter.createCaller(ctx), customerDetails: any = structuredClone(details), name: any = structuredClone(naming);
    if (kind === "unreviewed") customerDetails.reviewed = false;
    if (kind === "bad-hash") customerDetails.sourceSha256 = "bad";
    if (kind === "empty-values") customerDetails.values = { customerName: " " };
    if (kind === "unknown-key") customerDetails.values.policy = "123";
    if (kind === "nonascii") customerDetails.values.customerName = "Jos\u00e9";
    if (kind === "phone-length") customerDetails.values.customerPhone = "5".repeat(41);
    if (kind === "bad-vin") name.vin = "1234567I";
    if (kind === "empty-safe-name") name.lastName = "._- /";
    const flexible = { ...input, documents: [{ ...input.documents[0], customerDetails, naming: name }] };
    await expect(caller.swapPdfHeaders(flexible)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const classic = { estimate: { filename: input.documents[0].filename, base64: input.documents[0].base64 }, imageReport: { filename: input.documents[0].filename, base64: input.documents[0].base64 }, customerDetails: { estimate: customerDetails }, naming: { imageReport: name } };
    await expect(caller.swapEstimateHeaders(classic)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(m.transform).not.toHaveBeenCalled(); expect(m.classicTransform).not.toHaveBeenCalled(); expect(m.save).not.toHaveBeenCalled(); expect(m.classicSave).not.toHaveBeenCalled();
  });
});
