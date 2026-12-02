import { describe, expect, it } from "vitest";
import {
  claimsDeskPeriod,
  deriveClaimsDeskSnapshot,
  easternDate,
  resolveClaimsDeskScope,
  type ClaimsDeskEvidence,
} from "./claimsDeskMetrics";
import {
  claimsDeskReceivedTimeWindow,
  claimsDeskWaitBucket,
  verifiedClaimsDeskWait,
} from "./claimsDeskPerformance";
import { claimsDeskSnapshotInputSchema } from "./routers/claimsDesk";
import {
  performanceFixtureNow as now,
  performanceFixtureScope as all,
  performanceSyntheticEvidence as evidence,
  syntheticPerformanceCall as call,
} from "./claimsDeskPerformance.fixture";
import type { ClaimsDeskSnapshotInput } from "../shared/claimsDeskMetrics";

const snapshot = (
  input: ClaimsDeskSnapshotInput = {},
  data = evidence,
  clock = now
) =>
  deriveClaimsDeskSnapshot(
    data,
    {
      period: "h2",
      year: 2026,
      selection: "inbound_missed",
      limit: 100,
      ...input,
    },
    clock,
    all
  );
const elapsed = (a: Date | null, b: Date | null) =>
  a && b ? b.getTime() - a.getTime() : null;
const empty: ClaimsDeskEvidence = { ...evidence, calls: [] };

describe("Eastern calendar period boundaries and legacy preservation", () => {
  it.each([
    ["q1", "2024-01-01T05:00:00.000Z", "2024-04-01T04:00:00.000Z"],
    ["q2", "2024-04-01T04:00:00.000Z", "2024-07-01T04:00:00.000Z"],
    ["q3", "2024-07-01T04:00:00.000Z", "2024-10-01T04:00:00.000Z"],
    ["q4", "2024-10-01T04:00:00.000Z", "2025-01-01T05:00:00.000Z"],
    ["h1", "2024-01-01T05:00:00.000Z", "2024-07-01T04:00:00.000Z"],
    ["h2", "2024-07-01T04:00:00.000Z", "2025-01-01T05:00:00.000Z"],
  ] as const)(
    "resolves %s leap-year boundaries and DST offsets",
    (period, start, end) => {
      const p = claimsDeskPeriod(
        { period, year: 2024 },
        new Date("2025-02-01T18:00:00Z")
      );
      expect(p.start?.toISOString()).toBe(start);
      expect(p.end.toISOString()).toBe(end);
      expect(p.partial).toBe(false);
      expect(elapsed(p.comparison.currentStart, p.comparison.currentEnd)).toBe(
        elapsed(p.comparison.previousStart, p.comparison.previousEnd)
      );
    }
  );
  it("defaults omitted year to Eastern year, including UTC next-year edge", () => {
    const p = claimsDeskPeriod(
      { period: "q1" },
      new Date("2027-01-01T02:00:00Z")
    );
    expect(p.start?.toISOString()).toBe("2026-01-01T05:00:00.000Z");
    expect(p.label).toContain("2026");
  });
  it("uses now-year for today/week/rolling instead of silently changing their YTD summary", () => {
    for (const period of ["today", "week", "7d", "30d", "all"] as const) {
      const p = snapshot({ period, year: 2024 }).performance!;
      expect(p.ytdProgress.year).toBe(2026);
      expect(p.calendarPeriods[0].label).toContain("2026");
    }
  });
  it.each([
    ["2026-03-08T19:00:00Z", "2026-03-02T05:00:00.000Z"],
    ["2026-03-09T04:30:00Z", "2026-03-09T04:00:00.000Z"],
    ["2026-11-01T22:00:00Z", "2026-10-26T04:00:00.000Z"],
  ])("week starts Monday in Eastern across DST at %s", (clock, expected) => {
    const p = claimsDeskPeriod({ period: "week" }, new Date(clock));
    expect(p.start?.toISOString()).toBe(expected);
    expect(elapsed(p.comparison.currentStart, p.comparison.currentEnd)).toBe(
      elapsed(p.comparison.previousStart, p.comparison.previousEnd)
    );
    expect(p.comparison.previousEnd! <= p.start!).toBe(true);
  });
  it("does not spill Today comparison into Monday after prior DST-short Sunday", () => {
    const p = claimsDeskPeriod(
      { period: "today" },
      new Date("2026-03-16T03:30:00Z")
    );
    expect(p.start?.toISOString()).toBe("2026-03-15T04:00:00.000Z");
    expect(p.comparison.previousEnd! <= easternDate("2026-03-09")).toBe(true);
    expect(elapsed(p.comparison.currentStart, p.comparison.currentEnd)).toBe(
      elapsed(p.comparison.previousStart, p.comparison.previousEnd)
    );
  });
  it("keeps rolling contracts as exact 7/30 real-day windows", () => {
    for (const [period, days] of [
      ["7d", 7],
      ["30d", 30],
    ] as const) {
      const p = claimsDeskPeriod({ period }, now);
      expect(elapsed(p.start, p.end)).toBe(days * 86_400_000);
      expect(elapsed(p.comparison.currentStart, p.comparison.currentEnd)).toBe(
        elapsed(p.comparison.previousStart, p.comparison.previousEnd)
      );
    }
  });
  it("retains explicit month and supports year-only month without ambiguous conflict", () => {
    expect(
      claimsDeskPeriod(
        { period: "month", month: "2024-02" },
        now
      ).end.toISOString()
    ).toBe("2024-03-01T05:00:00.000Z");
    expect(claimsDeskPeriod({ period: "month", year: 2024 }, now).label).toBe(
      "2024-08"
    );
    expect(() =>
      claimsDeskPeriod({ period: "month", year: 2024, month: "2025-01" }, now)
    ).toThrow();
    expect(
      claimsDeskSnapshotInputSchema.safeParse({ year: 2024, month: "2025-01" })
        .success
    ).toBe(false);
  });
  it.each([
    { year: 2026.5 },
    { year: 0 },
    { year: 9999 },
    { period: "quarter" },
    { waitBucket: "duration" },
  ])("rejects invalid additive input %o", input => {
    expect(claimsDeskSnapshotInputSchema.safeParse(input).success).toBe(false);
  });
  it.each([
    "today",
    "week",
    "month",
    "q1",
    "q2",
    "q3",
    "q4",
    "h1",
    "h2",
    "ytd",
    "7d",
    "30d",
    "all",
  ])("accepts period %s while preserving defaults", period => {
    expect(claimsDeskSnapshotInputSchema.safeParse({ period }).success).toBe(
      true
    );
    expect(claimsDeskSnapshotInputSchema.parse(undefined).selection).toBe(
      "overdue"
    );
  });
});

describe("Truthful retained counts and period comparisons", () => {
  it("makes future quarters/year null instead of observed zero", () => {
    for (const input of [
      { period: "q4", year: 2026 },
      { period: "ytd", year: 2027 },
    ] as const) {
      const performance = snapshot(input).performance!;
      expect(performance.selected.status).toBe("future");
      expect(performance.selected.inboundReceived).toBeNull();
      expect(performance.selected.answerRate).toBeNull();
      expect(performance.comparison.available).toBe(false);
      expect(performance.comparison.receivedChange).toBeNull();
      expect(performance.selected.end >= performance.selected.start!).toBe(
        true
      );
      expect(performance.selected.elapsedSeconds).toBe(0);
    }
  });
  it("missing history is no_records and null, not a complete zero denominator", () => {
    const p = snapshot({}, empty).performance!;
    expect(p.selected.status).toBe("no_records");
    expect(p.selected.inboundReceived).toBeNull();
    expect(p.comparison.available).toBe(false);
    expect(p.comparison.receivedChange).toBeNull();
    expect(p.selected.coverage).toBe("unverified");
  });
  it("preserves observed zero answered/unanswered within a nonempty retained denominator", () => {
    const p = snapshot(
      {},
      { ...empty, calls: [call(1, "2026-07-06T14:00:00Z", "missed")] }
    ).performance!;
    expect(p.selected.inboundReceived).toBe(1);
    expect(p.selected.inboundAnswered).toBe(0);
    expect(p.selected.answerRate).toBe(0);
  });
  it("H2 vs H1 uses equal observed elapsed duration, not unequal full-half totals", () => {
    const p = snapshot().performance!;
    const comp = p.halfYearComparison;
    expect(comp.label).toContain("H2 vs H1");
    expect(comp.available).toBe(true);
    expect(elapsed(comp.current.start, comp.current.end)).toBe(
      elapsed(comp.previous!.start, comp.previous!.end)
    );
    expect(comp.current.partial).toBe(true);
    expect(p.calendarPeriods.find(w => w.key === "h1")!.partial).toBe(false);
    expect(p.calendarPeriods.find(w => w.key === "h2")!.partial).toBe(true);
    expect(
      p.calendarPeriods.find(w => w.key === "h1")!.elapsedSeconds
    ).not.toBe(p.calendarPeriods.find(w => w.key === "h2")!.elapsedSeconds);
    expect(comp.receivedChange).toBe(
      comp.current.inboundReceived! - comp.previous!.inboundReceived!
    );
    expect(comp.answerRateChangePoints).toBeCloseTo(
      comp.current.answerRate! - comp.previous!.answerRate!,
      1
    );
  });
  it("clamps completed unequal halves, including DST/leap years, with explicit truncation", () => {
    const p = snapshot({ year: 2024 }, empty, new Date("2025-01-02T18:00:00Z"))
      .performance!.halfYearComparison;
    expect(elapsed(p.current.start, p.current.end)).toBe(
      elapsed(p.previous!.start, p.previous!.end)
    );
    expect(p.current.end < p.current.scheduledEnd).toBe(true);
    expect(p.current.partial).toBe(true);
    expect(p.available).toBe(false);
  });
  it("YTD progress is calendar elapsed not a fake target; future months are null", () => {
    const p = snapshot().performance!.ytdProgress;
    expect(p.daysInYear).toBe(365);
    expect(p.calendarElapsedPercent).toBeGreaterThan(50);
    expect(p.calendarElapsedPercent).toBeLessThan(100);
    expect(p.targetStatus).toBe("not_configured");
    expect(p.comparison.available).toBe(true);
    expect(elapsed(p.comparison.current.start, p.comparison.current.end)).toBe(
      elapsed(p.comparison.previous!.start, p.comparison.previous!.end)
    );
    expect(p.months.find(w => w.label === "2026-09")!.status).toBe("future");
    expect(
      p.months.find(w => w.label === "2026-09")!.inboundReceived
    ).toBeNull();
    expect(p.months.find(w => w.label === "2026-03")!.status).toBe(
      "no_records"
    );
  });
  it.each([
    [2024, 366, "2025-01-02T00:00:00Z", 100],
    [2027, 365, "2026-08-10T18:00:00Z", 0],
  ] as const)(
    "reports %i year progress with %i days",
    (year, days, clock, percent) => {
      const p = snapshot({ year }, empty, new Date(clock)).performance!
        .ytdProgress;
      expect(p.daysInYear).toBe(days);
      expect(p.calendarElapsedPercent).toBe(percent);
    }
  );
  it("leap YTD current and prior comparison durations remain equal", () => {
    const p = snapshot(
      { period: "ytd", year: 2024 },
      empty,
      new Date("2024-03-01T18:00:00Z")
    ).performance!.comparison;
    expect(elapsed(p.current.start, p.current.end)).toBe(
      elapsed(p.previous!.start, p.previous!.end)
    );
    expect(p.previous!.end <= easternDate("2024-01-01")).toBe(true);
  });
  it("today and Home-style cards stay independent of selected performance period", () => {
    const current = new Date("2026-07-07T23:00:00Z");
    const a = snapshot({ period: "q1" }, evidence, current);
    const b = snapshot({ period: "h2" }, evidence, current);
    expect(a.today).toEqual(b.today);
    expect(a.cards.answered.comparison).toEqual(b.cards.answered.comparison);
    expect(a.performance!.selected.inboundReceived).not.toBe(
      b.performance!.selected.inboundReceived
    );
    expect(a.cards.answered.count).toBe(
      a.performance!.selected.inboundAnswered
    );
  });
});

describe("Disjoint unanswered cohorts, waits and exact records", () => {
  it("reconciles selected-period inbound to answered plus ALL nonanswered statuses", () => {
    const s = snapshot(),
      p = s.performance!;
    expect(p.selected.inboundReceived).toBe(
      p.selected.inboundAnswered! + p.unanswered.total
    );
    expect(p.unanswered.total).toBe(s.missedBreakdown!.total);
    expect(p.unanswered.total).toBe(s.records.total);
    expect(p.unanswered.byTimeWindow.reduce((n, r) => n + r.count, 0)).toBe(
      p.unanswered.total
    );
    expect(p.unanswered.byOutcome.reduce((n, r) => n + r.count, 0)).toBe(
      p.unanswered.total
    );
    expect(p.unanswered.byOutcome.map(r => r.status)).toEqual([
      "abandoned",
      "missed",
      "transferred",
      "voicemail",
    ]);
    expect(p.unanswered.abandonedWait.totalAbandoned).toBeLessThan(
      p.unanswered.total
    );
  });
  it("each time/outcome/bucket selection opens precisely the counted records", () => {
    const p = snapshot().performance!;
    for (const group of [
      ...p.unanswered.byTimeWindow,
      ...p.unanswered.byOutcome,
      ...p.unanswered.abandonedWait.buckets,
    ]) {
      const selected = snapshot(group.selection);
      expect(selected.records.total).toBe(group.count);
      expect(selected.records.rows.length).toBe(group.count);
    }
  });
  it("preserves call outcome when linked intake status differs", () => {
    const data: ClaimsDeskEvidence = {
      ...empty,
      calls: [call(1, "2026-07-07T13:00:00Z", "abandoned")],
      intakes: [
        {
          id: 1,
          aircallCallId: "synthetic-1",
          createdAt: new Date("2026-07-07T13:05:00Z"),
          handlerId: 1,
          handlerName: "Synthetic Handler A",
          status: "closed",
          source: "voicemail",
          routingMethod: "ivr",
          labels: "[]",
          callbackAt: null,
          hasLocalNote: false,
          callerName: null,
          callerPhone: null,
          callerOrg: null,
          callerType: null,
          message: null,
        },
      ],
    };
    const s = snapshot({}, data);
    expect(s.records.rows[0].status).toBe("closed");
    expect(s.records.rows[0].callStatus).toBe("abandoned");
    expect(s.performance!.unanswered.abandonedWait.totalAbandoned).toBe(1);
  });
  it("wait median uses only verified positive waits and unknown is outside known denominator", () => {
    const a = snapshot().performance!.unanswered.abandonedWait;
    expect(a.status).toBe("partial");
    expect(a.totalAbandoned).toBe(5);
    expect(a.knownWaitCount).toBe(3);
    expect(a.unknownWaitCount).toBe(2);
    expect(a.medianSeconds).toBe(45);
    expect(a.buckets.reduce((n, r) => n + r.count, 0)).toBe(a.totalAbandoned);
    expect(a.buckets.find(r => r.key === "unknown")!.percentOfKnown).toBeNull();
    expect(a.buckets.find(r => r.key === "under_15s")!.percentOfKnown).toBe(
      33.3
    );
    const rows = snapshot({ callStatus: "abandoned", waitBucket: "unknown" })
      .records.rows;
    expect(rows.map(r => r.aircallCallId).sort()).toEqual([
      "synthetic-10",
      "synthetic-9",
    ]);
    expect(
      rows.every(
        r => r.waitTimeSeconds === null && r.waitTimeEvidence === "unknown"
      )
    ).toBe(true);
  });
  it("all ambiguous waits remain unavailable despite long duration", () => {
    const data = {
      ...empty,
      calls: [
        call(1, "2026-07-07T13:00:00Z", "abandoned", {
          durationSeconds: 800,
          waitTimeSeconds: 0,
        }),
        call(2, "2026-07-08T13:00:00Z", "abandoned", {
          durationSeconds: 700,
          waitTimeSeconds: 200,
        }),
      ],
    };
    const p = snapshot({}, data).performance!.unanswered.abandonedWait;
    expect(p.status).toBe("unavailable");
    expect(p.knownWaitCount).toBe(0);
    expect(p.unknownWaitCount).toBe(2);
    expect(p.medianSeconds).toBeNull();
    expect(p.buckets.every(r => r.percentOfKnown === null)).toBe(true);
  });
  it("even-size median and known wait boundary buckets are exact", () => {
    const data = {
      ...empty,
      calls: [15, 30, 60, 120].map((waitTimeSeconds, i) =>
        call(i + 1, "2026-07-07T13:00:00Z", "abandoned", {
          waitTimeSeconds,
          waitTimeProvenance: "verified_source_wait",
        })
      ),
    };
    const p = snapshot({}, data).performance!.unanswered.abandonedWait;
    expect(p.status).toBe("available");
    expect(p.medianSeconds).toBe(45);
    expect(p.buckets.map(r => r.count)).toEqual([0, 1, 1, 1, 1, 0]);
  });
  it.each([null, undefined, 0, -1, NaN, Infinity])(
    "treats %s wait as unknown even with source provenance",
    waitTimeSeconds => {
      expect(
        verifiedClaimsDeskWait({
          waitTimeSeconds,
          waitTimeProvenance: "verified_source_wait",
        })
      ).toBeNull();
      expect(claimsDeskWaitBucket(waitTimeSeconds)).toBe("unknown");
    }
  );
  it("does not expose a plausible positive wait without verified source provenance", () => {
    expect(verifiedClaimsDeskWait({ waitTimeSeconds: 55 })).toBeNull();
    expect(
      verifiedClaimsDeskWait({
        waitTimeSeconds: 55,
        waitTimeProvenance: "verified_source_wait",
      })
    ).toBe(55);
  });
  it.each([
    ["2026-07-07T12:59:59Z", "before_hours"],
    ["2026-07-07T13:00:00Z", "business_hours"],
    ["2026-07-07T22:00:00Z", "after_hours"],
    ["2026-07-11T14:00:00Z", "weekend"],
    ["2026-12-07T14:00:00Z", "business_hours"],
    ["2026-12-07T23:00:00Z", "after_hours"],
  ])("classifies %s disjointly as %s", (date, classification) => {
    expect(claimsDeskReceivedTimeWindow(new Date(date))).toBe(classification);
  });
  it("deduplicates calls before new counts and exact record membership", () => {
    const data = {
      ...empty,
      calls: [
        call(1, "2026-07-07T13:00:00Z", "missed"),
        call(2, "2026-07-07T13:00:00Z", "missed", {
          aircallCallId: "synthetic-1",
        }),
      ],
    };
    const s = snapshot({}, data);
    expect(s.performance!.selected.inboundReceived).toBe(1);
    expect(s.records.total).toBe(1);
    expect(s.reconciliation.duplicateCallsCollapsed).toBe(1);
  });
  it("never infers unavailable agents, lunch, or who extended away from gaps", () => {
    const a = snapshot().performance!.historicalAvailability;
    expect(a.status).toBe("unavailable");
    expect(a.reason).toMatch(/Call gaps cannot identify lunch/);
  });
});

describe("New fields inherit existing role/scope and never invent handler rates", () => {
  it("restricts selected/previous/half/year evidence to the authorized handler", () => {
    const scope = resolveClaimsDeskScope(
      { role: "user", handlerProfileId: 2 },
      undefined,
      undefined,
      evidence.handlers
    );
    const s = deriveClaimsDeskSnapshot(
      evidence,
      { period: "h2", year: 2026, selection: "inbound_missed", limit: 100 },
      now,
      scope
    );
    expect(s.performance!.selected.inboundReceived).toBe(1);
    expect(s.performance!.selected.answerRate).toBeNull();
    expect(s.performance!.unanswered.percentOfInbound).toBeNull();
    expect(s.performance!.unanswered.abandonedWait.knownWaitCount).toBe(1);
    expect(s.performance!.ytdProgress.current.inboundReceived).toBe(1);
    expect(s.performance!.halfYearComparison.previous!.status).toBe(
      "no_records"
    );
    expect(s.performance!.halfYearComparison.available).toBe(false);
    expect(s.records.rows.every(r => r.handlerId === 2)).toBe(true);
    expect(s.handlerMetrics).toHaveLength(1);
    expect(s.handlerMetrics[0].answerRate).toBeNull();
  });
  it("admin preview remains narrow and forged cross-handler IDs remain forbidden", () => {
    expect(
      resolveClaimsDeskScope(
        { role: "admin" },
        "2",
        undefined,
        evidence.handlers
      ).sourceHandlerIds
    ).toEqual([2]);
    expect(() =>
      resolveClaimsDeskScope({ role: "admin" }, "2", 1, evidence.handlers)
    ).toThrow(/allowed scope/);
    expect(() =>
      resolveClaimsDeskScope(
        { role: "user", handlerProfileId: 2 },
        undefined,
        1,
        evidence.handlers
      )
    ).toThrow(/allowed scope/);
  });
});
