import { useEffect, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ShieldCheck, Plus, Trash2, CheckCircle2, Clock3, Mail } from "lucide-react";
import type { AvowDraft, AvowVersion } from "@shared/avowprint";
import type { AvowRequest } from "@shared/avowprintNative";

export function AvowRecipients({ draft, onChange, disabled }: { draft: AvowDraft; onChange: (next: AvowDraft) => void; disabled: boolean }) {
  const update = (id: string, patch: Partial<AvowDraft["recipients"][number]>) => onChange({ ...draft, recipients: draft.recipients.map(r => r.id === id ? { ...r, ...patch } : r) });
  return <section className="rounded-xl border border-border bg-card p-4 text-card-foreground space-y-4" aria-label="Recipients and routing">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">Recipients & routing</h3><p className="text-xs text-muted-foreground">A separate private link for each recipient. No Whip account needed.</p></div><Button size="sm" variant="outline" disabled={disabled || draft.recipients.length >= 30} onClick={() => onChange({ ...draft, recipients: [...draft.recipients, { id: crypto.randomUUID(), name: "", email: "", role: "signer", order: draft.recipients.filter(r => r.role === "signer").length + 1, authentication: "email" }] })}><Plus className="h-4 w-4" />Add recipient</Button></div>
    <label className="block text-sm font-medium">Signing order<select value={draft.routing} disabled={disabled} onChange={e => onChange({ ...draft, routing: e.target.value as AvowDraft["routing"] })} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3"><option value="sequential">Sequential — one signer at a time</option><option value="parallel">Parallel — everyone may sign</option><option value="mixed">By stage — same-stage signers together</option></select></label>
    {!draft.recipients.length && <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900 dark:bg-blue-950/30 dark:text-blue-200">Add the claimant or other signers, then place their fields on the PDF.</p>}
    {draft.recipients.map((r, index) => <div key={r.id} className="rounded-lg border border-border bg-background p-3 space-y-3">
      <div className="flex items-center justify-between"><span className="text-xs font-semibold text-muted-foreground">RECIPIENT {index + 1}</span><Button size="sm" variant="ghost" aria-label={`Remove recipient ${index + 1}`} disabled={disabled} onClick={() => onChange({ ...draft, recipients: draft.recipients.filter(v => v.id !== r.id), fields: draft.fields.filter(v => v.recipientId !== r.id) })}><Trash2 className="h-4 w-4" /></Button></div>
      <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-medium">Full name<Input value={r.name} disabled={disabled} onChange={e => update(r.id, { name: e.target.value })} autoComplete="off" /></label><label className="text-xs font-medium">Email<Input type="email" value={r.email} disabled={disabled} onChange={e => update(r.id, { email: e.target.value })} autoComplete="off" /></label></div>
      <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-medium">Role<select className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2" disabled={disabled} value={r.role} onChange={e => { const role = e.target.value as "signer" | "cc"; onChange({ ...draft, recipients: draft.recipients.map(v => v.id === r.id ? { ...v, role } : v), fields: role === "cc" ? draft.fields.filter(v => v.recipientId !== r.id) : draft.fields }); }}><option value="signer">Signer</option><option value="cc">Copy only</option></select></label>{r.role === "signer" && draft.routing !== "parallel" && <label className="text-xs font-medium">{draft.routing === "mixed" ? "Stage" : "Order"}<Input type="number" min={1} max={100} value={r.order} disabled={disabled} onChange={e => update(r.id, { order: Math.max(1, Math.min(100, Number(e.target.value) || 1)) })} /></label>}</div>
      <p className="text-xs text-muted-foreground flex items-center gap-1"><Mail className="h-3 w-3" />Private email link · confirms link access, not independent legal identity.</p>
    </div>)}
  </section>;
}

export function AvowRequestHistory({ documentId, enabled, refreshKey = 0 }: { documentId: string; enabled: boolean; refreshKey?: number }) {
  const requests = trpc.avowprintSigning.requests.useQuery({ documentId }, { enabled, retry: false, refetchInterval: enabled ? 30000 : false });
  const voidMutation = trpc.avowprintSigning.void.useMutation();
  const retry = trpc.avowprintSigning.retryDelivery.useMutation();
  const [error, setError] = useState<string | null>(null);
  const live = useRef(true); const lock = useRef(false);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  // refreshKey changes the parent after a send; an explicit refetch also runs there.
  void refreshKey;
  async function action(request: AvowRequest, kind: "void" | "retry") {
    if (!live.current || lock.current) return;
    lock.current = true; setError(null);
    try {
      if (kind === "void") { const reason = window.prompt(`Void ${request.avowId}? Previous signatures and audit history will be retained. Enter a reason:`); if (!reason?.trim()) return; await voidMutation.mutateAsync({ id: request.id, reason: reason.trim() }); }
      else await retry.mutateAsync({ id: request.id });
      if (live.current) await requests.refetch();
    } catch (e) { if (live.current) setError(e instanceof Error ? e.message : "The request could not be updated."); }
    finally { lock.current = false; }
  }
  return <section className="rounded-xl border border-border bg-card p-4 text-card-foreground space-y-4" aria-label="Signing request history">
    <div className="flex flex-wrap justify-between items-center gap-2"><div><h3 className="font-semibold flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-teal-600" />Signing requests</h3><p className="text-xs text-muted-foreground">Every sent version and its earlier signatures stay with this file.</p></div><Button variant="outline" size="sm" onClick={() => void requests.refetch()} disabled={requests.isFetching}>Refresh</Button></div>
    {requests.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading signing history…</p>}
    {(requests.error || error) && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error || requests.error?.message}</p>}
    {(requests.isFetchedAfterMount ? requests.data : undefined)?.length === 0 && <p className="text-sm text-muted-foreground">No signing requests have been sent from this file.</p>}
    {(requests.isFetchedAfterMount ? requests.data : undefined)?.map(request => <article key={request.id} className="rounded-lg border border-border bg-background p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-semibold text-sm">{request.avowId}</p><p className="text-xs text-muted-foreground">Version {request.versionNumber} · {new Date(request.createdAt).toLocaleString()}</p></div><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${request.status === "completed" ? "bg-teal-100 text-teal-900" : "bg-slate-100 text-slate-800"}`}>{request.status}</span></div>
      <div className="space-y-2">{request.recipients.map(recipient => <div key={recipient.id} className="flex items-start gap-2 text-sm">{recipient.status === "signed" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" /> : <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />}<div className="min-w-0"><p className="break-words">{recipient.name} <span className="text-muted-foreground">· {recipient.role === "cc" ? "copy only" : recipient.status}{request.nextRecipientIds.includes(recipient.id) ? " · up next" : ""}</span></p><p className="text-xs text-muted-foreground break-all">{recipient.email}</p>{recipient.signedAt && <p className="text-xs text-muted-foreground">Signed {new Date(recipient.signedAt).toLocaleString()}</p>}{recipient.delivery === "accepted" && <p className="text-xs text-muted-foreground">Email accepted by Gmail; inbox delivery not confirmed.</p>}{recipient.delivery === "pending" && recipient.deliveryError && <p className="text-xs text-amber-800 dark:text-amber-200">{recipient.deliveryError}</p>}{recipient.delivery === "failed" && <p className="text-xs text-red-700 dark:text-red-300">{recipient.deliveryError || "Invitation email failed."}</p>}</div></div>)}</div>
      <div className="flex flex-wrap gap-2">{request.completedUrl && <a className="rounded-md bg-teal-700 px-3 py-2 text-xs font-semibold text-white focus-visible:ring-2" href={request.completedUrl} download>Download signed PDF</a>}{request.auditUrl && <a className="rounded-md border border-border px-3 py-2 text-xs font-medium focus-visible:ring-2" href={request.auditUrl} download>Audit history</a>}{request.status === "active" && <><Button variant="outline" size="sm" disabled={voidMutation.isPending || retry.isPending} onClick={() => void action(request, "retry")}>Retry failed delivery</Button><Button variant="outline" size="sm" disabled={voidMutation.isPending || retry.isPending} onClick={() => void action(request, "void")}>Void request</Button></>}</div>
      <details className="text-xs"><summary className="cursor-pointer font-medium">Audit events & seal</summary><div className="mt-2 space-y-2"><p className="break-all text-muted-foreground">Original SHA-256: {request.sourceSha256}</p>{request.completedSha256 && <p className="break-all text-muted-foreground">Signed SHA-256: {request.completedSha256}</p>}{request.certificateFingerprint && <p className="break-all text-muted-foreground">Seal certificate: {request.certificateFingerprint}</p>}<p className="text-muted-foreground">{request.trust === "self-issued" ? "Whip self-issued integrity certificate; not automatically Adobe/public-CA trusted." : "Organization-configured signing certificate."}</p>{request.events.map(event => <p key={event.id}><time>{new Date(event.occurredAt).toLocaleString()}</time> · {event.description}</p>)}</div></details>
    </article>)}
  </section>;
}

export function VersionHistory({ versions }: { versions: AvowVersion[] }) {
  return <details className="rounded-xl border border-border bg-card p-4 text-card-foreground"><summary className="cursor-pointer text-sm font-semibold">Frozen PDF history ({versions.length})</summary><div className="mt-3 space-y-3">{versions.map(v => <div key={v.id} className="text-xs"><a href={v.url} target="_blank" rel="noopener noreferrer" className="font-medium underline">Version {v.number} · {v.pages} pages · {new Date(v.createdAt).toLocaleString()}</a><p className="mt-1 break-all text-muted-foreground">SHA-256 {v.sha256}</p></div>)}{!versions.length && <p className="text-sm text-muted-foreground">Generate a PDF to retain the first version.</p>}</div></details>;
}
