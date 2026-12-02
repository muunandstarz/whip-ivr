export interface FaultResult {
  accidentType: string;
  faultAnalysis: string;
  redFlags: string[];
  stateLawImpact: string;
  estimatedFaultPct: number;
  recoveryLikelihood: "Yes" | "No" | "Partial" | "Uncertain";
  evidenceNeeded: string[];
  recommendedAction: string;
}

export interface LiabilityProvenance {
  provider: "anthropic";
  model: string;
  sourceBasis: string;
  runAt: string;
  humanReviewRequired: true;
}
export function readLiabilityProvenance(
  value: unknown
): LiabilityProvenance | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  return data.provider === "anthropic" &&
    typeof data.model === "string" &&
    data.model.startsWith("claude-") &&
    typeof data.sourceBasis === "string" &&
    typeof data.runAt === "string" &&
    Number.isFinite(Date.parse(data.runAt)) &&
    data.humanReviewRequired === true
    ? (data as unknown as LiabilityProvenance)
    : null;
}

export interface LiabilityFacts {
  narrative: string;
  folNarrative: string;
  state: string;
  accidentType: string;
  damageLocation: string;
  policeReport: string;
  additionalContext: string;
}

export const emptyLiabilityFacts = (): LiabilityFacts => ({
  narrative: "",
  folNarrative: "",
  state: "",
  accidentType: "auto",
  damageLocation: "",
  policeReport: "",
  additionalContext: "",
});
export const SUPPORTED_LIABILITY_STATES = [
  "MD",
  "VA",
  "FL",
  "GA",
  "IL",
  "MA",
  "PA",
  "TX",
  "NC",
  "NJ",
];

const record = (value: unknown): Record<string, unknown> => {
  if (typeof value === "string") {
    try {
      return record(JSON.parse(value));
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
};
const text = (value: unknown) => (typeof value === "string" ? value : "");

/** Only recorded text and explicit fields are restored. Diagram positions never imply facts. */
export function hydrateLiabilityScene(value: unknown): {
  facts: LiabilityFacts;
  analysis: unknown;
  source: string;
} {
  const scene = record(value);
  const workpad = record(record(scene.sceneData).workpad);
  const facts = emptyLiabilityFacts();
  facts.narrative =
    typeof workpad.narrative === "string"
      ? workpad.narrative
      : text(scene.analysisNotes);
  facts.folNarrative = text(workpad.folNarrative);
  facts.state = text(scene.state);
  facts.accidentType = text(workpad.accidentType) || "auto";
  facts.damageLocation = text(workpad.damageLocation);
  facts.policeReport = text(workpad.policeReport);
  facts.additionalContext = [
    text(workpad.additionalContext),
    scene.lossLocation
      ? `Recorded loss location: ${text(scene.lossLocation)}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
  return {
    facts,
    analysis: workpad.analysis ?? null,
    source: [text(scene.title), text(scene.versionLabel)]
      .filter(Boolean)
      .join(" — "),
  };
}

export function liabilityReadiness(facts: LiabilityFacts) {
  const required: string[] = [];
  if (facts.narrative.trim().length < 10)
    required.push("Driver narrative: at least 10 non-whitespace characters.");
  if (!facts.state) required.push("Select the state of loss.");
  else if (!SUPPORTED_LIABILITY_STATES.includes(facts.state))
    required.push(
      "Select a supported state of loss; the imported state is not in this guide."
    );
  const gaps: string[] = [];
  if (!facts.folNarrative.trim())
    gaps.push("FOL / initial intake notes are not recorded.");
  if (!facts.damageLocation)
    gaps.push("Vehicle damage location is not recorded.");
  if (!facts.policeReport)
    gaps.push(
      "Police report status is not recorded (unknown is not the same as no report)."
    );
  return { ready: required.length === 0, required, gaps };
}

/** Keep the existing tRPC fields, optional semantics, and auto-detect behavior. */
export function liabilityAnalysisInput(facts: LiabilityFacts) {
  return {
    narrative: facts.narrative,
    folNarrative: facts.folNarrative.trim() || undefined,
    state: facts.state,
    accidentType:
      facts.accidentType === "auto" ? undefined : facts.accidentType,
    damageLocation: facts.damageLocation || undefined,
    policeReport: facts.policeReport || undefined,
    additionalContext: facts.additionalContext.trim() || undefined,
  };
}
export const liabilityFactsKey = (facts: LiabilityFacts) =>
  JSON.stringify(liabilityAnalysisInput(facts));

export function isFaultResult(value: unknown): value is FaultResult {
  const data = record(value);
  return (
    [
      "accidentType",
      "faultAnalysis",
      "stateLawImpact",
      "recommendedAction",
    ].every(
      key =>
        typeof data[key] === "string" && (data[key] as string).trim().length > 0
    ) &&
    typeof data.estimatedFaultPct === "number" &&
    Number.isFinite(data.estimatedFaultPct) &&
    data.estimatedFaultPct >= 0 &&
    data.estimatedFaultPct <= 100 &&
    ["Yes", "No", "Partial", "Uncertain"].includes(
      data.recoveryLikelihood as string
    ) &&
    ["redFlags", "evidenceNeeded"].every(
      key =>
        Array.isArray(data[key]) &&
        (data[key] as unknown[]).every(item => typeof item === "string")
    )
  );
}

export function readLiabilityResponse(value: unknown): {
  structured: FaultResult | null;
  raw: string | null;
  error: string | null;
} {
  const data = record(value);
  if (isFaultResult(data.structured))
    return { structured: data.structured, raw: null, error: null };
  if (typeof data.determination === "string" && data.determination.trim())
    return { structured: null, raw: data.determination, error: null };
  if (data.structured != null)
    return {
      structured: null,
      raw: JSON.stringify(data.structured, null, 2),
      error:
        "The response did not contain a valid structured determination. The original response is shown for inspection only; retry analysis before using a draft.",
    };
  return {
    structured: null,
    raw: null,
    error:
      "No determination was returned. Your facts are unchanged. Retry analysis.",
  };
}

/** Preserve every original determination field in the existing plain-text copy format. */
export function buildLiabilityPlainText(data: FaultResult): string {
  const lines = [
    "=== FAULT DETERMINATION (AI-Assisted) ===",
    "",
    "Accident Type: " + data.accidentType,
    "Estimated Fault %: " + data.estimatedFaultPct + "% (Our Driver)",
    "Recovery Likelihood: " + data.recoveryLikelihood,
    "",
    "--- Fault Analysis ---",
    data.faultAnalysis,
    "",
    "--- State Law Impact ---",
    data.stateLawImpact,
  ];
  if (data.redFlags.length)
    lines.push(
      "",
      "--- Red Flags / Inconsistencies ---",
      ...data.redFlags.map(flag => "• " + flag)
    );
  if (data.evidenceNeeded.length)
    lines.push(
      "",
      "--- Key Evidence Needed ---",
      ...data.evidenceNeeded.map(item => "• " + item)
    );
  lines.push("", "--- Recommended Action ---", data.recommendedAction);
  return lines.join("\n");
}

export function liabilityDraftText(
  decision: string,
  facts: LiabilityFacts,
  reviewed: boolean,
  provenance?: LiabilityProvenance | null
) {
  return [
    "LIABILITY REVIEW DRAFT — NOT OFFICIAL DOCUMENTATION",
    reviewed
      ? "Handler marked this draft reviewed; no official record has been saved."
      : "Not yet reviewed by handler.",
    provenance
      ? `AI provenance: ${provenance.provider} / ${provenance.model}; run ${provenance.runAt}; ${provenance.sourceBasis}`
      : "AI model provenance not verified; do not label this Claude advice.",
    "Source verification gap: preserved internal Whip guide content is not independently verified current state law or date-of-loss law.",
    "",
    "RECORDED INPUT — statements are not independently verified",
    `State of loss: ${facts.state}`,
    `Driver narrative:\n${facts.narrative}`,
    `FOL / initial notes:\n${facts.folNarrative || "Not recorded"}`,
    `Accident type selection: ${facts.accidentType}`,
    `Damage location: ${facts.damageLocation || "Not recorded"}`,
    `Police report: ${facts.policeReport || "Unknown / not recorded"}`,
    `Additional context:\n${facts.additionalContext || "Not recorded"}`,
    "",
    "ANALYSIS / HANDLER-EDITED DECISION — verify against evidence; not recorded fact",
    decision,
  ].join("\n");
}
