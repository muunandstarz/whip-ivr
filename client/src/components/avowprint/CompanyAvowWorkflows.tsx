import React, { useEffect, useId, useRef, useState } from "react";
import { FileText, Plus, RefreshCw, Search } from "lucide-react";
import type { WorkspaceWorkflow } from "@shared/avowWorkspaceWorkflows";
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

export type CompanyAvowWorkflowsProps = { onOpen: (id: string) => void };
type WorkflowDialog =
  | { kind: "create" }
  | { kind: "view" | "edit" | "remove" | "use"; workflow: WorkspaceWorkflow };

const NAME_MAX = 80;
const TITLE_MAX = 256;
const BODY_MAX = 30_000;
type Step = WorkspaceWorkflow["steps"][number];
type Role = WorkspaceWorkflow["roles"][number];
function rowId() {
  return crypto.randomUUID();
}
function copyWorkflow(workflow: WorkspaceWorkflow): WorkspaceWorkflow {
  return {
    ...workflow,
    steps: workflow.steps.map(step => ({ ...step })),
    roles: workflow.roles.map(role => ({ ...role })),
  };
}
function move<T>(rows: T[], index: number, delta: number): T[] {
  const next = [...rows];
  const target = index + delta;
  if (index < 0 || target < 0 || target >= next.length) return next;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** Reusable workflows create independent native drafts; they never store contacts or signing history. */
export function CompanyAvowWorkflows({ onOpen }: CompanyAvowWorkflowsProps) {
  const workflows = trpc.avowWorkspace.workflows.useQuery(undefined, {
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });
  const folders = trpc.avowWorkspace.folders.useQuery(undefined, {
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });
  // A transport retry on useWorkflow can create a second document.
  const create = trpc.avowWorkspace.createWorkflow.useMutation({
    retry: false,
  });
  const update = trpc.avowWorkspace.updateWorkflow.useMutation({
    retry: false,
  });
  const remove = trpc.avowWorkspace.removeWorkflow.useMutation({
    retry: false,
  });
  const useWorkflow = trpc.avowWorkspace.useWorkflow.useMutation({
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
  const [dialog, setDialog] = useState<WorkflowDialog | null>(null);
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [folderId, setFolderId] = useState("");
  const [steps, setSteps] = useState<Step[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [routing, setRouting] =
    useState<WorkspaceWorkflow["routing"]>("sequential");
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
  const queryError = workflows.error || folders.error;
  useEffect(() => {
    if (queryError) {
      fence.current = true;
      setRefreshRequired(true);
    }
  }, [queryError]);

  const fetching = workflows.isFetching || folders.isFetching;
  const pending =
    working ||
    create.isPending ||
    update.isPending ||
    remove.isPending ||
    useWorkflow.isPending;
  const ready =
    !workflows.isLoading &&
    !folders.isLoading &&
    workflows.isFetchedAfterMount &&
    folders.isFetchedAfterMount &&
    !!workflows.data &&
    !!folders.data;
  const blocked =
    pending ||
    fetching ||
    !ready ||
    !!queryError ||
    refreshRequired ||
    fence.current;
  const baseline = dialog && "workflow" in dialog ? dialog.workflow : null;
  const current = baseline
    ? workflows.data?.find(item => item.id === baseline.id)
    : null;
  if (
    baseline &&
    workflows.data &&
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
  const validBody = body.length <= BODY_MAX;
  const validSteps =
    steps.length >= 1 &&
    steps.length <= 20 &&
    new Set(steps.map(step => step.id)).size === steps.length &&
    steps.every(
      step => !!step.id && !!step.label.trim() && step.label.length <= 80
    );
  const validRoles =
    roles.length >= 1 &&
    roles.length <= 30 &&
    new Set(roles.map(role => role.id)).size === roles.length &&
    roles.some(role => role.role === "signer") &&
    roles.every(
      role =>
        !!role.id &&
        !!role.label.trim() &&
        role.label.length <= 80 &&
        (role.role === "signer" || role.role === "cc") &&
        Number.isInteger(role.order) &&
        role.order >= 1 &&
        role.order <= 100
    );
  const validRouting = ["sequential", "parallel", "mixed"].includes(routing);
  const changed =
    !baseline ||
    name.trim() !== baseline.name ||
    title.trim() !== baseline.title ||
    body !== baseline.body ||
    JSON.stringify(
      steps.map(step => ({ ...step, label: step.label.trim() }))
    ) !== JSON.stringify(baseline.steps) ||
    JSON.stringify(
      roles.map(role => ({ ...role, label: role.label.trim() }))
    ) !== JSON.stringify(baseline.roles) ||
    routing !== baseline.routing;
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
        validSteps &&
        validRoles &&
        validRouting &&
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

  function begin(next: WorkflowDialog, source: HTMLButtonElement) {
    if (lock.current || pending || (next.kind !== "view" && blocked)) return;
    if (
      (next.kind === "edit" || next.kind === "remove") &&
      !next.workflow.canManage
    )
      return;
    if (!dialog) trigger.current = source;
    staleReview.current = false;
    setName("workflow" in next ? next.workflow.name : "");
    setTitle("workflow" in next ? next.workflow.title : "");
    setBody("workflow" in next ? next.workflow.body : "");
    setFolderId("");
    setSteps(
      "workflow" in next
        ? next.workflow.steps.map(step => ({ ...step }))
        : [{ id: rowId(), label: "", required: true }]
    );
    setRoles(
      "workflow" in next
        ? next.workflow.roles.map(role => ({ ...role }))
        : [{ id: rowId(), label: "", role: "signer", order: 1 }]
    );
    setRouting("workflow" in next ? next.workflow.routing : "sequential");
    if (!fence.current && !queryError) setError(null);
    setDialog(next);
  }
  function close() {
    if (!lock.current && !pending) setDialog(null);
  }
  async function canonicalRefresh() {
    const results = await Promise.all([workflows.refetch(), folders.refetch()]);
    const failed = results.find(
      result => result.error || result.data === undefined
    );
    if (failed)
      throw (
        failed.error ||
        new Error("Current workflows and folders are unavailable.")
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
          "Current workflows and folders could not be loaded. Refresh successfully before making another change."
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
        const result = await useWorkflow.mutateAsync({
          id: baseline.id,
          revision: baseline.revision,
          ...(folderId ? { folderId } : {}),
        });
        if (!live.current) return;
        saved = true;
        setDialog(null);
        setNotice(
          "A new independent native draft was created from the workflow."
        );
        // Open the confirmed native document immediately, without waiting for a refetch.
        onOpen(result.id);
        return;
      }
      const content = {
        name: name.trim(),
        title: title.trim(),
        body,
        steps: steps.map(step => ({ ...step, label: step.label.trim() })),
        roles: roles.map(role => ({ ...role, label: role.label.trim() })),
        routing,
      };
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
          ? "Workflow removed. Documents created from it are unchanged."
          : "Workflow saved. Existing documents are unchanged."
      );
      await canonicalRefresh();
    } catch (failure) {
      if (live.current) {
        fence.current = true;
        setRefreshRequired(true);
        const detail = failure instanceof Error ? ` ${failure.message}` : "";
        setError(
          `${saved ? "The change was saved, but current workflows and folders could not be loaded." : kind === "use" ? "Document creation could not be confirmed. A draft may already exist; check Files before creating another." : "The workflow change could not be confirmed."}${detail} Refresh workflows and folders before another change. Refresh does not retry the operation.`
        );
      }
    } finally {
      lock.current = false;
      if (live.current) setWorking(false);
    }
  }

  const needle = query.trim().toLocaleLowerCase();
  const visible = workflows.data?.filter(workflow =>
    `${workflow.name}\n${workflow.title}\n${workflow.body}\n${workflow.steps.map(step => step.label).join(" ")}\n${workflow.roles.map(role => role.label).join(" ")}`
      .toLocaleLowerCase()
      .includes(needle)
  );
  const errorCopy =
    error ||
    (queryError
      ? "Workflows or folders could not be loaded. Refresh workflows and folders before making a change."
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
      {pending && !dialog ? "Refreshing…" : "Refresh workflows and folders"}
    </Button>
  );
  return (
    <section aria-label="Company workflows" className="space-y-4">
      <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1
              ref={heading}
              tabIndex={-1}
              className="text-xl font-semibold tracking-tight text-slate-900"
            >
              Workflows
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              Everyone in the company workspace can view, create and use
              workflows. Only the creator or a workspace administrator can edit
              or remove a workflow.
            </p>
          </div>
          <Button
            disabled={blocked}
            className="gap-2"
            onClick={event => begin({ kind: "create" }, event.currentTarget)}
          >
            <Plus aria-hidden="true" className="h-4 w-4" />
            New workflow
          </Button>
        </div>
        <p className="mt-2 text-xs leading-5 text-slate-600">
          Combine an optional cover and named PDF attachments into one document.
          Later workflow edits never change existing documents.
        </p>
      </div>
      <p
        aria-label="Native document steps"
        className="rounded-lg border border-blue-100 bg-white px-4 py-3 text-sm text-slate-700"
      >
        Prepare → Place fields → Review → Send → Track
        <span className="mt-1 block text-xs text-slate-600">
          Choose PDFs and fill blank contacts, place fields on the combined
          document, review it, send, then track progress. No automation setup
          needed.
        </span>
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label htmlFor={`${id}-search`} className="relative w-full sm:w-80">
          <span className="sr-only">Search workflows</span>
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
            placeholder="Search name, title, steps or roles"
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
      {(workflows.isLoading || folders.isLoading || !ready) && !queryError && (
        <p role="status" className="text-sm text-slate-600">
          Loading workflows and folders…
        </p>
      )}
      {ready && !workflows.error && visible?.length === 0 && (
        <div className="rounded-xl border border-dashed border-blue-200 bg-white p-6 text-center">
          <FileText
            aria-hidden="true"
            className="mx-auto h-6 w-6 text-slate-500"
          />
          <h2 className="mt-2 text-sm font-semibold">
            {needle ? "No matching workflows" : "No workflows yet"}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {needle
              ? "Try another name, title, step or role."
              : "Create a workflow with your title, optional cover, attachment steps and recipient roles."}
          </p>
        </div>
      )}
      {!workflows.error &&
        visible?.map(workflow => (
          <article
            key={workflow.id}
            aria-label={`Workflow: ${workflow.name}`}
            className="rounded-xl border border-blue-100 bg-white p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="break-words text-sm font-semibold text-slate-900">
                  {workflow.name}
                </h2>
                <p className="mt-1 break-words text-sm text-slate-600">
                  {workflow.title}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Revision {workflow.revision} · Updated{" "}
                  {new Date(workflow.updatedAt).toLocaleString()}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  aria-label={`View workflow: ${workflow.name}`}
                  onClick={event =>
                    begin(
                      { kind: "view", workflow: copyWorkflow(workflow) },
                      event.currentTarget
                    )
                  }
                >
                  View workflow
                </Button>
                <Button
                  size="sm"
                  disabled={blocked}
                  aria-label={`Use workflow: ${workflow.name}`}
                  onClick={event =>
                    begin(
                      { kind: "use", workflow: copyWorkflow(workflow) },
                      event.currentTarget
                    )
                  }
                >
                  Use workflow
                </Button>
                {workflow.canManage && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={blocked}
                      aria-label={`Edit workflow: ${workflow.name}`}
                      onClick={event =>
                        begin(
                          { kind: "edit", workflow: copyWorkflow(workflow) },
                          event.currentTarget
                        )
                      }
                    >
                      Edit workflow
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={blocked}
                      aria-label={`Remove workflow: ${workflow.name}`}
                      onClick={event =>
                        begin(
                          { kind: "remove", workflow: copyWorkflow(workflow) },
                          event.currentTarget
                        )
                      }
                    >
                      Remove workflow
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
                ? "New workflow"
                : dialog?.kind === "edit"
                  ? "Edit workflow"
                  : dialog?.kind === "remove"
                    ? "Remove workflow?"
                    : dialog?.kind === "use"
                      ? "Create document from workflow"
                      : "View workflow"}
            </DialogTitle>
            <DialogDescription>
              {dialog?.kind === "remove"
                ? "Remove this reusable workflow only. Documents already created from it, including their signing history, remain unchanged."
                : dialog?.kind === "use"
                  ? "Create one new native company draft with an optional cover and named attachment steps. Choose an optional shared folder. Contacts start blank; no recipients, signatures or request history are copied."
                  : "Workflows save an optional plain-text cover, named attachment steps and recipient role labels, not contacts. Everyone in the company workspace can use them. Changes apply only to future documents."}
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
                  Workflow name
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
                <label
                  htmlFor={`${id}-cover`}
                  className="block text-sm font-medium"
                >
                  Optional cover text
                  <textarea
                    id={`${id}-cover`}
                    value={body}
                    maxLength={BODY_MAX}
                    rows={6}
                    disabled={blocked || stale}
                    aria-invalid={!validBody}
                    aria-describedby={`${id}-bounds`}
                    className="mt-1 w-full rounded-md border border-blue-200 bg-white px-3 py-2 text-sm leading-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60"
                    onChange={event => {
                      if (!blocked && !stale) setBody(event.target.value);
                    }}
                  />
                </label>
                <p id={`${id}-bounds`} className="text-xs text-slate-600">
                  Name: 1–80 characters. Title: 1–256 characters. Optional
                  cover: up to 30,000 characters; leave blank for attachments
                  only. Step and role labels: 1–80 characters.
                </p>
                <fieldset
                  disabled={blocked || stale}
                  className="space-y-3 rounded-lg border border-blue-100 p-3"
                >
                  <legend className="px-1 text-sm font-semibold">
                    Attachment steps
                  </legend>
                  <p className="text-xs text-slate-600">
                    Name 1–20 attachment steps in packet order. Required steps
                    need a selected PDF before generation.
                  </p>
                  {steps.map((step, index) => (
                    <div
                      key={step.id}
                      className="space-y-2 rounded-md bg-blue-50/60 p-3"
                    >
                      <label
                        htmlFor={`${id}-step-${step.id}`}
                        className="block text-sm font-medium"
                      >
                        Attachment step {index + 1} label
                        <Input
                          id={`${id}-step-${step.id}`}
                          value={step.label}
                          required
                          maxLength={80}
                          aria-invalid={
                            !step.label.trim() || step.label.length > 80
                          }
                          onChange={event => {
                            if (!blocked && !stale)
                              setSteps(rows =>
                                rows.map(row =>
                                  row.id === step.id
                                    ? { ...row, label: event.target.value }
                                    : row
                                )
                              );
                          }}
                        />
                      </label>
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={step.required}
                            aria-label={`Attachment step ${index + 1} required`}
                            onChange={event => {
                              if (!blocked && !stale)
                                setSteps(rows =>
                                  rows.map(row =>
                                    row.id === step.id
                                      ? {
                                          ...row,
                                          required: event.target.checked,
                                        }
                                      : row
                                  )
                                );
                            }}
                          />{" "}
                          Required
                        </label>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={blocked || stale || index === 0}
                          aria-label={`Move attachment step ${index + 1} up`}
                          onClick={() => {
                            if (!blocked && !stale)
                              setSteps(rows => move(rows, index, -1));
                          }}
                        >
                          Up
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={
                            blocked || stale || index === steps.length - 1
                          }
                          aria-label={`Move attachment step ${index + 1} down`}
                          onClick={() => {
                            if (!blocked && !stale)
                              setSteps(rows => move(rows, index, 1));
                          }}
                        >
                          Down
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={blocked || stale || steps.length <= 1}
                          aria-label={`Remove attachment step ${index + 1}`}
                          onClick={() => {
                            if (!blocked && !stale && steps.length > 1)
                              setSteps(rows =>
                                rows.filter(row => row.id !== step.id)
                              );
                          }}
                        >
                          Remove step
                        </Button>
                      </div>
                    </div>
                  ))}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={blocked || stale || steps.length >= 20}
                    onClick={() => {
                      if (!blocked && !stale && steps.length < 20)
                        setSteps(rows => [
                          ...rows,
                          { id: rowId(), label: "", required: false },
                        ]);
                    }}
                  >
                    Add attachment step
                  </Button>
                </fieldset>
                <fieldset
                  disabled={blocked || stale}
                  className="space-y-3 rounded-lg border border-blue-100 p-3"
                >
                  <legend className="px-1 text-sm font-semibold">
                    Recipient roles
                  </legend>
                  <p className="text-xs text-slate-600">
                    Define 1–30 role labels with at least one signer. Assign
                    actual names and email addresses in the new draft. Stages
                    range from 1–100; roles in the same stage are together.
                  </p>
                  <label
                    htmlFor={`${id}-routing`}
                    className="block text-sm font-medium"
                  >
                    Routing
                    <select
                      id={`${id}-routing`}
                      value={routing}
                      className="mt-1 h-10 w-full rounded-md border border-blue-200 bg-white px-3 text-sm"
                      onChange={event => {
                        if (!blocked && !stale)
                          setRouting(
                            event.target.value as WorkspaceWorkflow["routing"]
                          );
                      }}
                    >
                      <option value="sequential">
                        Sequential — one stage after another
                      </option>
                      <option value="parallel">
                        Parallel — everyone together
                      </option>
                      <option value="mixed">Mixed — groups by stage</option>
                    </select>
                  </label>
                  {roles.map((role, index) => (
                    <div
                      key={role.id}
                      className="space-y-2 rounded-md bg-blue-50/60 p-3"
                    >
                      <label
                        htmlFor={`${id}-role-${role.id}`}
                        className="block text-sm font-medium"
                      >
                        Role {index + 1} label
                        <Input
                          id={`${id}-role-${role.id}`}
                          value={role.label}
                          required
                          maxLength={80}
                          aria-invalid={
                            !role.label.trim() || role.label.length > 80
                          }
                          onChange={event => {
                            if (!blocked && !stale)
                              setRoles(rows =>
                                rows.map(row =>
                                  row.id === role.id
                                    ? { ...row, label: event.target.value }
                                    : row
                                )
                              );
                          }}
                        />
                      </label>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <label
                          htmlFor={`${id}-role-type-${role.id}`}
                          className="block text-sm font-medium"
                        >
                          Role {index + 1} type
                          <select
                            id={`${id}-role-type-${role.id}`}
                            value={role.role}
                            className="mt-1 h-10 w-full rounded-md border border-blue-200 bg-white px-3 text-sm"
                            onChange={event => {
                              if (!blocked && !stale)
                                setRoles(rows =>
                                  rows.map(row =>
                                    row.id === role.id
                                      ? {
                                          ...row,
                                          role: event.target
                                            .value as Role["role"],
                                        }
                                      : row
                                  )
                                );
                            }}
                          >
                            <option value="signer">Signer</option>
                            <option value="cc">CC — receives a copy</option>
                          </select>
                        </label>
                        <label
                          htmlFor={`${id}-role-stage-${role.id}`}
                          className="block text-sm font-medium"
                        >
                          Role {index + 1} stage
                          <Input
                            id={`${id}-role-stage-${role.id}`}
                            type="number"
                            min={1}
                            max={100}
                            step={1}
                            value={
                              Number.isFinite(role.order) ? role.order : ""
                            }
                            aria-invalid={
                              !Number.isInteger(role.order) ||
                              role.order < 1 ||
                              role.order > 100
                            }
                            onChange={event => {
                              if (!blocked && !stale)
                                setRoles(rows =>
                                  rows.map(row =>
                                    row.id === role.id
                                      ? {
                                          ...row,
                                          order:
                                            event.target.value === ""
                                              ? 0
                                              : Number(event.target.value),
                                        }
                                      : row
                                  )
                                );
                            }}
                          />
                        </label>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={blocked || stale || index === 0}
                          aria-label={`Move role ${index + 1} up`}
                          onClick={() => {
                            if (!blocked && !stale)
                              setRoles(rows => move(rows, index, -1));
                          }}
                        >
                          Up
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={
                            blocked || stale || index === roles.length - 1
                          }
                          aria-label={`Move role ${index + 1} down`}
                          onClick={() => {
                            if (!blocked && !stale)
                              setRoles(rows => move(rows, index, 1));
                          }}
                        >
                          Down
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={blocked || stale || roles.length <= 1}
                          aria-label={`Remove role ${index + 1}`}
                          onClick={() => {
                            if (!blocked && !stale && roles.length > 1)
                              setRoles(rows =>
                                rows.filter(row => row.id !== role.id)
                              );
                          }}
                        >
                          Remove role
                        </Button>
                      </div>
                    </div>
                  ))}
                  {!roles.some(role => role.role === "signer") && (
                    <p role="alert" className="text-sm text-red-700">
                      Add at least one signer role before saving.
                    </p>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={blocked || stale || roles.length >= 30}
                    onClick={() => {
                      if (!blocked && !stale && roles.length < 30)
                        setRoles(rows => [
                          ...rows,
                          { id: rowId(), label: "", role: "signer", order: 1 },
                        ]);
                    }}
                  >
                    Add recipient role
                  </Button>
                </fieldset>
              </>
            ) : (
              baseline && (
                <section
                  aria-label="Workflow details"
                  className="space-y-2 rounded-lg border border-blue-100 bg-blue-50/50 p-3"
                >
                  <h3 className="break-words text-sm font-semibold">
                    {baseline.name}
                  </h3>
                  <p className="break-words text-sm font-medium">
                    {baseline.title}
                  </p>
                  <p className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-6">
                    {baseline.body || "No cover text — attachments only."}
                  </p>
                  <h4 className="text-sm font-semibold">Attachment steps</h4>
                  <ol className="list-decimal space-y-1 pl-5 text-sm">
                    {baseline.steps.map(step => (
                      <li key={step.id}>
                        {step.label} — {step.required ? "Required" : "Optional"}
                      </li>
                    ))}
                  </ol>
                  <h4 className="text-sm font-semibold">
                    Recipient roles · {baseline.routing}
                  </h4>
                  <ul className="space-y-1 text-sm">
                    {baseline.roles.map(role => (
                      <li key={role.id}>
                        {role.label} —{" "}
                        {role.role === "signer" ? "Signer" : "CC"} · Stage{" "}
                        {role.order}
                      </li>
                    ))}
                  </ul>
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
                This workflow changed or is no longer available. Cancel and
                refresh workflows and folders, then review its current revision.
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
                {dialog?.kind === "view" ? "Close workflow" : "Cancel"}
              </Button>
              {dialog?.kind === "view" && baseline ? (
                <>
                  <Button
                    type="button"
                    disabled={blocked || stale}
                    onClick={event =>
                      begin(
                        { kind: "use", workflow: baseline },
                        event.currentTarget
                      )
                    }
                  >
                    Use workflow
                  </Button>
                  {manage && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={blocked || stale}
                      onClick={event =>
                        begin(
                          { kind: "edit", workflow: baseline },
                          event.currentTarget
                        )
                      }
                    >
                      Edit workflow
                    </Button>
                  )}
                </>
              ) : (
                <Button type="submit" disabled={!canSubmit}>
                  {pending
                    ? "Working…"
                    : dialog?.kind === "create"
                      ? "Create workflow"
                      : dialog?.kind === "edit"
                        ? "Save workflow"
                        : dialog?.kind === "remove"
                          ? "Confirm remove workflow"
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

export default CompanyAvowWorkflows;
