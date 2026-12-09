// @vitest-environment happy-dom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaimsDeskRecord, ClaimsDeskSnapshot } from "@shared/claimsDeskMetrics";

type MutationResult = {
  success: true;
  intakeId: number;
  handlerId: number;
  handlerName: string;
  remainsInScope: boolean;
};
type MutationCallbacks = {
  onSuccess: (result: MutationResult) => Promise<void>;
  onError: (error: Error) => void;
};
type RosterEntry = { id: number; name: string; role: string | null; active: boolean; aircallUserId?: number };
const mocks = vi.hoisted(() => ({
  user: { id: 101, role: "admin", handlerProfileId: null } as { id: number; role: string; handlerProfileId: number | null; name?: string } | null,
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
  invalidateCohortCounts: vi.fn(),
  invalidateIntakeToReturnCount: vi.fn(),
}));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({ isImpersonating: mocks.isImpersonating, impersonating: mocks.impersonating }),
}));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock("@/lib/trpc", () => ({ trpc: {
  useUtils: mocks.utilsHook,
  handlers: { list: { useQuery: mocks.directoryHook } },
  intake: { reassign: { useMutation: mocks.mutationHook } },
} }));
// Deliberately retain the real portaled Radix Dialog, buttons and records table.
import ReassignIntakeButton from "./ReassignIntakeButton";
import ClaimsDeskRecordsTable from "./ClaimsDeskRecordsTable";

type Props = React.ComponentProps<typeof ReassignIntakeButton>;
const baseProps: Props = { intakeId: 405, handlerId: 11, handlerName: "Synthetic Current Handler", voicemail: true };
const invalidations = [mocks.invalidateList, mocks.invalidateGet, mocks.invalidateCallbacks, mocks.invalidateHistory, mocks.invalidateFocus, mocks.invalidateSnapshot, mocks.invalidateCohortCounts, mocks.invalidateIntakeToReturnCount];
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
function assignmentResult(overrides: Partial<MutationResult> = {}): MutationResult {
  return { success: true, intakeId: 405, handlerId: 22, handlerName: "Synthetic Target Handler", remainsInScope: true, ...overrides };
}
async function succeed(callbacks = submissions.at(-1)!, result = assignmentResult()) {
  mocks.pending = false;
  await act(async () => { await callbacks.onSuccess(result); });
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
    intake: { list: { invalidate: mocks.invalidateList }, get: { invalidate: mocks.invalidateGet }, cohortCounts: { invalidate: mocks.invalidateCohortCounts } },
    callbacks: { all: { invalidate: mocks.invalidateCallbacks }, history: { invalidate: mocks.invalidateHistory } },
    claimsDesk: { focus: { invalidate: mocks.invalidateFocus }, snapshot: { invalidate: mocks.invalidateSnapshot }, intakeToReturnCount: { invalidate: mocks.invalidateIntakeToReturnCount } },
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

  it("omits the action for signed-out users and inconsistent preview signals before querying", async () => {
    const scenarios = [
      { user: null, flag: false, preview: null },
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

  it("lets a linked actual handler reassign an owned source using roster identity, not the account display name", async () => {
    mocks.user = { id: 102, role: "user", handlerProfileId: 11, name: "Unrelated Account Display Name" };
    const onHandedOff = vi.fn();
    await render({ onHandedOff });
    expect(trigger()).not.toBeNull();
    expect(mocks.directoryHook).toHaveBeenCalledWith(undefined, { staleTime: 0 });
    expect(mocks.mutationHook).not.toHaveBeenCalled();
    await click(trigger());
    await choose("22");
    await submit();
    expect(mocks.mutate.mock.calls).toEqual([[{ id: 405, handlerId: 22, handlerName: "Synthetic Target Handler" }]]);
    await succeed(undefined, assignmentResult({ remainsInScope: false }));
    expect(onHandedOff.mock.calls).toEqual([["Synthetic Target Handler"]]);
    expect(mocks.success.mock.calls).toEqual([["Assigned to Synthetic Target Handler."]]);
    for (const invalidate of invalidations) expect(invalidate).toHaveBeenCalledOnce();
    expect(dialog()).toBeNull();
  });

  it("keeps even a valid linked admin selected-handler preview read-only", async () => {
    mocks.user = { id: 101, role: "admin", handlerProfileId: 11 };
    mocks.isImpersonating = true;
    mocks.impersonating = { id: 11, name: "Untrusted Preview Display Name", email: "preview@example.test" };
    await render();
    expect(trigger()).toBeNull();
    expect(dialog()).toBeNull();
    expect(mocks.directoryHook).not.toHaveBeenCalled();
    expect(mocks.mutationHook).not.toHaveBeenCalled();
    expect(mocks.mutate).not.toHaveBeenCalled();
    expectNoRefresh();
  });

  it("denies foreign recognized owners to both actual handlers and previews even with a stale own ID", async () => {
    for (const preview of [false, true]) {
      mocks.user = { id: 102, role: preview ? "admin" : "user", handlerProfileId: 11 };
      mocks.isImpersonating = preview;
      mocks.impersonating = preview ? { id: 11, name: "Synthetic Current Handler", email: "preview@example.test" } : null;
      await render({ handlerId: 11, handlerName: "  synthetic TARGET handler  " });
      expect(container.querySelector("button")).toBeNull();
      expect(dialog()).toBeNull();
    }
    expect(mocks.directoryHook).toHaveBeenCalled();
    expect(mocks.mutationHook).not.toHaveBeenCalled();
    expect(mocks.utilsHook).not.toHaveBeenCalled();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("denies unlinked, unresolved, inactive and errored roster identities without trusting display names", async () => {
    const activeRoster = mocks.roster;
    for (const scenario of [
      { profile: null, preview: false, roster: activeRoster, error: null },
      { profile: 999, preview: false, roster: activeRoster, error: null },
      { profile: 44, preview: false, roster: activeRoster, error: null },
      { profile: 11, preview: false, roster: [], error: null },
      { profile: 11, preview: false, roster: activeRoster, error: new Error("Cached roster is not authoritative") },
      { profile: 999, preview: true, roster: activeRoster, error: null },
      { profile: 44, preview: true, roster: activeRoster, error: null },
    ]) {
      mocks.user = { id: 102, role: scenario.preview ? "admin" : "user", handlerProfileId: scenario.profile, name: "Synthetic Current Handler" };
      mocks.isImpersonating = scenario.preview;
      mocks.impersonating = scenario.preview ? { id: scenario.profile!, name: "Synthetic Current Handler", email: "preview@example.test" } : null;
      mocks.roster = scenario.roster;
      mocks.directoryError = scenario.error;
      await render();
      expect(trigger()).toBeNull();
      expect(dialog()).toBeNull();
    }
    expect(mocks.mutationHook).not.toHaveBeenCalled();
    expect(mocks.utilsHook).not.toHaveBeenCalled();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("recognizes exact retained aliases as own before stale IDs and prevents alias same-owner writes", async () => {
    mocks.user = { id: 102, role: "user", handlerProfileId: 11 };
    for (const [rosterName, sourceAlias] of [
      ["Mary Joy Badua", "  MJ   Badua  "],
      ["Carlito Legarde Jr", "Carlito Legarde"],
      ["Giovanni Cabrera", "Geovanni Cabrera"],
    ]) {
      mocks.roster = mocks.roster.map(handler => handler.id === 11 ? { ...handler, name: rosterName } : handler);
      await open({ handlerId: 22, handlerName: sourceAlias });
      await choose("11");
      expect(button("Save assignment").disabled).toBe(true);
      expect(dialog()?.textContent).toContain("already assigned to this handler");
      await submit();
      await choose("22");
      expect(button("Save assignment").disabled).toBe(false);
      await click(button("Cancel"));
    }
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("does not infer ownership from fuzzy names or shared Aircall identifiers", async () => {
    mocks.user = { id: 102, role: "user", handlerProfileId: 11 };
    mocks.roster = mocks.roster.map(handler => ({ ...handler, name: handler.id === 11 ? "Mary Joy Badua" : handler.name, aircallUserId: 777 }));
    for (const source of [
      { handlerId: null, handlerName: "Mary Joy Badu" },
      { handlerId: null, handlerName: "Mary Joy" },
      { handlerId: 22, handlerName: "Synthetic Target Handler" },
    ]) {
      await render(source);
      expect(container.querySelector("button")).toBeNull();
    }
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

  it.each([11, 66, 77])("offers the complete active roster to ordinary linked handler %s, including newly provisioned free-text roles", async viewerId => {
    mocks.roster.push(
      { id: 66, name: "Synthetic New PD Handler", role: "PD/Appraisal", active: true },
      { id: 77, name: "Synthetic New Injury Handler", role: "Injury (PIP, UMBI, BI)", active: true },
      { id: 88, name: "Synthetic Legacy Handler", role: "Claim Handler", active: true },
      { id: 99, name: "Synthetic No Role Handler", role: null, active: true },
      { id: 100, name: "Synthetic Blank Role Handler", role: "", active: true },
      { id: 101, name: "Synthetic Legacy Processor", role: "Claim Processor", active: true },
      { id: 102, name: "Synthetic Retired PD Handler", role: "PD/Appraisal", active: false },
    );
    const viewer = mocks.roster.find(handler => handler.id === viewerId)!;
    mocks.user = { id: 103, role: "user", handlerProfileId: viewerId, name: "Synthetic Wrong Account Name" };
    await open({ handlerId: viewerId, handlerName: viewer.name });
    expect(Array.from(select().options).map(option => option.value).filter(Boolean).sort())
      .toEqual(mocks.roster.filter(handler => handler.active).map(handler => String(handler.id)).sort());
    const target = viewerId === 66 ? mocks.roster.find(handler => handler.id === 77)! : mocks.roster.find(handler => handler.id === 66)!;
    await choose(String(target.id));
    await submit();
    expect(mocks.mutate).toHaveBeenCalledWith({ id: 405, handlerId: target.id, handlerName: target.name });
  });

  it("shows ordinary-handler access loading and a retryable error instead of silently losing the action", async () => {
    mocks.user = { id: 102, role: "user", handlerProfileId: 11, name: "Synthetic Wrong Display Name" };
    mocks.loading = true;
    mocks.roster = [];
    await render();
    expect(container.querySelector<HTMLButtonElement>('button[aria-label="Loading assignment access"]')?.disabled).toBe(true);
    expect(trigger()).toBeNull();
    expect(mocks.mutationHook).not.toHaveBeenCalled();
    mocks.loading = false;
    mocks.directoryError = new Error("Synthetic initial directory failure");
    await render();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Assignment access could not load");
    expect(trigger()).toBeNull();
    await click(button("Try again"));
    expect(mocks.refetch).toHaveBeenCalledOnce();
    expect(mocks.mutate).not.toHaveBeenCalled();
    mocks.directoryError = null;
    mocks.roster = [
      { id: 11, name: "Synthetic Current Handler", role: "PD/Appraisal", active: true },
      { id: 22, name: "Synthetic Target Handler", role: "Injury (PIP, UMBI, BI)", active: true },
    ];
    await render();
    await click(trigger());
    await choose("22");
    await submit();
    expect(mocks.mutate).toHaveBeenCalledWith({ id: 405, handlerId: 22, handlerName: "Synthetic Target Handler" });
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

  it("invalidates all six scoped views on retained-scope success and uses the endpoint's canonical confirmation", async () => {
    const onHandedOff = vi.fn();
    await open({ onHandedOff });
    await choose("22");
    await submit();
    await succeed(undefined, assignmentResult({ handlerName: "Canonical Endpoint Handler" }));
    expect(mocks.invalidateList.mock.calls).toEqual([[]]);
    expect(mocks.invalidateGet.mock.calls).toEqual([[{ id: 405 }]]);
    expect(mocks.invalidateCallbacks.mock.calls).toEqual([[]]);
    expect(mocks.invalidateHistory.mock.calls).toEqual([[{ intakeId: 405 }]]);
    expect(mocks.invalidateFocus.mock.calls).toEqual([[]]);
    expect(mocks.invalidateSnapshot.mock.calls).toEqual([[]]);
    expect(mocks.success.mock.calls).toEqual([["Assigned to Canonical Endpoint Handler."]]);
    expect(onHandedOff).not.toHaveBeenCalled();
    expect(mocks.error).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
    expect(mocks.mutate).toHaveBeenCalledOnce();
  });

  it("acknowledges handoff before invalidation unmounts the former owned row", async () => {
    mocks.user = { id: 102, role: "user", handlerProfileId: 11 };
    const refresh = deferred();
    const onHandedOff = vi.fn();
    mocks.invalidateList.mockImplementationOnce(() => {
      expect(mocks.success.mock.calls).toEqual([["Assigned to Synthetic Target Handler."]]);
      expect(onHandedOff.mock.calls).toEqual([["Synthetic Target Handler"]]);
      root.render(null); // The refreshed own-only list removes the old owner's row.
      return refresh.promise;
    });
    mocks.invalidateSnapshot.mockRejectedValueOnce(new Error("Late refresh failure"));
    await open({ onHandedOff });
    await choose("22");
    await submit();
    let completion!: Promise<void>;
    await act(async () => { completion = submissions.at(-1)!.onSuccess(assignmentResult({ remainsInScope: false })); });
    expect(dialog()).toBeNull();
    for (const invalidate of invalidations) expect(invalidate).toHaveBeenCalledOnce();
    expect(mocks.success.mock.invocationCallOrder[0]).toBeLessThan(onHandedOff.mock.invocationCallOrder[0]);
    expect(onHandedOff.mock.invocationCallOrder[0]).toBeLessThan(mocks.invalidateList.mock.invocationCallOrder[0]);
    await act(async () => { refresh.resolve(); await completion; });
    expect(mocks.success).toHaveBeenCalledOnce();
    expect(onHandedOff).toHaveBeenCalledOnce();
    expect(mocks.error).not.toHaveBeenCalled();
  });

  it("distinguishes a saved assignment from a refresh failure and still refreshes the other views", async () => {
    mocks.invalidateSnapshot.mockRejectedValueOnce(new Error("Synthetic cache refresh failure"));
    await open();
    await choose("33");
    await submit();
    await succeed(undefined, assignmentResult({ handlerId: 33, handlerName: "Synthetic Target Processor" }));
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

  it("fences old owned dialogs after native identity changes and after source ownership is refreshed", async () => {
    for (const change of ["native-profile", "source-owner"] as const) {
      mocks.user = { id: 102, role: "user", handlerProfileId: 11 };
      const onHandedOff = vi.fn();
      await open({ onHandedOff });
      await choose("22");
      await submit();
      const old = submissions.at(-1)!;
      if (change === "native-profile") mocks.user.handlerProfileId = 33;
      const source = change === "source-owner" ? { handlerId: 22, handlerName: "Synthetic Target Handler" } : { handlerId: 33, handlerName: "Synthetic Target Processor" };
      await render({ ...source, onHandedOff });
      expect(dialog()).toBeNull();
      if (change === "source-owner") expect(container.querySelector("button")).toBeNull();
      else {
        await click(trigger());
        expect(select().value).toBe("");
        await choose("11");
      }
      await succeed(old, assignmentResult({ remainsInScope: false }));
      await fail(old, "Stale owned-scope error");
      expect(onHandedOff).not.toHaveBeenCalled();
      expectNoRefresh();
      expectNoFeedback();
      if (change !== "source-owner") {
        expect(select().value).toBe("11");
        expect(dialog()?.querySelector('[role="alert"]')).toBeNull();
        await click(button("Cancel"));
      }
    }
  });

  it("suppresses delayed refresh feedback after switching into preview during invalidation", async () => {
    const refresh = deferred();
    mocks.invalidateGet.mockReturnValueOnce(refresh.promise);
    mocks.invalidateSnapshot.mockRejectedValueOnce(new Error("Synthetic delayed refresh failure"));
    await open();
    await choose("22");
    await submit();
    let completion!: Promise<void>;
    await act(async () => { completion = submissions.at(-1)!.onSuccess(assignmentResult()); });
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
