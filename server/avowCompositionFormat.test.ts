import { describe, expect, it } from "vitest";
import { AVOW_COMPOSITION_FORMAT, escapeCompositionPlainText, parseComposition } from "../shared/avowCompositionFormat";
import { compositionSchema } from "../shared/avowWorkspaceTemplates";
import { emptyAttachments, workspaceDraftSchema } from "../shared/avowprint";
import { avowSourceKey } from "../shared/avowprintSourceKey";

const formatted = (body: string) => parseComposition(body, AVOW_COMPOSITION_FORMAT);
const wording = (body: string) => formatted(body).map(block => block.runs.map(run => run.text).join("")).join("\n");

describe("shared versioned native composition grammar", () => {
  it("keeps absent-format documents literal, including historic markup and whitespace", () => {
    const body = "# Literal heading\r\n**literal**  text\r\n- literal bullet\n3. literal number\n\n  Indented";
    const blocks = parseComposition(body);
    expect(blocks.map(block => block.kind)).toEqual(["paragraph", "paragraph", "paragraph", "paragraph", "blank", "paragraph"]);
    expect(blocks.flatMap(block => block.runs).every(run => !run.bold)).toBe(true);
    expect(blocks.map(block => block.runs.map(run => run.text).join("")).join("\n")).toBe(body.replace(/\r\n/g, "\n"));
  });
  it("recognizes only the documented headings, flat lists, inline bold and blank lines", () => {
    expect(formatted("# First\n## Second\n### Third\nA **bold** word.\n- Item\n7. Seventh\n\nFinal")).toEqual([
      { kind: "heading", level: 1, runs: [{ text: "First", bold: false }] },
      { kind: "heading", level: 2, runs: [{ text: "Second", bold: false }] },
      { kind: "heading", level: 3, runs: [{ text: "Third", bold: false }] },
      { kind: "paragraph", runs: [{ text: "A ", bold: false }, { text: "bold", bold: true }, { text: " word.", bold: false }] },
      { kind: "bullet", runs: [{ text: "Item", bold: false }] },
      { kind: "numbered", number: 7, runs: [{ text: "Seventh", bold: false }] },
      { kind: "blank", runs: [] },
      { kind: "paragraph", runs: [{ text: "Final", bold: false }] },
    ]);
  });
  it("escapes all old markup on explicit opt-in without changing the visible wording", () => {
    const source = "# Not a heading\r\n## Also literal\n- Not a list\n99. Exact number\n**not bold** \\ path  text.\n<script>inert()</script>";
    const escaped = escapeCompositionPlainText(source);
    expect(escaped).toContain("\\# Not a heading");
    expect(wording(escaped)).toBe(source.replace(/\r\n?/g, "\n"));
    expect(formatted(escaped).every(block => block.kind === "paragraph")).toBe(true);
    expect(formatted(escaped).flatMap(block => block.runs).every(run => !run.bold)).toBe(true);
    expect(escapeCompositionPlainText(source)).toBe(escaped);
  });
  it.each(["<script>alert('fictional')</script>", "<b>literal</b>", "[link](javascript:inert)", "![image](https://example.invalid)", "#### unsupported", "  - nested", "+ other bullet", "01. literal number", "1234567. too wide", "*italic*", "| table |", "**unfinished", "****", "\\q"])("keeps unsupported syntax inert and visible: %s", body => {
    expect(wording(body)).toBe(body);
  });
  it("keeps escaped marker pairs literal and treats unknown escapes as wording", () => {
    expect(wording("\\*\\*literal\\*\\* \\# \\- \\. \\\\ \\x")).toBe("**literal** # - . \\ \\x");
    expect(formatted("**one** and **two**")[0].runs).toEqual([{ text: "one", bold: true }, { text: " and ", bold: false }, { text: "two", bold: true }]);
  });
  it("bounds input length, logical lines, and marker-heavy parsing without recursion", () => {
    expect(() => formatted("x".repeat(30_001))).toThrow(/30,000/);
    expect(() => formatted("\n".repeat(12_000))).toThrow(/too many paragraph lines/);
    expect(wording("*".repeat(30_000))).toBe("*".repeat(30_000));
    expect(wording("\\".repeat(30_000))).toBe("\\".repeat(15_000));
    expect(formatted("x".repeat(30_000))).toHaveLength(1);
  });
  it("retains the version in exact draft input and invalidates source review even for a format-only change", () => {
    const draft = workspaceDraftSchema.parse({ tl: null, attachments: emptyAttachments(), recipients: [], fields: [], routing: "sequential", composition: { body: "# Exact wording" } });
    const upgraded = workspaceDraftSchema.parse({ ...draft, composition: { ...draft.composition, format: AVOW_COMPOSITION_FORMAT } });
    expect(upgraded.composition).toEqual({ body: "# Exact wording", format: AVOW_COMPOSITION_FORMAT });
    expect(draft.composition).toEqual({ body: "# Exact wording" });
    expect(avowSourceKey(upgraded, "Title")).not.toBe(avowSourceKey(draft, "Title"));
    expect(JSON.parse(JSON.stringify(upgraded)).composition).toEqual(upgraded.composition);
  });
  it("accepts only the explicit optional known version in schema and parser", () => {
    expect(compositionSchema.parse({ body: "" })).toEqual({ body: "" });
    expect(compositionSchema.parse({ body: "# Heading", format: AVOW_COMPOSITION_FORMAT })).toEqual({ body: "# Heading", format: AVOW_COMPOSITION_FORMAT });
    for (const format of ["markdown", "formatted-v2", "", null, true]) {
      expect(compositionSchema.safeParse({ body: "body", format }).success).toBe(false);
      expect(() => parseComposition("body", format as any)).toThrow(/unsupported composition format/);
    }
    expect(compositionSchema.safeParse({ body: "text", html: "<b>never</b>" }).success).toBe(false);
  });
});
