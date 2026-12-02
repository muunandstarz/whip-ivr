import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import {
  LIABILITY_JURISDICTIONS,
  LIABILITY_STATE_CODES,
  liabilityStateOptions,
  buildLiabilityLawContext,
  isLiabilityNegligenceVerified,
} from "@shared/liabilityKnowledge";
import { LIABILITY_MATRIX } from "./LiabilityGuide.matrix";

const root = process.cwd();
const source = readFileSync(
  path.join(root, "client/src/pages/kb/LiabilityGuide.tsx"),
  "utf8"
);
const backend = readFileSync(path.join(root, "server/routers/kb.ts"), "utf8");
const lawReference = readFileSync(
  path.join(root, "client/src/pages/kb/LiabilityLawReference.tsx"),
  "utf8"
);
const baseline = JSON.parse(
  readFileSync(
    path.join(root, "client/src/pages/kb/LiabilityGuide.source.fixture.json"),
    "utf8"
  )
);

function jsxText(value: string) {
  const file = ts.createSourceFile(
    "reference.tsx",
    `const reference = <>${value}</>;`,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const tokens: string[] = [];
  const walk = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      const text = node.getText(file).replace(/\s+/g, "");
      if (text) tokens.push(text);
    }
    ts.forEachChild(node, walk);
  };
  walk(file);
  return tokens;
}
function values(value: string) {
  const js = ts.transpileModule(value, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  return new Function(
    "liabilityStateOptions",
    `${js}; return {STATES, ACCIDENT_TYPES, DAMAGE_LOCATIONS, POLICE_REPORT_OPTIONS};`
  )(liabilityStateOptions);
}
function alwaysFirst(value: string) {
  const start = value.indexOf("{/* ── Always Do This First");
  return value.slice(start, value.indexOf("</ol>", start) + "</ol>".length);
}

describe("Liability source preservation and updated shared authority contract", () => {
  it("preserves the original Always Do This First steps without freezing obsolete laws or universal fault statements", () => {
    expect(jsxText(alwaysFirst(source))).toEqual(
      jsxText(alwaysFirst(baseline.reference))
    );
    expect(source).toContain("Object.entries(LIABILITY_MATRIX).map");
    expect(source).toContain("Investigation prompt:");
    expect(source).not.toContain("Florida (Pure Comparative)");
    expect(source).not.toContain("Pure Comparative — FL");
    expect(source).not.toContain("Source verification gap:");
    expect(source).not.toContain('id="liability-state-rules"');
    expect(lawReference.match(/id="liability-state-rules"/g)).toHaveLength(1);
    expect(lawReference.match(/id="liability-traffic-laws"/g)).toHaveLength(1);
    expect(source).toContain('onStateChange={value => edit("state", value)}');
  });

  it("uses canonical ten-state neutral options and preserves accident, damage and police option facts", () => {
    const current = values(
      source.slice(
        source.indexOf("const STATES ="),
        source.indexOf("function Accordion")
      )
    );
    const archived = values(baseline.constants);
    expect(current.STATES).toEqual(
      liabilityStateOptions.map(({ value, name, state }) => ({
        value,
        label: `${name} (${state})`,
      }))
    );
    expect(current.STATES.map((item: { value: string }) => item.value)).toEqual(
      [...LIABILITY_STATE_CODES]
    );
    expect(current.ACCIDENT_TYPES).toEqual(archived.ACCIDENT_TYPES);
    expect(current.DAMAGE_LOCATIONS).toEqual(archived.DAMAGE_LOCATIONS);
    expect(current.POLICE_REPORT_OPTIONS).toEqual(
      archived.POLICE_REPORT_OPTIONS
    );
    const legacyTool = readFileSync(
      path.join(root, "client/src/pages/kb/FaultDecisionTool.tsx"),
      "utf8"
    );
    expect(legacyTool).toContain("liabilityStateOptions.map");
    expect(legacyTool).not.toContain("Florida (Pure Comparative)");
  });

  it("retains all eight scenario routes and their original evidence coverage", () => {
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
    const expectedEvidence = {
      "rear-end":
        "Damage location (front of following vehicle, rear of lead vehicle), police report, dashcam, witness statements.",
      merge:
        "Damage location (side of merging vehicle, front corner of other vehicle), dashcam, witness statements, police report.",
      backing:
        "Rear damage on reversing vehicle, damage to front of other vehicle, parking lot camera footage if available.",
      "left-turn":
        "Traffic signal status, police report, dashcam, damage pattern (front of turning vehicle, front/side of oncoming).",
      "t-bone":
        "Traffic signal data, police report, witness statements, dashcam, damage pattern (front of striking vehicle, side of struck vehicle).",
      sideswipe:
        "Damage location on both vehicles (driver side vs. passenger side), dashcam, witness statements, police report.",
      parking: "Parking lot camera, damage location, witness statements.",
      single:
        "Coverage note: Single-vehicle accidents may trigger collision coverage. Check TNC period via Argyle — if P1/P2/P3, TNC coverage rules apply.",
    };
    for (const [key, evidence] of Object.entries(expectedEvidence)) {
      expect(
        LIABILITY_MATRIX[key as keyof typeof LIABILITY_MATRIX].evidence
      ).toBe(evidence);
    }
    expect(source).toContain("{scenario.condition}");
    expect(source).toContain("{scenario.rule}");
    expect(source).toContain("scenario.exceptions.map");
    expect(source).toContain("{scenario.evidence}");
  });

  it("supersedes obsolete STATE_RULES/prompt fixtures with protected, complete selected-state source grounding", () => {
    // Archived fixture JSON stays unchanged; its prior law map and full legal copy are deliberately superseded.
    expect(backend).not.toContain("const STATE_RULES:");
    expect(backend).toContain('from "../../shared/liabilityKnowledge"');
    expect(backend).toContain("buildLiabilityLawContext(input.state)");
    expect(backend).toContain(
      "state: z.string().pipe(z.enum(LIABILITY_STATE_CODES))"
    );
    expect(backend).toContain("analyzeFault: protectedProcedure");
    expect(backend).toContain("invokeClaimsAdviceClaude({ messages:");
    expect(backend).toContain("LIABILITY_CONTEXT_WITHHELD_PREFIX");
    expect(backend.indexOf("lawContext.startsWith")).toBeLessThan(
      backend.indexOf("const response = await invokeClaimsAdviceClaude")
    );
    for (const field of [
      "input.narrative",
      "input.folNarrative",
      "input.accidentType",
      "input.damageLocation",
      "input.policeReport",
      "input.additionalContext",
    ])
      expect(backend).toContain(field);
    expect(backend).not.toContain("claimsWorkspace.saveScene");
    expect(backend).toContain("never model-memory law");
    for (const entry of LIABILITY_JURISDICTIONS) {
      const context = buildLiabilityLawContext(entry.state);
      expect(
        context,
        `${entry.state}: complete selected-state context must be available`
      ).not.toContain("LIABILITY REFERENCE CONTEXT WITHHELD:");
      const snapshot = JSON.parse(context.slice(context.indexOf("{")));
      expect(snapshot.state).toBe(entry.state);
      expect(snapshot.checkedAt).toBe(entry.checkedAt);
      expect(snapshot.gaps).toEqual(entry.gaps);
      expect(snapshot.cautions).toEqual(entry.cautions);
      if (isLiabilityNegligenceVerified(entry))
        expect(snapshot.negligence).toMatchObject(entry.negligence);
      const traffic = entry.traffic.filter(rule => rule.status === "verified");
      expect(snapshot.traffic).toEqual(traffic);
      const sourceIds = new Set([
        ...(isLiabilityNegligenceVerified(entry)
          ? entry.negligence.sourceIds
          : []),
        ...traffic.flatMap(rule => rule.sourceIds),
      ]);
      expect(snapshot.sources).toEqual(
        entry.sources.filter(item => sourceIds.has(item.id))
      );
    }
  });
});
