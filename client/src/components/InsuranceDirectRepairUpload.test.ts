// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import InsuranceDirectRepairUpload, { REPAIR_READ_TIMEOUT_MS } from "./InsuranceDirectRepairUpload";
import { reviewedRepairPatch, type InsuranceDirectRepairFacts, type RepairPrefillField } from "@shared/insuranceDirectRepair";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; (globalThis as any).React = React;
const facts: InsuranceDirectRepairFacts = { documentKind: "repair_invoice", claimNumber: "RCK-1000-111111-222222", claimNumberRole: "our", vin: "5YJ3E1EA0PF000001", vehicle: "2024 Tesla Model 3", dateOfLoss: "2026-10-01", repairFacility: "Total Recon - Test", roNumber: "TEST-101", invoiceNumber: "TEST-INV-101", invoiceDate: "2026-10-22", repairStart: "2026-10-05", returnedToService: "2026-10-20", repairCompleted: "2026-10-19", repairTotal: "9876.54", sourcePages: { repairStart: "1", returnedToService: "2", repairTotal: "2" }, warnings: [] };
let container: HTMLDivElement, root: Root, analyze: ReturnType<typeof vi.fn>, onApply: ReturnType<typeof vi.fn>;
let current: Partial<Record<RepairPrefillField, string>> & { claimNumber: string; vin: string };
let nativeReader: typeof FileReader;
class Reader {
  result: string | null = null; onload?: () => void; onerror?: () => void; onabort?: () => void;
  readAsDataURL(_file?: Blob) { this.result = "data:application/pdf;base64,JVBERi0xLjc="; queueMicrotask(() => this.onload?.()); }
  abort() { this.onabort?.(); }
}
const mount = async () => { await act(async () => { root.render(React.createElement(InsuranceDirectRepairUpload, { current, analyze, onApply })); }); };
const button = (id: string) => container.querySelector<HTMLButtonElement>(`#${id}`)!;
const click = async (id: string) => { await act(async () => button(id).click()); };
async function upload(file = new File(["%PDF-1.7 synthetic"], "final-repair.pdf", { type: "application/pdf" })) {
  const input = container.querySelector<HTMLInputElement>('#lou-repair-file')!;
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0);
    else await new Promise(resolve => setTimeout(resolve, 0));
  });
}
beforeEach(() => {
  nativeReader = globalThis.FileReader; (globalThis as any).FileReader = Reader;
  current = { claimNumber: "", vin: "" };
  analyze = vi.fn().mockResolvedValue({ facts, modelId: "deterministic-repair" }); onApply = vi.fn(); container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); globalThis.FileReader = nativeReader; vi.useRealTimers(); vi.restoreAllMocks(); });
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
const success = () => ({ facts, modelId: "deterministic-repair" });
const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const hasRetry = () => !!container.querySelector('#lou-repair-retry');

describe("bounded repair reading and memory-only retry", () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it("bounds a FileReader that neither loads nor reports abort, without calling analyze", async () => {
    const abort = vi.fn();
    let instance: Reader;
    class HungReader extends Reader {
      constructor() { super(); instance = this; }
      readAsDataURL() {}
      abort() { abort(); }
    }
    (globalThis as any).FileReader = HungReader;
    await mount(); await upload();
    expect(button('lou-repair-read').disabled).toBe(true);
    expect(container.textContent).toContain('within two minutes');
    await advance(REPAIR_READ_TIMEOUT_MS - 1);
    expect(button('lou-repair-read').disabled).toBe(true);
    await advance(1);
    expect(button('lou-repair-read').disabled).toBe(false);
    expect(container.textContent).toContain('timed out');
    expect(hasRetry()).toBe(true);
    expect(abort).toHaveBeenCalledOnce();
    expect(analyze).not.toHaveBeenCalled(); expect(onApply).not.toHaveBeenCalled();
    expect(instance!.onload).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("bounds a never-settling analysis and retries the same File only on request", async () => {
    const file = new File(['%PDF-synthetic'], 'same-repair.pdf', { type: 'application/pdf' });
    const readFiles: File[] = [];
    class TrackingReader extends Reader { readAsDataURL(file: File) { readFiles.push(file); super.readAsDataURL(); } }
    (globalThis as any).FileReader = TrackingReader;
    analyze.mockImplementationOnce(() => new Promise(() => {}));
    await mount(); await upload(file);
    expect(analyze).toHaveBeenCalledOnce();
    await advance(REPAIR_READ_TIMEOUT_MS);
    expect(button('lou-repair-read').disabled).toBe(false); expect(hasRetry()).toBe(true);
    await advance(REPAIR_READ_TIMEOUT_MS * 2);
    expect(analyze).toHaveBeenCalledOnce();
    await click('lou-repair-retry'); await advance(0);
    expect(analyze).toHaveBeenCalledTimes(2);
    expect(readFiles).toEqual([file, file]);
    expect(analyze.mock.calls[1][0]).toEqual({ fileBase64: 'JVBERi0xLjc=', fileName: file.name, mimeType: 'application/pdf' });
    expect(onApply).toHaveBeenCalledOnce(); expect(hasRetry()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("uses one overall deadline across file reading and analysis rather than restarting it", async () => {
    class SlowReader extends Reader {
      readAsDataURL() { setTimeout(() => super.readAsDataURL(), 90_000); }
    }
    (globalThis as any).FileReader = SlowReader;
    analyze.mockImplementationOnce(() => new Promise(() => {}));
    await mount(); await upload(); await advance(90_000);
    expect(analyze).toHaveBeenCalledOnce();
    await advance(REPAIR_READ_TIMEOUT_MS - 90_000);
    expect(container.textContent).toContain('timed out');
    expect(button('lou-repair-read').disabled).toBe(false);
    expect(onApply).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['resolve', 'reject'] as const)("observes and ignores a late analysis %s after timeout", async outcome => {
    const pending = deferred<ReturnType<typeof success>>();
    analyze.mockReturnValueOnce(pending.promise);
    await mount(); await upload(); await advance(REPAIR_READ_TIMEOUT_MS);
    const message = container.textContent;
    await act(async () => { if (outcome === 'resolve') pending.resolve(success()); else pending.reject(new Error('late failure must be ignored')); });
    expect(container.textContent).toBe(message); expect(hasRetry()).toBe(true);
    expect(onApply).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels waiting, retains the same File for retry, and does not let the old read stop the new read", async () => {
    const first = deferred<ReturnType<typeof success>>(), second = deferred<ReturnType<typeof success>>();
    analyze.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const file = new File(['synthetic'], 'cancel-retry.pdf', { type: 'application/pdf' });
    const readFiles: File[] = [];
    class TrackingReader extends Reader { readAsDataURL(file: File) { readFiles.push(file); super.readAsDataURL(); } }
    (globalThis as any).FileReader = TrackingReader;
    await mount(); await upload(file); await click('lou-repair-clear');
    expect(container.textContent).toContain('Stopped waiting'); expect(hasRetry()).toBe(true);
    expect(vi.getTimerCount()).toBe(0); expect(onApply).not.toHaveBeenCalled();
    await click('lou-repair-retry'); await advance(0);
    expect(readFiles).toEqual([file, file]); expect(analyze).toHaveBeenCalledTimes(2);
    await act(async () => first.reject(new Error('old cancellation failure')));
    expect(button('lou-repair-read').disabled).toBe(true); expect(onApply).not.toHaveBeenCalled();
    await act(async () => second.resolve(success()));
    expect(onApply).toHaveBeenCalledOnce(); expect(button('lou-repair-read').disabled).toBe(false);
  });

  it("cancels a hung FileReader and retries it without retaining old reader handlers", async () => {
    const instances: Reader[] = [];
    class FirstHungReader extends Reader {
      constructor() { super(); instances.push(this); }
      readAsDataURL() { if (instances.length > 1) super.readAsDataURL(); }
    }
    (globalThis as any).FileReader = FirstHungReader;
    await mount(); await upload(); await click('lou-repair-clear');
    expect(instances[0].onload).toBeNull(); expect(hasRetry()).toBe(true);
    await click('lou-repair-retry'); await advance(0);
    expect(analyze).toHaveBeenCalledOnce(); expect(onApply).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['file', 'analysis'] as const)("offers same-file retry after a %s error without automatic retries", async phase => {
    let first = true;
    class FailingReader extends Reader {
      readAsDataURL() { if (first) { first = false; queueMicrotask(() => this.onerror?.()); } else super.readAsDataURL(); }
    }
    if (phase === 'file') (globalThis as any).FileReader = FailingReader;
    else analyze.mockRejectedValueOnce(new Error('Analysis unavailable'));
    await mount(); await upload();
    expect(hasRetry()).toBe(true); expect(button('lou-repair-read').disabled).toBe(false);
    const calls = analyze.mock.calls.length;
    await advance(REPAIR_READ_TIMEOUT_MS * 2); expect(analyze).toHaveBeenCalledTimes(calls);
    await click('lou-repair-retry'); await advance(0);
    expect(onApply).toHaveBeenCalledOnce(); expect(hasRetry()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("drops the retained source only when Clear Upload Details is explicitly requested", async () => {
    analyze.mockImplementationOnce(() => new Promise(() => {}));
    await mount(); await upload(); await click('lou-repair-clear');
    expect(hasRetry()).toBe(true);
    expect(button('lou-repair-clear').textContent).toBe('Clear Upload Details');
    await click('lou-repair-clear');
    expect(hasRetry()).toBe(false); expect(container.querySelector('#lou-repair-clear')).toBeNull();
    await advance(REPAIR_READ_TIMEOUT_MS * 2);
    expect(onApply).not.toHaveBeenCalled(); expect(analyze).toHaveBeenCalledOnce();
  });

  it.each(['vin', 'claimNumber'] as const)("retires pending and retained sources on external %s changes", async field => {
    const pending = deferred<ReturnType<typeof success>>(); analyze.mockReturnValueOnce(pending.promise);
    await mount(); await upload();
    current = { ...current, [field]: 'NEW-IDENTITY' }; await mount();
    expect(button('lou-repair-read').disabled).toBe(false); expect(hasRetry()).toBe(false);
    await act(async () => pending.reject(new Error('obsolete request')));
    await advance(REPAIR_READ_TIMEOUT_MS);
    expect(onApply).not.toHaveBeenCalled(); expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not keep a retry source after identity changes following a timeout", async () => {
    analyze.mockImplementationOnce(() => new Promise(() => {}));
    await mount(); await upload(); await advance(REPAIR_READ_TIMEOUT_MS);
    expect(hasRetry()).toBe(true);
    current = { ...current, claimNumber: 'NEW-CLAIM' }; await mount();
    expect(hasRetry()).toBe(false); expect(container.querySelector('#lou-repair-clear')).toBeNull();
  });

  it.each(['resolve', 'reject'] as const)("retires a replaced file and ignores its late %s while preserving the replacement", async outcome => {
    const first = deferred<ReturnType<typeof success>>(), second = deferred<ReturnType<typeof success>>();
    analyze.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await mount(); await upload(new File(['one'], 'first.pdf', { type: 'application/pdf' }));
    await upload(new File(['two'], 'second.pdf', { type: 'application/pdf' }));
    expect(analyze).toHaveBeenCalledTimes(2);
    expect(analyze.mock.calls[1][0].fileName).toBe('second.pdf');
    await act(async () => { if (outcome === 'resolve') first.resolve(success()); else first.reject(new Error('old source')); });
    expect(button('lou-repair-read').disabled).toBe(true); expect(onApply).not.toHaveBeenCalled();
    await act(async () => second.resolve(success()));
    expect(onApply).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
  });

  it("invalid replacement drops the prior retained source instead of retrying the wrong file", async () => {
    analyze.mockImplementationOnce(() => new Promise(() => {}));
    await mount(); await upload(); await upload(new File(['bad'], 'bad.txt', { type: 'text/plain' }));
    expect(hasRetry()).toBe(false); expect(container.textContent).toContain('Use a repair PDF');
    expect(onApply).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });

  it("prevents rapid duplicate same-file requests before React can disable controls", async () => {
    analyze.mockImplementationOnce(() => new Promise(() => {}));
    const file = new File(['synthetic'], 'singleflight.pdf', { type: 'application/pdf' });
    await mount();
    const input = container.querySelector<HTMLInputElement>('#lou-repair-file')!;
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); await vi.advanceTimersByTimeAsync(0); });
    expect(analyze).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(1);
    await click('lou-repair-clear');
    await act(async () => { button('lou-repair-retry').click(); button('lou-repair-retry').click(); await vi.advanceTimersByTimeAsync(0); });
    expect(analyze).toHaveBeenCalledTimes(2); expect(onApply).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['resolve', 'reject'] as const)("cleans up on unmount and observes a late analysis %s", async outcome => {
    const pending = deferred<ReturnType<typeof success>>(); analyze.mockReturnValueOnce(pending.promise);
    await mount(); await upload();
    await act(async () => root.render(null));
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => { if (outcome === 'resolve') pending.resolve(success()); else pending.reject(new Error('unmounted request')); });
    expect(onApply).not.toHaveBeenCalled(); expect(container.textContent).toBe('');
  });

  it("keeps entered facts untouched through timeout/cancel/clear and preserves newer edits on retry", async () => {
    current = { claimNumber: facts.claimNumber, vin: facts.vin, repairFacility: 'Manual shop', repairStart: '2026-10-07' };
    analyze.mockImplementationOnce(() => new Promise(() => {}));
    await mount(); await upload(); await advance(REPAIR_READ_TIMEOUT_MS);
    expect(onApply).not.toHaveBeenCalled();
    current = { ...current, repairFacility: 'New manual shop', repairStart: '2026-10-08' }; await mount();
    await click('lou-repair-retry'); await advance(0);
    expect(onApply).toHaveBeenCalledOnce();
    expect(onApply.mock.calls[0][0]).not.toHaveProperty('repairFacility');
    expect(onApply.mock.calls[0][0]).not.toHaveProperty('repairStart');
    const beforeClear = { ...current };
    await click('lou-repair-clear');
    expect(current).toEqual(beforeClear); expect(onApply).toHaveBeenCalledOnce();
  });
});

describe("retired FileReader and source error safeguards", () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it.each(['timeout', 'cancel', 'replace', 'identity', 'unmount'] as const)("ignores a captured late FileReader load after %s", async retirement => {
    const callbacks: Array<() => void> = [];
    const aborted = vi.fn();
    class DeferredReader extends Reader {
      readAsDataURL() {
        this.result = 'data:application/pdf;base64,JVBERi0xLjc=';
        callbacks.push(this.onload!);
      }
      abort() { aborted(); }
    }
    (globalThis as any).FileReader = DeferredReader;
    await mount(); await upload(new File(['first'], 'first.pdf', { type: 'application/pdf' }));
    if (retirement === 'timeout') await advance(REPAIR_READ_TIMEOUT_MS);
    if (retirement === 'cancel') await click('lou-repair-clear');
    if (retirement === 'replace') await upload(new File(['replacement'], 'replacement.pdf', { type: 'application/pdf' }));
    if (retirement === 'identity') { current = { ...current, vin: 'NEW-IDENTITY' }; await mount(); }
    if (retirement === 'unmount') await act(async () => root.render(null));
    await act(async () => callbacks[0]());
    expect(analyze).not.toHaveBeenCalled(); expect(onApply).not.toHaveBeenCalled();
    expect(aborted).toHaveBeenCalledOnce();
    if (retirement === 'replace') {
      expect(button('lou-repair-read').disabled).toBe(true);
      await act(async () => callbacks[1]());
      expect(analyze).toHaveBeenCalledOnce(); expect(analyze.mock.calls[0][0].fileName).toBe('replacement.pdf');
      expect(onApply).toHaveBeenCalledOnce();
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['no-facts', 'invalid-schema', 'rejected-source', 'sync-throw'] as const)("retains source for an explicit retry after %s and never weakens source validation", async failure => {
    if (failure === 'no-facts') analyze.mockResolvedValueOnce({ modelId: 'none', error: 'No usable repair facts' });
    if (failure === 'invalid-schema') analyze.mockResolvedValueOnce({ modelId: 'none', facts: { unexpected: true } });
    if (failure === 'rejected-source') analyze.mockResolvedValueOnce({ modelId: 'none', facts: { ...facts, documentKind: 'dv_appraisal' } });
    if (failure === 'sync-throw') analyze.mockImplementationOnce(() => { throw new Error('Synchronous failure'); });
    await mount(); await upload();
    expect(hasRetry()).toBe(true); expect(onApply).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    await advance(REPAIR_READ_TIMEOUT_MS * 2);
    expect(analyze).toHaveBeenCalledOnce(); expect(onApply).not.toHaveBeenCalled();
    await click('lou-repair-retry'); await advance(0);
    expect(onApply).toHaveBeenCalledOnce(); expect(analyze).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['resolve', 'reject'] as const)("clearing a timed-out source prevents a late %s from reviving retry or extracted facts", async outcome => {
    const pending = deferred<ReturnType<typeof success>>(); analyze.mockReturnValueOnce(pending.promise);
    await mount(); await upload(); await advance(REPAIR_READ_TIMEOUT_MS); await click('lou-repair-clear');
    await act(async () => { if (outcome === 'resolve') pending.resolve(success()); else pending.reject(new Error('cleared source')); });
    expect(hasRetry()).toBe(false); expect(container.querySelector('#lou-repair-clear')).toBeNull();
    expect(onApply).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });
});
