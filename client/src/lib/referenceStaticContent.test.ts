import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { referenceResources } from "@shared/claimsDeskNavigation";
import staticContent from "./referenceStaticContent.generated.json";
import { REFERENCE_CONTENT_MANIFEST } from "../../../scripts/reference-content-manifest.mjs";
import { extractStaticJsxCopy, generateReferenceContentIndex, OUTPUT_PATH, PROJECT_ROOT, serializedReferenceContentIndex } from "../../../scripts/generate-reference-content-index.mjs";

// The generator never imports/runs this sample, and the manifest never includes tests.
const sample = `
import prompt from "PRIVATE_IMPORT_PATH";
const CSS = "PRIVATE_CSS_TOKEN";
const UNUSED = [{ name: "PRIVATE_FIXTURE_NAME", value: "PRIVATE_FIXTURE_VALUE" }];
function HiddenDocument() { return <p>PRIVATE_DOCUMENT_BUILDER_COPY</p>; }
export default function SafePage() {
  const privateInput = useState("PRIVATE_RUNTIME_INPUT");
  const mutation = trpc.api.useMutation({ prompt: "PRIVATE_API_PROMPT" });
  function makeDocument() { return <p>PRIVATE_NESTED_DOCUMENT_COPY</p>; }
  return <main className="PRIVATE_CLASS_NAME">
    <h1>Public tool heading</h1>
    <p>Visible help <strong>with inline emphasis</strong> and exact copy.</p>
    <p>{flag ? "Public branch alpha" : "Public branch beta"}</p>
    <p>{privateInput} {record.callerName} {workspace.notes}</p>
    <Field label="Public field label" placeholder="Public input example" value="PRIVATE_VALUE_PROP" id="PRIVATE_TECH_ID" onChange={() => mutation({ prompt: "PRIVATE_HANDLER_PROMPT" })} />
    {field("PRIVATE_FIELD_KEY", "Public helper label", privateInput, "Public helper hint")}
    <style>PRIVATE_STYLE_TEXT</style><script>PRIVATE_SCRIPT_TEXT</script>
    <div hidden>PRIVATE_HIDDEN_TEXT</div>
    <button onClick={() => console.log("PRIVATE_EVENT_STRING")}>Public action</button>
  </main>;
}
`;
describe("Reference Hub deterministic static source-copy index", () => {
  it("generates exactly the committed index and detects stale source copy", () => {
    const generated = serializedReferenceContentIndex();
    expect(generated).toBe(fs.readFileSync(path.join(PROJECT_ROOT, OUTPUT_PATH), "utf8"));
    expect(serializedReferenceContentIndex()).toBe(generated);
    expect(generateReferenceContentIndex()).toEqual(staticContent);
  });
  it("explicitly covers every current Hub resource and only indexes local sources", () => {
    const resources = referenceResources({ authenticated: true, admin: true, isImpersonating: false });
    const headerHref = "/doc-generator?tab=estimate-header-swap";
    expect(REFERENCE_CONTENT_MANIFEST.filter(entry => entry.href !== headerHref).map(entry => entry.href)).toEqual(resources.map(resource => resource.href));
    expect(staticContent.coverage.filter(entry => entry.href !== headerHref).map(entry => entry.href)).toEqual(resources.map(resource => resource.href));
    const header = REFERENCE_CONTENT_MANIFEST.filter(entry => entry.href === headerHref);
    expect(header).toHaveLength(1);
    expect(header[0].mode).toBe("static-help-only");
    expect(header[0].sources).toEqual([{ file: "client/src/components/EstimateHeaderSwap.tsx", jsx: ["EstimateHeaderSwap"], helperCalls: {} }]);
    const headerCoverage = staticContent.coverage.filter(entry => entry.href === headerHref);
    expect(headerCoverage).toHaveLength(1);
    const headerPassages = staticContent.passages[headerHref];
    expect(headerCoverage[0].passageCount).toBe(headerPassages.length);
    const headerText = headerPassages.map(passage => passage.text).join(" ");
    expect(headerText).toContain("Estimate header swap");
    expect(headerText).toContain("A warranty page is not required.");
    expect(headerText).not.toMatch(/useMutation|mutateAsync|estimate_header_swap\.py/);
    for (const resource of resources) {
      const coverage = staticContent.coverage.find(entry => entry.href === resource.href)!;
      const passages = staticContent.passages[resource.href as keyof typeof staticContent.passages];
      expect(coverage.passageCount).toBe(passages.length);
      if (resource.external) {
        expect(coverage.mode).toBe("external-metadata-only");
        expect(passages).toEqual([]);
        expect(coverage.sources).toEqual([]);
      } else {
        expect(passages.length).toBeGreaterThan(0);
        expect(coverage.sources.length).toBeGreaterThan(0);
      }
      expect(coverage.sources.every(file => /^client\/src\/(pages|components)\/.+\.(tsx|ts)$/.test(file) && !/(test|fixture|\.facts)/i.test(file))).toBe(true);
    }
  });
  it("extracts visible JSX, placeholders and approved helper labels without code/runtime values", () => {
    const passages = extractStaticJsxCopy(sample, "SafePage", { field: [1, 3] });
    expect(passages).toContain("Public tool heading");
    expect(passages).toContain("Visible help with inline emphasis and exact copy.");
    expect(passages).toContain("Public field label Public input example");
    expect(passages).toContain("Public helper label · Public helper hint");
    expect(passages.join(" ")).not.toContain("PRIVATE_");
    expect(passages.join(" ")).not.toMatch(/callerName|workspace\.notes|useMutation|useState/);
  });
  it("never merges unrelated blocks or mutually exclusive branch copy into one passage", () => {
    const passages = extractStaticJsxCopy(sample, "SafePage", { field: [1, 3] });
    expect(passages).toContain("Public branch alpha");
    expect(passages).toContain("Public branch beta");
    expect(passages.some(text => text.includes("alpha") && text.includes("beta"))).toBe(false);
    expect(passages.some(text => text.includes("Public tool heading") && text.includes("Visible help"))).toBe(false);
  });
  it("uses only central structured legal records and neutral legal UI notes, never legacy law datasets", () => {
    const legal = REFERENCE_CONTENT_MANIFEST.filter(entry => entry.mode === "structured-legal-and-neutral-help");
    for (const entry of legal) {
      expect(entry.sources).toHaveLength(1);
      expect(entry.sources[0].file).toBe("client/src/pages/kb/LiabilityLawReference.tsx");
      expect(entry.sources[0].jsx).toBeUndefined();
      expect(entry.sources[0].data.map(config => config.name)).toEqual(["SNAPSHOT_NOTE", "APPLICATION_NOTE", "REFERENCE_NOTE"]);
    }
    const coverage = REFERENCE_CONTENT_MANIFEST.find(entry => entry.href === "/kb/reference-hub")!;
    expect(coverage.sources.flatMap(source => source.data?.map(config => config.name) ?? [])).not.toContain("STATE_DATA");
    expect(Object.keys(staticContent.sourceHashes)).not.toContain("client/src/pages/kb/ReferenceHub.facts.json");
    expect(Object.keys(staticContent.sourceHashes)).not.toContain("client/src/pages/kb/LiabilityGuide.matrix.ts");
  });
  it("keeps calculator sources scoped to their actual tabs, excluding PDF builders and unrelated templates", () => {
    const expected = { "/doc-generator?tab=lou-calculator": "LOUCalculatorTab", "/doc-generator?tab=subro-demand": "SubroDemandTab", "/doc-generator?tab=tl-settlement": "TLSettlementTab" };
    for (const [href, scope] of Object.entries(expected)) {
      const entry = REFERENCE_CONTENT_MANIFEST.find(entry => entry.href === href)!;
      const docgen = entry.sources.find(source => source.file.endsWith("/DocGenerator.tsx"))!;
      expect(docgen.jsx).toEqual([scope]);
      expect(docgen.data).toBeUndefined();
    }
  });
});
