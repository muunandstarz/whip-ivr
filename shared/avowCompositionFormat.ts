/** Native composer grammar, not general Markdown: headings (#/##/###), **bold**,
 * flat - bullets and 1. numbered lines. Everything else is literal wording.
 * No HTML, URLs, images, nesting, scripts, templates or remote assets execute. */
export const AVOW_COMPOSITION_BODY_MAX = 30_000;
export const AVOW_COMPOSITION_MAX_LINES = 12_000;
export const AVOW_COMPOSITION_FORMAT = "formatted-v1" as const;
export type AvowCompositionFormat = typeof AVOW_COMPOSITION_FORMAT;
export type AvowComposition = { body: string; format?: AvowCompositionFormat };
export type CompositionRun = { text: string; bold: boolean };
export type CompositionBlock = {
  kind: "paragraph" | "heading" | "bullet" | "numbered" | "blank";
  runs: CompositionRun[];
  level?: 1 | 2 | 3;
  number?: number;
};

export class CompositionFormatError extends Error {}

const ESCAPABLE = new Set(["\\", "*", "#", "-", "."]);

/** Escape existing plain wording BEFORE opting in: no old markup is reinterpreted.
 * This deliberately does not trim, normalize newlines, or truncate the source. */
export function escapeCompositionPlainText(body: string): string {
  return body.replace(/[\\*#.-]/g, character => `\\${character}`);
}

/** A single linear scan; unpaired markers remain literal, with no recursion. */
function inline(source: string): CompositionRun[] {
  const chunks: string[] = [""];
  for (let index = 0; index < source.length;) {
    const character = source[index];
    if (character === "\\" && ESCAPABLE.has(source[index + 1])) {
      chunks[chunks.length - 1] += source[index + 1]; index += 2;
    } else if (source.startsWith("**", index)) {
      chunks.push(""); index += 2;
    } else {
      chunks[chunks.length - 1] += character; index++;
    }
  }
  const result: CompositionRun[] = [];
  function append(text: string, bold: boolean) {
    if (!text) return;
    const previous = result[result.length - 1];
    if (previous?.bold === bold) previous.text += text;
    else result.push({ text, bold });
  }
  append(chunks[0], false);
  let index = 1;
  for (; index + 1 < chunks.length; index += 2) {
    // Empty pairs are unfinished typing, not silently discarded wording.
    if (chunks[index]) append(chunks[index], true);
    else append("****", false);
    append(chunks[index + 1], false);
  }
  if (index < chunks.length) append(`**${chunks[index]}`, false);
  return result;
}

/** Absent format MUST retain the historical literal-text interpretation.
 * Runtime callers with an unknown version fail closed rather than guessing. */
export function parseComposition(body: string, format?: AvowCompositionFormat): CompositionBlock[] {
  if (typeof body !== "string" || body.length > AVOW_COMPOSITION_BODY_MAX)
    throw new CompositionFormatError("Document text must be no more than 30,000 characters; nothing was truncated.");
  if (format !== undefined && format !== AVOW_COMPOSITION_FORMAT)
    throw new CompositionFormatError("This document uses an unsupported composition format. Its saved text has not been changed.");
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length > AVOW_COMPOSITION_MAX_LINES)
    throw new CompositionFormatError("Document has too many paragraph lines. Shorten it; no text was truncated.");
  return lines.map(line => {
    if (!line) return { kind: "blank", runs: [] };
    if (!format) return { kind: "paragraph", runs: [{ text: line, bold: false }] };
    const heading = /^(#{1,3}) (.*)$/.exec(line);
    if (heading) return { kind: "heading", level: heading[1].length as 1 | 2 | 3, runs: inline(heading[2]) };
    const bullet = /^- (.*)$/.exec(line);
    if (bullet) return { kind: "bullet", runs: inline(bullet[1]) };
    const numbered = /^(\d{1,6})\. (.*)$/.exec(line);
    // Leading zeroes are literal: do not silently alter user-entered numbering.
    if (numbered && String(Number(numbered[1])) === numbered[1])
      return { kind: "numbered", number: Number(numbered[1]), runs: inline(numbered[2]) };
    return { kind: "paragraph", runs: inline(line) };
  });
}
