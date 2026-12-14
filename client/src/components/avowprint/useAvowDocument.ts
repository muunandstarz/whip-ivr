import { useCallback, useEffect, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import type { AttachmentSlot, AvowDocument, AvowDraft } from "@shared/avowprint";
import { avowDraftValidationMessage, workspaceDraftSchema } from "@shared/avowprint";
import { uploadAvowAssets } from "@/lib/avowUpload";
import type { AvowUploadProgress } from "@shared/avowUpload";

/**
 * initialDocument is an optional, fresh authorized full DTO handed directly from
 * this mount's company-file admission read, never a cached/prefetched grant.
 * It is adopted once for the exact ID; later prop changes cannot replace edits.
 * Callers must remount on document/account changes. This is not a permission:
 * native reads and every mutation retain their server authorization checks.
 */
export function useAvowDocument(id: string, initialDocument?: AvowDocument) {
  const [handoff] = useState(() => initialDocument?.id === id ? initialDocument : null);
  const query = trpc.avowprint.get.useQuery({ id }, { enabled: !handoff, retry: false, refetchOnWindowFocus: false });
  const saveMutation = trpc.avowprint.save.useMutation();
  const generateMutation = trpc.avowprint.generate.useMutation();
  const [document, setDocument] = useState<AvowDocument | null>(handoff);
  const [draft, setDraft] = useState<AvowDraft | null>(handoff?.draft ?? null);
  const [title, setTitle] = useState(handoff?.title ?? "");
  const [claimNumber, setClaimNumber] = useState(handoff?.claimNumber ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reviewedId, setReviewedState] = useState<string | null>(null);
  const [recoveryConflict, setRecoveryConflict] = useState<AvowDocument | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const conflictRef = useRef<AvowDocument | null>(null);
  const [uploadProgress, setUploadProgress] = useState<AvowUploadProgress | null>(null);
  const reviewed = useRef<string | null>(null);
  const setReviewedId = useCallback((next: string | null) => { reviewed.current = next; setReviewedState(next); }, []);
  const live = useRef(true);
  const lock = useRef(false);
  const loaded = useRef(!!handoff);
  const state = useRef({ document, draft, title, claimNumber });
  state.current = { document, draft, title, claimNumber };
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  function accept(next: AvowDocument) {
    if (!live.current) return;
    setDocument(next); setDraft(next.draft); setTitle(next.title); setClaimNumber(next.claimNumber ?? ""); setReviewedId(null);
    conflictRef.current = null; setRecoveryConflict(null); setRecoveryNotice(null);
    state.current = { document: next, draft: next.draft, title: next.title, claimNumber: next.claimNumber ?? "" };
  }
  useEffect(() => {
    // Cached responses from another account are never adopted on mount.
    if (!loaded.current && query.isSuccess && query.isFetchedAfterMount) { loaded.current = true; accept(query.data); }
  }, [query.data, query.isSuccess, query.isFetchedAfterMount]);
  const dirty = !!document && !!draft && (JSON.stringify(document.draft) !== JSON.stringify(draft) || title !== document.title || (!draft.tl && claimNumber !== (document.claimNumber ?? "")));
  function isDirty() { const s = state.current; return !!s.document && !!s.draft && (JSON.stringify(s.document.draft) !== JSON.stringify(s.draft) || s.title !== s.document.title || (!s.draft.tl && s.claimNumber !== (s.document.claimNumber ?? ""))); }
  useEffect(() => {
    if (!dirty) return;
    const listener = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", listener); return () => window.removeEventListener("beforeunload", listener);
  }, [dirty]);
  async function run<T>(operation: () => Promise<T>): Promise<T | undefined> {
    if (lock.current || !live.current) return;
    lock.current = true; setBusy(true); setError(null);
    try { return await operation(); }
    catch (e) { if (live.current) setError(e instanceof Error ? e.message : "AvowPrint could not complete the operation."); return undefined; }
    finally { lock.current = false; if (live.current) setBusy(false); }
  }
  async function persist() {
    const s = state.current;
    if (!s.document || !s.draft) throw new Error("Open a document first.");
    if (conflictRef.current) throw new Error("The saved file changed elsewhere. Your inputs are still here. Review the saved changes and choose which draft to keep before saving or continuing.");
    if (!isDirty()) return s.document;
    const parsed = workspaceDraftSchema.safeParse(s.draft);
    if (!parsed.success) throw new Error(avowDraftValidationMessage(parsed.error));
    // Send the original draft, not a normalized/filtering parser result.
    const next = await saveMutation.mutateAsync({ id, revision: s.document.revision, draft: s.draft, title: s.title, claimNumber: s.claimNumber || null });
    if (!live.current) throw new Error("The document view changed.");
    accept(next); return next;
  }
  function change(update: AvowDraft | ((previous: AvowDraft) => AvowDraft)) {
    if (lock.current || !state.current.draft) return;
    const next = typeof update === "function" ? update(state.current.draft) : update;
    setDraft(next); state.current.draft = next; setReviewedId(null);
  }
  function changeTitle(next: string) { if (lock.current) return; setTitle(next); state.current.title = next; setReviewedId(null); }
  function changeClaim(next: string) { if (lock.current) return; setClaimNumber(next); state.current.claimNumber = next; setReviewedId(null); }
  async function upload(slot: AttachmentSlot, files: File[], options?: { throwOnError?: boolean; append?: boolean }) {
    if (lock.current || !live.current) {
      if (options?.throwOnError) throw new Error("The document is busy or its view changed. Check saved files before importing again.");
      return;
    }
    let failure: unknown;
    await run(async () => {
      try {
        // The required draft CAS save may take time before transport starts.
        // Show preparation immediately, without claiming any bytes were sent.
        setUploadProgress({ phase: "preparing", uploadedBytes: 0, totalBytes: files.reduce((total, file) => total + file.size, 0) });
        const saved = await persist();
        if (!live.current) return;
        const next = await uploadAvowAssets({ id, revision: saved.revision, slot, files,
          ...(options?.append !== undefined && slot === "document" ? { append: options.append } : {}),
          onProgress(progress) { if (live.current) setUploadProgress(progress); },
        });
        accept(next);
      } catch (error) { failure = error; throw error; }
      finally { if (live.current) setUploadProgress(null); }
    });
    // Packet controls retain their local missing-source flag after failure.
    // Standalone callers keep the existing handled-error behavior.
    if (options?.throwOnError && failure && live.current) throw failure;
  }
  async function reload(options?: { discardChanges?: boolean }) {
    return run(async () => {
      const previous = state.current;
      const keepInputs = isDirty() && options?.discardChanges !== true;
      const result = await query.refetch();
      if (result.error) throw result.error;
      const next = result.data;
      if (!next || next.id !== id) throw new Error("The saved document could not be reloaded. Your inputs have not been replaced; try checking the saved status again.");
      if (!live.current) return;
      loaded.current = true;
      if (!keepInputs || !previous.document || !previous.draft) { accept(next); return next; }
      const editable = (value: { draft: AvowDraft; title: string; claimNumber: string | null }) => JSON.stringify([value.draft, value.title, value.draft.tl ? value.draft.tl.claimNumber : value.claimNumber ?? ""]);
      const matchesLocal = editable(next) === editable({ draft: previous.draft, title: previous.title, claimNumber: previous.claimNumber });
      const savedChanged = !matchesLocal && (!!conflictRef.current || editable(next) !== editable(previous.document));
      // Only refresh authorized metadata. Never replay a mutation, fabricate a
      // current preview, or discard unsaved contacts/wording/source selections.
      setDocument(next); setReviewedId(null);
      state.current = { ...previous, document: next };
      conflictRef.current = savedChanged ? next : null;
      setRecoveryConflict(conflictRef.current);
      setRecoveryNotice(savedChanged
        ? "Your inputs were kept. The saved draft changed elsewhere; review both versions before choosing which to save."
        : "Saved status checked. Your current inputs were kept; no upload, generation or send was repeated.");
      return next;
    });
  }
  function resolveRecovery(choice: "keep-local" | "use-saved") {
    if (lock.current || !live.current || !conflictRef.current) return;
    const saved = conflictRef.current;
    if (choice === "use-saved") { accept(saved); return; }
    conflictRef.current = null; setRecoveryConflict(null); setReviewedId(null); setError(null);
    setRecoveryNotice("Your current inputs are selected. Save or Continue explicitly when ready; a fresh preview and review are still required.");
  }
  return {
    query, document, draft, title, claimNumber, dirty, busy, error, reviewedId, uploadProgress, recoveryConflict, recoveryNotice, resolveRecovery,
    change, changeTitle, changeClaim, setReviewedId, run,
    isCurrentReview: (versionId: string) => live.current && reviewed.current === versionId && state.current.document?.currentVersion?.id === versionId && !isDirty(),
    save: () => run(persist), upload,
    // Only the explicit Total Loss field-final action requests a server checkpoint.
    // Working and standalone generations keep their original exact payload.
    generate: (options?: { finalizeFields?: boolean }) => run(async () => { const saved = await persist(); if (!live.current) return; const next = await generateMutation.mutateAsync({ id, revision: saved.revision, ...(options?.finalizeFields === true ? { finalizeFields: true } : {}) }); accept(next); return next; }),
    reload,
  };
}
