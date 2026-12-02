import { getDb } from "./db.js";
import { callHistory, handlers } from "../drizzle/schema";
import { sql } from "drizzle-orm";
import {
  canonicalClaimsDeskName,
  claimsDeskPeriod,
  easternDay,
  isEasternBusinessTime,
  metricPercent,
  normalizeClaimsDeskEvidence,
  type ClaimsDeskEvidence,
} from "./claimsDeskMetrics";
import {
  CLAIMS_DESK_TIME_ZONE,
  type ClaimsDeskSnapshotInput,
} from "../shared/claimsDeskMetrics";

export type PerformancePeriod =
  | NonNullable<ClaimsDeskSnapshotInput["period"]>
  | "90d";
type TeamDefinition = { name: string; members: string[]; aliases: string[] };

/** Named operational roster only. Overall metrics retain every captured call,
 * including unassigned queue calls and other agents, just like Claims Desk. */
export const PERFORMANCE_TEAMS: TeamDefinition[] = [
  {
    name: "Processors",
    members: ["Daryl Ochate", "MJ Badua"],
    aliases: ["daryl ochate", "mj badua", "mary joy badua"],
  },
  {
    name: "Subrogation",
    members: ["Tim Chan", "Daniel Giono"],
    aliases: ["tim chan", "daniel giono"],
  },
  {
    name: "Intake",
    members: ["Ana Padilla", "Bennet Carlos", "Carlito Legarde"],
    aliases: [
      "ana padilla",
      "bennet carlos",
      "carlito legarde",
      "carlito legarde jr",
    ],
  },
  {
    name: "First Party",
    members: ["Jovel Villa", "Annie Ortiz", "Natashia Edulan", "Lorraine Tria"],
    aliases: ["jovel villa", "annie ortiz", "natashia edulan", "lorraine tria"],
  },
  {
    name: "Liability",
    members: ["Giovanni Cabrera", "Jayla Bernard"],
    aliases: ["giovanni cabrera", "geovanni cabrera", "jayla bernard"],
  },
];
const DISPLAY_ALIASES: Record<string, string> = {
  "mary joy badua": "MJ Badua",
  "mj badua": "MJ Badua",
  "carlito legarde jr": "Carlito Legarde",
  "carlito legarde": "Carlito Legarde",
  "geovanni cabrera": "Giovanni Cabrera",
  "giovanni cabrera": "Giovanni Cabrera",
};
const TRACKED_ROSTER = new Set(PERFORMANCE_TEAMS.flatMap(team => team.members));
export function normalizePerformanceAgent(name: string | null | undefined) {
  const value = (name ?? "").trim().replace(/\s+/g, " ");
  if (!value) return "Unassigned";
  const key = value.toLowerCase();
  return (
    DISPLAY_ALIASES[key] ??
    PERFORMANCE_TEAMS.flatMap(team => team.members).find(
      member => member.toLowerCase() === key
    ) ??
    canonicalClaimsDeskName(value)
  );
}
export function teamForAgent(name: string) {
  return (
    PERFORMANCE_TEAMS.find(team =>
      team.aliases.includes(name.trim().toLowerCase())
    )?.name ?? "Other"
  );
}
export function isTrackedPerformanceAgent(name: string | null | undefined) {
  return TRACKED_ROSTER.has(normalizePerformanceAgent(name));
}
/** Legacy helper retained; rates below use the canonical nullable precision. */
export function percentage(numerator: number, denominator: number) {
  return denominator > 0 ? Math.round((numerator / denominator) * 100) : 0;
}
export function change(current: number, previous: number) {
  return current - previous;
}

const RATE_REASON =
  "No durable per-user ringing attempts or actual routed-queue membership are stored. Answering-agent attribution is not offered-call evidence.";
const unavailableRate = {
  offeredCalls: null,
  answerRate: null,
  answerRateAvailable: false,
  denominatorStatus: "unavailable" as const,
  denominatorReason: RATE_REASON,
};
type PerformanceCall = {
  agent: string;
  startedAt: Date;
  direction: string;
  status: string;
  duration: number;
  hasVoicemail: boolean;
};
function summarize(calls: PerformanceCall[]) {
  const inbound = calls.filter(call => call.direction === "inbound");
  const answered = inbound.filter(call => call.status === "answered").length;
  const business = inbound.filter(call =>
    isEasternBusinessTime(call.startedAt)
  );
  const businessHoursAnswered = business.filter(
    call => call.status === "answered"
  ).length;
  return {
    total: calls.length,
    inbound: inbound.length,
    outbound: calls.filter(call => call.direction === "outbound").length,
    answered,
    inboundAnswered: answered,
    missed: inbound.filter(
      call => call.status === "missed" && !call.hasVoicemail
    ).length,
    voicemail: inbound.filter(
      call =>
        call.status !== "answered" &&
        (call.status === "voicemail" || call.hasVoicemail)
    ).length,
    nonAnsweredInbound: inbound.length - answered,
    businessHoursReceived: business.length,
    businessHoursAnswered,
    averageDurationSeconds: calls.length
      ? Math.round(
          calls.reduce((sum, call) => sum + call.duration, 0) / calls.length
        )
      : 0,
  };
}
function monthLabel(month: string) {
  return new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: CLAIMS_DESK_TIME_ZONE,
  });
}
export function performanceDateWindow(
  period: PerformancePeriod,
  now: Date,
  selectedMonth?: string,
  selectedYear?: number
) {
  const validMonth =
    selectedMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(selectedMonth)
      ? selectedMonth
      : undefined;
  // The retained 90-day choice is a rolling, equal-duration window.
  if (period === "90d") {
    const start = new Date(now.getTime() - 90 * 86_400_000);
    return {
      key: period,
      label: "Last 90 days",
      start,
      end: new Date(now),
      comparison: {
        available: true,
        reason: null,
        currentStart: start,
        currentEnd: new Date(now),
        previousStart: new Date(start.getTime() - 90 * 86_400_000),
        previousEnd: start,
      },
    };
  }
  const window = claimsDeskPeriod(
    {
      period,
      ...(validMonth ? { month: validMonth } : {}),
      ...(selectedYear ? { year: selectedYear } : {}),
    },
    now
  );
  return {
    ...window,
    label:
      period === "month"
        ? monthLabel(window.label)
        : period === "all"
          ? "Since tracking began"
          : window.label,
  };
}

/** Pure reporting derivation, also executable against synthetic fixtures. Calls
 * collapse by canonical Aircall identity before any totals/trends are counted. */
export function deriveCallPerformanceDashboard(
  evidence: ClaimsDeskEvidence,
  period: PerformancePeriod = "90d",
  selectedMonth?: string,
  now = new Date(),
  selectedYear?: number
) {
  const window = performanceDateWindow(
    period,
    now,
    selectedMonth,
    selectedYear
  );
  const normalized = normalizeClaimsDeskEvidence(evidence, now);
  const byId = new Map(evidence.calls.map(call => [call.id, call]));
  const calls: PerformanceCall[] = normalized.records
    .filter(row => row.hasCall)
    .map(row => {
      const raw = byId.get(row.callHistoryId!)!;
      const identity = normalized.groups.find(
        handler => handler.id === row.callHandlerId
      );
      return {
        agent: normalizePerformanceAgent(identity?.name ?? raw.agentName),
        startedAt: row.receivedAt,
        direction: row.direction!,
        status: row.callStatus!,
        duration: Number(raw.durationSeconds ?? 0),
        hasVoicemail: row.callVoicemail,
      };
    })
    .filter(call => call.startedAt < now);
  const inWindow = (start: Date | null, end: Date) =>
    calls.filter(
      call => (!start || call.startedAt >= start) && call.startedAt < end
    );
  const current = inWindow(window.start, window.end);
  const comparisonCurrent = window.comparison.available
    ? inWindow(window.comparison.currentStart, window.comparison.currentEnd)
    : [];
  const previous =
    window.comparison.available &&
    window.comparison.previousStart &&
    window.comparison.previousEnd
      ? inWindow(window.comparison.previousStart, window.comparison.previousEnd)
      : [];
  const volumeComparison = (
    currentCalls: PerformanceCall[],
    previousCalls: PerformanceCall[]
  ) => ({
    comparisonCurrentTotal: window.comparison.available
      ? currentCalls.length
      : null,
    previousTotal: window.comparison.available ? previousCalls.length : null,
    volumeChange: window.comparison.available
      ? currentCalls.length - previousCalls.length
      : null,
  });
  const agents = Array.from(TRACKED_ROSTER)
    .map(agent => {
      const scoped = (rows: PerformanceCall[]) =>
        rows.filter(call => call.agent === agent);
      const comparison = volumeComparison(
        scoped(comparisonCurrent),
        scoped(previous)
      );
      return {
        agent,
        team: teamForAgent(agent),
        ...summarize(scoped(current)),
        ...unavailableRate,
        ...comparison,
        totalChange: comparison.volumeChange,
        previousAnswerRate: null,
        answerRateChange: null,
      };
    })
    .sort(
      (a, b) =>
        PERFORMANCE_TEAMS.findIndex(team => team.name === a.team) -
          PERFORMANCE_TEAMS.findIndex(team => team.name === b.team) ||
        b.total - a.total ||
        a.agent.localeCompare(b.agent)
    );
  const teams = PERFORMANCE_TEAMS.map(team => {
    const scoped = (rows: PerformanceCall[]) =>
      rows.filter(call => team.members.includes(call.agent));
    return {
      name: team.name,
      members: team.members,
      ...summarize(scoped(current)),
      ...unavailableRate,
      ...volumeComparison(scoped(comparisonCurrent), scoped(previous)),
    };
  });
  const overall = (rows: PerformanceCall[]) => {
    const totals = summarize(rows);
    return {
      ...totals,
      inboundReceived: totals.inbound,
      answerRate: metricPercent(totals.answered, totals.inbound),
      businessHoursAnswerRate: metricPercent(
        totals.businessHoursAnswered,
        totals.businessHoursReceived
      ),
    };
  };
  const byMonth = new Map<string, PerformanceCall[]>();
  for (const call of calls) {
    const month = easternDay(call.startedAt).slice(0, 7);
    const bucket = byMonth.get(month) ?? [];
    bucket.push(call);
    byMonth.set(month, bucket);
  }
  const monthlyTrend = Array.from(byMonth.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, rows]) => ({
      month,
      ...overall(rows),
      agentTotals: Array.from(TRACKED_ROSTER).map(agent => ({
        agent,
        team: teamForAgent(agent),
        ...summarize(rows.filter(call => call.agent === agent)),
        ...unavailableRate,
      })),
    }));
  const named = summarize(
    current.filter(call => TRACKED_ROSTER.has(call.agent))
  );
  const unassigned = overall(
    current.filter(call => call.agent === "Unassigned")
  );
  const other = overall(
    current.filter(
      call => call.agent !== "Unassigned" && !TRACKED_ROSTER.has(call.agent)
    )
  );
  const currentComparisonTotals = window.comparison.available
    ? overall(comparisonCurrent)
    : null;
  const previousComparisonTotals = window.comparison.available
    ? overall(previous)
    : null;
  return {
    period,
    selectedMonth:
      period === "month" ? easternDay(window.start!).slice(0, 7) : null,
    periodLabel: window.label,
    previousPeriodLabel:
      period === "month"
        ? monthLabel(easternDay(window.comparison.previousStart!).slice(0, 7))
        : period === "all"
          ? "No prior comparison"
          : period === "30d" || period === "90d"
            ? `Previous ${period === "30d" ? 30 : 90} days`
            : period === "today"
              ? "Same weekday last week"
              : period === "week"
                ? "Previous week"
                : period === "ytd"
                  ? "Prior year"
                  : "Previous calendar period",
    generatedAt: now,
    earliestMonth: monthlyTrend[0]?.month ?? null,
    availableMonths: monthlyTrend.map(row => row.month),
    comparison: {
      ...window.comparison,
      current: currentComparisonTotals,
      previous: previousComparisonTotals,
      answerRateChange:
        currentComparisonTotals?.answerRate != null &&
        previousComparisonTotals?.answerRate != null
          ? currentComparisonTotals.answerRate -
            previousComparisonTotals.answerRate
          : null,
    },
    totals: {
      ...overall(current),
      ...volumeComparison(comparisonCurrent, previous),
    },
    unassigned,
    other,
    teams,
    agents,
    monthlyTrend,
    reconciliation: {
      namedRoster: named,
      unassigned,
      other,
      duplicateCallsCollapsed: normalized.duplicateCallsCollapsed,
    },
    methodology:
      "Overall totals use all captured call_history, deduplicated by Aircall call ID with the same completed/latest-row rule as the canonical Claims Desk snapshot. Overall answer rate is inbound answered / inbound received, including unassigned queue calls and other captured agents; outbound volume is separate. Business hours are Monday–Friday 9am–6pm Eastern (DST-aware). Only the configured Processors, Subrogation, Intake, First Party, and Liability roster appears in named team/handler views. Attribution is recorded call ownership, not proof of calls actually offered/rang. Team/handler offered-call denominators and answer rates are unavailable. Month comparisons use equal elapsed durations from Eastern month starts, clamped to the shorter month; days 1–3 of the current month show Not enough data yet. Full selected-period volumes remain intact. Changes describe recorded movement, not a cause.",
    limitations: [
      { code: "ring_data_unavailable", message: RATE_REASON },
      {
        code: "captured_history_only",
        message:
          "Locally captured history only; not a certified full-day reconciliation with Aircall. No queue-call membership is invented or filtered out.",
      },
      ...(normalized.groups.some(handler =>
        /d'?emily flores/i.test(handler.name)
      )
        ? [
            {
              code: "identity_confirmation_required",
              message:
                "D'emily and Demily Flores remain separate identities pending confirmation.",
            },
          ]
        : []),
    ],
  };
}

/** SELECT-only, privacy-minimized, consistent reporting snapshot. No operational
 * capture/assignment changes and no Aircall requests. */
export async function collectCallPerformanceEvidence(
  details = false
): Promise<ClaimsDeskEvidence> {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db.transaction(
    async tx => {
      const roster = await tx
        .select({
          id: handlers.id,
          name: handlers.name,
          aircallUserId: handlers.aircallUserId,
          active: handlers.active,
        })
        .from(handlers);
      const calls = await tx
        .select({
          id: callHistory.id,
          aircallCallId: callHistory.aircallCallId,
          direction: callHistory.direction,
          status: callHistory.status,
          startedAt: callHistory.startedAt,
          endedAt: callHistory.endedAt,
          handlerId: callHistory.handlerId,
          agentId: callHistory.agentId,
          agentName: callHistory.agentName,
          durationSeconds: callHistory.durationSeconds,
          ...(details
            ? {
                callerName: callHistory.callerName,
                callerPhone: callHistory.callerPhone,
                callerOrg: callHistory.callerOrg,
                callerType: callHistory.callerType,
                callSummary: callHistory.callSummary,
              }
            : {}),
          hasVoicemail: sql<number>`CASE WHEN ${callHistory.voicemailUrl} IS NOT NULL AND ${callHistory.voicemailUrl} <> '' THEN 1 ELSE 0 END`,
        })
        .from(callHistory);
      return {
        handlers: roster,
        calls: calls.map(call => ({
          ...call,
          intakeRecordId: null,
          hasVoicemail: Boolean(call.hasVoicemail),
          callerName: call.callerName ?? null,
          callerPhone: call.callerPhone ?? null,
          callerOrg: call.callerOrg ?? null,
          callerType: call.callerType ?? null,
          callSummary: call.callSummary ?? null,
          callSource: null,
        })),
        intakes: [],
        callbacks: [],
      };
    },
    { isolationLevel: "repeatable read", withConsistentSnapshot: true }
  );
}

export async function getCallPerformanceDashboard(
  period: PerformancePeriod = "90d",
  selectedMonth?: string,
  now = new Date(),
  selectedYear?: number
) {
  const evidence = await collectCallPerformanceEvidence();
  return deriveCallPerformanceDashboard(
    evidence,
    period,
    selectedMonth,
    now,
    selectedYear
  );
}

export type CallPerformanceRecordsInput = {
  period: PerformancePeriod;
  month?: string;
  year?: number;
  team?: string;
  handler?: string;
  selection?: "calls" | "answered" | "unanswered" | "business_inbound";
  cohort?: "selected" | "comparison_current" | "comparison_previous";
  offset?: number;
  limit?: number;
};

/** Exact call-only cohort: uses the identical deduplication, call ownership and
 * period boundaries as the dashboard, never intake ownership or a substitute period. */
export function deriveCallPerformanceRecords(
  evidence: ClaimsDeskEvidence,
  input: CallPerformanceRecordsInput,
  now = new Date()
) {
  const normalized = normalizeClaimsDeskEvidence(
    { ...evidence, intakes: [], callbacks: [] },
    now
  );
  const window = performanceDateWindow(
    input.period,
    now,
    input.month,
    input.year
  );
  const cohort = input.cohort ?? "selected";
  const start =
    cohort === "comparison_previous"
      ? window.comparison.previousStart
      : cohort === "comparison_current"
        ? window.comparison.currentStart
        : window.start;
  const end =
    cohort === "comparison_previous"
      ? window.comparison.previousEnd
      : cohort === "comparison_current"
        ? window.comparison.currentEnd
        : window.end;
  const rawById = new Map(evidence.calls.map(call => [call.id, call]));
  const matches = normalized.records
    .filter(row => {
      if (
        !row.hasCall ||
        !end ||
        row.receivedAt >= now ||
        (start && row.receivedAt < start) ||
        row.receivedAt >= end ||
        (cohort !== "selected" && !window.comparison.available)
      )
        return false;
      const raw = rawById.get(row.callHistoryId!)!;
      const identity = normalized.groups.find(
        group => group.id === row.callHandlerId
      );
      const agent = normalizePerformanceAgent(identity?.name ?? raw.agentName);
      if (
        input.team &&
        input.team !== "all" &&
        teamForAgent(agent) !== input.team
      )
        return false;
      if (input.handler && input.handler !== "all" && agent !== input.handler)
        return false;
      if (input.selection === "answered")
        return row.direction === "inbound" && row.callStatus === "answered";
      if (input.selection === "unanswered")
        return row.direction === "inbound" && row.callStatus !== "answered";
      if (input.selection === "business_inbound")
        return (
          row.direction === "inbound" && isEasternBusinessTime(row.receivedAt)
        );
      return true;
    })
    .sort(
      (a, b) =>
        b.receivedAt.getTime() - a.receivedAt.getTime() ||
        b.callHistoryId! - a.callHistoryId!
    );
  const offset = input.offset ?? 0,
    limit = input.limit ?? 5;
  return {
    rows: matches.slice(offset, offset + limit),
    total: matches.length,
    offset,
    limit,
    selection: "inbound" as const,
    day: null,
    week: null,
  };
}

export async function getCallPerformanceRecords(
  input: CallPerformanceRecordsInput,
  now = new Date()
) {
  return deriveCallPerformanceRecords(
    await collectCallPerformanceEvidence(true),
    input,
    now
  );
}
export type CallPerformanceDashboard = ReturnType<
  typeof deriveCallPerformanceDashboard
>;
