// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const fixture = vi.hoisted(() => ({ user: { id: 123, role: "admin" } as any, preview: false }));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: fixture.user }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({ useImpersonation: () => ({ isImpersonating: fixture.preview }) }));
vi.mock("@/components/WhipLayout", () => ({ default: ({ children }: any) => React.createElement("main", null, children) }));
vi.mock("wouter", async importOriginal => ({ ...await importOriginal<typeof import("wouter")>(), Link: ({ href, children, ...props }: any) => React.createElement("a", { href, ...props }, children) }));
import ReferenceHub from "./ReferenceHub";
import { NEGLIGENCE_RESOURCE_HREF, TRAFFIC_RESOURCE_HREF } from "@/lib/referenceResourceSearch";
import { referenceResources } from "@shared/claimsDeskNavigation";
let root: Root, host: HTMLDivElement, network: ReturnType<typeof vi.fn>;
async function search(value: string) {
  await act(async () => {
    const input = host.querySelector<HTMLInputElement>("#reference-hub-search")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function click(text: string) { await act(async () => { [...host.querySelectorAll('[aria-label="Resource categories"] button, .resource-empty-state button')].find(button => button.textContent === text)!.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); }
const card = (title: string) => [...host.querySelectorAll<HTMLAnchorElement>(".resource-card")].find(link => link.querySelector(".resource-card-title")?.textContent === title);
beforeEach(async () => {
  window.history.replaceState(null, "", "/reference-hub");
  fixture.user = { id: 123, role: "admin" }; fixture.preview = false;
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  network = vi.fn(() => { throw new Error("Live network forbidden"); }); vi.stubGlobal("fetch", network);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => { root.render(React.createElement(ReferenceHub)); });
});
afterEach(async () => { await act(async () => { root.unmount(); }); host.remove(); expect(network).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });
describe("Reference Hub sourced content result cards", () => {
  it("shows the actual pure-language excerpt and routes to its matching recorded state", async () => {
    await search("pure");
    const link = card("Negligence Rules")!;
    expect(link).toBeDefined();
    expect(link.getAttribute("href")).toBe("/kb/liability-guide?reference=negligence&state=FL#liability-state-rules");
    const match = link.querySelector('[data-resource-content-match="true"]')!;
    expect(match.textContent?.toLowerCase()).toContain("pure");
    expect(match.textContent).toContain("Florida (FL)");
    expect(match.textContent).toContain("Matching reference");
    expect(match.textContent).toContain("checked");
    expect(host.textContent).toContain("review the full page, sources and applicability");
    expect(link.querySelector("a, button")).toBeNull();
  });
  it("uses matching Pennsylvania selection and restores original legal routes without search", async () => {
    await search("Pennsylvania causal");
    expect(card("Negligence Rules")?.getAttribute("href")).toBe("/kb/liability-guide?reference=negligence&state=PA#liability-state-rules");
    await search("Maryland following");
    expect(card("Traffic Laws")?.getAttribute("href")).toBe("/kb/liability-guide?reference=traffic&state=MD#liability-traffic-laws");
    await search("");
    expect(card("Negligence Rules")?.getAttribute("href")).toBe(NEGLIGENCE_RESOURCE_HREF);
    expect(card("Traffic Laws")?.getAttribute("href")).toBe(TRAFFIC_RESOURCE_HREF);
    expect(host.querySelectorAll('[data-resource-content-match="true"]')).toHaveLength(0);
  });
  it("retains categories with content search and restores the five featured calculators on reset", async () => {
    await search("pure");
    expect(card("Negligence Rules")).toBeDefined();
    await click("Featured calculators");
    expect(host.textContent).toContain("No reference resources match");
    await click("Reset search and category");
    expect(host.querySelectorAll('section[aria-label="Featured calculators"] a')).toHaveLength(5);
    expect(host.querySelector("#reference-hub-search")?.getAttribute("aria-describedby")).toBe("reference-hub-search-help");
    expect(host.querySelectorAll('[data-resource-content-match="true"]')).toHaveLength(0);
  });
  it("finds non-legal definitions, anatomy components and link access help in actual page copy", async () => {
    await search("ERISA employer-sponsored");
    expect(card("Glossary")?.getAttribute("href")).toBe("/kb/glossary");
    expect(card("Glossary")?.querySelector('[data-resource-content-match="true"]')?.textContent).toContain("Employee Retirement Income Security Act");
    await search("rear window defroster");
    expect(card("Vehicle Anatomy")?.getAttribute("href")).toBe("/kb/vehicle-anatomy");
    expect(card("Vehicle Anatomy")?.textContent).toContain("defroster");
    await search("request access team lead");
    expect(card("Resources & Links")?.textContent).toContain("access through your team lead");
  });
  it("accurately explains static content and preserves external anchors and audience restrictions", async () => {
    expect(host.querySelector("#reference-hub-search-help")?.textContent).toContain("static local page content");
    expect(host.querySelector("#reference-hub-search-help")?.textContent).toContain("Workspaces contribute static help only");
    expect(host.querySelector("#reference-hub-search-help")?.textContent).toContain("external app content are not searched");
    const dv = card("Diminished Value Calculator")!;
    expect(dv.target).toBe("_blank");
    expect(dv.rel).toBe("noopener noreferrer");
    await search("notebook page");
    expect(card("Claims Workspace")?.textContent).toContain("Static local help only");
    await search("BUILT_IN_FORGE_API_KEY");
    expect(host.querySelectorAll(".resource-card")).toHaveLength(0);
    fixture.preview = true;
    await act(async () => { root.render(React.createElement(ReferenceHub)); });
    await search("zero denominator");
    expect(card("Analytics")).toBeUndefined();
    fixture.user = null;
    await act(async () => { root.render(React.createElement(ReferenceHub)); });
    expect(host.querySelector("#reference-hub-search")).toBeNull();
  });
  it("uses opt-in theme groups and shared wide frame without modifying operational controls", () => {
    expect(host.querySelector(".resource-page-frame.reference-resource-hub")).not.toBeNull();
    expect(host.querySelector(".resource-page-header")).not.toBeNull();
    expect(host.querySelector('section[aria-label="Featured calculators"]')?.className).toContain("resource-tone-teal");
    expect(host.querySelector('section[aria-label="Liability & recovery"]')?.className).toContain("resource-tone-lavender");
    expect(host.querySelector('section[aria-label="Knowledge & policies"]')?.className).toContain("resource-tone-blue");
    expect(host.querySelectorAll(".resource-card")).toHaveLength(referenceResources({ authenticated: true, admin: true, isImpersonating: false }).length);
    expect(host.querySelector('a[href="/loss-intake"]')).toBeNull();
    expect(host.querySelector(".resource-filter-panel")).not.toBeNull();
  });
});
