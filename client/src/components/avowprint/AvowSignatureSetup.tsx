import React, { useState } from "react";
import type { AvowField } from "@shared/avowprint";
import {
  isAvowDrawnSignature,
  parseAvowDrawnSignature,
} from "@shared/avowprintSignature";
import {
  AvowDrawnSignaturePreview,
  AvowSignatureInput,
} from "./AvowSignatureInput";

export function ownSignatureFields(
  fields: AvowField[],
  recipientId: string
): AvowField[] {
  return fields.filter(
    field => field.recipientId === recipientId && field.type === "signature"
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

const control =
  "min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 disabled:opacity-50";

/** Controlled by the current invitation session; never reads or writes storage. */
export function AvowSignatureSetup({
  value,
  adopted,
  saved,
  count,
  replacing,
  disabled,
  error,
  onChange,
  onAdopt,
  onEdit,
  onApply,
}: {
  value: string;
  adopted: boolean;
  saved: boolean;
  count: number;
  replacing: number;
  disabled: boolean;
  error: string;
  onChange: (value: string) => void;
  onAdopt: (adopted: boolean) => void;
  onEdit: () => boolean;
  onApply: (all: boolean) => boolean;
}) {
  const [editing, setEditing] = useState(!saved);
  return (
    <section
      aria-label="Create your signature"
      className="mt-5 rounded-lg border border-blue-200 bg-blue-50/40 p-4"
    >
      <h3 className="text-base font-semibold text-slate-900">
        Create your signature
      </h3>
      <p className="mt-2 text-xs leading-relaxed text-slate-600">
        Draw or type a signature, then adopt it. Keep it for this invitation
        only. You can still create a different signature in any field.
      </p>
      {editing || !saved ? (
        <fieldset disabled={disabled} className="mt-3">
          <AvowSignatureInput
            id="avow-signature-template"
            value={value}
            onChange={onChange}
            disabled={disabled}
            invalid={!!error}
            describedBy="avow-signature-template-hint"
          />
          <label className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-slate-700">
            <input
              id="avow-signature-template-adoption"
              type="checkbox"
              checked={adopted}
              onChange={event => onAdopt(event.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-blue-700"
            />
            I adopt this as my electronic signature for the signature fields I
            choose in this document.
          </label>
        </fieldset>
      ) : (
        <div className="mt-3">
          {isAvowDrawnSignature(value) ? (
            <AvowDrawnSignaturePreview value={value} />
          ) : (
            <p className="break-words font-serif text-xl italic">{value}</p>
          )}
          <p role="status" className="mt-2 text-xs text-teal-800">
            Your adopted signature is saved for this invitation.
          </p>
          <button
            type="button"
            className={`${control} mt-2`}
            disabled={disabled}
            onClick={() => {
              if (onEdit()) setEditing(true);
            }}
          >
            Change signature
          </button>
        </div>
      )}
      <p
        id="avow-signature-template-hint"
        className="mt-3 text-xs leading-relaxed text-slate-600"
      >
        Apply to all fills only your {count} assigned signature{" "}
        {count === 1 ? "field" : "fields"}. Initials, text, checkboxes,
        automatic name/date and other recipients’ fields stay unchanged.
        {replacing > 0
          ? ` This replaces ${replacing} of your already entered signatures.`
          : ""}{" "}
        Apply individually saves the signature without filling any fields.
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={control}
          disabled={disabled}
          onClick={() => {
            if (onApply(true)) setEditing(false);
          }}
        >
          Apply to all signature fields
        </button>
        <button
          type="button"
          className={control}
          disabled={disabled}
          onClick={() => {
            if (onApply(false)) setEditing(false);
          }}
        >
          Apply individually
        </button>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Nothing is submitted. Review your entries and give final consent before
        Sign document.
      </p>
    </section>
  );
}
