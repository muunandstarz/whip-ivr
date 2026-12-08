// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ user: { id: 123, role: "admin", handlerProfileId: null } as any, preview: null as any, path: "/", search: "", ready: true, error: null as string | null, state: "idle", native: true, query: vi.fn(), navigate: vi.fn(), closed: vi.fn(), scripts: vi.fn(), mail: vi.fn(), success: vi.fn(), toastError: vi.fn() }));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: f.user }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({ useImpersonation: () => ({ impersonating: f.preview, isImpersonating: !!f.preview }) }));
vi.mock("@/contexts/SoftphoneContext", () => ({ useSoftphone: () => ({ sdkReady: f.ready, sdkError: f.error, callState: f.state }) }));
vi.mock("wouter", () => ({ useLocation: () => [f.path, f.navigate], useSearch: () => f.search, Link: ({ href, children, ...props }: any) => React.createElement("a", { href, ...props }, children) }));
vi.mock("@/components/WhipLayout", () => ({ default: ({ children }: any) => React.createElement("main", null, children) }));
vi.mock("@/components/DashboardAnnouncementCard", () => ({ default: () => React.createElement("div", null, "Team Updates panel") }));
vi.mock("sonner", () => ({ toast: { success: f.success, error: f.toastError } }));
vi.mock("@/lib/trpc", () => ({ trpc: {
  kb: { certificateAccess: { useQuery: (input: any) => { f.query(input); return { data: { viewerId: f.user?.id, effectiveHandlerId: f.preview?.id ?? f.user?.handlerProfileId ?? null, isImpersonating: !!f.preview, canUseOriginalMetroCarsCoi: f.native }, isError: false }; } } },
  auth: { me: { useQuery: () => ({ data: f.user }) } },
  settings: { getCallScripts: { useQuery: f.scripts }, getMailFeatureControls: { useQuery: f.mail }, updateCallScript: { useMutation: () => ({ mutate: vi.fn() }) }, updateMailFeatureControls: { useMutation: () => ({ mutate: vi.fn() }) } }
} }));
import ClaimsDeskSidebar from "./ClaimsDeskSidebar";
import DocumentWorkspaceNavigation from "./DocumentWorkspaceNavigation";
import CertificateNavigation from "./CertificateNavigation";
import Settings, { settingsInitialTab } from "../pages/Settings";
import IVRSetup from "../pages/IVRSetup";
let root: Root, container: HTMLDivElement;
beforeEach(() => {
  Object.assign(f, { user: { id: 123, role: "admin", handlerProfileId: null }, preview: null, path: "/", search: "", ready: true, error: null, state: "idle", native: true });
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  f.scripts.mockReset().mockReturnValue({ data: [], refetch: vi.fn() }); f.mail.mockReset().mockReturnValue({ data: { mailroomEnabled: false, mailBotEnabled: false }, refetch: vi.fn() }); f.query.mockClear(); f.closed.mockClear(); f.navigate.mockClear(); f.success.mockClear(); f.toastError.mockClear();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
async function render(node: React.ReactNode) { await act(async () => root.render(node)); }
async function click(node: HTMLElement | null) { expect(node).not.toBeNull(); await act(async () => node!.click()); }
const sidebar = () => React.createElement(ClaimsDeskSidebar, { admin: f.user?.role === "admin", isImpersonating: !!f.preview, location: f.path, navigate: f.navigate, onNavigate: f.closed, intakeCount: 4, countLoading: false });
describe("Document tools nested in actual Claims Desk navigation", () => {
  it.each(["admin", "handler", "preview"])("restores only Pro Rata directly for %s", async kind => {
    if (kind === "handler") f.user = { id: 124, role: "user" };
    if (kind === "preview") f.preview = { id: 7 };
    f.path = "/pro-rata"; await render(sidebar());
    const nav = container.querySelector('nav[aria-label="Claims Desk navigation"]')!;
    const calculator = nav.querySelector('a[href="/pro-rata"]')!;
    expect(calculator.textContent).toContain("Pro Rata Calculator");
    expect(calculator.getAttribute("aria-current")).toBe("page");
    for (const href of ["/loss-intake", "/medical-bill-review", "/kb/liability-guide", "/kb/denied-escalation", "/kb/total-recon", "/claims-qa", "/tickets", "/mailroom", "/mail-bot"])
      expect(nav.querySelector(`a[href="${href}"]`)).toBeNull();
    expect(nav.querySelector('a[href="/reference-hub"]')).not.toBeNull();
    await click(calculator); expect(f.closed).toHaveBeenCalledOnce();
  });
  it.each(["admin", "handler", "preview"])("keeps policy and COI tools only under Document Generator for %s", async kind => {
    if (kind === "handler") f.user = { id: 124, role: "user" };
    if (kind === "preview") f.preview = { id: 7 };
    for (const path of ["/", "/avowprint"]) {
      f.path = path; await render(sidebar());
      const nav = container.querySelector('nav[aria-label="Claims Desk navigation"]')!;
      const documents = nav.querySelector('a[href="/doc-generator"]')!.parentElement!.parentElement!;
      const avow = nav.querySelector('a[href="/avowprint"]')!.parentElement!.parentElement!;
      expect(nav.querySelectorAll('[aria-controls="claims-desk-document-tools"]')).toHaveLength(1);
      expect(nav.querySelectorAll('#claims-desk-document-tools')).toHaveLength(1);
      expect(nav.querySelectorAll('a[href="/kb/klutch-policy-documents"]')).toHaveLength(1);
      expect(nav.querySelectorAll('nav[aria-label="Certificates of insurance"]')).toHaveLength(1);
      expect(documents.querySelector('a[href="/kb/klutch-policy-documents"]')).not.toBeNull();
      expect(documents.querySelector('nav[aria-label="Certificates of insurance"]')).not.toBeNull();
      expect(avow.querySelector('button, #claims-desk-document-tools, section[aria-label="Policy documents and certificates"]')).toBeNull();
      expect(avow.querySelectorAll('a')).toHaveLength(1);
      const toggle = documents.querySelector<HTMLButtonElement>('[aria-controls="claims-desk-document-tools"]')!;
      await click(toggle);
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(nav.querySelector('#claims-desk-document-tools')).toBeNull();
      expect(nav.querySelector('a[href="/avowprint"]')).not.toBeNull();
      await click(toggle);
      expect(nav.querySelectorAll('#claims-desk-document-tools')).toHaveLength(1);
      expect(documents.querySelector('nav[aria-label="Certificates of insurance"]')).not.toBeNull();
    }
    expect(f.navigate).not.toHaveBeenCalled(); expect(f.closed).not.toHaveBeenCalled();
    await click(container.querySelector('a[href="/avowprint"]'));
    expect(f.closed).toHaveBeenCalledOnce();
  });
  it("shows certificates from Home by default, can collapse them, and keeps Training reachable", async () => {
    await render(sidebar());
    const toggle = container.querySelector<HTMLButtonElement>('[aria-controls="claims-desk-document-tools"]')!;
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    for (const href of ["/kb/klutch-policy-documents", "/kb/acord-coi", "/kb/metrocars-coi", "/kb/metrocars-coi-original"]) expect(container.querySelector(`#claims-desk-document-tools a[href="${href}"]`)).not.toBeNull();
    expect(container.querySelector("a a, a button")).toBeNull(); expect(container.querySelector('a[href="/training"]')).not.toBeNull();
    await click(container.querySelector('a[href="/kb/acord-coi"]')); expect(f.closed).toHaveBeenCalledOnce();
    await click(toggle); expect(container.querySelector("#claims-desk-document-tools")).toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await click(toggle); expect(container.querySelector('a[href="/kb/acord-coi"]')).not.toBeNull();
  });
  it("preserves advisory Klutch access and locked Liability forms for handler preview", async () => {
    f.preview = { id: 7 }; f.path = "/doc-generator"; f.native = false; await render(sidebar());
    expect(container.querySelector('a[href="/kb/acord-coi"]')).not.toBeNull();
    expect(container.querySelector('a[href="/kb/metrocars-coi"]')).toBeNull();
    expect(container.querySelector('a[href="/kb/metrocars-coi-original"]')).toBeNull();
    expect(container.querySelectorAll('nav[aria-label="Certificates of insurance"] button[disabled]')).toHaveLength(2);
    expect(f.query).toHaveBeenCalledWith({ previewHandlerId: 7 });
  });
  it("makes document links available in workspace presentation and highlights exact certificate routes", async () => {
    f.path = "/kb/metrocars-coi-original"; await render(React.createElement(DocumentWorkspaceNavigation));
    expect(container.querySelector('a[aria-current="page"]')?.getAttribute("href")).toBe(f.path);
    expect(container.querySelector('a[href="/kb/klutch-policy-documents"]')).not.toBeNull();
    expect(container.textContent).toContain("Use only as permitted.");
  });
  it("stacks certificate labels inside narrow Document Generator navigation without changing wide certificate pages", async () => {
    await render(React.createElement(DocumentWorkspaceNavigation));
    const nav = container.querySelector('nav[aria-label="Certificates of insurance"]')!;
    expect(nav.className).not.toContain("grid-cols-3");
    expect(nav.querySelector("a span")?.className).toContain("break-words");
    expect(nav.querySelectorAll("a")).toHaveLength(3);
    await render(React.createElement(CertificateNavigation));
    expect(container.querySelector('nav[aria-label="Certificates of insurance"]')?.className).toContain("sm:grid-cols-3");
  });
  it("shows genuine SDK readiness and compact status without decorative animation", async () => {
    await render(sidebar()); let phone = container.querySelector('a[href="/softphone"]')!;
    expect(phone.className).toContain("min-h-12"); expect(phone.className).not.toContain("76px"); expect(phone.textContent).toContain("Ready");
    f.ready = false; await render(sidebar()); expect(phone.textContent).toContain("Not connected");
    f.error = "offline"; await render(sidebar()); expect(phone.textContent).toContain("Unavailable");
    expect(phone.className).not.toMatch(/animate|wiggle/);
  });
});
describe("Claims Academy sidebar disclosure", () => {
  it.each(["admin", "handler", "preview"])("has exactly two indented children under LEARN for %s", async kind => {
    if (kind === "handler") f.user = { id: 124, role: "user" };
    if (kind === "preview") f.preview = { id: 7 };
    f.path = "/training";
    await render(sidebar());
    const learn = container.querySelector('section[aria-label="LEARN"]')!;
    const toggle = learn.querySelector<HTMLButtonElement>("button")!;
    expect(toggle.textContent).toBe("Claims Academy");
    expect(toggle.type).toBe("button");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.hasAttribute("href")).toBe(false);
    expect(toggle.hasAttribute("aria-current")).toBe(false);
    const children = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    expect(children.hidden).toBe(false);
    expect(children.classList.contains("ml-5")).toBe(true);
    expect(Array.from(children.querySelectorAll("a")).map(link => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Training", "/training"], ["Tools", "/training?collection=tools"],
    ]);
    expect(learn.querySelectorAll("a")).toHaveLength(2);
    expect(learn.querySelector("a button, button a")).toBeNull();
  });
  it("uses a keyboard-focusable native disclosure without navigating or closing mobile navigation", async () => {
    await render(sidebar());
    const toggle = container.querySelector<HTMLButtonElement>('section[aria-label="LEARN"] button')!;
    const children = document.getElementById(toggle.getAttribute("aria-controls")!)!;
    expect(toggle.tabIndex).toBe(0);
    expect(toggle.className).toContain("focus-visible:ring-2");
    toggle.focus();
    expect(document.activeElement).toBe(toggle);
    // Native buttons synthesize click for Enter/Space; no custom key handler is needed.
    await click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(children.hidden).toBe(true);
    expect(document.activeElement).toBe(toggle);
    await click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(children.hidden).toBe(false);
    expect(f.navigate).not.toHaveBeenCalled();
    expect(f.closed).not.toHaveBeenCalled();
  });
  it.each(["/training", "/training?collection=tools"])("closes mobile navigation only when child %s is selected", async href => {
    await render(sidebar());
    await click(container.querySelector(`section[aria-label="LEARN"] a[href="${href}"]`));
    expect(f.closed).toHaveBeenCalledOnce();
    expect(f.navigate).not.toHaveBeenCalled();
  });
  it.each([
    ["", "/training"],
    ["?collection=tools", "/training?collection=tools"],
    ["?collection=tools&video=klutch-coi", "/training?collection=tools"],
    ["?collection=lessons", "/training"],
    ["?collection=unknown", "/training"],
    ["?collection=tools&collection=tools", "/training"],
    ["?collection=tools&collection=lessons", "/training"],
  ])("selects exactly one child for pathname-only routing and query %s", async (search, href) => {
    f.path = "/training"; f.search = search;
    await render(sidebar());
    const active = container.querySelectorAll('section[aria-label="LEARN"] a[aria-current="page"]');
    expect(active).toHaveLength(1);
    expect(active[0].getAttribute("href")).toBe(href);
  });
  it("updates on query-only changes and does not activate children on unrelated paths", async () => {
    f.path = "/training";
    await render(sidebar());
    const activeHref = () => container.querySelector('section[aria-label="LEARN"] a[aria-current="page"]')?.getAttribute("href");
    expect(activeHref()).toBe("/training");
    f.search = "collection=tools"; await render(sidebar());
    expect(activeHref()).toBe("/training?collection=tools");
    f.search = ""; await render(sidebar());
    expect(activeHref()).toBe("/training");
    f.path = "/training-unrelated"; f.search = "collection=tools"; await render(sidebar());
    expect(activeHref()).toBeUndefined();
    f.path = "/reference-hub"; await render(sidebar());
    expect(activeHref()).toBeUndefined();
    expect(container.querySelector('a[href="/reference-hub"]')?.getAttribute("aria-current")).toBe("page");
  });
});
describe("IVR Setup is the native-admin Settings workspace", () => {
  it.each(["scripts", "ivr", "features", "team-updates"])("recognizes the Settings deep link %s", async tab => {
    f.search = `?tab=${tab}`; await render(React.createElement(Settings));
    expect(container.querySelector('[role="tab"][data-state="active"]')?.getAttribute("aria-controls")).toContain(tab);
  });
  it("retains old IVR bookmarks as the same gated Settings IVR tab", async () => {
    await render(React.createElement(IVRSetup)); expect(container.textContent).toContain("IVR Setup — Aircall Webhook");
    expect(container.textContent).not.toContain("MJ Badua and Daryl Ochate");
  });
  it.each(["handler", "preview", "signed-out"])("blocks IVR detail and settings queries for %s", async kind => {
    if (kind === "handler") f.user = { id: 124, role: "user" };
    if (kind === "preview") f.preview = { id: 7 };
    if (kind === "signed-out") f.user = null;
    await render(React.createElement(IVRSetup));
    expect(container.textContent).toContain("Access restricted"); expect(container.textContent).not.toContain("Webhook Endpoint");
    expect(f.scripts).toHaveBeenCalledWith(undefined, { enabled: false }); expect(f.mail).toHaveBeenCalledWith(undefined, { enabled: false });
  });
  it("updates direct Settings navigation without a full page reload", async () => {
    await render(React.createElement(Settings)); f.search = "?tab=ivr"; await render(React.createElement(Settings));
    expect(container.textContent).toContain("Webhook Endpoint");
  });
  it("reports clipboard failure instead of false success", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error("blocked")) } });
    await render(React.createElement(IVRSetup)); await click(container.querySelector('[aria-label="Copy endpoint"]'));
    expect(f.success).not.toHaveBeenCalled(); expect(f.toastError).toHaveBeenCalledOnce();
  });
  it("falls back safely for unknown tab names", () => { expect(settingsInitialTab("anything")).toBe("scripts"); expect(settingsInitialTab(null)).toBe("scripts"); });
});
