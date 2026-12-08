import { describe, expect, it } from "vitest";
import { callbackHistoryReporting, intakeReportingFields, intakeReportingIndex } from "./intakeReporting";
import { deriveClaimsDeskSnapshot, type ClaimsDeskEvidence, type MetricCall, type MetricIntake, type MetricCallback } from "./claimsDeskMetrics";

const now = new Date("2026-12-08T22:00:00Z");
const all = { kind: "all" as const, handlerId: null, handlerName: null, sourceHandlerIds: [] };
const intake = (id: number, overrides: Partial<MetricIntake> = {}): MetricIntake => ({
  id, aircallCallId: String(id), createdAt: new Date("2026-12-08T15:05:00Z"),
  handlerId: null, handlerName: null, status: "open", source: "voicemail",
  routingMethod: null, labels: "[]", callbackAt: null, hasLocalNote: false,
  callerName: "Synthetic caller", callerPhone: null, callerOrg: null, callerType: "member", message: null,
  ...overrides,
});
const call = (id: number, overrides: Partial<MetricCall> = {}): MetricCall => ({
  id, aircallCallId: String(id), direction: "inbound", status: "voicemail",
  startedAt: new Date("2026-12-08T15:00:00Z"), endedAt: new Date("2026-12-08T15:01:00Z"),
  handlerId: null, agentId: null, agentName: null, intakeRecordId: id,
  hasVoicemail: true, callerName: null, callerPhone: null, callerOrg: null, callerType: null,
  callSummary: null, callSource: "ring_group", ...overrides,
});
const callback = (id: number, calledAt: string | null, overrides: Partial<MetricCallback> = {}): MetricCallback => ({
  id, intakeId: 1, disposition: "reached", handlerName: null, calledAt: calledAt ? new Date(calledAt) : null, ...overrides,
});
const evidence = (overrides: Partial<ClaimsDeskEvidence> = {}): ClaimsDeskEvidence => ({
  handlers: [], calls: [call(1)], intakes: [intake(1)], callbacks: [], ...overrides,
});

describe("read-only intake reporting", () => {
  it("uses linked receipt and canonical deadline rather than the captured deadline", () => {
    const stored = { ...intake(1), callbackDueBy: new Date("2099-12-31T23:00:00Z") };
    const original = stored.callbackDueBy.getTime();
    const e = evidence({ intakes: [stored] });
    const reporting = intakeReportingFields(intakeReportingIndex(e, now).get(1));
    expect(reporting.reportingReceivedAt?.toISOString()).toBe("2026-12-08T15:00:00.000Z");
    expect(reporting.reportingCallbackDueAt?.toISOString()).toBe("2026-12-08T19:00:00.000Z");
    expect(reporting.reportingSlaState).toBe("overdue");
    expect(stored.callbackDueBy.getTime()).toBe(original);
    expect(stored.callbackAt).toBeNull();
  });
  it("falls back to intake receipt without a linked call and labels duplicates unavailable", () => {
    const e = evidence({ calls: [], intakes: [intake(1), intake(2, { aircallCallId: "1" })] });
    const index = intakeReportingIndex(e, now);
    expect(intakeReportingFields(index.get(1)).reportingCallbackDueAt?.toISOString()).toBe("2026-12-08T19:05:00.000Z");
    expect(intakeReportingFields(index.get(2)).reportingSlaState).toBe("unavailable");
  });
  it("uses canonical recorded email return evidence rather than the captured callbackAt", () => {
    const e = evidence({
      intakes: [intake(1, { callbackAt: new Date("2026-12-08T16:00:00Z") })],
      callbacks: [callback(1, "2026-12-08T16:00:00Z", { disposition: "emailed" })],
    });
    const reporting = intakeReportingFields(intakeReportingIndex(e, now).get(1));
    expect(reporting.reportingCallbackAt).toEqual(new Date("2026-12-08T16:00:00Z"));
    expect(reporting.reportingSlaState).toBe("on_time");
    expect(deriveClaimsDeskSnapshot(e, { period: "all", selection: "intake_to_return" }, now, all).intakeToReturn).toBe(0);
  });
  it("preserves legacy no-log callback fallback and closed/excluded states", () => {
    const e = evidence({ intakes: [
      intake(1, { callbackAt: new Date("2026-12-08T16:00:00Z") }),
      intake(2, { aircallCallId: null, status: "closed" }),
      intake(3, { aircallCallId: null, source: "manual" }),
    ] });
    const index = intakeReportingIndex(e, now);
    expect(index.get(1)?.slaState).toBe("on_time");
    expect(index.get(2)?.slaState).toBe("closed_without_callback");
    expect(index.get(3)?.slaState).toBe("not_applicable");
  });
});

describe("canonical callback history reporting", () => {
  it.each([
    ["2026-03-06T22:00:00Z", "2026-03-09T16:00:00Z"],
    ["2026-10-30T21:00:00Z", "2026-11-02T17:00:00Z"],
    ["2026-12-05T15:00:00Z", "2026-12-07T18:00:00Z"],
    ["2026-12-07T23:00:00Z", "2026-12-08T18:00:00Z"],
  ])("counts 240 Eastern business minutes from %s to %s", (received, returned) => {
    const logs = [callback(1, returned)];
    const e = evidence({ calls: [call(1, { startedAt: new Date(received) })], callbacks: logs });
    const row = callbackHistoryReporting(logs, e, now)[0];
    expect(row.minutesToCallback).toBe(240);
    expect(row.slaStatus).toBe("first_on_time");
    expect(row.isFirstTelephoneAttempt).toBe(true);
    expect(row.receivedAt?.toISOString()).toBe(new Date(received).toISOString());
  });
  it("uses intake receipt fallback and the exact deadline rather than rounded minutes", () => {
    const logs = [callback(1, "2026-12-08T19:05:01Z")];
    const row = callbackHistoryReporting(logs, evidence({ calls: [], callbacks: logs }), now)[0];
    expect(row.minutesToCallback).toBeCloseTo(240 + 1 / 60);
    expect(row.slaStatus).toBe("first_late");
  });
  it("only labels the first valid recorded return, even outside selected page/handler/disposition", () => {
    const logs = [
      callback(9, "2026-12-08T16:00:00Z", { disposition: "emailed" }),
      callback(10, "2026-12-08T17:00:00Z", { disposition: "no_answer", handlerName: "Other handler" }),
      callback(11, "2026-12-08T21:00:00Z", { disposition: "reached" }),
    ];
    const e = evidence({ callbacks: logs });
    const filteredPage = callbackHistoryReporting([logs[2]], e, now)[0];
    expect(filteredPage.minutesToCallback).toBe(360);
    expect(filteredPage.slaStatus).toBe("subsequent_attempt");
    expect(filteredPage.isFirstTelephoneAttempt).toBe(false);
    const rows = callbackHistoryReporting(logs, e, now);
    expect(rows.map(row => row.id)).toEqual([9, 10, 11]);
    expect(rows[1].slaStatus).toBe("subsequent_attempt");
    expect(rows[0].minutesToCallback).toBe(60);
    expect(rows[0].slaStatus).toBe("first_on_time");
    expect(rows[0].isFirstCallbackAttempt).toBe(true);
  });
  it("counts tied valid timestamps exactly once, including email, using the lowest ID", () => {
    const logs = [callback(1, "2026-12-08T16:00:00Z", { disposition: "emailed" }), callback(4, "2026-12-08T16:00:00Z"), callback(3, "2026-12-08T16:00:00Z")];
    const rows = callbackHistoryReporting(logs, evidence({ callbacks: logs }), now);
    expect(rows.filter(row => row.isFirstCallbackAttempt).map(row => row.id)).toEqual([1]);
    expect(rows[0].slaStatus).toBe("first_on_time");
    expect(rows[1].slaStatus).toBe("subsequent_attempt");
  });
  it.each(["emailed", "sent_sms"])("a recorded %s return determines SLA, including closed intakes", disposition => {
    const logs = [callback(1, "2026-12-08T16:00:00Z", { disposition })];
    const e = evidence({ callbacks: logs, intakes: [intake(1, { callbackAt: logs[0].calledAt })] });
    const row = callbackHistoryReporting(logs, e, now)[0];
    expect(row.minutesToCallback).toBe(60);
    expect(row.isFirstCallbackAttempt).toBe(true);
    expect(row.slaStatus).toBe("first_on_time");
    expect(row.slaReason).toContain("phone, email or SMS");
    const beforeReturn = callbackHistoryReporting(logs, e, new Date("2026-12-08T15:30:00Z"))[0];
    expect(beforeReturn.slaStatus).toBe("invalid_attempt");
    expect(beforeReturn.slaReason).toContain("pending");
    const closed = callbackHistoryReporting(logs, { ...e, intakes: [intake(1, { status: "closed" })] }, now)[0];
    expect(closed.reportingSlaState).toBe("on_time");
    expect(closed.slaStatus).toBe("first_on_time");
  });
  it.each(["emailed", "sent_sms"])("late %s returns are late, not success or still pending", disposition => {
    const logs = [callback(1, "2026-12-08T19:00:01Z", { disposition })];
    const row = callbackHistoryReporting(logs, evidence({ callbacks: logs }), now)[0];
    expect(row.minutesToCallback).toBeCloseTo(240 + 1 / 60);
    expect(row.slaStatus).toBe("first_late");
    expect(row.isFirstCallbackAttempt).toBe(true);
    expect(row.reportingSlaState).toBe("late");
  });
  it.each(["emailed", "sent_sms"])("%s with invalid timestamp cannot complete an open callback", disposition => {
    const logs = [callback(1, "invalid", { disposition })];
    const row = callbackHistoryReporting(logs, evidence({ callbacks: logs }), now)[0];
    expect(row.slaStatus).toBe("invalid_attempt");
    expect(row.isFirstCallbackAttempt).toBe(false);
    expect(row.reportingSlaState).toBe("overdue");
  });
  it.each([null, "2026-12-08T14:00:00Z", "2026-12-09T16:00:00Z", "invalid"])("keeps invalid attempt %s visibly unavailable", timestamp => {
    const logs = [callback(1, timestamp)];
    const row = callbackHistoryReporting(logs, evidence({ callbacks: logs }), now)[0];
    expect(row.id).toBe(1);
    expect(row.slaStatus).toBe("invalid_attempt");
    expect(row.minutesToCallback).toBeNull();
    expect(row.slaReason).toContain("Unavailable");
  });
  it("does not show success for a valid attempt on an intake without callback SLA", () => {
    const logs = [callback(1, "2026-12-08T16:00:00Z")];
    const row = callbackHistoryReporting(logs, evidence({ calls: [], intakes: [intake(1, { source: "manual" })], callbacks: logs }), now)[0];
    expect(row.slaStatus).toBe("excluded");
    expect(row.minutesToCallback).toBeNull();
  });
  it("marks duplicate and absent evidence unavailable without removing history rows", () => {
    const logs = [callback(1, "2026-12-08T16:00:00Z", { intakeId: 2 }), callback(2, "2026-12-08T16:00:00Z", { intakeId: 99 })];
    const rows = callbackHistoryReporting(logs, evidence({ intakes: [intake(1), intake(2, { aircallCallId: "1" })], callbacks: logs }), now);
    expect(rows).toHaveLength(2);
    expect(rows[0].slaStatus).toBe("excluded");
    expect(rows[1].slaStatus).toBe("unavailable");
  });
});
