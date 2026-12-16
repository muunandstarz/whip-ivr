import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import ts from "typescript";
import { TEAM_RELEASE_NOTES } from "../../../shared/teamReleaseNotes";
const source = readFileSync(new URL("./DocGenerator.tsx", import.meta.url), "utf8");
const tree = ts.createSourceFile("DocGenerator.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const tab = tree.statements.find(item => ts.isFunctionDeclaration(item) && item.name?.text === "SubroDemandTab") as ts.FunctionDeclaration;
const text = tab.getText(tree);
const total = tab.body!.statements.find(item => ts.isVariableStatement(item) && item.declarationList.declarations.some(declaration => declaration.name.getText(tree) === "total"))!;
const totalCode = ts.transpileModule(total.getText(tree), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
function amount(form: Record<string, string>) { return new Function("form", `${totalCode}; return total;`)(form); }
const parent = tree.statements.find(item => ts.isFunctionDeclaration(item) && item.name?.text === "DocGenerator") as ts.FunctionDeclaration;
function callback(name: string) {
  const statement = parent.body!.statements.find(item => ts.isVariableStatement(item) && item.declarationList.declarations.some(declaration => declaration.name.getText(tree) === name))!;
  const code = ts.transpileModule(statement.getText(tree), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  return new Function("context", `with(context) { ${code}; return ${name}; }`);
}
function draftContext() {
  const context: Record<string, any> = {
    activeTab: "subro-demand", activeLabel: "Subro", draftSaveContext: { current: 0 }, formResetKey: 0,
    currentFormData: { scalar: "old" }, currentDraftId: 12, normalizeDocGeneratorTab: (value: string) => value,
    setActiveTab(value: string) { context.activeTab = value; }, setCurrentDraftId(value: number | undefined) { context.currentDraftId = value; },
    setCurrentFormData(value: unknown) { context.currentFormData = value; },
    setFormResetKey(update: (value: number) => number) { context.formResetKey = update(context.formResetKey); },
    setShowMyDocs() {}, setShowSharedTemplates() {}, setPreviewPdfUrl() {}, setFullScreenPreview() {},
    toast: { info() {}, success() {} }, markReadMut: { mutate() {} },
  };
  return context;
}
describe("actual native Subro tab packet integration", () => {
  it("retains repair and total-loss damage arithmetic independently of enclosures", () => {
    expect(amount({ demandType: "repair", repair: "4999.99", tow: "15.01", storage: "10", dv: "100", lou: "20", adminFee: "999", salesTax: "888", salvageDeducted: "999" })).toBe("5145.00");
    expect(amount({ demandType: "total-loss", valuation: "12000", tow: "100", storage: "200", adminFee: "15", salesTax: "200", salvageDeducted: "1500", dv: "50", lou: "75" })).toBe("11140.00");
    expect(amount({ demandType: "repair" })).toBe("0.00");
  });
  it("uses native build output and repair amount only, preserving separate prefill and LOU support", () => {
    expect(text).toContain('buildLetter={() => new Uint8Array(buildSubroDoc().output("arraybuffer"))}');
    expect(text).toContain("estimateAmount={form.repair}");
    expect(text).toContain("parseEstimateMutation.mutateAsync");
    expect(text).toContain("appendLouSupportingSchedule(doc, louSupportingSchedule)");
    expect(text).toContain("JSON.stringify([form, selectedAttachments, handlerName, handlerExtension, claimEmail, today, buildLouSupportingSchedule()])");
    expect(text).not.toContain("<PreviewPanel"); expect(text).not.toContain("downloadPDF(");
    expect(text).not.toContain("onDraftChange"); expect(text).not.toContain("setCurrentFormData");
    expect(source).toContain('case "subro-demand": return <SubroDemandTab');
    expect(source).toContain('case "carrier-rebuttal": return <CarrierRebuttalTab');
    expect(source).toContain('case "lou-calculator": return <LOUCalculatorTab');
  });
  it.each(["handleLoadDraft", "handleLoadSharedTemplate"])("%s remounts same-tab Subro rather than retaining old packet sources", name => {
    const context = draftContext(); const fn = callback(name)(context);
    fn({ id: 34, tabKey: "subro-demand", formData: { scalar: "restored" } });
    expect(context.formResetKey).toBe(1); expect(context.currentFormData).toEqual({ scalar: "restored" });
    expect(context.draftSaveContext.current).toBe(1);
  });
  it("Clear Form retires the packet through the existing keyed parent remount", () => {
    const context = draftContext(); callback("handleClearForm")(context)();
    expect(context.formResetKey).toBe(1); expect(context.currentFormData).toEqual({}); expect(context.currentDraftId).toBeUndefined();
    expect(source).toContain('key={`${activeTab}-${formResetKey}`}');
  });
  it("has one compact affected-page-linked note with the current required-image policy", () => {
    const note = TEAM_RELEASE_NOTES.find(item => item.id === "release-subro-photos-packet-20261216")!;
    expect(note.actionHref).toBe("/doc-generator?tab=subro-demand"); expect(note.message).toContain("require actual photo evidence");
    expect(note.message).toContain("above $5,000 require the ZIP"); expect(note.message.length).toBeLessThan(600);
  });
});
