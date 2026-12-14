import React from "react";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import DocgenPdfPreview from "@/components/DocgenPdfPreview";
import { trpc } from "@/lib/trpc";
import type { AvowDocument } from "@shared/avowprint";
import type { AvowRequest } from "@shared/avowprintNative";
import { VersionHistory } from "./AvowSigningPanel";
import { AvowSignerProgress } from "./AvowSignerProgress";
import { nativeCopyUrl } from "./CompanyAvowLibrary";
import { AvowCompositionPreview } from "./AvowCompositionEditor";

export function CompanyAvowReadOnlyContent({
  file,
  requests,
  onBack,
}: {
  file: AvowDocument;
  requests: AvowRequest[];
  onBack: () => void;
}) {
  const preview = file.currentVersion ?? file.versions[0];
  return (
    <div className="space-y-5">
      <header>
        <Button
          variant="ghost"
          size="sm"
          className="-ml-3 gap-2"
          onClick={onBack}
        >
          <ArrowLeft className="h-4 w-4" />
          Company files
        </Button>
        <h1 className="mt-2 break-words text-2xl font-semibold tracking-tight">
          {file.title}
        </h1>
        <p className="mt-2 break-all text-xs text-muted-foreground">
          Revision {file.revision} ·{" "}
          {file.status === "preview_ready" ? "Preview ready" : "Draft"}
        </p>
      </header>
      <p className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-100">
        Read-only company file. Only the sender controls changes and signing
        requests. Completed versions and signed evidence cannot be edited.
      </p>
      {file.draft.composition && (
        <section
          aria-label="Saved draft text"
          className="rounded-xl border border-border bg-card p-5 text-card-foreground space-y-3"
        >
          <h2 className="text-lg font-semibold">Saved draft text</h2>
          <p className="text-xs text-muted-foreground">
            Current saved wording. Frozen previews and sent versions below stay unchanged.
          </p>
          {file.draft.composition.format && <p className="text-xs text-muted-foreground">Authoring layout only — not the frozen PDF or signature placement.</p>}
          {file.draft.composition.body ? (
            <AvowCompositionPreview body={file.draft.composition.body} format={file.draft.composition.format} />
          ) : (
            <p className="text-sm text-muted-foreground">No document text saved yet.</p>
          )}
        </section>
      )}
      <section
        aria-label="Signing status and completed copies"
        className="space-y-4"
      >
        <h2 className="text-lg font-semibold">
          Signing status &amp; completed copies
        </h2>
        {!requests.length && (
          <p className="text-sm text-muted-foreground">
            No signing requests have been sent. This file is{" "}
            {file.status === "preview_ready" ? "preview ready" : "a draft"}.
          </p>
        )}
        {requests.map(request => {
          const completed = nativeCopyUrl(
            request.id,
            request.completedUrl,
            "completed"
          );
          const audit = nativeCopyUrl(request.id, request.auditUrl, "audit");
          return (
            <article
              key={request.id}
              className="rounded-xl border border-border bg-card p-5 text-card-foreground space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold">Signing request · Version {request.versionNumber}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Version {request.versionNumber} · Sent{" "}
                    {new Date(request.createdAt).toLocaleString()}
                  </p>
                </div>
                <span className="rounded-full bg-secondary px-3 py-1 text-xs font-semibold">
                  {request.status}
                </span>
              </div>
              {request.recipients.map(recipient => (
                <AvowSignerProgress
                  key={recipient.id}
                  recipient={recipient}
                  upNext={request.nextRecipientIds.includes(recipient.id)}
                />
              ))}
              {(completed || audit) && (
                <div className="flex flex-wrap gap-4 text-sm font-medium">
                  {completed && (
                    <a href={completed} className="underline" download>
                      Download completed signed PDF
                    </a>
                  )}
                  {audit && (
                    <a href={audit} className="underline" download>
                      Download audit history
                    </a>
                  )}
                </div>
              )}
              <details className="text-xs">
                <summary className="cursor-pointer font-semibold">
                  Audit events &amp; seal
                </summary>
                <div className="mt-3 space-y-2">
                  <p className="break-all text-muted-foreground">
                    Original SHA-256: {request.sourceSha256}
                  </p>
                  {request.completedSha256 && (
                    <p className="break-all text-muted-foreground">
                      Signed SHA-256: {request.completedSha256}
                    </p>
                  )}
                  {request.certificateFingerprint && (
                    <p className="break-all text-muted-foreground">
                      Seal certificate: {request.certificateFingerprint}
                    </p>
                  )}
                  <p className="text-muted-foreground">
                    {request.trust === "self-issued"
                      ? "Whip self-issued integrity certificate; not automatically Adobe/public-CA trusted."
                      : "Organization-configured signing certificate."}
                  </p>
                  {request.events.map(event => (
                    <p key={event.id}>
                      <time>{new Date(event.occurredAt).toLocaleString()}</time>{" "}
                      · {event.description}
                    </p>
                  ))}
                </div>
              </details>
            </article>
          );
        })}
      </section>
      {preview && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">
            Frozen preview · version {preview.number}
          </h2>
          <DocgenPdfPreview
            src={preview.url}
            filename={preview.filename}
            title={`Company file version ${preview.number}`}
            className="h-[65vh] min-h-[420px]"
          />
        </section>
      )}
      <VersionHistory versions={file.versions} />
      <details className="rounded-xl border border-border bg-card p-4 text-card-foreground">
        <summary className="cursor-pointer text-sm font-semibold">
          Retained original uploads ({file.assets.length})
        </summary>
        <div className="mt-3 space-y-3">
          {file.assets.map(asset => (
            <p key={asset.id} className="text-xs">
              <a
                href={asset.url}
                target="_blank"
                rel="noopener noreferrer"
                className="break-words font-medium underline"
              >
                {asset.filename} · {asset.pages} pages
              </a>
              <span className="mt-1 block break-all text-muted-foreground">
                SHA-256 {asset.sha256}
              </span>
            </p>
          ))}
          {!file.assets.length && (
            <p className="text-sm text-muted-foreground">
              No originals uploaded yet.
            </p>
          )}
        </div>
      </details>
      <details className="rounded-xl border border-border bg-card p-4 text-card-foreground">
        <summary className="cursor-pointer text-sm font-semibold">
          File activity ({file.events.length})
        </summary>
        <div className="mt-3 space-y-2 text-xs">
          {file.events.map(event => (
            <p key={event.id}>
              <time>{new Date(event.occurredAt).toLocaleString()}</time> ·{" "}
              {event.description}
              {event.actorName ? ` · ${event.actorName}` : ""}
            </p>
          ))}
        </div>
      </details>
    </div>
  );
}

export function CompanyAvowReadOnly({
  id,
  onBack,
}: {
  id: string;
  onBack: () => void;
}) {
  const document = trpc.avowprint.get.useQuery(
    { id },
    { retry: false, refetchOnMount: "always" }
  );
  const requests = trpc.avowprintSigning.requests.useQuery(
    { documentId: id },
    { retry: false, refetchOnMount: "always", refetchInterval: 30000 }
  );
  const error = document.error?.message || requests.error?.message;
  const ready =
    document.isFetchedAfterMount &&
    requests.isFetchedAfterMount &&
    !error &&
    document.data &&
    requests.data;
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          className="gap-2"
          disabled={document.isFetching || requests.isFetching}
          onClick={() =>
            void Promise.all([document.refetch(), requests.refetch()])
          }
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh status
        </Button>
      </div>
      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 p-5 text-sm"
        >
          <p>{error}</p>
          <Button variant="outline" className="mt-3" onClick={onBack}>
            Back to files
          </Button>
        </div>
      ) : ready ? (
        <CompanyAvowReadOnlyContent
          file={document.data!}
          requests={requests.data!}
          onBack={onBack}
        />
      ) : (
        <p role="status" className="p-6 text-sm text-muted-foreground">
          Loading the saved file and native signing history…
        </p>
      )}
    </div>
  );
}
