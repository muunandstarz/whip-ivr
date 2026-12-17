// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_RELEASE_STATE_RULES, STANDARD_RELEASE_CAPACITY_ERROR, type ReleaseKind } from "@shared/standardRelease";
import { ScalarDraftProvider } from "@/lib/docgenDraftState";

const m = vi.hoisted(() => ({ data: undefined as any, queryError: false, generate: vi.fn(), save: vi.fn(), copy: vi.fn(), email: vi.fn(), saveSettings: vi.fn(), refetch: vi.fn(), draft: vi.fn(), toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/trpc", () => ({ trpc: { docgen: {
  standardReleaseSettings: { useQuery: () => ({ data: m.data, isError: m.queryError, refetch: m.refetch }) },
  saveStandardReleaseSettings: { useMutation: () => ({ mutateAsync: m.saveSettings }) },
  generateSettlementEmail: { useMutation: () => ({ mutateAsync: m.email }) },
} } }));
vi.mock("@/lib/standardReleasePdf", () => ({ generateStandardReleasePdf: m.generate }));
vi.mock("sonner", () => ({ toast: m.toast }));
import StandardReleaseTab, { createStandardReleaseForm, restoreStandardReleaseForm } from "./StandardReleaseTab";

const Preview = ({ text, pdfUrl, onCopy, onPreview, onDownload }: any) => <section><pre data-preview-text>{text}</pre><div data-pdf-url>{pdfUrl || ""}</div><button onClick={onCopy}>Copy</button><button onClick={onPreview}>Preview</button><button onClick={onDownload}>Download</button></section>;
const Handler = ({ value, onChange, id }: any) => <input id={id} value={value} onChange={event => onChange(event.target.value)} />;
let host: HTMLDivElement, root: Root;
let kind: ReleaseKind;
let initial: Record<string, unknown>;
function draw() { root.render(<ScalarDraftProvider initialDraft={initial} onDraftChange={m.draft}><StandardReleaseTab kind={kind} PreviewPanel={Preview} HandlerSelect={Handler} /></ScalarDraftProvider>); }
async function mount(nextKind: ReleaseKind = "bi", nextInitial: Record<string, unknown> = {}) { kind = nextKind; initial = nextInitial; await act(async () => draw()); }
async function edit(id: string, value: string) {
  const input = host.querySelector(`#${id}`) as HTMLInputElement;
  expect(input, id).toBeTruthy();
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function select(id: string, value: string) {
  const input = host.querySelector(`#${id}`) as HTMLSelectElement;
  expect(input, id).toBeTruthy();
  await act(async () => { input.value = value; input.dispatchEvent(new Event("change", { bubbles: true })); });
}
async function click(text: string) {
  const button = Array.from(host.querySelectorAll("button")).find(node => node.textContent?.trim() === text);
  expect(button, text).toBeTruthy(); await act(async () => button!.click());
}
async function check(id: string) { const node = host.querySelector(`#${id}`) as HTMLElement; expect(node, id).toBeTruthy(); await act(async () => node.click()); }
function text() { return host.querySelector("[data-preview-text]")!.textContent!; }
function url() { return host.querySelector("[data-pdf-url]")!.textContent!; }
async function fill(prefix = "rbi") { await edit(`${prefix}-name`, "Example Claimant"); await edit(`${prefix}-amount`, "12345.67"); await edit(`${prefix}-dol`, "2026-10-21"); await select(`${prefix}-state`, "MD"); }
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
const pdf = () => ({ doc: { output: () => new Blob(["synthetic pdf"], { type: "application/pdf" }), save: m.save }, layout: {} });
beforeEach(() => {
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "TIDB_DATABASE_URL", "DB_URL"]) vi.stubEnv(key, "");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Network forbidden"); }));
  vi.clearAllMocks(); m.data = { rules: DEFAULT_RELEASE_STATE_RULES.map(row => ({ ...row })), canEdit: false }; m.queryError = false;
  m.generate.mockReset().mockImplementation(async () => pdf()); m.email.mockReset().mockResolvedValue({ email: "Synthetic settlement email" });
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: m.copy.mockResolvedValue(undefined) } });
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:current-release"); vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("standard release field and current-source integration", () => {
  it.each(["pd", "bi", "limited"] as const)("requires the state and restores scalar %s details without a generated proof", async nextKind => {
    const prefix = nextKind === "pd" ? "rpd" : nextKind === "bi" ? "rbi" : "llbi";
    await mount(nextKind, { form: { claimNumber: "INTERNAL-ONLY-42", claimantName: "Saved Example", state: "" } });
    expect((host.querySelector(`#${prefix}-claim`) as HTMLInputElement).value).toBe("INTERNAL-ONLY-42");
    const state = host.querySelector(`#${prefix}-state`) as HTMLSelectElement;
    expect(state.value).toBe(""); expect(Array.from(state.options).map(row => row.value)).toEqual(["", "MD", "GA", "FL", "IL", "VA", "PA", "NJ", "MA", "TX"]);
    await click("Preview"); expect(host.textContent).toContain("Select the state of loss."); expect(m.generate).not.toHaveBeenCalled(); expect(url()).toBe("");
    expect(m.draft.mock.calls.at(-1)?.[0].form.claimNumber).toBe("INTERNAL-ONLY-42");
  });
  it("uses the BI claim type, Commonwealth line and blank signature captions without internal metadata", async () => {
    await mount(); await fill(); await edit("rbi-claim", "DO-NOT-PRINT"); await select("rbi-state", "VA"); await select("rbi-claim-type", "underinsured motorist bodily injury");
    expect(text()).toContain("claim for underinsured motorist bodily injury benefits"); expect(text()).toContain("Commonwealth of Virginia");
    expect(text()).toContain("Claimant Signature:"); expect(text()).toContain("Printed Name:"); expect(text()).not.toMatch(/Witness Signature|Attorney for Claimant|DO-NOT-PRINT|Parent\/Guardian/);
    await click("Copy"); expect(m.copy).toHaveBeenCalledWith(text());
  });
  it("requires the PD operator, explicit fallback and carrier/vendor fields", async () => {
    await mount("pd"); await fill("rpd"); await click("Preview"); expect(host.textContent).toContain("operator's full name"); expect(m.generate).not.toHaveBeenCalled();
    await select("rpd-mode", "carrier-vendor"); await edit("rpd-name", "Example Carrier"); await edit("rpd-insured", "Example Insured"); await edit("rpd-vendor", "Example Recovery LLC"); await check("rpd-unnamed");
    expect(text()).toContain("Example Carrier, as subrogee of Example Insured, by and through its authorized representative Example Recovery LLC");
    expect(text()).toContain("assigns, together with the operator of the vehicle involved in the Incident (collectively"); expect(text()).toContain("Printed Name and Title:");
    await click("Preview"); expect(m.generate).toHaveBeenCalledOnce(); expect(url()).toBe("blob:current-release");
    await select("rpd-mode", "individual"); expect(text()).not.toContain("as subrogee"); expect(text()).not.toContain("authorized representative Example Recovery"); expect(url()).toBe("");
  });
  it("switches Limited GA and policy-limit paragraphs independently", async () => {
    await mount("limited"); await fill("llbi"); expect(text()).not.toContain("O.C.G.A."); expect(text()).not.toContain("limit is exhausted");
    await select("llbi-state", "GA"); expect(text()).toContain("O.C.G.A. § 51-12-33");
    await check("llbi-policy-limits"); expect(text()).toBe(""); await edit("llbi-limit-description", "uninsured and underinsured motorist"); expect(text()).toContain("full uninsured and underinsured motorist limit");
    await select("llbi-state", "NJ"); expect(text()).not.toContain("O.C.G.A."); expect(text()).toContain("Upon payment, that limit is exhausted.");
    await check("llbi-policy-limits"); expect(text()).not.toContain("limit is exhausted");
  });
  it.each(["minor", "capacity"])("blocks %s claimants before PDF, copy and email without clearing facts", async flag => {
    await mount(); await fill(); await check(`rbi-${flag}`); expect(host.textContent).toContain(STANDARD_RELEASE_CAPACITY_ERROR);
    await click("Preview"); await click("Copy"); expect(m.generate).not.toHaveBeenCalled(); expect(m.copy).not.toHaveBeenCalled(); expect(m.email).not.toHaveBeenCalled();
    expect((host.querySelector("#rbi-name") as HTMLInputElement).value).toBe("Example Claimant"); expect(text()).toBe("");
  });
  it("retires the previous PDF immediately after edits and permits a fresh retry", async () => {
    await mount(); await fill(); await click("Preview"); expect(url()).toBe("blob:current-release");
    await edit("rbi-amount", "222.22"); expect(url()).toBe(""); expect(text()).toContain("$222.22"); expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:current-release");
    await click("Download"); expect(m.save).toHaveBeenCalledOnce(); expect(m.generate.mock.calls.at(-1)?.[0].text).toContain("$222.22");
  });
  it("ignores a delayed PDF completion after a form edit, even if the old values are restored", async () => {
    await mount(); await fill(); const pending = deferred<any>(); m.generate.mockReturnValueOnce(pending.promise);
    await click("Download"); await edit("rbi-name", "Changed"); await edit("rbi-name", "Example Claimant");
    await act(async () => pending.resolve(pdf())); expect(url()).toBe(""); expect(m.save).not.toHaveBeenCalled();
    await click("Preview"); expect(url()).toBe("blob:current-release");
  });
  it("single-flights same-tick generation and ignores results after unmount", async () => {
    await mount(); await fill(); const pending = deferred<any>(); m.generate.mockReturnValue(pending.promise);
    const button = Array.from(host.querySelectorAll("button")).find(row => row.textContent === "Download")!;
    await act(async () => { button.click(); button.click(); }); expect(m.generate).toHaveBeenCalledOnce();
    await act(async () => root.render(<p>Other tool</p>)); await act(async () => pending.resolve(pdf())); expect(m.save).not.toHaveBeenCalled();
  });
  it("retains values and never exposes a partial PDF after renderer rejection", async () => {
    await mount(); await fill(); m.generate.mockRejectedValueOnce(new Error("The release exceeds the one-page limit. Nothing was shrunk."));
    await click("Download"); expect(host.textContent).toContain("exceeds the one-page limit"); expect(host.textContent).toContain("No partial release was created"); expect(url()).toBe(""); expect(m.save).not.toHaveBeenCalled();
    expect((host.querySelector("#rbi-amount") as HTMLInputElement).value).toBe("12345.67"); await click("Preview"); expect(url()).toBe("blob:current-release");
  });
  it("uses state defaults until explicitly overridden and retires output when shared settings change", async () => {
    m.data.rules = m.data.rules.map((row: any) => row.state === "MD" ? { ...row, witness: true } : row);
    await mount(); await fill(); expect(host.querySelector("#rbi-witness")?.getAttribute("data-state")).toBe("checked");
    await check("rbi-witness"); expect(text()).not.toContain("Witness Signature:"); await click("Preview");
    m.data = { ...m.data, rules: m.data.rules.map((row: any) => row.state === "MD" ? { ...row, attorney: true } : row) }; await act(async () => draw());
    expect(url()).toBe(""); expect(text()).toContain("Attorney for Claimant Signature:"); expect(text()).not.toContain("Witness Signature:");
    await select("rbi-state", "FL"); expect(text()).not.toContain("Attorney for Claimant Signature:");
  });
  it("fails closed on unavailable or malformed settings while keeping editable inputs", async () => {
    m.data = undefined; m.queryError = true; await mount(); await fill(); await click("Preview"); expect(m.generate).not.toHaveBeenCalled(); expect(text()).toBe("");
    expect(host.textContent).toContain("Your form is retained"); await click("Retry state settings"); expect(m.refetch).toHaveBeenCalled();
    m.data = { rules: DEFAULT_RELEASE_STATE_RULES, canEdit: false }; m.queryError = false; await act(async () => draw()); await click("Preview"); expect(url()).toBe("blob:current-release");
  });
  it("does not revive an obsolete AI email after an edit", async () => {
    await mount(); await fill(); await edit("rbi-claim", "FULL-TEST-42"); const pending = deferred<any>(); m.email.mockReturnValueOnce(pending.promise);
    await click("Generate Email Draft"); await edit("rbi-amount", "444.44"); await act(async () => pending.resolve({ email: "Obsolete email" })); expect(host.textContent).not.toContain("Obsolete email");
    await click("Generate Email Draft"); expect(host.textContent).toContain("Synthetic settlement email"); await edit("rbi-name", "New Name"); expect(host.textContent).not.toContain("Synthetic settlement email");
    await edit("rbi-name", "Example Claimant"); expect(host.textContent).not.toContain("Synthetic settlement email");
  });
});

describe("release scalar migration", () => {
  it("preserves old carrier facts and converts them to the exact carrier-direct fields", () => {
    const restored = restoreStandardReleaseForm({ claimantName: "Old insured", carrierName: "Old carrier", isCarrierPayee: true, isMinor: false, claimNumber: "FULL-OLD-42", unknown: "discard", previewPdfUrl: "blob:discard" }, createStandardReleaseForm("pd"));
    expect(restored).toMatchObject({ claimantName: "Old carrier", insuredName: "Old insured", claimantMode: "carrier-direct", claimNumber: "FULL-OLD-42" }); expect(restored).not.toHaveProperty("unknown"); expect(restored).not.toHaveProperty("previewPdfUrl");
  });
  it("normalizes the historical Georgia state and never erases a saved minor blocker", () => {
    expect(restoreStandardReleaseForm({ state: "Georgia", isMinor: true, minorGuardianName: "Historical guardian", kind: "pd" }, createStandardReleaseForm("limited"))).toMatchObject({ state: "GA", kind: "limited", isMinor: true, minorGuardianName: "Historical guardian" });
  });
});
