import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { pdfCustomerDetailsSchema, pdfCustomerNamingSchema, pdfCustomerValuesSchema, pdfCustomerReceiptSchema, pdfCustomerFilename, pdfCustomerCombinedFilename, validatePdfCustomerReceipts } from "../shared/pdfCustomerDetails";
import { estimateHeaderSwapInputSchema, estimateHeaderSwapOutputSchema } from "../shared/estimateHeaderSwap";
import { pdfHeaderSwapInputSchema, pdfHeaderAnalysisSchema, pdfHeaderSwapOutputSchema } from "../shared/pdfHeaderSwap";
import { validatePdfHeaderSwapResult } from "./pdfHeaderSwap";
import { validateEstimateHeaderSwapResult, estimateHeaderExpectedFilename } from "./estimateHeaderSwap";

const bytes = Buffer.from("%PDF-1.7\nsynthetic customer receipt\n%%EOF");
const hash = createHash("sha256").update(bytes).digest("hex");
const file = { filename: "source.pdf", base64: bytes.toString("base64") };
const details = { sourceSha256: hash, reviewed: true as const, values: { customerName: "Reviewed Person" } };
const naming = { sourceSha256: hash, reviewed: true as const, lastName: "O'Neil", vin: "1HGCM82633A004352" };
const receipt = { id: "source", sourceSha256: hash, addedPages: 1 as const, fields: [{ name: "customerName" as const, value: "Reviewed Person", placement: "details-page" as const, page: 3 }], naming: { lastName: "O'Neil", vin8: "3A004352" } };
const source = { id: "source", sha256: hash, customerDetails: details, naming };

describe("Reviewed customer input protocol", () => {
  it("admits partial bounded ASCII fields with blank preserve values, but requires a nonblank edit", () => {
    expect(pdfCustomerValuesSchema.parse({ customerName: "Reviewed Person", customerPhone: "", adjusterPhone: "   " })).toEqual({ customerName: "Reviewed Person", customerPhone: "", adjusterPhone: "   " });
    expect(pdfCustomerValuesSchema.safeParse({}).success).toBe(false);
    expect(pdfCustomerValuesSchema.safeParse({ customerName: " ", customerPhone: "" }).success).toBe(false);
    expect(pdfCustomerValuesSchema.safeParse({ customerName: "x".repeat(120), insuranceCompany: "x".repeat(120), adjusterName: "x".repeat(120), customerPhone: "x".repeat(40), adjusterPhone: "x".repeat(40) }).success).toBe(true);
  });
  it.each([{ customerName: "x".repeat(121) }, { insuranceCompany: "x".repeat(121) }, { adjusterName: "x".repeat(121) }, { customerPhone: "x".repeat(41) }, { adjusterPhone: "x".repeat(41) }, { customerName: "A\nB" }, { customerName: "\tA" }, { customerName: "Jos\u00e9" }, { policyNumber: "secret" }, { customerName: null }])("rejects invalid customer values %#", values => {
    expect(pdfCustomerValuesSchema.safeParse(values).success).toBe(false);
  });
  it("requires strict hash-bound review, not client proof metadata", () => {
    expect(pdfCustomerDetailsSchema.safeParse(details).success).toBe(true);
    for (const invalid of [{ ...details, reviewed: false }, { ...details, sourceSha256: "f".repeat(63) }, { ...details, sourceSha256: "g".repeat(64) }, { ...details, page: 1 }]) expect(pdfCustomerDetailsSchema.safeParse(invalid).success).toBe(false);
  });
  it.each(["1HGCM82633A004352", "3A004352", "ABCDEFGH", "12345678"])("accepts legal uppercase VIN %s", vin => {
    expect(pdfCustomerNamingSchema.safeParse({ ...naming, vin }).success).toBe(true);
  });
  it.each(["ABCDEFG", "ABCDEFGHI", "1234567I", "1234567O", "1234567Q", "3a004352", "1HGCM82633A004352X"])("rejects illegal VIN %s", vin => {
    expect(pdfCustomerNamingSchema.safeParse({ ...naming, vin }).success).toBe(false);
  });
  it("rejects unsafe empty sanitized names, oversize and nonASCII names", () => {
    for (const lastName of ["", " ", "...---___", "' / '", "x".repeat(61), "Jos\u00e9", "A\nB"]) expect(pdfCustomerNamingSchema.safeParse({ ...naming, lastName }).success).toBe(false);
    expect(pdfCustomerNamingSchema.safeParse({ ...naming, lastName: "x".repeat(60) }).success).toBe(true);
  });
  it("admits flexible per-document overrides and classic nonempty per-role maps only", () => {
    expect(pdfHeaderSwapInputSchema.safeParse({ documents: [{ ...file, id: "source", customerDetails: details, naming }] }).success).toBe(true);
    expect(estimateHeaderSwapInputSchema.safeParse({ estimate: file, imageReport: file, customerDetails: { estimate: details }, naming: { imageReport: naming } }).success).toBe(true);
    for (const key of ["customerDetails", "naming"]) {
      expect(estimateHeaderSwapInputSchema.safeParse({ estimate: file, imageReport: file, [key]: {} }).success).toBe(false);
      expect(estimateHeaderSwapInputSchema.safeParse({ estimate: file, imageReport: file, [key]: { unexpected: details } }).success).toBe(false);
    }
  });
  it("admits optional extracted partial fields only inside per-document analysis", () => {
    const document = { id: "source", filename: file.filename, sha256: hash, size: bytes.length, pages: 1, detectedTitle: "Source", recognized: true, reason: "native", suggestions: [{ page: 1, rect: { x: 0, y: 0, width: .5, height: .1 } }], customerFields: { customerName: "Original Person" } };
    expect(pdfHeaderAnalysisSchema.safeParse({ documents: [document] }).success).toBe(true);
    expect(pdfHeaderAnalysisSchema.safeParse({ documents: [{ ...document, customerFields: { vin: "12345678" } }] }).success).toBe(false);
  });
});

describe("Deterministic reviewed customer filenames", () => {
  it("sanitizes runs, trims unsafe edge punctuation and uses the final eight VIN characters", () => {
    expect(pdfCustomerFilename({ ...file, naming: { ...naming, lastName: ".._ O' / Neil --" } })).toBe("O_Neil_3A004352 - source - Whip.pdf");
    expect(pdfCustomerFilename({ ...file, naming })).toBe("O_Neil_3A004352 - source - Whip.pdf");
    expect(pdfCustomerFilename(file)).toBe("source - Whip.pdf");
  });
  it("caps whole flexible/named filenames at 180 while preserving the classic uncapped default", () => {
    const filename = "s".repeat(176) + ".pdf";
    expect(pdfCustomerFilename({ filename, naming: { ...naming, lastName: "x".repeat(60) } })).toHaveLength(180);
    expect(pdfCustomerFilename({ filename })).toBe("s".repeat(169) + " - Whip.pdf");
    expect(estimateHeaderExpectedFilename({ filename })).toBe("s".repeat(176) + " - Whip.pdf");
  });
  it("uses combined customer naming only if every receipt agrees exactly", () => {
    const name = { lastName: "O'Neil", vin8: "3A004352" };
    expect(pdfCustomerCombinedFilename([{ naming: name }, { naming: name }])).toBe("O_Neil_3A004352 - Combined - Whip.pdf");
    for (const receipts of [[], [{}], [{ naming: name }, {}], [{ naming: name }, { naming: { ...name, lastName: "O_Neil" } }], [{ naming: name }, { naming: { ...name, vin8: "12345678" } }]]) expect(pdfCustomerCombinedFilename(receipts)).toBe("Whip - Reviewed PDFs.pdf");
  });
});

describe("Untrusted native customer receipts", () => {
  it("accepts exact fields, blank-preserve omission and naming-only ordered receipts", () => {
    expect(() => validatePdfCustomerReceipts([source], [{ pages: 3 }], [receipt])).not.toThrow();
    expect(() => validatePdfCustomerReceipts([{ ...source, customerDetails: { ...details, values: { ...details.values, customerPhone: "" } } }], [{ pages: 3 }], [receipt])).not.toThrow();
    expect(() => validatePdfCustomerReceipts([{ id: "source", sha256: hash, naming }], [{ pages: 2 }], [{ ...receipt, addedPages: 0, fields: [] }])).not.toThrow();
  });
  it.each(["missing", "count", "id", "hash", "extra", "value", "duplicate", "naming", "naming-missing", "page", "placement", "added", "existing-last-page"])("rejects forged %s customer metadata", kind => {
    const altered: any = structuredClone(receipt);
    if (kind === "id") altered.id = "other";
    if (kind === "hash") altered.sourceSha256 = "a".repeat(64);
    if (kind === "extra") altered.fields.push({ name: "customerPhone", value: "555", placement: "existing", page: 1 });
    if (kind === "value") altered.fields[0].value = "Unapproved Person";
    if (kind === "duplicate") altered.fields.push(altered.fields[0]);
    if (kind === "naming") altered.naming.lastName = "O_Neil";
    if (kind === "naming-missing") delete altered.naming;
    if (kind === "page") altered.fields[0].page = 4;
    if (kind === "placement") altered.fields[0].page = 2;
    if (kind === "added") altered.addedPages = 0;
    if (kind === "existing-last-page") altered.fields.push({ name: "customerPhone", value: "555", placement: "existing", page: 3 });
    expect(() => validatePdfCustomerReceipts([source], [{ pages: 3 }], kind === "missing" ? undefined : kind === "count" ? [altered, altered] : [altered])).toThrow();
  });
  it("rejects unexpected reports and strict receipt metadata", () => {
    expect(() => validatePdfCustomerReceipts([{ id: "source", sha256: hash }], [{ pages: 3 }], [receipt])).toThrow();
    for (const altered of [{ ...receipt, addedPages: 2 }, { ...receipt, proof: true }, { ...receipt, fields: [{ ...receipt.fields[0], name: "policy" }] }, { ...receipt, fields: [{ ...receipt.fields[0], placement: "overlay" }] }, { ...receipt, fields: [{ ...receipt.fields[0], page: 151 }] }]) expect(pdfCustomerReceiptSchema.safeParse(altered).success).toBe(false);
  });
  it("enforces flexible original/output total bounds and exact customer added-page arithmetic", () => {
    const input = { documents: [{ ...file, id: "source", customerDetails: details }] };
    const output = { files: [{ ...file, id: "source", filename: "source - Whip.pdf", sha256: hash, size: bytes.length, pages: 3 }], report: { originals: [{ id: "source", filename: file.filename, sha256: hash, size: bytes.length, pages: 2 }], removed: [], numericVerified: true as const, photosVerified: true as const, protectedVerified: true as const, customerDetails: [{ ...receipt, naming: undefined }] } };
    expect(() => validatePdfHeaderSwapResult(input, pdfHeaderSwapOutputSchema.parse(output))).not.toThrow();
    expect(() => validatePdfHeaderSwapResult(input, { ...output, files: [{ ...output.files[0], pages: 2 }] })).toThrow();
    expect(() => validatePdfHeaderSwapResult(input, { ...output, report: { ...output.report, originals: [{ ...output.report.originals[0], pages: 150 }] }, files: [{ ...output.files[0], pages: 151 }] })).toThrow();
  });
  it("retains classic warranty reduction plus addedPages and rejects forged counts or names", () => {
    const input = { estimate: file, imageReport: file, customerDetails: { estimate: details } };
    const output = { files: ["estimate", "imageReport"].map(kind => ({ ...file, filename: "source - Whip.pdf", kind: kind as "estimate" | "imageReport", sha256: hash, size: bytes.length, pages: 2 })), report: { claimNumber: "SYN", originals: [3, 2].map(pages => ({ filename: file.filename, sha256: hash, size: bytes.length, pages })), removed: ["Estimate page 3: entire warranty-only page and Customer Total/Received/Balance billing block"], numericVerified: true as const, photosVerified: true as const, customerDetails: [{ ...receipt, id: "estimate", fields: [{ ...receipt.fields[0], placement: "existing" as const, page: 1 }], addedPages: 0 as const, naming: undefined }, { id: "imageReport", sourceSha256: hash, fields: [], addedPages: 0 as const }] } };
    const verifiedOutput = { ...output, report: { ...output.report, protectedVerified: true as const } };
    expect(() => validateEstimateHeaderSwapResult(input, verifiedOutput)).not.toThrow();
    expect(estimateHeaderSwapOutputSchema.safeParse(verifiedOutput).success).toBe(true);
    expect(() => validateEstimateHeaderSwapResult(input, output)).toThrow(/protected content/);
    expect(estimateHeaderSwapOutputSchema.safeParse(output).success).toBe(false);
    expect(estimateHeaderSwapOutputSchema.safeParse({ ...output, report: { ...output.report, customerDetails: undefined } }).success).toBe(true);
    expect(() => validateEstimateHeaderSwapResult(input, { ...verifiedOutput, files: [{ ...output.files[0], pages: 3 }, output.files[1]] })).toThrow();
    expect(() => validateEstimateHeaderSwapResult(input, { ...verifiedOutput, files: [{ ...output.files[0], filename: "wrong.pdf" }, output.files[1]] })).toThrow();
  });
});
