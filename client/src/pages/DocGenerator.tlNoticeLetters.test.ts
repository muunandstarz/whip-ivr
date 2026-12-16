import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import ts from "typescript";
import { draftIdForTab, saveContextIsCurrent } from "../lib/docgenDraftState";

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
const navigationTabs = [...new Set([...declaration("NAV_GROUPS").matchAll(/id: "([^"]+)"/g)].map(match => normalize(match[1])))];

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
    expect(navigationTabs).toEqual(expect.arrayContaining(["tl-notice-letters", "subro-rebuttal", "storage-mitigation", "estimate-header-swap", "lou-calculator", "denial"]));
    // Every different destination starts detached; only the native LOU source
    // may restore its own bound identity and edited fields on a later return.
    for (const origin of navigationTabs) {
      for (const destination of navigationTabs.filter(tab => tab !== origin)) {
        const { context, handlers } = deferredDraftHarness();
        const fields = { scalar: `Loaded ${origin}` };
        handlers.handleLoadDraft({ id: 505, tabKey: origin, formData: fields });
        expect(context.formResetKey).toBe(1);
        handlers.handleSelectTab(origin);
        expect(context.formResetKey).toBe(1);
        expect(context.currentDraftId).toBe(505);
        handlers.handleSelectTab(destination);
        expect(context.activeTab).toBe(destination);
        expect(context.currentDraftId).toBeUndefined();
        expect(context.genericDraftIdentity.current).toBeUndefined();
        expect(context.currentFormData).toEqual({});
        expect(context.formResetKey).toBe(2);
        handlers.handleSelectTab(origin);
        expect(context.formResetKey).toBe(3);
        expect(context.currentDraftId).toBe(origin === "lou-calculator" ? 505 : undefined);
        expect(context.currentFormData).toEqual(origin === "lou-calculator" ? fields : {});
        handlers.handleLoadSharedTemplate({ id: 600, tabKey: origin, formData: { scalar: "Shared copy" } });
        expect(context.formResetKey).toBe(4);
        expect(context.currentDraftId).toBeUndefined();
        expect(context.genericDraftIdentity.current).toBeUndefined();
        expect(context.currentFormData).toEqual({ scalar: "Shared copy" });
      }
    }
    expect(source).toContain('key={`${activeTab}-${formResetKey}`}');
  });
});

// Execute the parent callbacks and mutation success hook themselves, isolating
// only tRPC transport/storage/UI effects, not save-context or identity helpers.
const parent = tree.statements.find(statement => ts.isFunctionDeclaration(statement) && statement.name?.text === "DocGenerator") as ts.FunctionDeclaration;
function parentLocal(name: string) {
  const statement = parent.body!.statements.find(statement => ts.isVariableStatement(statement) && statement.declarationList.declarations.some(item => item.name.getText(tree) === name));
  if (!statement) throw new Error(`Missing parent callback ${name}`);
  return statement.getText(tree);
}
const callbacks = ["handleSaveDraft", "handleClearForm", "handleSelectTab", "handleLoadDraft", "handleLoadSharedTemplate"];
const destinationEffect = parent.body!.statements.find(statement => ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression) && statement.expression.expression.getText(tree) === "useEffect" && statement.getText(tree).includes("new URLSearchParams(search)")) as ts.ExpressionStatement;
const destinationCallback = (destinationEffect.expression as ts.CallExpression).arguments[0].getText(tree);
const callbackCode = ts.transpileModule(`${parentLocal("saveDraftMut")}\n${callbacks.map(parentLocal).join("\n")}\nconst applyIncomingDestination = ${destinationCallback};`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const supportedCode = ts.transpileModule(parentLocal("genericSaveSupported"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const supportsSave = new Function("context", `with (context) { ${supportedCode}\nreturn genericSaveSupported; }`) as (context: Record<string, any>) => boolean;
type SavedDraft = { id: number };
type DeferredCall = { payload: Record<string, unknown>; resolve: (draft: SavedDraft) => void; reject: (error: Error) => void };
function deferredDraftHarness() {
  const calls: DeferredCall[] = [];
  const context: Record<string, any> = {
    activeTab: "tl-notice-letters", activeLabel: "TL Notice Letters", currentDraftId: undefined,
    currentFormData: { tlNoticeDraft: { claimantName: "First Claimant" } }, formResetKey: 0,
    draftSaveContext: { current: 0 }, draftSaveMounted: { current: true }, draftSaveTab: { current: "tl-notice-letters" },
    genericSaveInFlight: { current: false }, genericDraftIdentity: { current: undefined },
    nativeDraftOrigins: { current: {} }, nativeFormOrigins: { current: {} },
    draftIdForTab, saveContextIsCurrent,
    normalizeDocGeneratorTab: normalize, search: "", directInitialTab: undefined,
    LOU_DEMAND_HANDOFF_KEY: "lou_demand_handoff", sessionStorage: { removeItem() {} }, setLouDemandHandoff() {},
    toast: { success() {}, info() {}, error() {} }, markReadMut: { mutate() {} },
    setPreviewPdfUrl() {}, setFullScreenPreview() {}, setShowSharedTemplates() {},
    showMyDocs: false, refreshCount: 0,
    draftsQ: { refetch() { context.refreshCount += 1; return Promise.resolve(); } },
    trpc: { docgen: { saveDraft: { useMutation(options?: { onSuccess?: (draft: SavedDraft) => unknown }) {
      return { mutateAsync(payload: Record<string, unknown>) {
        return new Promise<SavedDraft>((resolve, reject) => calls.push({ payload, resolve, reject })).then(draft => {
          options?.onSuccess?.(draft);
          return draft;
        });
      } };
    } } } },
  };
  // A tab change causes a render in the component; derive the support flag from
  // its actual source instead of freezing the first tab's value in this harness.
  Object.defineProperty(context, "genericSaveSupported", { get: () => supportsSave(context) });
  context.setActiveTab = (value: string) => { context.activeTab = value; context.draftSaveTab.current = value; };
  context.setCurrentDraftId = (value: number | undefined) => { context.currentDraftId = value; };
  context.setCurrentFormData = (value: unknown) => { context.currentFormData = value; };
  context.setFormResetKey = (value: (key: number) => number) => { context.formResetKey = value(context.formResetKey); };
  context.setDraftSaveStatus = (value: unknown) => { context.draftSaveStatus = value; };
  context.setShowMyDocs = (value: boolean) => { context.showMyDocs = value; };
  const handlers = new Function("context", `with (context) { ${callbackCode}\nreturn { ${callbacks.join(",")}, applyIncomingDestination }; }`)(context) as {
    handleSaveDraft: () => Promise<void>;
    handleClearForm: () => void;
    handleSelectTab: (tab: string) => void;
    handleLoadDraft: (draft: { id: number; tabKey: string; formData: unknown }) => void;
    handleLoadSharedTemplate: (draft: { id: number; tabKey: string; formData: unknown }) => void;
    applyIncomingDestination: () => void;
  };
  function startSave() {
    const previousCount = calls.length;
    const completion = handlers.handleSaveDraft();
    expect(calls).toHaveLength(previousCount + 1);
    const call = calls.at(-1)!;
    return {
      payload: call.payload,
      async complete(draft: SavedDraft = { id: 101 }) {
        call.resolve(draft);
        await completion;
        expect(context.genericSaveInFlight.current).toBe(false);
      },
      async fail(error: Error) {
        call.reject(error);
        await completion;
        expect(context.genericSaveInFlight.current).toBe(false);
      },
    };
  }
  return { context, calls, handlers, startSave };
}

describe("Document Generator delayed notice draft-save regression", () => {
  it("adopts a returned ID for the same active draft, including ordinary edits", async () => {
    const { context, startSave } = deferredDraftHarness();
    const first = startSave(); context.currentFormData = { tlNoticeDraft: { claimantName: "Edited Claimant" } };
    await first.complete();
    const next = startSave();
    expect(next.payload).toMatchObject({ draftId: 101, tabKey: "tl-notice-letters", formData: context.currentFormData });
    await next.complete();
  });
  it("does not restore a retired ID after Clear form", async () => {
    const { context, handlers, startSave } = deferredDraftHarness();
    const first = startSave(); handlers.handleClearForm(); await first.complete();
    context.currentFormData = { tlNoticeDraft: { claimantName: "New Claimant" } };
    const next = startSave();
    expect(next.payload.draftId).toBeUndefined(); expect(context.formResetKey).toBe(1);
    expect(next.payload.formData).toEqual({ tlNoticeDraft: { claimantName: "New Claimant" } });
    await next.complete();
  });
  it("does not attach an old notice ID to another destination after navigation", async () => {
    const { context, handlers, startSave } = deferredDraftHarness();
    const first = startSave(); handlers.handleSelectTab("denial"); await first.complete();
    const next = startSave();
    expect(next.payload.tabKey).toBe("denial"); expect(next.payload.draftId).toBeUndefined(); expect(context.currentFormData).toEqual({});
    await next.complete();
  });
  it("does not replace a loaded draft's identity or fields with an older completion", async () => {
    const { handlers, startSave } = deferredDraftHarness();
    const first = startSave(); handlers.handleLoadDraft({ id: 202, tabKey: "tl-notice-letters", formData: { tlNoticeDraft: { claimantName: "Loaded Claimant" } } });
    await first.complete();
    const next = startSave();
    expect(next.payload).toMatchObject({ draftId: 202, formData: { tlNoticeDraft: { claimantName: "Loaded Claimant" } } });
    await next.complete({ id: 202 });
  });
  it("keeps a loaded shared notice template separate from the retired draft", async () => {
    const { handlers, startSave } = deferredDraftHarness();
    const first = startSave(); handlers.handleLoadSharedTemplate({ id: 303, tabKey: "tl-notice-letters", formData: { tlNoticeDraft: { claimantName: "Template Claimant" } } });
    await first.complete();
    const next = startSave();
    expect(next.payload.draftId).toBeUndefined(); expect(next.payload.formData).toEqual({ tlNoticeDraft: { claimantName: "Template Claimant" } });
    await next.complete({ id: 304 });
  });
  it("retires a save on an incoming bookmarked destination", async () => {
    for (const incoming of ["query", "direct"]) {
      const { context, handlers, startSave } = deferredDraftHarness();
      const first = startSave();
      if (incoming === "query") context.search = "?tab=pending-closure";
      else { context.search = "?tab=denial"; context.directInitialTab = "pending-closure"; }
      handlers.applyIncomingDestination(); await first.complete();
      const next = startSave();
      expect(next.payload.tabKey).toBe("pending-closure"); expect(next.payload.draftId).toBeUndefined();
      await next.complete({ id: 102 });
    }
  });
  it("ignores completions after unmount, a tab mismatch, or a leave-and-return transition", async () => {
    for (const scenario of ["unmount", "mismatch", "return"]) {
      const { context, handlers, startSave } = deferredDraftHarness(); const first = startSave();
      if (scenario === "unmount") context.draftSaveMounted.current = false;
      else if (scenario === "mismatch") context.draftSaveTab.current = "denial";
      else { handlers.handleSelectTab("denial"); handlers.handleSelectTab("tl-notice-letters"); }
      await first.complete();
      expect(context.currentDraftId).toBeUndefined();
      expect(context.genericDraftIdentity.current).toBeUndefined();
      expect(context.draftSaveStatus?.kind).not.toBe("success");
    }
  });
  it("keeps list refresh independent of per-context draft-ID adoption", async () => {
    for (const listOpen of [false, true]) {
      for (const stale of [false, true]) {
        const { context, handlers, startSave } = deferredDraftHarness();
        context.showMyDocs = listOpen;
        const first = startSave();
        if (stale) handlers.handleSelectTab("denial");
        await first.complete();
        expect(context.refreshCount).toBe(listOpen ? 1 : 0);
        expect(context.currentDraftId).toBe(stale ? undefined : 101);
      }
    }
    const mutation = parentLocal("saveDraftMut");
    expect(mutation).toContain("draftsQ.refetch()"); expect(mutation).not.toContain("setCurrentDraftId");
    expect(pageBody).toContain("draftSaveMounted.current = false; draftSaveContext.current += 1;");
  });

  it("rejects a stale foreign tab-bound ID even if standalone UI state still holds it", async () => {
    const { context, startSave } = deferredDraftHarness();
    context.currentDraftId = 505;
    context.genericDraftIdentity.current = { tabKey: "denial", id: 505 };
    const call = startSave();
    expect(call.payload.draftId).toBeUndefined();
    await call.complete();
    expect(context.genericDraftIdentity.current).toEqual({ tabKey: "tl-notice-letters", id: 101 });
  });

  it("does not generic-save unsupported native or external workspaces", async () => {
    const { handlers, calls } = deferredDraftHarness();
    for (const tab of ["tl-settlement", "dv-calculator", "pip-bill-review", "klutch-policy-declarations", "klutch-policy-documents"]) {
      handlers.handleSelectTab(tab);
      await handlers.handleSaveDraft();
      expect(calls).toHaveLength(0);
    }
  });

  it("blocks duplicate in-flight saves and retains inputs with only a safe failure message", async () => {
    const { context, calls, handlers, startSave } = deferredDraftHarness();
    const original = context.currentFormData;
    const first = startSave();
    await handlers.handleSaveDraft();
    expect(calls).toHaveLength(1);
    await first.fail(new Error("private server stack: mysql://secret-host"));
    expect(context.currentFormData).toBe(original);
    expect(context.currentDraftId).toBeUndefined();
    expect(context.draftSaveStatus).toEqual({ kind: "error", message: "Draft could not be saved. Your inputs are still here." });
    const retry = startSave();
    expect(retry.payload.formData).toEqual(original);
    expect(retry.payload.draftId).toBeUndefined();
    await retry.complete();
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
  it("loads scalar data through a keyed remount and retires an older Save result", async () => {
    const { context, handlers, startSave } = sopHarness(); const first = startSave();
    handlers.handleLoadDraft({ id: 900, tabKey: tab, formData: { scalar: "loaded" } }); await first.complete();
    const next = startSave();
    expect(next.payload).toMatchObject({ tabKey: tab, draftId: 900, formData: { scalar: "loaded" } }); expect(context.formResetKey).toBe(1);
    await next.complete({ id: 900 });
  });
  it("does not attach a previous draft ID to a shared SOP template", async () => {
    const { context, handlers, startSave } = sopHarness();
    context.currentDraftId = 505; context.genericDraftIdentity.current = { tabKey: tab, id: 505 };
    const first = startSave();
    expect(first.payload.draftId).toBe(505);
    handlers.handleLoadSharedTemplate({ id: 600, tabKey: tab, formData: { scalar: "template" } }); await first.complete();
    const next = startSave();
    expect(next.payload).toMatchObject({ tabKey: tab, formData: { scalar: "template" } }); expect(next.payload.draftId).toBeUndefined(); expect(context.formResetKey).toBe(1);
    await next.complete({ id: 601 });
  });
  it("clears the real scalar context and rejects a delayed old ID", async () => {
    const { context, handlers, startSave } = sopHarness(); const first = startSave(); handlers.handleClearForm(); await first.complete();
    const next = startSave();
    expect(next.payload.formData).toEqual({}); expect(next.payload.draftId).toBeUndefined(); expect(context.formResetKey).toBe(1);
    await next.complete({ id: 102 });
  });
  it("navigation away retires saved identity and data without changing the destination", async () => {
    const { context, handlers, startSave } = sopHarness(); const first = startSave(); handlers.handleSelectTab("denial"); await first.complete();
    const next = startSave();
    expect(next.payload).toMatchObject({ tabKey: "denial", formData: {} }); expect(next.payload.draftId).toBeUndefined(); expect(context.formResetKey).toBe(1);
    await next.complete({ id: 102 });
  });
});
