import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analyzeInsuranceDirectDvUpload, isWhipClaimReference } from "./insuranceDirectDvAnalysis";
import { DV_REPORT_MAX_BYTES, DV_REPORT_MAX_PAGES, DV_REPORT_MAX_VISION_PAGES, dvReportConflicts, dvReportToDollarFacts, type DvReportFacts } from "../shared/insuranceDirectDv";

const mocks = vi.hoisted(() => ({ pdf: vi.fn(), info: vi.fn(), text: vi.fn(), screenshot: vi.fn(), destroy: vi.fn(), catalog: vi.fn(), invoke: vi.fn() }));
vi.mock("pdf-parse", () => ({ PDFParse: mocks.pdf }));
vi.mock("./_core/llm", () => ({ listLLMModels: mocks.catalog, invokeLLM: mocks.invoke }));
const VIN = "5YJ3E1EA0PF000001";
const OWN = "RCK-1234-123456-123456";
const CARRIER = "CARRIER-123";
const filler = "Synthetic supporting report evidence with no monetary or identity assertions.";
const metadata = `CarSense Diminished Value Report\nReport ID: RPT-TEST\nReport Date: 2026-10-14\nAppraiser: Synthetic Appraiser\nClaimant: Synthetic Owner\nClaim Number: ${OWN}\nDate of Loss: 2026-09-01\nVehicle: 2024 Tesla Model 3\nVIN: ${VIN}\nMethodology: Market comparison`;
const opinion = "Final Diminished Value Opinion: $2,499.25";
const emptyReport = (): DvReportFacts => ({ reportId: "", reportDate: "", appraiser: "", methodology: "", claimNumber: "", claimNumberRole: "unknown", claimantName: "", vehicleYear: "", vehicleMake: "", vehicleModel: "", vin: "", dateOfLoss: "", repairFacility: "", dvAmount: "", adjustedVehicleValue: "", prelossValue: "", postlossValue: "", carfaxReported: null, dvSourcePage: "", warnings: [] });
const response = (report = emptyReport(), rank = 0, kind = "unknown", vins: string[] = report.vin ? [report.vin] : []) => ({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ report, vinCandidates: vins, ambiguousVehicle: false, documentKind: kind, dvOpinionRank: rank }) } }] });
function setPages(texts: string[]) {
  mocks.info.mockResolvedValue({ total: texts.length });
  mocks.text.mockResolvedValue({ total: texts.length, pages: texts.map((text, i) => ({ num: i + 1, text })), text: texts.join("\n") });
}
async function run(texts: string[]) {
  setPages(texts);
  const bytes = Buffer.from("%PDF-1.7 synthetic request data");
  const result = await analyzeInsuranceDirectDvUpload({ bytes, fileName: "synthetic.pdf", mimeType: "application/pdf" });
  expect(bytes.every(byte => byte === 0)).toBe(true);
  return result;
}
function scanSetup(pageCount: number, replies: (first: number, last: number) => ReturnType<typeof response>) {
  const imageRefs: Uint8Array[] = [];
  let previous: Uint8Array[] = [];
  mocks.screenshot.mockImplementation(async ({ first, last }) => {
    expect(previous.every(data => data.every(value => value === 0))).toBe(true);
    const pages = Array.from({ length: last - first + 1 }, (_, i) => ({ pageNumber: first + i, data: new Uint8Array([1, 2, 3]), dataUrl: "" }));
    previous = pages.map(page => page.data);
    imageRefs.push(...previous);
    return { total: pageCount, pages };
  });
  mocks.invoke.mockImplementation(async request => {
    const parts = request.messages[1].content as any[];
    const ids = parts.filter(part => part.type === "text").map(part => Number(part.text.match(/page (\d+)/)[1]));
    expect(parts.filter(part => part.type === "image_url").length).toBeLessThanOrEqual(DV_REPORT_MAX_VISION_PAGES);
    expect(request.outputSchema.strict).toBe(true);
    expect(request.outputSchema.schema.additionalProperties).toBe(false);
    expect(request.messages[0].content).toContain("PARTIAL batch");
    return replies(ids[0], ids[ids.length - 1]);
  });
  return imageRefs;
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.pdf.mockImplementation(() => ({ getInfo: mocks.info, getText: mocks.text, getScreenshot: mocks.screenshot, destroy: mocks.destroy }));
  mocks.destroy.mockResolvedValue(undefined);
  mocks.catalog.mockResolvedValue({ data: [{ id: "gpt-5-mini" }, { id: "gemini-3-flash-preview", capabilities: { supports_vision: true, supports_response_format_json_schema: true } }] });
});

describe("DV source-supported prefill and full-size reports", () => {
  it("exports consistent 50 MB / 100-page limits", () => {
    expect(DV_REPORT_MAX_BYTES).toBe(52_428_800); expect(DV_REPORT_MAX_PAGES).toBe(100); expect(DV_REPORT_MAX_VISION_PAGES).toBe(8);
  });
  it.each(["RCK", "GB", "ATL", "GA", "CHI", "RVA", "PHL", "MIA", "ORL", "BOS", "DAL"])("recognizes only the complete %s claim reference", prefix => {
    expect(isWhipClaimReference(`${prefix}-1234-123456-123456`)).toBe(true);
    expect(isWhipClaimReference(`${prefix}-1234`)).toBe(false);
    expect(isWhipClaimReference(`X${prefix}-1234-123456-123456`)).toBe(false);
  });
  it("fills explicit roles and separately labeled dates without conflating claimant, appraiser, invoice or report dates", async () => {
    const result = await run([`${metadata}\nCarrier Name: Synthetic Insurance\nCarrier Claim Number: ${CARRIER}\nCarrier Adjuster Name: Synthetic Adjuster\nCarrier Insured Name: Synthetic Insured\nDriver Name: Synthetic Driver\nRepair Facility: Synthetic Shop\nRepair Start Date: 09/02/2026\nVehicle Out Date: 09/12/2026\nRepairs Completed Date: 09/11/2026\nEstimate Date: 09/01/2026\nRO Number: RO-123\nInvoice Date: 10/13/2026\nRepair Total: $9,876.54`, opinion]);
    expect(result.error).toBeUndefined();
    expect(result.report).toMatchObject({ claimNumber: OWN, claimNumberRole: "our", ourClaimNumber: OWN, carrierClaimNumber: CARRIER, carrierName: "Synthetic Insurance", carrierAdjusterName: "Synthetic Adjuster", carrierInsuredName: "Synthetic Insured", claimantName: "Synthetic Owner", driverName: "Synthetic Driver", repairStart: "2026-09-02", returnedToService: "2026-09-12", repairCompleted: "2026-09-11", estimateDate: "2026-09-01", roNumber: "RO-123", dvAmount: "249925" });
    expect(dvReportToDollarFacts(result.report!).dvAmount).toBe("2499.25");
  });
  it("leaves unsupported party and repair dates absent even with appraiser/owner/report date and plain insured/adjuster labels", async () => {
    const result = await run([`${metadata}\nInsured Name: Unattributed Name\nAdjuster: Unattributed Adjuster\nInvoice Date: 10/13/2026`, opinion]);
    for (const key of ["driverName", "carrierName", "carrierAdjusterName", "carrierInsuredName", "repairStart", "returnedToService", "repairCompleted", "estimateDate"]) expect(result.report).not.toHaveProperty(key);
  });
  it("supports explicitly carrier-scoped insured and adjuster but never borrows the appraiser", async () => {
    const result = await run([`${metadata}\nCarrier Information\nCarrier Name: Synthetic Insurance\nClaim Number: ${CARRIER}\nAdjuster: Synthetic Adjuster\nInsured Name: Synthetic Insured`, opinion]);
    expect(result.report).toMatchObject({ ourClaimNumber: OWN, carrierClaimNumber: CARRIER, carrierName: "Synthetic Insurance", carrierAdjusterName: "Synthetic Adjuster", carrierInsuredName: "Synthetic Insured" });
  });
  it("honors explicit carrier attribution even for a recognized full reference", async () => {
    const result = await run([metadata.replace(`Claim Number: ${OWN}`, `Carrier Claim Number: ${OWN}`), opinion]);
    expect(result.report).toMatchObject({ carrierClaimNumber: OWN, claimNumberRole: "unknown" }); expect(result.report?.ourClaimNumber).toBeUndefined();
  });
  it("recognizes complete inline claim references without an adjacent Whip heading", async () => {
    const result = await run([metadata.replace(`Claim Number: ${OWN}`, `Claim ${OWN} | Prepared 2026-10-14`), opinion]);
    expect(result.report).toMatchObject({ ourClaimNumber: OWN, claimNumberRole: "our" });
  });
  it("does not infer our role from partial recognized references", async () => {
    const result = await run([metadata.replace(OWN, "RCK-1234"), opinion]);
    expect(result.report).toMatchObject({ claimNumber: "RCK-1234", claimNumberRole: "unknown" });
  });
  it("reads all 100 text pages with blank/photo support and a page100 opinion, without a model or vision call", async () => {
    const result = await run([metadata, ...Array.from({ length: 98 }, (_, i) => i % 3 ? filler : ""), opinion]);
    expect(result.report).toMatchObject({ dvAmount: "249925", dvSourcePage: "100" }); expect(mocks.text).toHaveBeenCalledWith({ first: 1, last: 100, pageJoiner: "", parseHyperlinks: false });
    expect(mocks.catalog).not.toHaveBeenCalled(); expect(mocks.screenshot).not.toHaveBeenCalled();
  });
  it("reads complete generic appraisals with photo support or more than200k source text without model truncation", async () => {
    for (const support of ["", Array.from({ length: 3000 }, () => filler).join("\n")]) {
      const result = await run([metadata.replace("CarSense", "SyntheticIndependent"), support, opinion]);
      expect(result.error).toBeUndefined(); expect(result.modelId).toBe("deterministic-dv-text"); expect(result.report).toMatchObject({ dvAmount: "249925", dvSourcePage: "3" });
      expect(mocks.catalog).not.toHaveBeenCalled(); expect(mocks.screenshot).not.toHaveBeenCalled();
    }
  });
  it("checks final supporting-page own-claim identity even when deterministic DV is otherwise complete", async () => {
    const result = await run([metadata, opinion, ...Array.from({ length: 97 }, () => ""), "Whip Claim Number: ATL-1234-654321-654321"]);
    expect(result.report).toBeUndefined(); expect(result.error).toContain("Conflicting report identity"); expect(mocks.catalog).not.toHaveBeenCalled();
  });
  it("checks every text VIN and claimant identity before bypassing photo support", async () => {
    for (const tail of ["VIN: 5YJ3E1EA0PF000002", "Claimant: Different Synthetic Owner"]) {
      const result = await run([metadata, opinion, ...Array.from({ length: 31 }, () => ""), tail]);
      expect(result.report).toBeUndefined(); expect(result.error).toMatch(/Multiple different|Conflicting report identity/);
    }
  });
  it("actually parses a synthetic 40-page PDF with later-page opinion rather than relying only on mocked pagination", async () => {
    const { PDFParse } = await vi.importActual<typeof import("pdf-parse")>("pdf-parse");
    mocks.pdf.mockImplementationOnce(options => new PDFParse(options));
    const doc = await PDFDocument.create(); const font = await doc.embedFont(StandardFonts.Helvetica);
    for (let i = 0; i < 40; i++) { const page = doc.addPage(); const text = i === 0 ? metadata : i === 39 ? opinion : i % 3 ? filler : ""; if (text) page.drawText(text, { x: 35, y: 780, size: 10, font, lineHeight: 14 }); }
    const bytes = Buffer.from(await doc.save());
    const result = await analyzeInsuranceDirectDvUpload({ bytes, fileName: "synthetic40.pdf", mimeType: "application/pdf" });
    expect(result.error).toBeUndefined(); expect(result.report).toMatchObject({ dvAmount: "249925", dvSourcePage: "40", vin: VIN }); expect(mocks.catalog).not.toHaveBeenCalled(); expect(bytes.every(byte => byte === 0)).toBe(true);
  });
  it("accepts >20 MB and exactly50 MB while rejecting >50 MB before parsing and wiping bytes", async () => {
    for (const size of [21 * 1024 * 1024, DV_REPORT_MAX_BYTES, DV_REPORT_MAX_BYTES + 1]) {
      setPages([metadata, opinion]); const bytes = Buffer.alloc(size); bytes.write("%PDF-");
      const result = await analyzeInsuranceDirectDvUpload({ bytes, fileName: "synthetic-sized.pdf", mimeType: "application/pdf" });
      if (size <= DV_REPORT_MAX_BYTES) expect(result.error).toBeUndefined(); else expect(result.error).toContain("50 MB");
      expect(bytes.every(byte => byte === 0)).toBe(true);
    }
  });
  it("uses explicit own reference for form conflicts while leaving an unknown legacy/carrier reference alone", () => {
    const report = { ...emptyReport(), claimNumber: CARRIER, ourClaimNumber: OWN };
    expect(dvReportConflicts({ claimNumber: OWN, vin: "" }, report)).toEqual([]);
    expect(dvReportConflicts({ claimNumber: "OTHER", vin: "" }, report)).toHaveLength(1);
  });
});

describe("complete sequential visual DV reading", () => {
  it("covers all100 scanned pages in <=8-image batches, wipes before next render and retains page100 final DV", async () => {
    const refs = scanSetup(100, (first, last) => first === 1 ? response({ ...emptyReport(), reportId: "RPT-SCAN", vin: VIN, ourClaimNumber: OWN, carrierClaimNumber: CARRIER }, 0) : last === 100 ? response({ ...emptyReport(), dvAmount: "249925", dvSourcePage: "100" }, 3, "dv_appraisal") : response());
    const result = await run(Array.from({ length: 100 }, () => ""));
    expect(result.error).toBeUndefined(); expect(result.report).toMatchObject({ reportId: "RPT-SCAN", vin: VIN, ourClaimNumber: OWN, carrierClaimNumber: CARRIER, dvAmount: "249925", dvSourcePage: "100" });
    const covered = new Set<number>(); for (const [{ first, last }] of mocks.screenshot.mock.calls) for (let i = first; i <= last; i++) covered.add(i);
    expect(covered.size).toBe(100); expect(mocks.invoke).toHaveBeenCalledTimes(mocks.screenshot.mock.calls.length); expect(refs.every(data => data.every(value => value === 0))).toBe(true);
  });
  it("rejects cross-batch VIN or own-claim mismatches and wipes the failing batch", async () => {
    for (const key of ["vin", "ourClaimNumber"] as const) {
      const refs = scanSetup(16, first => response({ ...emptyReport(), [key]: first === 1 ? key === "vin" ? VIN : OWN : key === "vin" ? "5YJ3E1EA0PF000002" : "ATL-1234-654321-654321" }, 0));
      const result = await run(Array.from({ length: 16 }, () => ""));
      expect(result.report).toBeUndefined(); expect(result.error).toMatch(/Multiple different|Conflicting report identity/); expect(refs.every(data => data.every(value => value === 0))).toBe(true);
    }
  });
  it("checks VIN candidates from supporting batches even when the model leaves report.vin empty", async () => {
    scanSetup(16, first => response(emptyReport(), 0, "unknown", [first === 1 ? VIN : "5YJ3E1EA0PF000002"]));
    const result = await run(Array.from({ length: 16 }, () => "")); expect(result.report).toBeUndefined(); expect(result.error).toContain("Multiple different");
  });
  it("rejects equally authoritative cross-batch final opinions instead of choosing the later amount", async () => {
    scanSetup(16, first => response({ ...emptyReport(), dvAmount: first === 1 ? "200000" : "249925", dvSourcePage: String(first) }, 3, "dv_appraisal"));
    const result = await run(Array.from({ length: 16 }, () => "")); expect(result.error).toContain("unambiguous"); expect(result.report).toBeUndefined();
  });
  it("retains final opinion authority over preliminary or total amounts across batches", async () => {
    scanSetup(23, (first, last) => response({ ...emptyReport(), dvAmount: first === 1 ? "200000" : last === 23 ? "249925" : "230000", dvSourcePage: String(last) }, last === 23 ? 3 : 1, "dv_appraisal"));
    const result = await run(Array.from({ length: 23 }, () => "")); expect(result.report).toMatchObject({ dvAmount: "249925", dvSourcePage: "23" });
  });
  it("accepts mixed repair supporting batches but refuses a repair invoice amount as DV", async () => {
    scanSetup(16, (first, last) => last === 16 ? response({ ...emptyReport(), dvAmount: "249925", dvSourcePage: "16" }, 3, "dv_appraisal") : response({ ...emptyReport(), roNumber: "RO-123" }, 0, "repair_invoice"));
    expect((await run(Array.from({ length: 16 }, () => ""))).report?.dvAmount).toBe("249925");
    scanSetup(16, () => response({ ...emptyReport(), dvAmount: "987654", dvSourcePage: "1" }, 3, "repair_invoice"));
    expect((await run(Array.from({ length: 16 }, () => ""))).error).toContain("Invoice totals cannot be used as DV");
  });
  it("overlaps batch boundaries for wrapped final labels and uses original amount-page numbers", async () => {
    scanSetup(16, (first, last) => first === 8 ? response({ ...emptyReport(), dvAmount: "249925", dvSourcePage: "9" }, 3, "dv_appraisal") : response());
    const result = await run(Array.from({ length: 16 }, () => "")); expect(result.report?.dvSourcePage).toBe("9"); expect(mocks.screenshot.mock.calls.map(([range]) => [range.first, range.last])).toEqual([[1, 8], [8, 15], [15, 16]]);
  });
  it("rejects missing screenshot pages and invented batch-local/out-of-range opinion source pages", async () => {
    scanSetup(16, first => response({ ...emptyReport(), dvAmount: "249925", dvSourcePage: first === 1 ? "1" : "2" }, 3, "dv_appraisal"));
    expect((await run(Array.from({ length: 16 }, () => ""))).error).toContain("unambiguous");
    mocks.screenshot.mockResolvedValue({ total: 16, pages: [{ pageNumber: 1, data: new Uint8Array([1]), dataUrl: "" }] });
    expect((await run(Array.from({ length: 16 }, () => ""))).report).toBeUndefined();
  });
  it("wipes the failed later batch and returns no partial report after malformed provider output", async () => {
    const refs = scanSetup(16, () => response());
    mocks.invoke.mockImplementation(async () => mocks.invoke.mock.calls.length % 2 ? response() : { choices: [{ finish_reason: "stop", message: { content: "PRIVATE malformed source" } }] });
    const result = await run(Array.from({ length: 16 }, () => ""));
    expect(result.report).toBeUndefined(); expect(JSON.stringify(result)).not.toContain("PRIVATE"); expect(refs.every(data => data.every(value => value === 0))).toBe(true); expect(mocks.destroy).toHaveBeenCalled();
  });
});
