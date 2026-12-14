import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useRoute, useSearch } from "wouter";
import { FileSignature, FileText, Plus, ArrowLeft, Save, Eye, Send, UploadCloud, ShieldCheck, PenLine, ChevronRight, Trash2 } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import WhipLayout from "@/components/WhipLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import DocgenPdfPreview from "@/components/DocgenPdfPreview";
import AvowFieldEditor from "@/components/avowprint/AvowFieldEditor";
import TLPacketForm from "@/components/avowprint/TLPacketForm";
import AvowCccPrefill from "@/components/avowprint/AvowCccPrefill";
import AvowFileTitle from "@/components/avowprint/AvowFileTitle";
import { avowSigningEmailSubject, nextTLFileTitle } from "@shared/avowprintFileTitle";
import { useAvowDocument } from "@/components/avowprint/useAvowDocument";
import { AvowRecipients, AvowRequestHistory, VersionHistory } from "@/components/avowprint/AvowSigningPanel";
import { trpc } from "@/lib/trpc";
import { addSuggestedTLOwnerFields, avowDraftValidationMessage, hasTLCoOwner, hasTLPoaRepresentative, syncTLOwnerRecipients, validateRecipientForSend, validateSigningFields, validateTLRequiredSigning, validateTLDraft, workspaceDraftSchema, type TLDraft, type AvowLibraryScope, type AvowDocument } from "@shared/avowprint";
import { AvowBrand } from "@/components/avowprint/AvowBrand";
import { AvowCompositionEditor } from "@/components/avowprint/AvowCompositionEditor";
import { AvowPacketSources } from "@/components/avowprint/AvowPacketSources";
import { AvowReviewFields } from "@/components/avowprint/AvowReviewFields";
import { AvowCompletionCopy } from "@/components/avowprint/AvowCompletionCopy";
import { CompanyAvowDriveImport } from "@/components/avowprint/CompanyAvowDriveImport";
import { CompanyAvowPrivacy } from "@/components/avowprint/CompanyAvowPrivacy";
import { validateWorkflowAttachments } from "@shared/avowWorkspaceWorkflows";
import { avowSourceKey } from "@shared/avowprintSourceKey";
import type { AvowFieldSizeValidation } from "@shared/avowprintFieldSize";
import { AvowLibrary, type DeleteDraftTarget } from "@/components/avowprint/AvowLibrary";
import { AvowWalkthrough } from "@/components/avowprint/AvowWalkthrough";
import "./AvowPrint.css";

type Kind = "total_loss" | "standalone";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const signatureSizeError = (message: string) => /Signature fields need at least (?:150 by 15\.5|60 by 12) PDF points for a readable AvowPrint record\./.test(message);

function AvowList({ kind, onOpen }: { kind: Kind; onOpen: (id: string) => void }) {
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

export function AvowEditor({ id, onBack, nativeAdmin, claimsAccess = true, companyWorkspace = false, companyUserId, initialDocument }: { id: string; onBack: () => void; nativeAdmin: boolean; claimsAccess?: boolean; companyWorkspace?: boolean; companyUserId?: number; /** Fresh same-mount company admission DTO; see useAvowDocument. */ initialDocument?: AvowDocument }) {
  const state = useAvowDocument(id, initialDocument);
  const { document: file, draft, busy, dirty } = state;
  const search = useSearch();
  const driveFocusDone = useRef(false);
  const documentState = useRef(state);
  documentState.current = state;
  const uploadDriveFiles = useCallback(async (files: File[]) => {
    await documentState.current.upload("document", files, { append: true, throwOnError: true });
  }, [id]);
  const reloadDriveFile = useCallback(async () => {
    const current = documentState.current;
    if (current.dirty && !window.confirm("Reload the saved file and discard these unsaved changes?")) throw new Error("Reload cancelled. Check saved files before importing again.");
    await current.reload();
  }, [id]);
  const [tab, setTab] = useState<"prepare" | "fields" | "preview">("prepare");
  const [selectedCompanyRecipientId, setSelectedCompanyRecipientId] = useState<string | undefined>();
  const [renderedId, setRenderedId] = useState<string | null>(null);
  const renderedGate = useRef<string | null>(null);
  const placementReady = useRef(false);
  placementReady.current = false;
  const [fieldFinal, setFieldFinal] = useState<{ versionId: string; inputs: string } | null>(null);
  const fieldFinalGate = useRef<typeof fieldFinal>(null);
  const [fieldSizeValidation, setFieldSizeValidation] = useState<AvowFieldSizeValidation | null>(null);
  const fieldSizeGate = useRef<AvowFieldSizeValidation | null>(null);
  const fieldSizeTarget = useRef({ src: "", fieldsKey: "" });
  const [pendingFieldReview, setPendingFieldReview] = useState<{ src: string; fieldsKey: string; inputs: string } | null>(null);
  const [signatureSizeRejected, setSignatureSizeRejected] = useState(false);
  const sendGate = useRef<(() => boolean) | null>(null);
  const dispatchLock = useRef(false);
  const sendSnapshot = useRef<{ versionId?: string; sha256?: string; revision?: number }>({});
  const previewGate = useRef<{ versionId?: string; inputs: string }>({ inputs: "" });
  const workingSource = useRef<{ versionId: string; inputs: string } | null>(null);
  const [sendOpen, setSendOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [checkpointError, setCheckpointError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const readiness = trpc.avowprintSigning.readiness.useQuery(undefined, { retry: false });
  const setup = trpc.avowprintSigning.initializeSeal.useMutation();
  const send = trpc.avowprintSigning.send.useMutation();
  const signing = trpc.avowprintSigning.requests.useQuery({ documentId: id }, { retry: false, refetchInterval: 30000, refetchOnWindowFocus: true });
  const [editingNewVersion, setEditingNewVersion] = useState(false);
  const retainedRequestSeen = useRef(false);
  const deleteDraft = trpc.avowprint.deleteDraft.useMutation();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const [sourceFocus, setSourceFocus] = useState(0);
  const [sentRequestCreated, setSentRequestCreated] = useState(false);
  const deleteTrigger = useRef<HTMLButtonElement>(null);
  const deleteCancel = useRef<HTMLButtonElement>(null);
  const utils = trpc.useUtils();
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    if (!companyWorkspace || busy || tab !== "prepare" || !file || driveFocusDone.current || new URLSearchParams(search).get("source") !== "drive") return;
    const source = editorRef.current?.querySelector<HTMLElement>("[data-avow-drive-source]");
    if (source) { source.focus(); source.scrollIntoView?.({ block: "center", behavior: "instant" }); driveFocusDone.current = true; }
  }, [companyWorkspace, busy, tab, file?.id, search]);
  useEffect(() => {
    if (!sourceFocus || tab !== "prepare") return;
    const source = editorRef.current?.querySelector<HTMLInputElement>('[data-upload-slot="ccc"] input[type="file"]');
    if (source && !source.disabled) { source.focus(); source.scrollIntoView?.({ block: "center", behavior: "instant" }); }
    setSourceFocus(0);
  }, [sourceFocus, tab]);
  const signingReady = signing.isFetchedAfterMount && !signing.error;
  if (sentRequestCreated || (signingReady && signing.data?.some(request => request.documentId === id))) retainedRequestSeen.current = true;
  const hasSentRequests = retainedRequestSeen.current;
  const canDeleteDraft = file?.canDeleteDraft === true && signingReady && !signing.isFetching && !hasSentRequests;
  const preview = file?.currentVersion ?? file?.versions[0] ?? null;
  sendSnapshot.current = { versionId: file?.currentVersion?.id, sha256: file?.currentVersion?.sha256, revision: file?.revision };
  const generationInputs = JSON.stringify([draft, state.title, state.claimNumber]);
  const sourceInputs = avowSourceKey(draft, state.title, state.claimNumber);
  const fieldsKey = JSON.stringify(draft?.fields ?? []);
  fieldSizeTarget.current = { src: preview?.url ?? "", fieldsKey };
  const sizeSnapshotMatches = (snapshot: AvowFieldSizeValidation | null) => !!snapshot && snapshot.src === fieldSizeTarget.current.src && snapshot.fieldsKey === fieldSizeTarget.current.fieldsKey;
  const currentSizesValid = () => sizeSnapshotMatches(fieldSizeGate.current) && !fieldSizeGate.current!.pending && fieldSizeGate.current!.issues.length === 0;
  const sizeValidationChanged = useCallback((validation: AvowFieldSizeValidation) => {
    const target = fieldSizeTarget.current;
    if (!live.current || validation.src !== target.src || validation.fieldsKey !== target.fieldsKey) return;
    fieldSizeGate.current = validation;
    setFieldSizeValidation(validation);
    if (validation.pending || validation.issues.length) documentState.current.setReviewedId(null);
  }, []);
  // Final generation may give the same placements a new PDF URL. Check that
  // actual PDF in the still-mounted editor before opening final review.
  useEffect(() => {
    if (!pendingFieldReview) return;
    if (pendingFieldReview.src !== preview?.url || pendingFieldReview.fieldsKey !== fieldsKey || pendingFieldReview.inputs !== generationInputs) { setPendingFieldReview(null); return; }
    if (fieldSizeValidation?.src === pendingFieldReview.src && fieldSizeValidation.fieldsKey === fieldsKey && !fieldSizeValidation.pending && fieldSizeValidation.issues.length === 0) { setPendingFieldReview(null); setTab("preview"); }
  }, [pendingFieldReview, fieldSizeValidation, preview?.url, fieldsKey, generationInputs]);
  if (!workingSource.current && file?.currentVersion && draft) workingSource.current = { versionId: file.currentVersion.id, inputs: avowSourceKey(file.draft, file.title, file.claimNumber) };
  previewGate.current = { versionId: preview?.id, inputs: generationInputs };
  const markRendered = useCallback(() => { if (preview && live.current && previewGate.current.versionId === preview.id && previewGate.current.inputs === generationInputs) { renderedGate.current = preview.id; setRenderedId(preview.id); } }, [preview?.id, generationInputs]);
  const previewFailed = useCallback(() => { if (live.current) { renderedGate.current = null; setRenderedId(null); state.setReviewedId(null); } }, [state.setReviewedId]);
  useEffect(() => {
    if (dirty || (fieldFinalGate.current && (fieldFinalGate.current.versionId !== file?.currentVersion?.id || fieldFinalGate.current.inputs !== generationInputs))) {
      fieldFinalGate.current = null; setFieldFinal(null); renderedGate.current = null; setRenderedId(null); state.setReviewedId(null);
    }
  }, [dirty, generationInputs, file?.currentVersion?.id, state.setReviewedId]);
  function back() { if (!dirty || window.confirm("Leave without saving these changes? Your earlier saved versions will remain unchanged.")) onBack(); }
  sendGate.current = null;
  function invalidateFieldReview() { setPendingFieldReview(null); fieldFinalGate.current = null; setFieldFinal(null); renderedGate.current = null; setRenderedId(null); state.setReviewedId(null); }
  function changeTitle(title: string) { if (!busy) { invalidateFieldReview(); state.changeTitle(title); } }
  function changeDraft(update: Parameters<typeof state.change>[0]) {
    if (busy) return;
    invalidateFieldReview();
    const composed: { title?: string } = {};
    // Keep the hook's functional update so successive source/attachment edits
    // use its latest draft. Compose only after an explicit canonical identity edit.
    state.change(previous => {
      const next = typeof update === "function" ? update(previous) : update;
      // Retire the old geometry key synchronously, before React rerenders: a
      // delayed editor callback must not enable a stale Continue or Send handler.
      fieldSizeTarget.current.fieldsKey = JSON.stringify(next.fields);
      if (JSON.stringify(previous.fields) !== fieldSizeTarget.current.fieldsKey) setSignatureSizeRejected(false);
      if (file?.kind === "total_loss" && previous.tl && next.tl) {
        const genericNewTitle = !file.currentVersion && !file.versions.length && !hasSentRequests && !state.reviewedId;
        composed.title = nextTLFileTitle(state.title, previous.tl, next.tl, genericNewTitle);
      }
      return next;
    });
    if (composed.title !== undefined) changeTitle(composed.title);
  }
  if (!file || !draft) return <div className="space-y-4"><Button variant="outline" onClick={onBack}><ArrowLeft className="h-4 w-4" />Back to files</Button>{state.query.error ? <div role="alert" className="rounded-xl border border-red-200 p-5 text-sm"><p>{state.query.error.message}</p><Button className="mt-3" variant="outline" onClick={() => void state.query.refetch()}>Retry</Button></div> : <p role="status">Opening your saved file…</p>}</div>;
  const isTL = file.kind === "total_loss";
  const companyPrivacy = companyWorkspace && !isTL ? <CompanyAvowPrivacy id={id} currentUserId={companyUserId} sourceKey={`${sourceInputs}:${file.currentVersion?.id ?? ""}`} title={state.title} /> : null;
  const requiresFieldStep = isTL || companyWorkspace;
  const current = !!file.currentVersion && !dirty;
  const hasCoOwner = !!draft.tl && hasTLCoOwner(draft.tl);
  const recipientErrors = draft.recipients.flatMap(validateRecipientForSend);
  if (!draft.recipients.some(recipient => recipient.role === "signer")) recipientErrors.push("Add at least one signer.");
  if (new Set(draft.recipients.map(recipient => recipient.id)).size !== draft.recipients.length) recipientErrors.push("Recipient IDs must be unique.");
  if (!["sequential", "parallel", "mixed"].includes(draft.routing)) recipientErrors.push("Choose a valid signing order.");
  const recipientsReady = recipientErrors.length === 0;
  placementReady.current = recipientsReady && !busy;
  const canCarryOwners = !!draft.tl?.claimantName.trim() && !!draft.tl.claimantEmail.trim() && (!hasCoOwner || (!!draft.tl.coOwnerName.trim() && !!draft.tl.coOwnerEmail?.trim()));
  const fieldErrors = preview ? [...validateSigningFields(draft.recipients, draft.fields, preview.pages), ...validateTLRequiredSigning(draft, preview.suggestedFields ?? [], preview.pages)] : ["Generate a preview PDF first."];
  const missingSlots = draft.tl ? (["ccc", "license", "registration", "title"] as const).filter(slot => !draft.attachments[slot].length && !draft.tl!.unavailable[slot].trim()) : [];
  const generationErrors = draft.tl ? validateTLDraft(draft.tl) : [
    ...(draft.composition ? (draft.composition.body.trim() ? [] : ["Write your document text before generating a signing version."]) : draft.attachments.document.length > 0 ? [] : ["Write a document from scratch or add PDFs before generating a signing version."]),
    ...validateWorkflowAttachments(draft.workflow, draft.attachments.document),
  ];
  const canGenerate = !busy && generationErrors.length === 0 && missingSlots.length === 0;
  const uploadMessage = state.uploadProgress
    ? state.uploadProgress.phase === "preparing" ? "Preparing files for upload. Keep this page open."
      : state.uploadProgress.phase === "processing" ? "Checking uploaded files and preparing pages. Keep this page open."
      : `Uploading files${state.uploadProgress.uploadedBytes > 0 ? ` — ${(state.uploadProgress.uploadedBytes / (1024 * 1024)).toFixed(1)} of ${(state.uploadProgress.totalBytes / (1024 * 1024)).toFixed(1)} MB transferred` : ""}. Keep this page open.`
    : null;
  const prepareIssue = busy ? uploadMessage || "Saving changes or preparing your PDF. Please wait."
    : draft.composition && !draft.composition.body.trim() ? "Write your document text, or remove the written cover to continue."
    : !draft.composition && !draft.attachments.document.length ? "Upload files, choose Write, or import from Drive to continue."
    : generationErrors[0] || null;
  const fieldStepComplete = !requiresFieldStep || (!!fieldFinal && fieldFinal.versionId === file.currentVersion?.id && fieldFinal.inputs === generationInputs && current);
  const sourceMatchesWorking = workingSource.current?.versionId === preview?.id && workingSource.current?.inputs === sourceInputs;
  // Keep readiness consistent with persist(): signing-field checks alone
  // do not validate geometry or the draft's bounded schema. Never normalize input.
  const fieldDraftCheck = workspaceDraftSchema.safeParse(draft);
  const fieldDraftError = !fieldDraftCheck.success ? avowDraftValidationMessage(fieldDraftCheck.error) : null;
  // Physical readability is a native signing safeguard in every workspace.
  const requiresSizeCheck = true;
  const matchingSizeValidation = sizeSnapshotMatches(fieldSizeValidation) ? fieldSizeValidation : null;
  const sizesReady = !requiresSizeCheck || (!!matchingSizeValidation && !matchingSizeValidation.pending && matchingSizeValidation.issues.length === 0);
  const firstSizeIssue = matchingSizeValidation?.issues[0];
  const sizeReviewIssue = !requiresSizeCheck || sizesReady ? null
    : !matchingSizeValidation ? (tab === "fields" ? "Load the current PDF to check signature sizes; retry the PDF in Place fields if it cannot load." : "Visit Place fields to check signature sizes on the current PDF.")
    : matchingSizeValidation.pending ? "Checking signature sizes on the current PDF. Please wait; if the PDF cannot load, retry it in Place fields."
    : firstSizeIssue ? `Page ${firstSizeIssue.page} · ${draft.fields.find(field => field.id === firstSizeIssue.fieldId)?.label || "Signature"}: ${firstSizeIssue.message}` : "Visit Place fields to check signature sizes on the current PDF.";
  const canFinalizeFields = canGenerate && !!preview && fieldErrors.length === 0 && sourceMatchesWorking && (!companyWorkspace || recipientsReady) && !fieldDraftError && sizesReady && !signatureSizeRejected;
  const fieldsNeedWorkingPdf = !preview || !sourceMatchesWorking || generationErrors.length > 0 || missingSlots.length > 0;
  // Show the next actionable prerequisite at the action itself, not only in the
  // distant sidebar/inspector. Pending valid recipients/fields need no extra Save.
  const fieldReviewIssue = busy ? "Saving changes or preparing the PDF. Please wait."
    : generationErrors[0] ? `Return to ${companyWorkspace ? "Step 1" : "Prepare"}: ${generationErrors[0]}`
    : missingSlots.length ? `Return to ${companyWorkspace ? "Step 1" : "Prepare"} to complete the required source attachments.`
    : fieldsNeedWorkingPdf ? (companyWorkspace ? "Return to Step 1 and choose Continue to step 2 to refresh the working PDF after document or title changes." : "Return to Prepare and choose Generate & preview to refresh the working PDF after document or title changes.")
    : recipientErrors[0] || fieldDraftError || fieldErrors[0] || sizeReviewIssue || (signatureSizeRejected ? "Adjust the affected signature in Place fields, then generate and review a new PDF." : null);
  const canSend = !busy && current && fieldStepComplete && fieldErrors.length === 0 && !fieldDraftError && sizesReady && !signatureSizeRejected && !!readiness.data?.enabled && readiness.data?.completionCopyReady !== false && generationErrors.length === 0 && missingSlots.length === 0 && state.reviewedId === file.currentVersion?.id && renderedId === file.currentVersion?.id;
  sendGate.current = () => live.current && canSend && (!requiresSizeCheck || currentSizesValid()) && !!file.currentVersion && state.isCurrentReview(file.currentVersion.id) && renderedGate.current === file.currentVersion.id && (!requiresFieldStep || (fieldFinalGate.current?.versionId === file.currentVersion.id && fieldFinalGate.current.inputs === generationInputs));
  async function continueToFields() {
    if (!companyWorkspace || !canGenerate) return;
    // Reuse only the server-confirmed current PDF for these unchanged sources.
    // Pending edits still pass through save + generate under the hook's lock.
    if (current && sourceMatchesWorking) { setTab("fields"); return; }
    await generate();
  }
  async function generate(finalFields = false) {
    if (!canGenerate || (requiresFieldStep && finalFields && (tab !== "fields" || !canFinalizeFields || (requiresSizeCheck && !currentSizesValid())))) return;
    fieldFinalGate.current = null; setFieldFinal(null); renderedGate.current = null; setRenderedId(null); state.setReviewedId(null);
    setCheckpointError(null); setNotice(null);
    const result = await state.generate(isTL && finalFields ? { finalizeFields: true } : undefined);
    if (result && live.current) {
      if (result.currentVersion) workingSource.current = { versionId: result.currentVersion.id, inputs: avowSourceKey(result.draft, result.title, result.claimNumber) };
      const version = result.currentVersion;
      const checkpoint = version?.tlFieldCheckpoint;
      const confirmedFields = !!version && !!checkpoint && checkpoint.version === 1 && checkpoint.versionId === version.id && checkpoint.sha256 === version.sha256 && checkpoint.sourceRevision === version.revision - 1 && Number.isInteger(checkpoint.confirmedByUserId) && checkpoint.confirmedByUserId > 0 && Number.isFinite(checkpoint.confirmedAt) && checkpoint.confirmedAt > 0;
      if (isTL && finalFields && version && confirmedFields) {
        const proof = { versionId: version.id, inputs: JSON.stringify([result.draft, result.title, result.claimNumber ?? ""]) };
        fieldFinalGate.current = proof; setFieldFinal(proof);
        const finalFieldsKey = JSON.stringify(result.draft.fields);
        const validFinalSizes = fieldSizeGate.current?.src === version.url && fieldSizeGate.current.fieldsKey === finalFieldsKey && !fieldSizeGate.current.pending && fieldSizeGate.current.issues.length === 0;
        if (validFinalSizes) setTab("preview");
        else { setPendingFieldReview({ src: version.url, fieldsKey: finalFieldsKey, inputs: proof.inputs }); setTab("fields"); }
        setNotice("Fields saved and final preview generated. Review this exact PDF before sending.");
      } else if (isTL && finalFields) {
        setTab("fields");
        setCheckpointError("The server did not confirm the required fields for this PDF. Save fields and generate the final preview again before reviewing or sending.");
      } else if (isTL) {
        setTab("fields"); setNotice("Working PDF saved. Step 2 is required: add suggested fields, place any extras, then save fields and generate the final preview.");
      } else if (companyWorkspace && finalFields && version) {
        const proof = { versionId: version.id, inputs: JSON.stringify([result.draft, result.title, result.claimNumber ?? ""]) };
        fieldFinalGate.current = proof; setFieldFinal(proof);
        const finalFieldsKey = JSON.stringify(result.draft.fields);
        const validFinalSizes = fieldSizeGate.current?.src === version.url && fieldSizeGate.current.fieldsKey === finalFieldsKey && !fieldSizeGate.current.pending && fieldSizeGate.current.issues.length === 0;
        if (validFinalSizes) setTab("preview");
        else { setPendingFieldReview({ src: version.url, fieldsKey: finalFieldsKey, inputs: proof.inputs }); setTab("fields"); }
        setNotice("Fields saved and final preview generated. Review this exact PDF before sending.");
      } else if (companyWorkspace) {
        setTab("fields"); setNotice("Step 2: add recipients and routing, then place their fields. Continue to review saves everything and prepares the final PDF.");
      } else { setTab("fields"); setNotice("Preview generated. Complete recipients and routing, then place fields. Review the final PDF after your fields are saved."); }
    }
  }
  function suggestedFields() {
    if (!preview || busy || !placementReady.current) return;
    changeDraft(previous => addSuggestedTLOwnerFields(previous, preview.suggestedFields ?? []));
    setTab("fields");
  }
  function changeTL(tl: TLDraft) {
    changeDraft(previous => {
      if (!hasTLCoOwner(tl) && !hasTLPoaRepresentative(tl) && (!previous.tl || (!hasTLCoOwner(previous.tl) && !hasTLPoaRepresentative(previous.tl)))) return { ...previous, tl };
      // Bind any legacy custom-ID owner using the old identity before a name or
      // email correction, then follow that stable recipient in the new draft.
      let next = { ...syncTLOwnerRecipients(previous), tl };
      if (previous.tl && hasTLCoOwner(previous.tl) && tl.hasCoOwner === false) {
        const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
        const oldName = normalize(previous.tl.coOwnerName);
        const oldEmail = normalize(previous.tl.coOwnerEmail ?? "");
        const matches = previous.recipients.filter(recipient => oldName && normalize(recipient.name) === oldName && (!oldEmail || normalize(recipient.email) === oldEmail));
        const removedIds = new Set(["co-owner", ...(matches.length === 1 ? [matches[0].id] : [])]);
        next = { ...next, recipients: next.recipients.filter(recipient => !removedIds.has(recipient.id)), fields: next.fields.filter(field => !removedIds.has(field.recipientId)) };
      }
      return syncTLOwnerRecipients(next);
    });
  }
  async function removeDraft() {
    if (!canDeleteDraft || busy) return;
    setDeleteError(null);
    const result = await state.run(async () => {
      try { return await deleteDraft.mutateAsync({ id: file.id, revision: file.revision }); }
      catch (error) { if (live.current) setDeleteError(error instanceof Error ? error.message : "Could not delete the draft. Retry or reload the saved file."); throw error; }
    });
    if (result && live.current) { setDeleteOpen(false); onBack(); }
  }
  async function dispatch() {
    if (dispatchLock.current || !sendGate.current?.() || !file?.currentVersion || sendSnapshot.current.versionId !== file.currentVersion.id || sendSnapshot.current.sha256 !== file.currentVersion.sha256 || sendSnapshot.current.revision !== file.revision) return;
    dispatchLock.current = true;
    try {
    const v = file.currentVersion;
    let rejectedSize = false;
    const result = await state.run(async () => {
      try { return await send.mutateAsync({ id: file.id, revision: file.revision, versionId: v.id, sha256: v.sha256 }); }
      catch (error) {
        // This exact pre-insert native rejection proves no request was created.
        // Other failures retain the existing uncertain-history recovery below.
        if (requiresSizeCheck && error instanceof Error && signatureSizeError(error.message)) {
          rejectedSize = true;
          if (live.current) { setSignatureSizeRejected(true); invalidateFieldReview(); setNotice(null); }
        }
        throw error;
      }
    });
    if (result && live.current) { setSentRequestCreated(true); setEditingNewVersion(false); setDeleteOpen(false); setSendOpen(false); setHistoryOpen(true); setNotice(`Signing request saved. Check signing history for status and completed copies.`); try { await Promise.all([utils.avowprintSigning.requests.invalidate({ documentId: id }), utils.avowprint.list.invalidate()]); } catch { if (live.current) setNotice(`Signing request saved. Refresh signing history for the latest status.`); } }
    else if (rejectedSize && live.current) setSendOpen(false);
    else if (live.current) {
      // A network failure is not proof that the request was never saved. Fetch
      // its history before offering draft deletion or another send attempt.
      setSendOpen(false);
      await Promise.allSettled([signing.refetch(), utils.avowprint.list.invalidate()]);
    }
    } finally { dispatchLock.current = false; }
  }
  async function initialize() {
    if (!window.confirm("Create a dedicated Whip self-issued digital-seal key? It will be encrypted at rest. This enables integrity verification, but is not an Adobe-trusted or independently identity-verified certificate. No email will be sent by this setup action.")) return;
    await state.run(async () => { await setup.mutateAsync({ confirm: true }); if (live.current) await readiness.refetch(); });
  }
  const sizeRejectedError = requiresSizeCheck && !!state.error && signatureSizeError(state.error);
  const operationError = sizeRejectedError ? "A signature field needs more room for a readable signature. Adjust signature fields, then generate and review a new PDF. No invitations were sent." : state.error || checkpointError;
  const nativeSetup = <section className="rounded-xl border border-border bg-card p-4 text-card-foreground space-y-3"><h3 className="font-semibold flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-teal-600" />Native signing setup</h3>{readiness.isLoading ? <p className="text-xs text-muted-foreground">Checking seal and sender…</p> : <><p className="text-xs">Digital seal: {readiness.data?.sealReady ? "Configured" : "Not configured"}<br />Email sender: {readiness.data?.senderReady ? readiness.data.senderEmail || "Ready" : "Not connected"}</p>{readiness.error && <p className="text-xs text-red-700 dark:text-red-300">{readiness.error.message}</p>}{readiness.data?.reasons.map(reason => <p key={reason} className="text-xs text-muted-foreground">{reason}</p>)}{nativeAdmin && readiness.data && !readiness.data.sealReady && <Button size="sm" variant="outline" disabled={busy || setup.isPending} onClick={() => void initialize()}>Set up native seal</Button>}{!readiness.data?.senderReady && claimsAccess && !companyWorkspace && <Link href="/rental-handoff" className="text-xs underline">Manage the shared Gmail sender</Link>}{!readiness.data?.senderReady && (!claimsAccess || companyWorkspace) && <p className="text-xs text-muted-foreground">Ask the company owner to connect the shared email sender.</p>}{readiness.data?.certificateUrl && <a href={readiness.data.certificateUrl} className="block text-xs underline">Download public seal certificate</a>}<p className="text-xs text-muted-foreground">A self-issued seal detects document changes, but is not automatically Adobe-trusted. Email links confirm access to the addressed invitation.</p></>}</section>;
  const recipientAside = ((!companyWorkspace || tab !== "prepare") && <aside className={`min-w-0 space-y-4${companyWorkspace && !isTL ? " company-recipient-sidebar company-avow-recipient-rail xl:col-start-2 xl:row-start-1" : ""}`}>{(!companyWorkspace || tab !== "prepare") && <AvowRecipients compact={companyWorkspace && !isTL} {...(companyWorkspace && !isTL ? { selectedRecipientId: selectedCompanyRecipientId, onSelectedRecipientChange: setSelectedCompanyRecipientId } : {})} draft={draft} onChange={changeDraft} disabled={busy} />}{draft.tl && <Button className="w-full" variant="outline" disabled={busy || !canCarryOwners} onClick={() => changeDraft(previous => syncTLOwnerRecipients(previous))}>{hasCoOwner ? "Use owner names & emails" : "Use claimant name & email"}</Button>}
        {companyWorkspace && !isTL ? <details className="rounded-xl border border-border bg-card p-3 text-card-foreground"><summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-medium"><ShieldCheck aria-hidden="true" className="h-4 w-4" />Signing setup<span className="ml-auto text-xs text-muted-foreground">{readiness.data?.enabled && !readiness.error ? "Ready" : "Needs attention"}</span></summary>{nativeSetup}</details> : nativeSetup}
        {(!companyWorkspace || isTL) && generationErrors.length > 0 && <details className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-blue-950 dark:border-blue-800 dark:bg-blue-950/30 dark:text-blue-200"><summary className="cursor-pointer text-sm font-semibold">Complete packet details ({generationErrors.length})</summary><ul className="mt-2 list-disc space-y-1 pl-4 text-xs">{generationErrors.map(message => <li key={message}>{message}</li>)}</ul></details>}
        {(!companyWorkspace || isTL) && (fieldErrors.length > 0 || missingSlots.length > 0) && <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"><h3 className="text-sm font-semibold">Before sending</h3><ul className="mt-2 list-disc space-y-1 pl-4 text-xs">{fieldErrors.map(message => <li key={message}>{message}</li>)}{missingSlots.map(slot => <li key={slot}>Upload {slot} or document why it is unavailable.</li>)}</ul></section>}
        <AvowCompletionCopy compact={companyWorkspace && !isTL} email={readiness.data?.completionCopyEmail} ready={readiness.data?.completionCopyReady} loading={readiness.isLoading} />
        {isTL && <details className="rounded-xl border border-border bg-card p-4 text-card-foreground text-xs"><summary className="cursor-pointer font-semibold">Title & odometer execution</summary><p className="mt-2 text-muted-foreground">The official state form is preserved. Maryland’s titling/odometer e-signature guidance calls for stronger identity proofing than an email link alone. Confirm the applicable title-execution process before relying on an electronically signed POA. The title clerk’s signature remains blank.</p></details>}
      </aside>);
  const documentSteps = <div className={`avow-stepper flex flex-wrap gap-2${companyWorkspace ? " company-preparation__steps" : ""}`} role="tablist" aria-label="Document steps">{(companyWorkspace ? ([["prepare", "1 · Add document"], ["fields", "2 · Recipients & fields"], ["preview", "3 · Review & send"]] as const) : ([["prepare", "1 · Prepare"], ["fields", "2 · Place fields"], ["preview", "3 · Review PDF"]] as const)).map(([value, label]) => <button key={value} role="tab" aria-selected={tab === value} aria-current={tab === value ? "step" : undefined} disabled={companyWorkspace && (busy || (value === "fields" && !canGenerate))} onClick={() => { if (companyWorkspace && value === "fields" && tab !== "fields") void continueToFields(); else setTab(value); }} className={`rounded-lg px-4 py-2 text-sm font-semibold focus-visible:ring-2 ${tab === value ? "bg-blue-100 text-blue-950 dark:bg-blue-950/50 dark:text-blue-200" : "border border-border bg-card text-card-foreground"}`}>{isTL && value === "fields" ? "2 · Place fields · Required" : label}</button>)}</div>;
  if ((hasSentRequests && !editingNewVersion) || !signingReady) {
    sendGate.current = null;
    return <div className="avow-editor space-y-5" aria-label="Sent file signing status">
    <header className={`avow-editor__toolbar flex flex-wrap items-start justify-between gap-3${companyWorkspace ? " company-editor__toolbar" : ""}`}><div><Button variant="ghost" size="sm" className="-ml-3 mb-1 gap-1" onClick={back}><ArrowLeft className="h-4 w-4" />{isTL ? "Total Loss file library" : "Saved files"}</Button><h1 className="text-xl font-semibold tracking-tight">Signing status &amp; completed copies</h1><p className="mt-2 break-words text-sm font-medium">{file.title}</p><p className="mt-1 break-all text-xs text-muted-foreground">{companyWorkspace ? "" : file.avowId}{file.claimNumber ? `${companyWorkspace ? "" : " · "}${file.claimNumber}` : ""}</p></div>{hasSentRequests && signingReady && <Button variant="outline" disabled={busy} onClick={() => { setEditingNewVersion(true); setTab("prepare"); }}>Prepare a new version</Button>}</header>
    {(hasSentRequests || signing.error) && companyPrivacy}
    <p className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 text-sm text-foreground dark:border-teal-800 dark:bg-teal-950/20">Sent packets stay frozen and cannot be deleted as drafts. Review each signer’s progress, resend their signing link or set a reminder below. Changes to the packet require a new version and fresh signatures.</p>
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {!signingReady && !signing.error && <p role="status" className="text-sm text-muted-foreground">Checking signing requests before opening this file…</p>}
    <AvowRequestHistory compact={companyWorkspace} documentId={id} enabled expectedSent={hasSentRequests} />
    <VersionHistory versions={file.versions} />
  </div>;
  }
  return <div ref={editorRef} className={`avow-editor space-y-5${companyWorkspace ? " company-editor" : ""}`}>
    <div className={`avow-editor__toolbar flex flex-wrap items-start justify-between gap-3${companyWorkspace ? " company-editor__toolbar" : ""}`}><div><Button variant="ghost" size="sm" className="-ml-3 mb-1 gap-1" disabled={busy} onClick={back}><ArrowLeft className="h-4 w-4" />{isTL ? "Total Loss file library" : "Saved files"}</Button><h1 className="text-xl font-semibold tracking-tight">{isTL ? "Total Loss Settlement Packet" : companyWorkspace ? "Prepare document" : "AvowPrint by Whip"}</h1><p className="mt-1 text-xs text-muted-foreground break-all">{!companyWorkspace && <>{file.avowId} · Revision {file.revision} · </>}{dirty ? "Unsaved changes" : "Saved"}</p></div><div className={`flex flex-wrap gap-2${companyWorkspace ? " company-editor__actions" : ""}`}>{hasSentRequests && <Button variant="outline" disabled={busy} onClick={() => setEditingNewVersion(false)}>View signing status</Button>}{canDeleteDraft && <Button ref={deleteTrigger} variant="outline" className={companyWorkspace ? "min-h-11 min-w-11 px-3" : undefined} aria-label={companyWorkspace ? "Delete draft" : undefined} title={companyWorkspace ? "Delete draft" : undefined} disabled={busy} onClick={() => { setDeleteError(null); setDeleteOpen(true); }}>{companyWorkspace ? <><Trash2 aria-hidden="true" className="h-4 w-4" /><span className="sr-only">Delete draft</span></> : "Delete draft"}</Button>}<Button variant="outline" className={companyWorkspace ? "min-h-11 min-w-11 gap-2" : "gap-2"} aria-label={companyWorkspace ? "Save draft" : undefined} title={companyWorkspace ? "Save draft" : undefined} hidden={companyWorkspace && tab === "prepare"} disabled={busy || !dirty} onClick={() => void state.save()}><Save className="h-4 w-4" />{busy ? "Working…" : companyWorkspace ? <span className="sr-only">Save draft</span> : "Save file"}</Button>{!companyWorkspace && <Button variant="outline" className="gap-2" aria-describedby={tab === "fields" ? isTL ? "avow-field-review-status" : "avow-native-field-status" : undefined} disabled={isTL && tab === "fields" ? !canFinalizeFields : !canGenerate} onClick={() => void generate(isTL && tab === "fields")}><Eye className="h-4 w-4" />Generate &amp; preview</Button>}<Button className="avow-primary min-h-11 gap-2" aria-label={companyWorkspace ? "Send with AvowPrint" : undefined} hidden={companyWorkspace && tab !== "preview"} disabled={!canSend} onClick={() => { if (sendGate.current?.()) setSendOpen(true); }}><Send aria-hidden="true" className="h-4 w-4" />{companyWorkspace ? "Send" : "Send with AvowPrint"}</Button></div></div>
    {companyWorkspace && !isTL ? <section className="company-editor__metadata" aria-label="Company document details">
      <label className="block text-xs font-semibold">File title<Input value={state.title} disabled={busy} onChange={event => changeTitle(event.target.value)} /></label>
      {companyPrivacy}
    </section> : companyPrivacy}
    {!canDeleteDraft && !companyWorkspace && <p className="text-xs leading-5 text-muted-foreground">Delete draft is available for your never-sent files, including generated previews. Files with signing requests stay protected, even if a later draft is unsent.</p>}
    {(operationError || notice) && <div className={`rounded-lg border p-3 text-sm ${operationError ? "border-red-200 bg-red-50 text-red-900 dark:bg-red-950/30 dark:text-red-200" : "border-teal-200 bg-teal-50 text-teal-900 dark:bg-teal-950/30 dark:text-teal-200"}`} role={operationError ? "alert" : "status"}>{operationError || notice}{sizeRejectedError && <Button className="avow-primary ml-3" disabled={busy} onClick={() => { invalidateFieldReview(); setTab("fields"); }}>Adjust signature fields</Button>}{isTL && state.error && /Attachment .+\.pdf|total-loss packet could not be rendered|unsupported.*PDF/i.test(state.error) && <button type="button" className="ml-3 underline" disabled={busy} onClick={() => { setTab("prepare"); setSourceFocus(previous => previous + 1); }}>Review packet sources</button>}{state.error && <button className="ml-3 underline" disabled={busy} onClick={() => { if (!dirty || window.confirm("Reload the saved file and discard these unsaved changes?")) { invalidateFieldReview(); void state.reload(); } }}>Reload saved file</button>}</div>}
    <details hidden={companyWorkspace && !hasSentRequests} open={historyOpen} onToggle={event => setHistoryOpen(event.currentTarget.open)} className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 text-foreground dark:border-teal-800 dark:bg-teal-950/20">
      <summary className="cursor-pointer rounded text-sm font-semibold text-teal-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 dark:text-teal-100">Signing status &amp; completed copies</summary>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Open this file’s signing requests to see who has signed and download the completed signed PDF and audit history. Earlier signed versions stay here when you edit a new draft.</p>
      <div className="mt-4 space-y-4"><AvowRequestHistory compact={companyWorkspace} documentId={id} enabled /><VersionHistory versions={file.versions} /></div>
    </details>
    {companyWorkspace && documentSteps}
    <div className={`grid gap-5 ${companyWorkspace && tab === "prepare" ? "grid-cols-1" : "xl:grid-cols-[minmax(0,1fr)_340px]"}`}>
      {companyWorkspace && !isTL && recipientAside}
      <div className={`min-w-0 space-y-4${companyWorkspace && !isTL ? " xl:col-start-1 xl:row-start-1" : ""}`}>
        {!companyWorkspace && documentSteps}
        {tab === "prepare" && <div className="space-y-4">{isTL && draft.tl ? <AvowFileTitle title={state.title} tl={draft.tl} onTitleChange={changeTitle} onTLChange={changeTL} disabled={busy} /> : !companyWorkspace ? <section className="rounded-xl border border-border bg-card p-4 text-card-foreground grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold">File title<Input value={state.title} disabled={busy} onChange={e => changeTitle(e.target.value)} /></label>{!isTL && !companyWorkspace && <label className="text-xs font-semibold">Claim reference (optional)<Input value={state.claimNumber} disabled={busy} onChange={e => state.changeClaim(e.target.value)} placeholder="Leave blank to send independently" /></label>}{!companyWorkspace && <p className="text-xs text-muted-foreground sm:col-span-2">Claim references organize this local file; they do not change Snapsheet exposure assignments.</p>}</section> : null}
          {!isTL && !companyWorkspace && <section aria-label="Document source" className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 dark:border-blue-800 dark:bg-blue-950/20"><h2 className="text-sm font-semibold">Create your document</h2><div className="mt-3 flex flex-wrap gap-2"><Button variant={draft.composition ? "secondary" : "outline"} disabled={busy} onClick={() => { if (!draft.composition) changeDraft(previous => ({ ...previous, composition: { body: "" } })); }}>Write from scratch</Button>{draft.composition && <Button variant="outline" disabled={busy} onClick={() => { if (draft.composition?.body.trim() && !window.confirm("Remove this draft's written cover? Selected PDFs and earlier versions stay retained.")) return; changeDraft(previous => { const { composition, ...rest } = previous; return rest; }); }}>Remove written cover</Button>}</div><p className="mt-3 text-xs text-muted-foreground">Your written cover comes first, followed by PDFs in the order below. Generate one signing document, place fields and review the exact PDF before sending.</p></section>}
          {draft.tl ? <TLPacketForm value={draft.tl} onChange={changeTL} assets={file.assets} attachments={draft.attachments} onAttachmentsChange={attachments => changeDraft(previous => ({ ...previous, attachments }))} onUpload={(slot, files) => { invalidateFieldReview(); return state.upload(slot, files, { throwOnError: true }); }} disabled={busy} prefill={<AvowCccPrefill document={file} draft={draft} change={changeDraft} disabled={busy} />} /> : <>{!companyWorkspace && <>{draft.composition && <AvowCompositionEditor body={draft.composition.body} format={draft.composition.format} title={state.title} onChange={body => changeDraft(previous => ({ ...previous, composition: { ...previous.composition, body } }))} onCompositionChange={composition => changeDraft(previous => ({ ...previous, composition }))} disabled={busy} />}<AvowPacketSources allowImages={companyWorkspace} allowDocx={!isTL} assets={file.assets} selectedIds={draft.attachments.document} workflow={draft.workflow} disabled={busy} onChange={(ids, workflow) => changeDraft(previous => ({ ...previous, attachments: { ...previous.attachments, document: ids }, ...(workflow ? { workflow } : {}) }))} onUpload={files => { invalidateFieldReview(); return state.upload("document", files, { append: true, throwOnError: true }); }} /></>}</>}

        </div>}
        {companyWorkspace && !isTL && <div className="company-preparation" hidden={tab !== "prepare"}>
          <AvowPacketSources compact allowImages allowDocx assets={file.assets} selectedIds={draft.attachments.document} workflow={draft.workflow} disabled={busy || tab !== "prepare"} onChange={(ids, workflow) => changeDraft(previous => ({ ...previous, attachments: { ...previous.attachments, document: ids }, ...(workflow ? { workflow } : {}) }))} onUpload={files => { invalidateFieldReview(); return state.upload("document", files, { append: true, throwOnError: true }); }}
            sourceActions={<div className="company-preparation__alternatives">
              <Button type="button" variant={draft.composition ? "secondary" : "outline"} className="min-h-11 gap-2" aria-label="Write from scratch" title="Write a document from scratch" disabled={busy} onClick={() => { if (!draft.composition) changeDraft(previous => ({ ...previous, composition: { body: "" } })); }}><PenLine aria-hidden="true" className="h-5 w-5" />Write</Button>
              <details className="company-preparation__drive" open={new URLSearchParams(search).get("source") === "drive" ? true : undefined}>
                <summary className="min-h-11 cursor-pointer rounded-md border border-border px-3 py-2 text-sm font-medium" aria-label="Import from Google Drive" title="Import from Google Drive"><img src="/avowprint-google-drive.png" alt="" aria-hidden="true" width={20} height={20} className="h-5 w-5 shrink-0" /><span>Drive</span><ChevronRight aria-hidden="true" className="company-preparation__chevron h-4 w-4" /></summary>
                <div data-avow-drive-source hidden={tab !== "prepare"} tabIndex={-1} className="mt-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"><CompanyAvowDriveImport disabled={busy || tab !== "prepare"} onUpload={uploadDriveFiles} onReload={reloadDriveFile} /></div>
              </details>
              {draft.composition && <Button type="button" variant="ghost" className="company-preparation__remove min-h-11 min-w-11" aria-label="Remove written cover" title="Remove written cover" disabled={busy} onClick={() => { if (draft.composition?.body.trim() && !window.confirm("Remove this draft's written cover? Selected PDFs and earlier versions stay retained.")) return; changeDraft(previous => { const { composition, ...rest } = previous; return rest; }); }}><Trash2 aria-hidden="true" className="h-4 w-4" /><span className="sr-only">Remove written cover</span></Button>}
            </div>}
            footer={<section aria-label="Continue document preparation" className="company-preparation__continue space-y-2">
              <Button className="avow-primary min-h-11 gap-2" aria-label={busy ? "Preparing document…" : "Continue to step 2"} aria-describedby={prepareIssue ? "avow-company-prepare-status" : undefined} disabled={!canGenerate} onClick={() => void continueToFields()}>{busy ? "Preparing document…" : "Continue"}<ChevronRight aria-hidden="true" className="h-4 w-4" /></Button>
              <p id="avow-company-prepare-status" role="status" aria-live="polite" className={prepareIssue ? "text-sm text-muted-foreground" : "sr-only"}>{prepareIssue || "Ready to continue"}</p>
            </section>}>
            {draft.composition && <AvowCompositionEditor body={draft.composition.body} format={draft.composition.format} title={state.title} onChange={body => changeDraft(previous => ({ ...previous, composition: { ...previous.composition, body } }))} onCompositionChange={composition => changeDraft(previous => ({ ...previous, composition }))} disabled={busy} />}
          </AvowPacketSources>
        </div>}
        {tab === "fields" && <div className="space-y-3">
          {!companyWorkspace && <section aria-label="Recipients required before fields" className="rounded-xl border-2 border-blue-300 bg-blue-50 p-4 text-sm text-blue-950 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-100">
            <h2 className="font-semibold">Complete recipients and routing before placing fields</h2>
            <p className="mt-1">Enter each signer and copy recipient, and confirm the signing order in Recipients &amp; routing. Then place fields, save your changes and review the final PDF before sending.</p>
            {!recipientsReady && <><ul className="mt-2 list-disc pl-5" role="alert">{recipientErrors.map((message, index) => <li key={`${index}-${message}`}>{message}</li>)}</ul><Button className="mt-3" variant="outline" disabled={busy} onClick={() => { if (!companyWorkspace) setTab("prepare"); const panel = editorRef.current?.querySelector<HTMLElement>('[aria-label="Recipients and routing"]'); panel?.scrollIntoView?.({ block: "center", behavior: "smooth" }); panel?.querySelector<HTMLInputElement>("input:not(:disabled)")?.focus(); }}>Complete recipients &amp; routing</Button></>}
          </section>}
          {companyWorkspace && !isTL && <section aria-label="Company field preparation" className="company-field-next flex flex-wrap items-center gap-3">
            <Button className="avow-primary min-h-11 gap-2" disabled={!canFinalizeFields} aria-describedby="avow-field-review-status" onClick={() => void generate(true)}>{busy ? "Preparing review…" : "Continue to review"}<ChevronRight aria-hidden="true" className="h-4 w-4" /></Button>
            <p id="avow-field-review-status" role="status" aria-live="polite" className={fieldReviewIssue ? "min-w-0 flex-1 text-sm text-muted-foreground" : "sr-only"}>{fieldReviewIssue || "Ready to review"}</p>
            {!busy && fieldsNeedWorkingPdf && <Button variant="outline" onClick={() => setTab("prepare")}>Return to Add document</Button>}
          </section>}
          {isTL && <section aria-label="Required field checkpoint" className="rounded-xl border-2 border-blue-300 bg-blue-50 p-4 text-blue-950 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-100 space-y-3">
            <h2 className="text-lg font-semibold">Place fields — required before final review</h2>
            <p className="text-sm">Required for every handler; no browser setting can skip this step.</p>
            <ol className="list-decimal space-y-1 pl-5 text-sm"><li>Add the suggested owner, co-owner and representative fields that apply to this packet.</li><li>Place any extra fields and check each assigned signer in the editor below.</li><li>Save fields and generate the final preview. Then review the PDF before sending.</li></ol>
            {fieldErrors.length > 0 ? <div role="alert"><h3 className="text-sm font-semibold">Required fields or recipients still need attention ({fieldErrors.length})</h3><ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{fieldErrors.map(message => <li key={message}>{message}</li>)}</ul></div> : <p className="text-sm">Required signing fields are placed. Add any extras, then save fields and generate the final preview.</p>}
            {(generationErrors.length > 0 || missingSlots.length > 0) && <p className="text-sm">Complete the packet details and source attachments in Prepare before generating the final preview.</p>}
            {preview && !sourceMatchesWorking && <p role="alert" className="text-sm">Packet details or source attachments changed. Return to Prepare and generate a working PDF before confirming its fields.</p>}
            <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy || !preview || !recipientsReady} onClick={suggestedFields}>Add suggested TL signature fields</Button><Button className="avow-primary" disabled={!canFinalizeFields} aria-describedby="avow-field-review-status" onClick={() => void generate(true)}>Save fields &amp; generate final preview</Button></div>
            <p id="avow-field-review-status" role="status" aria-live="polite" className="text-sm">{fieldReviewIssue ? `Before review: ${fieldReviewIssue}` : "Ready to review. Save fields and generate the final preview, then review that exact PDF before sending."}</p>
            <p className="text-xs">This saves pending field, recipient and packet changes into a new immutable PDF version. Save file alone does not complete this required step.</p>
          </section>}
          {!companyWorkspace && !isTL && <p id="avow-native-field-status" role="status" aria-live="polite" className="text-sm">{fieldReviewIssue ? `Before review or sending: ${fieldReviewIssue}` : "Fields are ready. Generate & preview saves pending changes; open Review PDF and review that exact version before sending."}</p>}
          {preview ? <>{!companyWorkspace && <div className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900 dark:bg-blue-950/30 dark:text-blue-200">Place fields only for the assigned signer. Field or recipient edits require a fresh generated preview before sending.{hasCoOwner && " Both owners must sign the settlement letter, general release and power of attorney."}</div>}<AvowFieldEditor companyWorkspace suggestFields {...(companyWorkspace && !isTL ? { selectedRecipientId: selectedCompanyRecipientId, onSelectedRecipientChange: setSelectedCompanyRecipientId } : {})} src={preview.url} fields={draft.fields} recipients={draft.recipients} onSizeValidation={sizeValidationChanged} onChange={fields => { if (placementReady.current) changeDraft(previous => ({ ...previous, fields })); }} disabled={busy || !recipientsReady} /></> : <div className="rounded-xl border border-border bg-card p-6 text-sm text-card-foreground">Generate the first PDF, then return here to place signature fields.</div>}
        </div>}
        {tab === "preview" && <section className="space-y-3">{preview ? <>{requiresSizeCheck && !sizesReady && <div role="status" aria-live="polite" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-200"><p>Before review or sending: {sizeReviewIssue}</p><Button variant="outline" className="mt-3" disabled={busy} onClick={() => setTab("fields")}>Check signature fields</Button></div>}{companyWorkspace && !isTL && !fieldStepComplete && <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-200"><strong>Finish recipients and fields before reviewing.</strong><Button variant="outline" className="mt-3" disabled={busy} onClick={() => setTab("fields")}>Go to Place fields</Button></div>}{isTL && !fieldStepComplete && <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-200"><strong>Working PDF only — required field step unfinished.</strong><p className="mt-1">You can view this PDF, but cannot confirm review or send it. Visit Place fields, add suggested fields and any extras, then save fields and generate the final preview.</p><Button variant="outline" className="mt-3" disabled={busy} onClick={() => setTab("fields")}>Go to required Place fields step</Button></div>}<div className={`rounded-lg p-3 text-sm ${current ? "bg-teal-50 text-teal-900 dark:bg-teal-950/30 dark:text-teal-200" : "bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"}`}>{current ? companyWorkspace ? `Version ${preview.number} · ${preview.pages} ${preview.pages === 1 ? "page" : "pages"}` : `Frozen version ${preview.number} · ${preview.pages} pages. This exact source PDF will be sent; completed signatures and the certificate are added afterward.` : "This is an earlier PDF. Your edits are not included. Generate a new preview before sending."}{companyWorkspace ? <details className="mt-1 text-xs"><summary className="min-h-11 cursor-pointer">Version details</summary><p className="break-all">SHA-256 {preview.sha256}</p><p>This exact PDF will be sent; completed signatures and the certificate are added afterward.</p></details> : <p className="mt-1 break-all text-xs">SHA-256 {preview.sha256}</p>}</div><DocgenPdfPreview key={`${preview.id}:${generationInputs}`} src={preview.url} filename={preview.filename} title={`AvowPrint version ${preview.number}`} className="h-[70vh] min-h-[480px]" renderPageOverlay={current && fieldStepComplete ? page => <AvowReviewFields pageNumber={page.pageNumber} fields={draft.fields} recipients={draft.recipients} /> : undefined} onFirstPageRendered={markRendered} onPreviewError={previewFailed} />{!companyWorkspace && current && fieldStepComplete && <p className="text-xs text-muted-foreground">Read-only overlays show each field’s signer and location. Downloading or printing keeps the original PDF unchanged.</p>}<label className="flex items-start gap-2 rounded-lg border border-border bg-card p-3 text-sm text-card-foreground"><input type="checkbox" className="mt-1" disabled={!current || !fieldStepComplete || !sizesReady || signatureSizeRejected || renderedId !== preview.id || busy} checked={state.reviewedId === preview.id && current && fieldStepComplete && sizesReady && !signatureSizeRejected} onChange={e => { if (current && fieldStepComplete && (!requiresSizeCheck || currentSizesValid()) && !signatureSizeRejected && renderedGate.current === preview.id && !busy) state.setReviewedId(e.target.checked ? preview.id : null); }} />{companyWorkspace ? "I reviewed the full PDF, wording, attachments, recipients and fields for this version." : "I reviewed the full PDF and confirm the wording, amount, attachments, recipients and field placement for this version."}</label></> : <div className="rounded-xl border border-border p-6 text-sm text-muted-foreground">Complete the document and generate its PDF to preview it here.</div>}</section>}
      </div>
      {(!companyWorkspace || isTL) && recipientAside}
    </div>
    <Dialog open={deleteOpen} onOpenChange={open => { if (!busy && !deleteDraft.isPending) setDeleteOpen(open); }}><DialogContent onOpenAutoFocus={event => { event.preventDefault(); deleteCancel.current?.focus(); }} onCloseAutoFocus={event => { event.preventDefault(); deleteTrigger.current?.focus(); }}><DialogHeader><DialogTitle>Delete this draft?</DialogTitle><DialogDescription>Remove “{file.title}” from your files. Any file you have never sent can be deleted, including generated previews and files that could not be rendered or sent. Files with signing requests stay protected.</DialogDescription></DialogHeader><p className="text-sm text-muted-foreground">Unsaved changes will be discarded. Uploaded originals and audit history stay privately retained. This does not delete storage objects or any signed files.</p>{deleteError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{deleteError}</p>}<DialogFooter><Button ref={deleteCancel} variant="outline" disabled={busy || deleteDraft.isPending} onClick={() => setDeleteOpen(false)}>Cancel</Button><Button variant="destructive" disabled={busy || deleteDraft.isPending} onClick={() => void removeDraft()}>{busy || deleteDraft.isPending ? "Deleting…" : deleteError ? "Retry delete draft" : "Delete draft"}</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={sendOpen} onOpenChange={open => { if (!busy) setSendOpen(open); }}>
      <DialogContent className="avow-send-confirmation max-h-[85vh] overflow-y-auto" showCloseButton={!busy}
        onEscapeKeyDown={event => { if (busy) event.preventDefault(); }}
        onPointerDownOutside={event => { if (busy) event.preventDefault(); }}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Send aria-hidden="true" className="h-5 w-5" />Ready to send?</DialogTitle>
          <DialogDescription>Send private signing links for this reviewed version. Later edits will not change it.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <section aria-label="Version to send" className="rounded-lg border border-border bg-muted/40 p-3">
            <p className="break-words font-semibold">{file.title}</p>
            <p className="mt-1 text-xs text-muted-foreground">Version {file.currentVersion?.number} · {file.currentVersion?.pages} {file.currentVersion?.pages === 1 ? "page" : "pages"} · {draft.routing}</p>
            {isTL && <p className="mt-2 break-words text-xs"><strong>Signing email subject:</strong> {avowSigningEmailSubject(file.title)}</p>}
          </section>
          <section aria-label="Recipients to notify">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Recipients · {draft.recipients.length}</h3>
            <ul className="mt-2 divide-y divide-border">
              {draft.recipients.map(r => <li key={r.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-2 first:pt-0"><div className="min-w-0"><p className="break-words font-medium">{r.name}</p><p className="break-all text-xs text-muted-foreground">{r.email}</p></div><span className="rounded bg-muted px-2 py-1 text-xs">{r.role === "cc" ? "Copy only" : `Signer · stage ${r.order}`}</span></li>)}
            </ul>
          </section>
          <p className="text-xs leading-5 text-muted-foreground">Consent and audit evidence are recorded. You, the signers and copy recipients receive the completed PDF and certificate.</p>
          <p role="note" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"><strong>Email attachment limit: 20 MB.</strong> Larger completed packets stay saved for download, but attachment delivery fails and shows an email-delivery error.</p>
          <details className="rounded-lg border border-border p-3 text-xs">
            <summary className="flex min-h-11 cursor-pointer items-center font-medium">Technical & completion details</summary>
            <div className="mt-2 space-y-2 leading-5 text-muted-foreground"><p className="break-words">{file.currentVersion?.filename}</p><p className="break-all">SHA-256 {file.currentVersion?.sha256}</p><p>The final PDF includes the AvowPrint Certificate of Completion and a no-changes-allowed digital certification. Completed packets have no editable signing fields; changes require a new version and fresh signatures. The requesting handler, signers and copy recipients receive that same final PDF attached when it is within the 20 MB limit.</p></div>
          </details>
        </div>
        <DialogFooter>
          <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => setSendOpen(false)}>Cancel</Button>
          <Button className="min-h-11 gap-2" disabled={!canSend || send.isPending} onClick={() => void dispatch()}><Send aria-hidden="true" className="h-4 w-4" />{busy ? "Creating request…" : "Send signing request"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}

export function AvowWorkspace({ kind, id, onOpen, onBack }: { kind: Kind; id?: string | null; onOpen: (id: string) => void; onBack: () => void }) {
  const { user, loading } = useAuth(); const { isImpersonating } = useImpersonation();
  const blocked = isImpersonating || (user?.role === "admin" && user.handlerProfileId != null);
  if (loading) return <p role="status" className="p-6">Loading your account…</p>;
  if (!user) return <p className="p-6">Sign in to use AvowPrint.</p>;
  const identity = `${user.id}:${user.role}:${user.handlerProfileId ?? "native"}`;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-end gap-2"><AvowWalkthrough key={`${identity}:${kind}:${blocked}`} kind={kind} /></div>
    {blocked ? <div className="rounded-xl border border-border bg-card p-6 text-card-foreground"><h2 className="font-semibold">Exit Handler View to use AvowPrint</h2><p className="mt-2 text-sm text-muted-foreground">Signing files belong to your native account. Return to your own account before opening or sending them.</p></div> : id && uuid.test(id) ? <AvowEditor key={`${identity}:${id}`} id={id} onBack={onBack} nativeAdmin={user.role === "admin"} /> : <AvowList key={`${identity}:${kind}`} kind={kind} onOpen={onOpen} />}
  </div>;
}

export function TotalLossWorkspace() {
  const search = useSearch(); const [, navigate] = useLocation(); const params = new URLSearchParams(search); const id = params.get("file");
  const go = (next?: string) => { const query = new URLSearchParams(search); query.set("tab", "tl-settlement"); if (next) query.set("file", next); else query.delete("file"); navigate(`/doc-generator?${query.toString()}`); };
  return <AvowWorkspace kind="total_loss" id={id} onOpen={id => go(id)} onBack={() => go()} />;
}

export default function AvowPrint() {
  const [, params] = useRoute("/avowprint/:id"); const [, navigate] = useLocation();
  return <WhipLayout><main className="avow-app min-w-0"><header className="avow-masthead"><AvowBrand /><p className="avow-masthead__label"><span className="avow-masthead__dot" aria-hidden="true" />Documents & signatures</p></header><div className="avow-app__body"><AvowWorkspace kind="standalone" id={params?.id} onOpen={id => navigate(`/avowprint/${id}`)} onBack={() => navigate("/avowprint")} /></div></main></WhipLayout>;
}
