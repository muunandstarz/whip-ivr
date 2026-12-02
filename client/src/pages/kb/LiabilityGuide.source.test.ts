import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
const root = process.cwd();
const source = readFileSync(
  path.join(root, "client/src/pages/kb/LiabilityGuide.tsx"),
  "utf8"
);
const backend = readFileSync(path.join(root, "server/routers/kb.ts"), "utf8");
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
    `${js}; return {STATES, ACCIDENT_TYPES, DAMAGE_LOCATIONS, POLICE_REPORT_OPTIONS};`
  )();
}
describe("Liability source preservation", () => {
  it("preserves every rendered reference text node while improving only section structure and theme classes", () => {
    const start = source.indexOf("{/* ── Always Do This First");
    const end = source.lastIndexOf("</section>") + "</section>".length;
    expect(jsxText(source.slice(start, end))).toEqual(
      jsxText(baseline.reference)
    );
  });
  it("preserves all original state, accident, damage and police option values/labels", () => {
    expect(
      values(
        source.slice(
          source.indexOf("const STATES ="),
          source.indexOf("function Accordion")
        )
      )
    ).toEqual(values(baseline.constants));
  });
  it("preserves original backend STATE_RULES and full fault user prompt with no legal rewriting", () => {
    expect(
      backend.slice(
        backend.indexOf("const STATE_RULES:"),
        backend.indexOf("// Preview input")
      )
    ).toBe(baseline.stateRules);
    const promptStart = backend.indexOf(
      "      const prompt = `You are a claims liability analyst"
    );
    expect(
      backend.slice(
        promptStart,
        backend.indexOf(
          "      const response = await invokeClaimsAdviceClaude",
          promptStart
        )
      )
    ).toBe(baseline.faultPrompt);
    expect(backend).not.toContain("claimsWorkspace.saveScene");
  });
});
