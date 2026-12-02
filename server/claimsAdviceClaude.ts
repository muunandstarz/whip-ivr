import { invokeLLM, listLLMModels, type InvokeParams } from "./_core/llm";

// Existing project-selected model ID. Runtime catalog gating is mandatory; no fallback.
export const CLAIMS_ADVICE_CLAUDE_MODEL = "claude-sonnet-4-6";
export async function requireClaimsAdviceClaude() {
  let catalog: Awaited<ReturnType<typeof listLLMModels>>;
  try {
    catalog = await listLLMModels();
  } catch {
    throw new Error(
      "Claude availability could not be verified. No substitute model was used. Retry later or review the source facts manually."
    );
  }
  const model = catalog.data.find(
    item => item.id === CLAIMS_ADVICE_CLAUDE_MODEL
  );
  if (
    !model ||
    /unsupported|superseded|retired|deprecated/i.test(model.description ?? "")
  )
    throw new Error(
      "Claude advice is unavailable in the current project catalog. No substitute model was used. Source references and manual review remain available."
    );
  return model.id;
}

export async function invokeClaimsAdviceClaude(
  params: Omit<
    InvokeParams,
    "model" | "thinking" | "maxTokens" | "max_tokens" | "max_completion_tokens"
  >
) {
  const model = await requireClaimsAdviceClaude();
  const result = await invokeLLM({
    ...params,
    model,
    thinking: { type: "enabled", budget_tokens: 1_024 },
    maxTokens: 4_000,
  });
  if (result.model !== model)
    throw new Error(
      "The advice response did not verify the requested Claude model. No advice was applied; no substitute model is accepted."
    );
  if (result.choices?.[0]?.finish_reason === "length")
    throw new Error(
      "Claude advice was truncated. No advice was applied. Retry with shorter recorded facts."
    );
  const content = result.choices?.[0]?.message?.content;
  const text =
    typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content
            .filter(item => item.type === "text")
            .map(item => (item as { text: string }).text)
            .join("")
        : "";
  if (!text.trim())
    throw new Error(
      "Claude returned no usable advice. No advice was applied. Retry or review source evidence manually."
    );
  return { result, text, modelId: model };
}

export function claimsAdviceProvenance(model: string, sourceBasis: string) {
  return {
    provider: "anthropic" as const,
    model,
    sourceBasis,
    runAt: new Date().toISOString(),
    humanReviewRequired: true as const,
  };
}
