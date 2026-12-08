import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MySqlDialect, QueryBuilder } from "drizzle-orm/mysql-core";
import { callHistory, callbackLogs, handlers, intakeRecords } from "../drizzle/schema";
import type { ClaimsDeskCallbackQueue, ClaimsDeskScope } from "../shared/claimsDeskMetrics";
import type { TrpcContext } from "./_core/context";
import {
  deriveClaimsDeskCallbackQueue,
  deriveClaimsDeskFocus,
  deriveClaimsDeskSnapshot,
  deriveLegacyCallbackSla,
  getClaimsDeskCallbackQueue,
  normalizeClaimsDeskEvidence,
  resolveClaimsDeskScope,
  type ClaimsDeskEvidence,
  type MetricCall,
  type MetricCallback,
  type MetricIntake,
} from "./claimsDeskMetrics";
import { getDb } from "./db";
import { callbackHistoryReporting } from "./intakeReporting";
import { claimsDeskFocusInputSchema, claimsDeskRouter } from "./routers/claimsDesk";

vi.mock("./db", () => ({ getDb: vi.fn() }));

const now = new Date("2026-12-08T18:00:00Z"); // Tuesday 13:00 Eastern
const roster = [
  { id: 1, name: "Mary Joy Badua", aircallUserId: 11, active: true },
  { id: 2, name: "Carlito Legarde Jr", aircallUserId: 22, active: true },
  { id: 3, name: "MJ Badua", aircallUserId: 33, active: false },
  { id: 4, name: "Giovanni Cabrera", aircallUserId: 44, active: true },
  { id: 5, name: "Geovanni Cabrera", aircallUserId: 55, active: false },
  { id: 6, name: "Demily Flores", aircallUserId: 66, active: true },
  { id: 7, name: "D'emily", aircallUserId: 66, active: true },
];
const all: ClaimsDeskScope = {
  kind: "all", handlerId: null, handlerName: null, sourceHandlerIds: [],
};
const scopeFor = (id: number) => resolveClaimsDeskScope(
  { role: "user", handlerProfileId: id }, undefined, undefined, roster
);
const intake = (
  id: number,
  date = "2026-12-08T14:00:00Z",
  handlerId: number | null = 1,
  extra: Partial<MetricIntake> = {}
): MetricIntake => ({
  id,
  aircallCallId: String(id),
  createdAt: new Date(date),
  handlerId,
  handlerName: roster.find(h => h.id === handlerId)?.name ?? null,
  status: "open",
  source: "voicemail",
  routingMethod: "manual",
  labels: "[]",
  callbackAt: null,
  hasLocalNote: false,
  callerName: "Synthetic caller",
  callerPhone: null,
  callerOrg: null,
  callerType: "member",
  message: null,
  ...extra,
});
const call = (
  id: number,
  date = "2026-12-08T14:00:00Z",
  handlerId: number | null = 1,
  extra: Partial<MetricCall> = {}
): MetricCall => ({
  id,
  aircallCallId: String(id),
  direction: "inbound",
  status: "missed",
  startedAt: new Date(date),
  endedAt: new Date(date),
  handlerId,
  agentId: roster.find(h => h.id === handlerId)?.aircallUserId ?? null,
  agentName: roster.find(h => h.id === handlerId)?.name ?? null,
  intakeRecordId: null,
  hasVoicemail: false,
  callerName: "Synthetic caller",
  callerPhone: null,
  callerOrg: null,
  callerType: "member",
  callSummary: null,
  callSource: "ring_group",
  ...extra,
});
const callback = (
  id: number,
  intakeId: number,
  disposition: string,
  date = "2026-12-08T16:00:00Z"
): MetricCallback => ({
  id, intakeId, disposition, calledAt: new Date(date), handlerName: roster[0].name,
});
const evidence = (extra: Partial<ClaimsDeskEvidence> = {}): ClaimsDeskEvidence => ({
  handlers: roster, calls: [], intakes: [], callbacks: [], ...extra,
});
const fixture = evidence({
  intakes: [
    intake(1, "2010-01-04T14:00:00Z"), // retained ancient backlog
    intake(2, "2026-11-10T14:00:00Z", 2),
    intake(3, "2026-12-08T14:00:00Z", 3), // 240, canonical Mary
    intake(4, "2026-12-08T14:01:00Z", 2), // 239
    intake(5, "2026-12-08T15:00:00Z"), // 180
    intake(6, "2026-12-08T15:01:00Z", 5), // 179, canonical Giovanni
    intake(7, "2026-12-08T17:30:00Z", null), // unresolved owner
    intake(8, "2026-12-08T18:00:00Z"), // exactly now
    intake(9, "2026-12-08T18:00:00.001Z"), // future: excluded
    intake(10, undefined, 1, { status: "closed" }),
    intake(11, undefined, 1, { callbackAt: new Date("2026-12-08T16:00:00Z") }),
    intake(12, undefined, 1, { source: "live_call" }), // not callback-required
  ],
});

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.useRealTimers());

describe("Canonical retained callback priority queue", () => {
  it("returns exactly the queue contract, top five rows and full-history counts/summary", () => {
    const result: ClaimsDeskCallbackQueue = deriveClaimsDeskCallbackQueue(fixture, now, all);
    expect(Object.keys(result).sort()).toEqual([
      "dueSoon", "handlerSummary", "now", "overdue", "rows", "scope", "totalOpen",
    ]);
    expect(result).toMatchObject({ now, scope: all, overdue: 3, dueSoon: 2, totalOpen: 8 });
    expect(result.rows.map(r => r.intakeId)).toEqual([1, 2, 3, 4, 5]);
    expect(result.rows.map(r => r.waitingBusinessMinutes).slice(2)).toEqual([240, 239, 180]);
    expect(result.handlerSummary).toEqual([
      { handlerId: 1, handlerName: "Mary Joy Badua", overdue: 2, dueSoon: 1, totalOpen: 4 },
      { handlerId: 2, handlerName: "Carlito Legarde Jr", overdue: 1, dueSoon: 1, totalOpen: 2 },
      { handlerId: null, handlerName: null, overdue: 0, dueSoon: 0, totalOpen: 1 },
      { handlerId: 4, handlerName: "Giovanni Cabrera", overdue: 0, dueSoon: 0, totalOpen: 1 },
    ]);
    for (const summary of result.handlerSummary) {
      expect(Object.keys(summary).sort()).toEqual([
        "dueSoon", "handlerId", "handlerName", "overdue", "totalOpen",
      ]);
    }
    expect(result.handlerSummary.reduce((n, h) => n + h.totalOpen, 0)).toBe(result.totalOpen);
    expect(result.handlerSummary.reduce((n, h) => n + h.overdue, 0)).toBe(result.overdue);
    expect(result.handlerSummary.reduce((n, h) => n + h.dueSoon, 0)).toBe(result.dueSoon);
    expect(result.rows.every(r => !["callbackRequired", "hasCall", "hasIntake", "callHandlerId", "intakeHandlerId", "outsideHoursReturnEligible"].some(k => k in r))).toBe(true);
  });

  it.each([all, scopeFor(1), scopeFor(2), scopeFor(4)])(
    "reuses focus overdue/dueSoon membership without reporting or receipt filters: %o", scope => {
      const queue = deriveClaimsDeskCallbackQueue(fixture, now, scope);
      const focus = deriveClaimsDeskFocus(fixture, now, scope);
      expect(queue.overdue).toBe(focus.overdue);
      expect(queue.dueSoon).toBe(focus.dueSoon);
      const filteredHome = deriveClaimsDeskSnapshot(fixture, {
        period: "month", month: "2027-01", year: 2027,
        day: "2027-01-01", receivedWithinHours: 1, selection: "overdue",
      }, now, scope);
      expect(filteredHome.records.total).toBe(0);
      if (scope.kind === "handler") expect(queue.handlerSummary).toEqual([]);
    }
  );

  it("orders overdue, due-soon and other pending oldest-first, with a deterministic tie", () => {
    const e = evidence({ intakes: [
      intake(30, "2026-12-08T17:00:00Z"),
      intake(20, "2026-12-08T15:00:00Z"),
      intake(10, "2026-12-08T14:00:00Z"),
      intake(21, "2026-12-08T15:00:00Z"),
      intake(11, "2026-12-08T14:00:00Z"),
      intake(31, "2026-12-08T17:01:00Z"),
    ] });
    const result = deriveClaimsDeskCallbackQueue(e, now, all);
    expect(result).toMatchObject({ overdue: 2, dueSoon: 2, totalOpen: 6 });
    expect(result.rows.map(r => r.intakeId)).toEqual([10, 11, 20, 21, 30]);
    expect(deriveClaimsDeskCallbackQueue({ ...e, intakes: [...e.intakes].reverse() }, now, all)).toEqual(result);
  });

  it("counts callbacks past row five instead of deriving counts from the display slice", () => {
    const e = evidence({ intakes: Array.from({ length: 17 }, (_, index) =>
      intake(index + 1, index < 12 ? "2026-01-01T14:00:00Z" : "2026-12-08T15:00:00Z", index % 2 + 1)
    ) });
    const result = deriveClaimsDeskCallbackQueue(e, now, all);
    expect(result).toMatchObject({ overdue: 12, dueSoon: 5, totalOpen: 17 });
    expect(result.rows).toHaveLength(5);
    expect(result.handlerSummary.map(h => h.totalOpen)).toEqual([9, 8]);
  });

  it.each([
    ["2026-12-08T23:30:00Z", "2026-12-08T20:00:00Z", "2026-12-09T15:00:00.000Z"],
    ["2026-12-06T18:00:00Z", "2026-12-04T20:00:00Z", "2026-12-07T15:00:00.000Z"],
    ["2026-12-25T17:00:00Z", "2026-12-25T14:00:00Z", "2026-12-25T18:00:00.000Z"],
  ])("preserves four Eastern business hours at night/weekends/holidays: %s", (clock, receipt, due) => {
    const result = deriveClaimsDeskCallbackQueue(evidence({ intakes: [intake(1, receipt)] }), new Date(clock), all);
    expect(result).toMatchObject({ overdue: 0, dueSoon: 1, totalOpen: 1 });
    expect(result.rows[0].waitingBusinessMinutes).toBe(180);
    expect(result.rows[0].callbackDueAt?.toISOString()).toBe(due);
  });

  it("uses canonical current reassignment, not stale IDs, original call owner or callback actor", () => {
    const e = evidence({
      calls: [call(1)],
      intakes: [intake(1, undefined, 1, { handlerName: "Carlito Legarde" })],
      callbacks: [callback(1, 1, "unknown_disposition")],
    });
    expect(deriveClaimsDeskCallbackQueue(e, now, scopeFor(1)).totalOpen).toBe(0);
    const current = deriveClaimsDeskCallbackQueue(e, now, scopeFor(2));
    expect(current).toMatchObject({ overdue: 1, dueSoon: 0, totalOpen: 1, handlerSummary: [] });
    expect(current.rows[0]).toMatchObject({ handlerId: 2, handlerName: "Carlito Legarde Jr", sourceHandlerIds: [2] });
    expect(deriveClaimsDeskCallbackQueue(e, now, all).handlerSummary).toEqual([
      { handlerId: 2, handlerName: "Carlito Legarde Jr", overdue: 1, dueSoon: 0, totalOpen: 1 },
    ]);
  });

  it("merges only confirmed aliases, preserves unknown owners and never merges shared Aircall identities", () => {
    const e = evidence({
      intakes: [
        intake(1, undefined, 3),
        intake(2, undefined, 1, { handlerName: "Mary Badua" }), // near-name: ID fallback
        intake(3, undefined, 6),
        intake(4, undefined, 7),
        intake(5, undefined, null, { handlerName: "Unknown retained owner" }),
        intake(6, undefined, null),
      ],
    });
    const result = deriveClaimsDeskCallbackQueue(e, now, all);
    expect(result.totalOpen).toBe(6);
    expect(result.handlerSummary.find(h => h.handlerId === 1)?.totalOpen).toBe(2);
    expect(result.handlerSummary.filter(h => h.handlerId === 6 || h.handlerId === 7)).toHaveLength(2);
    expect(result.handlerSummary).toContainEqual({
      handlerId: null, handlerName: "Unknown retained owner", overdue: 1, dueSoon: 0, totalOpen: 1,
    });
    expect(deriveClaimsDeskCallbackQueue(e, now, scopeFor(3)).totalOpen).toBe(2);
    expect(deriveClaimsDeskCallbackQueue(e, now, scopeFor(6)).totalOpen).toBe(1);
    expect(deriveClaimsDeskCallbackQueue(e, now, scopeFor(7)).totalOpen).toBe(1);
  });

  it.each(["reached", "no_answer", "left_voicemail", "wrong_number", "busy", "emailed", "sent_sms"])(
    "a first valid recorded return (%s) completes the callback even when not reached by phone", disposition => {
      const e = evidence({ intakes: [intake(1)], callbacks: [callback(1, 1, disposition)] });
      expect(deriveClaimsDeskCallbackQueue(e, now, all)).toMatchObject({ overdue: 0, dueSoon: 0, totalOpen: 0, rows: [], handlerSummary: [] });
    }
  );

  it.each(["unknown_disposition", "sms_sent"])("unrecognized disposition %s never proves a return, even with callbackAt set", disposition => {
    const e = evidence({
      intakes: [intake(1, undefined, 1, { callbackAt: new Date("2026-12-08T16:00:00Z") })],
      callbacks: [callback(1, 1, disposition)],
    });
    const result = deriveClaimsDeskCallbackQueue(e, now, all);
    expect(result).toMatchObject({ overdue: 1, totalOpen: 1 });
    expect(result.rows[0].callbackAt).toBeNull();
  });

  it.each(["emailed", "sent_sms"])(
    "recorded %s returns use the exact four-hour deadline consistently across queue, focus, reports and history", disposition => {
      const clock = new Date("2026-12-08T19:00:00Z");
      const e = evidence({
        intakes: [intake(1), intake(2), intake(3), intake(4, undefined, 1, { status: "closed" })],
        callbacks: [
          callback(1, 1, disposition, "2026-12-08T18:00:00Z"),
          callback(2, 2, disposition, "2026-12-08T18:00:00.001Z"),
          callback(3, 4, disposition, "2026-12-08T17:00:00Z"),
        ],
      });
      const normalized = normalizeClaimsDeskEvidence(e, clock).records;
      expect(normalized.map(r => r.slaState)).toEqual(["on_time", "late", "overdue", "on_time"]);
      expect(normalized.every(r => r.callbackDueAt?.toISOString() === "2026-12-08T18:00:00.000Z")).toBe(true);
      const queue = deriveClaimsDeskCallbackQueue(e, clock, all);
      const focus = deriveClaimsDeskFocus(e, clock, all);
      const snapshot = deriveClaimsDeskSnapshot(e, { period: "all", selection: "focus_callbacks", limit: 100 }, clock, all);
      const legacy = deriveLegacyCallbackSla(e, clock);
      expect(queue).toMatchObject({ overdue: 1, dueSoon: 0, totalOpen: 1 });
      expect(queue.rows.map(r => r.intakeId)).toEqual([3]);
      expect(focus.overdue).toBe(queue.overdue);
      expect(snapshot.records.total).toBe(queue.totalOpen);
      expect(snapshot.records.rows).toEqual(queue.rows);
      expect(snapshot.cards.overdue.count).toBe(queue.overdue);
      expect(snapshot.cards.voicemails.count).toBe(queue.totalOpen);
      expect(snapshot.intakeToReturn).toBe(queue.totalOpen);
      const week = snapshot.callbackWeeks.at(-1)!;
      expect(week).toMatchObject({ onTime: 2, late: 1, overdue: 1, pending: 0, total: 4, rate: 50 });
      expect(legacy).toMatchObject({ onTime: 2, late: 1, overdue: 1, pending: 0, total: 4, denominator: 4, complianceRate: 50 });
      const history = callbackHistoryReporting(e.callbacks, e, clock);
      expect(history.map(row => row.slaStatus)).toEqual(["first_on_time", "first_late", "first_on_time"]);
      expect(history.every(row => row.isFirstCallbackAttempt)).toBe(true);
      expect(history.every(row => row.slaStatus !== "non_telephone")).toBe(true);
    }
  );

  it("phone, email and SMS share first-valid-return ordering, regardless of callback actor", () => {
    const e = evidence({
      intakes: [intake(1)],
      callbacks: [
        callback(1, 1, "reached", "2026-12-08T17:00:00Z"),
        { ...callback(2, 1, "emailed", "2026-12-08T16:00:00Z"), handlerName: roster[1].name },
        callback(3, 1, "sent_sms", "2026-12-08T15:00:00Z"),
      ],
    });
    expect(normalizeClaimsDeskEvidence(e, now).records[0].callbackAt).toEqual(new Date("2026-12-08T15:00:00Z"));
    expect(callbackHistoryReporting(e.callbacks, e, now).map(row => row.slaStatus)).toEqual([
      "subsequent_attempt", "subsequent_attempt", "first_on_time",
    ]);
    expect(deriveClaimsDeskCallbackQueue(e, now, all).totalOpen).toBe(0);
  });

  it("contact details, messages and opening a read-only queue never invent a recorded return", () => {
    const e = evidence({ intakes: [intake(1, undefined, 1, {
      callerPhone: "+15550000000", message: "Synthetic note: email and text requested", labels: '["callback_required"]',
    })] });
    const original = structuredClone(e);
    const result = deriveClaimsDeskCallbackQueue(e, now, all);
    expect(result).toMatchObject({ totalOpen: 1, overdue: 1 });
    expect(result.rows[0].callbackAt).toBeNull();
    expect(e).toEqual(original);
    expect(e.callbacks).toEqual([]);
  });

  it("preserves first valid phone evidence despite unordered, invalid, pre-receipt and future attempts", () => {
    const e = evidence({
      intakes: [intake(1)],
      callbacks: [
        callback(1, 1, "reached", "2026-12-08T17:00:00Z"),
        callback(2, 1, "no_answer", "2026-12-08T15:00:00Z"),
        callback(3, 1, "busy", "2026-12-08T13:59:59Z"),
        callback(4, 1, "reached", "2026-12-08T18:00:00.001Z"),
        { ...callback(5, 1, "reached"), calledAt: new Date("invalid") },
        { ...callback(6, 1, "reached"), calledAt: null },
      ],
    });
    const normalized = normalizeClaimsDeskEvidence(e, now);
    expect(normalized.records[0].callbackAt).toEqual(new Date("2026-12-08T15:00:00Z"));
    expect(normalized.invalidCallbacks).toBe(4);
    expect(deriveClaimsDeskCallbackQueue(e, now, all).totalOpen).toBe(0);
  });

  it("invalid/future telephone and legacy timestamps do not erase eligible open backlog", () => {
    const e = evidence({
      intakes: [
        intake(1, undefined, 1, { callbackAt: new Date("2026-12-09T16:00:00Z") }),
        intake(2, undefined, 1, { callbackAt: new Date("invalid") }),
        intake(3, undefined, 1, { callbackAt: new Date("2026-12-08T13:59:59Z") }),
        intake(4),
        intake(5, undefined, 1, { callbackAt: new Date("2026-12-08T16:00:00Z") }),
      ],
      callbacks: [
        callback(1, 4, "no_answer", "2026-12-09T16:00:00Z"),
        { ...callback(2, 5, "busy"), calledAt: new Date("invalid") },
      ],
    });
    const result = deriveClaimsDeskCallbackQueue(e, now, all);
    expect(result).toMatchObject({ overdue: 5, totalOpen: 5 });
    expect(result.rows.every(r => r.callbackAt === null)).toBe(true);
  });

  it.each(["emailed", "sent_sms"])("invalid, future or pre-receipt %s logs keep open callbacks pending/overdue", disposition => {
    const e = evidence({
      intakes: [intake(1), intake(2), intake(3)],
      callbacks: [
        { ...callback(1, 1, disposition), calledAt: new Date("invalid") },
        callback(2, 2, disposition, "2026-12-08T18:00:00.001Z"),
        callback(3, 3, disposition, "2026-12-08T13:59:59.999Z"),
      ],
    });
    expect(deriveClaimsDeskCallbackQueue(e, now, all)).toMatchObject({ overdue: 3, totalOpen: 3 });
    expect(deriveClaimsDeskFocus(e, now, all).overdue).toBe(3);
    expect(callbackHistoryReporting(e.callbacks, e, now).every(r => r.slaStatus === "invalid_attempt")).toBe(true);
  });

  it("excludes closed/returned/unlinked calls and non-required intakes without fabricating callback rows", () => {
    const e = evidence({
      calls: [
        call(1), call(2, undefined, null, { status: "unknown" }),
        call(3, undefined, 1, { status: "voicemail", hasVoicemail: true }),
        call(4, undefined, 1, { intakeRecordId: 4 }),
        call(40, undefined, 1, { intakeRecordId: 4 }), // second call, same closed intake
        call(5, undefined, 1, { intakeRecordId: 5 }),
        call(50, undefined, 1, { intakeRecordId: 5 }), // second call, same returned intake
      ],
      intakes: [
        intake(4, undefined, 2, { status: "closed" }),
        intake(5, undefined, 2, { callbackAt: new Date("2026-12-08T16:00:00Z") }),
        intake(6, undefined, 1, { source: "live_call" }),
        intake(7, "2010-01-04T14:00:00Z", 1, { aircallCallId: null }), // genuine intake-only callback
      ],
    });
    const result = deriveClaimsDeskCallbackQueue(e, now, all);
    expect(result).toMatchObject({ overdue: 1, totalOpen: 1 });
    expect(result.rows[0]).toMatchObject({ intakeId: 7, callHistoryId: null, callbackAt: null });
    expect(deriveClaimsDeskFocus(e, now, all).outsideHoursMissed).toBe(0);
  });

  it("retains explicitly callback-required intake-only rows and collapses duplicate source evidence", () => {
    const e = evidence({
      calls: [call(1), call(101, undefined, 1, { aircallCallId: "1" })],
      intakes: [
        intake(1), intake(101, undefined, 1, { aircallCallId: "1" }),
        intake(2, undefined, 1, { source: "manual", labels: '["callback_required"]' }),
      ],
    });
    const result = deriveClaimsDeskCallbackQueue(e, now, all);
    expect(result).toMatchObject({ overdue: 2, totalOpen: 2 });
    expect(result.rows.map(r => r.intakeId)).toEqual([1, 2]);
    expect(result.rows[0].callHistoryId).toBe(101);
  });

  it("does not mutate evidence, scope or clock and rejects invalid clocks", () => {
    const original = structuredClone(fixture);
    const scope = structuredClone(all);
    deriveClaimsDeskCallbackQueue(fixture, now, all);
    expect(fixture).toEqual(original);
    expect(all).toEqual(scope);
    expect(now.toISOString()).toBe("2026-12-08T18:00:00.000Z");
    expect(() => deriveClaimsDeskCallbackQueue(fixture, new Date("invalid"), all)).toThrow("Invalid callback queue clock");
    expect(deriveClaimsDeskCallbackQueue(evidence(), now, all)).toEqual({
      now, scope: all, overdue: 0, dueSoon: 0, totalOpen: 0, rows: [], handlerSummary: [],
    });
  });

  it.each([all, scopeFor(1), scopeFor(2), scopeFor(4)])(
    "focus_callbacks exactly matches queue membership/order despite every conflicting Home filter: %o", scope => {
      const queue = deriveClaimsDeskCallbackQueue(fixture, now, scope);
      const input = {
        selection: "focus_callbacks" as const,
        period: "month" as const,
        month: "2027-01",
        year: 2027,
        day: "2027-01-01",
        week: "2027-01-04",
        handlerId: 7,
        hour: 23,
        dayOfWeek: 7,
        callStatus: "answered",
        timeWindow: "weekend" as const,
        assignment: "automatic" as const,
        waitBucket: "120s_plus" as const,
        receivedWithinHours: 1,
        receivedAgeBucket: "48h_plus" as const,
        sort: "newest" as const,
        limit: 100,
      };
      const full = deriveClaimsDeskSnapshot(fixture, input, now, scope).records;
      expect(full.total).toBe(queue.totalOpen);
      expect(full.rows.slice(0, 5)).toEqual(queue.rows);
      expect(full.rows.filter(r => r.slaState === "overdue")).toHaveLength(queue.overdue);
      expect(full.rows.filter(r => r.slaState === "pending" && r.waitingBusinessMinutes! >= 180)).toHaveLength(queue.dueSoon);
      expect(full.day).toBeNull();
      expect(full.week).toBeNull();
      const page = deriveClaimsDeskSnapshot(fixture, { ...input, offset: 2, limit: 2 }, now, scope).records;
      expect(page).toMatchObject({ total: queue.totalOpen, offset: 2, limit: 2, rows: full.rows.slice(2, 4) });
      expect(deriveClaimsDeskSnapshot(fixture, { ...input, offset: 999 }, now, scope).records.rows).toEqual([]);
      expect(deriveClaimsDeskSnapshot(fixture, { selection: "focus_callbacks", limit: 100 }, now, scope).records.rows).toEqual(full.rows);
    }
  );

  it("focus_callbacks excludes generic intake work, unlinked calls, closed/returned and future records", () => {
    const e = evidence({
      calls: [call(8), call(9, undefined, null, { status: "unknown" })],
      intakes: [
        intake(1, undefined, 1, { source: "manual" }),
        intake(2, undefined, 1, { source: "manual", labels: '["callback_required"]' }),
        intake(3, undefined, 1, { status: "closed" }),
        intake(4),
        intake(5, undefined, 1, { callbackAt: new Date("2026-12-08T16:00:00Z") }),
        intake(6, "2026-12-09T14:00:00Z"),
        intake(7),
      ],
      callbacks: [callback(1, 4, "no_answer"), callback(2, 7, "unknown_disposition")],
    });
    const queue = deriveClaimsDeskCallbackQueue(e, now, all);
    const records = deriveClaimsDeskSnapshot(e, { selection: "focus_callbacks", limit: 100 }, now, all).records;
    expect(records.total).toBe(2);
    expect(records.rows.map(r => r.intakeId)).toEqual([2, 7]);
    expect(records.rows).toEqual(queue.rows);
    expect(records.total).toBe(queue.totalOpen);
    expect(deriveClaimsDeskSnapshot(e, { selection: "intake_to_return", limit: 100 }, now, all).records.rows.map(r => r.intakeId)).toContain(1);
  });
});

function context(
  role: "admin" | "user", handlerProfileId: number | null = null, header?: unknown
): TrpcContext {
  return {
    user: {
      id: 1, openId: "synthetic-user", email: null, name: "Synthetic",
      loginMethod: "test", role, handlerProfileId,
      createdAt: now, updatedAt: now, lastSignedIn: now,
    },
    req: { headers: header === undefined ? {} : { "x-impersonate-handler-id": header } },
    res: {},
  } as TrpcContext;
}

/** Real Drizzle SQL builders, but synthetic SELECT-only execution: never a DB connection. */
function readOnlyDb(source = fixture) {
  const reads: { table: unknown; filter: unknown }[] = [];
  const statements: { table: unknown; sql: string; params: unknown[] }[] = [];
  const rowsFor = (table: unknown) => table === handlers ? source.handlers
    : table === intakeRecords ? source.intakes
      : table === callHistory ? source.calls
        : table === callbackLogs ? source.callbacks : [];
  const select = vi.fn((fields: Parameters<QueryBuilder["select"]>[0]) => ({
    from: (table: typeof handlers) => {
      const builder = new QueryBuilder().select(fields).from(table);
      let filter: unknown;
      const query = {
        getSQL: () => builder.getSQL(),
        where: (value: Parameters<typeof builder.where>[0]) => {
          filter = value;
          builder.where(value);
          return query;
        },
        then: (resolve: (rows: unknown[]) => unknown, reject?: (reason: unknown) => unknown) => {
          reads.push({ table, filter });
          statements.push({ table, ...new MySqlDialect().sqlToQuery(builder.getSQL()) });
          return Promise.resolve(rowsFor(table)).then(resolve, reject);
        },
      };
      return query;
    },
  }));
  const db = {
    select,
    transaction: vi.fn(async (fn: (tx: { select: typeof select }) => unknown, _options: unknown) => fn({ select })),
  };
  vi.mocked(getDb).mockResolvedValue(db as unknown as NonNullable<Awaited<ReturnType<typeof getDb>>>);
  return { db, reads, statements };
}

describe("Protected read-only claimsDesk.callbackQueue API", () => {
  it("is a query, rejects anonymous callers, and rejects report/filter/pagination inputs before reads", async () => {
    expect(claimsDeskRouter._def.procedures.callbackQueue._def.type).toBe("query");
    const anonymous = claimsDeskRouter.createCaller({ user: null, req: { headers: {} }, res: {} } as TrpcContext);
    await expect(anonymous.callbackQueue({})).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    const caller = claimsDeskRouter.createCaller(context("admin"));
    for (const invalid of [
      { handlerId: 1 }, { period: "today" }, { month: "2026-12" },
      { day: "2026-12-08" }, { selection: "focus_overdue" },
      { receivedWithinHours: 48 }, { receivedAgeBucket: "48h_plus" },
      { limit: 100 }, { offset: 0 }, { sort: "newest" },
      { previewHandlerId: 0 }, { previewHandlerId: -1 }, { previewHandlerId: 1.5 },
      { previewHandlerId: "1" }, { previewHandlerId: Number.MAX_SAFE_INTEGER + 1 },
    ]) {
      expect(claimsDeskFocusInputSchema.safeParse(invalid).success).toBe(false);
      await expect(caller.callbackQueue(invalid as never)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(getDb).not.toHaveBeenCalled();
  });

  it.each([
    ["user", 1, undefined, 2],
    ["user", 1, undefined, 1],
    ["user", 1, "1", 1],
    ["user", 1, "2", 2],
    ["admin", 1, undefined, 1],
    ["admin", 1, "1", 2],
    ["admin", 2, "1", 1],
    ["admin", null, "1", 1],
    ["admin", 1, "1", null],
    ["admin", 1, "1-forged", 1],
    ["admin", 1, ["1"], 1],
    ["admin", 1, "", undefined],
    ["admin", 1, "0", undefined],
    ["admin", 1, "9007199254740993", undefined],
  ] as const)("rejects preview forgery before reads role=%s profile=%s header=%s input=%s", async (role, profile, header, requested) => {
    await expect(claimsDeskRouter.createCaller(context(role, profile, header))
      .callbackQueue({ previewHandlerId: requested })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(getDb).not.toHaveBeenCalled();
  });

  it.each([
    ["admin", 1, undefined, null, all],
    ["admin", null, undefined, undefined, all],
    ["user", 1, undefined, null, scopeFor(1)],
    ["user", 3, undefined, undefined, scopeFor(3)],
    ["user", 2, undefined, undefined, scopeFor(2)],
    ["admin", 2, "2", 2, scopeFor(2)],
    ["admin", 1, "1", undefined, scopeFor(1)],
    ["admin", 3, "3", 3, scopeFor(3)],
  ] as const)("returns exact canonical scope role=%s profile=%s header=%s", async (role, profile, header, requested, scope) => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const { db, reads, statements } = readOnlyDb();
    const result = await claimsDeskRouter.createCaller(context(role, profile, header))
      .callbackQueue({ previewHandlerId: requested });
    expect(result).toEqual(deriveClaimsDeskCallbackQueue(fixture, now, scope));
    expect(result.scope).toEqual(scope);
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(db.transaction.mock.calls[0][1]).toEqual({ isolationLevel: "repeatable read", withConsistentSnapshot: true });
    expect(Object.keys(db)).toEqual(["select", "transaction"]);
    expect(reads.map(r => r.table)).toEqual([handlers, handlers, intakeRecords, callHistory, callbackLogs]);
    const scopedReads = reads.filter(r => r.table !== handlers);
    expect(scopedReads.every(r => scope.kind === "all" ? r.filter === undefined : r.filter !== undefined)).toBe(true);
    expect(statements.every(s => /^select /i.test(s.sql))).toBe(true);
    if (scope.kind === "handler") {
      expect(result.handlerSummary).toEqual([]);
      expect(result.rows.every(r => r.handlerId === scope.handlerId)).toBe(true);
    }
  });

  it("SQL reads retain aliases and linked reassignment/return evidence, with no report or recent-date cutoff", async () => {
    const { statements } = readOnlyDb();
    await getClaimsDeskCallbackQueue({}, { role: "user", handlerProfileId: 1 }, undefined, now);
    const intakeRead = statements.find(s => s.table === intakeRecords)!;
    expect(intakeRead.sql).toContain("`intake_records`.`id` in (select `intakeRecordId` from `call_history`");
    expect(intakeRead.sql).toContain("`intake_records`.`aircallCallId` in (select `aircallCallId` from `call_history`");
    expect(intakeRead.params).toEqual(expect.arrayContaining(["Mary Joy Badua", "MJ Badua", 1, 3, 11, 33]));
    expect(intakeRead.params).not.toContain("Carlito Legarde Jr");
    const callbackRead = statements.find(s => s.table === callbackLogs)!;
    expect(callbackRead.sql).toContain("`callback_logs`.`intakeId` in (select `id` from `intake_records`");
    expect(callbackRead.sql).toContain("`call_history`.`handlerId`");
    expect(statements.every(s => s.params.every(p => !(p instanceof Date)))).toBe(true);
    expect(statements.every(s => !/\blimit\b|\boffset\b|\bupdate\b|\bdelete\b|\binsert\b/i.test(s.sql))).toBe(true);
  });

  it("uses constant SELECT count regardless of full-history backlog size (no per-row reads)", async () => {
    const small = readOnlyDb();
    await getClaimsDeskCallbackQueue({}, { role: "admin" }, undefined, now);
    const large = readOnlyDb(evidence({ intakes: Array.from({ length: 500 }, (_, i) => intake(i + 1)) }));
    const result = await getClaimsDeskCallbackQueue({}, { role: "admin" }, undefined, now);
    expect(result).toMatchObject({ totalOpen: 500, overdue: 500 });
    expect(result.rows).toHaveLength(5);
    expect(large.db.select.mock.calls.length).toBe(small.db.select.mock.calls.length);
    expect(large.reads).toHaveLength(small.reads.length);
    expect(large.db.transaction).toHaveBeenCalledTimes(1);
  });

  it("missing or unknown handler profiles fail before collecting any evidence", async () => {
    const { db, reads } = readOnlyDb();
    for (const ctx of [context("user"), context("user", 99), context("admin", 99, "99")]) {
      await expect(claimsDeskRouter.createCaller(ctx).callbackQueue()).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(db.transaction).not.toHaveBeenCalled();
    expect(reads.every(r => r.table === handlers)).toBe(true);
  });

  it("storage unavailable is an error, never a fabricated empty/zero queue", async () => {
    vi.mocked(getDb).mockResolvedValue(null);
    await expect(getClaimsDeskCallbackQueue({}, { role: "user", handlerProfileId: 1 }, undefined, now))
      .rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR", message: "Claims Desk data is unavailable" });
    await expect(claimsDeskRouter.createCaller(context("admin")).callbackQueue())
      .rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });

  it("also fails closed if storage disappears before the evidence snapshot", async () => {
    const { db } = readOnlyDb();
    vi.mocked(getDb).mockResolvedValueOnce(db as unknown as NonNullable<Awaited<ReturnType<typeof getDb>>>).mockResolvedValueOnce(null);
    await expect(getClaimsDeskCallbackQueue({}, { role: "admin" }, undefined, now))
      .rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR", message: "Claims Desk data is unavailable" });
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("native-admin callback drilldown ignores the selected reporting handler and matches the team queue", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    readOnlyDb();
    const caller = claimsDeskRouter.createCaller(context("admin", 1));
    const queue = await caller.callbackQueue();
    const snapshot = await caller.snapshot({
      selection: "focus_callbacks", handlerId: 2, period: "month", month: "2027-01", year: 2027,
      day: "2027-01-01", receivedWithinHours: 1, sort: "newest", limit: 100,
    });
    expect(queue.scope).toEqual(all);
    expect(snapshot.scope).toEqual(all);
    expect(snapshot.records.total).toBe(queue.totalOpen);
    expect(snapshot.records.rows.slice(0, 5)).toEqual(queue.rows);
    expect(snapshot.records.rows.map(r => r.intakeId)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect((await caller.snapshot({ selection: "intake_to_return", handlerId: 2 })).scope).toEqual(scopeFor(2));
  });

  it.each([
    ["user", 1, undefined, 2],
    ["admin", 2, "1", undefined],
    ["admin", 1, "1", 2],
  ] as const)("focus_callbacks cannot bypass handler scope role=%s profile=%s header=%s requested=%s", async (role, profile, header, handlerId) => {
    const { db } = readOnlyDb();
    await expect(claimsDeskRouter.createCaller(context(role, profile, header))
      .snapshot({ selection: "focus_callbacks", handlerId })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["user", 1, undefined, 1],
    ["admin", 2, "2", 2],
    ["admin", 3, "3", 3],
  ] as const)("personal/preview full callback drilldown equals its queue role=%s profile=%s header=%s", async (role, profile, header, handlerId) => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    readOnlyDb();
    const caller = claimsDeskRouter.createCaller(context(role, profile, header));
    const queue = await caller.callbackQueue();
    const snapshot = await caller.snapshot({ selection: "focus_callbacks", handlerId, receivedWithinHours: 1, limit: 100 });
    expect(snapshot.scope).toEqual(queue.scope);
    expect(snapshot.records.total).toBe(queue.totalOpen);
    expect(snapshot.records.rows.slice(0, 5)).toEqual(queue.rows);
    expect(snapshot.records.rows.every(r => r.handlerId === queue.scope.handlerId)).toBe(true);
  });
});
