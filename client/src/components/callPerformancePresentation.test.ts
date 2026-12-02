import { describe, expect, it, vi } from "vitest";
vi.mock("../../../server/db", () => ({
  getDb: vi.fn(() => {
    throw new Error("No DB in presentation tests");
  }),
}));
import { deriveCallPerformanceDashboard } from "../../../server/callPerformance";
import type {
  ClaimsDeskEvidence,
  MetricCall,
} from "../../../server/claimsDeskMetrics";
import {
  easternPerformanceMonth,
  PERFORMANCE_ROSTER,
  performanceChange,
  performanceHandlerName,
  performanceRate,
  scopedMonthlyTrend,
  scopedPerformance,
  snapshotPeriod,
} from "./callPerformancePresentation";
const now = new Date("2026-12-08T18:00:00Z");
function data() {
  const call = (
    id: number,
    overrides: Partial<MetricCall> = {}
  ): MetricCall => ({
    id,
    aircallCallId: String(id),
    direction: "inbound",
    status: "answered",
    agentName: "MJ Badua",
    startedAt: new Date("2026-12-02T15:00:00Z"),
    endedAt: new Date("2026-12-02T15:01:00Z"),
    handlerId: null,
    agentId: null,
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
  });
  const evidence: ClaimsDeskEvidence = {
    handlers: [],
    intakes: [],
    callbacks: [],
    calls: [
      call(1),
      call(2, { direction: "outbound" }),
      call(3, { agentName: null, status: "voicemail", hasVoicemail: true }),
      call(4, { agentName: "Other department" }),
      call(5, { startedAt: new Date("2026-11-02T15:00:00Z") }),
    ],
  };
  return deriveCallPerformanceDashboard(evidence, "month", "2026-12", now);
}
describe("Call Performance presentation contracts", () => {
  it("preserves 13 unique roster names and confirmed display aliases only", () => {
    expect(new Set(PERFORMANCE_ROSTER).size).toBe(13);
    expect(performanceHandlerName("Mary Joy Badua")).toBe("MJ Badua");
    expect(performanceHandlerName("Carlito Legarde Jr")).toBe(
      "Carlito Legarde"
    );
    expect(performanceHandlerName("Geovanni Cabrera")).toBe("Giovanni Cabrera");
    expect(performanceHandlerName("D'emily Flores")).not.toBe(
      performanceHandlerName("Demily Flores")
    );
  });
  it("uses Eastern month before UTC rollover and distinguishes zero from unavailable", () => {
    expect(easternPerformanceMonth(new Date("2026-12-01T03:00:00Z"))).toBe(
      "2026-11"
    );
    expect(performanceRate(null)).toBe("Unavailable");
    expect(performanceRate(undefined)).toBe("Unavailable");
    expect(performanceRate(0)).toBe("0%");
    expect(performanceChange(null)).toBe("Comparison unavailable");
    expect(performanceChange(0)).toBe("No change");
    expect(performanceChange(-3)).toBe("-3 calls");
  });
  it("retains overall unassigned/other data but never derives handler rates from answered volume", () => {
    const dashboard = data();
    expect(scopedPerformance(dashboard, "all", "all").totals).toBe(
      dashboard.totals
    );
    const handler = scopedPerformance(dashboard, "Processors", "MJ Badua");
    expect(handler.totals).toMatchObject({
      total: 2,
      inbound: 1,
      outbound: 1,
      answered: 1,
      answerRate: null,
      businessHoursAnswerRate: null,
      comparisonCurrentTotal: 2,
      previousTotal: 1,
      volumeChange: 1,
    });
    const trend = scopedMonthlyTrend(dashboard, "Processors", "MJ Badua");
    expect(trend.at(-1)).toMatchObject({
      total: 2,
      inbound: 1,
      outbound: 1,
      answered: 1,
      answerRate: null,
    });
    expect(dashboard.totals.total).toBe(4);
  });
  it("does not invent a 90-day canonical records window or inherit month into rolling input", () => {
    expect(snapshotPeriod("90d", "2026-12")).toBeNull();
    expect(snapshotPeriod("30d", "2026-12")).toEqual({ period: "30d" });
    expect(snapshotPeriod("all", "2026-12")).toEqual({ period: "all" });
    expect(snapshotPeriod("month", "2026-12")).toEqual({
      period: "month",
      month: "2026-12",
    });
  });
});
