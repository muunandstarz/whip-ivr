import { describe, expect, it, vi } from "vitest";
import { aggregateMedicalDemandUploads } from "./medicalDemandUploads";
import type { MedicalEvidencePacket } from "../shared/medicalEvidence";

function packet(id: string, name: string): MedicalEvidencePacket {
  return { version: 1, packetId: id, pages: [{ fileId: id, fileName: name, page: 1, text: "SYNTHETIC clinical record only", method: "embedded_and_visual", status: "read", issues: [] }], coverage: [{ fileId: id, fileName: name, totalPages: 1, status: "processed", issues: [] }], identities: [], issues: [], humanReviewRequired: true };
}
const upload = (name: string) => ({ buffer: Buffer.from("fictional"), originalname: name, mimetype: "application/pdf", size: 9 });

describe("complete medical demand source aggregation", () => {
  it("retains every source, billed row and later-file warning with original citations", async () => {
    const extract = vi.fn().mockImplementation(async (input: any) => ({ lines: [{ id: input.fileName, source: input.fileName }], warning: `Check ${input.fileName}`, demandEvidence: packet(input.fileName, input.fileName) }));
    const result = await aggregateMedicalDemandUploads([upload("bill.pdf"), upload("history.pdf")], "MD", extract);
    expect(result.lines).toHaveLength(2);
    expect(result.warning).toBe("Check bill.pdf\nCheck history.pdf");
    expect(result.demandEvidence.pages.map(page => page.fileName)).toEqual(["bill.pdf", "history.pdf"]);
    expect(result.demandEvidence.coverage).toHaveLength(2);
    expect(extract).toHaveBeenNthCalledWith(2, expect.objectContaining({ fileName: "history.pdf", state: "MD" }));
  });
  it("processes one source at a time rather than rendering six large packets concurrently", async () => {
    let active = 0, maximum = 0;
    const extract = vi.fn().mockImplementation(async (input: any) => {
      active++; maximum = Math.max(maximum, active);
      await new Promise(resolve => setTimeout(resolve, 1)); active--;
      return { lines: [], warning: "", demandEvidence: packet(input.fileName, input.fileName) };
    });
    await aggregateMedicalDemandUploads(Array.from({ length: 6 }, (_, i) => upload(`${i}.pdf`)), "PA", extract);
    expect(maximum).toBe(1); expect(extract).toHaveBeenCalledTimes(6);
  });
  it("retains clinical-only sources with no fabricated service rows", async () => {
    const extract = vi.fn().mockResolvedValue({ lines: [], warning: "No bill lines; clinical history retained.", demandEvidence: packet("history", "history.pdf") });
    const result = await aggregateMedicalDemandUploads([upload("history.pdf")], "FL", extract);
    expect(result.lines).toEqual([]); expect(result.demandEvidence.pages).toHaveLength(1);
  });
  it("does not return a complete-looking first-file result after a later source fails", async () => {
    const extract = vi.fn().mockResolvedValueOnce({ lines: [], warning: "", demandEvidence: packet("one", "one.pdf") }).mockRejectedValueOnce(new Error("Synthetic extraction failure"));
    await expect(aggregateMedicalDemandUploads([upload("one.pdf"), upload("two.pdf"), upload("three.pdf")], "MA", extract)).rejects.toThrow("Synthetic extraction failure");
    expect(extract).toHaveBeenCalledTimes(2);
  });
  it("checks file count and actual bytes, not spoofed multipart metadata", async () => {
    const extract = vi.fn();
    await expect(aggregateMedicalDemandUploads([], "MD", extract)).rejects.toThrow("one and six");
    await expect(aggregateMedicalDemandUploads(Array.from({ length: 7 }, () => upload("extra.pdf")), "MD", extract)).rejects.toThrow("one and six");
    await expect(aggregateMedicalDemandUploads([{ ...upload("empty.pdf"), buffer: Buffer.alloc(0), size: 9 }], "MD", extract)).rejects.toThrow("nonempty");
    expect(extract).not.toHaveBeenCalled();
  });
  it("rejects actual oversized source and aggregate bytes before invoking an extractor", async () => {
    const extract = vi.fn();
    const oversized = Buffer.alloc(50 * 1024 * 1024 + 1);
    await expect(aggregateMedicalDemandUploads([{ ...upload("oversized.pdf"), buffer: oversized, size: 1 }], "MD", extract)).rejects.toThrow("50 MB");
    const sharedBytes = Buffer.alloc(34 * 1024 * 1024);
    await expect(aggregateMedicalDemandUploads(Array.from({ length: 3 }, (_, i) => ({ ...upload(`${i}.pdf`), buffer: sharedBytes, size: 1 })), "MD", extract)).rejects.toThrow("100 MB");
    expect(extract).not.toHaveBeenCalled();
  });
  it("accepts generic BI jurisdiction context without silently invoking PIP rules", async () => {
    const extract = vi.fn().mockResolvedValue({ lines: [], warning: "", demandEvidence: packet("history", "history.pdf") });
    await aggregateMedicalDemandUploads([upload("history.pdf")], "Virginia", extract);
    expect(extract).toHaveBeenCalledWith(expect.objectContaining({ state: "Virginia" }));
  });
  it("rejects duplicate merged provenance instead of presenting a complete-looking packet", async () => {
    const extract = vi.fn().mockResolvedValue({ lines: [], warning: "", demandEvidence: packet("same-source", "same.pdf") });
    await expect(aggregateMedicalDemandUploads([upload("one.pdf"), upload("two.pdf")], "MA", extract)).rejects.toThrow("Duplicate source file identity");
  });
});
