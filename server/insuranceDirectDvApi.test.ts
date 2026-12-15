import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Express } from "express";
import { registerInsuranceDirectDvApi } from "./insuranceDirectDvApi";
import { DV_REPORT_MAX_BYTES, DV_REPORT_ANALYSIS_TIMEOUT_MS, DV_REPORT_REVIEW_TIMEOUT_MS } from "../shared/insuranceDirectDv";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), analyze: vi.fn(), review: vi.fn(), multer: vi.fn(), memory: vi.fn(), upload: vi.fn(), pending: undefined as Promise<void> | undefined, uploadError: null as Error | null }));
vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest: mocks.auth } }));
vi.mock("./insuranceDirectDvAnalysis", () => ({ analyzeInsuranceDirectDvUpload: mocks.analyze }));
vi.mock("./db", () => ({ createInsuranceDirectDvReview: mocks.review }));
vi.mock("multer", () => ({ default: Object.assign(mocks.multer, { memoryStorage: mocks.memory }) }));
const OWN = "RCK-1234-123456-123456";
function baseReport() {
  return { reportId: "RPT-SYNTHETIC", reportDate: "2026-10-14", appraiser: "Synthetic Appraiser", methodology: "Explicit market comparison", claimNumber: OWN, claimNumberRole: "our" as const, ourClaimNumber: OWN, carrierClaimNumber: "CARRIER-123", carrierName: "Synthetic Insurance", driverName: "Synthetic Driver", repairStart: "2026-09-02", returnedToService: "2026-09-12", estimateDate: "2026-09-01", roNumber: "RO-123", claimantName: "Synthetic Owner", vehicleYear: "2024", vehicleMake: "Tesla", vehicleModel: "Model 3", vin: "5YJ3E1EA0PF000001", dateOfLoss: "2026-09-01", repairFacility: "Synthetic Shop", dvAmount: "249925", adjustedVehicleValue: "3000000", prelossValue: "", postlossValue: "", carfaxReported: null, dvSourcePage: "100", warnings: [] };
}
function fixture() {
  let handler: any;
  const app = { post: (_route: string, fn: any) => { handler = fn; } } as unknown as Express;
  registerInsuranceDirectDvApi(app);
  const buffer = Buffer.from("PRIVATE synthetic report bytes");
  const req: any = { body: { claimNumber: "FORM-CLAIM" }, file: { buffer, originalname: "PRIVATE-source-name.pdf", mimetype: "application/pdf" } };
  const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
  return { req, res, buffer, async run() { await handler(req, res); await mocks.pending; } };
}
beforeEach(() => {
  vi.clearAllMocks(); mocks.pending = undefined; mocks.uploadError = null;
  mocks.memory.mockReturnValue("memory-storage");
  mocks.upload.mockImplementation((req, res, callback) => { mocks.pending = callback(mocks.uploadError); });
  mocks.multer.mockReturnValue({ single: vi.fn().mockReturnValue(mocks.upload) });
  mocks.auth.mockResolvedValue({ id: 1, name: "Synthetic Handler" });
  mocks.analyze.mockResolvedValue({ report: baseReport(), modelId: "deterministic-carsense", warnings: ["Review against source"] });
  mocks.review.mockResolvedValue(42);
});
afterEach(() => vi.useRealTimers());

describe("authenticated transient DV upload API", () => {
  it("uses the shared50MB multer limit and retains structured dollar facts only", async () => {
    const test = fixture(); await test.run();
    expect(mocks.multer).toHaveBeenCalledWith({ storage: "memory-storage", limits: { fileSize: DV_REPORT_MAX_BYTES, files: 1 } });
    expect(test.res.status).toHaveBeenCalledWith(200);
    const returned = test.res.json.mock.calls[0][0];
    expect(returned).toMatchObject({ currency: "USD", amountUnit: "dollars", reviewId: 42, report: { dvAmount: "2499.25", adjustedVehicleValue: "30000.00", ourClaimNumber: OWN, carrierClaimNumber: "CARRIER-123", returnedToService: "2026-09-12" } });
    const retained = mocks.review.mock.calls[0][0];
    expect(retained).toMatchObject({ claimNumber: OWN, status: "parsed", createdByUserId: 1, reviewOutput: { currency: "USD", amountUnit: "dollars", handlerVerificationRequired: true } });
    expect(JSON.stringify(retained)).not.toContain("PRIVATE");
    expect(test.buffer.every(byte => byte === 0)).toBe(true);
  });
  it("authenticates before uploading and performs no analysis or DB operation when unsigned", async () => {
    mocks.auth.mockResolvedValue(null); const test = fixture(); await test.run();
    expect(test.res.status).toHaveBeenCalledWith(401); expect(mocks.upload).not.toHaveBeenCalled(); expect(mocks.analyze).not.toHaveBeenCalled(); expect(mocks.review).not.toHaveBeenCalled();
  });
  it("never links an unknown or carrier claim as the own claim", async () => {
    const report = baseReport(); delete (report as any).ourClaimNumber; report.claimNumber = "CARRIER-123"; report.claimNumberRole = "unknown" as any;
    mocks.analyze.mockResolvedValue({ report, modelId: "test", warnings: [] });
    const test = fixture(); await test.run(); expect(mocks.review.mock.calls[0][0].claimNumber).toBe("FORM-CLAIM");
  });
  it("clears source bytes on upload failure, analysis rejection, or review-recording rejection", async () => {
    mocks.uploadError = new Error("PRIVATE multer error"); let test = fixture(); await test.run();
    expect(test.res.status).toHaveBeenCalledWith(400); expect(test.res.json.mock.calls[0][0].error).toContain("50 MB"); expect(test.buffer.every(byte => byte === 0)).toBe(true); expect(mocks.review).not.toHaveBeenCalled();
    mocks.uploadError = null; mocks.analyze.mockRejectedValueOnce(new Error("PRIVATE parser error")); test = fixture(); await test.run(); expect(test.res.status).toHaveBeenCalledWith(500); expect(test.buffer.every(byte => byte === 0)).toBe(true); expect(JSON.stringify(test.res.json.mock.calls)).not.toContain("PRIVATE");
    mocks.review.mockRejectedValueOnce(new Error("PRIVATE DB error")); test = fixture(); await test.run(); expect(test.res.status).toHaveBeenCalledWith(503); expect(test.buffer.every(byte => byte === 0)).toBe(true); expect(JSON.stringify(test.res.json.mock.calls)).not.toContain("PRIVATE");
  });
  it("returns failed structured reviews as422 and cleans the upload", async () => {
    mocks.analyze.mockResolvedValue({ modelId: "none", warnings: ["Review source"], error: "No unambiguous DV opinion" }); const test = fixture(); await test.run();
    expect(test.res.status).toHaveBeenCalledWith(422); expect(mocks.review.mock.calls[0][0]).toMatchObject({ status: "failed", reviewOutput: { report: null, error: "No unambiguous DV opinion" } }); expect(test.buffer.every(byte => byte === 0)).toBe(true);
  });
  it("records and returns only fixed reader-stage metadata, with no source-bearing logs", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const failure = { stage: "provider", pageStart: 8, pageEnd: 15 };
      mocks.analyze.mockResolvedValue({ modelId: "gemini-3-flash-preview", warnings: [], error: "The report could not be read reliably. Enter the report facts manually.", failure });
      const test = fixture(); await test.run();
      expect(test.res.status).toHaveBeenCalledWith(422);
      expect(test.res.json.mock.calls[0][0]).toMatchObject({ failure, report: undefined });
      expect(mocks.review.mock.calls[0][0].reviewOutput).toMatchObject({ failure, report: null });
      expect(warn).toHaveBeenCalledWith("[InsuranceDirectDV] Automatic reading failed", JSON.stringify(failure));
      expect(JSON.stringify(warn.mock.calls)).not.toContain("PRIVATE");
      expect(test.buffer.every(byte => byte === 0)).toBe(true);
    } finally { warn.mockRestore(); }
  });
  it("bounds an indefinitely waiting authentication check before reading any file", async () => {
    vi.useFakeTimers(); mocks.auth.mockImplementationOnce(() => new Promise(() => undefined));
    const test = fixture(); const running = test.run(); await vi.advanceTimersByTimeAsync(10_000); await running;
    expect(test.res.status).toHaveBeenCalledWith(503); expect(mocks.upload).not.toHaveBeenCalled(); expect(mocks.review).not.toHaveBeenCalled();
  });
  it("bounds a never-settling analyzer, aborts it, wipes the source and ignores its late result", async () => {
    vi.useFakeTimers(); let resolve!: (value: any) => void;
    mocks.analyze.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const test = fixture(); const running = test.run(); await vi.advanceTimersByTimeAsync(DV_REPORT_ANALYSIS_TIMEOUT_MS + 3_000); await running;
    expect(test.res.status).toHaveBeenCalledWith(504); expect(mocks.analyze.mock.calls[0][0].signal.aborted).toBe(true);
    expect(test.buffer.every(byte => byte === 0)).toBe(true); expect(mocks.review).not.toHaveBeenCalled();
    resolve({ report: baseReport(), modelId: "test", warnings: [] }); await Promise.resolve();
    expect(test.res.json).toHaveBeenCalledOnce(); expect(mocks.review).not.toHaveBeenCalled();
  });
  it("bounds review saving without claiming a saved ID or retrying an uncertain insert", async () => {
    vi.useFakeTimers(); let resolve!: (value: number) => void;
    mocks.review.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const test = fixture(); const running = test.run(); await vi.advanceTimersByTimeAsync(DV_REPORT_REVIEW_TIMEOUT_MS); await running;
    expect(test.res.status).toHaveBeenCalledWith(503); expect(test.res.json.mock.calls[0][0]).not.toHaveProperty("report"); expect(test.res.json.mock.calls[0][0]).not.toHaveProperty("reviewId");
    expect(mocks.review).toHaveBeenCalledOnce(); expect(test.buffer.every(byte => byte === 0)).toBe(true);
    resolve(99); await Promise.resolve(); expect(test.res.json).toHaveBeenCalledOnce();
  });
  it("records an actual timed-out analysis once before returning its safe504 outcome", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      mocks.analyze.mockResolvedValue({ modelId: "test", warnings: [], error: "Automatic reading took too long", failure: { stage: "provider", reason: "timeout", pageStart: 8, pageEnd: 15 } });
      const test = fixture(); await test.run();
      expect(test.res.status).toHaveBeenCalledWith(504); expect(mocks.review).toHaveBeenCalledOnce();
      expect(mocks.review.mock.calls[0][0]).toMatchObject({ status: "failed" }); expect(test.res.json.mock.calls[0][0]).toHaveProperty("reviewId", 42);
    } finally { warn.mockRestore(); }
  });
});
