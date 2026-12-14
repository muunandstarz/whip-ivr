// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it } from "vitest";
import { AvowCompletionCopy } from "./AvowCompletionCopy";
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
it("shows the requesting account destination without editable email or CC controls", async () => {
  await act(async () => root.render(<AvowCompletionCopy email="requester@example.test" ready />));
  expect(host.textContent).toContain("requester@example.test");
  expect(host.textContent).toContain("completed signed PDF");
  expect(host.textContent).toContain("No need to add yourself as a copy recipient.");
  expect(host.querySelector("input,select,textarea,button,a")).toBeNull();
});
it("reports missing account email without offering to add a signing recipient", async () => {
  await act(async () => root.render(<AvowCompletionCopy email={null} ready={false} />));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("valid account email");
  expect(host.textContent).not.toContain("emailed automatically to");
  expect(host.querySelector("input,button")).toBeNull();
});
it("does not use stale destination metadata while checking account readiness", async () => {
  await act(async () => root.render(<AvowCompletionCopy email="stale@example.test" ready loading />));
  expect(host.textContent).toContain("Checking your account email");
  expect(host.textContent).not.toContain("stale@example.test");
});
it("keeps compatible generic guidance without inventing an email address", async () => {
  await act(async () => root.render(<AvowCompletionCopy />));
  expect(host.textContent).toContain("account email is captured automatically");
  expect(host.querySelector("strong")).toBeNull();
});
it("renders account metadata as escaped text", async () => {
  await act(async () => root.render(<AvowCompletionCopy email="<script>fictional</script>" ready />));
  expect(host.querySelector("script")).toBeNull();
  expect(host.textContent).toContain("<script>fictional</script>");
});
it("shows a concise icon-led company destination without repeated guidance", async () => {
  await act(async () => root.render(<AvowCompletionCopy compact email="requester@example.test" ready />));
  expect(host.textContent).toBe("Completed copy to requester@example.test");
  expect(host.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  expect(host.querySelector("input,select,button")).toBeNull();
});
it("retains the missing account email blocker in compact company mode", async () => {
  await act(async () => root.render(<AvowCompletionCopy compact ready={false} email="stale@example.test" />));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("valid account email");
  expect(host.textContent).not.toContain("stale@example.test");
});
it("does not display stale destination or invent an address while compact readiness is pending", async () => {
  await act(async () => root.render(<AvowCompletionCopy compact ready loading email="stale@example.test" />));
  expect(host.querySelector('[role="status"]')?.textContent).toContain("Checking your account email");
  expect(host.textContent).not.toContain("stale@example.test");
  await act(async () => root.render(<AvowCompletionCopy compact />));
  expect(host.textContent).toBe("Completed copy to your account email.");
  expect(host.querySelector("strong")).toBeNull();
});
