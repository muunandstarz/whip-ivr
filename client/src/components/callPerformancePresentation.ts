import type { CallPerformanceDashboard } from "../../../server/callPerformance";
import type {
  ClaimsDeskRecord,
  ClaimsDeskSnapshotInput,
} from "@shared/claimsDeskMetrics";

export type LegacyPerformancePeriod = "month" | "30d" | "90d" | "all";
export type PerformancePeriod =
  | LegacyPerformancePeriod
  | "today"
  | "week"
  | "q1"
  | "q2"
  | "q3"
  | "q4"
  | "h1"
  | "h2"
  | "ytd";
export function isLegacyPerformancePeriod(
  period: PerformancePeriod
): period is LegacyPerformancePeriod {
  return ["month", "30d", "90d", "all"].includes(period);
}
export function performanceUsesYear(period: PerformancePeriod) {
  return ["month", "q1", "q2", "q3", "q4", "h1", "h2", "ytd"].includes(period);
}
export const CLAIMS_PULSE_URL =
  "https://claude.ai/artifact/D4cSrZQwaMKCtiooyq8EQg";
export const PERFORMANCE_ROSTER = [
  "Daryl Ochate",
  "MJ Badua",
  "Tim Chan",
  "Daniel Giono",
  "Ana Padilla",
  "Bennet Carlos",
  "Carlito Legarde",
  "Jovel Villa",
  "Annie Ortiz",
  "Natashia Edulan",
  "Lorraine Tria",
  "Giovanni Cabrera",
  "Jayla Bernard",
];
export const performanceFocus =
  "rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
export const performancePanel =
  "rounded-xl border border-border bg-card text-card-foreground shadow-sm";

/** Confirmed presentation aliases only; never merge the unconfirmed D'emily/Demily identities. */
export function performanceHandlerName(name: string) {
  const normalized = name.trim().replace(/\s+/g, " ");
  if (/^(mj|mary joy) badua$/i.test(normalized)) return "MJ Badua";
  if (/^carlito legarde(?: jr)?$/i.test(normalized)) return "Carlito Legarde";
  if (/^geovanni cabrera$/i.test(normalized)) return "Giovanni Cabrera";
  return normalized;
}

export function easternPerformanceMonth(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  return `${parts.find(p => p.type === "year")!.value}-${parts.find(p => p.type === "month")!.value}`;
}
export function performanceMonthLabel(month: string) {
  return new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "America/New_York",
  });
}
export function performanceDateLabel(value: Date | string | null) {
  return value
    ? new Date(value).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "America/New_York",
        timeZoneName: "short",
      })
    : "Tracking start";
}
export function performanceRate(value: number | null | undefined) {
  return value == null
    ? "Unavailable"
    : `${value.toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
}
export function performanceQueueWait(
  record: Pick<ClaimsDeskRecord, "waitTimeSeconds" | "waitTimeEvidence">
) {
  const seconds = record.waitTimeSeconds;
  return record.waitTimeEvidence === "verified_source_wait" &&
    typeof seconds === "number" &&
    Number.isFinite(seconds) &&
    seconds > 0
    ? `${seconds.toLocaleString("en-US", { maximumFractionDigits: 1 })}s verified source queue wait`
    : "Queue wait unavailable · unknown source evidence";
}
export function performanceChange(value: number | null, suffix = " calls") {
  return value == null
    ? "Comparison unavailable"
    : value === 0
      ? `No change${suffix === " pp" ? " (pp)" : ""}`
      : `${value > 0 ? "+" : ""}${Number(value.toFixed(1)).toLocaleString()}${suffix}`;
}
export function snapshotPeriod(
  period: PerformancePeriod,
  month: string,
  year = Number(month.slice(0, 4))
): Pick<ClaimsDeskSnapshotInput, "period" | "month" | "year"> | null {
  // The canonical record contract has no 90-day selection. Never substitute 30 days.
  return period === "90d"
    ? null
    : {
        period,
        ...(period === "month"
          ? { month }
          : performanceUsesYear(period)
            ? { year }
            : {}),
      };
}
export function scopedPerformance(
  data: CallPerformanceDashboard,
  team: string,
  handler: string
) {
  const overall = team === "all" && handler === "all";
  const agents = data.agents.filter(
    row =>
      (team === "all" || row.team === team) &&
      (handler === "all" || row.agent === handler)
  );
  if (overall) return { overall, agents, totals: data.totals };
  const sum = (
    field:
      | "total"
      | "inbound"
      | "outbound"
      | "answered"
      | "nonAnsweredInbound"
      | "missed"
      | "voicemail"
      | "businessHoursReceived"
      | "businessHoursAnswered"
  ) => agents.reduce((total, row) => total + row[field], 0);
  const comparisonSum = (
    field: "comparisonCurrentTotal" | "previousTotal" | "totalChange"
  ) =>
    data.comparison.available
      ? agents.reduce((total, row) => total + (row[field] ?? 0), 0)
      : null;
  return {
    overall,
    agents,
    totals: {
      total: sum("total"),
      inbound: sum("inbound"),
      outbound: sum("outbound"),
      answered: sum("answered"),
      nonAnsweredInbound: sum("nonAnsweredInbound"),
      missed: sum("missed"),
      voicemail: sum("voicemail"),
      businessHoursReceived: sum("businessHoursReceived"),
      businessHoursAnswered: sum("businessHoursAnswered"),
      answerRate: null,
      businessHoursAnswerRate: null,
      comparisonCurrentTotal: comparisonSum("comparisonCurrentTotal"),
      previousTotal: comparisonSum("previousTotal"),
      volumeChange: comparisonSum("totalChange"),
    },
  };
}
export function scopedMonthlyTrend(
  data: CallPerformanceDashboard,
  team: string,
  handler: string
) {
  const overall = team === "all" && handler === "all";
  return data.monthlyTrend.map(row => {
    if (overall) return row;
    const agents = row.agentTotals.filter(
      agent =>
        (team === "all" || agent.team === team) &&
        (handler === "all" || agent.agent === handler)
    );
    const sum = (
      field:
        | "total"
        | "inbound"
        | "outbound"
        | "answered"
        | "nonAnsweredInbound"
        | "voicemail"
    ) => agents.reduce((total, agent) => total + agent[field], 0);
    return {
      ...row,
      total: sum("total"),
      inbound: sum("inbound"),
      outbound: sum("outbound"),
      answered: sum("answered"),
      nonAnsweredInbound: sum("nonAnsweredInbound"),
      voicemail: sum("voicemail"),
      answerRate: null,
      businessHoursAnswerRate: null,
    };
  });
}
