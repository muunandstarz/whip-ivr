export type DailyCallAggregate = {
  day: string;
  total: number;
  answered: number;
  missed: number;
  voicemail: number;
};

/** The API groups dates in the database timezone; never shift these date keys. */
export function analyticsDateKey(
  value: string | null | undefined
): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
    ? value
    : null;
}

export function analyticsDateLabel(value: string | null | undefined): string {
  const key = analyticsDateKey(value);
  return key
    ? new Date(`${key}T00:00:00Z`).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      })
    : "Date unavailable";
}

export function analyticsMonthLabel(month: string): string {
  const key = analyticsDateKey(`${month}-01`);
  return key
    ? new Date(`${key}T00:00:00Z`).toLocaleDateString(undefined, {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })
    : "Period unavailable";
}

export function availableAnalyticsMonths(
  rows: ReadonlyArray<{ day: string | null }>
): string[] {
  return Array.from(
    new Set(
      rows
        .map(row => analyticsDateKey(row.day)?.slice(0, 7))
        .filter((month): month is string => Boolean(month))
    )
  )
    .sort()
    .reverse();
}

export function selectAnalyticsDays<T extends { day: string | null }>(
  rows: readonly T[],
  period: string
): T[] {
  return rows.filter(
    row =>
      period === "all" || analyticsDateKey(row.day)?.startsWith(`${period}-`)
  );
}

/** All-period totals come from the status aggregate, not from the three chart series. */
export function analyticsCallSummary(
  totals: ReadonlyArray<{ status: string; count: number }>,
  days: ReadonlyArray<DailyCallAggregate>,
  period: string
) {
  const total =
    period === "all"
      ? totals.reduce((sum, row) => sum + Number(row.count), 0)
      : days.reduce((sum, row) => sum + Number(row.total), 0);
  const count = (status: "answered" | "missed" | "voicemail") =>
    period === "all"
      ? totals
          .filter(row => row.status === status)
          .reduce((sum, row) => sum + Number(row.count), 0)
      : days.reduce((sum, row) => sum + Number(row[status]), 0);
  const answered = count("answered");
  return {
    total,
    answered,
    missed: count("missed"),
    voicemail: count("voicemail"),
    answerRate: total > 0 ? Math.round((answered / total) * 100) : null,
  };
}

export function analyticsRate(numerator: number, denominator: number): string {
  return denominator > 0
    ? `${Math.round((numerator / denominator) * 100)}%`
    : "—";
}

export function analyticsDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return "—";
  const rounded = Math.round(seconds);
  const minutes = Math.floor(rounded / 60);
  const remainder = rounded % 60;
  return minutes > 0 ? `${minutes}m ${remainder}s` : `${remainder}s`;
}

export function analyticsTimestamp(
  value: string | Date | null | undefined
): string {
  if (value == null) return "—";
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString()
    : "Date unavailable";
}

export function analyticsExternalUrl(
  value: string | null | undefined
): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function analyticsTypeLabel(value: string | null | undefined): string {
  return value ? value.replace(/_/g, " ") : "Unknown";
}

export function isAnalyticsIvrCandidate(
  type: string | null | undefined
): boolean {
  return Boolean(
    type && ["carrier", "law_office", "medical_provider"].includes(type)
  );
}

/** SQL NULL and the literal "unknown" are separate groups in the real contract. */
export function analyticsCallerTypeKey(
  value: string | null | undefined
): string {
  return value == null ? "missing-caller-type" : value;
}

export function analyticsCallerTypeLabel(
  value: string | null | undefined
): string {
  return value == null ? "Not recorded" : analyticsTypeLabel(value);
}
