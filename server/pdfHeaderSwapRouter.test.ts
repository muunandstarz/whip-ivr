import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ analyze: vi.fn(), transform: vi.fn(), save: vi.fn(), list: vi.fn(), open: vi.fn(), claimsAccess: true }));
vi.mock("./pdfHeaderSwap", () => ({ analyzePdfHeaders: m.analyze, transformPdfHeaders: m.transform }));
vi.mock("./pdfHeaderSwapFiles", () => ({ pdfHeaderSwapFilesService: { save: m.save, list: m.list, open: m.open } }));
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
