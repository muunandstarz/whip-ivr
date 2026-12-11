import React from "react";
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
      <Button type="button" variant="outline" onClick={onBack}>Back to files</Button>
      <Button type="button" variant="outline" disabled={query.isFetching || !requestId.test(id)} onClick={() => void query.refetch()}>Refresh signing status</Button>
    </div>
    <h2 tabIndex={-1} className="text-xl font-semibold">Signing status · read only</h2>
    <p className="text-sm text-muted-foreground">This is the sent request, not an editable draft. Sender controls and private signing links are not available here. Viewing this page does not mark a recipient as viewed.</p>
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
      <p className="text-sm">{request.avowId} · Version {request.versionNumber} · {status}</p>
      <p className="text-xs text-muted-foreground">{request.claimNumber || "Independent document"} · Sent {time(request.createdAt)} · {request.routing} routing</p>
      <p className="text-xs text-muted-foreground">Expires {time(request.expiresAt)}{request.completedAt != null ? ` · Completed ${time(request.completedAt)}` : ""}</p>
    </div>
    <div className="space-y-4" aria-label="Recipient signing progress">
      {request.recipients.map(recipient => <article key={recipient.id} className="rounded-lg border border-border p-3">
        <h4 className="font-semibold">{recipient.name} <span className="font-normal text-muted-foreground">· {recipient.role === "cc" ? "Copy only" : recipient.status}{request.nextRecipientIds.includes(recipient.id) && !recipient.revoked ? " · up next" : ""}</span></h4>
        <p className="break-all text-xs text-muted-foreground">{recipient.email}</p>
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
      <p className="text-xs text-muted-foreground">The original frozen PDF sent with this request, before signatures. It does not change when the owner edits a newer draft. Earlier signatures are retained separately; completed signed copies remain below when available.</p>
      <p className="break-all text-xs text-muted-foreground">Source SHA-256: {request.sourceSha256}</p>
      {source ? <><a href={source} download rel="noopener noreferrer" className="text-sm font-semibold underline">Download exact sent PDF</a><DocgenPdfPreview title={`Exact sent PDF, version ${request.versionNumber}`} src={source} filename={`AvowPrint-${request.avowId}-sent.pdf`} allowDownload={false} className="h-[65vh] w-full rounded-md border border-border" /></> : <p role="status">The exact sent PDF is unavailable. Refresh signing status.</p>}
    </section>
    <div className="flex flex-wrap gap-4 text-sm">
      {completed && <a href={completed} download rel="noopener noreferrer" className="font-semibold underline">Download signed PDF</a>}
      {audit && <a href={audit} download rel="noopener noreferrer" className="underline">Audit record</a>}
    </div>
  </div>;
}
