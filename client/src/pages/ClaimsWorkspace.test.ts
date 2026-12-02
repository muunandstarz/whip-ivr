// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  taskBuckets,
  tomorrowMorning,
  useWorkspaceNote,
  sanitizeNoteHtml,
  copyWorkspaceText,
  pointerPosition,
} from "./ClaimsWorkspace.helpers";
const mocks = vi.hoisted(() => ({
  saveScene: vi.fn(),
  analyze: vi.fn(),
  invalidate: vi.fn(),
  navigate: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  dashboard: vi.fn(),
  preview: false,
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      claimsWorkspace: { dashboard: { invalidate: mocks.invalidate } },
    }),
    claimsWorkspace: {
      saveScene: { useMutation: () => ({ mutateAsync: mocks.saveScene }) },
      dashboard: { useQuery: mocks.dashboard },
    },
    kb: {
      analyzeFault: { useMutation: () => ({ mutateAsync: mocks.analyze }) },
    },
  },
}));
vi.mock("wouter", () => ({
  useLocation: () => ["/claims-workspace", mocks.navigate],
  Link: ({ children, href }: any) =>
    React.createElement("a", { href }, children),
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: 1 } }),
}));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({ isImpersonating: mocks.preview }),
}));
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: any) => React.createElement("div", null, children),
}));
vi.mock("@/components/Map", () => ({
  MapView: () =>
    React.createElement("div", { "data-testid": "map" }, "Mock map"),
}));
vi.mock("sonner", () => ({
  toast: { success: mocks.success, error: mocks.error },
}));
vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: any) => React.createElement("div", null, children),
  SelectContent: ({ children }: any) =>
    React.createElement("div", null, children),
  SelectItem: ({ children }: any) =>
    React.createElement("span", null, children),
  SelectTrigger: ({ children }: any) =>
    React.createElement("button", null, children),
  SelectValue: () => null,
}));
import ClaimsWorkspace, {
  AccidentWorkspace,
  RichEditor,
  TaskBucket,
} from "./ClaimsWorkspace";
let root: Root;
let container: HTMLDivElement;
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((ok, no) => {
    resolve = ok;
    reject = no;
  });
  return { promise, resolve, reject };
}
async function render(node: React.ReactNode) {
  await act(async () => {
    root.render(node);
  });
}
function button(text: string) {
  const result = Array.from(container.querySelectorAll("button")).find(item =>
    item.textContent?.includes(text)
  );
  if (!result) throw new Error(`Missing button ${text}`);
  return result;
}
async function click(text: string) {
  await act(async () => {
    button(text).click();
  });
}
async function input(selector: string, value: string) {
  const element = container.querySelector(selector) as HTMLInputElement;
  if (!element) throw new Error(`Missing ${selector}`);
  await act(async () => {
    const proto =
      element.tagName === "TEXTAREA"
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const sceneRow = (id = 7, extra: any = {}) => ({
  id,
  title: `Scene ${id}`,
  versionLabel: "My Analysis",
  state: "MD",
  lossLocation: "Main St",
  roadLayout: "four_way",
  analysisNotes: "Legacy driver narrative",
  sceneData: {
    vehicles: [
      {
        id: "v1",
        kind: "sedan",
        label: "IV",
        x: 50,
        y: 50,
        rotation: 0,
        color: "#2867b2",
      },
    ],
    marks: [],
    roadLabels: [],
    strokes: [],
    retainedExtension: "keep",
    ...extra,
  },
  ...extra,
});
beforeEach(() => {
  (globalThis as any).React = React;
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.clearAllMocks();
  mocks.preview = false;
  mocks.invalidate.mockResolvedValue(undefined);
  mocks.saveScene.mockResolvedValue({ id: 7, created: false });
  mocks.analyze.mockResolvedValue({
    structured: { faultAnalysis: "Mock determination" },
    determination: null,
  });
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Claims Workspace note revisions", () => {
  let notebook: ReturnType<typeof useWorkspaceNote>;
  function Harness({ save }: { save: any }) {
    notebook = useWorkspaceNote(save, vi.fn());
    return React.createElement("span", null, notebook.status);
  }
  const note = {
    id: 1,
    title: "Original",
    content: "<p>Untouched</p>",
    tags: ["liability"],
  };
  it("opening existing HTML does not autosave untouched data", async () => {
    vi.useFakeTimers();
    const save = vi.fn();
    await render(React.createElement(Harness, { save }));
    await act(async () => {
      await notebook.open(note);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(save).not.toHaveBeenCalled();
    expect(notebook.status).toBe("saved");
  });
  it("debounces changed revisions and saves the latest content", async () => {
    vi.useFakeTimers();
    const save = vi.fn().mockResolvedValue({ id: 1, created: false });
    await render(React.createElement(Harness, { save }));
    await act(async () => {
      await notebook.open(note);
      notebook.edit({ title: "First" });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
      notebook.edit({ title: "Latest" });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(849);
    });
    expect(save).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0].title).toBe("Latest");
  });
  it("serializes edits made in flight and flushes before selecting another note", async () => {
    const first = deferred<{ id: number; created: boolean }>();
    const save = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue({ id: 1, created: false });
    await render(React.createElement(Harness, { save }));
    await act(async () => {
      await notebook.open(note);
      notebook.edit({ title: "First" });
    });
    let selected!: Promise<boolean>;
    await act(async () => {
      void notebook.flush();
      notebook.edit({ title: "Newer" });
      selected = notebook.open({ ...note, id: 2, title: "Other" });
    });
    expect(notebook.draft.id).toBe(1);
    await act(async () => {
      first.resolve({ id: 1, created: false });
      await selected;
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][0].title).toBe("Newer");
    expect(notebook.draft.id).toBe(2);
    expect(notebook.draft.title).toBe("Other");
  });
  it("retains dirty data and prevents selection on failure; explicit retry works", async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error("Save rejected"))
      .mockResolvedValue({ id: 1, created: false });
    await render(React.createElement(Harness, { save }));
    await act(async () => {
      await notebook.open(note);
      notebook.edit({ title: "Keep me" });
    });
    await act(async () => {
      expect(await notebook.open({ ...note, id: 2 })).toBe(false);
    });
    expect(notebook.draft.id).toBe(1);
    expect(notebook.draft.title).toBe("Keep me");
    expect(notebook.error).toBe("Save rejected");
    await act(async () => {
      expect(await notebook.flush()).toBe(true);
    });
    expect(notebook.status).toBe("saved");
  });
});

describe("safe editor, clipboard and tasks", () => {
  it("removes executable HTML and unsafe attributes but keeps rich formatting", () => {
    const html = sanitizeNoteHtml(
      '<p onclick="steal()"><strong>Keep</strong><span style="background-color:#fff59d;position:fixed">highlight</span><img src=x onerror="evil()"><script>evil()</script><svg onload="evil()"></svg><a href="javascript:evil()">link text</a></p>'
    );
    expect(html).toContain("<strong>Keep</strong>");
    expect(html).toContain("background-color");
    expect(html).toContain("link text");
    expect(html).not.toMatch(/onclick|onerror|script|<svg|<img|position|href/);
  });
  it("has an accessible multiline editor and passes the explicit highlight color", async () => {
    const exec = vi.fn();
    Object.defineProperty(document, "execCommand", {
      configurable: true,
      value: exec,
    });
    await render(
      React.createElement(RichEditor, {
        value: '<p onmouseover="evil()">Safe</p>',
        onChange: vi.fn(),
      })
    );
    expect(
      container
        .querySelector('[role="textbox"]')
        ?.getAttribute("aria-multiline")
    ).toBe("true");
    expect(container.innerHTML).not.toContain("onmouseover");
    await act(async () => {
      (
        container.querySelector(
          '[aria-label="Highlight selection"]'
        ) as HTMLButtonElement
      ).click();
    });
    expect(exec).toHaveBeenCalledWith("hiliteColor", false, "#fff59d");
  });
  it("awaits clipboard completion and propagates denial", async () => {
    const pending = deferred<void>();
    const write = vi.fn().mockReturnValue(pending.promise);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: write },
    });
    let completed = false;
    const copying = copyWorkspaceText("Claim facts").then(() => {
      completed = true;
    });
    await Promise.resolve();
    expect(completed).toBe(false);
    pending.resolve();
    await copying;
    expect(completed).toBe(true);
    write.mockRejectedValueOnce(new Error("Denied"));
    await expect(copyWorkspaceText("Facts")).rejects.toThrow("Denied");
  });
  it("uses disjoint calendar buckets with past days overdue and all today's times together", () => {
    const now = new Date(2026, 11, 1, 15);
    const tasks = [
      { dueAt: new Date(2026, 10, 30), id: 1 },
      { dueAt: new Date(2026, 11, 1, 9), id: 2 },
      { dueAt: new Date(2026, 11, 1, 23), id: 3 },
      { dueAt: new Date(2026, 11, 3), id: 4 },
      { dueAt: new Date(2026, 11, 9), id: 5 },
      { dueAt: null, id: 6 },
    ];
    const result = taskBuckets(tasks, now);
    expect(result.overdue.map(t => t.id)).toEqual([1]);
    expect(result.today.map(t => t.id)).toEqual([2, 3]);
    expect(result.week.map(t => t.id)).toEqual([4]);
    expect(result.upcoming.map(t => t.id)).toEqual([5, 6]);
    const snooze = tomorrowMorning(now);
    expect(snooze.getDate()).toBe(2);
    expect(snooze.getHours()).toBe(9);
  });
  it("renders every task beyond the former silent first-five limit with visible snooze controls", async () => {
    await render(
      React.createElement(TaskBucket, {
        title: "Due today",
        tasks: Array.from({ length: 8 }, (_, i) => ({
          id: i,
          title: `Task ${i}`,
          dueAt: null,
          priority: "normal",
        })),
        onComplete: vi.fn(),
        onSnooze: vi.fn(),
      })
    );
    expect(
      container.querySelectorAll('[aria-label^="Complete Task"]')
    ).toHaveLength(8);
    expect(
      container.querySelectorAll('[aria-label^="Snooze Task"]')
    ).toHaveLength(8);
    expect(container.innerHTML).not.toContain("opacity-0");
  });
  it("clamps pointer positions in canvas coordinates", () => {
    expect(
      pointerPosition(500, -20, { left: 10, top: 10, width: 100, height: 200 })
    ).toEqual({ x: 100, y: 0 });
  });
});

describe("scene restore and mutation ordering", () => {
  it("restores asynchronously arriving scenes and legacy narrative without a write", async () => {
    await render(React.createElement(AccidentWorkspace, { scenes: [] }));
    await render(
      React.createElement(AccidentWorkspace, { scenes: [sceneRow()] })
    );
    expect(
      (container.querySelector("#scene-title") as HTMLInputElement).value
    ).toBe("Scene 7");
    expect(
      (container.querySelector("#scene-narrative") as HTMLTextAreaElement).value
    ).toBe("Legacy driver narrative");
    expect(mocks.saveScene).not.toHaveBeenCalled();
  });
  it("restores and persists complete workpad, objects, extensions, and analysis", async () => {
    const row = sceneRow(7);
    row.sceneData.workpad = {
      narrative: "Driver says stopped",
      folNarrative: "Facts of loss",
      analysis: { structured: { faultAnalysis: "Saved analysis" } },
      retained: "also keep",
    };
    await render(React.createElement(AccidentWorkspace, { scenes: [row] }));
    expect(
      (container.querySelector("#scene-facts") as HTMLTextAreaElement).value
    ).toBe("Facts of loss");
    expect(container.textContent).toContain("Saved analysis");
    await click("Save version");
    const payload = mocks.saveScene.mock.calls[0][0];
    expect(payload.sceneData.workpad).toEqual(row.sceneData.workpad);
    expect(payload.sceneData.retainedExtension).toBe("keep");
    expect(payload.analysisNotes).toBe("Driver says stopped");
  });
  it("does not overwrite local edits when the selected scene is refetched", async () => {
    await render(
      React.createElement(AccidentWorkspace, { scenes: [sceneRow()] })
    );
    await input("#scene-narrative", "Local unsaved edit");
    await render(
      React.createElement(AccidentWorkspace, {
        scenes: [sceneRow(7, { analysisNotes: "Stale server" })],
      })
    );
    expect(
      (container.querySelector("#scene-narrative") as HTMLTextAreaElement).value
    ).toBe("Local unsaved edit");
  });
  it("awaits save before Liability Guide navigation and does not navigate on rejection", async () => {
    const pending = deferred<{ id: number; created: boolean }>();
    mocks.saveScene.mockReturnValueOnce(pending.promise);
    await render(
      React.createElement(AccidentWorkspace, { scenes: [sceneRow()] })
    );
    await click("Open full Liability Guide");
    expect(mocks.navigate).not.toHaveBeenCalled();
    await act(async () => {
      pending.resolve({ id: 7, created: false });
    });
    expect(mocks.navigate).toHaveBeenCalledWith("/kb/liability-guide");
    mocks.navigate.mockClear();
    mocks.saveScene.mockRejectedValueOnce(new Error("Save denied"));
    await click("Open full Liability Guide");
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Save denied"
    );
  });
  it("does not persist a newly created scene again or reset it when its response arrives", async () => {
    const pending = deferred<{ id: number; created: boolean }>();
    mocks.saveScene.mockReturnValueOnce(pending.promise);
    await render(React.createElement(AccidentWorkspace, { scenes: [] }));
    await click("Sedan");
    await click("Save version");
    await act(async () => pending.resolve({ id: 99, created: true }));
    await render(
      React.createElement(AccidentWorkspace, {
        scenes: [sceneRow(99, { title: "Stale title" })],
      })
    );
    expect(
      (container.querySelector("#scene-title") as HTMLInputElement).value
    ).toBe("Accident analysis");
    expect(mocks.saveScene).toHaveBeenCalledTimes(1);
  });
  it("captures vehicle dragging, keeps pointer offset, and stops on cancel", async () => {
    await render(
      React.createElement(AccidentWorkspace, { scenes: [sceneRow()] })
    );
    const svg = container.querySelector(
      "svg#claims-scene-svg"
    ) as SVGSVGElement;
    Object.defineProperty(svg, "getBoundingClientRect", {
      value: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    });
    const capture = vi.fn();
    Object.defineProperty(svg, "setPointerCapture", { value: capture });
    Object.defineProperty(svg, "hasPointerCapture", { value: () => true });
    Object.defineProperty(svg, "releasePointerCapture", { value: vi.fn() });
    const car = Array.from(svg.querySelectorAll("g")).find(g =>
      g.classList.contains("cursor-grab")
    )!.firstElementChild!;
    await act(async () =>
      car.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          pointerId: 1,
          button: 0,
          clientX: 52,
          clientY: 52,
        })
      )
    );
    expect(capture).toHaveBeenCalledWith(1);
    await act(async () =>
      svg.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          pointerId: 1,
          clientX: 62,
          clientY: 72,
        })
      )
    );
    await act(async () =>
      svg.dispatchEvent(
        new PointerEvent("pointercancel", { bubbles: true, pointerId: 1 })
      )
    );
    await act(async () =>
      svg.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          pointerId: 1,
          clientX: 95,
          clientY: 95,
        })
      )
    );
    await click("Save version");
    expect(
      mocks.saveScene.mock.calls[0][0].sceneData.vehicles[0]
    ).toMatchObject({ x: 60, y: 70 });
  });
  it("lets the map receive background pointers and supports pan/edit mode", async () => {
    await render(
      React.createElement(AccidentWorkspace, { scenes: [sceneRow()] })
    );
    await click("Map");
    const svg = container.querySelector("#claims-scene-svg") as SVGSVGElement;
    expect(svg.style.pointerEvents).toBe("none");
    expect(button("Edit scene")).toBeTruthy();
    expect(
      Array.from(svg.querySelectorAll("g.cursor-grab")).every(
        g => (g as SVGElement).style.pointerEvents === "none"
      )
    ).toBe(true);
    await click("Edit scene");
    expect(button("Pan map")).toBeTruthy();
    expect(
      (svg.querySelector("g.cursor-grab") as SVGElement).style.pointerEvents
    ).toBe("auto");
  });
  it("rotates vehicles by dragging the handle and rejects stale unmounted analysis responses", async () => {
    await render(
      React.createElement(AccidentWorkspace, { scenes: [sceneRow()] })
    );
    const svg = container.querySelector("#claims-scene-svg") as SVGSVGElement;
    Object.defineProperty(svg, "getBoundingClientRect", {
      value: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    });
    Object.defineProperty(svg, "setPointerCapture", { value: vi.fn() });
    const vehicle = Array.from(svg.querySelectorAll("g")).find(g =>
      g.classList.contains("cursor-grab")
    )!.firstElementChild!;
    await act(async () => {
      vehicle.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          pointerId: 1,
          button: 0,
          clientX: 50,
          clientY: 50,
        })
      );
    });
    await act(async () => {
      svg.dispatchEvent(
        new PointerEvent("pointerup", { bubbles: true, pointerId: 1 })
      );
    });
    const handle = svg.querySelector("g.cursor-crosshair")!;
    await act(async () => {
      handle.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          pointerId: 2,
          button: 0,
          clientX: 50,
          clientY: 33,
        })
      );
    });
    await act(async () => {
      svg.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          pointerId: 2,
          clientX: 67,
          clientY: 50,
        })
      );
    });
    await act(async () => {
      svg.dispatchEvent(
        new PointerEvent("pointerup", { bubbles: true, pointerId: 2 })
      );
    });
    await click("Save version");
    expect(
      mocks.saveScene.mock.calls[0][0].sceneData.vehicles[0].rotation
    ).toBe(90);
    const pending = deferred<any>();
    mocks.analyze.mockReturnValueOnce(pending.promise);
    await click("Analyze liability");
    await render(React.createElement("div", null, "Different page"));
    await act(async () =>
      pending.resolve({ structured: { faultAnalysis: "STALE" } })
    );
    expect(container.textContent).toBe("Different page");
    expect(mocks.success).not.toHaveBeenCalledWith(
      "Analysis ready. Save this version to retain it."
    );
  });
  it("fails closed in native preview without instantiating personal data queries", async () => {
    mocks.preview = true;
    await render(React.createElement(ClaimsWorkspace));
    expect(container.textContent).toContain("unavailable in Handler View");
    expect(mocks.dashboard).not.toHaveBeenCalled();
    expect(mocks.saveScene).not.toHaveBeenCalled();
  });
});
