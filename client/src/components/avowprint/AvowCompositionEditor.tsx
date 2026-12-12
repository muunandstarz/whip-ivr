import React, { useId, useLayoutEffect, useRef, useState } from "react";
import {
  AVOW_COMPOSITION_BODY_MAX,
  AVOW_COMPOSITION_FORMAT,
  escapeCompositionPlainText,
  parseComposition,
  type AvowComposition,
  type AvowCompositionFormat,
  type CompositionBlock,
} from "@shared/avowCompositionFormat";

export { AVOW_COMPOSITION_BODY_MAX } from "@shared/avowCompositionFormat";

export type AvowCompositionEditorProps = {
  body: string;
  onChange: (body: string) => void;
  disabled: boolean;
  format?: AvowCompositionFormat;
  /** Atomic source update; omit for plain-text-only template body editors. */
  onCompositionChange?: (composition: AvowComposition) => void;
  /** The page's existing title, for preview only. Never a second title input. */
  title?: string;
};

type Selection = { start: number; end: number };
type EditRecord = { before: AvowComposition; after: AvowComposition; selection: Selection };
type Tool = "bold" | "heading" | "subheading" | "bullet" | "numbered";
const sameSource = (a: AvowComposition, b: AvowComposition) => a.body === b.body && a.format === b.format;

/** Textarea offsets count normalized newlines; saved source may still use CRLF. */
function sourceOffset(body: string, offset: number) {
  let source = 0, normalized = 0;
  while (source < body.length && normalized < offset) {
    source += body[source] === "\r" && body[source + 1] === "\n" ? 2 : 1;
    normalized++;
  }
  return source;
}
function textareaOffset(body: string, offset: number) { return body.slice(0, offset).replace(/\r\n?/g, "\n").length; }

/** Only formatting markers are inserted. No placeholder wording or templates. */
function toolbarEdit(body: string, selection: Selection, tool: Tool): { body: string; selection: Selection } {
  const { start, end } = selection;
  if (tool === "bold") {
    const selected = body.slice(start, end);
    if (body.slice(Math.max(0, start - 2), start) === "**" && body.slice(end, end + 2) === "**") {
      return { body: body.slice(0, start - 2) + selected + body.slice(end + 2), selection: { start: start - 2, end: end - 2 } };
    }
    if (selected.startsWith("**") && selected.endsWith("**") && selected.length >= 4 && !/[\r\n]/.test(selected)) {
      return { body: body.slice(0, start) + selected.slice(2, -2) + body.slice(end), selection: { start, end: end - 4 } };
    }
    if (!selected) return { body: body.slice(0, start) + "****" + body.slice(end), selection: { start: start + 2, end: start + 2 } };
    const parts = selected.split(/(\r\n|\r|\n)/);
    const nonemptyLines = parts.filter((part, index) => index % 2 === 0 && part);
    const remove = nonemptyLines.length > 0 && nonemptyLines.every(part => part.startsWith("**") && part.endsWith("**") && part.length >= 4);
    const replacement = parts.map((part, index) => index % 2 || !part ? part : remove ? part.slice(2, -2) : `**${part}**`).join("");
    return { body: body.slice(0, start) + replacement + body.slice(end), selection: { start, end: start + replacement.length } };
  }
  let lineStart = start, lineEnd = end;
  while (lineStart > 0 && !/[\r\n]/.test(body[lineStart - 1])) lineStart--;
  if (end > start && /[\r\n]/.test(body[end - 1])) {
    while (lineEnd > lineStart && /[\r\n]/.test(body[lineEnd - 1])) lineEnd--;
  } else while (lineEnd < body.length && !/[\r\n]/.test(body[lineEnd])) lineEnd++;
  const parts = body.slice(lineStart, lineEnd).split(/(\r\n|\r|\n)/);
  const prefix = tool === "heading" ? "# " : tool === "subheading" ? "## " : tool === "bullet" ? "- " : "1. ";
  const isCurrent = (line: string) => tool === "numbered" ? /^(0|[1-9]\d{0,5})\. /.test(line) : line.startsWith(prefix);
  const remove = parts.filter((_, index) => index % 2 === 0).every(isCurrent);
  let number = 0;
  const replacement = parts.map((part, index) => {
    if (index % 2) return part;
    // Replacing one supported block style with another is explicit. Escaped
    // historical markers do not match and remain part of the visible wording.
    const content = part.replace(/^(?:#{1,3} |- |(?:0|[1-9]\d{0,5})\. )/, "");
    return remove ? content : `${tool === "numbered" ? `${++number}. ` : prefix}${content}`;
  }).join("");
  return { body: body.slice(0, lineStart) + replacement + body.slice(lineEnd), selection: { start: lineStart, end: lineStart + replacement.length } };
}

function runs(block: CompositionBlock) {
  return block.runs.map((run, index) => run.bold ? <strong key={index}>{run.text}</strong> : <React.Fragment key={index}>{run.text}</React.Fragment>);
}

/** Safe React text nodes only. This is authoring layout, NEVER the final PDF. */
export function AvowCompositionPreview({ body, format }: Pick<AvowCompositionEditorProps, "body" | "format">) {
  let blocks: CompositionBlock[];
  try { blocks = parseComposition(body, format); }
  catch (error) { return <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error instanceof Error ? error.message : "Unable to preview the saved composition format."}</p>; }
  if (!format) return <div className="whitespace-pre-wrap break-words text-sm leading-6">{body}</div>;
  const result: React.ReactNode[] = [];
  for (let index = 0; index < blocks.length;) {
    const block = blocks[index];
    if (block.kind === "bullet" || block.kind === "numbered") {
      const items: React.ReactNode[] = [], first = index;
      while (index < blocks.length && blocks[index].kind === block.kind) {
        items.push(<li key={index} value={block.kind === "numbered" ? blocks[index].number : undefined} className="whitespace-pre-wrap pl-1">{runs(blocks[index])}</li>);
        index++;
      }
      result.push(block.kind === "bullet" ? <ul key={first} className="list-disc pl-6">{items}</ul> : <ol key={first} start={block.number} className="list-decimal pl-6">{items}</ol>);
      continue;
    }
    const key = index++;
    if (block.kind === "blank") result.push(<div key={key} aria-hidden="true" className="h-6" />);
    else if (block.kind === "heading") {
      const Heading = block.level === 1 ? "h2" : block.level === 2 ? "h3" : "h4";
      result.push(<Heading key={key} className={`mb-1 mt-3 whitespace-pre-wrap font-bold ${block.level === 1 ? "text-xl" : block.level === 2 ? "text-lg" : "text-base"}`}>{runs(block)}</Heading>);
    } else result.push(<div key={key} className="min-h-6 whitespace-pre-wrap">{runs(block)}</div>);
  }
  return <div className="break-words text-sm leading-6">{result}</div>;
}

/** The native draft owner handles saving, source revisions and PDF generation. */
export function AvowCompositionEditor({ body, onChange, disabled, format, onCompositionChange, title }: AvowCompositionEditorProps) {
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<{ source: AvowComposition; selection: Selection } | null>(null);
  const [history, setHistory] = useState<EditRecord[]>([]);
  const [message, setMessage] = useState("");
  const [editError, setEditError] = useState("");
  const [previewOpen, setPreviewOpen] = useState(format === AVOW_COMPOSITION_FORMAT);
  const tooLong = body.length > AVOW_COMPOSITION_BODY_MAX;
  const unknownFormat = format !== undefined && format !== AVOW_COMPOSITION_FORMAT;
  const locked = disabled || unknownFormat;
  const current: AvowComposition = { body, ...(format ? { format } : {}) };
  const last = history[history.length - 1];
  const canUndo = Boolean(last && sameSource(current, last.after));

  useLayoutEffect(() => {
    const edit = pending.current;
    pending.current = null;
    if (edit && input.current && !locked && sameSource(edit.source, current)) {
      input.current.focus();
      input.current.setSelectionRange(textareaOffset(body, edit.selection.start), textareaOffset(body, edit.selection.end));
    }
  });

  function selection(): Selection {
    return { start: sourceOffset(body, input.current?.selectionStart ?? 0), end: sourceOffset(body, input.current?.selectionEnd ?? 0) };
  }
  function apply(after: AvowComposition, nextSelection: Selection, notice: string) {
    if (locked || !onCompositionChange) return;
    if (after.body.length > AVOW_COMPOSITION_BODY_MAX) {
      setEditError("This formatting change would exceed 30,000 characters. Shorten the text first; no wording was changed.");
      return;
    }
    const beforeSelection = selection();
    setHistory(previous => [...(canUndo ? previous : []), { before: current, after, selection: beforeSelection }].slice(-20));
    pending.current = { source: after, selection: nextSelection };
    setEditError(""); setMessage(notice);
    onCompositionChange(after);
  }
  function enableFormatting() {
    if (locked || !onCompositionChange || format !== undefined) return;
    const before = selection();
    setPreviewOpen(true);
    apply({ body: escapeCompositionPlainText(body), format: AVOW_COMPOSITION_FORMAT }, {
      start: escapeCompositionPlainText(body.slice(0, before.start)).length,
      end: escapeCompositionPlainText(body.slice(0, before.end)).length,
    }, "Formatting enabled. Existing wording remains literal; use the toolbar to format it.");
  }
  function formatSelection(tool: Tool) {
    if (locked || format !== AVOW_COMPOSITION_FORMAT || !onCompositionChange) return;
    const edit = toolbarEdit(body, selection(), tool);
    apply({ body: edit.body, format }, edit.selection, "Formatting changed. Save, generate and review a new PDF before sending.");
  }
  function undoFormatting() {
    if (locked || !onCompositionChange || !canUndo) return;
    pending.current = { source: last.before, selection: last.selection };
    setHistory(previous => previous.slice(0, -1));
    setEditError(""); setMessage("Last formatting change undone. Other text edits use the writing area's usual undo.");
    onCompositionChange(last.before);
  }
  const buttonClass = "rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800";
  return (
    <section aria-label="Document composition" className="avow-composition-editor space-y-3 rounded-xl border border-blue-100 bg-slate-50/70 p-4 text-slate-900 sm:p-5 dark:border-blue-900 dark:bg-slate-900 dark:text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={`${id}-body`} className="block text-sm font-semibold">Document text</label>
        <span className="text-xs text-slate-500 dark:text-slate-300">{format === AVOW_COMPOSITION_FORMAT ? "Headings, bold & lists" : "Plain text · exact wording"}</span>
      </div>
      <p id={`${id}-guidance`} className="text-xs leading-5 text-slate-600 dark:text-slate-300">
        Separate paragraphs with a blank line. Text is used as written. After editing, generate and review the PDF before sending. The title is set above.
      </p>
      {onCompositionChange && !unknownFormat && (
        <div className="space-y-2">
          {format === undefined ? <>
            <button type="button" className={buttonClass} disabled={locked} onClick={enableFormatting}>Enable headings, bold &amp; lists</button>
            <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">Optional formatting. Existing text stays literal when enabled; no saved wording is automatically reinterpreted.</p>
          </> : <>
            <div role="group" aria-label="Document formatting" className="flex flex-wrap gap-2">
              {([["heading", "Heading"], ["subheading", "Subheading"], ["bold", "Bold"], ["bullet", "Bulleted list"], ["numbered", "Numbered list"]] as const).map(([tool, label]) => (
                <button key={tool} type="button" className={buttonClass} disabled={locked} aria-keyshortcuts={tool === "bold" ? "Control+b Meta+b" : undefined} onMouseDown={event => event.preventDefault()} onClick={() => formatSelection(tool)}>{label}</button>
              ))}
            </div>
            <p id={`${id}-format-help`} className="text-xs leading-5 text-slate-600 dark:text-slate-300">Select text for bold (Ctrl/⌘ B), or place the cursor on lines for headings and lists. Source uses # headings, **bold**, - bullets and 1. numbered lines. Only this subset is supported; HTML and links stay literal. Backslash escapes a marker. Preview the layout below.</p>
          </>}
          {history.length > 0 && <button type="button" className={buttonClass} disabled={locked || !canUndo} onMouseDown={event => event.preventDefault()} onClick={undoFormatting}>Undo formatting</button>}
        </div>
      )}
      <div className="avow-composition-paper mx-auto max-w-[816px] rounded-sm border border-slate-200 bg-white shadow-sm dark:border-slate-600 dark:bg-slate-950">
        <textarea
          ref={input} id={`${id}-body`} name="compositionBody" value={body} disabled={locked} maxLength={AVOW_COMPOSITION_BODY_MAX} rows={18}
          aria-invalid={tooLong || unknownFormat}
          aria-describedby={`${id}-guidance ${id}-count${format === AVOW_COMPOSITION_FORMAT && onCompositionChange ? ` ${id}-format-help` : ""}${tooLong ? ` ${id}-error` : ""}${unknownFormat ? ` ${id}-format-error` : ""}`}
          className="min-h-[480px] w-full resize-y rounded-sm border-0 bg-transparent px-6 py-8 text-base leading-8 text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60 sm:px-12 sm:py-10 dark:text-slate-100"
          onChange={event => {
            const next = event.target.value;
            if (!locked && next.length <= AVOW_COMPOSITION_BODY_MAX) {
              pending.current = null; setHistory([]); setMessage(""); setEditError(""); onChange(next);
            }
          }}
          onKeyDown={event => {
            if (locked || !onCompositionChange || !(event.ctrlKey || event.metaKey) || event.altKey) return;
            if (event.key.toLowerCase() === "b" && format === AVOW_COMPOSITION_FORMAT) {
              event.preventDefault(); if (!event.repeat) formatSelection("bold");
            } else if (event.key.toLowerCase() === "z" && !event.shiftKey && canUndo) {
              event.preventDefault(); undoFormatting();
            }
          }}
        />
      </div>
      <p id={`${id}-count`} className="text-right text-xs text-slate-600 dark:text-slate-300">{body.length.toLocaleString("en-US")} / 30,000 characters{format ? " (including formatting markers)" : ""}</p>
      {tooLong && <p id={`${id}-error`} role="alert" className="text-xs text-red-700 dark:text-red-300">Document text exceeds 30,000 characters. Shorten it before saving; your existing text has not been truncated.</p>}
      {unknownFormat && <p id={`${id}-format-error`} role="alert" className="text-xs text-red-700 dark:text-red-300">This document uses an unsupported composition format. Editing is disabled; its saved text has not been changed.</p>}
      {editError && <p role="alert" className="text-xs text-red-700 dark:text-red-300">{editError}</p>}
      <p role="status" aria-live="polite" className="text-xs text-slate-600 dark:text-slate-300">{message}</p>
      {onCompositionChange && <details className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-600 dark:bg-slate-950" open={previewOpen} onToggle={event => setPreviewOpen(event.currentTarget.open)}>
        <summary className="cursor-pointer text-sm font-semibold">Authoring preview · not the generated PDF</summary>
        {/* A closed disclosure must not parse source or build hidden preview nodes. */}
        {previewOpen && <>
          <p className="my-3 text-xs leading-5 text-slate-600 dark:text-slate-300">Layout guide only. PDF fonts, wrapping, pagination and signature placement may differ. Save your changes and generate the PDF, then use the document's PDF preview and field-placement steps.</p>
          <div className="mx-auto min-h-48 max-w-[672px] border border-slate-200 bg-white p-6 text-slate-900 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100">
            {title && <p className="mb-4 whitespace-pre-wrap break-words text-xl font-bold">{title}</p>}
            {body ? <AvowCompositionPreview body={body} format={format} /> : <p className="text-sm text-slate-500">No document text yet.</p>}
          </div>
        </>}
      </details>}
    </section>
  );
}

export default AvowCompositionEditor;
