import React, { useEffect, useId, useRef, useState } from "react";
import type { z } from "zod";
import type { AvowAsset } from "@shared/avowprint";
import {
  workflowSnapshotSchema,
  validateWorkflowAttachments,
} from "@shared/avowWorkspaceWorkflows";
import { Button } from "@/components/ui/button";

export type AvowPacketSourcesProps = {
  assets: AvowAsset[];
  selectedIds: string[];
  workflow?: z.infer<typeof workflowSnapshotSchema>;
  onChange: (
    ids: string[],
    workflow?: z.infer<typeof workflowSnapshotSchema>
  ) => void;
  onUpload: (files: File[]) => Promise<void> | void;
  disabled: boolean;
};

const MB = 1024 * 1024;
const MAX_FILES = 20;
const MAX_FILE_BYTES = 50 * MB;
const MAX_UPLOAD_BYTES = 100 * MB;
const MAX_PACKET_BYTES = 150 * MB;
const MAX_PAGES = 250;
const isPDF = (asset: AvowAsset) =>
  asset.slot === "document" && asset.mimeType === "application/pdf";
const fileIsPDF = (file: File) =>
  file.type === "application/pdf" || (!file.type && /\.pdf$/i.test(file.name));
const pageLabel = (pages: number) =>
  `${pages} ${pages === 1 ? "page" : "pages"}`;

/** Draft selection only. The parent uploads with append:true and owns generation. */
export function AvowPacketSources({
  assets,
  selectedIds,
  workflow,
  onChange,
  onUpload,
  disabled,
}: AvowPacketSourcesProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const lock = useRef(false);
  const live = useRef(false);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const blocked = disabled || uploading || lock.current;
  const pdfs = assets.filter(isPDF);
  const byId = new Map(pdfs.map(asset => [asset.id, asset]));
  const selected = selectedIds.map(assetId => byId.get(assetId));
  const retained = pdfs.filter(asset => !selectedIds.includes(asset.id));
  const bytes = selected.reduce(
    (total, asset) => total + (asset?.size || 0),
    0
  );
  const pages = selected.reduce(
    (total, asset) => total + (asset?.pages || 0),
    0
  );
  const unknown = selected.some(
    asset => !asset || !Number.isInteger(asset.pages) || asset.pages < 1
  );
  const limits: string[] = [];
  if (selectedIds.length > MAX_FILES)
    limits.push(
      "Select no more than 20 PDFs. Remove a PDF from the packet; its original stays retained."
    );
  if (bytes > MAX_PACKET_BYTES)
    limits.push(
      "Selected PDFs exceed 150 MB combined. Remove a PDF from the packet or use smaller files."
    );
  if (selected.some(asset => asset && asset.size > MAX_FILE_BYTES))
    limits.push(
      "A selected PDF exceeds 50 MB. Remove it from the packet and add a smaller PDF."
    );
  if (pages > MAX_PAGES)
    limits.push(
      "Selected PDFs exceed 250 total pages. Remove pages or PDFs before generating."
    );
  if (new Set(selectedIds).size !== selectedIds.length)
    limits.push(
      "A PDF is selected more than once. Remove the duplicate selection."
    );
  const missingSteps = workflow
    ? validateWorkflowAttachments(workflow, selectedIds)
    : [];

  function change(
    next: string[],
    assignment?: { assetId: string; stepId: string }
  ) {
    if (disabled || lock.current || uploading) return;
    const nextWorkflow = workflow
      ? {
          ...workflow,
          steps: workflow.steps.map(step => ({
            ...step,
            assetIds: [
              ...step.assetIds.filter(
                assetId =>
                  next.includes(assetId) &&
                  (!assignment || assetId !== assignment.assetId)
              ),
              ...(assignment && step.id === assignment.stepId
                ? [assignment.assetId]
                : []),
            ],
          })),
        }
      : undefined;
    setError(null);
    setNotice(null);
    onChange([...next], nextWorkflow);
  }
  function move(index: number, delta: number) {
    const target = index + delta;
    if (index < 0 || target < 0 || target >= selectedIds.length) return;
    const next = [...selectedIds];
    [next[index], next[target]] = [next[target], next[index]];
    change(next);
  }
  function add(asset: AvowAsset) {
    if (blocked || !isPDF(asset) || selectedIds.includes(asset.id)) return;
    let message: string | null = null;
    if (selectedIds.length >= MAX_FILES)
      message =
        "The packet already has 20 PDFs. Remove a selection before adding another.";
    else if (
      !Number.isFinite(asset.size) ||
      asset.size < 1 ||
      asset.size > MAX_FILE_BYTES
    )
      message = `“${asset.filename}” must be between 1 byte and 50 MB. Choose a smaller PDF.`;
    else if (bytes + asset.size > MAX_PACKET_BYTES)
      message =
        "Adding this PDF would exceed 150 MB combined. Remove a selection or choose a smaller PDF.";
    else if (!Number.isInteger(asset.pages) || asset.pages < 1)
      message =
        "This PDF has no verified page count. Refresh the document before adding it.";
    else if (pages + asset.pages > MAX_PAGES)
      message =
        "Adding this PDF would exceed 250 total pages. Remove a selection or choose a shorter PDF.";
    if (message) {
      setError(message);
      return;
    }
    change([...selectedIds, asset.id]);
  }
  async function upload(files: File[]) {
    if (disabled || lock.current || uploading || !files.length) return;
    setNotice(null);
    let message: string | null = null;
    const invalid = files.find(file => !fileIsPDF(file));
    const oversized = files.find(
      file => file.size < 1 || file.size > MAX_FILE_BYTES
    );
    if (invalid)
      message = `“${invalid.name}” is not a PDF. Choose PDF files only; nothing was uploaded.`;
    else if (oversized)
      message = `“${oversized.name}” must be between 1 byte and 50 MB. Nothing was uploaded.`;
    else if (selectedIds.length + files.length > MAX_FILES)
      message =
        "Keep the packet to 20 PDFs, including the files being added. Remove a selection or choose fewer files; nothing was uploaded.";
    else if (
      files.reduce((total, file) => total + file.size, 0) > MAX_UPLOAD_BYTES
    )
      message =
        "This upload exceeds 100 MB. Choose fewer or smaller files in one upload; nothing was uploaded.";
    else if (
      bytes + files.reduce((total, file) => total + file.size, 0) >
      MAX_PACKET_BYTES
    )
      message =
        "These files and the selected PDFs exceed 150 MB combined. Choose smaller files or remove a selection; nothing was uploaded.";
    else if (pages >= MAX_PAGES)
      message =
        "The packet has reached 250 pages. Remove a selection before adding PDFs; nothing was uploaded.";
    if (message) {
      setError(message);
      return;
    }
    lock.current = true;
    setUploading(true);
    setError(null);
    try {
      await onUpload([...files]);
      if (live.current)
        setNotice(
          "PDF upload finished. Existing selections were not replaced. Review the packet order and assign attachment steps."
        );
    } catch (failure) {
      if (live.current)
        setError(
          `PDF upload could not be confirmed.${failure instanceof Error ? ` ${failure.message}` : ""} Check the retained PDFs and refresh the document before uploading again. No upload is retried automatically.`
        );
    } finally {
      lock.current = false;
      if (live.current) setUploading(false);
    }
  }

  return (
    <section
      aria-label="PDF packet sources"
      aria-busy={uploading}
      className="space-y-4 rounded-xl border border-blue-100 bg-white p-4 text-slate-900"
    >
      <div>
        <h2 className="text-sm font-semibold">PDF attachments</h2>
        <p className="mt-1 text-xs leading-5 text-slate-600">
          Combine these PDFs into one document in the order below. An optional
          cover comes first, before the attachments. Changing the selection
          never deletes retained originals or signing history.
        </p>
      </div>
      <div
        className={`rounded-lg border-2 border-dashed p-4 ${dragging && !blocked ? "border-blue-500 bg-blue-50" : "border-blue-200 bg-blue-50/40"} ${blocked ? "opacity-60" : ""}`}
        onDragEnter={event => {
          event.preventDefault();
          if (!blocked) setDragging(true);
        }}
        onDragOver={event => {
          event.preventDefault();
          if (!blocked) setDragging(true);
        }}
        onDragLeave={event => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null))
            setDragging(false);
        }}
        onDrop={event => {
          event.preventDefault();
          setDragging(false);
          if (!blocked) void upload(Array.from(event.dataTransfer.files));
        }}
      >
        <label htmlFor={`${id}-files`} className="block text-sm font-medium">
          Choose PDF
        </label>
        <p id={`${id}-help`} className="mt-1 text-xs leading-5 text-slate-600">
          Add PDFs or drop multiple files here. Uploads append to the packet,
          never replace it. Up to 20 selected PDFs, 50 MB per file, 150 MB
          combined in the packet and 250 total pages including the cover. Each
          upload request can contain up to 100 MB of incoming files. The server
          verifies file contents, page counts and final document limits.
        </p>
        <input
          ref={input}
          id={`${id}-files`}
          type="file"
          accept=".pdf,application/pdf"
          multiple
          disabled={blocked}
          aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`}
          className="mt-3 block w-full min-w-0 text-xs text-slate-700 file:mr-2 file:rounded-md file:border file:border-blue-200 file:bg-white file:px-3 file:py-2 file:font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed"
          onChange={event => {
            const files = Array.from(event.target.files || []);
            event.target.value = "";
            void upload(files);
          }}
        />
      </div>
      {uploading && (
        <p role="status" className="text-sm text-blue-700">
          Appending PDFs… Existing selections are kept.
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-teal-800">
          {notice}
        </p>
      )}
      {error && (
        <p
          id={`${id}-error`}
          role="alert"
          className="break-words text-sm text-red-700"
        >
          {error}
        </p>
      )}
      {limits.map(message => (
        <p key={message} role="alert" className="text-sm text-red-700">
          {message}
        </p>
      ))}
      <div aria-label="Packet order">
        <h3 className="text-sm font-semibold">
          Packet order · {selectedIds.length}{" "}
          {selectedIds.length === 1 ? "PDF" : "PDFs"} · {pageLabel(pages)}
          {unknown ? " + unverified pages" : ""}
        </h3>
        <p className="mt-1 text-xs text-slate-600">
          Attachment page count only. The cover, if present, is counted by the
          server when generating.
        </p>
        {!selectedIds.length && (
          <p className="mt-2 text-sm text-slate-600">
            No PDFs selected. Add PDFs below or choose retained originals.
          </p>
        )}
        <ol className="mt-3 space-y-3">
          {selectedIds.map((assetId, index) => {
            const asset = selected[index];
            const filename = asset?.filename || `Unavailable PDF (${assetId})`;
            const assignment = workflow?.steps.find(step =>
              step.assetIds.includes(assetId)
            );
            return (
              <li
                key={`${assetId}-${index}`}
                className="space-y-2 rounded-lg border border-blue-100 p-3"
              >
                <p className="break-words text-sm font-medium">
                  {index + 1}. {filename}
                </p>
                <p className="text-xs text-slate-600">
                  {asset
                    ? `${pageLabel(asset.pages)} · ${(asset.size / MB).toFixed(2)} MB`
                    : "This selected PDF is unavailable. Remove this selection or refresh the document; its ID has not been silently dropped."}
                </p>
                {workflow && asset && (
                  <label
                    htmlFor={`${id}-step-${index}`}
                    className="block text-xs font-medium"
                  >
                    Attachment step for {filename}
                    <select
                      id={`${id}-step-${index}`}
                      value={assignment?.id || ""}
                      disabled={blocked}
                      className="mt-1 h-9 w-full rounded-md border border-blue-200 bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      onChange={event =>
                        change(selectedIds, {
                          assetId,
                          stepId: event.target.value,
                        })
                      }
                    >
                      <option value="">Unassigned</option>
                      {workflow.steps.map(step => (
                        <option key={step.id} value={step.id}>
                          {step.label}
                          {step.required ? " (Required)" : " (Optional)"}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={blocked || index === 0}
                    aria-label={`Move ${filename} up`}
                    onClick={() => move(index, -1)}
                  >
                    Up
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={blocked || index === selectedIds.length - 1}
                    aria-label={`Move ${filename} down`}
                    onClick={() => move(index, 1)}
                  >
                    Down
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={blocked}
                    aria-label={`Remove ${filename} from packet`}
                    onClick={() =>
                      change(selectedIds.filter((_, row) => row !== index))
                    }
                  >
                    Remove from packet
                  </Button>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
      {workflow && (
        <div
          aria-label="Workflow attachment guidance"
          className="space-y-2 rounded-lg bg-blue-50/60 p-3"
        >
          <h3 className="text-sm font-semibold">
            Attachment steps · {workflow.name}
          </h3>
          <p className="text-xs text-slate-600">
            Assign PDFs to the named steps above. Required steps must have a
            selected PDF before generation; unassigned PDFs can remain in the
            packet.
          </p>
          {missingSteps.length ? (
            missingSteps.map(message => (
              <p key={message} role="status" className="text-sm text-amber-900">
                {message}
              </p>
            ))
          ) : (
            <p role="status" className="text-sm text-teal-800">
              Required attachment steps have selected PDFs.
            </p>
          )}
        </div>
      )}
      <div
        aria-label="Retained PDFs"
        className="space-y-2 border-t border-blue-100 pt-3"
      >
        <h3 className="text-sm font-semibold">Add retained PDFs</h3>
        {!retained.length && (
          <p className="text-xs text-slate-600">
            No other retained PDFs are available.
          </p>
        )}
        <ul className="space-y-2">
          {retained.map(asset => (
            <li
              key={asset.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-100 p-3"
            >
              <div className="min-w-0">
                <p className="break-words text-sm font-medium">
                  {asset.filename}
                </p>
                <p className="text-xs text-slate-600">
                  {pageLabel(asset.pages)} · {(asset.size / MB).toFixed(2)} MB
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={blocked}
                aria-label={`Add ${asset.filename} to packet`}
                onClick={() => add(asset)}
              >
                Add to packet
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export default AvowPacketSources;
