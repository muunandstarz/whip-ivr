// @vitest-environment happy-dom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACADEMY_MODULES } from "@shared/trainingAcademy";
import { ACADEMY_TOOLS, toolMediaReady } from "@shared/academyToolsCatalog";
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
  startTool: vi.fn(),
  reportTool: vi.fn(),
  ackTool: vi.fn(),
  fetch: vi.fn(),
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
      startToolModule: { useMutation: () => ({ mutateAsync: mocks.startTool }) },
      reportToolPlayback: { useMutation: () => ({ mutateAsync: mocks.reportTool }) },
      acknowledgeToolModule: { useMutation: () => ({ mutateAsync: mocks.ackTool }) },
    },
  },
}));
vi.mock("@/hooks/useAcademyPresenter", () => ({
  useAcademyPresenter: () => ({ access: null }),
}));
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
const nativeHTML = (id = "o-welcome") =>
  `<!DOCTYPE html><html lang="en"><head><style>body{color:black}</style></head><body><script>const SINGLE={"id":"${id}"};const signature={source:'whip-claims-academy'};function boot(){emit('ready',{slides:beatsEl().length})}</script><h1>Protected lesson ${id}</h1></body></html>`;
const htmlResponse = (
  id = "o-welcome",
  options: {
    status?: number;
    contentType?: string;
    html?: string;
    url?: string;
    redirected?: boolean;
  } = {}
) =>
  ({
    ok: (options.status ?? 200) === 200,
    status: options.status ?? 200,
    headers: new Headers({
      "Content-Type": options.contentType ?? "text/html; charset=utf-8",
    }),
    url:
      options.url ??
      `${window.location.origin}/api/training-academy/modules/${id}`,
    redirected: options.redirected ?? false,
    text: vi.fn().mockResolvedValue(options.html ?? nativeHTML(id)),
  }) as unknown as Response;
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
  window.history.replaceState(null, "", "/training");
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.fetch.mockReset();
  mocks.fetch.mockImplementation(async (url: string) =>
    htmlResponse(url.split("/").at(-1))
  );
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
  mocks.startTool.mockImplementation(async ({ moduleId }) => ({
    attemptId: `tool-${moduleId}`, moduleId,
    version: ACADEMY_TOOLS.find(module => module.id === moduleId)!.version,
    ranges: [], position: 0, ended: false, coveredSeconds: 0, watched: false, completedAt: null,
  }));
  mocks.reportTool.mockImplementation(async ({ attemptId, position }) => ({
    attemptId, moduleId: attemptId.slice(5),
    version: ACADEMY_TOOLS.find(module => module.id === attemptId.slice(5))!.version,
    ranges: [], position, ended: false, coveredSeconds: 0, watched: false, completedAt: null,
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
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
      const input = container.querySelector<HTMLInputElement>(
        'input[type="search"]'
      )!;
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )!.set!.call(input, "Welcome");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      for (const [label, value] of [
        ["Filter by track", "Orientation"],
        ["Filter by status", "new"],
      ]) {
        const select = container.querySelector<HTMLSelectElement>(
          `[aria-label="${label}"]`
        )!;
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
    expect(
      container.querySelector<HTMLInputElement>('input[type="search"]')!.value
    ).toBe("");
    expect(
      container.querySelector<HTMLSelectElement>(
        '[aria-label="Filter by track"]'
      )!.value
    ).toBe("all");
    expect(
      container.querySelector<HTMLSelectElement>(
        '[aria-label="Filter by status"]'
      )!.value
    ).toBe("all");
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
    expect(frame().srcdoc).toContain("Protected lesson o-members");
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
    expect(mocks.fetch).not.toHaveBeenCalled();
    const module = ACADEMY_MODULES[0];
    await act(async () =>
      release({ ...module, moduleId: module.id, attemptId: "fresh" })
    );
    expect(frame().getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame().hasAttribute("src")).toBe(false);
    expect(frame().getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(frame().srcdoc).toContain("Protected lesson o-welcome");
    expect(mocks.fetch).toHaveBeenCalledWith(
      `${window.location.origin}/api/training-academy/modules/o-welcome`,
      {
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        signal: expect.any(AbortSignal),
      }
    );
    await click(findButton("Back to catalog"));
    expect(container.querySelectorAll(".ca-module")).toHaveLength(36);
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("waits for both protected HTML and attempt readiness before mounting", async () => {
    let release!: (response: Response) => void;
    mocks.fetch.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          release = resolve;
        })
    );
    await render();
    await click(openButton());
    expect(mocks.start).toHaveBeenCalledTimes(1);
    expect(frame()).toBeNull();
    expect(container.textContent).toContain("Loading protected lesson");
    await act(async () => release(htmlResponse()));
    expect(frame().srcdoc).toContain("Content-Security-Policy");
    expect(frame().hasAttribute("src")).toBe(false);
  });
  it.each([401, 403, 404, 503, 204, 302])(
    "fails closed on protected HTML status %s and retries without duplicating an attempt",
    async status => {
      mocks.fetch.mockResolvedValueOnce(htmlResponse("o-welcome", { status }));
      await render();
      await click(openButton());
      expect(frame()).toBeNull();
      expect(container.textContent).toContain(
        "Lesson HTML could not be loaded securely"
      );
      expect(mocks.progress).not.toHaveBeenCalled();
      expect(mocks.complete).not.toHaveBeenCalled();
      await click(findButton("Retry loading lesson"));
      expect(frame()).toBeTruthy();
      expect(mocks.start).toHaveBeenCalledTimes(1);
      expect(mocks.fetch).toHaveBeenCalledTimes(2);
    }
  );
  it.each([
    { contentType: "text/plain" },
    { html: "<!doctype html><html><head></head><body>Sign in</body></html>" },
    { html: nativeHTML("o-members") },
    { redirected: true },
    { url: `${window.location.origin}/login` },
  ])("rejects non-lesson/non-HTML/redirect responses %j", async options => {
    mocks.fetch.mockResolvedValueOnce(htmlResponse("o-welcome", options));
    await render();
    await click(openButton());
    expect(frame()).toBeNull();
    expect(container.textContent).toContain(
      "Lesson HTML could not be loaded securely"
    );
    expect(mocks.progress).not.toHaveBeenCalled();
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("shows network errors explicitly and retries protected loading", async () => {
    mocks.fetch.mockRejectedValueOnce(new Error("offline"));
    await render();
    await click(openButton());
    expect(frame()).toBeNull();
    expect(container.textContent).toContain(
      "Lesson HTML could not be loaded securely"
    );
    await click(findButton("Retry loading lesson"));
    expect(frame()).toBeTruthy();
    expect(mocks.start).toHaveBeenCalledTimes(1);
  });
  it("bounds stalled HTML loading, aborts it and ignores a late successful response", async () => {
    vi.useFakeTimers();
    let release!: (response: Response) => void;
    mocks.fetch.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          release = resolve;
        })
    );
    await render();
    await click(openButton());
    const signal = mocks.fetch.mock.calls[0][1].signal as AbortSignal;
    await act(async () => vi.advanceTimersByTime(20_000));
    expect(signal.aborted).toBe(true);
    expect(container.textContent).toContain(
      "Lesson HTML could not be loaded securely"
    );
    await act(async () => release(htmlResponse()));
    expect(frame()).toBeNull();
    await click(findButton("Retry loading lesson"));
    expect(frame()).toBeTruthy();
  });
  it("bounds a stalled attempt start and discards its late result", async () => {
    vi.useFakeTimers();
    let release!: (value: unknown) => void;
    mocks.start.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          release = resolve;
        })
    );
    await render();
    await click(openButton());
    await act(async () => vi.advanceTimersByTime(20_000));
    expect(container.textContent).toContain("Module could not be started");
    const module = ACADEMY_MODULES[0];
    await act(async () =>
      release({ ...module, moduleId: module.id, attemptId: "late" })
    );
    expect(frame()).toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
    await click(findButton("Retry starting module"));
    expect(frame()).toBeTruthy();
  });
  it.each(["account", "preview", "module", "unmount"])(
    "aborts old protected loading and discards late HTML on %s change",
    async change => {
      let release!: (response: Response) => void;
      mocks.fetch.mockImplementationOnce(
        () =>
          new Promise(resolve => {
            release = resolve;
          })
      );
      await render();
      await click(openButton());
      const signal = mocks.fetch.mock.calls[0][1].signal as AbortSignal;
      if (change === "account") {
        mocks.user = { id: 99, role: "user" };
        await render();
      } else if (change === "preview") {
        mocks.preview = true;
        mocks.handler = { id: 7, name: "Teammate" };
        mocks.summary.data.viewer = {
          name: "Teammate",
          isPreview: true,
          canWrite: false,
          accountLinked: true,
        };
        await render();
      } else if (change === "module") {
        await click(findButton("Previous module")); // disabled on the first module
        await click(findButton("Back to catalog"));
        await click(openButton("o-members"));
      } else {
        await act(async () => root.render(null));
      }
      expect(signal.aborted).toBe(true);
      await act(async () => release(htmlResponse()));
      expect(frame()?.srcdoc ?? "").not.toContain("Protected lesson o-welcome");
      expect(mocks.progress).not.toHaveBeenCalled();
      expect(mocks.complete).not.toHaveBeenCalled();
    }
  );
  it("discards a late response body after navigation even when fetch already resolved", async () => {
    let release!: (html: string) => void;
    const response = htmlResponse();
    response.text = () =>
      new Promise(resolve => {
        release = resolve;
      });
    mocks.fetch.mockResolvedValueOnce(response);
    await render();
    await click(openButton());
    const signal = mocks.fetch.mock.calls[0][1].signal as AbortSignal;
    await click(findButton("Back to catalog"));
    await act(async () => release(nativeHTML()));
    expect(signal.aborted).toBe(true);
    expect(frame()).toBeNull();
    expect(container.querySelectorAll(".ca-module")).toHaveLength(36);
  });
  it("restores the standard Klutch player without the rejected read/listen banner or controls", async () => {
    let release!: (response: Response) => void;
    mocks.fetch.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          release = resolve;
        })
    );
    await render();
    await click(openButton("f-klutch"));
    expect(frame()).toBeNull();
    await act(async () => release(htmlResponse("f-klutch")));
    expect(frame()).not.toBeNull();
    expect(frame().getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame().getAttribute("src")).toBeNull();
    expect(container.textContent).not.toContain("Read/listen pilot");
    expect(frame().srcdoc).not.toMatch(/academy-reader|speechSynthesis|whip-claims-academy-host/);
    await click(findButton("Back to catalog"));
    expect(frame()).toBeNull();
  });
  it("does not restart on repeated load events but starts a fresh run on repeated native ready", async () => {
    await render();
    await click(openButton());
    const oldFrame = frame();
    const signal = mocks.fetch.mock.calls[0][1].signal as AbortSignal;
    await act(async () => {
      oldFrame.dispatchEvent(new Event("load"));
      oldFrame.dispatchEvent(new Event("load"));
    });
    expect(frame()).toBe(oldFrame);
    expect(mocks.start).toHaveBeenCalledTimes(1);
    await send({ type: "ready", slides: ACADEMY_MODULES[0].slides });
    await send({ type: "ready", slides: ACADEMY_MODULES[0].slides });
    expect(frame()).not.toBe(oldFrame);
    expect(signal.aborted).toBe(true);
    expect(mocks.start).toHaveBeenCalledTimes(2);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    await send(
      { type: "progress", slide: 1, of: ACADEMY_MODULES[0].slides },
      { source: oldFrame.contentWindow }
    );
    expect(mocks.progress).not.toHaveBeenCalled();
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
    expect(frame().srcdoc).toContain("Protected lesson o-welcome");
    expect(container.textContent).toContain("Navigation is paused");
    await click(findButton("Retry saving"));
    expect(mocks.complete).toHaveBeenCalledTimes(2);
    expect(frame().srcdoc).toContain("Protected lesson o-members");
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
    expect(frame().srcdoc).toContain("Protected lesson o-success");
  });
  it("shows recorded screenshot provenance only for Claims Pulse", async () => {
    await render();
    await click(openButton("o-pulse"));
    expect(container.textContent).toContain(
      "two Claims Pulse screenshots are approved"
    );
    expect(container.textContent).toContain(
      "Original activities are unchanged"
    );
  });
});

const withToolsSummary = () => ({
  ...ownSummary(),
  tools: {
    total: ACADEMY_TOOLS.filter(toolMediaReady).length,
    planned: ACADEMY_TOOLS.length,
    watched: 0,
    modules: ACADEMY_TOOLS.map(module => ({
      ...module, available: toolMediaReady(module), watched: false,
      coveredSeconds: 0, position: 0, ended: false, completedAt: null,
    })),
  },
});
const toolVideo = () => container.querySelector<HTMLVideoElement>("video");
async function visitQuery(query: string, eventName: "pushState" | "replaceState" | "popstate" = "pushState") {
  await act(async () => {
    window.history[eventName === "popstate" ? "replaceState" : eventName](null, "", `/training${query}`);
    if (eventName === "popstate") window.dispatchEvent(new PopStateEvent("popstate"));
  });
}

describe("Academy walkthrough discovery and safe deep links", () => {
  it("shows compact saved progress then the prominent ready-video list and retains all 36 original lessons", async () => {
    mocks.summary.data = withToolsSummary();
    await render();
    const ready = ACADEMY_TOOLS.filter(toolMediaReady);
    const spotlight = container.querySelector(".aw-spotlight")!;
    expect(spotlight).toBeTruthy();
    expect(spotlight.textContent).toContain("Video walkthroughs");
    for (const module of ready) {
      const link = spotlight.querySelector<HTMLButtonElement>(`[data-walkthrough-id="${module.id}"] button`)!;
      expect(link?.textContent).toContain(module.title);
      expect(link?.textContent).toContain(`${Math.ceil(module.media.duration / 60)} min`);
    }
    expect(spotlight.querySelector(".aw-browse")).toBeTruthy();
    expect(spotlight.compareDocumentPosition(container.querySelector(".ca-progress")!) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(container.querySelectorAll(".ca-module")).toHaveLength(36);
    expect(container.textContent).toContain("0 / 36 passed");
    expect(toolVideo()).toBeNull();
    expect(mocks.startTool).not.toHaveBeenCalled();
    expect(mocks.reportTool).not.toHaveBeenCalled();
    expect(mocks.ackTool).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
    await click(openButton());
    expect(container.querySelector(".aw-spotlight")).toBeNull();
  });

  it("keeps stateless landing discovery visible while progress is pending or unavailable without opening media", async () => {
    mocks.summary.data = undefined;
    mocks.summary.isLoading = true;
    await render();
    expect(container.querySelectorAll(".aw-video-list li")).toHaveLength(ACADEMY_TOOLS.filter(toolMediaReady).length);
    expect(container.textContent).toContain("Loading saved academy progress");
    mocks.summary.error = new Error("offline");
    await render();
    expect(container.querySelector(".aw-spotlight")).toBeTruthy();
    expect(container.textContent).toContain("Academy progress unavailable");
    expect(mocks.startTool).not.toHaveBeenCalled();
    expect(mocks.reportTool).not.toHaveBeenCalled();
    expect(mocks.ackTool).not.toHaveBeenCalled();
    expect(toolVideo()).toBeNull();
  });

  it("routes Academy spotlight clicks and browse actions, preserving unrelated query values", async () => {
    mocks.summary.data = withToolsSummary();
    await visitQuery("?source=academy&tag=one&tag=two");
    await render();
    const id = "tools-snapsheet-notes";
    await click(container.querySelector<HTMLButtonElement>(`[data-walkthrough-id="${id}"] button`)!);
    expect(new URLSearchParams(window.location.search).get("video")).toBe(id);
    expect(new URLSearchParams(window.location.search).getAll("tag")).toEqual(["one", "two"]);
    expect(toolVideo()?.getAttribute("src")).toBe(`/api/academy-tools/${id}/video`);
    expect(new URLSearchParams(window.location.search).get("view")).toBe("overlay");
    expect(container.querySelector(".aw-spotlight")).toBeTruthy();
    expect(container.querySelector(".ca-page-content")?.hasAttribute("inert")).toBe(true);
    await click(container.querySelector<HTMLButtonElement>('[aria-label="Close video"]')!);
    expect(container.querySelector(".ca-page-content")?.hasAttribute("inert")).toBe(false);
    await click(container.querySelector<HTMLButtonElement>(".aw-browse")!);
    expect(new URLSearchParams(window.location.search).get("collection")).toBe("tools");
    expect(new URLSearchParams(window.location.search).has("video")).toBe(false);
    expect(new URLSearchParams(window.location.search).get("source")).toBe("academy");
    expect(toolVideo()).toBeNull();
    expect(mocks.startTool).toHaveBeenCalledTimes(1);
    expect(mocks.ackTool).not.toHaveBeenCalled();
  });

  it("opens an exact Home deep link once after its matching summary arrives, with no autoplay or credit", async () => {
    const id = "tools-claims-desk";
    mocks.summary.data = undefined;
    mocks.summary.isLoading = true;
    await visitQuery(`?collection=tools&video=${id}&source=home`);
    await render();
    expect(container.querySelector(".ca-tool-player")).toBeNull();
    expect(mocks.startTool).not.toHaveBeenCalled();
    mocks.summary.data = withToolsSummary();
    mocks.summary.isLoading = false;
    await render();
    expect(mocks.startTool).toHaveBeenCalledTimes(1);
    expect(mocks.startTool).toHaveBeenCalledWith({ moduleId: id, previewHandlerId: null });
    expect(toolVideo()?.getAttribute("src")).toBe(`/api/academy-tools/${id}/video`);
    expect(toolVideo()?.hasAttribute("autoplay")).toBe(false);
    expect(container.querySelectorAll(".ca-tool-player")).toHaveLength(1);
    expect(container.querySelectorAll(".ca-module")).toHaveLength(0);
    expect(container.querySelector('a[href="/training?collection=tools"]')).toBeNull();
    await render();
    expect(mocks.startTool).toHaveBeenCalledTimes(1);
    expect(mocks.reportTool).not.toHaveBeenCalled();
    expect(mocks.ackTool).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each(["unknown", "https://example.com/video", "", "tools-driveplus/../video", "duplicate"])("never mounts a player for invalid query %s", async invalid => {
    mocks.summary.data = withToolsSummary();
    const query = invalid === "duplicate" ? "video=tools-driveplus&video=tools-slack" : `video=${encodeURIComponent(invalid)}`;
    await visitQuery(`?collection=tools&${query}`);
    await render();
    expect(container.querySelector(".ca-tool-player")).toBeNull();
    expect(toolVideo()).toBeNull();
    expect(container.textContent).toContain("This video walkthrough is unavailable");
    expect(container.querySelectorAll(".ca-tool-card")).toHaveLength(9);
    expect(mocks.startTool).not.toHaveBeenCalled();
    expect(mocks.reportTool).not.toHaveBeenCalled();
    expect(mocks.ackTool).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each(["missing tools", "not listed", "unavailable", "missing media", "old revision"])("fails closed for a valid id with %s in loaded summary", async reason => {
    mocks.summary.data = withToolsSummary();
    const id = "tools-driveplus";
    if (reason === "missing tools") delete mocks.summary.data.tools;
    else if (reason === "not listed") mocks.summary.data.tools.modules = [];
    else {
      const module = mocks.summary.data.tools.modules[0];
      if (reason === "unavailable") module.available = false;
      if (reason === "missing media") module.media = null;
      if (reason === "old revision") module.version = "retired";
    }
    await visitQuery(`?collection=tools&video=${id}`);
    await render();
    expect(container.querySelector(".ca-tool-player")).toBeNull();
    expect(toolVideo()).toBeNull();
    expect(mocks.startTool).not.toHaveBeenCalled();
    expect(mocks.reportTool).not.toHaveBeenCalled();
    expect(mocks.ackTool).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each(["loading", "pending", "failed", "mismatched preview", "mismatched name", "signed out"])("does not use cached Tools while the viewer summary is %s", async reason => {
    mocks.summary.data = withToolsSummary();
    if (reason === "loading") mocks.summary.isLoading = true;
    if (reason === "pending") (mocks.summary as any).isPending = true;
    if (reason === "failed") mocks.summary.error = new Error("offline");
    if (reason === "signed out") mocks.user = null;
    if (reason.startsWith("mismatched")) {
      mocks.user!.role = "admin";
      mocks.preview = true;
      mocks.handler = { id: 7, name: "Teammate" };
      if (reason === "mismatched name") mocks.summary.data.viewer.isPreview = true;
    }
    await visitQuery("?collection=tools&video=tools-driveplus");
    await render();
    expect(container.querySelector(".ca-tool-player")).toBeNull();
    expect(toolVideo()).toBeNull();
    expect(container.querySelectorAll(".ca-tool-card")).toHaveLength(0);
    expect(container.textContent).not.toContain("Own account");
    expect(mocks.startTool).not.toHaveBeenCalled();
    expect(mocks.reportTool).not.toHaveBeenCalled();
    expect(mocks.ackTool).not.toHaveBeenCalled();
  });

  it("keeps Tools on Back, clears only video, and switches Lessons without losing unrelated query params", async () => {
    mocks.summary.data = withToolsSummary();
    await visitQuery("?collection=tools&video=tools-driveplus&source=home&tag=one&tag=two");
    await render();
    await click(findButton("Back to Tools"));
    const params = new URLSearchParams(window.location.search);
    expect(params.get("collection")).toBe("tools");
    expect(params.has("video")).toBe(false);
    expect(params.get("source")).toBe("home");
    expect(params.getAll("tag")).toEqual(["one", "two"]);
    expect(toolVideo()).toBeNull();
    expect(container.querySelectorAll(".ca-tool-card")).toHaveLength(9);
    expect(mocks.ackTool).not.toHaveBeenCalled();
    await click(findButton("Lessons · 36"));
    const lessons = new URLSearchParams(window.location.search);
    expect(lessons.has("collection")).toBe(false);
    expect(lessons.has("video")).toBe(false);
    expect(lessons.getAll("tag")).toEqual(["one", "two"]);
    expect(container.querySelectorAll(".ca-module")).toHaveLength(36);
    await click(findButton("Video walkthroughs · Tools"));
    expect(new URLSearchParams(window.location.search).get("collection")).toBe("tools");
    expect(container.querySelectorAll(".ca-tool-card")).toHaveLength(9);
  });

  it("updates selection for browser popstate and query-only push/replace without retaining the previous player", async () => {
    mocks.summary.data = withToolsSummary();
    await visitQuery("?collection=tools&video=tools-driveplus&source=home");
    await render();
    const firstVideo = toolVideo();
    await visitQuery("?collection=tools&video=tools-slack&source=home", "replaceState");
    expect(toolVideo()?.getAttribute("src")).toBe("/api/academy-tools/tools-slack/video");
    expect(toolVideo()).not.toBe(firstVideo);
    await visitQuery("?collection=tools&video=tools-driveplus&source=home", "popstate");
    expect(toolVideo()?.getAttribute("src")).toBe("/api/academy-tools/tools-driveplus/video");
    await visitQuery("?collection=tools&source=home", "popstate");
    expect(toolVideo()).toBeNull();
    expect(container.querySelectorAll(".ca-tool-card")).toHaveLength(9);
    await visitQuery("?source=home", "popstate");
    expect(container.querySelectorAll(".ca-module")).toHaveLength(36);
    await click(openButton());
    expect(frame()).toBeTruthy();
    await visitQuery("?collection=tools&source=home", "popstate");
    await visitQuery("?source=home", "popstate");
    expect(frame()).toBeNull();
    expect(container.querySelectorAll(".ca-module")).toHaveLength(36);
    expect(mocks.ackTool).not.toHaveBeenCalled();
  });

  it("follows actual history back and forward between the list and the selected walkthrough", async () => {
    mocks.summary.data = withToolsSummary();
    await visitQuery("?collection=tools&source=academy");
    await render();
    await click(container.querySelector<HTMLButtonElement>('[aria-labelledby="tool-card-tools-driveplus"] button')!);
    expect(toolVideo()?.getAttribute("src")).toBe("/api/academy-tools/tools-driveplus/video");
    await act(async () => {
      window.history.back();
      await new Promise(resolve => setTimeout(resolve, 10));
    });
    expect(toolVideo()).toBeNull();
    expect(container.querySelectorAll(".ca-tool-card")).toHaveLength(9);
    await act(async () => {
      window.history.forward();
      await new Promise(resolve => setTimeout(resolve, 10));
    });
    expect(toolVideo()?.getAttribute("src")).toBe("/api/academy-tools/tools-driveplus/video");
    expect(toolVideo()?.hasAttribute("autoplay")).toBe(false);
    expect(new URLSearchParams(window.location.search).get("source")).toBe("academy");
    expect(mocks.startTool).toHaveBeenCalledTimes(2);
    expect(mocks.ackTool).not.toHaveBeenCalled();
  });

  it("does not open the retired video URL when a pending summary arrives after navigation to Lessons", async () => {
    mocks.summary.data = undefined;
    mocks.summary.isLoading = true;
    await visitQuery("?collection=tools&video=tools-driveplus");
    await render();
    await visitQuery("?source=academy");
    mocks.summary.data = withToolsSummary();
    mocks.summary.isLoading = false;
    await render();
    expect(container.querySelectorAll(".ca-module")).toHaveLength(36);
    expect(container.querySelector(".ca-tool-player")).toBeNull();
    expect(mocks.startTool).not.toHaveBeenCalled();
    expect(mocks.reportTool).not.toHaveBeenCalled();
    expect(mocks.ackTool).not.toHaveBeenCalled();
  });

  it("discards a late selected-video start when a newer URL selects another module", async () => {
    mocks.summary.data = withToolsSummary();
    let release!: (value: unknown) => void;
    mocks.startTool.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    await visitQuery("?collection=tools&video=tools-driveplus");
    await render();
    expect(toolVideo()).toBeNull();
    await visitQuery("?collection=tools&video=tools-slack");
    const currentVideo = toolVideo();
    await act(async () => release({ attemptId: "late", moduleId: ACADEMY_TOOLS[0].id, version: ACADEMY_TOOLS[0].version, ranges: [], position: 0, ended: false, coveredSeconds: 0, watched: false, completedAt: null }));
    expect(toolVideo()).toBe(currentVideo);
    expect(toolVideo()?.getAttribute("src")).toBe("/api/academy-tools/tools-slack/video");
    expect(mocks.startTool).toHaveBeenCalledTimes(2);
    expect(mocks.ackTool).not.toHaveBeenCalled();
  });

  it("preview direct links wait for the actual teammate summary and remain read-only", async () => {
    mocks.summary.data = withToolsSummary();
    mocks.user!.role = "admin";
    mocks.preview = true;
    mocks.handler = { id: 7, name: "Teammate" };
    await visitQuery("?collection=tools&video=tools-driveplus");
    await render();
    expect(toolVideo()).toBeNull();
    mocks.summary.data.viewer = { name: "Teammate", isPreview: true, accountLinked: true, canWrite: false };
    await render();
    expect(toolVideo()?.getAttribute("src")).toBe("/api/academy-tools/tools-driveplus/video");
    expect(toolVideo()?.hasAttribute("autoplay")).toBe(false);
    expect(container.textContent).toContain("View only · nothing is recorded");
    await act(async () => toolVideo()!.dispatchEvent(new Event("ended")));
    expect(mocks.startTool).not.toHaveBeenCalled();
    expect(mocks.reportTool).not.toHaveBeenCalled();
    expect(mocks.ackTool).not.toHaveBeenCalled();
    expect(mocks.teamHook).not.toHaveBeenCalled();
  });
});


describe("Compact Academy tracks and persistent video presentation", () => {
  it("places the complete module library before a separate nine-video rail with a real DrivePlus discovery tile", async () => {
    mocks.summary.data = withToolsSummary();
    await render();
    expect(container.querySelector("h1")?.textContent).toBe("Claims Academy");
    expect(container.querySelector(".ca-catalog-meta")?.textContent).toBe("36 modules across 4 tracks");
    const layout = container.querySelector(".ca-learning-layout")!;
    expect(Array.from(layout.children).map(child => child.className)).toEqual(["ca-module-library", "ca-walkthrough-rail"]);
    expect(layout.querySelectorAll(".ca-module-library .ca-module")).toHaveLength(36);
    expect(layout.querySelectorAll(".ca-walkthrough-rail .aw-video-link")).toHaveLength(9);
    expect(layout.querySelectorAll(".ca-walkthrough-rail .aw-featured")).toHaveLength(1);
    expect(layout.querySelector(".aw-featured")?.getAttribute("data-walkthrough-id")).toBe("tools-driveplus");
    expect(layout.querySelector(".aw-featured .aw-video-title")?.textContent).toBe(ACADEMY_TOOLS[0].title);
    expect(layout.querySelector(".aw-featured .aw-duration")?.textContent).toContain(`${Math.ceil(ACADEMY_TOOLS[0].media!.duration / 60)} min`);
    expect(layout.querySelector(".aw-browse")?.textContent).toContain("View all 9 videos");
    expect(layout.querySelector("video, iframe, audio, img")).toBeNull();
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.startTool).not.toHaveBeenCalled();
  });
  it("uses genuine passed count and a track-scoped saved lesson for Resume without treating search as learning scope", async () => {
    mocks.summary.data = withToolsSummary();
    const modules = mocks.summary.data.modules;
    modules[0].passed = true;
    modules[0].finished = true;
    const target = modules.find((module: any) => module.track === "Injury Track")!;
    target.slide = 3;
    mocks.summary.data.completed = 1;
    mocks.summary.data.finished = 1;
    await render();
    const hero = container.querySelector(".ca-continue-hero")!;
    expect(hero.querySelector("h2")?.textContent).toBe(target.title);
    expect(hero.querySelector(".ca-saved-progress")?.textContent).toBe("1 / 36 passed3% passed");
    expect(hero.querySelector("progress")?.value).toBe(1);
    expect(hero.querySelector("progress")?.max).toBe(36);
    expect(hero.textContent).toContain("Reopening starts the lesson from the beginning");
    const track = container.querySelector<HTMLSelectElement>('[aria-label="Filter by track"]')!;
    await act(async () => {
      track.value = "Orientation";
      track.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(hero.querySelector("h2")?.textContent).toBe(modules[1].title);
    expect(hero.textContent).toContain("Within Orientation");
    const search = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "no matching module");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelectorAll(".ca-module")).toHaveLength(0);
    expect(hero.querySelector("h2")?.textContent).toBe(modules[1].title);
    await act(async () => {
      track.value = "Injury Track";
      track.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(hero.querySelector("h2")?.textContent).toBe(target.title);
    await click(findButton("Resume lesson"));
    expect(mocks.start).toHaveBeenCalledWith({ moduleId: target.id, previewHandlerId: null });
    expect(frame()).toBeTruthy();
    expect(container.querySelector(".ca-walkthrough-rail")).toBeNull();
    expect(mocks.complete).not.toHaveBeenCalled();
    expect(mocks.startTool).not.toHaveBeenCalled();
  });
  it("does not imply the whole Academy is passed when only the selected track has been passed", async () => {
    const modules = mocks.summary.data.modules;
    for (const module of modules.filter((module: any) => module.track === "Orientation")) {
      module.passed = true;
      module.finished = true;
    }
    mocks.summary.data.completed = 19;
    mocks.summary.data.finished = 19;
    await render();
    const track = container.querySelector<HTMLSelectElement>('[aria-label="Filter by track"]')!;
    await act(async () => {
      track.value = "Orientation";
      track.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const hero = container.querySelector(".ca-continue-hero")!;
    expect(hero.querySelector("h2")?.textContent).toBe("All modules in this track passed");
    expect(hero.querySelector(".ca-saved-progress")?.textContent).toContain("19 / 36 passed");
    expect(hero.querySelector("button")).toBeNull();
    expect(container.querySelectorAll(".ca-module")).toHaveLength(19);
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("keeps four compact track disclosures and expands/collapses without learning writes", async () => {
    await render();
    const tracks = Array.from(container.querySelectorAll<HTMLDetailsElement>("details.ca-track"));
    expect(tracks).toHaveLength(4);
    expect(tracks.map(track => track.open)).toEqual([true, false, false, false]);
    expect(tracks.map(track => track.querySelectorAll(".ca-module").length)).toEqual([19, 10, 4, 3]);
    await click(findButton("Expand all"));
    expect(tracks.every(track => track.open)).toBe(true);
    await click(findButton("Collapse all"));
    expect(tracks.every(track => !track.open)).toBe(true);
    expect(container.querySelectorAll(".ca-module")).toHaveLength(36);
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.progress).not.toHaveBeenCalled();
    expect(mocks.complete).not.toHaveBeenCalled();
    expect(mocks.startTool).not.toHaveBeenCalled();
  });
  it("reveals matching tracks for search and selected-track filters, retaining native module opening", async () => {
    await render();
    await click(findButton("Collapse all"));
    const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    const target = ACADEMY_MODULES.find(module => module.track === "Injury Track")!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, target.title);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelectorAll(".ca-module")).toHaveLength(1);
    expect(container.querySelector<HTMLDetailsElement>("details.ca-track")?.open).toBe(true);
    await click(openButton(target.id));
    expect(frame()).toBeTruthy();
    expect(mocks.start).toHaveBeenCalledWith({ moduleId: target.id, previewHandlerId: null });
    expect(mocks.startTool).not.toHaveBeenCalled();
  });
  it("keeps one native video and one attempt across overlay, side, corner and full-page modes", async () => {
    mocks.summary.data = withToolsSummary();
    await render();
    await click(container.querySelector<HTMLButtonElement>('[data-walkthrough-id="tools-claims-pulse"] .aw-video-link')!);
    const video = toolVideo()!;
    video.currentTime = 23;
    expect(container.querySelector('[role="dialog"][aria-modal="true"]')).toBeTruthy();
    expect(container.querySelector(".ca-page-content")?.hasAttribute("inert")).toBe(true);
    for (const [label, view] of [["Side panel", "side"], ["Corner player", "corner"], ["Full training page", "page"], ["Overlay", "overlay"]]) {
      await click(container.querySelector<HTMLButtonElement>(`.ca-video-modes [aria-label="${label}"]`)!);
      expect(toolVideo()).toBe(video);
      expect(video.currentTime).toBe(23);
      expect(container.querySelectorAll("video")).toHaveLength(1);
      expect(container.querySelector(".ca-video-workspace")?.getAttribute("data-video-view")).toBe(view);
      expect(new URLSearchParams(window.location.search).get("view") ?? "page").toBe(view);
      expect(container.querySelector(".ca-page-content")?.hasAttribute("inert")).toBe(view === "overlay");
    }
    expect(video.hasAttribute("autoplay")).toBe(false);
    expect(mocks.startTool).toHaveBeenCalledTimes(1);
    expect(mocks.reportTool).not.toHaveBeenCalled();
    expect(mocks.ackTool).not.toHaveBeenCalled();
  });
  it("retains the overlay until its zero-credit position flush is saved, and never marks closing as watched", async () => {
    mocks.summary.data = withToolsSummary();
    await render();
    await click(container.querySelector<HTMLButtonElement>('[data-walkthrough-id="tools-driveplus"] .aw-video-link')!);
    let resolve!: (value: unknown) => void;
    mocks.reportTool.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    await click(container.querySelector<HTMLButtonElement>('[aria-label="Close video"]')!);
    expect(toolVideo()).toBeTruthy();
    expect(container.textContent).toContain("Waiting for saved playback");
    expect(mocks.reportTool).toHaveBeenCalledWith({ attemptId: "tool-tools-driveplus", segment: null, position: 0, ended: false, previewHandlerId: null });
    const module = ACADEMY_TOOLS[0];
    await act(async () => resolve({ attemptId: "tool-tools-driveplus", moduleId: module.id, version: module.version, ranges: [], position: 0, ended: false, coveredSeconds: 0, watched: false, completedAt: null }));
    expect(toolVideo()).toBeNull();
    expect(container.querySelector(".ca-page-content")?.hasAttribute("inert")).toBe(false);
    expect(container.querySelectorAll(".ca-module")).toHaveLength(36);
    expect(mocks.ackTool).not.toHaveBeenCalled();
  });
  it("mode changes and discovery collapse remain write-free in preview", async () => {
    mocks.user!.role = "admin";
    mocks.preview = true;
    mocks.handler = { id: 7, name: "Teammate" };
    mocks.summary.data = withToolsSummary();
    mocks.summary.data.viewer = { name: "Teammate", isPreview: true, accountLinked: true, canWrite: false };
    await render();
    await click(container.querySelector<HTMLButtonElement>(".aw-collapse")!);
    await click(container.querySelector<HTMLButtonElement>(".aw-collapse")!);
    await click(container.querySelector<HTMLButtonElement>('[data-walkthrough-id="tools-driveplus"] .aw-video-link')!);
    const video = toolVideo();
    for (const label of ["Side panel", "Corner player", "Full training page", "Overlay"]) await click(container.querySelector<HTMLButtonElement>(`.ca-video-modes [aria-label="${label}"]`)!);
    expect(toolVideo()).toBe(video);
    await click(container.querySelector<HTMLButtonElement>('[aria-label="Close video"]')!);
    expect(mocks.startTool).not.toHaveBeenCalled();
    expect(mocks.reportTool).not.toHaveBeenCalled();
    expect(mocks.ackTool).not.toHaveBeenCalled();
    expect(mocks.teamHook).not.toHaveBeenCalled();
  });
});


describe("Academy semantic focus restoration", () => {
  it("returns focus to the recreated original video action after full-page mode and overlay close", async () => {
    mocks.summary.data = withToolsSummary();
    await render();
    const selector = '[data-walkthrough-id="tools-claims-pulse"] .aw-video-link';
    const opener = container.querySelector<HTMLButtonElement>(selector)!;
    opener.focus();
    await click(opener);
    const video = toolVideo();
    await click(container.querySelector<HTMLButtonElement>('.ca-video-modes [aria-label="Full training page"]')!);
    expect(opener.isConnected).toBe(false);
    await click(container.querySelector<HTMLButtonElement>('.ca-video-modes [aria-label="Overlay"]')!);
    expect(toolVideo()).toBe(video);
    await click(container.querySelector<HTMLButtonElement>('[aria-label="Close video"]')!);
    await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)); });
    const recreated = container.querySelector<HTMLButtonElement>(selector)!;
    expect(recreated).not.toBe(opener);
    expect(document.activeElement).toBe(recreated);
    expect(mocks.startTool).toHaveBeenCalledTimes(1);
    expect(mocks.ackTool).not.toHaveBeenCalled();
  });
});
