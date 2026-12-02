import type { LiabilityFacts } from "./LiabilityGuide.helpers";
import { formatLiabilityStateReference } from "@shared/liabilityKnowledge";

/** Scenario investigation prompts plus selected-state reference navigation only.
 * These are not universal legal rules, automatic defenses, fault estimates,
 * recovery calculations, or model advice. Preserve the eight routes/evidence contract.
 */
export const LIABILITY_MATRIX = {
  "rear-end": {
    title: "Rear-End Collision",
    condition: "One vehicle drives into the back of the vehicle in front",
    rule: "Investigate following distance, speed, stopping sequence and each driver’s conduct. Do not assume a rear-end presumption applies universally; verify any jurisdiction-specific presumption, its conditions and causation before considering civil fault.",
    exceptions: [
      "Investigate the reason, timing and warning for a sudden stop or alleged brake-check; do not assume it establishes a defense.",
      "Investigate alleged brake failure, inspection/maintenance history, notice and causation; mechanical failure is not an automatic defense.",
      "Third vehicle pushed our vehicle into the one ahead",
      "Lead vehicle reversed unexpectedly",
    ],
    evidence:
      "Damage location (front of following vehicle, rear of lead vehicle), police report, dashcam, witness statements.",
  },
  merge: {
    title: "Merging / Lane Change",
    condition: "A vehicle moves from one lane into another and makes contact",
    rule: "Investigate lane positions, signals, clearance, timing and both drivers’ conduct. Verify the selected jurisdiction’s lane-change provision and its conditions; a lane change alone does not establish civil fault.",
    exceptions: [
      "Other driver accelerated to block the merge",
      "Merge was completed and lane was clear — other driver drifted",
      "Disputed which vehicle was in which lane",
    ],
    evidence:
      "Damage location (side of merging vehicle, front corner of other vehicle), dashcam, witness statements, police report.",
  },
  backing: {
    title: "Backing / Reversing",
    condition: "A vehicle reverses and strikes something or someone",
    rule: "Investigate the reversing path, precautions, visibility, timing and other road users’ movement. Verify applicable backing rules and causation; reversing alone does not establish fault.",
    exceptions: [
      "Other vehicle entered the path after reversing had begun",
      "Investigate obstructed sightlines, available precautions and visibility evidence; obstruction is not an automatic defense.",
      "Other driver was speeding through a parking lot",
    ],
    evidence:
      "Rear damage on reversing vehicle, damage to front of other vehicle, parking lot camera footage if available.",
  },
  "left-turn": {
    title: "Left Turn / Intersection",
    condition: "A vehicle turns left and is hit by oncoming traffic",
    rule: "Investigate signal phase, approach speed, visibility and the timing of the turn. Verify applicable right-of-way rules, conditions and both drivers’ conduct; a left turn alone does not establish fault.",
    exceptions: [
      "Oncoming vehicle ran a red light or stop sign",
      "Investigate approach speed, distance and timing; do not assume speeding made the turn safe or established a defense.",
      "Protected left turn — green arrow was in effect",
      "Oncoming vehicle came from unexpected direction",
    ],
    evidence:
      "Traffic signal status, police report, dashcam, damage pattern (front of turning vehicle, front/side of oncoming).",
  },
  "t-bone": {
    title: "T-Bone / Broadside",
    condition:
      "The front of one vehicle hits the side of another at an intersection",
    rule: "Investigate control devices, signal timing, right-of-way, visibility and each driver’s conduct. Verify applicable provisions and causation; a report or citation is not itself a civil-fault determination.",
    exceptions: [
      "Which vehicle had the green light or right-of-way?",
      "Was there a stop sign or yield sign?",
      "Did either driver run a red light?",
      "Was the intersection controlled or uncontrolled?",
    ],
    evidence:
      "Traffic signal data, police report, witness statements, dashcam, damage pattern (front of striking vehicle, side of struck vehicle).",
  },
  sideswipe: {
    title: "Sideswipe",
    condition: "Two vehicles traveling side-by-side make scraping contact",
    rule: "Investigate lane positions, movement, road layout and contact sequence for both vehicles. Resolve conflicting evidence and verify applicable lane rules; damage pattern alone does not allocate fault.",
    exceptions: [
      "Which vehicle was in its lane and which drifted?",
      "Was either vehicle merging at the time?",
      "Was there a construction zone or lane reduction?",
    ],
    evidence:
      "Damage location on both vehicles (driver side vs. passenger side), dashcam, witness statements, police report.",
  },
  parking: {
    title: "Parking Lot / Dooring",
    condition:
      "Collision in a parking lot, or a car door opened into a moving vehicle",
    rule: "Investigate parking-lot layout, controls, movement, visibility and the timing of any door opening. Verify whether the selected provisions apply on this property and to these road users. Dooring or backing from a space does not automatically establish civil fault.",
    exceptions: [
      "Parking lot camera, damage location, witness statements. Note: police rarely respond to parking lot accidents — get witness info.",
    ],
    evidence: "Parking lot camera, damage location, witness statements.",
  },
  single: {
    title: "Single Vehicle",
    condition: "Only the Whip vehicle was involved",
    rule: "Investigate the loss sequence, driver conduct, road conditions, vehicle condition and possible third-party involvement. A single-vehicle loss does not establish default fault; evaluate evidence, causation and applicable law before reaching any allocation.",
    exceptions: [
      "Road hazard (pothole, debris, unmarked construction)",
      "Animal in the road",
      "Investigate alleged mechanical failure, maintenance, notice and causation; do not assume the failure was not driver-caused or is an automatic defense.",
      "Hit-and-run by unidentified vehicle",
      "Weather / road condition (ice, flooding)",
    ],
    evidence:
      "Coverage note: Single-vehicle accidents may trigger collision coverage. Check TNC period via Argyle — if P1/P2/P3, TNC coverage rules apply.",
  },
} as const;
export type MatrixPath = "unknown" | "general" | "exception";
export type MatrixEvidence = "unknown" | "consistent" | "conflicting";
export interface MatrixInput {
  path: MatrixPath;
  evidence: MatrixEvidence;
}
export const emptyMatrixInput = (): MatrixInput => ({
  path: "unknown",
  evidence: "unknown",
});

/** Selected jurisdiction only: no alias collapsing, model call, or recovery calculation. */
export function matrixStateReference(state: string) {
  return formatLiabilityStateReference(state);
}

/** Deterministic reference navigation only. Unknowns never become a no-fault finding. */
export function liabilityMatrixRoute(
  facts: LiabilityFacts,
  input: MatrixInput
) {
  const scenario =
    LIABILITY_MATRIX[facts.accidentType as keyof typeof LIABILITY_MATRIX];
  const unknown =
    !scenario || input.path === "unknown" || input.evidence !== "consistent";
  const referencePath = unknown
    ? "Unknown / disputed facts → existing Before Any Determination and scenario evidence references. No fault or recovery finding."
    : input.path === "exception"
      ? "Selected exception / key-question path → existing scenario exceptions and evidence references. Selection does not establish an exception."
      : "Selected general-condition path → existing scenario general rule and evidence references. Selection does not establish who was at fault.";
  const state = matrixStateReference(facts.state);
  const summary = [
    "IF / THEN LIABILITY REFERENCE MATRIX — SOURCE ROUTING ONLY, NOT AI ADVICE",
    `Selected scenario: ${scenario?.title ?? "Unknown / auto-detect; no deterministic scenario selected"}`,
    `Source condition: ${scenario?.condition ?? "Not selected"}`,
    `Handler-selected review path: ${input.path}`,
    `Handler-selected evidence status: ${input.evidence}`,
    `Scenario investigation prompt (not a universal legal rule or case finding): ${scenario?.rule ?? "No scenario source selected."}`,
    `Existing guide evidence / notes: ${scenario?.evidence ?? "See Before Any Determination."}`,
    `Reference route: ${referencePath}`,
    `State reference: ${state}`,
    "Fault / recovery / next-action advice is not generated by this matrix. Use the AI analysis procedure and review its provenance and uncertainty. No official record has been saved.",
  ].join("\n\n");
  return { scenario, referencePath, state, summary, unknown };
}
