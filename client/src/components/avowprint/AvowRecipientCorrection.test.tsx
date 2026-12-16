// @vitest-environment happy-dom
import React, { act, useCallback, useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AvowRequest, AvowSigner } from "@shared/avowprintNative";

// Rendered dialogs and history with fictional contacts. No network, database,
// provider, PDF or draft mutations are involved.
const mocks = vi.hoisted(() => ({ correct: vi.fn(), refresh: vi.fn(), notice: vi.fn(), busy: vi.fn(), focus: vi.fn(), void: vi.fn(), retry: vi.fn(), resend: vi.fn(), history: [] as AvowRequest[], fetching: false }));
vi.mock("@/lib/trpc", () => ({ trpc: { avowprintSigning: {
  correctRecipient: { useMutation: () => ({ mutateAsync: mocks.correct, isPending: false }) },
  requests: { useQuery: () => ({ data: mocks.history, refetch: mocks.refresh, isFetchedAfterMount: true, isLoading: false, isFetching: mocks.fetching, error: null }) },
  void: { useMutation: () => ({ mutateAsync: mocks.void, isPending: false }) },
  retryDelivery: { useMutation: () => ({ mutateAsync: mocks.retry, isPending: false }) },
  resendSigner: { useMutation: () => ({ mutateAsync: mocks.resend, isPending: false }) },
  setReminder: { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) },
  cancelReminder: { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) },
} } }));
import AvowRecipientCorrection, { restoreAvowHistoryFocus } from "./AvowRecipientCorrection";
import { AvowRequestHistory } from "./AvowSigningPanel";

const ID = "11111111-1111-4111-8111-111111111111";
const DOCUMENT_ID = "22222222-2222-4222-8222-222222222222";
const SIGNER = "synthetic-signer";
function recipient(patch: Partial<AvowSigner> = {}): AvowSigner {
  return { id: SIGNER, name: "Taylor Exampel", email: "taylor.typo@example.invalid", role: "signer", order: 1, authentication: "email", status: "invited", delivery: "accepted", correction: { allowed: true, invitationAttempts: 3 }, resend: { allowed: true, invitationAttempts: 3 }, ...patch };
}
function request(signer = recipient(), patch: Partial<AvowRequest> = {}): AvowRequest {
  return { id: ID, documentId: DOCUMENT_ID, avowId: "AVOW-SYNTHETIC", title: "Fictional request", claimNumber: null, versionId: DOCUMENT_ID, versionNumber: 1, sourceSha256: "a".repeat(64), status: "active", routing: "sequential", recipients: [signer], fields: [], events: [], createdAt: 1, expiresAt: 9999999999999, trust: "self-issued", nextRecipientIds: [SIGNER], ...patch };
}
function result(patch: Partial<AvowSigner> = {}) { return request(recipient({ name: "Taylor Example", email: "taylor@example.invalid", correction: { allowed: true, invitationAttempts: 4 }, ...patch })); }
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (error: Error) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
let root: Root;
let container: HTMLDivElement;
let current: AvowRequest;
let disabled = false;
let mounted = true;
function buttons() { return Array.from(document.querySelectorAll<HTMLButtonElement>("button")); }
function button(text: string) { return buttons().find(item => item.textContent === text)!; }
function dialog() { return document.querySelector<HTMLElement>('[role="dialog"]'); }
function input(label: string) { return Array.from(document.querySelectorAll<HTMLLabelElement>("label")).find(item => item.textContent?.startsWith(label))!.querySelector<HTMLInputElement>("input")!; }
async function click(text: string) { await act(async () => { button(text).click(); }); }
async function change(label: string, value: string) {
  await act(async () => { const item = input(label); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(item, value); item.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function confirm() { await act(async () => input("This is the same intended signer").click()); }
function Harness() {
  const [busy, setBusy] = useState(false);
  const refresh = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const pendingFocus = useRef<{ trigger: HTMLButtonElement | null } | null>(null);
  const busyRef = useRef(busy); busyRef.current = busy;
  const restore = useCallback((trigger: HTMLButtonElement | null) => {
    mocks.focus(trigger);
    if (busyRef.current) pendingFocus.current = { trigger };
    else restoreAvowHistoryFocus(trigger, refresh.current, heading.current);
  }, []);
  const busyChange = useCallback((next: boolean) => { mocks.busy(next); setBusy(next); }, []);
  // The actual history owner uses the same post-cleanup focus ordering.
  useEffect(() => { if (!busy && pendingFocus.current) { restoreAvowHistoryFocus(pendingFocus.current.trigger, refresh.current, heading.current); pendingFocus.current = null; } });
  return <><h3 ref={heading} tabIndex={-1}>Signing requests</h3><button ref={refresh} disabled={busy}>Refresh</button><AvowRecipientCorrection request={current} recipient={current.recipients[0]} disabled={disabled || busy} onBusyChange={busyChange} onRefresh={mocks.refresh} onNotice={mocks.notice} onRestoreFocus={restore} /></>;
}
async function render(history = false) { await act(async () => root.render(history ? <AvowRequestHistory documentId={DOCUMENT_ID} enabled /> : <Harness />)); }
async function ready() { await click("Correct recipient"); await change("Corrected full name", "  Taylor Example  "); await change("Corrected email", "  taylor@example.invalid  "); await confirm(); }
async function escape() { await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))); }
async function settle() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); }); }
beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  for (const key of ["correct", "refresh", "notice", "busy", "focus", "void", "retry", "resend"] as const) mocks[key].mockReset();
  current = request(); disabled = false; mounted = true; mocks.fetching = false; mocks.history = [current];
  mocks.correct.mockResolvedValue(result()); mocks.refresh.mockResolvedValue({ error: null });
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { if (mounted) await act(async () => root.unmount()); container.remove(); });

describe("recipient correction rendered review", () => {
  it("prefills without side effects, starts unchecked, focuses Cancel, explains scope, and requires a change plus confirmation", async () => {
    await render(); expect(mocks.correct).not.toHaveBeenCalled(); await click("Correct recipient");
    expect(input("Corrected full name").value).toBe("Taylor Exampel"); expect(input("Corrected email").value).toBe("taylor.typo@example.invalid");
    expect(input("This is the same intended signer").checked).toBe(false); expect(document.activeElement).toBe(button("Cancel"));
    expect(button("Save recipient correction").disabled).toBe(true);
    const copy = dialog()!.textContent!;
    for (const text of ["sent request only", "next draft", "frozen PDF", "prior signatures", "old signing link stops working", "new link", "emailed later", "already-signed", "different person", "printed document", "fresh version"]) expect(copy).toContain(text);
    await confirm(); expect(button("Save recipient correction").disabled).toBe(true);
    await change("Corrected email", "taylor@example.invalid"); expect(button("Save recipient correction").disabled).toBe(false);
    await confirm(); expect(button("Save recipient correction").disabled).toBe(true);
  });

  it("shows exact trimmed old → new contact review and submits only the strict baseline payload", async () => {
    await render(); await ready();
    const review = document.querySelector('[aria-label="Contact correction review"]')!.textContent!;
    expect(review).toContain("Taylor Exampel → Taylor Example"); expect(review).toContain("taylor.typo@example.invalid → taylor@example.invalid");
    await click("Save recipient correction");
    expect(mocks.correct).toHaveBeenCalledOnce();
    expect(mocks.correct).toHaveBeenCalledWith({ id: ID, recipientId: SIGNER, expectedName: "Taylor Exampel", expectedEmail: "taylor.typo@example.invalid", invitationAttempts: 3, name: "Taylor Example", email: "taylor@example.invalid", confirmSamePerson: true });
    expect(mocks.refresh).toHaveBeenCalledOnce(); expect(dialog()).toBeNull();
    expect(mocks.notice).toHaveBeenCalledWith(expect.stringContaining("accepted by Gmail; inbox delivery is not confirmed"));
    expect(mocks.notice).toHaveBeenCalledWith(expect.stringContaining("next draft's recipient fields were not changed"));
  });

  it("cancels without mutation, restores trigger focus, and starts a reopened dialog unchecked", async () => {
    await render(); const trigger = button("Correct recipient"); await ready(); await click("Cancel"); await settle();
    expect(dialog()).toBeNull(); expect(mocks.correct).not.toHaveBeenCalled(); expect(document.activeElement).toBe(trigger);
    await click("Correct recipient"); expect(input("This is the same intended signer").checked).toBe(false); expect(input("Corrected full name").value).toBe("Taylor Exampel");
    await escape(); expect(dialog()).toBeNull();
  });

  it.each(["", "   ", "a".repeat(257), "Synthetic\u0000name", "Synthetic\u007fname", "Synthetic\u0085name"])("blocks invalid name %j", async name => {
    await render(); await ready(); await change("Corrected full name", name);
    expect(button("Save recipient correction").disabled).toBe(true); expect(input("Corrected full name").getAttribute("aria-invalid")).toBe("true");
    await click("Save recipient correction"); expect(mocks.correct).not.toHaveBeenCalled();
  });

  it.each(["", "plain", "person@", "@example.invalid", "two@@example.invalid", "person@example..invalid", ".person@example.invalid", "person..name@example.invalid", "person@example", "person name@example.invalid", "person\u0000@example.invalid", "a".repeat(310) + "@example.invalid"])("blocks invalid email %j", async email => {
    await render(); await ready(); await change("Corrected email", email);
    expect(button("Save recipient correction").disabled).toBe(true); expect(input("Corrected email").getAttribute("aria-invalid")).toBe("true"); expect(mocks.correct).not.toHaveBeenCalled();
  });

  it.each(["o'neil+claim@example.invalid", "first.last@sub.example.invalid"])("accepts valid email %s without an ad hoc address parser", async email => {
    await render(); await ready(); await change("Corrected email", email); expect(button("Save recipient correction").disabled).toBe(false);
  });

  it("allows a 256-character name and name-only corrections", async () => {
    await render(); await click("Correct recipient"); await change("Corrected full name", "a".repeat(256)); await confirm();
    expect(button("Save recipient correction").disabled).toBe(false); await click("Save recipient correction");
    expect(mocks.correct.mock.calls[0][0]).toMatchObject({ name: "a".repeat(256), email: "taylor.typo@example.invalid" });
  });

  it.each(["missing", "blocked", "disabled"])("disables correction for %s capability with a reason when available", async mode => {
    if (mode === "missing") current.recipients[0].correction = undefined;
    if (mode === "blocked") current.recipients[0].correction = { allowed: false, invitationAttempts: 3, reason: "Invitation acceptance is uncertain." };
    if (mode === "disabled") disabled = true;
    await render(); expect(button("Correct recipient").disabled).toBe(true); await click("Correct recipient"); expect(dialog()).toBeNull(); expect(mocks.correct).not.toHaveBeenCalled();
    if (mode === "blocked") expect(container.textContent).toContain("Invitation acceptance is uncertain.");
    if (mode === "missing") expect(container.textContent).toContain("Recipient correction is unavailable");
  });
  it.each(["waiting", "invited"] as const)("does not trust an allowed correction flag for stale %s status with retained signedAt", async status => {
    current = request(recipient({ status, signedAt: 0, correction: { allowed: true, invitationAttempts: status === "waiting" ? 0 : 3 } }));
    const before = structuredClone(current);
    await render();
    expect(button("Correct recipient").disabled).toBe(true);
    await click("Correct recipient");
    expect(dialog()).toBeNull();
    expect(mocks.correct).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(current).toEqual(before);
  });
});

describe("recipient correction concurrency and cleanup", () => {
  it("singleflights same-tick form submits, blocks every dismissal and all fields through mutation AND refresh cleanup", async () => {
    const mutation = deferred<AvowRequest>(); const refresh = deferred<unknown>(); mocks.correct.mockReturnValueOnce(mutation.promise); mocks.refresh.mockReturnValueOnce(refresh.promise);
    await render(); await ready();
    await act(async () => { const form = dialog()!.querySelector("form")!; form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(mocks.correct).toHaveBeenCalledOnce(); expect(mocks.busy).toHaveBeenLastCalledWith(true);
    expect(input("Corrected full name").disabled).toBe(true); expect(input("Corrected email").disabled).toBe(true); expect(input("This is the same intended signer").disabled).toBe(true);
    expect(button("Cancel").disabled).toBe(true); expect(button("Refresh").disabled).toBe(true); expect(button("Close")).toBeUndefined();
    await escape(); await click("Cancel"); expect(dialog()).not.toBeNull();
    await act(async () => { document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })); }); expect(dialog()).not.toBeNull();
    await act(async () => mutation.resolve(result()));
    expect(mocks.refresh).toHaveBeenCalledOnce(); expect(button("Cancel").disabled).toBe(true); expect(button("Refresh").disabled).toBe(true); expect(mocks.focus).not.toHaveBeenCalled();
    await act(async () => refresh.resolve({ error: null })); await settle();
    expect(dialog()).toBeNull(); expect(mocks.busy.mock.calls.map(call => call[0])).toEqual([true, false]); expect(document.activeElement).toBe(button("Refresh"));
  });

  it("preserves values, checkbox and error on failure and allows a deliberate retry", async () => {
    mocks.correct.mockRejectedValueOnce(new Error("Synthetic conflict. Verify this contact before retrying."));
    await render(); await ready(); await click("Save recipient correction");
    expect(dialog()!.textContent).toContain("Synthetic conflict"); expect(input("Corrected full name").value).toBe("  Taylor Example  "); expect(input("Corrected email").value).toBe("taylor@example.invalid"); expect(input("This is the same intended signer").checked).toBe(true);
    expect(mocks.refresh).not.toHaveBeenCalled(); expect(button("Retry recipient correction").disabled).toBe(false); expect(button("Cancel").disabled).toBe(false);
    await click("Retry recipient correction"); expect(mocks.correct).toHaveBeenCalledTimes(2); expect(dialog()).toBeNull();
  });

  it.each(["reject", "resolved-error"])("never retries a successful mutation after %s history refresh failure", async mode => {
    if (mode === "reject") mocks.refresh.mockRejectedValueOnce(new Error("Synthetic history failure"));
    else mocks.refresh.mockResolvedValueOnce({ error: new Error("Synthetic history failure") });
    await render(); await ready(); await click("Save recipient correction");
    expect(dialog()).toBeNull(); expect(button("Correct recipient").disabled).toBe(true); expect(button("Refresh").disabled).toBe(false);
    expect(mocks.notice).toHaveBeenLastCalledWith(expect.stringContaining("The correction was saved; use Refresh"));
    await click("Correct recipient"); expect(dialog()).toBeNull(); expect(mocks.correct).toHaveBeenCalledOnce();
  });

  it.each(["name", "email", "attempts", "capability", "away-and-back", "request-id", "recipient-id", "signed-time"])("fences refreshed %s while preserving edited inputs and the original review", async mode => {
    await render(); await ready();
    const original = structuredClone(current);
    if (mode === "name") current.recipients[0].name = "Other saved spelling";
    if (mode === "email") current.recipients[0].email = "other.saved@example.invalid";
    if (mode === "attempts") current.recipients[0].correction!.invitationAttempts++;
    if (mode === "capability" || mode === "away-and-back") current.recipients[0].correction!.allowed = false;
    if (mode === "request-id") current.id = DOCUMENT_ID;
    if (mode === "recipient-id") current.recipients[0].id = "different-signer";
    if (mode === "signed-time") current.recipients[0].signedAt = 5;
    await render();
    if (mode === "away-and-back") { current = original; await render(); }
    expect(button("Save recipient correction").disabled).toBe(true); expect(dialog()!.textContent).toContain("Cancel and refresh signing history");
    expect(input("Corrected email").value).toBe("taylor@example.invalid"); expect(document.querySelector('[aria-label="Contact correction review"]')!.textContent).toContain("Taylor Exampel → Taylor Example");
    await click("Save recipient correction"); expect(mocks.correct).not.toHaveBeenCalled();
  });

  it("does not invalidate a reviewed baseline for an unrelated refresh, but reopens on the current contact after cancel", async () => {
    await render(); await ready(); current = { ...current, events: [{ id: "unrelated", type: "viewed", description: "Synthetic event", occurredAt: 4 }] }; await render();
    expect(button("Save recipient correction").disabled).toBe(false);
    current.recipients[0].name = "New baseline"; current.recipients[0].correction!.invitationAttempts = 9; await render(); await click("Cancel"); await click("Correct recipient");
    expect(input("Corrected full name").value).toBe("New baseline"); await change("Corrected email", "taylor@example.invalid"); await confirm(); await click("Save recipient correction");
    expect(mocks.correct.mock.calls[0][0]).toMatchObject({ expectedName: "New baseline", invitationAttempts: 9 });
  });

  it.each(["success", "failure"])("ignores late mutation %s after unmount and releases its owner lock", async mode => {
    const mutation = deferred<AvowRequest>(); mocks.correct.mockReturnValueOnce(mutation.promise); await render(); await ready(); await click("Save recipient correction");
    await act(async () => root.unmount()); mounted = false; expect(mocks.busy).toHaveBeenLastCalledWith(true); mocks.notice.mockClear(); mocks.focus.mockClear();
    await act(async () => { if (mode === "success") mutation.resolve(result()); else mutation.reject(new Error("Late failure")); });
    expect(mocks.notice).not.toHaveBeenCalled(); expect(mocks.refresh).not.toHaveBeenCalled(); expect(mocks.focus).not.toHaveBeenCalled(); expect(mocks.busy).toHaveBeenLastCalledWith(false);
  });

  it("ignores late refresh failure after unmount without changing another history owner's notice", async () => {
    const refresh = deferred<unknown>(); mocks.refresh.mockReturnValueOnce(refresh.promise); await render(); await ready(); await click("Save recipient correction");
    expect(mocks.notice).toHaveBeenCalledOnce(); await act(async () => root.unmount()); mounted = false; mocks.notice.mockClear();
    await act(async () => refresh.reject(new Error("Late refresh failure"))); expect(mocks.notice).not.toHaveBeenCalled();
  });

  it.each(["accepted", "failed", "pending", "waiting"])("reports honest %s invitation state from the returned recipient", async state => {
    mocks.correct.mockResolvedValueOnce(result(state === "waiting" ? { status: "waiting", delivery: undefined } : { delivery: state as "accepted" | "failed" | "pending", deliveryError: state === "accepted" ? undefined : "Synthetic provider detail." }));
    await render(); await ready(); await click("Save recipient correction"); const text = mocks.notice.mock.calls[0][0] as string;
    if (state === "accepted") expect(text).toContain("inbox delivery is not confirmed");
    if (state === "failed") expect(text).toContain("invitation email failed. Synthetic provider detail");
    if (state === "pending") expect(text).toContain("pending or unconfirmed. Synthetic provider detail");
    if (state === "waiting") { expect(text).toContain("no invitation was sent now"); expect(text).not.toContain("accepted by Gmail"); }
    expect(text).not.toContain("delivered to");
  });
});

describe("request history correction integration", () => {
  it("mounts correction only for unsigned active signers and retains disabled capability reasons", async () => {
    current.recipients.push(recipient({ id: "later", name: "Later signer", status: "waiting", correction: { allowed: true, invitationAttempts: 0 } }), recipient({ id: "signed", name: "Signed signer", status: "signed" }), recipient({ id: "copy", name: "Copy recipient", role: "cc", status: "cc" }), recipient({ id: "blocked", name: "Blocked signer", correction: { allowed: false, invitationAttempts: 4, reason: "Invitation acceptance is uncertain." } }));
    mocks.history = [current, request(recipient({ id: "voided", name: "Voided signer" }), { id: "old-request", status: "voided" })];
    await render(true); const triggers = buttons().filter(item => item.textContent === "Correct recipient"); expect(triggers).toHaveLength(3); expect(triggers[2].disabled).toBe(true); expect(container.textContent).toContain("Invitation acceptance is uncertain.");
    expect(buttons().find(item => item.getAttribute("aria-label") === "Correct recipient Signed signer")).toBeUndefined(); expect(mocks.correct).not.toHaveBeenCalled();
  });

  it("locks all history mutations and Refresh through cleanup and falls back to enabled Refresh after correction", async () => {
    const mutation = deferred<AvowRequest>(); const refresh = deferred<unknown>(); mocks.correct.mockReturnValueOnce(mutation.promise); mocks.refresh.mockReturnValueOnce(refresh.promise);
    await render(true); await ready(); await click("Save recipient correction");
    for (const label of ["Refresh", "Resend signing link", "Retry failed delivery", "Void request", "Correct recipient"]) expect(button(label).disabled).toBe(true);
    await act(async () => mutation.resolve(result()));
    for (const label of ["Refresh", "Retry failed delivery", "Void request"]) expect(button(label).disabled).toBe(true);
    expect(mocks.void).not.toHaveBeenCalled(); expect(mocks.retry).not.toHaveBeenCalled(); expect(mocks.resend).not.toHaveBeenCalled();
    await act(async () => refresh.resolve({ error: null })); await settle();
    expect(button("Refresh").disabled).toBe(false); expect(document.activeElement).toBe(button("Refresh")); expect(mocks.correct).toHaveBeenCalledOnce();
  });

  it("falls back to heading if trigger and Refresh are unavailable after cleanup", async () => {
    const refresh = deferred<unknown>(); mocks.refresh.mockReturnValueOnce(refresh.promise); await render(true); await ready(); await click("Save recipient correction");
    mocks.fetching = true; await render(true); await act(async () => refresh.resolve({ error: null })); await settle();
    expect(button("Refresh").disabled).toBe(true); expect(document.activeElement?.textContent).toBe("Signing requests");
  });

  it("restores Cancel focus directly to an enabled correction trigger", async () => {
    await render(true); const trigger = button("Correct recipient"); await click("Correct recipient"); await click("Cancel"); await settle(); expect(document.activeElement).toBe(trigger);
  });

  it("restores a refreshed enabled correction trigger only after cleanup", async () => {
    const refresh = deferred<unknown>(); mocks.refresh.mockReturnValueOnce(refresh.promise);
    await render(true); const trigger = button("Correct recipient"); await ready(); await click("Save recipient correction");
    mocks.history = [result()]; await render(true); expect(trigger.disabled).toBe(true); expect(dialog()).not.toBeNull();
    await act(async () => refresh.resolve({ error: null })); await settle();
    expect(trigger.disabled).toBe(false); expect(document.activeElement).toBe(trigger);
  });

  it("restores Refresh after cleanup removes a signer that became signed", async () => {
    const refresh = deferred<unknown>(); mocks.refresh.mockReturnValueOnce(refresh.promise);
    await render(true); await ready(); await click("Save recipient correction");
    mocks.history = [result({ status: "signed", signedAt: 5 })]; await render(true); await settle();
    expect(button("Correct recipient")).toBeUndefined(); expect(button("Refresh").disabled).toBe(true); expect(document.activeElement).not.toBe(button("Refresh"));
    await act(async () => refresh.resolve({ error: null })); await settle(); expect(mocks.correct).toHaveBeenCalledOnce(); expect(button("Refresh").disabled).toBe(false); expect(document.activeElement).toBe(button("Refresh"));
  });

  it("shares a detached-trigger fallback with resend", () => {
    const trigger = document.createElement("button"); const refresh = document.createElement("button"); const heading = document.createElement("h3"); heading.tabIndex = -1; container.append(refresh, heading);
    restoreAvowHistoryFocus(trigger, refresh, heading); expect(document.activeElement).toBe(refresh);
    refresh.disabled = true; restoreAvowHistoryFocus(trigger, refresh, heading); expect(document.activeElement).toBe(heading);
  });
});
