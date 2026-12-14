// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ user: { id: 123, role: "admin" } as any, preview: false }));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: f.user }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({ useImpersonation: () => ({ isImpersonating: f.preview }) }));
vi.mock("@/components/WhipLayout", () => ({ default: ({ children }: any) => React.createElement("main", null, children) }));
vi.mock("wouter", async importOriginal => ({ ...await importOriginal<typeof import("wouter")>(), Link: ({ href, children, ...props }: any) => React.createElement("a", { href, ...props }, children) }));
import ReferenceHub, { filterReferenceResources } from "./ReferenceHub";
import { referenceResources } from "@shared/claimsDeskNavigation";
const catalogueCount = (preview = false) => referenceResources({ authenticated: true, admin: true, isImpersonating: preview }).length;
let root: Root, node: HTMLDivElement;
beforeEach(() => { window.history.replaceState(null, "", "/reference-hub"); f.user = { id: 123, role: "admin" }; f.preview = false; vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); node = document.createElement("div"); document.body.append(node); root = createRoot(node); });
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.unstubAllGlobals(); });
async function render() { await act(async () => root.render(React.createElement(ReferenceHub))); }
async function click(text: string) { await act(async () => Array.from(node.querySelectorAll('[aria-label="Resource categories"] button, .resource-empty-state button')).find(b => b.textContent === text)!.dispatchEvent(new MouseEvent("click", { bubbles: true }))); }
async function search(text: string) { await act(async () => { const input = node.querySelector("input")!; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text); input.dispatchEvent(new Event("input", { bubbles: true })); }); }
describe("Reference Hub practical discovery", () => {
  it("matches multiple case-insensitive words across labels and descriptions", () => {
    const resources = referenceResources({ authenticated: true, admin: true, isImpersonating: false });
    expect(filterReferenceResources(resources, "50 STATE").map(r => r.href)).toEqual(["/kb/reference-hub"]);
    expect(filterReferenceResources(resources, "workspace", "Workspaces")).toHaveLength(2);
    expect(filterReferenceResources(resources, "not a match")).toEqual([]);
  });
  it("filters resources, announces counts and recovers from an empty result", async () => {
    const workspaceCount = referenceResources({ authenticated: true, admin: true, isImpersonating: false }).filter(resource => resource.group === "Workspaces").length;
    await render(); await click("Workspaces"); expect(node.textContent).toContain(`${workspaceCount} of ${catalogueCount()} resources`);
    expect(node.querySelector('a[href="/loss-intake"]')).toBeNull();
    expect(node.querySelector('a[href="/kb/glossary"]')).toBeNull(); await search("zzzzz");
    expect(node.textContent).toContain("No reference resources match"); await click("Reset search and category");
    expect(node.querySelector('a[href="/kb/glossary"]')).not.toBeNull(); expect(node.querySelector("input")?.value).toBe("");
  });
  it("removes Reports, standalone IVR and direct document links while pointing to Document Generator", async () => {
    await render();
    for (const href of ["/reports", "/ivr-setup", "/kb/klutch-policy-documents", "/kb/acord-coi", "/mailroom", "/mail-bot"]) expect(node.querySelector(`a[href="${href}"]`)).toBeNull();
    expect(node.querySelector('a[href="/doc-generator"]')).not.toBeNull(); expect(node.textContent).toContain("Certificates of insurance are now grouped under Document Generator");
  });
  it("drops an admin category immediately on handler preview without hiding shared tools", async () => {
    await render(); await click("Administration"); expect(node.querySelector('a[href="/analytics"]')).not.toBeNull();
    f.preview = true; await render(); expect(node.querySelector('a[href="/analytics"]')).toBeNull(); expect(node.querySelector('a[href="/claims-workspace"]')).not.toBeNull(); expect(node.textContent).toContain(`${catalogueCount(true)} of ${catalogueCount(true)} resources`);
  });
  it("features all calculators first and narrows them by multi-word search", async () => {
    await render(); await click("Featured calculators"); expect(node.textContent).toContain(`5 of ${catalogueCount()} resources`);
    await search("diminished value");
    expect(node.querySelector('a[href="https://dvcalc-unkzbfqd.manus.space/agent-login"]')).not.toBeNull();
    expect(node.querySelector('a[href="/pro-rata"]')).toBeNull();
    await click("All"); await search("zzzzz"); await click("Reset search and category");
    expect(node.querySelector('a[href="/pro-rata"]')).not.toBeNull();
  });
  it("makes traffic laws and negligence directly discoverable in the liability category", async () => {
    await render(); await click("Liability & recovery");
    expect(node.querySelectorAll('section[aria-label="Liability & recovery"] a')).toHaveLength(4);
    expect(node.querySelector('a[href="/kb/liability-guide?reference=traffic#liability-traffic-laws"]')).not.toBeNull();
    await search("traffic laws");
    const traffic = node.querySelector('a.resource-card[href^="/kb/liability-guide?reference=traffic&state="]') as HTMLAnchorElement;
    expect(traffic).not.toBeNull();
    const destination = new URL(traffic.getAttribute('href')!, 'https://reference.invalid');
    expect(destination.pathname).toBe('/kb/liability-guide');
    expect(destination.searchParams.get('reference')).toBe('traffic');
    expect(['MD', 'VA', 'FL', 'GA', 'IL', 'MA', 'PA', 'TX', 'NC', 'NJ']).toContain(destination.searchParams.get('state'));
    expect(destination.hash).toBe('#liability-traffic-laws');
    expect(traffic.querySelector('[data-resource-content-match]')).not.toBeNull();
    expect(node.querySelector('a.resource-card[href="/pro-rata"]')).toBeNull();
  });
});
