import React, { useEffect, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import type { AvowRequest, AvowSigner } from "@shared/avowprintNative";

function localDateTime(value: number) {
  const date = new Date(value); const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function tomorrow() { const next = new Date(); next.setDate(next.getDate() + 1); next.setHours(9, 0, 0, 0); return localDateTime(next.getTime()); }

export function AvowSignerReminder({ request, recipient, disabled, onBusyChange, onRefresh, onNotice, onRestoreFocus }: {
  request: AvowRequest; recipient: AvowSigner; disabled: boolean; onBusyChange: (busy: boolean) => void;
  onRefresh: () => Promise<unknown>; onNotice: (message: string) => void; onRestoreFocus: (trigger: HTMLButtonElement | null) => void;
}) {
  const setReminder = trpc.avowprintSigning.setReminder.useMutation();
  const cancelReminder = trpc.avowprintSigning.cancelReminder.useMutation();
  const [open, setOpen] = useState(false); const [stopping, setStopping] = useState(false);
  const [first, setFirst] = useState(""); const [repeat, setRepeat] = useState<0 | 1 | 3 | 7>(0);
  const [error, setError] = useState<string | null>(null); const [working, setWorking] = useState(false);
  const trigger = useRef<HTMLButtonElement | null>(null); const cancel = useRef<HTMLButtonElement>(null);
  const live = useRef(true); const lock = useRef(false);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const reminder = recipient.reminder;
  const activeReminder = reminder?.status === "scheduled" || reminder?.status === "paused";
  const unsigned = request.status === "active" && recipient.role === "signer" && recipient.status !== "signed" && recipient.signedAt == null;
  const eligible = unsigned && request.expiresAt > Date.now() && ["invited", "viewed"].includes(recipient.status) && recipient.resend?.allowed === true;
  const pending = working || setReminder.isPending || cancelReminder.isPending;
  const firstAt = new Date(first).getTime();
  const validTime = Number.isFinite(firstAt) && firstAt > Date.now() && firstAt < request.expiresAt;
  async function submit() {
    if (lock.current || !live.current || disabled || (!stopping && (!eligible || !validTime)) || (stopping && !activeReminder)) return;
    lock.current = true; setWorking(true); onBusyChange(true); setError(null);
    try {
      if (stopping && reminder) await cancelReminder.mutateAsync({ id: request.id, recipientId: recipient.id, reminderId: reminder.id });
      else await setReminder.mutateAsync({ id: request.id, recipientId: recipient.id, invitationAttempts: recipient.resend!.invitationAttempts, firstAt, repeatDays: repeat });
      if (live.current) { setOpen(false); onNotice(stopping ? `Reminder stopped for ${recipient.email}.` : `Reminder saved for ${recipient.email}. It stops when this signer signs or the request ends.`); }
    } catch (failure) { if (live.current) setError(failure instanceof Error ? failure.message : "Could not update the reminder. Refresh status and try again."); }
    finally {
      try { if (live.current) await onRefresh(); } catch { if (live.current) setError("Could not refresh reminder status. Refresh before another change."); }
      lock.current = false;
      if (live.current) { setWorking(false); onBusyChange(false); }
    }
  }
  return <div className="space-y-1">
    {activeReminder && <p className="text-xs text-muted-foreground">Reminder {reminder.status}{reminder.nextAt ? ` · next ${new Date(reminder.nextAt).toLocaleString(undefined, { timeZoneName: "short" })}` : ""} · {reminder.repeatDays === 0 ? "one time" : `every ${reminder.repeatDays} day${reminder.repeatDays === 1 ? "" : "s"}`}</p>}
    <div className="flex flex-wrap gap-2">
      {unsigned && <Button type="button" size="sm" variant="outline" aria-label={`Set reminder for ${recipient.name}`} disabled={disabled || pending || !eligible} onClick={event => { trigger.current = event.currentTarget; setStopping(false); setFirst(reminder?.nextAt ? localDateTime(reminder.nextAt) : tomorrow()); setRepeat((reminder?.repeatDays ?? 0) as 0 | 1 | 3 | 7); setError(null); setOpen(true); }}>{activeReminder ? "Change reminder" : "Set reminder"}</Button>}
      {activeReminder && <Button type="button" size="sm" variant="outline" aria-label={`Stop reminder for ${recipient.name}`} disabled={disabled || pending} onClick={event => { trigger.current = event.currentTarget; setStopping(true); setError(null); setOpen(true); }}>Stop reminder</Button>}
    </div>
    <Dialog open={open} onOpenChange={value => { if (!pending && !disabled) setOpen(value); }}><DialogContent onOpenAutoFocus={event => { event.preventDefault(); cancel.current?.focus(); }} onCloseAutoFocus={event => { event.preventDefault(); onRestoreFocus(trigger.current); }}><DialogHeader><DialogTitle>{stopping ? "Stop this signer’s reminder?" : "Set a signing reminder"}</DialogTitle><DialogDescription>{recipient.name} · {recipient.email}. Only this signer receives the reminder; the frozen packet and other recipients stay unchanged.</DialogDescription></DialogHeader>
      {!stopping && <div className="space-y-3"><label className="block text-sm font-medium">First reminder (your local time)<Input type="datetime-local" aria-label="First reminder date and time" value={first} disabled={pending || disabled} onChange={event => setFirst(event.target.value)} /></label><label className="block text-sm font-medium">Repeat<select aria-label="Reminder repetition" className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3" value={repeat} disabled={pending || disabled} onChange={event => setRepeat(Number(event.target.value) as 0 | 1 | 3 | 7)}><option value={0}>Once only</option><option value={1}>Every day</option><option value={3}>Every 3 days</option><option value={7}>Every week</option></select></label><p className="text-xs text-muted-foreground">Reminders run even when this page is closed, within the next five-minute scheduling check. They stop after signing, expiry or the request ending. Unconfirmed email sends are not blindly repeated.</p>{!validTime && <p role="status" className="text-xs text-amber-800 dark:text-amber-200">Choose a future time before this request expires.</p>}</div>}
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      <DialogFooter><Button ref={cancel} variant="outline" disabled={pending || disabled} onClick={() => setOpen(false)}>Cancel</Button><Button disabled={pending || disabled || (!stopping && (!eligible || !validTime))} onClick={() => void submit()}>{pending ? "Saving reminder…" : stopping ? "Stop reminder" : "Save reminder"}</Button></DialogFooter>
    </DialogContent></Dialog>
  </div>;
}
