// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AvowWalkthrough, type AvowWalkthroughKind } from "./AvowWalkthrough";

let host: HTMLDivElement;
let root: Root;
let pause: ReturnType<typeof vi.spyOn>;
let load: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  load = vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });
async function render(kind: AvowWalkthroughKind) {
  await act(async () => root.render(<><input aria-label="Unsaved draft" defaultValue="Keep this edit" /><AvowWalkthrough kind={kind} /></>));
}
function button(text: string) { return Array.from(document.querySelectorAll("button")).find(node => node.textContent?.includes(text))!; }
async function click(node: HTMLElement) { await act(async () => { node.click(); }); }

describe("AvowPrint in-page walkthrough", () => {
  it.each([["total_loss", "total-loss", "Total Loss Settlement & AvowPrint"], ["standalone", "standalone", "Standalone AvowPrint"]] as const)("opens the correct %s video without navigation or autoplay", async (kind, id, title) => {
    await render(kind);
    expect(document.querySelector("video")).toBeNull();
    expect(host.querySelector("a")).toBeNull();
    await click(button("Watch walkthrough"));
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(title);
    const video = document.querySelector("video")!;
    expect(video.getAttribute("src")).toBe(`/api/avowprint/walkthroughs/${id}/video`);
    expect(video.controls).toBe(true);
    expect(video.hasAttribute("autoplay")).toBe(false);
    expect(video.getAttribute("preload")).toBe("metadata");
    expect(video.hasAttribute("playsinline")).toBe(true);
    expect(video.querySelector("track")?.getAttribute("src")).toBe(`/api/avowprint/walkthroughs/${id}/captions`);
    expect(video.querySelector("track")?.getAttribute("kind")).toBe("captions");
    const transcript = document.querySelector<HTMLAnchorElement>('a[href$="/transcript"]')!;
    expect(transcript.getAttribute("href")).toBe(`/api/avowprint/walkthroughs/${id}/transcript`);
    expect(transcript.rel).toBe("noopener noreferrer");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("unsaved work");
  });
  it("closes and pauses without replacing the underlying draft or leaving a player behind", async () => {
    await render("standalone");
    const draft = host.querySelector("input")!; draft.value = "Changed, not saved";
    const trigger = button("Watch walkthrough");
    await click(trigger); await click(button("Close"));
    expect(pause).toHaveBeenCalled();
    expect(document.querySelector("video")).toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(host.querySelector("input")).toBe(draft);
    expect(draft.value).toBe("Changed, not saved");
    await click(trigger);
    expect(document.querySelectorAll("video")).toHaveLength(1);
  });
  it("offers a genuine reload on a media error and clears the error on recovery", async () => {
    await render("total_loss"); await click(button("Watch walkthrough"));
    const video = document.querySelector("video")!;
    await act(async () => video.dispatchEvent(new Event("error")));
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("could not load");
    await click(button("Retry video")); expect(load).toHaveBeenCalledTimes(1);
    await act(async () => video.dispatchEvent(new Event("loadeddata")));
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });
  it("pauses when the parent workspace unmounts", async () => {
    await render("standalone"); await click(button("Watch walkthrough")); pause.mockClear();
    await act(async () => root.render(<p>Account changed</p>));
    expect(pause).toHaveBeenCalled(); expect(document.querySelector("video")).toBeNull();
  });
});
