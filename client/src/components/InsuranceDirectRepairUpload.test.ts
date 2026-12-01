// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import InsuranceDirectRepairUpload from "./InsuranceDirectRepairUpload";
import { reviewedRepairPatch, type InsuranceDirectRepairFacts, type RepairPrefillField } from "@shared/insuranceDirectRepair";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; (globalThis as any).React = React;
const facts: InsuranceDirectRepairFacts = { documentKind: "repair_invoice", claimNumber: "RCK-1000-111111-222222", claimNumberRole: "our", vin: "5YJ3E1EA0PF000001", vehicle: "2024 Tesla Model 3", dateOfLoss: "2026-10-01", repairFacility: "Total Recon - Test", roNumber: "TEST-101", invoiceNumber: "TEST-INV-101", invoiceDate: "2026-10-22", repairStart: "2026-10-05", returnedToService: "2026-10-20", repairCompleted: "2026-10-19", repairTotal: "9876.54", sourcePages: { repairStart: "1", returnedToService: "2", repairTotal: "2" }, warnings: [] };
let container: HTMLDivElement, root: Root, analyze: ReturnType<typeof vi.fn>, onApply: ReturnType<typeof vi.fn>;
let current: Partial<Record<RepairPrefillField, string>> & { claimNumber: string; vin: string };
let nativeReader: typeof FileReader;
class Reader {
  result: string | null = null; onload?: () => void; onerror?: () => void; onabort?: () => void;
  readAsDataURL() { this.result = "data:application/pdf;base64,JVBERi0xLjc="; queueMicrotask(() => this.onload?.()); }
  abort() { this.onabort?.(); }
}
const mount = async () => { await act(async () => { root.render(React.createElement(InsuranceDirectRepairUpload, { current, analyze, onApply })); }); };
const button = (id: string) => container.querySelector<HTMLButtonElement>(`#${id}`)!;
const click = async (id: string) => { await act(async () => button(id).click()); };
async function upload(file = new File(["%PDF-1.7 synthetic"], "final-repair.pdf", { type: "application/pdf" })) {
  const input = container.querySelector<HTMLInputElement>('#lou-repair-file')!;
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); await new Promise(resolve => setTimeout(resolve, 0)); });
}
beforeEach(() => {
  nativeReader = globalThis.FileReader; (globalThis as any).FileReader = Reader;
  current = { claimNumber: "", vin: "" };
  analyze = vi.fn().mockResolvedValue({ facts, modelId: "deterministic-repair" }); onApply = vi.fn(); container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); globalThis.FileReader = nativeReader; });
describe("Insurance Direct repair automatic prefill", () => {
  it("does nothing on mount and explains the optional upload", async () => {
    await mount(); expect(container.textContent).toContain("Optional Prefill"); expect(container.textContent).toContain("not diminished value or loss of use"); expect(analyze).not.toHaveBeenCalled(); expect(onApply).not.toHaveBeenCalled();
  });
  it("prefills automatically without checkbox gates; invoice total/date never become demand fields", async () => {
    await mount(); await upload(); expect(onApply).toHaveBeenCalledOnce(); expect(onApply.mock.calls[0][0]).toMatchObject({ claimNumber: facts.claimNumber, repairStart: "2026-10-05", returnedToService: "2026-10-20", repairCompleted: "2026-10-19" }); expect(onApply.mock.calls[0][0]).not.toHaveProperty('dvAmount'); expect(onApply.mock.calls[0][0]).not.toHaveProperty('repairTotal'); expect(onApply.mock.calls[0][0]).not.toHaveProperty('invoiceDate'); expect(container.textContent).toContain('$9876.54'); expect(container.textContent).toContain('10/22/2026 — not a return date'); expect(container.querySelector('input[type="checkbox"]')).toBeNull(); expect(container.querySelector('#lou-repair-apply')).toBeNull();
  });
  it("preserves manually entered values but replaces the generic Total Recon default", async () => {
    current.vehicle='2024 Tesla Model 3 Long Range'; current.repairFacility='Existing confirmed shop'; await mount(); await upload(); expect(onApply.mock.calls[0][0]).not.toHaveProperty('vehicle'); expect(onApply.mock.calls[0][0]).not.toHaveProperty('repairFacility'); current.repairFacility='Total Recon'; await mount(); await upload(); expect(onApply.mock.calls[1][0].repairFacility).toBe(facts.repairFacility);
  });
  it.each(['vin','claimNumber'] as const)("blocks a mismatched %s", async name => {
    current[name]='OTHER-IDENTITY'; await mount(); await upload(); expect(container.textContent).toContain('does not match'); expect(onApply).not.toHaveBeenCalled();
  });
  it("never assigns an unknown reference to Whip", async () => {
    analyze.mockResolvedValue({ facts:{...facts,claimNumberRole:'unknown'},modelId:'test' }); await mount(); await upload(); expect(onApply.mock.calls[0][0]).not.toHaveProperty('claimNumber');
  });
  it("keeps missing dates blank instead of deriving return from invoice or hours", async () => {
    analyze.mockResolvedValue({ facts:{...facts,repairStart:'',returnedToService:'',repairCompleted:''},modelId:'test' }); await mount(); await upload(); expect(onApply.mock.calls[0][0]).not.toHaveProperty('repairStart'); expect(onApply.mock.calls[0][0]).not.toHaveProperty('returnedToService'); expect(onApply.mock.calls[0][0]).not.toHaveProperty('repairCompleted'); expect(container.textContent).toContain('missing brought-in or release date');
  });
  it("rejects a DV appraisal in the repair slot", async () => {
    analyze.mockResolvedValue({facts:{...facts,documentKind:'dv_appraisal'},modelId:'test'}); await mount(); await upload(); expect(container.textContent).toContain('This is a DV appraisal'); expect(onApply).not.toHaveBeenCalled();
  });
  it("clears old source details on failure and permits retry without reapplying stale facts", async () => {
    await mount(); await upload(); analyze.mockRejectedValueOnce(new Error('Reader unavailable')); await upload(); expect(container.textContent).not.toContain('Repair facts prefilled'); expect(container.textContent).toContain('Reader unavailable'); expect(onApply).toHaveBeenCalledOnce(); await upload(); expect(onApply).toHaveBeenCalledTimes(2);
  });
  it("rejects bad types, empty files and over-20 MB repair sources", async () => {
    await mount(); await upload(new File([],'empty.pdf',{type:'application/pdf'})); await upload(new File(['fake'],'bad.txt',{type:'text/plain'})); const huge=new File(['x'],'big.pdf',{type:'application/pdf'}); Object.defineProperty(huge,'size',{value:20*1024*1024+1}); await upload(huge); expect(container.textContent).toContain('up to 20 MB'); expect(analyze).not.toHaveBeenCalled();
  });
  it("ignores delayed responses after clear", async () => {
    let resolve!: (value:unknown)=>void; analyze.mockImplementation(()=>new Promise(done=>{resolve=done;})); await mount(); await upload(); await click('lou-repair-clear'); await act(async()=>resolve({facts,modelId:'test'})); expect(button('lou-repair-read').disabled).toBe(false); expect(onApply).not.toHaveBeenCalled();
  });
  it("ignores delayed responses after identity changes", async () => {
    let resolve!: (value:unknown)=>void; analyze.mockImplementation(()=>new Promise(done=>{resolve=done;})); await mount(); await upload(); current={...current,claimNumber:'NEW-CLAIM'}; await mount(); await act(async()=>resolve({facts,modelId:'test'})); expect(onApply).not.toHaveBeenCalled();
  });
  it("preserves its source summary after its own automatic identity update", async () => {
    onApply=vi.fn(patch=>{current={...current,...patch};}); await mount(); await upload(); await mount(); expect(container.textContent).toContain('Repair facts prefilled'); expect(onApply).toHaveBeenCalledOnce();
  });
  it("never reapplies source over a later manual edit", async () => {
    await mount(); await upload(); current={...current,repairFacility:'Edited manually'}; await mount(); expect(onApply).toHaveBeenCalledOnce();
  });
  it("ignores unknown fields at the shared patch boundary", () => {
    expect(reviewedRepairPatch(facts,['repairTotal','invoiceDate','dvAmount','vehicle'] as unknown as RepairPrefillField[])).toEqual({vehicle:facts.vehicle});
  });
});
