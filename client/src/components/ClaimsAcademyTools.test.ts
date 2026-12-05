// @vitest-environment happy-dom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACADEMY_TOOLS } from "@shared/academyToolsCatalog";
import { ToolPlaybackTracker } from "./AcademyToolPlayback";
const mocks = vi.hoisted(() => ({ start: vi.fn(), report: vi.fn(), ack: vi.fn() }));
vi.mock("@/lib/trpc", () => ({ trpc: { training: {
  startToolModule: { useMutation: () => ({ mutateAsync: mocks.start }) },
  reportToolPlayback: { useMutation: () => ({ mutateAsync: mocks.report }) },
  acknowledgeToolModule: { useMutation: () => ({ mutateAsync: mocks.ack }) },
} } }));
import Player from "./ClaimsAcademyToolPlayer";
import Collection from "./ClaimsAcademyTools";
const tool = ACADEMY_TOOLS[0];
const result = (id = "one", changes = {}) => ({ attemptId: id, moduleId: tool.id, version: tool.version, ranges: [], position: 0, ended: false, coveredSeconds: 0, watched: false, completedAt: null, ...changes });
let root: Root; let container: HTMLDivElement;
const saved = vi.fn(); const back = vi.fn();
async function render(props = {}) { await act(async () => root.render(React.createElement(Player, { module: tool, preview: false, canWrite: true, onBack: back, onSaved: saved, ...props }))); }
const video = () => container.querySelector<HTMLVideoElement>("video")!;
const button = (text: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes(text))!;
async function event(name: string, position?: number) { await act(async () => { if (position !== undefined) video().currentTime = position; video().dispatchEvent(new Event(name)); }); }
beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.start.mockResolvedValue(result()); mocks.report.mockImplementation(async input => result("one", { position: input.position })); mocks.ack.mockResolvedValue(result("one", { watched: true, completedAt: Date.now() }));
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe("playback-only coverage", () => {
  it("credits bounded playback but excludes seeks, backwards, pauses, rate>2 and huge clock gaps", () => {
    const tracker = new ToolPlaybackTracker(100);
    tracker.reset(0, 0);
    expect(tracker.sample(4, 4000, true, false, 1)).toEqual([0, 4]);
    expect(tracker.sample(90, 4250, true, true, 1)).toBeNull();
    expect(tracker.sample(91, 5250, true, false, 1)).toBeNull();
    expect(tracker.take()).toEqual([90, 91]);
    tracker.reset();
    expect(tracker.sample(99, 5500, true, false, 1)).toBeNull();
    expect(tracker.sample(1, 6000, true, false, 1)).toBeNull();
    expect(tracker.sample(2, 7000, false, false, 1)).toBeNull();
    expect(tracker.sample(3, 8000, true, false, 4)).toBeNull();
    expect(tracker.sample(90, 100000, true, false, 1)).toBeNull();
  });
});
describe("Tools native player", () => {
  it("renders approved native controls/captions/transcript/chapters without autoplay or devices", async () => {
    await render();
    expect(video().controls).toBe(true); expect(video().hasAttribute("autoplay")).toBe(false);
    expect(video().getAttribute("src")).toBe(`/api/academy-tools/${tool.id}/video`);
    expect(container.querySelector("track")?.getAttribute("kind")).toBe("captions");
    expect(container.querySelectorAll(".ca-tool-chapters li")).toHaveLength(6);
    expect(container.querySelector("details")?.textContent).toContain("Whip produces the documents");
    expect(container.querySelector("iframe")).toBeNull();
    expect(button("I watched").disabled).toBe(true); expect(mocks.ack).not.toHaveBeenCalled();
  });
  it("preview and unavailable media never start attempts or write playback", async () => {
    await render({ preview: true, canWrite: false });
    expect(video()).toBeTruthy(); await event("ended", tool.media!.duration);
    expect(mocks.start).not.toHaveBeenCalled(); expect(mocks.report).not.toHaveBeenCalled(); expect(mocks.ack).not.toHaveBeenCalled();
    await render({ module: ACADEMY_TOOLS[1], preview: false });
    expect(video()).toBeNull(); expect(container.textContent).toContain("No playable media"); expect(mocks.start).not.toHaveBeenCalled();
  });
  it("chapter seek and ended event alone never produce coverage or enable acknowledgment", async () => {
    await render(); await event("seeking", 290); await event("seeked", 290); await event("ended", tool.media!.duration);
    expect(mocks.report.mock.calls.every(([input]) => input.segment === null)).toBe(true);
    expect(button("I watched").disabled).toBe(true); expect(mocks.ack).not.toHaveBeenCalled();
  });
  it("resume is explicit and doesn't autoplay; error disables acknowledgment", async () => {
    mocks.start.mockResolvedValue(result("one", { position: 40 })); await render();
    await act(async () => button("Resume at").click()); expect(video().currentTime).toBe(40);
    expect(video().hasAttribute("autoplay")).toBe(false);
    await event("error"); expect(container.textContent).toContain("Video could not be loaded"); expect(button("I watched").disabled).toBe(true);
  });
  it("acknowledges only loaded eligible own coverage, confirms server result and saves once", async () => {
    mocks.start.mockResolvedValue(result("one", { coveredSeconds: tool.media!.duration, ended: true })); await render();
    expect(button("I watched").disabled).toBe(false);
    await act(async () => button("I watched").click());
    expect(mocks.ack).toHaveBeenCalledWith({ attemptId: "one", acknowledged: true, previewHandlerId: null });
    expect(container.textContent).toContain("Saved · Watched"); expect(saved).toHaveBeenCalledTimes(1);
  });
  it("late retired report cannot clear new identity saving state or enable duplicate acknowledgment", async () => {
    let oldResolve!: (value: unknown) => void; let newResolve!: (value: unknown) => void;
    mocks.start.mockResolvedValueOnce(result("old")).mockResolvedValueOnce(result("new", { ended: true, coveredSeconds: tool.media!.duration }));
    mocks.report.mockResolvedValue(result("new", { ended: true, coveredSeconds: tool.media!.duration }));
    mocks.report.mockImplementationOnce(() => new Promise(resolve => { oldResolve = resolve; })).mockImplementationOnce(() => new Promise(resolve => { newResolve = resolve; }));
    await render(); await event("pause", 1);
    await render({ canWrite: false }); await render({ canWrite: true }); await event("pause", 2);
    expect(button("I watched").disabled).toBe(true);
    await act(async () => button("Back to Tools").click());
    await act(async () => oldResolve(result("old")));
    expect(button("I watched").disabled).toBe(true); expect(saved).not.toHaveBeenCalled(); expect(back).not.toHaveBeenCalled();
    await act(async () => newResolve(result("new", { ended: true, coveredSeconds: tool.media!.duration })));
    expect(button("I watched").disabled).toBe(false);
    expect(back).toHaveBeenCalledTimes(1);
  });
  it("collection disables eight planned modules and doesn't seed watched progress", async () => {
    const tools = { total: 1, planned: 9, watched: 0, modules: ACADEMY_TOOLS.map(m => ({ ...m, available: !!m.media, watched: false, coveredSeconds: 0, position: 0, ended: false, completedAt: null })) };
    await act(async () => root.render(React.createElement(Collection, { tools, preview: false, canWrite: true, unknown: false, onSaved: saved })));
    expect(container.querySelectorAll("article")).toHaveLength(9); expect(container.querySelectorAll("article button:disabled")).toHaveLength(8);
    expect(container.textContent).toContain("0 / 1 available modules watched"); expect(mocks.start).not.toHaveBeenCalled();
  });
});
