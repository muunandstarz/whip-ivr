import React, { useState } from "react";
import { Folder, Plus } from "lucide-react";
import type { WorkspaceFolder } from "@shared/avowWorkspaceFolders";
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

export type CompanyFolderView = "all" | null | string;
export type CompanyFolderActions = {
  folders?: WorkspaceFolder[];
  selectedFolder: CompanyFolderView;
  onFolder: (id: CompanyFolderView) => void;
  foldersLoading: boolean;
  busy: boolean;
  refreshRequired: boolean;
  operationError: string | null;
  onRefresh: () => Promise<boolean>;
  onCreateFolder: (name: string) => Promise<boolean>;
  onRenameFolder: (folder: WorkspaceFolder, name: string) => Promise<boolean>;
  onRemoveFolder: (folder: WorkspaceFolder) => Promise<boolean>;
};

export function CompanyAvowFolders({
  folders,
  selectedFolder,
  onFolder,
  foldersLoading,
  busy,
  refreshRequired,
  operationError,
  onRefresh,
  onCreateFolder,
  onRenameFolder,
  onRemoveFolder,
}: CompanyFolderActions) {
  const [dialog, setDialog] = useState<
    | { kind: "create" }
    | { kind: "rename" | "remove"; folder: WorkspaceFolder }
    | null
  >(null);
  const [name, setName] = useState("");
  const selected = folders?.find(folder => folder.id === selectedFolder);
  const blocked = busy || refreshRequired || foldersLoading || !folders;
  function open(kind: "create" | "rename" | "remove") {
    if (blocked || (kind !== "create" && !selected?.canManage)) return;
    setName(kind === "rename" ? selected!.name : "");
    setDialog(kind === "create" ? { kind } : { kind, folder: selected! });
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!dialog || blocked) return;
    const success =
      dialog.kind === "create"
        ? await onCreateFolder(name.trim())
        : dialog.kind === "rename"
          ? await onRenameFolder(dialog.folder, name.trim())
          : await onRemoveFolder(dialog.folder);
    if (success) setDialog(null);
  }
  const options = [
    { id: "all", name: "All files" },
    { id: "unfiled", name: "Unfiled" },
    ...(folders || []).map(folder => ({ id: folder.id, name: folder.name })),
  ];
  const value = selectedFolder === null ? "unfiled" : selectedFolder;
  return (
    <section
      aria-label="Shared company folders"
      className="rounded-xl border border-border bg-card p-4 text-card-foreground"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Folder className="h-4 w-4" />
          Shared folders
        </h2>
        <Button
          size="sm"
          variant="outline"
          className="gap-2"
          disabled={blocked}
          onClick={() => open("create")}
        >
          <Plus className="h-3.5 w-3.5" />
          New folder
        </Button>
      </div>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">
        Folders organize files for everyone. They do not restrict company
        access.
      </p>
      <label className="mt-3 block text-sm md:hidden">
        Folder view
        <select
          className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3"
          aria-label="Folder view"
          value={value}
          disabled={busy || foldersLoading}
          onChange={event =>
            onFolder(
              event.target.value === "unfiled" ? null : event.target.value
            )
          }
        >
          {options.map(option => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>
      </label>
      <nav
        aria-label="Folder views"
        className="mt-3 hidden flex-wrap gap-2 md:flex"
      >
        {options.map(option => (
          <Button
            key={option.id}
            size="sm"
            variant={value === option.id ? "secondary" : "ghost"}
            aria-pressed={value === option.id}
            disabled={busy || foldersLoading}
            className="max-w-full truncate"
            title={option.name}
            onClick={() => onFolder(option.id === "unfiled" ? null : option.id)}
          >
            {option.name}
          </Button>
        ))}
      </nav>
      {foldersLoading && (
        <p role="status" className="mt-3 text-xs text-muted-foreground">
          Loading shared folders…
        </p>
      )}
      {selected && (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
          <span className="break-words">
            {selected.name} · {selected.documentCount}{" "}
            {selected.documentCount === 1 ? "file" : "files"}
          </span>
          {selected.canManage && (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={blocked}
                onClick={() => open("rename")}
              >
                Rename folder
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={blocked || selected.documentCount > 0}
                aria-describedby={
                  selected.documentCount > 0
                    ? "folder-remove-guidance"
                    : undefined
                }
                onClick={() => open("remove")}
              >
                Remove folder
              </Button>
              {selected.documentCount > 0 && (
                <p
                  id="folder-remove-guidance"
                  className="w-full text-muted-foreground"
                >
                  Only empty folders can be removed. Each sender must move their
                  files first; removing a folder never deletes documents.
                </p>
              )}
            </>
          )}
        </div>
      )}
      <Dialog
        open={!!dialog}
        onOpenChange={open => {
          if (!open && !busy) setDialog(null);
        }}
      >
        <DialogContent
          showCloseButton={!busy}
          onEscapeKeyDown={event => {
            if (busy) event.preventDefault();
          }}
          onPointerDownOutside={event => {
            if (busy) event.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {dialog?.kind === "create"
                ? "New shared folder"
                : dialog?.kind === "rename"
                  ? "Rename shared folder"
                  : "Remove empty folder?"}
            </DialogTitle>
            <DialogDescription>
              {dialog?.kind === "remove"
                ? `Remove “${dialog.folder.name}” only if it is still empty. Files and signing history are never deleted.`
                : "This folder is visible to everyone in the company workspace. The creator or a workspace administrator can manage it."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={event => void submit(event)} className="space-y-4">
            {dialog?.kind !== "remove" && (
              <label className="block text-sm font-medium">
                Folder name
                <Input
                  required
                  maxLength={80}
                  value={name}
                  disabled={busy || refreshRequired}
                  onChange={event => setName(event.target.value)}
                />
              </label>
            )}
            {operationError && (
              <p
                role="alert"
                className="text-sm text-red-700 dark:text-red-300"
              >
                {operationError}
              </p>
            )}
            {refreshRequired && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void onRefresh().then(success => {
                    if (success) setDialog(null);
                  })
                }
              >
                Refresh files and folders
              </Button>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setDialog(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  blocked || (dialog?.kind !== "remove" && !name.trim())
                }
              >
                {busy
                  ? "Saving…"
                  : dialog?.kind === "create"
                    ? "Create folder"
                    : dialog?.kind === "rename"
                      ? "Save folder name"
                      : "Confirm remove folder"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
