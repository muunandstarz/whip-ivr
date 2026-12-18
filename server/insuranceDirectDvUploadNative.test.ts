import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { registerInsuranceDirectDvApi } from "./insuranceDirectDvApi";
import { DV_REPORT_MAX_BYTES, type DvReportFacts } from "../shared/insuranceDirectDv";

// Real multipart middleware, PDF.js parsing/rendering, batch merging and API.
// Only authentication, persistence and provider boundaries are replaced.
const services = vi.hoisted(() => ({ auth: vi.fn(), review: vi.fn(), catalog: vi.fn(), invoke: vi.fn() }));
vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest: services.auth } }));
vi.mock("./db", () => ({ createInsuranceDirectDvReview: services.review }));
vi.mock("./_core/llm", () => ({ listLLMModels: services.catalog, invokeLLM: services.invoke }));
const CLAIM = "RCK-1234-123456-123456";
const VIN = "5YJ3E1EA0PF000001";
const empty = (): DvReportFacts => ({ reportId: "", reportDate: "", appraiser: "", methodology: "", claimNumber: "", claimNumberRole: "unknown", claimantName: "", vehicleYear: "", vehicleMake: "", vehicleModel: "", vin: "", dateOfLoss: "", repairFacility: "", dvAmount: "", adjustedVehicleValue: "", prelossValue: "", postlossValue: "", carfaxReported: null, dvSourcePage: "", warnings: [] });
let server: Server | undefined;
let endpoint = "";
let transport: typeof fetch;

async function post(bytes: Buffer, mime = "application/pdf", filename = "synthetic-scan.pdf") {
  const body = new FormData();
  body.append("file", new Blob([new Uint8Array(bytes)], { type: mime }), filename);
  body.append("claimNumber", CLAIM);
  try {
    const response = await fetch(endpoint, { method: "POST", body });
    return { status: response.status, result: await response.json() };
  } finally {
    body.delete("file");
    bytes.fill(0);
  }
}
async function syntheticScan() {
  const pdf = await PDFDocument.create();
  for (let pageNumber = 1; pageNumber <= 38; pageNumber++) {
    const text = pageNumber === 1
      ? `Synthetic appraisal ${CLAIM} ${VIN}`
      : pageNumber === 38 ? "Final Diminished Value Opinion: $2,499.25" : `Synthetic supporting page ${pageNumber}`;
    const imageBytes = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="612" height="792"><rect width="100%" height="100%" fill="white"/><text x="35" y="50" font-size="12">${text}</text></svg>`)).png().toBuffer();
    const image = await pdf.embedPng(imageBytes);
    pdf.addPage([612, 792]).drawImage(image, { x: 0, y: 0, width: 612, height: 792 });
    imageBytes.fill(0);
  }
  const source = await pdf.save();
  // Non-customer fixture above common 5/6 MiB body defaults, below 50 MiB.
  const bytes = Buffer.alloc(7 * 1024 * 1024, 32);
  bytes.set(source);
  source.fill(0);
  return bytes;
}

beforeEach(async () => {
  vi.clearAllMocks();
  services.auth.mockResolvedValue({ id: 1, name: "Synthetic Handler" });
  services.review.mockResolvedValue(42);
  services.catalog.mockResolvedValue({ data: [{ id: "gemini-3-flash-preview", capabilities: { supports_vision: true, supports_response_format_json_schema: true } }] });
  transport = globalThis.fetch;
  const app = express();
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  registerInsuranceDirectDvApi(app);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server!.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing local test address");
  endpoint = `http://127.0.0.1:${address.port}/api/insurance-direct/dv-report/analyze`;
  vi.stubGlobal("fetch", vi.fn((url: string, options?: RequestInit) => {
    if (url !== endpoint) throw new Error("External network forbidden in synthetic DV upload test");
    return transport(url, options);
  }));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server!.close(() => resolve())); }
  server = undefined;
});

describe("native scan-only completed-DV multipart upload", () => {
  async function textAppraisal() {
    const document = await PDFDocument.create();
    document.addPage([612, 792]).drawText([
      "CarSense Appraisals", "Diminished Value Report", "Report ID: RPT-COMPAT",
      "Report Date: 2026-12-01", "Appraiser: Synthetic Appraiser", "Claimant: Synthetic Owner",
      `Our Claim Number: ${CLAIM}`, `VIN: ${VIN}`, "Vehicle: 2024 Tesla Model Y",
      "Pre-loss Value: $30,000.00", "Final Diminished Value Opinion: $1,250.00",
    ].join("\n"), { x: 25, y: 750, size: 10 });
    return Buffer.from(await document.save());
  }
  it.each(["", "application/octet-stream", "application/x-pdf"])("parses actual PDF bytes with multipart browser type %j without a model call", async mime => {
    const { status, result } = await post(await textAppraisal(), mime, "completed-appraisal.PDF");
    expect(status).toBe(200);
    expect(result.report).toMatchObject({ dvAmount: "1250.00", prelossValue: "30000.00", vin: VIN, ourClaimNumber: CLAIM });
    expect(services.catalog).not.toHaveBeenCalled(); expect(services.invoke).not.toHaveBeenCalled();
    expect(services.review).toHaveBeenCalledOnce();
  });
  it.each([{ pages: 39, opinionPage: 6 }, { pages: 37, opinionPage: 4 }])("reads a synthetic 26 MiB $pages-page tracked-heading report without mistaking wrapped Model prose for identity", async ({ pages, opinionPage }) => {
    const pdf = await PDFDocument.create();
    for (let num = 1; num <= pages; num++) {
      const text = num === 1 ? [
        "CarSense Appraisals", "Diminished Value Report", "Prepared 2026-12-01",
        "C L A I M A N T", "Synthetic Owner", "C L A I M N U M B E R", "SYN-CARRIER",
        "D AT E O F L O S S", "2026-11-01", "R E PA I R S H O P", "Synthetic Repair",
        "Year", "2024", "Make", "Tesla", "Model", "Model 3", "VIN", VIN,
      ].join("\n") : num === 2 ? "Synthetic comparable evidence for a Tesla\nModel 3 with similar mileage and synthetic condition."
        : num === opinionPage ? "T O TA L D I M I N I S H E D VA L U E\n$1,250.25\nDiminished Value Opinion: $1,250.25\nAdjusted Vehicle Value: $18,000.00"
        : `Synthetic supporting exhibit page ${num}, containing no additional identity or amount.`;
      pdf.addPage([612, 792]).drawText(text, { x: 25, y: 750, size: 10 });
    }
    const source = Buffer.from(await pdf.save());
    const eof = source.lastIndexOf("%%EOF");
    expect(eof).toBeGreaterThan(0);
    const bytes = Buffer.alloc(26 * 1024 * 1024, 32);
    bytes.set(source.subarray(0, eof));
    bytes.set(source.subarray(eof), bytes.length - (source.length - eof));
    source.fill(0);
    const { status, result } = await post(bytes, "application/octet-stream", "synthetic-tracked.PDF");
    expect(status).toBe(200);
    expect(result).toMatchObject({ modelId: "deterministic-carsense", reviewId: 42, report: {
      reportId: "", claimantName: "Synthetic Owner", claimNumber: "SYN-CARRIER", claimNumberRole: "unknown",
      dateOfLoss: "2026-11-01", repairFacility: "Synthetic Repair", vehicleMake: "Tesla", vehicleModel: "Model 3", vin: VIN,
      dvAmount: "1250.25", dvSourcePage: String(opinionPage), adjustedVehicleValue: "18000.00", prelossValue: "", postlossValue: "",
    } });
    expect(services.catalog).not.toHaveBeenCalled(); expect(services.invoke).not.toHaveBeenCalled();
    expect(services.review).toHaveBeenCalledOnce();
    expect(JSON.stringify(services.review.mock.calls)).not.toContain("synthetic-tracked.PDF");
  }, 30_000);
  it("rejects a native BMW model conflict in an unpunctuated supporting field and records only a failed review", async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([612, 792]).drawText([
      "CarSense Appraisals", "Diminished Value Report", "Make: BMW", "Model: 5 Series",
      "Final Diminished Value Opinion: $1,250.25", "Synthetic appraisal identity evidence.",
    ].join("\n"), { x: 25, y: 750, size: 10 });
    pdf.addPage([612, 792]).drawText("Synthetic supporting identity evidence.\nMake: BMW\nModel 3 Series", { x: 25, y: 750, size: 10 });
    const { status, result } = await post(Buffer.from(await pdf.save()));
    expect(status).toBe(422); expect(result.report).toBeUndefined();
    expect(result.error).toContain("Conflicting report identity");
    expect(services.catalog).not.toHaveBeenCalled(); expect(services.invoke).not.toHaveBeenCalled();
    expect(services.review).toHaveBeenCalledOnce();
    expect(services.review.mock.calls[0][0]).toMatchObject({ status: "failed", reviewOutput: { report: null, failure: { stage: "validation" } } });
  });
  it.each([
    ["application/octet-stream", "fake.pdf", Buffer.from("not a PDF")],
    ["text/plain", "appraisal.pdf", null],
    ["image/png", "appraisal.pdf", null],
    ["application/octet-stream", "appraisal.txt", null],
  ] as const)("rejects mismatched metadata/content %s %s before parsing or model reading", async (mime, name, invalidBytes) => {
    const { status, result } = await post(invalidBytes ? Buffer.from(invalidBytes) : await textAppraisal(), mime, name);
    expect(status).toBe(422); expect(result.report).toBeUndefined();
    expect(result.error).toContain("file type or contents are invalid");
    expect(services.catalog).not.toHaveBeenCalled(); expect(services.invoke).not.toHaveBeenCalled();
  });
  it("accepts a 7 MiB 38-page raster PDF and reads every page before applying dollar facts", async () => {
    const batches: number[][] = [];
    services.invoke.mockImplementation(async request => {
      const parts = request.messages[1].content as any[];
      const ids = parts.filter(part => part.type === "text").map(part => Number(part.text.match(/page (\d+)/)[1]));
      batches.push(ids);
      const images = parts.filter(part => part.type === "image_url");
      expect(images).toHaveLength(ids.length);
      expect(images.every(part => Buffer.from(part.image_url.url.split(",")[1], "base64").subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))).toBe(true);
      expect(request.model).toBe("gemini-3-flash-preview");
      const final = ids.includes(38);
      const report = final ? { ...empty(), dvAmount: "249925", dvSourcePage: "38" }
        : ids[0] === 1 ? { ...empty(), reportId: "RPT-SYNTHETIC", vin: VIN, ourClaimNumber: CLAIM } : empty();
      return { choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ report, vinCandidates: report.vin ? [VIN] : [], ambiguousVehicle: false, documentKind: final ? "dv_appraisal" : "unknown", dvOpinionRank: final ? 3 : 0 }) } }] };
    });
    const { status, result } = await post(await syntheticScan());
    expect(status).toBe(200);
    expect(result).toMatchObject({ modelId: "gemini-3-flash-preview", currency: "USD", amountUnit: "dollars", reviewId: 42, report: { reportId: "RPT-SYNTHETIC", vin: VIN, ourClaimNumber: CLAIM, dvAmount: "2499.25", dvSourcePage: "38", prelossValue: "", postlossValue: "" } });
    expect(batches.map(ids => [ids[0], ids.at(-1)])).toEqual([[1, 8], [8, 15], [15, 22], [22, 29], [29, 36], [36, 38]]);
    expect(new Set(batches.flat()).size).toBe(38);
    expect(services.review).toHaveBeenCalledOnce();
    expect(services.review.mock.calls[0][0]).toMatchObject({ claimNumber: CLAIM, status: "parsed", reviewOutput: { handlerVerificationRequired: true } });
    expect(JSON.stringify(services.review.mock.calls)).not.toContain("data:image");
    expect(JSON.stringify(services.review.mock.calls)).not.toContain("synthetic-scan.pdf");
    expect(fetch).toHaveBeenCalledOnce();
  }, 30_000);

  it("enforces the real 50 MiB multipart limit before model reading or review recording", async () => {
    const bytes = Buffer.alloc(DV_REPORT_MAX_BYTES + 1, 32);
    bytes.write("%PDF-1.7\n");
    const { status, result } = await post(bytes);
    expect(status).toBe(400);
    expect(result.error).toContain("50 MB");
    expect(services.catalog).not.toHaveBeenCalled();
    expect(services.invoke).not.toHaveBeenCalled();
    expect(services.review).not.toHaveBeenCalled();
  }, 30_000);
});
