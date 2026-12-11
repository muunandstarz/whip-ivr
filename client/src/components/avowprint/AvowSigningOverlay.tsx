import React from "react";
import type { AvowField } from "@shared/avowprint";
import {
  AVOW_DRAWN_ASPECT,
  isAvowDrawnSignature,
  parseAvowDrawnSignature,
} from "@shared/avowprintSignature";
import type { DocgenPdfPageOverlayContext } from "@/components/DocgenPdfPreview";
import { AvowTypedSignatureSvgText } from "./AvowTypedSignatureSvgText";

export type AvowSigningValues = Record<string, string | boolean>;
export function avowFieldLabel(field: AvowField): string {
  return field.label || `${field.type[0].toUpperCase()}${field.type.slice(1)}`;
}

/** Render only the bounded canonical vector format; reserved encodings never become text. */
export function AvowSigningFieldPreview({
  field,
  value,
  width,
  height,
}: {
  field: AvowField;
  value: string | boolean | undefined;
  width: number;
  height: number;
}) {
  if (field.type === "checkbox")
    return (
      <span
        aria-hidden="true"
        className="flex h-full w-full items-center justify-center"
        style={{ fontSize: Math.max(8, Math.min(width, height) * 0.7) }}
      >
        {value === true ? "✓" : "□"}
      </span>
    );
  if (isAvowDrawnSignature(value)) {
    try {
      if (field.type !== "signature") return null;
      const { paths, bounds } = parseAvowDrawnSignature(value);
      const pad = 0.015;
      const x = Math.max(0, bounds.minX - pad) * 600;
      const y = Math.max(0, bounds.minY - pad) * 180;
      const w = Math.min(600 - x, (bounds.maxX - bounds.minX + pad * 2) * 600);
      const h = Math.min(180 - y, (bounds.maxY - bounds.minY + pad * 2) * 180);
      return (
        <svg
          role="img"
          aria-label="Your drawn signature on the document"
          viewBox={`${x} ${y} ${w} ${h}`}
          preserveAspectRatio="xMidYMid meet"
          className="block h-full w-full"
        >
          {paths.map((path, index) => (
            <polyline
              key={index}
              points={path
                .map(
                  ([px, py]) => `${px * 180 * AVOW_DRAWN_ASPECT},${py * 180}`
                )
                .join(" ")}
              fill="none"
              stroke="#0f172a"
              strokeWidth={2.4}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </svg>
      );
    } catch {
      return null;
    }
  }
  if (typeof value !== "string" || !value.trim()) return null;
  const signature = field.type === "signature" || field.type === "initials";
  const usableWidth = Math.max(1, width - 6);
  const usableHeight = Math.max(1, height - 4);
  const fontSize = Math.max(
    1,
    Math.min(
      usableHeight * 0.7,
      usableWidth / (Math.max(1, Array.from(value).length) * 0.65)
    )
  );
  return (
    <svg
      role="img"
      aria-label={value}
      viewBox={`0 0 ${width} ${height}`}
      className="block h-full w-full"
      preserveAspectRatio="xMidYMid meet"
    >
      {signature ? (
        <AvowTypedSignatureSvgText
          value={value}
          width={width}
          height={height}
        />
      ) : (
        <text
          x={width / 2}
          y={height / 2}
          textAnchor="middle"
          dominantBaseline="central"
          fill="#0f172a"
          fontSize={fontSize}
          fontFamily="Arial, sans-serif"
          fontStyle="normal"
          textLength={Math.min(
            usableWidth,
            Array.from(value).length * fontSize * 0.6
          )}
          lengthAdjust="spacingAndGlyphs"
        >
          {value}
        </text>
      )}
    </svg>
  );
}

/** Page-local display layer. No source PDF, submission, or other recipient values are modified. */
export function AvowSigningOverlay({
  page,
  fields,
  recipientId,
  values,
  name,
  date,
  interactive = false,
  selectedFieldId,
  errors = {},
  onSelectField,
}: {
  page: DocgenPdfPageOverlayContext;
  fields: AvowField[];
  recipientId: string;
  values: AvowSigningValues;
  name: string;
  date: string;
  interactive?: boolean;
  selectedFieldId?: string | null;
  errors?: Record<string, string>;
  onSelectField?: (field: AvowField) => void;
}) {
  return (
    <>
      {fields
        .filter(
          field =>
            field.page === page.pageNumber && field.recipientId === recipientId
        )
        .map(field => {
          const automatic = field.type === "name" || field.type === "date";
          const editable = interactive && !automatic;
          const value =
            field.type === "name"
              ? name
              : field.type === "date"
                ? date
                : values[field.id];
          const filled =
            automatic ||
            (field.type === "checkbox"
              ? value === true
              : typeof value === "string" && !!value.trim());
          // A newly opened signed invitation has no locally retained entries. Do not invent ink.
          if (!interactive && !automatic && value === undefined) return null;
          const width = (page.width * field.width) / 100;
          const height = (page.height * field.height) / 100;
          const label = `${avowFieldLabel(field)} · page ${field.page} · ${field.required ? "required" : "optional"} · ${automatic ? "server supplied" : filled ? "entered" : "not entered"}`;
          const content =
            filled || field.type === "checkbox" ? (
              <AvowSigningFieldPreview
                field={field}
                value={value}
                width={width}
                height={height}
              />
            ) : (
              <span
                className="block truncate px-0.5"
                style={{ fontSize: Math.max(6, Math.min(12, height * 0.5)) }}
              >
                {field.type === "signature"
                  ? "Click to sign"
                  : avowFieldLabel(field)}
              </span>
            );
          const style: React.CSSProperties = {
            left: `${field.x}%`,
            top: `${field.y}%`,
            width: `${field.width}%`,
            height: `${field.height}%`,
          };
          const className = `absolute flex items-center justify-center overflow-hidden rounded-sm text-slate-900 ${editable ? `pointer-events-auto border ${errors[field.id] ? "border-red-600 bg-red-50/90" : filled ? "border-teal-600 bg-white/90" : "border-blue-600 bg-blue-50/90"} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-1` : "pointer-events-none"} ${editable && selectedFieldId === field.id ? "ring-2 ring-blue-700" : ""}`;
          return editable ? (
            <button
              key={field.id}
              type="button"
              data-avow-field-target={field.id}
              data-avow-field-page={field.page}
              aria-label={label}
              aria-haspopup="dialog"
              aria-invalid={!!errors[field.id]}
              title={label}
              className={className}
              style={style}
              onClick={() => onSelectField?.(field)}
            >
              {content}
            </button>
          ) : (
            <div
              key={field.id}
              data-avow-field-preview={field.id}
              role="img"
              aria-label={label}
              className={className}
              style={style}
            >
              {content}
            </div>
          );
        })}
    </>
  );
}
