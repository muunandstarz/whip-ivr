import React, { useCallback, useRef, useState } from "react";
import DocgenPdfPreview, {
  type DocgenPdfPageOverlayContext,
} from "./DocgenPdfPreview";
import { pdfHeaderRectSchema, type PdfHeaderRect } from "@shared/pdfHeaderSwap";

export type PdfHeaderSelectionProps = {
  src: string;
  filename: string;
  sourceSha256: string;
  pageCount: number;
  pages: Record<number, PdfHeaderRect | null>;
  confirmed: boolean;
  disabled?: boolean;
  onChange: (page: number, rect: PdfHeaderRect | null) => void;
  onConfirm: (sourceSha256: string) => void;
  onPreviewError: () => void;
};
const control =
  "min-h-11 rounded border border-input bg-background px-3 py-2 text-foreground focus-visible:ring-2 focus-visible:ring-ring";

function SelectionOverlay({
  geometry,
  rect,
  selected,
  disabled,
  onChange,
  onRendered,
}: {
  geometry: DocgenPdfPageOverlayContext;
  rect: PdfHeaderRect | null | undefined;
  selected: boolean;
  disabled: boolean;
  onChange: (page: number, rect: PdfHeaderRect) => void;
  onRendered: (page: number) => void;
}) {
  const start = useRef<{ x: number; y: number; pointer: number } | null>(null);
  const [drag, setDrag] = useState<PdfHeaderRect | null>(null);
  React.useEffect(() => {
    onRendered(geometry.pageNumber);
  }, [geometry.pageNumber, onRendered]);
  const point = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - box.left) / geometry.width)),
      y: Math.max(
        0,
        Math.min(0.35, (event.clientY - box.top) / geometry.height)
      ),
    };
  };
  const rectangle = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!start.current || start.current.pointer !== event.pointerId)
      return null;
    const end = point(event),
      begin = start.current;
    return {
      x: Math.min(begin.x, end.x),
      y: Math.min(begin.y, end.y),
      width: Math.abs(end.x - begin.x),
      height: Math.abs(end.y - begin.y),
    };
  };
  const visible = drag ?? rect;
  return (
    <div
      role="group"
      aria-label={`Select header on page ${geometry.pageNumber}`}
      data-header-selection-page={geometry.pageNumber}
      className="absolute left-0 top-0 border-2 border-dashed border-orange-700"
      style={{
        width: geometry.width,
        height: geometry.height * 0.35,
        pointerEvents: selected && !disabled ? "auto" : "none",
        touchAction: selected ? "none" : "auto",
        background: selected ? "rgba(255,180,70,.08)" : "transparent",
      }}
      onPointerDown={event => {
        if (
          !selected ||
          disabled ||
          (event.pointerType === "mouse" && event.button !== 0)
        )
          return;
        event.preventDefault();
        start.current = { ...point(event), pointer: event.pointerId };
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }}
      onPointerMove={event => {
        const next = rectangle(event);
        if (next) setDrag(next);
      }}
      onPointerUp={event => {
        const next = rectangle(event);
        start.current = null;
        setDrag(null);
        event.currentTarget.releasePointerCapture?.(event.pointerId);
        if (next && pdfHeaderRectSchema.safeParse(next).success)
          onChange(geometry.pageNumber, next);
      }}
      onPointerCancel={() => {
        start.current = null;
        setDrag(null);
      }}
    >
      {visible && (
        <div
          aria-hidden="true"
          className="absolute border-2 border-blue-800 bg-blue-300/30"
          style={{
            left: visible.x * geometry.width,
            top: visible.y * geometry.height,
            width: visible.width * geometry.width,
            height: visible.height * geometry.height,
          }}
        />
      )}
    </div>
  );
}

/** Selection overlays exist only over PDF.js successfully rendered native pages. */
export default function PdfHeaderSelection(props: PdfHeaderSelectionProps) {
  const [page, setPage] = useState(1);
  const [rendered, setRendered] = useState<number[]>([]);
  const renderedRef = useRef(new Set<number>());
  const [failed, setFailed] = useState(false);
  const [generation, setGeneration] = useState(0);
  const generationRef = useRef(0);
  const errorCallback = useRef(props.onPreviewError);
  errorCallback.current = props.onPreviewError;
  const [error, setError] = useState("");
  const rect = props.pages[page];
  const markRendered = useCallback(
    (number: number) => {
      renderedRef.current.add(number);
      setRendered(previous =>
        previous.includes(number) ? previous : [...previous, number]
      );
      if (renderedRef.current.size === props.pageCount) setFailed(false);
    },
    [props.pageCount]
  );
  const previewError = useCallback(() => {
    renderedRef.current.clear();
    setRendered([]);
    setFailed(true);
    generationRef.current++;
    setGeneration(generationRef.current);
    errorCallback.current();
  }, []);
  const complete = Array.from(
    { length: props.pageCount },
    (_, index) => index + 1
  ).every(
    number => Object.hasOwn(props.pages, number) && rendered.includes(number)
  );
  const change = (number: number, value: PdfHeaderRect | null) => {
    if (!props.disabled && !failed && renderedRef.current.has(number)) {
      setError("");
      props.onChange(number, value);
    }
  };
  return (
    <section
      aria-label={`Manual header selection for ${props.filename}`}
      className="space-y-3 rounded border border-border p-3"
    >
      <p className="text-sm">
        Review every actual page. Drag a rectangle inside the top 35%, or use
        the normalized numeric controls. Explicitly mark pages with no header.
        Selections bind only to this original’s SHA-256 and are never saved in
        drafts.
      </p>
      <label className="block">
        Selection page{" "}
        <select
          aria-label={`Selection page for ${props.filename}`}
          className={`${control} ml-2`}
          value={page}
          onChange={event => setPage(Number(event.target.value))}
        >
          {Array.from({ length: props.pageCount }, (_, index) => (
            <option key={index} value={index + 1}>
              Page {index + 1}
              {Object.hasOwn(props.pages, index + 1)
                ? " · set"
                : " · needs selection"}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={control}
          disabled={props.disabled || failed || !rendered.includes(page)}
          onClick={() => change(page, { x: 0, y: 0, width: 1, height: 0.15 })}
        >
          Set rectangle on page {page}
        </button>
        <button
          type="button"
          className={control}
          disabled={props.disabled || failed || !rendered.includes(page)}
          onClick={() => change(page, null)}
        >
          No header on page {page}
        </button>
      </div>
      {rect === null && <p role="status">Page {page}: explicitly no header.</p>}
      {rect && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(["x", "y", "width", "height"] as const).map(key => (
            <label key={key}>
              {key}
              <input
                aria-label={`Header ${key} on page ${page} for ${props.filename}`}
                type="number"
                min={key === "width" || key === "height" ? 0.001 : 0}
                max={key === "y" || key === "height" ? 0.35 : 1}
                step={0.001}
                className={`${control} block w-full`}
                value={rect[key]}
                disabled={props.disabled || failed || !rendered.includes(page)}
                onChange={event => {
                  const next = { ...rect, [key]: Number(event.target.value) };
                  if (!pdfHeaderRectSchema.safeParse(next).success) {
                    setError(
                      "Keep a positive rectangle fully within the upper 35% of this page."
                    );
                    return;
                  }
                  change(page, next);
                }}
              />
            </label>
          ))}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <DocgenPdfPreview
        src={props.src}
        filename={props.filename}
        title={`Select headers: ${props.filename}`}
        allowDownload={false}
        className="h-[65vh] min-h-[400px]"
        onPreviewError={previewError}
        renderPageOverlay={geometry => (
          <SelectionOverlay
            key={`${generation}:${geometry.pageNumber}`}
            geometry={geometry}
            rect={props.pages[geometry.pageNumber]}
            selected={page === geometry.pageNumber}
            disabled={!!props.disabled}
            onChange={change}
            onRendered={number => {
              if (generationRef.current === generation) markRendered(number);
            }}
          />
        )}
      />
      <label className="flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          className="h-5 w-5"
          checked={props.confirmed}
          disabled={props.disabled || !complete || failed}
          onChange={event => {
            if (event.target.checked && complete && !failed)
              props.onConfirm(props.sourceSha256);
            else if (!event.target.checked && Object.hasOwn(props.pages, 1))
              props.onChange(1, props.pages[1]);
          }}
        />
        I confirm all page regions / no-header choices for this exact source.
      </label>
      {!complete && (
        <p className="text-sm">
          Render all pages and explicitly select a rectangle or no header on
          every page before confirming.
        </p>
      )}
      {failed && (
        <p role="alert">
          A selection preview failed. Retry the actual PDF preview and render
          every page again before confirming. Originals and regions are
          retained.
        </p>
      )}
      <p className="break-all font-mono text-xs">
        Source SHA-256 {props.sourceSha256}
      </p>
    </section>
  );
}
