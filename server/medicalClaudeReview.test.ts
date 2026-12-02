import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  invokeLLM: vi.fn(),
  listLLMModels: vi.fn(),
}));
vi.mock("./_core/llm", () => mocks);
import {
  MEDICAL_CLAUDE_MODEL,
  reviewPipWithClaude,
} from "./medicalClaudeReview";
const line = {
  id: "synthetic-line-1",
  provider: "Synthetic Care",
  providerType: "medical" as const,
  dos: "2026-11-01",
  pos: "11",
  cpt: "99213",
  modifier: "",
  units: 1,
  billed: 200,
  dxPointer: "1",
};
const input = {
  state: "PA" as const,
  locality: "01",
  pipLimit: 5000,
  pipUsed: 0,
  dateOfLoss: "2026-10-30",
  emcStatus: "yes" as const,
  cobStatus: "none" as const,
  lines: [line],
  injuryDescription: "Synthetic record states neck strain.",
  mechanism: "Synthetic reported rear impact.",
  factsOfLoss: "Synthetic facts only",
  evidence: [
    {
      lineId: line.id,
      source: "synthetic.pdf page 1",
      quote: "99213 charge $200; neck strain documented",
    },
  ],
};
const advice = {
  lines: [
    {
      lineId: line.id,
      rangeStatus: "out_of_range",
      lossRelation: "supported",
      recommendation:
        "Human review of the supplied cap and records is required; do not automatically deny.",
      basis: "The supplied PA reference cap is lower than the source charge.",
      uncertainty: "No independent clinical causation determination.",
      evidence: ["99213 charge $200"],
      missingEvidence: ["Verify clinical records and claim coverage"],
    },
  ],
  summary: "Synthetic advisory result only.",
};
const response = (value: unknown, model = MEDICAL_CLAUDE_MODEL) => ({
  model,
  choices: [
    { message: { content: JSON.stringify(value) }, finish_reason: "stop" },
  ],
});
beforeEach(() => {
  mocks.invokeLLM.mockReset();
  mocks.listLLMModels
    .mockReset()
    .mockResolvedValue({ data: [{ id: MEDICAL_CLAUDE_MODEL }] });
});
describe("Claude medical advice actual mocked provider contract", () => {
  it("explicitly uses catalog-gated Claude with source-based per-line reference calculations, not payment inference", async () => {
    mocks.invokeLLM.mockResolvedValue(response(advice));
    const result = await reviewPipWithClaude(input);
    expect(result.modelId).toBe(MEDICAL_CLAUDE_MODEL);
    expect(result.humanReviewRequired).toBe(true);
    expect(result.lines[0].rangeStatus).toBe("out_of_range");
    const call = mocks.invokeLLM.mock.calls[0][0];
    expect(call).toMatchObject({
      model: MEDICAL_CLAUDE_MODEL,
      maxTokens: 4000,
      thinking: { type: "enabled", budget_tokens: 1024 },
      outputSchema: { name: "medical_pip_claude_advice", strict: true },
    });
    const evidence = JSON.parse(call.messages[1].content);
    expect(evidence.lines[0]).toMatchObject({
      billed: 200,
      scheduleCap: 99.44,
      allowed: 99.44,
      referenceBasis: "75 Pa.C.S. § 1797",
    });
    expect(input.pipUsed).toBe(0);
    expect(call.messages[0].content).toContain("not verified payments");
  });
  it("fails closed when Claude is missing, retired or substitutes a model", async () => {
    mocks.listLLMModels.mockResolvedValueOnce({ data: [] });
    await expect(reviewPipWithClaude(input)).rejects.toThrow(
      "No substitute model"
    );
    expect(mocks.invokeLLM).not.toHaveBeenCalled();
    mocks.listLLMModels.mockResolvedValueOnce({
      data: [{ id: MEDICAL_CLAUDE_MODEL, description: "Retired" }],
    });
    await expect(reviewPipWithClaude(input)).rejects.toThrow(
      "No substitute model"
    );
    mocks.invokeLLM.mockResolvedValueOnce(
      response(advice, "synthetic-other-model")
    );
    await expect(reviewPipWithClaude(input)).rejects.toThrow(
      "requested Claude model"
    );
  });
  it("does not allow range or causation certainty without source or validated benchmark", async () => {
    mocks.invokeLLM.mockResolvedValue(response(advice));
    const noEvidence = await reviewPipWithClaude({ ...input, evidence: [] });
    expect(noEvidence.lines[0]).toMatchObject({
      rangeStatus: "insufficient_source",
      lossRelation: "insufficient_source",
      evidence: [],
    });
    const unknown = await reviewPipWithClaude({
      ...input,
      lines: [{ ...line, cpt: "UNLISTED" }],
    });
    expect(unknown.lines[0].rangeStatus).toBe("benchmark_unknown");
    const noMechanism = await reviewPipWithClaude({ ...input, mechanism: "" });
    expect(noMechanism.lines[0].lossRelation).toBe("insufficient_source");
  });
  it("rejects fabricated source evidence, mismatched lines, malformed and truncated content", async () => {
    mocks.invokeLLM.mockResolvedValueOnce(
      response({
        ...advice,
        lines: [{ ...advice.lines[0], evidence: ["Fabricated source quote"] }],
      })
    );
    await expect(reviewPipWithClaude(input)).rejects.toThrow(
      "unverified evidence quote"
    );
    mocks.invokeLLM.mockResolvedValueOnce(
      response({ ...advice, lines: [{ ...advice.lines[0], lineId: "wrong" }] })
    );
    await expect(reviewPipWithClaude(input)).rejects.toThrow(
      "did not reconcile"
    );
    mocks.invokeLLM.mockResolvedValueOnce(response({ lines: [] }));
    await expect(reviewPipWithClaude(input)).rejects.toThrow(
      "unusable medical advice"
    );
    mocks.invokeLLM.mockResolvedValueOnce({
      ...response(advice),
      choices: [
        {
          message: { content: JSON.stringify(advice) },
          finish_reason: "length",
        },
      ],
    });
    await expect(reviewPipWithClaude(input)).rejects.toThrow("truncated");
  });
});
