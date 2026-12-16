// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ saved: null as any, calls: [] as any[], fail: false, pending: null as null | { promise: Promise<any>; resolve: (value: any) => void }, queryData: [] as any[], refetch: vi.fn(), toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("wouter", () => ({ useSearch: () => "", useLocation: () => ["/document-generator", vi.fn()] }));
vi.mock("@/components/WhipLayout", () => ({ default: ({ children }: any) => <main>{children}</main> }));
vi.mock("@/components/DocumentWorkspaceNavigation", () => ({ default: () => null }));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({ useImpersonation: () => ({ impersonating: null }) }));
vi.mock("@/hooks/useKlutchSignoff", () => ({ useKlutchSignoff: () => ({}) }));
vi.mock("sonner", () => ({ toast: m.toast }));
vi.mock("@/components/DocgenPdfPreview", () => ({ default: () => <div>PDF preview</div> }));
vi.mock("@/components/SubroDemandPacket", () => ({ default: () => <div>Transient packet sources</div> }));
vi.mock("@/components/LouDeskCalculator", () => ({ default: () => <button>Calculator scratchpad</button> }));
vi.mock("@/components/InsuranceDirectRepairUpload", () => ({ default: () => <div>Transient repair source</div> }));
vi.mock("@/lib/trpc", () => {
  const query = (name: string) => ({ data: name === "getDrafts" ? (m.saved ? [m.saved] : []) : m.queryData, isFetchedAfterMount: true, isFetching: false, isSuccess: true, refetch: m.refetch });
  const mutation = (name: string, options?: any) => ({ isPending: false, mutate: vi.fn(), mutateAsync: async (payload: any) => {
    if (name !== "saveDraft") throw new Error("Unexpected mutation");
    m.calls.push(payload);
    if (m.fail) throw new Error("SQL PRIVATE ERROR");
    const result = m.pending ? await m.pending.promise : { id: payload.draftId ?? 901 };
    m.saved = { ...payload, id: result.id, updatedAt: new Date() };
    options?.onSuccess?.(result); return result;
  } });
  const namespace = new Proxy({}, { get: (_, name: string) => ({ useQuery: () => query(name), useMutation: (options?: any) => mutation(name, options) }) });
  return { trpc: new Proxy({}, { get: () => namespace }) };
});
import DocGenerator from "./DocGenerator";

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "TIDB_DATABASE_URL", "DB_URL"]) vi.stubEnv(key, "");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Network forbidden"); }));
  m.saved = null; m.calls = []; m.fail = false; m.pending = null; vi.clearAllMocks(); localStorage.clear(); sessionStorage.clear();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
async function render(tab: React.ComponentProps<typeof DocGenerator>["initialTab"]) { await act(async () => root.render(<DocGenerator initialTab={tab} />)); }
async function click(text: string) {
  const button = Array.from(host.querySelectorAll("button")).find(button => button.textContent?.trim() === text);
  expect(button, `Missing ${text}`).toBeTruthy(); await act(async () => button!.click());
}
async function edit(id: string, value: string) {
  const input = host.querySelector(`#${id}`) as HTMLInputElement;
  expect(input, `Missing ${id}`).toBeTruthy();
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}

const forms = [
  ["blank-letterhead", "bl-claim", "claimNumber"],
  ["claimant-contact", "cc-claim", "claimNumber"],
  ["failed-contact", "fc-claim", "claimNumber"],
  ["coverage-tnc", "tnc-claim", "claimNumber"],
  ["damage-denial", "dd-claim", "claimNumber"],
  ["ror", "ror-claim", "claimNumber"],
  ["release-bi", "rbi-claim", "claimNumber"],
  ["release-pd", "rpd-claim", "claimNumber"],
  ["limited-liability-bi", "llbi-claim", "claimNumber"],
  ["urgently-invoice", "ui-claim", "claimNumber"],
  ["pip-exhaustion", "pip-claim-no", "claimNo"],
  ["coi-whip", "coi-operator", "namedOperator"],
  ["carrier-rebuttal", "rb-claim", "claimNumber"],
  ["subro-demand", "sd-claim", "ourClaim"],
] as const;
describe("real legacy form server scalar drafts", () => {
  it.each(forms)("captures %s inputs and restores same-tab loads", async (tab, id, key) => {
    if (["coverage-tnc", "coi-whip"].includes(tab)) {
      m.saved = { id: 900, tabKey: tab, tabLabel: tab, formData: { form: {} }, updatedAt: new Date() };
      await render("blank-letterhead"); await click("My Documents"); await click("Load");
    } else await render(tab);
    await edit(id, "SYNTHETIC-42"); await click("Save Draft");
    expect(m.calls).toHaveLength(1); expect(m.calls[0].formData.form[key]).toBe("SYNTHETIC-42");
    await edit(id, "Unsaved replacement"); await click("My Documents"); await click("Load");
    expect((host.querySelector(`#${id}`) as HTMLInputElement).value).toBe("SYNTHETIC-42");
    await click("Save Draft"); expect(m.calls[1].draftId).toBe(["coverage-tnc", "coi-whip"].includes(tab) ? 900 : 901);
  });
  it("captures standard storage A without overwriting specialist B contract", async () => {
    await render("storage-mitigation"); await edit("sm-claim", "STORAGE-42"); await click("Save Draft");
    expect(m.calls[0].formData.storageMitigationA.form.claimNumber).toBe("STORAGE-42");
    await edit("sm-claim", "replacement"); await click("My Documents"); await click("Load");
    expect((host.querySelector("#sm-claim") as HTMLInputElement).value).toBe("STORAGE-42");
  });
  it("captures handler/LOU strings and attachment selection but no Subro uploads or operation state", async () => {
    await render("subro-demand"); await edit("sd-claim-email", "claim@example.test"); await edit("sd-handler-extension", "0012"); await edit("sd-lou-rate", "012.34"); await click("Save Draft");
    expect(m.calls[0].formData).toMatchObject({ claimEmail: "claim@example.test", handlerExtension: "0012", louDailyRate: "012.34", louSupportEnabled: true, selectedAttachments: ["Estimate", "Image Report", "Police Report"] });
    for (const field of ["estimateFile", "estimateParsing", "vinDecoding", "packet", "photos", "reviewed", "attachments"]) expect(m.calls[0].formData).not.toHaveProperty(field);
  });
  it("single-flights same-tick saves and retains inputs with safe errors", async () => {
    await render("claimant-contact"); await edit("cc-claim", "KEEP-ME");
    let resolve!: (value: any) => void; m.pending = { promise: new Promise(done => { resolve = done; }), resolve: value => resolve(value) };
    const button = Array.from(host.querySelectorAll("button")).find(button => button.textContent?.trim() === "Save Draft")!;
    await act(async () => { button.click(); button.click(); }); expect(m.calls).toHaveLength(1);
    await act(async () => resolve({ id: 902 })); m.pending = null; m.fail = true; await click("Save Draft");
    expect(host.textContent).toContain("Draft could not be saved. Your inputs are still here."); expect(host.textContent).not.toContain("SQL PRIVATE ERROR");
    expect((host.querySelector("#cc-claim") as HTMLInputElement).value).toBe("KEEP-ME");
  });
  it("ignores delayed success after navigation and never uses the old tab's draft ID", async () => {
    await render("claimant-contact"); await edit("cc-claim", "OLD-CONTEXT");
    let resolve!: (value: any) => void;
    m.pending = { promise: new Promise(done => { resolve = done; }), resolve: value => resolve(value) };
    await click("Save Draft");
    await act(async () => {
      const select = host.querySelector("#docgen-mobile-form") as HTMLSelectElement;
      select.value = "failed-contact"; select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => resolve({ id: 777 })); m.pending = null;
    expect(host.textContent).not.toContain("Draft saved. Uploaded files");
    await edit("fc-claim", "NEW-CONTEXT"); await click("Save Draft");
    expect(m.calls[1].draftId).toBeUndefined(); expect(m.calls[1].formData.form.claimNumber).toBe("NEW-CONTEXT");
  });
  it("warns honestly about older records with no captured form fields", async () => {
    m.saved = { id: 30001, tabKey: "blank-letterhead", tabLabel: "Blank Letterhead", formData: {}, updatedAt: new Date() };
    await render("blank-letterhead"); await click("My Documents"); await click("Load");
    expect(host.textContent).toContain("This saved record contains no form fields. Inputs were not captured when it was created.");
  });
  it("restores older Insurance Direct scalar drafts and reports changes with blocked session storage", async () => {
    m.saved = { id: 18, tabKey: "lou-calculator", tabLabel: "LOU", formData: { claimNumber: "OLD-42", registeredOwner: "", repairFacility: "", handlerTitle: "", louHandlerName: "" }, updatedAt: new Date() };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Blocked"); });
    await render("blank-letterhead"); await click("My Documents"); await click("Load");
    expect((host.querySelector("#lou-claim") as HTMLInputElement).value).toBe("OLD-42");
    await click("Save Draft"); expect(m.calls[0].formData).toMatchObject({ claimNumber: "OLD-42", registeredOwner: "", repairFacility: "", handlerTitle: "", louHandlerName: "" });
    vi.restoreAllMocks();
  });
});
