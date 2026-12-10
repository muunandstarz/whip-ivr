// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACADEMY_TOOLS, toolMediaReady } from "@shared/academyToolsCatalog";
import AcademyWalkthroughSpotlight from "./AcademyWalkthroughSpotlight";
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
describe("Academy walkthrough discovery", () => {
  it("lists all ten ready titles, exact direct links and durations on the Academy homepage without loading media", async () => {
    await act(async () => root.render(React.createElement(AcademyWalkthroughSpotlight, { variant: "academy" })));
    const ready = ACADEMY_TOOLS.filter(toolMediaReady);
    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>(".aw-video-link"));
    expect(ready).toHaveLength(10); expect(links).toHaveLength(10);
    expect(container.textContent).toContain("10 videos available");
    for (const [index, module] of ready.entries()) {
      expect(links[index].textContent).toContain(module.title);
      expect(links[index].getAttribute("aria-label")).toBe(`Watch: ${module.title}`);
      expect(links[index].getAttribute("href")).toBe(`/training?collection=tools&video=${module.id}`);
      expect(links[index].textContent).toContain(`${Math.ceil(module.media.duration / 60)} min`);
    }
    expect(container.querySelector(".aw-browse")?.getAttribute("href")).toBe("/training?collection=tools");
    expect(container.querySelector("video, audio, iframe, details")).toBeNull();
    expect(container.textContent).not.toMatch(/watched|passed|not started|in progress/i);
    expect(container.querySelector("section")?.getAttribute("aria-labelledby")).toBe(container.querySelector("h2")?.id);
  });
  it("supports in-Academy actions without credit, auto-play or competing navigation anchors", async () => {
    const onOpen = vi.fn(); const onBrowse = vi.fn();
    await act(async () => root.render(React.createElement(AcademyWalkthroughSpotlight, { onOpen, onBrowse })));
    expect(onOpen).not.toHaveBeenCalled(); expect(onBrowse).not.toHaveBeenCalled();
    const buttons = container.querySelectorAll<HTMLButtonElement>(".aw-video-link");
    await act(async () => buttons[8].click());
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith("tools-claims-pulse", "overlay");
    await act(async () => container.querySelector<HTMLButtonElement>(".aw-browse")!.click());
    expect(onBrowse).toHaveBeenCalledOnce(); expect(container.querySelector("a, video, audio, iframe")).toBeNull();
  });
  it("collapses and expands all ten videos without opening media or requesting credit", async () => {
    const onOpen = vi.fn();
    await act(async () => root.render(React.createElement(AcademyWalkthroughSpotlight, { onOpen })));
    const toggle = container.querySelector<HTMLButtonElement>(".aw-collapse")!;
    const list = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(list.hidden).toBe(false);
    await act(async () => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(list.hidden).toBe(true);
    expect(container.querySelectorAll(".aw-video-link")).toHaveLength(10);
    await act(async () => toggle.click());
    expect(list.hidden).toBe(false);
    expect(onOpen).not.toHaveBeenCalled();
    expect(container.querySelector("video, audio, iframe")).toBeNull();
  });
  it.each([["Side panel", "side"], ["Corner player", "corner"], ["Open training page", "page"]])("opens the explicit %s action without competing links", async (label, mode) => {
    const onOpen = vi.fn();
    await act(async () => root.render(React.createElement(AcademyWalkthroughSpotlight, { onOpen })));
    const button = container.querySelector<HTMLButtonElement>(`[data-walkthrough-id="tools-driveplus"] [aria-label^="${label}:"]`)!;
    await act(async () => button.click());
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith("tools-driveplus", mode);
    expect(container.querySelector("a button, button button, video, audio, iframe")).toBeNull();
  });
});
