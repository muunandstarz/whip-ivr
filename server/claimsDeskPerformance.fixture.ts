import type { ClaimsDeskEvidence, MetricCall } from "./claimsDeskMetrics";
import type { ClaimsDeskScope } from "../shared/claimsDeskMetrics";

export const performanceFixtureNow = new Date("2026-08-10T18:00:00Z");
export const performanceFixtureScope: ClaimsDeskScope = {
  kind: "all",
  handlerId: null,
  handlerName: null,
  sourceHandlerIds: [],
};
export function syntheticPerformanceCall(
  id: number,
  date: string,
  status = "answered",
  overrides: Partial<MetricCall> = {}
): MetricCall {
  return {
    id,
    aircallCallId: `synthetic-${id}`,
    direction: "inbound",
    status,
    startedAt: new Date(date),
    endedAt: new Date(date),
    handlerId: 1,
    agentId: 101,
    agentName: "Synthetic Handler A",
    intakeRecordId: null,
    hasVoicemail: status === "voicemail",
    callerName: "Synthetic caller",
    callerPhone: null,
    callerOrg: null,
    callerType: "member",
    callSummary: "Synthetic test evidence; not an operational/source record",
    callSource: "ring_group",
    ...overrides,
  };
}
export const performanceSyntheticEvidence: ClaimsDeskEvidence = {
  handlers: [
    { id: 1, name: "Synthetic Handler A", aircallUserId: 101, active: true },
    { id: 2, name: "Synthetic Handler B", aircallUserId: 102, active: true },
  ],
  calls: [
    syntheticPerformanceCall(1, "2026-01-05T15:00:00Z"),
    syntheticPerformanceCall(2, "2026-01-06T15:00:00Z", "missed"),
    syntheticPerformanceCall(3, "2026-07-06T14:00:00Z"),
    syntheticPerformanceCall(4, "2026-07-07T12:59:59Z", "missed"),
    syntheticPerformanceCall(5, "2026-07-07T13:00:00Z", "abandoned", {
      waitTimeSeconds: 10,
      waitTimeProvenance: "verified_source_wait",
    }),
    syntheticPerformanceCall(6, "2026-07-07T22:00:00Z", "abandoned", {
      waitTimeSeconds: 45,
      waitTimeProvenance: "verified_source_wait",
    }),
    syntheticPerformanceCall(7, "2026-07-11T14:00:00Z", "voicemail"),
    syntheticPerformanceCall(8, "2026-07-13T14:00:00Z", "transferred"),
    syntheticPerformanceCall(9, "2026-07-14T14:00:00Z", "abandoned", {
      waitTimeSeconds: 0,
      durationSeconds: 500,
      waitTimeProvenance: "verified_source_wait",
    }),
    syntheticPerformanceCall(10, "2026-07-15T14:00:00Z", "abandoned", {
      waitTimeSeconds: 180,
      durationSeconds: 600,
    }),
    syntheticPerformanceCall(11, "2026-07-16T14:00:00Z", "abandoned", {
      waitTimeSeconds: 120,
      waitTimeProvenance: "verified_source_wait",
      handlerId: 2,
      agentId: 102,
      agentName: "Synthetic Handler B",
    }),
    syntheticPerformanceCall(12, "2025-01-06T15:00:00Z"),
    syntheticPerformanceCall(13, "2025-02-06T15:00:00Z", "missed"),
  ],
  intakes: [],
  callbacks: [],
};
