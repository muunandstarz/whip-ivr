import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("./db", () => ({ getDb: mocks.getDb }));
import {
  deriveCallPerformanceDashboard,
  getCallPerformanceDashboard,
  normalizePerformanceAgent,
  performanceDateWindow,
} from "./callPerformance";
import {
  deriveClaimsDeskSnapshot,
  type ClaimsDeskEvidence,
  type MetricCall,
} from "./claimsDeskMetrics";

const now = new Date("2026-12-08T18:00:00Z");
const roster = [
  { id: 1, name: "Geovanni Cabrera", aircallUserId: 10, active: true },
  { id: 2, name: "Giovanni Cabrera", aircallUserId: 10, active: true },
  { id: 3, name: "Daryl Ochate", aircallUserId: 30, active: true },
  { id: 4, name: "D'emily Flores", aircallUserId: 40, active: true },
  { id: 5, name: "Demily Flores", aircallUserId: 40, active: true },
];
function call(id: number, overrides: Partial<MetricCall> = {}): MetricCall {
  return {
    id,
    aircallCallId: String(id),
    direction: "inbound",
    status: "answered",
    startedAt: new Date("2026-12-08T15:00:00Z"),
    endedAt: new Date("2026-12-08T15:01:00Z"),
    handlerId: null,
    agentId: null,
    agentName: "Daryl Ochate",
    durationSeconds: 60,
    intakeRecordId: null,
    hasVoicemail: false,
    callerName: null,
    callerPhone: null,
    callerOrg: null,
    callerType: null,
    callSummary: null,
    callSource: null,
    ...overrides,
  };
}
function evidence(calls: MetricCall[] = []): ClaimsDeskEvidence {
  return { handlers: roster, calls, intakes: [], callbacks: [] };
}
const mixed = () =>
  evidence([
    call(1),
    call(2, { status: "missed", agentName: null }),
    call(3, { status: "voicemail", agentName: null }),
    call(4, { status: "abandoned", agentName: "Outside roster" }),
    call(5, { direction: "outbound" }),
    call(6, { agentName: "Outside roster" }),
    call(7, { agentName: null, startedAt: new Date("2026-12-08T03:00:00Z") }),
  ]);
beforeEach(() => vi.resetAllMocks());

describe("Retained call performance canonical inbound definitions", () => {
  it("uses inbound answered / inbound received and keeps outbound volume separate", () => {
    const dashboard = deriveCallPerformanceDashboard(
      mixed(),
      "month",
      "2026-12",
      now
    );
    expect(dashboard.totals).toMatchObject({
      total: 7,
      inbound: 6,
      outbound: 1,
      answered: 3,
      inboundAnswered: 3,
      inboundReceived: 6,
      answerRate: 50,
      nonAnsweredInbound: 3,
      missed: 1,
      voicemail: 1,
    });
    expect(dashboard.totals.businessHoursReceived).toBe(5);
    expect(dashboard.totals.businessHoursAnswered).toBe(2);
    expect(dashboard.totals.businessHoursAnswerRate).toBe(40);
    expect(dashboard.teams[0].answered).toBe(1);
  });
  it("includes unassigned queue calls and other captured agents, with exact reconciliation", () => {
    const dashboard = deriveCallPerformanceDashboard(
      mixed(),
      "month",
      "2026-12",
      now
    );
    expect(dashboard.unassigned).toMatchObject({
      total: 3,
      inbound: 3,
      answered: 1,
    });
    expect(dashboard.other).toMatchObject({
      total: 2,
      inbound: 2,
      answered: 1,
    });
    const named = dashboard.reconciliation.namedRoster;
    for (const key of [
      "total",
      "inbound",
      "outbound",
      "answered",
      "nonAnsweredInbound",
    ] as const) {
      expect(
        named[key] + dashboard.unassigned[key] + dashboard.other[key]
      ).toBe(dashboard.totals[key]);
    }
    expect(dashboard.agents).toHaveLength(13);
    expect(
      dashboard.agents.some(agent => agent.agent === "Outside roster")
    ).toBe(false);
    expect(dashboard.monthlyTrend[0].total).toBe(7);
    expect(dashboard.monthlyTrend[0].answerRate).toBe(50);
  });
  it("matches the canonical snapshot across duplicates, missing agents and nonanswered outcomes", () => {
    const data = mixed();
    data.calls.push(
      call(8, {
        aircallCallId: "2",
        status: "missed",
        agentName: null,
        endedAt: null,
      })
    );
    data.calls.push(
      call(9, { aircallCallId: "1", status: "answered", durationSeconds: 120 })
    );
    const dashboard = deriveCallPerformanceDashboard(
      data,
      "month",
      "2026-12",
      now
    );
    const snapshot = deriveClaimsDeskSnapshot(
      data,
      { period: "month", month: "2026-12", selection: "inbound", limit: 100 },
      now,
      { kind: "all", handlerId: null, handlerName: null, sourceHandlerIds: [] }
    );
    expect(dashboard.totals.inbound).toBe(snapshot.records.total);
    expect(dashboard.totals.answered).toBe(snapshot.cards.answered.count);
    expect(dashboard.reconciliation.duplicateCallsCollapsed).toBe(2);
    expect(dashboard.totals.total).toBe(7);
    const answered = deriveClaimsDeskSnapshot(
      data,
      { period: "month", selection: "answered" },
      now,
      { kind: "all", handlerId: null, handlerName: null, sourceHandlerIds: [] }
    );
    expect(dashboard.totals.answerRate).toBe(
      Math.round((answered.records.total * 1000) / snapshot.records.total) / 10
    );
  });
  it("returns unavailable rather than an invented rate when there are no inbound calls", () => {
    const dashboard = deriveCallPerformanceDashboard(
      evidence([call(1, { direction: "outbound" })]),
      "month",
      "2026-12",
      now
    );
    expect(dashboard.totals).toMatchObject({
      total: 1,
      outbound: 1,
      inbound: 0,
      answered: 0,
      answerRate: null,
      businessHoursAnswerRate: null,
    });
  });
  it("uses the same one-decimal rate precision as the canonical backend", () => {
    const dashboard = deriveCallPerformanceDashboard(
      evidence([
        call(1),
        call(2, { status: "missed" }),
        call(3, { status: "transferred" }),
      ]),
      "month",
      "2026-12",
      now
    );
    expect(dashboard.totals.answerRate).toBe(33.3);
    expect(dashboard.totals.nonAnsweredInbound).toBe(2);
  });
  it("keeps team and individual offered-call rates unavailable even when every attributed call was answered", () => {
    const dashboard = deriveCallPerformanceDashboard(
      evidence([call(1)]),
      "month",
      "2026-12",
      now
    );
    for (const row of [
      ...dashboard.agents,
      ...dashboard.teams,
      ...dashboard.monthlyTrend[0].agentTotals,
    ]) {
      expect(row).toMatchObject({
        answerRate: null,
        answerRateAvailable: false,
        offeredCalls: null,
        denominatorStatus: "unavailable",
      });
      expect(row.denominatorReason).toContain("not offered-call evidence");
    }
    expect(dashboard.agents[0].answerRateChange).toBeNull();
    expect(dashboard.totals.answerRate).toBe(100); // Valid global one-of-one, never individual.
  });
  it("merges Giovanni/Geovanni history and retains weighted duration and recorded direction volumes", () => {
    const dashboard = deriveCallPerformanceDashboard(
      evidence([
        call(1, { agentName: "Geovanni Cabrera", durationSeconds: 60 }),
        call(2, { agentName: "Giovanni Cabrera", durationSeconds: 120 }),
        call(3, {
          agentName: null,
          agentId: 10,
          direction: "outbound",
          durationSeconds: 180,
        }),
      ]),
      "month",
      "2026-12",
      now
    );
    const giovanni = dashboard.agents.filter(agent =>
      /cabrera/i.test(agent.agent)
    );
    expect(giovanni).toHaveLength(1);
    expect(giovanni[0]).toMatchObject({
      agent: "Giovanni Cabrera",
      total: 3,
      inbound: 2,
      outbound: 1,
      answered: 2,
      averageDurationSeconds: 120,
      answerRate: null,
    });
    expect(dashboard.teams.find(team => team.name === "Liability")?.total).toBe(
      3
    );
    expect(dashboard.totals.averageDurationSeconds).toBe(120);
  });
  it("does not merge the unconfirmed D’emily/Demily identities or expand the configured roster", () => {
    const dashboard = deriveCallPerformanceDashboard(
      evidence([
        call(1, { agentName: "D'emily Flores" }),
        call(2, { agentName: "Demily Flores" }),
      ]),
      "month",
      "2026-12",
      now
    );
    expect(normalizePerformanceAgent("D'emily Flores")).not.toBe(
      normalizePerformanceAgent("Demily Flores")
    );
    expect(dashboard.other.total).toBe(2);
    expect(
      dashboard.limitations.some(
        item => item.code === "identity_confirmation_required"
      )
    ).toBe(true);
  });
});

describe("Eastern period windows, comparisons and historical trends", () => {
  it.each([1, 2, 3])(
    "suppresses month changes on Eastern day %i without dropping current volume",
    day => {
      const dashboard = deriveCallPerformanceDashboard(
        evidence([
          call(1, { startedAt: new Date(`2026-12-0${day}T15:00:00Z`) }),
        ]),
        "month",
        "2026-12",
        new Date(`2026-12-0${day}T18:00:00Z`)
      );
      expect(dashboard.comparison).toMatchObject({
        available: false,
        reason: "Not enough data yet",
        current: null,
        previous: null,
        answerRateChange: null,
      });
      expect(dashboard.totals.total).toBe(1);
      expect(dashboard.totals.volumeChange).toBeNull();
      expect(dashboard.teams.every(team => team.volumeChange === null)).toBe(
        true
      );
      expect(dashboard.agents.every(agent => agent.totalChange === null)).toBe(
        true
      );
    }
  );
  it("uses Eastern date instead of UTC when choosing the current month and suppressing day three", () => {
    const dashboard = deriveCallPerformanceDashboard(
      evidence(),
      "month",
      undefined,
      new Date("2026-12-01T03:00:00Z")
    );
    expect(dashboard.selectedMonth).toBe("2026-11");
    expect(dashboard.comparison.available).toBe(true);
    expect(
      performanceDateWindow("month", new Date("2026-12-04T03:00:00Z"))
        .comparison.reason
    ).toBe("Not enough data yet");
  });
  it.each([
    "2026-03-31T18:00:00Z",
    "2026-11-20T18:00:00Z",
    "2026-12-08T18:00:00Z",
  ])(
    "compares exactly equal elapsed durations across DST and shorter months at %s",
    date => {
      const window = performanceDateWindow("month", new Date(date));
      expect(window.comparison.available).toBe(true);
      expect(
        window.comparison.currentEnd.getTime() -
          window.comparison.currentStart!.getTime()
      ).toBe(
        window.comparison.previousEnd!.getTime() -
          window.comparison.previousStart!.getTime()
      );
      expect(window.comparison.previousEnd! <= window.start!).toBe(true);
    }
  );
  it("retains full selected-month totals but computes changes from the clamped comparison cohort", () => {
    const dashboard = deriveCallPerformanceDashboard(
      evidence([
        call(1, { startedAt: new Date("2026-03-02T16:00:00Z") }),
        call(2, { startedAt: new Date("2026-03-31T16:00:00Z") }),
        call(3, { startedAt: new Date("2026-02-02T16:00:00Z") }),
      ]),
      "month",
      "2026-03",
      new Date("2026-04-12T18:00:00Z")
    );
    expect(dashboard.totals).toMatchObject({
      total: 2,
      comparisonCurrentTotal: 1,
      previousTotal: 1,
      volumeChange: 0,
    });
    expect(
      dashboard.agents.find(agent => agent.agent === "Daryl Ochate")
    ).toMatchObject({
      total: 2,
      comparisonCurrentTotal: 1,
      previousTotal: 1,
      totalChange: 0,
    });
    expect(dashboard.comparison.current?.total).toBe(1);
    expect(
      dashboard.comparison.currentEnd < new Date("2026-04-01T04:00:00Z")
    ).toBe(true);
  });
  it("does not compare a partial December against all of November", () => {
    const dashboard = deriveCallPerformanceDashboard(
      evidence([
        call(1, { startedAt: new Date("2026-12-02T15:00:00Z") }),
        call(2, { startedAt: new Date("2026-11-02T15:00:00Z") }),
        call(3, { startedAt: new Date("2026-11-20T15:00:00Z") }),
      ]),
      "month",
      "2026-12",
      now
    );
    expect(dashboard.totals.previousTotal).toBe(1);
    expect(dashboard.totals.volumeChange).toBe(0);
  });
  it("groups Eastern month boundaries rather than UTC dates, retaining unassigned-only months", () => {
    const dashboard = deriveCallPerformanceDashboard(
      evidence([
        call(1, {
          agentName: null,
          startedAt: new Date("2026-12-01T04:59:59Z"),
        }),
        call(2, {
          agentName: null,
          startedAt: new Date("2026-12-01T05:00:00Z"),
        }),
        call(3, {
          agentName: null,
          startedAt: new Date("2026-07-01T03:59:59Z"),
        }),
        call(4, {
          agentName: null,
          startedAt: new Date("2026-07-01T04:00:00Z"),
        }),
      ]),
      "all",
      undefined,
      now
    );
    expect(dashboard.availableMonths).toEqual([
      "2026-06",
      "2026-07",
      "2026-11",
      "2026-12",
    ]);
    expect(dashboard.monthlyTrend.every(row => row.total === 1)).toBe(true);
    expect(dashboard.totals.total).toBe(4);
  });
  it("makes all-time/future-month comparison unavailable and excludes future captured dates", () => {
    const data = evidence([
      call(1),
      call(2, { startedAt: new Date("2027-01-01T15:00:00Z") }),
    ]);
    const all = deriveCallPerformanceDashboard(data, "all", undefined, now);
    expect(all.comparison.available).toBe(false);
    expect(all.totals.volumeChange).toBeNull();
    expect(all.totals.total).toBe(1);
    const future = deriveCallPerformanceDashboard(
      data,
      "month",
      "2027-01",
      now
    );
    expect(future.comparison).toMatchObject({
      available: false,
      reason: "No elapsed period yet",
    });
    expect(future.totals.total).toBe(0);
  });
  it.each(["30d", "90d"] as const)(
    "retains %s rolling filters and equal-duration previous windows",
    period => {
      const window = performanceDateWindow(period, now);
      const data = evidence([
        call(1, { startedAt: new Date(window.start!.getTime() + 1) }),
        call(2, {
          startedAt: new Date(window.comparison.previousStart!.getTime() + 1),
        }),
        call(3, {
          startedAt: new Date(window.comparison.previousStart!.getTime() - 1),
        }),
      ]);
      const dashboard = deriveCallPerformanceDashboard(
        data,
        period,
        undefined,
        now
      );
      expect(dashboard.totals).toMatchObject({
        total: 1,
        previousTotal: 1,
        volumeChange: 0,
      });
      expect(window.end.getTime() - window.start!.getTime()).toBe(
        window.comparison.previousEnd!.getTime() -
          window.comparison.previousStart!.getTime()
      );
    }
  );
  it("applies DST-safe business hours and excludes weekends and the 18:00 boundary", () => {
    const dashboard = deriveCallPerformanceDashboard(
      evidence([
        call(1, { startedAt: new Date("2026-07-06T13:00:00Z") }), // Mon 09 EDT
        call(2, { startedAt: new Date("2026-07-06T22:00:00Z") }), // Mon 18 EDT
        call(3, {
          startedAt: new Date("2026-12-07T14:00:00Z"),
          status: "missed",
        }), // Mon 09 EST
        call(4, { startedAt: new Date("2026-12-05T16:00:00Z") }), // Saturday
      ]),
      "all",
      undefined,
      now
    );
    expect(dashboard.totals).toMatchObject({
      businessHoursReceived: 2,
      businessHoursAnswered: 1,
      businessHoursAnswerRate: 50,
      inbound: 4,
      answered: 3,
      answerRate: 75,
    });
  });
});

describe("Retained dashboard SELECT-only collection", () => {
  it("collects minimal call identity/duration and roster columns in a consistent read-only code path", async () => {
    const from = vi
      .fn()
      .mockResolvedValueOnce(roster)
      .mockResolvedValueOnce(mixed().calls);
    const select = vi.fn(() => ({ from }));
    const transaction = vi.fn(async (callback: (tx: any) => Promise<any>) =>
      callback({ select })
    );
    mocks.getDb.mockResolvedValue({ transaction });
    const dashboard = await getCallPerformanceDashboard(
      "month",
      "2026-12",
      now
    );
    expect(dashboard.totals.total).toBe(7);
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: "repeatable read",
      withConsistentSnapshot: true,
    });
    expect(select).toHaveBeenCalledTimes(2);
    expect(Object.keys(select.mock.calls[1][0])).not.toEqual(
      expect.arrayContaining(["transcript", "callerPhone", "callSummary"])
    );
  });
  it("reports database unavailability rather than synthesizing empty success", async () => {
    mocks.getDb.mockResolvedValue(null);
    await expect(getCallPerformanceDashboard("all")).rejects.toThrow(
      "Database unavailable"
    );
  });
});

// The exact evidence endpoint must reconcile to the cards, including outbound,
// aliases, deduplication and identical equal-time boundaries.
describe("Exact retained call cohorts and all-period leadership controls", () => {
  it.each([
    "today",
    "week",
    "q1",
    "q2",
    "q3",
    "q4",
    "h1",
    "h2",
    "ytd",
    "month",
    "30d",
    "90d",
    "all",
  ] as const)(
    "reconciles %s selected and equal-time cohort totals without fabricated windows",
    async period => {
      const { deriveCallPerformanceRecords } = await import(
        "./callPerformance"
      );
      const source = mixed();
      const dashboard = deriveCallPerformanceDashboard(
        source,
        period,
        "2026-12",
        now,
        2026
      );
      const records = (
        selection: "calls" | "answered" | "unanswered" | "business_inbound",
        cohort:
          | "selected"
          | "comparison_current"
          | "comparison_previous" = "selected"
      ) =>
        deriveCallPerformanceRecords(
          source,
          { period, month: "2026-12", year: 2026, selection, cohort },
          now
        );
      expect(records("calls").total).toBe(dashboard.totals.total);
      expect(records("answered").total).toBe(dashboard.totals.answered);
      expect(records("unanswered").total).toBe(
        dashboard.totals.nonAnsweredInbound
      );
      expect(records("business_inbound").total).toBe(
        dashboard.totals.businessHoursReceived
      );
      if (dashboard.comparison.available) {
        expect(records("calls", "comparison_current").total).toBe(
          dashboard.totals.comparisonCurrentTotal
        );
        expect(records("calls", "comparison_previous").total).toBe(
          dashboard.totals.previousTotal
        );
      } else expect(records("calls", "comparison_previous").total).toBe(0);
    }
  );
  it("matches exact team and confirmed Giovanni aliases; outbound stays separate from answered", async () => {
    const { deriveCallPerformanceRecords } = await import("./callPerformance");
    const source = evidence([
      call(1, { agentName: "Geovanni Cabrera" }),
      call(2, { agentName: "Giovanni Cabrera", direction: "outbound" }),
      call(3),
    ]);
    expect(
      deriveCallPerformanceRecords(
        source,
        { period: "all", team: "Liability", handler: "Giovanni Cabrera" },
        now
      ).total
    ).toBe(2);
    expect(
      deriveCallPerformanceRecords(
        source,
        {
          period: "all",
          team: "Liability",
          handler: "Giovanni Cabrera",
          selection: "answered",
        },
        now
      ).total
    ).toBe(1);
    expect(
      deriveCallPerformanceRecords(
        source,
        { period: "all", team: "Processors", offset: 0, limit: 1 },
        now
      ).rows[0].callHistoryId
    ).toBe(3);
  });
});
