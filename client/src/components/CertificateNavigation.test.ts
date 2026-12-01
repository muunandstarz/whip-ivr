// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
const fixture = vi.hoisted(() => ({
  path: "/kb/acord-coi", user: { id: 123, role: "admin", handlerProfileId: null } as any,
  preview: null as any, native: true, capabilityViewerId: 123, error: false,
  capabilityHandlerId: undefined as number | null | undefined,
  capabilityPreview: undefined as boolean | undefined, query: vi.fn(),
}));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: fixture.user }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({ useImpersonation: () => ({ impersonating: fixture.preview, isImpersonating: !!fixture.preview }) }));
vi.mock("@/lib/trpc", () => ({ trpc: { kb: { certificateAccess: { useQuery: (input: unknown, options: unknown) => {
  fixture.query(input, options);
  return { data: { viewerId: fixture.capabilityViewerId, canUseOriginalMetroCarsCoi: fixture.native,
    effectiveHandlerId: fixture.capabilityHandlerId === undefined ? fixture.preview?.id ?? fixture.user?.handlerProfileId ?? null : fixture.capabilityHandlerId,
    isImpersonating: fixture.capabilityPreview ?? !!fixture.preview }, isError: fixture.error };
} } } } }));
vi.mock("wouter", () => ({
  useLocation: () => [fixture.path, vi.fn()],
  Link: ({ href, children, ...props }: any) => React.createElement("a", { href, ...props }, children),
}));
import CertificateNavigation, { certificatePermissions, COI_WORKSPACES } from "./CertificateNavigation";
function navigation(sidebar = true) {
  const holder = document.createElement("div");
  holder.innerHTML = renderToStaticMarkup(React.createElement(CertificateNavigation, { sidebar }));
  return holder;
}
beforeEach(() => {
  Object.assign(fixture, { path: "/kb/acord-coi", user: { id: 123, role: "admin", handlerProfileId: null }, preview: null,
    native: true, capabilityViewerId: 123, error: false, capabilityHandlerId: undefined, capabilityPreview: undefined });
  fixture.query.mockClear();
});
describe("grouped COI destinations and effective access", () => {
  it.each([true, false])("renders all exact labels, advisory audiences and the red Native warning (sidebar=%s)", sidebar => {
    const node = navigation(sidebar);
    expect(Array.from(node.querySelectorAll("a")).map(a => a.getAttribute("href"))).toEqual(COI_WORKSPACES.map(w => w.href));
    expect(node.querySelector("a button")).toBeNull();
    expect(node.querySelector("nav")?.children.length).toBe(3);
    const links = node.querySelectorAll("a");
    expect(links[0].textContent).toBe("Klutch COIsManagement/Admin Only");
    expect(links[1].textContent).toBe("MetroCars ACORDLiability Team + Admin");
    expect(links[2].textContent).toBe("Native MetroCars COILiability OnlyUse only as permitted.");
    expect(Array.from(links[2].querySelectorAll("span")).find(span => span.textContent === "Use only as permitted.")?.className).toContain("text-red-");
    expect(node.textContent).not.toMatch(/Owner only|All Claims|Original MetroCars|ACORD COIs/);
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
  it.each([2, 90002, 330001])("gives authenticated Liability handler %s all three workspaces", id => {
    fixture.user = { id: 44, role: "user", handlerProfileId: id };
    fixture.capabilityViewerId = 44;
    expect(navigation().querySelectorAll("a").length).toBe(3);
  });
  it.each([7, null, undefined])("keeps Klutch available to every authenticated staff profile (%s), irrespective of its audience advisory", handlerProfileId => {
    fixture.user = { id: 44, role: "user", handlerProfileId };
    fixture.capabilityViewerId = 44;
    fixture.native = false;
    const node = navigation();
    expect(node.querySelectorAll("a").length).toBe(1);
    expect(node.querySelector('a[href="/kb/acord-coi"]')?.textContent).toContain("Management/Admin Only");
    expect(node.querySelectorAll("button[disabled]").length).toBe(2);
  });
  it("does not leak native/admin access into a non-Liability handler preview", () => {
    fixture.preview = { id: 7 };
    expect(navigation().querySelectorAll("a").length).toBe(1);
    fixture.preview = { id: 2 };
    expect(navigation().querySelectorAll("a").length).toBe(3);
    expect(fixture.query).toHaveBeenLastCalledWith({ previewHandlerId: 2 }, expect.objectContaining({ enabled: true }));
    fixture.preview = null;
    expect(navigation().querySelectorAll("a").length).toBe(3);
    expect(fixture.query).toHaveBeenLastCalledWith({ previewHandlerId: null }, expect.objectContaining({ enabled: true }));
  });
  it.each([{ capabilityViewerId: 999 }, { error: true }, { native: false }, { capabilityHandlerId: 7 }, { capabilityPreview: true }])("fails closed for denied, stale or mismatched capabilities: %j", change => {
    Object.assign(fixture, change);
    const node = navigation();
    expect(node.querySelector('a[href="/kb/metrocars-coi-original"]')).toBeNull();
    expect(node.querySelectorAll("button[disabled][aria-disabled=true]")).toHaveLength(1);
    expect(node.querySelector('a[href="/kb/acord-coi"]')).not.toBeNull();
  });
  it("requires a matching Liability capability, never a cached native-admin response, during Liability preview", () => {
    fixture.preview = { id: 2 };
    fixture.capabilityHandlerId = null;
    fixture.capabilityPreview = false;
    expect(navigation().querySelector('a[href="/kb/metrocars-coi-original"]')).toBeNull();
    fixture.capabilityHandlerId = 90002;
    fixture.capabilityPreview = true;
    expect(navigation().querySelector('a[href="/kb/metrocars-coi-original"]')).toBeNull();
    fixture.capabilityHandlerId = 2;
    expect(navigation().querySelector('a[href="/kb/metrocars-coi-original"]')).not.toBeNull();
  });
  it("renders no certificate navigation for an unauthenticated visitor", () => {
    fixture.user = null;
    expect(navigation().textContent).toBe("");
    expect(certificatePermissions({ authenticated: false, admin: true, isImpersonating: false, nativeAllowed: true })).toEqual({ claims: false, liability: false, native: false });
  });
});
