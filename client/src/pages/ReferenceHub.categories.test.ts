// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  user: { id: 123, role: "admin" } as any,
  preview: false,
  loading: false,
}));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: fixture.user, loading: fixture.loading }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({ useImpersonation: () => ({ isImpersonating: fixture.preview }) }));
vi.mock("@/components/WhipLayout", () => ({ default: ({ children }: any) => React.createElement("main", null, children) }));
// Keep routing hooks real so query-only navigation and History API events are covered.
vi.mock("wouter", async importOriginal => ({
  ...await importOriginal<typeof import("wouter")>(),
  Link: ({ href, children, ...props }: any) => React.createElement("a", { href, ...props }, children),
}));

import ReferenceHub from "./ReferenceHub";
import { referenceResources } from "@shared/claimsDeskNavigation";

const publicGroups = ["Featured calculators", "Liability & recovery", "Knowledge & policies", "Workspaces"] as const;
let root: Root;
let host: HTMLDivElement;
const catalogue = () => referenceResources({ authenticated: !!fixture.user, admin: fixture.user?.role === "admin", isImpersonating: fixture.preview });
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Resource categories"] button')].find(item => item.textContent === text);
const selected = () => host.querySelector('[aria-label="Resource categories"] [aria-pressed="true"]')?.textContent;
const cards = () => [...host.querySelectorAll<HTMLAnchorElement>(".resource-card")].map(card => card.getAttribute("href"));
async function render() { await act(async () => { root.render(React.createElement(ReferenceHub)); }); }
async function clickCategory(text: string) { await act(async () => { button(text)!.click(); }); }
async function search(value: string) {
  await act(async () => {
    const input = host.querySelector<HTMLInputElement>("#reference-hub-search")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function restoreHistory(url: string) {
  // happy-dom does not traverse history; emulate the restored URL plus native popstate.
  await act(async () => {
    window.history.replaceState(null, "", url);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}

beforeEach(() => {
  window.history.replaceState(null, "", "/reference-hub");
  fixture.user = { id: 123, role: "admin" }; fixture.preview = false; fixture.loading = false;
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Live network forbidden"); }));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe("Reference Hub direct category selection", () => {
  it.each(publicGroups)("opens the exact existing %s category on first load", async group => {
    window.history.replaceState(null, "", `/reference-hub?category=${encodeURIComponent(group)}`);
    await render();
    expect(selected()).toBe(group);
    expect(cards()).toEqual(catalogue().filter(resource => resource.group === group).map(resource => resource.href));
    expect(host.querySelectorAll("section.resource-group")).toHaveLength(1);
    expect(new URLSearchParams(window.location.search).get("category")).toBe(group);
  });

  it("shows All at the root and permits Administration for an actual admin", async () => {
    await render();
    expect(selected()).toBe("All");
    expect(cards()).toHaveLength(catalogue().length);
    expect(new Set(cards())).toEqual(new Set(catalogue().map(resource => resource.href)));
    await restoreHistory("/reference-hub?category=Administration");
    expect(selected()).toBe("Administration");
    expect(cards()).toEqual(["/analytics"]);
  });

  it.each([
    "category=unknown", "category=workspaces", "category=", "category=All",
    "category=Workspaces&category=Workspaces", "category=Workspaces&category=Administration",
    "category=unknown&category=Knowledge%20%26%20policies", "category=%E0%A4%A",
  ])("falls back to All and removes unsupported or duplicate values: %s", async query => {
    window.history.replaceState(null, "", `/reference-hub?source=sidebar&${query}#resources`);
    const push = vi.spyOn(window.history, "pushState");
    await render();
    expect(selected()).toBe("All");
    expect(cards()).toHaveLength(catalogue().length);
    expect(window.location.search).toBe("?source=sidebar");
    expect(window.location.hash).toBe("#resources");
    expect(push).not.toHaveBeenCalled();
    await clickCategory("Workspaces");
    expect(new URLSearchParams(window.location.search).getAll("category")).toEqual(["Workspaces"]);
  });

  it("updates category URLs without dropping unrelated repeated params, hashes or search", async () => {
    window.history.replaceState(null, "", "/reference-hub?source=sidebar&tag=a&tag=b#resources");
    await render(); await search("pure");
    const push = vi.spyOn(window.history, "pushState");
    await clickCategory("Liability & recovery");
    expect(push).toHaveBeenCalledTimes(1);
    expect(new URLSearchParams(window.location.search).get("category")).toBe("Liability & recovery");
    expect(new URLSearchParams(window.location.search).getAll("tag")).toEqual(["a", "b"]);
    expect(new URLSearchParams(window.location.search).get("source")).toBe("sidebar");
    expect(window.location.hash).toBe("#resources");
    expect(host.querySelector<HTMLInputElement>("input")!.value).toBe("pure");
    expect(cards()).toContain("/kb/liability-guide?reference=negligence&state=FL#liability-state-rules");
    await clickCategory("Liability & recovery");
    expect(push).toHaveBeenCalledTimes(1);
    await clickCategory("All");
    expect(new URLSearchParams(window.location.search).has("category")).toBe(false);
    expect(host.querySelector<HTMLInputElement>("input")!.value).toBe("pure");
  });

  it("follows same-page navigation and restored back/forward URLs without retaining stale selection", async () => {
    await render();
    await act(async () => { window.history.pushState(null, "", "/reference-hub?category=Workspaces"); });
    expect(selected()).toBe("Workspaces");
    await clickCategory("Knowledge & policies");
    await restoreHistory("/reference-hub?category=Workspaces");
    expect(selected()).toBe("Workspaces");
    expect(cards()).toEqual(catalogue().filter(resource => resource.group === "Workspaces").map(resource => resource.href));
    await restoreHistory("/reference-hub?category=Knowledge%20%26%20policies");
    expect(selected()).toBe("Knowledge & policies");
    await restoreHistory("/reference-hub");
    expect(selected()).toBe("All");
    await restoreHistory("/reference-hub?category=unsupported&source=back");
    expect(selected()).toBe("All");
    expect(window.location.search).toBe("?source=back");
  });

  it("reset clears search and category together while preserving unrelated params", async () => {
    window.history.replaceState(null, "", "/reference-hub?source=sidebar&category=Workspaces");
    await render(); await search("zzzzz");
    await act(async () => { [...host.querySelectorAll<HTMLButtonElement>("button")].find(item => item.textContent === "Reset search and category")!.click(); });
    expect(selected()).toBe("All");
    expect(host.querySelector<HTMLInputElement>("input")!.value).toBe("");
    expect(window.location.search).toBe("?source=sidebar");
    expect(cards()).toHaveLength(catalogue().length);
    expect(host.querySelector('[data-resource-content-match="true"]')).toBeNull();
  });

  it.each(["handler", "nativeadmin", "preview"])("rejects unavailable Administration for %s without losing shared resources", async viewer => {
    fixture.user.role = viewer === "preview" ? "admin" : viewer;
    fixture.preview = viewer === "preview";
    window.history.replaceState(null, "", "/reference-hub?source=sidebar&category=Administration");
    await render();
    expect(selected()).toBe("All");
    expect(button("Administration")).toBeUndefined();
    expect(cards()).not.toContain("/analytics");
    expect(cards()).toContain("/claims-workspace");
    expect(window.location.search).toBe("?source=sidebar");
    await clickCategory("Featured calculators");
    expect(cards()).toHaveLength(5);
  });

  it("removes an admin selection on role/preview change and does not resurrect it", async () => {
    window.history.replaceState(null, "", "/reference-hub?category=Administration");
    await render();
    expect(selected()).toBe("Administration");
    fixture.preview = true; await render();
    expect(selected()).toBe("All");
    expect(window.location.search).toBe("");
    fixture.preview = false; await render();
    expect(selected()).toBe("All");
    await clickCategory("Administration");
    fixture.user = { ...fixture.user, role: "handler" }; await render();
    expect(selected()).toBe("All");
    expect(cards()).not.toContain("/analytics");
    expect(window.location.search).toBe("");
  });

  it.each(["Workspaces", "Administration"])("retains a valid %s deep link while authentication is loading", async group => {
    fixture.user = null; fixture.loading = true;
    window.history.replaceState(null, "", `/reference-hub?category=${encodeURIComponent(group)}`);
    await render();
    expect(host.querySelector("input")).toBeNull();
    expect(new URLSearchParams(window.location.search).get("category")).toBe(group);
    fixture.user = { id: 123, role: "admin" }; fixture.loading = false;
    await render();
    expect(selected()).toBe(group);
    expect(cards()).toEqual(catalogue().filter(resource => resource.group === group).map(resource => resource.href));
  });

  it("shows no resource cards when signed out, even with an admin category URL", async () => {
    fixture.user = null;
    window.history.replaceState(null, "", "/reference-hub?category=Administration");
    await render();
    expect(host.querySelectorAll("a")).toHaveLength(0);
    expect(window.location.search).toBe("");
  });
});
