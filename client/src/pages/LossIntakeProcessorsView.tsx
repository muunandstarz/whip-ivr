import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  RefreshCw,
} from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { hashKey } from "@tanstack/react-query";
import { focusClass, formatDate, safeSlackLink } from "@/lib/lossIntakeView";
import {
  filterProcessorQueue,
  PROCESSOR_HANDLER_IDS,
  PROCESSOR_HANDLER_NAMES,
  PROCESSOR_REFRESH_MS,
  PROCESSOR_STATUS_LABEL,
  type ProcessorAccess,
  type ProcessorQueue,
  type ProcessorRecord,
} from "@shared/lossIntakeProcessors";

export type { ProcessorRecord } from "@shared/lossIntakeProcessors";
export const processorStatusLabel: Record<string, string> =
  PROCESSOR_STATUS_LABEL;
const queryOptions = {
  retry: false,
  refetchInterval: PROCESSOR_REFRESH_MS,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
  refetchOnMount: "always",
} as const;
function sourceLabel(name: string) {
  return name === "remote-markets" ? "claims-remotemarkets" : name;
}
function missing(value: string | null) {
  if (!value) return "Not recorded";
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.join(" · ") || "None recorded"
      : value;
  } catch {
    return value;
  }
}
function ProcessorItem({
  row,
  readOnly,
  stale,
  accessHandlerId,
  actorKey,
  onOpenRecord,
  reviewReason,
  scopeKey,
}: {
  row: ProcessorRecord;
  readOnly: boolean;
  stale: boolean;
  accessHandlerId: number | null;
  actorKey: string | null;
  onOpenRecord?: (record: ProcessorRecord) => void;
  reviewReason?: string;
  scopeKey: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [claimNumber, setClaimNumber] = useState(
    row.processorClaimNumber ?? ""
  );
  const [reason, setReason] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const utils = trpc.useUtils();
  const success = async (message: string) => {
    setFeedback(message);
    setError(null);
    await Promise.all([
      utils.lossIntakeProcessors.list.invalidate(),
      utils.lossIntakeProcessors.count.invalidate(),
      utils.lossIntakeProcessors.history.invalidate(),
    ]);
  };
  const claim = trpc.lossIntakeProcessors.claimFiling.useMutation({
    onSuccess: () =>
      success(
        "Ownership saved. File using available information; do not call the member."
      ),
    onError: failure => {
      setError(failure.message);
      void utils.lossIntakeProcessors.list.invalidate();
    },
  });
  const filed = trpc.lossIntakeProcessors.markFiled.useMutation({
    onSuccess: () =>
      success(
        "Filed board status saved. This does not create a Snapsheet file."
      ),
    onError: failure => {
      setError(failure.message);
      void utils.lossIntakeProcessors.list.invalidate();
    },
  });
  const notClaim = trpc.lossIntakeProcessors.markNotAClaim.useMutation({
    onSuccess: () =>
      success("Not a claim saved with a persistent VIN exclusion and reason."),
    onError: failure => {
      setError(failure.message);
      void utils.lossIntakeProcessors.list.invalidate();
    },
  });
  const history = trpc.lossIntakeProcessors.history.useQuery(
    { claimId: row.id },
    {
      ...queryOptions,
      queryKeyHashFn: key => hashKey([scopeKey, key]),
      enabled: expanded,
    }
  );
  useEffect(() => {
    if (!stale) setError(null);
  }, [row, stale]);
  useEffect(() => {
    if (row.processorClaimNumber) setClaimNumber(row.processorClaimNumber);
  }, [row.processorClaimNumber]);
  const pending = claim.isPending || filed.isPending || notClaim.isPending;
  const owned =
    row.processorTakenByHandlerId !== null
      ? row.processorTakenByHandlerId === accessHandlerId
      : Boolean(actorKey && row.processorStatusUpdatedBy === actorKey);
  // Server owner-key check is authoritative, including native administrators.
  const canComplete = row.processorStatus === "filing" && owned;
  const blocked =
    readOnly ||
    stale ||
    Boolean(reviewReason) ||
    Boolean(error) ||
    pending ||
    row.processorStatus === "filed";
  const detailId = `processor-details-${row.id}`;
  const sourceLink = safeSlackLink(row.slackPermalink);
  return (
    <Card
      className={
        row.processorStatus === "filed"
          ? "border-border bg-muted text-muted-foreground"
          : "bg-card text-card-foreground"
      }
    >
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="break-words font-semibold">
                {row.memberName ?? "Unidentified member"}
              </h4>
              <Badge variant="outline">
                {reviewReason
                  ? "Eligibility unavailable"
                  : processorStatusLabel[row.processorStatus]}
              </Badge>
              <Badge variant="secondary">#{sourceLabel(row.channelName)}</Badge>
            </div>
            <p className="mt-1 text-sm">
              Loss date: {row.dateOfLoss ?? "Not recorded"} · VIN:{" "}
              {row.vinLastSix ?? "Not recorded"} ·{" "}
              {row.market ?? "Market unknown"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Owner: {row.processorTakenByName ?? "Unclaimed"}
              {row.processorTakenAt
                ? ` · Claimed ${formatDate(row.processorTakenAt)}`
                : ""}
            </p>
            {row.processorStatus === "filed" && (
              <p className="mt-1 text-xs">
                Claim number: {row.processorClaimNumber ?? "Not recorded"} ·
                Remains grey through{" "}
                {formatDate(row.processorFiledVisibleUntil)} Eastern, then
                leaves this queue.
              </p>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {row.processorStatus === "not_started" && !reviewReason && (
              <Button
                disabled={blocked}
                onClick={() => {
                  setError(null);
                  claim.mutate({ claimId: row.id });
                }}
              >
                {claim.isPending ? "Saving ownership…" : "Claim Filing"}
              </Button>
            )}
            <Button
              variant="outline"
              aria-expanded={expanded}
              aria-controls={detailId}
              onClick={() => setExpanded(value => !value)}
            >
              {expanded ? "Hide filing details" : "Open filing details"}
              {expanded ? (
                <ChevronUp className="ml-2 h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="ml-2 h-4 w-4" aria-hidden="true" />
              )}
            </Button>
          </div>
        </div>
        {reviewReason && (
          <p role="status" className="text-sm">
            {reviewReason} Review the source; no filing changes are available.
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-md border border-destructive p-3 text-sm text-destructive"
          >
            {error} Your facts and form entries remain visible. Refresh before
            retrying.
          </p>
        )}
        {feedback && (
          <p role="status" className="text-sm">
            {feedback}
          </p>
        )}
        {expanded && (
          <div id={detailId} className="space-y-4 border-t pt-4">
            <p className="text-sm font-semibold">
              File with available information. Do not call the member.
            </p>
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="font-medium">Facts of loss</dt>
                <dd className="mt-1 whitespace-pre-wrap break-words">
                  {row.factsOfLoss ?? "Not recorded"}
                </dd>
              </div>
              <div>
                <dt className="font-medium">Missing information / evidence</dt>
                <dd className="mt-1 whitespace-pre-wrap break-words">
                  {missing(row.missingElements)}
                </dd>
              </div>
              <div>
                <dt className="font-medium">Preliminary liability</dt>
                <dd className="mt-1 whitespace-pre-wrap break-words">
                  {row.preliminaryLiability ?? "Not recorded"}
                </dd>
              </div>
              <div>
                <dt className="font-medium">Rideshare status / photos</dt>
                <dd className="mt-1">
                  {row.rideshareStatus ?? "Rideshare status not recorded"} ·{" "}
                  {row.hasPhotos
                    ? `${row.attachmentCount} attachments recorded`
                    : "Photos not recorded"}
                </dd>
              </div>
              <div>
                <dt className="font-medium">Source / retained facts</dt>
                <dd className="mt-1">
                  #{sourceLabel(row.channelName)} · Posted{" "}
                  {formatDate(row.postedAt)} · Last source sync{" "}
                  {formatDate(row.lastSyncedAt)}
                </dd>
              </div>
              <div>
                <dt className="font-medium">Source warnings</dt>
                <dd className="mt-1 whitespace-pre-wrap break-words">
                  {missing(row.dataWarnings)}
                </dd>
              </div>
            </dl>
            <div className="flex flex-wrap gap-3">
              {sourceLink ? (
                <a
                  href={sourceLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center gap-1.5 text-sm underline underline-offset-4 ${focusClass}`}
                >
                  Open Slack source
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              ) : (
                <span className="text-sm text-muted-foreground">
                  Source link not recorded
                </span>
              )}
              {onOpenRecord && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onOpenRecord(row)}
                >
                  Review stored record
                </Button>
              )}
            </div>
            {readOnly && (
              <p className="rounded-md border p-3 text-sm">
                Read-only processor preview. Return to your native account to
                update work.
              </p>
            )}
            {!reviewReason && row.processorStatus === "filing" && (
              <div className="space-y-4 rounded-lg border p-4">
                {!canComplete && (
                  <p className="text-sm">
                    Owned by {row.processorTakenByName ?? "another processor"}.
                    Only the saved owner can complete this notice.
                  </p>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor={`processor-claim-${row.id}`}>
                    Claim number (required for Filed)
                  </Label>
                  <Input
                    id={`processor-claim-${row.id}`}
                    maxLength={128}
                    value={claimNumber}
                    onChange={event => setClaimNumber(event.target.value)}
                    disabled={blocked || !canComplete}
                  />
                </div>
                <Button
                  disabled={
                    blocked ||
                    !canComplete ||
                    !claimNumber.trim() ||
                    /[\r\n]/.test(claimNumber)
                  }
                  onClick={() => {
                    setError(null);
                    filed.mutate({
                      claimId: row.id,
                      claimNumber: claimNumber.trim(),
                    });
                  }}
                >
                  {filed.isPending ? "Saving Filed…" : "Mark Filed"}
                </Button>
                <p className="text-xs text-muted-foreground">
                  Board coordination only. Marking Filed does not create or
                  update a Snapsheet file.
                </p>
                <div className="space-y-1.5">
                  <Label htmlFor={`processor-reason-${row.id}`}>
                    Not a claim reason (required, one line, 500 characters
                    maximum)
                  </Label>
                  <Input
                    id={`processor-reason-${row.id}`}
                    maxLength={500}
                    value={reason}
                    onChange={event => setReason(event.target.value)}
                    disabled={blocked || !canComplete}
                  />
                </div>
                <Button
                  variant="outline"
                  disabled={
                    blocked ||
                    !canComplete ||
                    !reason.trim() ||
                    /[\r\n]/.test(reason)
                  }
                  onClick={() => {
                    setError(null);
                    notClaim.mutate({ claimId: row.id, reason: reason.trim() });
                  }}
                >
                  {notClaim.isPending
                    ? "Saving exclusion…"
                    : "Mark Not a claim"}
                </Button>
                <p className="text-xs text-muted-foreground">
                  The reason is audited and excludes this VIN from future
                  processor notices.
                </p>
              </div>
            )}
            <div className="space-y-2">
              <h5 className="text-sm font-semibold">Processor history</h5>
              {history.error ? (
                <p role="alert" className="text-sm">
                  History unavailable: {history.error.message}
                </p>
              ) : history.isLoading ? (
                <p className="text-sm">Loading processor history…</p>
              ) : history.data?.length ? (
                <ol className="space-y-2 text-xs">
                  {history.data.map(event => (
                    <li key={event.id}>
                      <span className="font-medium">
                        {formatDate(event.occurredAt)} ·{" "}
                        {event.actorName ?? "Recorded actor"}
                      </span>
                      <p className="mt-1 whitespace-pre-wrap break-words">
                        {event.body}
                      </p>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No processor workflow history recorded for this notice.
                </p>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Separate eligible processor workflow; Intake ownership/completion never drives membership. */
type ProcessorViewProps = {
  nativeAdmin?: boolean;
  enabled?: boolean;
  onOpenRecord?: (record: ProcessorRecord) => void;
};
export default function LossIntakeProcessorsView(props: ProcessorViewProps) {
  const { user } = useAuth();
  const { impersonating, isImpersonating } = useImpersonation();
  const scope = JSON.stringify([
    user?.id,
    user?.role,
    user?.handlerProfileId,
    impersonating?.id,
    Boolean(isImpersonating || impersonating),
  ]);
  return <ProcessorScope key={scope} {...props} />;
}
function ProcessorScope({ enabled = true, onOpenRecord }: ProcessorViewProps) {
  const { user, loading: authLoading, error: authError } = useAuth();
  const { impersonating, isImpersonating } = useImpersonation();
  const preview = Boolean(isImpersonating || impersonating);
  const handlerId = preview
    ? (impersonating?.id ?? null)
    : (user?.handlerProfileId ?? null);
  const nativeAdmin = user?.role === "admin" && !preview;
  const scopeKey = JSON.stringify([user?.id, user?.role, handlerId, preview]);
  const expectedKey =
    nativeAdmin &&
    !(PROCESSOR_HANDLER_IDS as readonly number[]).includes(handlerId ?? 0)
      ? `user:${user?.id}`
      : `handler:${handlerId}`;
  const eligibleScope =
    enabled &&
    Boolean(user) &&
    !authLoading &&
    !authError &&
    (!preview || (user?.role === "admin" && Boolean(impersonating))) &&
    (nativeAdmin ||
      (PROCESSOR_HANDLER_IDS as readonly number[]).includes(handlerId ?? 0));
  const scopedOptions = {
    ...queryOptions,
    queryKeyHashFn: (key: readonly unknown[]) => hashKey([scopeKey, key]),
  };
  const matchesScope = (candidate?: ProcessorAccess) =>
    Boolean(
      candidate &&
        candidate.canRead &&
        candidate.preview === preview &&
        candidate.actorKey === expectedKey
    );
  const access = trpc.lossIntakeProcessors.access.useQuery(undefined, {
    ...scopedOptions,
    enabled: eligibleScope,
  });
  const allowed =
    eligibleScope &&
    access.isFetchedAfterMount &&
    matchesScope(access.data) &&
    !access.error;
  const result = trpc.lossIntakeProcessors.list.useQuery(undefined, {
    ...scopedOptions,
    enabled: allowed,
  });
  const [retained, setRetained] = useState<{
    scope: string;
    queue: ProcessorQueue;
  } | null>(null);
  const [filters, setFilters] = useState({
    search: "",
    status: "all",
    channel: "all",
    owner: "all",
  });
  useEffect(() => {
    if (!allowed) {
      setRetained(null);
      return;
    }
    if (
      result.isFetchedAfterMount &&
      result.data?.available &&
      matchesScope(result.data.access)
    )
      setRetained({ scope: scopeKey, queue: result.data });
  }, [allowed, result.data, result.isFetchedAfterMount, scopeKey]);
  const scopedResult =
    result.isFetchedAfterMount && matchesScope(result.data?.access)
      ? result.data
      : undefined;
  const queue = scopedResult?.available
    ? scopedResult
    : retained?.scope === scopeKey
      ? retained.queue
      : null;
  const unavailable = Boolean(
    result.error || !scopedResult?.available || access.error
  );
  const stale = unavailable || result.isLoading;
  const shown = useMemo(
    () => filterProcessorQueue(queue?.items ?? [], filters),
    [queue?.items, filters]
  );
  const review = scopedResult?.reviewItems ?? queue?.reviewItems ?? [];
  const count = queue?.counts;
  const readOnly = preview || access.data?.canWrite !== true;
  const hasFilters = Object.entries(filters).some(
    ([key, value]) => value !== (key === "search" ? "" : "all")
  );
  if (eligibleScope && (access.isLoading || (!allowed && access.isFetching)))
    return (
      <p role="status" className="p-5 text-sm">
        Checking processor access…
      </p>
    );
  if (!allowed)
    return (
      <Card>
        <CardContent className="space-y-3 p-5">
          <h3 className="text-lg font-semibold">
            Processor access unavailable
          </h3>
          <p className="text-sm">
            {access.error?.message ??
              "This scope is not authorized for processor records. The Intake queue remains separate."}
          </p>
        </CardContent>
      </Card>
    );
  return (
    <section aria-label="Processors filing queue" className="space-y-4">
      <div className="rounded-xl border bg-accent p-4 text-accent-foreground">
        <h3 className="font-semibold">
          Processors · file with available information
        </h3>
        <p className="mt-2 text-sm leading-6">
          Do not call the member. Claim Filing before working a notice. Filed
          requires a claim number; Not a claim requires a one-line reason.
        </p>
        <p className="mt-2 text-xs leading-5">
          Only retained Slack notices from #claims, #claims-remotemarkets and
          #escalations with no matching six-digit VIN row on All Reported
          IncidentsStatus qualify. Any matching row excludes work, even with a
          blank Snapsheet link. Same-loss/member/date matching and Intake
          completion do not control this queue.
        </p>
        <p className="mt-2 text-xs leading-5">
          This view refreshes every 8 seconds while visible and on window focus;
          it is not real-time push. Source sync is separate; the read-only
          Tracker may use its existing 60-second cache. The 8 AM Slack digest /
          in-place update integration is pending; this view does not activate
          schedules or send Slack messages.
        </p>
        {readOnly && (
          <p className="mt-2 text-sm font-semibold">
            Read-only processor preview · no workflow changes permitted.
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm">
          {result.isLoading && !queue
            ? "Loading eligible processor queue…"
            : stale
              ? `Eligible queue count unavailable${count ? ` · Last confirmed ${count.total} notices (may be stale)` : ""}`
              : `${shown.length} of ${count?.total ?? 0} eligible notices · ${count?.not_started ?? 0} Not started · ${count?.filing ?? 0} Filing · ${count?.filed ?? 0} Filed today`}
        </p>
        <Button
          size="sm"
          variant="outline"
          disabled={result.isFetching}
          onClick={() => void result.refetch()}
        >
          <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
          {result.isFetching ? "Refreshing processors…" : "Refresh processors"}
        </Button>
      </div>
      {(result.error || scopedResult?.available === false) && (
        <div role="alert" className="rounded-xl border border-destructive p-4">
          <div className="flex gap-2">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold">
                Processor eligibility unavailable — not an empty queue
              </p>
              <p className="mt-1 break-words text-sm">
                {result.error?.message ?? scopedResult?.warning}
              </p>
              <p className="mt-1 text-sm">
                Previously loaded facts remain visible and may be stale. All
                workflow writes are disabled until a successful refresh.
              </p>
            </div>
          </div>
          <Button
            className="mt-3"
            size="sm"
            variant="outline"
            disabled={result.isFetching}
            onClick={() => void result.refetch()}
          >
            Retry processor queue
          </Button>
        </div>
      )}
      <div className="grid gap-3 rounded-xl border bg-card p-4 text-card-foreground sm:grid-cols-2 xl:grid-cols-5">
        <div className="space-y-1.5 sm:col-span-2 xl:col-span-1">
          <Label htmlFor="processor-search">Search processors</Label>
          <Input
            id="processor-search"
            value={filters.search}
            onChange={event =>
              setFilters(previous => ({
                ...previous,
                search: event.target.value,
              }))
            }
            placeholder="Member, VIN, claim, owner…"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="processor-status">Processor status</Label>
          <select
            id="processor-status"
            className={`h-10 w-full border border-input bg-background px-3 text-sm text-foreground ${focusClass}`}
            value={filters.status}
            onChange={event =>
              setFilters(previous => ({
                ...previous,
                status: event.target.value,
              }))
            }
          >
            <option value="all">All statuses</option>
            {["not_started", "filing", "filed"].map(status => (
              <option key={status} value={status}>
                {processorStatusLabel[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="processor-channel">Source channel</Label>
          <select
            id="processor-channel"
            className={`h-10 w-full border border-input bg-background px-3 text-sm text-foreground ${focusClass}`}
            value={filters.channel}
            onChange={event =>
              setFilters(previous => ({
                ...previous,
                channel: event.target.value,
              }))
            }
          >
            <option value="all">All sources</option>
            {["claims", "claims-remotemarkets", "escalations"].map(channel => (
              <option key={channel} value={channel}>
                #{channel}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="processor-owner">Filing owner</Label>
          <select
            id="processor-owner"
            className={`h-10 w-full border border-input bg-background px-3 text-sm text-foreground ${focusClass}`}
            value={filters.owner}
            onChange={event =>
              setFilters(previous => ({
                ...previous,
                owner: event.target.value,
              }))
            }
          >
            <option value="all">All owners</option>
            <option value="unclaimed">Unclaimed</option>
            {Object.entries(PROCESSOR_HANDLER_NAMES).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-end">
          <Button
            variant="outline"
            disabled={!hasFilters}
            onClick={() =>
              setFilters({
                search: "",
                status: "all",
                channel: "all",
                owner: "all",
              })
            }
          >
            Reset processor filters
          </Button>
        </div>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        Complete eligible queue, sorted oldest usable date of loss first.
        Missing, invalid or ambiguous dates follow dated notices. Filters do not
        change the full queue counts.
        {queue
          ? ` Last confirmed refresh: ${formatDate(queue.refreshedAt)} Eastern.`
          : ""}
      </p>
      {result.isLoading && !queue ? (
        <div
          role="status"
          className="flex min-h-32 items-center justify-center gap-2 text-sm"
        >
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Loading processor notices…
        </div>
      ) : shown.length ? (
        <div className="space-y-3">
          {shown.map(row => (
            <ProcessorItem
              key={row.id}
              scopeKey={scopeKey}
              row={row}
              readOnly={readOnly}
              stale={stale}
              accessHandlerId={access.data?.handlerId ?? null}
              actorKey={access.data?.actorKey ?? null}
              onOpenRecord={onOpenRecord}
            />
          ))}
        </div>
      ) : (
        !stale && (
          <div className="rounded-xl border border-dashed p-6">
            <h4 className="font-semibold">
              {hasFilters
                ? "No eligible notices match these filters"
                : "No eligible processor notices"}
            </h4>
            <p className="mt-1 text-sm text-muted-foreground">
              {hasFilters
                ? "Reset the filters to show the complete queue."
                : "No retained notice with a valid VIN is currently awaiting processor work."}
            </p>
          </div>
        )
      )}
      {review.length > 0 && (
        <div className="space-y-3">
          <h4 className="font-semibold">
            Source notices requiring review · {review.length}
          </h4>
          <p className="text-xs text-muted-foreground">
            These notices are separate from eligible queue counts; missing VIN
            or source availability prevents eligibility confirmation.
          </p>
          {review.map(item => (
            <ProcessorItem
              key={`review-${item.record.id}`}
              scopeKey={scopeKey}
              row={item.record}
              reviewReason={item.reason}
              readOnly
              stale
              accessHandlerId={access.data?.handlerId ?? null}
              actorKey={access.data?.actorKey ?? null}
              onOpenRecord={onOpenRecord}
            />
          ))}
        </div>
      )}
    </section>
  );
}
