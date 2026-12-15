import { describe, expect, it } from "vitest";
import { emptyAttachments, initialTLDraft } from "@shared/avowprint";
import {
  normalizeTLLetterHandler,
  normalizeTLPacketState,
  tlLetterHandlers,
  tlPacketIssueTarget,
  tlPacketPreparationIssues,
  tlPacketStateName,
  tlPacketStatePatch,
  tlPacketStateReviewIssues,
  tlPacketStates,
} from "@shared/tlPacketOptions";

describe("TL packet options and parent blocker contract", () => {
  it("covers all 50 US states and DC without territories or invented forms/rates", () => {
    expect(tlPacketStates).toHaveLength(51);
    expect(new Set(tlPacketStates.map(([code]) => code)).size).toBe(51);
    for (const [code, name] of tlPacketStates) {
      expect(normalizeTLPacketState(name.toLowerCase())).toBe(code);
      expect(normalizeTLPacketState(` ${code.toLowerCase()} `)).toBe(code);
      expect(tlPacketStateName(code)).toBe(name);
    }
    expect(normalizeTLPacketState("Puerto Rico")).toBeNull();
    expect(tlPacketStateName("Legacy unknown")).toBe("Legacy unknown");
    expect(tlPacketStatePatch("NJ")).toEqual({
      claimState: "NJ",
      poaMode: "uploaded",
    });
    expect(tlPacketStatePatch("MD")).toEqual({
      claimState: "MD",
      poaMode: "maryland",
      poaFormName: "Restricted Power of Attorney",
      poaFormNumber: "VR-470 (12-25)",
    });
  });
  it.each(["maryland", "uploaded"] as const)(
    "state selection never overwrites an explicit %s form choice",
    poaMode => {
      const draft = { ...initialTLDraft(), poaMode };
      const before = structuredClone(draft);
      for (const [state] of tlPacketStates)
        expect(tlPacketStatePatch(state, draft)).toEqual({ claimState: state });
      expect(draft).toEqual(before);
    }
  );
  it("uses state-based inference only for an unsigned legacy acquisition draft", () => {
    const draft = initialTLDraft();
    delete draft.poaMode;
    const before = structuredClone(draft);
    expect(tlPacketStatePatch("NJ", draft)).toEqual({
      claimState: "NJ",
      poaMode: "uploaded",
    });
    expect(tlPacketStatePatch("MD", draft)).toEqual({
      claimState: "MD",
      poaMode: "maryland",
      poaFormName: "Restricted Power of Attorney",
      poaFormNumber: "VR-470 (12-25)",
    });
    for (const variant of ["2", "3", "4"] as const)
      expect(tlPacketStatePatch("NJ", { ...draft, variant })).toEqual({
        claimState: "NJ",
      });
    expect(draft).toEqual(before);
    expect(Object.hasOwn(draft, "poaMode")).toBe(false);
  });
  it.each(tlPacketStates.map(([code]) => code))(
    "allows genuine explicit Maryland mode on %s without a state/form blocker",
    claimState => {
      const draft = { ...initialTLDraft(), claimState };
      const before = structuredClone(draft);
      expect(tlPacketStateReviewIssues(draft)).toEqual([]);
      expect(
        tlPacketPreparationIssues(draft, emptyAttachments(), []).filter(issue =>
          /POA|power of attorney|selected-state/i.test(issue)
        )
      ).toEqual([]);
      expect(draft).toEqual(before);
    }
  );
  it("retains genuine form identity and uploaded-source checks independently of jurisdiction", () => {
    const draft = { ...initialTLDraft(), claimState: "NJ" };
    expect(
      tlPacketPreparationIssues(
        { ...draft, poaFormNumber: "SYN-1" },
        emptyAttachments(),
        []
      )
    ).toContain("Restore the supplied Maryland form name and number.");
    expect(
      tlPacketPreparationIssues(
        draft,
        { ...emptyAttachments(), poa: ["retained-poa"] },
        []
      )
    ).toContain(
      "Maryland POA mode uses the supplied authentic VR-470; remove any uploaded POA selection."
    );
    expect(
      tlPacketPreparationIssues(
        { ...draft, poaMode: "uploaded" },
        emptyAttachments(),
        []
      )
    ).toContain(
      "Enter the approved state POA form name and number; Maryland VR-470 cannot be relabeled."
    );
  });
  it("normalizes only the two approved identities including the existing Cabrera alias", () => {
    expect(tlLetterHandlers).toEqual(["Giovanni Cabrera", "Monique Scott"]);
    expect(normalizeTLLetterHandler(" Giovanni   Cabrera ")).toBe(
      "Giovanni Cabrera"
    );
    expect(normalizeTLLetterHandler("GIONI CABRERA")).toBe("Giovanni Cabrera");
    expect(normalizeTLLetterHandler("Monique Scott")).toBe("Monique Scott");
    expect(normalizeTLLetterHandler("Other Cabrera")).toBeNull();
  });
  it("does not confuse West Virginia with Virginia or erase manual contracts", () => {
    const draft = {
      ...initialTLDraft(),
      claimState: "WV",
      poaMode: "uploaded" as const,
      edits: {
        release6:
          "This Release is governed by the laws of the State of West Virginia.",
        release4: "Negotiated custom contract",
      },
    };
    const before = structuredClone(draft);
    expect(tlPacketStateReviewIssues(draft)).toEqual([]);
    expect(draft).toEqual(before);
    expect(tlPacketStateReviewIssues({ ...draft, claimState: "NJ" })).toEqual([
      expect.stringContaining("State-bearing wording override (release6)"),
    ]);
    expect(
      tlPacketStateReviewIssues({
        ...draft,
        edits: { release6: "Custom legal terms" },
      })
    ).toEqual([
      expect.stringContaining("State-bearing wording override (release6)"),
    ]);
    expect(
      tlPacketStateReviewIssues({
        ...draft,
        edits: { release6: "The laws of WV apply." },
      })
    ).toEqual([]);
  });
  it.each(["2", "3", "4"] as const)(
    "parent preparation does not validate inactive stale POA inputs in variant %s",
    variant => {
      const draft = {
        ...initialTLDraft(),
        variant,
        claimState: "NJ",
        mileage: "cached-invalid",
        poaRepresentativeEmail: "cached-invalid",
      };
      const attachments = { ...emptyAttachments(), poa: ["cached-missing"] };
      const before = structuredClone(draft),
        selections = structuredClone(attachments);
      const issues = tlPacketPreparationIssues(draft, attachments, []);
      expect(
        issues.some(issue =>
          /POA|Mileage|power of attorney|representative/.test(issue)
        )
      ).toBe(false);
      expect(draft).toEqual(before);
      expect(attachments).toEqual(selections);
    }
  );
  it.each([
    [
      "CCC valuation has a missing or mismatched selected source.",
      "upload.ccc",
    ],
    [
      "Driver’s license cannot have both selected files and an unavailable note.",
      "upload.license",
    ],
    ["Registration: upload files or mark unavailable.", "upload.registration"],
    ["Title has a missing source.", "upload.title"],
    [
      "State power of attorney has a missing or mismatched selected source.",
      "upload.poa",
    ],
    [
      "Use a different POA: one actual approved state POA PDF upload is required.",
      "upload.poa",
    ],
    ["Restore the supplied Maryland form name and number.", "poaMode"],
    [
      "Shipping label requires variant 1 with title-return instructions enabled.",
      "upload.document",
    ],
    [
      "Select only one shipping-label PDF before generating.",
      "upload.document",
    ],
    [
      "State-bearing wording override (release6) needs review for New Jersey.",
      "edits.release6",
    ],
    [
      "Review settlement adjustments: IDs must be unique.",
      "settlementAdjustments",
    ],
    [
      "Settlement adjustment 2 amount: invalid amount.",
      "settlementAdjustments.1.amount",
    ],
    [
      "Settlement adjustment 1 description: required.",
      "settlementAdjustments.0.label",
    ],
    [
      "Settlement amount cannot be negative. Reduce a post-tax deduction.",
      "settlementAdjustments",
    ],
    ["Salvage cannot exceed adjusted vehicle value.", "salvage"],
    ["DMV fee is too large.", "dmvFee"],
    ["Enter a reviewed applicable tax percentage between 0 and 30.", "taxRate"],
    [
      "Enter a valid Maryland POA representative email.",
      "poaRepresentativeEmail",
    ],
    ["Co-owner full legal name is required.", "coOwnerName"],
    ["A valid co-owner email is required.", "coOwnerEmail"],
    [
      "Storage facility name and address are required for variant 4.",
      "storageFacility",
    ],
    ["Unrecognized authoritative error.", "packetReview"],
  ])("maps %s to stable scoped target %s", (issue, target) =>
    expect(tlPacketIssueTarget(issue)).toBe(target)
  );
});
