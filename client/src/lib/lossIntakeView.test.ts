import { describe, expect, it } from "vitest";
import {
  compareIntake,
  compareLossDate,
  DEFAULT_INTAKE_FILTERS,
  filterIntake,
  formatDate,
  formatMinutes,
  intakeEvidence,
  isTodayEastern,
  lossDateTimestamp,
  personalIntake,
  priorityFor,
  processorRecordWarnings,
  safeSlackLink,
  stageFor,
  type SharedClaim,
} from "./lossIntakeView";
const now = new Date("2026-12-02T17:00:00Z");
function claim(id: number, overrides: Partial<SharedClaim> = {}): SharedClaim {
  return {
    id,
    memberName: `Synthetic Member ${id}`,
    customerId: `TEST-${id}`,
    market: "Test Market",
    vinLastSix: "123456",
    reportedVinLastSix: "654321",
    vinCorrectionEvidence: null,
    memberPhone: null,
    preferredLanguage: null,
    dateOfLoss: "2026-11-01",
    postedAt: new Date("2026-12-01T16:00:00Z"),
    slackPermalink: null,
    sourceChannel: "claims",
    onSiteFlag: false,
    onSiteReason: null,
    inspectionScheduledAt: null,
    inspectionScheduleSource: null,
    firstContactAt: null,
    firstResponseBusinessMinutes: null,
    contactAttempts: 0,
    completedAt: null,
    templatePostedAt: null,
    factsOfLoss: null,
    preliminaryLiability: null,
    rideshareStatus: null,
    claimedByHandlerId: null,
    claimedByName: null,
    claimedAt: null,
    slaState: "within_sla",
    slaTargetBusinessMinutes: 240,
    ...overrides,
  };
}
describe("Loss Intake presentation rules", () => {
  it("preserves office, scheduled-today by time, breached oldest, then rest oldest", () => {
    const rows = [
      claim(6, {
        slaState: "at_risk",
        postedAt: new Date("2026-12-02T14:00:00Z"),
      }),
      claim(5, { postedAt: new Date("2026-11-01T14:00:00Z") }),
      claim(4, {
        slaState: "breached",
        postedAt: new Date("2026-12-01T14:00:00Z"),
      }),
      claim(3, {
        slaState: "breached",
        postedAt: new Date("2026-11-30T14:00:00Z"),
      }),
      claim(2, {
        inspectionScheduledAt: new Date("2026-12-02T19:00:00Z"),
        postedAt: new Date("2026-11-29T14:00:00Z"),
      }),
      claim(1, { inspectionScheduledAt: new Date("2026-12-02T15:00:00Z") }),
      claim(0, { onSiteFlag: true, slaTargetBusinessMinutes: 10 }),
    ];
    expect(
      rows.sort((a, b) => compareIntake(a, b, now)).map(row => row.id)
    ).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
  it("does not infer arrival from an inspection schedule or market", () => {
    expect(
      priorityFor(
        claim(1, { inspectionScheduledAt: new Date("2026-12-02T15:00:00Z") }),
        now
      )
    ).toEqual({ label: "Inspection today", order: 1 });
    expect(claim(1, { inspectionScheduledAt: now }).onSiteFlag).toBe(false);
    expect(
      priorityFor(
        claim(1, { inspectionScheduledAt: new Date("2026-12-03T15:00:00Z") }),
        now
      ).order
    ).toBe(3);
  });
  it("uses Eastern calendar days across midnight", () => {
    expect(isTodayEastern("2026-12-03T02:00:00Z", now)).toBe(true);
    expect(isTodayEastern("2026-12-03T05:00:00Z", now)).toBe(false);
  });
  it("searches original VIN and owner, trims text and resets independent filters", () => {
    const rows = [
      claim(1, { claimedByHandlerId: 6, claimedByName: "Ana Test" }),
      claim(2, {
        sourceChannel: "remote-markets",
        vinLastSix: "999999",
        reportedVinLastSix: null,
      }),
    ];
    expect(
      filterIntake(
        rows,
        { ...DEFAULT_INTAKE_FILTERS, search: " 654321 " },
        6,
        now
      ).map(row => row.id)
    ).toEqual([1]);
    expect(
      filterIntake(
        rows,
        { ...DEFAULT_INTAKE_FILTERS, search: "ANA TEST" },
        6,
        now
      ).map(row => row.id)
    ).toEqual([1]);
    expect(
      filterIntake(
        rows,
        { ...DEFAULT_INTAKE_FILTERS, owner: "mine" },
        6,
        now
      ).map(row => row.id)
    ).toEqual([1]);
    expect(
      filterIntake(
        rows,
        { ...DEFAULT_INTAKE_FILTERS, owner: "unclaimed" },
        6,
        now
      ).map(row => row.id)
    ).toEqual([2]);
    expect(filterIntake(rows, DEFAULT_INTAKE_FILTERS, 6, now)).toHaveLength(2);
  });
  it("scopes personal briefing by numeric owner, not names", () => {
    const rows = [
      claim(1, {
        claimedByHandlerId: 6,
        claimedByName: "Different Display Name",
      }),
      claim(2, { claimedByHandlerId: 4, claimedByName: "Ana Padilla" }),
      claim(3),
    ];
    expect(personalIntake(rows, 6).map(row => row.id)).toEqual([1]);
    expect(personalIntake(rows, null)).toEqual([]);
  });
  it("makes attempts without a successful contact understandable", () => {
    expect(stageFor(claim(1))).toBe("awaiting_outreach");
    expect(stageFor(claim(1, { contactAttempts: 1 }))).toBe("outreach_started");
    expect(stageFor(claim(1, { contactAttempts: 2 }))).toBe("contact_attempts");
    expect(stageFor(claim(1, { completedAt: now }))).toBe("complete");
  });
  it("never treats whitespace notes or ownership as readiness/completion", () => {
    expect(
      intakeEvidence(
        claim(1, {
          claimedByHandlerId: 6,
          factsOfLoss: "  ",
          preliminaryLiability: "\n",
        })
      ).every(item => !item.present)
    ).toBe(true);
    expect(
      intakeEvidence(
        claim(1, {
          factsOfLoss: "Synthetic fact",
          preliminaryLiability: "Synthetic note",
        })
      ).filter(item => item.present)
    ).toHaveLength(2);
  });
  it("formats minute rounding without a 1h 60m artifact", () => {
    expect(formatMinutes(119.8)).toBe("2h 0m");
    expect(formatMinutes(null)).toBe("Not recorded");
    expect(formatDate("invalid")).toBe("Not recorded");
    expect(formatDate(0)).not.toBe("Not recorded");
  });
  it("sorts valid date-only operational loss dates oldest and unknown dates last", () => {
    const rows = [
      { id: 3, dateOfLoss: "garbage", postedAt: now },
      { id: 2, dateOfLoss: "12/01/2026", postedAt: now },
      { id: 1, dateOfLoss: "2026-11-01", postedAt: now },
    ];
    expect(rows.sort(compareLossDate).map(row => row.id)).toEqual([1, 2, 3]);
    expect(lossDateTimestamp("02/30/2026")).toBe(Infinity);
    expect(lossDateTimestamp(null)).toBe(Infinity);
  });
  it("requires claim number / not-a-claim reason and never asserts eligibility", () => {
    expect(
      processorRecordWarnings({
        processorStatus: "filed",
        processorClaimNumber: " ",
        processorNotAClaimReason: null,
        vinLastSix: "123456",
      }).join(" ")
    ).toContain("required claim number");
    expect(
      processorRecordWarnings({
        processorStatus: "not_a_claim",
        processorClaimNumber: null,
        processorNotAClaimReason: "",
        vinLastSix: "12",
      }).join(" ")
    ).toContain("required reason");
    expect(
      processorRecordWarnings({
        processorStatus: "filed",
        processorClaimNumber: "TEST-CLAIM",
        processorNotAClaimReason: null,
        vinLastSix: "123456",
      })
    ).toEqual([
      "Eligibility not verified: the current API does not expose the any-row, six-digit VIN Tracker check.",
    ]);
  });
  it("permits only HTTPS Slack source links, without executable schemes", () => {
    expect(
      safeSlackLink("https://synthetic.slack.com/archives/TEST/p123")
    ).toBeTruthy();
    for (const value of [
      "javascript:alert(1)",
      "https://slack.com.evil.test",
      "http://slack.com/",
      "tel:5550100",
      "https://example.com",
      null,
    ])
      expect(safeSlackLink(value)).toBeNull();
  });
});
