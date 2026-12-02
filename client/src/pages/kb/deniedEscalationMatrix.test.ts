import { describe, expect, it } from "vitest";
import {
  ATTORNEYS,
  CHECKLIST_REQUIRED,
  CHECKLIST_OBTAIN,
  DECISION_ROWS,
  EMPTY_CONTEXT,
  EMPTY_MATRIX,
  SITUATIONS,
  buildMatrixReview,
  buildSituationChecklist,
  resolveSourceMatrix,
  type MatrixConditions,
} from "./deniedEscalationWorkflow";
const confirmed = new Set<string>(CHECKLIST_REQUIRED);
const base: MatrixConditions = {
  claimValue: "over",
  documentation: "present",
  liability: "defensible",
  response: "denied",
  policeReport: "not-filed",
  approval: "",
};

describe("Denied escalation deterministic source matrix — no inferred advice", () => {
  it("starts unknown rather than selecting a legal action or contact", () => {
    const result = resolveSourceMatrix(EMPTY_MATRIX, new Set());
    expect(result.rowIndex).toBeNull();
    expect(result.action).toBe("Unknown / no approved path identified");
    expect(result.contactSection).toBe("review");
    expect(result.information).toEqual([
      "Confirm which source claim-value band applies. No claim amount is inferred.",
    ]);
  });
  it("matches the original under-$3,000 row independently of all other conditions without approving anything", () => {
    const result = resolveSourceMatrix(
      { ...EMPTY_MATRIX, claimValue: "under" },
      new Set()
    );
    expect(result.rowIndex).toBe(0);
    expect(result.action).toBe(DECISION_ROWS[0][4]);
    expect(result.approval).toContain(
      "No supervisor approval confirmed locally"
    );
  });
  it("keeps unknown documentation distinct from confirmed missing documentation", () => {
    expect(
      resolveSourceMatrix({ ...base, documentation: "" }, confirmed).rowIndex
    ).toBeNull();
    expect(
      resolveSourceMatrix({ ...base, documentation: "missing" }, confirmed)
        .action
    ).toBe(DECISION_ROWS[1][4]);
  });
  it("holds if the all-present selection conflicts with actual local required checklist state", () => {
    const checked = new Set(confirmed);
    checked.delete(CHECKLIST_REQUIRED[5]);
    const result = resolveSourceMatrix(base, checked);
    expect(result.rowIndex).toBe(1);
    expect(result.information).toContain(
      "Written denial from the third-party carrier"
    );
    expect(result.contactSection).toBe("checklist");
  });
  it("requires unknown police-report status to be clarified, and requires a filed report without inventing a waiver", () => {
    expect(
      resolveSourceMatrix({ ...base, policeReport: "" }, confirmed).rowIndex
    ).toBeNull();
    const result = resolveSourceMatrix(
      { ...base, policeReport: "filed" },
      confirmed
    );
    expect(result.rowIndex).toBe(1);
    expect(result.information).toEqual([
      "Police report (required if one was filed)",
    ]);
    const withReport = new Set([...Array.from(confirmed), CHECKLIST_OBTAIN[0]]);
    expect(
      resolveSourceMatrix({ ...base, policeReport: "filed" }, withReport)
        .rowIndex
    ).toBe(3);
  });
  it("matches the supervisor roundtable row only for the exact original review/denied conditions", () => {
    expect(
      resolveSourceMatrix({ ...base, liability: "review" }, confirmed).action
    ).toBe(DECISION_ROWS[2][4]);
    expect(
      resolveSourceMatrix(
        { ...base, liability: "review", response: "continued" },
        confirmed
      ).rowIndex
    ).toBeNull();
  });
  it.each([
    ["denied", 3, "review"],
    ["continued", 4, "doi"],
    ["doi-unresolved", 5, "litigation"],
    ["notice-expired", 6, "attorneys"],
  ] as const)(
    "matches %s to exact source row %i and source information/contact destination",
    (response, rowIndex, contactSection) => {
      const result = resolveSourceMatrix({ ...base, response }, confirmed);
      expect(result.rowIndex).toBe(rowIndex);
      expect(result.action).toBe(DECISION_ROWS[rowIndex][4]);
      expect(result.contactSection).toBe(contactSection);
      expect(result.information).toContain(DECISION_ROWS[rowIndex][3]);
      expect(result.information).toContain(
        "Every escalation must be approved before it happens."
      );
      expect(result.approval).toContain(
        "No supervisor approval confirmed locally"
      );
    }
  );
  it.each(["", "not-defensible"] as const)(
    "does not infer defensible liability when status is %s",
    liability => {
      expect(
        resolveSourceMatrix({ ...base, liability }, confirmed).rowIndex
      ).toBeNull();
    }
  );
  it("low offers have separate factual workflow but no invented decision-matrix row", () => {
    const result = resolveSourceMatrix(
      { ...base, response: "low-offer" },
      confirmed
    );
    expect(result.rowIndex).toBeNull();
    expect(result.information[0]).toContain(
      "decision matrix has no low-offer row"
    );
    expect(result.contactSection).toBe("review");
  });
  it("reported approval is not treated as actual authorization or a changed source action", () => {
    const result = resolveSourceMatrix(
      { ...base, approval: "approved" },
      confirmed
    );
    expect(result.rowIndex).toBe(3);
    expect(result.approval).toContain(
      "verify recorded approval before any escalation"
    );
    expect(result.approval).toContain("does not approve an action");
  });
  it("matrix copy repeats the exact action, required information, local context and no-delivery disclaimer", () => {
    const conditions: MatrixConditions = {
      ...base,
      response: "notice-expired",
    };
    const notes = buildMatrixReview(
      { ...EMPTY_CONTEXT, market: "IL", claimReference: "SYNTHETIC-MATRIX" },
      conditions,
      confirmed
    );
    expect(notes).toContain("Source next action: Retain Counsel (Template 4)");
    expect(notes).toContain("Claim reference: SYNTHETIC-MATRIX");
    expect(notes).toContain("Third-party carrier: [Not provided]");
    expect(notes).toContain("Market: Illinois");
    expect(notes).toContain(
      "Nothing has been sent, filed, saved to a claim, or scheduled."
    );
    for (const attorney of ATTORNEYS)
      expect(notes).not.toContain(attorney.name);
  });
  it.each(SITUATIONS)(
    "copies $title source steps and full evidence checklist without invented customer letter bodies",
    situation => {
      const text = buildSituationChecklist(
        situation.id,
        new Set([CHECKLIST_REQUIRED[0]])
      );
      expect(text).toContain(situation.title);
      for (const step of situation.steps) expect(text).toContain(step);
      for (const item of CHECKLIST_REQUIRED) expect(text).toContain(item);
      expect(text).toContain(`[Confirmed locally] ${CHECKLIST_REQUIRED[0]}`);
      expect(text).toContain(`[Missing locally] ${CHECKLIST_REQUIRED[5]}`);
      expect(text).toContain(
        "Every escalation must be approved before it happens."
      );
      expect(text).toContain("Whip is not a member of ARB.");
    }
  );
});
