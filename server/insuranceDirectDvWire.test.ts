import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { analyzeInsuranceDirectDvUpload } from "./insuranceDirectDvAnalysis";

const ENV = vi.hoisted(() => ({
  forgeApiUrl: "https://test.invalid",
  forgeApiKey: "TEST_ONLY",
}));
vi.mock("./_core/env", () => ({ ENV }));

const VIN = "5YJ3E1EA0PF000001";
const CLAIM = "RCK-1234-123456-123456";
const PRIVATE = "PRIVATE provider source should never escape";

function blankReport() {
  return {
    reportId: "",
    reportDate: "",
    appraiser: "",
    methodology: "",
    claimNumber: "",
    claimNumberRole: "unknown",
    claimantName: "",
    vehicleYear: "",
    vehicleMake: "",
    vehicleModel: "",
    vin: "",
    dateOfLoss: "",
    repairFacility: "",
    dvAmount: "",
    adjustedVehicleValue: "",
    prelossValue: "",
    postlossValue: "",
    carfaxReported: null,
    dvSourcePage: "",
    warnings: [],
    ourClaimNumber: "",
    carrierClaimNumber: "",
    carrierName: "",
    carrierAdjusterName: "",
    carrierInsuredName: "",
    driverName: "",
    repairStart: "",
    returnedToService: "",
    repairCompleted: "",
    estimateDate: "",
    roNumber: "",
  };
}

function responseFor(report: ReturnType<typeof blankReport>, rank: number, documentKind = "unknown") {
  return {
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify({
      report,
      vinCandidates: report.vin ? [report.vin] : [],
      ambiguousVehicle: false,
      documentKind,
      dvOpinionRank: rank,
    }) } }],
  };
}

async function rasterPdf(): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  for (let pageNumber = 1; pageNumber <= 9; pageNumber++) {
    const lines = pageNumber === 1
      ? ["Diminished Value Report", `Report ID: RPT-WIRE`, `Report Date: 2026-10-14`, "Appraiser: Synthetic Appraiser", "Claimant: Synthetic Owner", `Claim Number: ${CLAIM}`, `VIN: ${VIN}`]
      : pageNumber === 9
        ? ["Final Diminished Value Opinion: $2,499.25"]
        : [`Synthetic supporting page ${pageNumber}`];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="612" height="792"><rect width="100%" height="100%" fill="white"/>${lines.map((line, index) => `<text x="35" y="${50 + index * 25}" font-size="14">${line}</text>`).join("")}</svg>`;
    const png = await sharp(Buffer.from(svg)).png().toBuffer();
    const image = await pdf.embedPng(png);
    pdf.addPage([612, 792]).drawImage(image, { x: 0, y: 0, width: 612, height: 792 });
    png.fill(0);
  }
  return Buffer.from(await pdf.save());
}

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), { status: 200, headers: { "content-type": "application/json" } });
}

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.clearAllMocks();
  fetchMock = vi.fn();
  fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
    if (!init?.method || init.method === "GET") {
      return jsonResponse({ data: [{ id: "gemini-3-flash-preview", capabilities: { supports_vision: true, supports_response_format_json_schema: true } }] });
    }
    const payload = JSON.parse(String(init.body));
    if (payload.response_format?.json_schema?.schema?.properties?.dvOpinionRank?.enum) {
      return jsonResponse({ error: PRIVATE, message: "numeric enum rejected" });
    }
    const pages = payload.messages[1].content.filter((part: { type: string }) => part.type === "text").map((part: { text: string }) => Number(part.text.match(/page (\d+)/)?.[1]));
    const final = pages.includes(9);
    const report = final
      ? { ...blankReport(), dvAmount: "249925", dvSourcePage: "9" }
      : { ...blankReport(), reportId: "RPT-WIRE", reportDate: "2026-10-14", appraiser: "Synthetic Appraiser", claimantName: "Synthetic Owner", claimNumber: CLAIM, ourClaimNumber: CLAIM, claimNumberRole: "our", vin: VIN };
    return jsonResponse(responseFor(report, final ? 3 : 0, final ? "dv_appraisal" : "unknown"));
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

describe("real Gemini wire contract for direct DV raster PDFs", () => {
  it("uses bounded integer rank, strict response format, correct tokens, exact original page ranges, and merges every page", async () => {
    const input = await rasterPdf();
    const result = await analyzeInsuranceDirectDvUpload({ bytes: input, fileName: "synthetic-wire.pdf", mimeType: "application/pdf" });

    expect(result.error).toBeUndefined();
    expect(result.modelId).toBe("gemini-3-flash-preview");
    expect(result.report).toMatchObject({ reportId: "RPT-WIRE", reportDate: "2026-10-14", appraiser: "Synthetic Appraiser", claimantName: "Synthetic Owner", claimNumber: CLAIM, ourClaimNumber: CLAIM, claimNumberRole: "our", vin: VIN, dvAmount: "249925", dvSourcePage: "9" });
    expect(input.every(byte => byte === 0)).toBe(true);

    const calls = fetchMock.mock.calls;
    expect(calls).toHaveLength(3);
    const chatPayloads = calls.slice(1).map(([, init]) => JSON.parse(String((init as RequestInit).body)));
    expect(chatPayloads).toHaveLength(2);
    expect(chatPayloads.map(payload => payload.messages[1].content.filter((part: { type: string }) => part.type === "text").map((part: { text: string }) => Number(part.text.match(/page (\d+)/)?.[1] ?? "0")))).toEqual([[1, 2, 3, 4, 5, 6, 7, 8], [8, 9]]);
    for (const payload of chatPayloads) {
      expect(payload.model).toBe("gemini-3-flash-preview");
      expect(payload.max_tokens).toBe(16_384);
      expect(payload).not.toHaveProperty("max_completion_tokens");
      expect(payload.response_format).toMatchObject({ type: "json_schema", json_schema: { strict: true } });
      const rank = payload.response_format.json_schema.schema.properties.dvOpinionRank;
      expect(rank).toMatchObject({ type: "integer", minimum: 0, maximum: 3 });
      expect(rank).not.toHaveProperty("enum");
      expect(payload.messages[0].content).toContain("never a print timestamp");
      expect(payload.messages[0].content).toContain("Missing labeled identity fields MUST be empty");
      expect(payload.messages[0].content).toContain("never ignore a genuine conflict");
      expect(JSON.stringify(payload)).not.toContain(PRIVATE);
      expect(payload.messages[1].content.filter((part: { type: string }) => part.type === "image_url")).toHaveLength(payload.messages[1].content.filter((part: { type: string }) => part.type === "text").length);
    }
    expect(JSON.stringify(result)).not.toContain(PRIVATE);
    expect(JSON.stringify(result)).not.toContain("synthetic-wire.pdf");
  }, 30_000);

  it("returns no partial report and a generic safe error for an HTTP-200 provider error", async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (!init?.method || init.method === "GET") return jsonResponse({ data: [{ id: "gemini-3-flash-preview", capabilities: { supports_vision: true, supports_response_format_json_schema: true } }] });
      return jsonResponse({ error: PRIVATE, choices: [] });
    });
    const input = await rasterPdf();
    const result = await analyzeInsuranceDirectDvUpload({ bytes: input, fileName: "synthetic-wire.pdf", mimeType: "application/pdf" });
    expect(result.report).toBeUndefined();
    expect(result.error).toBe("The report could not be read reliably. Enter the report facts manually.");
    expect(JSON.stringify(result)).not.toContain(PRIVATE);
    expect(input.every(byte => byte === 0)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.failure).toEqual({ stage: "provider", pageStart: 1, pageEnd: 8 });
  }, 30_000);

  it.each(["provider-error", "invalid-json", "missing-rank", "invalid-rank"])("rejects a later %s without returning first-batch facts", async failure => {
    let batch = 0;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      expect(["https://test.invalid/v1/models", "https://test.invalid/v1/chat/completions"]).toContain(url);
      if (!init?.method || init.method === "GET") return jsonResponse({ data: [{ id: "gemini-3-flash-preview" }] });
      batch++;
      if (batch === 1) return jsonResponse(responseFor({ ...blankReport(), reportId: "RPT-WIRE", vin: VIN }, 0));
      if (failure === "provider-error") return jsonResponse({ error: PRIVATE });
      if (failure === "invalid-json") return jsonResponse({ choices: [{ finish_reason: "stop", message: { content: PRIVATE } }] });
      const output = responseFor({ ...blankReport(), dvAmount: "249925", dvSourcePage: "9" }, failure === "invalid-rank" ? 4 : 3, "dv_appraisal");
      if (failure === "missing-rank") {
        const content = JSON.parse(output.choices[0].message.content);
        delete content.dvOpinionRank;
        output.choices[0].message.content = JSON.stringify(content);
      }
      return jsonResponse(output);
    });
    const input = await rasterPdf();
    const result = await analyzeInsuranceDirectDvUpload({ bytes: input, fileName: "PRIVATE-source.pdf", mimeType: "application/pdf" });
    expect(result.report).toBeUndefined();
    expect(result.failure).toEqual({ stage: failure === "provider-error" ? "provider" : "response", pageStart: 8, pageEnd: 9 });
    expect(JSON.stringify(result)).not.toContain(PRIVATE);
    expect(JSON.stringify(result)).not.toContain("RPT-WIRE");
    expect(input.every(byte => byte === 0)).toBe(true);
    expect(batch).toBe(2);
  }, 30_000);

  it.each([
    { make: "TESL", model: "Model Y", accepted: true },
    { make: "Tesla", model: "Model Y Premium RWD w/Long Range Battery", accepted: true },
    { make: "Toyota", model: "Model Y", accepted: false },
    { make: "TESL", model: "Model 3 Premium RWD", accepted: false },
  ])("normalizes only equivalent CCC make/model descriptions: $make $model", async ({ make, model, accepted }) => {
    let batch = 0;
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (!init?.method || init.method === "GET") return jsonResponse({ data: [{ id: "gemini-3-flash-preview" }] });
      batch++;
      const report = batch === 1
        ? { ...blankReport(), reportId: "RPT-WIRE", vin: VIN, vehicleMake: "Tesla", vehicleModel: "Model Y" }
        : { ...blankReport(), vin: VIN, vehicleMake: make, vehicleModel: model, dvAmount: "249925", dvSourcePage: "9" };
      return jsonResponse(responseFor(report, batch === 1 ? 0 : 3, batch === 1 ? "unknown" : "dv_appraisal"));
    });
    const input = await rasterPdf();
    const result = await analyzeInsuranceDirectDvUpload({ bytes: input, fileName: "synthetic-alias.pdf", mimeType: "application/pdf" });
    if (accepted) {
      expect(result.error).toBeUndefined();
      expect(result.report).toMatchObject({ vin: VIN, vehicleMake: "Tesla", vehicleModel: "Model Y", dvAmount: "249925" });
    } else {
      expect(result.report).toBeUndefined();
      expect(result.error).toContain("Conflicting report identity");
      expect(result.failure).toEqual({ stage: "validation", pageStart: 8, pageEnd: 9 });
    }
    expect(input.every(byte => byte === 0)).toBe(true);
  }, 30_000);
});
