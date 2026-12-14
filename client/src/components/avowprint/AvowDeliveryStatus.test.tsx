// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import type { AvowRequest } from "@shared/avowprintNative";
import { AvowDeliveryStatus } from "./AvowDeliveryStatus";

let host: HTMLDivElement, root: Root;
const sample = (patch: Partial<AvowRequest> = {}): AvowRequest => ({
  id: "11111111-1111-4111-8111-111111111111", documentId: "22222222-2222-4222-8222-222222222222",
  avowId: "AVOW-SYNTHETIC", title: "Synthetic agreement", claimNumber: null,
  versionId: "33333333-3333-4333-8333-333333333333", versionNumber: 1, sourceSha256: "a".repeat(64),
  status: "completed", routing: "parallel", recipients: [], fields: [], events: [],
  createdAt: 1, expiresAt: 9999999999999, trust: "self-issued", nextRecipientIds: [], ...patch,
});
const progress = (status: "pending" | "accepted" | "failed" | "uncertain", patch: Partial<NonNullable<AvowRequest["deliveryProgress"]>> = {}): NonNullable<AvowRequest["deliveryProgress"]> => ({
  canRetry: status === "pending" || status === "failed", awaitingCompletion: false,
  destinations: [{ recipientId: "sender", kind: "sender_completion" as const, status, attempts: 1, lastAttemptAt: 1234, email: "sender@example.invalid" }], ...patch,
});
async function render(request: AvowRequest) { await act(async () => root.render(<AvowDeliveryStatus request={request} />)); }
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("truthful AvowPrint destination status", () => {
  it("does not invent status when the old server or a read-only DTO omits progress", async () => {
    await render(sample()); expect(host.textContent).toBe("");
  });
  it.each([
    ["pending", "Not sent yet", 0], ["failed", "Delivery failed", 0], ["uncertain", "Acceptance unknown", 0], ["accepted", "Email accepted", 1],
  ] as const)("shows %s separately from completed signing without claiming inbox delivery", async (status, label, accepted) => {
    await render(sample({ deliveryProgress: progress(status) }));
    expect(host.textContent).toContain(`Signed PDF ready · ${accepted} of 1 copy emails accepted`);
    expect(host.textContent).toContain(`Your completed copy · sender@example.invalid · ${label}`);
    expect(host.textContent).toContain("Email acceptance is not confirmation of inbox delivery.");
    expect(host.querySelector("time")?.getAttribute("datetime")).toBe(new Date(1234).toISOString());
    expect(host.querySelector("button")).toBeNull();
    expect(host.querySelector("details")?.open).toBe(status !== "accepted");
  });
  it("keeps unknown outcomes explicit instead of inviting blind resend", async () => {
    await render(sample({ deliveryProgress: progress("uncertain") }));
    expect(host.textContent).toContain("Check sender mail history"); expect(host.textContent).toContain("will not be blindly resent");
  });
  it("explains the terminal attachment limit instead of recommending repeated retry", async () => {
    await render(sample({ deliveryProgress: progress("failed", { canRetry: false, blockedReason: "The completed PDF exceeds the 20 MB email attachment limit. Download the retained completed PDF from this file." }) }));
    expect(host.textContent).toContain("20 MB email attachment limit"); expect(host.textContent).toContain("Download the retained completed PDF");
    expect(host.textContent).not.toContain("Retry sends only");
  });
  it("does not claim zero out of zero emails were successfully delivered", async () => {
    await render(sample({ deliveryProgress: { canRetry: false, awaitingCompletion: false, destinations: [] } }));
    expect(host.textContent).toContain("Copy email status unavailable"); expect(host.textContent).not.toContain("0 of 0");
  });
  it("excludes old invitation attempts from the completed-copy acceptance total", async () => {
    const data = progress("failed");
    data.destinations.push({ ...data.destinations[0], recipientId: "signer", kind: "invitation", status: "accepted" });
    await render(sample({ deliveryProgress: data })); expect(host.textContent).toContain("0 of 1 copy emails accepted");
    expect(host.textContent).not.toContain("Signing invitation");
  });
  it.each(["active", "completing"] as const)("preserves signatures and distinguishes final assembly attention in %s", async status => {
    await render(sample({ status, deliveryProgress: { canRetry: true, awaitingCompletion: true, destinations: [] } }));
    expect(host.textContent).toContain("Signatures saved. Final PDF needs attention.");
    expect(host.textContent).toContain("Existing signatures and originals stay retained.");
  });
  it.each(["voided", "declined"] as const)("treats %s as an intentional stop, not automatic retry work", async status => {
    await render(sample({ status, deliveryProgress: progress("failed") }));
    expect(host.textContent).toContain(`This request is ${status}. Delivery is stopped`);
    expect(host.querySelector("details")).toBeNull();
  });
});
