// @vitest-environment happy-dom
// Retained synthetic presentation regression, not the production route lifecycle.
// LossIntakeDispatch.retirement.test.ts verifies the real retired default with zero queries.
vi.mock("@shared/lossIntakeLifecycle", () => ({ LOSS_INTAKE_DISPATCH_RETIRED: false }));
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  user: {
    id: 1,
    role: "admin",
    name: "Synthetic Admin",
    handlerProfileId: null as number | null,
  },
  impersonating: null as { id: number; name: string } | null,
  isImpersonating: false,
  queue: vi.fn(),
  daily: vi.fn(),
  health: vi.fn(),
  tracker: vi.fn(),
  records: vi.fn(),
  processorAccess: vi.fn(),
  processorCount: vi.fn(),
  processorHistory: vi.fn(),
  processorClaim: vi.fn(),
  processorFiled: vi.fn(),
  processorNotClaim: vi.fn(),
  claimHook: vi.fn(),
  releaseHook: vi.fn(),
  claim: vi.fn(),
  release: vi.fn(),
  invalidate: vi.fn(),
  refetch: vi.fn(),
  rows: [] as any[],
  processorRows: [] as any[],
  queueError: null as Error | null,
  loading: false,
  fetching: false,
  processorError: null as Error | null,
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: mocks.user, loading: false, error: null }),
}));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({
    impersonating: mocks.impersonating,
    isImpersonating: mocks.isImpersonating,
  }),
}));
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: any) =>
    React.createElement("div", { "data-testid": "single-layout" }, children),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      lossIntake: { workQueue: { list: { invalidate: mocks.invalidate } } },
      lossIntakeProcessors: {
        list: { invalidate: mocks.invalidate },
        count: { invalidate: mocks.invalidate },
        history: { invalidate: mocks.invalidate },
      },
    }),
    lossIntake: {
      workQueue: {
        list: { useQuery: mocks.queue },
        dailyMetrics: { useQuery: mocks.daily },
        claim: { useMutation: mocks.claimHook },
        release: { useMutation: mocks.releaseHook },
      },
      syncHealth: { useQuery: mocks.health },
      claimsTrackerStatus: { useQuery: mocks.tracker },
    },
    lossIntakeProcessors: {
      access: { useQuery: mocks.processorAccess },
      count: { useQuery: mocks.processorCount },
      list: { useQuery: mocks.records },
      history: { useQuery: mocks.processorHistory },
      claimFiling: {
        useMutation: () => ({ mutate: mocks.processorClaim, isPending: false }),
      },
      markFiled: {
        useMutation: () => ({ mutate: mocks.processorFiled, isPending: false }),
      },
      markNotAClaim: {
        useMutation: () => ({
          mutate: mocks.processorNotClaim,
          isPending: false,
        }),
      },
    },
  },
}));
// Tabs mechanics belong to the parent browser pass. Exercise real page state via accessible buttons.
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
      return ctx.value === value
        ? R.createElement("div", { ...props, role: "tabpanel" }, children)
        : null;
    },
  };
});
// Keep real detail contents, while avoiding portal focus timing in a unit test.
vi.mock("@/components/ui/sheet", () => ({
  Sheet: ({ open, children }: any) =>
    open ? React.createElement("div", { role: "dialog" }, children) : null,
  SheetContent: ({
    children,
    onCloseAutoFocus: _onCloseAutoFocus,
    ...props
  }: any) => React.createElement("div", props, children),
  SheetHeader: ({ children, ...props }: any) =>
    React.createElement("div", props, children),
  SheetTitle: ({ children, ...props }: any) =>
    React.createElement("h2", props, children),
  SheetDescription: ({ children, ...props }: any) =>
    React.createElement("p", props, children),
}));
import LossIntakeDispatch from "./LossIntakeDispatch";
function row(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    memberName: `Synthetic Member ${id}`,
    customerId: `TEST-${id}`,
    market: "Test Market",
    vinLastSix: "123456",
    reportedVinLastSix: "654321",
    vinCorrectionEvidence: null,
    memberPhone: null,
    preferredLanguage: "Synthetic English",
    dateOfLoss: "2026-11-01",
    postedAt: new Date("2026-12-01T16:00:00Z"),
    slackPermalink: "https://synthetic.slack.com/archives/TEST/p123",
    sourceChannel: "claims",
    channelName: "claims",
    onSiteFlag: false,
    onSiteReason: null,
    inspectionScheduledAt: null,
    inspectionScheduleSource: null,
    firstContactAt: null,
    firstResponseBusinessMinutes: null,
    contactAttempts: 0,
    completedAt: null,
    templatePostedAt: null,
    factsOfLoss: null,
    preliminaryLiability: null,
    rideshareStatus: null,
    claimedByHandlerId: null,
    claimedByName: null,
    claimedAt: null,
    slaState: "within_sla",
    slaTargetBusinessMinutes: 240,
    processorStatus: "not_started",
    processorClaimNumber: null,
    processorNotAClaimReason: null,
    processorTakenByName: null,
    processorTakenAt: null,
    processorStatusUpdatedAt: null,
    processorStatusUpdatedBy: null,
    isDuplicate: false,
    ...overrides,
  };
}
let root: Root;
let container: HTMLDivElement;
const button = (text: string, within: ParentNode = container) =>
  Array.from(within.querySelectorAll<HTMLButtonElement>("button")).find(
    item => item.textContent?.trim() === text
  )!;
const tab = (name: string) =>
  Array.from(
    container.querySelectorAll<HTMLButtonElement>('[role="tab"]')
  ).find(item => item.textContent?.startsWith(name))!;
async function click(element: HTMLElement) {
  expect(element).toBeTruthy();
  await act(async () => element.click());
}
async function mount() {
  await act(async () => root.render(React.createElement(LossIntakeDispatch)));
}
async function change(id: string, value: string) {
  const element = container.querySelector<HTMLInputElement | HTMLSelectElement>(
    `#${id}`
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype,
      "value"
    )!.set!.call(element, value);
    element.dispatchEvent(
      new Event(element instanceof HTMLSelectElement ? "change" : "input", {
        bubbles: true,
      })
    );
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });
  window.history.replaceState(null, "", "/loss-intake");
  sessionStorage.clear();
  mocks.user = {
    id: 1,
    role: "admin",
    name: "Synthetic Admin",
    handlerProfileId: null,
  };
  mocks.impersonating = null;
  mocks.isImpersonating = false;
  mocks.queueError = null;
  mocks.processorError = null;
  mocks.loading = false;
  mocks.fetching = false;
  mocks.rows = [
    row(1, { claimedByHandlerId: 6, claimedByName: "Ana Alias" }),
    row(2, {
      claimedByHandlerId: 4,
      claimedByName: "Carlito Synthetic",
      contactAttempts: 2,
    }),
    row(3, { sourceChannel: "remote-markets" }),
  ];
  mocks.processorRows = [
    row(100, {
      memberName: "Native Admin Only Notice",
      dateOfLoss: "2026-10-01",
    }),
  ];
  mocks.queue.mockImplementation(() => ({
    data:
      mocks.loading || (mocks.queueError && !mocks.rows.length)
        ? undefined
        : { items: mocks.rows },
    isLoading: mocks.loading,
    isFetching: mocks.fetching,
    isFetchedAfterMount: !mocks.loading,
    error: mocks.queueError,
    refetch: mocks.refetch,
  }));
  mocks.daily.mockReturnValue({
    data: [
      { firstContacts: 987, snapshotAt: new Date("2026-12-02T16:00:00Z") },
    ],
    error: null,
    isLoading: false,
    refetch: mocks.refetch,
  });
  mocks.health.mockReturnValue({
    data: {
      settings: {
        lastSuccessfulSyncAt: null,
        lastSyncError: null,
        intakeSlackPublishingEnabled: false,
        intakeSlackDestinationChannelId: null,
      },
      latestRun: null,
    },
    error: null,
    isLoading: false,
    refetch: mocks.refetch,
  });
  mocks.tracker.mockReturnValue({
    data: { connected: true, filedVinCount: 4321 },
    error: null,
    isLoading: false,
    refetch: mocks.refetch,
  });
  const processorAccess = {
    canRead: true,
    canWrite: true,
    preview: false,
    actorKey: "user:1",
    handlerId: null,
    handlerName: null,
  };
  mocks.processorAccess.mockReturnValue({
    data: processorAccess,
    isFetchedAfterMount: true,
    isLoading: false,
    isFetching: false,
    error: null,
  });
  const counts = { total: 1, not_started: 1, filing: 0, filed: 0, review: 0 };
  mocks.processorCount.mockReturnValue({
    data: { available: true, warning: null, counts, refreshedAt: new Date() },
    isFetchedAfterMount: true,
    error: null,
  });
  mocks.processorHistory.mockReturnValue({
    data: [],
    isLoading: false,
    error: null,
  });
  const records = {
    items: mocks.processorRows,
    reviewItems: [],
    available: true,
    warning: null,
    counts,
    access: processorAccess,
    refreshedAt: new Date(),
  };
  mocks.records.mockReturnValue({
    data: records,
    isFetchedAfterMount: true,
    isLoading: false,
    isFetching: false,
    error: null,
    refetch: mocks.refetch,
  });
  mocks.claimHook.mockReturnValue({ mutate: mocks.claim, isPending: false });
  mocks.releaseHook.mockReturnValue({
    mutate: mocks.release,
    isPending: false,
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
describe("Loss Intake bounded usability", () => {
  it("uses one layout and semantic frame with an escape to Reference Hub", async () => {
    await mount();
    expect(
      container.querySelectorAll('[data-testid="single-layout"]')
    ).toHaveLength(1);
    expect(
      container.querySelector('a[href="/reference-hub"]')?.textContent
    ).toContain("Reference Hub");
    expect(container.textContent).not.toContain("The week in one minute");
    expect(container.querySelector('label[for="intake-search"]')).toBeTruthy();
    expect(container.querySelector("#intake-channel")?.className).toContain(
      "focus-visible:ring-ring"
    );
  });
  it("filters/reset source, state, search, and personal ownership with count feedback", async () => {
    mocks.user = {
      id: 6,
      role: "user",
      name: "Ana Padilla",
      handlerProfileId: 6,
    };
    await mount();
    await change("intake-owner", "mine");
    expect(container.textContent).toContain("1 of 3 loaded open records");
    await change("intake-search", "missing");
    expect(container.textContent).toContain(
      "No records match the current Intake filters"
    );
    await click(button("Reset Intake filters"));
    expect(container.textContent).toContain("3 of 3 loaded open records");
    await change("intake-state", "contact_attempts");
    expect(container.textContent).toContain("1 of 3 loaded open records");
    await click(button("Reset Intake filters"));
    await change("intake-channel", "remote-markets");
    expect(container.textContent).toContain("1 of 3 loaded open records");
  });
  it("does not turn a failed or loading queue into a successful empty state", async () => {
    mocks.loading = true;
    await mount();
    expect(container.textContent).toContain("Loading dispatch records");
    expect(container.textContent).not.toContain(
      "No open Intake records returned"
    );
    mocks.loading = false;
    mocks.rows = [];
    mocks.queueError = new Error("Synthetic unavailable");
    await mount();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Synthetic unavailable"
    );
    expect(container.textContent).not.toContain(
      "No open Intake records returned"
    );
    await click(button("Retry Intake records"));
    expect(mocks.refetch).toHaveBeenCalledOnce();
  });
  it("scopes handler briefing by ID and does not request admin health or team activity", async () => {
    mocks.user = {
      id: 6,
      role: "user",
      name: "Ana Padilla",
      handlerProfileId: 6,
    };
    await mount();
    const brief = container.querySelector(
      '[aria-label="Personal Intake briefing"]'
    )!;
    expect(brief.textContent).toContain("1 open items in this scope");
    expect(brief.textContent).not.toContain("Carlito Synthetic");
    expect(mocks.daily.mock.calls.at(-1)?.[1].enabled).toBe(false);
    expect(mocks.health).not.toHaveBeenCalled();
    expect(mocks.tracker).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("987 first contacts");
    expect(container.textContent).not.toContain("Team workload");
  });
  it("clears native processor detail, team-only board and actions when entering read-only preview", async () => {
    await mount();
    await click(button("Team workload"));
    await click(tab("Processors"));
    expect(container.textContent).toContain("Native Admin Only Notice");
    await click(button("Open filing details"));
    expect(container.textContent).toContain("Missing information / evidence");
    mocks.impersonating = { id: 6, name: "Ana Preview" };
    mocks.isImpersonating = true;
    await mount();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.textContent).not.toContain("Native Admin Only Notice");
    expect(container.textContent).not.toContain(
      "Missing information / evidence"
    );
    await click(tab("Processors"));
    expect(container.textContent).toContain("Processor access unavailable");
    expect(mocks.records.mock.calls.at(-1)?.[1].enabled).toBe(false);
    await click(tab("Intake"));
    expect(container.textContent).not.toContain("Team workload");
    expect(
      container.querySelector(
        'button[aria-label="Claim item for Synthetic Member 3"]'
      )
    ).toBeNull();
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.release).not.toHaveBeenCalled();
  });
  it("keeps processor filters independent and reviews real eligibility and inline filing facts", async () => {
    await mount();
    await change("intake-search", "missing");
    await click(tab("Processors"));
    expect(container.textContent).toContain("Native Admin Only Notice");
    expect(container.textContent).toContain("Any matching row excludes work");
    await change("processor-search", "absent");
    expect(container.textContent).toContain(
      "No eligible notices match these filters"
    );
    await click(button("Reset processor filters"));
    await click(button("Open filing details"));
    expect(container.textContent).toContain("Facts of loss");
    expect(container.textContent).toContain("Do not call the member");
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    await click(tab("Intake"));
    expect(
      (container.querySelector("#intake-search") as HTMLInputElement).value
    ).toBe("missing");
  });
  it("calls existing claim/release contracts only for an authorized real owner", async () => {
    mocks.user = {
      id: 6,
      role: "user",
      name: "Ana Padilla",
      handlerProfileId: 6,
    };
    await mount();
    await click(
      container.querySelector(
        'button[aria-label="Claim item for Synthetic Member 3"]'
      )!
    );
    expect(mocks.claim).toHaveBeenCalledWith({
      claimId: 3,
      effectiveHandlerId: 6,
      effectiveHandlerName: "Ana Padilla",
    });
    await click(
      container.querySelector(
        'button[aria-label="Release item for Synthetic Member 1"]'
      )!
    );
    expect(mocks.release).toHaveBeenCalledWith({
      claimId: 1,
      effectiveHandlerId: 6,
    });
    expect(
      container.querySelector(
        'button[aria-label="Release item for Synthetic Member 2"]'
      )
    ).toBeNull();
  });
  it("disables ownership actions after a stale/error query and while a mutation is pending", async () => {
    mocks.user = {
      id: 6,
      role: "user",
      name: "Ana Padilla",
      handlerProfileId: 6,
    };
    mocks.queueError = new Error("Synthetic stale");
    await mount();
    expect(
      (
        container.querySelector(
          'button[aria-label="Claim item for Synthetic Member 3"]'
        ) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    mocks.queueError = null;
    mocks.claimHook.mockReturnValue({
      mutate: mocks.claim,
      isPending: true,
      variables: { claimId: 3 },
    });
    await mount();
    expect(container.textContent).toContain("Claiming…");
    expect(
      (
        container.querySelector(
          'button[aria-label="Release item for Synthetic Member 1"]'
        ) as HTMLButtonElement
      ).disabled
    ).toBe(true);
  });
  it("shows detail readiness without inferred completion and preserves original source link", async () => {
    await mount();
    await click(
      container.querySelector(
        'button[aria-label="Open Synthetic Member 1 dispatch detail"]'
      )!
    );
    const detail = container.querySelector('[role="dialog"]')!;
    expect(detail.textContent).toContain(
      "0 of 4 source evidence signals present"
    );
    expect(detail.textContent).toContain("not a completion action");
    expect(
      detail.querySelector(
        'a[href="https://synthetic.slack.com/archives/TEST/p123"]'
      )
    ).toBeTruthy();
    expect(detail.textContent).toContain("Date of loss");
    expect(detail.textContent).toContain("not arrival");
  });

  it("shows processor errors/loading honestly and retries the real eligibility queue", async () => {
    mocks.records.mockReturnValue({
      data: undefined,
      isFetchedAfterMount: false,
      isLoading: true,
      isFetching: true,
      error: null,
      refetch: mocks.refetch,
    });
    await mount();
    await click(tab("Processors"));
    expect(container.textContent).toContain("Loading processor notices");
    expect(container.textContent).not.toContain(
      "No eligible processor notices"
    );
    mocks.records.mockReturnValue({
      data: undefined,
      isFetchedAfterMount: true,
      isLoading: false,
      isFetching: false,
      error: new Error("Synthetic processor read unavailable"),
      refetch: mocks.refetch,
    });
    await mount();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Synthetic processor read unavailable"
    );
    expect(container.textContent).not.toContain(
      "No eligible processor notices"
    );
    expect(container.textContent).toContain("not an empty queue");
    await click(button("Retry processor queue"));
    expect(mocks.refetch).toHaveBeenCalled();
  });
  it("reports real mutation errors and refresh-confirmed success without optimistic fake state", async () => {
    mocks.user = {
      id: 6,
      role: "user",
      name: "Ana Padilla",
      handlerProfileId: 6,
    };
    await mount();
    const callbacks = mocks.claimHook.mock.calls.at(-1)![0];
    await act(async () =>
      callbacks.onError(new Error("Synthetic ownership conflict"))
    );
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Synthetic ownership conflict"
    );
    expect(mocks.invalidate).not.toHaveBeenCalled();
    await act(async () => callbacks.onSuccess());
    expect(mocks.invalidate).toHaveBeenCalledOnce();
    expect(container.textContent).toContain(
      "Waiting for the refreshed queue to confirm ownership"
    );
    expect(
      container.querySelector(
        'button[aria-label="Claim item for Synthetic Member 3"]'
      )
    ).toBeTruthy();
    expect(
      container.querySelector(
        'button[aria-label="Release item for Synthetic Member 3"]'
      )
    ).toBeNull();
  });
  it("keeps unapproved handler previews closed even when native-admin cached data exists", async () => {
    await mount();
    mocks.impersonating = { id: 999, name: "Unauthorized Preview" };
    mocks.isImpersonating = true;
    await mount();
    expect(container.textContent).toContain("Loss Intake access is restricted");
    expect(container.textContent).not.toContain("Synthetic Member");
    expect(mocks.queue.mock.calls.at(-1)?.[1].enabled).toBe(false);
  });
});
