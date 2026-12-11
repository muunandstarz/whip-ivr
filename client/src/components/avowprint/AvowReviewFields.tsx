import React from "react";
import type { AvowField, AvowRecipientDraft } from "@shared/avowprint";

const COLORS = ["#2563eb", "#7c3aed", "#0891b2", "#c2410c", "#15803d", "#be123c", "#9333ea"];
const LABELS: Record<AvowField["type"], string> = {
  signature: "Signature", initials: "Initials", name: "Name", date: "Date", text: "Text", checkbox: "Checkbox",
};

/** Display-only placement evidence; never edits, signs or changes the PDF. */
export function AvowReviewFields({ pageNumber, fields, recipients }: {
  pageNumber: number;
  fields: AvowField[];
  recipients: AvowRecipientDraft[];
}) {
  const signers = recipients.filter(recipient => recipient.role === "signer");
  return <>{fields.filter(field => field.page === pageNumber).map(field => {
    const signerIndex = signers.findIndex(signer => signer.id === field.recipientId);
    const signer = signers[signerIndex];
    const color = signer ? COLORS[signerIndex % COLORS.length] : "#b91c1c";
    const type = LABELS[field.type];
    const name = signer?.name.trim() || "Unassigned signer";
    const label = `${type} · ${name}${field.label ? ` · ${field.label}` : ""}`;
    return <div key={field.id} data-avow-review-field={field.id}
      role="img" aria-label={`${label}, page ${field.page}${field.required ? ", required" : ", optional"}`}
      title={label}
      className="pointer-events-none absolute flex min-w-0 items-center overflow-hidden rounded-sm border-2 px-1 text-left"
      style={{ left: `${field.x}%`, top: `${field.y}%`, width: `${field.width}%`, height: `${field.height}%`, borderColor: color, color, backgroundColor: `${color}18`, fontSize: "clamp(9px, 1vw, 13px)" }}>
      <span className="min-w-0 truncate font-semibold">{label}</span>
    </div>;
  })}</>;
}
