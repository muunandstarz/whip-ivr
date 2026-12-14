// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, useOptionalTheme, useTheme, type Theme } from "./ThemeContext";

// Real React provider and DOM; only local, synthetic browser storage is used.
let host: HTMLDivElement;
let root: Root;
let originalClasses: string;
const storageKey = "whip-theme";

function Consumer() {
  const { theme, setTheme, toggleTheme, switchable } = useTheme();
  return (
    <>
      <output data-switchable={switchable}>{theme}</output>
      {(["light", "dark", "high-contrast"] as Theme[]).map(value => (
        <button key={value} type="button" onClick={() => setTheme(value)}>{value}</button>
      ))}
      <button type="button" onClick={toggleTheme}>Legacy toggle</button>
    </>
  );
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Network forbidden in theme tests"); }));
  localStorage.clear();
  originalClasses = document.documentElement.className;
  document.documentElement.className = "unrelated dark high-contrast";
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

async function render() {
  await act(async () => root.render(<ThemeProvider><Consumer /></ThemeProvider>));
}
async function click(label: string) {
  const button = Array.from(host.querySelectorAll("button")).find(node => node.textContent === label)!;
  await act(async () => button.click());
}
function expectTheme(theme: Theme) {
  expect(host.querySelector("output")?.textContent).toBe(theme);
  expect(document.documentElement.classList.contains("dark")).toBe(theme === "dark");
  expect(document.documentElement.classList.contains("high-contrast")).toBe(theme === "high-contrast");
  expect(document.documentElement.classList.contains("unrelated")).toBe(true);
}
async function remount() {
  await act(async () => root.unmount());
  root = createRoot(host);
  await render();
}

describe("ThemeProvider", () => {
  it("defaults to light, retains switchable, and removes stale theme classes only", async () => {
    await render();
    expectTheme("light");
    expect(host.querySelector("output")?.getAttribute("data-switchable")).toBe("true");
    expect(localStorage.getItem(storageKey)).toBe("light");
  });

  it.each(["light", "dark", "high-contrast"] as const)("restores valid stored %s on mount and remount", async theme => {
    localStorage.setItem(storageKey, theme);
    await render();
    expectTheme(theme);
    await remount();
    expectTheme(theme);
    expect(localStorage.getItem(storageKey)).toBe(theme);
  });

  it("persists changes under the existing key and restores them on a fresh provider", async () => {
    const write = vi.spyOn(localStorage, "setItem");
    await render();
    await click("dark");
    expectTheme("dark");
    expect(write).toHaveBeenLastCalledWith(storageKey, "dark");
    await remount();
    expectTheme("dark");
    await click("high-contrast");
    expectTheme("high-contrast");
    expect(localStorage.getItem(storageKey)).toBe("high-contrast");
    await remount();
    expectTheme("high-contrast");
    await click("light");
    expectTheme("light");
    expect(localStorage.getItem(storageKey)).toBe("light");
    expect(write.mock.calls.every(([key]) => key === storageKey)).toBe(true);
  });

  it("preserves the reversible legacy toggle and high-contrast-to-light behavior", async () => {
    await render();
    await click("Legacy toggle");
    expectTheme("dark");
    await click("Legacy toggle");
    expectTheme("light");
    await click("high-contrast");
    await click("Legacy toggle");
    expectTheme("light");
  });

  it.each(["", "system", "DARK", "undefined", '"dark"', "__proto__"])("defaults invalid stored value %j to light", async stored => {
    localStorage.setItem(storageKey, stored);
    await render();
    expectTheme("light");
    expect(localStorage.getItem(storageKey)).toBe("light");
    await click("dark");
    expectTheme("dark");
  });

  it("falls back to light after a storage read error and still permits persistence", async () => {
    vi.spyOn(localStorage, "getItem").mockImplementation(() => { throw new Error("Blocked read"); });
    const write = vi.spyOn(localStorage, "setItem");
    await render();
    expectTheme("light");
    await click("dark");
    expectTheme("dark");
    expect(write).toHaveBeenLastCalledWith(storageKey, "dark");
  });

  it("restores high contrast and keeps applying changes when storage writes fail", async () => {
    localStorage.setItem(storageKey, "high-contrast");
    vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("Quota exceeded"); });
    await render();
    expectTheme("high-contrast");
    for (const theme of ["dark", "light", "high-contrast"] as const) {
      await click(theme);
      expectTheme(theme);
    }
  });

  it("works in memory when the storage API is unavailable", async () => {
    vi.stubGlobal("localStorage", undefined);
    await render();
    expectTheme("light");
    await click("Legacy toggle");
    expectTheme("dark");
    await click("high-contrast");
    expectTheme("high-contrast");
  });

  it("works in memory when accessing the storage property itself throws", async () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => { throw new Error("Storage denied"); });
    await render();
    expectTheme("light");
    await click("dark");
    expectTheme("dark");
  });

  it("provides an optional hook without weakening the required hook outside a provider", async () => {
    function OptionalConsumer() {
      return <output>{useOptionalTheme() ? "provided" : "absent"}</output>;
    }
    await act(async () => root.render(<OptionalConsumer />));
    expect(host.textContent).toBe("absent");
    expect(() => renderToString(<Consumer />)).toThrow("useTheme must be used within ThemeProvider");
  });
});
