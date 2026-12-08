// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ClaimsDeskCallbackQueue,
  ClaimsDeskRecord,
} from "@shared/claimsDeskMetrics";

const f = vi.hoisted(() => ({
  hook: vi.fn(),
  call: vi.fn(),
  mutation: vi.fn(),
  select: vi.fn(),
  refetch: vi.fn(),
  phone: { sdkReady: true, sdkError: null as string | null, callState: "idle" },
}));
vi.mock("@/hooks/useCallbackPriority", () => ({ useCallbackPriority: f.hook }));
vi.mock("@/contexts/SoftphoneContext", () => ({
  useSoftphone: () => ({
    ...f.phone,
    handleClickToCall: f.call,
    handleSaveDisposition: f.mutation,
  }),
}));
vi.mock("wouter", () => ({
  Link: ({
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement>) =>
    React.createElement("a", props, children),
}));
import ClaimsDeskCallbackPriority, {
  callbackCheckinPhase,
  callbackPriorityStatus,
} from "./ClaimsDeskCallbackPriority";
const compactStyles = readFileSync(
  "client/src/components/claimsDeskCallbackPriority.css",
  "utf8"
);

function row(overrides: Partial<ClaimsDeskRecord> = {}): ClaimsDeskRecord {
  return {
    key: "intake:41",
    callHistoryId: null,
    aircallCallId: null,
    intakeId: 41,
    receivedAt: new Date("2026-12-08T14:00:00Z"),
    callerName: "Synthetic Caller",
    callerPhone: "+1 (202) 555-0141",
    callerOrg: "Synthetic Carrier",
    category: "carrier",
    summary: null,
    handlerId: 7,
    handlerName: "Handler Seven",
    sourceHandlerIds: [7],
    status: "new",
    source: "voicemail",
    direction: "inbound",
    waitingBusinessMinutes: 260,
    callbackDueAt: new Date("2026-12-08T18:00:00Z"),
    callbackAt: null,
    slaState: "overdue",
    localNoteState: "missing",
    snapsheetNoteState: "unavailable",
    assignment: "automatic",
    ...overrides,
  };
}
function queue(
  overrides: Partial<ClaimsDeskCallbackQueue> = {}
): ClaimsDeskCallbackQueue {
  return {
    now: new Date("2026-12-08T19:00:00Z"),
    scope: {
      kind: "handler",
      handlerId: 7,
      handlerName: "Handler Seven",
      sourceHandlerIds: [7],
    },
    overdue: 12,
    dueSoon: 9,
    totalOpen: 31,
    rows: [
      row(),
      row({
        key: "intake:42",
        intakeId: 42,
        callerName: "Second Synthetic Caller",
        waitingBusinessMinutes: 200,
        callbackDueAt: new Date("2026-12-08T19:40:00Z"),
        slaState: "pending",
      }),
    ],
    handlerSummary: [],
    ...overrides,
  };
}
function administrativeQueue(
  overrides: Partial<ClaimsDeskCallbackQueue> = {}
): ClaimsDeskCallbackQueue {
  return queue({
    scope: {
      kind: "all",
      handlerId: null,
      handlerName: null,
      sourceHandlerIds: [],
    },
    handlerSummary: [
      {
        handlerId: 7,
        handlerName: "Handler Seven",
        overdue: 12,
        dueSoon: 9,
        totalOpen: 31,
      },
    ],
    ...overrides,
  });
}
type State = {
  data: ClaimsDeskCallbackQueue | undefined;
  loading: boolean;
  refreshing: boolean;
  error: boolean;
  missingProfile: boolean;
  preview: boolean;
  viewerKey: string;
  refetch: typeof f.refetch;
};
let state: State;
let root: Root, el: HTMLDivElement;
const button = (text: string) =>
  Array.from(el.querySelectorAll<HTMLButtonElement>("button")).find(node =>
    node.textContent?.includes(text)
  )!;
const reminders = () => el.querySelector('[aria-label="Callback check-in"]');
const render = async () => {
  await act(async () =>
    root.render(
      React.createElement(ClaimsDeskCallbackPriority, { onSelect: f.select })
    )
  );
};
const click = async (element: HTMLElement) => {
  expect(element).toBeDefined();
  await act(async () => element.click());
};
const wake = async (date: string, event = "focus") => {
  vi.setSystemTime(new Date(date));
  await act(async () => {
    (event === "visibilitychange" ? document : window).dispatchEvent(
      new Event(event)
    );
  });
};
const storageKeys = () =>
  Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-08T19:00:00Z"));
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  f.hook.mockReset();
  f.call.mockReset();
  f.mutation.mockReset();
  f.select.mockReset();
  f.refetch.mockReset();
  Object.assign(f.phone, { sdkReady: true, sdkError: null, callState: "idle" });
  state = {
    data: queue(),
    loading: false,
    refreshing: false,
    error: false,
    missingProfile: false,
    preview: false,
    viewerKey: "123:handler:native:7",
    refetch: f.refetch,
  };
  f.hook.mockImplementation(() => state);
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
});
afterEach(async () => {
  await act(async () => root.unmount());
  el.remove();
  expect(f.mutation).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("callback priority work surface", () => {
  it("uses full queue counts, not the sample length, with truthful timing and actual record identity", async () => {
    await render();
    expect(el.textContent).toContain("Your callbacks come first");
    expect(button("Overdue").textContent).toContain("12");
    expect(button("Due soon").textContent).toContain("9");
    expect(button("View all").textContent).toContain("31 open callbacks");
    expect(el.querySelectorAll("li")).toHaveLength(2);
    expect(el.textContent).toContain("Intake #41");
    expect(el.textContent).toContain("Synthetic Carrier");
    expect(el.textContent).toContain("Due Dec 8, 1:00 PM EST");
    expect(el.textContent).toContain("Updates hourly");
    expect(el.textContent).toContain("Last updated 2:00:00 PM EST");
    expect(el.textContent).not.toMatch(/Claim #|instant|real.time/i);
    expect(f.call).not.toHaveBeenCalled();
    expect(f.refetch).not.toHaveBeenCalled();
  });

  it.each(["handler", "admin", "preview", "empty"])(
    "offers an explicit keyboard-focusable read-only refresh for %s callbacks",
    async scope => {
      if (scope === "admin") {
        state.data = administrativeQueue();
        state.viewerKey = "123:admin:native:all";
      }
      if (scope === "preview") {
        state.preview = true;
        state.viewerKey = "123:admin:preview:7";
      }
      if (scope === "empty")
        state.data = queue({ overdue: 0, dueSoon: 0, totalOpen: 0, rows: [] });
      await render();
      const refresh = button("Refresh callbacks");
      expect(refresh.type).toBe("button");
      expect(refresh.tabIndex).toBe(0);
      expect(refresh.disabled).toBe(false);
      expect(refresh.classList.contains("callback-priority__button")).toBe(
        true
      );
      refresh.focus();
      expect(document.activeElement).toBe(refresh);
      expect(f.refetch).not.toHaveBeenCalled();
      await click(refresh);
      expect(f.refetch).toHaveBeenCalledTimes(1);
      expect(f.select).not.toHaveBeenCalled();
      expect(f.call).not.toHaveBeenCalled();
      expect(localStorage.length).toBe(0);
      state.refreshing = true;
      await render();
      expect(button("Refresh callbacks").disabled).toBe(true);
      await click(button("Refresh callbacks"));
      expect(f.refetch).toHaveBeenCalledTimes(1);
      expect(el.textContent).toContain("Refreshing… · Updates hourly");
      expect(el.querySelector("section")?.getAttribute("aria-busy")).toBe(
        "true"
      );
      state.refreshing = false;
      await render();
      expect(button("Refresh callbacks").disabled).toBe(false);
    }
  );

  it.each(["loading", "missing-profile", "signed-out"])(
    "does not manually request callback data when %s",
    async unavailable => {
      state.data = undefined;
      state.loading = unavailable === "loading";
      state.missingProfile = unavailable === "missing-profile";
      if (unavailable === "signed-out")
        state.viewerKey = "signed-out::native:unlinked";
      await render();
      expect(button("Refresh callbacks").disabled).toBe(true);
      await click(button("Refresh callbacks"));
      expect(f.refetch).not.toHaveBeenCalled();
    }
  );

  it("allows manual refresh to recover an error without showing cached records", async () => {
    state.error = true;
    await render();
    expect(el.querySelectorAll("li")).toHaveLength(0);
    expect(el.querySelector(".callback-priority__counts")).toBeNull();
    await click(button("Refresh callbacks"));
    expect(f.refetch).toHaveBeenCalledTimes(1);
    expect(f.call).not.toHaveBeenCalled();
  });

  it("offers native keyboard-focusable filter buttons without nested interactive controls", async () => {
    await render();
    for (const label of [
      "Overdue",
      "Due soon",
      "Work my callback queue",
      "View all",
    ]) {
      const target = button(label);
      expect(target.tagName).toBe("BUTTON");
      expect(target.type).toBe("button");
      expect(target.tabIndex).toBe(0);
      target.focus();
      expect(document.activeElement).toBe(target);
      await click(target);
    }
    expect(f.select.mock.calls.map(call => call[0])).toEqual([
      "focus_overdue",
      "focus_due_soon",
      "intake_to_return",
      "intake_to_return",
    ]);
    expect(
      el.querySelector("button a, a button, button button, a a")
    ).toBeNull();
    expect(el.querySelector("section")?.getAttribute("aria-labelledby")).toBe(
      el.querySelector("h2")?.id
    );
  });

  it("calls only through the real softphone action after explicit activation and never logs or completes", async () => {
    await render();
    expect(f.call).not.toHaveBeenCalled();
    await click(
      el.querySelector<HTMLButtonElement>(
        '[aria-label="Call back Synthetic Caller"]'
      )!
    );
    expect(f.call).toHaveBeenCalledTimes(1);
    expect(f.call).toHaveBeenCalledWith("+1 (202) 555-0141");
    expect(f.mutation).not.toHaveBeenCalled();
    expect(f.select).not.toHaveBeenCalled();
    expect(f.refetch).not.toHaveBeenCalled();
    expect(el.querySelectorAll("li")).toHaveLength(2);
    expect(button("View all").textContent).toContain("31");
    expect(localStorage.length).toBe(0);
  });

  it("opens the full existing intake as the primary row link, separate from optional outcome logging", async () => {
    await render();
    const actions = el.querySelector(".callback-priority__actions")!;
    expect(actions.firstElementChild?.getAttribute("href")).toBe("/intake/41");
    expect(actions.firstElementChild?.textContent).toContain("Open intake");
    expect(el.textContent).toContain(
      "Return by call, email or text within 4 business hours"
    );
    expect(el.textContent).toContain(
      "Record the call, email or text disposition in the intake callback window"
    );
    expect(f.call).not.toHaveBeenCalled();
    expect(f.mutation).not.toHaveBeenCalled();
  });

  it.each(["viewer", "row", "preview"])(
    "ignores a rejected in-flight dial after a %s change",
    async change => {
      let reject!: (error: Error) => void;
      f.call.mockReturnValue(
        new Promise<void>((_, rejectPromise) => {
          reject = rejectPromise;
        })
      );
      await render();
      await click(
        el.querySelector<HTMLButtonElement>(
          '[aria-label="Call back Synthetic Caller"]'
        )!
      );
      if (change === "viewer") state.viewerKey = "124:handler:native:7";
      if (change === "preview") state.preview = true;
      if (change === "row")
        state.data = queue({
          rows: [row({ intakeId: 99, callerPhone: "+1 (202) 555-0199" })],
        });
      await render();
      await act(async () => reject(new Error("late synthetic dial error")));
      expect(el.querySelector('[role="alert"]')).toBeNull();
      expect(f.mutation).not.toHaveBeenCalled();
    }
  );

  it("links Log outcome to the existing intake dialog with its safe back parameter", async () => {
    await render();
    const link = el.querySelector<HTMLAnchorElement>(
      '[aria-label="Log outcome for Synthetic Caller"]'
    )!;
    expect(link.tabIndex).toBe(0);
    const url = new URL(link.href);
    expect(url.pathname).toBe("/intake/41");
    expect(url.searchParams.get("openCallback")).toBe("1");
    expect(url.searchParams.has("return")).toBe(false);
    expect(url.searchParams.get("back")).toBe("/intake");
    expect(link.getAttribute("href")).toBe(
      "/intake/41?openCallback=1&back=%2Fintake"
    );
    expect(f.mutation).not.toHaveBeenCalled();
  });

  it.each([null, "   ", "not provided", "123"])(
    "disables unusable phone %s with associated help",
    async number => {
      state.data = queue({ rows: [row({ callerPhone: number })] });
      await render();
      const call = el.querySelector<HTMLButtonElement>(
        '[aria-label="Call back Synthetic Caller"]'
      )!;
      expect(call.disabled).toBe(true);
      const reason = document.getElementById(
        call.getAttribute("aria-describedby")!
      );
      expect(reason?.textContent).toContain("No usable phone number");
      await click(call);
      expect(f.call).not.toHaveBeenCalled();
      expect(el.querySelector('a[href*="openCallback=1"]')).not.toBeNull();
    }
  );

  it.each([
    {
      sdkReady: false,
      sdkError: null,
      callState: "idle",
      reason: "Connect Softphone",
    },
    {
      sdkReady: true,
      sdkError: "error",
      callState: "idle",
      reason: "Connect Softphone",
    },
    {
      sdkReady: true,
      sdkError: null,
      callState: "active",
      reason: "Finish your current call",
    },
    {
      sdkReady: true,
      sdkError: null,
      callState: "wrap_up",
      reason: "Finish your current call",
    },
  ])(
    "does not queue an automatic call while softphone unavailable ($callState, $sdkReady)",
    async ({ reason, ...phone }) => {
      Object.assign(f.phone, phone);
      await render();
      const call = el.querySelector<HTMLButtonElement>(
        '[aria-label="Call back Synthetic Caller"]'
      )!;
      expect(call.disabled).toBe(true);
      expect(el.textContent).toContain(reason);
      await click(call);
      expect(f.call).not.toHaveBeenCalled();
    }
  );

  it("handles a synchronous softphone failure without changing callback counts", async () => {
    f.call.mockImplementation(() => {
      throw new Error("synthetic phone failure");
    });
    await render();
    await click(
      el.querySelector<HTMLButtonElement>(
        '[aria-label="Call back Synthetic Caller"]'
      )!
    );
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      "phone could not start"
    );
    expect(button("View all").textContent).toContain("31");
  });

  it("uses org, then phone, then an honest fallback when caller name is absent", async () => {
    state.data = queue({
      rows: [
        row({ callerName: null }),
        row({
          key: "phone",
          callerName: null,
          callerOrg: null,
          intakeId: null,
        }),
        row({
          key: "none",
          callerName: null,
          callerOrg: null,
          callerPhone: null,
          intakeId: null,
        }),
      ],
    });
    await render();
    const callers = Array.from(
      el.querySelectorAll(".callback-priority__caller > strong")
    ).map(node => node.textContent);
    expect(callers).toEqual([
      "Synthetic Carrier",
      "+1 (202) 555-0141",
      "Caller not recorded",
    ]);
    expect(el.textContent).toContain("Outcome logging needs a linked intake");
    expect(el.querySelectorAll('a[href*="openCallback=1"]')).toHaveLength(1);
  });

  it("limits the priority preview to five real rows without changing full counts", async () => {
    state.data = queue({
      rows: Array.from({ length: 8 }, (_, index) =>
        row({ key: `intake:${index}`, intakeId: index + 1 })
      ),
    });
    await render();
    expect(el.querySelectorAll("li")).toHaveLength(5);
    expect(button("View all").textContent).toContain("31");
  });

  it("shows the private administrative summary only in native team scope and collapsed by default", async () => {
    state.data = queue({
      scope: {
        kind: "all",
        handlerId: null,
        handlerName: null,
        sourceHandlerIds: [],
      },
      handlerSummary: [
        {
          handlerId: 7,
          handlerName: "Handler Seven",
          overdue: 12,
          dueSoon: 9,
          totalOpen: 31,
        },
        {
          handlerId: null,
          handlerName: null,
          overdue: 0,
          dueSoon: 0,
          totalOpen: 1,
        },
      ],
    });
    state.viewerKey = "123:admin:native:all";
    await render();
    expect(el.textContent).toContain("Claims team callbacks");
    expect(el.querySelector("details")?.open).toBe(false);
    expect(el.querySelector("summary")?.tabIndex).toBe(0);
    expect(el.querySelector("table")?.textContent).toContain("Unassigned");
    state.data = queue({ handlerSummary: state.data.handlerSummary });
    state.viewerKey = "124:handler:native:7";
    await render();
    expect(el.querySelector("details")).toBeNull();
    expect(el.textContent).not.toContain("Claims team callbacks");
  });

  it("removes old team rows and administrative details immediately on a handler scope flip", async () => {
    state.data = queue({
      scope: {
        kind: "all",
        handlerId: null,
        handlerName: null,
        sourceHandlerIds: [],
      },
      rows: [row({ callerName: "Old scope only" })],
      handlerSummary: [
        {
          handlerId: 7,
          handlerName: "Private handler",
          overdue: 12,
          dueSoon: 9,
          totalOpen: 31,
        },
      ],
    });
    await render();
    state = {
      ...state,
      data: undefined,
      loading: true,
      viewerKey: "123:admin:preview:8",
      preview: true,
    };
    await render();
    expect(el.textContent).not.toContain("Old scope only");
    expect(el.textContent).not.toContain("Private handler");
    expect(el.querySelectorAll("li")).toHaveLength(0);
    expect(el.querySelector("details")).toBeNull();
    state = {
      ...state,
      loading: false,
      data: queue({
        rows: [row({ key: "new", callerName: "New scope only", handlerId: 8 })],
      }),
    };
    await render();
    expect(el.textContent).toContain("New scope only");
    expect(el.textContent).not.toContain("Old scope only");
  });

  it("preview keeps read-only filters while disabling customer-affecting actions and all reminder storage", async () => {
    const get = vi.spyOn(Storage.prototype, "getItem"),
      set = vi.spyOn(Storage.prototype, "setItem");
    state.preview = true;
    state.viewerKey = "123:admin:preview:7";
    await render();
    expect(el.textContent).toContain("Preview only");
    expect(reminders()).toBeNull();
    for (const call of Array.from(
      el.querySelectorAll<HTMLButtonElement>('[aria-label^="Call back"]')
    )) {
      expect(call.disabled).toBe(true);
      await click(call);
    }
    expect(el.querySelector('a[href*="openCallback"]')).toBeNull();
    await click(button("Overdue"));
    expect(f.select).toHaveBeenCalledWith("focus_overdue");
    expect(f.call).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    await wake("2026-12-08T22:30:00Z", "visibilitychange");
    expect(set).not.toHaveBeenCalled();
  });
});

describe("honest loading, errors and empty queues", () => {
  it("does not display fabricated zeros while loading or while scope data is absent", async () => {
    state.data = undefined;
    state.loading = true;
    await render();
    expect(el.textContent).toContain("Loading your callback queue");
    expect(el.querySelector(".callback-priority__counts")).toBeNull();
    expect(el.querySelectorAll("li")).toHaveLength(0);
    expect(reminders()).toBeNull();
    state.loading = false;
    await render();
    expect(el.textContent).toContain("Callback queue unavailable");
    await click(button("Try again"));
    expect(f.refetch).toHaveBeenCalledTimes(1);
  });

  it("hides stale counts and rows on failed refresh, offers retry, and never marks all clear", async () => {
    state.error = true;
    await render();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      "Current counts and records are unavailable"
    );
    expect(el.querySelectorAll("li")).toHaveLength(0);
    expect(el.querySelector(".callback-priority__counts")).toBeNull();
    expect(el.textContent).not.toContain("No open callbacks");
    expect(reminders()).toBeNull();
    await click(button("Try again"));
    expect(f.refetch).toHaveBeenCalledTimes(1);
    state.refreshing = true;
    await render();
    expect(button("Retrying").disabled).toBe(true);
    expect(el.textContent).toContain("Refreshing…");
    expect(el.querySelector("section")?.getAttribute("aria-busy")).toBe("true");
  });

  it("shows missing profile guidance instead of broadening to a team queue", async () => {
    state.missingProfile = true;
    await render();
    expect(el.textContent).toContain("handler profile is not linked");
    expect(el.querySelectorAll("li")).toHaveLength(0);
    expect(el.querySelector(".callback-priority__counts")).toBeNull();
    expect(reminders()).toBeNull();
  });

  it("renders a genuine zero queue without a daily reminder", async () => {
    state.data = queue({ overdue: 0, dueSoon: 0, totalOpen: 0, rows: [] });
    await render();
    expect(el.textContent).toContain("No open callbacks in your queue");
    expect(button("View all").textContent).toContain("0");
    expect(reminders()).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it("keeps nonzero counts honest if row details are absent and marks in-progress refresh", async () => {
    state.data = queue({ rows: [] });
    state.refreshing = true;
    await render();
    expect(el.textContent).toContain("their details are unavailable");
    expect(button("View all").textContent).toContain("31");
    expect(el.textContent).toContain("Refreshing… · Updates hourly");
    expect(el.textContent).not.toContain("No open callbacks");
  });
});

describe("daily in-app callback check-ins", () => {
  it("dismisses only the current phase and persists no caller, record or count data", async () => {
    await render();
    expect(reminders()?.textContent).toContain("Daily callback check-in");
    await click(button("Dismiss check-in"));
    expect(reminders()).toBeNull();
    expect(storageKeys()).toEqual([
      "whip:callback-checkin:v1:123%3Ahandler%3Anative%3A7:2026-12-08:daily",
    ]);
    expect(localStorage.getItem(storageKeys()[0])).toBe("acknowledged");
    expect(storageKeys().join()).not.toMatch(/Synthetic|41|31|555/);
    expect(f.call).not.toHaveBeenCalled();
    expect(f.refetch).not.toHaveBeenCalled();
    expect(f.mutation).not.toHaveBeenCalled();
    expect(el.querySelectorAll("li")).toHaveLength(2);
    expect(button("View all").textContent).toContain("31");
    await act(async () => root.unmount());
    root = createRoot(el);
    await render();
    expect(reminders()).toBeNull();
  });

  it("shows end-of-day at 17:00 Eastern even after daily acknowledgment and stops at 18:00", async () => {
    await render();
    await click(button("Dismiss check-in"));
    await wake("2026-12-08T21:59:00Z");
    expect(reminders()).toBeNull();
    await wake("2026-12-08T22:00:00Z");
    expect(reminders()?.textContent).toContain("End-of-day callback check-in");
    await click(button("Dismiss check-in"));
    expect(storageKeys().sort().join()).toContain("endday");
    expect(reminders()).toBeNull();
    await wake("2026-12-08T23:00:00Z");
    expect(reminders()).toBeNull();
    expect(storageKeys()).toHaveLength(2);
  });

  it("reappears for a new viewer and a new Eastern business day, with no overnight reminder", async () => {
    await render();
    await click(button("Dismiss check-in"));
    state.viewerKey = "124:handler:native:7";
    await render();
    expect(reminders()).not.toBeNull();
    await click(button("Dismiss check-in"));
    await wake("2026-12-09T13:59:00Z", "visibilitychange");
    expect(reminders()).toBeNull();
    await wake("2026-12-09T14:00:00Z", "pageshow");
    expect(reminders()?.textContent).toContain("Daily callback check-in");
    await click(button("Dismiss check-in"));
    expect(storageKeys().join()).toContain("2026-12-09:daily");
  });

  it("uses its clock tick to observe phase transitions without requiring navigation", async () => {
    vi.setSystemTime(new Date("2026-12-08T21:59:45Z"));
    await render();
    await click(button("Dismiss check-in"));
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(reminders()?.textContent).toContain("End-of-day callback check-in");
  });

  it("responds to cross-tab acknowledgment updates without touching callbacks", async () => {
    await render();
    const key =
      "whip:callback-checkin:v1:123%3Ahandler%3Anative%3A7:2026-12-08:daily";
    localStorage.setItem(key, "acknowledged");
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", { key, newValue: "acknowledged" })
      );
    });
    expect(reminders()).toBeNull();
    expect(f.call).not.toHaveBeenCalled();
    expect(f.refetch).not.toHaveBeenCalled();
  });

  it("does not break work or dismissal when localStorage is blocked", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    await render();
    expect(reminders()).not.toBeNull();
    await click(button("Dismiss check-in"));
    expect(reminders()).toBeNull();
    await click(button("Work my callback queue"));
    expect(f.select).toHaveBeenCalledWith("intake_to_return");
    expect(el.querySelectorAll("li")).toHaveLength(2);
  });

  it("does not auto-acknowledge on first view or store anything in preview after native use", async () => {
    await render();
    expect(localStorage.length).toBe(0);
    state.preview = true;
    state.viewerKey = "123:admin:preview:7";
    await render();
    await wake("2026-12-08T22:00:00Z");
    expect(reminders()).toBeNull();
    expect(localStorage.length).toBe(0);
    state.preview = false;
    state.viewerKey = "123:handler:native:7";
    await render();
    expect(reminders()?.textContent).toContain("End-of-day callback check-in");
  });
});

describe("Eastern business-time reminder boundaries", () => {
  it.each([
    ["2026-12-08T13:59:00Z", null],
    ["2026-12-08T14:00:00Z", "daily"],
    ["2026-12-08T21:59:00Z", "daily"],
    ["2026-12-08T22:00:00Z", "endday"],
    ["2026-12-08T23:00:00Z", null],
    ["2026-12-12T15:00:00Z", null],
    ["2026-12-13T22:00:00Z", null],
    ["2026-07-06T12:59:00Z", null],
    ["2026-07-06T13:00:00Z", "daily"],
    ["2026-07-06T21:00:00Z", "endday"],
    ["2026-07-06T22:00:00Z", null],
    ["2026-03-09T13:00:00Z", "daily"],
    ["2026-11-02T14:00:00Z", "daily"],
  ])("%s is %s in Eastern time, including DST", (date, phase) => {
    expect(callbackCheckinPhase(new Date(date))?.phase ?? null).toBe(phase);
  });

  it.each([
    "2026-12-12T15:00:00Z",
    "2026-12-13T22:00:00Z",
    "2026-12-08T13:59:00Z",
    "2026-12-08T23:00:00Z",
  ])(
    "keeps the work queue available but no reminder outside business hours at %s",
    async date => {
      vi.setSystemTime(new Date(date));
      await render();
      expect(reminders()).toBeNull();
      expect(el.querySelectorAll("li")).toHaveLength(2);
      expect(localStorage.length).toBe(0);
    }
  );

  it.each([
    [null, "pending"],
    [179, "pending"],
    [180, "soon"],
    [239, "soon"],
    [240, "overdue"],
    [241, "overdue"],
  ])(
    "classifies %s business minutes as %s, independently of row slaState",
    (minutes, tone) => {
      expect(callbackPriorityStatus(minutes as number | null).tone).toBe(tone);
    }
  );

  it("shows honest threshold text and never invents claim numbers or due times", async () => {
    state.data = queue({
      rows: [
        row({
          waitingBusinessMinutes: 240,
          callbackDueAt: null,
          slaState: "pending",
        }),
        row({ key: "soon", waitingBusinessMinutes: 239, slaState: "overdue" }),
      ],
    });
    await render();
    expect(el.textContent).toContain("Overdue · 4-hour window reached");
    expect(el.textContent).toContain("Due within 1 business min");
    expect(el.textContent).toContain("Due time unavailable");
    expect(callbackPriorityStatus(260).label).toContain(
      "20 business min past due"
    );
  });
});

describe("compact administrative and own-handler scopes", () => {
  it.each(["2026-12-08T19:00:00Z", "2026-12-08T22:30:00Z"])(
    "keeps native admin at a counts-only overview without personal tasks or check-ins at %s",
    async date => {
      vi.setSystemTime(new Date(date));
      const get = vi.spyOn(Storage.prototype, "getItem");
      const set = vi.spyOn(Storage.prototype, "setItem");
      state.data = administrativeQueue();
      state.viewerKey = "123:admin:native:all";
      await render();
      expect(
        el
          .querySelector("section")
          ?.classList.contains("callback-priority--administrative")
      ).toBe(true);
      expect(el.textContent).toContain("Administrative overview");
      expect(el.textContent).toContain("Claims team callbacks");
      expect(el.textContent).not.toMatch(
        /Next callbacks|Your callbacks|Work my|Daily callback check-in|End-of-day callback check-in|Synthetic Caller|Log outcome/
      );
      expect(
        el.querySelectorAll(
          "li, .callback-priority__rows, .callback-priority__footer"
        )
      ).toHaveLength(0);
      expect(el.querySelector('[aria-label^="Call back"]')).toBeNull();
      expect(reminders()).toBeNull();
      expect(el.querySelector("details")?.open).toBe(false);
      await click(el.querySelector("summary")!);
      expect(el.querySelector("details")?.open).toBe(true);
      await click(el.querySelector("summary")!);
      expect(el.querySelector("details")?.open).toBe(false);
      for (const label of [
        "Overdue",
        "Due soon",
        "Open callbacks",
        "View full callback queue",
      ]) {
        await click(button(label));
      }
      expect(f.select.mock.calls.map(call => call[0])).toEqual([
        "focus_overdue",
        "focus_due_soon",
        "intake_to_return",
        "intake_to_return",
      ]);
      expect(button("Open callbacks").textContent).toContain("31");
      expect(get).not.toHaveBeenCalled();
      expect(set).not.toHaveBeenCalled();
      expect(f.call).not.toHaveBeenCalled();
    }
  );

  it("shows a genuine zero admin overview without personal all-clear or reminder language", async () => {
    state.data = administrativeQueue({
      overdue: 0,
      dueSoon: 0,
      totalOpen: 0,
      rows: [],
      handlerSummary: [],
    });
    state.viewerKey = "123:admin:native:all";
    await render();
    expect(button("Overdue").textContent).toContain("0");
    expect(button("Due soon").textContent).toContain("0");
    expect(button("Open callbacks").textContent).toContain("0");
    expect(el.textContent).not.toMatch(
      /Next callbacks|No open callbacks in your|Your callbacks/
    );
    expect(reminders()).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it("features the canonical own-handler feed, including merged source identities, rather than team workload", async () => {
    state.data = queue({
      scope: {
        kind: "handler",
        handlerId: 17,
        handlerName: "Merged Handler",
        sourceHandlerIds: [7, 17],
      },
      rows: [
        row({
          callerName: "Own scope caller",
          handlerId: 17,
          sourceHandlerIds: [7, 17],
        }),
      ],
      handlerSummary: administrativeQueue().handlerSummary,
    });
    await render();
    expect(el.textContent).toContain("Your callbacks come first");
    expect(el.textContent).toContain("Next callbacks");
    expect(el.textContent).toContain("Own scope caller");
    expect(el.textContent).toContain("You have 31 open callbacks");
    expect(el.querySelectorAll("li")).toHaveLength(1);
    expect(el.querySelector("details")).toBeNull();
    expect(el.querySelector(".callback-priority__count--open")).toBeNull();
    expect(button("Work my callback queue")).toBeDefined();
    expect(el.querySelector('a[href="/intake/41"]')).not.toBeNull();
  });

  it("switches from admin overview to selected-handler preview and native own scope without old personal or team UI", async () => {
    const get = vi.spyOn(Storage.prototype, "getItem");
    const set = vi.spyOn(Storage.prototype, "setItem");
    state.data = administrativeQueue();
    state.viewerKey = "123:admin:native:all";
    await render();
    state.data = queue({
      scope: {
        kind: "handler",
        handlerId: 8,
        handlerName: "Handler Eight",
        sourceHandlerIds: [8],
      },
      rows: [
        row({
          callerName: "Preview scope caller",
          handlerId: 8,
          sourceHandlerIds: [8],
        }),
      ],
    });
    state.preview = true;
    state.viewerKey = "123:admin:preview:8";
    await render();
    expect(el.querySelector("h2")?.textContent).toBe("Handler Eight callbacks");
    expect(el.textContent).toContain("Next callbacks");
    expect(el.textContent).toContain("Preview scope caller");
    expect(button("View handler callback queue")).toBeDefined();
    expect(el.textContent).not.toMatch(
      /Claims team callbacks|Your callbacks|Handler Seven/
    );
    expect(el.querySelector("details")).toBeNull();
    expect(
      el.querySelector<HTMLButtonElement>(
        '[aria-label="Call back Preview scope caller"]'
      )?.disabled
    ).toBe(true);
    expect(el.querySelector('a[href*="openCallback"]')).toBeNull();
    expect(reminders()).toBeNull();
    expect(get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    state.data = queue();
    state.preview = false;
    state.viewerKey = "124:handler:native:7";
    await render();
    expect(el.textContent).toContain("Your callbacks come first");
    expect(el.textContent).not.toContain("Preview scope caller");
    expect(reminders()?.textContent).toContain("Daily callback check-in");
  });

  it("uses a compact count strip, smaller primary controls, and side-by-side row actions", async () => {
    const style = document.createElement("style");
    style.textContent = compactStyles;
    document.head.append(style);
    try {
      await render();
      expect(
        el
          .querySelector("section")
          ?.classList.contains("callback-priority--compact")
      ).toBe(true);
      expect(getComputedStyle(button("Overdue")).padding).toBe("8px 10px");
      expect(getComputedStyle(button("Overdue")).display).toBe("grid");
      expect(
        getComputedStyle(button("Overdue").querySelector("strong")!).fontSize
      ).toBe("24px");
      expect(getComputedStyle(button("Work my callback queue")).minHeight).toBe(
        "32px"
      );
      expect(
        getComputedStyle(el.querySelector(".callback-priority__actions")!)
          .display
      ).toBe("grid");
      expect(getComputedStyle(reminders()!).padding).toBe("8px 10px");
    } finally {
      style.remove();
    }
  });

  it.each(["loading", "unknown", "signed-out", "error", "missing-profile"])(
    "does not fabricate personal/admin counts or permit queue actions when %s",
    async unavailable => {
      state.viewerKey =
        unavailable === "signed-out"
          ? "signed-out::native:unlinked"
          : "123:admin:native:all";
      state.data =
        unavailable === "error" || unavailable === "missing-profile"
          ? administrativeQueue()
          : undefined;
      state.loading = unavailable === "loading";
      state.error = unavailable === "error";
      state.missingProfile = unavailable === "missing-profile";
      await render();
      expect(el.querySelector(".callback-priority__counts")).toBeNull();
      expect(el.querySelector("details")).toBeNull();
      expect(el.querySelectorAll("li, a")).toHaveLength(0);
      expect(reminders()).toBeNull();
      expect(el.textContent).not.toMatch(
        /Your callbacks come first|Next callbacks|No open callbacks|Handler Seven/
      );
      expect(button("View full callback queue")).toBeUndefined();
      expect(f.select).not.toHaveBeenCalled();
      expect(f.call).not.toHaveBeenCalled();
      expect(localStorage.length).toBe(0);
    }
  );
});
