// @vitest-environment happy-dom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACADEMY_MODULES } from "@shared/trainingAcademy";
const mocks = vi.hoisted(() => ({
  user: { id: 41, role: "user" } as { id: number; role: string } | null,
  preview: false,
  handler: null as { id: number; name: string } | null,
  theme: "light",
  summary: {
    data: undefined as any,
    error: null as any,
    isLoading: false,
    refetch: vi.fn(),
  },
  team: {
    data: undefined as any,
    error: null as any,
    isLoading: false,
    refetch: vi.fn(),
  },
  summaryHook: vi.fn(),
  teamHook: vi.fn(),
  start: vi.fn(),
  progress: vi.fn(),
  complete: vi.fn(),
  invalidate: vi.fn(),
  invalidateTeam: vi.fn(),
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: mocks.user }),
}));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({
    isImpersonating: mocks.preview,
    impersonating: mocks.handler,
  }),
}));
vi.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({ theme: mocks.theme }),
}));
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("./ClaimsAcademyLegacy", () => ({
  default: () =>
    React.createElement(
      "div",
      { "data-testid": "legacy-controls" },
      "Original self-reported completion controls"
    ),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      training: {
        academySummary: { invalidate: mocks.invalidate },
        academyTeam: { invalidate: mocks.invalidateTeam },
      },
    }),
    training: {
      academySummary: {
        useQuery: (...args: unknown[]) => {
          mocks.summaryHook(...args);
          return mocks.summary;
        },
      },
      academyTeam: {
        useQuery: (...args: unknown[]) => {
          mocks.teamHook(...args);
          return mocks.team;
        },
      },
      startAcademyModule: { useMutation: () => ({ mutateAsync: mocks.start }) },
      reportAcademyProgress: {
        useMutation: () => ({ mutateAsync: mocks.progress }),
      },
      completeAcademyModule: {
        useMutation: () => ({ mutateAsync: mocks.complete }),
      },
    },
  },
}));
vi.mock("@/hooks/useAcademyPresenter", () => ({ useAcademyPresenter: () => ({ access: null }) }));
import Training from "@/pages/Training";
const ownSummary = () => ({
  modules: ACADEMY_MODULES.map(module => ({
    ...module,
    complete: false,
    finished: false,
    passed: false,
    correct: null,
    total: null,
    completedAt: null,
    slide: 0,
  })),
  completed: 0,
  total: 36,
  finished: 0,
  viewer: {
    name: "Own account",
    isPreview: false,
    accountLinked: true,
    canWrite: true,
  },
  canViewTeam: false,
});
let root: Root;
let container: HTMLDivElement;
const findButton = (text: string) =>
  Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
    button => button.textContent?.includes(text)
  )!;
const openButton = (id = "o-welcome") =>
  container.querySelector<HTMLButtonElement>(
    `[aria-labelledby="academy-module-${id}"] button`
  )!;
const frame = () => container.querySelector<HTMLIFrameElement>("iframe")!;
async function render() {
  await act(async () => {
    root.render(React.createElement(Training));
  });
}
async function click(button: HTMLElement) {
  await act(async () => button.click());
}
async function send(
  extra: Record<string, unknown>,
  options: { source?: Window | null; origin?: string; moduleId?: string } = {}
) {
  await act(async () =>
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: options.origin ?? "null",
        source:
          options.source === undefined
            ? frame()?.contentWindow
            : options.source,
        data: {
          source: "whip-claims-academy",
          version: 1,
          module: options.moduleId ?? "o-welcome",
          ...extra,
        },
      })
    )
  );
}
async function finish(correct = 1) {
  const module = mocks.summary.data.modules[0];
  await send({ type: "progress", slide: 1, of: module.slides });
  await send({ type: "ready", slides: module.slides });
  for (let slide = 2; slide <= module.slides; slide++)
    await send({ type: "progress", slide, of: module.slides });
  await send({
    type: "complete",
    correct,
    total: module.quizTotal,
    passed: correct / module.quizTotal >= 0.7,
    completedAt: "2026-12-03T12:00:00.000Z",
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const frameWindows = new WeakMap<HTMLIFrameElement, Window>();
  vi.spyOn(
    HTMLIFrameElement.prototype,
    "contentWindow",
    "get"
  ).mockImplementation(function (this: HTMLIFrameElement) {
    if (!frameWindows.has(this)) frameWindows.set(this, {} as Window);
    return frameWindows.get(this)!;
  });
  const logError = console.error.bind(console);
  vi.spyOn(console, "error").mockImplementation((...args) => {
    if (String(args[0]).includes("Iframe page loading is disabled")) return;
    logError(...args);
  });
  mocks.user = { id: 41, role: "user" };
  mocks.preview = false;
  mocks.handler = null;
  mocks.theme = "light";
  mocks.summary = {
    data: ownSummary(),
    error: null,
    isLoading: false,
    refetch: vi.fn(),
  };
  mocks.team = {
    data: { modules: ACADEMY_MODULES, total: 36, members: [], limitations: [] },
    error: null,
    isLoading: false,
    refetch: vi.fn(),
  };
  let sequence = 0;
  mocks.start.mockImplementation(async ({ moduleId }) => {
    const module = ACADEMY_MODULES.find(module => module.id === moduleId)!;
    return {
      attemptId: `attempt-${++sequence}`,
      moduleId,
      slides: module.slides,
      quizTotal: module.quizTotal,
      version: module.version,
    };
  });
  mocks.progress.mockResolvedValue({});
  mocks.complete.mockImplementation(async ({ correct, total }) => ({
    passed: total === 0 || correct / total >= 0.7,
    correct,
    total,
    completedAt: Date.now(),
  }));
  mocks.invalidate.mockResolvedValue(undefined);
  mocks.invalidateTeam.mockResolvedValue(undefined);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Claims Academy React catalog", () => {
  it("renders all 36 manifest cards grouped 19/10/4/3 with no self-report toggles", async () => {
    await render();
    expect(container.querySelectorAll(".ca-module")).toHaveLength(36);
    expect(
      Array.from(container.querySelectorAll(".ca-track")).map(
        track => track.querySelectorAll("article").length
      )
    ).toEqual([19, 10, 4, 3]);
    expect(
      Array.from(container.querySelectorAll(".ca-module h4")).map(
        title => title.textContent
      )
    ).toEqual(ACADEMY_MODULES.map(module => module.title));
    expect(container.textContent).toContain("0 / 36 passed");
    expect(container.textContent).toContain("0 finished");
    expect(container.textContent).not.toContain("Mark complete");
    expect(container.querySelector(".ca-legacy")?.hasAttribute("open")).toBe(
      false
    );
    expect(
      container.querySelector('[data-testid="legacy-controls"]')
    ).toBeNull();
    expect(container.textContent).toContain("3 self-reported items");
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.teamHook).not.toHaveBeenCalled();
  });
  it("searches title/track, scopes track counts and retains manifest order", async () => {
    await render();
    const input = container.querySelector<HTMLInputElement>(
      'input[type="search"]'
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )!.set!.call(input, "Snapsheet");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelectorAll(".ca-module")).toHaveLength(2);
    expect(container.textContent).toContain("2 of 36 modules shown");
    const select = container.querySelector<HTMLSelectElement>(
      '[aria-label="Filter by track"]'
    )!;
    await act(async () => {
      select.value = "Injury Track";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.querySelectorAll(".ca-module")).toHaveLength(1);
    expect(container.textContent).toContain("Injury Track only");
  });
  it("returns to all 36 modules and clears filters on source All modules navigation", async () => {
    await render();
    await act(async () => {
      const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Welcome");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      for (const [label, value] of [["Filter by track", "Orientation"], ["Filter by status", "new"]]) {
        const select = container.querySelector<HTMLSelectElement>(`[aria-label="${label}"]`)!;
        select.value = value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    expect(container.querySelectorAll(".ca-module")).toHaveLength(1);
    await click(openButton());
    await finish();
    await send({ type: "navigate", target: "index" });
    expect(frame()).toBeNull();
    expect(container.querySelectorAll(".ca-module")).toHaveLength(36);
    expect(container.querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe("");
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Filter by track"]')!.value).toBe("all");
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Filter by status"]')!.value).toBe("all");
    expect(mocks.complete).toHaveBeenCalledTimes(1);
  });
  it("distinguishes finished from passed and filters failed finished attempts", async () => {
    mocks.summary.data.modules[0] = {
      ...mocks.summary.data.modules[0],
      finished: true,
      correct: 0,
      total: 1,
    };
    mocks.summary.data.finished = 1;
    await render();
    expect(container.textContent).toContain("Finished · retry to pass");
    expect(container.textContent).toContain("1 finished · 0 passed");
    const select = container.querySelector<HTMLSelectElement>(
      '[aria-label="Filter by status"]'
    )!;
    await act(async () => {
      select.value = "finished";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.querySelectorAll(".ca-module")).toHaveLength(1);
    expect(container.textContent).toContain("0/1 · below 70%");
  });
  it("hides stale own data in preview and displays unknown rather than fabricated teammate progress", async () => {
    mocks.user!.role = "admin";
    mocks.preview = true;
    mocks.handler = { id: 7, name: "Teammate" };
    await render();
    expect(container.querySelectorAll("article")).toHaveLength(0);
    expect(container.textContent).not.toContain("0 / 36");
    expect(mocks.teamHook).not.toHaveBeenCalled();
    mocks.summary.data.viewer = {
      name: "Teammate",
      isPreview: true,
      canWrite: false,
      accountLinked: false,
    };
    await render();
    expect(container.textContent).toContain("Progress unknown");
    expect(container.querySelector("progress")).toBeNull();
    expect(container.textContent).not.toContain("0 passed");
    await click(openButton());
    expect(frame()).toBeTruthy();
    expect(mocks.start).not.toHaveBeenCalled();
    await finish();
    await send({ type: "navigate", target: "next" });
    expect(frame().src).toContain("o-members");
    expect(mocks.progress).not.toHaveBeenCalled();
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("native admins without handler profiles can learn and see all-36 per-member report", async () => {
    mocks.user!.role = "admin";
    mocks.summary.data.canViewTeam = true;
    mocks.team.data.members = [
      {
        key: "handler-7",
        name: "Real supplied member",
        role: "Intake",
        accountCount: 1,
        identityConfirmationRequired: false,
        modules: mocks.summary.data.modules,
        completed: 0,
        finished: 0,
      },
    ];
    await render();
    expect(mocks.teamHook).toHaveBeenCalledWith(undefined, { retry: false });
    expect(container.querySelectorAll(".ca-team tbody tr")).toHaveLength(36);
    await click(openButton());
    expect(mocks.start).toHaveBeenCalledWith({
      moduleId: "o-welcome",
      previewHandlerId: null,
    });
    expect(frame()).toBeTruthy();
  });
  it.each(["light", "dark", "high-contrast"])(
    "keeps theme scoped and module buttons accessible in %s",
    async theme => {
      mocks.theme = theme;
      await render();
      expect(container.querySelector("main")?.getAttribute("data-theme")).toBe(
        theme
      );
      expect(openButton().getAttribute("aria-label")).toBe(
        "Open: Welcome to Whip"
      );
    }
  );
  it("shows loading and errors without treating unavailable progress as zero", async () => {
    mocks.summary.data = undefined;
    mocks.summary.isLoading = true;
    await render();
    expect(container.textContent).toContain("Loading saved academy progress");
    expect(container.querySelector("progress")).toBeNull();
    mocks.summary.error = new Error("offline");
    await render();
    expect(container.textContent).toContain("Academy progress unavailable");
    await click(findButton("Retry academy"));
    expect(mocks.summary.refetch).toHaveBeenCalled();
  });
});

describe("Claims Academy actual iframe lifecycle", () => {
  it("starts before rendering, keeps same-app navigation and uses only scripts sandbox", async () => {
    let release!: (value: unknown) => void;
    mocks.start.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          release = resolve;
        })
    );
    await render();
    await click(openButton());
    expect(frame()).toBeNull();
    expect(container.textContent).toContain("Starting your new attempt");
    const module = ACADEMY_MODULES[0];
    await act(async () =>
      release({ ...module, moduleId: module.id, attemptId: "fresh" })
    );
    expect(frame().getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame().getAttribute("src")).toBe(
      "/api/training-academy/modules/o-welcome"
    );
    await click(findButton("Back to catalog"));
    expect(container.querySelectorAll(".ca-module")).toHaveLength(36);
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("ignores wrong origin, source, module, version and malformed completion", async () => {
    await render();
    await click(openButton());
    const module = ACADEMY_MODULES[0];
    await send(
      { type: "progress", slide: 1, of: module.slides },
      { origin: window.location.origin }
    );
    await send(
      { type: "progress", slide: 1, of: module.slides },
      { source: {} as Window }
    );
    await send(
      { type: "progress", slide: 1, of: module.slides },
      { moduleId: "i-role" }
    );
    await send({ type: "progress", slide: 1, of: module.slides, version: 2 });
    await send({
      type: "complete",
      correct: 99,
      total: module.quizTotal,
      passed: true,
      completedAt: "2026-12-03T12:00:00.000Z",
    });
    expect(mocks.progress).not.toHaveBeenCalled();
    expect(mocks.complete).not.toHaveBeenCalled();
    await send({ type: "progress", slide: 1, of: module.slides });
    expect(mocks.progress).toHaveBeenCalledTimes(1);
  });
  it("keeps failed completion in player on native Next, then retries before navigating", async () => {
    mocks.complete.mockRejectedValueOnce(new Error("offline"));
    await render();
    await click(openButton());
    await finish();
    expect(container.textContent).toContain("Saving failed");
    expect(container.textContent).not.toContain("Saved · Passed");
    await send({ type: "navigate", target: "next" });
    expect(frame().src).toContain("o-welcome");
    expect(container.textContent).toContain("Navigation is paused");
    await click(findButton("Retry saving"));
    expect(mocks.complete).toHaveBeenCalledTimes(2);
    expect(frame().src).toContain("o-members");
    expect(mocks.start).toHaveBeenCalledTimes(2);
  });
  it("shows failed knowledge check as finished only after server confirms", async () => {
    await render();
    await click(openButton());
    await finish(0);
    expect(container.textContent).toContain(
      "Saved · Finished, not passed · 0/1"
    );
    expect(mocks.invalidate).toHaveBeenCalled();
  });
  it("reopening starts a fresh iframe and ignores the old window", async () => {
    await render();
    await click(openButton());
    const oldWindow = frame().contentWindow;
    await click(findButton("Back to catalog"));
    await click(openButton());
    expect(mocks.start).toHaveBeenCalledTimes(2);
    await send(
      { type: "progress", slide: 1, of: ACADEMY_MODULES[0].slides },
      { source: oldWindow }
    );
    expect(mocks.progress).not.toHaveBeenCalled();
  });
  it("preview identity change unmounts iframe and late start never opens it", async () => {
    let release!: (value: unknown) => void;
    mocks.start.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          release = resolve;
        })
    );
    await render();
    await click(openButton());
    mocks.preview = true;
    mocks.handler = { id: 7, name: "Teammate" };
    mocks.summary.data.viewer = {
      name: "Teammate",
      isPreview: true,
      canWrite: false,
      accountLinked: true,
    };
    await render();
    const module = ACADEMY_MODULES[0];
    await act(async () =>
      release({ ...module, moduleId: module.id, attemptId: "stale" })
    );
    expect(frame()).toBeNull();
    expect(container.textContent).toContain("View only");
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("preview frame reload never starts a write", async () => {
    mocks.preview = true;
    mocks.handler = { id: 7, name: "Teammate" };
    mocks.summary.data.viewer = {
      name: "Teammate",
      isPreview: true,
      canWrite: false,
      accountLinked: true,
    };
    await render();
    await click(openButton());
    await act(async () => {
      frame().dispatchEvent(new Event("load"));
      frame().dispatchEvent(new Event("load"));
    });
    expect(frame()).toBeTruthy();
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.progress).not.toHaveBeenCalled();
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("never crosses track boundary on native next", async () => {
    mocks.preview = true;
    mocks.handler = { id: 7, name: "Teammate" };
    mocks.summary.data.viewer = {
      name: "Teammate",
      isPreview: true,
      canWrite: false,
      accountLinked: true,
    };
    await render();
    await click(openButton("o-success"));
    await send({ type: "navigate", target: "next" }, { moduleId: "o-success" });
    expect(frame().src).toContain("o-success");
  });
  it("shows source gap only for the supplied Claims Pulse module", async () => {
    await render();
    await click(openButton("o-pulse"));
    expect(container.textContent).toContain(
      "pulse-home.png and pulse-quality.png"
    );
    expect(container.textContent).toContain(
      "original text and activities are unchanged"
    );
  });
});
