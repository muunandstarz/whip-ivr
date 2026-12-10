import React, { useEffect, useId, useRef, useState } from "react";
import { FileText, Plus, RefreshCw, Search } from "lucide-react";
import type { WorkspaceTemplate } from "@shared/avowWorkspaceTemplates";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AvowCompositionEditor,
  AVOW_COMPOSITION_BODY_MAX,
} from "./AvowCompositionEditor";

export type CompanyAvowTemplatesProps = { onOpen: (id: string) => void };
type TemplateDialog =
  | { kind: "create" }
  | { kind: "view" | "edit" | "remove" | "use"; template: WorkspaceTemplate };

const NAME_MAX = 80;
const TITLE_MAX = 256;

/** Templates are shared source text; using one creates an independent native draft. */
export function CompanyAvowTemplates({ onOpen }: CompanyAvowTemplatesProps) {
  const templates = trpc.avowWorkspace.templates.useQuery(undefined, {
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });
  const folders = trpc.avowWorkspace.folders.useQuery(undefined, {
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });
  // A transport retry on useTemplate can create a second document.
  const create = trpc.avowWorkspace.createTemplate.useMutation({
    retry: false,
  });
  const update = trpc.avowWorkspace.updateTemplate.useMutation({
    retry: false,
  });
  const remove = trpc.avowWorkspace.removeTemplate.useMutation({
    retry: false,
  });
  const useTemplate = trpc.avowWorkspace.useTemplate.useMutation({
    retry: false,
  });
  const id = useId();
  const live = useRef(false);
  const lock = useRef(false);
  const fence = useRef(false);
  const staleReview = useRef(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const firstInput = useRef<HTMLInputElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusAfterClose = useRef(false);
  const [dialog, setDialog] = useState<TemplateDialog | null>(null);
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [folderId, setFolderId] = useState("");
  const [working, setWorking] = useState(false);
  const [refreshRequired, setRefreshRequired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const queryError = templates.error || folders.error;
  useEffect(() => {
    if (queryError) {
      fence.current = true;
      setRefreshRequired(true);
    }
  }, [queryError]);

  const fetching = templates.isFetching || folders.isFetching;
  const pending =
    working ||
    create.isPending ||
    update.isPending ||
    remove.isPending ||
    useTemplate.isPending;
  const ready =
    !templates.isLoading &&
    !folders.isLoading &&
    templates.isFetchedAfterMount &&
    folders.isFetchedAfterMount &&
    !!templates.data &&
    !!folders.data;
  const blocked =
    pending ||
    fetching ||
    !ready ||
    !!queryError ||
    refreshRequired ||
    fence.current;
  const baseline = dialog && "template" in dialog ? dialog.template : null;
  const current = baseline
    ? templates.data?.find(item => item.id === baseline.id)
    : null;
  if (
    baseline &&
    templates.data &&
    (!current ||
      current.revision !== baseline.revision ||
      current.canManage !== baseline.canManage)
  )
    staleReview.current = true;
  const stale = !!baseline && staleReview.current;
  const manage = !!baseline?.canManage && !!current?.canManage;
  const editing = dialog?.kind === "create" || dialog?.kind === "edit";
  const validName = !!name.trim() && name.length <= NAME_MAX;
  const validTitle = !!title.trim() && title.length <= TITLE_MAX;
  const validBody = !!body.trim() && body.length <= AVOW_COMPOSITION_BODY_MAX;
  const changed =
    !baseline ||
    name.trim() !== baseline.name ||
    title.trim() !== baseline.title ||
    body !== baseline.body;
  const folderExists =
    !folderId || !!folders.data?.some(folder => folder.id === folderId);
  const canSubmit =
    !!dialog &&
    dialog.kind !== "view" &&
    !blocked &&
    !stale &&
    (dialog.kind === "create" || dialog.kind === "edit"
      ? validName &&
        validTitle &&
        validBody &&
        changed &&
        (dialog.kind === "create" || manage)
      : dialog.kind === "remove"
        ? manage
        : folderExists);

  function restoreFocus() {
    if (!live.current) return;
    if (lock.current || pending) {
      focusAfterClose.current = true;
      return;
    }
    focusAfterClose.current = false;
    if (trigger.current?.isConnected && !trigger.current.disabled)
      trigger.current.focus();
    else if (
      refreshButton.current?.isConnected &&
      !refreshButton.current.disabled
    )
      refreshButton.current.focus();
    else heading.current?.focus();
  }
  useEffect(() => {
    if (!pending && !dialog && focusAfterClose.current) restoreFocus();
  });

  function begin(next: TemplateDialog, source: HTMLButtonElement) {
    if (lock.current || pending || (next.kind !== "view" && blocked)) return;
    if (
      (next.kind === "edit" || next.kind === "remove") &&
      !next.template.canManage
    )
      return;
    if (!dialog) trigger.current = source;
    staleReview.current = false;
    setName("template" in next ? next.template.name : "");
    setTitle("template" in next ? next.template.title : "");
    setBody("template" in next ? next.template.body : "");
    setFolderId("");
    if (!fence.current && !queryError) setError(null);
    setDialog(next);
  }
  function close() {
    if (!lock.current && !pending) setDialog(null);
  }
  async function canonicalRefresh() {
    const results = await Promise.all([templates.refetch(), folders.refetch()]);
    const failed = results.find(
      result => result.error || result.data === undefined
    );
    if (failed)
      throw (
        failed.error ||
        new Error("Current templates and folders are unavailable.")
      );
  }
  async function refresh() {
    if (lock.current || pending) return;
    lock.current = true;
    setWorking(true);
    try {
      await canonicalRefresh();
      if (!live.current) return;
      fence.current = false;
      setRefreshRequired(false);
      setError(null);
      // A new review is required after reconciliation; never resubmit the old form.
      setDialog(null);
    } catch {
      if (live.current) {
        fence.current = true;
        setRefreshRequired(true);
        setError(
          "Current templates and folders could not be loaded. Refresh successfully before making another change."
        );
      }
    } finally {
      lock.current = false;
      if (live.current) setWorking(false);
    }
  }
  async function submit() {
    if (!live.current || lock.current || fence.current || !canSubmit || !dialog)
      return;
    lock.current = true;
    setWorking(true);
    setError(null);
    setNotice(null);
    let saved = false;
    const kind = dialog.kind;
    try {
      if (kind === "use" && baseline) {
        const result = await useTemplate.mutateAsync({
          id: baseline.id,
          revision: baseline.revision,
          ...(folderId ? { folderId } : {}),
        });
        if (!live.current) return;
        saved = true;
        setDialog(null);
        setNotice("A new independent draft was created from the template.");
        // Open the confirmed native document immediately, without waiting for a refetch.
        onOpen(result.id);
        return;
      }
      const content = { name: name.trim(), title: title.trim(), body };
      if (kind === "create") await create.mutateAsync(content);
      else if (kind === "edit" && baseline && manage)
        await update.mutateAsync({
          id: baseline.id,
          revision: baseline.revision,
          ...content,
        });
      else if (kind === "remove" && baseline && manage)
        await remove.mutateAsync({
          id: baseline.id,
          revision: baseline.revision,
        });
      else return;
      saved = true;
      if (!live.current) return;
      setDialog(null);
      setNotice(
        kind === "remove"
          ? "Template removed. Documents created from it are unchanged."
          : "Template saved. Existing documents are unchanged."
      );
      await canonicalRefresh();
    } catch (failure) {
      if (live.current) {
        fence.current = true;
        setRefreshRequired(true);
        const detail = failure instanceof Error ? ` ${failure.message}` : "";
        setError(
          `${saved ? "The change was saved, but current templates and folders could not be loaded." : kind === "use" ? "Document creation could not be confirmed. A draft may already exist; check Files before creating another." : "The template change could not be confirmed."}${detail} Refresh templates and folders before another change. Refresh does not retry the operation.`
        );
      }
    } finally {
      lock.current = false;
      if (live.current) setWorking(false);
    }
  }

  const needle = query.trim().toLocaleLowerCase();
  const visible = templates.data?.filter(template =>
    `${template.name}\n${template.title}\n${template.body}`
      .toLocaleLowerCase()
      .includes(needle)
  );
  const errorCopy =
    error ||
    (queryError
      ? "Templates or folders could not be loaded. Refresh templates and folders before making a change."
      : null);
  const refreshControl = (inDialog = false) => (
    <Button
      ref={inDialog ? undefined : refreshButton}
      type="button"
      size="sm"
      variant="outline"
      disabled={pending || fetching}
      onClick={() => void refresh()}
      className="gap-2"
    >
      <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
      {pending && !dialog ? "Refreshing…" : "Refresh templates and folders"}
    </Button>
  );
  return (
    <section aria-label="Company templates" className="space-y-4">
      <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1
              ref={heading}
              tabIndex={-1}
              className="text-xl font-semibold tracking-tight text-slate-900"
            >
              Templates
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              Everyone in the company workspace can view, create and use
              templates. Only the creator or a workspace administrator can edit
              or remove a template.
            </p>
          </div>
          <Button
            disabled={blocked}
            className="gap-2"
            onClick={event => begin({ kind: "create" }, event.currentTarget)}
          >
            <Plus aria-hidden="true" className="h-4 w-4" />
            New template
          </Button>
        </div>
        <p className="mt-2 text-xs leading-5 text-slate-600">
          Using a template copies its title and text into a new document. Later
          template edits never change existing documents.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label htmlFor={`${id}-search`} className="relative w-full sm:w-80">
          <span className="sr-only">Search templates</span>
          <Search
            aria-hidden="true"
            className="absolute left-3 top-3 h-4 w-4 text-slate-500"
          />
          <Input
            id={`${id}-search`}
            type="search"
            maxLength={256}
            value={query}
            disabled={pending}
            placeholder="Search name, title or text"
            className="bg-white pl-9"
            onChange={event => setQuery(event.target.value)}
          />
        </label>
        {refreshControl()}
      </div>
      {notice && (
        <p role="status" className="text-sm text-teal-800">
          {notice}
        </p>
      )}
      {!dialog && errorCopy && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {errorCopy}
        </p>
      )}
      {(templates.isLoading || folders.isLoading || !ready) && !queryError && (
        <p role="status" className="text-sm text-slate-600">
          Loading templates and folders…
        </p>
      )}
      {ready && !templates.error && visible?.length === 0 && (
        <div className="rounded-xl border border-dashed border-blue-200 bg-white p-6 text-center">
          <FileText
            aria-hidden="true"
            className="mx-auto h-6 w-6 text-slate-500"
          />
          <h2 className="mt-2 text-sm font-semibold">
            {needle ? "No matching templates" : "No templates yet"}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {needle
              ? "Try another name, title or phrase."
              : "Create a template with your own document title and text."}
          </p>
        </div>
      )}
      {!templates.error &&
        visible?.map(template => (
          <article
            key={template.id}
            aria-label={`Template: ${template.name}`}
            className="rounded-xl border border-blue-100 bg-white p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="break-words text-sm font-semibold text-slate-900">
                  {template.name}
                </h2>
                <p className="mt-1 break-words text-sm text-slate-600">
                  {template.title}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Revision {template.revision} · Updated{" "}
                  {new Date(template.updatedAt).toLocaleString()}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  aria-label={`View template: ${template.name}`}
                  onClick={event =>
                    begin(
                      { kind: "view", template: { ...template } },
                      event.currentTarget
                    )
                  }
                >
                  View template
                </Button>
                <Button
                  size="sm"
                  disabled={blocked}
                  aria-label={`Use template: ${template.name}`}
                  onClick={event =>
                    begin(
                      { kind: "use", template: { ...template } },
                      event.currentTarget
                    )
                  }
                >
                  Use template
                </Button>
                {template.canManage && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={blocked}
                      aria-label={`Edit template: ${template.name}`}
                      onClick={event =>
                        begin(
                          { kind: "edit", template: { ...template } },
                          event.currentTarget
                        )
                      }
                    >
                      Edit template
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={blocked}
                      aria-label={`Remove template: ${template.name}`}
                      onClick={event =>
                        begin(
                          { kind: "remove", template: { ...template } },
                          event.currentTarget
                        )
                      }
                    >
                      Remove template
                    </Button>
                  </>
                )}
              </div>
            </div>
          </article>
        ))}
      <Dialog
        open={!!dialog}
        onOpenChange={open => {
          if (!open) close();
        }}
      >
        <DialogContent
          className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl"
          showCloseButton={!pending}
          aria-busy={pending}
          onOpenAutoFocus={event => {
            event.preventDefault();
            if (editing) firstInput.current?.focus();
            else cancel.current?.focus();
          }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            restoreFocus();
          }}
          onEscapeKeyDown={event => {
            if (lock.current || pending) event.preventDefault();
          }}
          onPointerDownOutside={event => {
            if (lock.current || pending) event.preventDefault();
          }}
          onInteractOutside={event => {
            if (lock.current || pending) event.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {dialog?.kind === "create"
                ? "New template"
                : dialog?.kind === "edit"
                  ? "Edit template"
                  : dialog?.kind === "remove"
                    ? "Remove template?"
                    : dialog?.kind === "use"
                      ? "Create document from template"
                      : "View template"}
            </DialogTitle>
            <DialogDescription>
              {dialog?.kind === "remove"
                ? "Remove this reusable template only. Documents already created from it, including their signing history, remain unchanged."
                : dialog?.kind === "use"
                  ? "Create one new draft from this template's current title and text. Choose an optional shared folder. No recipients, signatures or request history are copied."
                  : "Templates contain plain text and are visible to everyone in the company workspace. Changes apply only to future documents."}
            </DialogDescription>
          </DialogHeader>
          <form
            noValidate
            className="space-y-4"
            onSubmit={event => {
              event.preventDefault();
              void submit();
            }}
          >
            {editing ? (
              <>
                <label
                  htmlFor={`${id}-name`}
                  className="block text-sm font-medium"
                >
                  Template name
                  <Input
                    ref={firstInput}
                    id={`${id}-name`}
                    value={name}
                    required
                    maxLength={NAME_MAX}
                    disabled={blocked || stale}
                    aria-invalid={!validName}
                    aria-describedby={`${id}-bounds`}
                    onChange={event => {
                      if (!blocked && !stale) setName(event.target.value);
                    }}
                  />
                </label>
                <label
                  htmlFor={`${id}-title`}
                  className="block text-sm font-medium"
                >
                  Document title
                  <Input
                    id={`${id}-title`}
                    value={title}
                    required
                    maxLength={TITLE_MAX}
                    disabled={blocked || stale}
                    aria-invalid={!validTitle}
                    aria-describedby={`${id}-bounds`}
                    onChange={event => {
                      if (!blocked && !stale) setTitle(event.target.value);
                    }}
                  />
                </label>
                <AvowCompositionEditor
                  body={body}
                  onChange={setBody}
                  disabled={blocked || stale}
                />
                <p id={`${id}-bounds`} className="text-xs text-slate-600">
                  Enter a name of 1–80 characters, a title of 1–256 characters
                  and document text of 1–30,000 characters.
                </p>
              </>
            ) : (
              baseline && (
                <section
                  aria-label="Template text"
                  className="space-y-2 rounded-lg border border-blue-100 bg-blue-50/50 p-3"
                >
                  <h3 className="break-words text-sm font-semibold">
                    {baseline.name}
                  </h3>
                  <p className="break-words text-sm font-medium">
                    {baseline.title}
                  </p>
                  <p className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-6">
                    {baseline.body}
                  </p>
                  <p className="text-xs text-slate-600">
                    Reviewed revision {baseline.revision}
                  </p>
                </section>
              )
            )}
            {dialog?.kind === "use" && (
              <label
                htmlFor={`${id}-folder`}
                className="block text-sm font-medium"
              >
                Destination folder
                <select
                  id={`${id}-folder`}
                  value={folderId}
                  disabled={blocked || stale}
                  aria-invalid={!folderExists}
                  className="mt-1 h-10 w-full rounded-md border border-blue-200 bg-white px-3 text-sm"
                  onChange={event => {
                    if (!blocked && !stale) setFolderId(event.target.value);
                  }}
                >
                  <option value="">Unfiled</option>
                  {folders.data?.map(folder => (
                    <option key={folder.id} value={folder.id}>
                      {folder.name}
                    </option>
                  ))}
                </select>
                <span className="mt-1 block text-xs font-normal text-slate-600">
                  Folders organize files for everyone; they do not restrict
                  access.
                </span>
              </label>
            )}
            {stale && (
              <p role="alert" className="text-sm text-red-700">
                This template changed or is no longer available. Cancel and
                refresh templates and folders, then review its current revision.
              </p>
            )}
            {!folderExists && dialog?.kind === "use" && (
              <p role="alert" className="text-sm text-red-700">
                The selected folder is no longer available. Choose another
                folder after refreshing.
              </p>
            )}
            {errorCopy && (
              <p role="alert" className="text-sm text-red-700">
                {errorCopy}
              </p>
            )}
            {(refreshRequired || queryError || stale) && refreshControl(true)}
            {pending && (
              <p role="status" className="text-sm text-slate-600">
                {dialog?.kind === "use"
                  ? "Creating one document…"
                  : "Saving and refreshing…"}
              </p>
            )}
            <DialogFooter>
              <Button
                ref={cancel}
                type="button"
                variant="outline"
                disabled={pending}
                onClick={close}
              >
                {dialog?.kind === "view" ? "Close template" : "Cancel"}
              </Button>
              {dialog?.kind === "view" && baseline ? (
                <>
                  <Button
                    type="button"
                    disabled={blocked || stale}
                    onClick={event =>
                      begin(
                        { kind: "use", template: baseline },
                        event.currentTarget
                      )
                    }
                  >
                    Use template
                  </Button>
                  {manage && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={blocked || stale}
                      onClick={event =>
                        begin(
                          { kind: "edit", template: baseline },
                          event.currentTarget
                        )
                      }
                    >
                      Edit template
                    </Button>
                  )}
                </>
              ) : (
                <Button type="submit" disabled={!canSubmit}>
                  {pending
                    ? "Working…"
                    : dialog?.kind === "create"
                      ? "Create template"
                      : dialog?.kind === "edit"
                        ? "Save template"
                        : dialog?.kind === "remove"
                          ? "Confirm remove template"
                          : "Create document"}
                </Button>
              )}
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}

export default CompanyAvowTemplates;
