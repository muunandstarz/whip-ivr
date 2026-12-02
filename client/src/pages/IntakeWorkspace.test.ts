// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: {
    id: 1,
    role: "admin",
    name: "Morgan Admin",
    handlerProfileId: null as number | null,
  },
  impersonating: null as { id: number; name: string } | null,
  isImpersonating: false,
  intakeQuery: vi.fn(),
  callbackQuery: vi.fn(),
  handlersQuery: vi.fn(),
  snapshotQuery: vi.fn(),
  snapshotError: null as Error | null,
  returnTotal: 12,
  statsQuery: vi.fn(),
  summaryQuery: vi.fn(),
  updateHook: vi.fn(),
  calledBackHook: vi.fn(),
  update: vi.fn(),
  calledBack: vi.fn(),
  intakeInvalidate: vi.fn(),
  callbackInvalidate: vi.fn(),
  statsInvalidate: vi.fn(),
  summaryInvalidate: vi.fn(),
  refetch: vi.fn(),
  success: vi.fn(),
  errorToast: vi.fn(),
  records: [] as any[],
  callbackRows: [] as any[],
  total: 45,
  callbackTotal: 30,
  intakeError: null as Error | null,
  callbackError: null as Error | null,
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: mocks.user }),
}));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({
    impersonating: mocks.impersonating,
    isImpersonating: mocks.isImpersonating,
  }),
}));
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) =>
    React.createElement("div", { "data-testid": "layout" }, children),
}));
vi.mock("@/components/ExtensionCallsTab", () => ({
  default: ({ handlerId }: { handlerId?: number }) =>
    React.createElement(
      "div",
      { "data-testid": "extension-calls", "data-handler-id": handlerId },
      "Existing extension calls"
    ),
}));
vi.mock("sonner", () => ({
  toast: { success: mocks.success, error: mocks.errorToast },
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    intake: {
      list: { useQuery: mocks.intakeQuery },
      update: { useMutation: mocks.updateHook },
    },
    handlers: { list: { useQuery: mocks.handlersQuery } },
    callbacks: { all: { useQuery: mocks.callbackQuery } },
    claimsDesk: { snapshot: { useQuery: mocks.snapshotQuery } },
    handlerMetrics: {
      callbackStats: { useQuery: mocks.statsQuery },
      intakeSummary: { useQuery: mocks.summaryQuery },
    },
    handlerActions: { calledBack: { useMutation: mocks.calledBackHook } },
    useUtils: () => ({
      intake: { list: { invalidate: mocks.intakeInvalidate } },
      callbacks: { all: { invalidate: mocks.callbackInvalidate } },
      handlerMetrics: {
        callbackStats: { invalidate: mocks.statsInvalidate },
        intakeSummary: { invalidate: mocks.summaryInvalidate },
      },
    }),
  },
}));
// Exercise each real page's controlled filter/mutation handlers through native
// selects; Radix portal and pointer mechanics are not this integration's subject.
vi.mock("@/components/ui/select", async () => {
  const R = await import("react");
  const Context = R.createContext({
    value: "",
    onValueChange: (_value: string) => {},
  });
  return {
    Select: ({ value, onValueChange, children }: any) =>
      R.createElement(
        Context.Provider,
        { value: { value, onValueChange } },
        children
      ),
    SelectTrigger: ({ children }: any) =>
      R.createElement("span", null, children),
    SelectValue: () => null,
    SelectContent: ({ children }: any) => {
      const context = R.useContext(Context);
      return R.createElement(
        "select",
        {
          value: context.value,
          onChange: (event: any) => context.onValueChange(event.target.value),
        },
        children
      );
    },
    SelectItem: ({ value, children }: any) =>
      R.createElement("option", { value }, children),
  };
});

import IntakeWorkspace, {
  CallbackHistoryWorkspaceRoute,
  HandlerQueueWorkspaceRoute,
  intakeWorkspaceHref,
  resolveIntakeWorkspaceView,
} from "./IntakeWorkspace";
import IntakeRecords from "./IntakeRecords";
import HandlerQueue from "./HandlerQueue";
import CallbackLog from "./CallbackLog";

const handlers = [
  { id: 10, name: "Morgan Handler", role: "handler" },
  { id: 11, name: "Alex Processor", role: "processor" },
];
function intakeFixture(id = 7, overrides: Record<string, unknown> = {}) {
  return {
    id,
    callerName: `Caller ${id}`,
    callerOrg: "Insurance Co",
    callerPhone: "5550101234",
    callerType: "carrier",
    whipClaimNumber: "WH-100",
    handlerName: "Morgan Handler",
    priority: "urgent",
    source: "voicemail",
    status: "open",
    claimMatchType: "exact",
    claimMatchConfidence: 99,
    message: "Existing message and transcript summary",
    isRepeatCaller: true,
    callbackPhone: "+15550101234",
    callbackDueBy: new Date("2026-11-30T20:00:00Z"),
    callbackAt: null,
    callbackHandlerName: null,
    createdAt: new Date("2026-11-30T16:00:00Z"),
    reportingReceivedAt: new Date("2026-11-30T16:00:00Z"),
    reportingCallbackDueAt: new Date("2026-11-30T20:00:00Z"),
    reportingCallbackAt: null,
    reportingSlaState: "overdue",
    labels: '["after_hours","direct_voicemail"]',
    ...overrides,
  };
}
function callbackFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    intakeId: 7,
    callerName: "Caller 7",
    callerPhone: "5550101234",
    callerOrg: "Insurance Co",
    callerType: "carrier",
    handlerName: "Morgan Handler",
    disposition: "reached",
    outcome: "resolved",
    intakeCreatedAt: new Date("2026-11-30T16:00:00Z"),
    calledAt: new Date("2026-11-30T18:00:00Z"),
    minutesToCallback: 120,
    receivedAt: new Date("2026-11-30T16:00:00Z"),
    isFirstTelephoneAttempt: true,
    slaStatus: "first_on_time",
    slaReason: "First valid telephone attempt · Within SLA",
    ...overrides,
  };
}
let root: Root;
let container: HTMLDivElement;
const selectedTab = () =>
  container.querySelector<HTMLButtonElement>(
    '[role="tab"][aria-selected="true"]'
  );
const panel = (name = "records") =>
  container.querySelector<HTMLElement>(`#intake-workspace-panel-${name}`)!;
const button = (label: string, within: ParentNode = container) =>
  Array.from(within.querySelectorAll<HTMLButtonElement>("button")).find(
    element => element.textContent?.trim() === label
  );
const labelledButton = (label: string) =>
  container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
async function click(element: HTMLElement | undefined | null) {
  expect(element).toBeTruthy();
  await act(async () => {
    element!.click();
  });
}
async function change(
  element: HTMLInputElement | HTMLSelectElement,
  value: string
) {
  await act(async () => {
    const prototype =
      element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(
      element,
      value
    );
    element.dispatchEvent(
      new Event(element instanceof HTMLSelectElement ? "change" : "input", {
        bubbles: true,
      })
    );
  });
}
async function mount(
  element: React.ReactElement = React.createElement(IntakeWorkspace)
) {
  await act(async () => {
    root.render(element);
  });
}
async function navigate(href: string) {
  await act(async () => {
    window.history.pushState(null, "", href);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}
function lastListCall(limit: number) {
  return mocks.intakeQuery.mock.calls
    .filter(([input]) => input.limit === limit)
    .at(-1)!;
}
function selectWithOption(option: string, within: ParentNode = container) {
  return Array.from(within.querySelectorAll<HTMLSelectElement>("select")).find(
    element => Array.from(element.options).some(item => item.text === option)
  )!;
}

beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetAllMocks();
  mocks.user = {
    id: 1,
    role: "admin",
    name: "Morgan Admin",
    handlerProfileId: null,
  };
  mocks.impersonating = null;
  mocks.isImpersonating = false;
  mocks.records = [intakeFixture()];
  mocks.callbackRows = [callbackFixture()];
  mocks.total = 45;
  mocks.callbackTotal = 30;
  mocks.intakeError = null;
  mocks.callbackError = null;
  mocks.snapshotError = null;
  mocks.returnTotal = 12;
  mocks.snapshotQuery.mockImplementation(input => ({
    data: {
      intakeToReturn: mocks.returnTotal,
      records: {
        rows: [{
          key: "intake:99", intakeId: 99, receivedAt: new Date("2026-11-30T16:00:00Z"),
          callerName: "Canonical caller", callerPhone: null, callerOrg: null,
          category: "member", summary: "Exact canonical cohort", handlerName: "Morgan Handler",
          waitingBusinessMinutes: 241, callbackAt: null, slaState: "overdue",
        }],
        total: mocks.returnTotal, selection: "intake_to_return", offset: input.offset, limit: input.limit,
      },
    },
    isLoading: false, error: mocks.snapshotError, refetch: mocks.refetch,
  }));
  mocks.intakeQuery.mockImplementation(() => ({
    data: { records: mocks.records, total: mocks.total },
    isLoading: false,
    error: mocks.intakeError,
    refetch: mocks.refetch,
  }));
  mocks.callbackQuery.mockImplementation(() => ({
    data: { rows: mocks.callbackRows, total: mocks.callbackTotal },
    isLoading: false,
    error: mocks.callbackError,
    refetch: mocks.refetch,
  }));
  mocks.handlersQuery.mockReturnValue({ data: handlers });
  mocks.statsQuery.mockReturnValue({
    data: {
      byHandler: [{ handlerName: "Morgan Handler", completed: 6, today: 1 }],
    },
  });
  mocks.summaryQuery.mockReturnValue({
    data: [{ handlerName: "Morgan Handler", open: 45, closed: 8 }],
  });
  mocks.updateHook.mockReturnValue({ mutate: mocks.update, isPending: false });
  mocks.calledBackHook.mockReturnValue({
    mutate: mocks.calledBack,
    isPending: false,
  });
  window.history.replaceState(null, "", "/intake");
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  window.history.replaceState(null, "", "/");
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("IntakeWorkspace tab routing", () => {
  it.each([
    ["", "records", "records"],
    ["?view=handlers&q=WH-100", "records", "handlers"],
    ["?view=history", "records", "history"],
    ["?view=invalid", "handlers", "handlers"],
    ["?q=Caller", "history", "history"],
    ["?view=records", "handlers", "records"],
  ] as const)(
    "resolves %s with default %s to %s",
    (search, fallback, expected) => {
      expect(resolveIntakeWorkspaceView(search, fallback)).toBe(expected);
    }
  );
  it("preserves the path, encoded search input, existing filters, and hash in view links", () => {
    const href = intakeWorkspaceHref(
      "/handler-queue",
      "?q=Alice%20%26%20Bob&status=open&priority=urgent&dateFrom=2026-11-01",
      "history",
      "#existing"
    );
    const url = new URL(href, "https://example.test");
    expect(url.pathname).toBe("/handler-queue");
    expect(url.hash).toBe("#existing");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: "Alice & Bob",
      status: "open",
      priority: "urgent",
      dateFrom: "2026-11-01",
      view: "history",
    });
  });
  it.each([
    ["/intake?q=WH-100", "Records"],
    ["/intake?view=handlers&q=WH-100", "By handler"],
    ["/intake?view=history&q=WH-100", "Callback history"],
  ])(
    "opens the correct real view for %s without nested layout",
    async (href, expected) => {
      window.history.replaceState(null, "", href);
      await mount();
      expect(selectedTab()?.textContent).toBe(expected);
      expect(container.querySelectorAll('[data-testid="layout"]')).toHaveLength(
        1
      );
      expect(container.querySelectorAll("h1")).toHaveLength(1);
      expect(
        Array.from(container.querySelectorAll('[role="tabpanel"]')).filter(
          element => !(element as HTMLElement).hidden
        )
      ).toHaveLength(1);
      if (expected === "Records")
        expect(lastListCall(20)[0].search).toBe("WH-100");
      if (expected === "By handler")
        expect(lastListCall(200)[0].search).toBe("WH-100");
      if (expected === "Callback history")
        expect(panel("history").textContent).toContain(
          "Search “WH-100” is retained"
        );
    }
  );
  it("supplies stable wrappers for existing Handler Queue and Callback Log routes", async () => {
    await mount(React.createElement(HandlerQueueWorkspaceRoute));
    expect(selectedTab()?.textContent).toBe("By handler");
    await mount(React.createElement(CallbackHistoryWorkspaceRoute));
    expect(selectedTab()?.textContent).toBe("Callback history");
  });
  it("retains unsent search text, selected filters, expanded rows, and pagination across tab changes", async () => {
    window.history.replaceState(
      null,
      "",
      "/intake?q=original&priority=high&dateFrom=2026-11-01"
    );
    await mount();
    await change(
      panel().querySelector<HTMLInputElement>(
        '[aria-label="Search intake records"]'
      )!,
      "Unsaved caller search"
    );
    await change(selectWithOption("All Status", panel()), "closed");
    await click(panel().querySelector<HTMLTableRowElement>("tbody tr"));
    await click(labelledButton("Next records page"));
    await click(button("By handler"));
    expect(new URLSearchParams(window.location.search).get("q")).toBe(
      "original"
    );
    await click(button("Callback history"));
    await click(button("Records"));
    expect(panel().querySelector<HTMLInputElement>("input")?.value).toBe(
      "Unsaved caller search"
    );
    expect(selectWithOption("All Status", panel()).value).toBe("closed");
    expect(lastListCall(20)[0]).toMatchObject({
      status: "closed",
      offset: 20,
      priority: "high",
      dateFrom: "2026-11-01",
    });
    expect(panel().textContent).toContain("Quick Reassign:");
    expect(lastListCall(200)[1]).toMatchObject({ enabled: false });
    expect(mocks.callbackQuery.mock.calls.at(-1)?.[1]).toMatchObject({
      enabled: false,
    });
  });
  it("retains Callback history's dispositions and page when switching to another view", async () => {
    window.history.replaceState(null, "", "/intake?view=history&q=WH-100");
    await mount();
    await change(
      selectWithOption("All dispositions", panel("history")),
      "emailed"
    );
    await click(button("Next", panel("history")));
    await click(button("Records"));
    await click(button("Callback history"));
    expect(selectWithOption("All dispositions", panel("history")).value).toBe(
      "emailed"
    );
    expect(mocks.callbackQuery.mock.calls.at(-1)?.[0]).toMatchObject({
      disposition: "emailed",
      offset: 25,
    });
    expect(new URLSearchParams(window.location.search).get("q")).toBe("WH-100");
  });
  it("reacts to same-path query navigation and browser back without discarding q", async () => {
    await mount();
    await navigate("/intake?view=handlers&q=New+Caller");
    expect(selectedTab()?.textContent).toBe("By handler");
    expect(
      panel("handlers").querySelector<HTMLInputElement>("input")?.value
    ).toBe("New Caller");
    await navigate("/intake?view=records&q=Another+Caller&status=closed");
    expect(panel().querySelector<HTMLInputElement>("input")?.value).toBe(
      "Another Caller"
    );
    expect(lastListCall(20)[0]).toMatchObject({
      search: "Another Caller",
      status: "closed",
    });
    await navigate("/intake?view=history&q=Another+Caller");
    expect(selectedTab()?.textContent).toBe("Callback history");
  });
  it("supports keyboard tab selection and focus with arrow, Home and End keys", async () => {
    await mount();
    await act(async () => {
      selectedTab()!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })
      );
    });
    expect(selectedTab()?.textContent).toBe("By handler");
    expect(document.activeElement?.id).toBe("intake-workspace-tab-handlers");
    await act(async () => {
      selectedTab()!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "End", bubbles: true })
      );
    });
    expect(selectedTab()?.textContent).toBe("Callback history");
    await act(async () => {
      selectedTab()!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Home", bubbles: true })
      );
    });
    expect(selectedTab()?.textContent).toBe("Records");
  });
  it("uses the canonical actionable count, including zero, with no open-count fallback", async () => {
    await mount();
    expect(container.querySelector("header")?.textContent).toContain("12 to return");
    expect(mocks.snapshotQuery.mock.calls.at(-1)?.[0]).toEqual({
      period: "all", selection: "intake_to_return", limit: 20, offset: 0,
    });
    expect(mocks.intakeQuery.mock.calls.some(([input]) => input.limit === 1)).toBe(false);
    mocks.returnTotal = 0;
    await mount();
    expect(container.querySelector("header")?.textContent).toContain(
      "0 to return"
    );
  });
  it("return=1 shows exact canonical rows, paginates, and preserves all tabs and retained record tools", async () => {
    mocks.returnTotal = 45;
    window.history.replaceState(null, "", "/intake?return=1&q=WH-100&priority=high#keep");
    await mount();
    expect(panel().querySelectorAll("[data-record-key]")).toHaveLength(1);
    expect(panel().querySelector("[data-record-key]")?.getAttribute("data-record-key")).toBe("intake:99");
    expect(panel().querySelector('a[href="/intake/99"]')).not.toBeNull();
    expect(mocks.intakeQuery.mock.calls.at(-1)?.[1].enabled).toBe(false);
    await click(labelledButton("Next records"));
    expect(mocks.snapshotQuery.mock.calls.at(-1)?.[0].offset).toBe(20);
    await click(button("By handler"));
    await click(button("Callback history"));
    await click(button("Records"));
    expect(mocks.snapshotQuery.mock.calls.at(-1)?.[0].offset).toBe(20);
    expect(new URLSearchParams(window.location.search).get("return")).toBe("1");
    await click(button("All records and tools"));
    expect(panel().querySelector<HTMLInputElement>("input")?.value).toBe("WH-100");
    expect(lastListCall(20)[0].priority).toBe("high");
    expect(window.location.hash).toBe("#keep");
    expect(new URLSearchParams(window.location.search).get("q")).toBe("WH-100");
    await click(button("To return"));
    expect(mocks.snapshotQuery.mock.calls.at(-1)?.[0].offset).toBe(0);
  });
  it("snapshot errors never fall back to a misleading open count or empty exact-success state", async () => {
    mocks.snapshotError = new Error("Synthetic unavailable");
    window.history.replaceState(null, "", "/intake?return=1");
    await mount();
    expect(container.querySelector("header")?.textContent).toContain("To-return count unavailable");
    expect(panel().querySelector('[role="alert"]')?.textContent).toContain("Could not load the canonical records");
    expect(panel().querySelector("[data-record-key]")).toBeNull();
    await click(button("Retry", panel()));
    expect(mocks.refetch).toHaveBeenCalledOnce();
  });
});

describe("existing Records and By handler workflows", () => {
  it("keeps intake creation, caller labels, claim confidence, callback status, softphone links and quick reassignment", async () => {
    await mount(React.createElement(IntakeRecords));
    expect(container.querySelector('a[href="/intake/new"]')).not.toBeNull();
    expect(container.textContent).toMatch(/After Hours.*Direct VM/);
    expect(container.textContent).toContain("99%");
    expect(container.textContent).toContain("Overdue · 4 business hours");
    const callLink = container.querySelector<HTMLAnchorElement>(
      'a[href^="/softphone?"]'
    )!;
    const callParams = new URL(callLink.href).searchParams;
    expect(Object.fromEntries(callParams)).toMatchObject({
      intakeId: "7",
      phone: "+15550101234",
      name: "Caller 7",
      autoCall: "1",
    });
    expect(container.querySelector('a[href="/intake/7"]')).not.toBeNull();
    await click(container.querySelector("tbody tr"));
    expect(container.textContent).toContain(
      "Existing message and transcript summary"
    );
    const reassign = container.querySelector<HTMLSelectElement>(
      'select:has(optgroup[label="── Processors ──"])'
    )!;
    expect(
      reassign.querySelector('optgroup[label="── Processors ──"]')
    ).not.toBeNull();
    await change(reassign, "Alex Processor");
    expect(mocks.update).toHaveBeenLastCalledWith({
      id: 7,
      handlerName: "Alex Processor",
    });
    await change(
      selectWithOption("Open", container.querySelector("tbody")!),
      "closed"
    );
    expect(mocks.update).toHaveBeenLastCalledWith({ id: 7, status: "closed" });
    const hook = mocks.updateHook.mock.calls.at(-1)![0];
    await act(async () => hook.onSuccess());
    expect(mocks.intakeInvalidate).toHaveBeenCalled();
    expect(mocks.refetch).toHaveBeenCalled();
  });
  it("keeps Records filter, sort and pagination contracts unchanged", async () => {
    await mount(React.createElement(IntakeRecords));
    await click(button("Urgent"));
    await change(selectWithOption("All Types"), "medical_provider");
    await change(selectWithOption("All Handlers"), "Alex Processor");
    const handlerHeader = Array.from(container.querySelectorAll("th")).find(
      element => element.textContent?.trim() === "Handler"
    )!;
    await click(handlerHeader);
    expect(lastListCall(20)[0]).toMatchObject({
      priority: "urgent",
      callerType: "medical_provider",
      handlerName: "Alex Processor",
      sortBy: "handlerName",
      sortDir: "asc",
      limit: 20,
      offset: 0,
    });
    await click(handlerHeader);
    expect(lastListCall(20)[0].sortDir).toBe("desc");
    await click(labelledButton("Next records page"));
    expect(lastListCall(20)[0].offset).toBe(20);
    await click(labelledButton("Previous records page"));
    expect(lastListCall(20)[0].offset).toBe(0);
  });
  it("debounces the latest search and does not issue stale timer results", async () => {
    vi.useFakeTimers();
    await mount(React.createElement(IntakeRecords));
    const search = container.querySelector<HTMLInputElement>("input")!;
    await change(search, "Old caller");
    await act(async () => vi.advanceTimersByTime(100));
    await change(search, "Newest caller");
    await act(async () => vi.advanceTimersByTime(200));
    expect(lastListCall(20)[0].search).toBeUndefined();
    await act(async () => vi.advanceTimersByTime(100));
    expect(lastListCall(20)[0].search).toBe("Newest caller");
  });
  it("preserves extension calls and scopes the existing extension component", async () => {
    mocks.user = {
      id: 2,
      role: "user",
      name: "Morgan Handler",
      handlerProfileId: 10,
    };
    await mount(React.createElement(IntakeRecords));
    await click(button("Extension Calls"));
    expect(
      container
        .querySelector('[data-testid="extension-calls"]')
        ?.getAttribute("data-handler-id")
    ).toBe("10");
    expect(lastListCall(20)[1].enabled).toBe(false);
    await click(button("Voicemail Intakes"));
    expect(lastListCall(20)[1].enabled).toBe(true);
  });
  it("groups only real open records and preserves priority order, expand/collapse, profile and called-back action", async () => {
    mocks.records = [
      intakeFixture(9, { priority: "normal" }),
      intakeFixture(8, { priority: "urgent" }),
      intakeFixture(10, { handlerName: "Alex Processor", priority: "high" }),
    ];
    await mount(React.createElement(HandlerQueue));
    expect(lastListCall(200)[0]).toMatchObject({
      status: "open",
      offset: 0,
      limit: 200,
      sortBy: "createdAt",
      sortDir: "desc",
    });
    expect(container.textContent).toContain("6 callbacks (30d)");
    expect(container.textContent).toContain("8 closed");
    expect(container.querySelector('a[href="/handlers/10"]')).not.toBeNull();
    const callerLabels = Array.from(container.querySelectorAll("span"))
      .map(element => element.textContent)
      .filter(value => /^Caller \d+$/.test(value ?? ""));
    expect(callerLabels).toEqual(["Caller 8", "Caller 9", "Caller 10"]);
    expect(container.textContent).toContain("Repeat");
    await click(button("Collapse All"));
    expect(button("Called Back")).toBeUndefined();
    await click(button("Expand All"));
    await click(button("Called Back"));
    expect(mocks.calledBack).toHaveBeenCalledWith({ intakeId: 8 });
    const hook = mocks.calledBackHook.mock.calls.at(-1)![0];
    await act(async () => hook.onSuccess());
    expect(mocks.intakeInvalidate).toHaveBeenCalled();
    expect(mocks.callbackInvalidate).toHaveBeenCalled();
    expect(mocks.statsInvalidate).toHaveBeenCalled();
    expect(mocks.summaryInvalidate).toHaveBeenCalled();
    expect(mocks.records.map(row => row.id)).toEqual([9, 8, 10]);
  });
  it("keeps By handler search, priority, caller-type, and handler filters on the same intake query", async () => {
    window.history.replaceState(
      null,
      "",
      "/intake?view=handlers&q=WH-100&dateFrom=2026-11-01&dateTo=2026-11-30"
    );
    await mount();
    await change(selectWithOption("All Priority", panel("handlers")), "high");
    await change(
      selectWithOption("All Types", panel("handlers")),
      "wrong_department"
    );
    await change(
      selectWithOption("All Handlers", panel("handlers")),
      "Alex Processor"
    );
    expect(lastListCall(200)[0]).toMatchObject({
      status: "open",
      search: "WH-100",
      callerType: "wrong_department",
      handlerName: "Alex Processor",
      priority: "high",
      dateFrom: "2026-11-01",
      dateTo: "2026-11-30",
      offset: 0,
    });
    await click(button("Records"));
    await click(button("By handler"));
    expect(lastListCall(200)[0]).toMatchObject({
      callerType: "wrong_department",
      handlerName: "Alex Processor",
      priority: "high",
    });
  });
  it("does not silently truncate a large open queue and labels partial-page counts", async () => {
    mocks.total = 430;
    await mount(React.createElement(HandlerQueue));
    expect(container.textContent).toContain("Urgent on this page");
    expect(container.textContent).toContain(
      "Showing 1–200 of 430 open records"
    );
    await click(labelledButton("Next handler records page"));
    expect(lastListCall(200)[0].offset).toBe(200);
    expect(container.textContent).toContain(
      "Showing 201–400 of 430 open records"
    );
    await click(labelledButton("Next handler records page"));
    expect(lastListCall(200)[0].offset).toBe(400);
    expect(labelledButton("Next handler records page").disabled).toBe(true);
  });
  it("preserves completed and upcoming callback indicators without rewriting deadline calculations", async () => {
    mocks.records = [
      intakeFixture(7, {
        callbackAt: new Date("2026-11-30T18:00:00Z"),
        callbackHandlerName: "Alex Processor",
        reportingCallbackAt: new Date("2026-11-30T18:00:00Z"),
        reportingSlaState: "on_time",
      }),
      intakeFixture(8, { callbackDueBy: new Date("2099-12-31T20:00:00Z"), reportingSlaState: "pending" }),
    ];
    await mount(React.createElement(IntakeRecords));
    expect(container.textContent).toContain("Telephone attempt · within SLA");
    expect(container.textContent).toContain("Last logged by Alex Processor");
    expect(container.textContent).toContain("Callback due");
    expect(container.textContent).not.toContain("Due EOB");
  });
  it("uses server reporting states despite conflicting stored callbackAt and callbackDueBy", async () => {
    mocks.records = [intakeFixture(7, {
      callbackAt: new Date("2026-11-30T18:00:00Z"),
      callbackDueBy: new Date("2099-12-31T20:00:00Z"),
      reportingCallbackAt: null, reportingSlaState: "overdue",
    })];
    await mount(React.createElement(IntakeRecords));
    expect(container.textContent).toContain("Overdue · 4 business hours");
    expect(container.textContent).not.toContain("Telephone attempt · within SLA");
    expect(container.textContent).not.toContain("2099");
    mocks.records = [intakeFixture(7, { reportingSlaState: "unavailable", reportingCallbackDueAt: null })];
    await mount(React.createElement(IntakeRecords));
    expect(container.textContent).toContain("Callback SLA unavailable");
  });
  it.each(["user", "impersonating"])(
    "applies Records handler scoping to all tabs and count for %s",
    async mode => {
      if (mode === "user")
        mocks.user = {
          id: 2,
          role: "user",
          name: "Other display name",
          handlerProfileId: 10,
        };
      else {
        mocks.impersonating = { id: 10, name: "Morgan Handler" };
        mocks.isImpersonating = true;
      }
      await mount();
      expect(mocks.snapshotQuery.mock.calls.at(-1)?.[0].handlerId).toBe(10);
      expect(mocks.snapshotQuery.mock.calls.at(-1)?.[1].enabled).toBe(true);
      expect(lastListCall(20)[0].handlerName).toBe("Morgan Handler");
      expect(selectWithOption("All Handlers", panel())).toBeUndefined();
      await click(button("By handler"));
      expect(lastListCall(200)[0].handlerName).toBe("Morgan Handler");
      expect(
        selectWithOption("All Handlers", panel("handlers"))
      ).toBeUndefined();
      expect(mocks.summaryQuery.mock.calls.at(-1)?.[1].enabled).toBe(false);
      await click(button("Callback history"));
      expect(mocks.callbackQuery.mock.calls.at(-1)?.[0].handlerName).toBe(
        "Morgan Handler"
      );
      expect(
        selectWithOption("All handlers", panel("history"))
      ).toBeUndefined();
    }
  );
  it("shows recoverable query errors without showing fabricated empty-success states", async () => {
    mocks.intakeError = new Error("unavailable");
    await mount();
    expect(panel().querySelector('[role="alert"]')?.textContent).toContain(
      "Could not load intake records"
    );
    await click(button("Retry", panel()));
    expect(mocks.refetch).toHaveBeenCalledOnce();
    await click(button("By handler"));
    expect(
      panel("handlers").querySelector('[role="alert"]')?.textContent
    ).toContain("Could not load open records");
    mocks.callbackError = new Error("unavailable");
    await click(button("Callback history"));
    expect(
      panel("history").querySelector('[role="alert"]')?.textContent
    ).toContain("Could not load callback history");
  });
});

describe("Callback history retains existing functionality", () => {
  it("keeps every disposition, outcomes, supplied SLA minutes, timestamps, and record navigation", async () => {
    mocks.callbackRows = [
      callbackFixture(),
      callbackFixture({
        id: 2,
        intakeId: 8,
        minutesToCallback: 241,
        disposition: "no_answer",
        slaStatus: "first_late",
        slaReason: "First valid telephone attempt · Over 4h SLA",
        outcome: "follow_up",
      }),
      callbackFixture({
        id: 3,
        minutesToCallback: null,
        disposition: "sent_sms",
        slaStatus: "non_telephone",
        slaReason: "Unavailable — SMS is not a telephone attempt · pending",
        outcome: "escalated",
      }),
    ];
    await mount(React.createElement(CallbackLog));
    expect(container.textContent).toContain("2h");
    expect(container.textContent).toContain("Within SLA");
    expect(container.textContent).toContain("4h 1m");
    expect(container.textContent).toContain("Over 4h SLA");
    expect(container.textContent).toContain("Resolved");
    expect(container.textContent).toContain("Follow-up");
    expect(container.textContent).toContain("Escalated");
    const disposition = selectWithOption("All dispositions");
    expect(Array.from(disposition.options).map(option => option.value)).toEqual(
      [
        "all",
        "reached",
        "left_voicemail",
        "no_answer",
        "emailed",
        "busy",
        "wrong_number",
        "sent_sms",
      ]
    );
    await click(
      container.querySelector<HTMLElement>(
        '[role="link"][aria-label^="Open intake record 8"]'
      )
    );
    expect(window.location.pathname).toBe("/intake/8");
  });
  it("only displays SLA outcome on the first telephone attempt; email, SMS, invalid and later attempts stay unavailable or non-determining", async () => {
    mocks.callbackRows = [
      callbackFixture(),
      callbackFixture({ id: 2, disposition: "emailed", minutesToCallback: null, slaStatus: "non_telephone", slaReason: "Unavailable — email is not a telephone attempt · pending" }),
      callbackFixture({ id: 3, disposition: "sent_sms", minutesToCallback: null, slaStatus: "non_telephone", slaReason: "Unavailable — SMS is not a telephone attempt · overdue" }),
      callbackFixture({ id: 4, minutesToCallback: null, calledAt: null, slaStatus: "invalid_attempt", slaReason: "Unavailable — invalid timestamp" }),
      callbackFixture({ id: 5, minutesToCallback: 120, slaStatus: "subsequent_attempt", slaReason: "Subsequent telephone attempt — does not determine SLA" }),
      callbackFixture({ id: 6, minutesToCallback: null, slaStatus: "excluded", slaReason: "Unavailable — closed without telephone attempt; excluded" }),
    ];
    await mount(React.createElement(CallbackLog));
    const rows = Array.from(container.querySelectorAll('[role="link"]'));
    expect(rows).toHaveLength(6);
    expect(rows[0].textContent).toContain("First valid telephone attempt · Within SLA");
    for (const row of rows.slice(1)) expect(row.textContent).not.toContain("Within SLA");
    expect(rows[4].textContent).toContain("does not determine SLA");
    expect(rows[5].textContent).toContain("excluded");
  });
  it("keeps handler/disposition filters, clear filters, and callback pagination", async () => {
    await mount(React.createElement(CallbackLog));
    await change(selectWithOption("All handlers"), "Alex Processor");
    await change(selectWithOption("All dispositions"), "left_voicemail");
    expect(mocks.callbackQuery.mock.calls.at(-1)?.[0]).toEqual({
      handlerName: "Alex Processor",
      disposition: "left_voicemail",
      limit: 25,
      offset: 0,
    });
    await click(button("Next"));
    expect(mocks.callbackQuery.mock.calls.at(-1)?.[0].offset).toBe(25);
    await click(button("Previous"));
    expect(mocks.callbackQuery.mock.calls.at(-1)?.[0].offset).toBe(0);
    await click(button("Clear filters"));
    expect(mocks.callbackQuery.mock.calls.at(-1)?.[0]).toEqual({
      handlerName: undefined,
      disposition: undefined,
      limit: 25,
      offset: 0,
    });
  });
  it("makes the retained callback-record navigation keyboard accessible", async () => {
    await mount(React.createElement(CallbackLog));
    const row = container.querySelector<HTMLElement>('[role="link"]')!;
    expect(row.tabIndex).toBe(0);
    await act(async () =>
      row.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      )
    );
    expect(window.location.pathname).toBe("/intake/7");
  });
});
