import React, { useId } from "react";

export const AVOW_COMPOSITION_BODY_MAX = 30_000;

export type AvowCompositionEditorProps = {
  body: string;
  onChange: (body: string) => void;
  disabled: boolean;
};

/** The native draft owner handles saving, source revisions and PDF generation. */
export function AvowCompositionEditor({
  body,
  onChange,
  disabled,
}: AvowCompositionEditorProps) {
  const id = useId();
  const tooLong = body.length > AVOW_COMPOSITION_BODY_MAX;
  return (
    <section
      aria-label="Document composition"
      className="space-y-3 rounded-xl border border-blue-100 bg-white p-4 text-slate-900 sm:p-5 dark:border-blue-900 dark:bg-slate-900 dark:text-slate-100"
    >
      <label htmlFor={`${id}-body`} className="block text-sm font-medium">
        Document text
      </label>
      <p id={`${id}-guidance`} className="text-xs leading-5 text-slate-600 dark:text-slate-300">
        Separate paragraphs with a blank line. Text is used as written. After
        editing, generate and review the PDF before sending.
      </p>
      <textarea
        id={`${id}-body`}
        name="compositionBody"
        value={body}
        disabled={disabled}
        maxLength={AVOW_COMPOSITION_BODY_MAX}
        rows={14}
        aria-invalid={tooLong}
        aria-describedby={`${id}-guidance ${id}-count${tooLong ? ` ${id}-error` : ""}`}
        className="min-h-64 w-full resize-y rounded-lg border border-blue-200 bg-slate-50/50 px-4 py-3 text-base leading-7 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100"
        onChange={event => {
          const next = event.target.value;
          // Never silently shorten existing wording or accept synthetic overflows.
          if (!disabled && next.length <= AVOW_COMPOSITION_BODY_MAX)
            onChange(next);
        }}
      />
      <p id={`${id}-count`} className="text-right text-xs text-slate-600 dark:text-slate-300">
        {body.length.toLocaleString("en-US")} / 30,000 characters
      </p>
      {tooLong && (
        <p id={`${id}-error`} role="alert" className="text-xs text-red-700 dark:text-red-300">
          Document text exceeds 30,000 characters. Shorten it before saving;
          your existing text has not been truncated.
        </p>
      )}
    </section>
  );
}

export default AvowCompositionEditor;
