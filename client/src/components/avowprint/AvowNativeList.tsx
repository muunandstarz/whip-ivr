import React, { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import type { AvowLibraryScope } from "@shared/avowprint";
import { AvowLibrary, type DeleteDraftTarget } from "./AvowLibrary";

type Kind = "total_loss" | "standalone";

// The native library has no editor/PDF/Total Loss preparation import edge.
export function AvowNativeList({ kind, onOpen }: { kind: Kind; onOpen: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<AvowLibraryScope>("my_files");
  const files = trpc.avowprint.list.useQuery({ kind, query: query.trim() || undefined, scope }, { retry: false });
  const create = trpc.avowprint.create.useMutation();
  const deleteDraft = trpc.avowprint.deleteDraft.useMutation();
  const utils = trpc.useUtils();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [target, setTarget] = useState<DeleteDraftTarget | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set());
  const deleteTrigger = useRef<HTMLButtonElement | null>(null);
  const deleteCancel = useRef<HTMLButtonElement>(null);
  const library = useRef<HTMLDivElement>(null);
  const lock = useRef(false); const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function newFile() {
    if (lock.current) return; lock.current = true; setError(null);
    try { const file = await create.mutateAsync({ kind }); if (mounted.current) onOpen(file.id); }
    catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : "Could not create the file."); }
    finally { lock.current = false; }
  }
  async function removeDraft() {
    if (!target || lock.current || scope !== "my_files") return;
    const selected = target;
    lock.current = true; setDeleting(true); setDeleteError(null);
    try {
      await deleteDraft.mutateAsync({ id: selected.id, revision: selected.revision });
      if (!mounted.current) return;
      setDeletedIds(previous => new Set(previous).add(selected.id));
      setNotice(`Draft “${selected.title}” deleted.`);
      // The delete already succeeded. A refresh failure must never offer a
      // second delete or put the removed row back into this mounted library.
      try { await utils.avowprint.list.invalidate(); }
      catch { if (mounted.current) setNotice(`Draft “${selected.title}” deleted. Refresh files to update the rest of the library.`); }
      if (mounted.current) setTarget(null);
    } catch (e) {
      if (mounted.current) setDeleteError(e instanceof Error ? e.message : "Could not delete the draft. Refresh files if it changed, or retry.");
    } finally {
      lock.current = false;
      if (mounted.current) setDeleting(false);
    }
  }
  return <div ref={library} className="space-y-4">
    {notice && <p role="status" className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm text-teal-900 dark:bg-teal-950/30 dark:text-teal-200">{notice}</p>}
    <AvowLibrary kind={kind} scope={scope} onScope={value => { if (!lock.current) { setTarget(null); setScope(value); } }} files={files.isFetchedAfterMount ? files.data?.filter(file => !deletedIds.has(file.id)) : undefined} query={query} onQuery={value => { if (!lock.current) { setTarget(null); setQuery(value); } }} onCreate={() => void newFile()} onOpen={id => { if (!lock.current) onOpen(id); }} onRetry={() => { if (!lock.current) { setError(null); void files.refetch(); } }} onDeleteDraft={(file, trigger) => { if (!lock.current && scope === "my_files") { deleteTrigger.current = trigger; setDeleteError(null); setTarget(file); } }} busy={deleting || create.isPending} creating={create.isPending} loading={files.isLoading} error={error || files.error?.message || null} />
    <Dialog open={!!target} onOpenChange={open => { if (!open && !lock.current) setTarget(null); }}><DialogContent onOpenAutoFocus={event => { event.preventDefault(); deleteCancel.current?.focus(); }} onCloseAutoFocus={event => { event.preventDefault(); const trigger = deleteTrigger.current; const fallback = library.current?.querySelector<HTMLButtonElement>("[data-avow-library-refresh]"); if (trigger?.isConnected && !trigger.disabled) trigger.focus(); else if (fallback && !fallback.disabled) fallback.focus(); else library.current?.querySelector<HTMLElement>("[data-avow-library-heading]")?.focus(); }}><DialogHeader><DialogTitle>Delete this draft?</DialogTitle><DialogDescription>Remove “{target?.title}” from your files. Any file you have never sent can be deleted, including generated previews and files that could not be rendered or sent. Files with signing requests stay protected.</DialogDescription></DialogHeader><p className="text-sm text-muted-foreground">Uploaded originals and audit history stay privately retained. This does not delete storage objects or any signed files.</p>{deleteError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{deleteError}</p>}<DialogFooter><Button ref={deleteCancel} variant="outline" disabled={deleting} onClick={() => setTarget(null)}>Cancel</Button><Button variant="destructive" disabled={deleting} onClick={() => void removeDraft()}>{deleting ? "Deleting…" : deleteError ? "Retry delete draft" : "Delete draft"}</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
