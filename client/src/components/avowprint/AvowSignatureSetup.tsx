import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import type { AvowField } from "@shared/avowprint";
import { AVOW_CONSENT } from "@shared/avowprintNative";
import {
  isAvowDrawnSignature,
  parseAvowDrawnSignature,
} from "@shared/avowprintSignature";
import {
  AvowDrawnSignaturePreview,
  AvowSignatureInput,
} from "./AvowSignatureInput";
import { AVOW_TYPED_SIGNATURE_FONT_FAMILY } from "./avowTypedSignature";

export function ownSignatureFields(
  fields: AvowField[],
  recipientId: string
): AvowField[] {
  return fields.filter(
    field => field.recipientId === recipientId && field.type === "signature"
  );
}

export function ownInitialsFields(
  fields: AvowField[],
  recipientId: string
): AvowField[] {
  return fields.filter(
    field => field.recipientId === recipientId && field.type === "initials"
  );
}

export function signatureTemplateError(
  value: string,
  adopted: boolean
): string {
  if (!value.trim()) return "Create a signature before continuing.";
  if (isAvowDrawnSignature(value)) {
    try {
      parseAvowDrawnSignature(value);
    } catch {
      return "Clear and redraw a complete signature, or choose Type signature.";
    }
  } else if (value.length > 256 || /[\u0000-\u001f\u007f-\u009f]/.test(value)) {
    return "Use a typed signature of at most 256 characters without control characters.";
  }
  return adopted
    ? ""
    : "Confirm that you adopt this as your electronic signature.";
}

/** Initials remain plain typed text; optional blank initials are never invented. */
export function initialsTemplateError(
  value: string,
  required: boolean
): string {
  if (
    isAvowDrawnSignature(value) ||
    value.length > 256 ||
    /[\u0000-\u001f\u007f-\u009f]/.test(value)
  )
    return "Use typed initials of at most 256 characters without drawings or control characters.";
  return required && !value.trim()
    ? "Create your initials before continuing; an assigned initials field is required."
    : "";
}

/** Navigation never fills a field, and includes blank optional signatures. */
export function nextOwnSignatureField(
  fields: AvowField[],
  recipientId: string,
  values: Record<string, string | boolean>,
  adopted: Record<string, boolean>,
  currentId: string | null
): AvowField | undefined {
  const signatures = ownSignatureFields(fields, recipientId).sort(
    (a, b) => a.page - b.page || a.y - b.y || a.x - b.x
  );
  const current = signatures.findIndex(field => field.id === currentId);
  const ordered = [
    ...signatures.slice(current + 1),
    ...signatures.slice(0, current + 1),
  ];
  return ordered.find(field => {
    const value = values[field.id];
    return (
      typeof value !== "string" ||
      !!signatureTemplateError(value, adopted[field.id] === true)
    );
  });
}

const control =
  "min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:opacity-50 sm:text-sm";

/** Controlled by the current invitation session; never reads or writes storage. */
export function AvowSignatureSetup({
  signerName,
  documentTitle,
  consentText,
  value,
  initials = "",
  initialsFields = [],
  adopted,
  saved,
  count,
  remaining,
  replacing,
  disabled,
  error,
  onChange,
  onInitialsChange,
  onAdopt,
  onEdit,
  onCertify,
  onApply,
  onApplyInitials,
  onApplyCombined,
  onNext,
}: {
  signerName: string;
  documentTitle: string;
  consentText: string;
  value: string;
  initials?: string;
  initialsFields?: AvowField[];
  adopted: boolean;
  saved: boolean;
  count: number;
  remaining: boolean;
  replacing: number;
  disabled: boolean;
  error: string;
  onChange: (value: string) => void;
  onInitialsChange?: (value: string) => void;
  onAdopt: (adopted: boolean) => void;
  onEdit: () => boolean;
  onCertify: () => boolean;
  onApply: () => boolean;
  onApplyInitials?: () => boolean;
  onApplyCombined?: () => boolean;
  onNext: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const hasSignature = count > 0;
  const hasInitials = initialsFields.length > 0;
  const initialsRequired = initialsFields.some(field => field.required);
  const marks = hasSignature
    ? hasInitials
      ? "signature and initials"
      : "signature"
    : "initials";
  const hasSavedInitials = hasInitials && !!initials.trim();
  useEffect(() => {
    if (disabled) setEditing(false);
  }, [disabled]);
  return (
    <section
      aria-label={
        hasSignature ? "Your signature toolbar" : "Your initials toolbar"
      }
      className="mb-5 w-full rounded-lg border border-blue-200 bg-blue-50/40 px-3 py-2.5 sm:px-4"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_128px] items-center gap-2 sm:flex sm:flex-wrap sm:gap-x-4">
        <div className="min-w-0 flex-1">
          <p role="status" className="text-sm font-semibold text-slate-900">
            {saved
              ? hasSignature
                ? hasSavedInitials
                  ? "Signature and initials certified"
                  : "Signature certified"
                : hasSavedInitials
                  ? "Initials certified"
                  : "Optional initials skipped"
              : hasSignature
                ? "Your signature"
                : "Your initials"}
          </p>
          <p
            className={`${saved ? "hidden sm:block" : ""} text-xs text-slate-600`}
          >
            {saved
              ? hasInitials
                ? "Choose an assigned spot or explicitly apply your saved marks."
                : "Choose a signature spot or apply to all."
              : "Create once for this invitation. Nothing is submitted."}
          </p>
        </div>
        {saved && (
          <div
            data-avow-template-preview
            className="w-32 max-w-full shrink-0 overflow-hidden"
          >
            {hasSignature &&
              (isAvowDrawnSignature(value) ? (
                <AvowDrawnSignaturePreview value={value} />
              ) : (
                <p
                  className="truncate text-2xl"
                  style={{ fontFamily: AVOW_TYPED_SIGNATURE_FONT_FAMILY }}
                  title={value}
                >
                  {value}
                </p>
              ))}
            {hasSavedInitials && (
              <p
                className="truncate text-2xl"
                style={{ fontFamily: AVOW_TYPED_SIGNATURE_FONT_FAMILY }}
                title={initials}
              >
                {initials}
              </p>
            )}
          </div>
        )}
        <Dialog.Root
          open={editing && !disabled}
          onOpenChange={open => {
            if (!open) setEditing(false);
            else if (!disabled && onEdit()) setEditing(true);
          }}
        >
          <Dialog.Trigger asChild>
            <button type="button" className={control} disabled={disabled}>
              {saved
                ? `Change ${marks}`
                : hasSignature
                  ? "Create signature"
                  : "Create initials"}
            </button>
          </Dialog.Trigger>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/40" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xl sm:p-6 [color-scheme:light]">
            <Dialog.Title className="text-lg font-semibold">
              {hasSignature ? "Create your signature" : "Create your initials"}
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-sm text-slate-600">
              <span id="avow-signature-template-hint">
                {hasSignature
                  ? "Draw or type, then certify your signature. No fields are filled yet."
                  : "Type, then certify your initials. No fields are filled yet."}
              </span>
            </Dialog.Description>
            <fieldset disabled={disabled} className="mt-3">
              {hasSignature && (
                <AvowSignatureInput
                  id="avow-signature-template"
                  value={value}
                  onChange={onChange}
                  disabled={disabled}
                  invalid={!!error}
                  describedBy="avow-signature-template-hint"
                />
              )}
              {hasInitials && (
                <div className="mt-4">
                  <label
                    htmlFor="avow-initials-template"
                    className="block text-sm font-semibold"
                  >
                    {hasSignature
                      ? "Create your initials here as well"
                      : "Type your initials"}
                    <span className="ml-1 text-xs font-normal text-slate-500">
                      ({initialsRequired ? "required" : "optional"})
                    </span>
                  </label>
                  <input
                    id="avow-initials-template"
                    type="text"
                    value={initials}
                    onChange={event => onInitialsChange?.(event.target.value)}
                    maxLength={256}
                    autoComplete="off"
                    spellCheck={false}
                    aria-required={initialsRequired}
                    aria-invalid={!!error}
                    aria-describedby="avow-initials-template-hint"
                    className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-3xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
                    style={{ fontFamily: AVOW_TYPED_SIGNATURE_FONT_FAMILY }}
                  />
                  <p
                    id="avow-initials-template-hint"
                    className="mt-2 text-xs text-slate-600"
                  >
                    Typed initials only.{" "}
                    {initialsRequired
                      ? "At least one of your assigned initials fields is required."
                      : "All your initials fields are optional; leave this blank to skip them."}{" "}
                    Nothing is inferred from your name.
                  </p>
                  <ul
                    aria-label="Your assigned initials fields"
                    className="mt-2 space-y-1 text-xs text-slate-600"
                  >
                    {initialsFields.map(field => (
                      <li key={field.id}>
                        {field.label || "Initials"} · page {field.page} ·{" "}
                        {field.required ? "required" : "optional"}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <p
                id="avow-signature-records-disclosure"
                className="mt-3 text-xs leading-relaxed text-slate-700"
              >
                {AVOW_CONSENT}
              </p>
              <label className="mt-3 flex items-start gap-2 text-sm leading-relaxed text-slate-700">
                <input
                  id="avow-signature-template-adoption"
                  type="checkbox"
                  checked={adopted}
                  disabled={disabled || consentText !== AVOW_CONSENT}
                  aria-describedby="avow-signature-records-disclosure"
                  onChange={event => onAdopt(event.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-blue-700"
                />
                <span>
                  I affirm that{" "}
                  {hasSignature
                    ? "this is my signature"
                    : "these are my initials"}
                  {hasSignature && hasInitials
                    ? " and any initials I create here are mine"
                    : ""}
                  . I agree to the electronic records disclosure above.{" "}
                  {hasSignature && !hasInitials
                    ? "I certify that this is my signature and adopt it as my electronic signature"
                    : "I adopt the marks I create here as my electronic signature"}{" "}
                  for the fields I choose in “{documentTitle}”. I intend to
                  electronically sign this document as {signerName}.
                </span>
              </label>
              {error && (
                <p role="alert" className="mt-2 text-sm text-red-700">
                  {error}
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="min-h-11 rounded-lg border border-blue-700 bg-blue-700 px-3 py-2 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:opacity-50"
                  onClick={() => {
                    if (onCertify()) setEditing(false);
                  }}
                >
                  Certify {marks}
                </button>
                <Dialog.Close asChild>
                  <button type="button" className={control}>
                    Cancel
                  </button>
                </Dialog.Close>
              </div>
            </fieldset>
          </Dialog.Content>
        </Dialog.Root>
        {saved && (
          <>
            {hasSignature &&
              (remaining ? (
                <button
                  type="button"
                  className={control}
                  disabled={disabled}
                  onClick={onNext}
                >
                  Next signature
                </button>
              ) : (
                <p role="status" className="text-xs font-medium text-teal-800">
                  All signature fields ready. Select Submit signature when
                  ready.
                </p>
              ))}
            {hasSignature && (
              <button
                type="button"
                className={`${control} col-span-2 sm:col-auto`}
                disabled={disabled}
                aria-describedby="avow-signature-apply-hint"
                onClick={onApply}
              >
                Apply to all signature fields
              </button>
            )}
            {hasSavedInitials && (
              <>
                {hasSignature && (
                  <button
                    type="button"
                    className={`${control} col-span-2 sm:col-auto`}
                    disabled={disabled}
                    aria-describedby="avow-initials-apply-hint"
                    onClick={onApplyCombined}
                  >
                    Apply signature and initials
                  </button>
                )}
                <button
                  type="button"
                  className={`${control} col-span-2 sm:col-auto`}
                  disabled={disabled}
                  aria-describedby="avow-initials-apply-hint"
                  onClick={onApplyInitials}
                >
                  Apply to all initials fields
                </button>
              </>
            )}
          </>
        )}
      </div>
      {saved && hasSignature && (
        <p
          id="avow-signature-apply-hint"
          className="mt-1 text-xs text-slate-600"
        >
          Only your {count} assigned signature{" "}
          {count === 1 ? "field" : "fields"}.
          {replacing > 0
            ? ` This replaces ${replacing} of your already entered signatures.`
            : " Other fields stay unchanged."}
        </p>
      )}
      {saved && hasSavedInitials && (
        <p
          id="avow-initials-apply-hint"
          className="mt-1 text-xs text-slate-600"
        >
          Apply initials to your {initialsFields.length} assigned initials{" "}
          {initialsFields.length === 1 ? "field" : "fields"} only. Combined and
          initials actions fill blank spots only; already entered and unrelated
          fields stay unchanged. Optional fields remain optional. Nothing is
          submitted.
        </p>
      )}
    </section>
  );
}
