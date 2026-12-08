import React, { useState, useMemo } from "react";
import EmbeddedPageLayout from "@/components/EmbeddedPageLayout";
import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useLocation, useSearch } from "wouter";
import { useIntakeHandlerScope, type IntakeViewProps } from "./IntakeRecords";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CheckCircle2,
  PhoneOff,
  PhoneMissed,
  PhoneCall,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  Clock,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { deskDate } from "@/components/ClaimsDeskRecordsTable";

const DISPOSITION_CONFIG: Record<string, { label: string; icon: React.ElementType; className: string }> = {
  reached:        { label: "Reached",        icon: CheckCircle2, className: "bg-green-500/15 text-green-700 dark:text-green-400 border-green-300 dark:border-green-500/30" },
  left_voicemail: { label: "Left Voicemail", icon: PhoneCall,    className: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-300 dark:border-blue-500/30" },
  no_answer:      { label: "No Answer",      icon: PhoneOff,     className: "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-500/30" },
  busy:           { label: "Busy",           icon: PhoneMissed,  className: "bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-300 dark:border-orange-500/30" },
  wrong_number:   { label: "Wrong Number",   icon: PhoneMissed,  className: "bg-red-500/15 text-red-700 dark:text-red-400 border-red-300 dark:border-red-500/30" },
  emailed:        { label: "Emailed",        icon: PhoneMissed,  className: "bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-300 dark:border-purple-500/30" },
  sent_sms:       { label: "Sent SMS",       icon: PhoneCall,    className: "bg-teal-500/15 text-teal-700 dark:text-teal-400 border-teal-300 dark:border-teal-500/30" },
};

const OUTCOME_CONFIG: Record<string, { label: string; className: string }> = {
  resolved:   { label: "Resolved",   className: "bg-green-500/15 text-green-700 dark:text-green-400" },
  closed:     { label: "Closed",     className: "bg-slate-500/15 text-slate-700 dark:text-slate-400" },
  follow_up:  { label: "Follow-up",  className: "bg-amber-500/15 text-amber-700 dark:text-amber-400" },
  escalated:  { label: "Escalated",  className: "bg-red-500/15 text-red-700 dark:text-red-400" },
};

const CALLER_TYPE_LABELS: Record<string, string> = {
  carrier: "Carrier", law_office: "Law Office", medical_provider: "Medical",
  member: "Member", claimant: "Claimant", police: "Police",
  wrong_department: "Wrong Dept", unknown: "Unknown",
};

function formatMinutes(mins: number | null): string {
  if (mins === null || mins === undefined) return "—";
  const wholeMinutes = Math.floor(mins);
  if (wholeMinutes < 60) return `${wholeMinutes}m`;
  const h = Math.floor(wholeMinutes / 60);
  const m = wholeMinutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function speedBadgeClass(slaStatus: string | undefined): string {
  if (slaStatus === "first_on_time") return "text-green-600 dark:text-green-400 font-medium";
  if (slaStatus === "first_late") return "text-red-600 dark:text-red-400 font-medium";
  return "text-muted-foreground";
}

const PAGE_SIZE = 25;

export default function CallbackLog({ embedded = false, active = true }: IntakeViewProps = {}) {
  const [, navigate] = useLocation();
  const { authUser, isImpersonating, effectiveHandlerName } = useIntakeHandlerScope();
  const Heading = embedded ? "h2" : "h1";
  const urlSearch = useSearch();
  const searchQuery = useMemo(() => new URLSearchParams(urlSearch).get("q") || "", [urlSearch]);
  const [handlerFilter, setHandlerFilter] = useState<string>("all");
  const [dispositionFilter, setDispositionFilter] = useState<string>("all");
  const [page, setPage] = useState(0);

  const { data: handlersData } = trpc.handlers.list.useQuery();

  const { data, isLoading, error, refetch } = trpc.callbacks.all.useQuery({
    handlerName: effectiveHandlerName ?? (handlerFilter !== "all" ? handlerFilter : undefined),
    disposition: dispositionFilter !== "all" ? dispositionFilter : undefined,
    limit: PAGE_SIZE,
    offset: page * PAGE_SIZE,
  }, { enabled: active && Boolean(authUser) });

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <EmbeddedPageLayout embedded={embedded}>
      <div className={embedded ? "space-y-5" : "p-6 max-w-6xl mx-auto space-y-5"}>
        {effectiveHandlerName && (
          <div className="px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
            Showing callback history for <strong>{effectiveHandlerName}</strong>
            {isImpersonating && <span> (admin view)</span>}
          </div>
        )}
        {/* Header */}
        <div>
          <Heading className={`${embedded ? "text-lg" : "text-2xl"} font-semibold text-foreground flex items-center gap-2`}>
            <ListChecks className="w-6 h-6 text-[#ff6221]" />
            {embedded ? "Callback history" : "Callback Log"}
          </Heading>
          <p className="text-sm text-muted-foreground mt-0.5">
            All callback attempts logged by handlers — {total.toLocaleString()} total entries
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            SLA: first valid logged phone, email, or text response within 4 business hours, Monday–Friday 9am–6pm Eastern. Use the matching disposition. Received and attempt times shown in Eastern.
          </p>
        </div>

        {searchQuery && (
          <p className="text-sm text-muted-foreground" role="status">
            Search “{searchQuery}” is retained for Records and By handler. Callback history uses the handler and disposition filters below.
          </p>
        )}

        {/* Filters */}
        <div className="flex flex-wrap gap-3">
          {!effectiveHandlerName && (
          <Select
            value={handlerFilter}
            onValueChange={(v) => { setHandlerFilter(v); setPage(0); }}
          >
            <SelectTrigger className="w-48 h-9 text-sm">
              <SelectValue placeholder="All handlers" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All handlers</SelectItem>
              {(handlersData ?? []).map((h: { id: number; name: string }) => (
                <SelectItem key={String(h.id)} value={h.name}>{h.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          )}

          <Select
            value={dispositionFilter}
            onValueChange={(v) => { setDispositionFilter(v); setPage(0); }}
          >
            <SelectTrigger className="w-44 h-9 text-sm">
              <SelectValue placeholder="All dispositions" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All dispositions</SelectItem>
              <SelectItem value="reached">Reached</SelectItem>
              <SelectItem value="left_voicemail">Left Voicemail</SelectItem>
              <SelectItem value="no_answer">No Answer</SelectItem>
              <SelectItem value="emailed">Emailed</SelectItem>
              <SelectItem value="busy">Busy</SelectItem>
              <SelectItem value="wrong_number">Wrong Number</SelectItem>
              <SelectItem value="sent_sms">Sent SMS</SelectItem>
            </SelectContent>
          </Select>

          {((!effectiveHandlerName && handlerFilter !== "all") || dispositionFilter !== "all") && (
            <Button
              variant="ghost"
              size="sm"
              className="h-9 text-xs text-muted-foreground"
              onClick={() => { setHandlerFilter("all"); setDispositionFilter("all"); setPage(0); }}
            >
              Clear filters
            </Button>
          )}
        </div>

        {/* Table */}
        <Card className="overflow-x-auto">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold">
              {total > 0
                ? `Showing ${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, total)} of ${total.toLocaleString()}`
                : "No results"}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {/* Column headers */}
            <div className="min-w-[760px] grid grid-cols-[1.4fr_1.2fr_1fr_1fr_1fr_1fr] gap-2 px-5 py-2 border-b bg-muted/30 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              <span>Caller</span>
              <span>Handler</span>
              <span>Received (ET)</span>
              <span>Attempt logged (ET)</span>
              <span className="flex items-center gap-1"><Clock className="w-3 h-3" />Business response time</span>
              <span>Disposition</span>
            </div>

            {error ? (
              <div role="alert" className="p-8 text-center space-y-3">
                <p className="text-sm text-destructive">Could not load callback history. Your filters are unchanged.</p>
                <Button variant="outline" size="sm" onClick={() => refetch()}>Retry</Button>
              </div>
            ) : isLoading ? (
              Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="flex items-center gap-4 px-5 py-3 border-b last:border-b-0 animate-pulse">
                  <div className="w-32 h-4 bg-muted rounded" />
                  <div className="flex-1 h-4 bg-muted rounded" />
                  <div className="w-20 h-4 bg-muted rounded" />
                </div>
              ))
            ) : rows.length === 0 ? (
              <div className="py-12 text-center text-muted-foreground text-sm">
                <CheckCircle2 className="w-8 h-8 mx-auto mb-2 opacity-30" />
                No callback logs found.
              </div>
            ) : (
              rows.map((row, idx) => {
                const rowKey = row.id != null ? String(row.id) : `row-${idx}`;
                const dispCfg = DISPOSITION_CONFIG[row.disposition] ?? DISPOSITION_CONFIG.no_answer;
                const DispIcon = dispCfg.icon;
                const outcomeCfg = row.outcome ? OUTCOME_CONFIG[row.outcome] : null;
                const mins = row.minutesToCallback != null ? Number(row.minutesToCallback) : null;
                return (
                  <div
                    key={rowKey}
                    className="min-w-[760px] grid grid-cols-[1.4fr_1.2fr_1fr_1fr_1fr_1fr] gap-2 px-5 py-3 border-b last:border-b-0 hover:bg-muted/20 cursor-pointer transition-colors items-center focus-visible:outline-2 focus-visible:outline-primary"
                    onClick={() => navigate(`/intake/${row.intakeId}`)}
                    role="link"
                    tabIndex={0}
                    aria-label={`Open intake record ${row.intakeId} for ${row.callerName || row.callerPhone || "Unknown"}`}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") navigate(`/intake/${row.intakeId}`);
                    }}
                  >
                    {/* Caller */}
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate text-foreground">
                        {row.callerName || row.callerPhone || "Unknown"}
                      </div>
                      <div className="text-[10px] text-muted-foreground truncate">
                        {row.callerOrg || CALLER_TYPE_LABELS[row.callerType ?? "unknown"] || ""}
                      </div>
                    </div>

                    {/* Handler */}
                    <div className="text-sm text-foreground truncate">
                      {row.handlerName || "—"}
                    </div>

                    {/* Voicemail received */}
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-foreground">
                        {row.receivedAt ? deskDate(row.receivedAt) : "Unavailable"}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        {row.receivedAt ? formatDistanceToNow(new Date(row.receivedAt), { addSuffix: true }) : ""}
                      </div>
                    </div>

                    {/* Called back */}
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-foreground">
                        {row.calledAt && Number.isFinite(new Date(row.calledAt).getTime()) ? deskDate(row.calledAt) : "Unavailable"}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        {row.calledAt && Number.isFinite(new Date(row.calledAt).getTime()) ? formatDistanceToNow(new Date(row.calledAt), { addSuffix: true }) : ""}
                      </div>
                    </div>

                    {/* Response time */}
                    <div className={`text-sm ${speedBadgeClass(row.slaStatus)}`}>
                      {formatMinutes(mins)}{mins !== null && " business"}
                      <div className="text-[10px] font-normal">{row.slaReason || "SLA unavailable"}</div>
                    </div>

                    {/* Disposition + Outcome */}
                    <div className="space-y-1">
                      <Badge variant="outline" className={`text-xs gap-1 ${dispCfg.className}`}>
                        <DispIcon className="w-3 h-3" />
                        {dispCfg.label}
                      </Badge>
                      {outcomeCfg && (
                        <Badge variant="outline" className={`text-xs block w-fit ${outcomeCfg.className}`}>
                          {outcomeCfg.label}
                        </Badge>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">
              Page {page + 1} of {totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1 text-xs"
                disabled={page === 0}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1 text-xs"
                disabled={page >= totalPages - 1}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </EmbeddedPageLayout>
  );
}
