// @vitest-environment happy-dom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaimsDeskRecord, ClaimsDeskSnapshot } from "@shared/claimsDeskMetrics";

type MutationCallbacks = {
  onSuccess: () => Promise<void>;
  onError: (error: Error) => void;
};
type RosterEntry = { id: number; name: string; role: "handler" | "processor"; active: boolean };
const mocks = vi.hoisted(() => ({
  user: { id: 101, role: "admin", handlerProfileId: null } as { id: number; role: string; handlerProfileId: number | null } | null,
  isImpersonating: false,
  impersonating: null as { id: number; name: string; email: string } | null,
  roster: [] as RosterEntry[],
  loading: false,
  fetching: false,
  directoryError: null as Error | null,
  pending: false,
  directoryHook: vi.fn(),
  mutationHook: vi.fn(),
  utilsHook: vi.fn(),
  mutate: vi.fn(),
  refetch: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  invalidateList: vi.fn(),
  invalidateGet: vi.fn(),
  invalidateCallbacks: vi.fn(),
  invalidateHistory: vi.fn(),
  invalidateFocus: vi.fn(),
  invalidateSnapshot: vi.fn(),
}));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({ isImpersonating: mocks.isImpersonating, impersonating: mocks.impersonating }),
}));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock("@/lib/trpc", () => ({ trpc: {
  useUtils: mocks.utilsHook,
  handlers: { list: { useQuery: mocks.directoryHook } },
  intake: { update: { useMutation: mocks.mutationHook } },
} }));
// Deliberately retain the real portaled Radix Dialog, buttons and records table.
import ReassignIntakeButton from "./ReassignIntakeButton";
import ClaimsDeskRecordsTable from "./ClaimsDeskRecordsTable";

type Props = React.ComponentProps<typeof ReassignIntakeButton>;
const baseProps: Props = { intakeId: 405, handlerId: 11, handlerName: "Synthetic Current Handler", voicemail: true };
const invalidations = [mocks.invalidateList, mocks.invalidateGet, mocks.invalidateCallbacks, mocks.invalidateHistory, mocks.invalidateFocus, mocks.invalidateSnapshot];
let root: Root;
let container: HTMLDivElement;
let submissions: MutationCallbacks[];
async function render(props: Partial<Props> = {}) {
  await act(async () => root.render(React.createElement(ReassignIntakeButton, { ...baseProps, ...props })));
}
function dialog() { return document.querySelector<HTMLElement>('[role="dialog"]'); }
function trigger() { return container.querySelector<HTMLButtonElement>('button[aria-label^="Reassign "]')!; }
function button(text: string) {
  const found = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(el => el.textContent?.trim() === text);
  expect(found, `Expected button ${text}`).toBeDefined();
  return found!;
}
function select() { return dialog()!.querySelector<HTMLSelectElement>("select")!; }
function form() { return dialog()!.querySelector<HTMLFormElement>("form")!; }
async function click(element: HTMLElement) { await act(async () => { element.click(); }); }
async function open(props: Partial<Props> = {}) { await render(props); await click(trigger()); }
async function choose(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select(), value);
    select().dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function submit() {
  await act(async () => { form().dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
}
function expectNoRefresh() { for (const invalidate of invalidations) expect(invalidate).not.toHaveBeenCalled(); }
function expectNoFeedback() { expect(mocks.success).not.toHaveBeenCalled(); expect(mocks.error).not.toHaveBeenCalled(); }
async function fail(callbacks = submissions.at(-1)!, message = "Synthetic assignment rejected") {
  mocks.pending = false;
  await act(async () => callbacks.onError(new Error(message)));
}
async function succeed(callbacks = submissions.at(-1)!) {
  mocks.pending = false;
  await act(async () => { await callbacks.onSuccess(); });
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const value of Object.values(mocks)) if (vi.isMockFunction(value)) value.mockReset();
  mocks.user = { id: 101, role: "admin", handlerProfileId: null };
  mocks.isImpersonating = false;
  mocks.impersonating = null;
  mocks.loading = mocks.fetching = mocks.pending = false;
  mocks.directoryError = null;
  mocks.roster = [
    { id: 11, name: "Synthetic Current Handler", role: "handler", active: true },
    { id: 22, name: "Synthetic Target Handler", role: "handler", active: true },
    { id: 33, name: "Synthetic Target Processor", role: "processor", active: true },
    { id: 44, name: "Synthetic Inactive Handler", role: "handler", active: false },
    { id: 55, name: "Synthetic Inactive Processor", role: "processor", active: false },
  ];
  submissions = [];
  mocks.directoryHook.mockImplementation(() => ({ data: mocks.roster, isLoading: mocks.loading, isFetching: mocks.fetching, error: mocks.directoryError, refetch: mocks.refetch }));
  mocks.mutationHook.mockImplementation((_callbacks: MutationCallbacks) => ({ mutate: mocks.mutate, isPending: mocks.pending }));
  mocks.mutate.mockImplementation(() => { submissions.push(mocks.mutationHook.mock.calls.at(-1)![0]); });
  mocks.refetch.mockResolvedValue(undefined);
  for (const invalidate of invalidations) invalidate.mockResolvedValue(undefined);
  mocks.utilsHook.mockReturnValue({
    intake: { list: { invalidate: mocks.invalidateList }, get: { invalidate: mocks.invalidateGet } },
    callbacks: { all: { invalidate: mocks.invalidateCallbacks }, history: { invalidate: mocks.invalidateHistory } },
    claimsDesk: { focus: { invalidate: mocks.invalidateFocus }, snapshot: { invalidate: mocks.invalidateSnapshot } },
  });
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

describe("ReassignIntakeButton actual rendered assignment workflow", () => {
  it("shows a native-admin shortcut but does not initialize directory or mutation hooks until opened", async () => {
    await render();
    expect(trigger().getAttribute("aria-label")).toBe("Reassign voicemail 405");
    expect(trigger().disabled).toBe(false);
    expect(dialog()).toBeNull();
    expect(mocks.directoryHook).not.toHaveBeenCalled();
    expect(mocks.mutationHook).not.toHaveBeenCalled();
    expect(mocks.utilsHook).not.toHaveBeenCalled();
    await click(trigger());
    expect(dialog()?.getAttribute("data-slot")).toBe("dialog-content");
    expect(container.contains(dialog())).toBe(false); // The actual Dialog portal is used.
    expect(dialog()?.textContent).toContain("Reassign voicemail");
    expect(dialog()?.textContent).toContain("four-business-hour SLA stay unchanged");
    expect(mocks.directoryHook).toHaveBeenCalledWith(undefined, { staleTime: 0, refetchOnMount: "always" });
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("omits the action for ordinary/signed-out users and either preview signal independently", async () => {
    const scenarios = [
      { user: null, flag: false, preview: null },
      { user: { id: 102, role: "user", handlerProfileId: 11 }, flag: false, preview: null },
      { user: { id: 101, role: "admin", handlerProfileId: null }, flag: true, preview: null },
      { user: { id: 101, role: "admin", handlerProfileId: null }, flag: false, preview: { id: 11, name: "Synthetic Preview", email: "preview@example.test" } },
    ];
    for (const scenario of scenarios) {
      mocks.user = scenario.user;
      mocks.isImpersonating = scenario.flag;
      mocks.impersonating = scenario.preview;
      await render();
      expect(container.querySelector("button")).toBeNull();
      expect(dialog()).toBeNull();
    }
    expect(mocks.directoryHook).not.toHaveBeenCalled();
    expect(mocks.mutationHook).not.toHaveBeenCalled();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("rejects missing, fractional, nonfinite, nonpositive and unsafe record IDs before querying", async () => {
    for (const intakeId of [undefined, null, "405", 0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      await render({ intakeId: intakeId as number });
      expect(container.querySelector("button")).toBeNull();
    }
    expect(mocks.directoryHook).not.toHaveBeenCalled();
    expect(mocks.mutationHook).not.toHaveBeenCalled();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("offers canonical active handlers and processors, excluding inactive roster entries", async () => {
    await open({ voicemail: false });
    expect(dialog()?.textContent).toContain("Reassign record");
    expect(Array.from(select().options).map(option => [option.value, option.textContent])).toEqual([
      ["", "Select a handler…"], ["11", "Synthetic Current Handler"], ["22", "Synthetic Target Handler"], ["33", "Synthetic Target Processor"],
    ]);
    expect(Array.from(select().querySelectorAll("optgroup")).map(group => group.label)).toEqual(["Handlers", "Processors"]);
    expect(button("Save assignment").disabled).toBe(true);
  });

  it("blocks same-owner writes by recognized trimmed name before a stale ID, with ID fallback only for blank names", async () => {
    await open({ handlerId: 22, handlerName: "  synthetic CURRENT handler  " });
    await choose("11");
    expect(button("Save assignment").disabled).toBe(true);
    expect(dialog()?.textContent).toContain("already assigned to this handler");
    await submit();
    await choose("22");
    expect(button("Save assignment").disabled).toBe(false); // Stale ID must not override the recognized name.
    await click(button("Cancel"));
    await open({ handlerId: 22, handlerName: " " });
    await choose("22");
    expect(button("Save assignment").disabled).toBe(true);
    await submit();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("selection and cancel perform no writes, and reopening starts with no selected target", async () => {
    await open();
    await choose("22");
    expect(button("Save assignment").disabled).toBe(false);
    expect(mocks.mutate).not.toHaveBeenCalled();
    await click(button("Cancel"));
    expect(dialog()).toBeNull();
    expectNoRefresh();
    await click(trigger());
    expect(select().value).toBe("");
    expect(button("Save assignment").disabled).toBe(true);
    await click(button("Close"));
    expect(dialog()).toBeNull();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("submits exactly the assignment-only canonical ID/name payload, including processors", async () => {
    await open();
    await choose("33");
    await click(button("Save assignment"));
    expect(mocks.mutate.mock.calls).toEqual([[{ id: 405, handlerId: 33, handlerName: "Synthetic Target Processor" }]]);
    expectNoRefresh();
    expectNoFeedback();
  });

  it("locks immediate duplicate submits and pending edits, cancel, close, Escape and outside dismissal", async () => {
    await open();
    await choose("22");
    await act(async () => {
      const event = () => new Event("submit", { bubbles: true, cancelable: true });
      form().dispatchEvent(event());
      form().dispatchEvent(event()); // Before isPending can propagate, the synchronous fence still wins.
    });
    expect(mocks.mutate).toHaveBeenCalledOnce();
    mocks.pending = true;
    await render();
    expect(form().getAttribute("aria-busy")).toBe("true");
    expect(select().disabled).toBe(true);
    expect(button("Cancel").disabled).toBe(true);
    expect(button("Reassigning…").disabled).toBe(true);
    await click(button("Cancel"));
    await click(button("Close"));
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
    });
    await submit();
    expect(dialog()).not.toBeNull();
    expect(select().value).toBe("22");
    expect(mocks.mutate).toHaveBeenCalledOnce();
  });

  it("keeps the target and error visible on failure, allowing an explicit retry", async () => {
    await open();
    await choose("22");
    await submit();
    await fail();
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe("Synthetic assignment rejected");
    expect(select().value).toBe("22");
    expect(button("Save assignment").disabled).toBe(false);
    expectNoRefresh();
    expectNoFeedback();
    await submit();
    expect(mocks.mutate).toHaveBeenCalledTimes(2);
    expect(mocks.mutate.mock.calls[1]).toEqual(mocks.mutate.mock.calls[0]);
    expect(dialog()?.querySelector('[role="alert"]')).toBeNull();
  });

  it("blocks initial loading and in-flight directory refresh even when stale choices exist", async () => {
    mocks.loading = true;
    await open();
    expect(select().disabled).toBe(true);
    expect(select().options[0].textContent).toBe("Loading active handlers…");
    await choose("22"); // Force an event to ensure submit itself also rejects stale choices.
    await submit();
    expect(mocks.mutate).not.toHaveBeenCalled();
    mocks.loading = false;
    mocks.fetching = true;
    await render();
    expect(button("Save assignment").disabled).toBe(true);
    await submit();
    expect(mocks.mutate).not.toHaveBeenCalled();
    mocks.fetching = false;
    await render();
    expect(select().disabled).toBe(false);
    expect(button("Save assignment").disabled).toBe(false);
  });

  it("blocks an errored directory, exposes refetch and permits save only after recovery", async () => {
    await open();
    await choose("22");
    mocks.directoryError = new Error("Synthetic directory failure");
    await render();
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toContain("Active handlers could not load");
    expect(select().disabled).toBe(true);
    expect(button("Save assignment").disabled).toBe(true);
    await submit();
    await click(button("Try again"));
    expect(mocks.refetch).toHaveBeenCalledOnce();
    expect(mocks.mutate).not.toHaveBeenCalled();
    mocks.directoryError = null;
    mocks.fetching = true;
    await render();
    expect(button("Save assignment").disabled).toBe(true);
    mocks.fetching = false;
    await render();
    await submit();
    expect(mocks.mutate).toHaveBeenCalledOnce();
  });

  it("shows an empty active roster without allowing save, including when a selected handler disappears", async () => {
    await open();
    await choose("22");
    mocks.roster = mocks.roster.filter(handler => !handler.active);
    await render();
    expect(dialog()?.querySelector('[role="status"]')?.textContent).toBe("No active handlers are available.");
    expect(select().disabled).toBe(true);
    expect(button("Save assignment").disabled).toBe(true);
    await submit();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("invalidates all six scoped views on success and closes with the selected handler confirmation", async () => {
    await open();
    await choose("22");
    await submit();
    await succeed();
    expect(mocks.invalidateList.mock.calls).toEqual([[]]);
    expect(mocks.invalidateGet.mock.calls).toEqual([[{ id: 405 }]]);
    expect(mocks.invalidateCallbacks.mock.calls).toEqual([[]]);
    expect(mocks.invalidateHistory.mock.calls).toEqual([[{ intakeId: 405 }]]);
    expect(mocks.invalidateFocus.mock.calls).toEqual([[]]);
    expect(mocks.invalidateSnapshot.mock.calls).toEqual([[]]);
    expect(mocks.success).toHaveBeenCalledWith("Assigned to Synthetic Target Handler.");
    expect(mocks.error).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
    expect(mocks.mutate).toHaveBeenCalledOnce();
  });

  it("distinguishes a saved assignment from a refresh failure and still refreshes the other views", async () => {
    mocks.invalidateSnapshot.mockRejectedValueOnce(new Error("Synthetic cache refresh failure"));
    await open();
    await choose("33");
    await submit();
    await succeed();
    for (const invalidate of invalidations) expect(invalidate).toHaveBeenCalledOnce();
    expect(mocks.success).toHaveBeenCalledWith("Assigned to Synthetic Target Processor.");
    expect(mocks.error).toHaveBeenCalledWith("Assignment saved, but a view could not refresh. Reload to see the latest assignment.");
    expect(dialog()).toBeNull();
    expect(mocks.mutate).toHaveBeenCalledOnce();
  });

  it("fences old callbacks across account and native handler-profile scope changes", async () => {
    for (const nextUser of [{ id: 102, role: "admin", handlerProfileId: null }, { id: 102, role: "admin", handlerProfileId: 33 }]) {
      await open();
      await choose("22");
      await submit();
      const old = submissions.at(-1)!;
      mocks.user = nextUser;
      await render();
      expect(dialog()).toBeNull();
      await click(trigger());
      await choose("33");
      await succeed(old);
      await fail(old, "Stale account error");
      expect(select().value).toBe("33");
      expect(dialog()?.querySelector('[role="alert"]')).toBeNull();
      expectNoRefresh();
      expectNoFeedback();
      await click(button("Cancel"));
    }
  });

  it("fences pending callbacks when either preview signal becomes active", async () => {
    for (const signal of ["flag", "object"] as const) {
      await open();
      await choose("22");
      await submit();
      const old = submissions.at(-1)!;
      if (signal === "flag") mocks.isImpersonating = true;
      else mocks.impersonating = { id: 33, name: "Synthetic Preview", email: "preview@example.test" };
      await render();
      expect(dialog()).toBeNull();
      expect(container.querySelector("button")).toBeNull();
      await succeed(old);
      await fail(old);
      expectNoRefresh();
      expectNoFeedback();
      mocks.isImpersonating = false;
      mocks.impersonating = null;
    }
  });

  it("ignores both success and error callbacks after the component unmounts", async () => {
    await open();
    await choose("22");
    await submit();
    const old = submissions.at(-1)!;
    await act(async () => root.render(null));
    await succeed(old);
    await fail(old);
    expect(dialog()).toBeNull();
    expectNoRefresh();
    expectNoFeedback();
  });

  it("suppresses delayed refresh feedback after switching into preview during invalidation", async () => {
    const refresh = deferred();
    mocks.invalidateGet.mockReturnValueOnce(refresh.promise);
    mocks.invalidateSnapshot.mockRejectedValueOnce(new Error("Synthetic delayed refresh failure"));
    await open();
    await choose("22");
    await submit();
    let completion!: Promise<void>;
    await act(async () => { completion = submissions.at(-1)!.onSuccess(); });
    for (const invalidate of invalidations) expect(invalidate).toHaveBeenCalledOnce();
    expectNoFeedback();
    mocks.isImpersonating = true;
    await render();
    await act(async () => { refresh.resolve(); await completion; });
    expect(dialog()).toBeNull();
    expectNoFeedback();
  });
});

function recordsFixture(): ClaimsDeskSnapshot["records"] {
  const linked: ClaimsDeskRecord = {
    key: "synthetic-intake:405", intakeId: 405, callHistoryId: 501, aircallCallId: "synthetic-call-501",
    receivedAt: new Date("2026-12-07T15:00:00Z"), callerName: "Synthetic Caller", callerPhone: "+12025550100", callerOrg: null,
    category: "voicemail", summary: "Synthetic voicemail summary", handlerId: 11, handlerName: "Synthetic Current Handler", sourceHandlerIds: [11],
    status: "new", source: "voicemail", direction: "inbound", waitingBusinessMinutes: 30, callbackDueAt: null, callbackAt: null,
    slaState: "pending", localNoteState: "missing", snapsheetNoteState: "unavailable", assignment: "manual", callStatus: "voicemail",
  };
  return { rows: [linked, { ...linked, key: "synthetic-call:502", intakeId: null, callHistoryId: 502, aircallCallId: "synthetic-call-502", callerName: "Synthetic Unlinked Caller", source: "call_history", localNoteState: "unavailable", slaState: "not_applicable" }], total: 2, offset: 0, limit: 5, selection: "voicemails" };
}
async function renderTable(loading = false) {
  await act(async () => root.render(React.createElement(ClaimsDeskRecordsTable, { records: recordsFixture(), title: "Synthetic voicemail records", onPage: vi.fn(), loading })));
}
describe("shared ClaimsDeskRecordsTable real reassignment integration", () => {
  it("offers reassignment only for linked intake records, keeping unlinked call detail read-only", async () => {
    await renderTable();
    expect(container.querySelectorAll('button[aria-label^="Reassign "]')).toHaveLength(1);
    expect(container.querySelector('[data-record-key="synthetic-call:502"] button[aria-label^="Reassign "]')).toBeNull();
    await click(container.querySelector<HTMLButtonElement>('button[aria-label="Open call synthetic-call-502"]')!);
    expect(dialog()?.textContent).toContain("No linked intake");
    expect(dialog()?.querySelector("select")).toBeNull();
    expect(mocks.directoryHook).not.toHaveBeenCalled();
    expect(mocks.mutationHook).not.toHaveBeenCalled();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("disables linked-record reassignment while table data is loading and enables it once ready", async () => {
    await renderTable(true);
    expect(trigger().disabled).toBe(true);
    await click(trigger());
    expect(dialog()).toBeNull();
    expect(mocks.directoryHook).not.toHaveBeenCalled();
    await renderTable(false);
    expect(trigger().disabled).toBe(false);
    await click(trigger());
    expect(dialog()?.textContent).toContain("Reassign voicemail");
    expect(mocks.directoryHook).toHaveBeenCalled();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });
});
