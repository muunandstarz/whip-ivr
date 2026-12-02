import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { ClipboardList, History, Users } from "lucide-react";
import WhipLayout from "@/components/WhipLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import ClaimsDeskRecordsTable from "@/components/ClaimsDeskRecordsTable";
import { trpc } from "@/lib/trpc";
import IntakeRecords, { useIntakeHandlerScope } from "./IntakeRecords";
import HandlerQueue from "./HandlerQueue";
import CallbackLog from "./CallbackLog";

export type IntakeWorkspaceView = "records" | "handlers" | "history";
export interface IntakeWorkspaceProps {
  /** Legacy route aliases can start at their existing view. An explicit ?view wins. */
  defaultView?: IntakeWorkspaceView;
  /** Maintain compatibility with Wouter's component route contract. */
  params?: Record<string, string | undefined>;
}

const VIEWS = [
  { value: "records", label: "Records", icon: ClipboardList },
  { value: "handlers", label: "By handler", icon: Users },
  { value: "history", label: "Callback history", icon: History },
] as const;

export function resolveIntakeWorkspaceView(
  search: string,
  defaultView: IntakeWorkspaceView = "records"
): IntakeWorkspaceView {
  const requested = new URLSearchParams(search).get("view");
  return VIEWS.some(view => view.value === requested)
    ? (requested as IntakeWorkspaceView)
    : defaultView;
}

/** Preserve q, period drilldowns, and every existing filter when changing only the view. */
export function intakeWorkspaceHref(
  path: string,
  search: string,
  view: IntakeWorkspaceView,
  hash = ""
): string {
  const params = new URLSearchParams(search);
  params.set("view", view);
  return `${path}?${params.toString()}${hash}`;
}

export default function IntakeWorkspace({
  defaultView = "records",
}: IntakeWorkspaceProps = {}) {
  const [location, navigate] = useLocation();
  const search = useSearch();
  const selectedView = useMemo(
    () => resolveIntakeWorkspaceView(search, defaultView),
    [search, defaultView]
  );
  const [visitedViews, setVisitedViews] = useState<Set<IntakeWorkspaceView>>(
    () => new Set([selectedView])
  );
  const { authUser, effectiveHandlerId, isImpersonating } = useIntakeHandlerScope();
  const returnOnly = new URLSearchParams(search).get("return") === "1";
  const [returnOffset, setReturnOffset] = useState(0);
  const scopeReady = Boolean(authUser) && (!isImpersonating || !!effectiveHandlerId);
  // The server resolves native-admin, linked-handler and preview scope; never
  // substitute a display-name filter or the legacy open-record count.
  const { data: snapshot, isLoading, error, refetch } = trpc.claimsDesk.snapshot.useQuery(
    { period: "all", selection: "intake_to_return", limit: 20, offset: returnOnly ? returnOffset : 0, ...(effectiveHandlerId ? { handlerId: effectiveHandlerId } : {}) },
    { enabled: scopeReady, refetchInterval: 60_000, refetchOnMount: "always" }
  );
  const count = error || !scopeReady ? undefined : snapshot?.intakeToReturn;

  useEffect(() => { setReturnOffset(0); }, [returnOnly, effectiveHandlerId]);

  const setReturnOnly = (enabled: boolean) => {
    const params = new URLSearchParams(search);
    if (enabled) params.set("return", "1");
    else params.delete("return");
    navigate(`${location}${params.size ? `?${params.toString()}` : ""}${window.location.hash}`);
  };

  useEffect(() => {
    setVisitedViews(previous =>
      previous.has(selectedView)
        ? previous
        : new Set(Array.from(previous).concat(selectedView))
    );
  }, [selectedView]);

  const selectView = (view: IntakeWorkspaceView) => {
    navigate(intakeWorkspaceHref(location, search, view, window.location.hash));
  };
  const moveTab = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    let nextIndex: number;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % VIEWS.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (index + VIEWS.length - 1) % VIEWS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = VIEWS.length - 1;
    else return;
    event.preventDefault();
    const view = VIEWS[nextIndex].value;
    selectView(view);
    document.getElementById(`intake-workspace-tab-${view}`)?.focus();
  };

  return (
    <WhipLayout intakeToReturn={count}>
      <main
        className="p-4 sm:p-6 space-y-5 text-foreground"
        aria-label="Intake workspace"
      >
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold flex items-center gap-3">
              Intake Records
              {count !== undefined && (
                <Badge
                  variant="outline"
                  className="text-xs font-medium"
                  title="Canonical intake records to return"
                >
                  {count.toLocaleString()} to return
                </Badge>
              )}
              {error && <Badge variant="outline">To-return count unavailable</Badge>}
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              One intake workspace. Review records, group open work by handler,
              or check callback history.
            </p>
          </div>
        </header>

        <div className="rounded-2xl border border-border bg-card text-card-foreground shadow-sm p-3 sm:p-5 space-y-5">
          <div
            role="tablist"
            aria-label="Intake views"
            className="flex flex-wrap gap-1 border-b border-border pb-2"
          >
            {VIEWS.map(({ value, label, icon: Icon }, index) => (
              <button
                key={value}
                id={`intake-workspace-tab-${value}`}
                role="tab"
                type="button"
                aria-selected={selectedView === value}
                aria-controls={`intake-workspace-panel-${value}`}
                tabIndex={selectedView === value ? 0 : -1}
                onClick={() => selectView(value)}
                onKeyDown={event => moveTab(event, index)}
                className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${selectedView === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
          {VIEWS.map(({ value }) => (
            <section
              key={value}
              id={`intake-workspace-panel-${value}`}
              role="tabpanel"
              aria-labelledby={`intake-workspace-tab-${value}`}
              hidden={selectedView !== value}
              tabIndex={0}
            >
              {(visitedViews.has(value) || selectedView === value) &&
                (value === "records" ? (
                  <div className="space-y-4">
                    <div className="flex gap-2" aria-label="Record cohorts">
                      <Button variant={returnOnly ? "default" : "outline"} onClick={() => setReturnOnly(true)}>To return</Button>
                      <Button variant={!returnOnly ? "default" : "outline"} onClick={() => setReturnOnly(false)}>All records and tools</Button>
                    </div>
                    {returnOnly && <p className="text-sm text-muted-foreground">All records counted by the to-return badge, oldest first. Search and existing filters are retained in All records and tools.</p>}
                    {returnOnly && (error ? (
                      <div role="alert" className="space-y-2">
                        <p>Could not load the canonical records to return.</p>
                        <Button variant="outline" onClick={() => refetch()}>Retry</Button>
                      </div>
                    ) : (
                      <ClaimsDeskRecordsTable records={scopeReady ? snapshot?.records : undefined} title="Intake records to return" onPage={setReturnOffset} loading={isLoading || !scopeReady} />
                    ))}
                    <div hidden={returnOnly}>
                      <IntakeRecords embedded active={selectedView === value && !returnOnly} />
                    </div>
                  </div>
                ) : value === "handlers" ? (
                  <HandlerQueue embedded active={selectedView === value} />
                ) : (
                  <CallbackLog embedded active={selectedView === value} />
                ))}
            </section>
          ))}
        </div>
      </main>
    </WhipLayout>
  );
}

/** Stable route components for /handler-queue and /callback-log; no inline remounts. */
export function HandlerQueueWorkspaceRoute() {
  return <IntakeWorkspace defaultView="handlers" />;
}
export function CallbackHistoryWorkspaceRoute() {
  return <IntakeWorkspace defaultView="history" />;
}
