import { useEffect, useId, useRef, useState } from "react";
import { ArrowRightLeft, Loader2 } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { intakeRecordIsOwn } from "@/pages/IntakeScope";
import { canonicalClaimsDeskName } from "@shared/claimsDeskIdentity";

type Props = {
  intakeId: number;
  handlerId?: number | null;
  handlerName?: string | null;
  voicemail?: boolean;
  disabled?: boolean;
  onHandedOff?: (handlerName: string) => void;
};

/** Handlers can hand off their own intake; source ownership is enforced again under a server lock. */
export default function ReassignIntakeButton(props: Props) {
  const { user } = useAuth();
  const { isImpersonating, impersonating } = useImpersonation();
  // View-as is inspection only. Never turn an admin preview into a live actor.
  if (!user || isImpersonating || impersonating || !Number.isSafeInteger(props.intakeId) || props.intakeId <= 0) return null;
  const nativeAdmin = user.role === "admin";
  const viewerId = user.handlerProfileId;
  const viewerKey = `${user.id}:${user.role}:native:${viewerId ?? "unlinked"}:${props.intakeId}`;
  return nativeAdmin ? <ScopedReassignButton key={viewerKey} {...props} />
    : viewerId ? <OwnedReassignButton key={viewerKey} {...props} viewerId={viewerId} /> : null;
}

function OwnedReassignButton({ viewerId, ...props }: Props & { viewerId: number }) {
  const roster = trpc.handlers.list.useQuery(undefined, { staleTime: 0 });
  if (roster.error) return <span role="alert" className="text-sm text-destructive">Assignment access could not load. <button type="button" className="underline underline-offset-2" disabled={roster.isFetching} onClick={() => void roster.refetch()}>Try again</button></span>;
  if (roster.isLoading) return <Button type="button" variant="outline" size="sm" disabled aria-label="Loading assignment access"><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />Loading assignment access…</Button>;
  const viewer = roster.data?.find(handler => handler.id === viewerId && handler.active !== false);
  if (!viewer || !intakeRecordIsOwn(props, viewerId, viewer.name, false, roster.data)) return null;
  return <ScopedReassignButton {...props} />;
}

function ScopedReassignButton(props: Props) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return <span className="inline-flex">
    <Button ref={trigger} type="button" variant="outline" size="sm" className="gap-1.5" disabled={props.disabled} aria-label={`Reassign ${props.voicemail ? "voicemail" : "record"} ${props.intakeId}`} onClick={() => setOpen(true)}>
      <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />Reassign
    </Button>
    {open && <AssignmentDialog {...props} onClose={() => setOpen(false)} onRestoreFocus={() => trigger.current?.focus()} />}
  </span>;
}

function AssignmentDialog({ intakeId, handlerId, handlerName, voicemail, disabled, onHandedOff, onClose, onRestoreFocus }: Props & { onClose: () => void; onRestoreFocus: () => void }) {
  const selectId = useId();
  const [selectedId, setSelectedId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const active = useRef(true);
  const submitting = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const utils = trpc.useUtils();
  const roster = trpc.handlers.list.useQuery(undefined, { staleTime: 0, refetchOnMount: "always" });
  // The endpoint already returns only active profiles. Filter defensively too;
  // never derive assignment identity from metrics, names typed by a user, or Aircall IDs.
  const handlers = (roster.data ?? []).filter(handler => handler.active !== false);
  // Role is free-text contact metadata (e.g. PD/Appraisal), not assignment
  // eligibility. Keep the familiar processor group without dropping other roles.
  const isProcessor = (role: string | null) => /^(?:claim\s+)?processor$/i.test(role?.trim() ?? "");
  const selected = handlers.find(handler => String(handler.id) === selectedId);
  const sameOwner = !!selected && (handlerName?.trim()
    ? canonicalClaimsDeskName(selected.name).toLowerCase() === canonicalClaimsDeskName(handlerName).toLowerCase()
    : selected.id === handlerId);
  const mutation = trpc.intake.reassign.useMutation({
    onSuccess: async result => {
      if (!active.current) return;
      // A successful handoff immediately revokes the former owner's detail access.
      // Acknowledge before invalidation can remove this row/dialog from that scope.
      if (!result.remainsInScope) {
        toast.success(`Assigned to ${result.handlerName}.`);
        onHandedOff?.(result.handlerName);
      }
      const refreshed = await Promise.allSettled([
        utils.intake.list.invalidate(),
        utils.intake.cohortCounts.invalidate(),
        utils.intake.get.invalidate({ id: intakeId }),
        utils.callbacks.all.invalidate(),
        utils.callbacks.history.invalidate({ intakeId }),
        utils.claimsDesk.focus.invalidate(),
        utils.claimsDesk.snapshot.invalidate(),
        utils.claimsDesk.intakeToReturnCount.invalidate(),
      ]);
      if (!active.current) return;
      submitting.current = false;
      if (result.remainsInScope) toast.success(`Assigned to ${result.handlerName}.`);
      if (refreshed.some(result => result.status === "rejected")) toast.error("Assignment saved, but a view could not refresh. Reload to see the latest assignment.");
      onClose();
    },
    onError: failure => {
      if (!active.current) return;
      submitting.current = false;
      setError(failure.message || "The assignment could not be saved. Please try again.");
    },
  });
  const pending = mutation.isPending;
  const unavailable = roster.isLoading || roster.isFetching || !!roster.error;
  function save(event: React.FormEvent) {
    event.preventDefault();
    if (!active.current || disabled || submitting.current || pending || unavailable || !selected || sameOwner) return;
    submitting.current = true;
    setError(null);
    // Deliberately omit status, callbackAt, notes, transcript and received time.
    // The server validates the pair and synchronizes both canonical owner fields.
    mutation.mutate({ id: intakeId, handlerId: selected.id, handlerName: selected.name });
  }
  return <Dialog open onOpenChange={open => { if (!open && !submitting.current) onClose(); }}>
    <DialogContent className="sm:max-w-md" onCloseAutoFocus={event => { event.preventDefault(); onRestoreFocus(); }} onEscapeKeyDown={event => { if (submitting.current) event.preventDefault(); }} onInteractOutside={event => { if (submitting.current) event.preventDefault(); }}>
      <DialogHeader>
        <DialogTitle>Reassign {voicemail ? "voicemail" : "record"}</DialogTitle>
        <DialogDescription>Move this record to the correct handler. Its received time, callback history and four-business-hour SLA stay unchanged.</DialogDescription>
      </DialogHeader>
      <form onSubmit={save} className="space-y-4" aria-busy={pending}>
        <p className="text-sm text-muted-foreground">Currently assigned to <strong className="text-foreground">{handlerName || "Unassigned"}</strong></p>
        <div className="space-y-2">
          <label htmlFor={selectId} className="block text-sm font-medium">New handler</label>
          <select id={selectId} value={selectedId} onChange={event => { setSelectedId(event.target.value); setError(null); }} disabled={pending || unavailable || !handlers.length} className="min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <option value="">{roster.error ? "Active handlers unavailable" : unavailable ? "Loading active handlers…" : "Select a handler…"}</option>
            {([false, true] as const).map(processor => <optgroup key={String(processor)} label={processor ? "Processors" : "Handlers"}>{handlers.filter(handler => isProcessor(handler.role) === processor).map(handler => <option key={handler.id} value={handler.id}>{handler.name}</option>)}</optgroup>)}
          </select>
          {roster.error ? <p role="alert" className="text-sm text-destructive">Active handlers could not load. <button type="button" className="underline underline-offset-2" onClick={() => void roster.refetch()}>Try again</button></p>
            : !unavailable && !handlers.length ? <p role="status" className="text-sm text-muted-foreground">No active handlers are available.</p>
              : sameOwner ? <p role="status" className="text-sm text-muted-foreground">This record is already assigned to this handler.</p> : null}
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={() => { if (!submitting.current) onClose(); }}>Cancel</Button>
          <Button type="submit" disabled={disabled || pending || unavailable || !selected || sameOwner}>{pending ? <span className="inline-flex items-center"><Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />Reassigning…</span> : "Save assignment"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
