import React, { useEffect, useRef, useState } from "react";
import {
  AVOW_DRAWN_MAX_PATHS,
  AVOW_DRAWN_MAX_POINTS,
  encodeAvowDrawnSignature,
  isAvowDrawnSignature,
  parseAvowDrawnSignature,
  type AvowSignaturePaths,
  type AvowSignaturePoint,
} from "@shared/avowprintSignature";
import { AVOW_TYPED_SIGNATURE_CLASS_NAME } from "./avowTypedSignature";

const control =
  "min-h-10 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2457eb] focus-visible:ring-offset-2 disabled:opacity-50";
function paint(canvas: HTMLCanvasElement | null, paths: AvowSignaturePaths) {
  const context = canvas?.getContext("2d");
  if (!canvas || !context) return;
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = "#0f172a";
  context.lineWidth = 2.4;
  context.lineCap = "round";
  context.lineJoin = "round";
  for (const path of paths) {
    context.beginPath();
    path.forEach(([x, y], index) => {
      if (index === 0) context.moveTo(x * canvas.width, y * canvas.height);
      else context.lineTo(x * canvas.width, y * canvas.height);
    });
    context.stroke();
  }
}

export function AvowDrawnSignaturePreview({ value }: { value: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    try {
      paint(canvas.current, parseAvowDrawnSignature(value).paths);
    } catch {
      paint(canvas.current, []);
    }
  }, [value]);
  return (
    <canvas
      ref={canvas}
      width={600}
      height={180}
      role="img"
      data-avow-signature-input
      aria-label="Your drawn signature"
      className="block aspect-[10/3] w-full rounded border border-slate-200 bg-white"
    />
  );
}

/** Pointer events cover mouse, touchscreen and pen. No uploads or browser
 * storage. Keyboard-only signers can always switch back to typed entry. */
export function AvowSignatureInput({
  id,
  value,
  onChange,
  required,
  invalid,
  describedBy,
  disabled = false,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
}) {
  const [mode, setMode] = useState<"typed" | "drawn">(
    !value || isAvowDrawnSignature(value) ? "drawn" : "typed"
  );
  const [notice, setNotice] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const paths = useRef<AvowSignaturePaths>([]);
  const active = useRef<{
    id: number;
    points: AvowSignaturePoint[];
    element: HTMLCanvasElement;
  } | null>(null);
  const discardGesture = () => {
    const pointer = active.current;
    active.current = null;
    if (pointer) {
      try {
        if (pointer.element.hasPointerCapture?.(pointer.id))
          pointer.element.releasePointerCapture(pointer.id);
      } catch {
        /* capture was already retired */
      }
    }
    paint(canvas.current, paths.current);
  };
  useEffect(() => {
    if (disabled) discardGesture();
    return () => discardGesture();
  }, [disabled, mode]);
  useEffect(() => {
    if (mode !== "drawn") return;
    // External value replacements retire an in-progress gesture. Our own empty
    // value while drawing does not cause a pointer-move render loop.
    if (value && active.current) discardGesture();
    if (isAvowDrawnSignature(value)) {
      try {
        paths.current = parseAvowDrawnSignature(value).paths;
      } catch {
        paths.current = [];
      }
    } else if (!value && !active.current) paths.current = [];
    paint(canvas.current, paths.current);
  }, [mode, value]);
  const switchMode = (next: "typed" | "drawn") => {
    if (mode === next || disabled) return;
    discardGesture();
    paths.current = [];
    setNotice("");
    setMode(next);
    onChange(""); // Changing the appearance requires fresh adoption.
  };
  const publish = () => {
    try {
      onChange(encodeAvowDrawnSignature(paths.current));
      setNotice("Drawing ready. Confirm adoption below.");
    } catch {
      onChange("");
      setNotice(
        "Add more strokes to make a signature, or choose Type signature."
      );
    }
  };
  const point = (
    event: React.PointerEvent<HTMLCanvasElement>
  ): AvowSignaturePoint | null => {
    const box = event.currentTarget.getBoundingClientRect();
    if (
      box.width <= 0 ||
      box.height <= 0 ||
      !Number.isFinite(event.clientX) ||
      !Number.isFinite(event.clientY)
    )
      return null;
    const quantize = (v: number) =>
      Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000;
    return [
      quantize((event.clientX - box.left) / box.width),
      quantize((event.clientY - box.top) / box.height),
    ];
  };
  const append = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!active.current || active.current.id !== event.pointerId) return;
    const next = point(event),
      previous = active.current.points.at(-1);
    if (
      !next ||
      (previous && next[0] === previous[0] && next[1] === previous[1])
    )
      return;
    const count =
      paths.current.reduce((sum, path) => sum + path.length, 0) +
      active.current.points.length;
    if (count >= AVOW_DRAWN_MAX_POINTS) {
      setNotice(
        "Drawing limit reached. Clear to redraw, or use Type signature."
      );
      return;
    }
    active.current.points.push(next);
  };
  const release = (element: HTMLCanvasElement, id: number) => {
    try {
      if (element.hasPointerCapture?.(id)) element.releasePointerCapture(id);
    } catch {
      /* capture may already be lost */
    }
  };
  const cancel = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (active.current?.id !== event.pointerId) return;
    active.current = null;
    release(event.currentTarget, event.pointerId);
    paint(canvas.current, paths.current);
    publish();
  };
  return (
    <div className="mt-2" data-avow-signature-input>
      <div
        role="group"
        aria-label="Signature method"
        className="mb-3 flex flex-wrap gap-2"
      >
        <button
          type="button"
          disabled={disabled}
          aria-pressed={mode === "typed"}
          onClick={() => switchMode("typed")}
          className={`${control} ${mode === "typed" ? "bg-blue-50 text-blue-800" : "bg-white text-slate-700"}`}
        >
          Type signature
        </button>
        <button
          type="button"
          disabled={disabled}
          aria-pressed={mode === "drawn"}
          onClick={() => switchMode("drawn")}
          className={`${control} ${mode === "drawn" ? "bg-blue-50 text-blue-800" : "bg-white text-slate-700"}`}
        >
          Draw signature
        </button>
      </div>
      {mode === "typed" ? (
        <input
          id={id}
          type="text"
          value={value}
          onChange={event => onChange(event.target.value)}
          maxLength={256}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          aria-required={required}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          className={`${AVOW_TYPED_SIGNATURE_CLASS_NAME} block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-3xl leading-normal text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2457eb]`}
        />
      ) : (
        <>
          <p id={`${id}-draw-help`} className="mb-2 text-xs text-slate-600">
            Draw with a mouse, finger or pen. For keyboard entry, choose Type
            signature. Switching methods clears this field.
          </p>
          <canvas
            id={id}
            ref={canvas}
            width={600}
            height={180}
            role="img"
            aria-label="Signature drawing pad"
            aria-describedby={`${id}-draw-help ${describedBy ?? ""}`}
            aria-invalid={invalid}
            aria-disabled={disabled}
            className="block aspect-[10/3] w-full rounded-lg border border-slate-300 bg-white"
            style={{ touchAction: "none" }}
            onPointerDown={event => {
              if (disabled || active.current || event.button !== 0) return;
              if (
                paths.current.length >= AVOW_DRAWN_MAX_PATHS ||
                paths.current.reduce((sum, path) => sum + path.length, 0) >=
                  AVOW_DRAWN_MAX_POINTS - 1
              ) {
                setNotice(
                  "Drawing limit reached. Clear to redraw, or use Type signature."
                );
                return;
              }
              const start = point(event);
              if (!start) return;
              event.preventDefault();
              active.current = {
                id: event.pointerId,
                points: [start],
                element: event.currentTarget,
              };
              try {
                event.currentTarget.setPointerCapture(event.pointerId);
              } catch {
                /* typed fallback remains available */
              }
              onChange(""); // Do not submit stale ink while a new gesture is in progress.
              setNotice("");
            }}
            onPointerMove={event => {
              if (disabled || active.current?.id !== event.pointerId) return;
              event.preventDefault();
              const samples = event.nativeEvent.getCoalescedEvents?.() ?? [];
              for (const sample of samples)
                append({
                  ...event,
                  currentTarget: event.currentTarget,
                  pointerId: event.pointerId,
                  clientX: sample.clientX,
                  clientY: sample.clientY,
                } as React.PointerEvent<HTMLCanvasElement>);
              append(event);
              paint(canvas.current, [...paths.current, active.current!.points]);
            }}
            onPointerUp={event => {
              if (disabled || active.current?.id !== event.pointerId) return;
              append(event);
              if (active.current!.points.length >= 2)
                paths.current.push(active.current!.points);
              active.current = null;
              release(event.currentTarget, event.pointerId);
              paint(canvas.current, paths.current);
              publish();
            }}
            onPointerCancel={cancel}
            onLostPointerCapture={cancel}
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              discardGesture();
              paths.current = [];
              paint(canvas.current, []);
              setNotice("Drawing cleared.");
              onChange("");
            }}
            className={`${control} mt-2 bg-white text-slate-700`}
          >
            Clear signature
          </button>
          <p role="status" className="mt-2 text-xs text-slate-600">
            {notice}
          </p>
        </>
      )}
    </div>
  );
}
