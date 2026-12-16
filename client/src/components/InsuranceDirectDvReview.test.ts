// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import InsuranceDirectDvReview, { type InsuranceDirectDvReviewProps } from "./InsuranceDirectDvReview";
import { DV_REPORT_CLIENT_TIMEOUT_MS, DV_REPORT_TIMEOUT_MESSAGE, type DvReportFacts } from "@shared/insuranceDirectDv";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; (globalThis as any).React = React;
const report: DvReportFacts = { reportId: "TEST-DV-01", reportDate: "2026-11-01", appraiser: "Synthetic Appraisal", methodology: "Market comparison", claimNumber: "RCK-1000-111111-222222", claimNumberRole: "our", claimantName: "Synthetic claimant", vehicleYear: "2024", vehicleMake: "Tesla", vehicleModel: "Model 3", vin: "5YJ3E1EA0PF000001", dateOfLoss: "2026-10-01", repairFacility: "Synthetic shop", dvAmount: "1250.00", adjustedVehicleValue: "25000.00", prelossValue: "", postlossValue: "", carfaxReported: true, dvSourcePage: "Section 4, page 86", warnings: [] };
let container: HTMLDivElement, root: Root, props: InsuranceDirectDvReviewProps, fetcher: ReturnType<typeof vi.fn>;
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const success = () => response({ report, currency: "USD", amountUnit: "dollars" });
const mount = async () => { await act(async () => root.render(React.createElement(InsuranceDirectDvReview, props))); };
const button = (id: string) => container.querySelector<HTMLButtonElement>(`#${id}`)!;
const click = async (id: string) => { await act(async () => button(id).click()); };
async function upload(file = new File(["%PDF-1.7 synthetic"], "completed-dv.pdf", { type: "application/pdf" })) {
  const input = container.querySelector<HTMLInputElement>("#lou-dv-report-file")!;
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); await new Promise(resolve => setTimeout(resolve, 0)); });
}
beforeEach(() => {
  fetcher = vi.fn().mockImplementation(async () => success()); vi.stubGlobal("fetch", fetcher);
  props = { current: { claimNumber: report.claimNumber, vin: report.vin, dvAmount: "", dvMethod: "", prelossValue: "", postlossValue: "" }, confirmed: false, onApply: vi.fn(), onInvalidate: vi.fn(), onManualConfirm: vi.fn(), onSourceFile: vi.fn() };
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
describe("Completed DV report automatic prefill", () => {
  it("does not request, poll or import on mount", async () => {
    await mount(); expect(fetcher).not.toHaveBeenCalled(); expect(props.onApply).not.toHaveBeenCalled(); expect(container.querySelector("#lou-dv-manual-fallback")).toBeNull(); expect(container.textContent).toContain("Opening the calculator does not submit a request");
  });
  it("applies the authenticated USD source once without checkbox or Apply-button gates", async () => {
    await mount(); await upload(); expect(fetcher).toHaveBeenCalledOnce(); expect(fetcher.mock.calls[0][0]).toBe("/api/insurance-direct/dv-report/analyze"); expect(fetcher.mock.calls[0][1]).toMatchObject({ method: "POST", credentials: "include" }); expect(fetcher.mock.calls[0][1].body.has("file")).toBe(false);
    expect(container.textContent).toContain("$1250.00"); expect(props.onApply).toHaveBeenCalledOnce(); expect(props.onApply).toHaveBeenCalledWith(report); expect(container.querySelector('input[type="checkbox"]')).toBeNull(); expect(container.querySelector("#lou-dv-apply-report")).toBeNull(); expect(container.textContent).toContain("does not confirm a separate Carfax enclosure");
  });
  it.each(["vin", "claimNumber"] as const)("blocks a mismatched %s with no bypass", async name => {
    props.current[name] = "OTHER-IDENTITY"; await mount(); await upload(); expect(props.onApply).not.toHaveBeenCalled(); expect(container.textContent).toContain("does not match"); expect(container.querySelector("#lou-dv-manual-fallback")).toBeNull();
  });
  it("keeps unknown claim roles explicit rather than assigning them to Whip", async () => {
    fetcher.mockResolvedValue(response({ report: { ...report, claimNumberRole: "unknown" }, currency: "USD", amountUnit: "dollars" })); props.current.claimNumber = "OTHER-CLAIM"; await mount(); await upload(); expect(container.textContent).toContain("role unknown; not assigned to Whip"); expect(props.onApply).toHaveBeenCalledOnce();
  });
  it("preserves the report after its own automatic blank-identity fill", async () => {
    props.current.claimNumber=""; props.current.vin="";
    props.onApply = vi.fn(() => { props.current={...props.current,claimNumber:report.claimNumber,vin:report.vin,dvAmount:report.dvAmount}; });
    await mount(); await upload(); props.confirmed=true; await mount(); expect(container.textContent).toContain("$1250.00"); expect(container.querySelector("#lou-dv-source-confirmed")).not.toBeNull(); expect(props.onApply).toHaveBeenCalledOnce();
  });
  it("offers manual completed-source use only after genuine reader failure", async () => {
    fetcher.mockResolvedValue(response({ error: "The supported report-reading model is unavailable. Enter the report facts manually." }, 422)); await mount(); await upload(); expect(container.querySelector("#lou-dv-manual-fallback")).not.toBeNull(); expect(props.onManualConfirm).not.toHaveBeenCalled(); await click("lou-dv-manual-confirmed"); expect(props.onManualConfirm).toHaveBeenCalledWith(true); expect(props.onApply).not.toHaveBeenCalled();
  });
  it.each([401, 400])("does not use HTTP %s as parser-failure bypass", async status => {
    fetcher.mockResolvedValue(response({ error: "Sign in or choose a valid file" }, status)); await mount(); await upload(); expect(container.querySelector("#lou-dv-manual-fallback")).toBeNull();
  });
  it.each(["This is a repair invoice or estimate, not a DV appraisal.","PDF must contain 1–100 pages."])("does not bypass invalid source: %s", async error => {
    fetcher.mockResolvedValue(response({ error }, 422)); await mount(); await upload(); expect(container.querySelector("#lou-dv-manual-fallback")).toBeNull(); expect(props.onApply).not.toHaveBeenCalled();
  });
  it("does not bypass a report identity or claim reference conflict", async () => {
    fetcher.mockResolvedValue(response({ error: "Conflicting report identity or claim references were found. Select the correct report manually." }, 422)); await mount(); await upload();
    expect(container.querySelector("#lou-dv-manual-fallback")).toBeNull(); expect(props.onApply).not.toHaveBeenCalled(); expect(props.onManualConfirm).not.toHaveBeenCalled(); expect(container.querySelector("#lou-dv-manual-confirmed")).toBeNull();
  });
  it.each([{ currency: "USD", amountUnit: "cents" }, { currency: "CAD", amountUnit: "dollars" }])("rejects incompatible currency %j", async units => {
    fetcher.mockResolvedValue(response({ report, ...units })); await mount(); await upload(); expect(container.textContent).toContain("unverified currency units"); expect(props.onApply).not.toHaveBeenCalled();
  });
  it("rejects empty, unsupported and over-50 MB files without calls", async () => {
    await mount(); await upload(new File([], "empty.pdf", { type: "application/pdf" })); await upload(new File(["bad"], "bad.txt", { type: "text/plain" })); const huge = new File(["x"], "huge.pdf", { type: "application/pdf" }); Object.defineProperty(huge, "size", { value: 50 * 1024 * 1024 + 1 }); await upload(huge); expect(fetcher).not.toHaveBeenCalled();
  });
  it("accepts a source above the former 20 MB limit", async () => {
    await mount(); const large=new File(["x"],"large.pdf",{type:"application/pdf"}); Object.defineProperty(large,"size",{value:49*1024*1024}); await upload(large); expect(props.onApply).toHaveBeenCalledWith(report); expect(container.textContent).toContain("100 PDF pages");
  });
  it.each(["", "application/octet-stream", "application/x-pdf"])("submits the original .pdf File with browser metadata %j to server validation", async type => {
    const file = new File(["%PDF-1.7 synthetic"], "downloaded-appraisal.PDF", { type });
    await mount(); await upload(file);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(props.onApply).toHaveBeenCalledWith(report);
    expect(props.onSourceFile).toHaveBeenLastCalledWith(file);
  });
  it.each(["text/plain", "text/html", "image/gif"])("does not relabel explicit unsupported %s even when named .pdf", async type => {
    await mount(); await upload(new File(["bad"], "appraisal.pdf", { type }));
    expect(fetcher).not.toHaveBeenCalled(); expect(props.onApply).not.toHaveBeenCalled();
  });
  it("ignores late responses after reset and permits same-file retry", async () => {
    let resolve!: (value: Response) => void; fetcher.mockImplementationOnce(() => new Promise(done => { resolve = done; })); await mount(); await upload(); await click("lou-dv-reset-review"); await act(async () => resolve(success())); expect(props.onApply).not.toHaveBeenCalled(); expect(button("lou-dv-read-report").disabled).toBe(false); await upload(); expect(props.onApply).toHaveBeenCalledOnce();
  });
  it("ignores late responses after identity changes", async () => {
    let resolve!: (value: Response) => void; fetcher.mockImplementationOnce(() => new Promise(done => { resolve = done; })); await mount(); await upload(); props.current = { ...props.current, vin: "OTHER-VIN" }; await mount(); await act(async () => resolve(success())); expect(props.onApply).not.toHaveBeenCalled();
  });
  it("aborts and ignores late responses after unmount", async () => {
    let resolve!: (value: Response) => void; fetcher.mockImplementationOnce(() => new Promise(done => { resolve = done; })); await mount(); await upload(); const signal = fetcher.mock.calls[0][1].signal; await act(async () => root.render(null)); expect(signal.aborted).toBe(true); await act(async () => resolve(success())); expect(props.onApply).not.toHaveBeenCalled();
  });
  it("does not reapply an old report over later manual edits", async () => {
    await mount(); await upload(); props.current = { ...props.current, dvAmount: "1500.00" }; await mount(); expect(props.onApply).toHaveBeenCalledOnce();
  });
});

 describe('Transient DV attachment lifecycle', () => {
  it('hands off the exact uploaded File without persisting its bytes, and clear removes it', async () => {
    const file = new File(['%PDF-1.7 synthetic'], 'original.pdf', {type:'application/pdf'});
    await mount(); await upload(file);
    expect(props.onSourceFile).toHaveBeenLastCalledWith(file);
    expect(container.textContent).toContain('attached automatically');
    await click('lou-dv-reset-review');
    expect(props.onSourceFile).toHaveBeenLastCalledWith(null);
  });
  it('keeps the source through genuine parser failure for manually entered report facts', async () => {
    fetcher.mockResolvedValue(response({error:'The report-reading model is unavailable.'},422));
    const file = new File(['synthetic'],'manual.pdf',{type:'application/pdf'});
    await mount();await upload(file);
    expect(props.onSourceFile).toHaveBeenLastCalledWith(file);
    await click('lou-dv-manual-confirmed');
    expect(props.onManualConfirm).toHaveBeenCalledWith(true);
  });
  it('preserves the attachment when a matched repair source fills a blank own-claim reference', async () => {
    props.current.claimNumber='';
    fetcher.mockResolvedValue(response({report:{...report,claimNumber:'',claimNumberRole:'unknown'},currency:'USD',amountUnit:'dollars'}));
    const file = new File(['synthetic'],'matched.pdf',{type:'application/pdf'});
    await mount();await upload(file);
    props.current={...props.current,claimNumber:report.claimNumber};
    await mount();expect(props.onSourceFile).toHaveBeenLastCalledWith(file);
  });
  it('identity edits and invalid replacement files remove the prior attachment', async () => {
    await mount();await upload();
    props.current={...props.current,vin:'OTHER-VIN'};await mount();
    expect(props.onSourceFile).toHaveBeenLastCalledWith(null);
    await upload(new File(['bad'],'bad.txt',{type:'text/plain'}));
    expect(props.onSourceFile).toHaveBeenLastCalledWith(null);
  });
 });

describe("Bounded DV reading and same-source recovery", () => {
  async function startPending(file: File) {
    await mount(); vi.useFakeTimers();
    const input = container.querySelector<HTMLInputElement>("#lou-dv-report-file")!;
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
  }
  it.each(["headers", "body"])("ends an indefinitely pending %s without applying or detaching the report", async stage => {
    let resolve!: (value: any) => void;
    const pending = new Promise(done => { resolve = done; });
    fetcher.mockImplementationOnce(() => stage === "headers" ? pending : Promise.resolve({ ok: true, headers: new Headers({ "content-type": "application/json" }), json: () => pending }));
    const file = new File(["%PDF-1.7 synthetic"], "same.pdf", { type: "application/pdf" });
    await startPending(file);
    expect(button("lou-dv-read-report").disabled).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(DV_REPORT_CLIENT_TIMEOUT_MS); });
    expect(button("lou-dv-read-report").disabled).toBe(false);
    expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);
    expect(props.onSourceFile).toHaveBeenLastCalledWith(file);
    expect(container.textContent).toContain(DV_REPORT_TIMEOUT_MESSAGE);
    expect(container.querySelector("#lou-dv-manual-fallback")).toBeNull();
    expect(props.onApply).not.toHaveBeenCalled();
    await act(async () => resolve(stage === "headers" ? success() : { report, currency: "USD", amountUnit: "dollars" }));
    expect(props.onApply).not.toHaveBeenCalled();
    await click("lou-dv-retry-report");
    expect(props.onApply).toHaveBeenCalledOnce();
    expect(props.onSourceFile).toHaveBeenLastCalledWith(file);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("keeps the exact source on Cancel Reading and retries it without another file selection", async () => {
    fetcher.mockImplementationOnce(() => new Promise(() => undefined));
    const file = new File(["%PDF-1.7 synthetic"], "cancel.pdf", { type: "application/pdf" });
    await startPending(file); await click("lou-dv-reset-review");
    expect(props.onSourceFile).toHaveBeenLastCalledWith(file);
    expect(container.textContent).toContain("Reading cancelled");
    expect(vi.getTimerCount()).toBe(0);
    await click("lou-dv-retry-report");
    expect(props.onApply).toHaveBeenCalledOnce();
  });
  it("retires the deadline on identity change and does not keep a wrong-claim attachment", async () => {
    fetcher.mockImplementationOnce(() => new Promise(() => undefined));
    await startPending(new File(["%PDF-1.7 synthetic"], "other.pdf", { type: "application/pdf" }));
    props.current = { ...props.current, vin: "OTHER-VIN" }; await mount();
    expect(vi.getTimerCount()).toBe(0); expect(props.onSourceFile).toHaveBeenLastCalledWith(null);
    expect(container.querySelector("#lou-dv-retry-report")).toBeNull();
  });
});
