// @vitest-environment happy-dom
import React, { act, StrictMode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AvowCompositionEditor } from "./AvowCompositionEditor";
import * as compositionFormat from "@shared/avowCompositionFormat";

// Rendered controls only: no network, database, files, signatures or providers.
let root: Root;
let container: HTMLDivElement;
const onChange = vi.fn();
const textarea = () =>
  container.querySelector<HTMLTextAreaElement>("textarea")!;
async function render(body = "", disabled = false, strict = false) {
  const component = (
    <AvowCompositionEditor
      body={body}
      disabled={disabled}
      onChange={onChange}
    />
  );
  await act(async () =>
    root.render(strict ? <StrictMode>{component}</StrictMode> : component)
  );
}
async function change(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value"
    )!.set!.call(textarea(), value);
    textarea().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  onChange.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("AvowCompositionEditor", () => {
  it("starts blank without generating wording or changing the draft on a StrictMode mount", async () => {
    await render("", false, true);
    expect(textarea().value).toBe("");
    expect(textarea().labels?.[0]?.textContent).toBe("Document text");
    expect(textarea().maxLength).toBe(30_000);
    expect(container.textContent).toContain(
      "Separate paragraphs with a blank line"
    );
    expect(container.textContent).toContain(
      "generate and review the PDF before sending"
    );
    expect(container.textContent).toContain("0 / 30,000 characters");
    for (const referenced of textarea()
      .getAttribute("aria-describedby")!
      .split(" "))
      expect(document.getElementById(referenced)).not.toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("preserves exact plain text, paragraph breaks and literal markup without executing HTML", async () => {
    const body =
      "  First paragraph.\n\nSecond paragraph.\n<script>fictional()</script><b>Literal text</b>  ";
    await render(body);
    expect(textarea().value).toBe(body);
    expect(container.querySelector("script, b, [contenteditable]")).toBeNull();
    await change(`${body}\nThird paragraph.`);
    expect(onChange).toHaveBeenCalledWith(`${body}\nThird paragraph.`);
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("uses only the supplied body and updates its counter after the parent changes it", async () => {
    await render("Saved text");
    await change("Edited text");
    expect(onChange).toHaveBeenCalledWith("Edited text");
    await render("Another saved body");
    expect(textarea().value).toBe("Another saved body");
    expect(container.textContent).toContain("18 / 30,000 characters");
  });

  it("accepts exactly 30,000 characters and rejects synthetic overflow without truncating text", async () => {
    await render();
    await change("x".repeat(30_000));
    expect(onChange).toHaveBeenCalledWith("x".repeat(30_000));
    onChange.mockClear();
    await change("x".repeat(30_001));
    expect(onChange).not.toHaveBeenCalled();
    await render("x".repeat(30_000));
    expect(textarea().getAttribute("aria-invalid")).toBe("false");
    expect(container.textContent).toContain("30,000 / 30,000 characters");
  });

  it("retains an overlong saved body, explains the error and allows shortening", async () => {
    const body = "x".repeat(30_001);
    await render(body);
    expect(textarea().value).toBe(body);
    expect(textarea().getAttribute("aria-invalid")).toBe("true");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "has not been truncated"
    );
    expect(onChange).not.toHaveBeenCalled();
    await change("Shortened");
    expect(onChange).toHaveBeenCalledWith("Shortened");
  });

  it("disables editing and ignores synthetic input while disabled", async () => {
    await render("Saved wording", true);
    expect(textarea().disabled).toBe(true);
    await change("Ignored synthetic input");
    expect(onChange).not.toHaveBeenCalled();
    await render("Saved wording", false);
    expect(textarea().value).toBe("Saved wording");
    await change("");
    expect(onChange).toHaveBeenCalledWith("");
  });

  it("lets the parent retain exact wording without a second local editor state", async () => {
    function Harness() {
      const [body, setBody] = useState("First");
      return (
        <AvowCompositionEditor
          body={body}
          disabled={false}
          onChange={value => {
            onChange(value);
            setBody(value);
          }}
        />
      );
    }
    await act(async () => root.render(<Harness />));
    await change("First\n\nSecond");
    expect(textarea().value).toBe("First\n\nSecond");
    expect(container.textContent).toContain("13 / 30,000 characters");
  });
});

const composedChange = vi.fn();
async function composer(initialBody: string, initialFormat?: "formatted-v1", disabled = false) {
  composedChange.mockReset();
  function Harness() {
    const [source, setSource] = useState<{ body: string; format?: "formatted-v1" }>({ body: initialBody, ...(initialFormat ? { format: initialFormat } : {}) });
    return <AvowCompositionEditor
      {...source} title="Synthetic page title" disabled={disabled}
      onChange={body => setSource(previous => ({ ...previous, body }))}
      onCompositionChange={next => { composedChange(next); setSource(next); }}
    />;
  }
  await act(async () => root.render(<Harness />));
}
function button(label: string) {
  return Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(button => button.textContent === label)!;
}
async function click(label: string) {
  await act(async () => button(label).click());
}
function select(start: number, end = start) {
  textarea().focus(); textarea().setSelectionRange(start, end);
}
async function key(key: string, modifiers: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean } = { ctrlKey: true }) {
  await act(async () => textarea().dispatchEvent(new KeyboardEvent("keydown", { key, ...modifiers, bubbles: true, cancelable: true })));
}
async function togglePreview(open: boolean) {
  await act(async () => {
    const details = container.querySelector("details")!;
    details.open = open;
    details.dispatchEvent(new Event("toggle"));
  });
}

describe("versioned native document composer", () => {
  it("does not parse or mount a closed plain preview while source edits stay immediate", async () => {
    const parse = vi.spyOn(compositionFormat, "parseComposition");
    const body = "# Literal\n**not bold**";
    await composer(body);
    const preview = container.querySelector("details")!;
    expect(preview.open).toBe(false);
    expect(preview.children).toHaveLength(1);
    expect(parse).not.toHaveBeenCalled();
    await change(`${body}\nLatest wording`);
    expect(textarea().value).toBe(`${body}\nLatest wording`);
    expect(parse).not.toHaveBeenCalled();
    expect(preview.children).toHaveLength(1);
    await togglePreview(true);
    expect(parse).toHaveBeenLastCalledWith(`${body}\nLatest wording`, undefined);
    expect(preview.textContent).toContain(`${body}\nLatest wording`);
    expect(preview.querySelector("strong,h2,li")).toBeNull();
    expect(composedChange).not.toHaveBeenCalled();
  });
  it("unmounts a closed formatted preview and skips parsing a valid 11,999-line edit until reopened", async () => {
    const parse = vi.spyOn(compositionFormat, "parseComposition");
    await composer("# Initial", "formatted-v1");
    const preview = container.querySelector("details")!;
    expect(preview.open).toBe(true);
    expect(preview.querySelector("h2")?.textContent).toBe("Initial");
    await togglePreview(false);
    parse.mockClear();
    const body = Array(11_999).fill("x").join("\n");
    await change(body);
    expect(textarea().value).toBe(body);
    expect(preview.open).toBe(false);
    expect(preview.children).toHaveLength(1);
    expect(container.querySelectorAll("*").length).toBeLessThan(100);
    expect(parse).not.toHaveBeenCalled();
    await change("# Latest\n**fresh**");
    expect(parse).not.toHaveBeenCalled();
    await togglePreview(true);
    expect(parse).toHaveBeenLastCalledWith("# Latest\n**fresh**", "formatted-v1");
    expect(preview.querySelector("h2")?.textContent).toBe("Latest");
    expect(preview.querySelector("strong")?.textContent).toBe("fresh");
  });
  it("keeps a manually closed preview closed during formatting and undo without losing selection", async () => {
    const parse = vi.spyOn(compositionFormat, "parseComposition");
    await composer("Exact words", "formatted-v1");
    await togglePreview(false);
    parse.mockClear();
    select(0, 5);
    await click("Bold");
    expect(textarea().value).toBe("**Exact** words");
    expect(document.activeElement).toBe(textarea());
    expect(textarea().selectionStart).toBe(0);
    expect(textarea().selectionEnd).toBe(9);
    await key("z");
    expect(textarea().value).toBe("Exact words");
    expect(document.activeElement).toBe(textarea());
    expect(textarea().selectionStart).toBe(0);
    expect(textarea().selectionEnd).toBe(5);
    expect(container.querySelector("details")!.open).toBe(false);
    expect(parse).not.toHaveBeenCalled();
    await togglePreview(true);
    expect(container.querySelector("details strong")).toBeNull();
    expect(container.querySelector("details")!.textContent).toContain("Exact words");
  });
  it("leaves plain template callers plain and never opts in on mount or a keyboard shortcut", async () => {
    await render("# Old literal\n**not bold**", false, true);
    expect(container.querySelector("button")).toBeNull();
    expect(container.querySelector("input,[contenteditable]")).toBeNull();
    await key("b");
    expect(onChange).not.toHaveBeenCalled();
    await composer("# Old literal\n**not bold**");
    expect(composedChange).not.toHaveBeenCalled();
    expect(button("Enable headings, bold & lists")).toBeDefined();
    expect(button("Bold")).toBeUndefined();
  });
  it("atomically opts in after escaping historical markup, and can undo back to the exact original source", async () => {
    const body = "# Literal\n**not bold**\n- Old bullet\n12. Old number\\path";
    await composer(body);
    select(0, 9);
    await click("Enable headings, bold & lists");
    expect(composedChange).toHaveBeenCalledOnce();
    expect(composedChange.mock.calls[0][0].format).toBe("formatted-v1");
    expect(textarea().value).toContain("\\# Literal");
    const preview = container.querySelector("details")!;
    expect(preview.open).toBe(true);
    expect(Array.from(preview.querySelectorAll(".min-h-6")).map(line => line.textContent)).toEqual(body.split("\n"));
    expect(preview.querySelector("strong,h2,li")).toBeNull();
    expect(container.querySelectorAll("input")).toHaveLength(0);
    expect(document.activeElement).toBe(textarea());
    expect(textarea().selectionStart).toBe(0);
    await click("Undo formatting");
    expect(composedChange).toHaveBeenLastCalledWith({ body });
    expect(textarea().value).toBe(body);
    expect(textarea().selectionStart).toBe(0);
    expect(textarea().selectionEnd).toBe(9);
  });
  it("formats selected words in real bold preview, restores focus and toggles without adding wording", async () => {
    await composer("First exact words.", "formatted-v1");
    select(6, 11);
    await click("Bold");
    expect(composedChange).toHaveBeenLastCalledWith({ body: "First **exact** words.", format: "formatted-v1" });
    expect(container.querySelector("details strong")?.textContent).toBe("exact");
    expect(document.activeElement).toBe(textarea());
    expect(textarea().selectionStart).toBe(6);
    await click("Bold");
    expect(textarea().value).toBe("First exact words.");
    expect(textarea().selectionStart).toBe(6);
    expect(textarea().selectionEnd).toBe(11);
  });
  it("supports bold keyboard shortcuts and immediate formatting undo without capturing ordinary text undo", async () => {
    await composer("Exact words", "formatted-v1");
    select(0, 5);
    await key("b", { metaKey: true });
    expect(textarea().value).toBe("**Exact** words");
    await key("z");
    expect(textarea().value).toBe("Exact words");
    await change("Edited text");
    expect(button("Undo formatting")).toBeUndefined();
    const event = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
    await act(async () => textarea().dispatchEvent(event));
    expect(event.defaultPrevented).toBe(false);
  });
  it("inserts only empty markers at a caret, with the caret ready for the user's own words", async () => {
    await composer("Before after", "formatted-v1");
    select(7);
    await click("Bold");
    expect(textarea().value).toBe("Before ****after");
    expect(textarea().selectionStart).toBe(9);
    expect(textarea().selectionEnd).toBe(9);
    expect(textarea().value).not.toContain("text");
  });
  it("formats selected lines as headings and flat lists, replacing styles and retaining manual numbering", async () => {
    await composer("First\nSecond\nThird", "formatted-v1");
    select(0, 12);
    await click("Bulleted list");
    expect(textarea().value).toBe("- First\n- Second\nThird");
    expect(container.querySelectorAll("details ul li")).toHaveLength(2);
    await click("Numbered list");
    expect(textarea().value).toBe("1. First\n2. Second\nThird");
    expect(container.querySelectorAll("details ol li")).toHaveLength(2);
    await click("Heading");
    expect(textarea().value).toBe("# First\n# Second\nThird");
    expect(container.querySelectorAll("details h2")).toHaveLength(2);
    await click("Heading");
    expect(textarea().value).toBe("First\nSecond\nThird");
    select(textarea().value.indexOf("Third"));
    await click("Subheading");
    expect(textarea().value).toBe("First\nSecond\n## Third");
    expect(container.querySelector("details h3")?.textContent).toBe("Third");
  });
  it("preserves CRLF source outside explicit formatting changes and maps textarea selection offsets", async () => {
    await composer("First\r\nSecond\r\nThird", "formatted-v1");
    select(6, 12);
    await click("Bold");
    expect(composedChange).toHaveBeenLastCalledWith({ body: "First\r\n**Second**\r\nThird", format: "formatted-v1" });
    expect(textarea().selectionStart).toBe(6);
    expect(textarea().selectionEnd).toBe(16);
  });
  it("rejects formatting overflow without truncating existing wording or half-enabling the version", async () => {
    const body = "*".repeat(20_000);
    await composer(body);
    await click("Enable headings, bold & lists");
    expect(textarea().value).toBe(body);
    expect(composedChange).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("no wording was changed");
    await composer("x".repeat(30_000), "formatted-v1");
    select(0, 1);
    await click("Bold");
    expect(textarea().value).toHaveLength(30_000);
    expect(composedChange).not.toHaveBeenCalled();
  });
  it("disables every formatting action and ignores synthetic keyboard and input events while busy", async () => {
    await composer("Exact words", "formatted-v1", true);
    select(0, 5);
    await click("Bold");
    await key("b");
    await change("Not allowed");
    expect(textarea().disabled).toBe(true);
    expect(Array.from(container.querySelectorAll("button")).every(button => button.disabled)).toBe(true);
    expect(composedChange).not.toHaveBeenCalled();
  });
  it("fails closed on an unknown version, with accessible help and saved text unchanged", async () => {
    await act(async () => root.render(<AvowCompositionEditor body="# Saved exact" format={"future" as any} onChange={onChange} onCompositionChange={composedChange} disabled={false} />));
    expect(textarea().disabled).toBe(true);
    expect(textarea().value).toBe("# Saved exact");
    expect(container.textContent).toContain("unsupported composition format");
    for (const referenced of textarea().getAttribute("aria-describedby")!.split(" ")) expect(document.getElementById(referenced)).not.toBeNull();
    expect(container.querySelector("button")).toBeNull();
  });
  it("renders a safe layout guide and no executed markup, links, media, final-PDF claims or second title field", async () => {
    await composer("# Heading\nBody **strong**.\n7. Item\n<script>fictional()</script> [x](javascript:fictional)", "formatted-v1");
    expect(container.querySelector("details h2")?.textContent).toBe("Heading");
    expect(container.querySelector("details strong")?.textContent).toBe("strong");
    expect(container.querySelector("details ol")?.getAttribute("start")).toBe("7");
    expect(container.querySelector("details li")?.getAttribute("value")).toBe("7");
    expect(container.querySelector("script,a,img,iframe,[contenteditable],input")).toBeNull();
    expect(container.textContent).toContain("Authoring preview · not the generated PDF");
    expect(container.textContent).toContain("Synthetic page title");
    expect(container.textContent).not.toMatch(/autosav|saved automatically|localStorage/i);
  });
});

describe("multi-line formatting source edits", () => {
  it("bolds and unbolds selected nonempty lines without inventing content or losing blank paragraphs", async () => {
    await composer("First\n\nSecond", "formatted-v1");
    select(0, textarea().value.length);
    await click("Bold");
    expect(textarea().value).toBe("**First**\n\n**Second**");
    expect(Array.from(container.querySelectorAll("details strong")).map(node => node.textContent)).toEqual(["First", "Second"]);
    await click("Bold");
    expect(textarea().value).toBe("First\n\nSecond");
    expect(container.querySelector("details strong")).toBeNull();
  });
});
