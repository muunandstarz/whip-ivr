// @vitest-environment happy-dom
// Retained synthetic presentation regression, not the production route lifecycle.
// LossIntakeDispatch.retirement.test.ts verifies the real retired default with zero queries.
vi.mock("@shared/lossIntakeLifecycle", () => ({ LOSS_INTAKE_DISPATCH_RETIRED: false }));
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const m = vi.hoisted(() => ({
  user: {
    id: 77,
    role: "admin",
    name: "Synthetic Admin",
    handlerProfileId: null as number | null,
  },
  preview: null as { id: number; name: string } | null,
  authLoading: false,
  authError: null as Error | null,
  intake: vi.fn(),
  daily: vi.fn(),
  health: vi.fn(),
  tracker: vi.fn(),
  access: vi.fn(),
  count: vi.fn(),
  list: vi.fn(),
  history: vi.fn(),
  claim: vi.fn(),
  release: vi.fn(),
  processorClaim: vi.fn(),
  filed: vi.fn(),
  notClaim: vi.fn(),
  invalidate: vi.fn(),
  refetch: vi.fn(),
  intakeFresh: true,
  accessFresh: true,
  countFresh: true,
  listFresh: true,
  intakeError: null as Error | null,
  countError: null as Error | null,
  accessError: null as Error | null,
  overrideAccess: undefined as any,
  countData: null as any,
  listData: null as any,
  qa: vi.fn(),
  generatedScope: "",
  generatedQueue: null as any,
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: m.user, loading: m.authLoading, error: m.authError }),
}));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({
    impersonating: m.preview,
    isImpersonating: Boolean(m.preview),
  }),
}));
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: any) => React.createElement("div", null, children),
}));
vi.mock("@/components/LossIntakeQaDashboard", () => ({
  LossIntakeQaDashboard: (props: any) => {
    m.qa(props);
    return React.createElement(
      "div",
      { "data-testid": "briefing" },
      `${props.viewerName}: ${props.claims.length} personal records`
    );
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      lossIntake: { workQueue: { list: { invalidate: m.invalidate } } },
      lossIntakeProcessors: {
        list: { invalidate: m.invalidate },
        count: { invalidate: m.invalidate },
        history: { invalidate: m.invalidate },
      },
    }),
    lossIntake: {
      workQueue: {
        list: { useQuery: m.intake },
        dailyMetrics: { useQuery: m.daily },
        claim: { useMutation: () => ({ mutate: m.claim, isPending: false }) },
        release: {
          useMutation: () => ({ mutate: m.release, isPending: false }),
        },
      },
      syncHealth: { useQuery: m.health },
      claimsTrackerStatus: { useQuery: m.tracker },
    },
    lossIntakeProcessors: {
      access: { useQuery: m.access },
      count: { useQuery: m.count },
      list: { useQuery: m.list },
      history: { useQuery: m.history },
      claimFiling: {
        useMutation: () => ({ mutate: m.processorClaim, isPending: false }),
      },
      markFiled: { useMutation: () => ({ mutate: m.filed, isPending: false }) },
      markNotAClaim: {
        useMutation: () => ({ mutate: m.notClaim, isPending: false }),
      },
    },
  },
}));
vi.mock("@/components/ui/tabs", async () => {
  const R = await import("react");
  const Context = R.createContext({
    value: "",
    onValueChange: (_: string) => {},
  });
  return {
    Tabs: ({ value, onValueChange, children }: any) =>
      R.createElement(
        Context.Provider,
        { value: { value, onValueChange } },
        children
      ),
    TabsList: ({ children, ...props }: any) =>
      R.createElement("div", { ...props, role: "tablist" }, children),
    TabsTrigger: ({ value, children, ...props }: any) => {
      const ctx = R.useContext(Context);
      return R.createElement(
        "button",
        {
          ...props,
          role: "tab",
          "aria-selected": ctx.value === value,
          onClick: () => ctx.onValueChange(value),
        },
        children
      );
    },
    TabsContent: ({ value, children, ...props }: any) => {
      const ctx = R.useContext(Context);
      return value === ctx.value
        ? R.createElement("div", { ...props, role: "tabpanel" }, children)
        : null;
    },
  };
});
vi.mock("@/components/ui/sheet", () => ({
  Sheet: ({ open, children }: any) =>
    open ? React.createElement("div", { role: "dialog" }, children) : null,
  SheetContent: ({ children, onCloseAutoFocus: _, ...props }: any) =>
    React.createElement("div", props, children),
  SheetHeader: ({ children }: any) =>
    React.createElement("div", null, children),
  SheetTitle: ({ children }: any) => React.createElement("h2", null, children),
  SheetDescription: ({ children }: any) =>
    React.createElement("p", null, children),
}));
import LossIntakeDispatch from "./LossIntakeDispatch";
function intakeRow(id: number, owner: number | null = null) {
  return {
    id,
    memberName: `Synthetic Intake ${id}`,
    customerId: `TEST-${id}`,
    market: "Synthetic",
    vinLastSix: "123456",
    reportedVinLastSix: "123456",
    sourceChannel: "claims",
    postedAt: new Date("2026-12-01T16:00:00Z"),
    completedAt: null,
    claimedByHandlerId: owner,
    claimedByName: owner ? `Owner ${owner}` : null,
    claimedAt: null,
    onSiteFlag: false,
    onSiteReason: null,
    firstContactAt: null,
    firstResponseBusinessMinutes: null,
    contactAttempts: 0,
    inspectionScheduledAt: null,
    inspectionScheduleSource: null,
    slaState: "within_sla",
    slaTargetBusinessMinutes: 240,
    factsOfLoss: "Synthetic Intake facts",
    preliminaryLiability: null,
    rideshareStatus: null,
    slackPermalink: "https://synthetic.slack.com/archives/TEST/p123",
    dateOfLoss: "2026-11-01",
    preferredLanguage: null,
    vinCorrectionEvidence: null,
  };
}
function access() {
  if (m.overrideAccess !== undefined) return m.overrideAccess;
  const id = m.preview?.id ?? m.user.handlerProfileId;
  const processor = id === 3 || id === 30002;
  return {
    canRead: (m.user.role === "admin" && !m.preview) || processor,
    canWrite: !m.preview,
    preview: Boolean(m.preview),
    actorKey: processor ? `handler:${id}` : `user:${m.user.id}`,
    handlerId: processor ? id : null,
    handlerName: processor ? "Synthetic Processor" : null,
  };
}
function processorQueue() {
  return {
    available: true,
    warning: null,
    counts: { total: 1, not_started: 1, filing: 0, filed: 0, review: 0 },
    refreshedAt: new Date("2026-12-02T12:00:00Z"),
    access: access(),
    reviewItems: [],
    items: [
      {
        ...intakeRow(100),
        memberName: "Synthetic Processor Notice",
        channelName: "claims",
        processorStatus: "not_started",
        processorTakenByHandlerId: null,
        processorTakenByName: null,
        processorTakenAt: null,
        processorClaimNumber: null,
        processorStatusUpdatedBy: null,
        processorFiledVisibleUntil: null,
        lastSyncedAt: new Date(),
        missingElements: null,
        dataWarnings: null,
        hasPhotos: false,
        attachmentCount: 0,
      },
    ],
  };
}
let root: Root;
let container: HTMLDivElement;
const text = () => container.textContent ?? "";
const tab = (name: string) =>
  Array.from(
    container.querySelectorAll<HTMLButtonElement>('[role="tab"]')
  ).find(el => el.textContent?.startsWith(name))!;
const button = (label: string) =>
  Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
    el => el.textContent?.trim() === label
  )!;
async function mount() {
  await act(async () => root.render(React.createElement(LossIntakeDispatch)));
}
async function click(el: HTMLElement) {
  expect(el).toBeTruthy();
  await act(async () => el.click());
}
async function change(id: string, value: string) {
  const el = container.querySelector<HTMLInputElement | HTMLSelectElement>(
    `#${id}`
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype,
      "value"
    )!.set!.call(el, value);
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? "change" : "input", {
        bubbles: true,
      })
    );
  });
}
const options = (hook: ReturnType<typeof vi.fn>) => hook.mock.calls.at(-1)![1];
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });
  sessionStorage.clear();
  window.history.replaceState(null, "", "/loss-intake");
  m.user = {
    id: 77,
    role: "admin",
    name: "Synthetic Admin",
    handlerProfileId: null,
  };
  m.preview = null;
  m.authLoading = false;
  m.authError = null;
  m.intakeFresh = true;
  m.accessFresh = true;
  m.countFresh = true;
  m.listFresh = true;
  m.intakeError = null;
  m.countError = null;
  m.accessError = null;
  m.overrideAccess = undefined;
  m.countData = {
    available: true,
    warning: null,
    counts: { total: 7, not_started: 5, filing: 1, filed: 1, review: 0 },
    refreshedAt: new Date(),
  };
  m.listData = null;
  m.intake.mockImplementation(() => ({
    data: { items: [intakeRow(1, 6), intakeRow(2, 4), intakeRow(3)] },
    isFetchedAfterMount: m.intakeFresh,
    isLoading: false,
    isFetching: false,
    error: m.intakeError,
    refetch: m.refetch,
  }));
  m.daily.mockReturnValue({
    data: [],
    isLoading: false,
    error: null,
    refetch: m.refetch,
  });
  m.health.mockReturnValue({
    data: undefined,
    isLoading: true,
    error: null,
    refetch: m.refetch,
  });
  m.tracker.mockReturnValue({
    data: undefined,
    isLoading: true,
    error: null,
    refetch: m.refetch,
  });
  m.access.mockImplementation(() => ({
    data: access(),
    isFetchedAfterMount: m.accessFresh,
    isLoading: false,
    isFetching: false,
    error: m.accessError,
  }));
  m.count.mockImplementation(() => ({
    data: m.countData,
    isFetchedAfterMount: m.countFresh,
    isLoading: false,
    isFetching: false,
    error: m.countError,
  }));
  m.generatedScope = "";
  m.generatedQueue = null;
  m.list.mockImplementation(() => {
    const scope = JSON.stringify(access());
    if (m.generatedScope !== scope) {
      m.generatedScope = scope;
      m.generatedQueue = processorQueue();
    }
    return {
      data: m.listData ?? m.generatedQueue,
      isFetchedAfterMount: m.listFresh,
      isLoading: false,
      isFetching: false,
      error: null,
      refetch: m.refetch,
    };
  });
  m.history.mockReturnValue({ data: [], error: null, isLoading: false });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("Dispatch final independent queue integration", () => {
  it("native admin defaults to Intake and sees separate live tab counts even with Processors inactive", async () => {
    await mount();
    expect(tab("Intake").getAttribute("aria-selected")).toBe("true");
    expect(tab("Intake").textContent).toBe("Intake 3");
    expect(tab("Processors").textContent).toBe("Processors 7");
    expect(options(m.intake).enabled).toBe(true);
    expect(options(m.count).enabled).toBe(true);
    expect(m.list).not.toHaveBeenCalled();
    await click(tab("Processors"));
    expect(text()).toContain("Synthetic Processor Notice");
    expect(options(m.list).enabled).toBe(true);
    expect(text()).toContain("Do not call the member");
    expect(button("Claim Filing").disabled).toBe(false);
    await click(button("Claim Filing"));
    expect(m.processorClaim).toHaveBeenCalledWith({ claimId: 100 });
  });
  it.each([3, 30002])(
    "processor %i cannot enable any Intake read or action, and can open its own real workflow",
    async id => {
      m.user = {
        id: 88,
        role: "user",
        name: "Synthetic Processor",
        handlerProfileId: id,
      };
      await mount();
      expect(text()).toContain("Intake unavailable in this scope");
      expect(text()).not.toContain("Synthetic Intake");
      expect(tab("Intake").textContent).toBe("Intake —");
      expect(options(m.intake).enabled).toBe(false);
      expect(options(m.daily).enabled).toBe(false);
      expect(m.health).not.toHaveBeenCalled();
      expect(m.tracker).not.toHaveBeenCalled();
      await click(button("Open Processors queue"));
      expect(text()).toContain("Synthetic Processor Notice");
      await click(button("Claim Filing"));
      expect(m.processorClaim).toHaveBeenCalledWith({ claimId: 100 });
      expect(m.claim).not.toHaveBeenCalled();
    }
  );
  it.each([4, 6, 30003])(
    "Intake handler %i keeps Intake access and cannot enable processor access/count/list",
    async id => {
      m.user = {
        id: 88,
        role: "user",
        name: "Synthetic Intake Rep",
        handlerProfileId: id,
      };
      await mount();
      expect(options(m.intake).enabled).toBe(true);
      expect(options(m.access).enabled).toBe(false);
      expect(options(m.count).enabled).toBe(false);
      expect(tab("Processors").textContent).toBe("Processors —");
      await click(tab("Processors"));
      expect(text()).toContain("Processor access unavailable");
      expect(text()).not.toContain("Synthetic Processor Notice");
      expect(options(m.list).enabled).toBe(false);
    }
  );
  it.each([3, 30002])(
    "exact admin preview %i enables only the processor queue and stays read-only",
    async id => {
      m.preview = { id, name: "Synthetic Processor Preview" };
      await mount();
      expect(options(m.intake).enabled).toBe(false);
      expect(options(m.daily).enabled).toBe(false);
      await click(button("Open Processors queue"));
      expect(text()).toContain("Read-only processor preview");
      expect(button("Claim Filing").disabled).toBe(true);
      await click(button("Claim Filing"));
      expect(m.processorClaim).not.toHaveBeenCalled();
      expect(m.health).not.toHaveBeenCalled();
      expect(m.tracker).not.toHaveBeenCalled();
    }
  );
  it.each([4, 6, 30003])(
    "Intake admin preview %i cannot enable processor APIs and has no Intake writes",
    async id => {
      m.preview = { id, name: "Synthetic Intake Preview" };
      await mount();
      expect(options(m.intake).enabled).toBe(true);
      expect(options(m.count).enabled).toBe(false);
      expect(
        container.querySelector('button[aria-label^="Claim item"]')
      ).toBeNull();
      expect(
        container.querySelector('button[aria-label^="Release item"]')
      ).toBeNull();
    }
  );
  it("denies unknown previews and forged non-admin preview state despite cached rows", async () => {
    m.preview = { id: 999, name: "Unauthorized Preview" };
    await mount();
    expect(text()).toContain("Loss Intake access is restricted");
    expect(options(m.intake).enabled).toBe(false);
    expect(options(m.access).enabled).toBe(false);
    expect(text()).not.toContain("Synthetic Intake");
    m.user = { ...m.user, role: "user", handlerProfileId: 3 };
    m.preview = { id: 3, name: "Forged" };
    await mount();
    expect(text()).toContain("Loss Intake access is restricted");
    expect(options(m.access).enabled).toBe(false);
  });
  it("counts never turn unavailable, failed or merely cached results into false zeros", async () => {
    m.intakeFresh = false;
    m.accessFresh = false;
    await mount();
    expect(tab("Intake").textContent).toBe("Intake —");
    expect(tab("Processors").textContent).toBe("Processors —");
    expect(options(m.count).enabled).toBe(false);
    expect(text()).not.toContain("Synthetic Intake");
    m.intakeFresh = true;
    m.accessFresh = true;
    m.countFresh = false;
    await mount();
    expect(tab("Processors").textContent).toBe("Processors —");
    m.countFresh = true;
    m.countData = {
      available: false,
      counts: null,
      warning: "Synthetic Tracker unavailable",
    };
    await mount();
    expect(tab("Processors").textContent).toBe("Processors —");
    m.countData = { available: true, counts: { total: 0 } };
    await mount();
    expect(tab("Processors").textContent).toBe("Processors 0");
    m.intakeError = new Error("Synthetic Intake outage");
    m.countError = new Error("Synthetic count outage");
    await mount();
    expect(tab("Intake").textContent).toBe("Intake —");
    expect(tab("Processors").textContent).toBe("Processors —");
  });
  it("requires exact fresh server actor and preview identity before requesting count", async () => {
    m.preview = { id: 3, name: "Preview" };
    m.overrideAccess = { ...access(), preview: false };
    await mount();
    expect(options(m.count).enabled).toBe(false);
    expect(tab("Processors").textContent).toBe("Processors —");
    m.overrideAccess = {
      ...access(),
      preview: true,
      actorKey: "handler:30002",
    };
    await mount();
    expect(options(m.count).enabled).toBe(false);
    m.overrideAccess = undefined;
    await mount();
    expect(options(m.count).enabled).toBe(true);
    m.accessError = new Error("Synthetic revoked access");
    await mount();
    expect(options(m.count).enabled).toBe(false);
    expect(tab("Processors").textContent).toBe("Processors —");
  });
  it("processor view independently rejects revoked access even after Dispatch admitted the tab", async () => {
    await mount();
    await click(tab("Processors"));
    expect(text()).toContain("Synthetic Processor Notice");
    m.accessError = new Error("Synthetic permission revoked");
    await mount();
    expect(text()).toContain("Synthetic permission revoked");
    expect(text()).not.toContain("Synthetic Processor Notice");
    expect(options(m.list).enabled).toBe(false);
  });
  it("remembers the last tab per account and effective scope, with a clean Intake default for unseen scopes", async () => {
    await mount();
    await click(tab("Processors"));
    m.preview = { id: 6, name: "Ana Preview" };
    await mount();
    expect(tab("Intake").getAttribute("aria-selected")).toBe("true");
    expect(text()).not.toContain("Synthetic Processor Notice");
    m.preview = { id: 3, name: "Processor Preview" };
    await mount();
    expect(tab("Intake").getAttribute("aria-selected")).toBe("true");
    await click(tab("Processors"));
    m.preview = null;
    await mount();
    expect(tab("Processors").getAttribute("aria-selected")).toBe("true");
    m.user = { ...m.user, id: 99 };
    await mount();
    expect(tab("Intake").getAttribute("aria-selected")).toBe("true");
    m.user = { ...m.user, id: 77 };
    await mount();
    expect(tab("Processors").getAttribute("aria-selected")).toBe("true");
  });
  it("separates observer cache hashes by real account/effective scope and never sends IDs in count input", async () => {
    await mount();
    const adminHash = options(m.intake).queryKeyHashFn;
    const adminCountHash = options(m.count).queryKeyHashFn;
    m.preview = { id: 3, name: "Preview" };
    await mount();
    const previewHash = options(m.intake).queryKeyHashFn;
    expect(adminHash(["same-query"])).not.toBe(previewHash(["same-query"]));
    expect(adminCountHash(["same-query"])).not.toBe(
      options(m.count).queryKeyHashFn(["same-query"])
    );
    expect(m.count.mock.calls.every(call => call[0] === undefined)).toBe(true);
    expect(options(m.count)).toEqual(
      expect.objectContaining({
        refetchInterval: 8000,
        refetchIntervalInBackground: false,
        refetchOnWindowFocus: true,
        refetchOnMount: "always",
      })
    );
    await click(tab("Processors"));
    expect(options(m.list).queryKeyHashFn(["same-query"])).toBe(
      options(m.count).queryKeyHashFn(["same-query"])
    );
  });
  it("preserves personal Intake briefing, independent filters and existing real-owner claim/release inputs", async () => {
    m.user = { id: 6, role: "user", name: "Ana Padilla", handlerProfileId: 6 };
    await mount();
    expect(m.qa.mock.calls.at(-1)![0].claims.map((row: any) => row.id)).toEqual(
      [1]
    );
    await click(
      container.querySelector(
        'button[aria-label="Claim item for Synthetic Intake 3"]'
      )!
    );
    expect(m.claim).toHaveBeenCalledWith({
      claimId: 3,
      effectiveHandlerId: 6,
      effectiveHandlerName: "Ana Padilla",
    });
    await click(
      container.querySelector(
        'button[aria-label="Release item for Synthetic Intake 1"]'
      )!
    );
    expect(m.release).toHaveBeenCalledWith({
      claimId: 1,
      effectiveHandlerId: 6,
    });
    await change("intake-search", "Synthetic Intake 1");
    await click(tab("Processors"));
    await click(tab("Intake"));
    expect(
      (container.querySelector("#intake-search") as HTMLInputElement).value
    ).toBe("Synthetic Intake 1");
    await click(
      container.querySelector(
        'button[aria-label="Open Synthetic Intake 1 dispatch detail"]'
      )!
    );
    expect(container.querySelector('[role="dialog"]')).toBeTruthy();
    m.user = { ...m.user, id: 4, handlerProfileId: 4 };
    await mount();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(
      (container.querySelector("#intake-search") as HTMLInputElement).value
    ).toBe("");
  });
  it("auth loading/failure cannot enable Intake or processor queries from an old user object", async () => {
    m.authLoading = true;
    await mount();
    expect(text()).toContain("Checking Loss Intake access");
    expect(options(m.intake).enabled).toBe(false);
    expect(options(m.access).enabled).toBe(false);
    m.authLoading = false;
    m.authError = new Error("Synthetic auth outage");
    await mount();
    expect(text()).toContain("Account access could not be verified");
    expect(options(m.count).enabled).toBe(false);
  });
  it("uses independent processor APIs and inline detail, retaining Intake priority/source rules", () => {
    const source = readFileSync(
      "client/src/pages/LossIntakeDispatch.tsx",
      "utf8"
    );
    expect(source).toContain("lossIntakeProcessors.count.useQuery");
    expect(source).not.toContain("onOpenRecord=");
    expect(source).not.toContain("lossIntake.claims.list");
    expect(source).toContain(
      "confirmed in-office arrivals, today’s inspections, past-SLA no-statement items, then oldest"
    );
    expect(source).toContain("Market tabs only document inspection scheduling");
    expect(source).toContain(
      "Slack store-operations posts or branch photos establish an in-office arrival"
    );
  });
});
