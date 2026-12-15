import React, { useCallback, useEffect, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ShieldCheck, Plus, Trash2, CheckCircle2, Clock3, Mail, Download, RefreshCw } from "lucide-react";
import type { AvowDraft, AvowVersion } from "@shared/avowprint";
import { validateRecipientForSend } from "@shared/avowprint";
import type { AvowRequest } from "@shared/avowprintNative";
import AvowRecipientCorrection, { restoreAvowHistoryFocus } from "./AvowRecipientCorrection";
import { AvowSignerProgress } from "./AvowSignerProgress";
import { AvowSignerReminder } from "./AvowSignerReminder";
import CompanyAvowRecipientsSidebar, { type CompanyAvowRecipientsSidebarProps } from "./CompanyAvowRecipientsSidebar";
import { AvowDeliveryStatus } from "./AvowDeliveryStatus";

export function AvowRecipients({ draft, onChange, disabled, compact = false, selectedRecipientId, onSelectedRecipientChange }: CompanyAvowRecipientsSidebarProps & { compact?: boolean }) {
  const update = (id: string, patch: Partial<AvowDraft["recipients"][number]>) => onChange({ ...draft, recipients: draft.recipients.map(r => r.id === id ? { ...r, ...patch } : r) });
  if (compact) return <CompanyAvowRecipientsSidebar draft={draft} onChange={onChange} disabled={disabled} selectedRecipientId={selectedRecipientId} onSelectedRecipientChange={onSelectedRecipientChange} />;
  return <section className="rounded-xl border border-border bg-card p-4 text-card-foreground space-y-4" aria-label="Recipients and routing">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">Recipients & routing</h3>{!compact && <p className="text-xs text-muted-foreground">A separate private link for each recipient. No Whip account needed.</p>}</div><Button size="sm" variant="outline" disabled={disabled || draft.recipients.length >= 30} onClick={() => onChange({ ...draft, recipients: [...draft.recipients, { id: crypto.randomUUID(), name: "", email: "", role: "signer", order: draft.recipients.filter(r => r.role === "signer").length + 1, authentication: "email" }] })}><Plus className="h-4 w-4" />Add recipient</Button></div>
    {compact ? <p className="text-sm text-muted-foreground">Add each signer’s name and email, then choose who signs first.</p> : <>
      <p className="text-xs text-muted-foreground">Changing these draft fields affects the next generated version. To correct contact information on an active sent request, use Correct recipient in Signing requests.</p>
      <p className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-100"><strong>Required before Place fields.</strong> Complete every recipient’s full name and email, then confirm the signing order. You can generate an early preview, but field placement waits until this section is complete.</p>
      <p className="text-xs text-muted-foreground">You can save or preview with unfinished contacts. Before sending, complete every signer and copy recipient, or remove unused rows. Any recipient change requires a fresh generated preview and review.</p>
    </>}
    <label className="block text-sm font-medium">Signing order<select value={draft.routing} disabled={disabled} onChange={e => onChange({ ...draft, routing: e.target.value as AvowDraft["routing"] })} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3"><option value="sequential">Sequential — one signer at a time</option><option value="parallel">Parallel — everyone may sign</option><option value="mixed">By stage — same-stage signers together</option></select></label>
    {!draft.recipients.length && !compact && <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900 dark:bg-blue-950/30 dark:text-blue-200">Add the claimant or other signers, then place their fields on the PDF.</p>}
    {draft.recipients.map((r, index) => { const errors = validateRecipientForSend(r, index); const messageId = `avow-recipient-${r.id}-validation`; return <div key={r.id} className="rounded-lg border border-border bg-background p-3 space-y-3">
      <div className="flex items-center justify-between"><span className="text-xs font-semibold text-muted-foreground">RECIPIENT {index + 1}</span><Button size="sm" variant="ghost" aria-label={`Remove recipient ${index + 1}`} disabled={disabled} onClick={() => onChange({ ...draft, recipients: draft.recipients.filter(v => v.id !== r.id), fields: draft.fields.filter(v => v.recipientId !== r.id) })}><Trash2 className="h-4 w-4" /></Button></div>
      <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-medium">Full name<Input aria-label={`Recipient ${index + 1} full name`} aria-describedby={errors.length ? messageId : undefined} value={r.name} maxLength={256} disabled={disabled} onChange={e => update(r.id, { name: e.target.value })} autoComplete="off" /></label><label className="text-xs font-medium">Email<Input aria-label={`Recipient ${index + 1} email`} aria-describedby={errors.length ? messageId : undefined} type="email" value={r.email} maxLength={320} disabled={disabled} onChange={e => update(r.id, { email: e.target.value })} autoComplete="off" /></label></div>
      <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-medium">Role<select className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2" disabled={disabled} value={r.role} onChange={e => { const role = e.target.value as "signer" | "cc"; onChange({ ...draft, recipients: draft.recipients.map(v => v.id === r.id ? { ...v, role } : v), fields: role === "cc" ? draft.fields.filter(v => v.recipientId !== r.id) : draft.fields }); }}><option value="signer">Signer</option><option value="cc">Copy only</option></select></label>{r.role === "signer" && draft.routing !== "parallel" && <label className="text-xs font-medium">{draft.routing === "mixed" ? "Stage" : "Order"}<Input type="number" min={1} max={100} value={r.order} disabled={disabled} onChange={e => update(r.id, { order: Math.max(1, Math.min(100, Number(e.target.value) || 1)) })} /></label>}</div>
      {errors.length > 0 && <p id={messageId} role="status" className="text-xs text-amber-800 dark:text-amber-200">Before sending: {errors.join(" ")}</p>}
      {!compact && <p className="text-xs text-muted-foreground flex items-center gap-1"><Mail className="h-3 w-3" />Private email link · confirms link access, not independent legal identity.</p>}
    </div>; })}
  </section>;
}

export function AvowRequestHistory({ documentId, enabled, refreshKey = 0, expectedSent = false, compact = true }: { documentId: string; enabled: boolean; refreshKey?: number; expectedSent?: boolean; compact?: boolean }) {
  const requests = trpc.avowprintSigning.requests.useQuery({ documentId }, { enabled, retry: false, refetchInterval: enabled ? 30000 : false });
  const voidMutation = trpc.avowprintSigning.void.useMutation();
  const retry = trpc.avowprintSigning.retryDelivery.useMutation();
  const resend = trpc.avowprintSigning.resendSigner.useMutation();
  const [selected, setSelected] = useState<{ request: AvowRequest; recipientId: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [correctionBusy, setCorrectionBusy] = useState(false);
  const cancelResend = useRef<HTMLButtonElement>(null);
  const resendTrigger = useRef<HTMLButtonElement | null>(null);
  const refreshHistory = useRef<HTMLButtonElement>(null);
  const historyHeading = useRef<HTMLHeadingElement>(null);
  const correctionFocus = useRef<{ trigger: HTMLButtonElement | null } | null>(null);
  const selectedRequest = requests.data?.find(r => r.id === selected?.request.id) ?? selected?.request;
  const selectedRecipient = selectedRequest?.recipients.find(r => r.id === selected?.recipientId);
  const pending = working || correctionBusy || resend.isPending || retry.isPending || voidMutation.isPending;
  const pendingRef = useRef(pending); pendingRef.current = pending;
  const restoreResendFocus = useCallback(() => {
    if (selected || pending || !resendTrigger.current) return;
    restoreAvowHistoryFocus(resendTrigger.current, refreshHistory.current, historyHeading.current);
  }, [selected, pending]);
  useEffect(() => { restoreResendFocus(); }, [restoreResendFocus]);
  const restoreCorrectionFocus = useCallback((trigger: HTMLButtonElement | null) => {
    if (!live.current) return;
    correctionFocus.current = { trigger };
    if (pendingRef.current) return;
    restoreAvowHistoryFocus(trigger, refreshHistory.current, historyHeading.current);
    correctionFocus.current = null;
  }, []);
  useEffect(() => {
    if (!pending && correctionFocus.current) restoreCorrectionFocus(correctionFocus.current.trigger);
  }, [pending, restoreCorrectionFocus]);
  const [error, setError] = useState<string | null>(null);
  const live = useRef(true); const lock = useRef(false);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const onCorrectionBusyChange = useCallback((busy: boolean) => {
    if (!live.current) return;
    lock.current = busy; setCorrectionBusy(busy);
    if (busy) { resendTrigger.current = null; setError(null); setNotice(null); }
  }, []);
  // refreshKey changes the parent after a send; an explicit refetch also runs there.
  void refreshKey;
  async function action(request: AvowRequest, kind: "void" | "retry") {
    if (!live.current || lock.current) return;
    lock.current = true; setWorking(true); setError(null); setNotice(null);
    try {
      if (kind === "void") { const reason = window.prompt(`Void version ${request.versionNumber} of ${compact ? request.title : request.avowId}? Previous signatures and audit history will be retained. Enter a reason:`); if (!reason?.trim()) return; await voidMutation.mutateAsync({ id: request.id, reason: reason.trim() }); }
      else {
        const updated = await retry.mutateAsync({ id: request.id });
        if (live.current) setNotice(updated.deliveryProgress?.awaitingCompletion ? "Signatures remain saved; completion still needs attention." : "Recovery checked. Accepted or uncertain emails were not blindly resent.");
      }
      if (live.current) {
        try {
          const refreshed = await requests.refetch();
          if (refreshed.error) throw refreshed.error;
        } catch {
          if (live.current) setNotice("The action was confirmed, but signing history could not refresh. Refresh status before another attempt.");
        }
      }
    } catch (e) { if (live.current) setError(e instanceof Error ? e.message : "The request could not be updated."); }
    finally { lock.current = false; if (live.current) setWorking(false); }
  }
  async function resendSelected() {
    if (!selectedRequest || selectedRequest.status !== "active" || selectedRequest.expiresAt <= Date.now() || !selectedRecipient?.resend?.allowed || selectedRecipient.role !== "signer" || selectedRecipient.status === "signed" || selectedRecipient.signedAt != null || lock.current || !live.current) return;
    lock.current = true; setWorking(true); setError(null); setNotice(null);
    try {
      const result = await resend.mutateAsync({ id: selectedRequest.id, recipientId: selectedRecipient.id, invitationAttempts: selectedRecipient.resend.invitationAttempts });
      const recipient = result.recipients.find(r => r.id === selectedRecipient.id);
      if (live.current) { setSelected(null); setNotice(recipient?.delivery === "accepted" ? `Signing link resent to ${selectedRecipient.email}. Email accepted by Gmail; inbox delivery not confirmed.` : recipient?.deliveryError || "Invitation delivery is pending. Refresh signing history before another attempt."); }
    } catch (e) { if (live.current) setError(e instanceof Error ? e.message : "Could not resend the signing link. Refresh status before trying again."); }
    finally { try { if (live.current) await requests.refetch(); } catch { if (live.current) setError("Could not refresh signing history. Refresh before another resend."); } finally { lock.current = false; if (live.current) setWorking(false); } }
  }
  return <section className="rounded-xl border border-border bg-card p-4 text-card-foreground space-y-4" aria-label="Signing request history">
    <div className="flex flex-wrap justify-between items-center gap-2"><div><h3 ref={historyHeading} tabIndex={-1} className="font-semibold flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-teal-600" aria-hidden="true" />Signing requests</h3><p className="text-sm text-muted-foreground">Sent versions and signatures are retained.</p></div><Button ref={refreshHistory} variant="outline" size="icon" className="h-11 w-11" aria-label="Refresh signing history" title="Refresh signing history" onClick={() => { if (!lock.current && live.current) void requests.refetch(); }} disabled={requests.isFetching || pending}><RefreshCw aria-hidden="true" /><span className="sr-only">Refresh</span></Button></div>
    <details className="text-sm text-muted-foreground"><summary className="cursor-pointer">About signed records</summary><p className="mt-2">If someone already signed incorrectly, create a new version and collect fresh signatures. Signed records cannot be changed or reopened.</p></details>
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {requests.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading signing history…</p>}
    {(requests.error || error) && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error || requests.error?.message}</p>}
    {(requests.isFetchedAfterMount ? requests.data : undefined)?.length === 0 && <p className="text-sm text-muted-foreground">{expectedSent ? "A signing request has been saved. Refresh to load its recipient status." : "No signing requests have been sent from this file."}</p>}
    {(requests.isFetchedAfterMount ? requests.data : undefined)?.map(request => <article key={request.id} className="rounded-lg border border-border bg-background p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-semibold text-sm">{compact ? "Signing request" : request.avowId} · Version {request.versionNumber}</p><p className="text-xs text-muted-foreground">{new Date(request.createdAt).toLocaleString()}</p></div><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${request.status === "completed" ? "bg-teal-100 text-teal-900" : "bg-slate-100 text-slate-800"}`}>{request.status}</span></div>
      <AvowDeliveryStatus request={request} />
      <div className="space-y-4">{request.recipients.map(recipient => <div key={recipient.id} className="flex items-start gap-2 text-sm">{recipient.status === "signed" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" /> : <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />}<div className="min-w-0 flex-1"><AvowSignerProgress recipient={recipient} upNext={request.nextRecipientIds.includes(recipient.id)} />{recipient.role === "signer" && recipient.status !== "signed" && recipient.signedAt == null && request.status === "active" && <div className="mt-2 flex flex-wrap items-start gap-2"><div className="space-y-1"><Button variant="outline" size="sm" aria-label={`Resend signing link to ${recipient.name}`} disabled={pending || !recipient.resend?.allowed} onClick={event => { if (lock.current) return; resendTrigger.current = event.currentTarget; setError(null); setSelected({ request, recipientId: recipient.id }); }}>Resend signing link</Button>{recipient.resend?.reason && <p className="text-xs text-muted-foreground">{recipient.resend.reason}</p>}</div><AvowRecipientCorrection request={request} recipient={recipient} disabled={pending} onBusyChange={onCorrectionBusyChange} onRefresh={() => requests.refetch()} onNotice={setNotice} onRestoreFocus={restoreCorrectionFocus} /><AvowSignerReminder request={request} recipient={recipient} disabled={pending} onBusyChange={onCorrectionBusyChange} onRefresh={() => requests.refetch()} onNotice={setNotice} onRestoreFocus={restoreCorrectionFocus} /></div>}</div></div>)}</div>
      <div className="flex flex-wrap gap-2">{request.completedUrl && <a className="inline-flex h-11 w-11 items-center justify-center rounded-md bg-teal-700 text-white focus-visible:ring-2" aria-label={`Download signed PDF, version ${request.versionNumber}`} title={`Download signed PDF, version ${request.versionNumber}`} href={request.completedUrl} download><Download className="h-4 w-4" aria-hidden="true" /><span className="sr-only">Download signed PDF</span></a>}{request.auditUrl && <a className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-border focus-visible:ring-2" aria-label={`Download audit history, version ${request.versionNumber}`} title={`Download audit history, version ${request.versionNumber}`} href={request.auditUrl} download><ShieldCheck className="h-4 w-4" aria-hidden="true" /><span className="sr-only">Audit history</span></a>}{!["voided", "declined"].includes(request.status) && (request.deliveryProgress?.canRetry ?? request.status === "active") && <Button variant="outline" size="sm" className="min-h-11" disabled={pending} onClick={() => void action(request, "retry")}>{request.deliveryProgress?.awaitingCompletion || request.status === "completing" ? "Retry completion" : request.status === "completed" ? "Retry final copies" : "Retry failed delivery"}</Button>}{request.status === "active" && <Button variant="outline" size="sm" className="min-h-11" disabled={pending} onClick={() => void action(request, "void")}>Void request</Button>}</div>
      <details className="text-xs"><summary className="cursor-pointer font-medium">Audit events &amp; seal</summary><div className="mt-2 space-y-2"><p className="break-all text-muted-foreground">AvowPrint ID: {request.avowId}</p><p className="break-all text-muted-foreground">Request ID: {request.id}</p><p className="break-all text-muted-foreground">Original SHA-256: {request.sourceSha256}</p>{request.completedSha256 && <p className="break-all text-muted-foreground">Signed SHA-256: {request.completedSha256}</p>}{request.certificateFingerprint && <p className="break-all text-muted-foreground">Seal certificate: {request.certificateFingerprint}</p>}<p className="text-muted-foreground">{request.trust === "self-issued" ? "Whip self-issued integrity certificate; not automatically Adobe/public-CA trusted." : "Organization-configured signing certificate."}</p>{request.events.map(event => <p key={event.id}><time>{new Date(event.occurredAt).toLocaleString()}</time> · {event.description}</p>)}</div></details>
    </article>)}
    <Dialog open={!!selected} onOpenChange={open => { if (!pending && !open) setSelected(null); }}><DialogContent onOpenAutoFocus={event => { event.preventDefault(); cancelResend.current?.focus(); }} onCloseAutoFocus={event => { event.preventDefault(); restoreResendFocus(); }}><DialogHeader><DialogTitle>Resend to this signer?</DialogTitle><DialogDescription>Email the existing private signing link only to {selectedRecipient?.name} at {selectedRecipient?.email}. No other signer will receive this resend.</DialogDescription></DialogHeader><p className="text-sm text-muted-foreground">The frozen PDF, earlier signatures and audit evidence stay unchanged. This cannot correct a signature already submitted; that requires a new version and fresh signatures.</p>{error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}{selectedRecipient?.resend?.reason && <p role="status" className="text-sm">{selectedRecipient.resend.reason}</p>}<DialogFooter><Button ref={cancelResend} variant="outline" disabled={pending} onClick={() => setSelected(null)}>Cancel</Button><Button disabled={pending || selectedRequest?.status !== "active" || !selectedRecipient?.resend?.allowed || selectedRecipient.status === "signed" || selectedRecipient.signedAt != null} onClick={() => void resendSelected()}>{pending ? "Resending…" : error ? "Retry selected signer" : "Resend signing link"}</Button></DialogFooter></DialogContent></Dialog>
  </section>;
}

export function VersionHistory({ versions }: { versions: AvowVersion[] }) {
  return <details className="rounded-xl border border-border bg-card p-4 text-card-foreground"><summary className="cursor-pointer text-sm font-semibold">Frozen PDF history ({versions.length})</summary><div className="mt-3 space-y-3">{versions.map(v => <div key={v.id} className="text-xs"><a href={v.url} target="_blank" rel="noopener noreferrer" className="font-medium underline">Version {v.number} · {v.pages} pages · {new Date(v.createdAt).toLocaleString()}</a><p className="mt-1 break-all text-muted-foreground">SHA-256 {v.sha256}</p></div>)}{!versions.length && <p className="text-sm text-muted-foreground">Generate a PDF to retain the first version.</p>}</div></details>;
}
