import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { analyzeInsuranceDirectDvUpload } from "./insuranceDirectDvAnalysis";
import { DV_REPORT_ANALYSIS_TIMEOUT_MS, DV_REPORT_TIMEOUT_MESSAGE } from "../shared/insuranceDirectDv";
const mocks = vi.hoisted(() => ({ info: vi.fn(), text: vi.fn(), render: vi.fn(), destroy: vi.fn(), catalog: vi.fn(), invoke: vi.fn(), input: undefined as Uint8Array | undefined }));
vi.mock("pdf-parse", () => ({ PDFParse: class { constructor(options: any) { mocks.input = options.data; } getInfo = mocks.info; getText = mocks.text; getScreenshot = mocks.render; destroy = mocks.destroy; } }));
vi.mock("./_core/llm", () => ({ listLLMModels: mocks.catalog, invokeLLM: mocks.invoke }));
const VIN = "5YJ3E1EA0PF000001";
const metadata = `Diminished Value Report\nReport ID: RPT-TIME\nReport Date: 2026-10-14\nAppraiser: Synthetic Appraiser\nClaimant: Synthetic Owner\nVIN: ${VIN}\nVehicle: 2024 Tesla Model 3`;
function begin() { const bytes = Buffer.from("%PDF-1.7 synthetic"); return { bytes, result: analyzeInsuranceDirectDvUpload({ bytes, fileName: "synthetic.pdf", mimeType: "application/pdf" }) }; }
const never = () => new Promise<any>(() => undefined);
beforeEach(() => {
  vi.useFakeTimers(); vi.clearAllMocks();
  mocks.info.mockReset().mockResolvedValue({ total: 2 });
  mocks.text.mockReset().mockResolvedValue({ total: 2, text: "", pages: [{ num: 1, text: metadata }, { num: 2, text: "Final Diminished Value Opinion: $2,499.25\nSynthetic supporting report conclusions." }] });
  mocks.render.mockReset().mockImplementation(async ({ first, last }) => ({ total: 9, pages: Array.from({ length: last - first + 1 }, (_, i) => ({ pageNumber: first + i, data: new Uint8Array([1, 2, 3]), dataUrl: "" })) }));
  mocks.destroy.mockReset().mockResolvedValue(undefined);
  mocks.catalog.mockReset().mockResolvedValue({ data: [{ id: "gpt-5-mini" }, { id: "gemini-3-flash-preview" }] });
  mocks.invoke.mockReset().mockImplementation(never);
});
afterEach(() => vi.useRealTimers());
describe("native DV total deadline", () => {
  it.each(["info", "text", "catalog", "provider", "render"])("stops an indefinitely pending %s stage and wipes its input", async stage => {
    if (stage === "info") mocks.info.mockImplementationOnce(never);
    if (stage === "text") mocks.text.mockImplementationOnce(never);
    if (stage === "catalog") mocks.catalog.mockImplementationOnce(never);
    if (stage === "render") {
      mocks.text.mockResolvedValue({ total: 2, text: "", pages: [{ num: 1, text: metadata }, { num: 2, text: "" }] });
      mocks.render.mockImplementationOnce(never);
    }
    const test = begin(); await vi.advanceTimersByTimeAsync(DV_REPORT_ANALYSIS_TIMEOUT_MS + 2_000); const result = await test.result;
    expect(result.report).toBeUndefined(); expect(result.error).toBe(DV_REPORT_TIMEOUT_MESSAGE);
    expect(result.failure).toMatchObject({ stage: stage === "info" || stage === "text" ? "parse" : stage === "provider" ? "provider" : stage, reason: "timeout" });
    expect(test.bytes.every(value => value === 0)).toBe(true); expect(mocks.input?.every(value => value === 0)).toBe(true);
    expect(mocks.destroy).toHaveBeenCalledOnce();
    if (stage !== "provider") expect(mocks.invoke).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("returns a valid deterministic result even when worker destroy never settles", async () => {
    mocks.text.mockResolvedValue({ total: 2, text: "", pages: [{ num: 1, text: `CarSense Appraisals\n${metadata}` }, { num: 2, text: "Final Diminished Value Opinion: $2,499.25" }] });
    mocks.destroy.mockImplementationOnce(never);
    const test = begin(); await vi.advanceTimersByTimeAsync(2_000); const result = await test.result;
    expect(result.report).toMatchObject({ dvAmount: "249925", dvSourcePage: "2" });
    expect(test.bytes.every(value => value === 0)).toBe(true); expect(vi.getTimerCount()).toBe(0);
  });
  it("cancels a pending stage on caller disconnect without a new model call", async () => {
    mocks.info.mockImplementationOnce(never); const control = new AbortController(); const bytes = Buffer.from("%PDF-1.7 synthetic");
    const running = analyzeInsuranceDirectDvUpload({ bytes, fileName: "synthetic.pdf", mimeType: "application/pdf", signal: control.signal });
    control.abort(); await vi.advanceTimersByTimeAsync(0); const result = await running;
    expect(result.report).toBeUndefined(); expect(result.failure?.reason).toBe("cancelled"); expect(bytes.every(value => value === 0)).toBe(true); expect(mocks.catalog).not.toHaveBeenCalled();
  });
  it("does not return an early opinion when a later batch stalls or completes after timeout", async () => {
    mocks.info.mockResolvedValue({ total: 9 }); mocks.text.mockResolvedValue({ total: 9, text: "", pages: Array.from({ length: 9 }, (_, i) => ({ num: i + 1, text: "" })) });
    const report = { reportId: "RPT-TIME", reportDate: "", appraiser: "", methodology: "", claimNumber: "", claimNumberRole: "unknown", claimantName: "", vehicleYear: "", vehicleMake: "", vehicleModel: "", vin: VIN, dateOfLoss: "", repairFacility: "", dvAmount: "728519", adjustedVehicleValue: "", prelossValue: "", postlossValue: "", carfaxReported: null, dvSourcePage: "4", warnings: [] };
    const output = { choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ report, vinCandidates: [VIN], ambiguousVehicle: false, documentKind: "dv_appraisal", dvOpinionRank: 3 }) } }] };
    let resolve!: (value: any) => void;
    mocks.invoke.mockResolvedValueOnce(output).mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const test = begin(); await vi.advanceTimersByTimeAsync(DV_REPORT_ANALYSIS_TIMEOUT_MS); const result = await test.result;
    expect(result.report).toBeUndefined(); expect(result.failure).toMatchObject({ reason: "timeout", pageStart: 8, pageEnd: 9 }); expect(mocks.invoke).toHaveBeenCalledTimes(2);
    resolve(output); await Promise.resolve(); expect(mocks.invoke).toHaveBeenCalledTimes(2); expect(test.bytes.every(value => value === 0)).toBe(true);
  });
});
