import { useEffect, useId, useRef, useState } from "react";
import { Link } from "wouter";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Clock,
  Phone,
  RefreshCw,
} from "lucide-react";
import type { ClaimsDeskRecord } from "@shared/claimsDeskMetrics";
import { useCallbackPriority } from "@/hooks/useCallbackPriority";
import { useSoftphone } from "@/contexts/SoftphoneContext";
import "./claimsDeskCallbackPriority.css";

type Selection = "focus_overdue" | "focus_due_soon" | "intake_to_return";
type Props = { onSelect: (selection: Selection) => void };
type Checkin = { date: string; phase: "daily" | "endday" };

/** Eastern wall-clock business dates, including DST; this never schedules work. */
export function callbackCheckinPhase(now: Date): Checkin | null {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find(p => p.type === type)?.value ?? "";
  const hour = Number(part("hour"));
  if (["Sat", "Sun"].includes(part("weekday")) || hour < 9 || hour >= 18)
    return null;
  return {
    date: `${part("year")}-${part("month")}-${part("day")}`,
    phase: hour >= 17 ? "endday" : "daily",
  };
}

function useCheckinClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const wake = () => setNow(new Date());
    const timer = window.setInterval(wake, 30_000);
    window.addEventListener("focus", wake);
    window.addEventListener("pageshow", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", wake);
      window.removeEventListener("pageshow", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, []);
  return now;
}

function readDismissed(key: string | null) {
  if (!key) return false;
  try {
    return window.localStorage.getItem(key) === "acknowledged";
  } catch {
    return false;
  }
}

function CallbackCheckin({
  viewerKey,
  preview,
  total,
}: {
  viewerKey: string;
  preview: boolean;
  total: number;
}) {
  const phase = callbackCheckinPhase(useCheckinClock());
  // Only an opaque viewer/scope identifier, business date and phase are stored.
  // No phone, caller, intake, counts or other record data belong in storage.
  const key =
    !preview && viewerKey && phase
      ? `whip:callback-checkin:v1:${encodeURIComponent(viewerKey)}:${phase.date}:${phase.phase}`
      : null;
  const [ack, setAck] = useState(() => ({
    key,
    dismissed: readDismissed(key),
  }));
  const dismissed = ack.key === key ? ack.dismissed : readDismissed(key);
  useEffect(() => {
    setAck({ key, dismissed: readDismissed(key) });
    const sync = (event: StorageEvent) => {
      if (event.key === key || event.key === null)
        setAck({ key, dismissed: readDismissed(key) });
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);
  if (!key || !phase || total <= 0 || dismissed) return null;
  return (
    <div
      className="callback-priority__checkin"
      role="region"
      aria-label="Callback check-in"
    >
      <Bell size={15} aria-hidden="true" />
      <div>
        <strong>
          {phase.phase === "endday"
            ? "End-of-day callback check-in"
            : "Daily callback check-in"}
        </strong>
        <p>
          You have {total.toLocaleString()} open{" "}
          {total === 1 ? "callback" : "callbacks"}.{" "}
          {phase.phase === "endday"
            ? "Review what still needs attention before 6 PM Eastern."
            : "Start with overdue calls, then those due soon."}
        </p>
        <small>
          Dismissing this reminder does not log or complete any callback.
        </small>
      </div>
      <button
        type="button"
        className="callback-priority__button"
        onClick={() => {
          setAck({ key, dismissed: true });
          try {
            window.localStorage.setItem(key, "acknowledged");
          } catch {
            /* Dismiss for this view even if storage is blocked. */
          }
        }}
      >
        Dismiss check-in
      </button>
    </div>
  );
}

export function callbackPriorityStatus(wait: number | null) {
  if (wait !== null && wait >= 240)
    return {
      tone: "overdue",
      label:
        wait === 240
          ? "Overdue · 4-hour window reached"
          : `Overdue · ${Math.floor(wait - 240)} business min past due`,
    };
  if (wait !== null && wait >= 180)
    return {
      tone: "soon",
      label: `Due within ${Math.ceil(240 - wait)} business min`,
    };
  return { tone: "pending", label: "Pending callback" };
}

function dueEastern(date: Date | null) {
  if (!date || !Number.isFinite(new Date(date).getTime()))
    return "Due time unavailable";
  return `Due ${new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(date))}`;
}

function CallbackRow({
  row,
  preview,
}: {
  row: ClaimsDeskRecord;
  preview: boolean;
}) {
  const phone = useSoftphone();
  const id = useId();
  const [callError, setCallError] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const caller =
    row.callerName?.trim() ||
    row.callerOrg?.trim() ||
    row.callerPhone?.trim() ||
    "Caller not recorded";
  const number = row.callerPhone?.trim();
  const digits = number?.replace(/\D/g, "") ?? "";
  const missingPhone = digits.length < 7 || digits.length > 15;
  const disabledReason = preview
    ? "Calling is disabled in preview."
    : missingPhone
      ? "No usable phone number on this record. Open the intake to review contact details."
      : phone.sdkError || !phone.sdkReady
        ? "Connect Softphone before calling."
        : phone.callState !== "idle"
          ? "Finish your current call or wrap-up before calling."
          : null;
  const status = callbackPriorityStatus(row.waitingBusinessMinutes);
  const hasIntake = row.intakeId !== null && row.intakeId > 0;
  // IntakeDetail allowlists this existing `back` destination.
  const outcomeHref = hasIntake
    ? `/intake/${row.intakeId}?openCallback=1&back=%2Fintake`
    : null;
  return (
    <li className="callback-priority__row">
      <div className="callback-priority__caller">
        <strong>{caller}</strong>
        <span className="callback-priority__type">
          {row.category.replace(/_/g, " ")}
        </span>
        {row.callerOrg && row.callerOrg !== caller && (
          <small>{row.callerOrg}</small>
        )}
        <small>
          {number && number !== caller ? `${number} · ` : ""}
          {hasIntake ? `Intake #${row.intakeId}` : "No linked intake"}
        </small>
      </div>
      <div className="callback-priority__timing">
        <span
          className={`callback-priority__badge callback-priority__badge--${status.tone}`}
        >
          {status.tone === "overdue" ? (
            <AlertTriangle size={14} aria-hidden="true" />
          ) : (
            <Clock size={14} aria-hidden="true" />
          )}
          {status.label}
        </span>
        <small>{dueEastern(row.callbackDueAt)}</small>
      </div>
      <div className="callback-priority__actions">
        {hasIntake && (
          <Link
            className="callback-priority__button callback-priority__button--open"
            href={`/intake/${row.intakeId}`}
            aria-label={`Open intake ${row.intakeId} for ${caller}`}
          >
            Open intake
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
        )}
        <button
          type="button"
          className="callback-priority__button callback-priority__button--call"
          disabled={!!disabledReason}
          aria-label={`Call back ${caller}`}
          aria-describedby={disabledReason ? `${id}-phone` : undefined}
          onClick={() => {
            if (disabledReason || !number) return;
            setCallError(false);
            try {
              // The current action is synchronous; also contain a future rejected
              // promise without leaking a stale error into another viewer/row.
              void Promise.resolve(phone.handleClickToCall(number)).catch(
                () => {
                  if (live.current) setCallError(true);
                }
              );
            } catch {
              if (live.current) setCallError(true);
            }
          }}
        >
          <Phone size={15} aria-hidden="true" />
          Call back
        </button>
        {outcomeHref && !preview ? (
          <Link
            className="callback-priority__outcome"
            href={outcomeHref}
            aria-label={`Log outcome for ${caller}`}
          >
            Log outcome
          </Link>
        ) : (
          <span className="callback-priority__unavailable">
            {preview
              ? "Outcome logging disabled in preview"
              : "Outcome logging needs a linked intake"}
          </span>
        )}
        {disabledReason && (
          <small id={`${id}-phone`} className="callback-priority__reason">
            {disabledReason}
          </small>
        )}
        {callError && (
          <small role="alert">
            The phone could not start. Open Softphone and try again.
          </small>
        )}
      </div>
    </li>
  );
}

function CallbackPriorityContent({
  onSelect,
  state,
}: Props & { state: ReturnType<typeof useCallbackPriority> }) {
  const {
    data,
    loading,
    refreshing,
    error,
    missingProfile,
    preview,
    viewerKey,
    refetch,
  } = state;
  const titleId = useId();
  // Never turn unavailable or failed results into a fabricated zero queue.
  const queue = !error && !missingProfile ? data : undefined;
  const administrative = !preview && queue?.scope.kind === "all";
  const handler = queue?.scope.kind === "handler";
  return (
    <section
      className={`callback-priority callback-priority--compact${administrative ? " callback-priority--administrative" : ""}`}
      aria-labelledby={titleId}
      aria-busy={loading || refreshing}
    >
      <header className="callback-priority__header">
        <div>
          <p className="callback-priority__eyebrow">
            <Phone size={15} aria-hidden="true" />
            {administrative ? "Administrative overview" : "Callback priority"}
          </p>
          <h2 id={titleId}>
            {administrative
              ? "Claims team callbacks"
              : handler
                ? preview
                  ? `${queue.scope.handlerName || "Selected handler"} callbacks`
                  : "Your callbacks come first"
                : "Callback priority"}
          </h2>
          <p className="callback-priority__description">
            Return by call, email or text within 4 business hours · Mon–Fri, 9
            AM–6 PM Eastern.
          </p>
        </div>
        {queue && (
          <button
            type="button"
            className="callback-priority__button callback-priority__button--primary"
            onClick={() => onSelect("intake_to_return")}
          >
            {administrative
              ? "View full callback queue"
              : preview
                ? "View handler callback queue"
                : "Work my callback queue"}
            <ArrowRight size={15} aria-hidden="true" />
          </button>
        )}
      </header>
      {preview && (
        <p className="callback-priority__notice">
          Preview only. Calling and outcome logging are disabled; check-ins are
          not saved.
        </p>
      )}
      {missingProfile ? (
        <div className="callback-priority__notice" role="status">
          Your handler profile is not linked. Ask an administrator to link your
          profile before loading your callback queue.
        </div>
      ) : error ? (
        <div
          className="callback-priority__notice callback-priority__notice--error"
          role="alert"
        >
          Callback priority could not update. Current counts and records are
          unavailable.
          <button
            type="button"
            className="callback-priority__button"
            disabled={refreshing}
            onClick={() => {
              void refetch();
            }}
          >
            {refreshing ? "Retrying…" : "Try again"}
          </button>
        </div>
      ) : !queue ? (
        <p className="callback-priority__notice" role="status">
          {loading
            ? "Loading your callback queue…"
            : "Callback queue unavailable."}
          {!loading && (
            <button
              type="button"
              className="callback-priority__button"
              onClick={() => {
                void refetch();
              }}
            >
              Try again
            </button>
          )}
        </p>
      ) : (
        <>
          <div
            className="callback-priority__counts"
            aria-label={
              administrative
                ? "Team callback counts"
                : "Handler callback counts"
            }
          >
            <button
              type="button"
              className="callback-priority__count callback-priority__count--overdue"
              onClick={() => onSelect("focus_overdue")}
              aria-label={`${queue.overdue} overdue callbacks. View overdue callbacks`}
            >
              <span className="callback-priority__count-label">
                <AlertTriangle size={15} aria-hidden="true" />
                Overdue
              </span>
              <strong>{queue.overdue.toLocaleString()}</strong>
              <span>
                Past the 4-business-hour window
                <ArrowRight size={16} aria-hidden="true" />
              </span>
            </button>
            <button
              type="button"
              className="callback-priority__count callback-priority__count--soon"
              onClick={() => onSelect("focus_due_soon")}
              aria-label={`${queue.dueSoon} callbacks due within 60 business minutes. View due-soon callbacks`}
            >
              <span className="callback-priority__count-label">
                <Clock size={15} aria-hidden="true" />
                Due soon
              </span>
              <strong>{queue.dueSoon.toLocaleString()}</strong>
              <span>
                Within 60 business minutes
                <ArrowRight size={16} aria-hidden="true" />
              </span>
            </button>
            {administrative && (
              <button
                type="button"
                className="callback-priority__count callback-priority__count--open"
                onClick={() => onSelect("intake_to_return")}
                aria-label={`${queue.totalOpen} open callbacks. View full callback queue`}
              >
                <span className="callback-priority__count-label">
                  Open callbacks
                </span>
                <strong>{queue.totalOpen.toLocaleString()}</strong>
                <span>
                  Full team queue
                  <ArrowRight size={16} aria-hidden="true" />
                </span>
              </button>
            )}
          </div>
          {handler && (
            <>
              {!preview && (
                <CallbackCheckin
                  viewerKey={viewerKey}
                  preview={preview}
                  total={queue.totalOpen}
                />
              )}
              <div className="callback-priority__list-heading">
                <h3>Next callbacks</h3>
                <span>Overdue first · oldest within each priority</span>
              </div>
              {queue.totalOpen === 0 ? (
                <p className="callback-priority__empty">
                  No open callbacks in {preview ? "this handler’s" : "your"}{" "}
                  queue.
                </p>
              ) : queue.rows.length ? (
                <ol
                  className="callback-priority__rows"
                  aria-label="Priority callback records"
                >
                  {queue.rows.slice(0, 5).map(row => (
                    <CallbackRow
                      key={`${row.key}:${row.intakeId ?? "none"}:${row.callerPhone ?? "none"}:${preview}`}
                      row={row}
                      preview={preview}
                    />
                  ))}
                </ol>
              ) : (
                <p className="callback-priority__notice">
                  Open callbacks are counted, but their details are unavailable.
                  Open the full queue to review them.
                </p>
              )}
              <footer className="callback-priority__footer">
                <button
                  type="button"
                  className="callback-priority__text-button"
                  onClick={() => onSelect("intake_to_return")}
                >
                  View all {queue.totalOpen.toLocaleString()} open callbacks
                  <ArrowRight size={15} aria-hidden="true" />
                </button>
                <small>
                  Opening or dialing does not log a return. Record the call,
                  email or text disposition in the intake callback window.
                </small>
              </footer>
            </>
          )}
          {administrative && queue.handlerSummary.length > 0 && (
            <details className="callback-priority__team">
              <summary tabIndex={0}>
                Private handler overview <span>By handler</span>
              </summary>
              <p>
                For workload planning. Open callback counts are not a
                performance ranking.
              </p>
              <div className="callback-priority__team-scroll">
                <table>
                  <caption className="callback-priority__sr-only">
                    Private callback workload by handler
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Handler</th>
                      <th scope="col">Overdue</th>
                      <th scope="col">Due soon</th>
                      <th scope="col">Open</th>
                    </tr>
                  </thead>
                  <tbody>
                    {queue.handlerSummary.map((handler, index) => (
                      <tr key={`${handler.handlerId ?? "unassigned"}:${index}`}>
                        <th scope="row">
                          {handler.handlerName ||
                            (handler.handlerId === null
                              ? "Unassigned"
                              : `Handler #${handler.handlerId}`)}
                        </th>
                        <td>{handler.overdue}</td>
                        <td>{handler.dueSoon}</td>
                        <td>{handler.totalOpen}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </>
      )}
      <div className="callback-priority__freshness">
        <span>
          <RefreshCw size={13} aria-hidden="true" />
          {refreshing ? "Refreshing… · " : ""}Updates hourly
          <button
            type="button"
            className="callback-priority__button callback-priority__refresh"
            disabled={
              loading ||
              refreshing ||
              missingProfile ||
              viewerKey.startsWith("signed-out:")
            }
            onClick={() => {
              void refetch();
            }}
          >
            Refresh callbacks
          </button>
        </span>
        {queue && (
          <span>
            Last updated{" "}
            {new Intl.DateTimeFormat("en-US", {
              timeZone: "America/New_York",
              hour: "numeric",
              minute: "2-digit",
              second: "2-digit",
              timeZoneName: "short",
            }).format(new Date(queue.now))}
          </span>
        )}
      </div>
    </section>
  );
}

export default function ClaimsDeskCallbackPriority({ onSelect }: Props) {
  const state = useCallbackPriority();
  // A viewer/scope switch must also reset local dismissals and transient call UI.
  const scope = state.data?.scope;
  return (
    <CallbackPriorityContent
      key={`${state.viewerKey}:${state.preview}:${scope?.kind ?? "loading"}:${scope?.handlerId ?? "all"}`}
      onSelect={onSelect}
      state={state}
    />
  );
}
