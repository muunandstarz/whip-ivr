import { useEffect, useState } from "react";
import WhipLayout from "@/components/WhipLayout";
import { trpc } from "@/lib/trpc";
import CallPerformanceBoundary from "@/components/CallPerformanceBoundary";
import CallPerformanceOverview from "@/components/CallPerformanceOverview";
import ResourcePageFrame from "@/components/ResourcePageFrame";
import { useAuth } from "@/_core/hooks/useAuth";
import {
  CLAIMS_PULSE_URL,
  PERFORMANCE_ROSTER,
  performanceFocus,
} from "@/components/callPerformancePresentation";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  PhoneCall,
  PhoneMissed,
  PhoneIncoming,
  Voicemail,
  ChevronLeft,
  ChevronRight,
  Building2,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Info,
  FileText,
  Mic,
  MessageSquare,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
} from "lucide-react";
import { format } from "date-fns";

const PAGE_SIZE = 50;
const CLAIMS_AGENT_OPTIONS = PERFORMANCE_ROSTER;

const STATUS_CONFIG: Record<
  string,
  { label: string; icon: React.ElementType; className: string }
> = {
  answered: {
    label: "Answered",
    icon: PhoneCall,
    className: "bg-accent text-accent-foreground border-border",
  },
  missed: {
    label: "Missed",
    icon: PhoneMissed,
    className: "bg-muted text-muted-foreground border-border",
  },
  voicemail: {
    label: "Voicemail",
    icon: Voicemail,
    className: "bg-accent text-accent-foreground border-border",
  },
  transferred: {
    label: "Transferred",
    icon: PhoneIncoming,
    className: "bg-muted text-muted-foreground border-border",
  },
  abandoned: {
    label: "Abandoned",
    icon: PhoneMissed,
    className: "bg-muted text-muted-foreground border-border",
  },
};

function formatSeconds(seconds: number): string {
  if (!seconds || seconds === 0) return "—";
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs}s`;
}

function callerTypeBadge(type: string | null | undefined) {
  if (!type)
    return (
      <Badge variant="outline" className="text-xs text-muted-foreground">
        Unknown
      </Badge>
    );
  return (
    <Badge
      variant="outline"
      className="text-xs capitalize bg-muted text-muted-foreground border-border"
    >
      {type.replace(/_/g, " ")}
    </Badge>
  );
}

function IntakeCardCT({
  r,
  blocker,
  hasTranscript,
  hasRecording,
}: {
  r: any;
  blocker: string | null;
  hasTranscript: boolean;
  hasRecording: boolean;
}) {
  const [showTx, setShowTx] = useState(false);
  return (
    <div className="bg-muted/40 rounded-lg border text-sm overflow-hidden">
      <div className="flex items-start justify-between p-3 gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium">
              {r.callerName ?? "Unknown"}
              {r.callerOrg ? ` · ${r.callerOrg}` : ""}
            </span>
            {r.whipClaimNumber && (
              <span className="text-xs bg-accent text-accent-foreground border border-border rounded px-1.5 py-0.5">
                Claim: {r.whipClaimNumber}
              </span>
            )}
            {r.source && (
              <span className="text-xs bg-muted text-muted-foreground border border-border rounded px-1.5 py-0.5 capitalize">
                {r.source === "voicemail"
                  ? "Voicemail"
                  : r.source === "live_call"
                    ? "Live Call"
                    : r.source}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {new Date(r.createdAt).toLocaleString()}
            {r.handlerName ? ` · Handler: ${r.handlerName}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <Badge
            variant="outline"
            className="bg-muted text-muted-foreground border-border"
          >
            {r.status}
          </Badge>
          {r.whipClaimNumber && (
            <a
              href={`https://snapsheetvice.com/claims?search=${encodeURIComponent(r.whipClaimNumber)}`}
              target="_blank"
              rel="noopener noreferrer"
              className={`${performanceFocus} text-xs underline underline-offset-4 flex items-center gap-0.5`}
              onClick={e => e.stopPropagation()}
              title="Search in Snapsheet (login required)"
            >
              Snapsheet <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>
      {r.message && (
        <div className="px-3 pb-2">
          <div className="flex items-start gap-1.5 bg-background/70 rounded p-2 border border-border/50">
            <MessageSquare className="h-3.5 w-3.5 text-muted-foreground mt-0.5 flex-shrink-0" />
            <div className="min-w-0 break-words">
              <p className="text-xs font-medium mb-0.5">Stored call purpose</p>
              <p className="text-xs text-foreground leading-relaxed">
                {r.message}
              </p>
            </div>
          </div>
        </div>
      )}
      {blocker && (
        <div className="px-3 pb-2">
          <div className="flex items-center gap-1.5 bg-muted text-muted-foreground rounded p-2 border border-border">
            <HelpCircle className="h-3.5 w-3.5 flex-shrink-0" />
            <p className="text-xs">
              <span className="font-medium">
                Possible follow-up topic (keyword match):
              </span>{" "}
              {blocker}. Not a verified resolution blocker.
            </p>
          </div>
        </div>
      )}
      <div className="px-3 pb-3 flex flex-wrap items-center gap-3">
        {hasRecording && (
          <a
            href={r.aircallRecordingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`${performanceFocus} inline-flex min-h-8 items-center gap-1 text-xs underline underline-offset-4`}
            onClick={e => e.stopPropagation()}
          >
            <Mic className="h-3 w-3" /> Listen to recording
          </a>
        )}
        {hasTranscript && (
          <button
            className={`${performanceFocus} inline-flex min-h-8 items-center gap-1 text-xs text-muted-foreground hover:text-foreground`}
            aria-expanded={showTx}
            onClick={() => setShowTx(v => !v)}
          >
            <FileText className="h-3 w-3" />
            {showTx ? "Hide transcript" : "View full transcript"}
            {showTx ? (
              <ChevronUp className="h-3 w-3" />
            ) : (
              <ChevronDown className="h-3 w-3" />
            )}
          </button>
        )}
      </div>
      {showTx && hasTranscript && (
        <div className="border-t px-3 py-3 bg-background/50">
          <p className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1">
            <FileText className="h-3 w-3" /> Voicemail Transcript
          </p>
          <p className="text-xs text-foreground leading-relaxed whitespace-pre-wrap break-words font-mono bg-muted/40 rounded p-2">
            {r.rawTranscript}
          </p>
        </div>
      )}
    </div>
  );
}

function CallerHistoryDrawer({
  phone,
  onClose,
}: {
  phone: string;
  onClose: () => void;
}) {
  const query = trpc.calls.callerHistory.useQuery({ phone });
  const { isLoading } = query;
  const data = query.error ? undefined : query.data;
  const profile = data?.profile;
  const intakes = data?.intakeRecords ?? [];
  const calls = data?.calls ?? [];

  const answered = calls.filter(c => c.status === "answered").length;
  const missed = calls.filter(c => c.status === "missed").length;
  const voicemail = calls.filter(c => c.status === "voicemail").length;

  const callerType = profile?.callerType ?? intakes[0]?.callerType ?? null;
  const ivrEligible =
    callerType &&
    ["carrier", "law_office", "medical_provider"].includes(callerType);

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto !p-0">
        <DialogHeader className="sr-only">
          <DialogTitle>Caller history</DialogTitle>
          <DialogDescription>
            Captured caller history, intake records, recordings and transcripts.
            Call dates use your local timezone.
          </DialogDescription>
        </DialogHeader>
        {/* Header */}
        <div className="flex items-center justify-between p-4 pr-12 border-b bg-background">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-semibold text-base">
                {intakes[0]?.callerName ?? profile?.name ?? "Unknown Caller"}
              </h2>
              {callerTypeBadge(callerType)}
              {ivrEligible && (
                <span className="inline-flex items-center gap-1 text-xs text-accent-foreground bg-accent border border-border rounded px-1.5 py-0.5">
                  <CheckCircle2 className="h-3 w-3" /> IVR Eligible
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 font-mono">
              {phone}
            </p>
            {(intakes[0]?.callerOrg || profile?.org) && (
              <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                <Building2 className="h-3 w-3" />
                {intakes[0]?.callerOrg ?? profile?.org}
              </p>
            )}
          </div>
        </div>

        {query.error ? (
          <div className="p-4 text-sm" role="alert">
            <p>Caller history could not load. Stale details are hidden.</p>
            <Button
              variant="outline"
              className="mt-2"
              onClick={() => query.refetch()}
            >
              Retry caller history
            </Button>
          </div>
        ) : isLoading ? (
          <div className="p-8 text-center text-muted-foreground text-sm">
            Loading…
          </div>
        ) : (
          <div className="p-4 space-y-5">
            {/* Call Stats Summary */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                {
                  label: "Total Calls",
                  value: calls.length,
                  color: "text-foreground",
                },
                {
                  label: "Answered",
                  value: answered,
                  color: "text-foreground",
                },
                { label: "Missed", value: missed, color: "text-foreground" },
                {
                  label: "Voicemail",
                  value: voicemail,
                  color: "text-foreground",
                },
              ].map(({ label, value, color }) => (
                <div
                  key={label}
                  className="bg-muted/40 rounded-lg p-3 text-center"
                >
                  <p className={`text-xl font-bold ${color}`}>{value}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {label}
                  </p>
                </div>
              ))}
            </div>

            {/* IVR Routing Recommendation */}
            {ivrEligible && (
              <div className="bg-accent text-accent-foreground border border-border rounded-lg p-3 flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 mt-0.5 flex-shrink-0" />
                <div className="text-sm">
                  <p className="font-medium">
                    Caller category supports IVR intake
                  </p>
                  <p className="text-xs mt-0.5 leading-5">
                    This {(callerType ?? "").replace(/_/g, " ")} has{" "}
                    {calls.length} captured calls. IVR Option 1 supports intake
                    submission; no reduction in call demand is inferred here.
                  </p>
                </div>
              </div>
            )}

            {/* Repeat caller warning */}
            {calls.length >= 3 && !ivrEligible && (
              <div className="bg-muted text-muted-foreground border border-border rounded-lg p-3 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                <div className="text-sm">
                  <p className="font-medium">
                    Repeat caller — {calls.length} captured calls
                  </p>
                  <p className="text-xs mt-0.5 leading-5">
                    Review the stored history before deciding on follow-up. Call
                    frequency alone does not establish unresolved issues or
                    their cause.
                  </p>
                </div>
              </div>
            )}

            {/* Intake Records with full transcript */}
            {intakes.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                  Voicemails & Intake Records ({intakes.length})
                </h3>
                <div className="space-y-2">
                  {intakes.map(r => {
                    const hasTranscript = !!(
                      r.rawTranscript && r.rawTranscript.trim().length > 0
                    );
                    const hasRecording = !!r.aircallRecordingUrl;
                    const blockerKeywords = [
                      {
                        pattern:
                          /unable to reach|no answer|not available|voicemail/i,
                        label: "Handler unavailable",
                      },
                      {
                        pattern: /waiting|pending|follow.?up|call back/i,
                        label: "Awaiting callback",
                      },
                      {
                        pattern: /wrong number|wrong department|transfer/i,
                        label: "Misrouted",
                      },
                      {
                        pattern: /missing info|no claim|no file|not found/i,
                        label: "Missing claim info",
                      },
                    ];
                    const blocker =
                      blockerKeywords.find(b =>
                        b.pattern.test(`${r.message ?? ""} ${r.notes ?? ""}`)
                      )?.label ?? null;
                    return (
                      <IntakeCardCT
                        key={String(r.id)}
                        r={r}
                        blocker={blocker}
                        hasTranscript={hasTranscript}
                        hasRecording={hasRecording}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {/* No intake records note */}
            {intakes.length === 0 && calls.length > 0 && (
              <div className="bg-muted/30 rounded-lg p-3 flex items-start gap-2 text-sm">
                <Info className="h-4 w-4 text-muted-foreground mt-0.5 flex-shrink-0" />
                <p className="text-muted-foreground text-xs">
                  No linked voicemail intake records were found for this number.
                  This does not prove that no message was left or that every
                  call has complete intake evidence.
                </p>
              </div>
            )}

            {/* All Calls */}
            <div>
              <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                Call History ({calls.length})
              </h3>
              <div className="space-y-1.5">
                {calls.map(c => (
                  <div
                    key={String(c.id)}
                    className="flex flex-wrap items-center justify-between gap-2 bg-muted/30 rounded px-3 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="capitalize text-muted-foreground">
                        {c.status}
                      </span>
                      {c.agentName && (
                        <span className="text-foreground font-medium">
                          · {c.agentName}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-muted-foreground">
                      {c.durationSeconds ? (
                        <span>{formatSeconds(c.durationSeconds)}</span>
                      ) : null}
                      <span>
                        {format(new Date(c.startedAt), "MMM d, h:mm a")}
                      </span>
                      {c.voicemailUrl && (
                        <a
                          href={c.voicemailUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Listen to call voicemail"
                          className={`${performanceFocus} inline-flex min-h-8 min-w-8 items-center justify-center`}
                          onClick={e => e.stopPropagation()}
                        >
                          <Voicemail className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                ))}
                {calls.length === 0 && (
                  <p className="text-xs text-muted-foreground py-2">
                    No call records found.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CallQualityDetail({
  evaluationId,
  onClose,
}: {
  evaluationId: number | null;
  onClose: () => void;
}) {
  const { data, isLoading, error, refetch } =
    trpc.claimsQa.callQualityDetail.useQuery(
      { evaluationId: evaluationId ?? 0 },
      { enabled: evaluationId !== null }
    );
  const evaluation = (error ? undefined : data?.evaluation) as any;
  const legacy = evaluation?.legacy_payload
    ? (() => {
        try {
          return JSON.parse(evaluation.legacy_payload);
        } catch {
          return null;
        }
      })()
    : null;
  return (
    <Dialog
      open={evaluationId !== null}
      onOpenChange={open => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-3xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Preserved AI Call Quality detail</DialogTitle>
          <DialogDescription>
            Migrated from Weekly QA without changing the source data.
            Call-quality records are not claim-level audits; new Claims QA
            evaluations are leader-reviewed and manually released.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <div role="alert" className="py-4 text-sm">
            <p>Call-quality detail could not load.</p>
            <Button
              variant="outline"
              className="mt-2"
              onClick={() => refetch()}
            >
              Retry detail
            </Button>
          </div>
        ) : isLoading ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Loading call-quality detail…
          </p>
        ) : !evaluation ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Record unavailable.
          </p>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {Object.entries(legacy?.dimensions ?? {}).map(
                ([label, score]) => (
                  <div
                    key={label}
                    className="rounded-lg bg-muted/40 p-3 text-center"
                  >
                    <p className="text-xl font-bold">{String(score ?? "—")}</p>
                    <p className="mt-1 text-xs capitalize text-muted-foreground">
                      {label.replace(/([A-Z])/g, " $1")}
                    </p>
                  </div>
                )
              )}
            </div>
            {legacy?.strengths && (
              <section className="rounded-lg border border-border bg-accent p-4 text-accent-foreground">
                <h3 className="font-semibold">Strengths</h3>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">
                  {legacy.strengths}
                </p>
              </section>
            )}
            {legacy?.improvements && (
              <section className="rounded-lg border border-border bg-muted p-4 text-muted-foreground">
                <h3 className="font-semibold">Improvement opportunities</h3>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">
                  {legacy.improvements}
                </p>
              </section>
            )}
            {legacy?.managerComments && (
              <section className="rounded-lg border border-primary/20 bg-primary/[0.03] p-4">
                <h3 className="font-semibold text-primary">
                  Supervisor coaching note
                </h3>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">
                  {legacy.managerComments}
                </p>
              </section>
            )}
            <div className="text-xs text-muted-foreground">
              Source:{" "}
              {legacy?.submittedBy ??
                evaluation.auditor_name ??
                "Legacy Weekly QA"}{" "}
              · Week of{" "}
              {evaluation.period_start
                ? format(new Date(evaluation.period_start), "MMM d, yyyy")
                : "—"}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function CallTracking() {
  const { user } = useAuth();
  const { impersonating } = useImpersonation();
  return (
    <ScopedCallTracking
      key={`${user?.id ?? "signed-out"}:${user?.role ?? "none"}:${user?.handlerProfileId ?? "unlinked"}:${impersonating?.id ?? "native"}`}
    />
  );
}

function ScopedCallTracking() {
  const { user } = useAuth();
  const { impersonating } = useImpersonation();
  const leadership = user?.role === "admin" && !impersonating;
  const scopeHandlerId =
    impersonating?.id ??
    (user?.role !== "admin"
      ? (user?.handlerProfileId ?? undefined)
      : undefined);
  const [statusFilter, setStatusFilter] = useState("all");
  const [agentFilter, setAgentFilter] = useState("all");
  const [page, setPage] = useState(0);
  const [selectedPhone, setSelectedPhone] = useState<string | null>(() =>
    leadership
      ? new URLSearchParams(window.location.search).get("caller")
      : null
  );
  const [selectedCallQuality, setSelectedCallQuality] = useState<number | null>(
    null
  );
  const utils = trpc.useUtils();
  useEffect(() => {
    setSelectedCallQuality(null);
    setPage(0);
    void utils.claimsQa.list.invalidate();
    void utils.calls.invalidate();
  }, [impersonating?.id, utils]);

  const {
    data,
    isLoading,
    error: historyError,
    refetch: refetchHistory,
  } = trpc.calls.list.useQuery(
    {
      status: statusFilter === "all" ? undefined : statusFilter,
      agentName: agentFilter === "all" ? undefined : agentFilter,
      claimsRosterOnly: true,
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
    },
    { enabled: leadership }
  );

  const totalPages = Math.ceil((data?.total ?? 0) / PAGE_SIZE);
  const qualityQuery = trpc.claimsQa.list.useQuery(
    {
      role: "Call Quality",
      limit: 300,
      ...(scopeHandlerId ? { handlerId: scopeHandlerId } : {}),
    },
    { enabled: leadership || !!scopeHandlerId }
  );
  const callQuality =
    qualityQuery.error || (!leadership && !scopeHandlerId)
      ? undefined
      : qualityQuery.data;

  return (
    <WhipLayout>
      {leadership && selectedPhone && (
        <CallerHistoryDrawer
          phone={selectedPhone}
          onClose={() => setSelectedPhone(null)}
        />
      )}
      <CallQualityDetail
        evaluationId={selectedCallQuality}
        onClose={() => setSelectedCallQuality(null)}
      />
      <ResourcePageFrame
        title="Call Performance"
        description="Inbound performance, equal-time progress, team trends and the records behind callback demand. Call Quality stays preserved and separate from claim-file Claims QA."
        icon={PhoneCall}
        backHref="/"
        backLabel="Home"
        className="!px-3 sm:!px-6"
        actions={
          <>
            <a
              href="#preserved-call-quality"
              className={`${performanceFocus} inline-flex min-h-9 items-center rounded-md border border-border px-3 text-xs font-medium`}
            >
              Preserved Call Quality
            </a>
            {leadership && (
              <a
                href="#call-history"
                className={`${performanceFocus} inline-flex min-h-9 items-center rounded-md border border-border px-3 text-xs font-medium`}
              >
                Call history
              </a>
            )}
            <a
              href={CLAIMS_PULSE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={`${performanceFocus} inline-flex min-h-9 items-center gap-1.5 rounded-md bg-accent px-3 text-xs font-medium text-accent-foreground`}
            >
              Compare in Claims Pulse{" "}
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </>
        }
      >
        <CallPerformanceBoundary>
          <CallPerformanceOverview
            leadership={leadership}
            scopeHandlerId={scopeHandlerId}
            onCaller={setSelectedPhone}
          />
        </CallPerformanceBoundary>

        <Card
          className="border-border bg-card text-card-foreground"
          id="preserved-call-quality"
        >
          <CardHeader className="flex flex-col items-start justify-between gap-3 space-y-0 sm:flex-row">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ClipboardCheck className="h-4 w-4 text-primary" /> Preserved AI
                Call Quality
              </CardTitle>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                The 165-record legacy Weekly QA archive remains preserved here,
                not regenerated or converted into claim-file Claims QA.
                Visibility follows existing permissions; handlers see only
                released records.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {callQuality
                  ? `${callQuality.length} records visible to this view`
                  : "Visible records loading or unavailable"}{" "}
                · AI scores are historical call reviews, not claim audit
                outcomes.
              </p>
            </div>
            <a
              href="/claims-qa"
              className={`${performanceFocus} min-h-8 text-xs underline underline-offset-4`}
            >
              Open separate Claims QA
            </a>
          </CardHeader>
          <CardContent className="p-0">
            {qualityQuery.error && (
              <div role="alert" className="p-4 text-sm">
                Preserved Call Quality could not load.
                <Button
                  variant="outline"
                  className="ml-2"
                  onClick={() => qualityQuery.refetch()}
                >
                  Retry Call Quality
                </Button>
              </div>
            )}
            {qualityQuery.error ? null : qualityQuery.isLoading ? (
              <p role="status" className="p-5 text-sm text-muted-foreground">
                Loading preserved Call Quality…
              </p>
            ) : !callQuality?.length ? (
              <p className="p-5 text-sm text-muted-foreground">
                No visible call-quality records. Handler views show only
                released records.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-y bg-muted/30 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3">Handler</th>
                      <th className="px-4 py-3">Week</th>
                      <th className="px-4 py-3">AI score</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {(callQuality as any[]).map(record => {
                      let payload: any = null;
                      try {
                        payload = record.legacy_payload
                          ? JSON.parse(record.legacy_payload)
                          : null;
                      } catch {
                        payload = null;
                      }
                      return (
                        <tr key={record.id} className="hover:bg-muted/30">
                          <td className="px-4 py-3 font-medium">
                            {record.handler_name}
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">
                            {record.period_start
                              ? format(
                                  new Date(record.period_start),
                                  "MMM d, yyyy"
                                )
                              : "—"}
                          </td>
                          <td className="px-4 py-3">
                            {payload?.dimensions?.overall ?? "—"}
                            <span className="ml-1 text-xs text-muted-foreground">
                              / 10
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant="outline">
                              {record.status.replaceAll("_", " ")}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setSelectedCallQuality(record.id)}
                            >
                              View full detail
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {leadership && (
          <section
            id="call-history"
            className="min-w-0 space-y-3"
            aria-label="Detailed call history"
          >
            <div>
              <h2 className="text-base font-semibold">Detailed call history</h2>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Roster-only captured history · all dates, independent of the
                performance window. Retains status/handler filters, caller
                records, recordings and full transcripts. Call timestamps below
                use your local timezone.
              </p>
            </div>
            {/* Filters */}
            <div className="flex flex-wrap gap-3">
              <Select
                value={statusFilter}
                onValueChange={v => {
                  setStatusFilter(v);
                  setPage(0);
                }}
              >
                <SelectTrigger
                  className="w-full sm:w-40"
                  aria-label="History status"
                >
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="answered">Answered</SelectItem>
                  <SelectItem value="missed">Missed</SelectItem>
                  <SelectItem value="voicemail">Voicemail</SelectItem>
                  <SelectItem value="abandoned">Abandoned</SelectItem>
                  <SelectItem value="transferred">Transferred</SelectItem>
                </SelectContent>
              </Select>
              <Select
                value={agentFilter}
                onValueChange={v => {
                  setAgentFilter(v);
                  setPage(0);
                }}
              >
                <SelectTrigger
                  className="w-full sm:w-52"
                  aria-label="History handler"
                >
                  <SelectValue placeholder="Agent" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Agents</SelectItem>
                  {CLAIMS_AGENT_OPTIONS.map(a => (
                    <SelectItem key={a} value={a}>
                      {a}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="text-sm text-muted-foreground self-center ml-auto">
                {historyError
                  ? "Count unavailable"
                  : data
                    ? `${data.total} calls`
                    : "Loading call count…"}{" "}
                ·{" "}
                <span className="text-xs">
                  Open a caller to view their history
                </span>
              </div>
            </div>

            {/* Call log table */}
            <Card>
              <CardContent className="p-0">
                {historyError ? (
                  <div className="p-4 text-sm" role="alert">
                    <p>
                      Call history could not load. Stale records are hidden.
                    </p>
                    <Button
                      variant="outline"
                      className="mt-2"
                      onClick={() => refetchHistory()}
                    >
                      Retry call history
                    </Button>
                  </div>
                ) : isLoading ? (
                  <div className="divide-y">
                    {Array.from({ length: 8 }).map((_, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-4 px-4 py-3"
                      >
                        <div className="w-8 h-8 rounded-full bg-muted animate-pulse flex-shrink-0" />
                        <div className="flex-1 space-y-1.5">
                          <div className="h-3.5 w-32 bg-muted rounded animate-pulse" />
                          <div className="h-3 w-20 bg-muted rounded animate-pulse" />
                        </div>
                        <div className="h-5 w-16 bg-muted rounded animate-pulse" />
                        <div className="h-3.5 w-20 bg-muted rounded animate-pulse" />
                        <div className="h-3.5 w-14 bg-muted rounded animate-pulse" />
                        <div className="h-3.5 w-28 bg-muted rounded animate-pulse" />
                      </div>
                    ))}
                  </div>
                ) : data?.calls.length === 0 ? (
                  <div className="p-12 text-center">
                    <PhoneIncoming className="w-10 h-10 text-muted-foreground/30 mx-auto mb-3" />
                    <p className="text-muted-foreground text-sm">
                      No calls found.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="sticky top-0 z-10">
                          <tr className="border-b bg-background/95 backdrop-blur-sm">
                            <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">
                              Caller
                            </th>
                            <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">
                              Status
                            </th>
                            <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">
                              Agent
                            </th>
                            <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">
                              Duration
                            </th>
                            <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">
                              Date &amp; Time
                            </th>
                            <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">
                              Type
                            </th>
                            <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">
                              Intake
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {data?.calls.map(call => {
                            const statusCfg =
                              STATUS_CONFIG[call.status] ??
                              STATUS_CONFIG.missed;
                            const StatusIcon = statusCfg.icon;
                            const hasPhone = !!call.callerPhone;
                            return (
                              <tr
                                key={String(call.id)}
                                className={`hover:bg-muted/20 transition-colors ${hasPhone ? "cursor-pointer" : ""}`}
                                onClick={() =>
                                  hasPhone &&
                                  setSelectedPhone(call.callerPhone!)
                                }
                              >
                                <td className="px-4 py-3">
                                  <div>
                                    <div className="font-medium text-foreground">
                                      {hasPhone ? (
                                        <button
                                          type="button"
                                          className={`${performanceFocus} text-left underline underline-offset-4`}
                                          onClick={event => {
                                            event.stopPropagation();
                                            setSelectedPhone(call.callerPhone!);
                                          }}
                                          aria-label={`Open caller history for ${call.callerName || call.callerPhone}`}
                                        >
                                          {call.callerName || call.callerPhone}
                                        </button>
                                      ) : (
                                        call.callerName || "Unknown"
                                      )}
                                    </div>
                                    {call.callerPhone && call.callerName && (
                                      <div className="text-xs text-muted-foreground font-mono">
                                        {call.callerPhone}
                                      </div>
                                    )}
                                  </div>
                                </td>
                                <td className="px-4 py-3">
                                  <Badge
                                    variant="outline"
                                    className={`text-xs gap-1 ${statusCfg.className}`}
                                  >
                                    <StatusIcon className="w-3 h-3" />
                                    {statusCfg.label}
                                  </Badge>
                                </td>
                                <td className="px-4 py-3 text-sm text-muted-foreground">
                                  {call.agentName || "—"}
                                </td>
                                <td className="px-4 py-3 text-sm text-muted-foreground">
                                  {formatSeconds(call.durationSeconds ?? 0)}
                                </td>
                                <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                                  {format(
                                    new Date(call.startedAt),
                                    "MMM d, h:mm a"
                                  )}
                                </td>
                                <td className="px-4 py-3">
                                  {(call as { callerType?: string | null })
                                    .callerType ? (
                                    callerTypeBadge(
                                      (call as { callerType?: string | null })
                                        .callerType
                                    )
                                  ) : (
                                    <span className="text-xs text-muted-foreground">
                                      —
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3">
                                  {call.hasIntakeRecord ? (
                                    <Badge
                                      variant="outline"
                                      className="text-xs bg-accent text-accent-foreground border-border"
                                    >
                                      ✓ Intake
                                    </Badge>
                                  ) : (
                                    <span className="text-xs text-muted-foreground">
                                      —
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Pagination */}
                    {totalPages > 1 && (
                      <div className="flex items-center justify-between px-4 py-3 border-t">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setPage(p => Math.max(0, p - 1))}
                          disabled={page === 0}
                          className="gap-1"
                        >
                          <ChevronLeft className="w-4 h-4" /> Prev
                        </Button>
                        <span className="text-xs text-muted-foreground">
                          Page {page + 1} of {totalPages}
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            setPage(p => Math.min(totalPages - 1, p + 1))
                          }
                          disabled={page >= totalPages - 1}
                          className="gap-1"
                        >
                          Next <ChevronRight className="w-4 h-4" />
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          </section>
        )}
      </ResourcePageFrame>
    </WhipLayout>
  );
}
