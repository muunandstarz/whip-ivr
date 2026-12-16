import React, { useEffect, useId, useRef, useState } from "react";
import type { z } from "zod";
import type { AvowAsset } from "@shared/avowprint";
import { AVOW_DOCX_MIME, AVOW_WORD_MAX_BYTES } from "@shared/avowUpload";
import {
  workflowSnapshotSchema,
  validateWorkflowAttachments,
} from "@shared/avowWorkspaceWorkflows";
import { Button } from "@/components/ui/button";
import { ArrowDown, ArrowUp, Info, Plus, UploadCloud, X } from "lucide-react";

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
  /** Compact company preparation; legacy presentation stays unchanged. */
  compact?: boolean;
  sourceActions?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  /** Company workspace UI only; the server independently verifies native scope. */
  allowImages?: boolean;
  /** Standalone Word sources; the server independently authorizes and converts. */
  allowDocx?: boolean;
};

const MB = 1024 * 1024;
const MAX_FILES = 20;
const MAX_FILE_BYTES = 50 * MB;
const MAX_UPLOAD_BYTES = 100 * MB;
const MAX_PACKET_BYTES = 150 * MB;
const MAX_PAGES = 250;
const DOC_MIME = "application/msword";
const DOCX_MIME = AVOW_DOCX_MIME;
const MAX_DOCX_BYTES = AVOW_WORD_MAX_BYTES;
const isSource = (asset: AvowAsset, allowImages: boolean, allowDocx: boolean) =>
  asset.slot === "document" && (asset.mimeType === "application/pdf" ||
    (allowImages && ["image/png", "image/jpeg"].includes(asset.mimeType)) ||
    (allowDocx && [DOC_MIME, DOCX_MIME].includes(asset.mimeType)));
const fileIsSource = (file: File, allowImages: boolean, allowDocx: boolean) => {
  if (/\.pdf$/i.test(file.name)) return !file.type || file.type === "application/pdf";
  // Generic browser MIME is a transport hint, not proof of a wrong package.
  // Keep the DOCX extension fence; server byte/package admission remains strict.
  if (allowDocx && /\.docx$/i.test(file.name)) return !file.type || [DOCX_MIME, "application/octet-stream"].includes(file.type);
  // Legacy Word can have a generic browser MIME; native byte admission still
  // verifies the binary Word container before any original is retained.
  if (allowDocx && /\.doc$/i.test(file.name)) return !file.type || [DOC_MIME, "application/octet-stream"].includes(file.type);
  if (!allowImages) return false;
  if (/\.png$/i.test(file.name)) return !file.type || file.type === "image/png";
  if (/\.jpe?g$/i.test(file.name)) return !file.type || file.type === "image/jpeg";
  return false;
};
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
  allowImages = false,
  allowDocx = false,
  compact = false,
  sourceActions,
  children,
  footer,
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
  const mixedFormats = allowImages || allowDocx;
  const formatLabel = allowDocx ? (allowImages ? "PDF, DOC, DOCX, PNG and JPEG" : "PDF, DOC and DOCX") : allowImages ? "PDF, PNG and JPEG" : "PDF";
  const pdfs = assets.filter(asset => isSource(asset, allowImages, allowDocx));
  const singular = mixedFormats ? "file" : "PDF";
  const plural = mixedFormats ? "files" : "PDFs";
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
      `Select no more than 20 ${plural}. Remove a ${singular} from the packet; its original stays retained.`
    );
  if (bytes > MAX_PACKET_BYTES)
    limits.push(
      `Selected ${plural} exceed 150 MB combined. Remove a ${singular} from the packet or use smaller files.`
    );
  if (selected.some(asset => asset && asset.size > MAX_FILE_BYTES))
    limits.push(
      `A selected ${singular} exceeds 50 MB. Remove it from the packet and add a smaller ${singular}.`
    );
  if (pages > MAX_PAGES)
    limits.push(
      `Selected ${plural} exceed 250 total pages. Remove pages or ${plural} before generating.`
    );
  if (new Set(selectedIds).size !== selectedIds.length)
    limits.push(
      `A ${singular} is selected more than once. Remove the duplicate selection.`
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
    if (blocked || !isSource(asset, allowImages, allowDocx) || selectedIds.includes(asset.id)) return;
    let message: string | null = null;
    if (selectedIds.length >= MAX_FILES)
      message =
        `The packet already has 20 ${plural}. Remove a selection before adding another.`;
    else if (
      !Number.isFinite(asset.size) ||
      asset.size < 1 ||
      asset.size > MAX_FILE_BYTES
    )
      message = `“${asset.filename}” must be between 1 byte and 50 MB. Choose a smaller ${singular}.`;
    else if (bytes + asset.size > MAX_PACKET_BYTES)
      message =
        `Adding this ${singular} would exceed 150 MB combined. Remove a selection or choose a smaller ${singular}.`;
    else if (!Number.isInteger(asset.pages) || asset.pages < 1)
      message =
        `This ${singular} has no verified page count. Refresh the document before adding it.`;
    else if (pages + asset.pages > MAX_PAGES)
      message =
        `Adding this ${singular} would exceed 250 total pages. Remove a selection or choose a shorter ${singular}.`;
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
    const invalid = files.find(file => !fileIsSource(file, allowImages, allowDocx));
    const oversizedDocx = allowDocx && files.find(file => /\.docx?$/i.test(file.name) && file.size > MAX_DOCX_BYTES);
    const oversized = files.find(
      file => file.size < 1 || file.size > MAX_FILE_BYTES
    );
    if (invalid)
      message = mixedFormats
        ? `“${invalid.name}” is not a supported ${formatLabel.replace(" and ", " or ")} file. Choose those formats only; nothing was uploaded.`
        : `“${invalid.name}” is not a PDF. Choose PDF files only; nothing was uploaded.`;
    else if (oversizedDocx)
      message = `“${oversizedDocx.name}” exceeds the 20 MB Word limit. Nothing was uploaded.`;
    else if (oversized)
      message = `“${oversized.name}” must be between 1 byte and 50 MB. Nothing was uploaded.`;
    else if (selectedIds.length + files.length > MAX_FILES)
      message =
        `Keep the packet to 20 ${plural}, including the files being added. Remove a selection or choose fewer files; nothing was uploaded.`;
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
        `These files and the selected ${plural} exceed 150 MB combined. Choose smaller files or remove a selection; nothing was uploaded.`;
    else if (pages >= MAX_PAGES)
      message =
        `The packet has reached 250 pages. Remove a selection before adding ${plural}; nothing was uploaded.`;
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
          compact ? "Upload finished." : `${mixedFormats ? "File" : "PDF"} upload finished. Existing selections were not replaced. Review the packet order and assign attachment steps.`
        );
    } catch (failure) {
      if (live.current)
        setError(
          `${mixedFormats ? "File" : "PDF"} upload could not be confirmed.${failure instanceof Error ? ` ${failure.message}` : ""} Check the retained ${plural} and refresh the document before uploading again. No upload is retried automatically.`
        );
    } finally {
      lock.current = false;
      if (live.current) setUploading(false);
    }
  }

  const uploadHelp = (<p id={`${id}-help`} className="mt-1 text-sm leading-6 text-slate-600">
          {`${formatLabel} only.`} Add {plural} or drop multiple files here. Uploads append to the packet,
          never replace it. Up to 20 selected {plural}, 50 MB per file, 150 MB
          combined in the packet and 250 total pages including the cover. Each
          upload request can contain up to 100 MB of incoming files. The server
          verifies file contents, page counts and final document limits.
          {allowImages && " Each static image becomes one PDF page when you generate. Original images stay retained. Images must be at most 16 megapixels; animation and other formats are not supported."}
          {allowDocx && " Word DOC and DOCX files must be at most 20 MB. Word files are converted to PDF with the original retained. Review the converted layout before sending; encrypted files, macros, external content and embedded objects are not supported."}
        </p>);

  return (
    <section
      aria-label={mixedFormats ? "Document packet sources" : "PDF packet sources"}
      aria-busy={uploading}
      className={`${compact ? "company-preparation__sources space-y-3" : "space-y-4"} rounded-xl border border-blue-100 bg-white p-4 text-slate-900`}
    >
      <div>
        <h2 className="text-base font-semibold">{compact ? "Add document" : mixedFormats ? "Document attachments" : "PDF attachments"}</h2>
        {!compact && <p className="mt-1 text-sm leading-6 text-slate-600">
          Combine these {plural} into one document in the order below. An optional
          cover comes first, before the attachments. Changing the selection
          never deletes retained originals or signing history.
        </p>}
      </div>
      <div
        className={`${compact ? "company-preparation__dropzone " : ""}rounded-lg border-2 border-dashed p-4 ${dragging && !blocked ? "border-blue-500 bg-blue-50" : "border-blue-200 bg-blue-50/40"} ${blocked ? "opacity-60" : ""}`}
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
        {compact && <div className="company-preparation__choices"><Button type="button" variant="outline" className="company-preparation__upload min-h-11 gap-2" disabled={blocked} aria-label="Choose files to upload" title="Upload documents from your device" aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`} onClick={() => input.current?.click()}><UploadCloud aria-hidden="true" className="h-5 w-5" />Upload</Button>{sourceActions}</div>}
        <label htmlFor={`${id}-files`} className={compact ? "mt-2 block text-xs text-slate-600" : "block text-sm font-medium"}>
          {compact ? "Drop files here" : "Drag and drop or browse"}
        </label>
        {!compact && sourceActions}
        {compact ? <details><summary className="min-h-11 cursor-pointer gap-1 text-xs font-medium" aria-label="File formats and limits" title="File formats, limits and original retention"><Info aria-hidden="true" className="h-4 w-4" />Info</summary>{uploadHelp}</details> : uploadHelp}
        <input
          ref={input}
          id={`${id}-files`}
          type="file"
          accept={(allowImages ? ".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" : ".pdf,application/pdf") + (allowDocx ? `,.docx,${DOCX_MIME},.doc,${DOC_MIME}` : "")}
          multiple
          disabled={blocked}
          aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`}
          tabIndex={compact ? -1 : undefined}
          className={compact ? "sr-only" : "mt-3 block w-full min-w-0 text-sm text-slate-700 file:mr-2 file:rounded-md file:border file:border-blue-200 file:bg-white file:px-3 file:py-3 file:font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed"}
          onChange={event => {
            const files = Array.from(event.target.files || []);
            event.target.value = "";
            void upload(files);
          }}
        />
      </div>
      {children}
      {uploading && (
        <p role="status" className="text-sm text-blue-700">
          {compact ? "Uploading…" : <>Appending {plural}… Existing selections are kept.</>}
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
      {(!compact || selectedIds.length > 0) && <div aria-label="Packet order">
        <h3 className="text-sm font-semibold" title={compact ? "Selected source pages; cover pages are included when generating." : undefined}>
          {!compact && "Packet order · "}{selectedIds.length}{" "}
          {compact ? selectedIds.length === 1 ? "file" : "files" : selectedIds.length === 1 ? singular : plural} · {pageLabel(pages)}
          {unknown ? " + unverified pages" : ""}
        </h3>
        {!compact && <p className="mt-1 text-xs text-slate-600">
          Attachment page count only. The cover, if present, is counted by the
          server when generating.
        </p>}
        {!compact && !selectedIds.length && (
          <p className="mt-2 text-sm text-slate-600">
            {`No ${plural} selected. Add ${plural} below or choose retained originals.`}
          </p>
        )}
        <ol className={compact ? "mt-2 space-y-2" : "mt-3 space-y-3"}>
          {selectedIds.map((assetId, index) => {
            const asset = selected[index];
            const filename = asset?.filename || `Unavailable ${singular} (${assetId})`;
            const assignment = workflow?.steps.find(step =>
              step.assetIds.includes(assetId)
            );
            return (
              <li
                key={`${assetId}-${index}`}
                className={`${compact ? "flex flex-wrap items-center justify-between gap-2" : "space-y-2"} rounded-lg border border-blue-100 p-3`}
              >
                <div className={compact ? "min-w-0 flex-1 basis-40 space-y-1" : "space-y-2"}>
                  <p className="break-words text-sm font-medium">
                    {index + 1}. {filename}
                  </p>
                  <p className="text-xs text-slate-600">
                    {asset
                      ? `${compact && (!Number.isInteger(asset.pages) || asset.pages < 1) ? "Unverified pages" : pageLabel(asset.pages)} · ${(asset.size / MB).toFixed(2)} MB${asset.mimeType.startsWith("image/") ? " · Image original" : [DOC_MIME, DOCX_MIME].includes(asset.mimeType) ? " · Word original" : ""}`
                      : `This selected ${singular} is unavailable. Remove this selection or refresh the document; its ID has not been silently dropped.`}
                  </p>
                </div>
                {workflow && asset && (
                  <label
                    htmlFor={`${id}-step-${index}`}
                    className={compact ? "order-last block w-full text-xs font-medium" : "block text-xs font-medium"}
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
                    size={compact ? "icon" : "sm"}
                    variant="outline"
                    className={compact ? "min-h-11 min-w-11 p-0" : undefined}
                    disabled={blocked || index === 0}
                    aria-label={`Move ${filename} up`}
                    title={compact ? `Move ${filename} up` : undefined}
                    onClick={() => move(index, -1)}
                  >
                    {compact ? <ArrowUp aria-hidden="true" className="h-5 w-5" /> : "Up"}
                  </Button>
                  <Button
                    type="button"
                    size={compact ? "icon" : "sm"}
                    variant="outline"
                    className={compact ? "min-h-11 min-w-11 p-0" : undefined}
                    disabled={blocked || index === selectedIds.length - 1}
                    aria-label={`Move ${filename} down`}
                    title={compact ? `Move ${filename} down` : undefined}
                    onClick={() => move(index, 1)}
                  >
                    {compact ? <ArrowDown aria-hidden="true" className="h-5 w-5" /> : "Down"}
                  </Button>
                  <Button
                    type="button"
                    size={compact ? "icon" : "sm"}
                    variant="outline"
                    className={compact ? "min-h-11 min-w-11 p-0" : undefined}
                    disabled={blocked}
                    aria-label={`Remove ${filename} from packet`}
                    title={compact ? `Remove ${filename} from packet` : undefined}
                    onClick={() =>
                      change(selectedIds.filter((_, row) => row !== index))
                    }
                  >
                    {compact ? <X aria-hidden="true" className="h-5 w-5" /> : "Remove from packet"}
                  </Button>
                </div>
              </li>
            );
          })}
        </ol>
      </div>}
      {workflow && (
        <div
          aria-label="Workflow attachment guidance"
          className="space-y-2 rounded-lg bg-blue-50/60 p-3"
        >
          <h3 className="text-sm font-semibold">
            Attachment steps · {workflow.name}
          </h3>
          <p className="text-xs text-slate-600">
            {compact ? "Assign required steps before continuing." : <>Assign {plural} to the named steps above. Required steps must have a
            selected {singular} before generation; unassigned {plural} can remain in the
            packet.</>}
          </p>
          {missingSteps.length ? (
            missingSteps.map(message => (
              <p key={message} role="status" className="text-sm text-amber-900">
                {message}
              </p>
            ))
          ) : (
            <p role="status" className="text-sm text-teal-800">
              Required attachment steps have selected {plural}.
            </p>
          )}
        </div>
      )}
      {(!compact || retained.length > 0) && <div
        aria-label={mixedFormats ? "Retained files" : "Retained PDFs"}
        className="space-y-2 border-t border-blue-100 pt-3"
      >
        <h3 className="text-sm font-semibold">{compact ? "Retained files" : `Add retained ${plural}`}</h3>
        {!retained.length && (
          <p className="text-xs text-slate-600">
            No other retained {plural} are available.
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
                size={compact ? "icon" : "sm"}
                variant="outline"
                className={compact ? "min-h-11 min-w-11 shrink-0 p-0" : undefined}
                disabled={blocked}
                aria-label={`Add ${asset.filename} to packet`}
                title={compact ? `Add ${asset.filename} to packet` : undefined}
                onClick={() => add(asset)}
              >
                {compact ? <Plus aria-hidden="true" className="h-5 w-5" /> : "Add to packet"}
              </Button>
            </li>
          ))}
        </ul>
      </div>}
      {footer}
    </section>
  );
}

export default AvowPacketSources;
