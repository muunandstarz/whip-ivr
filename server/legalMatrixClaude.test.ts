import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ catalog: vi.fn(), invoke: vi.fn() }));
vi.mock("./_core/llm", () => ({
  listLLMModels: mocks.catalog,
  invokeLLM: mocks.invoke,
}));
import {
  CLAIMS_ADVICE_CLAUDE_MODEL,
  invokeClaimsAdviceClaude,
  requireClaimsAdviceClaude,
} from "./claimsAdviceClaude";
import {
  escalationAdviceInput,
  buildEscalationAdvicePrompt,
  ESCALATION_SOURCE_REFERENCE,
} from "./legalMatrixClaude";
import { kbRouter } from "./routers/kb";
import { buildLiabilityLawContext } from "../shared/liabilityKnowledge";
const model = CLAIMS_ADVICE_CLAUDE_MODEL;
const fault = {
  accidentType: "Synthetic disputed accident",
  faultAnalysis: "Synthetic evidence incomplete.",
  redFlags: ["Synthetic missing report"],
  stateLawImpact: "Synthetic state-rule response.",
  estimatedFaultPct: 30,
  recoveryLikelihood: "Uncertain",
  evidenceNeeded: ["Synthetic witness statement"],
  recommendedAction: "Synthetic review only.",
};
const input = {
  narrative: "Synthetic driver statement, not a real claim.",
  state: "MD",
  folNarrative: "Synthetic first notice",
  policeReport: "pending",
};
const caller = (authenticated = true) =>
  kbRouter.createCaller({
    user: authenticated ? ({ id: 7001, role: "admin" } as any) : null,
    req: { headers: {} } as any,
    res: {} as any,
  });
beforeEach(() => {
  mocks.catalog
    .mockReset()
    .mockResolvedValue({
      data: [
        { id: model, description: "Supported synthetic Claude catalog entry" },
      ],
    });
  mocks.invoke
    .mockReset()
    .mockResolvedValue({
      model,
      choices: [
        { message: { content: JSON.stringify(fault) }, finish_reason: "stop" },
      ],
    });
});

describe("Claims Claude-only advice provider (all calls mocked)", () => {
  it("verifies catalog and requested response model with explicit bounded Claude thinking", async () => {
    const result = await invokeClaimsAdviceClaude({
      messages: [{ role: "user", content: "Synthetic review input" }],
    });
    expect(result.modelId).toBe(model);
    expect(mocks.catalog).toHaveBeenCalledOnce();
    expect(mocks.invoke).toHaveBeenCalledWith(
      expect.objectContaining({
        model,
        thinking: { type: "enabled", budget_tokens: 1024 },
        maxTokens: 4000,
      })
    );
    expect(mocks.invoke.mock.calls[0][0].maxTokens).toBeGreaterThan(
      mocks.invoke.mock.calls[0][0].thinking.budget_tokens
    );
  });
  it.each(["unsupported", "superseded", "retired", "deprecated"])(
    "refuses %s catalog status without a substitute or model call",
    async status => {
      mocks.catalog.mockResolvedValue({
        data: [{ id: model, description: status }],
      });
      await expect(requireClaimsAdviceClaude()).rejects.toThrow(
        "No substitute model"
      );
      expect(mocks.invoke).not.toHaveBeenCalled();
    }
  );
  it("refuses a missing model and catalog failure without leaking provider error details", async () => {
    mocks.catalog.mockResolvedValueOnce({ data: [{ id: "other-model" }] });
    await expect(invokeClaimsAdviceClaude({ messages: [] })).rejects.toThrow(
      "unavailable"
    );
    mocks.catalog.mockRejectedValueOnce(
      new Error("Synthetic provider sensitive detail")
    );
    await expect(requireClaimsAdviceClaude()).rejects.toThrow(
      "could not be verified"
    );
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it("rejects different model identity, empty text and truncation instead of pretending success", async () => {
    mocks.invoke.mockResolvedValueOnce({
      model: "gpt-5-mini",
      choices: [
        {
          message: { content: "Synthetic wrong model" },
          finish_reason: "stop",
        },
      ],
    });
    await expect(invokeClaimsAdviceClaude({ messages: [] })).rejects.toThrow(
      "did not verify"
    );
    mocks.invoke.mockResolvedValueOnce({
      model,
      choices: [{ message: { content: "" }, finish_reason: "stop" }],
    });
    await expect(invokeClaimsAdviceClaude({ messages: [] })).rejects.toThrow(
      "no usable advice"
    );
    mocks.invoke.mockResolvedValueOnce({
      model,
      choices: [
        {
          message: { content: "Synthetic partial answer" },
          finish_reason: "length",
        },
      ],
    });
    await expect(invokeClaimsAdviceClaude({ messages: [] })).rejects.toThrow(
      "truncated"
    );
  });
});

describe("Legal advice tRPC contracts (no database, external research or generation)", () => {
  it("retains protected auth before catalog or generation", async () => {
    await expect(caller(false).analyzeFault(input)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(
      caller(false).analyzeEscalation({
        narrative: input.narrative,
        state: "MD",
      })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(mocks.catalog).not.toHaveBeenCalled();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it("preserves fault fields and inputs with the selected official-reference context and provenance", async () => {
    const response = await caller().analyzeFault(input);
    expect(response.structured).toEqual(fault);
    expect(response.determination).toBeNull();
    expect(response.provenance).toMatchObject({
      provider: "anthropic",
      model,
      humanReviewRequired: true,
    });
    expect(Number.isFinite(Date.parse(response.provenance.runAt))).toBe(true);
    const params = mocks.invoke.mock.calls[0][0];
    // Supersedes the stale verbatim STATE_RULES fixture, not the auth/flow assertions.
    expect(params.messages[1].content).toContain(buildLiabilityLawContext(input.state));
    expect(params.messages[1].content).toContain(input.narrative);
    expect(params.messages[1].content).toContain(input.folNarrative);
    expect(params.messages[1].content).toContain(
      "POLICE REPORT STATUS: pending"
    );
    expect(params.messages[0].content).toContain("unverified statements");
    expect(params.messages[0].content).toContain("Uncertain");
  });
  it("keeps the existing raw-text fallback without fake structured decisions", async () => {
    mocks.invoke.mockResolvedValueOnce({
      model,
      choices: [
        {
          message: { content: "Synthetic unstructured advice only." },
          finish_reason: "stop",
        },
      ],
    });
    const response = await caller().analyzeFault(input);
    expect(response.structured).toBeNull();
    expect(response.determination).toBe("Synthetic unstructured advice only.");
    expect(response.provenance.model).toBe(model);
  });
  it("refuses unsupported Claude on both legal procedures with no generic fallback", async () => {
    mocks.catalog.mockResolvedValue({
      data: [
        {
          id: model,
          description:
            "This model is currently unsupported. Please use other models.",
        },
      ],
    });
    await expect(caller().analyzeFault(input)).rejects.toThrow("unavailable");
    await expect(
      caller().analyzeEscalation({ narrative: input.narrative, state: "MD" })
    ).rejects.toThrow("unavailable");
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it("accepts recorded escalation selectors, uses preserved source text and returns only actual advice/provenance", async () => {
    const escalation = {
      narrative: "Synthetic denial: facts and evidence remain disputed.",
      state: "MD",
      claimReference: "SYNTHETIC-ONLY",
      carrier: "Synthetic carrier",
      situation: "denial",
      matrixConditions: {
        claimValue: "over",
        documentation: "missing",
        liability: "review",
        response: "denied",
        policeReport: "",
        approval: "not-approved",
      },
      confirmedChecklist: ["Recorded statement from the insured driver"],
    };
    mocks.invoke.mockResolvedValueOnce({
      model,
      choices: [
        {
          message: {
            content:
              "Synthetic escalation advice: missing evidence prevents a reliable decision.",
          },
          finish_reason: "stop",
        },
      ],
    });
    const response = await caller().analyzeEscalation(escalation);
    expect(response.analysis).toContain("Synthetic escalation advice");
    expect(response.provenance.model).toBe(model);
    const prompt = buildEscalationAdvicePrompt(escalation);
    expect(prompt[1].content).toContain(ESCALATION_SOURCE_REFERENCE);
    expect(prompt[1].content).toContain(escalation.narrative);
    expect(prompt[0].content).toContain("Do not invent legal rules");
    expect(prompt[0].content).toContain("No official action");
    expect(mocks.invoke.mock.calls[0][0].messages).toEqual(prompt);
  });
  it("rejects invalid escalation input before catalog/generation", async () => {
    expect(
      escalationAdviceInput.safeParse({ narrative: "short", state: "MD" })
        .success
    ).toBe(false);
    await expect(
      caller().analyzeEscalation({ narrative: "short", state: "MD" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});
