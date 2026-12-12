import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  FileSignature,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AvowSummary } from "@shared/avowprint";
import type { CompanyAvowDashboardCategory, CompanyAvowDashboardStatus } from "@shared/avowWorkspaceDashboard";
import {
  CompanyAvowFolders,
  type CompanyFolderActions,
} from "./CompanyAvowFolders";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const COMPANY_VISIBILITY =
  "Company-visible files are shared; confidential files are visible only to their creator.";
export type CompanyLibraryFile = AvowSummary & {
  ownerUserId: number;
  folderId: string | null;
  folderName: string | null;
  confidential?: boolean;
  dashboardStatus?: CompanyAvowDashboardStatus;
};
const dashboardCategoryLabels: Record<CompanyAvowDashboardCategory, string> = {
  drafts: "Drafts",
  awaitingSignatures: "Awaiting signatures",
  completed: "Completed documents",
  attention: "Needs attention",
};
const dashboardEmptyLabels: Record<CompanyAvowDashboardCategory, string> = {
  drafts: "No drafts",
  awaitingSignatures: "No documents awaiting signatures",
  completed: "No completed documents",
  attention: "No documents needing attention",
};
const dashboardStatusLabels: Record<CompanyAvowDashboardStatus, string> = {
  draft: "Draft", preview_ready: "Preview ready", awaiting_signatures: "Awaiting signatures",
  completing: "Finalizing signed PDF", completed: "Completed", declined: "Declined", voided: "Voided", expired: "Expired",
};
export type CompanyFileFilter = "All" | "Drafts" | "Pending" | "Completed";
export function companyFileMatches(
  file: AvowSummary,
  filter: CompanyFileFilter
) {
  if (filter === "Completed")
    return file.status === "completed" || !!file.signing?.latestCompleted;
  if (filter === "Pending")
    return (
      file.signing?.awaitingSignatures === true ||
      file.signing?.latestRequest?.status === "completing"
    );
  if (filter === "Drafts")
    return (
      file.status !== "completed" &&
      (!file.signing?.latestRequest ||
        !file.signing.latestRequest.isCurrentVersion)
    );
  return true;
}
export function companyFileStatus(file: AvowSummary) {
  const request = file.signing?.latestRequest;
  if (!request)
    return file.status === "completed"
      ? "Completed"
      : file.status === "preview_ready"
        ? "Preview ready"
        : "Draft";
  const labels = {
    active: "Awaiting signatures",
    completing: "Finalizing signed PDF",
    completed: "Completed",
    declined: "Declined",
    voided: "Voided",
  };
  const label =
    request.status === "active" && request.expiresAt <= Date.now()
      ? "Expired"
      : labels[request.status];
  return `${label}${request.isCurrentVersion ? "" : " · earlier version"}`;
}
export function nativeCopyUrl(
  id: string,
  url: string | undefined,
  kind: "completed" | "audit"
) {
  const expected = `/api/avowprint/requests/${encodeURIComponent(id)}/${kind}`;
  return url === expected ? expected : undefined;
}

type Props = {
  files?: CompanyLibraryFile[];
  currentUserId: number;
  requestedFilter?: CompanyFileFilter;
  navigationKey?: number;
  dashboardCategory?: CompanyAvowDashboardCategory;
  onClearDashboardCategory?: () => void;
  folderActions: CompanyFolderActions;
  onMove: (
    file: CompanyLibraryFile,
    folderId: string | null
  ) => Promise<boolean>;
  mine: boolean;
  onMine: (mine: boolean) => void;
  query: string;
  onQuery: (query: string) => void;
  loading: boolean;
  refreshing: boolean;
  creating: boolean;
  createDisabled: boolean;
  error: string | null;
  notice: string | null;
  onCreate: () => void;
  onRefresh: () => void;
  onOpen: (id: string) => void;
};
export function CompanyAvowLibrary({
  files,
  currentUserId,
  requestedFilter,
  navigationKey,
  dashboardCategory,
  onClearDashboardCategory,
  folderActions,
  onMove,
  mine,
  onMine,
  query,
  onQuery,
  loading,
  refreshing,
  creating,
  createDisabled,
  error,
  notice,
  onCreate,
  onRefresh,
  onOpen,
}: Props) {
  const [filter, setFilter] = useState<CompanyFileFilter>(
    requestedFilter || "All"
  );
  useEffect(() => {
    if (requestedFilter) setFilter(requestedFilter);
  }, [requestedFilter, navigationKey]);
  const [moving, setMoving] = useState<CompanyLibraryFile | null>(null);
  const [destination, setDestination] = useState("");
  const moveBlocked =
    folderActions.busy ||
    folderActions.refreshRequired ||
    !folderActions.folders;
  // Home categories are exact server results, not the legacy historical tabs.
  const visible = dashboardCategory ? files : files?.filter(file => companyFileMatches(file, filter));
  return (
    <div className="company-library space-y-6">
      <section className="rounded-2xl border border-border bg-card p-6 text-card-foreground sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-foreground">
              Documents
            </h1>
          </div>
          <Button
            className="company-home__primary gap-2"
            disabled={creating || createDisabled}
            onClick={onCreate}
          >
            <Plus className="h-4 w-4" />
            {creating ? "Creating…" : "New document"}
          </Button>
        </div>
        <p className="mt-5 max-w-3xl text-xs leading-5 text-muted-foreground">
          {COMPANY_VISIBILITY}
        </p>
      </section>
      <CompanyAvowFolders {...folderActions} />
      <section aria-label="Company file library" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="flex gap-1 rounded-lg border border-border bg-card p-1"
            aria-label="File ownership"
          >
            <Button
              variant={mine ? "ghost" : "secondary"}
              aria-pressed={!mine}
              disabled={folderActions.busy}
              onClick={() => onMine(false)}
            >
              Company files
            </Button>
            <Button
              variant={mine ? "secondary" : "ghost"}
              aria-pressed={mine}
              disabled={folderActions.busy}
              onClick={() => onMine(true)}
            >
              My files
            </Button>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            disabled={refreshing || creating}
            onClick={onRefresh}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {refreshing ? "Refreshing…" : "Refresh files"}
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="flex flex-wrap gap-2"
            aria-label="File status filters"
          >
            {(["All", "Drafts", "Pending", "Completed"] as const).map(value => (
              <Button
                key={value}
                variant={!dashboardCategory && filter === value ? "secondary" : "ghost"}
                size="sm"
                aria-pressed={!dashboardCategory && filter === value}
                onClick={() => {
                  onClearDashboardCategory?.();
                  setFilter(value);
                }}
              >
                {value}
              </Button>
            ))}
          </div>
          <label className="relative w-full sm:w-72">
            <Search
              aria-hidden="true"
              className="absolute left-3 top-3 h-4 w-4 text-muted-foreground"
            />
            <span className="sr-only">Search company files</span>
            <Input
              value={query}
              maxLength={256}
              onChange={event => onQuery(event.target.value)}
              placeholder="Search title or reference"
              className="pl-9"
            />
          </label>
        </div>
        {dashboardCategory && (
          <div aria-label="Home document category" className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm">
            <p><strong>{dashboardCategoryLabels[dashboardCategory]}</strong> · Current document stage</p>
            <Button variant="outline" size="sm" onClick={() => {
              setFilter("All");
              onClearDashboardCategory?.();
            }}>Clear category</Button>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          {mine
            ? "Your documents. Completed copies are read-only."
            : "Only the sender can edit, send or manage signing requests, or delete a never-sent draft."}
        </p>
        {notice && (
          <p role="status" className="text-sm text-teal-800 dark:text-teal-200">
            {notice}
          </p>
        )}
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 dark:bg-red-950/30 dark:text-red-200"
          >
            <p>{error}</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              disabled={refreshing}
              onClick={onRefresh}
            >
              Retry loading files
            </Button>
          </div>
        )}
        {loading && (
          <p role="status" className="p-6 text-sm text-muted-foreground">
            Loading company files…
          </p>
        )}
        {!loading && !error && visible?.length === 0 && (
          <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center">
            <FileSignature className="mx-auto h-7 w-7 text-muted-foreground" />
            <h2 className="mt-3 font-semibold">
              {query
                ? "No matching files"
                : dashboardCategory
                  ? dashboardEmptyLabels[dashboardCategory]
                  : filter === "All"
                  ? "No files yet"
                  : `No ${filter.toLowerCase()} files`}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {query
                ? "Try a different title or reference."
                : dashboardCategory
                  ? "No company documents currently match this category. Clear the category to view all stages."
                  : "Create a document or choose another status filter."}
            </p>
          </div>
        )}
        {!loading &&
          !error &&
          visible?.map(file => {
            const currentStatus = dashboardCategory ? file.dashboardStatus : undefined;
            const statusLabel = currentStatus ? dashboardStatusLabels[currentStatus] : companyFileStatus(file);
            const pending = currentStatus
              ? currentStatus === "awaiting_signatures" || currentStatus === "completing"
              : companyFileMatches(file, "Pending");
            const completion = file.signing?.latestCompleted;
            const completedUrl =
              completion &&
              nativeCopyUrl(
                completion.id,
                completion.completedUrl,
                "completed"
              );
            const auditUrl =
              completion &&
              nativeCopyUrl(completion.id, completion.auditUrl, "audit");
            return (
              <article
                key={file.id}
                className="rounded-xl border border-border bg-card p-5 text-card-foreground"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <h2 className="break-words font-semibold">{file.title}</h2>
                    {file.ownerUserId === currentUserId && file.confidential === true && (
                      <span className="mt-2 inline-flex rounded-md border border-border bg-muted px-2 py-1 text-xs font-medium">Confidential</span>
                    )}
                    <p className="mt-1 break-all text-xs text-muted-foreground">
                      {file.avowId}
                      {file.ownerName ? ` · ${file.ownerName}` : ""}
                    </p>
                    <p
                      className={`company-library__status mt-2 text-xs${statusLabel.startsWith("Completed") ? " company-library__status--completed" : pending ? " company-library__status--pending" : ""}`}
                    >
                      {statusLabel}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Updated {new Date(file.updatedAt).toLocaleString()}
                    </p>
                    <p className="mt-2 break-words text-xs text-muted-foreground">
                      Folder: {file.folderName || "Unfiled"}
                    </p>
                    {file.ownerUserId === currentUserId && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="mt-2"
                        disabled={moveBlocked}
                        aria-label={`Move file: ${file.title}`}
                        onClick={() => {
                          setMoving(file);
                          setDestination(file.folderId || "");
                        }}
                      >
                        Move to folder
                      </Button>
                    )}
                  </div>
                  <Button
                    variant="outline"
                    className="gap-2"
                    aria-label={`Open file: ${file.title}`}
                    onClick={() => onOpen(file.id)}
                  >
                    Open file
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
                {(completedUrl || auditUrl) && (
                  <div className="mt-4 flex flex-wrap gap-4 text-xs font-medium">
                    {completedUrl && (
                      <a href={completedUrl} className="underline" download>
                        Completed PDF · version {completion?.versionNumber}
                      </a>
                    )}
                    {auditUrl && (
                      <a href={auditUrl} className="underline" download>
                        Audit history
                      </a>
                    )}
                  </div>
                )}
              </article>
            );
          })}
      </section>
      <Dialog
        open={!!moving}
        onOpenChange={open => {
          if (!open && !folderActions.busy) setMoving(null);
        }}
      >
        <DialogContent
          showCloseButton={!folderActions.busy}
          onEscapeKeyDown={event => {
            if (folderActions.busy) event.preventDefault();
          }}
          onPointerDownOutside={event => {
            if (folderActions.busy) event.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>Move file to a shared folder</DialogTitle>
            <DialogDescription>
              Organize “{moving?.title}”. Only the sender can move this file,
              including after completion. The document, signed PDF and signing
              history stay unchanged.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={event => {
              event.preventDefault();
              if (
                moving &&
                !moveBlocked &&
                destination !== (moving.folderId || "")
              )
                void onMove(moving, destination || null).then(success => {
                  if (success) setMoving(null);
                });
            }}
          >
            <p className="break-words text-xs text-muted-foreground">
              Current folder: {moving?.folderName || "Unfiled"}
            </p>
            <label className="block text-sm font-medium">
              Destination folder
              <select
                aria-label="Destination folder"
                value={destination}
                disabled={moveBlocked}
                onChange={event => setDestination(event.target.value)}
                className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3"
              >
                <option value="">Unfiled</option>
                {folderActions.folders?.map(folder => (
                  <option key={folder.id} value={folder.id}>
                    {folder.name}
                  </option>
                ))}
              </select>
            </label>
            {folderActions.operationError && (
              <p
                role="alert"
                className="text-sm text-red-700 dark:text-red-300"
              >
                {folderActions.operationError}
              </p>
            )}
            {folderActions.refreshRequired && (
              <Button
                type="button"
                variant="outline"
                disabled={folderActions.busy}
                onClick={() =>
                  void folderActions.onRefresh().then(success => {
                    if (success) setMoving(null);
                  })
                }
              >
                Refresh files and folders
              </Button>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={folderActions.busy}
                onClick={() => setMoving(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  moveBlocked || destination === (moving?.folderId || "")
                }
              >
                {folderActions.busy ? "Moving…" : "Confirm move"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
