import { describe, expect, it } from "vitest";
import {
  addEasternBusinessHours,
  canonicalClaimsDeskName,
  claimsDeskPeriod,
  deriveClaimsDeskSnapshot,
  easternBusinessMinutes,
  isEasternBusinessTime,
  normalizeClaimsDeskEvidence,
  resolveClaimsDeskScope,
  type ClaimsDeskEvidence,
  type MetricCall,
  type MetricIntake,
} from "./claimsDeskMetrics";
import {
  claimsDeskRouter,
  claimsDeskSnapshotInputSchema,
} from "./routers/claimsDesk";
import type {
  ClaimsDeskSelection,
  ClaimsDeskScope,
} from "../shared/claimsDeskMetrics";
import type { TrpcContext } from "./_core/context";

const now = new Date("2026-12-08T18:00:00Z"); // Tuesday 13:00 ET
const all: ClaimsDeskScope = {
  kind: "all",
  handlerId: null,
  handlerName: null,
  sourceHandlerIds: [],
};
const roster = [
  { id: 1, name: "Geovanni Cabrera", aircallUserId: 10, active: true },
  { id: 2, name: "Giovanni Cabrera", aircallUserId: 10, active: true },
  { id: 3, name: "D'emily Flores", aircallUserId: 20, active: true },
  { id: 4, name: "Demily Flores", aircallUserId: 20, active: true },
];
const call = (id: number, overrides: Partial<MetricCall> = {}): MetricCall => ({
  id,
  aircallCallId: String(id),
  direction: "inbound",
  status: "answered",
  startedAt: new Date("2026-12-08T15:00:00Z"),
  endedAt: new Date("2026-12-08T15:02:00Z"),
  handlerId: null,
  agentId: 10,
  agentName: "Giovanni Cabrera",
  intakeRecordId: null,
  hasVoicemail: false,
  callerName: "Synthetic caller",
  callerPhone: null,
  callerOrg: null,
  callerType: "member",
  callSummary: "Synthetic summary",
  callSource: "ring_group",
  ...overrides,
});
const intake = (
  id: number,
  overrides: Partial<MetricIntake> = {}
): MetricIntake => ({
  id,
  aircallCallId: String(id),
  createdAt: new Date("2026-12-08T15:05:00Z"),
  handlerId: 1,
  handlerName: "Geovanni Cabrera",
  status: "open",
  source: "voicemail",
  routingMethod: "ivr",
  labels: "[]",
  callbackAt: null,
  hasLocalNote: false,
  callerName: "Synthetic caller",
  callerPhone: null,
  callerOrg: null,
  callerType: "member",
  message: "Synthetic intake summary",
  ...overrides,
});
const evidence = (
  overrides: Partial<ClaimsDeskEvidence> = {}
): ClaimsDeskEvidence => ({
  handlers: roster,
  calls: [],
  intakes: [],
  callbacks: [],
  ...overrides,
});

describe("Claims Desk equal elapsed period comparisons", () => {
  it.each([1, 2, 3])("suppresses current month comparison on day %i", day => {
    const p = claimsDeskPeriod(
      { period: "month" },
      new Date(`2026-12-0${day}T18:00:00Z`)
    );
    expect(p.comparison.available).toBe(false);
    expect(p.comparison.reason).toBe("Not enough data yet");
    expect(
      p.comparison.currentEnd.getTime() - p.comparison.currentStart!.getTime()
    ).toBe(
      p.comparison.previousEnd!.getTime() -
        p.comparison.previousStart!.getTime()
    );
  });
  it("compares equal elapsed durations after day three across DST and unequal month length", () => {
    for (const date of [
      "2026-12-04T18:00:00Z",
      "2026-03-31T18:00:00Z",
      "2026-11-20T18:00:00Z",
    ]) {
      const p = claimsDeskPeriod({ period: "month" }, new Date(date));
      expect(p.comparison.available).toBe(true);
      expect(
        p.comparison.currentEnd.getTime() - p.comparison.currentStart!.getTime()
      ).toBe(
        p.comparison.previousEnd!.getTime() -
          p.comparison.previousStart!.getTime()
      );
      expect(p.comparison.previousEnd! <= p.start!).toBe(true);
    }
  });
  it("keeps current count window full while comparison can clamp to the shorter month", () => {
    const p = claimsDeskPeriod(
      { period: "month", month: "2026-03" },
      new Date("2026-04-12T18:00:00Z")
    );
    expect(p.end.toISOString()).toBe("2026-04-01T04:00:00.000Z");
    expect(p.comparison.currentEnd < p.end).toBe(true);
  });
  it("makes all-time and future-month comparisons unavailable", () => {
    expect(claimsDeskPeriod({ period: "all" }, now).comparison.available).toBe(
      false
    );
    expect(
      claimsDeskPeriod({ period: "month", month: "2027-01" }, now).comparison
        .available
    ).toBe(false);
  });
});

describe("Four Eastern business-hour SLA", () => {
  it.each([
    ["2026-12-07T13:00:00Z", "2026-12-07T18:00:00Z"], // before opening
    ["2026-12-07T19:00:00Z", "2026-12-07T23:00:00Z"], // exact 18:00 deadline
    ["2026-12-07T23:00:00Z", "2026-12-08T18:00:00Z"], // at closing
    ["2026-12-05T15:00:00Z", "2026-12-07T18:00:00Z"], // Saturday
    ["2026-03-06T22:00:00Z", "2026-03-09T16:00:00Z"], // spring DST Friday 17 to Monday noon
    ["2026-10-30T21:00:00Z", "2026-11-02T17:00:00Z"], // fall DST Friday 17 to Monday noon
    ["2026-12-07T22:59:30.500Z", "2026-12-08T17:59:30.500Z"],
  ])("calculates %s as %s", (start, end) => {
    const d = new Date(start);
    const original = d.getTime();
    const due = addEasternBusinessHours(d, 4);
    expect(due.toISOString()).toBe(new Date(end).toISOString());
    expect(easternBusinessMinutes(d, due)).toBe(240);
    expect(d.getTime()).toBe(original);
  });
  it("excludes weekends and honors winter/summer opening times", () => {
    expect(isEasternBusinessTime(new Date("2026-12-07T13:59:59Z"))).toBe(false);
    expect(isEasternBusinessTime(new Date("2026-12-07T14:00:00Z"))).toBe(true);
    expect(isEasternBusinessTime(new Date("2026-07-06T13:00:00Z"))).toBe(true);
    expect(isEasternBusinessTime(new Date("2026-07-06T22:00:00Z"))).toBe(false);
    expect(isEasternBusinessTime(new Date("2026-12-05T16:00:00Z"))).toBe(false);
  });
  it("rejects invalid dates and negative intervals", () => {
    expect(() => addEasternBusinessHours(new Date("invalid"), 4)).toThrow();
    expect(() => addEasternBusinessHours(now, -1)).toThrow();
  });
  it("does not confuse closed-without-callback with success, and uses exact threshold", () => {
    const e = evidence({
      calls: [
        call(1, {
          status: "missed",
          startedAt: new Date("2026-12-08T14:00:00Z"),
        }),
        call(2, {
          status: "missed",
          startedAt: new Date("2026-12-08T14:00:00Z"),
        }),
        call(3, {
          status: "missed",
          startedAt: new Date("2026-12-08T14:00:00Z"),
        }),
      ],
      intakes: [
        intake(1),
        intake(2, { status: "closed" }),
        intake(3, { callbackAt: now }),
      ],
    });
    const rows = normalizeClaimsDeskEvidence(e, now).records;
    expect(rows.find(r => r.intakeId === 1)?.slaState).toBe("overdue");
    expect(rows.find(r => r.intakeId === 2)?.slaState).toBe(
      "closed_without_callback"
    );
    expect(rows.find(r => r.intakeId === 3)?.slaState).toBe("on_time");
    const week = deriveClaimsDeskSnapshot(e, {}, now, all).callbackWeeks.at(
      -1
    )!;
    expect(week.total).toBe(2);
    expect(week.rate).toBe(50);
    expect(week.excludedClosedWithoutCallback).toBe(1);
  });
  it("takes the first valid recorded phone/email/SMS return and ignores invalid dates", () => {
    const e = evidence({
      calls: [call(1), call(2)],
      intakes: [intake(1, { callbackAt: now }), intake(2, { callbackAt: now })],
      callbacks: [
        {
          id: 1,
          intakeId: 1,
          handlerName: "Geovanni Cabrera",
          disposition: "emailed",
          calledAt: new Date("2026-12-08T15:30:00Z"),
        },
        {
          id: 2,
          intakeId: 2,
          handlerName: "Giovanni Cabrera",
          disposition: "reached",
          calledAt: new Date("2026-12-08T16:00:00Z"),
        },
        {
          id: 3,
          intakeId: 2,
          handlerName: "Giovanni Cabrera",
          disposition: "left_voicemail",
          calledAt: new Date("2026-12-08T15:45:00Z"),
        },
        {
          id: 4,
          intakeId: 2,
          handlerName: "Giovanni Cabrera",
          disposition: "busy",
          calledAt: new Date("2026-12-08T14:00:00Z"),
        },
      ],
    });
    const n = normalizeClaimsDeskEvidence(e, now);
    expect(n.records.find(r => r.intakeId === 1)?.callbackAt?.toISOString()).toBe("2026-12-08T15:30:00.000Z");
    expect(
      n.records.find(r => r.intakeId === 2)?.callbackAt?.toISOString()
    ).toBe("2026-12-08T15:45:00.000Z");
    expect(n.invalidCallbacks).toBe(1);
  });
});

describe("Authoritative counts, joins and drilldown rows", () => {
  const e = evidence({
    calls: [
      call(1),
      call(2, { status: "missed", hasVoicemail: true }),
      call(3, { direction: "outbound" }),
      call(4, {
        status: "missed",
        hasVoicemail: true,
        agentId: null,
        agentName: null,
      }),
      call(5, { status: "abandoned", agentId: null, agentName: null }),
      call(6, {
        startedAt: new Date("2026-11-08T15:00:00Z"),
        hasVoicemail: true,
        status: "missed",
      }),
      call(7, {
        status: "missed",
        hasVoicemail: true,
        startedAt: new Date("2026-12-07T14:00:00Z"),
      }),
    ],
    intakes: [
      intake(1, { source: "live_call" }),
      intake(2),
      intake(8, { aircallCallId: null }),
      intake(6, { createdAt: new Date("2026-11-08T15:00:00Z") }),
      intake(7),
    ],
    callbacks: [],
  });
  it("uses inbound-only answer rate, including all nonanswered statuses in received", () => {
    const s = deriveClaimsDeskSnapshot(e, {}, now, all);
    expect(s.today.inboundReceived).toBe(4);
    expect(s.today.inboundAnswered).toBe(1);
    expect(s.today.answerRate).toBe(25);
    const day = s.inboundWeek.find(x => x.day === "2026-12-08")!;
    expect(day.received).toBe(day.answered + day.missed);
    expect(day.missed).toBe(3);
  });
  it("reconciles period-filtered voicemail evidence without fictional equality", () => {
    const r = deriveClaimsDeskSnapshot(e, {}, now, all).reconciliation;
    expect(r.voicemailReceived).toBe(4);
    expect(r.matched).toBe(2);
    expect(r.callHistoryOnly).toBe(1);
    expect(r.intakeOnly).toBe(1);
    expect(r.voicemailCallHistory).toBe(3);
    expect(r.voicemailIntakes).toBe(3);
    expect(r.intakeReceived).toBe(4);
    expect(r.voicemailReceived).toBe(
      r.matched + r.callHistoryOnly + r.intakeOnly
    );
  });
  it.each([
    "answered",
    "voicemails",
    "overdue",
    "no_note",
  ] as ClaimsDeskSelection[])(
    "card %s counts exactly its selected rows",
    selection => {
      const s = deriveClaimsDeskSnapshot(
        e,
        { selection, limit: 100 },
        now,
        all
      );
      expect(s.records.total).toBe(
        s.cards[selection as keyof typeof s.cards].count
      );
      expect(s.records.rows.length).toBe(s.records.total);
      expect(new Set(s.records.rows.map(r => r.key)).size).toBe(
        s.records.total
      );
    }
  );
  it("every inbound chart segment and callback denominator/numerator has exact rows even outside month", () => {
    const s = deriveClaimsDeskSnapshot(e, { month: "2026-11" }, now, all);
    for (const bar of s.inboundWeek) {
      expect(
        deriveClaimsDeskSnapshot(
          e,
          { month: "2026-11", ...bar.answeredSelection },
          now,
          all
        ).records.total
      ).toBe(bar.answered);
      expect(
        deriveClaimsDeskSnapshot(
          e,
          { month: "2026-11", ...bar.missedSelection },
          now,
          all
        ).records.total
      ).toBe(bar.missed);
    }
    for (const bar of s.callbackWeeks) {
      expect(
        deriveClaimsDeskSnapshot(
          e,
          { month: "2026-11", ...bar.selection },
          now,
          all
        ).records.total
      ).toBe(bar.total);
      expect(
        deriveClaimsDeskSnapshot(
          e,
          { month: "2026-11", ...bar.onTimeSelection },
          now,
          all
        ).records.total
      ).toBe(bar.onTime);
    }
  });
  it("default overdue is oldest-first and pagination total is not page size", () => {
    const s = deriveClaimsDeskSnapshot(e, { limit: 1 }, now, all);
    expect(s.records.selection).toBe("overdue");
    expect(s.records.total).toBe(2);
    expect(s.records.rows).toHaveLength(1);
    expect(s.records.rows[0].intakeId).toBe(6);
    expect(
      deriveClaimsDeskSnapshot(e, { limit: 1, offset: 1 }, now, all).records
        .rows[0].intakeId
    ).toBe(7);
    expect(s.today.overdueCallbacks).toBe(s.cards.overdue.count);
  });
  it("collapses repeated source identities without multiplying joined records", () => {
    const duplicated = evidence({
      calls: [call(1), call(9, { aircallCallId: "1" })],
      intakes: [intake(1), intake(9, { aircallCallId: "1" })],
    });
    const s = deriveClaimsDeskSnapshot(
      duplicated,
      { selection: "intake_received" },
      now,
      all
    );
    expect(s.records.total).toBe(1);
    expect(s.reconciliation.duplicateCallsCollapsed).toBe(1);
    expect(s.reconciliation.duplicateIntakesCollapsed).toBe(1);
  });
  it("missing local notes and unavailable remote/absent local notes stay distinct", () => {
    const s = deriveClaimsDeskSnapshot(e, { selection: "no_note" }, now, all);
    expect(
      s.records.rows.every(
        r =>
          r.localNoteState === "missing" &&
          r.snapsheetNoteState === "unavailable"
      )
    ).toBe(true);
    expect(s.reconciliation.notesUnavailableCalls).toBe(2);
    expect(s.records.total).toBe(3);
  });
  it("backlog attribution requires actual routing evidence and keeps absent/default metadata unknown", () => {
    const e = evidence({
      calls: [
        call(1, { status: "missed" }),
        call(2, { status: "missed", callSource: null }),
      ],
      intakes: [
        intake(1),
        intake(2),
        intake(3, { routingMethod: "manual" }),
        intake(4, { routingMethod: null }),
      ],
    });
    const s = deriveClaimsDeskSnapshot(
      e,
      { selection: "intake_to_return" },
      now,
      all
    );
    const h = s.handlerMetrics.find(x => x.name === "Giovanni Cabrera")!;
    expect(h.backlog).toEqual({
      total: 4,
      automatic: 1,
      manual: 1,
      unknown: 2,
    });
    expect(h.backlog.total).toBe(
      h.backlog.automatic + h.backlog.manual + h.backlog.unknown
    );
  });
});

describe("Identity, denominators and authorization", () => {
  it("merges only the confirmed Cabrera names and preserves source IDs", () => {
    const s = deriveClaimsDeskSnapshot(
      evidence({
        calls: [call(1, { agentName: "Geovanni Cabrera" }), call(2)],
        intakes: [intake(1), intake(2, { handlerId: 2 })],
      }),
      {},
      now,
      all
    );
    expect(
      s.handlerMetrics.find(x => x.name === "Giovanni Cabrera")
        ?.sourceHandlerIds
    ).toEqual([1, 2]);
    expect(
      s.handlerMetrics.find(x => x.name === "Giovanni Cabrera")?.inboundAnswered
    ).toBe(2);
    expect(s.handlerMetrics).toHaveLength(3);
    expect(
      s.limitations.some(l => l.code === "unconfirmed_demily_identity")
    ).toBe(true);
    expect(canonicalClaimsDeskName("D'emily Flores")).not.toBe(
      canonicalClaimsDeskName("Demily Flores")
    );
  });
  it("never invents 100 percent from answered-only history", () => {
    const s = deriveClaimsDeskSnapshot(
      evidence({ calls: [call(1), call(2)] }),
      {},
      now,
      all
    );
    const h = s.handlerMetrics.find(x => x.name === "Giovanni Cabrera")!;
    expect(h.inboundAnswered).toBe(2);
    expect(h.offeredCalls).toBeNull();
    expect(h.answerRate).toBeNull();
    expect(h.denominatorStatus).toBe("unavailable");
  });
  it("native admin defaults all even with a linked profile, and may explicitly filter", () => {
    expect(
      resolveClaimsDeskScope(
        { role: "admin", handlerProfileId: 3 },
        undefined,
        undefined,
        roster
      )
    ).toEqual(all);
    expect(
      resolveClaimsDeskScope({ role: "admin" }, undefined, 1, roster)
        .sourceHandlerIds
    ).toEqual([1, 2]);
  });
  it("handler and preview scope cannot be widened by forged IDs", () => {
    expect(
      resolveClaimsDeskScope(
        { role: "user", handlerProfileId: 1 },
        undefined,
        2,
        roster
      ).handlerId
    ).toBe(2);
    expect(() =>
      resolveClaimsDeskScope(
        { role: "user", handlerProfileId: 1 },
        undefined,
        3,
        roster
      )
    ).toThrow(/allowed scope/);
    expect(() =>
      resolveClaimsDeskScope(
        { role: "admin", handlerProfileId: 1 },
        "1",
        3,
        roster
      )
    ).toThrow(/allowed scope/);
    expect(() =>
      resolveClaimsDeskScope(
        { role: "user", handlerProfileId: 3 },
        "4",
        4,
        roster
      )
    ).toThrow(/allowed scope/);
    expect(() =>
      resolveClaimsDeskScope({ role: "user" }, undefined, 1, roster)
    ).toThrow(/linked handler/);
    expect(() =>
      resolveClaimsDeskScope({ role: "admin" }, "1-forged", undefined, roster)
    ).toThrow(/Invalid handler preview/);
    expect(() =>
      resolveClaimsDeskScope({ role: "admin" }, undefined, 99, roster)
    ).toThrow(/Unknown handler/);
    expect(() =>
      resolveClaimsDeskScope(
        { role: "user", handlerProfileId: 3 },
        undefined,
        4,
        roster
      )
    ).toThrow();
  });
  it("call answered credit and intake assignment can differ without leaking another handler", () => {
    const e = evidence({
      calls: [call(1)],
      intakes: [intake(1, { handlerId: 3, handlerName: "D'emily Flores" })],
    });
    const scope = resolveClaimsDeskScope(
      { role: "user", handlerProfileId: 3 },
      undefined,
      undefined,
      roster
    );
    const s = deriveClaimsDeskSnapshot(
      e,
      { selection: "answered" },
      now,
      scope
    );
    expect(s.records.total).toBe(0);
    expect(s.today.answerRate).toBeNull();
    expect(s.handlerMetrics).toHaveLength(1);
    expect(
      deriveClaimsDeskSnapshot(e, { selection: "voicemails" }, now, scope)
        .records.total
    ).toBe(1);
  });
  it("rejects anonymous query and malformed day/week/page input without reading data", async () => {
    const caller = claimsDeskRouter.createCaller({
      user: null,
      req: { headers: {} },
      res: {},
    } as TrpcContext);
    await expect(caller.snapshot()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    expect(
      claimsDeskSnapshotInputSchema.safeParse({ day: "2026-02-30" }).success
    ).toBe(false);
    expect(
      claimsDeskSnapshotInputSchema.safeParse({ week: "2026-12-08" }).success
    ).toBe(false);
    expect(
      claimsDeskSnapshotInputSchema.safeParse({ limit: 101 }).success
    ).toBe(false);
    expect(
      claimsDeskSnapshotInputSchema.safeParse({ offset: -1 }).success
    ).toBe(false);
  });
});

describe("Legacy metric compatibility derivations", () => {
  it("retains raw status totals without invented voicemail or missed records", async () => {
    const { deriveLegacyCallAnalytics } = await import("./claimsDeskMetrics");
    const e = evidence({
      calls: [
        call(1),
        call(2, { direction: "outbound" }),
        call(3, { status: "abandoned" }),
      ],
      intakes: [intake(8, { aircallCallId: null })],
    });
    const a = deriveLegacyCallAnalytics(e, "2026-12", now)!;
    expect(a.totals.reduce((sum, row) => sum + row.count, 0)).toBe(3);
    expect(a.totals).not.toContainEqual({ status: "voicemail", count: 1 });
    expect(a.inboundReceived).toBe(2);
    expect(a.inboundAnswerRate).toBe(50);
    expect(a.reconciliation.voicemailIntakes).toBe(1);
  });
  it("marks first-three-days legacy comparison explicitly unavailable and keeps equal durations", async () => {
    const { deriveLegacyCallAnalytics } = await import("./claimsDeskMetrics");
    const a = deriveLegacyCallAnalytics(
      evidence({
        calls: [call(1, { startedAt: new Date("2026-11-01T18:00:00Z") })],
      }),
      "2026-12",
      new Date("2026-12-02T18:00:00Z")
    )!;
    expect(a.prevMonth.available).toBe(false);
    expect(a.comparison.reason).toBe("Not enough data yet");
    expect(
      a.comparison.currentEnd.getTime() - a.comparison.currentStart!.getTime()
    ).toBe(
      a.comparison.previousEnd!.getTime() -
        a.comparison.previousStart!.getTime()
    );
  });
  it("legacy SLA counts exactly the snapshot overdue rows without EOB timestamp dependence", async () => {
    const { deriveLegacyCallbackSla } = await import("./claimsDeskMetrics");
    const e = evidence({
      calls: [
        call(1, {
          status: "missed",
          startedAt: new Date("2026-12-07T14:00:00Z"),
        }),
        call(2, { status: "missed" }),
      ],
      intakes: [intake(1), intake(2)],
    });
    const legacy = deriveLegacyCallbackSla(e, now);
    const snapshot = deriveClaimsDeskSnapshot(e, { limit: 100 }, now, all);
    expect(legacy.overdue).toBe(snapshot.records.total);
    expect(legacy.overdueRows.map(r => r.key)).toEqual(
      snapshot.records.rows.map(r => r.key)
    );
  });
  it("legacy missed breakdown is Eastern/DST-safe and includes abandoned outcomes", async () => {
    const { deriveLegacyMissedBreakdown } = await import("./claimsDeskMetrics");
    const e = evidence({
      calls: [
        call(1, {
          status: "abandoned",
          startedAt: new Date("2026-12-07T14:00:00Z"),
        }),
        call(2, { startedAt: new Date("2026-12-07T13:00:00Z") }),
      ],
    });
    const b = deriveLegacyMissedBreakdown(e, "2026-12", now)!;
    expect(b.byHour.find(r => r.hour === 9)?.missed).toBe(1);
    expect(
      b.byTimeWindow.find(r => r.timeWindow === "before_hours")?.answered
    ).toBe(1);
    expect(b.byReason.find(r => r.status === "abandoned")?.total).toBe(1);
    expect(b.byAgent.every(r => r.answerRateAvailable === false)).toBe(true);
  });
  it("constant-week business minute arithmetic agrees with a day-by-day reference across long DST periods", async () => {
    const { easternDay, easternDate, shiftDay } = await import(
      "./claimsDeskMetrics"
    );
    for (const [start, end] of [
      ["2026-03-01T22:37:30Z", "2026-11-18T20:18:30Z"],
      ["2026-03-06T22:30:00Z", "2026-03-23T15:45:00Z"],
      ["2026-10-30T21:00:00Z", "2026-11-14T23:00:00Z"],
    ]) {
      const a = new Date(start),
        b = new Date(end);
      let sum = 0;
      for (
        let day = easternDay(a);
        day <= easternDay(b);
        day = shiftDay(day, 1)
      ) {
        const w = new Date(`${day}T12:00:00Z`).getUTCDay();
        if (w > 0 && w < 6)
          sum +=
            Math.max(
              0,
              Math.min(b.getTime(), easternDate(day, 18).getTime()) -
                Math.max(a.getTime(), easternDate(day, 9).getTime())
            ) / 60_000;
      }
      expect(easternBusinessMinutes(a, b)).toBe(sum);
    }
  });
});

describe("Assignment subtotal drilldowns", () => {
  it("opens exactly each automatic/manual/unknown handler backlog subtotal", () => {
    const e = evidence({
      calls: [
        call(1, { status: "missed" }),
        call(2, { status: "missed", callSource: null }),
      ],
      intakes: [
        intake(1),
        intake(2),
        intake(3, { routingMethod: "manual" }),
        intake(4, { routingMethod: null }),
      ],
    });
    const scope = resolveClaimsDeskScope(
      { role: "user", handlerProfileId: 1 },
      undefined,
      undefined,
      roster
    );
    const snapshot = deriveClaimsDeskSnapshot(e, {}, now, scope);
    const handler = snapshot.handlerMetrics[0];
    for (const assignment of ["automatic", "manual", "unknown"] as const) {
      const drilldown = deriveClaimsDeskSnapshot(
        e,
        {
          selection: "intake_to_return",
          handlerId: handler.handlerId,
          assignment,
          limit: 100,
        },
        now,
        scope
      );
      expect(drilldown.records.total).toBe(handler.backlog[assignment]);
      expect(
        drilldown.records.rows.every(row => row.assignment === assignment)
      ).toBe(true);
    }
  });
});
