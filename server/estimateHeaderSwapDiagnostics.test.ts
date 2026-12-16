import { describe, expect, it } from "vitest";
import { parseEstimateHeaderSwapDiagnostic } from "./estimateHeaderSwap";

const valid = {
  schema: 1,
  exceptionType: "native",
  pythonVersion: "3.12.3",
  pymupdfVersion: "1.26.7",
  mupdfVersion: "1.26.12",
  frames: [{ function: "transform", line: 656 }],
};
const encode = (value: unknown) => `HEADER_SWAP_DIAGNOSTIC: ${JSON.stringify(value)}`;

describe("estimate header swap diagnostic parser", () => {
  it("accepts only the bounded fixed schema", () => {
    expect(parseEstimateHeaderSwapDiagnostic(encode(valid))).toEqual(valid);
    expect(parseEstimateHeaderSwapDiagnostic(encode({ ...valid, exceptionType: "unknown", frames: [] }))).toEqual({ ...valid, exceptionType: "unknown", frames: [] });
  });

  it("rejects malformed, extra, secret-bearing, and oversized JSON", () => {
    expect(parseEstimateHeaderSwapDiagnostic("HEADER_SWAP_DIAGNOSTIC: {")).toBeUndefined();
    expect(parseEstimateHeaderSwapDiagnostic(encode({ ...valid, email: "customer@example.test" }))).toBeUndefined();
    expect(parseEstimateHeaderSwapDiagnostic(encode({ ...valid, filename: "/private/input.pdf" }))).toBeUndefined();
    expect(parseEstimateHeaderSwapDiagnostic(encode({ ...valid, claim: "CLAIM-SECRET" }))).toBeUndefined();
    expect(parseEstimateHeaderSwapDiagnostic(`HEADER_SWAP_DIAGNOSTIC: ${"x".repeat(4090)}`)).toBeUndefined();
  });

  it("rejects unsafe versions and source/path-like frames", () => {
    for (const field of ["pythonVersion", "pymupdfVersion", "mupdfVersion"]) {
      expect(parseEstimateHeaderSwapDiagnostic(encode({ ...valid, [field]: "1.2.3;secret" }))).toBeUndefined();
      expect(parseEstimateHeaderSwapDiagnostic(encode({ ...valid, [field]: "1.2.3/worker.py" }))).toBeUndefined();
    }
    expect(parseEstimateHeaderSwapDiagnostic(encode({ ...valid, frames: [{ function: "../../worker.py", line: 1 }] }))).toBeUndefined();
    expect(parseEstimateHeaderSwapDiagnostic(encode({ ...valid, frames: [{ function: "transform", line: 0 }] }))).toBeUndefined();
    expect(parseEstimateHeaderSwapDiagnostic(encode({ ...valid, frames: [{ function: "transform", line: 10001 }] }))).toBeUndefined();
    expect(parseEstimateHeaderSwapDiagnostic(encode({ ...valid, frames: Array.from({ length: 9 }, () => ({ function: "transform", line: 1 })) }))).toBeUndefined();
  });
});
