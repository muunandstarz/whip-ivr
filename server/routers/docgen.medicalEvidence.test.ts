import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "../_core/context";
import type { MedicalEvidencePacket } from "../../shared/medicalEvidence";
import { medicalDemandReviewInputSchema, medicalUploadContextSchema } from "../medicalDemandInput";

const mocks = vi.hoisted(() => ({ pip: vi.fn(), bi: vi.fn(), generic: vi.fn() }));
vi.mock("../medicalClaudeReview", async importOriginal => ({ ...await importOriginal<typeof import("../medicalClaudeReview")>(), reviewPipWithClaude: mocks.pip, reviewBiWithClaude: mocks.bi, invokeMedicalClaude: mocks.generic }));
import { docgenRouter } from "./docgen";

const ctx = { user: { id: 7001, openId: "synthetic-medical", role: "user", name: "Synthetic Reviewer" }, req: { headers: {} }, res: {} } as TrpcContext;
const packet: MedicalEvidencePacket = {
  version: 1, packetId: "synthetic-packet",
  pages: [{ fileId: "clinical", fileName: "fictional-history.pdf", page: 1, text: "Synthetic reported neck pain. Prior injury history not supplied.", method: "embedded_and_visual", status: "read", issues: [] }],
  coverage: [{ fileId: "clinical", fileName: "fictional-history.pdf", totalPages: 1, status: "processed", issues: [] }],
  identities: [], issues: [], humanReviewRequired: true,
};
const line = { id: "bill-1", provider: "Fictional Care", providerType: "medical" as const, dos: "2026-12-01", pos: "11", cpt: "99213", modifier: "", units: 1, billed: 200, dxPointer: "", description: "Synthetic office visit" };
const common = { state: "MD", injuryDescription: "", mechanism: "", factsOfLoss: "", lines: [line], evidence: [] };
const pip = { ...common, locality: "01", pipLimit: 2500, pipUsed: 0, emcStatus: "unknown" as const, cobStatus: "none" as const };
const result = { modelId: "synthetic-claude-only", mode: "BI", lines: [], clinical: null, summary: "Synthetic test only", humanReviewRequired: true, causationReviewRequired: true, sourceIncomplete: false };

beforeEach(() => { vi.clearAllMocks(); mocks.pip.mockResolvedValue({ ...result, mode: "PIP" }); mocks.bi.mockResolvedValue(result); });
describe("protected full-source medical review contract", () => {
  it("rejects anonymous review before any provider dispatch", async () => {
    await expect(docgenRouter.createCaller({ ...ctx, user: null }).reviewPipWithClaude(pip)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(mocks.pip).not.toHaveBeenCalled(); expect(mocks.bi).not.toHaveBeenCalled();
  });
  it("preserves default PIP dispatch, full source pages and every service description", async () => {
    await docgenRouter.createCaller(ctx).reviewPipWithClaude({ ...pip, demandEvidence: packet });
    expect(mocks.pip).toHaveBeenCalledWith(expect.objectContaining({ mode: "PIP", state: "MD", demandEvidence: packet, lines: [line], pipLimit: 2500 }));
    expect(mocks.bi).not.toHaveBeenCalled(); expect(mocks.generic).not.toHaveBeenCalled();
  });
  it("allows clinical-only BI in any bounded jurisdiction without PIP benefit inputs", async () => {
    await expect(docgenRouter.createCaller(ctx).reviewPipWithClaude({ ...common, mode: "BI", state: "Virginia", lines: [], demandEvidence: packet })).resolves.toEqual(result);
    expect(mocks.bi).toHaveBeenCalledWith(expect.objectContaining({ mode: "BI", state: "Virginia", lines: [], demandEvidence: packet }));
    expect(mocks.pip).not.toHaveBeenCalled(); expect(mocks.generic).not.toHaveBeenCalled();
  });
  it("retains original negative credit rows for explicit advisory reconciliation", async () => {
    const credit = { ...line, billed: -50, description: "Source credit/reversal; reconcile to original charge" };
    await docgenRouter.createCaller(ctx).reviewPipWithClaude({ ...common, mode: "BI", state: "VA", lines: [credit] });
    expect(mocks.bi).toHaveBeenCalledWith(expect.objectContaining({ lines: [credit] }));
    await docgenRouter.createCaller(ctx).reviewPipWithClaude({ ...pip, lines: [credit] });
    expect(mocks.pip).toHaveBeenCalledWith(expect.objectContaining({ lines: [credit] }));
  });
  it("rejects clinical-only BI without actual source pages", async () => {
    for (const demandEvidence of [undefined, { ...packet, pages: [] }]) {
      await expect(docgenRouter.createCaller(ctx).reviewPipWithClaude({ ...common, mode: "BI", lines: [], demandEvidence })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(mocks.bi).not.toHaveBeenCalled();
  });
  it("requires supported PIP state, bill lines and actual calculation inputs", async () => {
    for (const input of [{ ...pip, state: "VA" }, { ...pip, lines: [], demandEvidence: packet }, common, { ...pip, pipLimit: undefined }, { ...pip, pipLimit: -1 }]) {
      await expect(docgenRouter.createCaller(ctx).reviewPipWithClaude(input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(mocks.pip).not.toHaveBeenCalled();
  });
  it("retains original file/page citations and rejects duplicate lines or foreign evidence", async () => {
    const citation = { fileId: "clinical", fileName: "fictional-history.pdf", page: 1, quote: "Synthetic reported neck pain." };
    const evidence = [{ lineId: line.id, source: "fictional-history.pdf page 1", quote: citation.quote, citation }];
    await docgenRouter.createCaller(ctx).reviewPipWithClaude({ ...pip, evidence, demandEvidence: packet });
    expect(mocks.pip).toHaveBeenCalledWith(expect.objectContaining({ evidence }));
    expect(medicalDemandReviewInputSchema.safeParse({ ...pip, lines: [line, line] }).success).toBe(false);
    expect(medicalDemandReviewInputSchema.safeParse({ ...pip, evidence: [{ ...evidence[0], lineId: "other-line" }] }).success).toBe(false);
  });
  it("bounds full inputs and rejects unsupported extra request metadata", () => {
    for (const input of [{ ...pip, state: "x".repeat(61) }, { ...pip, injuryDescription: "x".repeat(10001) }, { ...pip, lines: Array.from({ length: 1001 }, (_, i) => ({ ...line, id: String(i) })) }, { ...pip, userId: 1 }, { ...pip, demandEvidence: { ...packet, pages: [{ ...packet.pages[0], text: "x".repeat(250001) }] } }]) {
      expect(medicalDemandReviewInputSchema.safeParse(input).success).toBe(false);
    }
  });
  it("keeps compatibility CPT advice behind the selected-Claude gateway", async () => {
    mocks.generic.mockResolvedValue({ choices: [{ message: { content: "Synthetic source-limited CPT review; benchmark unknown." } }] });
    await expect(docgenRouter.createCaller(ctx).reviewCPTCodes({ billText: "Synthetic source: office visit 99213 charge $200", state: "MD" })).resolves.toEqual({ analysis: "Synthetic source-limited CPT review; benchmark unknown." });
    expect(mocks.generic).toHaveBeenCalledTimes(1);
    expect(mocks.generic.mock.calls[0][0].messages[0].content).toContain("No licensed fee benchmark is supplied");
    expect(mocks.pip).not.toHaveBeenCalled(); expect(mocks.bi).not.toHaveBeenCalled();
  });
  it("keeps PIP transcription restricted but accepts named BI jurisdictions", () => {
    expect(medicalUploadContextSchema.parse({ state: "MD" })).toEqual({ state: "MD", mode: "PIP" });
    expect(medicalUploadContextSchema.safeParse({ state: "VA" }).success).toBe(false);
    expect(medicalUploadContextSchema.parse({ mode: "BI", state: "Virginia" })).toEqual({ mode: "BI", state: "Virginia" });
    expect(medicalUploadContextSchema.safeParse({ mode: "BI", state: "" }).success).toBe(false);
    expect(medicalUploadContextSchema.safeParse({ mode: "BI", state: "x".repeat(61) }).success).toBe(false);
  });
});
