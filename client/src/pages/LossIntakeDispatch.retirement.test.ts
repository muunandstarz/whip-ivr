// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { referenceResources } from "@shared/claimsDeskNavigation";
const m = vi.hoisted(() => ({ user: { id: 7, role: "admin", handlerProfileId: null } as any, preview: null as any, calls: vi.fn() }));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: m.user }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({ useImpersonation: () => ({ impersonating: m.preview, isImpersonating: !!m.preview }) }));
vi.mock("@/components/WhipLayout", () => ({ default: ({ children }: any) => React.createElement("main", null, children) }));
vi.mock("@/lib/trpc", () => ({ trpc: new Proxy({}, { get(_target, key) { m.calls(key); throw new Error(`Retired route accessed ${String(key)}`); } }) }));
vi.mock("wouter", () => ({ Link: ({ href, children, ...props }: any) => React.createElement("a", { href, ...props }, children) }));
// Use the actual legacy route export. Lifecycle is intentionally not mocked.
import LossIntake from "./LossIntake";
let root: Root, container: HTMLDivElement;
beforeEach(() => {
  m.user = { id: 7, role: "admin", handlerProfileId: null }; m.preview = null; m.calls.mockClear();
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.history.replaceState(null, "", "/loss-intake?status=open&handler=7");
  window.sessionStorage.setItem('loss-intake-dispatch:view:[7,"admin",null,false]', "processors");
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); window.sessionStorage.clear(); vi.unstubAllGlobals(); });
describe("retired Loss Intake Dispatch legacy route", () => {
  it.each(["admin", "handler", "preview", "signed-out"])("shows inert retirement notice and sensible Home for %s", async kind => {
    if (kind === "handler") m.user = { id: 8, role: "user", handlerProfileId: 4 };
    if (kind === "preview") m.preview = { id: 3, name: "Synthetic" };
    if (kind === "signed-out") m.user = null;
    await act(async () => root.render(React.createElement(LossIntake)));
    expect(container.querySelector("h1")?.textContent).toBe("Loss Intake Dispatch is retired");
    expect(container.textContent).toContain("no longer active");
    expect(container.textContent).toContain("Existing history has been retained");
    expect(container.textContent).toContain("Ordinary IVR Intake, call routing and callbacks are unchanged");
    expect(container.textContent).toContain("four Eastern business-hour callback SLA");
    const home = container.querySelector<HTMLAnchorElement>("a");
    expect(home?.textContent).toBe("Home"); expect(home?.getAttribute("href")).toBe(kind === "admin" ? "/" : "/my-dashboard");
    expect(container.querySelector('[role="tablist"], input, [role="dialog"], button')).toBeNull();
    expect(m.calls).not.toHaveBeenCalled();
  });
  it("does not mount queries even after a viewer or remembered-tab change", async () => {
    await act(async () => root.render(React.createElement(LossIntake)));
    m.preview = { id: 30002, name: "Synthetic" };
    await act(async () => root.render(React.createElement(LossIntake)));
    m.preview = null; m.user = { id: 9, role: "user", handlerProfileId: 6 };
    await act(async () => root.render(React.createElement(LossIntake)));
    expect(m.calls).not.toHaveBeenCalled();
    expect(container.querySelector("h1")?.textContent).toContain("retired");
  });
  it.each([false, true])("removes only retired resource discovery (preview %s)", preview => {
    const paths = referenceResources({ authenticated: true, admin: true, isImpersonating: preview }).map(resource => resource.href);
    expect(paths).not.toContain("/loss-intake");
    for (const path of ["/medical-bill-review", "/rental-handoff", "/claims-workspace", "/kb/markets", "/pro-rata"]) expect(paths).toContain(path);
  });
  it("keeps ordinary /intake on its existing workspace and legacy route on its retired export", () => {
    const routes = readFileSync(resolve(process.cwd(), "client/src/App.tsx"), "utf8");
    expect(routes).toContain('<Route path="/intake" component={IntakeWorkspace} />');
    expect(routes).toContain('<Route path="/loss-intake" component={LossIntake} />');
    expect(readFileSync(resolve(process.cwd(), "client/src/pages/LossIntake.tsx"), "utf8")).toContain('export { default } from "./LossIntakeDispatch"');
  });
});
