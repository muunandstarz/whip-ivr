// @vitest-environment happy-dom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACADEMY_TOOLS, toolMediaReady } from "@shared/academyToolsCatalog";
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
  it("renders Snapsheet native media and measured chapters in read-only preview without learning writes", async () => {
    const snapsheet = ACADEMY_TOOLS.find(module => module.id === "tools-snapsheet-queues-details")!;
    await render({ module: snapsheet, preview: true, canWrite: false });
    expect(video().controls).toBe(true); expect(video().hasAttribute("autoplay")).toBe(false);
    expect(video().getAttribute("src")).toBe("/api/academy-tools/tools-snapsheet-queues-details/video");
    expect(container.querySelector("track")?.getAttribute("src")).toBe("/api/academy-tools/tools-snapsheet-queues-details/captions");
    expect(container.querySelectorAll(".ca-tool-chapters li")).toHaveLength(2);
    expect(container.querySelector("details")?.textContent).toContain("transportation network company");
    expect(container.querySelector("details")?.textContent).toContain("A blank carrier or coverage status field is not a coverage decision");
    await act(async () => button("Claim details, tags and TNC fields").click());
    expect(video().currentTime).toBe(52.16);
    await event("ended", snapsheet.media!.duration);
    expect(mocks.start).not.toHaveBeenCalled(); expect(mocks.report).not.toHaveBeenCalled(); expect(mocks.ack).not.toHaveBeenCalled();
  });
  it("renders approved exposures chapters and exact transcript in read-only preview without learning writes", async () => {
    const exposures = ACADEMY_TOOLS.find(module => module.id === "tools-snapsheet-exposures")!;
    await render({ module: exposures, preview: true, canWrite: false });
    expect(video().controls).toBe(true); expect(video().hasAttribute("autoplay")).toBe(false);
    expect(video().getAttribute("src")).toBe("/api/academy-tools/tools-snapsheet-exposures/video");
    expect(container.querySelector("track")?.getAttribute("src")).toBe("/api/academy-tools/tools-snapsheet-exposures/captions");
    expect(container.querySelectorAll(".ca-tool-chapters li")).toHaveLength(2);
    for (const section of exposures.media!.transcript) expect(container.querySelector("details")?.textContent).toContain(section.text);
    expect(container.querySelector("details")?.textContent).toContain("reviewing the existing names to avoid duplicates");
    expect(container.querySelector("details")?.textContent).toContain("leave Coverage unselected rather than attach an unsupported coverage");
    await act(async () => button("Exposure").click());
    expect(video().currentTime).toBe(64.8);
    await event("ended", exposures.media!.duration);
    expect(mocks.start).not.toHaveBeenCalled(); expect(mocks.report).not.toHaveBeenCalled(); expect(mocks.ack).not.toHaveBeenCalled();
  });
  it("renders approved Notes native media, one measured chapter and unsaved demonstration transcript without preview writes", async () => {
    const notes = ACADEMY_TOOLS.find(module => module.id === "tools-snapsheet-notes")!;
    await render({ module: notes, preview: true, canWrite: false });
    expect(video().controls).toBe(true); expect(video().hasAttribute("autoplay")).toBe(false);
    expect(video().getAttribute("src")).toBe("/api/academy-tools/tools-snapsheet-notes/video");
    expect(container.querySelector("track")?.getAttribute("kind")).toBe("captions");
    expect(container.querySelector("track")?.getAttribute("src")).toBe("/api/academy-tools/tools-snapsheet-notes/captions");
    expect(container.querySelectorAll(".ca-tool-chapters li")).toHaveLength(1);
    expect(container.querySelector("details")?.textContent).toContain(notes.media!.transcript[0].text);
    for (const phrase of ["file summary, claim summary, pending tasks, and next steps", "follow-up choice is separate", "use Save", "closes the unsaved entry without adding a note"]) expect(container.querySelector("details")?.textContent).toContain(phrase);
    await act(async () => button("Write a useful claim note").click());
    expect(video().currentTime).toBe(0);
    await event("ended", 87.8);
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.innerHTML).not.toMatch(/private\/|Signature=|X-Amz-/);
    expect(mocks.start).not.toHaveBeenCalled(); expect(mocks.report).not.toHaveBeenCalled(); expect(mocks.ack).not.toHaveBeenCalled();
  });
  it.each(["tools-snapsheet-financials", "tools-snapsheet-email", "tools-slack", "tools-claims-desk", "tools-claims-pulse"])("renders %s native controls, exact full transcript and every chapter boundary without preview writes", async id => {
    const module = ACADEMY_TOOLS.find(m => m.id === id)!;
    await render({ module, preview: true, canWrite: false });
    expect(video().controls).toBe(true); expect(video().hasAttribute("autoplay")).toBe(false);
    expect(video().getAttribute("src")).toBe(`/api/academy-tools/${id}/video`);
    expect(container.querySelector("track")?.getAttribute("kind")).toBe("captions");
    expect(container.querySelector("track")?.getAttribute("src")).toBe(`/api/academy-tools/${id}/captions`);
    expect(container.querySelectorAll(".ca-tool-chapters li")).toHaveLength(module.media!.chapters.length);
    for (const section of module.media!.transcript) expect(container.querySelector("details")?.textContent).toContain(section.text);
    for (const chapter of module.media!.chapters) { await act(async () => button(chapter.title).click()); expect(video().currentTime).toBe(chapter.start); }
    if (id === "tools-snapsheet-email") expect(container.querySelector("details")?.textContent).toContain("Eight attachments are included. Review their full names in the forwarding draft.");
    if (id === "tools-slack") {
      expect(module.media!.duration).toBe(219.68);
      expect(module.media!.chapters.map(c => c.start)).toEqual([0, 48, 120.72, 168.44]);
      expect(module.media!.transcript).toHaveLength(4);
      expect(container.querySelector("details")?.textContent).toContain("Neither result proves there was no prior damage");
      expect(container.querySelector("details")?.textContent).toContain("A request and a new status are not an approved plan or a completed billing decision");
    }
    if (id === "tools-claims-desk") {
      expect(module.media!.duration).toBe(246.4);
      expect(module.media!.chapters.map(c => c.start)).toEqual([0, 48, 95.56, 104.36, 137.92, 201.72]);
      expect(module.media!.transcript).toHaveLength(6);
      expect(module.media!.transcript.map(s => s.text).join(" ").split(/\s+/)).toHaveLength(568);
      expect(module.media!.transcript[2].text).toBe("Call performance provides a further breakdown of Aircall metrics and data");
      expect(container.querySelector("details")?.textContent).not.toMatch(/Ask Claude|No answer has been generated/);
      expect(container.querySelector("details")?.textContent).toContain("A certificate does not create coverage");
    }
    if (id === "tools-claims-pulse") {
      expect(module.version).toBe("claims-pulse-20261206-v2");
      expect(module.media!.duration).toBe(389.76);
      expect(module.media!.chapters.map(c => c.start)).toEqual([0, 56, 101.84, 173.16, 230.44, 290.28, 347.76]);
      expect(module.media!.transcript).toHaveLength(7);
      expect(module.media!.transcript.map(s => s.text).join(" ").split(/\s+/)).toHaveLength(904);
      expect(container.querySelector("details")?.textContent).toContain("All reserve creation, reserve updates, and actual claims work happen in Snapsheet");
      expect(container.querySelector("details")?.textContent).toContain("download each underlying data set directly from its section");
      expect(container.querySelector("details")?.textContent).toContain("Open or import the file in Google Sheets");
      expect(container.querySelector("details")?.textContent).toContain("Members offers Download Excel");
      expect(container.querySelector("details")?.textContent).toContain("Operations uses those signals when reviewing the criteria for terminating membership");
    }
    await event("ended", module.media!.duration);
    expect(container.querySelector("iframe")).toBeNull(); expect(container.innerHTML).not.toMatch(/private\/|Signature=|X-Amz-/);
    expect(mocks.start).not.toHaveBeenCalled(); expect(mocks.report).not.toHaveBeenCalled(); expect(mocks.ack).not.toHaveBeenCalled();
  });
  it("preview and unavailable media never start attempts or write playback", async () => {
    await render({ preview: true, canWrite: false });
    expect(video()).toBeTruthy(); await event("ended", tool.media!.duration);
    expect(mocks.start).not.toHaveBeenCalled(); expect(mocks.report).not.toHaveBeenCalled(); expect(mocks.ack).not.toHaveBeenCalled();
    const pending = { ...ACADEMY_TOOLS.find(module => module.id === "tools-claims-pulse")!, media: null };
    expect(toolMediaReady(pending)).toBe(false);
    await render({ module: pending, preview: false });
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
  it("collection enables all ten approved Tools including Pulse without seeding watched progress", async () => {
    const tools = { total: 10, planned: 10, watched: 0, modules: ACADEMY_TOOLS.map(m => ({ ...m, available: toolMediaReady(m), watched: false, coveredSeconds: 0, position: 0, ended: false, completedAt: null })) };
    expect(tools.modules.filter(module => module.available).map(module => module.id)).toEqual(["tools-driveplus", "tools-snapsheet-queues-details", "tools-snapsheet-exposures", "tools-snapsheet-financials", "tools-snapsheet-notes", "tools-snapsheet-email", "tools-slack", "tools-claims-desk", "tools-claims-pulse", "tools-fnol-reporting"]);
    expect(tools.modules.filter(module => !module.available)).toEqual([]);
    await act(async () => root.render(React.createElement(Collection, { tools, preview: false, canWrite: true, unknown: false, onSaved: saved })));
    expect(container.querySelectorAll("article")).toHaveLength(10); expect(container.querySelectorAll("article button:disabled")).toHaveLength(0);
    expect(container.textContent).toContain("0 / 10 available modules watched"); expect(mocks.start).not.toHaveBeenCalled();
  });
});

const collectionTools = () => ({
  total: 10, planned: 10, watched: 0,
  modules: ACADEMY_TOOLS.map(module => ({
    ...module, available: toolMediaReady(module), watched: false,
    coveredSeconds: 0, position: 0, ended: false, completedAt: null,
  })),
});
async function renderCollection(props = {}) {
  await act(async () => root.render(React.createElement(Collection, {
    tools: collectionTools(), preview: false, canWrite: true,
    unknown: false, onSaved: saved, ...props,
  })));
}

describe("Tools collection routed and independent selection", () => {
  it("retains independent local selection and Back behavior without routing props", async () => {
    await renderCollection();
    expect(mocks.start).not.toHaveBeenCalled();
    await act(async () => button("Open walkthrough").click());
    expect(video()?.getAttribute("src")).toBe(`/api/academy-tools/${tool.id}/video`);
    expect(mocks.start).toHaveBeenCalledTimes(1);
    await act(async () => button("Back to Tools").click());
    expect(video()).toBeNull();
    expect(container.querySelectorAll(".ca-tool-card")).toHaveLength(10);
    expect(mocks.ack).not.toHaveBeenCalled();
  });
  it("controlled selection only opens when the routing owner changes selectedId", async () => {
    const select = vi.fn();
    await renderCollection({ selectedId: null, onSelect: select, onBack: back });
    await act(async () => button("Open walkthrough").click());
    expect(select).toHaveBeenCalledWith(tool.id);
    expect(video()).toBeNull();
    expect(mocks.start).not.toHaveBeenCalled();
    await renderCollection({ selectedId: tool.id, onSelect: select, onBack: back });
    expect(video()).toBeTruthy();
    await act(async () => button("Back to Tools").click());
    expect(back).toHaveBeenCalledTimes(1);
    expect(video()).toBeTruthy();
    await renderCollection({ selectedId: null, onSelect: select, onBack: back });
    expect(video()).toBeNull();
  });
  it.each(["unlisted", "unavailable", "no media", "old revision"])("rejects %s controlled selections before mounting the player", async reason => {
    const tools = collectionTools();
    let selectedId = tool.id;
    if (reason === "unlisted") selectedId = "tools-unlisted";
    if (reason === "unavailable") tools.modules[0].available = false;
    if (reason === "no media") tools.modules[0].media = null;
    if (reason === "old revision") tools.modules[0].version = "retired";
    await renderCollection({ tools, selectedId });
    expect(container.querySelector(".ca-tool-player")).toBeNull();
    expect(video()).toBeNull();
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.report).not.toHaveBeenCalled();
    expect(mocks.ack).not.toHaveBeenCalled();
  });
  it("resolves local selection afresh when current summary media becomes unavailable", async () => {
    const tools = collectionTools();
    await renderCollection({ tools });
    await act(async () => button("Open walkthrough").click());
    expect(video()).toBeTruthy();
    await renderCollection({ tools: { ...tools, modules: tools.modules.map(module => ({ ...module, available: false, media: null })) } });
    expect(video()).toBeNull();
    expect(container.querySelector(".ca-tool-player")).toBeNull();
    expect(container.querySelectorAll("article button:disabled")).toHaveLength(10);
    expect(mocks.start).toHaveBeenCalledTimes(1);
    expect(mocks.ack).not.toHaveBeenCalled();
  });
  it("controlled preview selection opens approved native media without learning writes", async () => {
    await renderCollection({ selectedId: tool.id, preview: true, canWrite: false, unknown: true });
    expect(video()?.getAttribute("src")).toBe(`/api/academy-tools/${tool.id}/video`);
    expect(video()?.hasAttribute("autoplay")).toBe(false);
    await event("ended", tool.media!.duration);
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.report).not.toHaveBeenCalled();
    expect(mocks.ack).not.toHaveBeenCalled();
  });
});


describe("upcoming FNOL reporting walkthrough", () => {
  it("plays the supplied private video with real captions and chapters without launch or preview writes", async () => {
    const fnol = ACADEMY_TOOLS.find(module => module.id === "tools-fnol-reporting")!;
    await render({ module: fnol, preview: true, canWrite: false });
    expect(container.textContent).toContain("upcoming tool walkthrough");
    expect(video().getAttribute("src")).toBe("/api/academy-tools/tools-fnol-reporting/video");
    expect(video().controls).toBe(true); expect(video().hasAttribute("autoplay")).toBe(false);
    expect(container.querySelector("track")?.getAttribute("src")).toBe("/api/academy-tools/tools-fnol-reporting/captions");
    expect(container.querySelectorAll(".ca-tool-chapters li")).toHaveLength(12);
    expect(container.querySelector("details")?.textContent).toContain("first notice of loss");
    await act(async () => button("Start a third-party or representative report").click());
    expect(video().currentTime).toBe(240.66);
    expect(mocks.start).not.toHaveBeenCalled(); expect(mocks.report).not.toHaveBeenCalled(); expect(mocks.ack).not.toHaveBeenCalled();
  });
});
