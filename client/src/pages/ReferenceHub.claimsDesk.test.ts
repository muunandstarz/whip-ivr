// @vitest-environment happy-dom
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
const fixture = vi.hoisted(() => ({
  user: { id: 123, role: "admin" } as any,
  preview: false,
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: fixture.user }),
}));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({ isImpersonating: fixture.preview }),
}));
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: any) => React.createElement("div", null, children),
}));
vi.mock("@/components/CertificateNavigation", () => ({
  default: () =>
    React.createElement(
      "nav",
      { "data-server-backed-certificates": "true" },
      "Existing certificates"
    ),
}));
vi.mock("wouter", () => ({
  Link: ({ href, children, ...props }: any) =>
    React.createElement("a", { href, ...props }, children),
}));
import ReferenceHub from "./ReferenceHub";
vi.stubGlobal("React", React);
function hub() {
  const node = document.createElement("div");
  node.innerHTML = renderToStaticMarkup(React.createElement(ReferenceHub));
  return node;
}
beforeEach(() => {
  fixture.user = { id: 123, role: "admin" };
  fixture.preview = false;
});
describe("new Reference Hub resource index", () => {
  it("preserves the old coverage reference at its route and all shared workspaces/resources", () => {
    const node = hub();
    expect(
      node.querySelector('a[href="/kb/reference-hub"]')?.textContent
    ).toContain("Coverage Reference");
    for (const path of [
      "/kb/markets",
      "/kb/glossary",
      "/kb/vehicle-anatomy",
      "/kb/resources",
      "/rental-handoff",
      "/claims-workspace",
    ])
      expect(node.querySelector(`a[href="${path}"]`)).not.toBeNull();
    expect(node.querySelector("[data-server-backed-certificates]")).toBeNull();
    expect(node.querySelector('a[href="/doc-generator"]')).not.toBeNull();
    expect(node.querySelector("a a, a button")).toBeNull();
  });
  it("never presents rebuilding tools, replaced productivity, tickets or paused mail feature links", () => {
    const node = hub();
    expect(node.textContent).not.toContain("Handler Productivity Dashboard");
    for (const path of [
      "/pro-rata",
      "/medical-bill-review",
      "/kb/liability-guide",
      "/kb/denied-escalation",
      "/kb/total-recon",
      "/tickets",
      "/claims-qa",
      "/loss-intake",
      "/mailroom",
      "/my-mailroom",
      "/mail-bot",
    ])
      expect(node.querySelector(`a[href="${path}"]`)).toBeNull();
  });
  it("removes administrative destinations in handler preview without suppressing shared tools", () => {
    fixture.preview = true;
    const node = hub();
    expect(
      node.querySelector('section[aria-label="Administration"]')
    ).toBeNull();
    expect(node.querySelector('a[href="/claims-workspace"]')).not.toBeNull();
    expect(node.querySelector("[data-server-backed-certificates]")).toBeNull();
    expect(node.querySelector('a[href="/doc-generator"]')).not.toBeNull();
  });
  it("does not leak resources when signed out", () => {
    fixture.user = null;
    expect(hub().querySelectorAll("a")).toHaveLength(0);
  });
});
