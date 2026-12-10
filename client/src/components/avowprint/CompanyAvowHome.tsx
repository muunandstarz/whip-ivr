import React from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock3,
  FileSignature,
  Files,
  FileText,
  Layers3,
  PenLine,
  Plus,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { COMPANY_VISIBILITY } from "./CompanyAvowLibrary";
import type {
  CompanyAvowDashboardStats,
  CompanyAvowDashboardRecentDocument,
  CompanyAvowDashboardStatus,
} from "@shared/avowWorkspaceDashboard";

const statusLabels: Record<CompanyAvowDashboardStatus, string> = {
  draft: "Draft",
  preview_ready: "Preview ready",
  awaiting_signatures: "Awaiting signatures",
  completing: "Finalizing signed PDF",
  completed: "Completed",
  declined: "Declined",
  voided: "Voided",
  expired: "Expired",
};
export type CompanyAvowHomeProps = {
  name: string;
  stats?: CompanyAvowDashboardStats;
  recentFiles?: CompanyAvowDashboardRecentDocument[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  creating: boolean;
  createDisabled: boolean;
  createError: string | null;
  refreshRequired: boolean;
  onRefresh: () => void;
  onCreate: (source: "upload" | "write") => void;
  onDocuments: (filter?: "Pending") => void;
  onTemplates: () => void;
  onWorkflows: () => void;
  onOpen: (id: string) => void;
  /** Supplied only when the separate real Drive integration is available. */
  onDriveImport?: () => void;
};

function statusTone(file: CompanyAvowDashboardRecentDocument) {
  if (file.status === "completed") return "complete";
  if (file.status === "awaiting_signatures" || file.status === "completing")
    return "pending";
  if (
    file.status === "declined" ||
    file.status === "voided" ||
    file.status === "expired"
  )
    return "attention";
  return "draft";
}

export function CompanyAvowHome({
  name,
  stats,
  recentFiles,
  loading,
  refreshing,
  error,
  creating,
  createDisabled,
  createError,
  refreshRequired,
  onRefresh,
  onCreate,
  onDocuments,
  onTemplates,
  onWorkflows,
  onOpen,
  onDriveImport,
}: CompanyAvowHomeProps) {
  const ready = !loading && !error && !!stats && !!recentFiles;
  const cards = [
    {
      label: "Company documents",
      count: stats?.totalDocuments,
      icon: Files,
      tone: "blue",
    },
    { label: "Drafts", count: stats?.drafts, icon: FileText, tone: "blue" },
    {
      label: "Awaiting signatures",
      count: stats?.awaitingSignatures,
      icon: Clock3,
      tone: "amber",
    },
    {
      label: "Completed documents",
      count: stats?.completed,
      icon: CheckCircle2,
      tone: "teal",
    },
    {
      label: "Needs attention",
      count: stats?.attention,
      icon: AlertCircle,
      tone: "amber",
    },
  ];
  return (
    <div className="company-home">
      <section
        className="company-home__hero"
        aria-labelledby="company-home-title"
      >
        <div>
          <p className="company-home__eyebrow">YOUR COMPANY WORKSPACE</p>
          <h1 id="company-home-title">
            {name.trim() ? `Welcome, ${name.trim()}.` : "Welcome to AvowPrint."}
          </h1>
          <p>
            Prepare your next document. Keep every company file and its signing
            history in one place.
          </p>
          <div className="company-home__hero-actions">
            <Button
              className="company-home__primary"
              disabled={creating || createDisabled}
              onClick={() => onCreate("upload")}
            >
              <Plus aria-hidden="true" />
              {creating ? "Creating…" : "New document"}
            </Button>
            <Button variant="outline" onClick={() => onDocuments("Pending")}>
              <Clock3 aria-hidden="true" />
              View awaiting signatures
            </Button>
            {onDriveImport && (
              <Button
                variant="outline"
                disabled={creating || createDisabled}
                onClick={onDriveImport}
              >
                Import from Drive
              </Button>
            )}
          </div>
        </div>
        <div className="company-home__hero-note">
          <FileSignature aria-hidden="true" />
          <span>
            Start a draft.
            <br />
            Review before sending.
          </span>
        </div>
      </section>

      {(error || createError) && (
        <div role="alert" className="company-home__error">
          {error && <p>Could not load the company overview. {error}</p>}
          {createError && <p>{createError}</p>}
          <Button
            variant="outline"
            disabled={refreshing || creating}
            onClick={onRefresh}
          >
            {refreshRequired
              ? "Refresh before another change"
              : "Retry overview"}
          </Button>
        </div>
      )}
      <section
        aria-label="Company document statistics"
        className="company-home__stats"
        aria-busy={loading || refreshing}
      >
        {cards.map(({ label, count, icon: Icon, tone }) => (
          <article className="company-home__stat" key={label}>
            <div
              className={`company-home__stat-icon company-home__stat-icon--${tone}`}
            >
              <Icon aria-hidden="true" />
            </div>
            <div>
              <p>{label}</p>
              <strong>{ready ? count?.toLocaleString() : "—"}</strong>
            </div>
          </article>
        ))}
      </section>
      {loading && (
        <p role="status" className="company-home__loading">
          Loading company overview…
        </p>
      )}
      {!loading && !error && !ready && (
        <p role="status">
          Company overview is not available yet. Refresh to check again.
        </p>
      )}
      {refreshing && !loading && (
        <p role="status" className="company-home__loading">
          Updating company overview…
        </p>
      )}

      <section
        className="company-home__start"
        aria-labelledby="company-start-title"
      >
        <div className="company-home__section-heading">
          <h2 id="company-start-title">Start something new</h2>
          <p>Choose how to prepare your draft.</p>
        </div>
        <div className="company-home__shortcuts">
          <button
            className="company-home__shortcut"
            disabled={creating || createDisabled}
            onClick={() => onCreate("write")}
          >
            <span className="company-home__shortcut-icon">
              <PenLine aria-hidden="true" />
            </span>
            <span>
              <strong>Write from scratch</strong>
              <span>Compose a document in the native editor.</span>
            </span>
            <ArrowRight aria-hidden="true" />
          </button>
          <button className="company-home__shortcut" onClick={onTemplates}>
            <span className="company-home__shortcut-icon">
              <Layers3 aria-hidden="true" />
            </span>
            <span>
              <strong>Use template</strong>
              <span>Choose shared text for a new document.</span>
            </span>
            <ArrowRight aria-hidden="true" />
          </button>
          <button className="company-home__shortcut" onClick={onWorkflows}>
            <span className="company-home__shortcut-icon">
              <FileSignature aria-hidden="true" />
            </span>
            <span>
              <strong>Use workflow</strong>
              <span>Start with saved steps and signing roles.</span>
            </span>
            <ArrowRight aria-hidden="true" />
          </button>
        </div>
      </section>

      <section
        className="company-home__recent"
        aria-labelledby="company-recent-title"
      >
        <div className="company-home__section-heading company-home__section-heading--row">
          <div>
            <h2 id="company-recent-title">Recent company files</h2>
            <p>Visible to all verified company users.</p>
          </div>
          <div className="company-home__recent-actions">
            <Button
              variant="ghost"
              disabled={refreshing || creating}
              onClick={onRefresh}
              aria-label="Refresh company overview"
            >
              <RefreshCw aria-hidden="true" />
            </Button>
            <Button variant="outline" onClick={() => onDocuments()}>
              View all documents
              <ArrowRight aria-hidden="true" />
            </Button>
          </div>
        </div>
        {ready && recentFiles.length === 0 && (
          <div className="company-home__empty">
            <FileText aria-hidden="true" />
            <h3>No company files yet</h3>
            <p>Create a document or use a shared template to get started.</p>
          </div>
        )}
        {ready &&
          recentFiles.map(file => (
            <article className="company-home__file" key={file.id}>
              <FileText
                className="company-home__file-icon"
                aria-hidden="true"
              />
              <div className="company-home__file-copy">
                <h3>{file.title}</h3>
                <p>{file.ownerName}</p>
                <p>Updated {new Date(file.updatedAt).toLocaleString()}</p>
              </div>
              <span
                className={`company-home__status company-home__status--${statusTone(file)}`}
              >
                {statusLabels[file.status]}
              </span>
              <Button
                variant="outline"
                aria-label={`Open file: ${file.title}`}
                disabled={refreshing || creating}
                onClick={() => onOpen(file.id)}
              >
                Open
                <ArrowRight aria-hidden="true" />
              </Button>
            </article>
          ))}
        {!ready && (
          <p className="company-home__unavailable">
            {loading
              ? "Loading recent files…"
              : "Recent files are unavailable until the overview loads."}
          </p>
        )}
      </section>
      <p className="company-home__visibility">{COMPANY_VISIBILITY}</p>
    </div>
  );
}
