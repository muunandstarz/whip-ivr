import { useMemo, useRef, useState, type ReactNode } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../server/routers";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import WhipLayout from "@/components/WhipLayout";
import ResourcePageFrame from "@/components/ResourcePageFrame";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  LineChart,
  Line,
} from "recharts";
import {
  BarChart3,
  Building2,
  ExternalLink,
  FileText,
  Info,
  Mic,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-react";
import {
  analyticsCallSummary,
  analyticsDateKey,
  analyticsDateLabel,
  analyticsDuration,
  analyticsExternalUrl,
  analyticsMonthLabel,
  analyticsRate,
  analyticsTimestamp,
  analyticsTypeLabel,
  availableAnalyticsMonths,
  isAnalyticsIvrCandidate,
  selectAnalyticsDays,
  analyticsCallerTypeKey,
  analyticsCallerTypeLabel,
} from "./Analytics.helpers";

type Outputs = inferRouterOutputs<AppRouter>;
type IntakeRecord = Outputs["calls"]["callerHistory"]["intakeRecords"][number];
const focusClass =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const controlClass = `min-h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 py-2 text-sm text-card-foreground ${focusClass}`;
const chartColors = {
  answered: "var(--chart-1)",
  missed: "var(--chart-3)",
  voicemail: "var(--chart-5)",
};
const tooltipStyle = {
  background: "var(--card)",
  color: "var(--card-foreground)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  fontSize: 12,
};

function Section({
  title,
  description,
  children,
  id,
}: {
  title: string;
  description: string;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section
      id={id}
      aria-label={title}
      className="min-w-0 rounded-xl border border-border bg-card text-card-foreground shadow-sm"
    >
      <div className="border-b border-border p-4">
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {description}
        </p>
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

function QueryState({
  loading,
  error,
  missing,
  name,
  retry,
  children,
}: {
  loading?: boolean;
  error?: unknown;
  missing?: boolean;
  name: string;
  retry: () => unknown;
  children: ReactNode;
}) {
  if (error || (!loading && missing))
    return (
      <div
        role="alert"
        className="space-y-2 rounded-lg border border-border bg-muted p-3 text-sm text-foreground"
      >
        <p className="font-medium">Could not load {name}.</p>
        <p className="text-xs text-muted-foreground">
          Counts are unavailable, not zero. Retry this read-only request.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void retry()}
        >
          Retry {name}
        </Button>
      </div>
    );
  if (loading)
    return (
      <p role="status" className="py-5 text-sm text-muted-foreground">
        Loading {name}…
      </p>
    );
  return <>{children}</>;
}

function EmptyState({
  children,
  reset,
}: {
  children: ReactNode;
  reset?: () => void;
}) {
  return (
    <div className="space-y-2 rounded-lg border border-dashed border-border bg-muted/40 p-4 text-sm text-muted-foreground">
      <p>{children}</p>
      {reset && (
        <Button type="button" variant="outline" size="sm" onClick={reset}>
          Reset filters
        </Button>
      )}
    </div>
  );
}

function AnalyticsTable({
  label,
  columns,
  children,
}: {
  label: string;
  columns: string[];
  children: ReactNode;
}) {
  return (
    <div
      role="region"
      aria-label={`${label} table, scroll horizontally for all columns`}
      tabIndex={0}
      className={`overflow-x-auto rounded-lg border border-border ${focusClass}`}
    >
      <table className="w-full text-left text-sm [&_td]:px-3 [&_td]:py-3 [&_td]:align-top [&_tbody_tr]:border-b [&_tbody_tr]:border-border [&_tbody_tr:last-child]:border-0">
        <caption className="sr-only">{label}</caption>
        <thead className="bg-muted text-muted-foreground">
          <tr>
            {columns.map(column => (
              <th
                key={column}
                scope="col"
                className="whitespace-nowrap px-3 py-2 text-xs font-medium"
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function CallerType({ type }: { type: string | null | undefined }) {
  return (
    <Badge
      variant="outline"
      className="whitespace-nowrap border-border bg-accent text-xs capitalize text-accent-foreground"
    >
      {analyticsCallerTypeLabel(type)}
    </Badge>
  );
}

function IntakeRecordExpanded({ record }: { record: IntakeRecord }) {
  const recording = analyticsExternalUrl(record.aircallRecordingUrl);
  return (
    <article className="space-y-3 rounded-lg border border-border bg-muted/40 p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 break-words">
          <h4 className="font-medium">
            {record.callerName ?? "Unknown caller"}
            {record.callerOrg ? ` · ${record.callerOrg}` : ""}
          </h4>
          <p className="mt-1 text-xs text-muted-foreground">
            {analyticsTimestamp(record.createdAt)}
            {record.handlerName ? ` · Handler: ${record.handlerName}` : ""}
          </p>
        </div>
        <Badge variant="outline" className="border-border capitalize">
          {record.status}
        </Badge>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <CallerType type={record.callerType} />
        {record.source && (
          <span className="capitalize">
            Source: {analyticsTypeLabel(record.source)}
          </span>
        )}
        {record.whipClaimNumber && (
          <a
            className={`inline-flex items-center gap-1 rounded text-foreground underline underline-offset-4 ${focusClass}`}
            target="_blank"
            rel="noopener noreferrer"
            href={`https://snapsheetvice.com/claims?search=${encodeURIComponent(record.whipClaimNumber)}`}
          >
            Claim {record.whipClaimNumber} in Snapsheet{" "}
            <ExternalLink aria-hidden="true" className="h-3 w-3" />
            <span className="sr-only"> (opens new tab; login required)</span>
          </a>
        )}
      </div>
      {record.message && (
        <div>
          <p className="text-xs font-medium text-muted-foreground">
            Recorded call purpose
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words leading-6">
            {record.message}
          </p>
        </div>
      )}
      {record.notes && (
        <details>
          <summary
            className={`cursor-pointer rounded py-2 text-xs font-medium ${focusClass}`}
          >
            View intake notes
          </summary>
          <p className="whitespace-pre-wrap break-words text-xs leading-5">
            {record.notes}
          </p>
        </details>
      )}
      {record.rawTranscript?.trim() && (
        <details>
          <summary
            className={`cursor-pointer rounded py-2 text-xs font-medium ${focusClass}`}
          >
            <FileText className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
            View full transcript
          </summary>
          <p className="whitespace-pre-wrap break-words rounded-lg border border-border bg-card p-3 text-xs leading-6 text-card-foreground">
            {record.rawTranscript}
          </p>
        </details>
      )}
      {recording && (
        <a
          href={recording}
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex min-h-8 items-center gap-1 rounded text-xs underline underline-offset-4 ${focusClass}`}
        >
          <Mic aria-hidden="true" className="h-3.5 w-3.5" />
          Listen to recording<span className="sr-only"> (opens new tab)</span>
        </a>
      )}
    </article>
  );
}

function CallerHistoryDrawer({
  phone,
  onClose,
  restoreFocus,
}: {
  phone: string;
  onClose: () => void;
  restoreFocus: () => void;
}) {
  const query = trpc.calls.callerHistory.useQuery({ phone }, { retry: false });
  const data = !query.error ? query.data : undefined;
  const calls = data?.calls ?? [];
  const intakes = data?.intakeRecords ?? [];
  const callerType = data?.profile?.callerType ?? intakes[0]?.callerType;
  const timeline = [
    ...calls.map(call => ({
      kind: "call" as const,
      timestamp: new Date(call.startedAt).getTime(),
      call,
    })),
    ...intakes.map(intake => ({
      kind: "intake" as const,
      timestamp: new Date(intake.createdAt).getTime(),
      intake,
    })),
  ].sort(
    (a, b) =>
      (Number.isFinite(b.timestamp) ? b.timestamp : 0) -
      (Number.isFinite(a.timestamp) ? a.timestamp : 0)
  );

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        onCloseAutoFocus={event => {
          event.preventDefault();
          restoreFocus();
        }}
        className="max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-2xl gap-4 overflow-y-auto bg-card p-4 text-card-foreground !animate-none sm:max-w-2xl"
      >
        <DialogHeader className="pr-10 text-left">
          <DialogTitle>Caller history</DialogTitle>
          <DialogDescription className="break-words">
            {phone} · All-history detail, independent of dashboard filters. Up
            to 100 most recent calls and 20 most recent intake records.
          </DialogDescription>
        </DialogHeader>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Close caller history"
          className="absolute right-3 top-3"
          onClick={onClose}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
        <QueryState
          loading={query.isLoading}
          error={query.error}
          missing={!query.data}
          name="caller history"
          retry={query.refetch}
        >
          <div className="space-y-4 min-w-0">
            <div className="space-y-1 break-words">
              <h3 className="font-semibold">
                {intakes[0]?.callerName ??
                  data?.profile?.name ??
                  "Unknown caller"}
              </h3>
              {(intakes[0]?.callerOrg ?? data?.profile?.org) && (
                <p className="text-sm text-muted-foreground">
                  {intakes[0]?.callerOrg ?? data?.profile?.org}
                </p>
              )}
              <CallerType type={callerType} />
            </div>
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                ["Calls returned", calls.length],
                [
                  "Answered",
                  calls.filter(call => call.status === "answered").length,
                ],
                [
                  "Missed",
                  calls.filter(call => call.status === "missed").length,
                ],
                [
                  "Voicemail",
                  calls.filter(call => call.status === "voicemail").length,
                ],
              ].map(([label, value]) => (
                <div
                  className="rounded-lg border border-border bg-muted/40 p-3"
                  key={label}
                >
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="mt-1 text-xl font-semibold tabular-nums">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
            {isAnalyticsIvrCandidate(callerType) && (
              <p className="rounded-lg border border-border bg-accent p-3 text-xs leading-5 text-accent-foreground">
                Caller-type routing reference: carriers, law offices, and
                medical providers are IVR Option 1 candidates. This
                classification does not confirm that IVR was used or that a call
                was resolved.
              </p>
            )}
            <h3 className="text-sm font-semibold">
              Returned timeline · {timeline.length} events
            </h3>
            <p className="text-xs leading-5 text-muted-foreground">
              Calls and intakes may describe the same interaction; events are
              not a count of unique calls. Timestamps below use your local
              timezone.
            </p>
            {!timeline.length ? (
              <EmptyState>
                No call or intake history was returned for this phone.
              </EmptyState>
            ) : (
              <ol className="space-y-3">
                {timeline.map(item =>
                  item.kind === "intake" ? (
                    <li key={`intake-${item.intake.id}`}>
                      <IntakeRecordExpanded record={item.intake} />
                    </li>
                  ) : (
                    <li
                      key={`call-${item.call.id}`}
                      className="space-y-1 rounded-lg border border-border bg-muted/40 p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold capitalize">
                          {item.call.status}
                        </span>
                        {item.call.agentName && (
                          <span>{item.call.agentName}</span>
                        )}
                        <span className="text-muted-foreground">
                          Duration:{" "}
                          {analyticsDuration(item.call.durationSeconds)}
                        </span>
                      </div>
                      <p className="text-muted-foreground">
                        {analyticsTimestamp(item.call.startedAt)}
                      </p>
                      {item.call.status === "answered" && (
                        <p className="text-muted-foreground">
                          Live conversation; a transcript may not be available.
                        </p>
                      )}
                      {analyticsExternalUrl(item.call.voicemailUrl) && (
                        <a
                          href={analyticsExternalUrl(item.call.voicemailUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`inline-flex min-h-8 items-center rounded underline underline-offset-4 ${focusClass}`}
                        >
                          Listen to voicemail
                          <span className="sr-only"> (opens new tab)</span>
                        </a>
                      )}
                    </li>
                  )
                )}
              </ol>
            )}
          </div>
        </QueryState>
      </DialogContent>
    </Dialog>
  );
}

function AnalyticsContent() {
  const [period, setPeriod] = useState("all");
  const [callerType, setCallerType] = useState("all");
  const [agent, setAgent] = useState("all");
  const [callerSearch, setCallerSearch] = useState("");
  const [selectedPhone, setSelectedPhone] = useState<string | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const fullQuery = trpc.calls.fullAnalytics.useQuery(undefined, {
    retry: false,
  });
  const intakeQuery = trpc.intake.analytics.useQuery(undefined, {
    retry: false,
  });
  const repeatsQuery = trpc.callers.repeats.useQuery(undefined, {
    retry: false,
  });
  const classificationQuery = trpc.classify.status.useQuery(undefined, {
    retry: false,
  });
  const full = !fullQuery.error ? fullQuery.data : undefined;
  const intake = !intakeQuery.error ? intakeQuery.data : undefined;
  const repeats = !repeatsQuery.error ? repeatsQuery.data : undefined;
  const months = useMemo(
    () => availableAnalyticsMonths(full?.byDay ?? []),
    [full?.byDay]
  );
  const days = selectAnalyticsDays(full?.byDay ?? [], period);
  const summary = analyticsCallSummary(full?.totals ?? [], days, period);
  const periodLabel =
    period === "all"
      ? "All available call history"
      : analyticsMonthLabel(period);
  const validDays = days
    .map(day => analyticsDateKey(day.day))
    .filter((day): day is string => Boolean(day))
    .sort();
  const coverage = validDays.length
    ? `${analyticsDateLabel(validDays[0])} – ${analyticsDateLabel(validDays.at(-1))}`
    : "No dated call aggregates returned";
  const types = full?.byCallerType ?? [];
  const visibleTypes = types.filter(
    row =>
      callerType === "all" ||
      analyticsCallerTypeKey(row.callerType) === callerType
  );
  const agents = (full?.byAgent ?? [])
    .filter(row => row.agentName)
    .sort((a, b) => Number(b.total) - Number(a.total));
  const visibleAgents = agents.filter(
    row => agent === "all" || row.agentName === agent
  );
  const search = callerSearch.trim().toLowerCase();
  const repeatRows = (repeats ?? []).filter(row => Number(row.totalCalls) >= 3);
  const visibleRepeats = repeatRows.filter(
    row =>
      (!search ||
        [
          row.phone,
          row.name,
          row.org,
          row.intake?.callerName,
          row.intake?.callerOrg,
          row.intake?.whipClaimNumber,
        ].some(value => value?.toLowerCase().includes(search))) &&
      (callerType === "all" ||
        analyticsCallerTypeKey(row.callerType ?? row.intake?.callerType) ===
          callerType)
  );
  const callbackRows = full?.callbackPatterns ?? [];
  const visibleCallbacks = callbackRows.filter(
    row => !search || row.callerPhone?.toLowerCase().includes(search)
  );
  const ivrTotal = types
    .filter(row => isAnalyticsIvrCandidate(row.callerType))
    .reduce((sum, row) => sum + Number(row.total), 0);
  const allCallTotal = (full?.totals ?? []).reduce(
    (sum, row) => sum + Number(row.count),
    0
  );
  const activeFilters =
    period !== "all" ||
    callerType !== "all" ||
    agent !== "all" ||
    Boolean(callerSearch);
  const refreshing =
    fullQuery.isFetching ||
    intakeQuery.isFetching ||
    repeatsQuery.isFetching ||
    classificationQuery.isFetching;
  const reset = () => {
    setPeriod("all");
    setCallerType("all");
    setAgent("all");
    setCallerSearch("");
    setSelectedPhone(null);
  };
  const openHistory = (phone: string, element: HTMLElement) => {
    opener.current = element;
    setSelectedPhone(phone);
  };
  const restoreFocus = () => {
    if (opener.current?.isConnected) opener.current.focus();
  };
  const chartDays = days.map(day => ({
    day: day.day,
    Answered: Number(day.answered),
    Missed: Number(day.missed),
    Voicemail: Number(day.voicemail),
  }));
  const trend = (full?.byMonth ?? [])
    .filter(
      row =>
        period === "all" || analyticsDateKey(row.week)?.startsWith(`${period}-`)
    )
    .map(row => ({
      day: row.week,
      Answered: Number(row.answered),
      Missed: Number(row.missed),
      Voicemail: Number(row.voicemail),
    }));

  return (
    <ResourcePageFrame
      title="Intake Analytics"
      description="Read-only admin reporting for intake and call history. Understand each cohort before comparing counts; no classification jobs or call actions run here."
      icon={BarChart3}
      backHref="/"
      backLabel="Claims Desk"
      actions={
        <Button
          type="button"
          variant="outline"
          disabled={refreshing}
          onClick={() => {
            void fullQuery.refetch();
            void intakeQuery.refetch();
            void repeatsQuery.refetch();
            void classificationQuery.refetch();
          }}
        >
          <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
          {refreshing ? "Refreshing…" : "Refresh data"}
        </Button>
      }
    >
      <section
        aria-label="Analytics filters"
        className="space-y-3 rounded-xl border border-border bg-card p-4 text-card-foreground"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Explore the report</h2>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!activeFilters && !selectedPhone}
            onClick={reset}
          >
            <RotateCcw aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" />
            Reset filters
          </Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="space-y-1.5 text-xs font-medium">
            Call chart period
            <select
              aria-describedby="analytics-filter-scope"
              className={controlClass}
              value={period}
              onChange={event => setPeriod(event.target.value)}
            >
              <option value="all">All available call history</option>
              {months.map(month => (
                <option key={month} value={month}>
                  {analyticsMonthLabel(month)}
                </option>
              ))}
              {period !== "all" && !months.includes(period) && (
                <option value={period}>
                  {analyticsMonthLabel(period)} (not returned)
                </option>
              )}
            </select>
          </label>
          <label className="space-y-1.5 text-xs font-medium">
            Caller-type rows
            <select
              aria-describedby="analytics-filter-scope"
              className={controlClass}
              value={callerType}
              onChange={event => setCallerType(event.target.value)}
            >
              <option value="all">All caller types</option>
              {types.map(row => (
                <option
                  key={analyticsCallerTypeKey(row.callerType)}
                  value={analyticsCallerTypeKey(row.callerType)}
                >
                  {analyticsCallerTypeLabel(row.callerType)}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5 text-xs font-medium">
            Agent rows
            <select
              aria-describedby="analytics-filter-scope"
              className={controlClass}
              value={agent}
              onChange={event => setAgent(event.target.value)}
            >
              <option value="all">All named agents</option>
              {agents.map(row => (
                <option key={row.agentName} value={row.agentName ?? ""}>
                  {row.agentName}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5 text-xs font-medium">
            Find a repeat caller
            <input
              type="search"
              className={controlClass}
              value={callerSearch}
              placeholder="Name, phone, org or claim"
              onChange={event => setCallerSearch(event.target.value)}
              aria-describedby="analytics-filter-scope"
            />
          </label>
        </div>
        <p
          id="analytics-filter-scope"
          className="text-xs leading-5 text-muted-foreground"
        >
          Period changes the call summary and dated call charts only. Caller
          type filters the call-type table and repeat profiles; agent filters
          the agent table. Search filters repeat profiles and phone patterns
          (phone only). Row filters never change summary denominators. Intake
          and other breakdowns remain all-history.
        </p>
      </section>

      <Section
        title="Selected call period"
        description="Inbound and outbound calls from the existing call-history aggregates; not an intake count."
      >
        <QueryState
          loading={fullQuery.isLoading}
          error={fullQuery.error}
          missing={!fullQuery.data}
          name="call analytics"
          retry={fullQuery.refetch}
        >
          <div className="mb-4 space-y-1" role="status" aria-live="polite">
            <p className="font-semibold">{periodLabel}</p>
            <p className="text-xs text-muted-foreground">
              Returned call dates: {coverage}. Date groups use the database
              timezone; only dates with stored calls are returned.
            </p>
          </div>
          <dl
            className="grid grid-cols-2 gap-3 lg:grid-cols-5"
            data-testid="call-summary"
          >
            {[
              [
                "Total calls",
                summary.total.toLocaleString(),
                "All recorded statuses",
              ],
              [
                "Answered",
                summary.answered.toLocaleString(),
                "Recorded status: answered",
              ],
              [
                "Missed",
                summary.missed.toLocaleString(),
                "Recorded status: missed",
              ],
              [
                "Voicemail",
                summary.voicemail.toLocaleString(),
                "Recorded status: voicemail",
              ],
              [
                "Answer rate",
                summary.answerRate == null ? "—" : `${summary.answerRate}%`,
                `${summary.answered.toLocaleString()} answered ÷ ${summary.total.toLocaleString()} total calls`,
              ],
            ].map(([label, value, note]) => (
              <div
                className="min-w-0 rounded-lg border border-border bg-muted/40 p-3"
                key={label}
              >
                <dt className="text-xs font-medium text-muted-foreground">
                  {label}
                </dt>
                <dd className="mt-2 break-words text-2xl font-semibold tabular-nums">
                  {value}
                </dd>
                <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                  {note}
                </p>
              </div>
            ))}
          </dl>
          {summary.total === 0 && (
            <div className="mt-4">
              <EmptyState reset={activeFilters ? reset : undefined}>
                No calls were returned for this period. A zero denominator has
                no answer rate.
              </EmptyState>
            </div>
          )}
        </QueryState>
      </Section>

      <Section
        title="Intake by caller type"
        description="All-history intake records, including all stored sources; this is not a voicemail-only cohort and does not follow the call period filter."
      >
        <QueryState
          loading={intakeQuery.isLoading}
          error={intakeQuery.error}
          missing={!intakeQuery.data}
          name="intake analytics"
          retry={intakeQuery.refetch}
        >
          {!intake?.byCallerType.length ? (
            <EmptyState>
              No intake caller-type aggregates were returned.
            </EmptyState>
          ) : (
            <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {intake.byCallerType.map(row => (
                <div
                  key={analyticsCallerTypeKey(row.callerType)}
                  className="rounded-lg border border-border bg-accent p-3 text-accent-foreground"
                >
                  <dt className="break-words text-xs capitalize">
                    {analyticsCallerTypeLabel(row.callerType)}
                  </dt>
                  <dd className="mt-2 text-2xl font-semibold tabular-nums">
                    {Number(row.count).toLocaleString()}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {Boolean(intake?.byStatus.length) && (
            <div
              className="mt-4 flex flex-wrap gap-2 text-xs"
              aria-label="All-history intake statuses"
            >
              {intake?.byStatus.map(row => (
                <Badge
                  key={row.status}
                  variant="outline"
                  className="border-border capitalize"
                >
                  {row.status}: {Number(row.count).toLocaleString()}
                </Badge>
              ))}
            </div>
          )}
        </QueryState>
      </Section>

      <Section
        title="Caller type breakdown · all history"
        description={`Showing ${visibleTypes.length} of ${types.length} caller-type groups. Answer rate uses each group's total, including any other statuses. This table does not follow the period filter.`}
      >
        <QueryState
          loading={fullQuery.isLoading}
          error={fullQuery.error}
          missing={!fullQuery.data}
          name="call-type breakdown"
          retry={fullQuery.refetch}
        >
          {!visibleTypes.length ? (
            <EmptyState reset={callerType !== "all" ? reset : undefined}>
              No caller-type groups match this view.
            </EmptyState>
          ) : (
            <AnalyticsTable
              label="All-history caller types"
              columns={[
                "Caller type",
                "Total",
                "Answered",
                "Missed",
                "Voicemail",
                "Answer rate",
                "IVR reference",
              ]}
            >
              {visibleTypes.map(row => (
                <tr key={analyticsCallerTypeKey(row.callerType)}>
                  <td>
                    <CallerType type={row.callerType} />
                  </td>
                  <td className="font-semibold tabular-nums">
                    {Number(row.total).toLocaleString()}
                  </td>
                  <td>{Number(row.answered).toLocaleString()}</td>
                  <td>{Number(row.missed).toLocaleString()}</td>
                  <td>{Number(row.voicemail).toLocaleString()}</td>
                  <td>
                    {analyticsRate(Number(row.answered), Number(row.total))}
                  </td>
                  <td className="text-xs">
                    {isAnalyticsIvrCandidate(row.callerType)
                      ? "Option 1 candidate"
                      : "—"}
                  </td>
                </tr>
              ))}
            </AnalyticsTable>
          )}
          {ivrTotal > 0 && (
            <p className="mt-3 rounded-lg border border-border bg-accent p-3 text-xs leading-5 text-accent-foreground">
              <Info aria-hidden="true" className="mr-1 inline h-3.5 w-3.5" />
              IVR routing reference: {ivrTotal.toLocaleString()} calls from
              carriers, law offices and medical providers (
              {analyticsRate(ivrTotal, allCallTotal)} of all-history calls).
              Caller type alone does not establish self-service use, resolution,
              or capacity savings.
            </p>
          )}
        </QueryState>
      </Section>

      <Section
        title={`Daily call volume · ${periodLabel}`}
        description="Counts by recorded call outcome. Other statuses remain in Total and in the answer-rate denominator, but are not stacked in the chart."
      >
        <QueryState
          loading={fullQuery.isLoading}
          error={fullQuery.error}
          missing={!fullQuery.data}
          name="daily call volume"
          retry={fullQuery.refetch}
        >
          {!days.length ? (
            <EmptyState reset={activeFilters ? reset : undefined}>
              No dated call volume was returned for this period.
            </EmptyState>
          ) : (
            <>
              <div
                className="h-56 min-w-0"
                aria-label="Daily answered, missed and voicemail call chart; exact values available in the table below"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartDays} accessibilityLayer>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="var(--border)"
                    />
                    <XAxis
                      dataKey="day"
                      tick={{ fontSize: 10 }}
                      tickFormatter={value => String(value).slice(5)}
                      minTickGap={30}
                      stroke="var(--muted-foreground)"
                    />
                    <YAxis
                      allowDecimals={false}
                      width={36}
                      tick={{ fontSize: 10 }}
                      stroke="var(--muted-foreground)"
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      labelFormatter={value =>
                        analyticsDateLabel(String(value))
                      }
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar
                      dataKey="Answered"
                      fill={chartColors.answered}
                      stackId="calls"
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="Missed"
                      fill={chartColors.missed}
                      stackId="calls"
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="Voicemail"
                      fill={chartColors.voicemail}
                      stackId="calls"
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <details className="mt-3">
                <summary
                  className={`cursor-pointer rounded py-2 text-sm font-medium ${focusClass}`}
                >
                  View daily values and answer rates
                </summary>
                <AnalyticsTable
                  label="Selected-period daily calls"
                  columns={[
                    "Date",
                    "Total",
                    "Answered",
                    "Missed",
                    "Voicemail",
                    "Answer rate",
                  ]}
                >
                  {days.map((row, index) => (
                    <tr key={row.day ?? `undated-${index}`}>
                      <td className="whitespace-nowrap">
                        {analyticsDateLabel(row.day)}
                      </td>
                      <td>{Number(row.total)}</td>
                      <td>{Number(row.answered)}</td>
                      <td>{Number(row.missed)}</td>
                      <td>{Number(row.voicemail)}</td>
                      <td>
                        {analyticsRate(Number(row.answered), Number(row.total))}
                      </td>
                    </tr>
                  ))}
                </AnalyticsTable>
              </details>
            </>
          )}
        </QueryState>
      </Section>

      <Section
        title={`Call outcome trend · ${periodLabel}`}
        description="The legacy trend endpoint returns dated outcome counts, not answer-rate percentages or repeat-caller counts."
      >
        <QueryState
          loading={fullQuery.isLoading}
          error={fullQuery.error}
          missing={!fullQuery.data}
          name="call outcome trend"
          retry={fullQuery.refetch}
        >
          {!trend.length ? (
            <EmptyState>
              No outcome-trend points were returned for this period.
            </EmptyState>
          ) : (
            <>
              <div
                className="h-48 min-w-0"
                aria-label="Call outcome count trend; exact values available below"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trend} accessibilityLayer>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="var(--border)"
                    />
                    <XAxis
                      dataKey="day"
                      tick={{ fontSize: 10 }}
                      tickFormatter={value => String(value).slice(5)}
                      minTickGap={30}
                      stroke="var(--muted-foreground)"
                    />
                    <YAxis
                      allowDecimals={false}
                      width={36}
                      tick={{ fontSize: 10 }}
                      stroke="var(--muted-foreground)"
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      labelFormatter={value =>
                        analyticsDateLabel(String(value))
                      }
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line
                      type="linear"
                      dataKey="Answered"
                      stroke={chartColors.answered}
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="linear"
                      dataKey="Missed"
                      stroke={chartColors.missed}
                      strokeDasharray="5 3"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="linear"
                      dataKey="Voicemail"
                      stroke={chartColors.voicemail}
                      strokeDasharray="2 3"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <details className="mt-3">
                <summary
                  className={`cursor-pointer rounded py-2 text-sm font-medium ${focusClass}`}
                >
                  View outcome-trend values
                </summary>
                <AnalyticsTable
                  label="Selected-period call outcome trend"
                  columns={["Date", "Answered", "Missed", "Voicemail"]}
                >
                  {trend.map((row, index) => (
                    <tr key={row.day ?? index}>
                      <td className="whitespace-nowrap">
                        {analyticsDateLabel(row.day)}
                      </td>
                      <td>{row.Answered}</td>
                      <td>{row.Missed}</td>
                      <td>{row.Voicemail}</td>
                    </tr>
                  ))}
                </AnalyticsTable>
              </details>
            </>
          )}
        </QueryState>
      </Section>

      <Section
        title="Repeat caller profiles · 3+ calls"
        description={`All-history profile totals; showing ${visibleRepeats.length} of ${repeatRows.length} matching-threshold profiles in the server's top-50 repeat-profile response. Use a caller's history button for details, independent of period.`}
      >
        <QueryState
          loading={repeatsQuery.isLoading}
          error={repeatsQuery.error}
          missing={!repeatsQuery.data}
          name="repeat caller profiles"
          retry={repeatsQuery.refetch}
        >
          {!visibleRepeats.length ? (
            <EmptyState
              reset={search || callerType !== "all" ? reset : undefined}
            >
              {repeatRows.length
                ? "No repeat caller profiles match these row filters."
                : "No profiles with three or more calls were returned."}
            </EmptyState>
          ) : (
            <AnalyticsTable
              label="Repeat caller profiles"
              columns={[
                "Caller",
                "Organization",
                "Claim",
                "Type",
                "Profile calls",
                "Last call",
                "History",
              ]}
            >
              {visibleRepeats.map(row => (
                <tr key={row.phone}>
                  <td>
                    <p className="font-medium">
                      {row.intake?.callerName ?? row.name ?? "Unknown caller"}
                    </p>
                    <p className="mt-1 whitespace-nowrap font-mono text-xs text-muted-foreground">
                      {row.phone}
                    </p>
                  </td>
                  <td>{row.intake?.callerOrg ?? row.org ?? "—"}</td>
                  <td>{row.intake?.whipClaimNumber ?? "—"}</td>
                  <td>
                    <CallerType
                      type={row.callerType ?? row.intake?.callerType}
                    />
                  </td>
                  <td className="font-semibold tabular-nums">
                    {Number(row.totalCalls)}
                  </td>
                  <td className="whitespace-nowrap text-xs">
                    {analyticsTimestamp(row.lastCallAt)}
                  </td>
                  <td>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`View history for ${row.phone}`}
                      onClick={event =>
                        openHistory(row.phone, event.currentTarget)
                      }
                    >
                      View history
                    </Button>
                  </td>
                </tr>
              ))}
            </AnalyticsTable>
          )}
        </QueryState>
      </Section>

      <Section
        title="Repeated phone patterns · 3+ calls"
        description={`All-history call records grouped by phone, limited to the top 20 phones. Showing ${visibleCallbacks.length} of ${callbackRows.length} returned phones. Repetition does not establish an unresolved claim.`}
      >
        <QueryState
          loading={fullQuery.isLoading}
          error={fullQuery.error}
          missing={!fullQuery.data}
          name="repeated phone patterns"
          retry={fullQuery.refetch}
        >
          {!visibleCallbacks.length ? (
            <EmptyState reset={search ? reset : undefined}>
              {callbackRows.length
                ? "No repeated phone patterns match this phone search."
                : "No phones with three or more stored calls were returned."}
            </EmptyState>
          ) : (
            <AnalyticsTable
              label="Repeated phone patterns"
              columns={[
                "Phone",
                "Total",
                "Answered",
                "Missed",
                "Voicemail",
                "Last call",
                "History",
              ]}
            >
              {visibleCallbacks.map((row, index) => (
                <tr key={row.callerPhone ?? index}>
                  <td className="whitespace-nowrap font-mono text-xs">
                    {row.callerPhone ?? "Unknown"}
                  </td>
                  <td>{Number(row.totalCalls)}</td>
                  <td>{Number(row.answeredCalls)}</td>
                  <td>{Number(row.missedCalls)}</td>
                  <td>{Number(row.voicemailCalls)}</td>
                  <td className="whitespace-nowrap text-xs">
                    {analyticsTimestamp(row.lastCallAt)}
                  </td>
                  <td>
                    {row.callerPhone ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`View phone pattern history for ${row.callerPhone}`}
                        onClick={event =>
                          openHistory(row.callerPhone!, event.currentTarget)
                        }
                      >
                        View history
                      </Button>
                    ) : (
                      "Unavailable"
                    )}
                  </td>
                </tr>
              ))}
            </AnalyticsTable>
          )}
        </QueryState>
      </Section>

      <Section
        title="Agent call breakdown · all history"
        description={`Showing ${visibleAgents.length} of ${agents.length} named agents. No roster or period filter is applied by this endpoint. Average duration includes answered-call durations only; these counts alone are not a performance score.`}
      >
        <QueryState
          loading={fullQuery.isLoading}
          error={fullQuery.error}
          missing={!fullQuery.data}
          name="agent breakdown"
          retry={fullQuery.refetch}
        >
          {!visibleAgents.length ? (
            <EmptyState reset={agent !== "all" ? reset : undefined}>
              No named-agent call aggregates match this view.
            </EmptyState>
          ) : (
            <AnalyticsTable
              label="All-history agent calls"
              columns={[
                "Agent",
                "Total",
                "Answered",
                "Missed",
                "Voicemail",
                "Avg answered duration",
                "Answer rate",
              ]}
            >
              {visibleAgents.map(row => (
                <tr key={row.agentName}>
                  <td className="font-medium">{row.agentName}</td>
                  <td>{Number(row.total).toLocaleString()}</td>
                  <td>{Number(row.answered).toLocaleString()}</td>
                  <td>{Number(row.missed).toLocaleString()}</td>
                  <td>{Number(row.voicemail).toLocaleString()}</td>
                  <td className="whitespace-nowrap">
                    {analyticsDuration(
                      row.avgDurationSeconds == null
                        ? null
                        : Number(row.avgDurationSeconds)
                    )}
                  </td>
                  <td>
                    {analyticsRate(Number(row.answered), Number(row.total))}
                  </td>
                </tr>
              ))}
            </AnalyticsTable>
          )}
        </QueryState>
      </Section>

      <Section
        title="Call classification status · read only"
        description="Existing classification coverage is shown for context. Analytics does not transcribe recordings, rewrite caller types, or run batch classification."
      >
        <QueryState
          loading={classificationQuery.isLoading}
          error={classificationQuery.error}
          missing={!classificationQuery.data}
          name="classification status"
          retry={classificationQuery.refetch}
        >
          <p className="text-sm">
            <Mic
              className="mr-2 inline h-4 w-4 text-muted-foreground"
              aria-hidden="true"
            />
            <strong className="tabular-nums">
              {Number(
                classificationQuery.data?.withRecording ?? 0
              ).toLocaleString()}
            </strong>{" "}
            calls with recordings await classification.
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            No classification action is available on this read-only page.
          </p>
        </QueryState>
      </Section>

      <details className="rounded-xl border border-border bg-card p-4 text-card-foreground">
        <summary
          className={`cursor-pointer rounded text-sm font-semibold ${focusClass}`}
        >
          Metric definitions and reporting limits
        </summary>
        <dl className="mt-4 space-y-4 text-sm leading-6">
          <div>
            <dt className="font-semibold">Answer rate</dt>
            <dd className="text-muted-foreground">
              Answered calls divided by all recorded calls in the applicable
              cohort, rounded to the nearest whole percent. Total is not
              replaced by answered + missed + voicemail. Zero total displays
              “—”, not 0%.
            </dd>
          </div>
          <div>
            <dt className="font-semibold">Intake versus calls</dt>
            <dd className="text-muted-foreground">
              Intake records and call-history records are different datasets.
              Intake caller-type and status counts include every stored source
              across all history. They are not evidence of voicemail conversion
              or callback SLA performance.
            </dd>
          </div>
          <div>
            <dt className="font-semibold">Dates and completeness</dt>
            <dd className="text-muted-foreground">
              The call period selects existing dated aggregates in your browser;
              it does not refetch a new server cohort. All-history totals and
              undated breakdowns come directly from their existing endpoints.
              Returned date coverage does not assert completeness. No absent
              dates are filled as zero.
            </dd>
          </div>
          <div>
            <dt className="font-semibold">Repeat callers and routing</dt>
            <dd className="text-muted-foreground">
              Profile totals and grouped call-history totals may differ. Profile
              results are capped at 50; repeated phone patterns at 20; detail at
              100 calls and 20 intakes. Three calls do not prove unresolved
              status. IVR references are based on caller type, not observed
              routing.
            </dd>
          </div>
        </dl>
      </details>
      {selectedPhone && (
        <CallerHistoryDrawer
          phone={selectedPhone}
          onClose={() => setSelectedPhone(null)}
          restoreFocus={restoreFocus}
        />
      )}
    </ResourcePageFrame>
  );
}

export default function Analytics() {
  const { user, loading } = useAuth();
  const { isImpersonating, impersonating } = useImpersonation();
  // Mount no analytics hooks or cached detail when a native admin is in handler preview.
  const nativeAdmin =
    user?.role === "admin" && !isImpersonating && !impersonating;
  return (
    <WhipLayout>
      {loading ? (
        <ResourcePageFrame
          title="Intake Analytics"
          description="Checking admin access."
          icon={BarChart3}
          backHref="/"
          backLabel="Claims Desk"
        >
          <p role="status" className="text-sm text-muted-foreground">
            Checking access…
          </p>
        </ResourcePageFrame>
      ) : nativeAdmin ? (
        <AnalyticsContent />
      ) : (
        <ResourcePageFrame
          title="Intake Analytics"
          description="This report is available only in native Admin View, outside handler preview."
          icon={Building2}
          backHref="/"
          backLabel="Claims Desk"
        >
          <div
            role="status"
            className="rounded-xl border border-border bg-card p-4 text-card-foreground"
          >
            <h2 className="font-semibold">
              Admin reporting is not available in this view
            </h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Return to Claims Desk. An administrator must exit handler preview
              to see this report. No analytics requests or caller details are
              loaded here.
            </p>
          </div>
        </ResourcePageFrame>
      )}
    </WhipLayout>
  );
}
