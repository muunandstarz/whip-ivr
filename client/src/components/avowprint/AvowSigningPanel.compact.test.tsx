// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AvowRequest } from "@shared/avowprintNative";

const mocks = vi.hoisted(() => ({ query: vi.fn(), refresh: vi.fn(), void: vi.fn(), retry: vi.fn(), resend: vi.fn(), data: [] as AvowRequest[], fetched: true, fetching: false, loading: false, error: null as Error | null }));
vi.mock("@/lib/trpc", () => ({ trpc: { avowprintSigning: {
  requests: { useQuery: (input: unknown, options: unknown) => { mocks.query(input, options); return { data: mocks.data, refetch: mocks.refresh, isFetchedAfterMount: mocks.fetched, isFetching: mocks.fetching, isLoading: mocks.loading, error: mocks.error }; } },
  void: { useMutation: () => ({ mutateAsync: mocks.void, isPending: false }) },
  retryDelivery: { useMutation: () => ({ mutateAsync: mocks.retry, isPending: false }) },
  resendSigner: { useMutation: () => ({ mutateAsync: mocks.resend, isPending: false }) },
  setReminder: { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) },
  cancelReminder: { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) },
  correctRecipient: { useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }) },
} } }));
import { AvowRequestHistory } from "./AvowSigningPanel";

const ID = "11111111-1111-4111-8111-111111111111";
const DOCUMENT_ID = "22222222-2222-4222-8222-222222222222";
const request = (patch: Partial<AvowRequest> = {}): AvowRequest => ({
  id: ID, documentId: DOCUMENT_ID, avowId: "AVOW-SYNTHETIC", title: "Synthetic agreement", claimNumber: null,
  versionId: "33333333-3333-4333-8333-333333333333", versionNumber: 4, sourceSha256: "a".repeat(64), completedSha256: "b".repeat(64), certificateFingerprint: "c".repeat(64),
  status: "completed", routing: "sequential", recipients: [], fields: [], events: [{ id: "audit-event", type: "completed", occurredAt: 12345, description: "Synthetic retained completion" }],
  createdAt: 10000, expiresAt: 9999999999999, trust: "self-issued", nextRecipientIds: [],
  completedUrl: `/api/avowprint/requests/${ID}/completed`, auditUrl: `/api/avowprint/requests/${ID}/audit`, ...patch,
});
let host: HTMLDivElement, root: Root;
async function render(props: Partial<React.ComponentProps<typeof AvowRequestHistory>> = {}) { await act(async () => root.render(<AvowRequestHistory documentId={DOCUMENT_ID} enabled {...props} />)); }
function button(label: string) {
  const target = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(item => item.getAttribute("aria-label") === label || item.textContent === label);
  expect(target, label).toBeDefined(); return target!;
}
async function click(label: string) { await act(async () => button(label).click()); }
beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.data = [request()]; mocks.fetched = true; mocks.fetching = false; mocks.loading = false; mocks.error = null;
  mocks.refresh.mockResolvedValue({}); mocks.void.mockResolvedValue(request({ status: "voided" })); mocks.retry.mockResolvedValue(request());
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("shared compact signing history", () => {
  it("defaults to the concise version heading while preserving IDs, hashes and audit events in closed details", async () => {
    const original = structuredClone(mocks.data);
    await render();
    expect(mocks.query).toHaveBeenCalledWith({ documentId: DOCUMENT_ID }, { enabled: true, retry: false, refetchInterval: 30000 });
    const article = host.querySelector("article")!;
    expect(article.firstElementChild?.textContent).toContain("Signing request · Version 4");
    expect(article.firstElementChild?.textContent).not.toContain("AVOW-SYNTHETIC");
    expect(article.firstElementChild?.textContent).not.toContain(ID);
    const details = article.querySelector("details")!;
    expect(details.open).toBe(false);
    for (const value of ["AVOW-SYNTHETIC", ID, "a".repeat(64), "b".repeat(64), "c".repeat(64), "Synthetic retained completion", "not automatically Adobe/public-CA trusted"]) expect(details.textContent).toContain(value);
    expect(host.textContent).toContain("Sent versions and signatures are retained.");
    const help = host.querySelector("details")!;
    expect(help.open).toBe(false);
    expect(help.textContent).toContain("Signed records cannot be changed or reopened.");
    expect(mocks.data).toEqual(original);
    expect(mocks.void).not.toHaveBeenCalled(); expect(mocks.retry).not.toHaveBeenCalled(); expect(mocks.resend).not.toHaveBeenCalled();
  });

  it.each(["signed", "signed-time", "completed", "completing"])("omits reminder and resend for %s even with stale allowed flags", async kind => {
    mocks.data = [request({ status: ["completed", "completing"].includes(kind) ? kind as "completed" | "completing" : "active", recipients: [{ id: "already-signed", name: "Signed Recipient", email: "signed@example.invalid", role: "signer", authentication: "email", order: 1, status: kind === "signed" ? "signed" : "invited", delivery: "accepted", resend: { allowed: true, invitationAttempts: 1 }, ...(kind === "signed-time" ? { signedAt: 12345 } : {}) }] })];
    await render();
    expect(host.querySelector('[aria-label="Resend signing link to Signed Recipient"]')).toBeNull();
    expect(host.querySelector('[aria-label="Set reminder for Signed Recipient"]')).toBeNull();
    expect(mocks.resend).not.toHaveBeenCalled();
  });

  it("preserves explicit noncompact identification without changing the stored request", async () => {
    await render({ compact: false });
    expect(host.querySelector("article")?.firstElementChild?.textContent).toContain("AVOW-SYNTHETIC · Version 4");
    expect(mocks.data[0].id).toBe(ID); expect(mocks.data[0].avowId).toBe("AVOW-SYNTHETIC");
  });

  it("uses labeled 44px refresh, signed-PDF and audit icon targets with unchanged authenticated links", async () => {
    await render();
    const signed = host.querySelector<HTMLAnchorElement>('a[href$="/completed"]')!;
    const audit = host.querySelector<HTMLAnchorElement>('a[href$="/audit"]')!;
    for (const action of [button("Refresh signing history"), signed, audit]) {
      expect(action.title).toBe(action.getAttribute("aria-label"));
      expect(action.classList.contains("h-11")).toBe(true); expect(action.classList.contains("w-11")).toBe(true);
      expect(action.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      expect(action.querySelector(".sr-only")?.textContent).toBeTruthy();
    }
    expect(signed.getAttribute("href")).toBe(mocks.data[0].completedUrl);
    expect(audit.getAttribute("href")).toBe(mocks.data[0].auditUrl);
    expect(signed.hasAttribute("download")).toBe(true); expect(audit.hasAttribute("download")).toBe(true);
    expect(signed.getAttribute("aria-label")).toContain("version 4"); expect(audit.getAttribute("aria-label")).toContain("version 4");
    expect(host.querySelector("button a, a button")).toBeNull();
    await click("Refresh signing history"); expect(mocks.refresh).toHaveBeenCalledOnce();
    mocks.fetching = true; await render(); expect(button("Refresh signing history").disabled).toBe(true);
  });

  it("identifies the version before voiding and sends only the original request ID with a trimmed reason", async () => {
    mocks.data = [request({ status: "active" })];
    const prompt = vi.spyOn(window, "prompt").mockReturnValue("  Synthetic correction  ");
    await render(); await click("Void request");
    expect(prompt).toHaveBeenCalledWith("Void version 4 of Synthetic agreement? Previous signatures and audit history will be retained. Enter a reason:");
    expect(mocks.void).toHaveBeenCalledWith({ id: ID, reason: "Synthetic correction" });
    expect(mocks.refresh).toHaveBeenCalledOnce();
    expect(mocks.retry).not.toHaveBeenCalled(); expect(mocks.resend).not.toHaveBeenCalled();
  });

  it.each([null, "", "   "])("never voids without a reason (%s)", async reason => {
    mocks.data = [request({ status: "active" })]; vi.spyOn(window, "prompt").mockReturnValue(reason);
    await render(); await click("Void request");
    expect(mocks.void).not.toHaveBeenCalled(); expect(mocks.refresh).not.toHaveBeenCalled();
    expect(button("Void request").disabled).toBe(false);
  });

  it("keeps delivery retry targeted to the current request and reports real failures", async () => {
    mocks.data = [request({ status: "active" })]; mocks.retry.mockRejectedValueOnce(new Error("Synthetic delivery unavailable"));
    await render(); await click("Retry failed delivery");
    expect(mocks.retry).toHaveBeenCalledWith({ id: ID });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Synthetic delivery unavailable");
    expect(mocks.void).not.toHaveBeenCalled();
    expect(button("Retry failed delivery").disabled).toBe(false);
  });

  it("keeps retained history but offers no void or retry controls for a completed version", async () => {
    await render();
    expect(host.querySelector("article")).not.toBeNull();
    expect(Array.from(host.querySelectorAll("button")).map(item => item.textContent)).toEqual(["Refresh"]);
    expect(host.querySelectorAll("a[download]")).toHaveLength(2);
  });

  it("shows requester and signer final-copy status separately and safely retries a failed completed copy", async () => {
    mocks.data = [request({ deliveryProgress: { canRetry: true, awaitingCompletion: false, destinations: [
      { recipientId: "signer", kind: "completion", status: "accepted", attempts: 1, email: "signer@example.invalid", name: "Synthetic Signer" },
      { recipientId: "sender", kind: "sender_completion", status: "failed", attempts: 1, email: "sender@example.invalid" },
    ] } })];
    await render();
    expect(host.textContent).toContain("Signed PDF ready · 1 of 2 copy emails accepted");
    expect(host.textContent).toContain("Your completed copy · sender@example.invalid · Delivery failed");
    expect(host.textContent).toContain("Email acceptance is not confirmation of inbox delivery.");
    await click("Retry final copies");
    expect(mocks.retry).toHaveBeenCalledOnce(); expect(mocks.retry).toHaveBeenCalledWith({ id: ID });
    expect(mocks.void).not.toHaveBeenCalled(); expect(mocks.resend).not.toHaveBeenCalled();
  });

  it.each(["active", "completing"] as const)("exposes safe completion recovery with signatures retained for %s", async status => {
    mocks.data = [request({ status, deliveryProgress: { canRetry: true, awaitingCompletion: true, destinations: [] } })];
    await render();
    expect(host.textContent).toContain("Signatures saved. Final PDF needs attention.");
    await click("Retry completion"); expect(mocks.retry).toHaveBeenCalledWith({ id: ID });
    expect(mocks.void).not.toHaveBeenCalled();
  });

  it.each(["uncertain", "accepted"] as const)("does not offer retry for completed %s-only email destinations", async status => {
    mocks.data = [request({ deliveryProgress: { canRetry: false, awaitingCompletion: false, destinations: [
      { recipientId: "sender", kind: "sender_completion", status, attempts: 1, email: "sender@example.invalid" },
    ] } })];
    await render();
    expect(Array.from(host.querySelectorAll("button")).map(item => item.textContent)).toEqual(["Refresh"]);
    if (status === "uncertain") {
      expect(host.textContent).toContain("Acceptance unknown"); expect(host.textContent).toContain("will not be blindly resent");
    } else expect(host.textContent).toContain("1 of 1 copy emails accepted");
    expect(mocks.retry).not.toHaveBeenCalled();
  });

  it.each(["voided", "declined"] as const)("never retries revoked %s requests even if a stale DTO suggests retry", async status => {
    mocks.data = [request({ status, deliveryProgress: { canRetry: true, awaitingCompletion: false, destinations: [] } })];
    await render(); expect(host.textContent).toContain("Delivery is stopped");
    expect(Array.from(host.querySelectorAll("button")).map(item => item.textContent)).toEqual(["Refresh"]);
    expect(mocks.retry).not.toHaveBeenCalled(); expect(mocks.void).not.toHaveBeenCalled();
  });

  it.each(["reject", "returned-error"])("keeps a confirmed recovery separate from optional history refresh failure (%s)", async mode => {
    mocks.data = [request({ status: "active" })];
    if (mode === "reject") mocks.refresh.mockRejectedValueOnce(new Error("Synthetic refresh unavailable"));
    else mocks.refresh.mockResolvedValueOnce({ error: new Error("Synthetic refresh unavailable") });
    await render(); await click("Retry failed delivery");
    expect(mocks.retry).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("The action was confirmed, but signing history could not refresh.");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(button("Retry failed delivery").disabled).toBe(false);
  });

  it("does not duplicate a pending recovery or dispatch anything on render", async () => {
    mocks.data = [request({ status: "active" })];
    let finish!: (value: AvowRequest) => void;
    mocks.retry.mockImplementationOnce(() => new Promise<AvowRequest>(resolve => { finish = resolve; }));
    await render(); expect(mocks.retry).not.toHaveBeenCalled();
    await click("Retry failed delivery"); await click("Retry failed delivery");
    expect(mocks.retry).toHaveBeenCalledOnce(); expect(button("Retry failed delivery").disabled).toBe(true);
    await act(async () => finish(request()));
    expect(button("Retry failed delivery").disabled).toBe(false);
  });

  it("retains the fetched-after-mount gate, honest expected-send empty state and query errors", async () => {
    mocks.fetched = false; await render(); expect(host.querySelector("article")).toBeNull();
    mocks.fetched = true; mocks.data = []; await render({ expectedSent: true });
    expect(host.textContent).toContain("A signing request has been saved. Refresh to load its recipient status.");
    mocks.loading = true; await render(); expect(host.querySelector('[role="status"]')?.textContent).toContain("Loading signing history");
    mocks.error = new Error("Synthetic history unavailable"); await render();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Synthetic history unavailable");
  });
});
