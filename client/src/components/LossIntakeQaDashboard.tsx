import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ArrowRight,
  CheckCircle2,
  Clock3,
  Gauge,
  Target,
  UsersRound,
} from "lucide-react";
import { useMemo, useState } from "react";
import { focusClass, formatMinutes } from "@/lib/lossIntakeView";

export type DispatchQaClaim = {
  id: number;
  assignedAgent: string | null;
  channelName: string;
  completedAt: Date | null;
  contactAttempts: number;
  customerId: string | null;
  factsOfLoss: string | null;
  firstContactAt: Date | null;
  firstContactMinutes: number | null;
  firstResponseBusinessMinutes: number | null;
  filingState: "filed" | "unfiled" | "unverified";
  hasPhotos: boolean;
  market: string | null;
  memberName: string | null;
  onSiteFlag: boolean;
  inspectionScheduledAt?: Date | null;
  postedAt: Date;
  preliminaryLiability: string | null;
  slaState: "within_sla" | "at_risk" | "breached";
  slaTargetBusinessMinutes: number | null;
  slackPermalink: string | null;
  stage:
    | "awaiting_outreach"
    | "outreach_started"
    | "contact_attempts"
    | "complete";
};

function Metric({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs font-semibold text-muted-foreground">{label}</p>
        <p className="mt-2 text-2xl font-bold">{value}</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">{detail}</p>
      </CardContent>
    </Card>
  );
}

/** Parent supplies only owned rows for a personal viewer. Remount on scope changes. */
export function LossIntakeQaDashboard({
  claims,
  viewerName,
  isAdmin,
  onOpenClaim,
}: {
  claims: DispatchQaClaim[];
  viewerName: string;
  isAdmin: boolean;
  onOpenClaim: (id: number) => void;
}) {
  const [page, setPage] = useState<"brief" | "actions" | "team" | "rules">(
    "brief"
  );
  const [actionFilter, setActionFilter] = useState("all");
  // Gate during render too: a native-admin page must not survive a role change.
  const visiblePage = page === "team" && !isAdmin ? "brief" : page;
  const active = claims.filter(row => !row.completedAt);
  const acted = active.filter(row => row.firstContactAt);
  const documented = active.filter(
    row => row.factsOfLoss?.trim() && row.preliminaryLiability?.trim()
  );
  const exceptions = active.filter(
    row =>
      row.slaState !== "within_sla" ||
      !row.factsOfLoss?.trim() ||
      !row.preliminaryLiability?.trim()
  );
  const shown = exceptions.filter(
    row =>
      actionFilter === "all" ||
      (actionFilter === "evidence"
        ? !row.factsOfLoss?.trim() || !row.preliminaryLiability?.trim()
        : row.slaState !== "within_sla")
  );
  const groups = useMemo(() => {
    const result = new Map<string, DispatchQaClaim[]>();
    for (const row of claims) {
      const owner = row.assignedAgent ?? "Shared pull queue";
      result.set(owner, [...(result.get(owner) ?? []), row]);
    }
    return Array.from(result.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [claims]);
  const nav = [
    { id: "brief", label: isAdmin ? "Queue brief" : "My queue brief" },
    {
      id: "actions",
      label: isAdmin ? "Attention records" : "My attention records",
    },
    ...(isAdmin ? [{ id: "team", label: "Team workload" }] : []),
    { id: "rules", label: "Operating rules" },
  ];
  return (
    <section
      aria-label={
        isAdmin ? "Intake queue briefing" : "Personal Intake briefing"
      }
      className="rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-sm sm:p-5"
    >
      <div className="flex flex-col gap-5 xl:flex-row">
        <aside className="shrink-0 xl:w-52">
          <div className="rounded-xl border bg-background p-3 text-foreground">
            <div className="mb-3 flex items-center gap-2">
              <span className="rounded-lg bg-accent p-2 text-accent-foreground">
                <Gauge className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-bold">Intake briefing</p>
                <p className="text-xs text-muted-foreground">
                  Current stored queue
                </p>
              </div>
            </div>
            <nav
              aria-label="Intake briefing sections"
              className="grid grid-cols-1 gap-1 sm:grid-cols-2 xl:grid-cols-1"
            >
              {nav.map(item => (
                <button
                  type="button"
                  key={item.id}
                  aria-current={visiblePage === item.id ? "page" : undefined}
                  onClick={() => setPage(item.id as typeof page)}
                  className={`flex min-h-10 w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm ${focusClass} ${visiblePage === item.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"}`}
                >
                  {item.label}
                  {visiblePage === item.id && (
                    <ArrowRight
                      className="h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </button>
              ))}
            </nav>
            <p className="mt-4 text-xs leading-5 text-muted-foreground">
              Open records only. This is not a weekly report, completed-work
              score, or manager-reviewed QA.
            </p>
          </div>
        </aside>
        <div className="min-w-0 flex-1 space-y-4">
          {visiblePage === "brief" && (
            <>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {isAdmin
                    ? "Team queue context"
                    : `${viewerName} · Owned Intake items`}
                </p>
                <h3 className="mt-1 text-xl font-semibold">
                  What needs attention now
                </h3>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">
                  {isAdmin
                    ? "Current open queue evidence, grouped by claimed owner."
                    : "Only items claimed by your handler ID contribute to this briefing. The operational pull queue below remains shared."}
                </p>
              </div>
              <Card className="bg-accent text-accent-foreground">
                <CardContent className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <p className="font-semibold">
                      Response and documentation are separate signals.
                    </p>
                    <p className="mt-1 text-sm leading-6">
                      {active.length} open items in this scope;{" "}
                      {exceptions.length} have timing or core-evidence gaps. A
                      first action is not statement completion.
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    className="shrink-0"
                    onClick={() => setPage("actions")}
                  >
                    Review attention records{" "}
                    <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
                  </Button>
                </CardContent>
              </Card>
              <div className="grid gap-3 sm:grid-cols-3">
                <Metric
                  label="Owned / scoped open items"
                  value={String(active.length)}
                  detail="Not historical volume or completed work"
                />
                <Metric
                  label="First action recorded"
                  value={String(acted.length)}
                  detail={`${acted.length} of ${active.length} open items; no inferred outreach`}
                />
                <Metric
                  label="Core evidence present"
                  value={String(documented.length)}
                  detail="Facts of loss and preliminary liability recorded"
                />
              </div>
              <div className="rounded-xl border p-4">
                <div className="flex items-center gap-2 font-semibold">
                  <Clock3 className="h-4 w-4" aria-hidden="true" /> Response
                  evidence
                </div>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {acted.length
                    ? `${acted.filter(row => row.slaState === "within_sla").length} of ${acted.length} recorded first actions are within their stored response window.`
                    : "No first-action evidence is recorded in this scope."}{" "}
                  Items still awaiting an action are not counted as late
                  completed responses.
                </p>
              </div>
            </>
          )}
          {visiblePage === "actions" && (
            <>
              <div>
                <h3 className="text-xl font-semibold">
                  Records that need attention
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Review the source-thread context; this list does not issue a
                  performance judgment.
                </p>
              </div>
              <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label="Attention record filters"
              >
                {[
                  { id: "all", label: "All attention" },
                  { id: "evidence", label: "Evidence gaps" },
                  { id: "timing", label: "Timing review" },
                ].map(item => (
                  <Button
                    key={item.id}
                    variant={actionFilter === item.id ? "default" : "outline"}
                    size="sm"
                    aria-pressed={actionFilter === item.id}
                    onClick={() => setActionFilter(item.id)}
                  >
                    {item.label}
                  </Button>
                ))}
              </div>
              <p role="status" className="text-sm text-muted-foreground">
                {shown.length} of {exceptions.length} attention records
              </p>
              <div className="space-y-3">
                {shown.map(row => (
                  <Card key={row.id}>
                    <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="break-words font-semibold">
                          {row.memberName ?? "Unidentified member"}
                        </p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {[
                            !row.factsOfLoss?.trim() && "Facts of loss missing",
                            !row.preliminaryLiability?.trim() &&
                              "Preliminary liability missing",
                            row.slaState === "at_risk" && "Response at risk",
                            row.slaState === "breached" &&
                              "Stored response window breached",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          First action:{" "}
                          {formatMinutes(row.firstResponseBusinessMinutes)}
                        </p>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onOpenClaim(row.id)}
                      >
                        Open record{" "}
                        <ArrowRight
                          className="ml-1 h-4 w-4"
                          aria-hidden="true"
                        />
                      </Button>
                    </CardContent>
                  </Card>
                ))}
              </div>
              {shown.length === 0 && (
                <div className="rounded-xl border border-dashed p-6 text-center">
                  <CheckCircle2
                    className="mx-auto mb-2 h-6 w-6"
                    aria-hidden="true"
                  />
                  <p className="font-medium">
                    No attention records in this filter
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {claims.length
                      ? "Change the attention filter to inspect other gaps."
                      : "No owned / scoped open items are available."}
                  </p>
                </div>
              )}
            </>
          )}
          {visiblePage === "team" && isAdmin && (
            <>
              <h3 className="text-xl font-semibold">Current team workload</h3>
              <p className="text-sm text-muted-foreground">
                Open claimed work only, not representative performance rankings.
              </p>
              <div className="space-y-3">
                {groups.map(([name, rows]) => {
                  const attention = rows.find(
                    row =>
                      row.slaState !== "within_sla" ||
                      !row.factsOfLoss?.trim() ||
                      !row.preliminaryLiability?.trim()
                  );
                  return (
                    <div
                      key={name}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
                    >
                      <div>
                        <p className="break-words font-semibold">{name}</p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {rows.length} open ·{" "}
                          {rows.filter(row => row.firstContactAt).length} first
                          actions recorded
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!attention}
                        onClick={() => attention && onOpenClaim(attention.id)}
                      >
                        {attention ? "Review first gap" : "No recorded gaps"}
                      </Button>
                    </div>
                  );
                })}
                {groups.length === 0 && (
                  <p className="rounded-xl border p-4 text-sm text-muted-foreground">
                    No stored open queue records available.
                  </p>
                )}
              </div>
            </>
          )}
          {visiblePage === "rules" && (
            <>
              <h3 className="text-xl font-semibold">
                Operating rules and evidence
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  {
                    icon: Target,
                    title: "Confirmed in office",
                    text: "Only Slack Store Operations arrival evidence or their branch-photo post establishes arrival. The in-office attempt target is 10 minutes.",
                  },
                  {
                    icon: Clock3,
                    title: "All other reports",
                    text: "Four business hours, Monday–Friday 9 AM–6 PM Eastern. Nights and weekends pause the business clock.",
                  },
                  {
                    icon: UsersRound,
                    title: "Avoid duplicate outreach",
                    text: "Claim an Intake item before working it. Ownership is separate from response, template posting, and completion evidence.",
                  },
                  {
                    icon: Gauge,
                    title: "Scheduling is not arrival",
                    text: "Today’s inspection times order the plan. Market schedules never establish an in-office arrival.",
                  },
                ].map(rule => (
                  <Card key={rule.title}>
                    <CardContent className="p-4">
                      <rule.icon className="mb-3 h-5 w-5" aria-hidden="true" />
                      <p className="font-semibold">{rule.title}</p>
                      <p className="mt-2 text-sm leading-6 text-muted-foreground">
                        {rule.text}
                      </p>
                    </CardContent>
                  </Card>
                ))}
              </div>
              <Badge variant="outline" className="whitespace-normal">
                Counts reflect only the returned open queue, capped at 500
                records.
              </Badge>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
