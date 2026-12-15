import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import ts from "typescript";

const source = readFileSync(new URL("./DocGenerator.tsx", import.meta.url), "utf8");
const tree = ts.createSourceFile("DocGenerator.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const parent = tree.statements.find(statement => ts.isFunctionDeclaration(statement) && statement.name?.text === "DocGenerator") as ts.FunctionDeclaration;

function local(name: string) {
  const statement = parent.body!.statements.find(statement => ts.isVariableStatement(statement) && statement.declarationList.declarations.some(item => item.name.getText(tree) === name));
  if (!statement) throw new Error(`Missing parent callback/state ${name}`);
  return statement.getText(tree);
}

const callbackNames = ["handleSaveDraft", "handleClearForm", "handleSelectTab", "handleLoadDraft", "handleLoadSharedTemplate"];
const callbackCode = ts.transpileModule(callbackNames.map(local).join("\n"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

type Draft = { id: number; tabKey: string; formData: unknown };
type SaveCall = { payload: Record<string, unknown>; onSuccess: (draft: Draft) => void };

function harness() {
  const calls: SaveCall[] = [];
  const context: Record<string, any> = {
    normalizeDocGeneratorTab(value: string) { return value; },
    LOU_DEMAND_HANDOFF_KEY: "lou_demand_handoff",
    activeTab: "lou-calculator",
    activeLabel: "Insurance Direct: Loss of Use",
    currentDraftId: undefined,
    currentFormData: { directDraft: { claimNumber: "LOU-71", dvAmount: "" } },
    formResetKey: 0,
    nativeDraftOrigins: { current: {} },
    nativeFormOrigins: { current: {} },
    draftSaveContext: { current: 0 },
    draftSaveMounted: { current: true },
    draftSaveTab: { current: "lou-calculator" },
    toast: { success() {}, info() {}, error() {} },
    setCurrentDraftId(value: number | undefined) { context.currentDraftId = value; },
    setCurrentFormData(value: Record<string, unknown>) { context.currentFormData = value; },
    setActiveTab(value: string) { context.activeTab = value; context.draftSaveTab.current = value; },
    setFormResetKey(value: (key: number) => number) { context.formResetKey = value(context.formResetKey); },
    setLouDemandHandoff() {}, setPreviewPdfUrl() {}, setFullScreenPreview() {},
    setShowMyDocs() {}, setShowSharedTemplates() {},
    sessionStorage: { removeItem() {} },
    markReadMut: { mutate() {} },
    saveDraftMut: { mutate(payload: Record<string, unknown>, options: { onSuccess: (draft: Draft) => void }) { calls.push({ payload, onSuccess: options.onSuccess }); } },
  };
  const handlers = new Function("context", `with (context) { ${callbackCode}\nreturn { ${callbackNames.join(", ")} }; }`)(context) as Record<string, (...args: any[]) => void>;
  return { context, calls, handlers };
}

function save(result: ReturnType<typeof harness>, formData?: Record<string, unknown>) {
  if (formData) result.context.currentFormData = formData;
  result.handlers.handleSaveDraft();
  return result.calls.at(-1)!;
}

describe("Document Generator native DV/LOU draft-source isolation", () => {
  it("keeps loaded LOU 71 and its edited form through DV and back to LOU", () => {
    const result = harness();
    result.handlers.handleLoadDraft({ id: 71, tabKey: "lou-calculator", formData: { directDraft: { claimNumber: "LOU-71" } } });
    result.context.currentFormData = { directDraft: { claimNumber: "LOU-71", dvAmount: "1250" } };
    result.handlers.handleSelectTab("dv-calculator");
    result.handlers.handleSelectTab("lou-calculator");
    expect(result.context.currentDraftId).toBe(71);
    expect(result.context.currentFormData).toEqual({ directDraft: { claimNumber: "LOU-71", dvAmount: "1250" } });
    expect(save(result).payload.draftId).toBe(71);
  });

  it("does not carry a foreign tab draft into LOU", () => {
    const result = harness();
    result.context.activeTab = "denial";
    result.context.draftSaveTab.current = "denial";
    result.handlers.handleLoadDraft({ id: 44, tabKey: "denial", formData: { denial: { member: "Foreign" } } });
    result.handlers.handleSelectTab("lou-calculator");
    expect(result.context.currentDraftId).toBeUndefined();
    expect(save(result).payload.draftId).toBeUndefined();
  });

  it("always detaches a shared LOU template from draft 71", () => {
    const result = harness();
    result.handlers.handleLoadDraft({ id: 71, tabKey: "lou-calculator", formData: { directDraft: { claimNumber: "LOU-71" } } });
    result.handlers.handleLoadSharedTemplate({ id: 900, tabKey: "lou-calculator", formData: { directDraft: { claimNumber: "TEMPLATE" } } });
    expect(result.context.currentDraftId).toBeUndefined();
    expect(save(result).payload).toMatchObject({ tabKey: "lou-calculator", formData: { directDraft: { claimNumber: "TEMPLATE" } } });
    expect(save(result).payload.draftId).toBeUndefined();
  });

  it("uses the same-source ID for an ordinary loaded-draft edit", () => {
    const result = harness();
    result.handlers.handleLoadDraft({ id: 71, tabKey: "lou-calculator", formData: { directDraft: { claimNumber: "LOU-71" } } });
    const call = save(result, { directDraft: { claimNumber: "LOU-71", days: 12 } });
    expect(call.payload).toMatchObject({ draftId: 71, formData: { directDraft: { claimNumber: "LOU-71", days: 12 } } });
  });

  it("does not let a delayed obsolete save adopt an ID after navigation or shared-template load", () => {
    const result = harness();
    const first = save(result);
    result.handlers.handleSelectTab("dv-calculator");
    result.handlers.handleLoadSharedTemplate({ id: 900, tabKey: "lou-calculator", formData: { directDraft: { claimNumber: "TEMPLATE" } } });
    first.onSuccess({ id: 71, tabKey: "lou-calculator", formData: {} });
    expect(result.context.currentDraftId).toBeUndefined();
    expect(save(result).payload.draftId).toBeUndefined();
  });

  it("clears the native source binding explicitly without erasing unrelated tab state", () => {
    const result = harness();
    result.handlers.handleLoadDraft({ id: 71, tabKey: "lou-calculator", formData: { directDraft: { claimNumber: "LOU-71" } } });
    result.handlers.handleClearForm();
    expect(result.context.currentDraftId).toBeUndefined();
    expect(result.context.currentFormData).toEqual({});
    expect(save(result).payload.draftId).toBeUndefined();
  });

  it("reopens a preserved header run by scalar reference and never updates that finalized row", () => {
    const result = harness();
    result.handlers.handleLoadDraft({ id: 7755, tabKey: "estimate-header-swap", formData: { version: 1, privateMetadata: "not a browser draft" } });
    expect(result.context.currentFormData).toEqual({ savedHeaderSwapId: 7755 });
    expect(save(result).payload).toMatchObject({ tabKey: "estimate-header-swap", formData: { savedHeaderSwapId: 7755 } });
    expect(save(result).payload.draftId).toBeUndefined();
  });

  it("keeps a real scalar header draft editable before a saved-run reference exists", () => {
    const result = harness();
    result.handlers.handleLoadDraft({ id: 7756, tabKey: "estimate-header-swap", formData: { claimNumber: "SYNTHETIC-42" } });
    expect(save(result).payload).toMatchObject({ draftId: 7756, formData: { claimNumber: "SYNTHETIC-42" } });
    expect(source).toContain('!(draft.tabKey === "estimate-header-swap" && draft.status === "finalized")');
  });
});
