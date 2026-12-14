import React from "react";
import { Download, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import DocgenPdfPreview from "@/components/DocgenPdfPreview";
import type { AvowTeamRequest } from "@shared/avowprintTeam";

const labels = {
  active: "Awaiting signatures", completing: "Finalizing signed PDF",
  completed: "Completed", declined: "Declined", voided: "Voided",
};
const time = (value?: number) => value != null && Number.isFinite(value) ? new Date(value).toLocaleString() : null;
const requestId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function teamArtifactUrl(id: string, value: string | undefined, kind: "source" | "completed" | "audit") {
  if (!requestId.test(id)) return undefined;
  const expected = `/api/avowprint/requests/${encodeURIComponent(id)}/${kind}`;
  return value === expected ? expected : undefined;
}

/** No editable document query, mutation hooks, field overlays or signer tokens. */
export function AvowTeamSigningView({ id, onBack }: { id: string; onBack: () => void }) {
  const query = trpc.avowprintSigning.teamRequest.useQuery({ id }, {
    enabled: requestId.test(id), retry: false, refetchOnMount: "always",
    refetchInterval: 30_000,
  });
  // Do not flash cached staff metadata or PDF URLs before this mount is authorized.
  const request = !query.error && query.isFetchedAfterMount && query.data?.id === id ? query.data : undefined;
  return <section aria-label="Read-only team signing status" className="space-y-4 rounded-xl border border-border bg-card p-5 text-card-foreground">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Button type="button" variant="outline" className="min-h-11" onClick={onBack}>Back to files</Button>
      <Button type="button" variant="outline" size="icon" className="h-11 w-11" aria-label="Refresh signing status" title="Refresh signing status" disabled={query.isFetching || !requestId.test(id)} onClick={() => void query.refetch()}><RefreshCw aria-hidden="true" /><span className="sr-only">Refresh signing status</span></Button>
    </div>
    <h2 tabIndex={-1} className="text-xl font-semibold">Signing status · read only</h2>
    <p className="text-sm text-muted-foreground">Sent request · no editing, sender controls or private signing links.</p>
    <details className="text-sm text-muted-foreground"><summary className="cursor-pointer">About this view</summary><p className="mt-2">Viewing this page does not mark a recipient as viewed. The sent PDF and earlier signatures stay unchanged when the owner edits a newer draft.</p></details>
    {!requestId.test(id) && <p role="alert">This signing request identifier is invalid.</p>}
    {query.isFetching && <p role="status">Loading signing status…</p>}
    {query.error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">Signing status is unavailable. Refresh or return to the file library.</p>}
    {request && <AvowTeamSigningDetails request={request} />}
  </section>;
}

export function AvowTeamSigningDetails({ request }: { request: AvowTeamRequest }) {
  const source = teamArtifactUrl(request.id, request.sourceUrl, "source");
  const completed = teamArtifactUrl(request.id, request.completedUrl, "completed");
  const audit = teamArtifactUrl(request.id, request.auditUrl, "audit");
  const status = request.status === "active" && request.expiresAt <= Date.now() ? "Expired" : labels[request.status];
  return <div className="space-y-5">
    <div><h3 className="break-words text-lg font-semibold">{request.title}</h3>
      <p className="text-sm">Version {request.versionNumber} · {status}</p>
      <p className="text-xs text-muted-foreground">{request.claimNumber || "Independent document"} · Sent {time(request.createdAt)} · {request.routing} routing</p>
      <p className="text-xs text-muted-foreground">Expires {time(request.expiresAt)}{request.completedAt != null ? ` · Completed ${time(request.completedAt)}` : ""}</p>
    </div>
    <div className="space-y-4" aria-label="Recipient signing progress">
      {request.recipients.map(recipient => <article key={recipient.id} className="rounded-lg border border-border p-3">
        <h4 className="font-semibold">{recipient.name} <span className="font-normal text-muted-foreground">· {recipient.role === "cc" ? "Copy only" : recipient.status}{request.nextRecipientIds.includes(recipient.id) && !recipient.revoked ? " · up next" : ""}</span></h4>
        <p className="break-all text-xs text-muted-foreground">{recipient.email}</p>
        {recipient.role === "signer" && <p className="text-xs text-muted-foreground">Signer{request.routing !== "parallel" ? ` · ${request.routing === "mixed" ? "Stage" : "Order"} ${recipient.order}` : ""}</p>}
        <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-2" aria-label={`Signing progress for ${recipient.name}`}>
          <div><dt className="font-semibold">Signing document opened</dt><dd>{time(recipient.viewedAt) ? `Viewed · ${time(recipient.viewedAt)}` : "No document view recorded"}</dd></div>
          <div><dt className="font-semibold">Signature</dt><dd>{recipient.declinedAt != null ? `Declined · ${time(recipient.declinedAt)}` : recipient.status === "signed" ? `Signed${time(recipient.signedAt) ? ` · ${time(recipient.signedAt)}` : " — timestamp unavailable"}` : recipient.role === "cc" ? "No signature required" : recipient.revoked ? "Signing link revoked" : recipient.status === "waiting" ? "Waiting for signing turn" : "Awaiting signature"}</dd></div>
          <div><dt className="font-semibold">Invitation email</dt><dd>{recipient.delivery === "accepted" ? "Email accepted by Gmail; inbox delivery not confirmed." : recipient.delivery === "failed" ? "Email send failed" : recipient.delivery === "pending" ? "Delivery pending or unconfirmed" : "No email acceptance recorded"}{time(recipient.invitedAt) ? ` · Invitation recorded ${time(recipient.invitedAt)}` : ""}</dd></div>
          <div><dt className="font-semibold">Email opened</dt><dd>Not tracked. Signing-link views are recorded separately.</dd></div>
        </dl>
      </article>)}
    </div>
    <section aria-label="Exact sent PDF" className="space-y-3">
      <h3 className="font-semibold">Exact sent PDF · version {request.versionNumber}</h3>
      <details className="text-xs text-muted-foreground"><summary className="cursor-pointer font-medium">Sent PDF details</summary><div className="mt-2 space-y-2"><p>The original frozen PDF sent with this request, before signatures. Earlier signatures and completed copies are retained separately.</p><p className="break-all">AvowPrint ID: {request.avowId}</p><p className="break-all">Source SHA-256: {request.sourceSha256}</p></div></details>
      {source ? <><a href={source} download rel="noopener noreferrer" aria-label={`Download exact sent PDF, version ${request.versionNumber}`} title={`Download exact sent PDF, version ${request.versionNumber}`} className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-border focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"><Download className="h-4 w-4" aria-hidden="true" /><span className="sr-only">Download exact sent PDF</span></a><DocgenPdfPreview title={`Exact sent PDF, version ${request.versionNumber}`} src={source} filename={`AvowPrint-${request.avowId}-sent.pdf`} allowDownload={false} className="h-[65vh] w-full rounded-md border border-border" /></> : <p role="status">The exact sent PDF is unavailable. Refresh signing status.</p>}
    </section>
    <div className="flex flex-wrap gap-2 text-sm">
      {completed && <a href={completed} download rel="noopener noreferrer" aria-label={`Download signed PDF, version ${request.versionNumber}`} title={`Download signed PDF, version ${request.versionNumber}`} className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-border focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"><Download className="h-4 w-4" aria-hidden="true" /><span className="sr-only">Download signed PDF</span></a>}
      {audit && <a href={audit} download rel="noopener noreferrer" aria-label={`Download audit record, version ${request.versionNumber}`} title={`Download audit record, version ${request.versionNumber}`} className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-border focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"><ShieldCheck className="h-4 w-4" aria-hidden="true" /><span className="sr-only">Audit record</span></a>}
    </div>
  </div>;
}
