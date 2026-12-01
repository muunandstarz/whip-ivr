// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
const fixture = vi.hoisted(() => ({
  path: "/kb/acord-coi", user: { id: 123, role: "admin", handlerProfileId: null } as any,
  preview: null as any, owner: true, capabilityViewerId: 123, error: false,
}));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: fixture.user }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({ useImpersonation: () => ({ impersonating: fixture.preview, isImpersonating: !!fixture.preview }) }));
vi.mock("@/lib/trpc", () => ({ trpc: { kb: { certificateAccess: { useQuery: () => ({ data: { viewerId: fixture.capabilityViewerId, canUseOriginalMetroCarsCoi: fixture.owner }, isError: fixture.error }) } } } }));
vi.mock("wouter", () => ({
  useLocation: () => [fixture.path, vi.fn()],
  Link: ({ href, children, ...props }: any) => React.createElement("a", { href, ...props }, children),
}));
import CertificateNavigation, { certificatePermissions, COI_WORKSPACES } from "./CertificateNavigation";
function navigation() {
  const holder = document.createElement("div");
  holder.innerHTML = renderToStaticMarkup(React.createElement(CertificateNavigation, { sidebar: true }));
  return holder;
}
beforeEach(() => {
  Object.assign(fixture, { path: "/kb/acord-coi", user: { id: 123, role: "admin", handlerProfileId: null }, preview: null, owner: true, capabilityViewerId: 123, error: false });
});
describe("grouped COI destinations and effective access", () => {
  it("gives the verified owner three separate adjacent native links, with no nested buttons", () => {
    const node = navigation();
    expect(Array.from(node.querySelectorAll("a")).map(a => a.getAttribute("href"))).toEqual(COI_WORKSPACES.map(w => w.href));
    expect(node.querySelector("a button")).toBeNull();
    expect(node.querySelector("[data-coi-navigation=sidebar]")?.children.length).toBe(3);
    expect(node.textContent).toContain("Owner only");
    expect(node.textContent).toContain("Liability Team + Admin");
  });
  it.each(COI_WORKSPACES.map(w => w.href))("highlights only the exact selected certificate route %s", path => {
    fixture.path = path;
    const links = navigation().querySelectorAll("a[aria-current=page]");
    expect(links.length).toBe(1);
    expect(links[0].getAttribute("href")).toBe(path);
  });
  it("does not mark the primary ACORD active on the original route, or prefix-only unknown routes", () => {
    fixture.path = "/kb/metrocars-coi-original";
    expect(navigation().querySelector('a[href="/kb/metrocars-coi"]')?.hasAttribute("aria-current")).toBe(false);
    fixture.path = "/kb/metrocars-coi-other";
    expect(navigation().querySelector("[aria-current]")).toBeNull();
  });
  it("shows the original as a genuinely disabled element for another admin", () => {
    fixture.owner = false;
    const node = navigation();
    expect(node.querySelector('a[href="/kb/metrocars-coi-original"]')).toBeNull();
    expect(node.querySelectorAll("button[disabled][aria-disabled=true]").length).toBe(1);
    expect(node.querySelectorAll("a").length).toBe(2);
  });
  it.each([2, 90002, 330001])("gives Liability handler %s the ACORD workspaces, never owner access", id => {
    fixture.user = { id: 44, role: "user", handlerProfileId: id };
    expect(navigation().querySelectorAll("a").length).toBe(2);
    expect(navigation().querySelector('a[href="/kb/metrocars-coi-original"]')).toBeNull();
  });
  it("gives other Claims handlers general presets but labels and disables restricted team/original entries", () => {
    fixture.user = { id: 44, role: "user", handlerProfileId: 7 };
    const node = navigation();
    expect(node.querySelectorAll("a").length).toBe(1);
    expect(node.querySelectorAll("button[disabled]").length).toBe(2);
  });
  it("does not leak owner/admin access into an unrelated handler preview", () => {
    fixture.preview = { id: 7 };
    expect(navigation().querySelectorAll("a").length).toBe(1);
    fixture.preview = { id: 2 };
    expect(navigation().querySelectorAll("a").length).toBe(2);
    fixture.preview = null;
    expect(navigation().querySelectorAll("a").length).toBe(3);
  });
  it.each([{ capabilityViewerId: 999 }, { error: true }])("fails closed for stale viewer capabilities or query errors", change => {
    Object.assign(fixture, change);
    expect(navigation().querySelector('a[href="/kb/metrocars-coi-original"]')).toBeNull();
  });
  it("renders no certificate navigation for an unauthenticated visitor", () => {
    fixture.user = null;
    expect(navigation().textContent).toBe("");
    expect(certificatePermissions({ authenticated: false, admin: true, isImpersonating: false, ownerAllowed: true })).toEqual({ claims: false, liability: false, owner: false });
  });
});
