import { describe, expect, it } from "vitest";
import { AVOW_EMAIL_TITLE_MAX, AVOW_FILE_TITLE_MAX, TL_DEFAULT_FILE_TITLE, avowSigningEmailSubject, composeTLFileTitle, nextTLFileTitle } from "../shared/avowprintFileTitle";

const blank = { claimantName: "", claimNumber: "" };
const identity = { claimantName: "Synthetic Claimant", claimNumber: "FULL-SYNTHETIC-2026-000123" };

describe("AvowPrint canonical file title", () => {
  it("composes only when both values are filled and retains full Unicode and claim number", () => {
    const input = { claimantName: "  Zoë 王  ", claimNumber: "  FULL-2026-000123-A/B  " };
    expect(composeTLFileTitle(input)).toBe("Zoë 王 — FULL-2026-000123-A/B");
    expect(input.claimantName).toBe("  Zoë 王  ");
    for (const missing of [blank, { ...identity, claimantName: " " }, { ...identity, claimNumber: "\t" }]) expect(composeTLFileTitle(missing)).toBeUndefined();
  });
  it("updates a generic new title or the previous derived title only after identity edits", () => {
    expect(nextTLFileTitle(TL_DEFAULT_FILE_TITLE, blank, identity, true)).toBe(composeTLFileTitle(identity));
    expect(nextTLFileTitle("", blank, identity, true)).toBe(composeTLFileTitle(identity));
    expect(nextTLFileTitle(TL_DEFAULT_FILE_TITLE, blank, identity, false)).toBeUndefined();
    const next = { ...identity, claimNumber: "FULL-REVISED-000123" };
    expect(nextTLFileTitle(composeTLFileTitle(identity)!, identity, next, false)).toBe(composeTLFileTitle(next));
    expect(nextTLFileTitle("Manually chosen subject", identity, next, true)).toBeUndefined();
    expect(nextTLFileTitle(TL_DEFAULT_FILE_TITLE, identity, identity, true)).toBeUndefined();
    expect(nextTLFileTitle(composeTLFileTitle(identity)!, identity, blank, true)).toBeUndefined();
  });
  it("does not truncate long canonical identities to make a title", () => {
    const next = { ...identity, claimNumber: "X".repeat(AVOW_FILE_TITLE_MAX) };
    expect(composeTLFileTitle(next)).toContain(next.claimNumber);
    expect(nextTLFileTitle(TL_DEFAULT_FILE_TITLE, blank, next, true)).toBeUndefined();
  });
  it("fits composed titles into the signing-subject budget without clipping the claim", () => {
    const fits = { claimantName: "N", claimNumber: "S".repeat(AVOW_EMAIL_TITLE_MAX - "N — ".length) };
    expect(composeTLFileTitle(fits)?.length).toBe(245);
    expect(nextTLFileTitle(TL_DEFAULT_FILE_TITLE, blank, fits, true)).toBe(composeTLFileTitle(fits));
    expect(avowSigningEmailSubject(composeTLFileTitle(fits)!)).toHaveLength(256);
    for (const length of [246, 250, 256]) {
      const tooLong = { ...fits, claimNumber: "S".repeat(length - "N — ".length) };
      expect(composeTLFileTitle(tooLong)).toHaveLength(length);
      expect(nextTLFileTitle(TL_DEFAULT_FILE_TITLE, blank, tooLong, true)).toBeUndefined();
      expect(nextTLFileTitle(composeTLFileTitle(fits)!, fits, tooLong, false)).toBeUndefined();
    }
  });
  it("previews exactly the server subject control replacement and 256-character cap", () => {
    expect(avowSigningEmailSubject("Zoë 王 — FULL-123")).toBe("AvowPrint: Zoë 王 — FULL-123");
    expect(avowSigningEmailSubject("Name\r\nClaim\t\0\x7fEnd")).toBe("AvowPrint: Name  Claim   End");
    expect(avowSigningEmailSubject("X".repeat(256))).toBe(`AvowPrint: ${"X".repeat(256 - "AvowPrint: ".length)}`);
  });
});
