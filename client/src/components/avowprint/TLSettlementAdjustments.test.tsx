// @vitest-environment happy-dom
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calculateTL, emptyAttachments, initialTLDraft, TL_MAX_SETTLEMENT_ADJUSTMENTS, tlDraftSchema, type AttachmentSelection, type TLDraft } from "@shared/avowprint";
import { applyCccProposals } from "./AvowCccPrefill";
import TLPacketForm from "./TLPacketForm";

// Only synthetic draft state, an in-memory DOM, and callback spies. No source/asset reads.
const sample = (patch: Partial<TLDraft> = {}): TLDraft => ({
  ...initialTLDraft("2026-12-01"), claimantName: "Synthetic Claimant", street: "10 Example Street",
  city: "Example City", zip: "00000", claimantEmail: "claimant@example.invalid", salutation: "Ms. Sample",
  claimNumber: "SYNTHETIC-ADJUSTMENTS", dateOfLoss: "2026-11-01", vehicle: "2020 Example Model",
  vin: "1HGCM82633A004352", operatorName: "Synthetic Operator", adjustedValue: "2557.65", taxRate: "6.625",
  dmvFee: "50.00", salvage: "700.00", ...patch,
});
let root: Root, container: HTMLDivElement, latest: TLDraft, selections: AttachmentSelection;
let start: TLDraft, disabled: boolean;
const changed = vi.fn();
const input = (name: string) => container.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const button = (text: string) => Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(node => node.textContent?.trim() === text)!;
const summary = () => container.querySelector('[aria-label="Exact settlement summary"]');
const rowInput = (index: number, field: string) => input(`settlementAdjustments.${index}.${field}`);
async function change(element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    const prototype = element.tagName === "SELECT" ? HTMLSelectElement.prototype : element.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
}
const click = async (node: HTMLElement) => { await act(async () => node.click()); };
async function render() {
  function Harness() {
    const [value, setValue] = useState(start), [attachments, setAttachments] = useState(emptyAttachments());
    latest = value; selections = attachments;
    return <TLPacketForm value={value} onChange={next => { changed(next); setValue(next); }} assets={[]} attachments={attachments} onAttachmentsChange={setAttachments} onUpload={async () => undefined} disabled={disabled} />;
  }
  await act(async () => root.render(<Harness />));
}
async function add(label: string, amount: string, type = "addition") {
  await click(button("+ Add adjustment"));
  const index = latest.settlementAdjustments!.length - 1;
  await change(rowInput(index, "label"), label);
  await change(rowInput(index, "amount"), amount);
  await change(rowInput(index, "type") as unknown as HTMLSelectElement, type);
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  changed.mockClear(); start = sample(); disabled = false;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe("post-tax adjustment form", () => {
  it("does not write optional state merely by opening a legacy draft", async () => {
    await render();
    expect(Object.hasOwn(latest, "settlementAdjustments")).toBe(false);
    expect(changed).not.toHaveBeenCalled();
    expect(summary()?.textContent).toContain("$2,777.09");
    expect(container.textContent).toContain("outside CCC");
  });
  it("adds blank rows without fake zero, labels all controls, and removes an incomplete row", async () => {
    await render(); await click(button("+ Add adjustment"));
    expect(latest.settlementAdjustments).toMatchObject([{ label: "", type: "addition", amount: "" }]);
    expect(summary()).toBeNull();
    expect(tlDraftSchema.safeParse(latest).success).toBe(false);
    expect(container.textContent).toContain("Blank amounts are not zero");
    for (const control of Array.from(container.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[name^="settlementAdjustments."]'))) {
      expect(control.id).toBeTruthy();
      expect(container.querySelector(`label[for="${control.id}"]`)).not.toBeNull();
    }
    expect(rowInput(0, "amount").inputMode).toBe("decimal");
    await click(container.querySelector('[aria-label="Remove adjustment 1"]')!);
    expect(latest.settlementAdjustments).toEqual([]);
    expect(summary()?.textContent).toContain("$2,777.09");
  });
  it.each(["1", "2", "3", "4"] as const)("shows additions/deductions and preserves tax/DMV/salvage in variant %s", async variant => {
    start = sample({ variant }); await render();
    const base = calculateTL(latest);
    await add("Towing reimbursement", "125.37");
    await add("Separate agreed deduction", "20.12", "deduction");
    const money = calculateTL(latest);
    expect(money.tax).toBe(base.tax); expect(money.taxable).toBe(base.taxable);
    expect(money.salvage).toBe(base.salvage); expect(money.fee).toBe(base.fee);
    expect(money.total).toBe(variant === "2" ? 208597 : 288234);
    expect(summary()?.textContent).toContain("Towing reimbursement (post-tax)+$125.37");
    expect(summary()?.textContent).toContain("Separate agreed deduction (post-tax)−$20.12");
    expect(latest.taxRate).toBe("6.625");
    await click(container.querySelector('[aria-label="Remove adjustment 1"]')!);
    expect(latest.settlementAdjustments).toHaveLength(1);
    expect(latest.settlementAdjustments![0].type).toBe("deduction");
    expect(calculateTL(latest).total).toBe(base.total - 2012);
  });
  it("preserves complete rows and IDs through variants, source selection, CCC value apply, and reopen", async () => {
    await render(); await add("Separate payment", "10.25"); await add("Separate offset", "1.25", "deduction");
    const rows = structuredClone(latest.settlementAdjustments);
    for (const variant of ["2", "3", "4", "1"]) await change(input("variant") as unknown as HTMLSelectElement, variant);
    const sourceZone = container.querySelector('[data-upload-slot="ccc"]')!.closest("section")!;
    const checkbox = sourceZone.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await click(checkbox);
    expect(selections.ccc).toEqual([]);
    const cccNote = sourceZone.querySelector<HTMLTextAreaElement>("textarea")!;
    await change(cccNote, "Synthetic reviewed unavailable report");
    expect(latest.settlementAdjustments).toEqual(rows);
    const applied = applyCccProposals({ tl: latest, recipients: [], fields: [], routing: "sequential", attachments: selections }, [{ key: "adjustedValue", label: "CCC adjusted ACV", value: "9500.00" }], ["adjustedValue"]);
    expect(applied.tl!.settlementAdjustments).toEqual(rows);
    start = tlDraftSchema.parse(JSON.parse(JSON.stringify(applied.tl)));
    await act(async () => { root.unmount(); root = createRoot(container); }); await render();
    expect(latest.settlementAdjustments).toEqual(rows);
    expect(rowInput(0, "label").value).toBe("Separate payment");
    expect(rowInput(1, "type").value).toBe("deduction");
    expect(latest.adjustedValue).toBe("9500.00");
  });
  it.each(["-1", "1.001", "", "1e2"])("does not display a stale computed total for invalid amount %j", async amount => {
    await render(); await add("Reviewed item", "1.00");
    expect(summary()).not.toBeNull();
    await change(rowInput(0, "amount"), amount);
    expect(summary()).toBeNull();
    expect(container.textContent).toContain("Calculation needs review");
  });
  it("blocks negative totals, permits zero amounts, and recalculates on deletion", async () => {
    start = sample({ adjustedValue: "1", taxRate: "0", dmvFee: "0" }); await render();
    await add("Offset", "1.01", "deduction");
    expect(summary()).toBeNull(); expect(container.textContent).toContain("cannot be negative");
    await change(rowInput(0, "amount"), "0");
    expect(summary()?.textContent).toContain("−$0.00");
    expect(calculateTL(latest).total).toBe(100);
    await click(container.querySelector('[aria-label="Remove adjustment 1"]')!);
    expect(calculateTL(latest).total).toBe(100);
  });
  it("keeps literal monetary overrides and their review warning during amount changes", async () => {
    start = sample({ edits: { value: "Literal old $1.00 value", acceptance: "Literal old $1.00 acceptance", release1: "Literal old $1.00 release" } });
    await render(); await add("Separate payment", "10.00");
    expect(latest.edits).toEqual(start.edits);
    expect(container.textContent).toContain("does not update automatically with claim data");
    expect(summary()?.textContent).toContain("$2,787.09");
    expect(container.querySelector<HTMLTextAreaElement>('[name="edits.value"]')?.value).toBe(start.edits.value);
  });
  it("bounds rows without clipping or changing templates, and gives actionable overflow advice", async () => {
    await render();
    for (let i = 0; i < TL_MAX_SETTLEMENT_ADJUSTMENTS; i++) await add(`Reviewed item ${i}`, "1");
    expect(button("+ Add adjustment").disabled).toBe(true);
    expect(latest.settlementAdjustments).toHaveLength(4);
    expect(container.textContent).toContain("if generation reports overflow, shorten descriptions or wording");
    expect(container.textContent).toContain("Font sizes and page order stay unchanged");
  });
  it("honors disabled state for add, row edits and remove", async () => {
    start = sample({ settlementAdjustments: [{ id: "saved", label: "Saved row", type: "addition", amount: "1" }] });
    disabled = true; await render();
    expect(button("+ Add adjustment").disabled).toBe(true);
    expect(rowInput(0, "amount").matches(":disabled")).toBe(true);
    await click(button("+ Add adjustment"));
    await click(container.querySelector('[aria-label="Remove adjustment 1"]')!);
    await change(rowInput(0, "amount"), "2");
    expect(changed).not.toHaveBeenCalled();
  });
});
