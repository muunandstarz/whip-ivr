// @vitest-environment happy-dom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  mutation: {
    isPending: false,
    error: null as any,
    variables: undefined as any,
    mutate: vi.fn(),
  },
  summaryHook: vi.fn(),
  teamHook: vi.fn(),
  mutationHook: vi.fn(),
  invalidateSummary: vi.fn(),
  invalidateTeam: vi.fn(),
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: mocks.user }),
}));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({
    impersonating: mocks.handler,
    isImpersonating: mocks.preview,
  }),
}));
vi.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({ theme: mocks.theme }),
}));
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      training: {
        getSummary: { invalidate: mocks.invalidateSummary },
        teamCompletion: { invalidate: mocks.invalidateTeam },
      },
    }),
    training: {
      getSummary: {
        useQuery: (...args: unknown[]) => {
          mocks.summaryHook(...args);
          return mocks.summary;
        },
      },
      teamCompletion: {
        useQuery: (...args: unknown[]) => {
          mocks.teamHook(...args);
          return mocks.team;
        },
      },
      setComplete: {
        useMutation: (...args: unknown[]) => {
          mocks.mutationHook(...args);
          return mocks.mutation;
        },
      },
    },
  },
}));
import Training from "@/components/ClaimsAcademyLegacy";
const modules = () => [
  {
    id: "recorded-statements",
    title: "Recorded statements",
    audiences: ["Intake", "First Party"],
    sourceHref: null,
    complete: false,
    completedAt: null,
  },
  {
    id: "claim-at-a-glance",
    title: "Reading a claim at a glance",
    audiences: ["Processors"],
    sourceHref: null,
    complete: false,
    completedAt: null,
  },
  {
    id: "loss-of-use-diminished-value",
    title: "Loss of Use and diminished value",
    audiences: ["First Party"],
    sourceHref: "https://claude.ai/artifact/HB6kQcvrK6H1KA2Xw2xcTJ",
    complete: false,
    completedAt: null,
  },
];
const summary = () => ({
  completed: 0,
  total: 3,
  modules: modules(),
  viewer: {
    name: "Synthetic account",
    isPreview: false,
    canWrite: true,
    accountLinked: true,
  },
  canViewTeam: false,
});
let root: Root;
let container: HTMLDivElement;
const button = (label: string) =>
  container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
async function render() {
  await act(async () => root.render(React.createElement(Training)));
}
async function click(el: HTMLElement) {
  await act(async () => el.click());
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.user = { id: 41, role: "user" };
  mocks.preview = false;
  mocks.handler = null;
  mocks.theme = "light";
  mocks.summary = {
    data: summary(),
    error: null,
    isLoading: false,
    refetch: vi.fn(),
  };
  mocks.team = {
    data: { modules: modules(), members: [] },
    error: null,
    isLoading: false,
    refetch: vi.fn(),
  };
  mocks.mutation = {
    isPending: false,
    error: null,
    variables: undefined,
    mutate: vi.fn(),
  };
  mocks.invalidateSummary.mockResolvedValue(undefined);
  mocks.invalidateTeam.mockResolvedValue(undefined);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("Legacy Training retained React panel", () => {
  it("renders only real queried progress, three audience-labeled modules, and a protected new-tab source", async () => {
    await render();
    expect(container.textContent).toContain("0 of 3 modules complete");
    expect(container.querySelectorAll("article")).toHaveLength(3);
    expect(container.textContent).toContain("Intake · First Party");
    expect(container.textContent).toContain("Processors");
    expect(
      container.textContent?.match(/Training content not linked yet/g)
    ).toHaveLength(2);
    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0].href).toBe(
      "https://claude.ai/artifact/HB6kQcvrK6H1KA2Xw2xcTJ"
    );
    expect(links[0].target).toBe("_blank");
    expect(links[0].rel).toBe("noopener noreferrer");
    expect(links[0].textContent).toContain("opens in a new tab");
    expect(mocks.teamHook).not.toHaveBeenCalled();
    expect(mocks.mutation.mutate).not.toHaveBeenCalled();
  });
  it("submits only module state for own account and does not fabricate progress before persistence", async () => {
    await render();
    await click(button("Mark complete: Recorded statements"));
    expect(mocks.mutation.mutate).toHaveBeenCalledWith({
      moduleId: "recorded-statements",
      complete: true,
      previewHandlerId: null,
    });
    expect(container.textContent).toContain("0 of 3 modules complete");
    const options = mocks.mutationHook.mock.calls.at(-1)![0];
    await act(async () => options.onSuccess());
    expect(mocks.invalidateSummary).toHaveBeenCalled();
    expect(mocks.invalidateTeam).not.toHaveBeenCalled();
    mocks.summary.data.completed = 1;
    mocks.summary.data.modules[0].complete = true;
    mocks.summary.data.modules[0].completedAt = 1790000000000;
    await render();
    expect(container.textContent).toContain("1 of 3 modules complete");
    await click(button("Undo completion: Recorded statements"));
    expect(mocks.mutation.mutate).toHaveBeenLastCalledWith({
      moduleId: "recorded-statements",
      complete: false,
      previewHandlerId: null,
    });
  });
  it("keeps all toggles disabled while saving, with an explicit Saving status", async () => {
    mocks.mutation.isPending = true;
    mocks.mutation.variables = { moduleId: "recorded-statements" };
    await render();
    expect(container.textContent).toContain("Saving…");
    expect(
      Array.from(
        container.querySelectorAll<HTMLButtonElement>("article button")
      ).every(button => button.disabled)
    ).toBe(true);
  });
  it("uses real completion state for accessible text and a progress value", async () => {
    mocks.summary.data.completed = 2;
    mocks.summary.data.modules[0].complete = true;
    mocks.summary.data.modules[2].complete = true;
    await render();
    expect(container.textContent).toContain("2 of 3 modules complete");
    expect(container.querySelector("progress")?.value).toBe(2);
    expect(container.querySelector("progress")?.max).toBe(3);
    expect(button("Undo completion: Recorded statements").disabled).toBe(false);
  });
  it("never mounts team/admin queries or permits mutation in Handler Preview", async () => {
    mocks.user = { id: 41, role: "admin" };
    mocks.preview = true;
    mocks.handler = { id: 7, name: "Synthetic Handler" };
    // Stale native-admin data cannot accidentally mount an admin child.
    mocks.summary.data.canViewTeam = true;
    mocks.summary.data.viewer.isPreview = true;
    mocks.summary.data.viewer.canWrite = false;
    await render();
    expect(mocks.summaryHook).toHaveBeenCalledWith(
      { previewHandlerId: 7 },
      expect.anything()
    );
    expect(mocks.teamHook).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("Team completion\n");
    await click(button("Mark complete: Recorded statements"));
    expect(mocks.mutation.mutate).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Handler Preview is read-only");
  });
  it("native admins see one table row per supplied actual member, one module column, and explicit statuses", async () => {
    mocks.user = { id: 41, role: "admin" };
    mocks.summary.data.canViewTeam = true;
    const memberModules = modules();
    memberModules[1].complete = true;
    mocks.team.data.members = [
      {
        key: "handler-7",
        name: "Synthetic Handler",
        role: "Processor",
        accountCount: 1,
        modules: memberModules,
      },
      {
        key: "handler-8",
        name: "No Account Member",
        role: "Intake",
        accountCount: 0,
        modules: modules(),
      },
    ];
    await render();
    expect(mocks.teamHook).toHaveBeenCalledWith(
      { previewHandlerId: null },
      { retry: false }
    );
    expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(container.querySelectorAll("thead th")).toHaveLength(4);
    expect(container.querySelectorAll("tbody td")).toHaveLength(6);
    expect(container.querySelector("tbody")?.textContent).toContain("Complete");
    expect(container.querySelector("tbody")?.textContent).toContain(
      "Not started"
    );
    expect(container.textContent).toContain("No linked account");
    const options = mocks.mutationHook.mock.calls.at(-1)![0];
    await act(async () => options.onSuccess());
    expect(mocks.invalidateTeam).toHaveBeenCalled();
  });
  it("unmounts team reporting when native admin switches into preview", async () => {
    mocks.user = { id: 41, role: "admin" };
    mocks.summary.data.canViewTeam = true;
    await render();
    expect(mocks.teamHook).toHaveBeenCalledTimes(1);
    mocks.preview = true;
    mocks.handler = { id: 7, name: "Synthetic" };
    await render();
    expect(mocks.teamHook).toHaveBeenCalledTimes(1);
    expect(container.querySelector("table")).toBeNull();
  });
  it("shows no fake zero progress or toggles while loading", async () => {
    mocks.summary.data = undefined;
    mocks.summary.isLoading = true;
    await render();
    expect(container.textContent).toContain(
      "Loading your saved training progress"
    );
    expect(container.textContent).not.toContain("0 of 3");
    expect(container.querySelectorAll("article")).toHaveLength(0);
  });
  it("fails visibly and hides stale progress on a query error", async () => {
    mocks.summary.error = new Error("Synthetic failure");
    await render();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Training progress unavailable"
    );
    expect(container.textContent).not.toContain("0 of 3 modules");
    expect(container.querySelectorAll("article")).toHaveLength(0);
    const retry = Array.from(container.querySelectorAll("button")).find(
      button => button.textContent?.includes("Retry loading progress")
    )!;
    await click(retry);
    expect(mocks.summary.refetch).toHaveBeenCalled();
  });
  it("shows persisted progress unchanged and a clear error if a mutation fails", async () => {
    mocks.mutation.error = new Error("Synthetic write failure");
    await render();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "could not be saved"
    );
    expect(container.textContent).toContain("0 of 3 modules complete");
  });
  it.each(["light", "dark", "high-contrast"])(
    "provides scoped readable theme colors and specified headline/body fonts for %s",
    async theme => {
      mocks.theme = theme;
      await render();
      const page = container.querySelector<HTMLElement>(".claims-training")!;
      expect(page.style.fontFamily).toBe("Inter, sans-serif");
      expect(page.style.getPropertyValue("--training-text")).toBe(
        theme === "light" ? "#0e1330" : theme === "dark" ? "#f1f5ff" : "#000000"
      );
      expect(container.querySelector("style")?.textContent).toContain(
        "'Plus Jakarta Sans'"
      );
      expect(container.querySelector("style")?.textContent).toContain(
        "focus-visible"
      );
    }
  );
  it("does not enable authenticated query without a user", async () => {
    mocks.user = null;
    mocks.summary.data = undefined;
    await render();
    expect(mocks.summaryHook).toHaveBeenCalledWith(
      { previewHandlerId: null },
      { enabled: false, retry: false }
    );
    expect(mocks.teamHook).not.toHaveBeenCalled();
  });
});
