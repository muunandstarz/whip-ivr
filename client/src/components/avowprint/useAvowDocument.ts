import { useCallback, useEffect, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import type { AttachmentSlot, AvowDocument, AvowDraft } from "@shared/avowprint";
import { avowDraftValidationMessage, workspaceDraftSchema } from "@shared/avowprint";

export function useAvowDocument(id: string) {
  const query = trpc.avowprint.get.useQuery({ id }, { retry: false, refetchOnWindowFocus: false });
  const saveMutation = trpc.avowprint.save.useMutation();
  const generateMutation = trpc.avowprint.generate.useMutation();
  const [document, setDocument] = useState<AvowDocument | null>(null);
  const [draft, setDraft] = useState<AvowDraft | null>(null);
  const [title, setTitle] = useState("");
  const [claimNumber, setClaimNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reviewedId, setReviewedState] = useState<string | null>(null);
  const reviewed = useRef<string | null>(null);
  const setReviewedId = useCallback((next: string | null) => { reviewed.current = next; setReviewedState(next); }, []);
  const live = useRef(true);
  const lock = useRef(false);
  const loaded = useRef(false);
  const state = useRef({ document, draft, title, claimNumber });
  state.current = { document, draft, title, claimNumber };
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  function accept(next: AvowDocument) {
    if (!live.current) return;
    setDocument(next); setDraft(next.draft); setTitle(next.title); setClaimNumber(next.claimNumber ?? ""); setReviewedId(null);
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
        const saved = await persist();
        if (!live.current) return;
        const body = new FormData(); body.set("slot", slot); body.set("revision", String(saved.revision)); files.forEach(file => body.append("files", file));
        if (options?.append !== undefined && slot === "document") body.set("append", String(options.append));
        const response = await fetch(`/api/avowprint/documents/${encodeURIComponent(id)}/assets`, { method: "POST", credentials: "same-origin", body });
        const value = await response.json();
        if (!response.ok) throw new Error(value.message || "Upload failed. Your original files are retained.");
        accept(value as AvowDocument);
      } catch (error) { failure = error; throw error; }
    });
    // Packet controls retain their local missing-source flag after failure.
    // Standalone callers keep the existing handled-error behavior.
    if (options?.throwOnError && failure && live.current) throw failure;
  }
  return {
    query, document, draft, title, claimNumber, dirty, busy, error, reviewedId,
    change, changeTitle, changeClaim, setReviewedId, run,
    isCurrentReview: (versionId: string) => live.current && reviewed.current === versionId && state.current.document?.currentVersion?.id === versionId && !isDirty(),
    save: () => run(persist), upload,
    // Only the explicit Total Loss field-final action requests a server checkpoint.
    // Working and standalone generations keep their original exact payload.
    generate: (options?: { finalizeFields?: boolean }) => run(async () => { const saved = await persist(); if (!live.current) return; const next = await generateMutation.mutateAsync({ id, revision: saved.revision, ...(options?.finalizeFields === true ? { finalizeFields: true } : {}) }); accept(next); return next; }),
    reload: () => run(async () => { const result = await query.refetch(); if (result.error) throw result.error; if (result.data) accept(result.data); }),
  };
}
