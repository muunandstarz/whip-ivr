import React, { useState } from "react";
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

export const COMPANY_VISIBILITY =
  "All authorized company workspace members can see every new file, including drafts, original uploads, previews and completed copies. Existing Claims and Total Loss files are not included.";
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
  return `${labels[request.status]}${request.isCurrentVersion ? "" : " · earlier version"}`;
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
  files?: AvowSummary[];
  mine: boolean;
  onMine: (mine: boolean) => void;
  query: string;
  onQuery: (query: string) => void;
  loading: boolean;
  refreshing: boolean;
  creating: boolean;
  error: string | null;
  onCreate: () => void;
  onRefresh: () => void;
  onOpen: (id: string) => void;
};
export function CompanyAvowLibrary({
  files,
  mine,
  onMine,
  query,
  onQuery,
  loading,
  refreshing,
  creating,
  error,
  onCreate,
  onRefresh,
  onOpen,
}: Props) {
  const [filter, setFilter] = useState<CompanyFileFilter>("All");
  const visible = files?.filter(file => companyFileMatches(file, filter));
  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-border bg-card p-6 text-card-foreground sm:p-8">
        <p className="avow-eyebrow">COMPANY DOCUMENT WORKSPACE</p>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-5">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-foreground">
              Documents. Signatures. One shared record.
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
              Prepare a PDF, collect signatures with private recipient links,
              and keep the native signing history and completed copy together.
            </p>
          </div>
          <Button
            className="gap-2 bg-orange-600 text-white hover:bg-orange-700"
            disabled={creating}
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
      <section aria-label="Company file library" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="flex gap-1 rounded-lg border border-border bg-card p-1"
            aria-label="File ownership"
          >
            <Button
              variant={mine ? "ghost" : "secondary"}
              aria-pressed={!mine}
              onClick={() => onMine(false)}
            >
              Company files
            </Button>
            <Button
              variant={mine ? "secondary" : "ghost"}
              aria-pressed={mine}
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
                variant={filter === value ? "secondary" : "ghost"}
                size="sm"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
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
        <p className="text-xs text-muted-foreground">
          {mine
            ? "Files you created. You control preparation and sending; completed copies stay read-only."
            : "Every company workspace file. Only its sender can edit, send, correct recipients, void requests, set reminders or delete a never-sent draft."}
        </p>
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
                : filter === "All"
                  ? "No files yet"
                  : `No ${filter.toLowerCase()} files`}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {query
                ? "Try a different title or reference."
                : "Create a document or choose another status filter."}
            </p>
          </div>
        )}
        {!loading &&
          !error &&
          visible?.map(file => {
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
                    <p className="mt-1 break-all text-xs text-muted-foreground">
                      {file.avowId}
                      {file.ownerName ? ` · ${file.ownerName}` : ""}
                    </p>
                    <p className="mt-2 text-sm">{companyFileStatus(file)}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Updated {new Date(file.updatedAt).toLocaleString()}
                    </p>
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
    </div>
  );
}
