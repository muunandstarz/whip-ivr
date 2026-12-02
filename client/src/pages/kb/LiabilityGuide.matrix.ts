import type { LiabilityFacts } from "./LiabilityGuide.helpers";

/** Source excerpts from LiabilityGuide at HEAD 25e8f5d. This matrix locates reference
 * content only: no narrative inference, fault estimate, recovery calculation, or advice.
 */
export const LIABILITY_MATRIX = {
  "rear-end": {
    title: "Rear-End Collision",
    condition: "One vehicle drives into the back of the vehicle in front",
    rule: "The following driver is presumed at fault. Rear-end collisions carry a strong presumption of negligence against the driver who struck from behind.",
    exceptions: [
      "Sudden stop with no warning (brake-check)",
      "Mechanical failure (brake failure, not driver negligence)",
      "Third vehicle pushed our vehicle into the one ahead",
      "Lead vehicle reversed unexpectedly",
    ],
    evidence:
      "Damage location (front of following vehicle, rear of lead vehicle), police report, dashcam, witness statements.",
  },
  merge: {
    title: "Merging / Lane Change",
    condition: "A vehicle moves from one lane into another and makes contact",
    rule: "The merging driver has the duty to yield to traffic in the target lane. Fault typically falls on the vehicle that changed lanes.",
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
    rule: "The reversing driver bears the duty to ensure the path is clear. Fault is typically assigned to the reversing vehicle.",
    exceptions: [
      "Other vehicle entered the path after reversing had begun",
      "Obstructed sightlines (parked vehicles, structures)",
      "Other driver was speeding through a parking lot",
    ],
    evidence:
      "Rear damage on reversing vehicle, damage to front of other vehicle, parking lot camera footage if available.",
  },
  "left-turn": {
    title: "Left Turn / Intersection",
    condition: "A vehicle turns left and is hit by oncoming traffic",
    rule: "The turning vehicle must yield to oncoming traffic. Fault typically falls on the vehicle making the left turn.",
    exceptions: [
      "Oncoming vehicle ran a red light or stop sign",
      "Oncoming vehicle was speeding (turn was safe at legal speed)",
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
    rule: "Fault depends on right-of-way. The vehicle that failed to yield or ran a control device is typically at fault.",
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
    rule: "Fault depends on which vehicle drifted or failed to maintain its lane. Often disputed — both vehicles may share fault.",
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
    rule: "Parking Lot: Vehicles in the travel lane generally have right-of-way over vehicles exiting spaces. The vehicle backing out typically bears fault. Dooring: The person opening the door into traffic is at fault. They have a duty to check for passing vehicles before opening.",
    exceptions: [
      "Parking lot camera, damage location, witness statements. Note: police rarely respond to parking lot accidents — get witness info.",
    ],
    evidence: "Parking lot camera, damage location, witness statements.",
  },
  single: {
    title: "Single Vehicle",
    condition: "Only the Whip vehicle was involved",
    rule: "Single-vehicle accidents are typically the driver's fault unless an external factor caused the loss.",
    exceptions: [
      "Road hazard (pothole, debris, unmarked construction)",
      "Animal in the road",
      "Mechanical failure (not driver-caused)",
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

const STATE_REFERENCE: Record<string, string> = {
  MD: "Pure Contributory — MD, VA & NC: If our driver is found to be even 1% at fault, our driver cannot recover any damages — regardless of how much more at fault the other driver was.",
  FL: "Pure Comparative — FL: Fault is assigned as a percentage. Recovery is reduced by that percentage — but never fully eliminated.",
  GA: "Modified Comparative — 50% Bar (GA): Our driver can recover as long as they are 49% or less at fault. If 50% or more responsible — no recovery. If eligible, recovery is reduced proportionally.",
  IL: "Modified Comparative — 51% Bar (IL, MA, PA, TX, NJ): Our driver can recover as long as they are 50% or less at fault. If 51% or more — no recovery.",
};
export function matrixStateReference(state: string) {
  return (
    STATE_REFERENCE[
      ["VA", "NC"].includes(state)
        ? "MD"
        : ["MA", "PA", "TX", "NJ"].includes(state)
          ? "IL"
          : state
    ] ?? "No supported state selected. No recovery finding is available."
  );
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
    `Existing guide rule (not a case finding): ${scenario?.rule ?? "No scenario source selected."}`,
    `Existing guide evidence / notes: ${scenario?.evidence ?? "See Before Any Determination."}`,
    `Reference route: ${referencePath}`,
    `State reference: ${state}`,
    "Fault / recovery / next-action advice is not generated by this matrix. Use the AI analysis procedure and review its provenance and uncertainty. No official record has been saved.",
  ].join("\n\n");
  return { scenario, referencePath, state, summary, unknown };
}
