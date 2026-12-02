// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ClaimsDeskSnapshotInput,
  ClaimsDeskScope,
} from "@shared/claimsDeskMetrics";
import {
  deriveClaimsDeskSnapshot,
  type ClaimsDeskEvidence,
  type MetricCall,
  type MetricIntake,
} from "../../../server/claimsDeskMetrics";
import {
  deriveCallPerformanceDashboard,
  deriveCallPerformanceRecords,
} from "../../../server/callPerformance";
import {
  CLAIMS_PULSE_URL,
  PERFORMANCE_ROSTER,
} from "@/components/callPerformancePresentation";

const mocks = vi.hoisted(() => ({
  user: { id: 41, role: "admin", handlerProfileId: null } as any,
  preview: null as { id: number; name: string } | null,
  performance: vi.fn(),
  callRecords: vi.fn(),
  callRecordsError: null as any,
  callRecordsRefetch: vi.fn(),
  snapshot: vi.fn(),
  history: vi.fn(),
  caller: vi.fn(),
  quality: vi.fn(),
  detail: vi.fn(),
  performanceRefetch: vi.fn(),
  summaryRefetch: vi.fn(),
  recordsRefetch: vi.fn(),
  historyRefetch: vi.fn(),
  qualityRefetch: vi.fn(),
  invalidate: vi.fn(),
  performanceError: null as any,
  summaryError: null as any,
  recordsError: null as any,
  historyError: null as any,
}));
vi.mock("../../../server/db", () => ({
  getDb: vi.fn(() => {
    throw new Error("No database access permitted in page tests");
  }),
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: mocks.user }),
}));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({ impersonating: mocks.preview }),
}));
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: any) =>
    React.createElement("div", { "data-shell": "whip" }, children),
}));
const utils = {
  calls: { invalidate: mocks.invalidate },
  claimsQa: { list: { invalidate: mocks.invalidate } },
};
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => utils,
    calls: {
      performanceDashboard: { useQuery: mocks.performance },
      performanceRecords: { useQuery: mocks.callRecords },
      list: { useQuery: mocks.history },
      callerHistory: { useQuery: mocks.caller },
    },
    claimsDesk: { snapshot: { useQuery: mocks.snapshot } },
    claimsQa: {
      list: { useQuery: mocks.quality },
      callQualityDetail: { useQuery: mocks.detail },
    },
  },
}));
// History's pre-existing Radix selects are adapted to native selects for deterministic interaction.
vi.mock("@/components/ui/select", () => ({
  Select: ({ children, value, onValueChange }: any) =>
    React.createElement(
      "select",
      {
        value,
        "data-history-select": true,
        onChange: (e: any) => onValueChange(e.target.value),
      },
      children
    ),
  SelectContent: ({ children }: any) => children,
  SelectItem: ({ value, children }: any) =>
    React.createElement("option", { value }, children),
  SelectTrigger: () => null,
  SelectValue: () => null,
}));
import CallTracking from "./CallTracking";
const now = new Date("2026-12-08T18:00:00Z");
const all: ClaimsDeskScope = {
  kind: "all",
  handlerId: null,
  handlerName: null,
  sourceHandlerIds: [],
};
let fixture: ClaimsDeskEvidence, root: Root, container: HTMLDivElement;
function evidence(): ClaimsDeskEvidence {
  const handlers = PERFORMANCE_ROSTER.map((name, index) => ({
    id: index + 1,
    name,
    aircallUserId: index + 100,
    active: true,
  }));
  const calls: MetricCall[] = [];
  const intakes: MetricIntake[] = [];
  const call = (id: number, changes: Partial<MetricCall> = {}): MetricCall => ({
    id,
    aircallCallId: String(id),
    direction: "inbound",
    status: "answered",
    startedAt: new Date("2026-12-08T15:00:00Z"),
    endedAt: new Date("2026-12-08T15:01:00Z"),
    handlerId: 1,
    agentId: 100,
    agentName: "Daryl Ochate",
    durationSeconds: 60,
    intakeRecordId: null,
    hasVoicemail: false,
    callerName: `Fixture ${id}`,
    callerPhone: "5550000000",
    callerOrg: null,
    callerType: "member",
    callSummary: `Stored call ${id}`,
    callSource: "ring_group",
    ...changes,
  });
  for (let id = 1; id <= 12; id++) {
    const received = new Date(
      `2026-12-07T15:${String(id).padStart(2, "0")}:00Z`
    );
    calls.push(
      call(id, {
        status: "voicemail",
        hasVoicemail: true,
        startedAt: received,
        intakeRecordId: id,
      })
    );
    intakes.push({
      id,
      aircallCallId: String(id),
      createdAt: received,
      handlerId: 1,
      handlerName: "Daryl Ochate",
      status: "open",
      source: "voicemail",
      routingMethod: "manual",
      labels: "[]",
      callbackAt: null,
      hasLocalNote: false,
      callerName: `Fixture ${id}`,
      callerPhone: "5550000000",
      callerOrg: null,
      callerType: "member",
      message: `Stored voicemail ${id}`,
    });
  }
  calls.push(
    call(13),
    call(14, { handlerId: 2, agentId: 101, agentName: "MJ Badua" })
  );
  calls.push(
    call(15, { direction: "outbound" }),
    call(16, {
      direction: "outbound",
      handlerId: 2,
      agentId: 101,
      agentName: "MJ Badua",
    })
  );
  calls.push(call(17, { startedAt: new Date("2026-11-02T15:00:00Z") }));
  calls.push(
    call(18, {
      status: "missed",
      handlerId: null,
      agentId: null,
      agentName: null,
      startedAt: new Date("2026-12-08T03:00:00Z"),
    })
  );
  calls.push(
    call(19, { handlerId: null, agentId: null, agentName: "Other department" })
  );
  return { handlers, calls, intakes, callbacks: [] };
}
const qualityRow = {
  id: 701,
  handler_name: "Daryl Ochate",
  period_start: "2026-08-03",
  status: "released",
  legacy_payload: JSON.stringify({
    dimensions: { overall: 8, empathy: 9 },
    strengths: "Preserved source strengths",
    improvements: "Preserved source improvement",
    managerComments: "Preserved supervisor note",
    submittedBy: "Fixture reviewer",
  }),
};
async function render() {
  await act(async () => root.render(React.createElement(CallTracking)));
}
async function click(element: HTMLElement) {
  expect(element).toBeTruthy();
  await act(async () => element.click());
}
const button = (text: string) =>
  Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(b =>
    b.textContent?.includes(text)
  )!;
const aria = (label: string) =>
  Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
    b => b.getAttribute("aria-label") === label
  )!;
async function select(label: string, value: string) {
  const element = container.querySelector<HTMLSelectElement>(
    `select[aria-label="${label}"]`
  )!;
  await changeSelect(element, value);
}
async function changeSelect(element: HTMLSelectElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLSelectElement.prototype,
      "value"
    )!.set!.call(element, value);
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
const recordInput = (): ClaimsDeskSnapshotInput =>
  mocks.snapshot.mock.calls.filter(c => c[0].limit === 5).at(-1)![0];
const records = () =>
  Array.from(
    container.querySelectorAll<HTMLTableRowElement>(
      '[aria-label="Exact performance records"] tr[data-record-key]'
    )
  );
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  vi.setSystemTime(now);
  window.history.replaceState({}, "", "/call-tracking");
  mocks.user = { id: 41, role: "admin", handlerProfileId: null };
  mocks.preview = null;
  mocks.performanceError =
    mocks.summaryError =
    mocks.recordsError =
    mocks.historyError =
      null;
  mocks.callRecordsError = null;
  fixture = evidence();
  mocks.callRecords.mockImplementation((input: any) => ({
    data: deriveCallPerformanceRecords(fixture, input, now),
    error: mocks.callRecordsError,
    isFetching: false,
    isLoading: false,
    refetch: mocks.callRecordsRefetch,
  }));
  mocks.performance.mockImplementation((input: any) => ({
    data: deriveCallPerformanceDashboard(
      fixture,
      input.period,
      input.month,
      now,
      input.year
    ),
    isLoading: false,
    isFetching: false,
    error: mocks.performanceError,
    refetch: mocks.performanceRefetch,
  }));
  mocks.snapshot.mockImplementation((input: ClaimsDeskSnapshotInput) => {
    const scopeId =
      mocks.preview?.id ??
      (mocks.user.role !== "admin" ? mocks.user.handlerProfileId : null);
    const scope: ClaimsDeskScope = scopeId
      ? {
          kind: "handler",
          handlerId: scopeId,
          handlerName: PERFORMANCE_ROSTER[scopeId - 1],
          sourceHandlerIds: [scopeId],
        }
      : all;
    return {
      data: deriveClaimsDeskSnapshot(fixture, input, now, scope),
      isFetching: false,
      isLoading: false,
      error: input.limit === 5 ? mocks.recordsError : mocks.summaryError,
      refetch: input.limit === 5 ? mocks.recordsRefetch : mocks.summaryRefetch,
    };
  });
  mocks.history.mockReturnValue({
    data: {
      total: 101,
      calls: [
        {
          id: 1,
          status: "answered",
          callerName: "History fixture",
          callerPhone: "5550000000",
          agentName: "Daryl Ochate",
          startedAt: now,
          durationSeconds: 60,
          hasIntakeRecord: true,
        },
      ],
    },
    isLoading: false,
    refetch: mocks.historyRefetch,
  });
  mocks.quality.mockReturnValue({
    data: [qualityRow],
    isLoading: false,
    refetch: mocks.qualityRefetch,
  });
  mocks.detail.mockReturnValue({
    data: { evaluation: qualityRow },
    isLoading: false,
    refetch: vi.fn(),
  });
  mocks.caller.mockReturnValue({
    data: {
      profile: { name: "Caller fixture" },
      calls: [],
      intakeRecords: [
        {
          id: 1,
          callerName: "Caller fixture",
          source: "voicemail",
          createdAt: now,
          status: "open",
          message: "Fixture purpose",
          rawTranscript: "Preserved full transcript",
          aircallRecordingUrl: "https://example.test/recording",
        },
      ],
    },
    isLoading: false,
    refetch: vi.fn(),
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Call Performance rebuilt page, mock-only rendered integration", () => {
  it("uses one Whip shell, Home escape and only the approved Claims Pulse artifact", async () => {
    await render();
    expect(container.querySelectorAll('[data-shell="whip"]')).toHaveLength(1);
    expect(container.querySelector("h1")?.textContent).toBe("Call Performance");
    const home = Array.from(container.querySelectorAll("a")).find(
      a => a.textContent?.trim() === "Home"
    )!;
    expect(home.getAttribute("href")).toBe("/");
    const pulse = Array.from(container.querySelectorAll("a")).find(a =>
      a.textContent?.includes("Compare in Claims Pulse")
    )!;
    expect(pulse.href).toBe(CLAIMS_PULSE_URL);
    expect(pulse.target).toBe("_blank");
    expect(pulse.rel).toBe("noopener noreferrer");
    expect(container.querySelector('a[href="/reference-hub"]')).toBeNull();
  });
  it("shows canonical inbound answered/received and business-hours rate without outbound contamination", async () => {
    await render();
    const overview = container.querySelector(
      '[aria-label="Call performance overview"]'
    )!;
    expect(overview.textContent).toContain(
      "18.8% = inbound answered / 16 inbound received"
    );
    expect(overview.textContent).toContain("20%");
    expect(overview.textContent).toContain("3 inbound answered / 15 received");
    expect(overview.textContent).toContain("16 inbound · 2 outbound");
    expect(overview.textContent).toContain(
      "81.3% = unanswered / 16 inbound received"
    );
    expect(overview.textContent).toContain("Locally captured");
  });
  it("retains all 13 roster handlers and five teams, with Daryl/MJ focus and zero-volume rows", async () => {
    await render();
    const table = container.querySelector(
      '[aria-label="Individual handler performance"]'
    )!;
    expect(table.querySelectorAll("tbody tr")).toHaveLength(13);
    for (const name of PERFORMANCE_ROSTER)
      expect(table.textContent).toContain(name);
    expect(
      container
        .querySelector('[aria-label="All five reporting teams"]')
        ?.querySelectorAll("h4")
    ).toHaveLength(5);
    expect(aria("Focus Daryl Ochate")).toBeTruthy();
    expect(aria("Focus MJ Badua")).toBeTruthy();
    expect(table.textContent).not.toContain("100%");
    expect(table.textContent).toContain("Unavailable");
  });
  it("focuses processors and scopes monthly volume without presenting a handler answer rate", async () => {
    await render();
    await click(aria("Focus MJ Badua"));
    expect(
      container
        .querySelector('select[aria-label="Performance team"]')
        ?.getAttribute("aria-label")
    ).toBe("Performance team");
    expect(
      (
        container.querySelector(
          'select[aria-label="Performance handler"]'
        ) as HTMLSelectElement
      ).value
    ).toBe("MJ Badua");
    expect(
      container
        .querySelector('[aria-label="Individual handler performance"] tbody')
        ?.querySelectorAll("tr")
    ).toHaveLength(1);
    const trends = container.querySelector(
      '[aria-label="Monthly recorded trends"]'
    )!;
    expect(trends.textContent).toContain("2 calls · 1 in / 1 out");
    expect(trends.textContent).toContain("Rate unavailable");
    expect(trends.textContent).not.toContain("100%");
    await click(button("Reset to all captured calls"));
    expect(
      container
        .querySelector('[aria-label="Individual handler performance"] tbody')
        ?.querySelectorAll("tr")
    ).toHaveLength(13);
  });
  it("displays current and prior equal-time cohort counts with exact date windows, not full prior month", async () => {
    fixture.calls.push({
      ...fixture.calls[0],
      id: 501,
      aircallCallId: "501",
      startedAt: new Date("2026-11-20T15:00:00Z"),
    });
    await render();
    const comparison = container.querySelector(
      '[aria-label="Equal elapsed progress"]'
    )!;
    expect(comparison.textContent).toContain("18");
    expect(comparison.textContent).toContain("+17 calls");
    expect(comparison.textContent).toContain("Dec 8, 2026");
    expect(comparison.textContent).toContain("Nov 8, 2026");
    expect(comparison.textContent).toContain(
      "not evidence that a workflow or person caused the change"
    );
  });
  it("suppresses premature month comparison on days 1–3 but preserves current volume", async () => {
    mocks.performance.mockImplementation((input: any) => ({
      data: deriveCallPerformanceDashboard(
        fixture,
        input.period,
        input.month,
        new Date("2026-12-03T18:00:00Z")
      ),
      isLoading: false,
      isFetching: false,
      refetch: mocks.performanceRefetch,
    }));
    await render();
    expect(
      container.querySelector('[aria-label="Equal elapsed progress"]')
        ?.textContent
    ).toContain("Not enough data yet");
    expect(
      container.querySelector('[aria-label="Equal elapsed progress"]')
        ?.textContent
    ).not.toContain("Current comparison window");
  });
  it("makes monthly rows clickable and retains 30/90/all history choices without fake 90-day drilldowns", async () => {
    await render();
    await click(aria("Inspect Nov 2026: 1 calls"));
    expect(mocks.performance).toHaveBeenLastCalledWith(
      { period: "month", month: "2026-11" },
      expect.anything()
    );
    for (const period of ["30d", "90d", "all"]) {
      await select("Performance period", period);
      expect(mocks.performance).toHaveBeenLastCalledWith(
        { period },
        expect.anything()
      );
      if (period === "90d") {
        expect(
          container.querySelector('[aria-label="Exact performance records"]')
        ).toBeNull();
        expect(mocks.snapshot.mock.calls.at(-1)![1].enabled).toBe(false);
        expect(container.textContent).toContain("No substitute window is used");
      }
    }
    expect(
      container.querySelector('[aria-label="Equal elapsed progress"]')
        ?.textContent
    ).toContain("Current counts remain visible");
  });
  it("drills demand cards into exact cohorts, paginates and resets offsets on selection", async () => {
    await render();
    await click(button("Voicemail received"));
    expect(recordInput()).toMatchObject({
      period: "month",
      month: "2026-12",
      selection: "voicemail_received",
      offset: 0,
      limit: 5,
      receivedWithinHours: 48,
      sort: "oldest",
    });
    expect(records()).toHaveLength(5);
    expect(records()[0].textContent).toContain("Stored voicemail");
    await click(aria("Next performance records"));
    expect(recordInput().offset).toBe(5);
    await click(aria("Next performance records"));
    expect(records()).toHaveLength(2);
    expect(aria("Next performance records").disabled).toBe(true);
    await click(button("Overdue callbacks"));
    expect(recordInput()).toMatchObject({ selection: "overdue", offset: 0 });
    await click(button("Intake records to return"));
    expect(recordInput()).toMatchObject({
      selection: "intake_to_return",
      offset: 0,
    });
    await click(button("Local note missing"));
    expect(recordInput()).toMatchObject({ selection: "no_note", offset: 0 });
  });
  it("resets detail filters on period changes and refreshes only the existing read queries", async () => {
    await render();
    await click(button("Voicemail received"));
    await click(aria("Next performance records"));
    await select("Performance period", "30d");
    expect(recordInput()).toEqual({
      period: "30d",
      selection: "inbound_missed",
      offset: 0,
      limit: 5,
    });
    await click(aria("Refresh performance and evidence"));
    expect(mocks.performanceRefetch).toHaveBeenCalledTimes(1);
    expect(mocks.summaryRefetch).toHaveBeenCalledTimes(2);
    expect(mocks.recordsRefetch).toHaveBeenCalledTimes(1);
  });
  it("opens exact time, weekday, outcome and assignment evidence rather than invented aggregate links", async () => {
    await render();
    await click(aria("9:00 Eastern, 0 unanswered calls"));
    expect(recordInput()).toMatchObject({
      selection: "inbound_missed",
      hour: 9,
      offset: 0,
    });
    await click(button("Business hours:"));
    expect(recordInput()).toMatchObject({
      selection: "inbound_missed",
      timeWindow: "business_hours",
    });
    await click(button("Monday:"));
    expect(recordInput()).toMatchObject({
      selection: "inbound_missed",
      dayOfWeek: 2,
    });
    await click(button("voicemail:"));
    expect(recordInput()).toMatchObject({
      selection: "inbound_missed",
      callStatus: "voicemail",
    });
    const row = container.querySelector(
      '[aria-label="Callback demand and unanswered evidence"] details table tbody tr'
    )!;
    await click(row.querySelectorAll<HTMLButtonElement>("button")[4]);
    expect(recordInput()).toMatchObject({
      selection: "intake_to_return",
      handlerId: 1,
      assignment: "manual",
      offset: 0,
    });
  });
  it("opens exact native overall/team/handler call cohorts and focuses their visible destination", async () => {
    await render();
    await click(button("Inbound answered"));
    expect(mocks.callRecords.mock.calls.at(-1)![0]).toMatchObject({
      selection: "answered",
      team: "all",
      handler: "all",
    });
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Opened performance evidence"
    );
    expect(records()).toHaveLength(3);
    await select("Performance team", "Processors");
    await click(button("Inbound answered"));
    expect(mocks.callRecords.mock.calls.at(-1)![0]).toMatchObject({
      team: "Processors",
      handler: "all",
    });
    expect(records()).toHaveLength(2);
    await select("Performance handler", "MJ Badua");
    await click(button("Inbound answered"));
    expect(mocks.callRecords.mock.calls.at(-1)![0]).toMatchObject({
      handler: "MJ Badua",
    });
    expect(records()).toHaveLength(1);
    await click(button("Recorded call volume"));
    expect(mocks.callRecords.mock.calls.at(-1)![0]).toMatchObject({
      selection: "calls",
      handler: "MJ Badua",
    });
    expect(records()).toHaveLength(2);
  });
  it("retains independent status/handler history filters, pagination, caller recordings and transcripts", async () => {
    await render();
    const selects = container.querySelectorAll<HTMLSelectElement>(
      "select[data-history-select]"
    );
    await changeSelect(selects[0], "voicemail");
    await changeSelect(selects[1], "MJ Badua");
    expect(mocks.history).toHaveBeenLastCalledWith(
      {
        status: "voicemail",
        agentName: "MJ Badua",
        claimsRosterOnly: true,
        limit: 50,
        offset: 0,
      },
      { enabled: true }
    );
    const history = container.querySelector("#call-history")!;
    await click(
      Array.from(history.querySelectorAll<HTMLButtonElement>("button")).find(
        b => b.textContent?.includes("Next")
      )!
    );
    expect(mocks.history.mock.calls.at(-1)![0].offset).toBe(50);
    await click(aria("Open caller history for History fixture"));
    expect(mocks.caller).toHaveBeenCalledWith({ phone: "5550000000" });
    const recording = document.querySelector<HTMLAnchorElement>(
      'a[href="https://example.test/recording"]'
    )!;
    expect(recording.target).toBe("_blank");
    expect(recording.rel).toBe("noopener noreferrer");
    const transcript = Array.from(
      document.querySelectorAll<HTMLButtonElement>("button")
    ).find(b => b.textContent?.includes("View full transcript"))!;
    await click(transcript);
    expect(document.body.textContent).toContain("Preserved full transcript");
  });
  it("preserves historical Call Quality full dimensions, source notes and separation from Claims QA", async () => {
    await render();
    expect(mocks.quality).toHaveBeenLastCalledWith(
      { role: "Call Quality", limit: 300 },
      { enabled: true }
    );
    expect(
      container.querySelector("#preserved-call-quality")?.textContent
    ).toContain("165-record legacy Weekly QA archive");
    await click(button("View full detail"));
    expect(mocks.detail).toHaveBeenLastCalledWith(
      { evaluationId: 701 },
      { enabled: true }
    );
    expect(document.body.textContent).toContain("Preserved source strengths");
    expect(document.body.textContent).toContain("Preserved source improvement");
    expect(document.body.textContent).toContain("Preserved supervisor note");
    expect(document.body.textContent).toContain("empathy");
    expect(
      container.querySelector('a[href="/claims-qa"]')?.textContent
    ).toContain("separate");
  });
  it("remounts on preview entry/exit, hides unscoped endpoint data and resets detail/page state", async () => {
    await render();
    await click(button("Voicemail received"));
    await click(aria("Next performance records"));
    mocks.preview = { id: 1, name: "Daryl Ochate" };
    await render();
    expect(mocks.performance.mock.calls.at(-1)![1].enabled).toBe(false);
    expect(mocks.history.mock.calls.at(-1)![1].enabled).toBe(false);
    expect(recordInput()).toEqual({
      period: "month",
      month: "2026-12",
      handlerId: 1,
      selection: "inbound_missed",
      offset: 0,
      limit: 5,
    });
    expect(container.querySelector("#call-history")).toBeNull();
    expect(
      container.querySelector('[aria-label="All five reporting teams"]')
    ).toBeNull();
    expect(container.textContent).not.toContain("20%");
    expect(container.textContent).toContain("pickup rate");
    expect(mocks.quality.mock.calls.at(-1)![0].handlerId).toBe(1);
    await click(aria("Next performance records"));
    expect(recordInput().handlerId).toBe(1);
    mocks.preview = null;
    await render();
    expect(recordInput()).not.toHaveProperty("handlerId");
    expect(recordInput().offset).toBe(0);
  });
  it("native handlers use their own linked ID; unlinked handlers never load unscoped records", async () => {
    window.history.replaceState({}, "", "/call-tracking?caller=5550000000");
    mocks.user = { id: 42, role: "user", handlerProfileId: 2 };
    await render();
    expect(recordInput().handlerId).toBe(2);
    expect(mocks.performance.mock.calls.at(-1)![1].enabled).toBe(false);
    expect(mocks.caller).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Your recorded attribution");
    expect(
      container.querySelector('select[aria-label="Performance period"]')
        ?.textContent
    ).not.toContain("90 days");
    mocks.user = { id: 43, role: "user", handlerProfileId: null };
    await render();
    expect(container.textContent).toContain("no linked handler profile");
    expect(mocks.snapshot.mock.calls.at(-1)![1].enabled).toBe(false);
    expect(mocks.quality.mock.calls.at(-1)![1].enabled).toBe(false);
    expect(
      container.querySelector('[aria-label="Exact performance records"]')
    ).toBeNull();
  });
  it("fails visibly without showing stale performance, demand or exact records, and retries only reads", async () => {
    await render();
    mocks.performanceError =
      mocks.summaryError =
      mocks.recordsError =
        new Error("Fixture offline");
    mocks.history.mockReturnValue({
      data: { total: 101, calls: [] },
      error: new Error("Fixture offline"),
      refetch: mocks.historyRefetch,
    });
    await render();
    expect(container.textContent).toContain("Call performance could not load");
    expect(container.textContent).toContain("Demand evidence could not load");
    expect(container.textContent).toContain("Exact records could not load");
    expect(
      container.querySelector('[aria-label="Monthly recorded trends"]')
    ).toBeNull();
    expect(records()).toHaveLength(0);
    await click(button("Retry performance"));
    await click(button("Retry demand"));
    await click(button("Retry records"));
    await click(button("Retry call history"));
    expect(mocks.performanceRefetch).toHaveBeenCalledTimes(1);
    expect(mocks.summaryRefetch).toHaveBeenCalledTimes(1);
    expect(mocks.recordsRefetch).toHaveBeenCalledTimes(1);
    expect(mocks.historyRefetch).toHaveBeenCalledTimes(1);
  });
});

describe("Canonical calendar performance extension, synthetic read-only fixtures", () => {
  it("offers today/week/quarter/half/YTD controls and queries only canonical supported periods", async () => {
    await render();
    for (const period of [
      "today",
      "week",
      "q1",
      "q2",
      "q3",
      "q4",
      "h1",
      "h2",
      "ytd",
    ]) {
      await select("Performance period", period);
      expect(recordInput()).toMatchObject({
        period,
        selection: "inbound_missed",
        offset: 0,
      });
      expect(recordInput().year).toBe(
        ["today", "week"].includes(period) ? undefined : 2026
      );
      expect(mocks.performance.mock.calls.at(-1)![1].enabled).toBe(true);
      expect(mocks.performance.mock.calls.at(-1)![0]).toMatchObject({ period });
      expect(
        container.querySelector(
          '[aria-label="Selected calendar period counts"]'
        )
      ).not.toBeNull();
      expect(
        container.querySelector('select[aria-label="Performance team"]')
      ).not.toBeNull();
    }
    await click(aria("Refresh performance and evidence"));
    expect(mocks.performanceRefetch).toHaveBeenCalledTimes(1);
    expect(mocks.summaryRefetch).toHaveBeenCalledTimes(2);
    expect(mocks.recordsRefetch).toHaveBeenCalledTimes(1);
  });
  it("uses an explicit year with distinct future and missing retained-history states", async () => {
    await render();
    await select("Performance period", "q1");
    const year = container.querySelector<HTMLInputElement>(
      'input[aria-label="Performance year"]'
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )!.set!.call(year, "2027");
      year.dispatchEvent(new Event("input", { bubbles: true }));
      year.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(recordInput()).toMatchObject({ period: "q1", year: 2027 });
    const selected = container.querySelector(
      '[aria-label="Selected calendar period counts"]'
    )!;
    expect(selected.textContent).toContain("Future period");
    expect(selected.textContent).toContain("Unavailable");
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )!.set!.call(year, "2025");
      year.dispatchEvent(new Event("input", { bubbles: true }));
      year.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(recordInput()).toMatchObject({ period: "q1", year: 2025 });
    expect(
      container.querySelector('[aria-label="Selected calendar period counts"]')
        ?.textContent
    ).toContain("No retained inbound records");
  });
  it("renders explicit H1/H2 equal-time and YTD prior-year windows, not a performance target", async () => {
    await render();
    expect(
      container.querySelector(
        '[aria-label="H1 compared with H2 · equal elapsed"]'
      )?.textContent
    ).toContain("2026 H2 vs H1");
    expect(
      container.querySelector(
        '[aria-label="H1 compared with H2 · equal elapsed"]'
      )?.textContent
    ).toContain("end exclusive");
    const ytd = container.querySelector('[aria-label="YTD progress"]')!;
    expect(ytd.textContent).toContain("not performance against a target");
    expect(ytd.textContent).toContain("No performance target is configured");
    expect(ytd.querySelectorAll("tbody tr")).toHaveLength(12);
    expect(ytd.textContent).toContain("No retained inbound records");
    expect(
      container.querySelector(
        '[aria-label="YTD versus prior year · equal elapsed"]'
      )?.textContent
    ).toContain("2026 YTD vs 2025");
    expect(
      container.querySelector(
        '[aria-label="H1 compared with H2 · equal elapsed"]'
      )?.textContent
    ).toContain("Comparison unavailable");
  });
  it("keeps the 38/62 shares on exactly 100 inbound records and excludes outbound", async () => {
    fixture.intakes = [];
    fixture.calls = Array.from({ length: 105 }, (_, index) => ({
      ...fixture.calls[0],
      id: index + 1000,
      aircallCallId: String(index + 1000),
      direction: index >= 100 ? "outbound" : "inbound",
      status: index < 38 || index >= 100 ? "answered" : "missed",
      hasVoicemail: false,
      intakeRecordId: null,
      startedAt: new Date("2026-12-08T15:00:00Z"),
    }));
    await render();
    const shares = container.querySelector(
      '[aria-label="Answered versus unanswered inbound share"]'
    )!;
    expect(shares.textContent).toContain("38 answered (38%)");
    expect(shares.textContent).toContain("62 unanswered (62%)");
    expect(shares.textContent).toContain("denominator: 100 inbound received");
    await select("Performance period", "today");
    expect(
      container.querySelector('[aria-label="Selected calendar period counts"]')
        ?.textContent
    ).toContain("38% · 38 / 100 recorded inbound received");
    expect(
      container.querySelector('[aria-label="Selected calendar period counts"]')
        ?.textContent
    ).toContain("62% · 62 / 100 recorded inbound received");
  });
  it("does not treat default or unverified queue waits as measured and drills known/unknown abandonment exactly", async () => {
    fixture.calls.push(
      {
        ...fixture.calls[0],
        id: 801,
        aircallCallId: "801",
        intakeRecordId: null,
        status: "abandoned",
        hasVoicemail: false,
        waitTimeSeconds: 0,
        durationSeconds: 7200,
      },
      {
        ...fixture.calls[0],
        id: 802,
        aircallCallId: "802",
        intakeRecordId: null,
        status: "abandoned",
        hasVoicemail: false,
        waitTimeSeconds: 50,
      },
      {
        ...fixture.calls[0],
        id: 803,
        aircallCallId: "803",
        intakeRecordId: null,
        status: "abandoned",
        hasVoicemail: false,
        waitTimeSeconds: 35,
        waitTimeProvenance: "verified_source_wait",
      }
    );
    await render();
    const wait = container.querySelector(
      '[aria-label="Dropped call and queue wait evidence"]'
    )!;
    expect(wait.textContent).toContain("3 stored abandoned outcomes");
    expect(wait.textContent).toContain(
      "Known positive source waits: 1; unknown: 2"
    );
    expect(wait.textContent).toContain("35 seconds");
    await click(aria("Inspect abandoned queue wait Unknown wait"));
    expect(recordInput()).toMatchObject({
      selection: "inbound_missed",
      callStatus: "abandoned",
      waitBucket: "unknown",
      offset: 0,
    });
    expect(records()).toHaveLength(2);
    expect(
      container.querySelector('[aria-label="Exact performance record filters"]')
        ?.textContent
    ).toContain("waitBucket: unknown");
    expect(
      container.querySelector('[aria-label="Exact performance records"]')
        ?.textContent
    ).not.toContain("7200s verified");
    await click(aria("Inspect abandoned queue wait 30–under 60 seconds"));
    expect(recordInput()).toMatchObject({
      waitBucket: "30_59s",
      callStatus: "abandoned",
    });
    expect(records()).toHaveLength(1);
    expect(
      container.querySelector('[aria-label="Exact performance records"]')
        ?.textContent
    ).toContain("35s verified source queue wait");
  });
  it("preserves native/preview scope for every calendar period and never loads the unscoped endpoint", async () => {
    mocks.preview = { id: 2, name: "MJ Badua" };
    await render();
    for (const period of ["today", "week", "q1", "q4", "h1", "h2", "ytd"]) {
      await select("Performance period", period);
      expect(recordInput()).toMatchObject({ period, handlerId: 2 });
      expect(mocks.performance.mock.calls.at(-1)![1].enabled).toBe(false);
      expect(
        container.querySelector(
          '[aria-label="Selected calendar period counts"]'
        )?.textContent
      ).toContain("pickup rate unavailable");
    }
    await click(aria("Refresh performance and evidence"));
    expect(mocks.performanceRefetch).not.toHaveBeenCalled();
    expect(mocks.caller).not.toHaveBeenCalled();
  });
  it("sets bounded visible read-only refresh and describes actual source freshness limitations", async () => {
    await render();
    const options = {
      refetchInterval: 30_000,
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: true,
    };
    expect(mocks.performance.mock.calls.at(-1)![1]).toMatchObject({
      ...options,
      enabled: true,
    });
    for (const call of mocks.snapshot.mock.calls)
      expect(call[1]).toMatchObject(options);
    const freshness = container.querySelector(
      '[aria-label="Performance refresh and source freshness"]'
    )!;
    expect(freshness.textContent).toContain("every 30 seconds while visible");
    expect(freshness.textContent).toContain("fallback polls every 15 minutes");
    expect(freshness.textContent).toContain("not a live call stream");
    expect(freshness.textContent).toContain(
      "source ingestion time is unavailable"
    );
    expect(container.textContent).toContain(
      "recommendations, not causal proof"
    );
    expect(container.textContent).toContain("Historical employee availability");
  });
});

describe("Live failure and recent-callback regressions", () => {
  it("defaults callback counts and exact evidence to 48h, with 24h, older, elapsed age and handler controls", async () => {
    const old = {
      ...fixture.intakes[0],
      id: 990,
      aircallCallId: "990",
      createdAt: new Date("2026-04-01T15:00:00Z"),
    };
    fixture.intakes.push(old);
    await render();
    expect(
      mocks.snapshot.mock.calls.some(
        ([input]) =>
          input.receivedWithinHours === 48 && input.limit === undefined
      )
    ).toBe(true);
    await click(button("Intake records to return"));
    expect(recordInput()).toMatchObject({
      receivedWithinHours: 48,
      selection: "intake_to_return",
      sort: "oldest",
    });
    expect(
      records().some(
        row => row.getAttribute("data-record-key") === "intake:990"
      )
    ).toBe(false);
    await select("Callback received window", "24");
    expect(recordInput()).toMatchObject({ receivedWithinHours: 24 });
    await select("Callback elapsed received age", "4_24h");
    expect(recordInput()).toMatchObject({ receivedAgeBucket: "4_24h" });
    await select("Callback handler", "1");
    expect(recordInput()).toMatchObject({ handlerId: 1 });
    await select("Callback received window", "older");
    expect(recordInput()).toMatchObject({
      receivedAgeBucket: "48h_plus",
      handlerId: 1,
    });
    expect(recordInput()).not.toHaveProperty("receivedWithinHours");
    expect(records()).toHaveLength(1);
    expect(container.textContent).toContain(
      "four-business-hour callback SLA is separate"
    );
  });
  it("shows selected-period handler metrics immediately, not only inside a collapsed calendar panel", async () => {
    mocks.user = { id: 7, role: "user", handlerProfileId: 2 };
    await render();
    const selected = container.querySelector(
      '[aria-label="Selected calendar period counts"]'
    )!;
    expect(selected).not.toBeNull();
    expect(selected.closest("details")?.open).toBe(true);
    expect(selected.textContent).toContain("pickup rate unavailable");
    expect(mocks.callRecords.mock.calls.at(-1)![1].enabled).toBe(false);
  });
  it("keeps loading distinct from empty for performance, exact records and preserved QA", async () => {
    mocks.performance.mockReturnValue({
      data: undefined,
      isLoading: true,
      isFetching: true,
    });
    mocks.snapshot.mockReturnValue({
      data: undefined,
      isLoading: true,
      isFetching: true,
    });
    mocks.quality.mockReturnValue({ data: undefined, isLoading: true });
    await render();
    expect(container.textContent).toContain("Loading recorded performance");
    expect(container.textContent).toContain("Loading callback demand");
    expect(container.textContent).toContain("Loading preserved Call Quality");
    expect(container.textContent).not.toContain(
      "No visible call-quality records"
    );
    expect(container.textContent).not.toContain("No matching records");
  });
  it("shows honest missing-history state and zero exact retained matches without inventing rates", async () => {
    fixture.calls = [];
    fixture.intakes = [];
    await render();
    expect(container.textContent).toContain("Missing history");
    await click(button("Recorded call volume"));
    expect(
      container.querySelector('[aria-label="Exact performance records"]')
        ?.textContent
    ).toContain("No records match");
    expect(
      container.querySelector('[aria-label="Exact performance records"]')
        ?.textContent
    ).not.toContain("Loading");
  });
  it("hides failed exact native cohort data and retries only its read", async () => {
    await render();
    await click(button("Recorded call volume"));
    mocks.callRecordsError = new Error("Synthetic failure");
    await render();
    expect(container.textContent).toContain("Exact call cohort could not load");
    expect(records()).toHaveLength(0);
    await click(button("Retry call cohort"));
    expect(mocks.callRecordsRefetch).toHaveBeenCalledOnce();
  });
  it("recovers a rendering exception locally and keeps preserved QA/history available without reload", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.performance.mockImplementationOnce(() => {
      throw new Error("Synthetic render failure");
    });
    // React may retry a failed concurrent render; keep failure active until retry is chosen.
    mocks.performance.mockImplementation(() => {
      throw new Error("Synthetic render failure");
    });
    await render();
    expect(container.textContent).toContain(
      "Performance view could not render"
    );
    expect(container.querySelector("#preserved-call-quality")).not.toBeNull();
    expect(container.querySelector("#call-history")).not.toBeNull();
    mocks.performance.mockImplementation((input: any) => ({
      data: deriveCallPerformanceDashboard(
        fixture,
        input.period,
        input.month,
        now,
        input.year
      ),
      isLoading: false,
      isFetching: false,
      refetch: mocks.performanceRefetch,
    }));
    await click(button("Retry performance view"));
    expect(container.textContent).toContain("Performance at a glance");
    error.mockRestore();
  });
  it("resets native admin to handler to exit without retaining native call cohorts or receipt filters", async () => {
    await render();
    await click(button("Recorded call volume"));
    await select("Callback received window", "older");
    mocks.preview = { id: 2, name: "MJ Badua" };
    await render();
    expect(mocks.callRecords.mock.calls.at(-1)![1].enabled).toBe(false);
    expect(mocks.performance.mock.calls.at(-1)![1].enabled).toBe(false);
    expect(mocks.history.mock.calls.at(-1)![1].enabled).toBe(false);
    expect(recordInput().handlerId).toBe(2);
    expect(
      container.querySelector('[aria-label="Callback handler"]')
    ).toBeNull();
    await click(button("Intake records to return"));
    expect(recordInput()).toMatchObject({
      handlerId: 2,
      receivedWithinHours: 48,
    });
    mocks.preview = null;
    await render();
    expect(mocks.callRecords.mock.calls.at(-1)![1].enabled).toBe(false);
    expect(mocks.performance.mock.calls.at(-1)![1].enabled).toBe(true);
    expect(recordInput()).not.toHaveProperty("handlerId");
    expect(recordInput()).not.toHaveProperty("receivedAgeBucket");
  });
});
