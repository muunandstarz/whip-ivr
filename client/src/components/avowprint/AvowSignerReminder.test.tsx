// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AvowRequest, AvowSigner } from "@shared/avowprintNative";
const mocks = vi.hoisted(() => ({ set: vi.fn(), cancel: vi.fn(), busy: vi.fn(), refresh: vi.fn(), notice: vi.fn(), focus: vi.fn() }));
vi.mock("@/lib/trpc", () => ({ trpc: { avowprintSigning: { setReminder: { useMutation: () => ({ mutateAsync: mocks.set, isPending: false }) }, cancelReminder: { useMutation: () => ({ mutateAsync: mocks.cancel, isPending: false }) } } } }));
import { AvowSignerReminder } from "./AvowSignerReminder";
const ID = "11111111-1111-4111-8111-111111111111";
const NOW = 1800000000000;
function signer(patch: Partial<AvowSigner> = {}): AvowSigner { return { id: "synthetic-signer", name: "Synthetic Signer", email: "signer@example.invalid", role: "signer", order: 1, authentication: "email", status: "invited", delivery: "accepted", resend: { allowed: true, invitationAttempts: 4 }, ...patch }; }
function request(recipient: AvowSigner, patch: Partial<AvowRequest> = {}): AvowRequest { return { id: ID, documentId: ID, avowId: "AVOW-SYNTHETIC", title: "Synthetic packet", claimNumber: null, versionId: ID, versionNumber: 1, sourceSha256: "a".repeat(64), status: "active", routing: "parallel", recipients: [recipient], fields: [], events: [], createdAt: NOW - 10000, expiresAt: NOW + 30000000000, nextRecipientIds: [recipient.id], trust: "self-issued", ...patch }; }
let root: Root, host: HTMLDivElement;
beforeEach(() => { vi.clearAllMocks(); vi.spyOn(Date, "now").mockReturnValue(NOW); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); host = document.createElement("div"); document.body.append(host); root = createRoot(host); mocks.set.mockResolvedValue({}); mocks.cancel.mockResolvedValue({}); mocks.refresh.mockResolvedValue({}); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function render(recipient = signer(), patch: Partial<AvowRequest> = {}, disabled = false) { await act(async () => root.render(<AvowSignerReminder request={request(recipient, patch)} recipient={recipient} disabled={disabled} onBusyChange={mocks.busy} onRefresh={mocks.refresh} onNotice={mocks.notice} onRestoreFocus={mocks.focus} />)); }
const button = (name: string) => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(b => b.textContent === name)!;
async function click(element: HTMLElement) { expect(element).toBeTruthy(); await act(async () => element.click()); }
async function change(element: HTMLInputElement | HTMLSelectElement, value: string) { await act(async () => { Object.getOwnPropertyDescriptor(element.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(element, value); element.dispatchEvent(new Event(element.tagName === "SELECT" ? "change" : "input", { bubbles: true })); }); }
async function openAndChoose() { await click(button("Set reminder")); await change(document.querySelector<HTMLInputElement>('[aria-label="First reminder date and time"]')!, "2027-02-01T10:30"); }

describe("native per-signer reminder controls", () => {
  it.each([0, 1, 3, 7] as const)("saves selected-only UTC time and cadence %s after explicit confirmation", async cadence => {
    await render(); expect(mocks.set).not.toHaveBeenCalled();
    await openAndChoose(); await change(document.querySelector<HTMLSelectElement>('[aria-label="Reminder repetition"]')!, String(cadence));
    expect(document.body.textContent).toContain("signer@example.invalid"); expect(document.body.textContent).toContain("Only this signer receives the reminder");
    await click(button("Save reminder"));
    expect(mocks.set).toHaveBeenCalledOnce(); expect(mocks.set).toHaveBeenCalledWith({ id: ID, recipientId: "synthetic-signer", invitationAttempts: 4, firstAt: new Date("2027-02-01T10:30").getTime(), repeatDays: cadence });
    expect(mocks.refresh).toHaveBeenCalledOnce(); expect(mocks.cancel).not.toHaveBeenCalled(); expect(mocks.busy.mock.calls).toEqual([[true], [false]]);
    expect(mocks.notice).toHaveBeenCalledWith(expect.stringContaining("Reminder saved for signer@example.invalid"));
  });
  it("does nothing when the schedule dialog is cancelled", async () => { await render(); await openAndChoose(); await click(button("Cancel")); expect(mocks.set).not.toHaveBeenCalled(); expect(mocks.cancel).not.toHaveBeenCalled(); });
  it.each(["", "2020-01-01T09:00", "2030-01-01T09:00"])("blocks invalid or out-of-term reminder time %s", async value => { await render(); await openAndChoose(); await change(document.querySelector<HTMLInputElement>('[aria-label="First reminder date and time"]')!, value); expect(button("Save reminder").disabled).toBe(true); await click(button("Save reminder")); expect(mocks.set).not.toHaveBeenCalled(); });
  it.each(["signed", "cc"] as const)("omits Set reminder for %s recipients", async status => { await render(signer({ status, role: status === "cc" ? "cc" : "signer" })); expect(button("Set reminder")).toBeUndefined(); expect(mocks.set).not.toHaveBeenCalled(); });
  it("keeps waiting signers disabled until their stage opens", async () => { await render(signer({ status: "waiting" })); expect(button("Set reminder").disabled).toBe(true); await click(button("Set reminder")); expect(mocks.set).not.toHaveBeenCalled(); });
  it.each(["completed", "voided", "declined", "completing"] as const)("does not schedule reminders for %s requests", async status => { await render(signer(), { status }); expect(button("Set reminder")).toBeUndefined(); expect(mocks.set).not.toHaveBeenCalled(); });
  it("omits reminder controls when signedAt conflicts with a stale invited status and allowed flag", async () => { await render(signer({ signedAt: NOW - 1 })); expect(button("Set reminder")).toBeUndefined(); expect(mocks.set).not.toHaveBeenCalled(); });
  it.each(["signed", "signed-time", "completed", "completing"])("blocks an already-open reminder confirmation after %s arrives", async kind => {
    await render(); await openAndChoose(); expect(button("Save reminder").disabled).toBe(false);
    await render(signer(kind === "signed" ? { status: "signed" } : kind === "signed-time" ? { signedAt: NOW - 1 } : {}), ["completed", "completing"].includes(kind) ? { status: kind as "completed" | "completing" } : {});
    expect(button("Set reminder")).toBeUndefined(); expect(button("Save reminder").disabled).toBe(true);
    await click(button("Save reminder")); expect(mocks.set).not.toHaveBeenCalled(); expect(mocks.cancel).not.toHaveBeenCalled();
  });
  it("stops exactly the expected reminder generation after explicit confirmation", async () => {
    const recipient = signer({ reminder: { id: "expected-reminder", status: "scheduled", nextAt: NOW + 100000, repeatDays: 3 } });
    await render(recipient); expect(host.textContent).toContain("Reminder scheduled"); expect(host.textContent).toContain("every 3 days");
    await click(button("Stop reminder")); expect(mocks.cancel).not.toHaveBeenCalled();
    await click(Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(b => b.textContent === "Stop reminder")!);
    expect(mocks.cancel).toHaveBeenCalledWith({ id: ID, recipientId: recipient.id, reminderId: "expected-reminder" }); expect(mocks.set).not.toHaveBeenCalled(); expect(mocks.notice).toHaveBeenCalledWith("Reminder stopped for signer@example.invalid.");
  });
  it("keeps server/deployment errors visible and never claims a reminder was saved", async () => { await render(); await openAndChoose(); mocks.set.mockRejectedValueOnce(new Error("Publish the reviewed reminder endpoint first.")); await click(button("Save reminder")); expect(document.querySelector('[role="alert"]')?.textContent).toContain("Publish the reviewed reminder endpoint first"); expect(mocks.notice).not.toHaveBeenCalled(); expect(button("Save reminder").disabled).toBe(false); });
  it("locks dialog and prevents duplicate scheduling while a save is pending", async () => {
    let resolve!: (value: unknown) => void; mocks.set.mockReturnValueOnce(new Promise(r => { resolve = r; }));
    await render(); await openAndChoose(); await click(button("Save reminder")); expect(button("Saving reminder…").disabled).toBe(true); expect(button("Cancel").disabled).toBe(true); await click(button("Saving reminder…")); expect(mocks.set).toHaveBeenCalledOnce(); await act(async () => resolve({}));
  });
  it("honors sender-wide action locks", async () => { await render(signer(), {}, true); expect(button("Set reminder").disabled).toBe(true); await click(button("Set reminder")); expect(document.querySelector('[role="dialog"]')).toBeNull(); });
});
