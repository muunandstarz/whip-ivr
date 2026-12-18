import React from "react";
import {
  pdfCustomerDetailsSchema,
  pdfCustomerNamingSchema,
  pdfCustomerReceiptSchema as pdfCustomerDetailsReceiptSchema,
} from "@shared/pdfCustomerDetails";

export const customerFields = [
  ["customerName", "Customer name", 120],
  ["insuranceCompany", "Insurance company", 120],
  ["adjusterName", "Adjuster name", 120],
  ["customerPhone", "Customer phone", 40],
  ["adjusterPhone", "Adjuster phone", 40],
] as const;
export type CustomerField = (typeof customerFields)[number][0];
export type CustomerEdits = {
  values: Partial<Record<CustomerField, string>>;
  lastName: string;
  vin: string;
  confirmation?: string;
};
export const emptyCustomerEdits = (): CustomerEdits => ({
  values: {},
  lastName: "",
  vin: "",
});
const bounded = (value: unknown, max: number) =>
  typeof value === "string" &&
  value.length <= max &&
  /^[\x20-\x7e]*$/.test(value)
    ? value
    : "";
export function restoreCustomerEdits(
  draft: Record<string, unknown> | undefined,
  prefix: string
): CustomerEdits {
  const edits = emptyCustomerEdits();
  customerFields.forEach(([key, , max]) => {
    const value = bounded(draft?.[`${prefix}_${key}`], max);
    if (value.trim()) edits.values[key] = value;
  });
  edits.lastName = bounded(draft?.[`${prefix}_lastName`], 60);
  edits.vin = bounded(draft?.[`${prefix}_vin`], 17);
  return edits;
}
export function customerScalarDraft(
  edits: CustomerEdits,
  prefix: string
): Record<string, string> {
  const draft: Record<string, string> = {};
  customerFields.forEach(([key, , max]) => {
    const value = bounded(edits.values[key], max);
    if (value.trim()) draft[`${prefix}_${key}`] = value;
  });
  if (bounded(edits.lastName, 60).trim())
    draft[`${prefix}_lastName`] = edits.lastName;
  if (bounded(edits.vin, 17).trim()) draft[`${prefix}_vin`] = edits.vin;
  return draft;
}
export function customerValues(edits: CustomerEdits) {
  return Object.fromEntries(
    customerFields.flatMap(([key]) => {
      const value = edits.values[key]?.trim();
      return value ? [[key, value]] : [];
    })
  ) as Partial<Record<CustomerField, string>>;
}
export function hasCustomerEdits(edits: CustomerEdits) {
  return (
    Object.keys(customerValues(edits)).length > 0 ||
    !!edits.lastName.trim() ||
    !!edits.vin.trim()
  );
}
export function customerConfirmation(
  edits: CustomerEdits,
  sourceSha256: string
) {
  return JSON.stringify({
    sourceSha256,
    values: edits.values,
    lastName: edits.lastName,
    vin: edits.vin,
  });
}
export function customerPayload(edits: CustomerEdits, sourceSha256: string) {
  for (const [key, , max] of customerFields) {
    const raw = edits.values[key] ?? "";
    if (raw.length > max || !/^[\x20-\x7e]*$/.test(raw))
      throw new Error("Use bounded printable ASCII customer values.");
  }
  if (
    edits.lastName.length > 60 ||
    edits.vin.length > 17 ||
    !/^[\x20-\x7e]*$/.test(edits.lastName) ||
    !/^[\x20-\x7e]*$/.test(edits.vin)
  )
    throw new Error("Use bounded printable ASCII filename values.");
  const values = customerValues(edits);
  const customerDetails = Object.keys(values).length
    ? pdfCustomerDetailsSchema.parse({ sourceSha256, reviewed: true, values })
    : undefined;
  const naming =
    edits.lastName.trim() || edits.vin.trim()
      ? pdfCustomerNamingSchema.parse({
          sourceSha256,
          reviewed: true,
          lastName: edits.lastName.trim(),
          vin: edits.vin.trim(),
        })
      : undefined;
  return {
    ...(customerDetails ? { customerDetails } : {}),
    ...(naming ? { naming } : {}),
  };
}
export function customerReady(edits: CustomerEdits, sourceSha256: string) {
  try {
    customerPayload(edits, sourceSha256);
    if (!hasCustomerEdits(edits)) return true;
    return edits.confirmation === customerConfirmation(edits, sourceSha256);
  } catch {
    return false;
  }
}
export type CustomerReceipt = ReturnType<
  typeof pdfCustomerDetailsReceiptSchema.parse
>;
export type CustomerReceiptSource = {
  id: string;
  sourceSha256: string;
  pages: number;
  outputPages: number;
  expected?: ReturnType<typeof customerPayload>;
};
/** Fail closed on receipt order, source binding, exact authorized values, placement and naming. */
export function validateCustomerReceipts(
  raw: unknown,
  documents: CustomerReceiptSource[],
  current = false
): CustomerReceipt[] {
  const expected = documents.some(
    document => document.expected?.customerDetails || document.expected?.naming
  );
  if (raw === undefined) {
    if (current && expected)
      throw new Error("Customer update receipts are missing.");
    return [];
  }
  if (
    !Array.isArray(raw) ||
    raw.length !== documents.length ||
    (current && !expected)
  )
    throw new Error(
      "Customer update receipt count does not match the exact request."
    );
  return raw.map((entry, index) => {
    const receipt = pdfCustomerDetailsReceiptSchema.parse(entry),
      document = documents[index];
    if (
      receipt.id !== document.id ||
      receipt.sourceSha256 !== document.sourceSha256
    )
      throw new Error(
        "Customer update receipt order or source hash does not match."
      );
    const fields = receipt.fields;
    if (
      new Set(fields.map(field => field.name)).size !== fields.length ||
      fields.some(
        field =>
          field.page < 1 ||
          field.page > document.outputPages ||
          (field.placement === "existing" &&
            field.page > document.outputPages - receipt.addedPages) ||
          (field.placement === "details-page" &&
            (receipt.addedPages !== 1 || field.page !== document.outputPages))
      ) ||
      (receipt.addedPages === 1 &&
        !fields.some(field => field.placement === "details-page"))
    )
      throw new Error(
        "Customer update field placement or added page receipt is invalid."
      );
    if (current) {
      const values = document.expected?.customerDetails?.values ?? {};
      if (
        fields.length !== Object.keys(values).length ||
        fields.some(
          field => values[field.name as CustomerField] !== field.value
        )
      )
        throw new Error(
          "Customer update fields do not match the exact authorized values."
        );
      const naming = document.expected?.naming;
      if (
        naming
          ? !receipt.naming ||
            receipt.naming.lastName !== naming.lastName ||
            receipt.naming.vin8 !== naming.vin.slice(-8)
          : receipt.naming !== undefined
      )
        throw new Error(
          "Customer filename identity does not match the exact request."
        );
    }
    return receipt;
  });
}
export function CustomerReceiptSummary({
  receipts,
}: {
  receipts?: CustomerReceipt[];
}) {
  if (!receipts?.length) return null;
  return (
    <div data-customer-receipts className="space-y-2 text-sm">
      <p>
        Authorized customer updates verified; protected unrelated figures and
        photos retained.
      </p>
      {receipts.map(receipt => (
        <div key={receipt.id}>
          <p>
            {receipt.id}: {receipt.addedPages} added page
            {receipt.addedPages === 1 ? "" : "s"}
            {receipt.naming
              ? ` · Filename identity: ${receipt.naming.lastName} / ${receipt.naming.vin8}`
              : ""}
          </p>
          <ul>
            {receipt.fields.map(field => (
              <li key={field.name}>
                {customerFields.find(([key]) => key === field.name)?.[1] ??
                  field.name}
                : {field.value} ·{" "}
                {field.placement === "details-page"
                  ? "Customer & Insurance Details page"
                  : "Existing field"}{" "}
                · page {field.page}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
export default function PdfCustomerDetails({
  filename,
  sourceSha256,
  edits,
  extracted,
  disabled,
  onChange,
}: {
  filename: string;
  sourceSha256?: string;
  edits: CustomerEdits;
  extracted?: Partial<Record<CustomerField, string>>;
  disabled?: boolean;
  onChange: (edits: CustomerEdits) => void;
}) {
  const helpId = React.useId();
  let validation = "";
  if (sourceSha256) {
    try {
      customerPayload(edits, sourceSha256);
    } catch {
      validation =
        "Use printable ASCII only (names/company up to 120 characters, phones up to 40). Filename naming requires a last name (1–60 characters) and an uppercase legal VIN of 8 or 17 characters, excluding I, O and Q.";
    }
  }
  const confirmed =
    !!sourceSha256 &&
    edits.confirmation === customerConfirmation(edits, sourceSha256);
  const update = (next: CustomerEdits) =>
    onChange({ ...next, confirmation: undefined });
  return (
    <section
      data-customer-details
      aria-label={`Customer and insurance details for ${filename}`}
      className="space-y-3 rounded-lg border border-border p-4"
    >
      <h4 className="font-semibold">Customer &amp; insurance details</h4>
      <p id={helpId} className="text-sm text-muted-foreground">
        Optional manual overrides for this PDF only. Blank retains source
        details; it never clears a field. If an existing field cannot be safely
        replaced, a reviewed Customer &amp; Insurance Details page is appended,
        and remaining original details may still be visible. Filename naming
        does not change the VIN in the document.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {customerFields.map(([key, label, max]) => (
          <label key={key} className="text-sm">
            {label} / override
            <input
              aria-label={`${label} for ${filename}`}
              aria-describedby={helpId}
              className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-foreground"
              maxLength={max}
              value={edits.values[key] ?? ""}
              disabled={disabled}
              onChange={event =>
                update({
                  ...edits,
                  values: { ...edits.values, [key]: event.target.value },
                })
              }
            />
            {extracted?.[key] && (
              <span
                data-source-extracted
                className="block text-xs text-muted-foreground"
              >
                Safely source-extracted (not a manual override):{" "}
                {extracted[key]}
              </span>
            )}
          </label>
        ))}
        <label className="text-sm">
          Customer last name for filenames (optional)
          <input
            aria-label={`Customer last name for filenames for ${filename}`}
            className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-foreground"
            maxLength={60}
            value={edits.lastName}
            disabled={disabled}
            onChange={event =>
              update({ ...edits, lastName: event.target.value })
            }
          />
        </label>
        <label className="text-sm">
          VIN for filenames (8 or 17 characters, optional)
          <input
            aria-label={`VIN for filenames for ${filename}`}
            className="mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-foreground"
            maxLength={17}
            value={edits.vin}
            disabled={disabled}
            onChange={event => update({ ...edits, vin: event.target.value })}
          />
        </label>
      </div>
      {validation && (
        <p role="alert" className="text-sm text-destructive">
          {validation}
        </p>
      )}
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input
          type="checkbox"
          className="h-5 w-5"
          aria-label={`I reviewed customer details and filenames for ${filename}`}
          checked={confirmed}
          disabled={
            disabled ||
            !sourceSha256 ||
            !hasCustomerEdits(edits) ||
            !!validation
          }
          onChange={event =>
            onChange({
              ...edits,
              confirmation:
                event.target.checked && sourceSha256
                  ? customerConfirmation(edits, sourceSha256)
                  : undefined,
            })
          }
        />
        I reviewed and authorize these exact customer overrides and filename
        identity for the currently uploaded PDF.
      </label>
      {hasCustomerEdits(edits) && !confirmed && (
        <p className="text-xs text-muted-foreground">
          Confirmation is required for the current source and values. Value,
          naming or source edits retire authorization and output.
        </p>
      )}
    </section>
  );
}
