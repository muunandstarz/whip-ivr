import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
vi.mock("../../../../shared/liabilityKnowledge.sources.json", async () => ({
  default: (
    await import("../../../../server/testFixtures/liabilityKnowledge")
  ).syntheticLiabilitySnapshot(),
}));
import {
  LIABILITY_MATRIX,
  emptyMatrixInput,
  liabilityMatrixRoute,
  matrixStateReference,
} from "./LiabilityGuide.matrix";
import { emptyLiabilityFacts } from "./LiabilityGuide.helpers";
import {
  LIABILITY_JURISDICTIONS,
  LIABILITY_STATE_CODES,
  formatLiabilityStateReference,
  type LiabilityJurisdiction,
} from "@shared/liabilityKnowledge";
import { syntheticLiabilitySnapshot } from "../../../../server/testFixtures/liabilityKnowledge";
const records = LIABILITY_JURISDICTIONS as LiabilityJurisdiction[];
beforeEach(() =>
  records.splice(0, records.length, ...syntheticLiabilitySnapshot())
);

describe("Liability scenario matrix — reference navigation, not law inference", () => {
  it("preserves all eight scenario keys, condition/evidence fields, exceptions and no-computation return shape", () => {
    expect(Object.keys(LIABILITY_MATRIX)).toEqual([
      "rear-end",
      "merge",
      "backing",
      "left-turn",
      "t-bone",
      "sideswipe",
      "parking",
      "single",
    ]);
    for (const [accidentType, scenario] of Object.entries(LIABILITY_MATRIX)) {
      expect(scenario.condition).not.toBe("");
      expect(scenario.evidence).not.toBe("");
      expect(scenario.exceptions.length).toBeGreaterThan(0);
      const route = liabilityMatrixRoute(
        { ...emptyLiabilityFacts(), accidentType, state: "MD" },
        { path: "general", evidence: "consistent" }
      );
      expect(Object.keys(route).sort()).toEqual([
        "referencePath",
        "scenario",
        "state",
        "summary",
        "unknown",
      ]);
      expect(route.scenario).toBe(scenario);
      expect(route.summary).toContain(scenario.condition);
      expect(route.summary).toContain(scenario.evidence);
      expect(route.summary).toContain("SOURCE ROUTING ONLY, NOT AI ADVICE");
      expect(route.summary).not.toContain("Estimated Fault");
      expect(route.referencePath).toContain(
        "Selection does not establish who was at fault"
      );
    }
  });
  it.each(LIABILITY_STATE_CODES)(
    "routes %s directly to its own shared reference without state alias collapse",
    state => {
      expect(matrixStateReference(state)).toBe(
        formatLiabilityStateReference(state)
      );
      expect(matrixStateReference(state)).toContain(
        `SYNTHETIC ${state} threshold`
      );
      for (const other of LIABILITY_STATE_CODES.filter(
        code => code !== state
      )) {
        expect(matrixStateReference(state)).not.toContain(
          `SYNTHETIC ${other} threshold`
        );
      }
      const route = liabilityMatrixRoute(
        { ...emptyLiabilityFacts(), state, accidentType: "rear-end" },
        { path: "general", evidence: "consistent" }
      );
      expect(route.state).toBe(formatLiabilityStateReference(state));
    }
  );
  it.each(LIABILITY_STATE_CODES)(
    "does not drop independently verified %s negligence when the overall snapshot is partial",
    state => {
      const entry = records.find(record => record.state === state)!;
      entry.status = "partial";
      entry.negligence.status = "verified";
      const display = matrixStateReference(state);
      expect(display).toContain("partial selected-reference snapshot");
      expect(display).toContain("Negligence rule independently verified");
      for (const text of [
        entry.negligence.thresholdSummary,
        entry.negligence.applicability,
        ...entry.gaps,
        ...entry.cautions,
      ]) {
        expect(display).toContain(text);
      }
      expect(display).not.toContain("Negligence rule not verified");
    }
  );
  it("unknown scenario/path/evidence and conflicting evidence stay fail closed", () => {
    const facts = {
      ...emptyLiabilityFacts(),
      state: "MD",
      accidentType: "rear-end",
    };
    for (const input of [
      emptyMatrixInput(),
      { path: "unknown", evidence: "consistent" },
      { path: "general", evidence: "unknown" },
      { path: "general", evidence: "conflicting" },
    ] as const) {
      const route = liabilityMatrixRoute(facts, input);
      expect(route.unknown).toBe(true);
      expect(route.referencePath).toContain("No fault or recovery finding");
    }
    expect(
      liabilityMatrixRoute(
        { ...facts, accidentType: "not-a-scenario" },
        { path: "general", evidence: "consistent" }
      ).unknown
    ).toBe(true);
    expect(matrixStateReference("ZZ")).toContain("No recovery finding");
    const exception = liabilityMatrixRoute(facts, {
      path: "exception",
      evidence: "consistent",
    });
    expect(exception.unknown).toBe(false);
    expect(exception.referencePath).toContain(
      "Selection does not establish an exception"
    );
  });
  it("makes overbroad presumptions, defenses, dooring and single-vehicle conclusions investigation issues", () => {
    expect(LIABILITY_MATRIX["rear-end"].rule).toContain(
      "Do not assume a rear-end presumption applies universally"
    );
    expect(LIABILITY_MATRIX["rear-end"].exceptions.join(" ")).toContain(
      "mechanical failure is not an automatic defense"
    );
    expect(LIABILITY_MATRIX.backing.exceptions.join(" ")).toContain(
      "obstruction is not an automatic defense"
    );
    expect(LIABILITY_MATRIX.parking.rule).toContain(
      "does not automatically establish civil fault"
    );
    expect(LIABILITY_MATRIX.single.rule).toContain(
      "does not establish default fault"
    );
    expect(JSON.stringify(LIABILITY_MATRIX)).not.toContain("presumed at fault");
    expect(JSON.stringify(LIABILITY_MATRIX)).not.toContain(
      "person opening the door into traffic is at fault"
    );
  });
  it("does not infer a state rule from incomplete data or contain model/network/calculation entry points", () => {
    records[0].status = "partial";
    expect(matrixStateReference("MD")).toContain(
      "Negligence rule not verified"
    );
    expect(matrixStateReference("MD")).not.toContain(
      records[0].negligence.thresholdSummary
    );
    const source = readFileSync(
      new URL("./LiabilityGuide.matrix.ts", import.meta.url),
      "utf8"
    );
    expect(source).toContain("formatLiabilityStateReference(state)");
    expect(source).not.toContain("STATE_REFERENCE");
    expect(source).not.toMatch(
      /invokeLLM|invokeClaimsAdviceClaude|useMutation|fetch\s*\(/
    );
    expect(source).not.toContain("estimatedFaultPct");
  });
});

describe("Page-local matrix evidence tracking", () => {
  it("keeps the original two-key default input with no supplied evidence inferred", () => {
    expect(emptyMatrixInput()).toEqual({
      path: "unknown",
      evidence: "unknown",
    });
    const route = liabilityMatrixRoute(
      { ...emptyLiabilityFacts(), accidentType: "rear-end" },
      emptyMatrixInput()
    );
    expect(route.summary).toContain(
      "Local / handler-entered evidence notes (not independently verified):\nNot supplied"
    );
    expect(route.summary).toContain(
      "Damage location / pattern: Unknown / not supplied"
    );
    expect(route.summary).toContain("Nothing is saved or sent by this matrix");
  });

  it("includes exact local notes and handler-marked statuses without changing route or state reference", () => {
    const facts = {
      ...emptyLiabilityFacts(),
      accidentType: "rear-end",
      state: "MD",
    };
    const input = { path: "general", evidence: "unknown" } as const;
    const original = liabilityMatrixRoute(facts, input);
    const notes =
      "  Synthetic handler account, not verified.\nFootage requested; witness account disputed.  ";
    const route = liabilityMatrixRoute(facts, {
      ...input,
      evidenceNotes: notes,
      evidenceChecklist: {
        damage: "collected",
        police: "requested",
        footage: "unavailable",
        witnesses: "reviewed",
      },
    });
    expect(route.summary).toContain(notes);
    expect(route.summary).toContain(
      "Damage location / pattern: Handler marked collected"
    );
    expect(route.summary).toContain("Police report: Handler marked requested");
    expect(route.summary).toContain(
      "Dashcam / camera footage: Handler marked missing / unavailable"
    );
    expect(route.summary).toContain(
      "Witness statements: Handler marked reviewed"
    );
    expect(route.summary).toContain(
      "statuses are handler-marked, not independently verified"
    );
    expect(route.unknown).toBe(true);
    expect(route.referencePath).toBe(original.referencePath);
    expect(route.state).toBe(original.state);
    expect(route.scenario).toBe(original.scenario);
  });

  it("retains supplied off-scenario statuses explicitly as local entries, without inferring an unknown scenario", () => {
    const route = liabilityMatrixRoute(emptyLiabilityFacts(), {
      ...emptyMatrixInput(),
      evidenceChecklist: { police: "requested" },
    });
    expect(route.summary).toContain(
      "Police report (outside selected scenario): Handler marked requested"
    );
    expect(route.unknown).toBe(true);
    expect(route.scenario).toBeUndefined();
  });
});
