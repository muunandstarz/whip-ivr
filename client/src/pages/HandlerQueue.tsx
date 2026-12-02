import React, { useState, useEffect, useMemo } from "react";
import WhipLayout from "@/components/WhipLayout";
import { trpc } from "@/lib/trpc";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Link, useSearch } from "wouter";
import { useIntakeHandlerScope, type IntakeViewProps } from "./IntakeRecords";
import {
  Users,
  Clock,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  PhoneCall,
  ChevronsDownUp,
  ChevronsUpDown,
  ChevronLeft,
  Search,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";

function CalledBackButton({ intakeId }: { intakeId: number }) {
  const utils = trpc.useUtils();
  const mutation = trpc.handlerActions.calledBack.useMutation({
    onSuccess: () => {
      toast.success("Marked as called back", { description: `Record #${intakeId} updated.` });
      utils.intake.list.invalidate();
      utils.handlerMetrics.callbackStats.invalidate();
      utils.handlerMetrics.intakeSummary.invalidate();
      utils.callbacks.all.invalidate();
    },
    onError: () => {
      toast.error("Error", { description: "Could not mark as called back." });
    },
  });
  return (
    <Button
      variant="outline"
      size="sm"
      className="h-7 text-xs gap-1 bg-green-500/15 border-green-300 text-green-700 dark:text-green-400 hover:bg-green-500/25"
      disabled={mutation.isPending}
      onClick={(e) => {
        e.stopPropagation();
        mutation.mutate({ intakeId });
      }}
    >
      <PhoneCall className="h-3 w-3" />
      {mutation.isPending ? "Saving…" : "Called Back"}
    </Button>
  );
}

const HANDLER_COLORS: Record<string, string> = {
  "Natashia Edulan":    "bg-blue-500/15 text-blue-800 dark:text-blue-300 border-blue-300 dark:border-blue-500/30",
  "Jayla Bernard":      "bg-purple-500/15 text-purple-800 dark:text-purple-300 border-purple-300 dark:border-purple-500/30",
  "Carlito Legarde Jr": "bg-green-500/15 text-green-800 dark:text-green-300 border-green-300 dark:border-green-500/30",
  "Annie Ortiz":        "bg-pink-500/15 text-pink-800 dark:text-pink-300 border-pink-300 dark:border-pink-500/30",
  "Lorraine Tria":      "bg-yellow-500/15 text-yellow-800 dark:text-yellow-300 border-yellow-300 dark:border-yellow-500/30",
  "Jovel Villa":        "bg-orange-500/15 text-orange-800 dark:text-orange-300 border-orange-300 dark:border-orange-500/30",
  "Mary Joy Badua":     "bg-teal-500/15 text-teal-800 dark:text-teal-300 border-teal-300 dark:border-teal-500/30",
  "Daryl Ochate":       "bg-indigo-500/15 text-indigo-800 dark:text-indigo-300 border-indigo-300 dark:border-indigo-500/30",
  "Madeline Green":     "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/30",
  "Demily Flores":      "bg-rose-500/15 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-500/30",
  "Ana Padilla":        "bg-rose-500/15 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-500/30",
  "Catherine Cestina":  "bg-cyan-500/15 text-cyan-800 dark:text-cyan-300 border-cyan-300 dark:border-cyan-500/30",
  "Unassigned":         "bg-muted text-muted-foreground border-border",
};

const PRIORITY_CONFIG: Record<string, { label: string; className: string }> = {
  urgent: { label: "Urgent", className: "bg-red-500/15 text-red-700 dark:text-red-400 border-red-300 dark:border-red-500/30" },
  high:   { label: "High",   className: "bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-300 dark:border-orange-500/30" },
  normal: { label: "Normal", className: "bg-muted text-muted-foreground border-border" },
};

const CALLER_TYPE_LABELS: Record<string, string> = {
  carrier:          "Carrier",
  law_office:       "Law Office",
  medical_provider: "Medical",
  member:           "Member",
  claimant:         "Claimant",
  police:           "Police",
  wrong_department: "Wrong Dept",
  unknown:          "Unknown",
};

const PAGE_SIZE = 200;

export default function HandlerQueue({ embedded = false, active = true }: IntakeViewProps = {}) {
  const { authUser, isAdmin, isImpersonating, effectiveHandlerName } = useIntakeHandlerScope();
  const PageLayout = embedded ? React.Fragment : WhipLayout;
  const Heading = embedded ? "h2" : "h1";
  const [expandedHandlers, setExpandedHandlers] = useState<Set<string>>(new Set<string>());
  const [initialized, setInitialized] = useState(false);
  const urlSearch = useSearch();
  const urlParams = useMemo(() => new URLSearchParams(urlSearch), [urlSearch]);
  const searchParam = urlParams.get("q") || "";
  const requestedPriority = urlParams.get("priority");
  const priorityParam = ["all", "urgent", "high", "normal"].includes(requestedPriority ?? "") ? requestedPriority! : "all";
  const dateFrom = urlParams.get("dateFrom") || undefined;
  const dateTo = urlParams.get("dateTo") || undefined;
  const [search, setSearch] = useState(searchParam);
  const [debouncedSearch, setDebouncedSearch] = useState(searchParam);
  const [priorityFilter, setPriorityFilter] = useState(priorityParam);
  const [handlerFilter, setHandlerFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [page, setPage] = useState(0);

  useEffect(() => {
    setSearch(searchParam);
    setDebouncedSearch(searchParam);
    setPriorityFilter(priorityParam);
    setPage(0);
    setInitialized(false);
  }, [searchParam, priorityParam, dateFrom, dateTo]);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const { data: handlersData } = trpc.handlers.list.useQuery();
  const { data: teamCbStats } = trpc.handlerMetrics.callbackStats.useQuery({
    handlerName: effectiveHandlerName ?? undefined,
  }, { enabled: active && Boolean(authUser) });
  const { data: intakeSummaryData } = trpc.handlerMetrics.intakeSummary.useQuery(undefined, {
    enabled: active && isAdmin && !isImpersonating,
  });
  // Build a quick lookup: handlerName -> completed count (last 30 days)
  const completedByHandler: Record<string, { completed: number; today: number }> = {};
  for (const h of teamCbStats?.byHandler ?? []) {
    completedByHandler[h.handlerName] = { completed: h.completed, today: h.today };
  }
  // Build a quick lookup: handlerName -> { open, closed }
  const intakeSummaryByHandler: Record<string, { open: number; closed: number }> = {};
  for (const h of intakeSummaryData ?? []) {
    intakeSummaryByHandler[h.handlerName] = { open: h.open, closed: h.closed };
  }
  const handlerIdMap = Object.fromEntries(
    (handlersData ?? []).map((h: { id: number; name: string }) => [h.name, h.id])
  );

  // This is the same open intake collection as Records, only grouped for display.
  // Paginate instead of silently discarding everything after the first 200 records.
  const { data, isLoading, error, refetch } = trpc.intake.list.useQuery({
    search: debouncedSearch || undefined,
    status: "open",
    callerType: typeFilter === "all" ? undefined : typeFilter,
    handlerName: effectiveHandlerName ?? (handlerFilter === "all" ? undefined : handlerFilter),
    priority: priorityFilter === "all" ? undefined : priorityFilter,
    dateFrom,
    dateTo,
    limit: PAGE_SIZE,
    offset: page * PAGE_SIZE,
    sortBy: "createdAt",
    sortDir: "desc",
  }, { enabled: active && Boolean(authUser) });

  const toggleHandler = (name: string) => {
    setExpandedHandlers((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  // Group records by handler
  type IntakeRecordItem = NonNullable<typeof data>["records"][number];
  const byHandler: Record<string, IntakeRecordItem[]> = {};
  if (data?.records && Array.isArray(data.records)) {
    for (const record of data.records) {
      const handler = record.handlerName || "Unassigned";
      if (!byHandler[handler]) byHandler[handler] = [];
      byHandler[handler].push(record);
    }
  }

  // Auto-expand all handlers once data loads
  useEffect(() => {
    if (!initialized && data?.records && data.records.length > 0) {
      const allHandlers = new Set<string>(
        data.records.map((r) => r.handlerName || "Unassigned")
      );
      setExpandedHandlers(allHandlers);
      setInitialized(true);
    }
  }, [data, initialized]);

  // Sort: handlers with urgent/high records first, then by queue size
  const sortedHandlers = Object.entries(byHandler).sort(([, a], [, b]) => {
    const urgentA = a.filter((r) => r.priority === "urgent").length;
    const urgentB = b.filter((r) => r.priority === "urgent").length;
    if (urgentB !== urgentA) return urgentB - urgentA;
    const highA = a.filter((r) => r.priority === "high").length;
    const highB = b.filter((r) => r.priority === "high").length;
    if (highB !== highA) return highB - highA;
    return b.length - a.length;
  });

  const allHandlerNames = sortedHandlers.map(([name]) => name);
  const allExpanded = allHandlerNames.length > 0 && allHandlerNames.every((n) => expandedHandlers.has(n));
  const allCollapsed = allHandlerNames.length === 0 || allHandlerNames.every((n) => !expandedHandlers.has(n));

  const expandAll = () => setExpandedHandlers(new Set(allHandlerNames));
  const collapseAll = () => setExpandedHandlers(new Set());

  const totalOpen = data?.total ?? 0;
  const urgentCount = data?.records?.filter((r) => r.priority === "urgent").length ?? 0;
  const highCount = data?.records?.filter((r) => r.priority === "high").length ?? 0;
  const totalPages = Math.ceil(totalOpen / PAGE_SIZE);
  const isPartialPage = totalOpen > (data?.records.length ?? 0);
  const resetPage = () => { setPage(0); setInitialized(false); };

  return (
    <PageLayout>
      <div className={embedded ? "space-y-5" : "p-6 space-y-5"}>
        {effectiveHandlerName && (
          <div className="px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
            Showing records assigned to <strong>{effectiveHandlerName}</strong>
            {isImpersonating && <span> (admin view)</span>}
          </div>
        )}
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <Heading className={`${embedded ? "text-lg" : "text-2xl"} font-semibold text-foreground`}>{embedded ? "By handler" : "Handler Queue"}</Heading>
            <p className="text-muted-foreground text-sm mt-0.5">
              Open intake records grouped by assigned handler — urgent and high priority shown first
            </p>
          </div>
          {/* Expand / Collapse All */}
          {sortedHandlers.length > 0 && (
            <div className="flex items-center gap-2 flex-shrink-0 pt-1">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs gap-1.5"
                onClick={expandAll}
                disabled={allExpanded}
              >
                <ChevronsUpDown className="w-3.5 h-3.5" />
                Expand All
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs gap-1.5"
                onClick={collapseAll}
                disabled={allCollapsed}
              >
                <ChevronsDownUp className="w-3.5 h-3.5" />
                Collapse All
              </Button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-3">
          <div className="relative flex-1 min-w-48">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input aria-label="Search records by handler" placeholder="Search name, org, claim number, phone..." className="pl-9" value={search}
              onChange={(event) => { setSearch(event.target.value); resetPage(); }} />
          </div>
          <Select value={priorityFilter} onValueChange={(value) => { setPriorityFilter(value); resetPage(); }}>
            <SelectTrigger className="w-36"><SelectValue placeholder="Priority" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Priority</SelectItem>
              <SelectItem value="urgent">Urgent</SelectItem>
              <SelectItem value="high">High</SelectItem>
              <SelectItem value="normal">Normal</SelectItem>
            </SelectContent>
          </Select>
          <Select value={typeFilter} onValueChange={(value) => { setTypeFilter(value); resetPage(); }}>
            <SelectTrigger className="w-44"><SelectValue placeholder="Caller Type" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Types</SelectItem>
              {Object.entries(CALLER_TYPE_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
          {!effectiveHandlerName && (
            <Select value={handlerFilter} onValueChange={(value) => { setHandlerFilter(value); resetPage(); }}>
              <SelectTrigger className="w-44"><SelectValue placeholder="Handler" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Handlers</SelectItem>
                {(handlersData ?? []).map((handler) => <SelectItem key={handler.id} value={handler.name}>{handler.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </div>

        {/* Summary stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-amber-500/15 flex items-center justify-center">
                  <Clock className="w-4 h-4 text-amber-600" />
                </div>
                <div>
                  <div className="text-2xl font-semibold text-foreground">{totalOpen}</div>
                  <div className="text-xs text-muted-foreground">Open Records</div>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-red-500/15 flex items-center justify-center">
                  <AlertTriangle className="w-4 h-4 text-red-600" />
                </div>
                <div>
                  <div className="text-2xl font-semibold text-foreground">{urgentCount}</div>
                  <div className="text-xs text-muted-foreground">Urgent{isPartialPage ? " on this page" : ""}</div>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-orange-500/15 flex items-center justify-center">
                  <AlertTriangle className="w-4 h-4 text-orange-600" />
                </div>
                <div>
                  <div className="text-2xl font-semibold text-foreground">{highCount}</div>
                  <div className="text-xs text-muted-foreground">High Priority{isPartialPage ? " on this page" : ""}</div>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-blue-500/15 flex items-center justify-center">
                  <Users className="w-4 h-4 text-blue-600" />
                </div>
                <div>
                  <div className="text-2xl font-semibold text-foreground">{sortedHandlers.length}</div>
                  <div className="text-xs text-muted-foreground">Active Handlers{isPartialPage ? " on this page" : ""}</div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Handler queues */}
        {error ? (
          <Card><CardContent role="alert" className="p-8 text-center space-y-3">
            <p className="text-sm text-destructive">Could not load open records. Your filters are unchanged.</p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>Retry</Button>
          </CardContent></Card>
        ) : isLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="border rounded-xl p-4 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-muted animate-pulse" />
                  <div className="space-y-1.5 flex-1">
                    <div className="h-4 w-36 bg-muted rounded animate-pulse" />
                    <div className="h-3 w-20 bg-muted rounded animate-pulse" />
                  </div>
                  <div className="h-6 w-16 bg-muted rounded animate-pulse" />
                </div>
              </div>
            ))}
          </div>
        ) : sortedHandlers.length === 0 ? (
          <Card>
            <CardContent className="p-12 text-center">
              <CheckCircle2 className="w-10 h-10 text-green-400 mx-auto mb-3" />
              <p className="text-muted-foreground text-sm">All queues are clear! No open records.</p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {sortedHandlers.map(([handlerName, records]) => {
              const isExpanded = expandedHandlers.has(handlerName);
              const urgentInQueue = records.filter((r) => r.priority === "urgent").length;
              const highInQueue = records.filter((r) => r.priority === "high").length;
              const colorClass = HANDLER_COLORS[handlerName] ?? "bg-muted text-foreground border-border";
              const initials = handlerName
                .split(" ")
                .slice(0, 2)
                .map((n) => n[0])
                .join("");

              return (
                <Card key={handlerName} className="overflow-hidden">
                  {/* Handler header */}
                  <button
                    className="w-full text-left"
                    onClick={() => toggleHandler(handlerName)}
                    aria-expanded={isExpanded}
                  >
                    <div className="flex items-center gap-4 px-5 py-4 hover:bg-muted/20 transition-colors">
                      <div className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-semibold border flex-shrink-0 ${colorClass}`}>
                        {initials}
                      </div>
                      <div className="flex-1">
                        <div className="font-semibold text-foreground">{handlerName}</div>
                        <div className="text-xs text-muted-foreground flex items-center gap-1 flex-wrap">
                          <span>{records.length} open</span>
                          {intakeSummaryByHandler[handlerName]?.closed != null && (
                            <span className="text-emerald-600 font-medium">• {intakeSummaryByHandler[handlerName].closed} closed</span>
                          )}
                          {completedByHandler[handlerName]?.completed != null && (
                            <span className="text-blue-600 font-medium">• {completedByHandler[handlerName].completed} callbacks (30d)</span>
                          )}
                          {urgentInQueue > 0 && (
                            <span className="text-red-600 font-medium">• {urgentInQueue} urgent</span>
                          )}
                          {highInQueue > 0 && (
                            <span className="text-orange-600 font-medium">• {highInQueue} high priority</span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {urgentInQueue > 0 && (
                          <Badge className="text-xs bg-red-500/15 text-red-700 dark:text-red-400 border-red-300 dark:border-red-500/30 border">
                            {urgentInQueue} urgent
                          </Badge>
                        )}
                        {highInQueue > 0 && (
                          <Badge className="text-xs bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-300 dark:border-orange-500/30 border">
                            {highInQueue} high
                          </Badge>
                        )}
                        <Badge variant="outline" className={`text-xs ${colorClass}`}>
                          {records.length}
                        </Badge>
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-muted-foreground" />
                        )}
                      </div>
                    </div>
                  </button>

                  {/* Profile link */}
                  {handlerIdMap[handlerName] && (
                    <div className="px-5 pb-2 -mt-1 border-t bg-muted/10">
                      <Link
                        href={`/handlers/${handlerIdMap[handlerName]}`}
                        onClick={(e) => e.stopPropagation()}
                        className="text-xs text-[#ff6221] hover:underline"
                      >
                        View Profile &amp; QA Scorecards →
                      </Link>
                    </div>
                  )}

                  {/* Records list */}
                  {isExpanded && (
                    <div className="border-t">
                      {records
                        .slice()
                        .sort((a, b) => {
                          const pOrder: Record<string, number> = { urgent: 0, high: 1, normal: 2 };
                          return (pOrder[a.priority ?? "normal"] ?? 2) - (pOrder[b.priority ?? "normal"] ?? 2);
                        })
                        .map((record, idx) => {
                          const priorityCfg = PRIORITY_CONFIG[record.priority ?? "normal"] ?? PRIORITY_CONFIG.normal;
                          return (
                            <div
                              key={String(record.id)}
                              className={`flex items-center gap-4 px-5 py-3 hover:bg-muted/10 transition-colors ${
                                idx < records.length - 1 ? "border-b" : ""
                              }`}
                            >
                              {/* Priority indicator stripe */}
                              <div className={`w-1 h-10 rounded-full flex-shrink-0 ${
                                record.priority === "urgent" ? "bg-red-400" :
                                record.priority === "high" ? "bg-orange-400" :
                                "bg-muted-foreground/30"
                              }`} />
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-medium text-sm text-foreground">
                                    {record.callerName || record.callerPhone || "Unknown"}
                                  </span>
                                  {record.callerOrg && (
                                    <span className="text-xs text-muted-foreground">— {record.callerOrg}</span>
                                  )}
                                  <Badge variant="outline" className={`text-xs ${priorityCfg.className}`}>
                                    {priorityCfg.label}
                                  </Badge>
                                  {record.isRepeatCaller && (
                                    <Badge variant="outline" className="text-xs border-red-300 text-red-600 dark:text-red-400 bg-red-500/15">
                                      Repeat
                                    </Badge>
                                  )}
                                </div>
                                <div className="flex items-center gap-3 mt-0.5 text-xs text-muted-foreground flex-wrap">
                                  <span>{CALLER_TYPE_LABELS[record.callerType ?? "unknown"]}</span>
                                  {record.whipClaimNumber && (
                                    <span className="font-mono bg-muted/50 px-1.5 py-0.5 rounded">
                                      {record.whipClaimNumber}
                                    </span>
                                  )}
                                  <span>{formatDistanceToNow(new Date(record.createdAt), { addSuffix: true })}</span>
                                  {record.message && (
                                    <span className="truncate max-w-xs text-muted-foreground/70 hidden md:inline">
                                      {record.message.substring(0, 60)}…
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 flex-shrink-0">
                                <CalledBackButton intakeId={record.id} />
                                <Link href={`/intake/${record.id}`}>
                                  <Button variant="ghost" size="sm" className="h-7 text-xs">
                                    View
                                  </Button>
                                </Link>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
        {totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground">
              Showing {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, totalOpen)} of {totalOpen} open records; groups and priority counts reflect this page.
            </span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" aria-label="Previous handler records page" disabled={page === 0}
                onClick={() => { setPage((value) => value - 1); setInitialized(false); }}><ChevronLeft className="w-4 h-4" />Previous</Button>
              <Button variant="outline" size="sm" aria-label="Next handler records page" disabled={page >= totalPages - 1}
                onClick={() => { setPage((value) => value + 1); setInitialized(false); }}>Next<ChevronRight className="w-4 h-4" /></Button>
            </div>
          </div>
        )}
      </div>
    </PageLayout>
  );
}
