import { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  ChevronDown,
  PhoneIncoming,
  PhoneMissed,
  RefreshCw,
  Users,
  Voicemail,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import type { CallPerformanceRecordsInput } from "../../../server/callPerformance";
import type { inferRouterInputs } from "@trpc/server";
import type { AppRouter } from "../../../server/routers";
import CanonicalPerformancePeriod from "./CanonicalPerformancePeriod";
import type {
  ClaimsDeskSnapshot,
  ClaimsDeskSnapshotInput,
} from "@shared/claimsDeskMetrics";
import {
  easternPerformanceMonth,
  isLegacyPerformancePeriod,
  performanceChange,
  performanceDateLabel,
  performanceFocus,
  performanceHandlerName,
  performanceMonthLabel,
  performancePanel,
  performanceQueueWait,
  performanceRate,
  performanceUsesYear,
  scopedMonthlyTrend,
  scopedPerformance,
  snapshotPeriod,
  type PerformancePeriod,
} from "./callPerformancePresentation";

const number = (value: number | null | undefined) =>
  value == null ? "—" : value.toLocaleString();
const fieldClass = `min-h-10 w-full min-w-0 rounded-md border border-border bg-background px-3 text-sm text-foreground ${performanceFocus}`;
type Props = {
  leadership: boolean;
  scopeHandlerId?: number;
  onCaller?: (phone: string) => void;
};
type Drilldown = { filter: ClaimsDeskSnapshotInput; title: string };

function Metric({
  title,
  value,
  detail,
  onClick,
  icon: Icon,
}: {
  title: string;
  value: string;
  detail: string;
  onClick?: () => void;
  icon: typeof PhoneIncoming;
}) {
  const content = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{title}</span>
        <Icon
          className="h-4 w-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
      </div>
      <p className="mt-2 text-3xl font-semibold tabular-nums tracking-tight">
        {value}
      </p>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">{detail}</p>
      {onClick && (
        <span className="mt-2 block text-xs font-medium underline underline-offset-4">
          View counted records
        </span>
      )}
    </>
  );
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={`${performancePanel} ${performanceFocus} w-full p-4 text-left hover:bg-accent hover:text-accent-foreground`}
    >
      {content}
    </button>
  ) : (
    <div className={`${performancePanel} p-4`}>{content}</div>
  );
}

export default function CallPerformanceOverview(props: Props) {
  return (
    <ScopedPerformanceOverview
      key={`${props.leadership ? "leadership" : "handler"}:${props.scopeHandlerId ?? "unlinked"}`}
      {...props}
    />
  );
}

function ScopedPerformanceOverview({
  leadership,
  scopeHandlerId,
  onCaller,
}: Props) {
  const [period, setPeriod] = useState<PerformancePeriod>("month");
  const [month, setMonth] = useState(easternPerformanceMonth);
  const [year, setYear] = useState(() =>
    Number(easternPerformanceMonth().slice(0, 4))
  );
  const [yearDraft, setYearDraft] = useState(() => String(year));
  useEffect(() => setYearDraft(String(year)), [year]);
  const [team, setTeam] = useState("all");
  const [handler, setHandler] = useState("all");
  const [drilldown, setDrilldown] = useState<Drilldown>({
    filter: { selection: "inbound_missed" },
    title: "Unanswered inbound calls",
  });
  const [offset, setOffset] = useState(0);
  const [callbackWindow, setCallbackWindow] = useState("48");
  const [callbackAge, setCallbackAge] = useState("all");
  const [callbackHandler, setCallbackHandler] = useState("all");
  const [callbackDrilldown, setCallbackDrilldown] = useState(false);
  const demandFilters = useMemo<ClaimsDeskSnapshotInput>(
    () => ({
      ...(callbackWindow === "older"
        ? { receivedAgeBucket: "48h_plus" as const }
        : { receivedWithinHours: Number(callbackWindow) }),
      ...(callbackAge !== "all" && callbackWindow !== "older"
        ? {
            receivedAgeBucket:
              callbackAge as ClaimsDeskSnapshotInput["receivedAgeBucket"],
          }
        : {}),
      ...(leadership && callbackHandler !== "all"
        ? { handlerId: Number(callbackHandler) }
        : scopeHandlerId
          ? { handlerId: scopeHandlerId }
          : {}),
      sort: "oldest",
    }),
    [callbackWindow, callbackAge, callbackHandler, leadership, scopeHandlerId]
  );
  const [callDrilldown, setCallDrilldown] = useState<
    (CallPerformanceRecordsInput & { title: string }) | null
  >(null);
  const recordsDestination = useRef<HTMLDivElement>(null);
  const [drilldownVersion, setDrilldownVersion] = useState(0);
  useEffect(() => {
    if (!drilldownVersion) return;
    recordsDestination.current?.scrollIntoView?.({
      behavior: "smooth",
      block: "start",
    });
    recordsDestination.current?.focus({ preventScroll: true });
  }, [drilldownVersion]);
  const legacyPeriod = isLegacyPerformancePeriod(period);
  const input = useMemo(
    () => ({
      period,
      ...(performanceUsesYear(period) && period !== "month" ? { year } : {}),
      ...(period === "month" ? { month } : {}),
    }),
    [period, month, year]
  );
  // This legacy endpoint is not handler-scoped. Never run or render it in preview/native handler view.
  const performance = trpc.calls.performanceDashboard.useQuery(input, {
    enabled: leadership,
    staleTime: 60_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
  const canonicalPeriod = snapshotPeriod(period, month, year);
  const summaryInput = useMemo<ClaimsDeskSnapshotInput>(
    () => ({
      ...(canonicalPeriod ?? { period: "month", month }),
      ...(scopeHandlerId ? { handlerId: scopeHandlerId } : {}),
    }),
    [period, month, year, scopeHandlerId]
  );
  const canSnapshot = !!canonicalPeriod && (leadership || !!scopeHandlerId);
  const summary = trpc.claimsDesk.snapshot.useQuery(summaryInput, {
    enabled: canSnapshot,
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
  const demandQuery = trpc.claimsDesk.snapshot.useQuery(
    { ...summaryInput, ...demandFilters },
    {
      enabled: canSnapshot,
      staleTime: 30_000,
      refetchInterval: 30_000,
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: true,
    }
  );
  const demandSnapshot = demandQuery.error ? undefined : demandQuery.data;
  const recordsInput = useMemo(
    () => ({
      ...summaryInput,
      ...drilldown.filter,
      ...(callbackDrilldown ? demandFilters : {}),
      offset,
      limit: 5,
    }),
    [summaryInput, drilldown, offset, callbackDrilldown, demandFilters]
  );
  const records = trpc.claimsDesk.snapshot.useQuery(recordsInput, {
    enabled: canSnapshot,
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
  const data = !performance.error && leadership ? performance.data : undefined;
  const snapshot = !summary.error && canSnapshot ? summary.data : undefined;
  const scope = data ? scopedPerformance(data, team, handler) : null;
  const trend = data ? scopedMonthlyTrend(data, team, handler) : [];
  const overall = team === "all" && handler === "all";
  const scopeName =
    handler !== "all"
      ? handler
      : team !== "all"
        ? team
        : leadership
          ? "All captured calls"
          : "Your recorded attribution";
  const months = Array.from(
    new Set([
      easternPerformanceMonth(),
      month,
      ...(data?.availableMonths ?? []),
    ])
  )
    .sort()
    .reverse();
  const choose = (filter: ClaimsDeskSnapshotInput, title: string) => {
    setCallDrilldown(null);
    setCallbackDrilldown(false);
    setDrilldown({ filter, title });
    setOffset(0);
    setDrilldownVersion(value => value + 1);
  };
  const chooseDemand = (filter: ClaimsDeskSnapshotInput, title: string) => {
    choose(filter, title);
    setCallbackDrilldown(true);
  };
  const chooseCalls = (
    selection: CallPerformanceRecordsInput["selection"],
    title: string,
    cohort: CallPerformanceRecordsInput["cohort"] = "selected",
    chosenHandler = handler
  ) => {
    setCallDrilldown({
      ...input,
      team,
      handler: chosenHandler,
      selection,
      cohort,
      title,
    });
    setOffset(0);
    setDrilldownVersion(value => value + 1);
  };
  const callRecordsInput = useMemo(() => {
    const { title: _title, ...filter } = callDrilldown ?? {
      ...input,
      selection: "calls" as const,
      title: "",
    };
    return {
      ...filter,
      team: filter.team as inferRouterInputs<AppRouter>["calls"]["performanceRecords"]["team"],
      offset, limit: 5,
    };
  }, [callDrilldown, input, offset]);
  const callRecords = trpc.calls.performanceRecords.useQuery(callRecordsInput, {
    enabled: leadership && !!callDrilldown,
    staleTime: 30_000,
  });
  const resetPeriod = () => {
    setCallbackDrilldown(false);
    setCallDrilldown(null);
    setOffset(0);
    setDrilldown({
      filter: { selection: "inbound_missed" },
      title: "Unanswered inbound calls",
    });
  };
  const handlerRow = snapshot?.handlerMetrics.find(
    row => performanceHandlerName(row.name) === handler
  );
  const exactScope = overall || (handler !== "all" && !!handlerRow);
  const openMetric = (
    selection: ClaimsDeskSnapshotInput["selection"],
    title: string
  ) =>
    leadership
      ? () =>
          chooseCalls(
            selection === "answered"
              ? "answered"
              : selection === "business_inbound"
                ? "business_inbound"
                : "unanswered",
            title
          )
      : canSnapshot && exactScope
        ? () =>
            choose(
              {
                selection,
                ...(handlerRow ? { handlerId: handlerRow.handlerId } : {}),
              },
              title
            )
        : undefined;
  const refresh = () => {
    if (leadership) void performance.refetch();
    if (leadership && callDrilldown) void callRecords.refetch();
    if (canSnapshot) {
      void summary.refetch();
      void demandQuery.refetch();
      void records.refetch();
    }
  };
  const attributedAnswered = snapshot?.cards.answered.count;
  const attributedUnanswered = snapshot?.missedBreakdown?.total;
  const totals = scope?.totals;
  // Overall inbound denominator only. Never derive an individual/team pickup rate.
  const overallUnansweredRate =
    overall && totals && totals.inbound > 0
      ? Math.round((totals.nonAnsweredInbound / totals.inbound) * 1000) / 10
      : null;
  const maxVolume = Math.max(1, ...trend.map(row => row.total));
  const lastReadRefresh = Math.max(
    leadership ? (performance.dataUpdatedAt ?? 0) : 0,
    canSnapshot ? (summary.dataUpdatedAt ?? 0) : 0
  );

  return (
    <section
      className="min-w-0 space-y-4"
      aria-label="Call performance overview"
    >
      <div className={`${performancePanel} p-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <BarChart3 className="h-4 w-4 text-primary" aria-hidden="true" />
              Performance at a glance
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Read the counts, compare equal time, then open the evidence.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={refresh}
            disabled={
              performance.isFetching || summary.isFetching || records.isFetching
            }
            aria-label="Refresh performance and evidence"
          >
            <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
            Refresh
          </Button>
        </div>
        <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="min-w-0 space-y-1">
            <span className="text-xs font-medium text-muted-foreground">
              Reporting period
            </span>
            <select
              aria-label="Performance period"
              className={fieldClass}
              value={period}
              onChange={event => {
                setPeriod(event.target.value as PerformancePeriod);
                resetPeriod();
              }}
            >
              <option value="today">Today</option>
              <option value="week">This week · Monday to now</option>
              <option value="month">Calendar month</option>
              <option value="q1">Q1 · Jan–Mar</option>
              <option value="q2">Q2 · Apr–Jun</option>
              <option value="q3">Q3 · Jul–Sep</option>
              <option value="q4">Q4 · Oct–Dec</option>
              <option value="h1">H1 · Jan–Jun</option>
              <option value="h2">H2 · Jul–Dec</option>
              <option value="ytd">Year to date</option>
              <option value="30d">Last 30 days</option>
              {leadership && <option value="90d">Last 90 days</option>}
              <option value="all">Since tracking began</option>
            </select>
          </label>
          {performanceUsesYear(period) && (
            <label className="min-w-0 space-y-1">
              <span className="text-xs font-medium text-muted-foreground">
                Eastern reporting year
              </span>
              <input
                type="number"
                min="1900"
                max="9998"
                step="1"
                aria-label="Performance year"
                className={fieldClass}
                value={yearDraft}
                aria-invalid={yearDraft !== String(year)}
                onChange={event => {
                  setYearDraft(event.target.value);
                  const value = Number(event.target.value);
                  if (!Number.isInteger(value) || value < 1900 || value > 9998)
                    return;
                  setYear(value);
                  if (period === "month")
                    setMonth(`${value}-${month.slice(5)}`);
                  resetPeriod();
                }}
              />
              {yearDraft !== String(year) && (
                <span className="block text-xs text-muted-foreground">
                  Enter a whole year from 1900 to 9998. Showing {year} until
                  valid.
                </span>
              )}
            </label>
          )}
          {period === "month" && (
            <label className="min-w-0 space-y-1">
              <span className="text-xs font-medium text-muted-foreground">
                Eastern calendar month
              </span>
              {leadership ? (
                <select
                  aria-label="Performance month"
                  value={month}
                  className={fieldClass}
                  onChange={event => {
                    setMonth(event.target.value);
                    setYear(Number(event.target.value.slice(0, 4)));
                    resetPeriod();
                  }}
                >
                  {months.map(value => (
                    <option key={value} value={value}>
                      {performanceMonthLabel(value)}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  aria-label="Performance month"
                  type="month"
                  className={fieldClass}
                  value={month}
                  onChange={event => {
                    if (event.target.value) {
                      setMonth(event.target.value);
                      setYear(Number(event.target.value.slice(0, 4)));
                      resetPeriod();
                    }
                  }}
                />
              )}
            </label>
          )}
          {leadership && data && (
            <>
              <label className="min-w-0 space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  Performance team
                </span>
                <select
                  aria-label="Performance team"
                  value={team}
                  className={fieldClass}
                  onChange={event => {
                    setTeam(event.target.value);
                    setHandler("all");
                    setCallDrilldown(null);
                    setOffset(0);
                  }}
                >
                  <option value="all">All captured calls</option>
                  {data.teams.map(row => (
                    <option key={row.name}>{row.name}</option>
                  ))}
                </select>
              </label>
              <label className="min-w-0 space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  Performance handler
                </span>
                <select
                  aria-label="Performance handler"
                  value={handler}
                  className={fieldClass}
                  onChange={event => {
                    setHandler(event.target.value);
                    setCallDrilldown(null);
                    setOffset(0);
                  }}
                >
                  <option value="all">All handlers</option>
                  {data.agents
                    .filter(row => team === "all" || row.team === team)
                    .map(row => (
                      <option key={row.agent}>{row.agent}</option>
                    ))}
                </select>
              </label>
            </>
          )}
        </div>
        <p className="mt-3 text-sm font-medium">
          {scopeName}
          {data
            ? ` · ${data.periodLabel}`
            : snapshot
              ? ` · ${snapshot.period.label}`
              : ""}
        </p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Eastern reporting time · Mon–Fri, 9am–6pm business hours (DST-aware).
          Locally captured history, not certified Aircall reconciliation.{" "}
          {data
            ? `Snapshot: ${performanceDateLabel(data.generatedAt)}.`
            : snapshot
              ? `Snapshot: ${performanceDateLabel(snapshot.now)}.`
              : ""}
        </p>
        <p
          className="mt-2 text-xs leading-5 text-muted-foreground"
          aria-label="Performance refresh and source freshness"
        >
          {lastReadRefresh > 0 &&
            `View last refreshed: ${performanceDateLabel(new Date(lastReadRefresh))}. `}
          Read-only view checks every 30 seconds while visible and on window
          focus. This is refreshed captured history, not a live call stream.
          Webhook updates may arrive between checks; the existing Aircall
          fallback polls every 15 minutes. Last successful source ingestion time
          is unavailable; a snapshot timestamp is not proof of source
          completeness.
        </p>
        <p
          className="mt-2 rounded-md border border-border bg-muted p-3 text-xs leading-5 text-muted-foreground"
          aria-label="Retained history coverage warning"
        >
          Source coverage is unverified. Missing months, call gaps and a history
          starting partway through a period are not zero demand. Quarter,
          half-year and YTD counts summarize retained rows only, not certified
          full-period Aircall coverage; reconciliation or data repair requires a
          separately authorized task.
        </p>
        {snapshot?.performance &&
          snapshot.performance.selected.status !== "recorded" && (
            <p
              role="status"
              className="mt-2 rounded-md border border-border p-3 text-sm"
            >
              {snapshot.performance.selected.status === "future"
                ? "Future period: not yet observed."
                : "Missing history: no retained inbound records in the selected period."}{" "}
              Any legacy zero volume below is a retained-record count, not
              verified zero offered calls or a measured answer rate.
            </p>
          )}
        {!leadership && (
          <p className="mt-2 rounded-md border border-border bg-muted p-3 text-sm text-muted-foreground">
            Private handler view: only your server-scoped records. Team
            comparisons and unscoped caller history are not loaded.
            Offered/ringing denominators are unavailable; attributed counts are
            not pickup rates.
          </p>
        )}
      </div>

      {canSnapshot && snapshot && (
        <details
          open={!legacyPeriod || !leadership}
          className={`${performancePanel} p-4`}
        >
          <summary
            className={`${performanceFocus} cursor-pointer text-sm font-semibold`}
          >
            Calendar comparisons, YTD progress & dropped-call evidence
          </summary>
          <div className="mt-4">
            <CanonicalPerformancePeriod
              snapshot={snapshot}
              showSelected={!legacyPeriod || !leadership}
              onChoose={choose}
              onPeriod={selection => {
                if (selection.period)
                  setPeriod(selection.period as PerformancePeriod);
                if (selection.year) setYear(selection.year);
                if (selection.month) {
                  setMonth(selection.month);
                  setYear(Number(selection.month.slice(0, 4)));
                }
                resetPeriod();
              }}
            />
          </div>
        </details>
      )}

      {leadership &&
        (performance.isLoading ? (
          <p role="status" className={`${performancePanel} p-4 text-sm`}>
            Loading recorded performance…
          </p>
        ) : performance.error ? (
          <div className={`${performancePanel} p-4`} role="alert">
            <p>Call performance could not load. No stale counts are shown.</p>
            <Button
              variant="outline"
              className="mt-2"
              onClick={() => performance.refetch()}
            >
              Retry performance
            </Button>
          </div>
        ) : !data ? (
          <p className={`${performancePanel} p-4 text-sm`}>
            Performance is unavailable.
          </p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Metric
                title="Recorded call volume"
                value={number(totals?.total)}
                detail={`${number(totals?.inbound)} inbound · ${number(totals?.outbound)} outbound. Full selected-period counts; outbound is never in an inbound rate.`}
                icon={PhoneIncoming}
                onClick={() =>
                  chooseCalls("calls", `${scopeName} · recorded call volume`)
                }
              />
              <Metric
                title="Inbound answered"
                value={number(totals?.answered)}
                detail={
                  overall
                    ? `${performanceRate(totals?.answerRate)} = inbound answered / ${number(totals?.inbound)} inbound received.`
                    : "Attributed inbound answered volume. Handler/team pickup rate unavailable: actual offers and ringing attempts are not stored."
                }
                icon={PhoneIncoming}
                onClick={openMetric(
                  "answered",
                  `${scopeName} · inbound answered`
                )}
              />
              <Metric
                title="Inbound unanswered"
                value={number(totals?.nonAnsweredInbound)}
                detail={`${overall ? `${performanceRate(overallUnansweredRate)} = unanswered / ${number(totals?.inbound)} inbound received. ` : "Attributed volume; pickup rate unavailable. "}${number(totals?.missed)} missed without voicemail · ${number(totals?.voicemail)} voicemail · ${number(totals ? totals.nonAnsweredInbound - totals.missed - totals.voicemail : null)} other outcomes.`}
                icon={PhoneMissed}
                onClick={openMetric(
                  "inbound_missed",
                  `${scopeName} · inbound unanswered`
                )}
              />
              <Metric
                title="Business-hours answer rate"
                value={
                  overall
                    ? performanceRate(totals?.businessHoursAnswerRate)
                    : "Unavailable"
                }
                detail={`${number(totals?.businessHoursAnswered)} inbound answered / ${number(totals?.businessHoursReceived)} received in business hours.${overall ? "" : " Attribution only; no offered-call denominator."}`}
                icon={Users}
                onClick={openMetric(
                  "business_inbound",
                  `${scopeName} · business-hours inbound calls`
                )}
              />
            </div>
            {overall && totals && (
              <section
                className={`${performancePanel} p-4`}
                aria-label="Answered versus unanswered inbound share"
              >
                <h3 className="font-semibold">
                  What makes up inbound received?
                </h3>
                <p className="mt-2 text-sm leading-6">
                  <strong className="tabular-nums">
                    {number(totals.answered)} answered (
                    {performanceRate(totals.answerRate)})
                  </strong>
                  {" · "}
                  <strong className="tabular-nums">
                    {number(totals.nonAnsweredInbound)} unanswered (
                    {performanceRate(overallUnansweredRate)})
                  </strong>
                  {" · "}denominator: {number(totals.inbound)} inbound received.
                  Outbound calls are excluded.
                </p>
                {totals.inbound > 0 ? (
                  <div
                    className="mt-3 flex h-3 overflow-hidden rounded-full border border-border bg-muted"
                    aria-hidden="true"
                  >
                    <span
                      className="h-full bg-primary"
                      style={{
                        width: `${(totals.answered / totals.inbound) * 100}%`,
                      }}
                    />
                    <span className="h-full flex-1 bg-muted-foreground" />
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-muted-foreground">
                    No captured inbound calls in this window; shares are
                    unavailable, not 0% performance.
                  </p>
                )}
                <p className="mt-2 text-xs leading-5 text-muted-foreground">
                  {snapshot
                    ? `${performanceDateLabel(snapshot.period.start)} → ${performanceDateLabel(snapshot.period.end)} (end exclusive). `
                    : `${data.periodLabel}. `}
                  Counts reconcile to inbound received. Each share is rounded
                  independently; unanswered includes voicemail and other stored
                  outcomes, not only abandoned calls.
                </p>
              </section>
            )}
            {!canSnapshot && (
              <p className="text-xs leading-5 text-muted-foreground">
                90-day volume and trends remain available. Exact record and
                callback-demand drilldowns do not support 90 days; choose a
                calendar month, 30 days, or all history. No substitute window is
                used.
              </p>
            )}
            {!overall && (
              <p className="text-xs leading-5 text-muted-foreground">
                Team/handler metrics are recorded ownership, not calls actually
                offered. Count cards open the exact selected call cohort,
                including team scope.
              </p>
            )}
            <section
              className={`${performancePanel} p-4`}
              aria-label="Equal elapsed progress"
            >
              <h3 className="font-semibold">
                Equal-time progress · {scopeName}
              </h3>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Movement in recorded data, not evidence that a workflow or
                person caused the change. Full period counts above are separate
                from the comparison cohort.
              </p>
              {data.comparison.available ? (
                <>
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <button
                      type="button"
                      onClick={() =>
                        chooseCalls(
                          "calls",
                          `${scopeName} · current equal-time calls`,
                          "comparison_current"
                        )
                      }
                      className={`${performanceFocus} rounded-lg bg-accent p-3 text-left text-accent-foreground`}
                    >
                      <p className="text-xs">
                        Current comparison window · view records
                      </p>
                      <p className="mt-1 text-2xl font-semibold tabular-nums">
                        {number(totals?.comparisonCurrentTotal)}
                      </p>
                      <p className="mt-1 text-xs leading-5">
                        {performanceDateLabel(data.comparison.currentStart)} →{" "}
                        {performanceDateLabel(data.comparison.currentEnd)}{" "}
                        (exclusive)
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        chooseCalls(
                          "calls",
                          `${scopeName} · prior equal-time calls`,
                          "comparison_previous"
                        )
                      }
                      className={`${performanceFocus} rounded-lg bg-muted p-3 text-left text-muted-foreground`}
                    >
                      <p className="text-xs">
                        {data.previousPeriodLabel} · equal elapsed time
                      </p>
                      <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
                        {number(totals?.previousTotal)}
                      </p>
                      <p className="mt-1 text-xs leading-5">
                        {performanceDateLabel(data.comparison.previousStart)} →{" "}
                        {performanceDateLabel(data.comparison.previousEnd)}{" "}
                        (exclusive)
                      </p>
                    </button>
                    <div className="rounded-lg border border-border p-3">
                      <p className="text-xs text-muted-foreground">
                        Recorded volume movement
                      </p>
                      <p className="mt-1 text-xl font-semibold tabular-nums">
                        {performanceChange(totals?.volumeChange ?? null)}
                      </p>
                      <p className="mt-2 text-xs leading-5 text-muted-foreground">
                        {overall
                          ? `Inbound rate: ${performanceRate(data.comparison.current?.answerRate)} vs ${performanceRate(data.comparison.previous?.answerRate)} · ${performanceChange(data.comparison.answerRateChange, " pp")}.`
                          : "Handler/team answer-rate comparison unavailable."}
                      </p>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-muted-foreground">
                    Month windows start in Eastern time and are clamped to the
                    shorter month. pp = percentage points.
                  </p>
                </>
              ) : (
                <p className="mt-3 rounded-lg bg-muted p-3 text-sm text-muted-foreground">
                  {data.comparison.reason ?? "Comparison unavailable"}. Current
                  counts remain visible. Current-month days 1–3 do not show a
                  premature month comparison.
                </p>
              )}
            </section>
            <section
              className={`${performancePanel} p-4`}
              aria-label="Processor focus"
            >
              <div className="flex flex-wrap justify-between gap-2">
                <h3 className="font-semibold">Processor focus · Daryl & MJ</h3>
                <span className="text-xs text-muted-foreground">
                  Selected period · recorded attribution, not pickup rate
                </span>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {data.agents
                  .filter(row => row.team === "Processors")
                  .map(row => (
                    <button
                      type="button"
                      key={row.agent}
                      className={`${performanceFocus} rounded-lg border border-border bg-accent p-3 text-left text-accent-foreground hover:border-primary`}
                      aria-label={`Focus ${row.agent}`}
                      onClick={() => {
                        setTeam("Processors");
                        setHandler(row.agent);
                        setCallDrilldown({
                          ...input,
                          team: "Processors",
                          handler: row.agent,
                          selection: "calls",
                          title: `${row.agent} · recorded calls`,
                        });
                        setOffset(0);
                        setDrilldownVersion(value => value + 1);
                      }}
                    >
                      <p className="font-semibold">{row.agent}</p>
                      <p className="mt-2 text-2xl font-semibold tabular-nums">
                        {number(row.total)}{" "}
                        <span className="text-xs font-normal">calls</span>
                      </p>
                      <p className="mt-1 text-xs leading-5">
                        {number(row.inbound)} inbound · {number(row.outbound)}{" "}
                        outbound · {number(row.answered)} inbound answered
                      </p>
                      <p className="mt-2 text-xs">
                        Equal-time volume:{" "}
                        {row.totalChange == null
                          ? (data.comparison.reason ?? "Unavailable")
                          : performanceChange(row.totalChange)}
                      </p>
                      <p className="mt-2 text-xs underline underline-offset-4">
                        Open handler trend
                      </p>
                    </button>
                  ))}
              </div>
            </section>
            <section
              className={`${performancePanel} p-4`}
              aria-label="Monthly recorded trends"
            >
              <h3 className="font-semibold">Monthly history · {scopeName}</h3>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                All captured history, not just the selected window. Current
                month is partial through the snapshot; months with no captured
                calls are absent, not assumed zero. Select a month to inspect
                it.
              </p>
              <div className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
                {trend.length ? (
                  [...trend].reverse().map(row => (
                    <button
                      key={row.month}
                      type="button"
                      className={`${performanceFocus} grid w-full grid-cols-[6.5rem_1fr] gap-2 rounded-lg border border-border p-3 text-left hover:bg-accent hover:text-accent-foreground sm:grid-cols-[6.5rem_1fr_6rem]`}
                      aria-label={`Inspect ${performanceMonthLabel(row.month)}: ${row.total} calls`}
                      aria-pressed={period === "month" && month === row.month}
                      onClick={() => {
                        setPeriod("month");
                        setMonth(row.month);
                        setYear(Number(row.month.slice(0, 4)));
                        resetPeriod();
                        setCallDrilldown({
                          period: "month",
                          month: row.month,
                          team,
                          handler,
                          selection: "calls",
                          title: `${scopeName} · ${performanceMonthLabel(row.month)} recorded calls`,
                        });
                        setDrilldownVersion(value => value + 1);
                      }}
                    >
                      <span className="text-xs font-medium">
                        {performanceMonthLabel(row.month)}
                        {row.month ===
                          easternPerformanceMonth(
                            new Date(data.generatedAt)
                          ) && (
                          <span className="block text-muted-foreground">
                            Partial month
                          </span>
                        )}
                      </span>
                      <span>
                        <span className="block text-xs tabular-nums">
                          {number(row.total)} calls · {number(row.inbound)} in /{" "}
                          {number(row.outbound)} out
                        </span>
                        <span
                          className="mt-1.5 block h-2 overflow-hidden rounded-full bg-muted"
                          aria-hidden="true"
                        >
                          <span
                            className="block h-full rounded-full bg-primary"
                            style={{
                              width: `${(row.total / maxVolume) * 100}%`,
                            }}
                          />
                        </span>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {number(row.answered)} inbound answered ·{" "}
                          {number(row.nonAnsweredInbound)} unanswered
                        </span>
                      </span>
                      <span className="col-start-2 text-xs sm:col-start-auto">
                        {overall
                          ? performanceRate(row.answerRate)
                          : "Rate unavailable"}
                      </span>
                    </button>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No captured monthly history.
                  </p>
                )}
              </div>
            </section>
            <section
              className="space-y-3"
              aria-label="All five reporting teams"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">
                  Team segmentation · full 13-person roster
                </h3>
                {!overall && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setTeam("all");
                      setHandler("all");
                      setCallDrilldown(null);
                      setOffset(0);
                    }}
                  >
                    Reset to all captured calls
                  </Button>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {data.teams.map(row => (
                  <button
                    type="button"
                    key={row.name}
                    aria-pressed={team === row.name}
                    className={`${performancePanel} ${performanceFocus} p-4 text-left hover:bg-accent hover:text-accent-foreground ${team === row.name ? "ring-2 ring-primary" : ""}`}
                    onClick={() => {
                      setTeam(row.name);
                      setHandler("all");
                      setCallDrilldown({
                        ...input,
                        team: row.name,
                        handler: "all",
                        selection: "calls",
                        title: `${row.name} · recorded calls`,
                      });
                      setOffset(0);
                      setDrilldownVersion(value => value + 1);
                    }}
                  >
                    <h4 className="font-semibold">{row.name}</h4>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      {row.members.join(" · ")}
                    </p>
                    <p className="mt-3 text-xl font-semibold tabular-nums">
                      {number(row.total)}{" "}
                      <span className="text-xs font-normal">calls</span>
                    </p>
                    <p className="mt-1 text-xs">
                      {number(row.inbound)} in · {number(row.outbound)} out ·{" "}
                      {number(row.answered)} inbound answered
                    </p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {row.volumeChange == null
                        ? (data.comparison.reason ?? "Comparison unavailable")
                        : `${performanceChange(row.volumeChange)} vs equal-time prior`}
                    </p>
                    <p className="mt-2 text-xs">
                      Answered / offered: Unavailable
                    </p>
                  </button>
                ))}
              </div>
            </section>
            <section
              className={`${performancePanel} overflow-hidden`}
              aria-label="Individual handler performance"
            >
              <div className="p-4">
                <h3 className="font-semibold">
                  Individual handlers · {scopeName}
                </h3>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  All roster members are preserved, including zero captured
                  volume. Select a name for monthly attributed trends. Average
                  duration is the mean of all recorded call durations, not
                  measured talk/handling time.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">
                    Selected-period attributed handler volume. Answered/offered
                    rates unavailable.
                  </caption>
                  <thead className="border-y border-border bg-muted text-xs text-muted-foreground">
                    <tr>
                      {[
                        "Handler / team",
                        "Calls",
                        "In / out",
                        "Inbound answered",
                        "Answered / offered",
                        "Avg recorded duration",
                        "Equal-time volume change",
                      ].map(label => (
                        <th
                          key={label}
                          scope="col"
                          className="px-4 py-3 font-medium"
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {scope?.agents.map(row => (
                      <tr key={row.agent}>
                        <td className="px-4 py-3">
                          <button
                            className={`${performanceFocus} text-left font-medium underline underline-offset-4`}
                            onClick={() => {
                              setTeam(row.team);
                              setHandler(row.agent);
                              setCallDrilldown({
                                ...input,
                                team: row.team,
                                handler: row.agent,
                                selection: "calls",
                                title: `${row.agent} · recorded calls`,
                              });
                              setOffset(0);
                              setDrilldownVersion(value => value + 1);
                            }}
                          >
                            {row.agent}
                          </button>
                          <span className="mt-1 block text-xs text-muted-foreground">
                            {row.team}
                          </span>
                        </td>
                        <td className="px-4 py-3 tabular-nums">
                          <button
                            className={`${performanceFocus} min-h-8 underline underline-offset-4`}
                            onClick={() =>
                              chooseCalls(
                                "calls",
                                `${row.agent} · recorded calls`,
                                "selected",
                                row.agent
                              )
                            }
                          >
                            {number(row.total)}
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                          {number(row.inbound)} / {number(row.outbound)}
                        </td>
                        <td className="px-4 py-3 tabular-nums">
                          {number(row.answered)}
                        </td>
                        <td className="px-4 py-3 text-xs">Unavailable</td>
                        <td className="px-4 py-3 tabular-nums">
                          {row.total
                            ? `${number(row.averageDurationSeconds)}s`
                            : "—"}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {row.totalChange == null
                            ? (data.comparison.reason ?? "Unavailable")
                            : performanceChange(row.totalChange)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <details className={`${performancePanel} p-4`}>
              <summary
                className={`${performanceFocus} cursor-pointer text-sm font-semibold`}
              >
                Coverage, reconciliation & metric definitions
              </summary>
              <div className="mt-3 space-y-3 text-xs leading-6 text-muted-foreground">
                <p>
                  Overall inbound reconciles:{" "}
                  {number(data.reconciliation.namedRoster.inbound)} named roster
                  + {number(data.unassigned.inbound)} unassigned +{" "}
                  {number(data.other.inbound)} other captured agents ={" "}
                  {number(data.totals.inbound)} received. Other departments are
                  retained in overall totals, not added to the named roster.
                </p>
                <p>
                  Answered reconciles:{" "}
                  {number(data.reconciliation.namedRoster.answered)} named +{" "}
                  {number(data.unassigned.answered)} unassigned +{" "}
                  {number(data.other.answered)} other ={" "}
                  {number(data.totals.answered)}. Duplicate call rows collapsed:{" "}
                  {number(data.reconciliation.duplicateCallsCollapsed)}.
                </p>
                <p>{data.methodology}</p>
                {data.limitations.map(item => (
                  <p key={item.code}>{item.message}</p>
                ))}
              </div>
            </details>
          </>
        ))}

      {canSnapshot && summary.isLoading && (
        <p role="status" className={`${performancePanel} p-4 text-sm`}>
          Loading your selected-period performance…
        </p>
      )}
      {!leadership && !scopeHandlerId && (
        <p role="alert" className={`${performancePanel} p-4 text-sm`}>
          Your account has no linked handler profile. Private performance
          records are unavailable; no unscoped data is loaded.
        </p>
      )}
      {!leadership && snapshot && legacyPeriod && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Metric
            title="Attributed inbound answered"
            value={number(attributedAnswered)}
            detail="Your recorded ownership only. Actual offered/ringing calls and your pickup rate are unavailable."
            icon={PhoneIncoming}
            onClick={() =>
              choose(
                { selection: "answered" },
                "Your attributed inbound answered calls"
              )
            }
          />
          <Metric
            title="Attributed inbound unanswered"
            value={number(attributedUnanswered)}
            detail="Unanswered calls attributed to your records, not proof that these rang for you."
            icon={PhoneMissed}
            onClick={() =>
              choose(
                { selection: "inbound_missed" },
                "Your attributed unanswered inbound calls"
              )
            }
          />
        </div>
      )}

      {canSnapshot && (
        <section
          className="space-y-3"
          aria-label="Callback demand and unanswered evidence"
        >
          <div>
            <h3 className="font-semibold">
              Voicemail & callback demand ·{" "}
              {callbackWindow === "older"
                ? "older backlog · 48h+"
                : `received within ${callbackWindow}h`}{" "}
              · {leadership ? "selected handler scope" : "your private records"}
            </h3>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Recent callbacks default to records received in the last 48
              elapsed hours. The four-business-hour callback SLA is separate
              from elapsed receipt age. Received-demand counts also use the
              selected reporting period; open backlog uses the explicit
              receipt-age cohort. Older backlog is preserved separately, never
              counted as recent demand.
            </p>
          </div>
          <div
            className="grid gap-3 sm:grid-cols-3"
            aria-label="Callback receipt-age and handler filters"
          >
            <label className="space-y-1 text-xs">
              Received cohort
              <select
                aria-label="Callback received window"
                className={fieldClass}
                value={callbackWindow}
                onChange={event => {
                  setCallbackWindow(event.target.value);
                  setCallbackAge("all");
                  setOffset(0);
                }}
              >
                <option value="48">Recent · within 48 hours</option>
                <option value="24">Recent · within 24 hours</option>
                <option value="older">Older backlog · 48h or more</option>
              </select>
            </label>
            <label className="space-y-1 text-xs">
              Elapsed time since received (not SLA)
              <select
                aria-label="Callback elapsed received age"
                className={fieldClass}
                disabled={callbackWindow === "older"}
                value={callbackAge}
                onChange={event => {
                  setCallbackAge(event.target.value);
                  setOffset(0);
                }}
              >
                <option value="all">All ages in cohort</option>
                <option value="under_4h">Under 4 elapsed hours</option>
                <option value="4_24h">4–under 24 elapsed hours</option>
                {callbackWindow === "48" && (
                  <option value="24_48h">24–under 48 elapsed hours</option>
                )}
              </select>
            </label>
            {leadership && (
              <label className="space-y-1 text-xs">
                Callback handler
                <select
                  aria-label="Callback handler"
                  className={fieldClass}
                  value={callbackHandler}
                  onChange={event => {
                    setCallbackHandler(event.target.value);
                    setOffset(0);
                  }}
                >
                  <option value="all">All handlers · callback cohort</option>
                  {snapshot?.handlerMetrics.map(row => (
                    <option key={row.handlerId} value={row.handlerId}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {demandQuery.error ? (
            <div className={`${performancePanel} p-4`} role="alert">
              <p>Demand evidence could not load. No stale counts are shown.</p>
              <Button
                className="mt-2"
                variant="outline"
                onClick={() => demandQuery.refetch()}
              >
                Retry demand
              </Button>
            </div>
          ) : !demandSnapshot ? (
            <p role="status" className={`${performancePanel} p-4 text-sm`}>
              Loading callback demand…
            </p>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Metric
                  title="Voicemail received"
                  value={number(
                    demandSnapshot.reconciliation.voicemailReceived
                  )}
                  detail="Distinct voicemail demand received in the selected period, reconciling call history and intake evidence."
                  icon={Voicemail}
                  onClick={() =>
                    chooseDemand(
                      { selection: "voicemail_received" },
                      "Voicemail received · selected period"
                    )
                  }
                />
                <Metric
                  title="Intake records to return"
                  value={number(demandSnapshot.intakeToReturn)}
                  detail="Open intake backlog in the explicit received-age cohort. Not interchangeable with a count of missed calls."
                  icon={PhoneIncoming}
                  onClick={() =>
                    chooseDemand(
                      { selection: "intake_to_return" },
                      "Intake records to return · selected received-age cohort"
                    )
                  }
                />
                <Metric
                  title="Overdue callbacks"
                  value={number(demandSnapshot.cards.overdue.count)}
                  detail="Within the selected received-age cohort, waiting at least 4 Eastern business hours. This is not four elapsed hours; historical backlog comparisons are unavailable."
                  icon={PhoneMissed}
                  onClick={() =>
                    chooseDemand(
                      { selection: "overdue" },
                      "Overdue callbacks · selected received-age cohort"
                    )
                  }
                />
                <Metric
                  title="Local note missing"
                  value={number(demandSnapshot.cards.no_note.count)}
                  detail="Current records missing a local intake note. Snapsheet note presence is unverified, not assumed missing."
                  icon={Users}
                  onClick={() =>
                    chooseDemand(
                      { selection: "no_note" },
                      "Current records missing a local note"
                    )
                  }
                />
              </div>
              <details open className={`${performancePanel} p-4`}>
                <summary
                  className={`${performanceFocus} cursor-pointer text-sm font-semibold`}
                >
                  Unanswered demand by time and outcome{" "}
                  <ChevronDown
                    className="ml-1 inline h-4 w-4"
                    aria-hidden="true"
                  />
                </summary>
                <div className="mt-3 space-y-3">
                  <p className="text-xs leading-5 text-muted-foreground">
                    Unanswered is not proven abandonment. Received-time windows
                    describe when calls arrived, not why they were unanswered.
                    Business-hours unanswered does not establish lunch, an
                    absence, or a routing failure. Historical employee
                    availability and away intervals longer than one hour are
                    unavailable without timed availability-event evidence.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        chooseDemand(
                          { selection: "inbound_missed" },
                          "All unanswered inbound calls"
                        )
                      }
                    >
                      All unanswered:{" "}
                      {number(demandSnapshot.missedBreakdown?.total)}
                    </Button>
                    {demandSnapshot.missedBreakdown?.byTimeWindow.map(row => (
                      <Button
                        key={row.timeWindow}
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          chooseDemand(
                            {
                              selection: "inbound_missed",
                              timeWindow: row.timeWindow,
                            },
                            `Unanswered · ${row.label}`
                          )
                        }
                      >
                        {row.label}: {number(row.missed)}
                      </Button>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    By received hour · 24-hour Eastern clock
                  </p>
                  <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-12">
                    {demandSnapshot.missedBreakdown?.byHour.map(row => (
                      <button
                        key={row.hour}
                        className={`${performanceFocus} rounded-md border border-border p-2 text-xs hover:bg-accent hover:text-accent-foreground`}
                        aria-label={`${row.hour}:00 Eastern, ${row.missed} unanswered calls`}
                        onClick={() =>
                          chooseDemand(
                            { selection: "inbound_missed", hour: row.hour },
                            `Unanswered · ${row.hour}:00 Eastern`
                          )
                        }
                      >
                        {row.hour}:00
                        <span className="mt-1 block font-semibold tabular-nums">
                          {number(row.missed)}
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {demandSnapshot.missedBreakdown?.byDayOfWeek.map(row => (
                      <Button
                        key={row.dayOfWeek}
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          chooseDemand(
                            {
                              selection: "inbound_missed",
                              dayOfWeek: row.dayOfWeek,
                            },
                            `Unanswered · ${row.label}`
                          )
                        }
                      >
                        {row.label}: {number(row.missed)}
                      </Button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {demandSnapshot.missedBreakdown?.byStatus.map(row => (
                      <Button
                        key={row.status}
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          chooseDemand(
                            {
                              selection: "inbound_missed",
                              callStatus: row.status,
                            },
                            `Unanswered · ${row.status}`
                          )
                        }
                      >
                        {row.status.replaceAll("_", " ")}: {number(row.missed)}
                      </Button>
                    ))}
                  </div>
                </div>
              </details>
              <details className={`${performancePanel} overflow-hidden p-4`}>
                <summary
                  className={`${performanceFocus} cursor-pointer text-sm font-semibold`}
                >
                  Handler attribution & assignment evidence
                </summary>
                <p className="mt-3 text-xs leading-5 text-muted-foreground">
                  No individual pickup rate is inferred. Automatic assignment
                  requires routing evidence; manual requires explicit
                  assignment; unknown is not assigned a cause. Giovanni/Geovanni
                  Cabrera is one reporting identity; D'emily/Demily remain
                  separate pending confirmation.
                </p>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <caption className="sr-only">
                      Recorded attribution and current intake assignment
                      evidence; not employee availability.
                    </caption>
                    <thead className="border-y border-border bg-muted text-xs text-muted-foreground">
                      <tr>
                        {[
                          "Handler",
                          "Inbound answered",
                          "Attributed unanswered",
                          "To return",
                          "Automatic",
                          "Manual",
                          "Unknown",
                        ].map(label => (
                          <th
                            scope="col"
                            key={label}
                            className="px-3 py-2 font-medium"
                          >
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {demandSnapshot.handlerMetrics.map(row => (
                        <tr key={row.handlerId}>
                          <td className="px-3 py-3">{row.name}</td>
                          <td className="px-3 py-3">
                            <button
                              className={`${performanceFocus} min-h-8 min-w-8 underline underline-offset-4`}
                              onClick={() =>
                                chooseDemand(
                                  row.answeredSelection,
                                  `${row.name} · attributed inbound answered`
                                )
                              }
                            >
                              {number(row.inboundAnswered)}
                            </button>
                          </td>
                          <td className="px-3 py-3">
                            <button
                              className={`${performanceFocus} min-h-8 min-w-8 underline underline-offset-4`}
                              onClick={() =>
                                chooseDemand(
                                  {
                                    selection: "inbound_missed",
                                    handlerId: row.handlerId,
                                  },
                                  `${row.name} · attributed unanswered`
                                )
                              }
                            >
                              {number(row.inboundUnanswered)}
                            </button>
                          </td>
                          <td className="px-3 py-3">
                            <button
                              className={`${performanceFocus} min-h-8 min-w-8 underline underline-offset-4`}
                              onClick={() =>
                                chooseDemand(
                                  row.backlogSelection,
                                  `${row.name} · current records to return`
                                )
                              }
                            >
                              {number(row.backlog.total)}
                            </button>
                          </td>
                          {(["automatic", "manual", "unknown"] as const).map(
                            assignment => (
                              <td key={assignment} className="px-3 py-3">
                                <button
                                  className={`${performanceFocus} min-h-8 min-w-8 underline underline-offset-4`}
                                  onClick={() =>
                                    chooseDemand(
                                      { ...row.backlogSelection, assignment },
                                      `${row.name} · ${assignment} records to return`
                                    )
                                  }
                                >
                                  {number(row.backlog[assignment])}
                                </button>
                              </td>
                            )
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          )}
          <div
            id="performance-evidence"
            ref={recordsDestination}
            tabIndex={-1}
            className={`scroll-mt-6 ${performanceFocus}`}
            aria-label="Opened performance evidence"
            role="region"
            aria-live="polite"
          >
            {leadership && callDrilldown ? (
              callRecords.error ? (
                <div className={`${performancePanel} p-4`} role="alert">
                  <p>
                    Exact call cohort could not load. Stale records are hidden.
                  </p>
                  <Button
                    variant="outline"
                    onClick={() => callRecords.refetch()}
                  >
                    Retry call cohort
                  </Button>
                </div>
              ) : (
                <PerformanceRecords
                  records={callRecords.data}
                  filter={callRecordsInput}
                  title={callDrilldown.title}
                  loading={callRecords.isFetching}
                  onPage={setOffset}
                  onCaller={onCaller}
                />
              )
            ) : records.error ? (
              <div className={`${performancePanel} p-4`} role="alert">
                <p>Exact records could not load. Stale records are hidden.</p>
                <Button
                  variant="outline"
                  className="mt-2"
                  onClick={() => records.refetch()}
                >
                  Retry records
                </Button>
              </div>
            ) : (
              <PerformanceRecords
                records={records.data?.records}
                filter={recordsInput}
                title={drilldown.title}
                loading={records.isFetching}
                onPage={setOffset}
                onCaller={leadership ? onCaller : undefined}
              />
            )}
          </div>
        </section>
      )}
      {leadership && !canSnapshot && callDrilldown && (
        <div
          ref={recordsDestination}
          tabIndex={-1}
          className={`scroll-mt-6 ${performanceFocus}`}
          aria-label="Opened performance evidence"
          role="region"
        >
          <PerformanceRecords
            records={callRecords.error ? undefined : callRecords.data}
            filter={callRecordsInput}
            title={callDrilldown.title}
            loading={callRecords.isFetching}
            onPage={setOffset}
            onCaller={onCaller}
          />
          {callRecords.error && (
            <p role="alert">Exact call cohort could not load.</p>
          )}
        </div>
      )}
      <section
        className={`${performancePanel} p-4`}
        aria-label="Coverage recommendations, not proven causes"
      >
        <h3 className="font-semibold">
          Practical next steps · recommendations, not causal proof
        </h3>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Review the exact business-hours and after-hours cohorts first.
          Consider staggered break coverage, a callback or overflow queue, clear
          wait-time messaging, and checking business-hours routing. These are
          options for operational review, not findings that breaks, any named
          employee, or routing caused unanswered calls. Do not change routing
          from this read-only overview.
        </p>
      </section>
    </section>
  );
}

function PerformanceRecords({
  records,
  filter,
  title,
  loading,
  onPage,
  onCaller,
}: {
  records?: ClaimsDeskSnapshot["records"];
  filter: ClaimsDeskSnapshotInput | CallPerformanceRecordsInput;
  title: string;
  loading: boolean;
  onPage: (offset: number) => void;
  onCaller?: (phone: string) => void;
}) {
  const rows = records?.rows ?? [];
  const offset = records?.offset ?? 0;
  const limit = records?.limit ?? 5;
  const total = records?.total ?? 0;
  return (
    <section
      className={`${performancePanel} overflow-hidden`}
      aria-label="Exact performance records"
      aria-busy={loading}
    >
      <div className="p-4">
        <h4 className="font-semibold">{title}</h4>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Exact counted records · received times in Eastern ·{" "}
          {records ? `${rows.length} shown of ${number(total)}` : "Loading…"}
        </p>
        <p
          className="mt-2 break-words text-xs leading-5 text-muted-foreground"
          aria-label="Exact performance record filters"
        >
          Active filters:{" "}
          {Object.entries(filter)
            .filter(
              ([key, value]) =>
                value !== undefined && key !== "offset" && key !== "limit"
            )
            .map(
              ([key, value]) => `${key}: ${String(value).replaceAll("_", " ")}`
            )
            .join(" · ")}
          .
        </p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Callback waiting below is business-time backlog age, not caller queue
          or ring time. It does not show how long a caller waited before
          dropping.
        </p>
      </div>
      <div
        className={`overflow-x-auto ${performanceFocus}`}
        role="region"
        tabIndex={0}
        aria-label="Scrollable exact record table"
      >
        <table className="w-full text-left text-sm">
          <caption className="sr-only">
            Exact selected metric records, stored outcomes, callback backlog age
            and recorded attribution.
          </caption>
          <thead className="border-y border-border bg-muted text-xs text-muted-foreground">
            <tr>
              {[
                "Received",
                "Caller / category",
                "Stored summary",
                "Callback / waiting",
                "Handler",
              ].map(label => (
                <th scope="col" key={label} className="px-4 py-3 font-medium">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map(row => (
              <tr key={row.key} data-record-key={row.key}>
                <td className="whitespace-nowrap px-4 py-3 text-xs">
                  <time dateTime={new Date(row.receivedAt).toISOString()}>
                    {performanceDateLabel(row.receivedAt)}
                  </time>
                  <p className="mt-1 text-muted-foreground">
                    {Math.max(
                      0,
                      Math.floor(
                        (Date.now() - new Date(row.receivedAt).getTime()) /
                          3_600_000
                      )
                    )}
                    h elapsed since receipt
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    {row.receivedTimeWindow?.replaceAll("_", " ") ??
                      "Time-window classification unavailable"}
                  </p>
                </td>
                <td className="px-4 py-3">
                  {row.intakeId ? (
                    <a
                      className={`${performanceFocus} underline underline-offset-4`}
                      href={`/intake/${row.intakeId}`}
                    >
                      {row.callerName ||
                        row.callerOrg ||
                        row.callerPhone ||
                        "Unknown caller"}
                    </a>
                  ) : onCaller && row.callerPhone ? (
                    <button
                      className={`${performanceFocus} text-left underline underline-offset-4`}
                      onClick={() => onCaller(row.callerPhone!)}
                    >
                      {row.callerName || row.callerPhone}
                    </button>
                  ) : (
                    <span>
                      {row.callerName ||
                        row.callerOrg ||
                        row.callerPhone ||
                        "Unknown caller"}
                    </span>
                  )}
                  <p className="mt-1 text-xs text-muted-foreground">
                    {row.category.replaceAll("_", " ")}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Stored outcome: {row.status.replaceAll("_", " ")}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Call outcome:{" "}
                    {row.callStatus?.replaceAll("_", " ") ?? "Unavailable"}
                  </p>
                </td>
                <td className="min-w-48 px-4 py-3 text-xs leading-5">
                  {row.summary || "No stored summary available."}
                  {records?.selection === "no_note" && (
                    <p className="mt-1 text-muted-foreground">
                      Local note missing · Snapsheet unverified
                    </p>
                  )}
                </td>
                <td className="px-4 py-3 text-xs leading-5">
                  {row.slaState.replaceAll("_", " ")}
                  <p className="mt-1 text-muted-foreground">
                    {performanceQueueWait(row)}
                  </p>
                  <p className="text-muted-foreground">
                    {row.waitingBusinessMinutes == null
                      ? "Callback backlog age unavailable"
                      : `${Math.floor(row.waitingBusinessMinutes / 60)}h ${Math.floor(row.waitingBusinessMinutes % 60)}m business-time callback backlog age`}
                  </p>
                </td>
                <td className="px-4 py-3 text-xs">
                  {row.handlerName || "Unassigned"}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td
                  colSpan={5}
                  className="p-6 text-center text-sm text-muted-foreground"
                >
                  {loading || !records
                    ? "Loading exact records…"
                    : "No records match this metric and scope."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border p-3">
        <span className="text-xs text-muted-foreground">
          {total
            ? `${offset + 1}–${offset + rows.length} of ${number(total)}`
            : loading || !records
              ? "Loading record count…"
              : "No matching records"}
        </span>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            aria-label="Previous performance records"
            disabled={!records || loading || offset === 0}
            onClick={() => onPage(Math.max(0, offset - limit))}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            aria-label="Next performance records"
            disabled={!records || loading || offset + rows.length >= total}
            onClick={() => onPage(offset + limit)}
          >
            Next
          </Button>
        </div>
      </div>
    </section>
  );
}
