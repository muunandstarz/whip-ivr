import { describe, expect, it } from "vitest";
import { buildStorageMitigationSopText, restoreStorageMitigationSop, storageMitigationSopFilename, validateStorageMitigationSop, type StorageMitigationSopDraft } from "../shared/storageMitigationSop";
const valid = (): StorageMitigationSopDraft => ({ letterDate: "2026-12-14", claimantName: "Jordan Example", mailingAddress: "100 Example Street\nRockville, MD 20850", claimNumber: "RCK-12345-123456-123456", memberName: "Sample Member", dateOfLoss: "2026-12-01", vehicle: "2024 Toyota Camry", vin: "4T1G11AK0RU000001", handlerName: "Sample Handler", cutoffDate: "2026-12-21", priorStorageAuthorized: "no", reasonableNoticeConfirmed: true });
describe("SOP page 38 first-touch storage option", () => {
  it("requires explicit reasonable notice and prior authorization review", () => {
    expect(validateStorageMitigationSop(valid())).toEqual([]);
    expect(validateStorageMitigationSop({ ...valid(), priorStorageAuthorized: "" }).join()).toContain("Confirm whether");
    expect(validateStorageMitigationSop({ ...valid(), priorStorageAuthorized: "yes" }).join()).toContain("separate notice");
    expect(validateStorageMitigationSop({ ...valid(), reasonableNoticeConfirmed: false }).join()).toContain("reasonable notice");
  });
  it.each(["", "2026-02-30", "2026-12-14", "2026-12-13"])("does not assume or accept invalid cutoff %s", cutoffDate => expect(validateStorageMitigationSop({ ...valid(), cutoffDate }).join()).toContain("explicit cutoff"));
  it.each(["", "2026-02-30", "2026-12-15"])("validates loss date %s", dateOfLoss => expect(validateStorageMitigationSop({ ...valid(), dateOfLoss }).join()).toContain("valid date of loss"));
  it("includes the source claim block, unknown-location help and neutral coverage language, but never handler notes", () => {
    const text = buildStorageMitigationSopText(valid());
    for (const value of ["RCK-12345-123456-123456", "Sample Member", "2024 Toyota Camry", "4T1G11AK0RU000001", "December 21, 2026", "If you know where the vehicle is", "salvage buyer", "not a determination of coverage or liability", "may not be reimbursable, subject to applicable law"]) expect(text).toContain(value);
    expect(text).not.toMatch(/HANDLER NOTES|626\.9743|14VAC5|Charges after that date are not part of this claim/i);
  });
  it("restores only scalar source fields and requires fresh notice review", () => {
    const restored = restoreStorageMitigationSop({ ...valid(), blob: "blob:private", bytes: [1, 2], markup: "<script>", reasonableNoticeConfirmed: true });
    expect(restored).toEqual({ ...valid(), reasonableNoticeConfirmed: false });
    expect(JSON.stringify(restored)).not.toMatch(/blob:|bytes|markup/);
    expect(restoreStorageMitigationSop(null, "Authenticated Handler").handlerName).toBe("Authenticated Handler");
    expect(restoreStorageMitigationSop({ claimantName: "x".repeat(151), memberName: "bad\u0000value" }).claimantName).toBe("");
  });
  it("requires all metadata rather than producing a complete-looking incomplete letter", () => {
    const errors = validateStorageMitigationSop(restoreStorageMitigationSop(null));
    expect(errors.length).toBeGreaterThanOrEqual(9);
    expect(validateStorageMitigationSop({ ...valid(), claimNumber: "12345", vin: "123" }).join()).toMatch(/full Whip claim number/);
  });
  it("uses a bounded safe B-option filename", () => expect(storageMitigationSopFilename({ ...valid(), claimNumber: "../RCK/123?" })).toBe("Whip-Storage-Mitigation-B----RCK-123-.pdf"));
});
