import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import ts from "typescript";
const source = readFileSync(new URL("./DocGenerator.tsx", import.meta.url), "utf8");
const tree = ts.createSourceFile("DocGenerator.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function declaration(name: string) {
  const statement = tree.statements.find(statement => ts.isFunctionDeclaration(statement) ? statement.name?.text === name : ts.isVariableStatement(statement) && statement.declarationList.declarations.some(item => item.name.getText(tree) === name));
  if (!statement) throw new Error(`Missing ${name}`);
  return statement.getText(tree);
}
const normalizeCode = ts.transpileModule(`${declaration("LEGACY_KLUTCH_TAB_IDS")}\n${declaration("normalizeDocGeneratorTab")}`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const normalize = new Function(`${normalizeCode}\nreturn normalizeDocGeneratorTab;`)() as (value: string | undefined) => string;
const pageBody = declaration("DocGenerator");

describe("Document Generator Total Loss notice integration", () => {
  it("recognizes the new URL and retains every existing normalized destination", () => {
    expect(normalize("tl-notice-letters")).toBe("tl-notice-letters");
    for (const value of ["tl-settlement", "blank-letterhead", "pending-closure", "payment-receipt", "subro-demand", "pip-bill-review", "acord-certificate"]) expect(normalize(value)).toBe(value);
    expect(normalize("coi-whip")).toBe("klutch-policy-documents"); expect(normalize("unknown")).toBe("blank-letterhead");
  });
  it("groups notices and the existing settlement form together under Total Loss for both navigation surfaces", () => {
    const nav = declaration("NAV_GROUPS");
    expect(nav).toMatch(/label: "Total Loss",\s*items: \[\s*\{ id: "tl-notice-letters", label: "TL Notice Letters", icon: Mail \},\s*\{ id: "tl-settlement", label: "TL Settlement & Release", icon: FileCheck \}/);
    expect(source).toContain('onChange={(event) => handleSelectTab(event.target.value as DocGenTab)}');
    expect(source.match(/onClick=\{\(\) => handleSelectTab\(item.id\)\}/g)).toHaveLength(2);
  });
  it("mounts the scalar draft-aware form with the existing official logo and leaves settlement signing unchanged", () => {
    expect(pageBody).toContain('case "tl-notice-letters": return <TlNoticeLetters initialDraft={currentFormData} onDraftChange={setCurrentFormData} logoBase64={WHIP_LOGO_B64} />;');
    expect(pageBody).toContain('case "tl-settlement": return <TotalLossWorkspace />;');
  });
  it("key-remounts notice drafts/shared templates and clears unrelated draft identity on navigation", () => {
    expect(source.match(/"acord-certificate", "tl-notice-letters", "subro-rebuttal", "storage-mitigation", "estimate-header-swap"\]\.includes\(/g)).toHaveLength(2);
    expect(source).toContain('if (["tl-notice-letters", "subro-rebuttal", "storage-mitigation", "estimate-header-swap"].includes(t.tabKey) || ["tl-notice-letters", "subro-rebuttal", "storage-mitigation", "estimate-header-swap"].includes(activeTab)) setCurrentDraftId(undefined);');
    expect(source).toContain('const handleSelectTab = (next: DocGenTab) => {');
    expect(source.match(/next !== activeTab && \(\["tl-notice-letters", "subro-rebuttal", "storage-mitigation", "estimate-header-swap"\]\.includes\(next\) \|\| \["tl-notice-letters", "subro-rebuttal", "storage-mitigation", "estimate-header-swap"\]\.includes\(activeTab\)\)/g)).toHaveLength(2);
    expect(source).toContain('key={`${activeTab}-${formResetKey}`}');
  });
});

// Execute the parent callbacks themselves, isolating only tRPC/storage/UI side effects.
const parent = tree.statements.find(statement => ts.isFunctionDeclaration(statement) && statement.name?.text === "DocGenerator") as ts.FunctionDeclaration;
function parentLocal(name: string) {
  const statement = parent.body!.statements.find(statement => ts.isVariableStatement(statement) && statement.declarationList.declarations.some(item => item.name.getText(tree) === name));
  if (!statement) throw new Error(`Missing parent callback ${name}`);
  return statement.getText(tree);
}
const callbacks = ["handleSaveDraft", "handleClearForm", "handleSelectTab", "handleLoadDraft", "handleLoadSharedTemplate"];
const destinationEffect = parent.body!.statements.find(statement => ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression) && statement.expression.expression.getText(tree) === "useEffect" && statement.getText(tree).includes("new URLSearchParams(search)")) as ts.ExpressionStatement;
const destinationCallback = (destinationEffect.expression as ts.CallExpression).arguments[0].getText(tree);
const callbackCode = ts.transpileModule(`${callbacks.map(parentLocal).join("\n")}\nconst applyIncomingDestination = ${destinationCallback};`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
function deferredDraftHarness() {
  const calls: { payload: Record<string, unknown>; onSuccess: (draft: { id: number }) => void }[] = [];
  const context: Record<string, any> = {
    activeTab: "tl-notice-letters", activeLabel: "TL Notice Letters", currentDraftId: undefined,
    currentFormData: { tlNoticeDraft: { claimantName: "First Claimant" } }, formResetKey: 0,
    draftSaveContext: { current: 0 }, draftSaveMounted: { current: true }, draftSaveTab: { current: "tl-notice-letters" },
    normalizeDocGeneratorTab: normalize, search: "", directInitialTab: undefined,
    toast: { success() {}, info() {} }, markReadMut: { mutate() {} },
    setPreviewPdfUrl() {}, setFullScreenPreview() {}, setShowMyDocs() {}, setShowSharedTemplates() {},
    saveDraftMut: { mutate(payload: Record<string, unknown>, options: { onSuccess: (draft: { id: number }) => void }) { calls.push({ payload, onSuccess: options.onSuccess }); } },
  };
  context.setActiveTab = (value: string) => { context.activeTab = value; context.draftSaveTab.current = value; };
  context.setCurrentDraftId = (value: number | undefined) => { context.currentDraftId = value; };
  context.setCurrentFormData = (value: unknown) => { context.currentFormData = value; };
  context.setFormResetKey = (value: (key: number) => number) => { context.formResetKey = value(context.formResetKey); };
  const handlers = new Function("context", `with (context) { ${callbackCode}\nreturn { ${callbacks.join(",")}, applyIncomingDestination }; }`)(context) as Record<string, (...args: any[]) => void>;
  return { context, calls, handlers };
}

describe("Document Generator delayed notice draft-save regression", () => {
  it("adopts a returned ID for the same active draft, including ordinary edits", () => {
    const { context, calls, handlers } = deferredDraftHarness();
    handlers.handleSaveDraft(); context.currentFormData = { tlNoticeDraft: { claimantName: "Edited Claimant" } };
    calls[0].onSuccess({ id: 101 }); handlers.handleSaveDraft();
    expect(calls[1].payload).toMatchObject({ draftId: 101, tabKey: "tl-notice-letters", formData: context.currentFormData });
  });
  it("does not restore a retired ID after Clear form", () => {
    const { context, calls, handlers } = deferredDraftHarness();
    handlers.handleSaveDraft(); handlers.handleClearForm(); calls[0].onSuccess({ id: 101 });
    context.currentFormData = { tlNoticeDraft: { claimantName: "New Claimant" } }; handlers.handleSaveDraft();
    expect(calls[1].payload.draftId).toBeUndefined(); expect(context.formResetKey).toBe(1);
    expect(calls[1].payload.formData).toEqual({ tlNoticeDraft: { claimantName: "New Claimant" } });
  });
  it("does not attach an old notice ID to another destination after navigation", () => {
    const { context, calls, handlers } = deferredDraftHarness();
    handlers.handleSaveDraft(); handlers.handleSelectTab("denial"); calls[0].onSuccess({ id: 101 }); handlers.handleSaveDraft();
    expect(calls[1].payload.tabKey).toBe("denial"); expect(calls[1].payload.draftId).toBeUndefined(); expect(context.currentFormData).toEqual({});
  });
  it("does not replace a loaded draft's identity or fields with an older completion", () => {
    const { calls, handlers } = deferredDraftHarness();
    handlers.handleSaveDraft(); handlers.handleLoadDraft({ id: 202, tabKey: "tl-notice-letters", formData: { tlNoticeDraft: { claimantName: "Loaded Claimant" } } });
    calls[0].onSuccess({ id: 101 }); handlers.handleSaveDraft();
    expect(calls[1].payload).toMatchObject({ draftId: 202, formData: { tlNoticeDraft: { claimantName: "Loaded Claimant" } } });
  });
  it("keeps a loaded shared notice template separate from the retired draft", () => {
    const { calls, handlers } = deferredDraftHarness();
    handlers.handleSaveDraft(); handlers.handleLoadSharedTemplate({ id: 303, tabKey: "tl-notice-letters", formData: { tlNoticeDraft: { claimantName: "Template Claimant" } } });
    calls[0].onSuccess({ id: 101 }); handlers.handleSaveDraft();
    expect(calls[1].payload.draftId).toBeUndefined(); expect(calls[1].payload.formData).toEqual({ tlNoticeDraft: { claimantName: "Template Claimant" } });
  });
  it("retires a save on an incoming bookmarked destination", () => {
    const { context, calls, handlers } = deferredDraftHarness();
    handlers.handleSaveDraft(); context.search = "?tab=pending-closure"; handlers.applyIncomingDestination(); calls[0].onSuccess({ id: 101 }); handlers.handleSaveDraft();
    expect(calls[1].payload.tabKey).toBe("pending-closure"); expect(calls[1].payload.draftId).toBeUndefined();
  });
  it("ignores completions after unmount, a tab mismatch, or a leave-and-return transition", () => {
    for (const scenario of ["unmount", "mismatch", "return"]) {
      const { context, calls, handlers } = deferredDraftHarness(); handlers.handleSaveDraft();
      if (scenario === "unmount") context.draftSaveMounted.current = false;
      else if (scenario === "mismatch") context.draftSaveTab.current = "denial";
      else { handlers.handleSelectTab("denial"); handlers.handleSelectTab("tl-notice-letters"); }
      calls[0].onSuccess({ id: 101 }); expect(context.currentDraftId).toBeUndefined();
    }
  });
  it("keeps list refresh independent of per-context draft-ID adoption", () => {
    const mutation = parentLocal("saveDraftMut");
    expect(mutation).toContain("draftsQ.refetch()"); expect(mutation).not.toContain("setCurrentDraftId");
    expect(pageBody).toContain("draftSaveMounted.current = false; draftSaveContext.current += 1;");
  });
});


describe.each(["subro-rebuttal", "storage-mitigation"])("Document Generator SOP draft lifecycle: %s", tab => {
  function sopHarness() {
    const result = deferredDraftHarness();
    result.context.activeTab = tab; result.context.draftSaveTab.current = tab;
    result.context.currentFormData = tab === "subro-rebuttal" ? { pdSubroRebuttalDraft: { carrierName: "Synthetic Carrier" } } : { storageMitigationVariant: "b", storageMitigationSopDraft: { claimantName: "Synthetic Claimant" } };
    return result;
  }
  it("recognizes its direct link and keeps old tools available", () => {
    expect(normalize(tab)).toBe(tab);
    expect(normalize("carrier-rebuttal")).toBe("carrier-rebuttal");
    expect(normalize("storage-mitigation")).toBe("storage-mitigation");
  });
  it("loads scalar data through a keyed remount and retires an older Save result", () => {
    const { context, calls, handlers } = sopHarness(); handlers.handleSaveDraft();
    handlers.handleLoadDraft({ id: 900, tabKey: tab, formData: { scalar: "loaded" } }); calls[0].onSuccess({ id: 101 });
    handlers.handleSaveDraft(); expect(calls[1].payload).toMatchObject({ tabKey: tab, draftId: 900, formData: { scalar: "loaded" } }); expect(context.formResetKey).toBe(1);
  });
  it("does not attach a previous draft ID to a shared SOP template", () => {
    const { context, calls, handlers } = sopHarness(); context.currentDraftId = 505; handlers.handleSaveDraft();
    handlers.handleLoadSharedTemplate({ id: 600, tabKey: tab, formData: { scalar: "template" } }); calls[0].onSuccess({ id: 101 }); handlers.handleSaveDraft();
    expect(calls[1].payload).toMatchObject({ tabKey: tab, formData: { scalar: "template" } }); expect(calls[1].payload.draftId).toBeUndefined(); expect(context.formResetKey).toBe(1);
  });
  it("clears the real scalar context and rejects a delayed old ID", () => {
    const { context, calls, handlers } = sopHarness(); handlers.handleSaveDraft(); handlers.handleClearForm(); calls[0].onSuccess({ id: 101 }); handlers.handleSaveDraft();
    expect(calls[1].payload.formData).toEqual({}); expect(calls[1].payload.draftId).toBeUndefined(); expect(context.formResetKey).toBe(1);
  });
  it("navigation away retires saved identity and data without changing the destination", () => {
    const { context, calls, handlers } = sopHarness(); handlers.handleSaveDraft(); handlers.handleSelectTab("denial"); calls[0].onSuccess({ id: 101 }); handlers.handleSaveDraft();
    expect(calls[1].payload).toMatchObject({ tabKey: "denial", formData: {} }); expect(calls[1].payload.draftId).toBeUndefined(); expect(context.formResetKey).toBe(1);
  });
});
