import { describe, expect, it } from "vitest";
import {
  buildPdSubroLetter,
  emptyPdSubroForm,
  newPdSubroLine,
  pdSubroCents,
  pdSubroDollars,
  pdSubroInputSchema,
  pdSubroTotals,
  restorePdSubroDraft,
  serializePdSubroDraft,
  type PdSubroForm,
} from "../shared/pdSubroRebuttal";
const line = () => ({
  ...newPdSubroLine("L1"),
  description: "Fictional repair operation",
  demanded: "100.01",
  supported: "90.00",
  decision: "reduce" as const,
  reason: "Exact handler reason — preserve this punctuation.",
  evidence: "Handler review note, page 2, stated overcharge",
  evidenceConfirmed: true,
  sourcePage: "2",
});
function form(): PdSubroForm {
  return {
    ...emptyPdSubroForm(),
    date: "2026-12-14",
    carrier: "Fictional Carrier",
    adjuster: "Sample Adjuster",
    carrierAddress: "Test address",
    carrierClaimNumber: "ADVERSE-FULL-001",
    whipClaimNumber: "MD-12345-123456-654321",
    dateOfLoss: "2026-12-01",
    insured: "Fictional Insured",
    vehicle: "2024 Test Vehicle",
    demandDate: "2026-12-10",
    liabilityPosition: "Liability position remains under handler review.",
    payee: "Fictional Carrier",
    paymentAddress: "Test destination",
    headerDemanded: "100.01",
    priorPayments: "10.01",
    approvedAmount: "79.99",
  };
}
const reviewed = {
  handlerReviewed: true,
  authorityApproved: true,
  paymentIssuedConfirmed: true,
};
describe("page-17 subrogation rebuttal deterministic contract", () => {
  it("uses exact cents including decimals vulnerable to binary floating-point", () => {
    expect(pdSubroCents("0.29")).toBe(29);
    expect(pdSubroCents("1.1")).toBe(110);
    expect(pdSubroDollars(10001)).toBe("100.01");
    const t = pdSubroTotals([line()], "100.01", "10.01");
    expect(t).toMatchObject({
      demanded: 10001,
      supported: 9000,
      adjustments: 1001,
      priorPayments: 1001,
      payment: 7999,
      blockers: [],
      headerMismatch: false,
    });
  });
  it.each([
    "",
    "-1",
    "1.001",
    "1e2",
    "$1.00",
    "1,000.00",
    "NaN",
    "01.00",
    " 1.00 ",
  ])("strictly blocks invalid or missing amount %s", value => {
    expect(() => pdSubroCents(value)).toThrow();
  });
  it("blocks missing amounts, needs-review, duplicate IDs, excess supported and unconfirmed reductions", () => {
    expect(
      pdSubroTotals([newPdSubroLine("missing")], "", "").blockers.length
    ).toBeGreaterThan(3);
    expect(
      pdSubroTotals([line(), line()], "200.02", "0.00").blockers.join(" ")
    ).toContain("duplicated");
    expect(
      pdSubroTotals(
        [{ ...line(), supported: "100.02" }],
        "100.01",
        "0.00"
      ).blockers.join(" ")
    ).toContain("cannot exceed");
    expect(
      pdSubroTotals(
        [{ ...line(), evidenceConfirmed: false }],
        "100.01",
        "0.00"
      ).blockers.join(" ")
    ).toContain("confirmed documented evidence");
    expect(
      pdSubroTotals(
        [{ ...line(), decision: "allow" }],
        "100.01",
        "0.00"
      ).blockers.join(" ")
    ).toContain("must not be deducted");
    expect(
      pdSubroTotals([line()], "100.01", "99.00").blockers.join(" ")
    ).toContain("exceed supported");
  });
  it("flags source/header mismatch without fabricating tax or deductions and prevents final", () => {
    const f = { ...form(), headerDemanded: "110.01" };
    expect(
      pdSubroTotals([line()], f.headerDemanded, f.priorPayments).headerMismatch
    ).toBe(true);
    expect(buildPdSubroLetter(f, [line()], reviewed, false)).toContain(
      "DRAFT REVIEW FLAG"
    );
    expect(() => buildPdSubroLetter(f, [line()], reviewed, true)).toThrow(
      "Reconcile the header"
    );
  });
  it("builds template body with full carrier Subject metadata, exact reasons and Giovanni, no duplicate header", () => {
    const text = buildPdSubroLetter(form(), [line()], reviewed, true);
    for (const value of [
      "Response to subrogation demand",
      "ADVERSE-FULL-001",
      "MD-12345-123456-654321",
      "Line | Demanded | Supported | Adjustment | Reason",
      line().reason,
      "Less prior payments",
      "Payment issued",
      "$79.99",
      "If you dispute any adjusted line",
      "does not waive any right or defense",
      "Giovanni Cabrera",
      "Claims Adjuster",
    ])
      expect(text).toContain(value);
    expect(text).not.toContain("Jasmine");
    expect(text).not.toContain("P.O. Box");
    expect(text).not.toContain("against the photos");
  });
  it("neutral draft never implies issued payment; final requires authority, confirmation, matching explicit amount and review", () => {
    const draft = buildPdSubroLetter(
      form(),
      [line()],
      {
        handlerReviewed: true,
        authorityApproved: false,
        paymentIssuedConfirmed: false,
      },
      false
    );
    expect(draft).toContain("DRAFT — NOT FINAL");
    expect(draft).toContain("Proposed payment (pending)");
    expect(draft).not.toContain("Payment issued");
    expect(draft).not.toContain("is being issued");
    expect(() =>
      buildPdSubroLetter(
        form(),
        [line()],
        { ...reviewed, authorityApproved: false },
        true
      )
    ).toThrow("approved authority");
    expect(() =>
      buildPdSubroLetter(
        form(),
        [line()],
        { ...reviewed, paymentIssuedConfirmed: false },
        true
      )
    ).toThrow("explicit handler confirmation");
    expect(() =>
      buildPdSubroLetter(
        { ...form(), approvedAmount: "79.98" },
        [line()],
        reviewed,
        true
      )
    ).toThrow("must equal");
    expect(() =>
      buildPdSubroLetter(
        form(),
        [line()],
        { ...reviewed, handlerReviewed: false },
        false
      )
    ).toThrow("handler review");
  });
  it("requires actual calendar dates and the full Whip claim format", () => {
    for (const [key, value] of [
      ["date", "2026-02-30"],
      ["demandDate", "tomorrow"],
      ["dateOfLoss", "2026-13-01"],
      ["whipClaimNumber", "MD-12345"],
    ] as const) {
      expect(() =>
        buildPdSubroLetter(
          { ...form(), [key]: value },
          [line()],
          reviewed,
          true
        )
      ).toThrow();
    }
    expect(() =>
      buildPdSubroLetter(
        { ...form(), handler: "Jasmine" },
        [line()],
        reviewed,
        true
      )
    ).toThrow("Giovanni Cabrera");
  });
  it("restores validated scalar data only, with fresh evidence/payment review required", () => {
    const saved = serializePdSubroDraft(form(), [line()]);
    expect(typeof saved.pdSubroRebuttalDraft).toBe("string");
    expect(Object.keys(saved)).toEqual(["pdSubroRebuttalDraft"]);
    const restored = restorePdSubroDraft(saved);
    expect(restored.form.reviewNote).toBe(form().reviewNote);
    expect(restored.lines[0].reason).toBe(line().reason);
    expect(restored.lines[0].evidenceConfirmed).toBe(false);
    const injected = JSON.parse(saved.pdSubroRebuttalDraft);
    injected.upload = { base64: "not allowed" };
    expect(
      restorePdSubroDraft({ pdSubroRebuttalDraft: JSON.stringify(injected) })
        .lines
    ).toEqual([]);
    expect(restorePdSubroDraft({ pdSubroRebuttalDraft: {} }).form.handler).toBe(
      "Giovanni Cabrera"
    );
  });
  it("requires one complete source and rejects raw URLs/oversized text/unknown keys", () => {
    const input = {
      mode: "extract",
      manualSource: "Estimate line",
      reviewNote: "",
      instructions: "",
      lines: [],
      headerDemanded: "",
    };
    expect(pdSubroInputSchema.safeParse(input).success).toBe(true);
    expect(
      pdSubroInputSchema.safeParse({ ...input, manualSource: "" }).success
    ).toBe(false);
    expect(
      pdSubroInputSchema.safeParse({
        ...input,
        manualSource: "x".repeat(60001),
      }).success
    ).toBe(false);
    expect(
      pdSubroInputSchema.safeParse({
        ...input,
        url: "https://external.invalid",
      }).success
    ).toBe(false);
  });
});
