// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, useTheme } from "@/contexts/ThemeContext";
import { AvowThemeToggle } from "./AvowThemeToggle";

let host: HTMLDivElement;
let root: Root;
let originalClasses: string;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Network forbidden in theme toggle tests"); }));
  localStorage.clear();
  originalClasses = document.documentElement.className;
  document.documentElement.classList.remove("dark", "high-contrast");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.documentElement.className = originalClasses;
  expect(fetch).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function render(node = <ThemeProvider><AvowThemeToggle /></ThemeProvider>) {
  await act(async () => root.render(node));
}
function button() { return host.querySelector<HTMLButtonElement>("button")!; }
async function click() { await act(async () => button().click()); }
function expectState(dark: boolean) {
  const action = dark ? "Switch to light mode" : "Switch to dark mode";
  expect(button().getAttribute("aria-label")).toBe(action);
  expect(button().title).toBe(action);
  expect(button().getAttribute("aria-pressed")).toBe(String(dark));
  expect(button().querySelector(dark ? ".lucide-sun" : ".lucide-moon")).not.toBeNull();
  expect(button().querySelector(dark ? ".lucide-moon" : ".lucide-sun")).toBeNull();
  expect(button().querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  expect(document.documentElement.classList.contains("dark")).toBe(dark);
}

function ThemeReadout() {
  return <output>{useTheme().theme}</output>;
}

describe("AvowThemeToggle", () => {
  it("renders a compact, keyboard-focusable icon button with an explicit action and state", async () => {
    await render();
    expectState(false);
    expect(button().type).toBe("button");
    expect(button().classList.contains("size-11")).toBe(true);
    expect(button().classList.contains("size-9")).toBe(false);
    expect(button().textContent).toBe("");
    expect(button().querySelectorAll("svg")).toHaveLength(1);
    expect(button().tabIndex).toBe(0);
    button().focus();
    expect(document.activeElement).toBe(button());
  });

  it("reversibly changes the real shared theme, icon, label, title, pressed state, and persistence", async () => {
    await render(<ThemeProvider><AvowThemeToggle /><ThemeReadout /></ThemeProvider>);
    expectState(false);
    await click();
    expectState(true);
    expect(host.querySelector("output")?.textContent).toBe("dark");
    expect(localStorage.getItem("whip-theme")).toBe("dark");
    await click();
    expectState(false);
    expect(host.querySelector("output")?.textContent).toBe("light");
    expect(localStorage.getItem("whip-theme")).toBe("light");
  });

  it("restores a dark choice after unmounting and mounting a fresh provider", async () => {
    await render();
    await click();
    await act(async () => root.unmount());
    document.documentElement.classList.remove("dark");
    root = createRoot(host);
    await render();
    expectState(true);
    await click();
    expectState(false);
  });

  it("restores high contrast without changing it until the explicit dark action", async () => {
    localStorage.setItem("whip-theme", "high-contrast");
    await render();
    expect(document.documentElement.classList.contains("high-contrast")).toBe(true);
    expect(localStorage.getItem("whip-theme")).toBe("high-contrast");
    expectState(false);
    await click();
    expectState(true);
    expect(document.documentElement.classList.contains("high-contrast")).toBe(false);
    expect(localStorage.getItem("whip-theme")).toBe("dark");
    await click();
    expectState(false);
    expect(document.documentElement.classList.contains("high-contrast")).toBe(false);
  });

  it("uses light for invalid stored values and remains reversible", async () => {
    localStorage.setItem("whip-theme", "system");
    await render();
    expectState(false);
    expect(localStorage.getItem("whip-theme")).toBe("light");
    await click();
    expectState(true);
    await click();
    expectState(false);
  });

  it.each(["unavailable", "read and write errors"] as const)("remains usable with %s storage", async failure => {
    if (failure === "unavailable") {
      vi.stubGlobal("localStorage", undefined);
    } else {
      vi.spyOn(localStorage, "getItem").mockImplementation(() => { throw new Error("Blocked read"); });
      vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("Blocked write"); });
    }
    await render();
    expectState(false);
    await click();
    expectState(true);
    await click();
    expectState(false);
  });

  it("never submits an enclosing form", async () => {
    const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
    await render(<ThemeProvider><form onSubmit={submit}><AvowThemeToggle /></form></ThemeProvider>);
    expect(button().type).toBe("button");
    await click();
    expectState(true);
    expect(submit).not.toHaveBeenCalled();
  });

  it("renders nothing outside the provider without storage work or throwing", async () => {
    const read = vi.spyOn(localStorage, "getItem");
    const write = vi.spyOn(localStorage, "setItem");
    await render(<AvowThemeToggle />);
    expect(host.childNodes).toHaveLength(0);
    expect(read).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });
});
