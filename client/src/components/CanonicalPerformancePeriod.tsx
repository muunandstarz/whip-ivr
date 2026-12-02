import type {
  ClaimsDeskPerformanceComparison,
  ClaimsDeskPerformanceWindow,
  ClaimsDeskSnapshot,
  ClaimsDeskSnapshotInput,
} from "@shared/claimsDeskMetrics";
import {
  performanceChange,
  performanceDateLabel,
  performanceFocus,
  performancePanel,
  performanceRate,
} from "./callPerformancePresentation";

const count = (value: number | null | undefined) =>
  value == null ? "Unavailable" : value.toLocaleString();
function state(window: ClaimsDeskPerformanceWindow) {
  return window.status === "future"
    ? "Future period · not yet observed"
    : window.status === "no_records"
      ? "No retained inbound records · coverage unverified"
      : window.partial
        ? "Recorded history · partial period"
        : "Recorded history · coverage unverified";
}
function WindowCounts({
  window,
  privateScope,
}: {
  window: ClaimsDeskPerformanceWindow;
  privateScope: boolean;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-background p-3 text-foreground">
      <h4 className="text-sm font-semibold">{window.label}</h4>
      <p className="mt-1 text-xs text-muted-foreground">{state(window)}</p>
      <p className="mt-2 text-lg font-semibold tabular-nums">
        {count(window.inboundReceived)}{" "}
        <span className="text-xs font-normal">recorded inbound</span>
      </p>
      <p className="mt-1 text-xs leading-5">
        {count(window.inboundAnswered)} answered ·{" "}
        {count(window.inboundUnanswered)} unanswered
      </p>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        {privateScope
          ? "Pickup rate unavailable · attribution only"
          : `Answered / inbound received: ${performanceRate(window.answerRate)}`}
      </p>
      <p className="mt-2 break-words text-xs leading-5 text-muted-foreground">
        {performanceDateLabel(window.start)} →{" "}
        {performanceDateLabel(window.end)} (end exclusive)
      </p>
      {window.status === "future" && (
        <p className="mt-1 text-xs text-muted-foreground">
          Scheduled through {performanceDateLabel(window.scheduledEnd)}
        </p>
      )}
    </div>
  );
}
function Comparison({
  comparison,
  title,
  privateScope,
}: {
  comparison: ClaimsDeskPerformanceComparison;
  title: string;
  privateScope: boolean;
}) {
  return (
    <section className={`${performancePanel} p-4`} aria-label={title}>
      <h3 className="font-semibold">{title}</h3>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        {comparison.label}. Equal elapsed observed time, not full-period totals
        or staffed hours. Movement in retained history is not evidence of a
        cause.
      </p>
      <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
        <WindowCounts window={comparison.current} privateScope={privateScope} />
        {comparison.previous ? (
          <WindowCounts
            window={comparison.previous}
            privateScope={privateScope}
          />
        ) : (
          <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
            Prior window unavailable.
          </p>
        )}
      </div>
      {comparison.available ? (
        <p className="mt-3 text-sm leading-6 tabular-nums">
          Recorded inbound movement:{" "}
          {performanceChange(comparison.receivedChange)} (
          {performanceRate(comparison.percentReceivedChange)} change). Answered:{" "}
          {performanceChange(comparison.answeredChange)}; unanswered:{" "}
          {performanceChange(comparison.unansweredChange)}.{" "}
          {privateScope
            ? "Handler pickup-rate comparison unavailable."
            : `Answer-rate movement: ${performanceChange(comparison.answerRateChangePoints, " pp")}.`}
        </p>
      ) : (
        <p className="mt-3 rounded-md bg-muted p-3 text-sm text-muted-foreground">
          Comparison unavailable:{" "}
          {comparison.reason ?? "No comparable retained inbound evidence."}{" "}
          Current recorded counts remain separate.
        </p>
      )}
    </section>
  );
}

type Props = {
  snapshot: ClaimsDeskSnapshot;
  showSelected: boolean;
  onChoose: (filter: ClaimsDeskSnapshotInput, title: string) => void;
  onPeriod: (selection: ClaimsDeskSnapshotInput) => void;
};
export default function CanonicalPerformancePeriod({
  snapshot,
  showSelected,
  onChoose,
  onPeriod,
}: Props) {
  const performance = snapshot.performance;
  const privateScope = snapshot.scope.kind === "handler";
  if (!performance)
    return (
      <p
        className={`${performancePanel} p-4 text-sm text-muted-foreground`}
        role="status"
      >
        Calendar comparisons, YTD progress and caller queue-wait evidence are
        unavailable from this snapshot. No substitute window or timing is
        inferred.
      </p>
    );
  const selected = performance.selected;
  const unanswered = performance.unanswered;
  const wait = unanswered.abandonedWait;
  const ytd = performance.ytdProgress;
  return (
    <div
      className="min-w-0 space-y-4"
      aria-label="Canonical calendar performance"
    >
      <p className="text-xs leading-5 text-muted-foreground">
        Canonical selected-period evidence ·{" "}
        {privateScope
          ? "your server-scoped recorded attribution"
          : "all captured inbound records"}
        . Calendar comparisons and wait evidence are independent of the legacy
        team/handler trend filter.
      </p>
      {showSelected && (
        <section
          className={`${performancePanel} p-4`}
          aria-label="Selected calendar period counts"
        >
          <h3 className="font-semibold">
            {selected.label} · selected-period inbound
          </h3>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {state(selected)}. {selected.coverageReason}
          </p>
          <p className="mt-2 break-words text-xs leading-5 text-muted-foreground">
            {performanceDateLabel(selected.start)} →{" "}
            {performanceDateLabel(selected.end)} (end exclusive)
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {(
              [
                [
                  "answered",
                  "Inbound answered",
                  selected.inboundAnswered,
                  selected.answerRate,
                ],
                [
                  "inbound_missed",
                  "Inbound unanswered",
                  selected.inboundUnanswered,
                  unanswered.percentOfInbound,
                ],
              ] as const
            ).map(([selection, label, value, rate]) => (
              <button
                key={selection}
                type="button"
                className={`${performanceFocus} rounded-lg border border-border bg-background p-3 text-left text-foreground hover:bg-accent hover:text-accent-foreground`}
                onClick={() =>
                  onChoose(
                    { selection },
                    `${selected.label} · ${label.toLowerCase()}`
                  )
                }
              >
                <h4 className="text-sm font-semibold">{label}</h4>
                <p className="mt-2 text-2xl font-semibold tabular-nums">
                  {count(value)}
                </p>
                <p className="mt-2 text-xs leading-5">
                  {privateScope
                    ? "Attributed count only; pickup rate unavailable."
                    : `${performanceRate(rate)} · ${count(value)} / ${count(selected.inboundReceived)} recorded inbound received.`}
                </p>
                <span className="mt-2 block text-xs underline underline-offset-4">
                  View exact records
                </span>
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs leading-5 text-muted-foreground">
            Outbound is excluded. Unanswered = inbound received − inbound
            answered; it includes voicemail and other stored outcomes, not only
            abandonment. Rates are unavailable for future or missing-history
            periods.
          </p>
          <button
            type="button"
            className={`${performanceFocus} mt-3 text-left text-sm underline underline-offset-4`}
            onClick={() =>
              onChoose(
                { selection: "business_inbound" },
                `${selected.label} · business-hours inbound`
              )
            }
          >
            Business-hours inbound: {count(selected.businessHoursAnswered)}{" "}
            answered / {count(selected.businessHoursReceived)} received ·{" "}
            {privateScope
              ? "Pickup rate unavailable"
              : performanceRate(selected.businessHoursAnswerRate)}
          </button>
          <div
            className="mt-4 grid gap-3 sm:grid-cols-2"
            aria-label="Selected unanswered time and outcome breakdown"
          >
            <div>
              <h4 className="text-sm font-semibold">
                When unanswered calls arrived
              </h4>
              <p className="mt-1 text-xs text-muted-foreground">
                Disjoint Eastern windows; denominator {count(unanswered.total)}{" "}
                unanswered.
              </p>
              <div className="mt-2 space-y-2">
                {unanswered.byTimeWindow.map(row => (
                  <button
                    type="button"
                    key={row.timeWindow}
                    className={`${performanceFocus} flex min-h-10 w-full flex-wrap justify-between gap-2 rounded-md border border-border px-3 py-2 text-left text-sm hover:bg-accent hover:text-accent-foreground`}
                    onClick={() =>
                      onChoose(
                        row.selection,
                        `${selected.label} · unanswered ${row.label}`
                      )
                    }
                  >
                    <span>{row.label}</span>
                    <span className="tabular-nums">
                      {count(row.count)} ·{" "}
                      {performanceRate(row.percentOfUnanswered)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <h4 className="text-sm font-semibold">
                Stored unanswered outcomes
              </h4>
              <p className="mt-1 text-xs text-muted-foreground">
                Outcome is evidence, not an explanation of employee behavior.
              </p>
              <div className="mt-2 space-y-2">
                {unanswered.byOutcome.map(row => (
                  <button
                    type="button"
                    key={row.status}
                    className={`${performanceFocus} flex min-h-10 w-full flex-wrap justify-between gap-2 rounded-md border border-border px-3 py-2 text-left text-sm hover:bg-accent hover:text-accent-foreground`}
                    onClick={() =>
                      onChoose(
                        row.selection,
                        `${selected.label} · stored ${row.status} outcome`
                      )
                    }
                  >
                    <span>{row.status.replaceAll("_", " ")}</span>
                    <span className="tabular-nums">
                      {count(row.count)} ·{" "}
                      {performanceRate(row.percentOfUnanswered)}
                    </span>
                  </button>
                ))}
                {!unanswered.byOutcome.length && (
                  <p className="text-sm text-muted-foreground">
                    No retained unanswered outcomes in this window.
                  </p>
                )}
              </div>
            </div>
          </div>
          <Comparison
            comparison={performance.comparison}
            title="Selected-period equal-elapsed comparison"
            privateScope={privateScope}
          />
        </section>
      )}
      <section
        className={`${performancePanel} p-4`}
        aria-label="Dropped call and queue wait evidence"
      >
        <h3 className="font-semibold">
          Dropped calls · recorded abandonment & wait evidence
        </h3>
        <p className="mt-2 text-sm leading-6">
          {count(wait.totalAbandoned)} stored abandoned outcomes out of{" "}
          {count(unanswered.total)} unanswered calls. Do not relabel all
          unanswered calls as dropped.
        </p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Queue-wait evidence: {wait.status}. {wait.reason} Known positive
          source waits: {count(wait.knownWaitCount)}; unknown:{" "}
          {count(wait.unknownWaitCount)}. Median of known waits only:{" "}
          {wait.medianSeconds == null
            ? "Unavailable"
            : `${count(wait.medianSeconds)} seconds`}
          .
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {wait.buckets.map(bucket => (
            <button
              key={bucket.key}
              type="button"
              aria-label={`Inspect abandoned queue wait ${bucket.label}`}
              className={`${performanceFocus} min-h-10 rounded-md border border-border p-3 text-left text-sm hover:bg-accent hover:text-accent-foreground`}
              onClick={() =>
                onChoose(
                  bucket.selection,
                  `${selected.label} · abandoned · ${bucket.label}`
                )
              }
            >
              <span>
                {bucket.label}:{" "}
                <strong className="tabular-nums">{count(bucket.count)}</strong>
              </span>
              <span className="mt-1 block text-xs text-muted-foreground">
                {bucket.key === "unknown"
                  ? "Not a measured wait"
                  : `${performanceRate(bucket.percentOfKnown)} of known waits`}
              </span>
            </button>
          ))}
        </div>
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          Zero/default, missing and unverified waits are unknown. Total call
          duration and callback backlog age are never substituted for time
          before abandonment.
        </p>
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          Historical availability: {performance.historicalAvailability.status}.{" "}
          {performance.historicalAvailability.reason} Unanswered during business
          hours does not prove lunch, who was away, or an employee absence
          longer than one hour.
        </p>
      </section>
      <Comparison
        comparison={performance.halfYearComparison}
        title="H1 compared with H2 · equal elapsed"
        privateScope={privateScope}
      />
      <details className={`${performancePanel} p-4`}>
        <summary
          className={`${performanceFocus} cursor-pointer text-sm font-semibold`}
        >
          Quarter & half-year full-window counts · {ytd.year}
        </summary>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">
          Full-window counts below are not equal-time comparisons. Partial H2 is
          not equivalent to full H1. Missing history is not verified zero;
          future periods have not occurred.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {performance.calendarPeriods.map(window => (
            <div key={window.key} className="min-w-0">
              <WindowCounts window={window} privateScope={privateScope} />
              {window.selection && (
                <button
                  type="button"
                  className={`${performanceFocus} mt-1 min-h-9 text-left text-xs underline underline-offset-4`}
                  onClick={() => onPeriod(window.selection!)}
                >
                  Select {window.label}
                </button>
              )}
            </div>
          ))}
        </div>
      </details>
      <section className={`${performancePanel} p-4`} aria-label="YTD progress">
        <h3 className="font-semibold">YTD progress · {ytd.year}</h3>
        <p className="mt-2 text-sm leading-6">
          Calendar elapsed: {performanceRate(ytd.calendarElapsedPercent)} ·{" "}
          {count(ytd.elapsedDays)} of {count(ytd.daysInYear)} days. This is time
          elapsed, not performance against a target. No performance target is
          configured.
        </p>
        <progress
          className="mt-3 h-3 w-full accent-primary"
          max={100}
          value={ytd.calendarElapsedPercent}
          aria-label={`${ytd.year} calendar time elapsed`}
        />
        <div className="mt-3">
          <WindowCounts window={ytd.current} privateScope={privateScope} />
        </div>
        <div
          className="mt-3 overflow-x-auto rounded-lg border border-border"
          role="region"
          aria-label="YTD month evidence table"
          tabIndex={0}
        >
          <table className="w-full text-left text-sm">
            <caption className="sr-only">
              YTD monthly retained inbound evidence, with distinct future and
              missing-history states.
            </caption>
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr>
                {[
                  "Month",
                  "History state",
                  "Received",
                  "Answered",
                  "Unanswered",
                  "Answer share",
                ].map(label => (
                  <th scope="col" key={label} className="px-3 py-3 font-medium">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {ytd.months.map(window => (
                <tr
                  key={`${window.key}:${window.selection?.month ?? window.label}`}
                >
                  <th
                    scope="row"
                    className="whitespace-nowrap px-3 py-3 text-left font-medium"
                  >
                    {window.selection ? (
                      <button
                        type="button"
                        className={`${performanceFocus} min-h-9 underline underline-offset-4`}
                        onClick={() => onPeriod(window.selection!)}
                      >
                        {window.label}
                      </button>
                    ) : (
                      window.label
                    )}
                  </th>
                  <td className="min-w-48 px-3 py-3 text-xs">
                    {state(window)}
                  </td>
                  <td className="px-3 py-3 tabular-nums">
                    {count(window.inboundReceived)}
                  </td>
                  <td className="px-3 py-3 tabular-nums">
                    {count(window.inboundAnswered)}
                  </td>
                  <td className="px-3 py-3 tabular-nums">
                    {count(window.inboundUnanswered)}
                  </td>
                  <td className="px-3 py-3 tabular-nums">
                    {privateScope
                      ? "Unavailable"
                      : performanceRate(window.answerRate)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-4">
          <Comparison
            comparison={ytd.comparison}
            title="YTD versus prior year · equal elapsed"
            privateScope={privateScope}
          />
        </div>
      </section>
    </div>
  );
}
