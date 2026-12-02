// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  analyticsCallSummary,
  analyticsDateKey,
  analyticsDateLabel,
  analyticsDuration,
  analyticsExternalUrl,
  analyticsRate,
  availableAnalyticsMonths,
  selectAnalyticsDays,
} from "./Analytics.helpers";

const mocks = vi.hoisted(() => ({
  user: { role: "admin" } as { role: string } | null,
  authLoading: false,
  impersonating: null as { id: number } | null,
  isImpersonating: false,
  fullQuery: vi.fn(),
  intakeQuery: vi.fn(),
  repeatsQuery: vi.fn(),
  statusQuery: vi.fn(),
  historyQuery: vi.fn(),
  fullRefetch: vi.fn(),
  intakeRefetch: vi.fn(),
  repeatsRefetch: vi.fn(),
  statusRefetch: vi.fn(),
  historyRefetch: vi.fn(),
  full: null as any,
  intake: null as any,
  repeats: [] as any[],
  history: null as any,
  fullError: null as Error | null,
  intakeError: null as Error | null,
  repeatsError: null as Error | null,
  statusError: null as Error | null,
  historyError: null as Error | null,
  loading: false,
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: mocks.user, loading: mocks.authLoading }),
}));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({
    impersonating: mocks.impersonating,
    isImpersonating: mocks.isImpersonating,
  }),
}));
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) =>
    React.createElement("div", { "data-testid": "whip-layout" }, children),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    calls: {
      fullAnalytics: { useQuery: mocks.fullQuery },
      callerHistory: { useQuery: mocks.historyQuery },
    },
    intake: { analytics: { useQuery: mocks.intakeQuery } },
    callers: { repeats: { useQuery: mocks.repeatsQuery } },
    // Deliberately no mutation API: rendering and interaction must remain read-only.
    classify: { status: { useQuery: mocks.statusQuery } },
  },
}));
vi.mock("recharts", async () => {
  const R = await import("react");
  const Container = ({ children }: any) =>
    R.createElement("div", null, children);
  const Chart = ({ data, children }: any) =>
    R.createElement(
      "div",
      { "data-testid": "mock-chart", "data-points": JSON.stringify(data) },
      children
    );
  const Empty = () => null;
  return {
    ResponsiveContainer: Container,
    BarChart: Chart,
    LineChart: Chart,
    Bar: Empty,
    Line: Empty,
    XAxis: Empty,
    YAxis: Empty,
    CartesianGrid: Empty,
    Tooltip: Empty,
    Legend: Empty,
  };
});
import Analytics from "./Analytics";

const dates = [
  { day: "2026-04-02", total: 10, answered: 4, missed: 2, voicemail: 1 },
  { day: "2026-11-30", total: 8, answered: 6, missed: 1, voicemail: 1 },
];
function fullFixture() {
  return {
    totals: [
      { status: "answered", count: 10 },
      { status: "missed", count: 3 },
      { status: "voicemail", count: 2 },
      { status: "transferred", count: 5 },
    ],
    byDay: dates,
    byMonth: dates.map(row => ({ ...row, week: row.day, repeatCallers: 4 })),
    byAgent: [
      {
        agentName: "Morgan",
        total: 10,
        answered: 4,
        missed: 2,
        voicemail: 1,
        avgDurationSeconds: 0,
      },
      {
        agentName: "Alex",
        total: 8,
        answered: 6,
        missed: 1,
        voicemail: 1,
        avgDurationSeconds: 61,
      },
    ],
    byCallerType: [
      {
        callerType: "carrier",
        total: 10,
        answered: 4,
        missed: 2,
        voicemail: 1,
      },
      { callerType: "member", total: 8, answered: 6, missed: 1, voicemail: 1 },
    ],
    callbackPatterns: [
      {
        callerPhone: "+15550101234",
        totalCalls: 6,
        answeredCalls: 4,
        missedCalls: 1,
        voicemailCalls: 1,
        lastCallAt: "2026-11-30T15:00:00Z",
      },
    ],
    byDirection: [],
    topRepeatCallers: [],
    avgDurations: [],
  };
}
function historyFixture() {
  return {
    profile: {
      name: "Sample caller",
      callerType: "carrier",
      org: "Carrier Co",
    },
    calls: [
      {
        id: 31,
        startedAt: new Date("2026-11-30T15:00:00Z"),
        status: "answered",
        agentName: "Morgan",
        durationSeconds: 0,
        voicemailUrl: null,
      },
    ],
    intakeRecords: [
      {
        id: 12,
        createdAt: new Date("2026-11-30T15:01:00Z"),
        callerName: "Sample caller",
        callerOrg: "Carrier Co",
        callerType: "carrier",
        source: "manual",
        status: "closed",
        handlerName: "Morgan",
        whipClaimNumber: "WH-100",
        message: "Waiting for a follow-up transfer",
        notes: "Existing intake notes",
        rawTranscript: "Existing full transcript",
        aircallRecordingUrl: "https://example.test/recording",
      },
    ],
  };
}
let root: Root;
let container: HTMLDivElement;
const button = (label: string, within: ParentNode = container) =>
  Array.from(within.querySelectorAll<HTMLButtonElement>("button")).find(
    element => element.textContent?.trim() === label
  );
const section = (label: string) =>
  container.querySelector<HTMLElement>(`section[aria-label="${label}"]`)!;
const table = (caption: string) =>
  Array.from(container.querySelectorAll<HTMLTableElement>("table")).find(
    element => element.querySelector("caption")?.textContent === caption
  )!;
async function mount() {
  await act(async () => root.render(React.createElement(Analytics)));
}
async function click(element: HTMLElement | null | undefined) {
  expect(element).toBeTruthy();
  await act(async () => element!.click());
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
const selects = () =>
  Array.from(
    section("Analytics filters").querySelectorAll<HTMLSelectElement>("select")
  );
const summary = () =>
  container.querySelector<HTMLElement>('[data-testid="call-summary"]')!;
const summaryValue = (name: string) =>
  Array.from(summary().querySelectorAll("dt")).find(
    element => element.textContent === name
  )?.nextElementSibling?.textContent;

beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetAllMocks();
  mocks.user = { role: "admin" };
  mocks.authLoading = false;
  mocks.impersonating = null;
  mocks.isImpersonating = false;
  mocks.full = fullFixture();
  mocks.intake = {
    byCallerType: [
      { callerType: "carrier", count: 12 },
      { callerType: "member", count: 9 },
    ],
    byStatus: [
      { status: "open", count: 12 },
      { status: "closed", count: 9 },
    ],
    byDay: [],
    repeatCallers: [],
    byHandler: [],
    byPriority: [],
    byCallbackDisposition: [],
  };
  mocks.repeats = [
    {
      phone: "+15550101234",
      name: "Sample caller",
      org: "Carrier Co",
      callerType: "carrier",
      totalCalls: 6,
      lastCallAt: new Date("2026-11-30T15:00:00Z"),
      intake: {
        callerName: "Sample caller",
        callerOrg: "Carrier Co",
        whipClaimNumber: "WH-100",
        callerType: "carrier",
      },
    },
    {
      phone: "+15550109999",
      name: "Member caller",
      org: null,
      callerType: "member",
      totalCalls: 4,
      lastCallAt: new Date("2026-11-29T15:00:00Z"),
      intake: null,
    },
    {
      phone: "+15550100000",
      name: "Two calls",
      callerType: "carrier",
      totalCalls: 2,
      intake: null,
    },
  ];
  mocks.history = historyFixture();
  mocks.loading = false;
  mocks.fullError =
    mocks.intakeError =
    mocks.repeatsError =
    mocks.statusError =
    mocks.historyError =
      null;
  mocks.fullQuery.mockImplementation(() => ({
    data: mocks.full,
    isLoading: mocks.loading,
    error: mocks.fullError,
    refetch: mocks.fullRefetch,
  }));
  mocks.intakeQuery.mockImplementation(() => ({
    data: mocks.intake,
    isLoading: mocks.loading,
    error: mocks.intakeError,
    refetch: mocks.intakeRefetch,
  }));
  mocks.repeatsQuery.mockImplementation(() => ({
    data: mocks.repeats,
    isLoading: mocks.loading,
    error: mocks.repeatsError,
    refetch: mocks.repeatsRefetch,
  }));
  mocks.statusQuery.mockImplementation(() => ({
    data: { total: 8, withRecording: 3 },
    isLoading: mocks.loading,
    error: mocks.statusError,
    refetch: mocks.statusRefetch,
  }));
  mocks.historyQuery.mockImplementation(() => ({
    data: mocks.history,
    isLoading: mocks.loading,
    error: mocks.historyError,
    refetch: mocks.historyRefetch,
  }));
  window.history.replaceState(null, "", "/analytics");
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Analytics native-admin access", () => {
  it.each([
    "handler",
    "preview",
    "preview-context",
    "signed-out",
    "auth-loading",
  ])("does not mount any analytics queries for %s", async mode => {
    if (mode === "handler") mocks.user = { role: "user" };
    if (mode === "preview") {
      mocks.impersonating = { id: 10 };
      mocks.isImpersonating = true;
    }
    if (mode === "preview-context") mocks.impersonating = { id: 10 };
    if (mode === "signed-out") mocks.user = null;
    if (mode === "auth-loading") mocks.authLoading = true;
    await mount();
    for (const query of [
      mocks.fullQuery,
      mocks.intakeQuery,
      mocks.repeatsQuery,
      mocks.statusQuery,
      mocks.historyQuery,
    ])
      expect(query).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="call-summary"]')).toBeNull();
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(
      container.querySelectorAll('[data-testid="whip-layout"]')
    ).toHaveLength(1);
    expect(container.querySelector('a[href="/"]')).not.toBeNull();
  });
  it("clears already-open admin drilldown and report data immediately on entering handler preview", async () => {
    await mount();
    await click(
      container.querySelector(
        'button[aria-label="View history for +15550101234"]'
      )
    );
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    const callsBefore = mocks.fullQuery.mock.calls.length;
    mocks.impersonating = { id: 10 };
    mocks.isImpersonating = true;
    await mount();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(container.textContent).not.toContain("WH-100");
    expect(mocks.fullQuery.mock.calls.length).toBe(callsBefore);
  });
});

describe("Analytics period and row filters", () => {
  it("keeps SQL null and literal unknown caller types distinct in options, rows and intake groups", async () => {
    mocks.full.byCallerType = [
      { callerType: null, total: 7, answered: 1, missed: 1, voicemail: 0 },
      { callerType: "unknown", total: 5, answered: 2, missed: 0, voicemail: 1 },
    ];
    mocks.intake.byCallerType = [
      { callerType: null, count: 7 },
      { callerType: "unknown", count: 5 },
    ];
    await mount();
    expect(
      Array.from(selects()[1].options).map(option => option.value)
    ).toEqual(["all", "missing-caller-type", "unknown"]);
    expect(
      section("Intake by caller type").querySelectorAll("dt")
    ).toHaveLength(2);
    expect(section("Intake by caller type").textContent).toContain(
      "Not recorded"
    );
    await change(selects()[1], "missing-caller-type");
    expect(
      table("All-history caller types").querySelectorAll("tbody tr")
    ).toHaveLength(1);
    expect(
      table("All-history caller types").querySelector("tbody")?.textContent
    ).toContain("Not recorded");
    await change(selects()[1], "unknown");
    expect(
      table("All-history caller types").querySelectorAll("tbody tr")
    ).toHaveLength(1);
    expect(
      table("All-history caller types").querySelector("tbody")?.textContent
    ).toContain("unknown");
    expect(summaryValue("Total calls")).toBe("20");
  });
  it("uses the shared frame once and truthful all-history totals including other statuses", async () => {
    await mount();
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelector("h1")?.textContent).toBe("Intake Analytics");
    expect(summaryValue("Total calls")).toBe("20");
    expect(summaryValue("Answer rate")).toBe("50%");
    expect(summary().textContent).toContain("10 answered ÷ 20 total calls");
    expect(container.textContent).not.toContain("Without Resolution");
    expect(container.textContent).not.toContain("Start Classification");
    expect(mocks.fullQuery).toHaveBeenCalledWith(undefined, { retry: false });
    expect(mocks.intakeQuery).toHaveBeenCalledWith(undefined, { retry: false });
  });
  it("selects only existing month data for summary and charts without changing all-history breakdowns", async () => {
    await mount();
    expect(
      Array.from(selects()[0].options).map(option => option.value)
    ).toEqual(["all", "2026-11", "2026-04"]);
    const intakeBefore = section("Intake by caller type").textContent;
    const agentsBefore = table("All-history agent calls").textContent;
    await change(selects()[0], "2026-04");
    expect(summaryValue("Total calls")).toBe("10");
    expect(summaryValue("Answer rate")).toBe("40%");
    expect(section("Selected call period").textContent).toContain("April 2026");
    for (const chart of container.querySelectorAll<HTMLElement>(
      '[data-testid="mock-chart"]'
    ))
      expect(JSON.parse(chart.dataset.points!)).toHaveLength(1);
    expect(section("Intake by caller type").textContent).toBe(intakeBefore);
    expect(table("All-history agent calls").textContent).toBe(agentsBefore);
    expect(
      table("Selected-period daily calls").querySelectorAll("tbody tr")
    ).toHaveLength(1);
    expect(
      mocks.fullQuery.mock.calls.every(([input]) => input === undefined)
    ).toBe(true);
  });
  it("filters caller type, agent and repeat search independently, preserves KPI denominator, then resets", async () => {
    await mount();
    await change(selects()[1], "carrier");
    await change(selects()[2], "Alex");
    await change(
      section("Analytics filters").querySelector<HTMLInputElement>(
        'input[type="search"]'
      )!,
      "WH-100"
    );
    expect(
      table("All-history caller types").querySelectorAll("tbody tr")
    ).toHaveLength(1);
    expect(
      table("All-history agent calls").querySelectorAll("tbody tr")
    ).toHaveLength(1);
    expect(table("All-history agent calls").textContent).toContain("Alex");
    expect(
      table("Repeat caller profiles").querySelectorAll("tbody tr")
    ).toHaveLength(1);
    expect(summaryValue("Total calls")).toBe("20");
    expect(summaryValue("Answer rate")).toBe("50%");
    expect(section("Repeated phone patterns · 3+ calls").textContent).toContain(
      "No repeated phone patterns match this phone search."
    );
    await change(selects()[0], "2026-11");
    await click(button("Reset filters", section("Analytics filters")));
    expect(selects().map(select => select.value)).toEqual([
      "all",
      "all",
      "all",
    ]);
    expect(
      section("Analytics filters").querySelector<HTMLInputElement>("input")!
        .value
    ).toBe("");
    expect(
      table("Repeat caller profiles").querySelectorAll("tbody tr")
    ).toHaveLength(2);
    expect(
      table("All-history caller types").querySelectorAll("tbody tr")
    ).toHaveLength(2);
    expect(summaryValue("Total calls")).toBe("20");
  });
  it("shows recoverable filter empty states without claiming that all data is empty", async () => {
    await mount();
    await change(
      section("Analytics filters").querySelector<HTMLInputElement>("input")!,
      "not a caller"
    );
    expect(section("Repeat caller profiles · 3+ calls").textContent).toContain(
      "No repeat caller profiles match these row filters."
    );
    await click(
      button("Reset filters", section("Repeat caller profiles · 3+ calls"))
    );
    expect(
      table("Repeat caller profiles").querySelectorAll("tbody tr")
    ).toHaveLength(2);
  });
  it("shows zero and absent averages truthfully, with no NaN or fabricated rate", async () => {
    mocks.full.totals = [];
    mocks.full.byDay = [];
    mocks.full.byMonth = [];
    mocks.full.byCallerType = [];
    await mount();
    expect(summaryValue("Total calls")).toBe("0");
    expect(summaryValue("Answer rate")).toBe("—");
    expect(container.textContent).toContain(
      "No calls were returned for this period"
    );
    expect(table("All-history agent calls").textContent).toContain("0s");
    expect(container.textContent).not.toMatch(/NaN|Infinity/);
    expect(selects()[0].options.length).toBe(1);
  });
});

describe("Analytics loading, failures and read-only refresh", () => {
  it("shows section loading without presenting cached or placeholder totals as success", async () => {
    mocks.loading = true;
    await mount();
    expect(container.textContent).toContain("Loading call analytics…");
    expect(container.textContent).toContain("Loading intake analytics…");
    expect(container.querySelector('[data-testid="call-summary"]')).toBeNull();
    expect(container.querySelectorAll("h1")).toHaveLength(1);
  });
  it("reports a missing call response as unavailable rather than zero and offers retry", async () => {
    mocks.full = null;
    await mount();
    expect(
      section("Selected call period").querySelector('[role="alert"]')
        ?.textContent
    ).toContain("Counts are unavailable, not zero");
    expect(container.querySelector('[data-testid="call-summary"]')).toBeNull();
    await click(button("Retry call analytics"));
    expect(mocks.fullRefetch).toHaveBeenCalledOnce();
  });
  it.each([
    [
      "fullError",
      "Selected call period",
      "Retry call analytics",
      "fullRefetch",
    ],
    [
      "intakeError",
      "Intake by caller type",
      "Retry intake analytics",
      "intakeRefetch",
    ],
    [
      "repeatsError",
      "Repeat caller profiles · 3+ calls",
      "Retry repeat caller profiles",
      "repeatsRefetch",
    ],
    [
      "statusError",
      "Call classification status · read only",
      "Retry classification status",
      "statusRefetch",
    ],
  ] as const)(
    "surfaces %s even with cached data and retries only that read",
    async (key, name, retry, refetch) => {
      mocks[key] = new Error("Synthetic query failure");
      await mount();
      expect(section(name).querySelector('[role="alert"]')).not.toBeNull();
      expect(section(name).querySelector("table")).toBeNull();
      await click(button(retry));
      expect(mocks[refetch]).toHaveBeenCalledOnce();
    }
  );
  it("refreshes only existing read endpoints and preserves the current filters", async () => {
    await mount();
    await change(selects()[0], "2026-11");
    await click(button("Refresh data"));
    for (const refetch of [
      mocks.fullRefetch,
      mocks.intakeRefetch,
      mocks.repeatsRefetch,
      mocks.statusRefetch,
    ])
      expect(refetch).toHaveBeenCalledOnce();
    expect(selects()[0].value).toBe("2026-11");
    expect(container.textContent).toContain(
      "3 calls with recordings await classification"
    );
    expect(mocks.historyQuery).not.toHaveBeenCalled();
  });
});

describe("Analytics accessible caller drilldown", () => {
  it("opens history from a real focusable button with the unchanged phone contract and truthful scoped details", async () => {
    await mount();
    const opener = container.querySelector<HTMLButtonElement>(
      'button[aria-label="View history for +15550101234"]'
    )!;
    opener.focus();
    await click(opener);
    expect(mocks.historyQuery).toHaveBeenCalledWith(
      { phone: "+15550101234" },
      { retry: false }
    );
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute("aria-labelledby")).toBeTruthy();
    expect(dialog.textContent).toContain(
      "Up to 100 most recent calls and 20 most recent intake records"
    );
    expect(dialog.textContent).toContain("Returned timeline · 2 events");
    expect(dialog.textContent).toContain("Calls returned1");
    expect(dialog.textContent).toContain("0s");
    expect(dialog.textContent).not.toContain("Resolution blocker");
    const transcript = Array.from(dialog.querySelectorAll("details")).find(
      details =>
        details
          .querySelector("summary")
          ?.textContent?.includes("View full transcript")
    )!;
    expect(transcript.open).toBe(false);
    transcript.open = true;
    expect(transcript.textContent).toContain("Existing full transcript");
    const recording = dialog.querySelector<HTMLAnchorElement>(
      'a[href="https://example.test/recording"]'
    )!;
    expect(recording.rel).toContain("noopener");
    await click(
      dialog.querySelector('button[aria-label="Close caller history"]')
    );
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    // Radix restores focus after the unmounted focus scope's queued cleanup.
    await vi.waitFor(() => expect(document.activeElement).toBe(opener));
  });
  it("shows a detail error instead of misleading empty history, allows retry and closes with Escape", async () => {
    mocks.historyError = new Error("Synthetic history failure");
    await mount();
    await click(
      container.querySelector(
        'button[aria-label="View history for +15550101234"]'
      )
    );
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
      "Could not load caller history"
    );
    expect(dialog.textContent).not.toContain("Returned timeline");
    await click(button("Retry caller history", dialog));
    expect(mocks.historyRefetch).toHaveBeenCalledOnce();
    await act(async () =>
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      )
    );
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
  it("handles a valid empty caller history with a close control", async () => {
    mocks.history = { calls: [], intakeRecords: [], profile: null };
    await mount();
    await click(
      container.querySelector(
        'button[aria-label="View phone pattern history for +15550101234"]'
      )
    );
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.textContent).toContain(
      "No call or intake history was returned for this phone"
    );
    expect(
      dialog.querySelector('button[aria-label="Close caller history"]')
    ).not.toBeNull();
  });
});

describe("Analytics contract-preserving helpers", () => {
  it("uses status totals for all history, daily total for selected months, and never sums only displayed outcomes", () => {
    const totals = fullFixture().totals;
    expect(analyticsCallSummary(totals, dates, "all")).toMatchObject({
      total: 20,
      answerRate: 50,
    });
    expect(
      analyticsCallSummary(
        totals,
        selectAnalyticsDays(dates, "2026-04"),
        "2026-04"
      )
    ).toMatchObject({ total: 10, answered: 4, answerRate: 40 });
    expect(analyticsCallSummary([], [], "all").answerRate).toBeNull();
    expect(analyticsRate(0, 0)).toBe("—");
    expect(analyticsRate(0, 5)).toBe("0%");
  });
  it("validates database date keys without shifting date-only groups or filling missing dates", () => {
    expect(analyticsDateKey("2026-02-30")).toBeNull();
    expect(analyticsDateKey("invalid")).toBeNull();
    expect(analyticsDateKey("2026-11-30")).toBe("2026-11-30");
    expect(analyticsDateLabel("invalid")).toBe("Date unavailable");
    expect(
      availableAnalyticsMonths([
        ...dates,
        dates[0],
        { day: "2026-02-30" },
        { day: null },
      ])
    ).toEqual(["2026-11", "2026-04"]);
    expect(selectAnalyticsDays(dates, "2026-05")).toEqual([]);
  });
  it("retains true zero duration and rejects unsafe recording URLs", () => {
    expect(analyticsDuration(0)).toBe("0s");
    expect(analyticsDuration(60.8)).toBe("1m 1s");
    expect(analyticsDuration(null)).toBe("—");
    expect(analyticsDuration(-1)).toBe("—");
    expect(analyticsExternalUrl("javascript:alert(1)")).toBeUndefined();
    expect(analyticsExternalUrl("bad-url")).toBeUndefined();
    expect(analyticsExternalUrl("https://example.test/recording")).toBe(
      "https://example.test/recording"
    );
  });
});
