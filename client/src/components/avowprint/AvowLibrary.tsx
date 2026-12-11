import React, { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import {
  ArrowRight,
  Check,
  FileSignature,
  FileText,
  FolderOpen,
  Plus,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AvowSummary, AvowLibraryScope } from "@shared/avowprint";
import { AvowTeamSigningView } from "./AvowTeamSigningView";

type LibraryFile = Pick<
  AvowSummary,
  "id" | "title" | "claimNumber" | "avowId" | "status" | "updatedAt" | "signing" | "viewOnly" | "ownerName" | "canDeleteDraft"
> & Partial<Pick<AvowSummary, "revision">>;
export type DeleteDraftTarget = Pick<AvowSummary,
  "id" | "title" | "revision"
>;
type Props = {
  kind: "total_loss" | "standalone";
  scope?: AvowLibraryScope;
  onScope?: (scope: AvowLibraryScope) => void;
  files?: LibraryFile[];
  query: string;
  onQuery: (value: string) => void;
  onCreate: () => void;
  onOpen: (id: string) => void;
  onRetry: () => void;
  onDeleteDraft?: (file: DeleteDraftTarget, trigger: HTMLButtonElement) => void;
  busy?: boolean;
  creating: boolean;
  loading: boolean;
  error: string | null;
};

const filters = ["All", "Drafts", "Awaiting signatures", "Completed"] as const;
type StatusFilter = (typeof filters)[number];
const requestLabels = {
  active: "Awaiting signatures",
  completing: "Finalizing signed PDF",
  completed: "Completed",
  declined: "Declined",
  voided: "Voided",
};
function isDraft(file: LibraryFile) {
  const request = file.signing?.latestRequest;
  if (file.viewOnly) return false;
  return file.status === "draft" || !request?.isCurrentVersion;
}
function matchesStatus(file: LibraryFile, filter: StatusFilter) {
  if (filter === "Completed") return !!file.signing?.latestCompleted;
  if (filter === "Awaiting signatures")
    return file.signing?.awaitingSignatures === true;
  if (filter === "Drafts") return isDraft(file);
  return true;
}
// Only use this exact request's existing authenticated same-origin endpoints.
// Never turn optional DTO content into an external/signer-token/private-key link.
function retainedUrl(
  id: string,
  url: string | undefined,
  kind: "completed" | "audit"
) {
  const expected = `/api/avowprint/requests/${encodeURIComponent(id)}/${kind}`;
  return url === expected ? expected : undefined;
}

/** Presentation only: ownership, mount freshness and all operations stay in the workspace. */
export function AvowLibrary({
  kind,
  scope = "my_files",
  onScope,
  files,
  query,
  onQuery,
  onCreate,
  onOpen,
  onRetry,
  onDeleteDraft,
  busy = false,
  creating,
  loading,
  error,
}: Props) {
  const standalone = kind === "standalone";
  const team = scope === "team_completed";
  const teamFiles = scope === "team_files";
  const [filter, setFilter] = useState<StatusFilter>("All");
  const [teamRequestId, setTeamRequestId] = useState<string | null>(null);
  const teamTrigger = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { setTeamRequestId(null); setFilter("All"); }, [scope, kind]);
  const visibleFiles = files?.filter(file => (team || teamFiles ? file.viewOnly === true : true) && (team || matchesStatus(file, filter)));
  const showEmpty = !loading && !error && visibleFiles?.length === 0;
  const emptyFilterLabel =
    filter === "Drafts"
      ? "No draft files"
      : filter === "Awaiting signatures"
        ? "No files awaiting signatures"
        : "No completed files";
  if (teamRequestId) return <AvowTeamSigningView key={teamRequestId} id={teamRequestId} onBack={() => {
    setTeamRequestId(null);
    requestAnimationFrame(() => {
      const label = teamTrigger.current?.getAttribute("aria-label");
      const button = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-avow-team-open]')).find(node => node.getAttribute("aria-label") === label);
      button?.focus();
    });
  }} />;
  return (
    <div className="space-y-7">
      <section
        className={
          standalone
            ? "avow-intro"
            : "rounded-2xl border border-border bg-card p-5 text-card-foreground"
        }
      >
        <div className="avow-intro__copy">
          <p className="avow-eyebrow">
            {standalone ? "YOUR DOCUMENT WORKSPACE" : "CLAIMS DOCUMENTS"}
          </p>
          <h1
            className={
              standalone
                ? "sr-only"
                : "mt-3 text-2xl font-semibold tracking-tight"
            }
          >
            {standalone ? "AvowPrint" : "Total Loss file library"}
          </h1>
          {standalone && (
            <h2 className="avow-intro__title">
              From document
              <br className="hidden sm:block" /> to done.
            </h2>
          )}
          <p className="mt-3 max-w-lg text-sm leading-6 text-muted-foreground">
            {standalone
              ? "Prepare a document, collect signatures and keep the completed copy in one place. Linked to a claim, or entirely on its own."
              : "Find your saved settlements, releases and signed packets here. Sent files open their complete signing history; never-sent files open setup."}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
            <Button
              disabled={creating || busy}
              onClick={onCreate}
              className="avow-primary gap-2"
            >
              <Plus className="h-4 w-4" />
              {creating
                ? "Creating…"
                : standalone
                  ? "New signing document"
                  : "New Total Loss file"}
            </Button>
            {standalone ? (
              <Link
                href="/doc-generator?tab=tl-settlement"
                className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                Total Loss packets
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            ) : (
              <Link
                href="/avowprint"
                className="inline-flex items-center gap-2 text-sm font-medium text-blue-700 dark:text-blue-300"
              >
                <FileSignature className="h-4 w-4" />
                Open standalone AvowPrint
              </Link>
            )}
          </div>
        </div>
        {standalone && (
          <div
            className="avow-intro__workflow"
            aria-label="How AvowPrint works"
          >
            <p className="avow-eyebrow">A CLEAR PATH TO SIGNED</p>
            {[
              [
                "01",
                "Prepare your document",
                "Upload a PDF and add your recipients.",
              ],
              [
                "02",
                "Make space for every signature",
                "Place fields. Review the exact version.",
              ],
              [
                "03",
                "Send. Sign. Keep the record.",
                "Private links, signing history and a completed copy.",
              ],
            ].map(([number, title, description]) => (
              <div className="avow-workflow-step" key={number}>
                <span className="avow-workflow-step__number">{number}</span>
                <div>
                  <p className="text-sm font-semibold">{title}</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    {description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="avow-library rounded-2xl border border-border bg-card text-card-foreground">
        <div className="space-y-3 border-b border-border bg-blue-50/60 p-5 dark:bg-blue-950/20">
          <div role="group" aria-label="File library scope" className="flex flex-wrap gap-2">
            {([['my_files', 'My files'], ['team_files', 'Team files'], ['team_completed', 'Team completed']] as const).map(([value, label]) => (
              <Button key={value} type="button" disabled={busy} variant={scope === value ? "default" : "outline"} aria-pressed={scope === value} onClick={() => { setFilter("All"); onScope?.(value); }}>{label}</Button>
            ))}
          </div>
          <p className="text-xs leading-5 text-muted-foreground">Completed signed PDFs and audit records are available to all native AvowPrint handlers and admins. Drafts stay in My files. {teamFiles && "Team files also shows read-only pending status; private drafts and company workspace files stay excluded."}</p>
        </div>
        <div className="avow-library__toolbar">
          <div>
            <h2 data-avow-library-heading tabIndex={-1} className="text-base font-semibold">{team ? "Team completed files" : teamFiles ? "Team files" : "Your saved files"}</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {team ? "View-only signed copies across all handlers. Every completed version stays available; drafts and source files are not shared." : teamFiles ? "Open sent requests across all handlers to see read-only signing status and the exact sent PDF. Private drafts and company workspace files are excluded." : "Reopen your files to review signing history. Requests addressed to your signed-in email also appear as read-only sent files."}
            </p>
            {!team && !teamFiles && <p className="mt-2 text-xs text-muted-foreground">Use Delete draft for any file you have never sent, including generated previews. Files with signing requests stay protected, even when a newer draft appears here.</p>}
          </div>
          <Button data-avow-library-refresh type="button" variant="outline" size="sm" disabled={busy || loading} onClick={onRetry}>Refresh files</Button>
          <Input
            aria-label={team ? "Search team completed files" : teamFiles ? "Search team files" : "Search saved files"}
            placeholder={team || teamFiles ? "Search title, claim, ID or owner" : "Search title, claim or AvowPrint ID"}
            className="w-full sm:max-w-xs"
            disabled={busy}
            value={query}
            onChange={event => onQuery(event.target.value)}
          />
        </div>
        {!team && <div
          role="group"
          aria-label="Filter files by status"
          className="flex flex-wrap gap-2 border-b border-border px-5 pb-4"
        >
          {filters.filter(value => !teamFiles || value !== "Drafts").map(value => (
            <Button
              key={value}
              type="button"
              size="sm"
              disabled={busy}
              variant={filter === value ? "default" : "outline"}
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              {value}
            </Button>
          ))}
        </div>}
        {error && (
          <p
            role="alert"
            className="px-5 py-3 text-sm text-red-700 dark:text-red-300"
          >
            {error}
            <button className="ml-2 underline" onClick={onRetry}>
              Retry
            </button>
          </p>
        )}
        {loading && (
          <p role="status" className="px-5 py-6 text-sm text-muted-foreground">
            {team ? "Loading team completed files…" : teamFiles ? "Loading team files…" : "Loading your files…"}
          </p>
        )}
        {showEmpty && (
          <div className="avow-empty">
            <div className="avow-empty__icon">
              <FolderOpen className="h-7 w-7" aria-hidden="true" />
            </div>
            <p className="mt-5 text-base font-semibold">
              {team ? (query.trim() ? "No team completed files match your search." : "No team completed files yet.") : teamFiles && filter === "All" ? (query.trim() ? "No team files match your search." : "No team files yet.") : filter !== "All"
                ? `${emptyFilterLabel}${query.trim() ? " match your search" : ""}.`
                : query.trim()
                  ? "No matching files."
                  : "Your next signature starts here."}
            </p>
            <p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
              {team ? "Completed signed PDFs and audit records appear here for all native handlers and admins, including earlier versions. Drafts and pending requests stay in My files." : teamFiles ? "Pending status and completed signed PDFs appear here for all native handlers and admins. Private drafts and company workspace files are not shared." : filter !== "All"
                ? filter === "Completed"
                  ? "Completed versions appear here, even when a file has a newer draft. Try All to see your other saved files."
                  : filter === "Awaiting signatures"
                    ? "Files with an unexpired request awaiting signatures appear here. Try All to see drafts and completed versions."
                    : "Files with a current unsent draft or PDF appear here. Try All to see signing history."
                : query.trim()
                  ? "Try another title, claim reference or AvowPrint ID."
                  : "Create your first file to prepare a PDF for signature. Your saved documents and request history will appear here."}
            </p>
          </div>
        )}
        {!loading &&
          visibleFiles?.map(file => {
            const signing = file.signing;
            const request = signing?.latestRequest;
            const completed = signing?.latestCompleted;
            const viewOnly = team || teamFiles || file.viewOnly === true;
            const readOnlyRequestId = viewOnly && !team ? request?.id : undefined;
            const RowHeader = !viewOnly || readOnlyRequestId ? "button" : "div";
            const hasSentHistory = !!request || !!completed || signing?.awaitingSignatures === true || file.status === "completed";
            const canDeleteDraft = !hasSentHistory && file.canDeleteDraft === true && Number.isInteger(file.revision);
            const completedUrl =
              completed &&
              retainedUrl(completed.id, completed.completedUrl, "completed");
            const auditUrl =
              completed &&
              retainedUrl(completed.id, completed.auditUrl, "audit");
            const requestStatus =
              request &&
              (request.status === "active" && request.expiresAt <= Date.now()
                ? "Expired"
                : requestLabels[request.status]);
            return (
              <div key={file.id} className="avow-file-row flex-wrap">
                <RowHeader
                  {...(readOnlyRequestId ? { type: "button" as const, disabled: busy, "data-avow-team-open": true, onClick: (event: React.MouseEvent<HTMLElement>) => { teamTrigger.current = event.currentTarget as HTMLButtonElement; setTeamRequestId(readOnlyRequestId); }, "aria-label": `View signing status: ${file.title}` } : !viewOnly ? { type: "button" as const, disabled: busy, onClick: () => onOpen(file.id), "aria-label": `Open file: ${file.title}` } : {})}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <span className="avow-file-row__icon">
                    <FileText className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-semibold">
                      {file.title}
                    </span>
                    <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                      {file.claimNumber || "Independent document"} · {viewOnly ? completed ? "Completed" : "Sent" : "Updated"}{" "}
                      {new Date(file.updatedAt).toLocaleString()}
                    </span>
                    {viewOnly && <span className="mt-1 block text-xs text-muted-foreground">Owner: {file.ownerName || "Handler"}</span>}
                    <span className="mt-1 block break-all text-[11px] text-muted-foreground">
                      {file.avowId}
                    </span>
                  </span>
                  <span className="avow-file-row__status">
                    {file.status === "preview_ready" && (
                      <Check className="h-3 w-3" aria-hidden="true" />
                    )}
                    {viewOnly && request ? requestStatus : viewOnly ? "View only" : request?.isCurrentVersion &&
                    file.status === "preview_ready"
                      ? requestStatus
                      : file.status === "preview_ready"
                        ? "PDF generated"
                        : "Draft"}
                  </span>
                  {!viewOnly && <ArrowRight
                    className="hidden h-4 w-4 shrink-0 text-muted-foreground sm:block"
                    aria-hidden="true"
                  />}
                </RowHeader>
                {!viewOnly && onDeleteDraft && <div className="flex max-w-full flex-col items-start gap-1 sm:items-end">
                  {canDeleteDraft && <Button type="button" variant="outline" size="sm" aria-label={`Delete draft: ${file.title}`} disabled={busy} onClick={event => { if (canDeleteDraft) onDeleteDraft({ id: file.id, title: file.title, revision: file.revision! }, event.currentTarget); }}>Delete draft</Button>}
                  {!canDeleteDraft && <p className="max-w-xs text-xs leading-5 text-muted-foreground">{hasSentHistory || file.canDeleteDraft === false ? "Retained file: signing requests and sent-file history cannot be deleted." : "Deletion eligibility unavailable. Refresh files to check."}</p>}
                </div>}
                {signing && (
                  <div className="w-full space-y-2 text-xs leading-5 text-muted-foreground">
                    {!viewOnly && <p>
                      {file.status === "draft"
                        ? "Current draft · not sent"
                        : !request?.isCurrentVersion
                          ? "Current PDF · not sent"
                          : "Current PDF · signing request created"}
                    </p>}
                    {request && requestStatus && (
                      <p>
                        Latest request · version {request.versionNumber} ·{" "}
                        {requestStatus}
                      </p>
                    )}
                    {readOnlyRequestId && <p className="rounded-md border border-blue-200 bg-blue-50/60 p-2 text-foreground dark:border-blue-800 dark:bg-blue-950/20">View signing status and exact sent PDF · read only. Recipient controls and private signing links are unavailable here.</p>}
                    {signing.awaitingSignatures &&
                      request?.status !== "active" && (
                        <p>
                          Earlier request awaiting signatures · reopen file for
                          details
                        </p>
                      )}
                    {completed && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <span className="inline-flex items-center gap-1 font-medium text-foreground">
                          <Check className="h-3 w-3" aria-hidden="true" />
                          Completed · version {completed.versionNumber}
                          {completed.completedAt != null
                            ? ` · ${new Date(completed.completedAt).toLocaleDateString()}`
                            : ""}
                        </span>
                        {completedUrl && (
                          <a
                            href={completedUrl}
                            download
                            rel="noopener noreferrer"
                            className="font-semibold text-blue-700 underline underline-offset-2 dark:text-blue-300"
                            aria-label={`Download signed PDF, version ${completed.versionNumber}, ${file.title}`}
                          >
                            Download signed PDF
                          </a>
                        )}
                        {auditUrl && (
                          <a
                            href={auditUrl}
                            download
                            rel="noopener noreferrer"
                            className="underline underline-offset-2"
                            aria-label={`Download audit record, version ${completed.versionNumber}, ${file.title}`}
                          >
                            Audit record
                          </a>
                        )}
                        {!completedUrl && (
                          <span>
                            {viewOnly ? "Signed PDF unavailable. Retry or contact the file owner." : "Reopen file for completed request details."}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
      </section>
      {standalone && (
        <div className="avow-library-note">
          <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Built for the complete record. Sent versions stay frozen; later
            changes require a new version and fresh signatures.
          </p>
        </div>
      )}
    </div>
  );
}
