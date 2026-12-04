import { LOSS_INTAKE_DISPATCH_RETIRED } from "@shared/lossIntakeLifecycle";
import WhipLayout from "@/components/WhipLayout";
import ResourcePageFrame from "@/components/ResourcePageFrame";
import { trpc } from "@/lib/trpc";
import {
  DispatchQaClaim,
  LossIntakeQaDashboard,
} from "@/components/LossIntakeQaDashboard";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock3,
  ExternalLink,
  LayoutDashboard,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  ShieldAlert,
  UserCheck,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { hashKey } from "@tanstack/react-query";
import LossIntakeProcessorsView from "./LossIntakeProcessorsView";
import {
  PROCESSOR_HANDLER_IDS,
  PROCESSOR_HANDLER_NAMES,
  PROCESSOR_REFRESH_MS,
} from "@shared/lossIntakeProcessors";
import {
  DEFAULT_INTAKE_FILTERS,
  INTAKE_REPS,
  channelLabel,
  filterIntake,
  focusClass,
  formatDate,
  formatMinutes,
  intakeEvidence,
  personalIntake,
  priorityFor,
  safeSlackLink,
  stageFor,
  stageLabel,
  type IntakeFilters,
  type SharedClaim,
} from "@/lib/lossIntakeView";

const DISPATCH_PRIORITY_COPY =
  "confirmed in-office arrivals, today’s inspections, past-SLA no-statement items, then oldest";
const SCHEDULE_COPY = "Market tabs only document inspection scheduling";
const ARRIVAL_COPY =
  "Slack store-operations posts or branch photos establish an in-office arrival";

type Selection = { scope: string; kind: "intake"; id: number };
type DispatchTab = "intake" | "processors";
function viewerScope(
  user: { id: number; role: string; handlerProfileId?: number | null } | null,
  preview: boolean,
  previewId?: number
) {
  return JSON.stringify([
    user?.id ?? null,
    user?.role ?? null,
    preview ? (previewId ?? null) : (user?.handlerProfileId ?? null),
    preview,
  ]);
}
function rememberedTab(scope: string): DispatchTab {
  try {
    return window.sessionStorage.getItem(
      `loss-intake-dispatch:view:${scope}`
    ) === "processors"
      ? "processors"
      : "intake";
  } catch {
    return "intake";
  }
}
function Metric({
  label,
  value,
  detail,
  icon: Icon,
}: {
  label: string;
  value: string;
  detail: string;
  icon: typeof Clock3;
}) {
  return (
    <Card>
      <CardContent className="flex items-start justify-between gap-3 p-4">
        <div>
          <p className="text-xs font-semibold text-muted-foreground">{label}</p>
          <p className="mt-2 text-2xl font-bold">{value}</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {detail}
          </p>
        </div>
        <span className="rounded-xl bg-accent p-2.5 text-accent-foreground">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
      </CardContent>
    </Card>
  );
}
function QueryIssue({
  title,
  message,
  stale,
  busy,
  onRetry,
}: {
  title: string;
  message: string;
  stale?: boolean;
  busy: boolean;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-destructive bg-background p-4 text-foreground"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
        <div>
          <h3 className="font-semibold">{title}</h3>
          <p className="mt-1 break-words text-sm">{message}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {stale
              ? "Previously loaded records remain visible and may be stale. Refresh before acting."
              : "Counts and empty-queue conclusions are unavailable until this request succeeds."}
          </p>
          <Button
            variant="outline"
            className="mt-3"
            onClick={onRetry}
            disabled={busy}
          >
            Retry{" "}
            {title === "Intake records could not be loaded"
              ? "Intake records"
              : "source health"}
          </Button>
        </div>
      </div>
    </div>
  );
}
function SourceHealth() {
  const health = trpc.lossIntake.syncHealth.useQuery(undefined, {
    retry: false,
    refetchInterval: 30_000,
  });
  const tracker = trpc.lossIntake.claimsTrackerStatus.useQuery(undefined, {
    retry: false,
    refetchInterval: 60_000,
  });
  return (
    <details className="rounded-xl border border-border bg-card text-card-foreground">
      <summary
        className={`cursor-pointer px-4 py-3 text-sm font-semibold ${focusClass}`}
      >
        Native-admin source health
      </summary>
      <div className="space-y-3 border-t p-4 text-sm">
        {health.isLoading ? (
          <p role="status">Loading stored source health…</p>
        ) : health.error ? (
          <QueryIssue
            title="Source health could not be loaded"
            message={health.error.message}
            busy={health.isFetching}
            onRetry={() => void health.refetch()}
          />
        ) : health.data ? (
          <>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">
                  Last successful sync (Eastern)
                </dt>
                <dd className="mt-1 font-medium">
                  {formatDate(health.data.settings.lastSuccessfulSyncAt)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Latest recorded run</dt>
                <dd className="mt-1 font-medium">
                  {health.data.latestRun?.status ?? "No recorded run"}
                </dd>
              </div>
            </dl>
            {health.data.settings.lastSyncError && (
              <p
                role="alert"
                className="break-words rounded-lg border border-destructive p-3"
              >
                Source attention: {health.data.settings.lastSyncError}. The
                queue is stored source data, not a successful refresh.
              </p>
            )}
            <p className="text-muted-foreground">
              Existing Intake delivery:{" "}
              {health.data.settings.intakeSlackPublishingEnabled
                ? "enabled"
                : "disabled"}
              ; destination{" "}
              {health.data.settings.intakeSlackDestinationChannelId
                ? "configured"
                : "not configured"}
              . No delivery or schedule is changed by this page.
            </p>
          </>
        ) : (
          <p>No source-health result returned.</p>
        )}
        {tracker.isLoading ? (
          <p role="status">Checking existing Tracker status…</p>
        ) : tracker.error ? (
          <div role="alert">
            <p>Tracker status unavailable: {tracker.error.message}</p>
            <Button
              className="mt-2"
              size="sm"
              variant="outline"
              onClick={() => void tracker.refetch()}
            >
              Retry Tracker status
            </Button>
          </div>
        ) : (
          <p className="text-muted-foreground">
            {tracker.data?.connected
              ? `Existing read-only Tracker index: ${tracker.data.filedVinCount} VIN keys. This is source health, not a processor eligibility count.`
              : (tracker.data?.warning ??
                "Tracker connection status unavailable.")}
          </p>
        )}
      </div>
    </details>
  );
}

/** Old links are intentionally inert: do not mount either retired queue or its pollers. */
export default function LossIntakeDispatch() {
  if (LOSS_INTAKE_DISPATCH_RETIRED) return <RetiredLossIntakeDispatch />;
  return <RetainedLossIntakeDispatch />;
}

function RetiredLossIntakeDispatch() {
  const { user } = useAuth();
  const { isImpersonating, impersonating } = useImpersonation();
  const homeHref = user?.role === "admin" && !isImpersonating && !impersonating ? "/" : "/my-dashboard";
  return (
    <WhipLayout>
      <ResourcePageFrame title="Loss Intake Dispatch is retired" description="This workspace is no longer active." backHref={homeHref} backLabel="Home">
        <section aria-label="Loss Intake Dispatch retirement" className="rounded-2xl border border-border bg-card p-5 text-card-foreground">
          <p className="text-sm leading-6">Loss Intake Dispatch has been retired. Its queues, source refreshes and Slack digest are no longer running. Existing history has been retained; no customer records were deleted.</p>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">Ordinary IVR Intake, call routing and callbacks are unchanged, including the four Eastern business-hour callback SLA.</p>
        </section>
      </ResourcePageFrame>
    </WhipLayout>
  );
}

/** Retained implementation and synthetic regression fixtures; unreachable in production. */
function RetainedLossIntakeDispatch() {
  const { user } = useAuth();
  const { impersonating, isImpersonating } = useImpersonation();
  // Remount observers, details, drafts and filters on every viewer-scope change.
  // Neither a remembered tab nor a disabled query's cached data grants access.
  const scope = viewerScope(
    user,
    Boolean(isImpersonating || impersonating),
    impersonating?.id
  );
  return <LossIntakeDispatchScope key={scope} />;
}

function LossIntakeDispatchScope() {
  const { user, loading: authLoading, error: authError } = useAuth();
  const { impersonating, isImpersonating: previewFlag } = useImpersonation();
  const isImpersonating = Boolean(previewFlag || impersonating);
  const identityReady = Boolean(user) && !authLoading && !authError;
  const nativeAdmin =
    identityReady && user?.role === "admin" && !isImpersonating;
  const validPreview =
    user?.role === "admin" && isImpersonating && Boolean(impersonating);
  const effectiveHandlerId = isImpersonating
    ? (impersonating?.id ?? null)
    : (user?.handlerProfileId ?? null);
  const effectiveHandlerName = isImpersonating
    ? (impersonating?.name ?? "Representative")
    : effectiveHandlerId
      ? (INTAKE_REPS.get(effectiveHandlerId) ??
        PROCESSOR_HANDLER_NAMES[effectiveHandlerId] ??
        user?.name ??
        "Representative")
      : (user?.name ?? "Representative");
  const intakePermitted =
    identityReady &&
    (nativeAdmin ||
      ((!isImpersonating || validPreview) &&
        effectiveHandlerId !== null &&
        INTAKE_REPS.has(effectiveHandlerId)));
  const processorPermitted =
    identityReady &&
    (nativeAdmin ||
      ((!isImpersonating || validPreview) &&
        (PROCESSOR_HANDLER_IDS as readonly number[]).includes(
          effectiveHandlerId ?? 0
        )));
  const permitted = intakePermitted || processorPermitted;
  const canClaim =
    intakePermitted &&
    !isImpersonating &&
    effectiveHandlerId !== null &&
    INTAKE_REPS.has(effectiveHandlerId);
  const scopeKey = viewerScope(user, isImpersonating, impersonating?.id);
  const currentView = nativeAdmin ? "Team" : effectiveHandlerName;
  const [activeTab, setActiveTab] = useState<DispatchTab>(() =>
    rememberedTab(scopeKey)
  );
  const changeTab = (value: string) => {
    if (value !== "intake" && value !== "processors") return;
    setActiveTab(value);
    setSelection(null);
    try {
      window.sessionStorage.setItem(
        `loss-intake-dispatch:view:${scopeKey}`,
        value
      );
    } catch {
      /* Storage is optional, never an access signal. */
    }
  };
  const [filterState, setFilterState] = useState<{
    scope: string;
    value: IntakeFilters;
  }>({ scope: scopeKey, value: DEFAULT_INTAKE_FILTERS });
  const filters =
    filterState.scope === scopeKey ? filterState.value : DEFAULT_INTAKE_FILTERS;
  const setFilter = (patch: Partial<IntakeFilters>) =>
    setFilterState({ scope: scopeKey, value: { ...filters, ...patch } });
  const resetFilters = () =>
    setFilterState({ scope: scopeKey, value: { ...DEFAULT_INTAKE_FILTERS } });
  const filtersChanged = Object.keys(DEFAULT_INTAKE_FILTERS).some(
    key =>
      filters[key as keyof IntakeFilters] !==
      DEFAULT_INTAKE_FILTERS[key as keyof IntakeFilters]
  );
  const [selection, setSelection] = useState<Selection | null>(null);
  const detailInvoker = useRef<{ scope: string; element: HTMLElement } | null>(
    null
  );
  const rememberInvoker = () => {
    if (document.activeElement instanceof HTMLElement)
      detailInvoker.current = {
        scope: scopeKey,
        element: document.activeElement,
      };
  };
  const [actionFeedback, setActionFeedback] = useState<{
    scope: string;
    message: string;
    error: boolean;
  } | null>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const utils = trpc.useUtils();
  const scopedQueryHash = (key: readonly unknown[]) => hashKey([scopeKey, key]);
  const queue = trpc.lossIntake.workQueue.list.useQuery(undefined, {
    enabled: intakePermitted,
    queryKeyHashFn: scopedQueryHash,
    retry: false,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnMount: "always",
  });
  const processorOptions = {
    queryKeyHashFn: scopedQueryHash,
    retry: false,
    refetchInterval: PROCESSOR_REFRESH_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnMount: "always",
  } as const;
  const processorAccess = trpc.lossIntakeProcessors.access.useQuery(undefined, {
    ...processorOptions,
    enabled: processorPermitted,
  });
  const expectedProcessorKey =
    nativeAdmin &&
    !(PROCESSOR_HANDLER_IDS as readonly number[]).includes(
      effectiveHandlerId ?? 0
    )
      ? `user:${user?.id}`
      : `handler:${effectiveHandlerId}`;
  const processorAccessConfirmed =
    processorPermitted &&
    processorAccess.isFetchedAfterMount &&
    !processorAccess.error &&
    processorAccess.data?.canRead === true &&
    processorAccess.data.preview === isImpersonating &&
    processorAccess.data.actorKey === expectedProcessorKey;
  // count has no identity envelope: require a new result on this scope-mounted observer,
  // in addition to fresh, matching server access. Cached team/preview counts stay hidden.
  const processorCount = trpc.lossIntakeProcessors.count.useQuery(undefined, {
    ...processorOptions,
    enabled: processorAccessConfirmed,
  });
  // This endpoint returns all reps, so it is intentionally never enabled in handler/preview scope.
  const dailyMetrics = trpc.lossIntake.workQueue.dailyMetrics.useQuery(
    undefined,
    {
      enabled: nativeAdmin,
      queryKeyHashFn: scopedQueryHash,
      retry: false,
      refetchInterval: 30_000,
      refetchOnMount: "always",
    }
  );
  const feedback = (message: string, error = false) => {
    setActionFeedback({ scope: scopeKey, message, error });
    error ? toast.error(message) : toast.success(message);
  };
  const claimItem = trpc.lossIntake.workQueue.claim.useMutation({
    onSuccess: () => {
      void utils.lossIntake.workQueue.list.invalidate();
      feedback(
        "Intake item claimed. Waiting for the refreshed queue to confirm ownership."
      );
    },
    onError: error => feedback(error.message, true),
  });
  const releaseItem = trpc.lossIntake.workQueue.release.useMutation({
    onSuccess: () => {
      void utils.lossIntake.workQueue.list.invalidate();
      feedback("Release saved. Waiting for the refreshed shared queue.");
    },
    onError: error => feedback(error.message, true),
  });
  const claims = useMemo(
    () =>
      intakePermitted && queue.isFetchedAfterMount
        ? ((queue.data?.items ?? []) as SharedClaim[])
        : [],
    [queue.data?.items, intakePermitted, queue.isFetchedAfterMount]
  );
  const filteredClaims = useMemo(
    () => filterIntake(claims, filters, effectiveHandlerId, now),
    [claims, filters, effectiveHandlerId, now]
  );
  const briefingClaims = useMemo(
    () => (nativeAdmin ? claims : personalIntake(claims, effectiveHandlerId)),
    [claims, nativeAdmin, effectiveHandlerId]
  );
  const qaClaims: DispatchQaClaim[] = useMemo(
    () =>
      briefingClaims.map(claim => ({
        id: claim.id,
        assignedAgent: claim.claimedByName,
        channelName: claim.sourceChannel,
        completedAt: claim.completedAt,
        contactAttempts: claim.contactAttempts,
        customerId: claim.customerId,
        factsOfLoss: claim.factsOfLoss,
        firstContactAt: claim.firstContactAt,
        firstContactMinutes: claim.firstResponseBusinessMinutes,
        firstResponseBusinessMinutes: claim.firstResponseBusinessMinutes,
        filingState: "unverified",
        hasPhotos: claim.onSiteFlag,
        market: claim.market,
        memberName: claim.memberName,
        onSiteFlag: claim.onSiteFlag,
        inspectionScheduledAt: claim.inspectionScheduledAt,
        postedAt: claim.postedAt,
        preliminaryLiability: claim.preliminaryLiability,
        slaState: claim.slaState,
        slaTargetBusinessMinutes: claim.slaTargetBusinessMinutes,
        slackPermalink: claim.slackPermalink,
        stage: stageFor(claim),
      })),
    [briefingClaims]
  );
  const active = briefingClaims.filter(row => !row.completedAt);
  const inOffice = active.filter(row => row.onSiteFlag && !row.firstContactAt);
  const attention = active.filter(row => row.slaState !== "within_sla");
  const averageValues = active
    .map(row => row.firstResponseBusinessMinutes)
    .filter((value): value is number => value !== null);
  const average = averageValues.length
    ? averageValues.reduce((total, value) => total + value, 0) /
      averageValues.length
    : null;
  const loaded =
    intakePermitted && queue.isFetchedAfterMount && Boolean(queue.data);
  const stale = Boolean(queue.error || queue.isFetching);
  const intakeTabCount = loaded && !queue.error ? String(claims.length) : "—";
  const processorTabCount =
    processorAccessConfirmed &&
    processorCount.isFetchedAfterMount &&
    !processorCount.error &&
    processorCount.data?.available &&
    processorCount.data.counts
      ? String(processorCount.data.counts.total)
      : "—";
  const busy = claimItem.isPending || releaseItem.isPending;
  const canAct = canClaim && loaded && !stale && !busy;
  const selectedClaim =
    intakePermitted &&
    selection?.scope === scopeKey &&
    selection.kind === "intake"
      ? (claims.find(row => row.id === selection.id) ?? null)
      : null;
  const selected = selectedClaim;
  const sourceLink = safeSlackLink(selected?.slackPermalink);
  const openIntake = (id: number) => {
    rememberInvoker();
    setSelection({ scope: scopeKey, kind: "intake", id });
  };
  const claim = (row: SharedClaim) => {
    if (canAct)
      claimItem.mutate({
        claimId: row.id,
        effectiveHandlerId: effectiveHandlerId ?? undefined,
        effectiveHandlerName,
      });
  };
  const release = (row: SharedClaim) => {
    if (canAct)
      releaseItem.mutate({
        claimId: row.id,
        effectiveHandlerId: effectiveHandlerId ?? undefined,
      });
  };
  const rowActions = (row: SharedClaim, inDetail = false) => (
    <div className="flex flex-wrap items-center gap-2">
      {canClaim && !row.completedAt && row.claimedByHandlerId === null && (
        <Button
          size="sm"
          disabled={!canAct}
          onClick={() => claim(row)}
          aria-label={`Claim item for ${row.memberName ?? `record ${row.id}`}`}
        >
          <UserCheck className="mr-1 h-4 w-4" aria-hidden="true" />
          {claimItem.isPending && claimItem.variables?.claimId === row.id
            ? "Claiming…"
            : "Claim item"}
        </Button>
      )}
      {canClaim && row.claimedByHandlerId === effectiveHandlerId && (
        <Button
          size="sm"
          variant="outline"
          disabled={!canAct}
          onClick={() => release(row)}
          aria-label={`Release item for ${row.memberName ?? `record ${row.id}`}`}
        >
          {releaseItem.isPending && releaseItem.variables?.claimId === row.id
            ? "Releasing…"
            : "Release"}
        </Button>
      )}
      {!inDetail && (
        <Button
          size="sm"
          variant="outline"
          onClick={() => openIntake(row.id)}
          aria-label={`Open ${row.memberName ?? `record ${row.id}`} dispatch detail`}
        >
          Details <ArrowRight className="ml-1 h-4 w-4" aria-hidden="true" />
        </Button>
      )}
    </div>
  );

  return (
    <WhipLayout>
      <ResourcePageFrame
        title="Loss Intake Dispatch"
        description="Two separate work queues: shared Intake follow-up for Ana, Bennet, and Carlito; eligible filing work for Processors. Each keeps its own access and ownership."
        icon={LayoutDashboard}
        actions={
          <Badge
            variant="outline"
            className="max-w-full whitespace-normal break-words"
          >
            {currentView} {isImpersonating ? "preview" : "view"}
          </Badge>
        }
      >
        {authLoading ? (
          <div role="status" className="p-5">
            Checking Loss Intake access…
          </div>
        ) : !permitted ? (
          <Card>
            <CardContent className="p-5">
              <h2 className="text-lg font-semibold">
                Loss Intake access is restricted
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                {authError
                  ? "Account access could not be verified. Use the existing sign-in controls and retry."
                  : "Native admins may review both queues. Intake is limited to handlers 4, 6 and 30003; Processors to handlers 3 and 30002. Admin previews must match an authorized handler and are read-only."}
              </p>
            </CardContent>
          </Card>
        ) : (
          <>
            <Tabs value={activeTab} onValueChange={changeTab}>
              <TabsList
                aria-label="Loss Intake work views"
                className="grid h-auto w-full grid-cols-2 p-1 sm:w-fit"
              >
                <TabsTrigger
                  value="intake"
                  className="min-h-10 gap-2 px-4"
                  aria-label={`Intake · ${intakeTabCount === "—" ? "count unavailable" : `${intakeTabCount} open records`}`}
                >
                  Intake <span aria-hidden="true">{intakeTabCount}</span>
                </TabsTrigger>
                <TabsTrigger
                  value="processors"
                  className="min-h-10 gap-2 px-4"
                  aria-label={`Processors · ${processorTabCount === "—" ? "count unavailable" : `${processorTabCount} eligible notices`}`}
                >
                  Processors <span aria-hidden="true">{processorTabCount}</span>
                </TabsTrigger>
              </TabsList>
              <TabsContent value="intake" className="mt-4 space-y-5">
                {!intakePermitted ? (
                  <Card>
                    <CardContent className="space-y-3 p-5">
                      <h2 className="text-lg font-semibold">
                        Intake unavailable in this scope
                      </h2>
                      <p className="text-sm text-muted-foreground">
                        Intake is a separate queue for handlers 4, 6 and 30003
                        and native admins. No Intake records or APIs are loaded
                        for this processor scope.
                      </p>
                      <Button onClick={() => changeTab("processors")}>
                        Open Processors queue
                      </Button>
                    </CardContent>
                  </Card>
                ) : (
                  <>
                    {queue.error && (
                      <QueryIssue
                        title="Intake records could not be loaded"
                        message={queue.error.message}
                        stale={loaded}
                        busy={queue.isFetching}
                        onRetry={() => void queue.refetch()}
                      />
                    )}
                    {queue.isLoading && !loaded ? (
                      <div
                        role="status"
                        className="flex min-h-48 items-center justify-center gap-2 text-sm text-muted-foreground"
                      >
                        <Loader2
                          className="h-4 w-4 animate-spin"
                          aria-hidden="true"
                        />{" "}
                        Loading dispatch records…
                      </div>
                    ) : (
                      loaded && (
                        <>
                          <LossIntakeQaDashboard
                            key={scopeKey}
                            claims={qaClaims}
                            viewerName={currentView}
                            isAdmin={nativeAdmin}
                            onOpenClaim={openIntake}
                          />
                          <section
                            aria-label={
                              nativeAdmin
                                ? "Team open queue counts"
                                : "Personal owned queue counts"
                            }
                            className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
                          >
                            <Metric
                              label={
                                nativeAdmin
                                  ? "Open intake work"
                                  : "My claimed open work"
                              }
                              value={String(active.length)}
                              detail={
                                nativeAdmin
                                  ? "Returned shared queue; open records only"
                                  : "Owned by your handler ID, not team totals"
                              }
                              icon={Users}
                            />
                            <Metric
                              label="In-office awaiting action"
                              value={String(inOffice.length)}
                              detail="Verified arrival; 10-minute attempt target"
                              icon={MapPin}
                            />
                            <Metric
                              label="Response attention"
                              value={String(attention.length)}
                              detail="At-risk or breached stored response windows"
                              icon={ShieldAlert}
                            />
                            <Metric
                              label="Average recorded first action"
                              value={formatMinutes(average)}
                              detail={`Across ${averageValues.length} first actions in this open scope`}
                              icon={Clock3}
                            />
                          </section>
                        </>
                      )
                    )}
                    <section
                      className="space-y-4"
                      aria-labelledby="intake-queue-title"
                    >
                      <div>
                        <h2
                          id="intake-queue-title"
                          className="text-xl font-semibold"
                        >
                          Intake follow-up · shared pull queue
                        </h2>
                        <p className="mt-1 text-sm leading-6 text-muted-foreground">
                          Priority: {DISPATCH_PRIORITY_COPY}. Today’s
                          inspections sort by scheduled time; remaining reports
                          sort oldest first.
                        </p>
                      </div>
                      <details className="rounded-xl border bg-card text-card-foreground">
                        <summary
                          className={`cursor-pointer px-4 py-3 text-sm font-semibold ${focusClass}`}
                        >
                          Dispatch rules and source boundaries
                        </summary>
                        <div className="space-y-2 border-t p-4 text-sm leading-6 text-muted-foreground">
                          <p>
                            {ARRIVAL_COPY} with a 10-minute attempt target.{" "}
                            {SCHEDULE_COPY}; schedules never imply arrival.
                          </p>
                          <p>
                            All other reports use four business hours,
                            Monday–Friday 9 AM–6 PM Eastern. The displayed SLA
                            is stored response evidence, not a newly calculated
                            completion guarantee.
                          </p>
                          <p>
                            Claim an item before working it to avoid duplicate
                            outreach. Completed items leave this API; “All
                            loaded work” is not historical claims data. The
                            returned shared queue is capped at 500 records.
                          </p>
                        </div>
                      </details>
                      <div className="grid gap-3 rounded-xl border bg-card p-4 text-card-foreground sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_auto]">
                        <div className="space-y-1.5 sm:col-span-2 xl:col-span-1">
                          <Label htmlFor="intake-search">
                            Search shared Intake queue
                          </Label>
                          <div className="relative">
                            <Search
                              className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground"
                              aria-hidden="true"
                            />
                            <Input
                              id="intake-search"
                              value={filters.search}
                              onChange={event =>
                                setFilter({ search: event.target.value })
                              }
                              className="pl-9"
                              placeholder="Member, customer, market, VIN, owner…"
                            />
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="intake-channel">Source channel</Label>
                          <select
                            id="intake-channel"
                            value={filters.channel}
                            onChange={event =>
                              setFilter({ channel: event.target.value })
                            }
                            className={`h-10 w-full border border-input bg-background px-2 text-sm text-foreground ${focusClass}`}
                          >
                            <option value="all">All channels</option>
                            <option value="claims">#claims</option>
                            <option value="remote-markets">
                              #claims-remotemarkets
                            </option>
                            <option value="escalations">#escalations</option>
                          </select>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="intake-state">Work state</Label>
                          <select
                            id="intake-state"
                            value={filters.status}
                            onChange={event =>
                              setFilter({ status: event.target.value })
                            }
                            className={`h-10 w-full border border-input bg-background px-2 text-sm text-foreground ${focusClass}`}
                          >
                            <option value="open">Open work</option>
                            <option value="all">All loaded work</option>
                            <option value="awaiting_outreach">
                              Awaiting outreach
                            </option>
                            <option value="outreach_started">
                              Outreach started
                            </option>
                            <option value="contact_attempts">
                              Attempts underway
                            </option>
                          </select>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="intake-owner">Ownership</Label>
                          <select
                            id="intake-owner"
                            value={filters.owner}
                            onChange={event =>
                              setFilter({ owner: event.target.value })
                            }
                            className={`h-10 w-full border border-input bg-background px-2 text-sm text-foreground ${focusClass}`}
                          >
                            <option value="all">
                              Shared queue · all owners
                            </option>
                            <option value="unclaimed">Unclaimed items</option>
                            {effectiveHandlerId !== null &&
                              INTAKE_REPS.has(effectiveHandlerId) && (
                                <option value="mine">My claimed items</option>
                              )}
                          </select>
                        </div>
                        <Button
                          variant="outline"
                          className="self-end"
                          disabled={!filtersChanged}
                          onClick={resetFilters}
                        >
                          Reset Intake filters
                        </Button>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p
                          role="status"
                          className="text-sm text-muted-foreground"
                        >
                          {loaded
                            ? `${filteredClaims.length} of ${claims.length} loaded open records · Dispatch priority`
                            : queue.isLoading
                              ? "Loading Intake count…"
                              : "Intake count unavailable"}
                          {queue.isFetching && loaded
                            ? " · Refreshing stored queue…"
                            : ""}
                        </p>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={queue.isFetching}
                          onClick={() => void queue.refetch()}
                        >
                          <RefreshCw
                            className="mr-2 h-4 w-4"
                            aria-hidden="true"
                          />
                          {queue.isFetching
                            ? "Refreshing queue…"
                            : "Refresh queue"}
                        </Button>
                      </div>
                      {!nativeAdmin && (
                        <p className="rounded-lg border bg-accent p-3 text-sm leading-6 text-accent-foreground">
                          Your briefing above is personal. This operational
                          queue is shared under the existing Intake access gate;
                          other owners remain visible here to prevent duplicate
                          outreach.
                          {isImpersonating
                            ? " View As is read-only; no claim or release actions are available."
                            : ""}
                        </p>
                      )}
                      {nativeAdmin && !canClaim && (
                        <p className="text-sm text-muted-foreground">
                          Native admin review does not impersonate an owner.
                          Only an authorized representative using their real
                          linked account can claim or release work; View As
                          previews are read-only.
                        </p>
                      )}
                      {loaded && stale && (
                        <p
                          role="status"
                          className="text-sm text-muted-foreground"
                        >
                          Claim / release is paused while refreshing or after a
                          load error to avoid acting on stale ownership.
                        </p>
                      )}
                      {actionFeedback?.scope === scopeKey && (
                        <div
                          role={actionFeedback.error ? "alert" : "status"}
                          className={`rounded-xl border p-3 text-sm ${actionFeedback.error ? "border-destructive" : "border-border"}`}
                        >
                          {actionFeedback.message}
                          {actionFeedback.error && (
                            <Button
                              className="ml-2"
                              variant="outline"
                              size="sm"
                              disabled={queue.isFetching}
                              onClick={() => void queue.refetch()}
                            >
                              Refresh ownership
                            </Button>
                          )}
                        </div>
                      )}
                      {loaded &&
                        (filteredClaims.length === 0 ? (
                          <div className="rounded-xl border border-dashed bg-card p-6 text-center text-card-foreground">
                            <Search
                              className="mx-auto mb-3 h-7 w-7"
                              aria-hidden="true"
                            />
                            <h3 className="font-semibold">
                              {claims.length
                                ? "No records match the current Intake filters"
                                : "No open Intake records returned"}
                            </h3>
                            <p className="mt-1 text-sm leading-6 text-muted-foreground">
                              {claims.length
                                ? "Reset search, source, state, and ownership to return to the shared pull queue."
                                : "This is the stored open queue only, not a source-refresh success or a historical claims conclusion."}
                            </p>
                            {filtersChanged && (
                              <Button
                                variant="outline"
                                className="mt-3"
                                onClick={resetFilters}
                              >
                                Reset Intake filters
                              </Button>
                            )}
                          </div>
                        ) : (
                          <>
                            <div className="space-y-3 lg:hidden">
                              {filteredClaims.map(row => (
                                <Card key={row.id}>
                                  <CardContent className="space-y-3 p-4">
                                    <div className="flex flex-wrap gap-2">
                                      <Badge variant="outline">
                                        {priorityFor(row, now).label}
                                      </Badge>
                                      <Badge variant="outline">
                                        {stageLabel[stageFor(row)]}
                                      </Badge>
                                    </div>
                                    <button
                                      className={`w-full break-words text-left text-base font-semibold hover:underline ${focusClass}`}
                                      onClick={() => openIntake(row.id)}
                                    >
                                      {row.memberName ?? "Unidentified member"}
                                    </button>
                                    <p className="text-sm text-muted-foreground">
                                      {row.customerId
                                        ? `Customer ${row.customerId}`
                                        : "No customer ID"}{" "}
                                      · VIN {row.vinLastSix ?? "Not recorded"}
                                    </p>
                                    <dl className="grid grid-cols-1 gap-2 text-sm min-[390px]:grid-cols-2">
                                      <div>
                                        <dt className="text-xs text-muted-foreground">
                                          Source / market
                                        </dt>
                                        <dd className="break-words">
                                          #{channelLabel(row.sourceChannel)} ·{" "}
                                          {row.market ?? "Unknown"}
                                        </dd>
                                      </div>
                                      <div>
                                        <dt className="text-xs text-muted-foreground">
                                          Reported (Eastern)
                                        </dt>
                                        <dd>{formatDate(row.postedAt)}</dd>
                                      </div>
                                      <div>
                                        <dt className="text-xs text-muted-foreground">
                                          Claimed by
                                        </dt>
                                        <dd>
                                          {row.claimedByName ??
                                            "Unclaimed · shared pull queue"}
                                        </dd>
                                      </div>
                                      <div>
                                        <dt className="text-xs text-muted-foreground">
                                          First action / attempts
                                        </dt>
                                        <dd>
                                          {formatMinutes(
                                            row.firstResponseBusinessMinutes
                                          )}{" "}
                                          · {row.contactAttempts} attempts
                                        </dd>
                                      </div>
                                    </dl>
                                    {row.inspectionScheduledAt && (
                                      <p className="text-xs text-muted-foreground">
                                        Scheduled inspection:{" "}
                                        {formatDate(row.inspectionScheduledAt)}{" "}
                                        ET · not arrival
                                      </p>
                                    )}
                                    {rowActions(row)}
                                  </CardContent>
                                </Card>
                              ))}
                            </div>
                            <div className="hidden overflow-hidden rounded-xl border bg-card text-card-foreground lg:block">
                              <div className="overflow-x-auto">
                                <table className="w-full min-w-[1050px] text-left text-sm">
                                  <caption className="sr-only">
                                    Shared Intake open records ordered by
                                    Dispatch priority; dates and inspection
                                    times are Eastern.
                                  </caption>
                                  <thead className="bg-muted text-xs text-muted-foreground">
                                    <tr>
                                      {[
                                        "Priority",
                                        "Member / report",
                                        "Source / market",
                                        "Claimed by",
                                        "First action",
                                        "Work state",
                                        "Actions",
                                      ].map(label => (
                                        <th
                                          key={label}
                                          scope="col"
                                          className="px-4 py-3 font-semibold"
                                        >
                                          {label}
                                        </th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y">
                                    {filteredClaims.map(row => (
                                      <tr
                                        key={row.id}
                                        className="hover:bg-muted/40"
                                      >
                                        <td className="px-4 py-3">
                                          <Badge variant="outline">
                                            {priorityFor(row, now).label}
                                          </Badge>
                                          {row.inspectionScheduledAt && (
                                            <p className="mt-1 text-xs text-muted-foreground">
                                              {formatDate(
                                                row.inspectionScheduledAt
                                              )}{" "}
                                              ET
                                              <br />
                                              Schedule, not arrival
                                            </p>
                                          )}
                                        </td>
                                        <th
                                          scope="row"
                                          className="px-4 py-3 font-normal"
                                        >
                                          <button
                                            onClick={() => openIntake(row.id)}
                                            className={`text-left font-semibold hover:underline ${focusClass}`}
                                          >
                                            {row.memberName ??
                                              "Unidentified member"}
                                          </button>
                                          <p className="mt-1 text-xs text-muted-foreground">
                                            {row.customerId
                                              ? `Customer ${row.customerId}`
                                              : "No customer ID"}{" "}
                                            · VIN{" "}
                                            {row.vinLastSix ?? "Not recorded"}
                                          </p>
                                          <p className="mt-1 text-xs text-muted-foreground">
                                            Reported {formatDate(row.postedAt)}{" "}
                                            ET
                                          </p>
                                        </th>
                                        <td className="px-4 py-3">
                                          #{channelLabel(row.sourceChannel)}
                                          <p className="mt-1 text-xs text-muted-foreground">
                                            {row.market ?? "Market unknown"}
                                          </p>
                                        </td>
                                        <td className="px-4 py-3">
                                          {row.claimedByName ??
                                            "Unclaimed · shared pull queue"}
                                          {row.claimedAt && (
                                            <p className="mt-1 text-xs text-muted-foreground">
                                              {formatDate(row.claimedAt)} ET
                                            </p>
                                          )}
                                        </td>
                                        <td className="px-4 py-3">
                                          {formatMinutes(
                                            row.firstResponseBusinessMinutes
                                          )}
                                          <p className="mt-1 text-xs text-muted-foreground">
                                            {row.contactAttempts} attempts
                                          </p>
                                        </td>
                                        <td className="px-4 py-3">
                                          <Badge variant="outline">
                                            {stageLabel[stageFor(row)]}
                                          </Badge>
                                          <p className="mt-1 text-xs text-muted-foreground">
                                            {row.slaState === "breached"
                                              ? "Stored response window breached"
                                              : row.slaState === "at_risk"
                                                ? "Response at risk"
                                                : row.firstContactAt
                                                  ? "Recorded response within SLA"
                                                  : "Awaiting first action"}
                                          </p>
                                        </td>
                                        <td className="px-4 py-3">
                                          {rowActions(row)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </>
                        ))}
                    </section>
                    {nativeAdmin && (
                      <>
                        <Card>
                          <CardContent className="p-4">
                            <h3 className="font-semibold">
                              Today’s recorded Intake activity
                            </h3>
                            {dailyMetrics.isLoading ? (
                              <p
                                role="status"
                                className="mt-2 text-sm text-muted-foreground"
                              >
                                Loading recorded activity…
                              </p>
                            ) : dailyMetrics.error ? (
                              <div role="alert" className="mt-2 text-sm">
                                <p>
                                  Activity unavailable:{" "}
                                  {dailyMetrics.error.message}
                                </p>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="mt-2"
                                  onClick={() => void dailyMetrics.refetch()}
                                >
                                  Retry recorded activity
                                </Button>
                              </div>
                            ) : (
                              <p className="mt-2 text-sm text-muted-foreground">
                                {dailyMetrics.data?.length
                                  ? `${dailyMetrics.data.reduce((total, metric) => total + metric.firstContacts, 0)} first contacts recorded across the stored daily metrics. Snapshot: ${formatDate(dailyMetrics.data[0].snapshotAt)} ET.`
                                  : "No daily activity snapshot returned. This is not proof of zero completed work."}
                              </p>
                            )}
                          </CardContent>
                        </Card>
                        <SourceHealth />
                      </>
                    )}
                  </>
                )}
              </TabsContent>
              <TabsContent value="processors" className="mt-4">
                <LossIntakeProcessorsView
                  key={scopeKey}
                  enabled={processorPermitted && activeTab === "processors"}
                />
              </TabsContent>
            </Tabs>
          </>
        )}
        <Sheet
          open={selected !== null}
          onOpenChange={open => !open && setSelection(null)}
        >
          <SheetContent
            className="w-full overflow-y-auto bg-background text-foreground sm:max-w-xl"
            onCloseAutoFocus={event => {
              const invoker = detailInvoker.current;
              if (invoker?.scope === scopeKey && invoker.element.isConnected) {
                event.preventDefault();
                invoker.element.focus();
              }
            }}
          >
            <SheetHeader className="pr-12">
              <div className="flex flex-wrap gap-2">
                <Badge variant="outline">
                  {selectedClaim
                    ? priorityFor(selectedClaim, now).label
                    : "Intake detail"}
                </Badge>
                {selectedClaim && (
                  <Badge variant="outline">
                    {stageLabel[stageFor(selectedClaim)]}
                  </Badge>
                )}
              </div>
              <SheetTitle className="break-words">
                {selected?.memberName ?? "Unidentified member"}
              </SheetTitle>
              <SheetDescription>
                {selected?.customerId
                  ? `Customer ${selected.customerId}`
                  : "No customer ID recorded"}{" "}
                · {selected?.market ?? "Market unknown"}
              </SheetDescription>
            </SheetHeader>
            {selected && (
              <div className="space-y-5 px-4 pb-6">
                <dl className="grid grid-cols-1 gap-3 rounded-xl border bg-muted p-4 text-sm text-foreground min-[390px]:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      VIN / reported VIN
                    </dt>
                    <dd className="mt-1 break-words font-medium">
                      {selected.vinLastSix ?? "Not recorded"} /{" "}
                      {selected.reportedVinLastSix ?? "Not recorded"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      Date of loss
                    </dt>
                    <dd className="mt-1 font-medium">
                      {selected.dateOfLoss ?? "Not recorded"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      Reported (Eastern)
                    </dt>
                    <dd className="mt-1 font-medium">
                      {formatDate(selected.postedAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      Preferred language
                    </dt>
                    <dd className="mt-1 font-medium">
                      {selected.preferredLanguage ?? "Not recorded"}
                    </dd>
                  </div>
                  {selectedClaim && (
                    <>
                      <div>
                        <dt className="text-xs text-muted-foreground">
                          Claimed by
                        </dt>
                        <dd className="mt-1 font-medium">
                          {selectedClaim.claimedByName ??
                            "Unclaimed · shared pull queue"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">
                          First action / attempts
                        </dt>
                        <dd className="mt-1 font-medium">
                          {formatMinutes(
                            selectedClaim.firstResponseBusinessMinutes
                          )}{" "}
                          · {selectedClaim.contactAttempts}
                        </dd>
                      </div>
                      <div className="min-[390px]:col-span-2">
                        <dt className="text-xs text-muted-foreground">
                          Verified arrival evidence
                        </dt>
                        <dd className="mt-1 break-words font-medium">
                          {selectedClaim.onSiteFlag
                            ? (selectedClaim.onSiteReason ??
                              "Stored arrival flag; source explanation not recorded")
                            : "No verified Store Operations arrival evidence"}
                        </dd>
                      </div>
                      <div className="min-[390px]:col-span-2">
                        <dt className="text-xs text-muted-foreground">
                          Scheduled inspection · not arrival
                        </dt>
                        <dd className="mt-1 font-medium">
                          {selectedClaim.inspectionScheduledAt
                            ? `${formatDate(selectedClaim.inspectionScheduledAt)} ET · ${selectedClaim.inspectionScheduleSource ?? "Schedule source not recorded"}`
                            : "Not recorded"}
                        </dd>
                      </div>
                    </>
                  )}
                </dl>
                {selectedClaim && (
                  <section
                    aria-label="Intake evidence readiness"
                    className="rounded-xl border p-4"
                  >
                    <h3 className="font-semibold">
                      Evidence readiness · not a completion action
                    </h3>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {
                        intakeEvidence(selectedClaim).filter(
                          item => item.present
                        ).length
                      }{" "}
                      of 4 source evidence signals present.
                    </p>
                    <ul className="mt-3 space-y-2 text-sm">
                      {intakeEvidence(selectedClaim).map(item => (
                        <li
                          key={item.label}
                          className="flex items-center gap-2"
                        >
                          {item.present ? (
                            <CheckCircle2
                              className="h-4 w-4 shrink-0"
                              aria-hidden="true"
                            />
                          ) : (
                            <AlertTriangle
                              className="h-4 w-4 shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span>
                            {item.label}:{" "}
                            {item.present ? "Recorded" : "Not recorded"}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-3 text-xs leading-5 text-muted-foreground">
                      A recorded response is not an obtained statement.
                      Completion and source-history updates remain in the
                      existing workflow.
                    </p>
                  </section>
                )}
                {selected.vinCorrectionEvidence && (
                  <div className="rounded-lg border bg-accent p-3 text-sm text-accent-foreground">
                    <b>VIN correction evidence:</b>{" "}
                    <span className="whitespace-pre-wrap break-words">
                      {selected.vinCorrectionEvidence}
                    </span>
                  </div>
                )}
                {[
                  ["Facts of loss", selected.factsOfLoss],
                  ["Preliminary liability", selected.preliminaryLiability],
                  ["Rideshare status", selected.rideshareStatus],
                ].map(([label, text]) => (
                  <section key={label}>
                    <h3 className="text-sm font-semibold">{label}</h3>
                    <p className="mt-2 whitespace-pre-wrap break-words rounded-lg border bg-card p-3 text-sm leading-6 text-card-foreground">
                      {text?.trim()
                        ? text
                        : "Not documented in the source record."}
                    </p>
                  </section>
                ))}
                {selectedClaim && (
                  <>
                    <p className="text-sm leading-6 text-muted-foreground">
                      {selectedClaim.claimedByHandlerId !== null &&
                      selectedClaim.claimedByHandlerId !== effectiveHandlerId
                        ? "Another representative owns this item. Coordinate in the existing source thread; do not duplicate outreach."
                        : isImpersonating
                          ? "View As is read-only; no ownership changes are available."
                          : !canClaim
                            ? "Only an authorized Intake representative can claim or release this item."
                            : stale
                              ? "Refresh ownership before acting; current actions are paused."
                              : "Claim before outreach. Release only your own claimed work."}
                    </p>
                    {rowActions(selectedClaim, true)}
                    {busy && (
                      <p
                        role="status"
                        className="text-sm text-muted-foreground"
                      >
                        Saving ownership change…
                      </p>
                    )}
                    {actionFeedback?.scope === scopeKey && (
                      <p
                        role={actionFeedback.error ? "alert" : "status"}
                        className="text-sm"
                      >
                        {actionFeedback.message}
                      </p>
                    )}
                  </>
                )}
                {sourceLink ? (
                  <a
                    href={sourceLink}
                    target="_blank"
                    rel="noreferrer"
                    className={`inline-flex min-h-10 w-full items-center justify-center gap-2 bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground ${focusClass}`}
                  >
                    Open original Slack report{" "}
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Original Slack report link is not available.
                  </p>
                )}
              </div>
            )}
          </SheetContent>
        </Sheet>
      </ResourcePageFrame>
    </WhipLayout>
  );
}
