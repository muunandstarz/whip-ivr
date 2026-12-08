// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calculateTL, emptyAttachments, initialTLDraft, type AvowDocument, type AvowDraft } from "@shared/avowprint";
import { parseCccValuationText, type CccValuationFields } from "../../../../server/cccValuation";
const mocks = vi.hoisted(() => ({ read: vi.fn(), user: { id: 1, role: "user", handlerProfileId: null as number | null } }));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("@/lib/trpc", () => ({ trpc: { avowprint: { readCccValuation: { useMutation: () => ({ mutateAsync: mocks.read }) } } } }));
import AvowCccPrefill, { applyCccProposals, cccComparison, cccProposals } from "./AvowCccPrefill";
const ID = "11111111-1111-4111-8111-111111111111";
const SOURCE = "22222222-2222-4222-8222-222222222222";
const SOURCE2 = "33333333-3333-4333-8333-333333333333";
const fields = (patch: Partial<CccValuationFields> = {}): CccValuationFields => ({
  claimantName: "Taylor Sample", claimantAddress: "10 Example Street\nExample City, VA 00000", claimNumber: "SYNTHETIC-123", dateOfLoss: "2026-11-01",
  vehicle: "2020 Example Model", vin: "1HGCM82633A004352", market: "VA", reportReference: "SOURCE-123", cccAdjuster: "Synthetic Adjuster",
  baseVehicleValue: "10000.00", priorDamage: "500.00", adjustedVehicleValue: "9500.00", salesTax: "570.00", taxRateLabel: "(6%)",
  titleRegFees: "50.00", salvageDeducted: "1000.00", cccTotal: "9120.00", ...patch,
});
const draft = (): AvowDraft => ({ tl: { ...initialTLDraft("2026-12-01"), variant: "2", adjustedValue: "11000.00", taxRate: "5", dmvFee: "0", salvage: "0", claimState: "MD", state: "MD", edits: { opening: "Keep this edited prose" } }, recipients: [], fields: [], routing: "sequential", attachments: { ...emptyAttachments(), ccc: [SOURCE, SOURCE2] } });
function file(value = draft()): AvowDocument {
  return { id: ID, avowId: "AVOW-SYNTHETIC", kind: "total_loss", title: "Synthetic", claimNumber: "OLD", revision: 1, status: "draft", draft: structuredClone(value),
    assets: [SOURCE, SOURCE2].map((id, i) => ({ id, slot: "ccc", filename: `synthetic-${i}.pdf`, mimeType: "application/pdf", size: 200, pages: 1, sha256: `synthetic-${i}`, url: `/api/avowprint/artifacts/${id}`, createdAt: 0 })), versions: [], currentVersion: null, events: [], createdAt: 0, updatedAt: 0 };
}
function all(f = fields()) { const proposals = cccProposals(f); return applyCccProposals(draft(), proposals, proposals.map(p => p.key)); }
describe("explicit CCC draft mapping", () => {
  it("maps adjusted value without double-deducting prior damage, fees and salvage directly", () => {
    const result = all(); expect(result.tl).toMatchObject({ adjustedValue: "9500.00", taxRate: "6", dmvFee: "50.00", salvage: "1000.00", claimantName: "Taylor Sample", claimNumber: "SYNTHETIC-123", vehicle: "2020 Example Model", street: "10 Example Street", city: "Example City", zip: "00000" });
    expect(result.tl?.adjustedValue).not.toBe("9000.00"); expect(calculateTL(result.tl!).total).toBe(901000);
  });
  it.each(["(6%)", "(6.625%)", "0%"])("maps an explicit percentage %s", taxRateLabel => {
    expect(all(fields({ taxRateLabel })).tl?.taxRate).toBe(taxRateLabel.replace(/[()%]/g, ""));
  });
  it.each(["", "(tax applies)", "6", "(600 dollars)", "(6% or 7%)", "(31%)", "(-6%)", "(6.1234567%)"])("never infers a rate from a nonpercentage label %s", taxRateLabel => {
    expect(all(fields({ taxRateLabel, salesTax: "570.00" })).tl?.taxRate).toBe("5");
  });
  it("preserves zero values while leaving unknown values and existing inputs untouched", () => {
    const f = fields({ adjustedVehicleValue: "", titleRegFees: "0.00", salvageDeducted: "0", claimantName: "", claimNumber: "", vehicle: "", taxRateLabel: "" });
    const result = all(f).tl!; expect(result.adjustedValue).toBe("11000.00"); expect(result.dmvFee).toBe("0.00"); expect(result.salvage).toBe("0"); expect(result.claimantName).toBe(""); expect(result.taxRate).toBe("5");
    const empty = fields(Object.fromEntries(Object.keys(fields()).map(key => [key, ""]))); expect(cccProposals(empty)).toEqual([]);
    const previous = draft(); expect(applyCccProposals(previous, [], [])).toBe(previous);
  });
  it("preserves variant, both states, POA fields, recipients and edited prose despite market/address signals", () => {
    const original = draft(); const proposals = cccProposals(fields()); const result = applyCccProposals(original, proposals, proposals.map(p => p.key));
    for (const key of ["variant", "state", "claimState", "poaFormName", "poaFormNumber", "vehicleMake", "modelYear", "salutation", "edits"] as const) expect(result.tl![key]).toEqual(original.tl![key]);
    expect(result.recipients).toBe(original.recipients); expect(result.attachments).toBe(original.attachments); expect(original.tl?.adjustedValue).toBe("11000.00");
  });
  it.each(["10 Example Street, Example City VA 00000", "10 Example Street\nUnit 2\nExample City VA 00000", "Owner Address\nExample City VA 00000", "10 Example Street\nExample City Virginia 00000"])("does not split ambiguous address %s", claimantAddress => {
    expect(cccProposals(fields({ claimantAddress })).some(p => ["street", "city", "zip"].includes(p.key))).toBe(false);
  });
  it.each(["1", "2", "3", "4"] as const)("keeps approved variant %s calculation and source comparisons separate", variant => {
    const next = all(); next.tl!.variant = variant; expect(calculateTL(next.tl!).total).toBe(variant === "2" ? 901000 : 1012000);
    expect(cccComparison(next.tl!, fields())).toMatchObject({ differs: true });
    expect(cccComparison(next.tl!, fields({ cccTotal: variant === "2" ? "9010.00" : "10120.00" }))).toMatchObject({ differs: false });
    const differentTax = all(fields({ salesTax: "9999.99", cccTotal: "99999.99" })); differentTax.tl!.variant = variant;
    expect(calculateTL(differentTax.tl!)).toEqual(calculateTL(next.tl!));
  });
  it("maps the preserved parser output and never uses a base value/prior damage calculation itself", () => {
    const parsed = parseCccValuationText("CCC ONE Market Valuation\nBase Vehicle Value $10,000.00\nPrior Damage - $500.00\nAdjusted Vehicle Value $9,500.00\nVehicular Tax (6%) + $570.00")!;
    expect(cccProposals(parsed).find(p => p.key === "adjustedValue")?.value).toBe("9500.00");
    expect(cccProposals(fields({ adjustedVehicleValue: "" })).some(p => p.key === "adjustedValue")).toBe(false);
  });
});
let root: Root; let container: HTMLDivElement; let current: AvowDraft; let document: AvowDocument; let disabled = false;
const change = vi.fn((update: (previous: AvowDraft) => AvowDraft) => { current = update(current); });
function button(text: string) { return Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(b => b.textContent === text)!; }
async function render() { await act(async () => { root.render(<AvowCccPrefill document={document} draft={current} change={change} disabled={disabled} />); }); }
async function choose(value = SOURCE) { await act(async () => { const select = container.querySelector("select")!; select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); }); }
async function click(text: string) { await act(async () => { button(text).click(); }); }
async function check(label: string) { await act(async () => { const item = Array.from(container.querySelectorAll("label")).find(l => l.textContent?.startsWith(label))!; item.querySelector<HTMLInputElement>("input")!.click(); }); }
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (error: Error) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true; mocks.read.mockReset(); mocks.read.mockResolvedValue(fields()); mocks.user = { id: 1, role: "user", handlerProfileId: null }; change.mockClear();
  current = draft(); document = file(current); disabled = false; container = window.document.createElement("div"); window.document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
describe("rendered retained CCC review and apply", () => {
  it("makes no automatic request, selects extracted proposals for review and applies them together only on explicit action", async () => {
    await render(); expect(mocks.read).not.toHaveBeenCalled(); expect(button("Read CCC valuation").disabled).toBe(true);
    await choose(); await click("Read CCC valuation"); expect(mocks.read).toHaveBeenCalledOnce(); expect(mocks.read).toHaveBeenCalledWith({ id: ID, assetId: SOURCE }); expect(change).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Review before applying"); expect(container.textContent).toContain("CCC sales tax: 570.00"); expect(button("Apply reviewed fields to draft").disabled).toBe(false);
    const proposals = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
    expect(proposals).toHaveLength(cccProposals(fields()).length); expect(proposals.every(input => input.checked)).toBe(true);
    expect(container.textContent).toContain("overwrites the selected current inputs together");
    expect(container.textContent).toContain("Calculated packet total differs"); await click("Apply reviewed fields to draft");
    expect(change).toHaveBeenCalledOnce(); expect(typeof change.mock.calls[0][0]).toBe("function"); expect(current.tl).toMatchObject({ adjustedValue: "9500.00", taxRate: "6", salvage: "1000.00", claimantName: "Taylor Sample", dmvFee: "50.00", variant: "2", state: "MD", claimState: "MD", edits: { opening: "Keep this edited prose" } });
  });
  it("defaults the sole selected retained report without a request or draft change and keeps that choice on unrelated renders", async () => {
    current.attachments.ccc = [SOURCE2]; document = file(current);
    await render();
    const select = container.querySelector("select")!;
    expect(select.value).toBe(SOURCE2); expect(button("Read CCC valuation").disabled).toBe(false);
    expect(mocks.read).not.toHaveBeenCalled(); expect(change).not.toHaveBeenCalled();
    current = { ...current, recipients: [...current.recipients] }; await render();
    expect(container.querySelector("select")).toBe(select); expect(select.value).toBe(SOURCE2);
    expect(mocks.read).not.toHaveBeenCalled(); expect(change).not.toHaveBeenCalled();
    await click("Read CCC valuation");
    expect(mocks.read).toHaveBeenCalledWith({ id: ID, assetId: SOURCE2 });
    expect(change).not.toHaveBeenCalled(); expect(button("Apply reviewed fields to draft").disabled).toBe(false);
  });
  it("allows deselecting fields and applies only the remaining reviewed proposals, retaining recipients, attachments and co-owner details", async () => {
    current.tl = { ...current.tl!, claimantName: "Keep this claimant", hasCoOwner: true, coOwnerName: "Keep co-owner", coOwnerEmail: "coowner@example.invalid" };
    const previous = current; document = file(current);
    await render(); await choose(); await click("Read CCC valuation");
    await check("Claimant name:"); await check("Explicit tax percentage:");
    expect(current).toBe(previous); expect(change).not.toHaveBeenCalled();
    await click("Apply reviewed fields to draft");
    expect(current.tl).toMatchObject({ adjustedValue: "9500.00", taxRate: "5", claimantName: "Keep this claimant", hasCoOwner: true, coOwnerName: "Keep co-owner", coOwnerEmail: "coowner@example.invalid" });
    expect(current.recipients).toBe(previous.recipients); expect(current.attachments).toBe(previous.attachments);
    expect(current.fields).toBe(previous.fields); expect(current.tl?.edits).toBe(previous.tl?.edits);
  });
  it("does not enable apply when every proposal is deselected or no safe proposals were extracted", async () => {
    await render(); await choose(); await click("Read CCC valuation");
    for (const proposal of cccProposals(fields())) await check(`${proposal.label}:`);
    expect(button("Apply reviewed fields to draft").disabled).toBe(true);
    await click("Apply reviewed fields to draft"); expect(change).not.toHaveBeenCalled();
    mocks.read.mockResolvedValueOnce(fields(Object.fromEntries(Object.keys(fields()).map(key => [key, ""]))));
    await click("Read CCC valuation");
    expect(container.textContent).toContain("No safely mappable values"); expect(button("Apply reviewed fields to draft").disabled).toBe(true);
    expect(change).not.toHaveBeenCalled();
  });
  it("switches naturally to the remaining sole report and rejects evidence from the previous selection", async () => {
    await render(); await choose(); await click("Read CCC valuation");
    current = { ...current, attachments: { ...current.attachments, ccc: [SOURCE2] } }; document = { ...document, revision: 2, draft: structuredClone(current) };
    await render();
    expect(container.querySelector("select")?.value).toBe(SOURCE2);
    expect(container.textContent).toContain("Extracted fields are stale"); expect(button("Apply reviewed fields to draft")).toBeUndefined();
    expect(mocks.read).toHaveBeenCalledTimes(1); expect(change).not.toHaveBeenCalled();
    await click("Read CCC valuation"); expect(mocks.read).toHaveBeenLastCalledWith({ id: ID, assetId: SOURCE2 });
  });
  it("never reads with no selected CCC or an unsaved new source selection", async () => {
    current.attachments.ccc = []; await render(); expect(container.textContent).toContain("Upload and select a CCC PDF"); expect(mocks.read).not.toHaveBeenCalled();
    current.attachments.ccc = [SOURCE]; document.draft.attachments.ccc = []; await render(); await choose(); expect(button("Read CCC valuation").disabled).toBe(true); expect(container.textContent).toContain("Save the changed CCC selection first");
  });
  it("permits only one pending extraction even for two clicks in the same event turn", async () => {
    const wait = deferred<CccValuationFields>(); mocks.read.mockReturnValue(wait.promise); await render(); await choose();
    await act(async () => { button("Read CCC valuation").click(); button("Read CCC valuation").click(); }); expect(mocks.read).toHaveBeenCalledOnce();
    await act(async () => wait.resolve(fields())); expect(change).not.toHaveBeenCalled();
  });
  it.each(["draft", "source", "selection", "account", "role", "handler", "document", "revision", "source-bytes", "source-away-back"])("fences a stale %s callback and retains all inputs", async mode => {
    const wait = deferred<CccValuationFields>(); mocks.read.mockReturnValueOnce(wait.promise); await render(); await choose(); await click("Read CCC valuation");
    if (mode === "draft") current = { ...current, tl: { ...current.tl!, adjustedValue: "12345.67" } };
    if (mode === "source" || mode === "source-away-back") await choose(SOURCE2);
    if (mode === "source-away-back") await choose(SOURCE);
    if (mode === "selection") current = { ...current, attachments: { ...current.attachments, ccc: [] } };
    if (mode === "account") mocks.user = { ...mocks.user, id: 2 };
    if (mode === "role") mocks.user = { ...mocks.user, role: "admin" };
    if (mode === "handler") mocks.user = { ...mocks.user, handlerProfileId: 5 };
    if (mode === "document") document = { ...document, id: SOURCE2 };
    if (mode === "revision") document = { ...document, revision: 2 };
    if (mode === "source-bytes") document = { ...document, assets: document.assets.map(asset => asset.id === SOURCE ? { ...asset, sha256: "changed-source" } : asset) };
    await render(); const before = JSON.stringify(current); await act(async () => wait.resolve(fields()));
    expect(change).not.toHaveBeenCalled(); expect(JSON.stringify(current)).toBe(before); expect(container.textContent).toContain("Nothing was applied"); expect(button("Apply reviewed fields to draft")).toBeUndefined();
  });
  it.each(["account", "revision", "source-bytes", "source-away-back"])("invalidates ready default-selected evidence after %s changes", async mode => {
    await render(); await choose(); await click("Read CCC valuation");
    expect(button("Apply reviewed fields to draft").disabled).toBe(false);
    if (mode === "account") mocks.user = { ...mocks.user, id: 2 };
    if (mode === "revision") document = { ...document, revision: 2 };
    if (mode === "source-bytes") document = { ...document, assets: document.assets.map(asset => asset.id === SOURCE ? { ...asset, sha256: "changed-source" } : asset) };
    if (mode === "source-away-back") { await choose(SOURCE2); await choose(SOURCE); }
    const before = JSON.stringify(current); await render();
    expect(button("Apply reviewed fields to draft")).toBeUndefined(); expect(container.textContent).toContain("Extracted fields are stale");
    expect(JSON.stringify(current)).toBe(before); expect(change).not.toHaveBeenCalled();
  });
  it("invalidates ready evidence after draft edits and guards a queued apply against the latest functional draft", async () => {
    await render(); await choose(); await click("Read CCC valuation");
    // A newer parent state can exist before the component receives its next render.
    current = { ...current, tl: { ...current.tl!, adjustedValue: "12345.67" } }; await click("Apply reviewed fields to draft"); expect(current.tl?.adjustedValue).toBe("12345.67");
    await render(); await click("Read CCC valuation"); current = { ...current, tl: { ...current.tl!, adjustedValue: "54321.00" } }; await render();
    expect(container.textContent).toContain("Extracted fields are stale"); expect(button("Apply reviewed fields to draft")).toBeUndefined();
  });
  it("failure retains inputs and supports retry without auto-applying", async () => {
    mocks.read.mockRejectedValueOnce(new Error("Synthetic extraction failure — retry")); const before = JSON.stringify(current); await render(); await choose(); await click("Read CCC valuation");
    expect(container.textContent).toContain("Synthetic extraction failure"); expect(JSON.stringify(current)).toBe(before); await click("Read CCC valuation"); expect(mocks.read).toHaveBeenCalledTimes(2); expect(change).not.toHaveBeenCalled();
  });
  it("ignores completion after unmount", async () => {
    const wait = deferred<CccValuationFields>(); mocks.read.mockReturnValue(wait.promise); await render(); await choose(); await click("Read CCC valuation");
    await act(async () => root.render(null)); await act(async () => wait.resolve(fields())); expect(change).not.toHaveBeenCalled(); expect(container.textContent).toBe("");
  });
});


describe("reviewed CCC POA and additional settlement rows", () => {
  const evidence = { page: 1, line: 3, text: "Synthetic explicit source evidence" };
  function extended() {
    return { ...fields(), poaEvidence: { vehicleMake: { value: "Example", evidence }, modelYear: { value: "2020", evidence }, mileage: { value: "42123", evidence }, titleNumber: { value: "SYN-TITLE", evidence } }, adjustmentRows: [
      { id: "condition", label: "Condition Adjustment", amount: "100.00", signedAmount: "-100.00", direction: "deduction" as const, stage: "included_in_adjusted" as const, family: "condition" as const, evidence: [evidence], applicationEligible: false },
      { id: "tax", label: "Vehicular Tax (6%)", amount: "570.00", signedAmount: "+570.00", direction: "addition" as const, stage: "settlement" as const, family: "tax" as const, evidence: [evidence], applicationEligible: true },
      { id: "dmv", label: "Title & Registration Fees", amount: "50.00", signedAmount: "+50.00", direction: "addition" as const, stage: "settlement" as const, family: "fees" as const, evidence: [evidence], applicationEligible: true },
      { id: "salvage", label: "SALVAGE / TMU", amount: "1000.00", signedAmount: "-1000.00", direction: "deduction" as const, stage: "settlement" as const, family: "salvage" as const, evidence: [evidence], applicationEligible: true },
      { id: "deductible", label: "Deductible", amount: "250.00", signedAmount: "-250.00", direction: "deduction" as const, stage: "settlement" as const, family: "deductible" as const, evidence: [evidence], applicationEligible: true },
      { id: "storage", label: "Storage Fee", amount: "100.00", signedAmount: "+100.00", direction: "addition" as const, stage: "settlement" as const, family: "fees" as const, evidence: [evidence], applicationEligible: true },
      { id: "unknown", label: "Uncertain Adjustment", amount: "60.00", signedAmount: null, direction: "unknown" as const, stage: "unknown" as const, family: "other" as const, evidence: [evidence], applicationEligible: false },
    ], extraction: { pagesRead: 21, totalPages: 21, complete: true, textlessPages: [] }, warnings: ["Review synthetic row warning"] };
  }
  it.each(["1", "2", "3", "4"] as const)("offers at least seven identity/POA fields identically for variant %s and preserves manual POA unless selected", async variant => {
    current.tl = { ...current.tl!, variant, vehicleMake: "Manual Make", modelYear: "1999", mileage: "123", titleNumber: "MANUAL", notActualMileage: true, excessMileage: true };
    document = file(current); mocks.read.mockResolvedValueOnce(extended());
    await render(); await choose(); await click("Read CCC valuation");
    expect(container.textContent).toContain("All extracted additions and deductions"); expect(container.textContent).toContain("21 of 21 pages read"); expect(container.textContent).toContain("Page 1, text line 3");
    for (const label of ["POA vehicle make:", "POA model year:", "POA mileage:", "POA title number:"]) {
      const checkbox = Array.from(container.querySelectorAll("label")).find(l => l.textContent?.startsWith(label))!.querySelector<HTMLInputElement>("input")!;
      expect(checkbox.checked).toBe(false);
    }
    expect(cccProposals(extended()).filter(p => ["claimantName", "claimNumber", "dateOfLoss", "vehicle", "vin", "vehicleMake", "modelYear", "mileage", "titleNumber"].includes(p.key))).toHaveLength(9);
    await check("POA vehicle make:"); await check("POA mileage:"); await click("Apply reviewed fields to draft");
    expect(current.tl).toMatchObject({ variant, vehicleMake: "Example", modelYear: "1999", mileage: "42123", titleNumber: "MANUAL", notActualMileage: true, excessMileage: true });
    expect(current.tl?.settlementAdjustments).toBeUndefined();
  });
  it("applies only checked explicit post-tax rows alongside field proposals and keeps original manual adjustments", async () => {
    current.tl = { ...current.tl!, settlementAdjustments: [{ id: "manual", label: "Manual credit", type: "addition", amount: "25.00" }] };
    document = file(current); mocks.read.mockResolvedValueOnce(extended());
    await render(); await choose(); await click("Read CCC valuation");
    const labels = Array.from(container.querySelectorAll("label")).filter(l => l.textContent?.startsWith("Settlement adjustment:"));
    expect(labels).toHaveLength(2); expect(labels.every(l => !l.querySelector<HTMLInputElement>("input")!.checked)).toBe(true);
    expect(container.textContent).toContain("Uncertain Adjustment"); expect(container.textContent).toContain("Condition Adjustment"); expect(change).not.toHaveBeenCalled();
    await check("Settlement adjustment: Deductible"); await click("Apply reviewed fields to draft");
    expect(current.tl!.settlementAdjustments).toMatchObject([{ id: "manual", label: "Manual credit", amount: "25.00" }, { label: "Deductible", type: "deduction", amount: "250.00" }]);
    expect(current.tl!.settlementAdjustments![1].id).toMatch(/^ccc-22222222-2222-4222-8222-222222222222-/);
    expect(current.tl?.adjustedValue).toBe("9500.00"); expect(current.tl?.settlementAdjustments?.some(a => /Condition|Tax|SALVAGE|Title/.test(a.label))).toBe(false);
  });
  it("blocks all apply when the combined reviewed rows exceed the shared cap, retaining every field", async () => {
    current.tl = { ...current.tl!, settlementAdjustments: Array.from({ length: 4 }, (_, i) => ({ id: `manual-${i}`, label: `Manual ${i}`, type: "addition" as const, amount: "1.00" })) };
    document = file(current); mocks.read.mockResolvedValueOnce(extended()); const before = JSON.stringify(current);
    await render(); await choose(); await click("Read CCC valuation"); await check("Settlement adjustment: Deductible");
    expect(button("Apply reviewed fields to draft").disabled).toBe(true); expect(container.textContent).toContain("exceed 4 settlement adjustments"); await click("Apply reviewed fields to draft"); expect(JSON.stringify(current)).toBe(before); expect(change).not.toHaveBeenCalled();
  });
  it("does not append the same reviewed adjustment again across reads or duplicate a matching manual row", async () => {
    current.tl = { ...current.tl!, settlementAdjustments: [{ id: "manual", label: "Deductible", type: "deduction", amount: "250.00" }] }; document = file(current); mocks.read.mockResolvedValue(extended());
    await render(); await choose(); await click("Read CCC valuation");
    const label = Array.from(container.querySelectorAll("label")).find(l => l.textContent?.startsWith("Settlement adjustment: Deductible"))!;
    expect(label.querySelector<HTMLInputElement>("input")!.disabled).toBe(true); expect(label.textContent).toContain("Already represented");
    await check("Settlement adjustment: Storage Fee"); await click("Apply reviewed fields to draft"); expect(current.tl!.settlementAdjustments).toHaveLength(2);
    document = file(current); await render(); await click("Read CCC valuation");
    const storage = Array.from(container.querySelectorAll("label")).find(l => l.textContent?.startsWith("Settlement adjustment: Storage Fee"))!;
    expect(storage.querySelector<HTMLInputElement>("input")!.disabled).toBe(true); await click("Apply reviewed fields to draft"); expect(current.tl!.settlementAdjustments).toHaveLength(2);
  });
  it.each(["poa", "adjustment", "disabled"])("fences inflight or ready evidence after %s changes", async mode => {
    const wait = deferred<ReturnType<typeof extended>>(); mocks.read.mockReturnValueOnce(wait.promise);
    await render(); await choose(); await click("Read CCC valuation");
    if (mode === "poa") current = { ...current, tl: { ...current.tl!, titleNumber: "LATEST" } };
    if (mode === "adjustment") current = { ...current, tl: { ...current.tl!, settlementAdjustments: [{ id: "latest", label: "Latest", type: "addition", amount: "1.00" }] } };
    if (mode === "disabled") disabled = true;
    await render(); const before = JSON.stringify(current); await act(async () => wait.resolve(extended()));
    if (mode !== "disabled") expect(button("Apply reviewed fields to draft")).toBeUndefined();
    else expect(button("Apply reviewed fields to draft").disabled).toBe(true);
    expect(JSON.stringify(current)).toBe(before); expect(change).not.toHaveBeenCalled();
  });
  it("guards a queued reviewed settlement apply against a newer manual draft before rerender", async () => {
    mocks.read.mockResolvedValueOnce(extended()); await render(); await choose(); await click("Read CCC valuation"); await check("Settlement adjustment: Deductible");
    current = { ...current, tl: { ...current.tl!, titleNumber: "NEW-MANUAL", settlementAdjustments: [{ id: "new", label: "New manual", type: "addition", amount: "2.00" }] } };
    const before = JSON.stringify(current); await click("Apply reviewed fields to draft"); expect(JSON.stringify(current)).toBe(before);
  });
});
