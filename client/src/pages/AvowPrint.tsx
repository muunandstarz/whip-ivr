import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useRoute, useSearch } from "wouter";
import { FileSignature, FileText, Plus, ArrowLeft, Save, Eye, Send, UploadCloud, ShieldCheck } from "lucide-react";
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
import { useAvowDocument } from "@/components/avowprint/useAvowDocument";
import { AvowRecipients, AvowRequestHistory, VersionHistory } from "@/components/avowprint/AvowSigningPanel";
import { trpc } from "@/lib/trpc";
import { validateSigningFields, validateTLDraft, type AvowDraft, type AvowDocument } from "@shared/avowprint";

type Kind = "total_loss" | "standalone";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function AvowList({ kind, onOpen }: { kind: Kind; onOpen: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const files = trpc.avowprint.list.useQuery({ kind, query: query.trim() || undefined }, { retry: false });
  const create = trpc.avowprint.create.useMutation();
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false); const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function newFile() {
    if (lock.current) return; lock.current = true; setError(null);
    try { const file = await create.mutateAsync({ kind }); if (mounted.current) onOpen(file.id); }
    catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : "Could not create the file."); }
    finally { lock.current = false; }
  }
  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4"><div className="space-y-2"><div className="inline-flex items-center gap-2 rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800 dark:bg-teal-950/40 dark:text-teal-200"><ShieldCheck className="h-3.5 w-3.5" />NATIVE WHIP WORKSPACE</div><h1 className="text-2xl font-semibold tracking-tight">{kind === "total_loss" ? "Total Loss Settlement Packets" : "AvowPrint"}{kind === "standalone" && <span className="ml-2 text-sm font-normal text-muted-foreground">by Whip</span>}</h1><p className="max-w-2xl text-sm text-muted-foreground">{kind === "total_loss" ? "One saved file for the letter, release, state power of attorney, supporting documents and every signing request." : "Drop in a PDF, add your recipients, place their fields and send a private signing link. Keep it independent or add a claim reference."}</p></div><Button disabled={create.isPending} onClick={() => void newFile()} className="gap-2 bg-teal-700 text-white hover:bg-teal-800"><Plus className="h-4 w-4" />{create.isPending ? "Creating…" : kind === "total_loss" ? "New Total Loss file" : "New signing document"}</Button></div>
    {kind === "total_loss" ? <Link href="/avowprint" className="inline-flex gap-2 text-sm font-medium text-teal-700 dark:text-teal-300"><FileSignature className="h-4 w-4" />Open standalone AvowPrint</Link> : <Link href="/doc-generator?tab=tl-settlement" className="inline-flex gap-2 text-sm font-medium text-teal-700 dark:text-teal-300"><FileText className="h-4 w-4" />Open Total Loss Packet Generator</Link>}
    <section className="rounded-xl border border-border bg-card p-4 text-card-foreground space-y-4"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Your saved files</h2><Input aria-label="Search saved files" placeholder="Search title, claim or AvowPrint ID" className="max-w-sm" value={query} onChange={e => setQuery(e.target.value)} /></div>
      {(error || files.error) && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error || files.error?.message}<button className="ml-2 underline" onClick={() => void files.refetch()}>Retry</button></p>}
      {files.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading your files…</p>}
      {(files.isFetchedAfterMount ? files.data : undefined)?.length === 0 && <div className="rounded-xl border border-dashed border-teal-200 bg-teal-50/40 px-6 py-10 text-center dark:border-teal-800 dark:bg-teal-950/20"><FileSignature className="mx-auto mb-3 h-8 w-8 text-teal-600" /><p className="font-medium">A clear path from draft to signed copy.</p><p className="mt-1 text-sm text-muted-foreground">Create your first file to get started.</p></div>}
      <div className="space-y-2">{(files.isFetchedAfterMount ? files.data : undefined)?.map(file => <button key={file.id} onClick={() => onOpen(file.id)} className="w-full rounded-lg border border-border bg-background p-4 text-left transition-colors hover:border-teal-400 focus-visible:ring-2 focus-visible:ring-teal-500"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">{file.title}</p><span className="rounded-full bg-blue-50 px-2 py-1 text-xs text-blue-900 dark:bg-blue-950/40 dark:text-blue-200">{file.status === "preview_ready" ? "PDF generated" : "Draft"}</span></div><p className="mt-1 text-sm text-muted-foreground">{file.claimNumber || "Independent document"} · Updated {new Date(file.updatedAt).toLocaleString()}</p><p className="mt-1 break-all text-xs text-muted-foreground">{file.avowId}</p></button>)}</div>
    </section>
  </div>;
}

function useClaimantRecipient(draft: AvowDraft, change: (d: AvowDraft) => void) {
  return () => {
    if (!draft.tl?.claimantName || !draft.tl.claimantEmail) return;
    const current = draft.recipients.find(r => r.id === "claimant");
    change({ ...draft, recipients: current ? draft.recipients.map(r => r.id === "claimant" ? { ...r, name: draft.tl!.claimantName, email: draft.tl!.claimantEmail } : r) : [{ id: "claimant", name: draft.tl.claimantName, email: draft.tl.claimantEmail, role: "signer", order: 1, authentication: "email" }, ...draft.recipients] });
  };
}

function AvowEditor({ id, onBack, nativeAdmin }: { id: string; onBack: () => void; nativeAdmin: boolean }) {
  const state = useAvowDocument(id);
  const { document: file, draft, busy, dirty } = state;
  const [tab, setTab] = useState<"prepare" | "fields" | "preview">("prepare");
  const [renderedId, setRenderedId] = useState<string | null>(null);
  const renderedGate = useRef<string | null>(null);
  const [sendOpen, setSendOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const readiness = trpc.avowprintSigning.readiness.useQuery(undefined, { retry: false });
  const setup = trpc.avowprintSigning.initializeSeal.useMutation();
  const send = trpc.avowprintSigning.send.useMutation();
  const utils = trpc.useUtils();
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const preview = file?.currentVersion ?? file?.versions[0] ?? null;
  const markRendered = useCallback(() => { if (preview && live.current) { renderedGate.current = preview.id; setRenderedId(preview.id); } }, [preview?.id]);
  const previewFailed = useCallback(() => { if (live.current) { renderedGate.current = null; setRenderedId(null); state.setReviewedId(null); } }, [state.setReviewedId]);
  const carryClaimant = useClaimantRecipient(draft ?? { tl: null, recipients: [], fields: [], routing: "sequential", attachments: { ccc: [], license: [], registration: [], title: [], poa: [], document: [] } }, state.change);
  function back() { if (!dirty || window.confirm("Leave without saving these changes? Your earlier saved versions will remain unchanged.")) onBack(); }
  if (!file || !draft) return <div className="space-y-4"><Button variant="outline" onClick={onBack}><ArrowLeft className="h-4 w-4" />Back to files</Button>{state.query.error ? <div role="alert" className="rounded-xl border border-red-200 p-5 text-sm"><p>{state.query.error.message}</p><Button className="mt-3" variant="outline" onClick={() => void state.query.refetch()}>Retry</Button></div> : <p role="status">Opening your saved file…</p>}</div>;
  const isTL = file.kind === "total_loss";
  const current = !!file.currentVersion && !dirty;
  const fieldErrors = preview ? validateSigningFields(draft.recipients, draft.fields, preview.pages) : ["Generate a preview PDF first."];
  const missingSlots = draft.tl ? (["ccc", "license", "registration", "title"] as const).filter(slot => !draft.attachments[slot].length && !draft.tl!.unavailable[slot].trim()) : [];
  const generationErrors = draft.tl ? validateTLDraft(draft.tl) : draft.attachments.document.length === 1 ? [] : ["Upload one PDF before generating a signing version."];
  const canGenerate = !busy && generationErrors.length === 0 && missingSlots.length === 0;
  async function generate() { const result = await state.generate(); if (result && live.current) { setTab("preview"); renderedGate.current = null; setRenderedId(null); setNotice("A new immutable PDF version has been saved. Review this exact version before sending."); } }
  function suggestedFields() {
    const first = draft!.recipients.find(r => r.role === "signer"); if (!first || !preview) return;
    const coOwner = draft!.recipients.find(r => r.role === "signer" && r.name.trim().toLowerCase() === draft!.tl?.coOwnerName.trim().toLowerCase());
    const additions = (preview.suggestedFields ?? []).filter(f => !f.label.toLowerCase().includes("co-owner") || !!coOwner).map(field => ({ ...field, id: crypto.randomUUID(), recipientId: field.label.toLowerCase().includes("co-owner") ? coOwner!.id : first.id }));
    state.change({ ...draft!, fields: [...draft!.fields, ...additions.filter(a => !draft!.fields.some(f => f.label === a.label && f.page === a.page && f.recipientId === a.recipientId))] }); setTab("fields");
  }
  async function dispatch() {
    if (!file?.currentVersion || !state.isCurrentReview(file.currentVersion.id) || renderedGate.current !== file.currentVersion.id) return;
    const v = file.currentVersion;
    const result = await state.run(() => send.mutateAsync({ id: file.id, revision: file.revision, versionId: v.id, sha256: v.sha256 }));
    if (result && live.current) { setSendOpen(false); setNotice(`Signing request ${result.avowId} saved. Check each recipient’s email status below.`); await utils.avowprintSigning.requests.invalidate({ documentId: id }); }
  }
  async function initialize() {
    if (!window.confirm("Create a dedicated Whip self-issued digital-seal key? It will be encrypted at rest. This enables integrity verification, but is not an Adobe-trusted or independently identity-verified certificate. No email will be sent by this setup action.")) return;
    await state.run(async () => { await setup.mutateAsync({ confirm: true }); if (live.current) await readiness.refetch(); });
  }
  return <div className="space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><Button variant="ghost" size="sm" className="-ml-3 mb-1 gap-1" disabled={busy} onClick={back}><ArrowLeft className="h-4 w-4" />Saved files</Button><h1 className="text-xl font-semibold tracking-tight">{isTL ? "Total Loss Settlement Packet" : "AvowPrint by Whip"}</h1><p className="mt-1 text-xs text-muted-foreground break-all">{file.avowId} · Revision {file.revision} · {dirty ? "Unsaved changes" : "Saved"}</p></div><div className="flex flex-wrap gap-2"><Button variant="outline" className="gap-2" disabled={busy || !dirty} onClick={() => void state.save()}><Save className="h-4 w-4" />{busy ? "Working…" : "Save file"}</Button><Button variant="outline" className="gap-2" disabled={!canGenerate} onClick={() => void generate()}><Eye className="h-4 w-4" />Generate & preview</Button><Button className="gap-2 bg-teal-700 text-white hover:bg-teal-800" disabled={busy || !current || fieldErrors.length > 0 || !readiness.data?.enabled || state.reviewedId !== file.currentVersion?.id || renderedId !== file.currentVersion?.id} onClick={() => setSendOpen(true)}><Send className="h-4 w-4" />Send with AvowPrint</Button></div></div>
    {(state.error || notice) && <div className={`rounded-lg border p-3 text-sm ${state.error ? "border-red-200 bg-red-50 text-red-900 dark:bg-red-950/30 dark:text-red-200" : "border-teal-200 bg-teal-50 text-teal-900 dark:bg-teal-950/30 dark:text-teal-200"}`} role={state.error ? "alert" : "status"}>{state.error || notice}{state.error && <button className="ml-3 underline" onClick={() => { if (!dirty || window.confirm("Reload the saved file and discard these unsaved changes?")) void state.reload(); }}>Reload saved file</button>}</div>}
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Document steps">{([['prepare', '1 · Prepare'], ['fields', '2 · Place fields'], ['preview', '3 · Review PDF']] as const).map(([value, label]) => <button key={value} role="tab" aria-selected={tab === value} onClick={() => setTab(value)} className={`rounded-lg px-4 py-2 text-sm font-semibold focus-visible:ring-2 ${tab === value ? "bg-blue-100 text-blue-950 dark:bg-blue-950/50 dark:text-blue-200" : "border border-border bg-card text-card-foreground"}`}>{label}</button>)}</div>
        {tab === "prepare" && <div className="space-y-4"><section className="rounded-xl border border-border bg-card p-4 text-card-foreground grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold">File title<Input value={state.title} disabled={busy} onChange={e => state.changeTitle(e.target.value)} /></label>{!isTL && <label className="text-xs font-semibold">Claim reference (optional)<Input value={state.claimNumber} disabled={busy} onChange={e => state.changeClaim(e.target.value)} placeholder="Leave blank to send independently" /></label>}<p className="text-xs text-muted-foreground sm:col-span-2">Claim references organize this local file; they do not change Snapsheet exposure assignments.</p></section>
          {draft.tl ? <><AvowCccPrefill document={file} draft={draft} change={state.change} disabled={busy} /><TLPacketForm value={draft.tl} onChange={tl => state.change(previous => ({ ...previous, tl }))} assets={file.assets} attachments={draft.attachments} onAttachmentsChange={attachments => state.change(previous => ({ ...previous, attachments }))} onUpload={state.upload} disabled={busy} /></> : <section className="rounded-xl border-2 border-dashed border-teal-200 bg-teal-50/30 p-6 text-center dark:border-teal-800 dark:bg-teal-950/20" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const files = Array.from(event.dataTransfer.files); if (!busy && files.length === 1) void state.upload("document", files); else if (!busy && files.length > 1) setNotice("Choose one PDF for a standalone signing file. Combine your source PDFs first, or create separate files."); }}><UploadCloud className="mx-auto h-9 w-9 text-teal-600" /><h2 className="mt-3 font-semibold">Drop your PDF here</h2><p className="mt-1 text-sm text-muted-foreground">One PDF · up to 50 MB / 250 pages. Earlier uploads stay in file history.</p><label className="mt-4 inline-block cursor-pointer rounded-md border border-border bg-background px-4 py-2 text-sm font-medium focus-within:ring-2">Choose PDF<input className="sr-only" type="file" accept="application/pdf,.pdf" disabled={busy} onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ""; if (files.length) void state.upload("document", files); }} /></label>{file.assets.filter(a => draft.attachments.document.includes(a.id)).map(asset => <p key={asset.id} className="mt-3 break-words text-sm">{asset.filename} · {asset.pages} pages · {(asset.size / 1048576).toFixed(1)} MB</p>)}</section>}
        </div>}
        {tab === "fields" && <div className="space-y-3">{preview ? <><div className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900 dark:bg-blue-950/30 dark:text-blue-200">Place fields only for the assigned signer. Field or recipient edits require a fresh generated preview before sending.</div>{isTL && <Button variant="outline" disabled={busy || !draft.recipients.some(r => r.role === "signer")} onClick={suggestedFields}>Add suggested TL signature fields</Button>}<AvowFieldEditor src={preview.url} fields={draft.fields} recipients={draft.recipients} onChange={fields => state.change({ ...draft, fields })} disabled={busy} /></> : <div className="rounded-xl border border-border bg-card p-6 text-sm text-card-foreground">Generate the first PDF, then return here to place signature fields.</div>}</div>}
        {tab === "preview" && <section className="space-y-3">{preview ? <><div className={`rounded-lg p-3 text-sm ${current ? "bg-teal-50 text-teal-900 dark:bg-teal-950/30 dark:text-teal-200" : "bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"}`}>{current ? `Frozen version ${preview.number} · ${preview.pages} pages. This exact source PDF will be sent; completed signatures and the certificate are added afterward.` : "This is an earlier PDF. Your edits are not included. Generate a new preview before sending."}<p className="mt-1 break-all text-xs">SHA-256 {preview.sha256}</p></div><DocgenPdfPreview key={preview.id} src={preview.url} filename={preview.filename} title={`AvowPrint version ${preview.number}`} className="h-[70vh] min-h-[480px]" onFirstPageRendered={markRendered} onPreviewError={previewFailed} /><label className="flex items-start gap-2 rounded-lg border border-border bg-card p-3 text-sm text-card-foreground"><input type="checkbox" className="mt-1" disabled={!current || renderedId !== preview.id || busy} checked={state.reviewedId === preview.id && current} onChange={e => state.setReviewedId(e.target.checked ? preview.id : null)} />I reviewed the full PDF and confirm the wording, amount, attachments, recipients and field placement for this version.</label></> : <div className="rounded-xl border border-border p-6 text-sm text-muted-foreground">Complete the document and generate its PDF to preview it here.</div>}</section>}
        <VersionHistory versions={file.versions} />
        <AvowRequestHistory documentId={id} enabled />
      </div>
      <aside className="min-w-0 space-y-4"><AvowRecipients draft={draft} onChange={state.change} disabled={busy} />{draft.tl && <Button className="w-full" variant="outline" disabled={busy || !draft.tl.claimantName || !draft.tl.claimantEmail} onClick={carryClaimant}>Use claimant name & email</Button>}
        <section className="rounded-xl border border-border bg-card p-4 text-card-foreground space-y-3"><h3 className="font-semibold flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-teal-600" />Native signing setup</h3>{readiness.isLoading ? <p className="text-xs text-muted-foreground">Checking seal and sender…</p> : <><p className="text-xs">Digital seal: {readiness.data?.sealReady ? "Configured" : "Not configured"}<br />Email sender: {readiness.data?.senderReady ? readiness.data.senderEmail || "Ready" : "Not connected"}</p>{readiness.error && <p className="text-xs text-red-700 dark:text-red-300">{readiness.error.message}</p>}{readiness.data?.reasons.map(reason => <p key={reason} className="text-xs text-muted-foreground">{reason}</p>)}{nativeAdmin && readiness.data && !readiness.data.sealReady && <Button size="sm" variant="outline" disabled={busy || setup.isPending} onClick={() => void initialize()}>Set up native seal</Button>}{!readiness.data?.senderReady && <Link href="/rental-handoff" className="text-xs underline">Manage the shared Gmail sender</Link>}{readiness.data?.certificateUrl && <a href={readiness.data.certificateUrl} className="block text-xs underline">Download public seal certificate</a>}<p className="text-xs text-muted-foreground">A self-issued seal detects document changes, but is not automatically Adobe-trusted. Email links confirm access to the addressed invitation.</p></>}</section>
        {generationErrors.length > 0 && <details className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-blue-950 dark:border-blue-800 dark:bg-blue-950/30 dark:text-blue-200"><summary className="cursor-pointer text-sm font-semibold">Complete packet details ({generationErrors.length})</summary><ul className="mt-2 list-disc space-y-1 pl-4 text-xs">{generationErrors.map(message => <li key={message}>{message}</li>)}</ul></details>}
        {(fieldErrors.length > 0 || missingSlots.length > 0) && <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"><h3 className="text-sm font-semibold">Before sending</h3><ul className="mt-2 list-disc space-y-1 pl-4 text-xs">{fieldErrors.map(message => <li key={message}>{message}</li>)}{missingSlots.map(slot => <li key={slot}>Upload {slot} or document why it is unavailable.</li>)}</ul></section>}
        {isTL && <details className="rounded-xl border border-border bg-card p-4 text-card-foreground text-xs"><summary className="cursor-pointer font-semibold">Title & odometer execution</summary><p className="mt-2 text-muted-foreground">The official state form is preserved. Maryland’s titling/odometer e-signature guidance calls for stronger identity proofing than an email link alone. Confirm the applicable title-execution process before relying on an electronically signed POA. The title clerk’s signature remains blank.</p></details>}
      </aside>
    </div>
    <Dialog open={sendOpen} onOpenChange={open => { if (!busy) setSendOpen(open); }}><DialogContent className="max-h-[85vh] overflow-y-auto"><DialogHeader><DialogTitle>Send this version with AvowPrint</DialogTitle><DialogDescription>This creates a frozen native signing request and emails private links to the eligible recipients. Later edits create a new PDF version and do not change this request.</DialogDescription></DialogHeader><div className="space-y-3 text-sm"><p><strong>{file.title}</strong><br />{file.currentVersion?.filename}<br />Version {file.currentVersion?.number} · {draft.routing}</p><p className="break-all text-xs text-muted-foreground">SHA-256 {file.currentVersion?.sha256}</p>{draft.recipients.map(r => <p key={r.id}>{r.name} · {r.email}<br /><span className="text-xs text-muted-foreground">{r.role === "cc" ? "Copy only" : `Signer · order/stage ${r.order}`}</span></p>)}<p className="rounded-lg bg-blue-50 p-3 text-xs text-blue-950 dark:bg-blue-950/40 dark:text-blue-200">Each signature is captured with consent and audit evidence. A final organizational PDF seal covers all signatures and the appended AvowPrint Certificate of Completion.</p></div><DialogFooter><Button variant="outline" disabled={busy} onClick={() => setSendOpen(false)}>Cancel</Button><Button disabled={busy || send.isPending} onClick={() => void dispatch()}>{busy ? "Creating request…" : "Send signing request"}</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}

export function AvowWorkspace({ kind, id, onOpen, onBack }: { kind: Kind; id?: string | null; onOpen: (id: string) => void; onBack: () => void }) {
  const { user, loading } = useAuth(); const { isImpersonating } = useImpersonation();
  const blocked = isImpersonating || (user?.role === "admin" && user.handlerProfileId != null);
  if (loading) return <p role="status" className="p-6">Loading your account…</p>;
  if (!user) return <p className="p-6">Sign in to use AvowPrint.</p>;
  if (blocked) return <div className="rounded-xl border border-border bg-card p-6 text-card-foreground"><h2 className="font-semibold">Exit Handler View to use AvowPrint</h2><p className="mt-2 text-sm text-muted-foreground">Signing files belong to your native account. Return to your own account before opening or sending them.</p></div>;
  const identity = `${user.id}:${user.role}:${user.handlerProfileId ?? "native"}`;
  return id && uuid.test(id) ? <AvowEditor key={`${identity}:${id}`} id={id} onBack={onBack} nativeAdmin={user.role === "admin"} /> : <AvowList key={`${identity}:${kind}`} kind={kind} onOpen={onOpen} />;
}

export function TotalLossWorkspace() {
  const search = useSearch(); const [, navigate] = useLocation(); const params = new URLSearchParams(search); const id = params.get("file");
  const go = (next?: string) => { const query = new URLSearchParams(search); query.set("tab", "tl-settlement"); if (next) query.set("file", next); else query.delete("file"); navigate(`/doc-generator?${query.toString()}`); };
  return <AvowWorkspace kind="total_loss" id={id} onOpen={id => go(id)} onBack={() => go()} />;
}

export default function AvowPrint() {
  const [, params] = useRoute("/avowprint/:id"); const [, navigate] = useLocation();
  return <WhipLayout><main className="min-w-0 bg-background p-4 text-foreground md:p-6"><AvowWorkspace kind="standalone" id={params?.id} onOpen={id => navigate(`/avowprint/${id}`)} onBack={() => navigate("/avowprint")} /></main></WhipLayout>;
}
