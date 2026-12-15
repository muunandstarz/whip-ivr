import { describe, expect, it } from "vitest";
import { ESTIMATE_HEADER_MAX_OUTPUT_BYTES, ESTIMATE_HEADER_MAX_PDF_BYTES, estimateHeaderSwapInputSchema, estimateHeaderSwapOutputSchema, isCanonicalEstimatePdfBase64 } from "../shared/estimateHeaderSwap";

const file = { kind: "estimate" as const, filename: "synthetic - Whip.pdf", base64: "JVBERi0=", size: 8, sha256: "a".repeat(64), pages: 1 };
const report = { claimNumber: "SYNTHETIC-42", originals: [1, 2].map(number => ({ filename: `original-${number}.pdf`, sha256: "b".repeat(64), size: 8, pages: 1 })), removed: ["shop header"], numericVerified: true as const, photosVerified: true as const };
const response = (size: number) => ({ files: [{ ...file, size }, { ...file, kind: "imageReport" as const }], report });
const pdfBase64 = (size: number) => {
  const bytes = Buffer.alloc(size, 32);
  bytes.write("%PDF-1.7\n");
  return bytes.toString("base64");
};

describe("Estimate header output resource contract", () => {
  it("permits native output growth above the original-upload cap without raising that upload cap", () => {
    expect(ESTIMATE_HEADER_MAX_OUTPUT_BYTES).toBe(40 * 1024 * 1024);
    expect(ESTIMATE_HEADER_MAX_PDF_BYTES).toBe(20 * 1024 * 1024);
    expect(estimateHeaderSwapOutputSchema.safeParse(response(ESTIMATE_HEADER_MAX_PDF_BYTES + 1)).success).toBe(true);
  });
  it("admits the exact native output boundary and rejects oversized metadata", () => {
    expect(estimateHeaderSwapOutputSchema.safeParse(response(ESTIMATE_HEADER_MAX_OUTPUT_BYTES)).success).toBe(true);
    expect(estimateHeaderSwapOutputSchema.safeParse(response(ESTIMATE_HEADER_MAX_OUTPUT_BYTES + 1)).success).toBe(false);
  });
  it("validates a full 20 MiB original without captured-regex recursion", () => {
    const original = { filename: "synthetic.pdf", base64: pdfBase64(ESTIMATE_HEADER_MAX_PDF_BYTES) };
    expect(estimateHeaderSwapInputSchema.safeParse({ estimate: original, imageReport: { filename: "other.pdf", base64: "JVBERi0=" } }).success).toBe(true);
  });
  it("validates a full 40 MiB output without stack overflow and rejects over-limit encoding", () => {
    const base64 = pdfBase64(ESTIMATE_HEADER_MAX_OUTPUT_BYTES);
    expect(isCanonicalEstimatePdfBase64(base64)).toBe(true);
    const value = response(ESTIMATE_HEADER_MAX_OUTPUT_BYTES);
    value.files[0].base64 = base64;
    expect(estimateHeaderSwapOutputSchema.safeParse(value).success).toBe(true);
    value.files[0].base64 = base64 + "AAAA";
    expect(estimateHeaderSwapOutputSchema.safeParse(value).success).toBe(false);
  });
  it.each(["JVBERi0", "JVBERi0===", "JV=ERi0=", "JVBERi0\n", "JVBERi0_", "data:application/pdf;base64,JVBERi0=", "JVBERi1=", "JVBERh=="])("rejects malformed or noncanonical encoding %s", value => {
    expect(isCanonicalEstimatePdfBase64(value)).toBe(false);
    const output = response(8);
    output.files[0].base64 = value;
    expect(estimateHeaderSwapOutputSchema.safeParse(output).success).toBe(false);
  });
  it.each(["JVBERi0=", "JVBERg==", "JVBERi0x"])("retains canonical padding and unpadded full groups %s", value => {
    expect(isCanonicalEstimatePdfBase64(value)).toBe(true);
  });
});
