// @vitest-environment happy-dom
import React, { act, StrictMode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AvowCompositionEditor } from "./AvowCompositionEditor";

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
