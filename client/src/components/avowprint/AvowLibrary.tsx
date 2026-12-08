import React from "react";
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
import type { AvowDocument } from "@shared/avowprint";

type LibraryFile = Pick<
  AvowDocument,
  "id" | "title" | "claimNumber" | "avowId" | "status" | "updatedAt"
>;
type Props = {
  kind: "total_loss" | "standalone";
  files?: LibraryFile[];
  query: string;
  onQuery: (value: string) => void;
  onCreate: () => void;
  onOpen: (id: string) => void;
  onRetry: () => void;
  creating: boolean;
  loading: boolean;
  error: string | null;
};

/** Presentation only: ownership, mount freshness and all operations stay in the workspace. */
export function AvowLibrary({
  kind,
  files,
  query,
  onQuery,
  onCreate,
  onOpen,
  onRetry,
  creating,
  loading,
  error,
}: Props) {
  const standalone = kind === "standalone";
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
            {standalone ? "AvowPrint" : "Total Loss Settlement Packets"}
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
              : "One saved file for the letter, release, state power of attorney, supporting documents and every signing request."}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
            <Button
              disabled={creating}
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
        <div className="avow-library__toolbar">
          <div>
            <h2 className="text-base font-semibold">Your saved files</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Drafts, reviewed PDFs and their signing history.
            </p>
          </div>
          <Input
            aria-label="Search saved files"
            placeholder="Search title, claim or AvowPrint ID"
            className="w-full sm:max-w-xs"
            value={query}
            onChange={event => onQuery(event.target.value)}
          />
        </div>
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
            Loading your files…
          </p>
        )}
        {files?.length === 0 && (
          <div className="avow-empty">
            <div className="avow-empty__icon">
              <FolderOpen className="h-7 w-7" aria-hidden="true" />
            </div>
            <p className="mt-5 text-base font-semibold">
              {query.trim()
                ? "No matching files."
                : "Your next signature starts here."}
            </p>
            <p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
              {query.trim()
                ? "Try another title, claim reference or AvowPrint ID."
                : "Create your first file to prepare a PDF for signature. Your saved documents and request history will appear here."}
            </p>
          </div>
        )}
        {files?.map(file => (
          <button
            key={file.id}
            onClick={() => onOpen(file.id)}
            className="avow-file-row"
          >
            <span className="avow-file-row__icon">
              <FileText className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block break-words text-sm font-semibold">
                {file.title}
              </span>
              <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                {file.claimNumber || "Independent document"} · Updated{" "}
                {new Date(file.updatedAt).toLocaleString()}
              </span>
              <span className="mt-1 block break-all text-[11px] text-muted-foreground">
                {file.avowId}
              </span>
            </span>
            <span className="avow-file-row__status">
              {file.status === "preview_ready" && (
                <Check className="h-3 w-3" aria-hidden="true" />
              )}
              {file.status === "preview_ready" ? "PDF generated" : "Draft"}
            </span>
            <ArrowRight
              className="hidden h-4 w-4 shrink-0 text-muted-foreground sm:block"
              aria-hidden="true"
            />
          </button>
        ))}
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
