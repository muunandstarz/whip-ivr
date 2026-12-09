// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import type { AvowSigner } from "@shared/avowprintNative";
import { AvowSignerProgress } from "./AvowSignerProgress";
const WHEN = Date.parse("2026-12-08T22:14:00Z");
const display = (time: number) => new Date(time).toLocaleString(undefined, { timeZoneName: "short" });
let root: Root, host: HTMLDivElement;
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function render(patch: Partial<AvowSigner> = {}, upNext = false) { const recipient: AvowSigner = { id: "synthetic", name: "Synthetic Signer", email: "signer@example.invalid", role: "signer", order: 1, authentication: "email", status: "invited", delivery: "accepted", ...patch }; await act(async () => root.render(<AvowSignerProgress recipient={recipient} upNext={upNext} />)); }
const detail = (label: string) => Array.from(host.querySelectorAll("dt")).find(dt => dt.textContent === label)?.nextElementSibling?.textContent;
describe("recorded native signer progress", () => {
  it("never represents Gmail acceptance or link viewing as an opened email", async () => { await render({ invitedAt: WHEN, viewedAt: WHEN + 1000 }, true); expect(detail("Invitation email")).toContain("Email accepted by Gmail; inbox delivery not confirmed."); expect(detail("Invitation email")).toContain(display(WHEN)); expect(detail("Email opened")).toBe("Not tracked. Opening the signing link is recorded separately."); expect(detail("Signing document opened")).toBe(`Viewed · ${display(WHEN + 1000)}`); expect(detail("Signature")).toBe("Awaiting signature"); expect(host.textContent).toContain("up next"); });
  it("uses the recorded local-time signature timestamp", async () => { await render({ status: "signed", signedAt: WHEN }); expect(detail("Signature")).toBe(`Signed · ${display(WHEN)}`); expect(detail("Signing document opened")).toBe("No document view recorded"); });
  it("does not invent a missing signature timestamp", async () => { await render({ status: "signed" }); expect(detail("Signature")).toBe("Signed — timestamp unavailable"); expect(host.textContent).not.toContain(display(Date.now())); });
  it("shows a decline at its recorded time", async () => { await render({ declinedAt: WHEN }); expect(detail("Signature")).toBe(`Declined · ${display(WHEN)}`); });
  it("separates waiting sequential signers from invited signers", async () => { await render({ status: "waiting", delivery: undefined }); expect(detail("Invitation email")).toBe("Not sent — waiting for signing turn"); expect(detail("Signature")).toBe("Waiting for signing turn"); });
  it("explains copy-only recipients without requesting a signature", async () => { await render({ role: "cc", status: "cc" }); expect(detail("Signature")).toBe("Copy only — no signature required"); });
  it("shows failed sends without inventing inbox delivery", async () => { await render({ delivery: "failed", deliveryError: "Synthetic delivery rejection" }); expect(detail("Invitation email")).toBe("Email send failed"); expect(host.textContent).toContain("Synthetic delivery rejection"); });
  it("preserves unconfirmed delivery errors and unrecorded document views", async () => { await render({ delivery: "pending", deliveryError: "Acceptance uncertain" }); expect(detail("Invitation email")).toBe("Delivery pending or unconfirmed"); expect(host.textContent).toContain("Acceptance uncertain"); expect(detail("Signing document opened")).toBe("No document view recorded"); });
  it("ignores invalid timestamp values", async () => { await render({ viewedAt: Number.NaN, signedAt: Number.POSITIVE_INFINITY, status: "signed" }); expect(detail("Signature")).toBe("Signed — timestamp unavailable"); expect(detail("Signing document opened")).toBe("No document view recorded"); expect(host.textContent).not.toContain("Invalid Date"); });
});
