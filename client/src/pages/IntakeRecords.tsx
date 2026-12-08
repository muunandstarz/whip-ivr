import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import EmbeddedPageLayout from "@/components/EmbeddedPageLayout";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { ArrowUpRight, Search, PlusCircle } from "lucide-react";
import type { ClaimsDeskRecord } from "@shared/claimsDeskMetrics";
import { deskDate } from "@/components/ClaimsDeskRecordsTable";
import IntakeDetail from "./IntakeDetail";
import {
  intakeRecordIsOwn,
  intakeScopeMatches,
  useIntakeHandlerScope,
} from "./IntakeScope";
import "./intakeWorkspace.css";
export { useIntakeHandlerScope } from "./IntakeScope";

export interface IntakeViewProps {
  embedded?: boolean;
  active?: boolean;
  params?: Record<string, string | undefined>;
}
export type IntakeCohort =
  | "recent"
  | "older"
  | "closed"
  | "all"
  | "focus_overdue"
  | "focus_due_soon"
  | "intake_to_return";
export function resolveIntakeCohort(search: string): IntakeCohort {
  const p = new URLSearchParams(search);
  if (p.get("return") === "1") return "intake_to_return";
  const value = p.get("cohort");
  if (
    [
      "recent",
      "older",
      "closed",
      "all",
      "focus_overdue",
      "focus_due_soon",
    ].includes(value ?? "")
  )
    return value as IntakeCohort;
  if (p.get("status") === "closed") return "closed";
  if (p.has("dateFrom") || p.has("dateTo") || p.get("status") === "all")
    return "all";
  return "recent";
}
export function IntakeCallbackStatus({
  record,
}: {
  record: {
    reportingSlaState?: ClaimsDeskRecord["slaState"] | "unavailable";
    reportingCallbackDueAt?: Date | string | null;
    callbackHandlerName?: string | null;
  };
}) {
  const state = record.reportingSlaState ?? "unavailable";
  const label = {
    on_time: "Contact attempt · within SLA",
    late: "Contact attempt · late",
    overdue: "Overdue · 4 business hours",
    pending: "Callback due · pending",
    closed_without_callback: "Closed without contact attempt · excluded",
    not_applicable: "SLA not applicable",
    unavailable: "Callback SLA unavailable",
  }[state];
  return (
    <div className="intake-callback">
      <span
        className={`intake-pill ${state === "overdue" || state === "late" ? "intake-danger" : ""}`}
      >
        {label}
      </span>
      {record.reportingCallbackDueAt && (
        <small>Due {deskDate(record.reportingCallbackDueAt)} ET</small>
      )}
      {record.callbackHandlerName && (
        <small>Last logged by {record.callbackHandlerName}</small>
      )}
    </div>
  );
}
const TITLES: Record<IntakeCohort, string> = {
  recent: "Open · last 30 days",
  older: "Older history · all statuses",
  closed: "Closed history · all dates",
  all: "All retained intakes",
  focus_overdue: "Current overdue callbacks",
  focus_due_soon: "Due within 1 business hour",
  intake_to_return: "Intakes to return · all dates",
};
type DisplayRecord = {
  id: number | null;
  key: string;
  callerName: string | null;
  callerPhone: string | null;
  callerOrg: string | null;
  callerType?: string | null;
  whipClaimNumber?: string | null;
  handlerId?: number | null;
  handlerName: string | null;
  source: string;
  status: string;
  priority?: string | null;
  message?: string | null;
  callbackPhone?: string | null;
  createdAt: Date | string;
  reportingSlaState?: ClaimsDeskRecord["slaState"] | "unavailable";
  reportingCallbackDueAt?: Date | string | null;
  callbackHandlerName?: string | null;
  claimMatchConfidence?: number | null;
  labels?: string | null;
};
const PAGE_SIZE = 20;

export default function IntakeRecords({
  embedded = false,
  active = true,
}: IntakeViewProps = {}) {
  const scope = useIntakeHandlerScope();
  // A new identity gets a fresh local filter/drawer tree, not a prior preview's state.
  return (
    <IntakeRecordView
      key={scope.viewerKey}
      embedded={embedded}
      active={active}
      scope={scope}
    />
  );
}
function IntakeRecordView({
  embedded,
  active,
  scope,
}: {
  embedded: boolean;
  active: boolean;
  scope: ReturnType<typeof useIntakeHandlerScope>;
}) {
  const {
    authUser,
    nativeAdmin,
    isImpersonating,
    effectiveHandlerName,
    effectiveHandlerId,
    scopeReady,
  } = scope;
  const searchString = useSearch();
  const [location, navigate] = useLocation();
  const params = useMemo(
    () => new URLSearchParams(searchString),
    [searchString]
  );
  const cohort = resolveIntakeCohort(searchString);
  const exact =
    cohort === "focus_overdue" ||
    cohort === "focus_due_soon" ||
    cohort === "intake_to_return";
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [debounced, setDebounced] = useState(search);
  const [page, setPage] = useState(0);
  const [priority, setPriority] = useState(params.get("priority") ?? "all");
  const [type, setType] = useState("all");
  const [source, setSource] = useState<
    "all" | "voicemail" | "extension_missed"
  >("all");
  const [handler, setHandler] = useState("all");
  const [status, setStatus] = useState(params.get("status") ?? "all");
  const [sortBy, setSortBy] = useState<
    "createdAt" | "handlerName" | "priority" | "status"
  >("createdAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [detailId, setDetailId] = useState<number | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const Heading = embedded ? "h2" : "h1";
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(timer);
  }, [search]);
  const urlQuery = params.get("q") ?? "";
  const urlPriority = params.get("priority") ?? "all";
  const urlStatus = params.get("status") ?? "all";
  useEffect(() => {
    setSearch(urlQuery);
    setDebounced(urlQuery);
    setPriority(urlPriority);
    setStatus(urlStatus);
    setPage(0);
  }, [urlQuery, urlPriority, urlStatus]);
  useEffect(() => {
    setPage(0);
    setDetailId(null);
  }, [cohort, params.get("dateFrom"), params.get("dateTo")]);
  const personal = effectiveHandlerId
    ? {
        handlerId: effectiveHandlerId,
        handlerName: effectiveHandlerName || undefined,
      }
    : {};
  const age =
    cohort === "recent" ? "recent" : cohort === "older" ? "older" : "all";
  const listQuery = trpc.intake.list.useQuery(
    {
      ...personal,
      search: debounced || undefined,
      status:
        cohort === "recent"
          ? "open"
          : cohort === "closed"
            ? "closed"
            : ["open", "closed", "escalated"].includes(status)
              ? (status as "open" | "closed" | "escalated")
              : undefined,
      age,
      callerType: type === "all" ? undefined : type,
      intakeSource: source === "all" ? undefined : source,
      handlerName:
        effectiveHandlerName ??
        (nativeAdmin && handler !== "all" ? handler : undefined),
      priority: ["urgent", "high", "normal"].includes(priority)
        ? (priority as "urgent" | "high" | "normal")
        : undefined,
      dateFrom: params.get("dateFrom") || undefined,
      dateTo: params.get("dateTo") || undefined,
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
      sortBy,
      sortDir,
    },
    { enabled: active && scopeReady && !exact, retry: false }
  );
  const recentQuery = trpc.intake.list.useQuery(
    { ...personal, status: "open", age: "recent", limit: 1, offset: 0 },
    { enabled: active && scopeReady, retry: false, refetchInterval: 60_000 }
  );
  const olderQuery = trpc.intake.list.useQuery(
    { ...personal, age: "older", limit: 1, offset: 0 },
    { enabled: active && scopeReady, retry: false, refetchInterval: 60_000 }
  );
  const focusQuery = trpc.claimsDesk.focus.useQuery(
    { previewHandlerId: isImpersonating ? (effectiveHandlerId ?? null) : null },
    {
      enabled: active && scopeReady,
      retry: false,
      refetchInterval: 60_000,
      refetchOnMount: "always",
    }
  );
  const snapshotQuery = trpc.claimsDesk.snapshot.useQuery(
    {
      period: "all",
      selection: exact ? cohort : "intake_to_return",
      ...(effectiveHandlerId ? { handlerId: effectiveHandlerId } : {}),
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
      sort: "oldest",
    },
    {
      enabled: active && scopeReady && exact,
      retry: false,
      refetchInterval: 60_000,
      refetchOnMount: "always",
    }
  );
  const focus =
    !focusQuery.error &&
    intakeScopeMatches(focusQuery.data?.scope, effectiveHandlerId, nativeAdmin)
      ? focusQuery.data
      : undefined;
  const snapshot =
    !snapshotQuery.error &&
    intakeScopeMatches(
      snapshotQuery.data?.scope,
      effectiveHandlerId,
      nativeAdmin
    )
      ? snapshotQuery.data
      : undefined;
  const listData = !listQuery.error && scopeReady ? listQuery.data : undefined;
  const rows: DisplayRecord[] = exact
    ? (snapshot?.records.rows ?? []).map(r => ({
        ...r,
        id: r.intakeId,
        key: r.key,
        callerType: r.category,
        message: r.summary,
        createdAt: r.receivedAt,
        reportingSlaState: r.slaState,
        reportingCallbackDueAt: r.callbackDueAt,
      }))
    : (listData?.records ?? [])
        .filter(r =>
          intakeRecordIsOwn(
            r,
            effectiveHandlerId,
            effectiveHandlerName,
            nativeAdmin,
            scope.handlers
          )
        )
        .map(r => ({ ...r, key: `intake:${r.id}` }));
  const total = exact ? snapshot?.records.total : listData?.total;
  const loading =
    !scopeReady || (exact ? snapshotQuery.isLoading : listQuery.isLoading);
  const error = exact
    ? snapshotQuery.error ||
      (!snapshotQuery.isLoading && scopeReady && !snapshot
        ? new Error("Scope unavailable")
        : null)
    : listQuery.error;
  const selectCohort = (value: IntakeCohort) => {
    const p = new URLSearchParams(searchString);
    p.delete("return");
    p.delete("status");
    p.delete("dateFrom");
    p.delete("dateTo");
    p.set("cohort", value);
    navigate(`${location}?${p.toString()}${window.location.hash}`);
  };
  const resetPage = (fn: () => void) => {
    fn();
    setPage(0);
  };
  const openDetail = (r: DisplayRecord, target: HTMLElement) => {
    if (r.id) {
      opener.current = target;
      setDetailId(r.id);
    }
  };
  const rowEvents = (r: DisplayRecord) => ({
    tabIndex: r.id ? 0 : undefined,
    "aria-label": r.id
      ? `Preview intake ${r.id} for ${r.callerName || r.callerPhone || "Unknown caller"}`
      : undefined,
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      if (!(e.target as HTMLElement).closest("a,button,select,input,textarea"))
        openDetail(r, e.currentTarget);
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (
        e.target === e.currentTarget &&
        (e.key === "Enter" || e.key === " ")
      ) {
        e.preventDefault();
        openDetail(r, e.currentTarget);
      }
    },
  });
  const cards = [
    {
      key: "focus_overdue" as const,
      count: focus?.overdue,
      label: "Current overdue",
      note: "All dates · return these first",
      tone: "intake-danger",
    },
    {
      key: "focus_due_soon" as const,
      count: focus?.dueSoon,
      label: "Due within 1 business hour",
      note: "All dates · protect your SLA",
      tone: "intake-soon",
    },
    {
      key: "recent" as const,
      count:
        scopeReady && !recentQuery.error ? recentQuery.data?.total : undefined,
      label: "Open · last 30 days",
      note: "Your current working queue",
      tone: "",
    },
    {
      key: "older" as const,
      count:
        scopeReady && !olderQuery.error ? olderQuery.data?.total : undefined,
      label: "Older history",
      note: "All statuses · retained, not deleted",
      tone: "",
    },
  ];
  const caller = (r: DisplayRecord) => (
    <>
      <strong>{r.callerName || r.callerPhone || "Unknown caller"}</strong>
      {r.callerOrg && <small>{r.callerOrg}</small>}
      <small>{r.callerPhone || "No phone captured"}</small>
      {r.priority && r.priority !== "normal" && (
        <span className="intake-pill intake-danger">{r.priority}</span>
      )}
    </>
  );
  const actions = (r: DisplayRecord) =>
    r.id ? (
      <div className="intake-row-links">
        {r.status !== "closed" && (r.callbackPhone || r.callerPhone) && (
          <Link
            href={`/softphone?intakeId=${r.id}&phone=${encodeURIComponent(r.callbackPhone || r.callerPhone || "")}&name=${encodeURIComponent(r.callerName || "")}&autoCall=1`}
          >
            Call
          </Link>
        )}
        <Link
          href={`/intake/${r.id}?back=${encodeURIComponent(`${location}?${searchString}`)}`}
        >
          Full view <ArrowUpRight size={13} aria-hidden="true" />
        </Link>
      </div>
    ) : (
      <small>No linked intake · captured evidence only</small>
    );
  return (
    <EmbeddedPageLayout embedded={embedded}>
      <div className="intake-records">
        <header className="intake-section-heading">
          <div>
            <Heading>
              {embedded ? "Your intake work" : "Intake Records"}
            </Heading>
            <p>
              {nativeAdmin
                ? "Team intakes"
                : `${effectiveHandlerName || "Your account"} · personal intakes`}
              {isImpersonating ? " · handler preview" : ""}. Review a row to
              open all details and actions.
            </p>
          </div>
          <Link href="/intake/new" className="intake-link-button">
            <PlusCircle size={16} />
            New intake
          </Link>
        </header>
        {!scopeReady ? (
          <div role="status" className="intake-notice">
            {authUser
              ? "Your handler profile is not ready. No team records are shown. Ask an administrator to verify your linked profile."
              : "Sign in to view your intakes."}
          </div>
        ) : (
          <>
            <section
              className="intake-priorities"
              aria-label="Intake priorities"
            >
              {cards.map(card => (
                <button
                  key={card.key}
                  type="button"
                  disabled={card.count === undefined}
                  className={`intake-priority ${card.count ? card.tone : ""}`}
                  aria-pressed={cohort === card.key}
                  onClick={() => {
                    setSearch("");
                    setDebounced("");
                    setPriority("all");
                    setType("all");
                    setSource("all");
                    setHandler("all");
                    setStatus("all");
                    const p = new URLSearchParams(searchString);
                    [
                      "return",
                      "status",
                      "dateFrom",
                      "dateTo",
                      "q",
                      "priority",
                    ].forEach(key => p.delete(key));
                    p.set("cohort", card.key);
                    navigate(
                      `${location}?${p.toString()}${window.location.hash}`
                    );
                  }}
                >
                  <span>{card.label}</span>
                  <strong>
                    {card.count === undefined
                      ? "—"
                      : card.count.toLocaleString()}
                  </strong>
                  <small>
                    {card.count === undefined ? "Count unavailable" : card.note}
                  </small>
                </button>
              ))}
            </section>
            <p className="intake-definition">
              Four business hours, Monday–Friday 9 a.m.–6 p.m. Eastern. Priority
              cards are independent of the filters below; each opens its exact
              matching records. Log phone, email, or text with the matching disposition.
              Closing a record alone does not count as a returned contact.
            </p>
            <nav className="intake-cohorts" aria-label="Intake history">
              {(
                [
                  "recent",
                  "older",
                  "closed",
                  "all",
                  "intake_to_return",
                ] as const
              ).map(value => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={cohort === value}
                  onClick={() => selectCohort(value)}
                >
                  {value === "recent"
                    ? "Open · last 30 days"
                    : value === "older"
                      ? "Older history"
                      : value === "closed"
                        ? "Closed history"
                        : value === "all"
                          ? "All retained"
                          : "To return"}
                </button>
              ))}
            </nav>
            <section
              className="intake-table-panel"
              aria-labelledby="intake-cohort-title"
            >
              <header className="intake-section-heading">
                <div>
                  <h3 id="intake-cohort-title">{TITLES[cohort]}</h3>
                  <p>
                    {exact
                      ? "Exact canonical records · oldest first. Search and filters below are retained for other intake views."
                      : "Received times in Eastern · select a row for a quick-detail drawer."}
                  </p>
                </div>
                <Badge variant="outline">
                  {error
                    ? "Unavailable"
                    : total === undefined
                      ? "Loading…"
                      : `${total.toLocaleString()} records`}
                </Badge>
              </header>
              {cohort === "closed" && (
                <p className="intake-notice">
                  Closed records remain available with their internal notes and
                  callback audit history. “Closed without contact attempt”
                  never means “returned.”
                </p>
              )}
              <div className="intake-filters" aria-label="Intake filters">
                <label className="intake-search">
                  <span>Search records</span>
                  <div>
                    <Search size={16} aria-hidden="true" />
                    <Input
                      aria-label="Search intake records"
                      placeholder="Caller, organization, claim or phone"
                      value={search}
                      disabled={exact}
                      onChange={e => resetPage(() => setSearch(e.target.value))}
                    />
                  </div>
                </label>
                <label>
                  Captured source
                  <select
                    aria-label="Captured intake source"
                    disabled={exact}
                    value={source}
                    onChange={e =>
                      resetPage(() =>
                        setSource(e.target.value as typeof source)
                      )
                    }
                  >
                    <option value="all">All captured sources</option>
                    <option value="voicemail">Voicemail intakes</option>
                    <option value="extension_missed">Extension calls</option>
                  </select>
                </label>
                <label>
                  Priority
                  <select
                    disabled={exact}
                    value={priority}
                    onChange={e => resetPage(() => setPriority(e.target.value))}
                  >
                    {["all", "urgent", "high", "normal"].map(p => (
                      <option value={p} key={p}>
                        {p === "all" ? "All priorities" : p}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Caller type
                  <select
                    disabled={exact}
                    value={type}
                    onChange={e => resetPage(() => setType(e.target.value))}
                  >
                    {[
                      "all",
                      "carrier",
                      "law_office",
                      "medical_provider",
                      "member",
                      "claimant",
                      "police",
                      "wrong_department",
                      "unknown",
                    ].map(t => (
                      <option key={t} value={t}>
                        {t === "all" ? "All types" : t.replace(/_/g, " ")}
                      </option>
                    ))}
                  </select>
                </label>
                {nativeAdmin && (
                  <label>
                    Handler
                    <select
                      aria-label="Filter intake handler"
                      disabled={exact}
                      value={handler}
                      onChange={e =>
                        resetPage(() => setHandler(e.target.value))
                      }
                    >
                      <option value="all">All handlers</option>
                      {scope.handlers?.map(h => (
                        <option key={h.id} value={h.name}>
                          {h.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {(cohort === "older" || cohort === "all") && (
                  <label>
                    Status
                    <select
                      aria-label="Intake status"
                      value={status}
                      onChange={e => resetPage(() => setStatus(e.target.value))}
                    >
                      <option value="all">All statuses</option>
                      <option value="open">Open</option>
                      <option value="closed">Closed</option>
                      <option value="escalated">Escalated</option>
                    </select>
                  </label>
                )}
              </div>
              {error ? (
                <div role="alert" className="intake-state">
                  <p>
                    Could not load intake records. Your scope and filters are
                    unchanged.
                  </p>
                  <Button
                    variant="outline"
                    onClick={() =>
                      void (exact
                        ? snapshotQuery.refetch()
                        : listQuery.refetch())
                    }
                  >
                    Retry
                  </Button>
                </div>
              ) : loading ? (
                <p role="status" className="intake-state">
                  Loading intake records…
                </p>
              ) : (
                <>
                  <div className="intake-desktop-table">
                    <table>
                      <caption className="sr-only">
                        {TITLES[cohort]}. Press Enter or Space on a row to
                        preview.
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Caller / contact</th>
                          <th scope="col">Claim / type</th>
                          <th scope="col">
                            <button
                              type="button"
                              onClick={() =>
                                resetPage(() => {
                                  setSortBy("handlerName");
                                  setSortDir(
                                    sortBy === "handlerName" &&
                                      sortDir === "asc"
                                      ? "desc"
                                      : "asc"
                                  );
                                })
                              }
                              disabled={exact}
                            >
                              Handler ↕
                            </button>
                          </th>
                          <th scope="col">Captured source / status</th>
                          <th scope="col">Callback / SLA</th>
                          <th scope="col">Received (ET)</th>
                          <th scope="col">Links</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map(r => (
                          <tr
                            key={r.key}
                            data-record-key={r.key}
                            {...rowEvents(r)}
                          >
                            <td>{caller(r)}</td>
                            <td>
                              <strong className="font-mono">
                                {r.whipClaimNumber || "No claim captured"}
                              </strong>
                              <small>
                                {r.callerType?.replace(/_/g, " ") ||
                                  "Type not captured"}
                              </small>
                              {r.claimMatchConfidence != null && (
                                <small>
                                  Claim match {r.claimMatchConfidence}%
                                </small>
                              )}
                            </td>
                            <td>{r.handlerName || "Unassigned"}</td>
                            <td>
                              <span>
                                {r.source?.replace(/_/g, " ") ||
                                  "Source not captured"}
                              </span>
                              <small className="intake-pill">{r.status}</small>
                            </td>
                            <td>
                              <IntakeCallbackStatus record={r} />
                            </td>
                            <td>
                              <time
                                dateTime={new Date(r.createdAt).toISOString()}
                              >
                                {deskDate(r.createdAt)}
                              </time>
                            </td>
                            <td>{actions(r)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="intake-mobile-cards">
                    {rows.map(r => (
                      <article key={r.key} {...rowEvents(r)}>
                        <div className="intake-mobile-heading">
                          <div>{caller(r)}</div>
                          <span className="intake-pill">{r.status}</span>
                        </div>
                        <p>
                          {r.whipClaimNumber || "No claim captured"} ·{" "}
                          {r.source?.replace(/_/g, " ") ||
                            "Source not captured"}
                        </p>
                        <p>
                          {r.handlerName || "Unassigned"} ·{" "}
                          {deskDate(r.createdAt)} ET
                        </p>
                        <IntakeCallbackStatus record={r} />
                        {actions(r)}
                      </article>
                    ))}
                  </div>
                  {!rows.length && (
                    <p className="intake-state">
                      No records match this view. Older and closed records
                      remain in history.
                    </p>
                  )}
                  <footer className="intake-pagination">
                    <span>
                      {total
                        ? `${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, total)} of ${total.toLocaleString()}`
                        : "0 matching records"}
                    </span>
                    <div>
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label="Previous records page"
                        disabled={page === 0}
                        onClick={() => setPage(p => p - 1)}
                      >
                        Previous
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label="Next records page"
                        disabled={!total || (page + 1) * PAGE_SIZE >= total}
                        onClick={() => setPage(p => p + 1)}
                      >
                        Next
                      </Button>
                    </div>
                  </footer>
                </>
              )}
            </section>
          </>
        )}
        <Sheet
          open={!!detailId && active && scopeReady}
          onOpenChange={open => {
            if (!open) setDetailId(null);
          }}
        >
          <SheetContent
            className="intake-drawer"
            onCloseAutoFocus={event => {
              event.preventDefault();
              opener.current?.focus();
            }}
          >
            <SheetHeader>
              <SheetTitle>Intake quick detail</SheetTitle>
              <SheetDescription>
                Review, edit, change status or log a callback without leaving
                the queue.
              </SheetDescription>
            </SheetHeader>
            {detailId && active && (
              <IntakeDetail
                key={`${scope.viewerKey}:${detailId}`}
                embedded
                intakeId={detailId}
                backHref={`${location}?${searchString}`}
              />
            )}
          </SheetContent>
        </Sheet>
      </div>
    </EmbeddedPageLayout>
  );
}
