import React, { useEffect, useId, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { nativeCorrectRecipientSchema, type AvowRequest, type AvowSigner } from "@shared/avowprintNative";

type Contact = { name: string; email: string; invitationAttempts: number };
type Baseline = Contact & { requestId: string; recipientId: string };
export type AvowRecipientCorrectionProps = {
  request: AvowRequest;
  recipient: AvowSigner;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  onRefresh: () => Promise<unknown>;
  onNotice: (notice: string) => void;
  /** The history owner waits for cleanup, then focuses trigger → Refresh → heading. */
  onRestoreFocus: (trigger: HTMLButtonElement | null) => void;
};

/** Shared by resend and correction; never focus a detached or disabled action. */
export function restoreAvowHistoryFocus(trigger: HTMLButtonElement | null, refresh: HTMLButtonElement | null, heading: HTMLHeadingElement | null) {
  if (trigger?.isConnected && !trigger.disabled) trigger.focus();
  else if (refresh?.isConnected && !refresh.disabled) refresh.focus();
  else if (heading?.isConnected) heading.focus();
}

function contactKey(requestId: string, recipientId: string, contact: Contact) {
  return JSON.stringify([requestId, recipientId, contact.name, contact.email, contact.invitationAttempts]);
}

function correctionNotice(result: AvowRequest, recipientId: string) {
  const corrected = result.recipients.find(recipient => recipient.id === recipientId);
  const saved = "Recipient correction saved for this sent request only. The next draft's recipient fields were not changed.";
  if (!corrected) return `${saved} Refresh signing history to check invitation status.`;
  if (corrected.status === "waiting") return `${saved} ${corrected.name} is waiting for an earlier signing stage. The new link will be emailed when that stage becomes eligible; no invitation was sent now.`;
  if (corrected.delivery === "accepted") return `${saved} A new signing link for ${corrected.email} was accepted by Gmail; inbox delivery is not confirmed.`;
  if (corrected.delivery === "failed") return `${saved} The invitation email failed. ${corrected.deliveryError || "Use signing history to review delivery before retrying."}`;
  return `${saved} Invitation delivery is pending or unconfirmed. ${corrected.deliveryError || "Refresh signing history before another attempt."}`;
}

export default function AvowRecipientCorrection({ request, recipient, disabled, onBusyChange, onRefresh, onNotice, onRestoreFocus }: AvowRecipientCorrectionProps) {
  const correction = trpc.avowprintSigning.correctRecipient.useMutation();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const live = useRef(false);
  const lock = useRef(false);
  const savedKey = useRef<string | null>(null);
  const invalidated = useRef(false);
  const callbacks = useRef({ onBusyChange, onRestoreFocus });
  callbacks.current = { onBusyChange, onRestoreFocus };
  const [open, setOpen] = useState(false);
  const openRef = useRef(open); openRef.current = open;
  const [working, setWorking] = useState(false);
  const [baseline, setBaseline] = useState<Baseline | null>(null);
  const [name, setName] = useState(recipient.name);
  const [email, setEmail] = useState(recipient.email);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      // The history owner guards its own identity. Queue fallback focus if a
      // refresh retires this row, but retain its lock until async cleanup settles.
      if (openRef.current) callbacks.current.onRestoreFocus(trigger.current);
    };
  }, []);

  const current: Contact = { name: recipient.name, email: recipient.email, invitationAttempts: recipient.correction?.invitationAttempts ?? -1 };
  const key = contactKey(request.id, recipient.id, current);
  const eligible = request.status === "active" && recipient.role === "signer" && recipient.status !== "signed" && recipient.signedAt == null && !!recipient.correction?.allowed;
  if (open && baseline && (contactKey(baseline.requestId, baseline.recipientId, baseline) !== key || !eligible)) invalidated.current = true;
  const stale = invalidated.current;
  const pending = working || !!correction.isPending;
  const alreadySaved = saved === key;
  const reason = alreadySaved ? "Correction saved. Refresh signing history before correcting this recipient again." : recipient.correction?.reason || (!eligible ? "Recipient correction is unavailable. Refresh signing history for the current status." : null);
  const parsed = baseline ? nativeCorrectRecipientSchema.safeParse({ id: request.id, recipientId: recipient.id, expectedName: baseline.name, expectedEmail: baseline.email, invitationAttempts: baseline.invitationAttempts, name, email, confirmSamePerson: true }) : null;
  const nameProblem = parsed && !parsed.success && parsed.error.issues.some(issue => issue.path[0] === "name");
  const emailProblem = parsed && !parsed.success && parsed.error.issues.some(issue => issue.path[0] === "email");
  const unchanged = name.trim() === baseline?.name && email.trim() === baseline?.email;
  const canSubmit = eligible && !stale && !disabled && !pending && !alreadySaved && !!parsed?.success && confirmed && !unchanged;

  function begin() {
    if (disabled || lock.current || !eligible || savedKey.current === key) return;
    invalidated.current = false;
    setBaseline({ ...current, requestId: request.id, recipientId: recipient.id }); setName(recipient.name); setEmail(recipient.email);
    setConfirmed(false); setError(null); setOpen(true);
  }
  function close() {
    if (lock.current || pending) return;
    setOpen(false);
  }
  async function submit() {
    if (!live.current || lock.current || !canSubmit || !parsed?.success || savedKey.current === key) return;
    lock.current = true; setWorking(true); setError(null); onBusyChange(true);
    let succeeded = false;
    try {
      const result = await correction.mutateAsync(parsed.data);
      if (!live.current) return;
      succeeded = true;
      // Persist this before refetch. A refresh failure must never turn a committed
      // correction into a retryable mutation against stale contact/attempt data.
      savedKey.current = key; setSaved(key);
      onNotice(correctionNotice(result, recipient.id));
      try {
        const refreshed = await onRefresh();
        if (!live.current) return;
        // React Query may resolve refetch with an error result instead of rejecting.
        if (refreshed && typeof refreshed === "object" && "error" in refreshed && refreshed.error) throw refreshed.error;
      } catch {
        if (live.current) onNotice(`${correctionNotice(result, recipient.id)} Signing history could not be refreshed. The correction was saved; use Refresh to reload history, not another correction attempt.`);
      }
    } catch (failure) {
      if (live.current) setError(failure instanceof Error ? failure.message : "Could not correct this recipient. Your values are retained; review the error before retrying.");
    } finally {
      lock.current = false;
      // Releasing an existing operation is safe even when its row retired. The
      // history owner's live guard prevents touching a newly mounted identity.
      callbacks.current.onBusyChange(false);
      if (live.current) {
        setWorking(false);
        if (succeeded) setOpen(false);
      }
    }
  }

  return <>
    <div className="space-y-1">
      <Button ref={trigger} variant="outline" size="sm" aria-label={`Correct recipient ${recipient.name}`} aria-describedby={reason ? `${id}-reason` : undefined} disabled={disabled || pending || !eligible || alreadySaved} onClick={begin}>Correct recipient</Button>
      {reason && <p id={`${id}-reason`} className="text-xs text-muted-foreground">{reason}</p>}
    </div>
    <Dialog open={open} onOpenChange={next => { if (!next) close(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto" showCloseButton={!pending} onOpenAutoFocus={event => { event.preventDefault(); cancel.current?.focus(); }} onCloseAutoFocus={event => { event.preventDefault(); if (live.current) callbacks.current.onRestoreFocus(trigger.current); }} onEscapeKeyDown={event => { if (lock.current || pending) event.preventDefault(); }} onPointerDownOutside={event => { if (lock.current || pending) event.preventDefault(); }} onInteractOutside={event => { if (lock.current || pending) event.preventDefault(); }}>
        <DialogHeader><DialogTitle>Correct recipient contact information</DialogTitle><DialogDescription>Correct the same intended unsigned signer on this sent request only. This does not update recipient fields in the next draft.</DialogDescription></DialogHeader>
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>The frozen PDF and all prior signatures stay unchanged. The old signing link stops working. An eligible signer gets a new link; a signer waiting for an earlier stage is emailed later.</p>
          <p>An already-signed recipient, a different person, or changes to the printed document require a fresh version and fresh signatures.</p>
        </div>
        <form className="space-y-4" noValidate onSubmit={event => { event.preventDefault(); void submit(); }}>
          <label htmlFor={`${id}-name`} className="block text-sm font-medium">Corrected full name<Input id={`${id}-name`} autoComplete="off" value={name} disabled={pending} aria-invalid={!!nameProblem} aria-describedby={nameProblem ? `${id}-name-error` : undefined} onChange={event => setName(event.target.value)} /></label>
          {nameProblem && <p id={`${id}-name-error`} className="text-xs text-red-700 dark:text-red-300">Enter a nonempty name of at most 256 characters, with no control characters.</p>}
          <label htmlFor={`${id}-email`} className="block text-sm font-medium">Corrected email<Input id={`${id}-email`} type="email" autoComplete="off" value={email} disabled={pending} aria-invalid={!!emailProblem} aria-describedby={emailProblem ? `${id}-email-error` : undefined} onChange={event => setEmail(event.target.value)} /></label>
          {emailProblem && <p id={`${id}-email-error`} className="text-xs text-red-700 dark:text-red-300">Enter a valid email address of at most 320 characters, with no control characters.</p>}
          <section aria-label="Contact correction review" className="rounded-md border border-border p-3 text-sm space-y-2">
            <h4 className="font-semibold">Review exact contact change</h4>
            <p className="break-words"><span className="font-medium">Name:</span> <span>{baseline?.name}</span> <span aria-label="changes to">→</span> <span>{name.trim() || "(blank)"}</span></p>
            <p className="break-all"><span className="font-medium">Email:</span> <span>{baseline?.email}</span> <span aria-label="changes to">→</span> <span>{email.trim() || "(blank)"}</span></p>
          </section>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={confirmed} disabled={pending} onChange={event => setConfirmed(event.target.checked)} /><span>This is the same intended signer; I am correcting contact information, not replacing the person.</span></label>
          {stale && <p role="alert" className="text-sm text-red-700 dark:text-red-300">Recipient details or invitation status changed. Cancel and refresh signing history, then review the correction again.</p>}
          {!eligible && reason && <p role="alert" className="text-sm">{reason}</p>}
          {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
          <DialogFooter><Button ref={cancel} type="button" variant="outline" disabled={pending} onClick={close}>Cancel</Button><Button type="submit" disabled={!canSubmit}>{pending ? "Correcting recipient…" : error ? "Retry recipient correction" : "Save recipient correction"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}
