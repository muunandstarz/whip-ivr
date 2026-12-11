import React from "react";
import type { AvowField, AvowRecipient } from "@shared/avowprint";
import type { FieldCorner } from "./avowFieldGeometry";
import type { SuggestedField } from "./avowFieldSuggestions";

const COLORS = ["#2563eb", "#7c3aed", "#0891b2", "#c2410c", "#15803d", "#be123c", "#9333ea"];
const CORNERS: { corner: FieldCorner; label: string; left: string; top: string; cursor: string }[] = [
  { corner: "nw", label: "top left", left: "0%", top: "0%", cursor: "nwse-resize" },
  { corner: "ne", label: "top right", left: "100%", top: "0%", cursor: "nesw-resize" },
  { corner: "sw", label: "bottom left", left: "0%", top: "100%", cursor: "nesw-resize" },
  { corner: "se", label: "bottom right", left: "100%", top: "100%", cursor: "nwse-resize" },
];
const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400";
const typeLabel = (type: AvowField["type"]) => type[0].toUpperCase() + type.slice(1);
type Props = {
  page: number;
  fields: AvowField[];
  recipients: AvowRecipient[];
  suggestions: (SuggestedField & { included: boolean })[];
  selectedId: string | null;
  ready: boolean;
  interacting: boolean;
  preview: AvowField | null;
  placing: boolean;
  onSelect: (field: AvowField) => void;
  onBegin: (event: React.PointerEvent<HTMLButtonElement>, kind: "move" | "resize", field: AvowField, corner?: FieldCorner) => void;
  onKeyboard: (event: React.KeyboardEvent<HTMLButtonElement>, id: string, corner?: FieldCorner) => void;
};

export default function AvowFieldPageOverlay({ page, fields, recipients, suggestions, selectedId, ready, interacting, preview, placing, onSelect, onBegin, onKeyboard }: Props) {
  return <>
    {suggestions.map((choice, index) => choice.included && choice.page === page && <div key={`suggestion-${index}`} aria-label={`Suggested ${choice.type} ${index + 1}, ${choice.required ? "required" : "optional"}, ${choice.placement === "line" ? "line-aligned" : "approximate"}, not yet applied`} data-suggested-field={index + 1} data-suggested-placement={choice.placement ?? "approximate"} className="pointer-events-none absolute z-[3] overflow-hidden rounded border-2 border-dashed border-violet-600 bg-violet-200/50 px-1 text-[10px] text-violet-950" style={{ left: `${choice.x}%`, top: `${choice.y}%`, width: `${choice.width}%`, height: `${choice.height}%` }}>Suggestion {index + 1}: {typeLabel(choice.type)}{!choice.required && " (optional)"}</div>)}
    {fields.filter(field => field.page === page).map(original => {
      const field = preview?.id === original.id ? preview : original;
      const recipient = recipients.find(item => item.id === field.recipientId);
      const color = COLORS[Math.max(0, recipients.findIndex(item => item.id === field.recipientId)) % COLORS.length];
      const selected = field.id === selectedId;
      return <div key={field.id} data-field-id={field.id} className="pointer-events-none absolute" style={{ left: `${field.x}%`, top: `${field.y}%`, width: `${field.width}%`, height: `${field.height}%`, zIndex: selected ? 2 : 1 }}>
        <button type="button" aria-label={`${field.label || field.type}, ${recipient?.name || "unknown signer"}`} aria-pressed={selected} disabled={!ready}
          onClick={event => { event.stopPropagation(); onSelect(field); }} onFocus={() => onSelect(field)}
          onPointerDown={event => onBegin(event, "move", field)} onKeyDown={event => onKeyboard(event, field.id)}
          className={`pointer-events-auto absolute inset-0 flex h-full w-full items-center justify-center overflow-hidden rounded border-2 px-1 text-left text-[10px] font-semibold shadow-sm ${focusRing}`}
          style={{ touchAction: "none", cursor: interacting ? "grabbing" : "grab", borderColor: color, backgroundColor: `${color}28`, color, outline: selected ? `2px solid ${color}` : undefined, outlineOffset: 2 }} title={`${recipient?.name || "Signer"}: ${field.type}. Arrow keys move; Shift moves faster.`}><span className="truncate">{field.label || field.type}</span></button>
        {selected && CORNERS.map(({ corner, label, left, top, cursor }) => <button key={corner} type="button" aria-label={`Resize ${field.label || field.type} ${label}`} disabled={!ready}
          onPointerDown={event => onBegin(event, "resize", field, corner)} onClick={event => event.stopPropagation()} onKeyDown={event => onKeyboard(event, field.id, corner)}
          title={`Resize ${label}. Arrow keys resize; Shift resizes faster.`} className={`pointer-events-auto absolute flex size-8 items-center justify-center rounded-full ${focusRing}`} style={{ left, top, transform: "translate(-50%, -50%)", touchAction: "none", cursor }}><span className="size-3 rounded-sm border-2 border-white shadow" style={{ backgroundColor: color }} /></button>)}
      </div>;
    })}
    {preview && preview.page === page && placing && <div aria-hidden="true" data-placement-preview className="pointer-events-none absolute rounded border-2 border-dashed border-violet-700 bg-violet-200/70 px-1 text-xs text-violet-950" style={{ left: `${preview.x}%`, top: `${preview.y}%`, width: `${preview.width}%`, height: `${preview.height}%` }}>{typeLabel(preview.type)}</div>}
  </>;
}
