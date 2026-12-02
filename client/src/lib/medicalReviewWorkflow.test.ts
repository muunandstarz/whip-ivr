// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import {
  createMedicalRequestGate,
  MEDICAL_UPLOAD_MAX_BYTES,
  medicalLiabilityProblem,
  medicalUploadProblem,
  mergePipUploadQueue,
} from "./medicalReviewWorkflow";

describe("Medical/PIP UI request contracts", () => {
  it("blocks duplicate requests synchronously and ignores stale completion after reset", () => {
    const gate = createMedicalRequestGate();
    const first = gate.begin()!;
    expect(gate.begin()).toBeNull();
    gate.invalidate();
    const second = gate.begin()!;
    expect(gate.current(first)).toBe(false);
    gate.finish(first);
    expect(gate.begin()).toBeNull();
    expect(gate.current(second)).toBe(true);
    gate.finish(second);
    expect(gate.begin()).not.toBeNull();
  });
  it("accepts the existing 50 MB limit but rejects oversized, empty and unsupported documents", () => {
    const file = {
      name: "synthetic.pdf",
      type: "application/pdf",
      size: MEDICAL_UPLOAD_MAX_BYTES,
    };
    expect(medicalUploadProblem(file, ".pdf")).toBeNull();
    expect(
      medicalUploadProblem({ ...file, size: file.size + 1 }, ".pdf")
    ).toContain("50 MB");
    expect(medicalUploadProblem({ ...file, size: 0 }, ".pdf")).toContain(
      "empty"
    );
    expect(
      medicalUploadProblem(
        { ...file, name: "synthetic.exe", type: "application/octet-stream" },
        ".pdf"
      )
    ).toContain("supported");
    expect(
      medicalUploadProblem(
        { name: "synthetic.webp", type: "image/webp", size: 20 },
        "image/*,.pdf"
      )
    ).toBeNull();
  });
  it("limits packets to six files and reports duplicates without silently dropping evidence", () => {
    const incoming = Array.from(
      { length: 7 },
      (_, index) =>
        new File(["synthetic"], `synthetic-${index}.pdf`, {
          type: "application/pdf",
          lastModified: index,
        })
    );
    const merged = mergePipUploadQueue([], incoming);
    expect(merged.files).toHaveLength(6);
    expect(merged.notices.join(" ")).toContain("six files");
    const duplicate = mergePipUploadQueue(merged.files, [incoming[0]]);
    expect(duplicate.added).toBe(0);
    expect(duplicate.notices).toEqual(["synthetic-0.pdf is already queued."]);
  });
  it("matches the existing optional 0–100 liability API gate without coercing malformed input", () => {
    for (const value of ["", "0", "100", "50.5"])
      expect(medicalLiabilityProblem(value)).toBeNull();
    for (const value of ["101", "-1", "50x", "NaN"])
      expect(medicalLiabilityProblem(value)).toContain("0 to 100");
  });
});
