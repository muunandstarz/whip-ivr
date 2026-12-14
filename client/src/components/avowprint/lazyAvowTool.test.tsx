// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lazyAvowTool } from "./lazyAvowTool";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) vi.stubEnv(key, "");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
async function render(node: React.ReactNode) { await act(async () => root.render(node)); }
async function settled(text: string) { await vi.waitFor(async () => { await act(async () => {}); expect(host.textContent).toContain(text); }); }

describe("stable AvowPrint tool boundary", () => {
  it("keeps sibling input/focus and loaded-tool local input stable across pending and resolved parent updates", async () => {
    let resolve!: (value: { default: React.ComponentType<{ label: string }> }) => void;
    const ready = new Promise<{ default: React.ComponentType<{ label: string }> }>(done => { resolve = done; });
    const mounted = vi.fn(); const unmounted = vi.fn(); const load = vi.fn(() => ready);
    const Deferred = lazyAvowTool("Synthetic tool", load);
    function Tool({ label }: { label: string }) {
      const [text, setText] = React.useState("Unsaved child wording");
      React.useEffect(() => { mounted(); return () => { unmounted(); }; }, []);
      return <label>{label}<input aria-label="Tool wording" value={text} onChange={event => setText(event.target.value)} /></label>;
    }
    const screen = (label: string) => <><input aria-label="Existing draft" defaultValue="Unsaved sibling" /><Deferred label={label} /></>;
    await render(screen("First")); await settled("Opening synthetic tool…");
    const sibling = host.querySelector<HTMLInputElement>('[aria-label="Existing draft"]')!; sibling.focus(); sibling.setSelectionRange(2, 5);
    await render(screen("Second")); expect(host.querySelector('[aria-label="Existing draft"]')).toBe(sibling); expect(document.activeElement).toBe(sibling); expect(sibling.selectionStart).toBe(2);
    await act(async () => { resolve({ default: Tool }); await ready; }); await settled("Second");
    const input = host.querySelector<HTMLInputElement>('[aria-label="Tool wording"]')!; input.focus(); input.setSelectionRange(3, 7);
    await render(screen("Third"));
    expect(host.querySelector('[aria-label="Tool wording"]')).toBe(input); expect(input.value).toBe("Unsaved child wording"); expect(document.activeElement).toBe(input); expect(input.selectionStart).toBe(3);
    expect(host.querySelector('[aria-label="Existing draft"]')).toBe(sibling);
    expect(load).toHaveBeenCalledOnce(); expect(mounted).toHaveBeenCalledOnce(); expect(unmounted).not.toHaveBeenCalled();
  });

  it("shows an import rejection locally and never silently returns an empty tool or automatically retries", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const load = vi.fn(async (): Promise<{ default: React.ComponentType<{}> }> => { throw new Error("Synthetic chunk rejection"); });
    const Deferred = lazyAvowTool("Field editor", load);
    const screen = <><input aria-label="Retained title" defaultValue="Keep unsaved text" /><Deferred /></>;
    await render(screen); await settled("Field editor could not open.");
    const title = host.querySelector<HTMLInputElement>('[aria-label="Retained title"]')!;
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Save any available draft edits before manually refreshing");
    expect(host.querySelector('[role="alert"] button')).toBeNull();
    await render(screen); expect(host.querySelector('[aria-label="Retained title"]')).toBe(title); expect(title.value).toBe("Keep unsaved text");
    expect(load).toHaveBeenCalledOnce(); expect(log).toHaveBeenCalled();
  });

  it("also surfaces a tool render failure instead of hiding it or discarding sibling input", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const Deferred = lazyAvowTool("PDF preview", async () => ({ default: function Broken() { throw new Error("Synthetic tool render failure"); } }));
    await render(<><input aria-label="Retained claimant" defaultValue="Synthetic claimant" /><Deferred /></>);
    await settled("PDF preview could not open.");
    expect(host.querySelector<HTMLInputElement>('[aria-label="Retained claimant"]')!.value).toBe("Synthetic claimant");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("no action was retried");
  });
});
