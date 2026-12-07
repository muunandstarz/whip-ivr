// @vitest-environment happy-dom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { Input } from "./input";
import { Textarea } from "./textarea";
import { Select, SelectTrigger, SelectValue } from "./select";
import { InputGroup, InputGroupInput } from "./input-group";

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("shared form readability preserves control contracts", () => {
  it("keeps editable inputs editable and preserves explicit read-only, disabled and invalid attributes", async () => {
    await act(async () => root.render(React.createElement("div", null,
      React.createElement(Input, { id: "editable", placeholder: "Enter claim" }),
      React.createElement(Input, { id: "readonly", readOnly: true, value: "Verified" }),
      React.createElement(Input, { id: "disabled", disabled: true, defaultValue: "Unavailable" }),
      React.createElement(Input, { id: "invalid", "aria-invalid": true }),
      React.createElement(Textarea, { id: "notes", placeholder: "Add notes" }),
      React.createElement(Textarea, { id: "locked-notes", readOnly: true, value: "Source notes" }),
    )));
    const input = container.querySelector<HTMLInputElement>("#editable")!;
    expect(input.disabled).toBe(false);
    expect(input.readOnly).toBe(false);
    expect(input.placeholder).toBe("Enter claim");
    expect(input.classList.contains("claimsdesk-control")).toBe(true);
    expect(input.classList.contains("bg-transparent")).toBe(false);
    expect(input.classList.contains("disabled:opacity-50")).toBe(false);
    expect(container.querySelector<HTMLInputElement>("#readonly")!.readOnly).toBe(true);
    expect(container.querySelector<HTMLInputElement>("#disabled")!.disabled).toBe(true);
    expect(container.querySelector("#invalid")!.getAttribute("aria-invalid")).toBe("true");
    expect(container.querySelector<HTMLTextAreaElement>("#notes")!.readOnly).toBe(false);
    expect(container.querySelector<HTMLTextAreaElement>("#locked-notes")!.readOnly).toBe(true);
    for (const control of container.querySelectorAll("input, textarea")) {
      expect(control.classList.contains("print:bg-transparent")).toBe(true);
      expect(control.classList.contains("print:border-input")).toBe(true);
    }
  });

  it("preserves caller color overrides and transparent grouped children", async () => {
    await act(async () => root.render(React.createElement("div", null,
      React.createElement(Input, { id: "toolbar", className: "bg-white/5 border-white/25 text-white" }),
      React.createElement(InputGroup, null, React.createElement(InputGroupInput, { id: "grouped" })),
      React.createElement(Select, { disabled: true }, React.createElement(SelectTrigger, { id: "choice" }, React.createElement(SelectValue, { placeholder: "Choose" }))),
    )));
    const toolbar = container.querySelector("#toolbar")!;
    expect(toolbar.classList.contains("bg-white/5")).toBe(true);
    expect(toolbar.classList.contains("text-white")).toBe(true);
    expect(container.querySelector("#grouped")!.classList.contains("bg-transparent")).toBe(true);
    expect(container.querySelector('[data-slot="input-group"]')!.classList.contains("claimsdesk-control")).toBe(true);
    const choice = container.querySelector<HTMLButtonElement>("#choice")!;
    expect(choice.disabled).toBe(true);
    expect(choice.classList.contains("claimsdesk-control")).toBe(true);
  });

  it("keeps keyboard callbacks working while blocking composing Enter", async () => {
    const onKeyDown = vi.fn();
    await act(async () => root.render(React.createElement(Input, { onKeyDown })));
    const input = container.querySelector("input")!;
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true }));
    });
    expect(onKeyDown).not.toHaveBeenCalled();
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
    });
    expect(onKeyDown).toHaveBeenCalledOnce();
  });
});
