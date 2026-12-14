import React, { useId, useRef, useState } from "react";
import TLSettlementAdjustments from "./TLSettlementAdjustments";
import {
  calculateTL,
  hasTLCoOwner,
  isTLPoaRequired,
  MARYLAND_POA_FORM,
  packetSlots,
  resolveTLPoaMode,
  slotLabels,
  tlMoney,
  variantLabels,
  type AttachmentSelection,
  type AttachmentSlot,
  type AvowAsset,
  type TLDraft,
} from "@shared/avowprint";
import {
  buildTLContent,
  tlEditableKeys,
  type TLContent,
  type TLEditableKey,
} from "@shared/tlSettlementContent";
import {
  normalizeTLLetterHandler,
  normalizeTLPacketState,
  tlLetterHandlers,
  tlPacketIssueTarget,
  tlPacketStatePatch,
  tlPacketPreparationIssues,
  tlPacketStates,
  type TLLetterHandler,
  type TLPacketState,
} from "@shared/tlPacketOptions";

/** Scope navigation to this editor; opening/focusing never changes draft/source data. */
export function focusTLPacketIssue(form: HTMLElement, issue: string): boolean {
  const target = tlPacketIssueTarget(issue);
  const control = Array.from(
    form.querySelectorAll<HTMLElement>("[name], [data-tl-control]")
  ).find(
    element =>
      element.getAttribute("name") === target ||
      element.dataset.tlControl === target
  );
  if (!control) return false;
  let ancestor: HTMLElement | null = control;
  while (ancestor && ancestor !== form) {
    if (ancestor.tagName === "DETAILS")
      (ancestor as HTMLDetailsElement).open = true;
    ancestor = ancestor.parentElement;
  }
  control.scrollIntoView?.({ block: "center", behavior: "auto" });
  const focusable = control.matches(
    "input, select, textarea, button, a, summary"
  )
    ? control
    : (control.querySelector<HTMLElement>(
        'textarea[aria-invalid="true"]:not([disabled])'
      ) ??
      control.querySelector<HTMLElement>(
        'input[type="file"]:not([disabled])'
      ) ??
      control.querySelector<HTMLElement>(
        "textarea:not([disabled]), input:not([disabled]), select:not([disabled]), button:not([disabled]), summary"
      ) ??
      control);
  focusable.focus({ preventScroll: true });
  return true;
}

export type TLPacketFormProps = {
  value: TLDraft;
  onChange: (draft: TLDraft) => void;
  assets: AvowAsset[];
  attachments: AttachmentSelection;
  onAttachmentsChange: (selection: AttachmentSelection) => void;
  onUpload: (slot: AttachmentSlot, files: File[]) => Promise<void>;
  disabled?: boolean;
  prefill?: React.ReactNode;
  /** Display only: parent/server resolves and freezes the actual automatic copies. */
  verifiedHandlerCopyEmail?: string | null;
  senderCopyEmail?: string | null;
  copyMetadataPending?: boolean;
};

type PacketSlot = (typeof packetSlots)[number];
type UploadSlot = PacketSlot | "poa" | "document";
type TextKey = {
  [K in keyof TLDraft]-?: NonNullable<TLDraft[K]> extends string ? K : never;
}[keyof TLDraft];
const MB = 1024 * 1024;
const MD_FORM = MARYLAND_POA_FORM;
const imageTypes = ["image/jpeg", "image/png", "image/webp"];
const inputClass =
  "mt-1.5 block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 shadow-sm placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500";
const buttonClass =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 disabled:cursor-not-allowed disabled:opacity-50";
const sectionClass =
  "min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5";
const wordingLabels: Record<TLEditableKey, string> = {
  opening: "Opening determination paragraph",
  value: "Value and settlement paragraph",
  middle: "Vehicle disposition / POA paragraph",
  instructions: "Acceptance instructions paragraph",
  acceptance: "Settlement acceptance acknowledgment",
  release1: "Release paragraph 1 — claimant and releasees",
  release2: "Release paragraph 2 — scope of claims",
  release3: "Release paragraph 3 — vehicle, ownership and liens",
  release4: "Release paragraph 4 — disputed claim",
  release5: "Release paragraph 5 — voluntary execution",
  release6: "Release paragraph 6 — governing law",
  release7: "Release paragraph 7 — execution",
};

/** Advisory browser checks only. File bytes, provenance and limits remain server-authoritative. */
export function validateTLUpload(
  slot: UploadSlot,
  files: readonly Pick<File, "name" | "type" | "size">[]
): string | null {
  if (!files.length) return "Choose at least one file.";
  if (slot === "poa" && files.length !== 1)
    return "The approved state POA requires exactly one PDF.";
  if (slot === "document" && files.length !== 1)
    return "The shipping label requires exactly one PDF.";
  if (files.length > 20) return "Upload no more than 20 files in one request.";
  if (files.some(file => file.size <= 0))
    return "Empty files cannot be uploaded.";
  if (files.some(file => file.size > 50 * MB))
    return "Each file must be 50 MB or smaller.";
  if (files.reduce((sum, file) => sum + file.size, 0) > 100 * MB)
    return "The combined upload must be 100 MB or smaller per request.";
  const invalid = files.find(file => {
    const extension = file.name.split(".").pop()?.toLowerCase();
    const pdf =
      extension === "pdf" && (!file.type || file.type === "application/pdf");
    const image =
      ["jpg", "jpeg", "png", "webp"].includes(extension || "") &&
      (!file.type || imageTypes.includes(file.type));
    return (
      !pdf &&
      !(slot !== "ccc" && slot !== "poa" && slot !== "document" && image)
    );
  });
  if (invalid)
    return `${invalid.name}: ${slot === "ccc" || slot === "poa" || slot === "document" ? "PDF files only." : "Use PDF, JPEG, PNG or WebP files."}`;
  return null;
}

/** Only authenticated same-origin AvowPrint routes may be embedded or opened. */
export function privateAssetURL(asset: Pick<AvowAsset, "url">): string | null {
  try {
    const origin =
      typeof window === "undefined"
        ? "https://avowprint.invalid"
        : window.location.origin;
    const url = new URL(asset.url, origin);
    if (
      url.origin !== origin ||
      !/^\/api\/avowprint\/artifacts\/[A-Za-z0-9_-]+$/.test(url.pathname) ||
      url.search ||
      url.hash
    )
      return null;
    return url.pathname;
  } catch {
    return null;
  }
}

function fileSize(size: number) {
  return size >= MB
    ? `${(size / MB).toFixed(1)} MB`
    : `${Math.max(1, Math.ceil(size / 1024))} KB`;
}

function AssetSource({
  asset,
  selected,
  disabled,
  selectionDisabled = disabled,
  onToggle,
}: {
  asset: AvowAsset;
  selected: boolean;
  disabled: boolean;
  selectionDisabled?: boolean;
  onToggle: () => void;
}) {
  const url = privateAssetURL(asset);
  return (
    <li className="min-w-0 rounded-lg border border-slate-200 bg-white p-3">
      <div className="flex min-w-0 items-start gap-3">
        {selected && imageTypes.includes(asset.mimeType) && url && (
          <img
            src={url}
            alt={`Selected ${slotLabels[asset.slot]} source: ${asset.filename}`}
            loading="lazy"
            className="h-16 w-20 shrink-0 rounded border border-slate-200 bg-white object-contain"
          />
        )}
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-medium text-slate-800">
            {asset.filename}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {asset.pages} {asset.pages === 1 ? "page" : "pages"} ·{" "}
            {fileSize(asset.size)}
          </p>
          <p className="mt-1 break-all font-mono text-[11px] text-slate-500">
            Source ID: {asset.id}
          </p>
          {!url && (
            <p className="mt-1 text-xs text-rose-700">
              Private source link unavailable. Selection is unchanged.
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {url && (
              <a
                href={disabled ? undefined : url}
                target="_blank"
                rel="noopener noreferrer"
                aria-disabled={disabled}
                tabIndex={disabled ? -1 : undefined}
                className={buttonClass}
                aria-label={`Open ${asset.filename} in a new tab`}
              >
                Open {asset.mimeType === "application/pdf" ? "PDF" : "image"}
              </a>
            )}
            <button
              type="button"
              disabled={selectionDisabled}
              onClick={onToggle}
              className={buttonClass}
              aria-label={`${selected ? "Remove" : "Select"} ${asset.filename} ${selected ? "from packet" : "for packet"}`}
            >
              {selected ? "Remove from packet" : "Select original"}
            </button>
          </div>
        </div>
      </div>
    </li>
  );
}

function UploadZone({
  slot,
  assets,
  selectedIds,
  unavailable,
  note,
  disabled,
  uploading,
  error,
  onUpload,
  onSelect,
  onUnavailable,
  onNote,
}: {
  slot: UploadSlot;
  assets: AvowAsset[];
  selectedIds: string[];
  unavailable?: boolean;
  note?: string;
  disabled: boolean;
  uploading: boolean;
  error?: string;
  onUpload: (files: File[]) => void;
  onSelect: (ids: string[]) => void;
  onUnavailable?: (checked: boolean) => void;
  onNote?: (note: string) => void;
}) {
  const id = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const sources = assets.filter(asset => asset.slot === slot);
  const selected = selectedIds.map(assetId =>
    sources.find(asset => asset.id === assetId)
  );
  const retained = sources.filter(asset => !selectedIds.includes(asset.id));
  const pdfOnly = slot === "ccc" || slot === "poa";
  const select = (ids: string[]) => {
    if (!disabled) onSelect(ids);
  };
  return (
    <section
      aria-label={`${slotLabels[slot]} upload`}
      data-tl-control={`upload.${slot}`}
      tabIndex={-1}
      className="min-w-0 rounded-xl border border-slate-200 bg-white p-4"
    >
      <h3 className="text-sm font-semibold text-slate-800">
        {slotLabels[slot]}
      </h3>
      <div
        data-upload-slot={slot}
        aria-disabled={disabled}
        onDragOver={event => {
          event.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={event => {
          event.preventDefault();
          setDragging(false);
          if (!disabled) onUpload(Array.from(event.dataTransfer.files));
        }}
        className={`mt-3 min-w-0 rounded-lg border-2 border-dashed p-4 ${dragging && !disabled ? "border-teal-500 bg-teal-50" : "border-slate-300 bg-slate-50/50"} ${disabled ? "opacity-60" : ""}`}
      >
        <label
          htmlFor={`${id}-files`}
          className="block text-sm font-medium text-slate-700"
        >
          {selectedIds.length
            ? "Replace selected files"
            : "Choose files or drag them here"}
        </label>
        <p
          id={`${id}-help`}
          className="mt-1 text-xs leading-relaxed text-slate-600"
        >
          {pdfOnly
            ? slot === "ccc"
              ? "PDF only; multiple PDFs and multi-page valuations are supported."
              : "One approved state POA PDF, one US Letter page."
            : "PDF, JPEG, PNG or WebP; include front and back where needed."}{" "}
          50 MB per file; 100 MB and 20 files per request. Uploading replaces
          this slot’s selection, not its retained originals.
        </p>
        <input
          ref={fileRef}
          id={`${id}-files`}
          type="file"
          name={`upload.${slot}.files`}
          accept={
            pdfOnly
              ? ".pdf,application/pdf"
              : ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
          }
          multiple={slot !== "poa"}
          disabled={disabled}
          aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`}
          onChange={event => {
            const files = Array.from(event.target.files || []);
            event.target.value = "";
            if (!disabled && files.length) onUpload(files);
          }}
          className="mt-3 block w-full min-w-0 text-xs text-slate-700 file:mr-2 file:rounded-md file:border file:border-slate-300 file:bg-white file:px-3 file:py-2 file:font-medium file:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 disabled:cursor-not-allowed"
        />
        {selectedIds.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={() => fileRef.current?.click()}
              className={buttonClass}
            >
              Replace files
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => select([])}
              className={buttonClass}
            >
              Remove selection
            </button>
          </div>
        )}
      </div>
      {uploading && (
        <p role="status" className="mt-3 text-sm text-teal-700">
          Saving sources and replacing selected files…
        </p>
      )}
      {error && (
        <p
          id={`${id}-error`}
          role="alert"
          className="mt-3 break-words text-sm text-rose-700"
        >
          {error}
        </p>
      )}
      <p className="mt-3 text-xs font-medium text-slate-600">
        Selected for packet: {selectedIds.length}{" "}
        {selectedIds.length === 1 ? "file" : "files"}
      </p>
      {selectedIds.length > 0 && (
        <ul className="mt-2 space-y-2">
          {selectedIds.map((assetId, index) =>
            selected[index] ? (
              <AssetSource
                key={assetId}
                asset={selected[index]!}
                selected
                disabled={disabled}
                onToggle={() =>
                  select(selectedIds.filter(item => item !== assetId))
                }
              />
            ) : (
              <li
                key={assetId}
                className="break-all rounded-lg border border-rose-200 p-3 text-xs text-rose-700"
              >
                Selected source {assetId} is unavailable in this record.{" "}
                <button
                  type="button"
                  disabled={disabled}
                  className={buttonClass}
                  onClick={() =>
                    select(selectedIds.filter(item => item !== assetId))
                  }
                >
                  Remove missing selection
                </button>
              </li>
            )
          )}
        </ul>
      )}
      {onUnavailable && (
        <div className="mt-4 border-t border-slate-200 pt-3">
          <label
            htmlFor={`${id}-unavailable`}
            className="flex items-start gap-2 text-sm text-slate-700"
          >
            <input
              id={`${id}-unavailable`}
              type="checkbox"
              checked={!!unavailable}
              disabled={disabled}
              onChange={event => onUnavailable(event.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-teal-600 focus-visible:ring-2 focus-visible:ring-teal-500"
            />
            Not available — document the missing source
          </label>
          {unavailable && (
            <label
              htmlFor={`${id}-note`}
              className="mt-3 block text-xs font-medium text-slate-700"
            >
              Unavailable note (required; prints on a placeholder page)
              <textarea
                id={`${id}-note`}
                rows={2}
                maxLength={1000}
                value={note || ""}
                required
                disabled={disabled}
                onChange={event => onNote?.(event.target.value)}
                aria-invalid={!note?.trim()}
                className={inputClass}
              />
            </label>
          )}
          {unavailable && !note?.trim() && (
            <p className="mt-2 text-xs text-amber-800">
              Enter a reviewed note before generating.
            </p>
          )}
        </div>
      )}
      <details className="mt-4 min-w-0 border-t border-slate-200 pt-3">
        <summary className="cursor-pointer rounded text-xs font-medium text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
          Retained originals ({sources.length})
        </summary>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">
          Removing or replacing a selection never deletes its source. Select an
          original to reuse it; selection clears the unavailable note.
        </p>
        {retained.length ? (
          <ul className="mt-3 space-y-2">
            {retained.map(asset => (
              <AssetSource
                key={asset.id}
                asset={asset}
                selected={false}
                disabled={
                  disabled || (slot !== "poa" && selectedIds.length >= 20)
                }
                onToggle={() =>
                  select(
                    slot === "poa" ? [asset.id] : [...selectedIds, asset.id]
                  )
                }
              />
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-xs text-slate-500">
            {sources.length
              ? "All retained originals are currently selected above."
              : "No source files retained yet."}
          </p>
        )}
      </details>
    </section>
  );
}

/** Recipient guidance and a single real source; no draft migration or optimistic source IDs. */
function TitleReturnSection({
  value,
  assets,
  selectedIds,
  busy,
  uploading,
  error,
  onChange,
  onSelect,
  onUpload,
}: {
  value: TLDraft;
  assets: AvowAsset[];
  selectedIds: string[];
  busy: boolean;
  uploading: boolean;
  error?: string;
  onChange: (enabled: boolean) => void;
  onSelect: (ids: string[]) => void;
  onUpload: (files: File[]) => void;
}) {
  const id = useId();
  const [dragging, setDragging] = useState(false);
  const applicable = value.variant === "1";
  const enabled = applicable && value.titleReturnInstructions === true;
  const uploadDisabled = busy || !enabled;
  const sources = assets.filter(asset => asset.slot === "document");
  const retained = sources.filter(asset => !selectedIds.includes(asset.id));
  const selected = selectedIds.map(assetId =>
    sources.find(asset => asset.id === assetId)
  );
  return (
    <section
      data-tl-title-return
      aria-label="Title return & shipping label"
      data-tl-control="upload.document"
      tabIndex={-1}
      aria-labelledby={`${id}-heading`}
      className="mt-5 min-w-0 rounded-xl border border-teal-200 bg-teal-50/20 p-4"
    >
      <h3 id={`${id}-heading`} className="text-sm font-semibold text-slate-800">
        Title return & shipping label
      </h3>
      <label
        htmlFor={`${id}-enabled`}
        className="mt-3 flex items-start gap-3 text-sm font-medium text-slate-800"
      >
        <input
          id={`${id}-enabled`}
          name="titleReturnInstructions"
          type="checkbox"
          checked={value.titleReturnInstructions === true}
          disabled={busy || !applicable}
          aria-describedby={`${id}-help`}
          onChange={event => onChange(event.target.checked)}
          className="mt-0.5 size-4 shrink-0 accent-teal-600 focus-visible:ring-2 focus-visible:ring-teal-500"
        />
        Add recipient title-return instructions (Whip takes the vehicle only)
      </label>
      <div
        id={`${id}-help`}
        className="mt-2 space-y-2 text-xs leading-relaxed text-slate-600"
      >
        {applicable ? (
          <>
            <p>
              When enabled, the recipient page explains where and how to sign
              the original title: follow the printed seller / owner signature
              labels, include required co-owner signatures, and leave buyer,
              dealer and lien areas untouched. If the title is unclear, contact
              the claim handler before signing.
            </p>
            <p>
              A shipping label is described as enclosed only when an actual
              selected PDF is verified and appended by the server. No return
              address, tracking, postage or deadline is guessed.
            </p>
            {value.titleReturnInstructions === undefined && (
              <p>
                This saved draft has no title-return option enabled. Enable it
                explicitly to add the recipient page.
              </p>
            )}
            {!enabled && (
              <p>
                Instructions are off. Existing manual document wording is
                unchanged.
              </p>
            )}
          </>
        ) : (
          <p>
            Not applicable to this settlement variant. Variants 2–4 do not add a
            title-return page or shipping label. Saved options, sources and
            manual wording are retained, not changed automatically.
          </p>
        )}
      </div>
      {selectedIds.length > 0 && !enabled && (
        <p role="alert" className="mt-3 break-words text-sm text-rose-700">
          Generation is blocked:{" "}
          {applicable
            ? "enable title-return instructions or remove the selected shipping label."
            : "choose variant 1 with title-return instructions enabled, or remove the selected shipping label."}{" "}
          The retained original will not be deleted.
        </p>
      )}
      {enabled && selectedIds.length === 0 && (
        <p role="status" className="mt-3 text-sm text-amber-900">
          No shipping label selected. Preview is allowed; the recipient page
          will say no label is enclosed and direct the owner to contact the
          claim handler for return arrangements.
        </p>
      )}
      {selectedIds.length > 1 && (
        <p role="alert" className="mt-3 break-words text-sm text-rose-700">
          Select only one shipping-label PDF before generating. Remove the extra
          selections; originals are retained.
        </p>
      )}
      {selected.some(source => source && !isShippingLabelPDF(source)) && (
        <p role="alert" className="mt-3 break-words text-sm text-rose-700">
          The selected shipping label is not a valid PDF. Remove it or replace
          it with one actual PDF before generating.
        </p>
      )}
      <div
        data-upload-slot="document"
        aria-disabled={uploadDisabled}
        onDragOver={event => {
          event.preventDefault();
          if (!uploadDisabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={event => {
          event.preventDefault();
          setDragging(false);
          if (!uploadDisabled) onUpload(Array.from(event.dataTransfer.files));
        }}
        className={`mt-3 min-w-0 rounded-lg border-2 border-dashed p-4 ${dragging && !uploadDisabled ? "border-teal-500 bg-teal-50" : "border-slate-300 bg-white"} ${uploadDisabled ? "opacity-60" : ""}`}
      >
        <label
          htmlFor={`${id}-files`}
          className="block text-sm font-medium text-slate-700"
        >
          Shipping label PDF — browse or drop one file
        </label>
        <p
          id={`${id}-upload-help`}
          className="mt-1 text-xs leading-relaxed text-slate-600"
        >
          One PDF, up to 50 MB. Uploading replaces only the shipping-label
          selection; all original sources remain available. Selection is
          confirmed by the saved record, never inferred from a filename.
        </p>
        <input
          id={`${id}-files`}
          name="shippingLabel"
          type="file"
          accept=".pdf,application/pdf"
          disabled={uploadDisabled}
          aria-describedby={`${id}-upload-help${error ? ` ${id}-error` : ""}`}
          onChange={event => {
            const files = Array.from(event.target.files || []);
            event.target.value = "";
            if (!uploadDisabled && files.length) onUpload(files);
          }}
          className="mt-3 block w-full min-w-0 text-xs text-slate-700 file:mr-2 file:rounded-md file:border file:border-slate-300 file:bg-white file:px-3 file:py-2 file:font-medium file:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 disabled:cursor-not-allowed"
        />
      </div>
      {uploading && (
        <p role="status" className="mt-3 text-sm text-teal-700">
          Saving shipping label… Selection will update from the saved record.
        </p>
      )}
      {error && (
        <p
          id={`${id}-error`}
          role="alert"
          className="mt-3 break-words text-sm text-rose-700"
        >
          {error}
        </p>
      )}
      <p className="mt-3 text-xs font-medium text-slate-600">
        Selected shipping label: {selectedIds.length}{" "}
        {selectedIds.length === 1 ? "file" : "files"}
      </p>
      {selectedIds.length > 0 && (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => onSelect([])}
            className={`${buttonClass} mt-2`}
          >
            Remove shipping label selection
          </button>
          <ul className="mt-2 space-y-2">
            {selectedIds.map((assetId, index) =>
              selected[index] ? (
                <AssetSource
                  key={`${assetId}-${index}`}
                  asset={selected[index]!}
                  selected
                  disabled={busy}
                  onToggle={() =>
                    onSelect(selectedIds.filter(item => item !== assetId))
                  }
                />
              ) : (
                <li
                  key={`${assetId}-${index}`}
                  className="min-w-0 break-all rounded-lg border border-rose-200 p-3 text-xs text-rose-700"
                >
                  Selected shipping-label source {assetId} is missing or in a
                  mismatched slot.
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      onSelect(selectedIds.filter(item => item !== assetId))
                    }
                    className={`${buttonClass} mt-2`}
                  >
                    Remove missing selection
                  </button>
                </li>
              )
            )}
          </ul>
        </>
      )}
      <details className="mt-4 min-w-0 border-t border-slate-200 pt-3">
        <summary className="cursor-pointer rounded text-xs font-medium text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
          Retained shipping-label originals ({sources.length})
        </summary>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">
          Select one original PDF to replace the shipping-label selection.
          Removing a selection never deletes its source.
        </p>
        {retained.length ? (
          <ul className="mt-3 space-y-2">
            {retained.map(source => (
              <li key={source.id} className="min-w-0">
                <ul>
                  <AssetSource
                    asset={source}
                    selected={false}
                    disabled={busy}
                    selectionDisabled={
                      uploadDisabled || !isShippingLabelPDF(source)
                    }
                    onToggle={() => onSelect([source.id])}
                  />
                </ul>
                {!isShippingLabelPDF(source) && (
                  <p className="mt-1 break-words text-xs text-rose-700">
                    Not a valid shipping-label PDF; upload one PDF instead.
                  </p>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-xs text-slate-500">
            {sources.length
              ? "All retained originals are selected above."
              : "No shipping-label originals retained yet."}
          </p>
        )}
      </details>
    </section>
  );
}

function isShippingLabelPDF(asset: AvowAsset): boolean {
  return (
    asset.slot === "document" &&
    asset.mimeType === "application/pdf" &&
    asset.pages > 0 &&
    Number.isInteger(asset.pages) &&
    asset.size > 0 &&
    asset.size <= 50 * MB
  );
}

/** A controlled editor only: persistence, source identity, generation and navigation belong to its parent. */
export function TLPacketForm({
  value,
  onChange,
  assets,
  attachments,
  onAttachmentsChange,
  onUpload,
  disabled = false,
  prefill,
  verifiedHandlerCopyEmail,
  senderCopyEmail,
  copyMetadataPending = false,
}: TLPacketFormProps) {
  const id = useId();
  const formRef = useRef<HTMLDivElement>(null);
  const uploadLock = useRef(false);
  const [uploading, setUploading] = useState<UploadSlot | null>(null);
  const [uploadErrors, setUploadErrors] = useState<
    Partial<Record<UploadSlot, string>>
  >({});
  // The persisted contract stores unavailable notes, not a boolean. Keep an empty,
  // newly checked flag locally so the user can enter its required note without a sentinel value.
  const [emptyUnavailable, setEmptyUnavailable] = useState<
    Partial<Record<PacketSlot, boolean>>
  >({});
  const busy = disabled || uploading !== null;
  const poaRequired = isTLPoaRequired(value);
  const maryland = resolveTLPoaMode(value) === "maryland";
  const selectedState = normalizeTLPacketState(value.claimState);
  const selectedHandler = normalizeTLLetterHandler(value.handlerName);
  const hasCoOwner = hasTLCoOwner(value);
  const isUnavailable = (slot: PacketSlot) =>
    !!value.unavailable[slot] ||
    (!!emptyUnavailable[slot] && !attachments[slot].length);
  const change = (patch: Partial<TLDraft>) => {
    if (!busy) onChange({ ...value, ...patch });
  };
  const useMarylandPoa = () => {
    if (busy || !poaRequired || selectedState !== "MD") return;
    change({ poaMode: "maryland", ...MD_FORM });
  };
  const updateNote = (slot: PacketSlot, note: string) =>
    change({ unavailable: { ...value.unavailable, [slot]: note } });
  const selectSources = (slot: UploadSlot, ids: string[]) => {
    if (busy) return;
    if (slot === "poa" && !poaRequired) return;
    if (
      slot === "document" &&
      ids.length &&
      (value.variant !== "1" || value.titleReturnInstructions !== true)
    )
      return;
    if (slot !== "poa" && slot !== "document" && ids.length) {
      setEmptyUnavailable(flags => ({ ...flags, [slot]: false }));
      if (value.unavailable[slot])
        onChange({
          ...value,
          unavailable: { ...value.unavailable, [slot]: "" },
        });
    }
    onAttachmentsChange({ ...attachments, [slot]: ids });
  };
  const unavailable = (slot: PacketSlot, checked: boolean) => {
    if (busy) return;
    setEmptyUnavailable(flags => ({ ...flags, [slot]: checked }));
    if (checked) onAttachmentsChange({ ...attachments, [slot]: [] });
    if (value.unavailable[slot])
      onChange({ ...value, unavailable: { ...value.unavailable, [slot]: "" } });
  };
  const upload = async (slot: UploadSlot, files: File[]) => {
    if (disabled || uploadLock.current) return;
    if (slot === "poa" && !poaRequired) return;
    if (
      slot === "document" &&
      (value.variant !== "1" || value.titleReturnInstructions !== true)
    )
      return;
    const error = validateTLUpload(slot, files);
    setUploadErrors(errors => ({ ...errors, [slot]: error || undefined }));
    if (error) return;
    uploadLock.current = true;
    setUploading(slot);
    try {
      // onUpload saves the latest parent draft before upload; server atomically
      // replaces only this slot and clears its unavailable note on success.
      // Do not optimistically clear the persisted note: failed uploads must retain it.
      await onUpload(slot, files);
      if (slot !== "poa" && slot !== "document")
        setEmptyUnavailable(flags => ({ ...flags, [slot]: false }));
    } catch (error) {
      setUploadErrors(errors => ({
        ...errors,
        [slot]:
          error instanceof Error
            ? error.message
            : "Upload failed. Sources and selection are unchanged; try again.",
      }));
    } finally {
      uploadLock.current = false;
      setUploading(null);
    }
  };

  let amounts: ReturnType<typeof calculateTL> | null = null;
  let amountError = "";
  try {
    amounts = calculateTL(value);
  } catch (error) {
    amountError = (error as Error).message;
  }
  let defaults: TLContent | null = null;
  let contentError = "";
  try {
    defaults = buildTLContent({ ...value, edits: {} });
  } catch (error) {
    contentError = (error as Error).message;
  }
  const errors = tlPacketPreparationIssues(value, attachments, assets);

  const field = (
    key: TextKey,
    label: string,
    options: {
      type?: "text" | "date" | "email";
      inputMode?: "decimal" | "numeric";
      required?: boolean;
      help?: string;
      maxLength?: number;
    } = {}
  ) => (
    <label
      key={key}
      htmlFor={`${id}-${key}`}
      className="block min-w-0 text-xs font-medium text-slate-700"
    >
      {label}
      {options.required && <span className="text-slate-500"> *</span>}
      <input
        id={`${id}-${key}`}
        name={key}
        type={options.type || "text"}
        inputMode={options.inputMode}
        value={value[key] ?? ""}
        disabled={busy}
        required={options.required}
        aria-invalid={errors.some(error => tlPacketIssueTarget(error) === key)}
        maxLength={
          options.maxLength ||
          (key === "claimantEmail" || key === "coOwnerEmail" ? 320 : 1000)
        }
        onChange={event => change({ [key]: event.target.value })}
        aria-describedby={options.help ? `${id}-${key}-help` : undefined}
        className={inputClass}
      />
      {options.help && (
        <span
          id={`${id}-${key}-help`}
          className="mt-1.5 block text-xs font-normal leading-relaxed text-slate-500"
        >
          {options.help}
        </span>
      )}
    </label>
  );
  const wording = (key: TLEditableKey) => {
    const edited = Object.prototype.hasOwnProperty.call(value.edits, key);
    return (
      <div key={key} className="min-w-0 border-t border-slate-200 pt-4">
        <label
          htmlFor={`${id}-${key}`}
          className="text-sm font-medium text-slate-700"
        >
          {wordingLabels[key]}
        </label>
        <p
          className={`mt-1 text-xs ${edited ? "text-violet-700" : "text-slate-500"}`}
        >
          {edited
            ? "Explicit wording override — does not update automatically with claim data."
            : "Built source-defined default — follows the current claim fields."}
        </p>
        <textarea
          id={`${id}-${key}`}
          name={`edits.${key}`}
          aria-invalid={errors.some(
            error => tlPacketIssueTarget(error) === `edits.${key}`
          )}
          rows={key.startsWith("release") ? 7 : 5}
          maxLength={12000}
          disabled={busy || (!defaults && !edited)}
          value={edited ? value.edits[key] : defaults?.[key] || ""}
          onChange={event => {
            const edits = { ...value.edits };
            if (defaults && event.target.value === defaults[key])
              delete edits[key];
            else edits[key] = event.target.value;
            change({ edits });
          }}
          className={`${inputClass} leading-relaxed`}
        />
        {edited && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                const edits = { ...value.edits };
                delete edits[key];
                change({ edits });
              }}
              className={`${buttonClass} mt-2`}
            >
              Reset this paragraph
            </button>
            <details className="mt-2">
              <summary className="cursor-pointer rounded text-xs text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500">
                Current built default
              </summary>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-600">
                {defaults?.[key] ||
                  "Complete valid amounts and dates to build this default."}
              </p>
            </details>
          </>
        )}
      </div>
    );
  };

  return (
    <div
      ref={formRef}
      aria-label="Total loss packet form"
      aria-busy={busy}
      className="min-w-0 space-y-4 text-slate-800"
    >
      <section
        className={sectionClass}
        aria-labelledby={`${id}-sources-heading`}
      >
        <div className="mb-4 flex items-start gap-3">
          <span
            aria-hidden="true"
            className="rounded-lg bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-700"
          >
            01
          </span>
          <div>
            <h2
              id={`${id}-sources-heading`}
              className="text-base font-semibold"
            >
              Packet source documents
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Order: letter → release{poaRequired ? " → POA" : ""} → CCC →
              driver’s license → registration → title
              {value.variant === "1" && value.titleReturnInstructions === true
                ? " → title-return instructions → selected shipping-label PDF (if provided)."
                : "."}{" "}
              Four independent source zones; nothing is inferred from filenames.
            </p>
          </div>
        </div>
        <p className="mb-4 text-sm leading-relaxed text-slate-600">
          Collect all packet sources first, then read the CCC report and review
          the packet details. If a source is truly unavailable, enter its
          reviewed missing-source note. Manual editing remains available.
        </p>
        <div className="mb-4">
          <label
            htmlFor={`${id}-claimState`}
            className="block text-xs font-medium text-slate-700"
          >
            Claim state / release governing law *
            <select
              id={`${id}-claimState`}
              name="claimState"
              required
              disabled={busy}
              value={selectedState ?? value.claimState}
              aria-invalid={errors.some(
                error => tlPacketIssueTarget(error) === "claimState"
              )}
              aria-describedby={`${id}-claimState-help`}
              onChange={event =>
                change(tlPacketStatePatch(event.target.value as TLPacketState))
              }
              className={inputClass}
            >
              {!selectedState && (
                <option value={value.claimState}>
                  {value.claimState
                    ? `Saved unsupported state: ${value.claimState} — select a state`
                    : "Select a state"}
                </option>
              )}
              {tlPacketStates.map(([code, name]) => (
                <option key={code} value={code}>
                  {name} ({code})
                </option>
              ))}
            </select>
          </label>
          <p
            id={`${id}-claimState-help`}
            className="mt-2 text-xs text-slate-600"
          >
            Selected state drives release governing law and the state POA choice
            for variant 1: authentic Maryland form for MD; an approved uploaded
            form for other states. Owner mailing addresses, reviewed tax and DMV
            values are unchanged. Literal wording overrides need separate
            review.
          </p>
        </div>
        <fieldset
          disabled={busy}
          aria-label="Packet attachment uploads"
          aria-busy={uploading !== null}
          className="grid min-w-0 gap-4 xl:grid-cols-2"
        >
          {packetSlots.map(slot => (
            <UploadZone
              key={slot}
              slot={slot}
              assets={assets}
              selectedIds={attachments[slot]}
              unavailable={isUnavailable(slot)}
              note={value.unavailable[slot]}
              disabled={busy}
              uploading={uploading === slot}
              error={uploadErrors[slot]}
              onUpload={files => void upload(slot, files)}
              onSelect={ids => selectSources(slot, ids)}
              onUnavailable={checked => unavailable(slot, checked)}
              onNote={note => updateNote(slot, note)}
            />
          ))}
        </fieldset>
        {poaRequired && (
          <div
            className="mt-5 border-t border-slate-200 pt-4"
            data-tl-control="poaMode"
            tabIndex={-1}
          >
            <h3 className="text-sm font-semibold text-slate-800">
              Power of attorney source · Whip takes the vehicle
            </h3>
            <label
              htmlFor={`${id}-differentPoa`}
              className="mt-3 flex items-start gap-3 text-sm font-semibold text-slate-800"
            >
              <input
                id={`${id}-differentPoa`}
                name="differentPoa"
                type="checkbox"
                checked={!maryland}
                disabled={busy || selectedState !== "MD"}
                onChange={event =>
                  event.target.checked
                    ? change({ poaMode: "uploaded" })
                    : useMarylandPoa()
                }
                aria-describedby={`${id}-poa-help`}
                className="mt-0.5 size-5 shrink-0 accent-teal-600 focus-visible:ring-2 focus-visible:ring-teal-500"
              />
              Use a different POA (upload required)
            </label>
            <p
              id={`${id}-poa-help`}
              className="mt-2 text-xs leading-relaxed text-slate-600"
            >
              Maryland uses the supplied authentic VR-470; other states require
              an actual approved uploaded POA. No state form is fabricated or
              relabeled.
              {value.poaMode === undefined &&
                " This saved draft retains its original state-based POA choice until you explicitly select a state or form."}
            </p>
            {selectedState !== "MD" && maryland && (
              <button
                type="button"
                disabled={busy || !selectedState}
                className={`${buttonClass} mt-3`}
                onClick={() =>
                  selectedState && change(tlPacketStatePatch(selectedState))
                }
              >
                Apply selected-state POA choice
              </button>
            )}
            {maryland && attachments.poa.length > 0 && (
              <button
                type="button"
                disabled={busy}
                className={`${buttonClass} mt-3`}
                onClick={() => selectSources("poa", [])}
              >
                Remove uploaded POA selection — keep originals
              </button>
            )}
            {maryland ? (
              <div className="mt-4 rounded-lg border border-violet-100 bg-violet-50/40 p-4 text-sm leading-relaxed text-slate-700">
                <p className="font-semibold text-violet-800">
                  Supplied authentic Maryland Restricted Power of Attorney ·
                  VR-470 (12-25)
                </p>
                <p className="mt-2">
                  Uses the state’s original form artwork, not a redrawn or
                  relabeled form. Fixed and not editable: Titling; Whip Inc -
                  Samantha Stone; Whip Inc.; Samantha Stone; Title Clerk; 14670
                  Southlawn Lane, Rockville, MD 20850.
                </p>
                <p className="mt-2">
                  Title clerk representative signature, execution capacity and
                  date remain blank for completion. Owner / co-owner signature
                  and date remain blank for signing. Electronic-title
                  identity-proofing requirements are not satisfied merely by an
                  email link.
                </p>
                {(value.poaMode === undefined ||
                  attachments.poa.length > 0 ||
                  value.poaFormName !== MD_FORM.poaFormName ||
                  value.poaFormNumber !== MD_FORM.poaFormNumber) && (
                  <button
                    type="button"
                    disabled={busy || selectedState !== "MD"}
                    onClick={useMarylandPoa}
                    className={`${buttonClass} mt-3`}
                  >
                    Use supplied Maryland form
                  </button>
                )}
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm leading-relaxed text-amber-900">
                  A different POA requires an actual approved form upload and
                  its correct form name / number. The Maryland VR-470 must never
                  be relabeled. Uploading is not legal approval; verify the form
                  before use. Its fields are not guessed or auto-filled: place
                  appropriate signing/text fields later in the PDF editor.
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  {field("poaFormName", "Approved state POA form name", {
                    required: true,
                  })}
                  {field(
                    "poaFormNumber",
                    "Approved state POA form number / revision",
                    { required: true }
                  )}
                </div>
                <UploadZone
                  slot="poa"
                  assets={assets}
                  selectedIds={attachments.poa}
                  disabled={busy}
                  uploading={uploading === "poa"}
                  error={uploadErrors.poa}
                  onUpload={files => void upload("poa", files)}
                  onSelect={ids => selectSources("poa", ids)}
                />
              </div>
            )}
          </div>
        )}
        <TitleReturnSection
          value={value}
          assets={assets}
          selectedIds={attachments.document}
          busy={busy}
          uploading={uploading === "document"}
          error={uploadErrors.document}
          onChange={titleReturnInstructions =>
            change({ titleReturnInstructions })
          }
          onSelect={ids => selectSources("document", ids)}
          onUpload={files => void upload("document", files)}
        />
      </section>

      {prefill}

      <section className={sectionClass} aria-labelledby={`${id}-claim-heading`}>
        <div className="mb-4 flex items-start gap-3">
          <span
            aria-hidden="true"
            className="rounded-lg bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-700"
          >
            03
          </span>
          <div>
            <p className="text-xs font-medium text-teal-700">Packet details</p>
            <h2 id={`${id}-claim-heading`} className="text-base font-semibold">
              Claim & claimant
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Enter each merge field once. The full claim number is retained in
              the packet filename.
            </p>
          </div>
        </div>
        <label
          htmlFor={`${id}-variant`}
          className="block text-xs font-medium text-slate-700"
        >
          Settlement variant
          <select
            id={`${id}-variant`}
            name="variant"
            value={value.variant}
            disabled={busy}
            onChange={event =>
              change({ variant: event.target.value as TLDraft["variant"] })
            }
            className={inputClass}
          >
            {Object.entries(variantLabels).map(([variant, label]) => (
              <option key={variant} value={variant}>
                {variant}. {label}
              </option>
            ))}
          </select>
        </label>
        <div className="mt-4 grid min-w-0 gap-4 sm:grid-cols-2">
          {field("claimNumber", "Full claim number", { required: true })}
          {field("letterDate", "Letter date", { type: "date", required: true })}
          {field("dateOfLoss", "Date of loss", {
            type: "date",
            required: true,
          })}
          {field("claimantName", "Claimant full legal name", {
            required: true,
            help: poaRequired
              ? "Use the name shown on the title and license; also used as POA owner."
              : "Use the legal name shown on the title and license.",
          })}
          {field("claimantEmail", "Claimant email", { type: "email" })}
          {field("salutation", "Salutation name", {
            required: true,
            help: "For example, Ms. Sample. “Dear” and the colon are supplied by the letter.",
          })}
          {field("vehicle", "Vehicle — year, make, model, trim", {
            required: true,
          })}
          {field("vin", "VIN", { required: true, maxLength: 17 })}
        </div>
        <fieldset className="mt-5 min-w-0 border-t border-slate-200 pt-4">
          <legend className="px-1 text-sm font-semibold text-slate-700">
            Claimant mailing{poaRequired ? " / POA owner address" : " address"}
          </legend>
          <div className="grid min-w-0 gap-4 sm:grid-cols-2">
            {field("street", "Street address", { required: true })}
            {field("city", "City", { required: true })}
            {field("state", "Mailing state", { required: true })}
            {field("zip", "ZIP code", { required: true })}
          </div>
        </fieldset>
        <fieldset className="mt-5 min-w-0 rounded-xl border-2 border-teal-200 bg-teal-50/40 p-4">
          <legend className="px-1 text-sm font-semibold text-teal-900">
            Vehicle co-owner
          </legend>
          <label
            htmlFor={`${id}-hasCoOwner`}
            className="flex items-start gap-3 text-sm font-semibold text-slate-800"
          >
            <input
              id={`${id}-hasCoOwner`}
              name="hasCoOwner"
              type="checkbox"
              checked={hasCoOwner}
              disabled={busy}
              onChange={event => change({ hasCoOwner: event.target.checked })}
              aria-describedby={`${id}-coOwner-help`}
              className="mt-0.5 size-5 shrink-0 accent-teal-600 focus-visible:ring-2 focus-visible:ring-teal-500"
            />
            Yes, this vehicle has a co-owner
          </label>
          <p
            id={`${id}-coOwner-help`}
            className="mt-2 text-xs leading-relaxed text-slate-600"
          >
            {hasCoOwner
              ? `Enter the additional owner shown on the title. Both owners must sign the settlement letter, general release${poaRequired ? " and power of attorney" : ""}.`
              : "Saved co-owner information is retained when unchecked, but the co-owner is excluded from this packet and signing request."}{" "}
            Only this draft changes; completed signing requests remain
            unchanged.
          </p>
          {hasCoOwner && (
            <div className="mt-4 space-y-4">
              <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                {field("coOwnerName", "Co-owner full legal name", {
                  required: true,
                })}
                {field("coOwnerEmail", "Co-owner email", {
                  type: "email",
                  required: true,
                })}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  change({
                    coOwnerStreet: value.street,
                    coOwnerCity: value.city,
                    coOwnerState: value.state,
                    coOwnerZip: value.zip,
                  })
                }
                className={buttonClass}
              >
                Use claimant mailing address
              </button>
              <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                {field("coOwnerStreet", "Co-owner street address", {
                  required: true,
                })}
                {field("coOwnerCity", "Co-owner city", { required: true })}
                {field("coOwnerState", "Co-owner mailing state", {
                  required: true,
                })}
                {field("coOwnerZip", "Co-owner ZIP code", { required: true })}
              </div>
            </div>
          )}
        </fieldset>
      </section>

      <section
        className={sectionClass}
        aria-labelledby={`${id}-amount-heading`}
      >
        <div className="mb-4 flex items-start gap-3">
          <div>
            <h2 id={`${id}-amount-heading`} className="text-base font-semibold">
              Settlement calculation
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Exact integer-cent arithmetic; tax is rounded half-up to the cent.
            </p>
          </div>
        </div>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          {field("adjustedValue", "Adjusted CCC market value ($)", {
            required: true,
            inputMode: "decimal",
            help: "Market value only. Do not deduct CCC prior damage a second time.",
          })}
          {field("taxRate", "Reviewed claim-specific tax rate (%)", {
            required: true,
            inputMode: "decimal",
            help: "Enter a reviewed applicable percentage (0–30). No state tax rate is chosen or certified automatically; verify transaction-specific authority and fees.",
          })}
          {value.variant === "2"
            ? field("salvage", "Estimated salvage deduction ($)", {
                required: true,
                inputMode: "decimal",
              })
            : field("dmvFee", "Applicable DMV fee ($)", {
                required: true,
                inputMode: "decimal",
              })}
        </div>
        <div data-tl-control="settlementAdjustments" tabIndex={-1}>
          <TLSettlementAdjustments
            rows={value.settlementAdjustments}
            onChange={settlementAdjustments =>
              change({ settlementAdjustments })
            }
            disabled={busy}
          />
        </div>
        {amounts ? (
          <dl
            aria-label="Exact settlement summary"
            className="mt-5 rounded-lg border border-blue-100 bg-blue-50/30 p-4 text-sm"
          >
            <div className="flex justify-between gap-4 py-1">
              <dt>Adjusted vehicle value</dt>
              <dd className="shrink-0 tabular-nums">
                {tlMoney(amounts.value)}
              </dd>
            </div>
            {value.variant === "2" && (
              <>
                <div className="flex justify-between gap-4 py-1">
                  <dt>Less estimated salvage value</dt>
                  <dd className="shrink-0 tabular-nums">
                    ({tlMoney(amounts.salvage)})
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-1 text-xs text-slate-600">
                  <dt>Taxable value after salvage</dt>
                  <dd className="shrink-0 tabular-nums">
                    {tlMoney(amounts.taxable)}
                  </dd>
                </div>
              </>
            )}
            <div className="flex justify-between gap-4 py-1">
              <dt>Vehicular tax ({amounts.taxRate}%)</dt>
              <dd className="shrink-0 tabular-nums">{tlMoney(amounts.tax)}</dd>
            </div>
            {value.variant !== "2" && (
              <div className="flex justify-between gap-4 py-1">
                <dt>DMV fee</dt>
                <dd className="shrink-0 tabular-nums">
                  {tlMoney(amounts.fee)}
                </dd>
              </div>
            )}
            {amounts.adjustments.map(row => (
              <div key={row.id} className="flex justify-between gap-4 py-1">
                <dt className="break-words">{row.label} (post-tax)</dt>
                <dd className="shrink-0 tabular-nums">
                  {row.type === "addition" ? "+" : "−"}
                  {tlMoney(row.cents)}
                </dd>
              </div>
            ))}
            <div className="mt-2 flex justify-between gap-4 border-t border-blue-200 pt-3 font-semibold text-blue-800">
              <dt>Settlement amount</dt>
              <dd className="shrink-0 tabular-nums">
                {tlMoney(amounts.total)}
              </dd>
            </div>
          </dl>
        ) : (
          <p
            role="status"
            className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
          >
            Calculation needs review: {amountError}
          </p>
        )}
        {value.variant === "2" && (
          <p className="mt-2 text-xs text-slate-500">
            Salvage is deducted before tax. This variant has no DMV fee row; any
            saved DMV fee is not included.
          </p>
        )}
      </section>

      <section
        className={sectionClass}
        aria-labelledby={`${id}-release-heading`}
      >
        <h2 id={`${id}-release-heading`} className="text-base font-semibold">
          Handler & release fields
        </h2>
        <div className="mt-4 grid min-w-0 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor={`${id}-handlerName`}
              className="block text-xs font-medium text-slate-700"
            >
              Letter handler name *
              <select
                id={`${id}-handlerName`}
                name="handlerName"
                required
                disabled={busy}
                value={selectedHandler ?? value.handlerName}
                aria-invalid={!selectedHandler}
                aria-describedby={`${id}-handlerName-help`}
                onChange={event =>
                  change({ handlerName: event.target.value as TLLetterHandler })
                }
                className={inputClass}
              >
                {!selectedHandler && (
                  <option value={value.handlerName}>
                    {value.handlerName
                      ? `Saved handler: ${value.handlerName} — choose an approved handler`
                      : "Select a handler"}
                  </option>
                )}
                {tlLetterHandlers.map(name => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <p
              id={`${id}-handlerName-help`}
              className="mt-2 text-xs text-slate-600"
            >
              Title: Claims Adjuster. The existing Giovanni Cabrera identity is
              displayed as Gioni Cabrera; saved wording is not rewritten on
              opening.
            </p>
            <p className="mt-2 text-xs text-slate-600" role="status">
              {copyMetadataPending
                ? "Checking automatic copy destinations…"
                : verifiedHandlerCopyEmail
                  ? `Handler completion copy: ${verifiedHandlerCopyEmail}.`
                  : "Handler completion copy: verified directory email required before sending; no email is guessed."}
              {senderCopyEmail
                ? ` Requesting account completion copy: ${senderCopyEmail}.`
                : " The requesting account receives the server-resolved completion copy."}
            </p>
          </div>
          {field("operatorName", "Named operator — release only", {
            required: true,
            help: "The member operating the vehicle; never substituted with the handler or claimant.",
          })}
        </div>
        {value.variant === "4" && (
          <div className="mt-4">
            {field(
              "storageFacility",
              "Storage facility name and full address",
              { required: true }
            )}
          </div>
        )}
        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          Claimant name, settlement amount, date of loss, vehicle, VIN and claim
          state carry into the release. Claimant signatures, printed-name and
          signing-date lines stay blank for signing.
        </p>
      </section>

      {poaRequired && (
        <details className={sectionClass}>
          <summary className="cursor-pointer rounded text-base font-semibold text-violet-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500">
            Power of attorney · Whip takes the vehicle
          </summary>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Variant 1 includes a power of attorney on page 3.{" "}
            {maryland
              ? "The Maryland form fills both owners’ details, VIN, vehicle and title information from this draft. Verify these against the title and odometer disclosure."
              : "The uploaded form is preserved as supplied. These draft details do not auto-fill it; place its signing/text fields in the PDF editor."}
          </p>
          <div className="mt-4 grid min-w-0 gap-4 sm:grid-cols-2">
            {field("vehicleMake", "POA vehicle make")}
            {field("modelYear", "POA model year", { inputMode: "numeric" })}
            {field("titleNumber", "POA title number")}
            {field("mileage", "POA odometer mileage — whole miles", {
              inputMode: "numeric",
              help: "No tenths. Check an exception only if supported by the title / disclosure.",
            })}
          </div>
          {maryland && (
            <div className="mt-4 rounded-lg border border-violet-200 bg-violet-50/50 p-3">
              <h3 className="text-sm font-semibold text-violet-900">
                POA representative signing
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                The approved form names Samantha Stone, Title Clerk. Enter her
                signing email to add a separate AvowPrint recipient and the
                representative signature, execution-capacity and date boxes on
                page 3. Owners never sign these boxes.
              </p>
              {field(
                "poaRepresentativeEmail",
                "Maryland POA representative email",
                {
                  type: "email",
                  help: "Use owner names & emails (or Use claimant name & email), then Add suggested TL signature fields. Leave blank only if representative execution will be completed separately; no email is guessed.",
                }
              )}
            </div>
          )}
          <fieldset className="mt-4 space-y-3">
            <legend className="mb-2 text-sm font-medium text-slate-700">
              Odometer exceptions
            </legend>
            {(
              [
                [
                  "notActualMileage",
                  "The odometer reading is not the actual mileage",
                ],
                [
                  "excessMileage",
                  "Mileage is in excess of its mechanical limits",
                ],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                htmlFor={`${id}-${key}`}
                className="flex items-start gap-2 text-sm text-slate-700"
              >
                <input
                  id={`${id}-${key}`}
                  name={key}
                  type="checkbox"
                  checked={value[key]}
                  disabled={busy}
                  onChange={event => change({ [key]: event.target.checked })}
                  className="mt-0.5 size-4 shrink-0 accent-violet-600 focus-visible:ring-2 focus-visible:ring-violet-500"
                />
                {label}
              </label>
            ))}
          </fieldset>
          <p className="mt-4 text-xs leading-relaxed text-slate-500">
            VR-197 and state-specific salvage / branded-title disclosures are
            unresolved source gaps, not fabricated additions to this packet.
          </p>
        </details>
      )}

      <details className={sectionClass} data-tl-control="wording" tabIndex={-1}>
        <summary className="cursor-pointer rounded text-base font-semibold text-violet-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500">
          Review & edit document wording · {Object.keys(value.edits).length}{" "}
          overrides
        </summary>
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm leading-relaxed text-amber-900">
          The letter and release must each fit one page. Long edits may fail the
          renderer’s explicit overflow check; text is not silently clipped or
          shrunk. This editor is not a PDF preview. Review the actual generated
          PDF before use. Overrides are literal wording: changing money,
          vehicle, variant or claim state does not rewrite edited paragraphs.
          Review any retained amounts and terms yourself.
        </div>
        {contentError && (
          <p role="status" className="mt-3 text-sm text-amber-900">
            Complete valid calculation inputs and dates to show built default
            wording: {contentError}
          </p>
        )}
        <button
          type="button"
          disabled={busy || !Object.keys(value.edits).length}
          onClick={() => change({ edits: {} })}
          className={`${buttonClass} mt-4`}
        >
          Reset all wording to built defaults
        </button>
        <h3 className="mb-3 mt-5 text-sm font-semibold text-slate-800">
          Settlement letter paragraphs
        </h3>
        <div className="space-y-4">
          {tlEditableKeys
            .filter(key => !key.startsWith("release"))
            .map(wording)}
        </div>
        <details className="mt-5 border-t border-slate-200 pt-4">
          <summary className="cursor-pointer rounded text-sm font-semibold text-violet-800 focus-visible:ring-2 focus-visible:ring-violet-500">
            General Release · seven full paragraphs
          </summary>
          <div className="mt-4 space-y-4">
            {tlEditableKeys
              .filter(key => key.startsWith("release"))
              .map(wording)}
          </div>
        </details>
      </details>

      <details
        data-tl-control="packetReview"
        tabIndex={-1}
        className="min-w-0 rounded-xl border border-amber-200 bg-amber-50 p-4"
        open={errors.length > 0}
      >
        <summary className="cursor-pointer rounded text-sm font-semibold text-amber-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500">
          {errors.length
            ? `${errors.length} items to review before generation`
            : "Form checks complete — still review the generated PDF"}
        </summary>
        <p className="mt-2 text-xs text-slate-600">
          These checks do not block editing or saving. The parent workspace
          handles generation and displays any authoritative generation error.
        </p>
        {errors.length > 0 && (
          <ul
            aria-label="Packet validation issues"
            className="mt-3 list-disc space-y-1 pl-5 text-xs leading-relaxed text-amber-900"
          >
            {Array.from(new Set(errors)).map(error => (
              <li key={error}>
                <button
                  type="button"
                  data-tl-issue-target={tlPacketIssueTarget(error)}
                  onClick={() =>
                    formRef.current &&
                    focusTLPacketIssue(formRef.current, error)
                  }
                  className="rounded text-left underline decoration-amber-600 underline-offset-2 hover:text-amber-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600"
                >
                  {error}
                </button>
              </li>
            ))}
          </ul>
        )}
      </details>
    </div>
  );
}

export default TLPacketForm;
