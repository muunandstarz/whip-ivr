// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LouDeskCalculator from "./LouDeskCalculator";

let host: HTMLDivElement, root: Root;
const popup = () => {
  const events = new EventTarget();
  const child = { document: document.implementation.createHTMLDocument(""), closed: false, opener: window, focus: vi.fn(), close: vi.fn(() => { child.closed = true; }), addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events) };
  return child;
};
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<LouDeskCalculator />));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.documentElement.className = ""; });
function button(name: string, doc: ParentNode = document) { return Array.from(doc.querySelectorAll<HTMLButtonElement>("button")).find(item => (item.getAttribute("aria-label") || item.textContent?.trim()) === name)!; }
async function click(name: string, doc: ParentNode = document) { const node = button(name, doc); expect(node, name).toBeTruthy(); await act(async () => node.click()); }
async function type(value: string, doc: ParentNode = document) {
  const input = doc.querySelector<HTMLInputElement>('input')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
const result = (doc: ParentNode = document) => doc.querySelector("output")?.textContent;

describe("regular calculator icon beside Add to demand", () => {
  it("starts as one small named icon, with no extra section or calculator inputs", async () => {
    expect(document.querySelector("input")).toBeNull();
    expect(host.querySelectorAll("button")).toHaveLength(1);
    expect(button("Calculator").textContent).toBe("");
    expect(button("Calculator").getAttribute("aria-expanded")).toBe("false");
    await click("Calculator");
    expect(document.querySelector('section[aria-label="Scratch calculator"]')).not.toBeNull();
    expect(document.querySelector('[data-slot="popover-content"]')?.className).toContain('max-h-[min(85dvh,var(--radix-popover-content-available-height))]');
    expect(document.body.textContent).toContain("enter verified results into the demand yourself");
    expect(button("Pop out")).toBeTruthy();
  });
  it("evaluates expressions on Enter, clears on Escape and retains state while closed", async () => {
    await click("Calculator"); await type("14 * 57 + 25");
    await act(async () => document.querySelector("input")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(result()).toBe("823"); await click("Close calculator"); await click("Calculator"); expect(result()).toBe("823");
    await act(async () => document.querySelector("input")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(document.querySelector("input")!.value).toBe(""); expect(result()).toBe("—");
  });
  it("supports visible subtract, multiply, decimal and backspace keys", async () => {
    await click("Calculator");
    for (const key of ["9", "Subtract", "2", "Multiply", "3", "Decimal point", "1", "Backspace", "Backspace"]) await click(key);
    await click("Calculate ="); expect(result()).toBe("3"); await click("Clear"); expect(document.querySelector("input")!.value).toBe("");
  });
  it("shows expression errors without replacing input or retaining a stale result", async () => {
    await click("Calculator"); await type("2+3"); await click("Calculate ="); expect(result()).toBe("5");
    await type("5 / 0"); await click("Calculate ="); expect(document.querySelector('[role="alert"]')).not.toBeNull(); expect(result()).toBe("—"); expect(document.querySelector("input")!.value).toBe("5 / 0");
    await type("2".repeat(161)); expect(document.querySelector('[role="alert"]')?.textContent).toContain("160"); expect(document.querySelector("input")!.value).toBe("5 / 0");
  });
  it.each([null, "throw"])("keeps the popover usable if window.open is unavailable: %s", async mode => {
    vi.spyOn(window, "open").mockImplementation(() => { if (mode === "throw") throw new Error("blocked"); return null; });
    await click("Calculator"); await click("Pop out"); expect(document.querySelector('[role="status"]')?.textContent).toContain("Use the calculator here");
    await type("200 * 10%"); await click("Calculate ="); expect(result()).toBe("20");
  });
  it("moves one live calculator to a window, copies styles/theme and brings back the same calculation", async () => {
    const style = document.createElement("style"); style.textContent = ".test-style { color: red; }"; document.head.append(style);
    const child = popup(); vi.spyOn(window, "open").mockReturnValue(child as unknown as Window);
    await click("Calculator"); await type("12 / 4"); await click("Calculate =");
    await click("Pop out"); expect(window.open).toHaveBeenCalledWith("", "_blank", expect.stringContaining("popup"));
    expect(child.opener).toBeNull(); expect(child.document.title).toBe("Calculator · Claims Desk");
    expect(document.querySelector("input")).toBeNull(); expect(child.document.querySelector("input")!.value).toBe("12 / 4"); expect(result(child.document)).toBe("3");
    expect(child.document.head.textContent).toContain(".test-style");
    await act(async () => { document.documentElement.className = "dark"; await new Promise(done => setTimeout(done, 0)); });
    expect(child.document.documentElement.className).toBe("dark");
    await type("6 * 7", child.document); await click("Calculate =", child.document); expect(result(child.document)).toBe("42");
    await click("Bring back", child.document); expect(child.close).toHaveBeenCalledTimes(1); expect(result()).toBe("42"); expect(document.querySelector("input")!.value).toBe("6 * 7"); style.remove();
  });
  it("uses its icon to focus the open calculator instead of creating duplicates", async () => {
    const child = popup(); vi.spyOn(window, "open").mockReturnValue(child as unknown as Window);
    await click("Calculator"); await click("Pop out"); await click("Focus calculator");
    expect(window.open).toHaveBeenCalledTimes(1); expect(child.focus).toHaveBeenCalledTimes(2);
    expect(host.querySelectorAll("button")).toHaveLength(1);
  });
  it("restores the popover after manual close and closes owned windows on unmount", async () => {
    const child = popup(); vi.spyOn(window, "open").mockReturnValue(child as unknown as Window);
    await click("Calculator"); await type("5+5"); await click("Calculate ="); await click("Pop out");
    await act(async () => { child.closed = true; child.dispatchEvent(new Event("pagehide")); });
    expect(result()).toBe("10"); expect(document.querySelector('[role="status"]')?.textContent).toContain("retained");
    const next = popup(); vi.spyOn(window, "open").mockReturnValue(next as unknown as Window); await click("Pop out");
    await act(async () => root.render(null)); expect(next.close).toHaveBeenCalledTimes(1);
  });
});
