import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { ClipboardList, History, Users } from "lucide-react";
import WhipLayout from "@/components/WhipLayout";
import IntakeRecords from "./IntakeRecords";
import { useIntakeHandlerScope } from "./IntakeScope";
import HandlerQueue from "./HandlerQueue";
import IntakeCallbackHistory from "./IntakeCallbackHistory";
import "./intakeWorkspace.css";
export type IntakeWorkspaceView = "records" | "handlers" | "history";
export interface IntakeWorkspaceProps {
  defaultView?: IntakeWorkspaceView;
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
  return VIEWS.some(v => v.value === requested)
    ? (requested as IntakeWorkspaceView)
    : defaultView;
}
export function intakeWorkspaceHref(
  path: string,
  search: string,
  view: IntakeWorkspaceView,
  hash = ""
): string {
  const p = new URLSearchParams(search);
  p.set("view", view);
  return `${path}?${p.toString()}${hash}`;
}
export default function IntakeWorkspace({
  defaultView = "records",
}: IntakeWorkspaceProps = {}) {
  const scope = useIntakeHandlerScope();
  return (
    <WhipLayout>
      <IntakeWorkspaceContent
        key={scope.viewerKey}
        defaultView={defaultView}
        nativeAdmin={scope.nativeAdmin}
        scopeReady={scope.scopeReady}
      />
    </WhipLayout>
  );
}
function IntakeWorkspaceContent({
  defaultView,
  nativeAdmin,
  scopeReady,
}: {
  defaultView: IntakeWorkspaceView;
  nativeAdmin: boolean;
  scopeReady: boolean;
}) {
  const [location, navigate] = useLocation();
  const search = useSearch();
  const requested = resolveIntakeWorkspaceView(search, defaultView);
  const selectedView =
    requested === "handlers" && !nativeAdmin ? "records" : requested;
  const views = useMemo(
    () => VIEWS.filter(v => nativeAdmin || v.value !== "handlers"),
    [nativeAdmin]
  );
  const [visited, setVisited] = useState(
    new Set<IntakeWorkspaceView>([selectedView])
  );
  useEffect(() => {
    setVisited(prev =>
      prev.has(selectedView)
        ? prev
        : new Set(Array.from(prev).concat(selectedView))
    );
  }, [selectedView]);
  const select = (value: IntakeWorkspaceView) =>
    navigate(
      intakeWorkspaceHref(location, search, value, window.location.hash)
    );
  const keyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    const last = views.length - 1;
    const next =
      event.key === "ArrowRight"
        ? (index + 1) % views.length
        : event.key === "ArrowLeft"
          ? (index + last) % views.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : -1;
    if (next < 0) return;
    event.preventDefault();
    select(views[next].value);
    document
      .getElementById(`intake-workspace-tab-${views[next].value}`)
      ?.focus();
  };
  return (
    <main className="intake-workspace" aria-label="Intake workspace">
      <header>
        <h1>Intake Records</h1>
        <p>
          {nativeAdmin
            ? "Manage retained intakes, review handler queues and follow callback activity."
            : "Your intakes and your callback history, in one place. Start with recent open work; older and closed records stay available."}
        </p>
      </header>
      <div
        role="tablist"
        aria-label="Intake views"
        className="intake-workspace-tabs"
      >
        {views.map(({ value, label, icon: Icon }, index) => (
          <button
            key={value}
            id={`intake-workspace-tab-${value}`}
            role="tab"
            type="button"
            aria-selected={selectedView === value}
            aria-controls={`intake-workspace-panel-${value}`}
            tabIndex={selectedView === value ? 0 : -1}
            onClick={() => select(value)}
            onKeyDown={event => keyDown(event, index)}
          >
            <Icon size={16} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      {views.map(({ value }) => (
        <section
          key={value}
          id={`intake-workspace-panel-${value}`}
          role="tabpanel"
          aria-labelledby={`intake-workspace-tab-${value}`}
          hidden={selectedView !== value}
        >
          {(visited.has(value) || selectedView === value) &&
            (value === "records" ? (
              <IntakeRecords embedded active={selectedView === value} />
            ) : value === "handlers" ? (
              nativeAdmin && scopeReady ? (
                <HandlerQueue embedded active={selectedView === value} />
              ) : null
            ) : (
              <IntakeCallbackHistory active={selectedView === value} />
            ))}
        </section>
      ))}
    </main>
  );
}
export function HandlerQueueWorkspaceRoute() {
  return <IntakeWorkspace defaultView="handlers" />;
}
export function CallbackHistoryWorkspaceRoute() {
  return <IntakeWorkspace defaultView="history" />;
}
