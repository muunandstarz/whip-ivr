import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import ts from "typescript";
import { draftIdForTab, saveContextIsCurrent } from "../lib/docgenDraftState";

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
const supportedCode = ts.transpileModule(local("genericSaveSupported"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const supportsSave = new Function("context", `with (context) { ${supportedCode}\nreturn genericSaveSupported; }`) as (context: Record<string, any>) => boolean;

type Draft = { id: number; tabKey: string; formData: unknown };
type SaveCall = { payload: Record<string, unknown>; resolve: (draft: Draft) => void };

function harness() {
  const calls: SaveCall[] = [];
  const context: Record<string, any> = {
    normalizeDocGeneratorTab(value: string) { return value; },
    draftIdForTab, saveContextIsCurrent,
    LOU_DEMAND_HANDOFF_KEY: "lou_demand_handoff",
    activeTab: "lou-calculator",
    activeLabel: "Insurance Direct: Loss of Use",
    currentDraftId: undefined,
    currentFormData: { directDraft: { claimNumber: "LOU-71", dvAmount: "" } },
    formResetKey: 0,
    nativeDraftOrigins: { current: {} },
    nativeFormOrigins: { current: {} },
    genericDraftIdentity: { current: undefined },
    genericSaveInFlight: { current: false },
    draftSaveContext: { current: 0 },
    draftSaveMounted: { current: true },
    draftSaveTab: { current: "lou-calculator" },
    draftSaveStatus: null,
    toast: { success() {}, info() {}, error() {} },
    setCurrentDraftId(value: number | undefined) { context.currentDraftId = value; },
    setCurrentFormData(value: Record<string, unknown>) { context.currentFormData = value; },
    setActiveTab(value: string) { context.activeTab = value; context.draftSaveTab.current = value; },
    setFormResetKey(value: (key: number) => number) { context.formResetKey = value(context.formResetKey); },
    setDraftSaveStatus(value: unknown) { context.draftSaveStatus = value; },
    setLouDemandHandoff() {}, setPreviewPdfUrl() {}, setFullScreenPreview() {},
    setShowMyDocs() {}, setShowSharedTemplates() {},
    sessionStorage: { removeItem() {} },
    markReadMut: { mutate() {} },
    saveDraftMut: {
      mutateAsync(payload: Record<string, unknown>) {
        return new Promise<Draft>(resolve => calls.push({ payload, resolve }));
      },
    },
  };
  // Re-evaluate the source's derived support flag as React would on a tab render.
  Object.defineProperty(context, "genericSaveSupported", { get: () => supportsSave(context) });
  const handlers = new Function("context", `with (context) { ${callbackCode}\nreturn { ${callbackNames.join(", ")} }; }`)(context) as {
    handleSaveDraft: () => Promise<void>;
    handleClearForm: () => void;
    handleSelectTab: (tab: string) => void;
    handleLoadDraft: (draft: Draft & { status?: string }) => void;
    handleLoadSharedTemplate: (draft: Draft) => void;
  };
  return { context, calls, handlers };
}

function save(result: ReturnType<typeof harness>, formData?: Record<string, unknown>) {
  if (formData) result.context.currentFormData = formData;
  const previousCount = result.calls.length;
  const completion = result.handlers.handleSaveDraft();
  expect(result.calls).toHaveLength(previousCount + 1);
  const call = result.calls.at(-1)!;
  return {
    payload: call.payload,
    async complete(draft: Draft) {
      call.resolve(draft);
      await completion;
      expect(result.context.genericSaveInFlight.current).toBe(false);
    },
  };
}

const savedLou = { id: 71, tabKey: "lou-calculator", formData: {} };

describe("Document Generator native DV/LOU draft-source isolation", () => {
  it("keeps loaded LOU 71 and its edited form through DV and back to LOU", async () => {
    const result = harness();
    result.handlers.handleLoadDraft({ id: 71, tabKey: "lou-calculator", formData: { directDraft: { claimNumber: "LOU-71" } } });
    result.context.currentFormData = { directDraft: { claimNumber: "LOU-71", dvAmount: "1250" } };
    result.handlers.handleSelectTab("dv-calculator");
    result.handlers.handleSelectTab("lou-calculator");
    expect(result.context.currentDraftId).toBe(71);
    expect(result.context.currentFormData).toEqual({ directDraft: { claimNumber: "LOU-71", dvAmount: "1250" } });
    const call = save(result);
    expect(call.payload.draftId).toBe(71);
    await call.complete(savedLou);
  });

  it("does not carry a foreign tab draft into LOU", async () => {
    const result = harness();
    result.context.activeTab = "denial";
    result.context.draftSaveTab.current = "denial";
    result.handlers.handleLoadDraft({ id: 44, tabKey: "denial", formData: { denial: { member: "Foreign" } } });
    result.handlers.handleSelectTab("lou-calculator");
    expect(result.context.currentDraftId).toBeUndefined();
    const call = save(result);
    expect(call.payload.draftId).toBeUndefined();
    await call.complete(savedLou);
  });

  it("always detaches a shared LOU template from draft 71", async () => {
    const result = harness();
    result.handlers.handleLoadDraft({ id: 71, tabKey: "lou-calculator", formData: { directDraft: { claimNumber: "LOU-71" } } });
    result.handlers.handleLoadSharedTemplate({ id: 900, tabKey: "lou-calculator", formData: { directDraft: { claimNumber: "TEMPLATE" } } });
    expect(result.context.currentDraftId).toBeUndefined();
    const call = save(result);
    expect(call.payload).toMatchObject({ tabKey: "lou-calculator", formData: { directDraft: { claimNumber: "TEMPLATE" } } });
    expect(call.payload.draftId).toBeUndefined();
    await call.complete({ ...savedLou, id: 72 });
  });

  it("uses the same-source ID for an ordinary loaded-draft edit", async () => {
    const result = harness();
    result.handlers.handleLoadDraft({ id: 71, tabKey: "lou-calculator", formData: { directDraft: { claimNumber: "LOU-71" } } });
    const call = save(result, { directDraft: { claimNumber: "LOU-71", days: 12 } });
    expect(call.payload).toMatchObject({ draftId: 71, formData: { directDraft: { claimNumber: "LOU-71", days: 12 } } });
    await call.complete(savedLou);
  });

  it("does not let a delayed obsolete save adopt an ID after navigation or shared-template load", async () => {
    const result = harness();
    const first = save(result);
    result.handlers.handleSelectTab("dv-calculator");
    result.handlers.handleLoadSharedTemplate({ id: 900, tabKey: "lou-calculator", formData: { directDraft: { claimNumber: "TEMPLATE" } } });
    await first.complete(savedLou);
    expect(result.context.currentDraftId).toBeUndefined();
    const next = save(result);
    expect(next.payload.draftId).toBeUndefined();
    await next.complete({ ...savedLou, id: 72 });
  });

  it("clears the native source binding explicitly without erasing unrelated tab state", async () => {
    const result = harness();
    result.handlers.handleLoadDraft({ id: 71, tabKey: "lou-calculator", formData: { directDraft: { claimNumber: "LOU-71" } } });
    result.context.nativeDraftOrigins.current.denial = 44;
    result.context.nativeFormOrigins.current.denial = { member: "Unrelated" };
    result.handlers.handleClearForm();
    expect(result.context.currentDraftId).toBeUndefined();
    expect(result.context.currentFormData).toEqual({});
    expect(result.context.nativeDraftOrigins.current.denial).toBe(44);
    expect(result.context.nativeFormOrigins.current.denial).toEqual({ member: "Unrelated" });
    const call = save(result);
    expect(call.payload.draftId).toBeUndefined();
    await call.complete({ ...savedLou, id: 72 });
  });

  it("reopens a preserved header run by scalar reference and never updates that finalized row", async () => {
    for (const record of [
      { id: 7755, tabKey: "estimate-header-swap", formData: { version: 1, privateMetadata: "not a browser draft" } },
      { id: 7755, tabKey: "estimate-header-swap", status: "finalized", formData: { claimNumber: "FINALIZED" } },
    ]) {
      const result = harness();
      result.handlers.handleLoadDraft(record);
      expect(result.context.currentDraftId).toBeUndefined();
      expect(result.context.currentFormData).toEqual({ savedHeaderSwapId: 7755 });
      const call = save(result);
      expect(call.payload).toMatchObject({ tabKey: "estimate-header-swap", formData: { savedHeaderSwapId: 7755 } });
      expect(call.payload.draftId).toBeUndefined();
      await call.complete({ id: 7757, tabKey: "estimate-header-swap", formData: { savedHeaderSwapId: 7755 } });
      const repeat = save(result);
      expect(repeat.payload.draftId).toBe(7757);
      expect(repeat.payload.draftId).not.toBe(7755);
      await repeat.complete({ id: 7757, tabKey: "estimate-header-swap", formData: { savedHeaderSwapId: 7755 } });
    }
  });

  it("keeps a real scalar header draft editable before a saved-run reference exists", async () => {
    const result = harness();
    result.handlers.handleLoadDraft({ id: 7756, tabKey: "estimate-header-swap", formData: { claimNumber: "SYNTHETIC-42" } });
    const call = save(result);
    expect(call.payload).toMatchObject({ draftId: 7756, formData: { claimNumber: "SYNTHETIC-42" } });
    expect(source).toContain('!(draft.tabKey === "estimate-header-swap" && draft.status === "finalized")');
    await call.complete({ id: 7756, tabKey: "estimate-header-swap", formData: { claimNumber: "SYNTHETIC-42" } });
  });
});
