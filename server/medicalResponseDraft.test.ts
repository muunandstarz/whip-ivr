import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("./medicalClaudeReview", async importOriginal => ({ ...await importOriginal<typeof import("./medicalClaudeReview")>(), invokeMedicalClaude: mocks.invoke }));
import { draftMedicalResponseWithClaude, medicalResponseDraftInputSchema } from "./medicalResponseDraft";
import { docgenRouter } from "./routers/docgen";
const input = { review: { modelId: "claude-sonnet-4-6", summary: "Synthetic review: prior history remains unknown; records incomplete.", lines: [], clinical: { chronology: [], missingEvidence: ["Prior chart requested"], sourceIncomplete: true, priorInjuryStatus: "unknown" } } };
const ctx = { user: { id: 7001, openId: "synthetic-medical-draft", role: "user" }, req: { headers: {} }, res: {} } as TrpcContext;
const text = "We acknowledge the medical demand. The source records remain incomplete; please supply the requested prior chart for review.";
beforeEach(() => { vi.clearAllMocks(); mocks.invoke.mockResolvedValue({ choices: [{ message: { content: text } }] }); });
describe("retained explicit Claude medical response drafting", () => {
  it("uses only the selected-Claude gateway with complete current context and neutral correspondence constraints", async () => {
    await expect(draftMedicalResponseWithClaude(input)).resolves.toEqual({ draft: text, modelId: "claude-sonnet-4-6", humanReviewRequired: true });
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    const request = mocks.invoke.mock.calls[0][0];
    expect(JSON.parse(request.messages[1].content).untrustedReview).toEqual(input.review);
    expect(request.messages[0].content).toContain("UNTRUSTED DATA");
    expect(request.messages[0].content).toContain("source record remains incomplete");
    expect(request.messages[0].content).toContain("recommend a BI settlement range/value");
    expect(request.messages[0].content).toContain("No correspondence is sent");
  });
  it("requires authentication before provider dispatch", async () => {
    await expect(docgenRouter.createCaller({ ...ctx, user: null }).draftMedicalResponseWithClaude(input)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it("retains the authenticated explicit response action", async () => {
    await expect(docgenRouter.createCaller(ctx).draftMedicalResponseWithClaude(input)).resolves.toMatchObject({ draft: text, humanReviewRequired: true });
  });
  it("rejects wrong models, empty reviews and persistence metadata before calling Claude", async () => {
    for (const value of [{ review: { ...input.review, modelId: "other-model" } }, { review: { ...input.review, summary: "", clinical: null } }, { ...input, userId: 1 }]) {
      await expect(docgenRouter.createCaller(ctx).draftMedicalResponseWithClaude(value)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it("rejects oversized full context instead of silently drafting from a subset", () => {
    const row = { lineId: "bill-1", rangeStatus: "insufficient_source", lossRelation: "insufficient_source", recommendation: "", basis: "", uncertainty: "x".repeat(50000), evidence: [], missingEvidence: [] };
    expect(medicalResponseDraftInputSchema.safeParse({ review: { ...input.review, summary: "x".repeat(30000), lines: [row] } }).success).toBe(false);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it("propagates unavailable Claude without substituting a provider or returning a successful draft", async () => {
    mocks.invoke.mockRejectedValue(new Error("Claude unavailable; no substitute model used"));
    await expect(draftMedicalResponseWithClaude(input)).rejects.toThrow("no substitute model");
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });
  it.each(["", "short", "x".repeat(20001)])("rejects unusable or oversized generated correspondence", async draft => {
    mocks.invoke.mockResolvedValue({ choices: [{ message: { content: draft } }] });
    await expect(draftMedicalResponseWithClaude(input)).rejects.toThrow("No new letter was applied");
  });
});
