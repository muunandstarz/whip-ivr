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
vi.mock("wouter", async importOriginal => ({
  ...await importOriginal<typeof import("wouter")>(),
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
  it("retains the selected non-calculator resources", () => {
    const node = hub();
    for (const path of [
      "/medical-bill-review",
      "/kb/liability-guide",
      "/kb/denied-escalation",
      "/kb/total-recon",
    ])
      expect(node.querySelectorAll(`a.resource-card[href="${path}"]`)).toHaveLength(1);
  });
  it("features all calculator destinations and protects the dedicated DV app link", () => {
    const node = hub();
    const featured = node.querySelector('section[aria-label="Featured calculators"]')!;
    expect(featured.querySelectorAll("a")).toHaveLength(5);
    for (const path of ["/pro-rata", "/doc-generator?tab=lou-calculator", "/doc-generator?tab=subro-demand", "/doc-generator?tab=tl-settlement"])
      expect(featured.querySelector(`a[href="${path}"]`)).not.toBeNull();
    const dv = featured.querySelector<HTMLAnchorElement>('a[href="https://dvcalc-unkzbfqd.manus.space/agent-login"]')!;
    expect(dv.target).toBe("_blank"); expect(dv.rel).toBe("noopener noreferrer");
  });
  it("keeps replaced productivity, unselected tickets and paused mail hidden", () => {
    const node = hub();
    expect(node.textContent).not.toContain("Handler Productivity Dashboard");
    for (const path of [
      "/loss-intake",
      "/tickets",
      "/claims-qa",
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
    for (const path of ["/medical-bill-review", "/kb/liability-guide", "/kb/denied-escalation", "/kb/total-recon"])
      expect(node.querySelector(`a[href="${path}"]`)).not.toBeNull();
    expect(node.querySelector("[data-server-backed-certificates]")).toBeNull();
    expect(node.querySelector('a[href="/doc-generator"]')).not.toBeNull();
  });
  it("does not leak resources when signed out", () => {
    fixture.user = null;
    expect(hub().querySelectorAll("a")).toHaveLength(0);
  });
  it("groups the restored liability tools and source-reference deep links without changing access", () => {
    for (const preview of [false, true]) {
      fixture.preview = preview;
      const group = hub().querySelector('section[aria-label="Liability & recovery"]')!;
      expect(group).not.toBeNull();
      for (const href of ["/kb/liability-guide", "/kb/liability-guide?reference=traffic#liability-traffic-laws", "/kb/liability-guide?reference=negligence#liability-state-rules", "/kb/denied-escalation"])
        expect(group.querySelector(`a[href="${href}"]`)).not.toBeNull();
      expect(group.querySelectorAll("a")).toHaveLength(4);
    }
  });

});
