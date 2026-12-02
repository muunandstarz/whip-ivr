import type {
  ClaimsDeskPerformance,
  ClaimsDeskPerformanceComparison,
  ClaimsDeskPerformanceWindow,
  ClaimsDeskPeriod,
  ClaimsDeskRecord,
  ClaimsDeskScope,
  ClaimsDeskSnapshotInput,
  ClaimsDeskTimeWindow,
  ClaimsDeskWaitBucket,
} from "../shared/claimsDeskMetrics";
import {
  claimsDeskPeriod,
  easternDate,
  easternDay,
  easternParts,
  metricPercent,
  shiftDay,
} from "./claimsDeskMetrics";

/** Receipt-time classification, not an explanation of why a call went unanswered. */
export function claimsDeskReceivedTimeWindow(date: Date): ClaimsDeskTimeWindow {
  const day = new Date(`${easternDay(date)}T12:00:00Z`).getUTCDay();
  const hour = easternParts(date).hour;
  return day === 0 || day === 6
    ? "weekend"
    : hour < 9
      ? "before_hours"
      : hour >= 18
        ? "after_hours"
        : "business_hours";
}

export function verifiedClaimsDeskWait(call?: {
  waitTimeSeconds?: number | null;
  waitTimeProvenance?: "verified_source_wait" | null;
}): number | null {
  const seconds = call?.waitTimeSeconds;
  return call?.waitTimeProvenance === "verified_source_wait" &&
    typeof seconds === "number" &&
    Number.isFinite(seconds) &&
    seconds > 0
    ? seconds
    : null;
}

export function claimsDeskWaitBucket(
  seconds: number | null | undefined
): ClaimsDeskWaitBucket {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0)
    return "unknown";
  return seconds < 15
    ? "under_15s"
    : seconds < 30
      ? "15_29s"
      : seconds < 60
        ? "30_59s"
        : seconds < 120
          ? "60_119s"
          : "120s_plus";
}

const coverageReason =
  "Retained local inbound history only; complete Aircall offered-call coverage is not verified. No retained records is not proof of zero offered calls.";
const timeWindows: [ClaimsDeskTimeWindow, string][] = [
  ["business_hours", "Weekdays 9am–6pm ET"],
  ["before_hours", "Weekdays before 9am ET"],
  ["after_hours", "Weekdays from 6pm ET"],
  ["weekend", "Weekend ET"],
];
const waitBuckets: [ClaimsDeskWaitBucket, string][] = [
  ["under_15s", "Under 15 seconds"],
  ["15_29s", "15–under 30 seconds"],
  ["30_59s", "30–under 60 seconds"],
  ["60_119s", "60–under 120 seconds"],
  ["120s_plus", "120 seconds or more"],
  ["unknown", "Unknown wait"],
];
type PerformanceRecord = Pick<
  ClaimsDeskRecord,
  | "receivedAt"
  | "callStatus"
  | "waitTimeSeconds"
  | "waitTimeEvidence"
  | "receivedTimeWindow"
>;

/** This helper receives ONLY already-authorized inbound records, never raw unscope-filtered evidence. */
export function deriveClaimsDeskPerformance(
  inboundRecords: PerformanceRecord[],
  input: ClaimsDeskSnapshotInput,
  now: Date,
  scope: ClaimsDeskScope,
  selectedPeriod: ClaimsDeskPeriod = claimsDeskPeriod(input, now)
): ClaimsDeskPerformance {
  const receivedWindows = new Map(
    inboundRecords.map(r => [
      r,
      r.receivedTimeWindow ?? claimsDeskReceivedTimeWindow(r.receivedAt),
    ])
  );
  const rowsIn = (start: Date | null, end: Date) =>
    inboundRecords.filter(
      r =>
        (!start || r.receivedAt >= start) &&
        r.receivedAt < end &&
        r.receivedAt <= now
    );
  const window = (
    period: ClaimsDeskPeriod,
    overrides: {
      start?: Date | null;
      end?: Date;
      label?: string;
      selection?: ClaimsDeskSnapshotInput;
    } = {}
  ): ClaimsDeskPerformanceWindow => {
    const start =
      overrides.start === undefined ? period.start : overrides.start;
    const candidateEnd = overrides.end ?? period.end;
    const end = start && candidateEnd < start ? new Date(start) : candidateEnd;
    const scheduledEnd = period.scheduledEnd ?? period.end;
    const future = !!start && (start >= now || end <= start);
    const rows = future ? [] : rowsIn(start, end);
    const answered = rows.filter(r => r.callStatus === "answered").length;
    const business = rows.filter(
      r => receivedWindows.get(r) === "business_hours"
    );
    const businessAnswered = business.filter(
      r => r.callStatus === "answered"
    ).length;
    const hasRecords = rows.length > 0;
    return {
      key: period.key,
      label: overrides.label ?? period.label,
      start,
      end,
      scheduledEnd,
      status: future ? "future" : hasRecords ? "recorded" : "no_records",
      partial: end < scheduledEnd,
      elapsedSeconds: start
        ? Math.max(0, end.getTime() - start.getTime()) / 1000
        : 0,
      coverage: "unverified",
      coverageReason,
      inboundReceived: hasRecords ? rows.length : null,
      inboundAnswered: hasRecords ? answered : null,
      inboundUnanswered: hasRecords ? rows.length - answered : null,
      answerRate:
        hasRecords && scope.kind === "all"
          ? metricPercent(answered, rows.length)
          : null,
      businessHoursReceived: hasRecords ? business.length : null,
      businessHoursAnswered: hasRecords ? businessAnswered : null,
      businessHoursAnswerRate:
        scope.kind === "all"
          ? metricPercent(businessAnswered, business.length)
          : null,
      ...(overrides.selection ? { selection: {
        ...overrides.selection,
        ...(input.receivedWithinHours !== undefined ? { receivedWithinHours: input.receivedWithinHours } : {}),
        ...(input.receivedAgeBucket ? { receivedAgeBucket: input.receivedAgeBucket } : {}),
      } } : {}),
    };
  };
  const priorLabel = (period: ClaimsDeskPeriod) => {
    const start = period.comparison.previousStart;
    const end = period.comparison.previousEnd;
    return start && end
      ? `Previous equal elapsed: ${easternDay(start)} to ${easternDay(end)} ET`
      : "Previous period unavailable";
  };
  const comparison = (
    period: ClaimsDeskPeriod,
    label: string
  ): ClaimsDeskPerformanceComparison => {
    const boundaries = period.comparison;
    const current = window(period, {
      start: boundaries.currentStart,
      end: boundaries.currentEnd,
      label: `${period.label} — equal elapsed comparison window`,
    });
    const previous =
      boundaries.previousStart && boundaries.previousEnd
        ? window(
            {
              ...period,
              key: `${period.key}_previous`,
              label: priorLabel(period),
              start: boundaries.previousStart,
              end: boundaries.previousEnd,
              scheduledEnd: period.start ?? boundaries.previousEnd,
            },
            { label: priorLabel(period) }
          )
        : null;
    let reason = input.receivedWithinHours !== undefined || input.receivedAgeBucket
      ? "Historical comparison unavailable for a restricted received-age cohort; select all received history to compare equal elapsed periods"
      : boundaries.reason;
    if (
      !reason &&
      (current.status === "future" || previous?.status === "future")
    )
      reason = "Both periods must have elapsed before comparison";
    if (
      !reason &&
      (current.status !== "recorded" || previous?.status !== "recorded")
    )
      reason =
        "No retained inbound records in one or both comparison windows; missing coverage is not zero";
    const available =
      boundaries.available &&
      !reason &&
      current.status === "recorded" &&
      previous?.status === "recorded";
    const difference = (
      key: "inboundReceived" | "inboundAnswered" | "inboundUnanswered"
    ) =>
      available && previous && current[key] !== null && previous[key] !== null
        ? current[key]! - previous[key]!
        : null;
    const receivedChange = difference("inboundReceived");
    return {
      available: Boolean(available),
      basis: available ? "equal_elapsed" : "unavailable",
      label,
      reason: reason ?? (available ? null : "Comparison unavailable"),
      current,
      previous,
      receivedChange,
      answeredChange: difference("inboundAnswered"),
      unansweredChange: difference("inboundUnanswered"),
      answerRateChangePoints:
        available &&
        previous?.answerRate !== null &&
        previous?.answerRate !== undefined &&
        current.answerRate !== null
          ? Math.round((current.answerRate - previous.answerRate) * 10) / 10
          : null,
      percentReceivedChange:
        receivedChange !== null &&
        previous?.inboundReceived &&
        previous.inboundReceived > 0
          ? Math.round((receivedChange * 1000) / previous.inboundReceived) / 10
          : null,
    };
  };
  const calendarKey = input.period ?? "month";
  const usesYear = [
    "month",
    "q1",
    "q2",
    "q3",
    "q4",
    "h1",
    "h2",
    "ytd",
  ].includes(calendarKey);
  const year =
    calendarKey === "month" && input.month
      ? Number(input.month.slice(0, 4))
      : usesYear
        ? (input.year ?? easternParts(now).year)
        : easternParts(now).year;
  const calendarPeriods = (["q1", "q2", "q3", "q4", "h1", "h2"] as const).map(
    period =>
      window(claimsDeskPeriod({ period, year }, now), {
        selection: { period, year, selection: "inbound" },
      })
  );
  const ytdPeriod = claimsDeskPeriod({ period: "ytd", year }, now);
  const h2Period = claimsDeskPeriod({ period: "h2", year }, now);
  const startDay = `${year}-01-01`;
  const nextYearDay = `${year + 1}-01-01`;
  const daysInYear = Math.round(
    (Date.parse(`${nextYearDay}T12:00:00Z`) -
      Date.parse(`${startDay}T12:00:00Z`)) /
      86_400_000
  );
  const yearStart = easternDate(startDay),
    yearEnd = easternDate(nextYearDay);
  const clippedNow = new Date(
    Math.max(yearStart.getTime(), Math.min(now.getTime(), yearEnd.getTime()))
  );
  const elapsedDay = easternDay(clippedNow);
  const dayStart = easternDate(elapsedDay),
    dayEnd = easternDate(shiftDay(elapsedDay, 1));
  const elapsedDays = Math.min(
    daysInYear,
    Math.max(
      0,
      (Date.parse(`${elapsedDay}T12:00:00Z`) -
        Date.parse(`${startDay}T12:00:00Z`)) /
        86_400_000 +
        (clippedNow.getTime() - dayStart.getTime()) /
          (dayEnd.getTime() - dayStart.getTime())
    )
  );
  const selectedRows = rowsIn(selectedPeriod.start, selectedPeriod.end);
  const unanswered = selectedRows.filter(r => r.callStatus !== "answered");
  const abandoned = unanswered.filter(r => r.callStatus === "abandoned");
  // Defense in depth: only normalized verified provenance contributes to statistics.
  const waitFor = (r: PerformanceRecord) =>
    r.waitTimeEvidence === "verified_source_wait"
      ? verifiedClaimsDeskWait({
          waitTimeSeconds: r.waitTimeSeconds,
          waitTimeProvenance: "verified_source_wait",
        })
      : null;
  const knownWaits = abandoned
    .flatMap(r => {
      const wait = waitFor(r);
      return wait === null ? [] : [wait];
    })
    .sort((a, b) => a - b);
  const unknownWaitCount = abandoned.length - knownWaits.length;
  const mid = Math.floor(knownWaits.length / 2);
  const medianSeconds = !knownWaits.length
    ? null
    : knownWaits.length % 2
      ? knownWaits[mid]
      : (knownWaits[mid - 1] + knownWaits[mid]) / 2;
  return {
    selected: window(selectedPeriod, {
      selection: {
        period: input.period ?? "month",
        ...(input.month ? { month: input.month } : {}),
        ...(input.year !== undefined ? { year: input.year } : {}),
        selection: "inbound",
      },
    }),
    comparison: comparison(
      selectedPeriod,
      "Selected period vs previous equal elapsed recorded history"
    ),
    halfYearComparison: comparison(
      h2Period,
      `${year} H2 vs H1 — equal elapsed observed time`
    ),
    calendarPeriods,
    ytdProgress: {
      year,
      calendarElapsedPercent:
        Math.round((elapsedDays / daysInYear) * 1000) / 10,
      elapsedDays,
      daysInYear,
      targetStatus: "not_configured",
      current: window(ytdPeriod, {
        selection: { period: "ytd", year, selection: "inbound" },
      }),
      comparison: comparison(
        ytdPeriod,
        `${year} YTD vs ${year - 1} — equal elapsed recorded history`
      ),
      months: Array.from({ length: 12 }, (_, index) => {
        const month = `${year}-${String(index + 1).padStart(2, "0")}`;
        return window(claimsDeskPeriod({ period: "month", month }, now), {
          label: month,
          selection: { period: "month", month, selection: "inbound" },
        });
      }),
    },
    unanswered: {
      total: unanswered.length,
      denominator: selectedRows.length,
      percentOfInbound:
        scope.kind === "all"
          ? metricPercent(unanswered.length, selectedRows.length)
          : null,
      byTimeWindow: timeWindows.map(([timeWindow, label]) => {
        const count = unanswered.filter(
          r => receivedWindows.get(r) === timeWindow
        ).length;
        return {
          timeWindow,
          label,
          count,
          percentOfUnanswered: metricPercent(count, unanswered.length),
          selection: { selection: "inbound_missed", timeWindow },
        };
      }),
      byOutcome: Array.from(
        new Set(unanswered.map(r => r.callStatus ?? "unknown"))
      )
        .sort()
        .map(status => {
          const count = unanswered.filter(
            r => (r.callStatus ?? "unknown") === status
          ).length;
          return {
            status,
            count,
            percentOfUnanswered: metricPercent(count, unanswered.length),
            selection: { selection: "inbound_missed", callStatus: status },
          };
        }),
      abandonedWait: {
        status: !knownWaits.length
          ? "unavailable"
          : unknownWaitCount
            ? "partial"
            : "available",
        totalAbandoned: abandoned.length,
        knownWaitCount: knownWaits.length,
        unknownWaitCount,
        medianSeconds,
        buckets: waitBuckets.map(([key, label]) => {
          const count = abandoned.filter(
            r => claimsDeskWaitBucket(waitFor(r)) === key
          ).length;
          return {
            key,
            label,
            count,
            percentOfKnown:
              key === "unknown"
                ? null
                : metricPercent(count, knownWaits.length),
            selection: {
              selection: "inbound_missed",
              callStatus: "abandoned",
              waitBucket: key,
            },
          };
        }),
        reason:
          "Wait is available only for finite positive source wait values with verified provenance. Default zero, absent/invalid/unverified values are unknown. Median and percentages use known waits only; total call duration is never substituted. Abandoned is the stored outcome, not a verified reason or proof of when an agent was rung.",
      },
    },
    historicalAvailability: {
      status: "unavailable",
      reason:
        "Historical availability and reason-coded away intervals are not retained here. Call gaps cannot identify lunch, agents unavailable for over an hour, who extended away, or which users were offered a call. Verify retained availability events before attributing a cause.",
    },
  };
}
