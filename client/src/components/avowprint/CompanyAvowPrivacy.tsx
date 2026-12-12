import React, { useEffect, useId, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";

type PrivacyValue = {
  value: boolean;
  revision: number;
  available: boolean;
  canChange: boolean;
};
type FilePrivacy = {
  confidential: boolean;
  revision: number;
  available: boolean;
  canChange: boolean;
};
type PrivacyPreferences = {
  confidentialByDefault: boolean;
  revision: number;
  available: boolean;
};
const fileValue = (data: FilePrivacy): PrivacyValue => ({
  value: data.confidential, revision: data.revision,
  available: data.available, canChange: data.canChange,
});
const preferenceValue = (data: PrivacyPreferences): PrivacyValue => ({
  value: data.confidentialByDefault, revision: data.revision,
  available: data.available, canChange: true,
});
function valid(data: PrivacyValue | undefined): data is PrivacyValue {
  return !!data && typeof data.value === "boolean" &&
    Number.isInteger(data.revision) && data.revision >= 0 &&
    typeof data.available === "boolean" && typeof data.canChange === "boolean";
}

type Intent = {
  context: string;
  sourceKey: string;
  revision: number;
  previous: boolean;
  desired: boolean;
  title: string;
};
type SettingProps = {
  mode: "document" | "preference";
  context: string;
  sourceKey?: string;
  title?: string;
  data?: PrivacyValue;
  fetched: boolean;
  fetching: boolean;
  queryError: unknown;
  mutationPending: boolean;
  readOnly?: boolean;
  change: (intent: Intent) => Promise<PrivacyValue>;
  read: () => Promise<PrivacyValue>;
  invalidate: () => Promise<unknown>;
};

// This component owns access metadata only. It deliberately has no reference to
// document save/generate/upload/send callbacks or the editor's review state.
function PrivacySetting({
  mode, context, sourceKey = "", title = "", data, fetched, fetching,
  queryError, mutationPending, readOnly = false, change, read, invalidate,
}: SettingProps) {
  const preference = mode === "preference";
  const descriptionId = useId();
  const [intent, setIntent] = useState<Intent | null>(null);
  const [phase, setPhase] = useState<"idle" | "saving" | "refreshing" | "uncertain">("idle");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const lock = useRef(false);
  const mounted = useRef(true);
  const trigger = useRef<HTMLInputElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const region = useRef<HTMLDivElement>(null);
  const fresh = fetched && !fetching && !queryError && valid(data);
  const actionable = fresh && data.available && data.canChange && !readOnly;
  const busy = phase === "saving" || phase === "refreshing" || mutationPending;
  const displayReady = fresh && !busy && phase !== "uncertain";
  // Read current identity, source and CAS state even in retired event handlers.
  const current = useRef({ context, sourceKey, data, actionable, fresh });
  current.current = { context, sourceKey, data, actionable, fresh };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const matches = (selected: Intent) => {
    const now = current.current;
    return selected.context === now.context && selected.sourceKey === now.sourceKey &&
      now.actionable && now.data?.revision === selected.revision &&
      now.data.value === selected.previous;
  };
  const dialogIntent = intent && intent.context === context && intent.sourceKey === sourceKey &&
    (busy || matches(intent)) ? intent : null;
  useEffect(() => {
    if (intent && !dialogIntent) setIntent(null);
  }, [intent, dialogIntent]);

  async function reconcile(success: boolean) {
    const selectedContext = context;
    // Invalidate all ownership/folder views even if one cached read fails.
    const invalidated = await Promise.allSettled([invalidate()]);
    if (!mounted.current || current.current.context !== selectedContext) return;
    const canonical = await read();
    if (!valid(canonical) || !canonical.available)
      throw new Error("Privacy is not available in this version.");
    if (!mounted.current || current.current.context !== selectedContext) return;
    if (invalidated.some(result => result.status === "rejected"))
      throw new Error("Some company views could not be refreshed.");
    setError(null);
    setPhase("idle");
    setNotice(success
      ? preference ? "New-document preference saved." : "File visibility saved."
      : "Current settings refreshed. Review them before making another change.");
  }
  async function confirm() {
    const selected = dialogIntent;
    if (!selected || lock.current || busy || phase === "uncertain" || !matches(selected)) return;
    lock.current = true;
    setPhase("saving"); setError(null); setNotice(null);
    try {
      // Never retry mutations automatically. The snapshot is the confirmation,
      // not the latest props at the time a network request happens to finish.
      const accepted = await change(selected);
      if (!valid(accepted) || !accepted.available || accepted.value !== selected.desired ||
        accepted.revision <= selected.revision)
        throw new Error("The server did not confirm the requested privacy change.");
      if (!mounted.current || current.current.context !== selected.context) return;
      setIntent(null); setPhase("refreshing");
      await reconcile(true);
    } catch (failure) {
      if (mounted.current && current.current.context === selected.context) {
        setIntent(null); setPhase("uncertain");
        setError(`The change could not be confirmed. Refresh ${preference ? "preferences" : "visibility"} before making another change.${failure instanceof Error ? ` ${failure.message}` : ""}`);
      }
    } finally {
      lock.current = false;
    }
  }
  async function refresh() {
    if (lock.current || busy) return;
    lock.current = true;
    setIntent(null); setPhase("refreshing"); setNotice(null);
    try { await reconcile(false); }
    catch (failure) {
      if (mounted.current) {
        setPhase("uncertain");
        setError(`Could not refresh ${preference ? "preferences" : "visibility"}. No further change was sent.${failure instanceof Error ? ` ${failure.message}` : ""}`);
      }
    } finally { lock.current = false; }
  }
  const label = preference ? "Keep new documents confidential" : "Confidential";
  return (
    <div ref={region} tabIndex={-1} aria-label={preference ? "New document privacy" : "Company file visibility"} className="min-w-0 space-y-2 text-sm focus:outline-none">
      {displayReady && (
        <label className="flex min-h-11 w-fit max-w-full items-center gap-3 rounded-md px-2 py-2 font-medium focus-within:ring-2 focus-within:ring-ring">
          <input ref={trigger} type="checkbox" data-company-privacy className="h-4 w-4 shrink-0 accent-blue-700"
            aria-describedby={descriptionId} checked={data.value}
            disabled={!actionable}
            onChange={event => {
              if (lock.current || !current.current.actionable || !valid(data)) return;
              setError(null); setNotice(null);
              setIntent({ context, sourceKey, revision: data.revision, previous: data.value, desired: event.target.checked, title });
            }} />
          {label}
        </label>
      )}
      <p id={descriptionId} className="text-xs leading-5 text-muted-foreground" role={!displayReady || !data?.available ? "status" : undefined}>
        {phase === "uncertain" ? `Current ${preference ? "preferences need" : "visibility needs"} refreshing.`
          : !displayReady
          ? queryError ? `Could not load ${preference ? "your new-document preference" : "current file visibility"}.` : `Checking ${preference ? "your new-document preference" : "current file visibility"}…`
          : preference ? "Applies only to new documents you create. Existing files will not change."
          : !data.available && data.value ? "Saved setting: confidential. This Preview cannot verify live access restrictions."
          : data.value ? "Confidential — only you can view this file in the company workspace. Invited signers can still use their private signing links."
          : "Company-visible — visible to authorized company workspace members."}
      </p>
      {displayReady && !data.available && <p role="status" data-privacy-unavailable className="text-xs leading-5 text-muted-foreground">Available after this update is published</p>}
      {displayReady && data.available && !preference && (!data.canChange || readOnly) && (
        <p className="text-xs text-muted-foreground">Only the creator can change file visibility.</p>
      )}
      {busy && <p role="status" className="text-xs">{phase === "saving" ? "Saving privacy setting…" : "Checking current settings…"}</p>}
      {error && <p role="alert" className="text-xs text-red-700 dark:text-red-300">{error}</p>}
      {notice && <p role="status" className="text-xs text-teal-800 dark:text-teal-200">{notice}</p>}
      {(queryError || phase === "uncertain") && <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => void refresh()}>
        Refresh {preference ? "preferences" : "visibility"}
      </Button>}
      <Dialog open={!!dialogIntent} onOpenChange={open => { if (!open && !lock.current) setIntent(null); }}>
        <DialogContent showCloseButton={!busy}
          onOpenAutoFocus={event => { event.preventDefault(); cancel.current?.focus(); }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (trigger.current?.isConnected && !trigger.current.disabled) trigger.current.focus();
            else region.current?.focus();
          }}
          onEscapeKeyDown={event => { if (lock.current) event.preventDefault(); }}
          onPointerDownOutside={event => { if (lock.current) event.preventDefault(); }}>
          <DialogHeader>
            <DialogTitle>{preference ? "Change privacy for new documents?" : dialogIntent?.desired ? "Make this file confidential?" : "Make this file company-visible?"}</DialogTitle>
            <DialogDescription>
              {preference
                ? `New documents you create will ${dialogIntent?.desired ? "be confidential by default" : "be visible to authorized company workspace members by default"}. This applies only to new files. Existing files will not change.`
                : dialogIntent?.desired
                  ? "Only you will be able to view this file in the company workspace. Invited signers can still use their private signing links."
                  : "Other authorized employees will gain access to all originals, drafts, previews and completed copies. Invited signers can still use their private signing links."}
            </DialogDescription>
          </DialogHeader>
          {!preference && <p className="break-words text-sm font-medium">{dialogIntent?.title}</p>}
          <p className="text-xs leading-5 text-muted-foreground">This changes access settings only. It does not save document edits, change the PDF or send invitations.</p>
          <DialogFooter>
            <Button ref={cancel} type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => setIntent(null)}>Cancel</Button>
            <Button type="button" className="min-h-11" disabled={busy || !dialogIntent || !matches(dialogIntent)} onClick={() => void confirm()}>
              {busy ? "Saving…" : preference ? "Save preference" : dialogIntent?.desired ? "Make confidential" : "Make company-visible"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function CompanyAvowPrivacy({ id, currentUserId, sourceKey = "", title = "", readOnly = false }: {
  id: string; currentUserId?: number; sourceKey?: string; title?: string; readOnly?: boolean;
}) {
  const query = trpc.avowWorkspace.privacy.useQuery({ id }, {
    enabled: !!currentUserId, retry: false, refetchOnMount: "always", refetchOnWindowFocus: true,
  });
  const mutation = trpc.avowWorkspace.setPrivacy.useMutation({ retry: false });
  const utils = trpc.useUtils();
  return <PrivacySetting key={`${id}:${currentUserId}`} mode="document" context={`${id}:${currentUserId}`} sourceKey={sourceKey} title={title}
    data={query.data ? fileValue(query.data) : undefined} fetched={!!currentUserId && query.isFetchedAfterMount}
    fetching={query.isFetching} queryError={query.error} mutationPending={mutation.isPending} readOnly={readOnly}
    change={async selected => fileValue(await mutation.mutateAsync({ id, confidential: selected.desired, revision: selected.revision, confirmed: true }))}
    read={async () => {
      const result = await query.refetch();
      if (result.error || !result.data) throw result.error || new Error("Current visibility was not returned.");
      return fileValue(result.data);
    }}
    invalidate={async () => {
      const results = await Promise.allSettled([
        utils.avowWorkspace.files.invalidate(), utils.avowWorkspace.dashboard.invalidate(),
        utils.avowWorkspace.document.invalidate({ id }), utils.avowWorkspace.privacy.invalidate({ id }),
        utils.avowWorkspace.folders.invalidate(),
      ]);
      if (results.some(result => result.status === "rejected")) throw new Error("Company views could not be refreshed.");
    }} />;
}

export function CompanyAvowPrivacyPreferences({ currentUserId }: { currentUserId: number }) {
  const query = trpc.avowWorkspace.privacyPreferences.useQuery(undefined, {
    retry: false, refetchOnMount: "always", refetchOnWindowFocus: true,
  });
  const mutation = trpc.avowWorkspace.setPrivacyPreferences.useMutation({ retry: false });
  const utils = trpc.useUtils();
  return <PrivacySetting key={currentUserId} mode="preference" context={`preference:${currentUserId}`}
    data={query.data ? preferenceValue(query.data) : undefined} fetched={query.isFetchedAfterMount}
    fetching={query.isFetching} queryError={query.error} mutationPending={mutation.isPending}
    change={async selected => preferenceValue(await mutation.mutateAsync({ confidentialByDefault: selected.desired, revision: selected.revision, confirmed: true }))}
    read={async () => {
      const result = await query.refetch();
      if (result.error || !result.data) throw result.error || new Error("Current preferences were not returned.");
      return preferenceValue(result.data);
    }}
    invalidate={async () => {
      const results = await Promise.allSettled([
        utils.avowWorkspace.privacyPreferences.invalidate(), utils.avowWorkspace.me.invalidate(),
      ]);
      if (results.some(result => result.status === "rejected")) throw new Error("Preferences could not be refreshed.");
    }} />;
}
