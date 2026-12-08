import React, { useState } from "react";
import { Link, useSearch } from "wouter";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { deskDate } from "@/components/ClaimsDeskRecordsTable";
import { useIntakeHandlerScope } from "./IntakeScope";
const DISPOSITIONS: Record<string, string> = {
  reached: "Reached",
  left_voicemail: "Left voicemail",
  no_answer: "No answer",
  emailed: "Emailed",
  busy: "Busy",
  wrong_number: "Wrong number",
  sent_sms: "Sent SMS",
};
const OUTCOMES: Record<string, string> = {
  resolved: "Resolved",
  closed: "Closed",
  follow_up: "Follow-up",
  escalated: "Escalated",
};
export default function IntakeCallbackHistory({
  active = true,
}: {
  active?: boolean;
}) {
  const scope = useIntakeHandlerScope();
  return (
    <PersonalCallbackHistory
      key={scope.viewerKey}
      active={active}
      scope={scope}
    />
  );
}
function PersonalCallbackHistory({
  active,
  scope,
}: {
  active: boolean;
  scope: ReturnType<typeof useIntakeHandlerScope>;
}) {
  const [handler, setHandler] = useState("all");
  const [disposition, setDisposition] = useState("all");
  const [page, setPage] = useState(0);
  const search = useSearch();
  const { nativeAdmin, effectiveHandlerName, scopeReady } = scope;
  const query = trpc.callbacks.all.useQuery(
    {
      ...(scope.effectiveHandlerId
        ? { handlerId: scope.effectiveHandlerId }
        : {}),
      handlerName: nativeAdmin
        ? handler !== "all"
          ? handler
          : undefined
        : effectiveHandlerName || undefined,
      disposition: disposition !== "all" ? disposition : undefined,
      limit: 25,
      offset: page * 25,
    },
    { enabled: active && scopeReady, retry: false }
  );
  const data = !query.error && scopeReady ? query.data : undefined;
  // The protected endpoint scopes attempts to current personal intake ownership.
  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const body = (row: (typeof rows)[number]) => (
    <>
      <strong>{row.callerName || row.callerPhone || "Unknown caller"}</strong>
      <small>{row.callerOrg || row.callerPhone || "No contact captured"}</small>
    </>
  );
  const sla = (row: (typeof rows)[number]) => (
    <>
      <span className={row.slaStatus === "first_late" ? "intake-danger" : ""}>
        {row.slaReason || "Callback SLA unavailable"}
      </span>
      {row.minutesToCallback != null && (
        <small>
          {Math.floor(Number(row.minutesToCallback))} business minutes
        </small>
      )}
    </>
  );
  return (
    <section className="intake-records" aria-label="Callback history">
      <header className="intake-section-heading">
        <div>
          <h2>Callback history</h2>
          <p>
            {nativeAdmin
              ? "Retained callback activity"
              : `${effectiveHandlerName || "Your account"} · callback attempts on your intakes`}
            . Logged phone, email, and text responses count toward the four-business-hour callback SLA.
          </p>
        </div>
      </header>
      {new URLSearchParams(search).get("q") && (
        <p className="intake-definition">
          Your search is retained for Records. Callback history uses disposition
          {nativeAdmin ? " and handler" : ""} filters.
        </p>
      )}
      {!scopeReady ? (
        <p role="status" className="intake-state">
          Your handler profile must be linked before callback history can be
          shown. No team history is shown.
        </p>
      ) : (
        <div className="intake-table-panel">
          <div className="intake-filters" style={{ paddingTop: 16 }}>
            {nativeAdmin && (
              <label>
                Handler
                <select
                  aria-label="Callback handler"
                  value={handler}
                  onChange={e => {
                    setHandler(e.target.value);
                    setPage(0);
                  }}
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
            <label>
              Disposition
              <select
                aria-label="Callback disposition"
                value={disposition}
                onChange={e => {
                  setDisposition(e.target.value);
                  setPage(0);
                }}
              >
                <option value="all">All dispositions</option>
                {Object.entries(DISPOSITIONS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {(disposition !== "all" || handler !== "all") && (
              <Button
                variant="ghost"
                onClick={() => {
                  setDisposition("all");
                  setHandler("all");
                  setPage(0);
                }}
              >
                Clear filters
              </Button>
            )}
          </div>
          {query.error ? (
            <div role="alert" className="intake-state">
              <p>
                Could not load callback history. Your personal scope is
                unchanged.
              </p>
              <Button variant="outline" onClick={() => void query.refetch()}>
                Retry
              </Button>
            </div>
          ) : query.isLoading ? (
            <p role="status" className="intake-state">
              Loading callback history…
            </p>
          ) : (
            <>
              <div className="intake-desktop-table">
                <table>
                  <caption className="sr-only">
                    Logged callback attempts and server-reported SLA evidence
                  </caption>
                  <thead>
                    <tr>
                      <th>Caller</th>
                      <th>Logged by</th>
                      <th>Received (ET)</th>
                      <th>Attempt (ET)</th>
                      <th>Callback SLA</th>
                      <th>Disposition / outcome</th>
                      <th>Record</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(row => (
                      <tr key={row.id}>
                        <td>{body(row)}</td>
                        <td>{row.handlerName || "Not captured"}</td>
                        <td>
                          {row.receivedAt
                            ? deskDate(row.receivedAt)
                            : "Unavailable"}
                        </td>
                        <td>
                          {row.calledAt
                            ? deskDate(row.calledAt)
                            : "Invalid attempt timestamp"}
                        </td>
                        <td>{sla(row)}</td>
                        <td>
                          {DISPOSITIONS[row.disposition] || row.disposition}
                          <small>
                            {row.outcome
                              ? OUTCOMES[row.outcome] || row.outcome
                              : "Outcome not captured"}
                          </small>
                          {row.notes && <small>{row.notes}</small>}
                        </td>
                        <td>
                          <Link
                            className="intake-link-button"
                            href={`/intake/${row.intakeId}`}
                          >
                            View intake
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="intake-mobile-cards">
                {rows.map(row => (
                  <article key={row.id}>
                    <div>{body(row)}</div>
                    <p>
                      {row.handlerName} ·{" "}
                      {row.calledAt
                        ? deskDate(row.calledAt)
                        : "Invalid timestamp"}{" "}
                      ET
                    </p>
                    <p>
                      {DISPOSITIONS[row.disposition]} ·{" "}
                      {row.outcome
                        ? OUTCOMES[row.outcome] || row.outcome
                        : "Outcome not captured"}
                    </p>
                    <p>
                      Received{" "}
                      {row.receivedAt
                        ? `${deskDate(row.receivedAt)} ET`
                        : "unavailable"}
                    </p>
                    <div>{sla(row)}</div>
                    {row.notes && <p>{row.notes}</p>}
                    <Link
                      href={`/intake/${row.intakeId}`}
                      className="intake-link-button"
                    >
                      View intake
                    </Link>
                  </article>
                ))}
              </div>
              {!rows.length && (
                <p className="intake-state">
                  No callback logs match this view.
                </p>
              )}
              <footer className="intake-pagination">
                <span>
                  {total
                    ? `${page * 25 + 1}–${Math.min((page + 1) * 25, total)} of ${total.toLocaleString()}`
                    : "0 callback entries"}
                </span>
                <div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page === 0}
                    onClick={() => setPage(p => p - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={(page + 1) * 25 >= total}
                    onClick={() => setPage(p => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </footer>
            </>
          )}
        </div>
      )}
    </section>
  );
}
