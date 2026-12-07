// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACADEMY_TOOLS } from "@shared/academyToolsCatalog";
import type { AcademyVideoView } from "@shared/academyToolsNavigation";
import AcademyVideoWorkspace from "./AcademyVideoWorkspace";

const mutations = vi.hoisted(() => ({ start: vi.fn(), report: vi.fn(), acknowledge: vi.fn() }));
vi.mock("@/lib/trpc", () => ({ trpc: { training: {
  startToolModule: { useMutation: () => ({ mutateAsync: mutations.start }) },
  reportToolPlayback: { useMutation: () => ({ mutateAsync: mutations.report }) },
  acknowledgeToolModule: { useMutation: () => ({ mutateAsync: mutations.acknowledge }) },
} } }));
import ClaimsAcademyToolPlayer from "./ClaimsAcademyToolPlayer";

const modes = ["page", "overlay", "side", "corner"] as const;
const modeLabels: Record<AcademyVideoView, string> = {
  page: "Full training page", overlay: "Overlay", side: "Side panel", corner: "Corner player",
};
let root: Root;
let container: HTMLDivElement;
let outside: HTMLButtonElement;
const onClose = vi.fn();
const onViewChange = vi.fn();
const onEnded = vi.fn();
const onPlaying = vi.fn();
let play: ReturnType<typeof vi.spyOn>;
let pause: ReturnType<typeof vi.spyOn>;
let load: ReturnType<typeof vi.spyOn>;

const child = () => React.createElement("section", null,
  React.createElement("h2", { id: "academy-tool-title" }, "Approved walkthrough"),
  React.createElement("video", { controls: true, tabIndex: 0, preload: "none", onEnded, onPlaying }),
  React.createElement("button", { type: "button", "data-testid": "last-control" }, "Transcript"),
);
async function render(view: AcademyVideoView, callbacks = { onClose, onViewChange }) {
  await act(async () => root.render(React.createElement(AcademyVideoWorkspace, {
    view, ...callbacks, children: child(),
  })));
}
const surface = () => container.querySelector<HTMLDivElement>(".ca-video-surface")!;
const video = () => container.querySelector<HTMLVideoElement>("video")!;
const button = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
async function click(element: HTMLElement) { await act(async () => element.click()); }
async function key(key: string, shiftKey = false) {
  const event = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
  await act(async () => document.activeElement!.dispatchEvent(event));
  return event;
}
function assertSingleVideo(original: HTMLVideoElement) {
  expect(document.querySelectorAll("video")).toHaveLength(1);
  expect(video()).toBe(original);
  expect(original.isConnected).toBe(true);
}
function assertNoImplicitMediaActivity() {
  expect(play).not.toHaveBeenCalled();
  expect(pause).not.toHaveBeenCalled();
  expect(load).not.toHaveBeenCalled();
  expect(onPlaying).not.toHaveBeenCalled();
  expect(onEnded).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  load = vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  // happy-dom has no layout: mock only this workspace's candidate controls, not global visibility.
  const nativeRects = HTMLElement.prototype.getClientRects;
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function (this: HTMLElement) {
    if (this.closest(".ca-video-surface") && this.matches("button, video, a[href], input, select, [tabindex]")) {
      return [new DOMRect(0, 0, 100, 30)] as unknown as DOMRectList;
    }
    return nativeRects.call(this);
  });
  outside = document.createElement("button");
  outside.textContent = "Open walkthrough";
  container = document.createElement("div");
  document.body.append(outside, container);
  root = createRoot(container);
  outside.focus();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  outside.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Academy video workspace presentation and callbacks", () => {
  it("keeps exactly the same video and playback state through all four modes and back", async () => {
    await render("page");
    const original = video();
    const originalSurface = surface();
    original.currentTime = 42.25;
    original.volume = 0.35;
    original.playbackRate = 1.5;
    for (const mode of [...modes, ...[...modes].reverse()]) {
      await render(mode);
      assertSingleVideo(original);
      expect(surface()).toBe(originalSurface);
      expect(container.querySelector("[data-video-view]")?.getAttribute("data-video-view")).toBe(mode);
      expect(original.currentTime).toBe(42.25);
      expect(original.volume).toBe(0.35);
      expect(original.playbackRate).toBe(1.5);
      expect(original.autoplay).toBe(false);
      expect(original.hasAttribute("autoplay")).toBe(false);
      for (const candidate of modes) expect(button(modeLabels[candidate]).getAttribute("aria-pressed")).toBe(String(candidate === mode));
    }
    expect(onViewChange).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    assertNoImplicitMediaActivity();
  });

  it("routes every mode button through the controlled callback without moving or duplicating the video", async () => {
    let current: AcademyVideoView = "page";
    const change = vi.fn((next: AcademyVideoView) => { current = next; });
    await render(current, { onClose, onViewChange: change });
    const original = video();
    for (const next of ["overlay", "side", "corner", "page"] as const) {
      const previous = current;
      await click(button(modeLabels[next]));
      expect(change).toHaveBeenLastCalledWith(next);
      // Presentation is owned by the caller; the click alone must not change it.
      expect(container.querySelector("[data-video-view]")?.getAttribute("data-video-view")).toBe(previous);
      assertSingleVideo(original);
      await render(current, { onClose, onViewChange: change });
      assertSingleVideo(original);
    }
    expect(change.mock.calls).toEqual([["overlay"], ["side"], ["corner"], ["page"]]);
    expect(onClose).not.toHaveBeenCalled();
    assertNoImplicitMediaActivity();
  });

  it.each(modes)("provides an explicit Close callback in %s without owning video completion", async mode => {
    await render(mode);
    const original = video();
    await click(button("Close video"));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onViewChange).not.toHaveBeenCalled();
    assertSingleVideo(original);
    assertNoImplicitMediaActivity();
  });
});

describe("Academy video overlay accessibility", () => {
  it("names its modal dialog, captures initial focus, and confines external focus", async () => {
    await render("overlay");
    expect(surface().getAttribute("role")).toBe("dialog");
    expect(surface().getAttribute("aria-modal")).toBe("true");
    expect(surface().getAttribute("aria-labelledby")).toBe("academy-tool-title");
    expect(document.getElementById(surface().getAttribute("aria-labelledby")!)?.textContent).toBe("Approved walkthrough");
    expect(document.activeElement).toBe(surface());
    await act(async () => outside.focus());
    expect(document.activeElement).toBe(button("Overlay"));
    expect(surface().contains(document.activeElement)).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("wraps forward and reverse Tab at the modal boundaries but does not cancel interior navigation", async () => {
    await render("overlay");
    const first = button("Overlay");
    const last = container.querySelector<HTMLButtonElement>('[data-testid="last-control"]')!;
    expect((await key("Tab", true)).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);
    expect((await key("Tab")).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);
    expect((await key("Tab", true)).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);
    button("Side panel").focus();
    expect((await key("Tab")).defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(button("Side panel"));
  });

  it("excludes hidden and zero-rect controls when wrapping focus", async () => {
    await render("overlay");
    const last = container.querySelector<HTMLButtonElement>('[data-testid="last-control"]')!;
    last.hidden = true;
    vi.spyOn(video(), "getClientRects").mockReturnValue([] as unknown as DOMRectList);
    button("Overlay").focus();
    expect((await key("Tab", true)).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(button("Close video"));
  });

  it("keeps focus on the surface if no visible focus candidates remain", async () => {
    await render("overlay");
    for (const element of surface().querySelectorAll<HTMLElement>("button, video")) {
      vi.spyOn(element, "getClientRects").mockReturnValue([] as unknown as DOMRectList);
    }
    expect((await key("Tab")).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(surface());
    await act(async () => outside.focus());
    expect(document.activeElement).toBe(surface());
  });

  it("closes via Escape and backdrop, not clicks within the dialog, without media side effects", async () => {
    await render("overlay");
    const original = video();
    await click(surface());
    await click(video());
    expect(onClose).not.toHaveBeenCalled();
    expect((await key("Escape")).defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    const backdrop = container.querySelector<HTMLDivElement>(".ca-video-backdrop")!;
    expect(backdrop.getAttribute("aria-hidden")).toBe("true");
    await click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(2);
    assertSingleVideo(original);
    assertNoImplicitMediaActivity();
  });

  it("uses current callbacks after rerendering an already-open overlay", async () => {
    await render("overlay");
    const latestClose = vi.fn();
    const latestChange = vi.fn();
    const original = video();
    await render("overlay", { onClose: latestClose, onViewChange: latestChange });
    await key("Escape");
    await click(container.querySelector<HTMLDivElement>(".ca-video-backdrop")!);
    await click(button("Close video"));
    await click(button("Corner player"));
    expect(latestClose).toHaveBeenCalledTimes(3);
    expect(latestChange).toHaveBeenCalledTimes(1);
    expect(latestChange).toHaveBeenCalledWith("corner");
    expect(onClose).not.toHaveBeenCalled();
    expect(onViewChange).not.toHaveBeenCalled();
    assertSingleVideo(original);
    assertNoImplicitMediaActivity();
  });

  it.each(["page", "side", "corner"] as const)("does not claim modality, capture focus or trap keyboard in %s", async mode => {
    await render(mode);
    expect(document.activeElement).toBe(outside);
    expect(container.querySelector('[role="dialog"], [aria-modal], .ca-video-backdrop')).toBeNull();
    expect(surface().getAttribute("role")).toBe(mode === "page" ? null : "region");
    expect((await key("Tab")).defaultPrevented).toBe(false);
    expect((await key("Tab", true)).defaultPrevented).toBe(false);
    expect((await key("Escape")).defaultPrevented).toBe(false);
    button("Close video").focus();
    await act(async () => outside.focus());
    expect(document.activeElement).toBe(outside);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("Academy overlay focus cleanup", () => {
  it.each(["page", "side", "corner", "unmount"] as const)("restores the connected opener on %s and removes document listeners", async next => {
    await render("overlay");
    const original = video();
    if (next === "unmount") await act(async () => root.render(null));
    else { await render(next); assertSingleVideo(original); }
    expect(document.activeElement).toBe(outside);
    expect((await key("Escape")).defaultPrevented).toBe(false);
    expect((await key("Tab", true)).defaultPrevented).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    // A later focus change must not be recaptured by the retired overlay.
    const another = document.createElement("button");
    container.append(another);
    another.focus();
    expect(document.activeElement).toBe(another);
    outside.focus();
    expect(document.activeElement).toBe(outside);
    another.remove();
  });

  it.each(["disconnected", "inert ancestor", "inert self"] as const)("does not falsely restore focus to a %s opener", async state => {
    await render("overlay");
    const restore = vi.spyOn(outside, "focus");
    let inertParent: HTMLDivElement | undefined;
    if (state === "disconnected") outside.remove();
    else if (state === "inert self") outside.setAttribute("inert", "");
    else {
      inertParent = document.createElement("div");
      inertParent.setAttribute("inert", "");
      document.body.append(inertParent);
      inertParent.append(outside);
    }
    await act(async () => root.render(null));
    expect(restore).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(outside);
    inertParent?.remove();
    outside.removeAttribute("inert");
    expect((await key("Escape")).defaultPrevented).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("Academy tool player workspace integration", () => {
  it("retains the loaded attempt and native video across controlled mode callbacks without playback, reports or completion", async () => {
    const module = ACADEMY_TOOLS[0];
    const run = { attemptId: "workspace-attempt", moduleId: module.id, version: module.version,
      ranges: [], position: 0, ended: false, coveredSeconds: 0, watched: false, completedAt: null };
    mutations.start.mockResolvedValue(run);
    mutations.report.mockResolvedValue(run);
    mutations.acknowledge.mockResolvedValue({ ...run, watched: true });
    const onBack = vi.fn();
    const onSaved = vi.fn();
    const change = vi.fn();
    async function renderPlayer(view: AcademyVideoView) {
      await act(async () => root.render(React.createElement(ClaimsAcademyToolPlayer, {
        module, preview: false, canWrite: true, onBack, onSaved,
        presentation: { view, onViewChange: change },
      })));
    }
    await renderPlayer("page");
    const original = video();
    expect(original).not.toBeNull();
    expect(original.controls).toBe(true);
    expect(original.getAttribute("src")).toBe(`/api/academy-tools/${module.id}/video`);
    original.currentTime = 18.5;
    for (const mode of ["overlay", "side", "corner", "page"] as const) {
      await click(button(modeLabels[mode]));
      expect(change).toHaveBeenLastCalledWith(mode);
      await renderPlayer(mode);
      assertSingleVideo(original);
      expect(original.currentTime).toBe(18.5);
      expect(original.hasAttribute("autoplay")).toBe(false);
      const acknowledge = [...container.querySelectorAll<HTMLButtonElement>("button")].find(element => element.textContent?.includes("I watched"))!;
      expect(acknowledge.disabled).toBe(true);
      expect(container.textContent).toContain("Progress loaded · press Play when ready");
    }
    expect(mutations.start).toHaveBeenCalledTimes(1);
    expect(mutations.start).toHaveBeenCalledWith({ moduleId: module.id, previewHandlerId: null });
    expect(mutations.report).not.toHaveBeenCalled();
    expect(mutations.acknowledge).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(onBack).not.toHaveBeenCalled();
    assertNoImplicitMediaActivity();
  });

  it.each(["Close video", "Escape", "backdrop", "Back to Tools"] as const)("routes preview %s through the existing Back callback without learning writes", async action => {
    const onBack = vi.fn();
    const onSaved = vi.fn();
    const change = vi.fn();
    await act(async () => root.render(React.createElement(ClaimsAcademyToolPlayer, {
      module: ACADEMY_TOOLS[0], preview: true, canWrite: false, onBack, onSaved,
      presentation: { view: "overlay", onViewChange: change },
    })));
    const original = video();
    assertNoImplicitMediaActivity();
    if (action === "Escape") await key("Escape");
    else if (action === "backdrop") await click(container.querySelector<HTMLDivElement>(".ca-video-backdrop")!);
    else if (action === "Back to Tools") {
      await click([...container.querySelectorAll<HTMLButtonElement>("button")].find(element => element.textContent?.includes("Back to Tools"))!);
    } else await click(button(action));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onSaved).not.toHaveBeenCalled();
    expect(change).not.toHaveBeenCalled();
    expect(mutations.start).not.toHaveBeenCalled();
    expect(mutations.report).not.toHaveBeenCalled();
    expect(mutations.acknowledge).not.toHaveBeenCalled();
    expect(pause).toHaveBeenCalledTimes(1);
    expect(play).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
    expect(onPlaying).not.toHaveBeenCalled();
    expect(onEnded).not.toHaveBeenCalled();
    assertSingleVideo(original);
  });
});
