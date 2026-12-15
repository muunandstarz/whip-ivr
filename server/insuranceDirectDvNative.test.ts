import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import sharp from "sharp";
import { analyzeInsuranceDirectDvUpload } from "./insuranceDirectDvAnalysis";
import {
  dvReportToDollarFacts,
  type DvReportFacts,
} from "../shared/insuranceDirectDv";

// Exercise the installed PDFParse/PDF.js reader and renderer, not a parser mock.
// No HTTP, authentication, database, storage or live provider calls are allowed.
const models = vi.hoisted(() => ({ catalog: vi.fn(), invoke: vi.fn() }));
vi.mock("./_core/llm", () => ({
  listLLMModels: models.catalog,
  invokeLLM: models.invoke,
}));
const VIN = "5YJ3E1EA0PF000001";
const CLAIM = "RCK-1234-123456-123456";
const MANUAL =
  "The report could not be read reliably. Enter the report facts manually.";
const metadata = [
  "Diminished Value Report",
  "Report ID: RPT-NATIVE",
  "Report Date: 2026-10-14",
  "Appraiser: Synthetic Appraiser",
  "Claimant: Synthetic Owner",
  `Claim Number: ${CLAIM}`,
  `VIN: ${VIN}`,
  "Vehicle: 2024 Tesla Model 3",
  "Date of Loss: 2026-09-01",
  "Methodology: Market comparison",
];
const opinion = "Final Diminished Value Opinion: $2,499.25";
const blankReport = (): DvReportFacts => ({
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
});

async function textPdf(pages: string[]): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of pages) {
    const page = doc.addPage([612, 792]);
    if (text)
      page.drawText(text, { x: 35, y: 740, font, size: 10, lineHeight: 15 });
  }
  return Buffer.from(await doc.save());
}
async function analyze(bytes: Buffer) {
  const result = await analyzeInsuranceDirectDvUpload({
    bytes,
    fileName: "synthetic-native.pdf",
    mimeType: "application/pdf",
  });
  expect(bytes.every(value => value === 0)).toBe(true);
  return result;
}
beforeEach(() => {
  vi.clearAllMocks();
  models.catalog.mockReset().mockResolvedValue({
    data: [
      {
        id: "gpt-5-mini",
        capabilities: { supports_response_format_json_schema: true },
      },
      {
        id: "gemini-3-flash-preview",
        capabilities: {
          supports_vision: true,
          supports_response_format_json_schema: true,
        },
      },
    ],
  });
  models.invoke.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Network forbidden in synthetic DV test");
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("installed native completed-DV reader with external services isolated", () => {
  it("reads all 100 native PDF pages and the final opinion without a worker mismatch or model request", async () => {
    const bytes = await textPdf([
      `CarSense Appraisals\n${metadata.join("\n")}`,
      ...Array.from({ length: 98 }, () => ""),
      opinion,
    ]);
    const result = await analyze(bytes);
    expect(result.error).toBeUndefined();
    expect(result.modelId).toBe("deterministic-carsense");
    expect(result.report).toMatchObject({
      reportId: "RPT-NATIVE",
      vin: VIN,
      ourClaimNumber: CLAIM,
      dvAmount: "249925",
      dvSourcePage: "100",
      prelossValue: "",
      postlossValue: "",
    });
    expect(dvReportToDollarFacts(result.report!).dvAmount).toBe("2499.25");
    expect(models.catalog).not.toHaveBeenCalled();
    expect(models.invoke).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("natively renders every raster-only PDF page in overlapping batches for a mocked vision reader", async () => {
    const doc = await PDFDocument.create();
    for (let pageNumber = 1; pageNumber <= 9; pageNumber++) {
      const lines =
        pageNumber === 1
          ? metadata
          : pageNumber === 9
            ? [opinion]
            : [`Synthetic supporting image page ${pageNumber}`];
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="612" height="792"><rect width="100%" height="100%" fill="white"/>${lines.map((line, index) => `<text x="35" y="${50 + index * 25}" font-size="14">${line}</text>`).join("")}</svg>`;
      const png = await sharp(Buffer.from(svg)).png().toBuffer();
      const image = await doc.embedPng(png);
      doc
        .addPage([612, 792])
        .drawImage(image, { x: 0, y: 0, width: 612, height: 792 });
      png.fill(0);
    }
    const batches: number[][] = [];
    models.invoke.mockImplementation(async request => {
      const parts = request.messages[1].content as any[];
      const pageNumbers = parts
        .filter(part => part.type === "text")
        .map(part => Number(part.text.match(/page (\d+)/)[1]));
      batches.push(pageNumbers);
      const images = parts.filter(part => part.type === "image_url");
      expect(images).toHaveLength(pageNumbers.length);
      expect(
        images.every(part =>
          part.image_url.url.startsWith("data:image/png;base64,")
        )
      ).toBe(true);
      expect(
        images.every(part =>
          Buffer.from(part.image_url.url.split(",")[1], "base64")
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        )
      ).toBe(true);
      expect(request.model).toBe("gemini-3-flash-preview");
      expect(request.max_tokens).toBe(16_384);
      expect(request).not.toHaveProperty("max_completion_tokens");
      const final = pageNumbers.includes(9);
      const report = final
        ? { ...blankReport(), dvAmount: "249925", dvSourcePage: "9" }
        : {
            ...blankReport(),
            reportId: "RPT-NATIVE",
            vin: VIN,
            ourClaimNumber: CLAIM,
          };
      return {
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                report,
                vinCandidates: final ? [] : [VIN],
                ambiguousVehicle: false,
                documentKind: final ? "dv_appraisal" : "unknown",
                dvOpinionRank: final ? 3 : 0,
              }),
            },
          },
        ],
      };
    });
    const result = await analyze(Buffer.from(await doc.save()));
    expect(result.error).toBeUndefined();
    expect(result.report).toMatchObject({
      reportId: "RPT-NATIVE",
      vin: VIN,
      ourClaimNumber: CLAIM,
      dvAmount: "249925",
      dvSourcePage: "9",
    });
    expect(batches).toEqual([
      [1, 2, 3, 4, 5, 6, 7, 8],
      [8, 9],
    ]);
    expect(fetch).not.toHaveBeenCalled();
  }, 30_000);

  it.each([
    "catalog exception",
    "provider exception",
    "malformed model response",
  ])(
    "preserves the generic manual fallback for %s even when the native text PDF is readable",
    async failure => {
      if (failure === "catalog exception")
        models.catalog.mockRejectedValue(
          new Error("PRIVATE upstream catalog error")
        );
      else if (failure === "provider exception")
        models.invoke.mockRejectedValue(
          new Error("PRIVATE upstream provider error")
        );
      else
        models.invoke.mockResolvedValue({
          choices: [
            {
              finish_reason: "stop",
              message: { content: "PRIVATE invalid JSON" },
            },
          ],
        });
      // A normal non-CarSense text report follows the existing gpt-5-mini path.
      const result = await analyze(
        await textPdf([
          metadata.join("\n"),
          `${opinion}\nSynthetic report conclusion and supporting evidence.`,
        ])
      );
      expect(result.error).toBe(MANUAL);
      expect(result.report).toBeUndefined();
      expect(result.modelId).toBe(
        failure === "catalog exception" ? "none" : "gpt-5-mini"
      );
      expect(result.failure).toEqual({ stage: failure === "catalog exception" ? "catalog" : failure === "provider exception" ? "provider" : "response" });
      expect(models.catalog).toHaveBeenCalledOnce();
      if (failure === "catalog exception")
        expect(models.invoke).not.toHaveBeenCalled();
      else expect(models.invoke).toHaveBeenCalledOnce();
      expect(JSON.stringify(result)).not.toContain("PRIVATE");
      expect(fetch).not.toHaveBeenCalled();
    }
  );
});
