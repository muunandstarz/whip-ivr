// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { referenceResources } from "../../../shared/claimsDeskNavigation";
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
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Network forbidden"); }));
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function render(node: React.ReactNode) { await act(async () => root.render(node)); }
async function click(node: HTMLElement | null) {
  expect(node).not.toBeNull();
  if (node!.tagName === "A") node!.addEventListener("click", event => event.preventDefault(), { once: true });
  await act(async () => node!.click());
}
async function pointer(node: HTMLElement, type: string, pointerType = "mouse") { await act(async () => node.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType }))); }
const sidebar = () => React.createElement(ClaimsDeskSidebar, { admin: f.user?.role === "admin", isImpersonating: !!f.preview, location: f.path, navigate: f.navigate, onNavigate: f.closed, intakeCount: 4, countLoading: false });
const disclosure = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('nav[aria-label="Claims Desk navigation"] button[aria-controls]')).find(button => button.textContent === label)!;
const panel = (button: HTMLButtonElement) => document.getElementById(button.getAttribute("aria-controls")!) as HTMLDivElement;
const groupLabels = ["Document Generator", "Calculators", "Reference Hub", "Claims Academy"];

describe("compact Claims Desk sidebar disclosures", () => {
  it.each(["admin", "handler", "preview"])("starts all parents collapsed, including active routes, for %s", async kind => {
    if (kind === "handler") f.user = { id: 124, role: "user" };
    if (kind === "preview") f.preview = { id: 7 };
    f.path = "/training"; f.search = "collection=tools";
    await render(sidebar());
    expect(container.querySelectorAll('button[aria-expanded="false"]')).toHaveLength(6);
    for (const label of groupLabels) {
      const button = disclosure(label);
      expect(button.type).toBe("button"); expect(button.hasAttribute("href")).toBe(false);
      expect(button.tabIndex).toBe(0); expect(button.className).toContain("focus-visible:ring-2");
      expect(button.className).toContain("min-h-11");
      expect(panel(button).hidden).toBe(true);
      expect(panel(button).getAttribute("aria-labelledby")).toBe(button.id);
    }
    expect(disclosure("Claims Academy").getAttribute("aria-current")).toBe("location");
    expect(container.querySelector('a[href="/training?collection=tools"]')?.getAttribute("aria-current")).toBe("page");
    expect(container.querySelector("a a, a button, button a")).toBeNull();
    expect(f.navigate).not.toHaveBeenCalled(); expect(f.closed).not.toHaveBeenCalled();
  });
  it("has unique disclosure and search IDs even with desktop and mobile sidebars mounted", async () => {
    await render(React.createElement(React.Fragment, null, sidebar(), sidebar()));
    const ids = Array.from(container.querySelectorAll("[id]")).map(node => node.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(container.querySelectorAll("label[for]")).toHaveLength(2);
    for (const button of container.querySelectorAll<HTMLButtonElement>("button[aria-controls]")) expect(panel(button)).not.toBeNull();
  });
  it.each(groupLabels)("click toggles %s without navigation or mobile closure", async label => {
    await render(sidebar()); const button = disclosure(label);
    await click(button); expect(button.getAttribute("aria-expanded")).toBe("true"); expect(panel(button).hidden).toBe(false);
    await click(button); expect(button.getAttribute("aria-expanded")).toBe("false"); expect(panel(button).hidden).toBe(true);
    expect(f.navigate).not.toHaveBeenCalled(); expect(f.closed).not.toHaveBeenCalled();
  });
  it.each(groupLabels)("pointer movement never opens %s and never closes a clicked group", async label => {
    await render(sidebar()); const button = disclosure(label);
    for (const pointerType of ["mouse", "pen", "touch"]) {
      await pointer(button, "pointerover", pointerType); expect(panel(button).hidden).toBe(true);
      await pointer(button.parentElement!, "pointerout", pointerType); expect(panel(button).hidden).toBe(true);
    }
    await click(button);
    for (const pointerType of ["mouse", "pen", "touch"]) {
      await pointer(button.parentElement!, "pointerout", pointerType); expect(panel(button).hidden).toBe(false);
      await pointer(button, "pointerover", pointerType); expect(panel(button).hidden).toBe(false);
    }
    await pointer(document.body, "pointerdown", "touch"); expect(panel(button).hidden).toBe(false);
    await click(document.body); expect(panel(button).hidden).toBe(true);
    await pointer(button, "pointerover"); expect(panel(button).hidden).toBe(true);
    expect(f.closed).not.toHaveBeenCalled(); expect(f.navigate).not.toHaveBeenCalled();
  });
  it("keeps a clicked group open during keyboard traversal and pointer exit until explicit dismissal", async () => {
    await render(sidebar()); const button = disclosure("Claims Academy");
    await click(button); const child = panel(button).querySelector<HTMLAnchorElement>("a")!;
    await act(async () => child.focus()); await pointer(button.parentElement!, "pointerout");
    expect(panel(button).hidden).toBe(false); expect(document.activeElement).toBe(child);
    await act(async () => container.querySelector<HTMLInputElement>("input")!.focus());
    expect(panel(button).hidden).toBe(false);
    await click(button);
    expect(panel(button).hidden).toBe(true);
  });
  it.each(["Enter", " "])("uses native button activation for %j, and Escape closes and restores focus", async key => {
    await render(sidebar()); const button = disclosure("Claims Academy");
    await act(async () => button.focus());
    // happy-dom does not synthesize native keyboard click defaults. Model the
    // browser's activation click after keydown/up, without custom app key logic.
    await act(async () => {
      button.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      button.dispatchEvent(new KeyboardEvent("keyup", { key, bubbles: true }));
      button.click();
    });
    expect(panel(button).hidden).toBe(false);
    const child = panel(button).querySelector<HTMLAnchorElement>("a")!;
    await act(async () => child.focus());
    await act(async () => child.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(panel(button).hidden).toBe(true); expect(document.activeElement).toBe(button);
    expect(f.navigate).not.toHaveBeenCalled(); expect(f.closed).not.toHaveBeenCalled();
  });
  it("ignores touch hover but supports click on touch/coarse pointers", async () => {
    await render(sidebar()); const button = disclosure("Calculators");
    await pointer(button, "pointerover", "touch"); expect(panel(button).hidden).toBe(true);
    await click(button); expect(panel(button).hidden).toBe(false); await click(button);
    const media = vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
    await pointer(button, "pointerover"); expect(panel(button).hidden).toBe(true);
    await click(button); expect(panel(button).hidden).toBe(false); media.mockRestore();
  });
  it("collapses on pathname and query-only changes, restores child focus, and never persists expansion", async () => {
    await render(sidebar()); const button = disclosure("Claims Academy"); await click(button);
    await act(async () => panel(button).querySelector<HTMLAnchorElement>("a")!.focus());
    f.path = "/training"; await render(sidebar());
    expect(panel(button).hidden).toBe(true); expect(document.activeElement).toBe(button);
    await click(button); f.search = "collection=tools"; await render(sidebar()); expect(panel(button).hidden).toBe(true);
    await click(button); await render(null); await render(sidebar());
    expect(panel(disclosure("Claims Academy")).hidden).toBe(true);
  });
  it("restores focused child to the trigger before outside dismissal", async () => {
    await render(sidebar()); const button = disclosure("Reference Hub"); await click(button);
    await act(async () => panel(button).querySelector<HTMLAnchorElement>("a")!.focus());
    await pointer(document.body, "pointerdown", "touch");
    expect(panel(button).hidden).toBe(false);
    await click(document.body);
    expect(panel(button).hidden).toBe(true); expect(document.activeElement).toBe(button);
  });
  it.each(["mouse", "touch", "pen"])("does not move an in-flow sibling before its completed %s click", async pointerType => {
    await render(sidebar());
    const reference = disclosure("Reference Hub"), academy = disclosure("Claims Academy");
    await click(reference);
    await click(disclosure("Liability & recovery"));
    await pointer(academy, "pointerdown", pointerType);
    expect(panel(reference).hidden).toBe(false);
    expect(panel(disclosure("Liability & recovery")).hidden).toBe(false);
    await pointer(academy, "pointerup", pointerType);
    expect(panel(reference).hidden).toBe(false);
    await click(academy);
    expect(panel(reference).hidden).toBe(true);
    expect(panel(disclosure("Liability & recovery")).hidden).toBe(true);
    expect(panel(academy).hidden).toBe(false);
    await click(academy); expect(panel(academy).hidden).toBe(true);
    expect(f.closed).not.toHaveBeenCalled(); expect(f.navigate).not.toHaveBeenCalled();
  });
});

describe("grouped tools, calculators and reference destinations", () => {
  it.each(["admin", "handler", "preview"])("derives all five calculators from Reference resources for %s", async kind => {
    if (kind === "handler") f.user = { id: 124, role: "user" };
    if (kind === "preview") f.preview = { id: 7 };
    f.path = "/pro-rata"; await render(sidebar()); const button = disclosure("Calculators");
    expect(button.getAttribute("aria-current")).toBe("location"); expect(panel(button).hidden).toBe(true);
    await click(button);
    const resources = referenceResources({ authenticated: true, admin: f.user.role === "admin", isImpersonating: !!f.preview }).filter(item => item.group === "Featured calculators");
    expect(Array.from(panel(button).querySelectorAll("a")).map(link => link.getAttribute("href"))).toEqual(resources.map(item => item.href));
    expect(resources).toHaveLength(5);
    const dv = panel(button).querySelector<HTMLAnchorElement>('a[target="_blank"]')!;
    expect(dv.href).toBe(resources.find(item => item.external)!.href); expect(dv.rel).toContain("noopener"); expect(dv.rel).toContain("noreferrer");
    expect(dv.textContent).toContain("Opens in a new tab"); await click(dv); expect(f.closed).toHaveBeenCalledOnce();
    for (const href of ["/loss-intake", "/medical-bill-review", "/claims-qa", "/tickets", "/mailroom", "/mail-bot"])
      expect(container.querySelector(`nav[aria-label="Claims Desk navigation"] a[href="${href}"]`)).toBeNull();
  });
  it.each(["admin", "handler", "preview"])("keeps Klutch/COI only under collapsed Document Generator and AvowPrint standalone for %s", async kind => {
    if (kind === "handler") f.user = { id: 124, role: "user" };
    if (kind === "preview") f.preview = { id: 7 };
    f.path = "/avowprint"; await render(sidebar()); const button = disclosure("Document Generator");
    expect(panel(button).hidden).toBe(true); await click(button);
    expect(panel(button).querySelector('a[href="/doc-generator"]')?.textContent).toBe("Open Document Generator");
    expect(panel(button).querySelectorAll('a[href="/kb/klutch-policy-documents"]')).toHaveLength(1);
    expect(panel(button).querySelectorAll('nav[aria-label="Certificates of insurance"]')).toHaveLength(1);
    const avow = container.querySelector<HTMLAnchorElement>('a[href="/avowprint"]')!;
    expect(avow.getAttribute("aria-current")).toBe("page");
    expect(avow.parentElement!.querySelector("button, section, ul")).toBeNull(); expect(avow.parentElement!.querySelectorAll("a")).toHaveLength(1);
    await click(button); expect(panel(button).hidden).toBe(true); await click(avow); expect(f.closed).toHaveBeenCalledOnce();
  });
  it("preserves advisory Klutch access and locked Liability forms in handler preview", async () => {
    f.preview = { id: 7 }; f.path = "/doc-generator"; f.native = false; await render(sidebar());
    const button = disclosure("Document Generator"); expect(button.getAttribute("aria-current")).toBe("location");
    await click(button);
    expect(panel(button).querySelector('a[href="/kb/acord-coi"]')).not.toBeNull();
    expect(panel(button).querySelector('a[href="/kb/metrocars-coi"]')).toBeNull();
    expect(panel(button).querySelector('a[href="/kb/metrocars-coi-original"]')).toBeNull();
    expect(panel(button).querySelectorAll('nav[aria-label="Certificates of insurance"] button[disabled]')).toHaveLength(2);
    expect(f.query).toHaveBeenCalledWith({ previewHandlerId: 7 });
    await click(panel(button).querySelector('a[href="/kb/acord-coi"]')); expect(f.closed).toHaveBeenCalledOnce();
  });
  it("opens Document Generator only from its explicit child, with the mobile callback intact", async () => {
    await render(sidebar()); const button = disclosure("Document Generator"); await click(button);
    expect(f.closed).not.toHaveBeenCalled(); await click(panel(button).querySelector('a[href="/doc-generator"]'));
    expect(f.closed).toHaveBeenCalledOnce(); expect(f.navigate).not.toHaveBeenCalled();
  });
  it.each(["/kb/klutch-policy-documents", "/kb/acord-coi", "/kb/metrocars-coi", "/kb/metrocars-coi-original"])("highlights the collapsed Document Generator parent on %s", async path => {
    f.path = path; await render(sidebar()); const button = disclosure("Document Generator");
    expect(button.getAttribute("aria-current")).toBe("location"); expect(panel(button).hidden).toBe(true);
  });
  it("uses URL-encoded exact Reference category shortcuts and selects only the current category", async () => {
    f.path = "/reference-hub"; f.search = `category=${encodeURIComponent("Liability & recovery")}`; await render(sidebar());
    const button = disclosure("Reference Hub"); expect(button.getAttribute("aria-current")).toBe("location"); await click(button);
    expect(Array.from(panel(button).querySelectorAll("a")).map(link => [link.textContent, link.getAttribute("href")])).toEqual([
      ["All resources", "/reference-hub"],
      ["Workspaces", "/reference-hub?category=Workspaces"],
      ...referenceResources({ authenticated: true, admin: true, isImpersonating: false }).filter(item => item.group === "Liability & recovery").map(item => [item.label, item.href]),
      ["Coverage Reference", "/kb/reference-hub"],
      ["Total Recon Repairs", "/kb/total-recon"],
      ...referenceResources({ authenticated: true, admin: true, isImpersonating: false }).filter(item => item.group === "Knowledge & policies" && !["Coverage Reference", "Total Recon Repairs"].includes(item.label)).map(item => [item.label, item.href]),
    ]);
    expect(panel(button).querySelectorAll('a[aria-current="page"]')).toHaveLength(0);
    await click(panel(button).querySelector('a[href="/kb/reference-hub"]')); expect(f.closed).toHaveBeenCalledOnce();
  });
  it("keeps the featured-calculator category active only in the existing Calculators family", async () => {
    f.path = "/reference-hub"; f.search = "category=Featured%20calculators"; await render(sidebar());
    expect(disclosure("Calculators").getAttribute("aria-current")).toBe("location");
    expect(disclosure("Reference Hub").hasAttribute("aria-current")).toBe(false);
    expect(panel(disclosure("Reference Hub")).querySelector('a[href="/pro-rata"]')).toBeNull();
  });
  it.each(["traffic", "negligence"])("marks exactly one active reference shortcut for %s", async mode => {
    f.path = "/kb/liability-guide"; f.search = `reference=${mode}&state=FL`; await render(sidebar());
    const button = disclosure("Reference Hub"); expect(button.getAttribute("aria-current")).toBe("location");
    expect(panel(button).hidden).toBe(true);
    const active = panel(button).querySelectorAll('a[aria-current="page"]');
    expect(active).toHaveLength(1); expect(active[0].getAttribute("href")).toContain(`reference=${mode}#`);
  });
  it.each(["Liability & recovery", "Knowledge & policies"])("keeps nested %s click-controlled, with Escape contained and focus restored", async label => {
    await render(sidebar()); const reference = disclosure("Reference Hub");
    await click(reference); const button = disclosure(label);
    for (const pointerType of ["mouse", "pen", "touch"]) {
      await pointer(button, "pointerover", pointerType); expect(panel(button).hidden).toBe(true);
    }
    await click(button); expect(panel(button).hidden).toBe(false);
    await pointer(button.parentElement!, "pointerout"); expect(panel(button).hidden).toBe(false);
    const child = panel(button).querySelector<HTMLAnchorElement>("a")!;
    expect(button.className).toContain("min-h-11"); expect(child.className).toContain("min-h-11");
    await act(async () => {
      child.focus();
      child.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(panel(button).hidden).toBe(true); expect(document.activeElement).toBe(button);
    expect(panel(reference).hidden).toBe(false);
    await pointer(button, "pointerover"); expect(panel(button).hidden).toBe(true);
    await click(button); await click(button); expect(panel(button).hidden).toBe(true);
    expect(f.closed).not.toHaveBeenCalled(); expect(f.navigate).not.toHaveBeenCalled();
  });
  it("resets nested reference disclosure state when the parent closes", async () => {
    await render(sidebar()); const reference = disclosure("Reference Hub"); await click(reference);
    const liability = disclosure("Liability & recovery"); await click(liability);
    await act(async () => panel(liability).querySelector<HTMLAnchorElement>("a")!.focus());
    expect(panel(liability).hidden).toBe(false); await click(reference);
    expect(document.activeElement).toBe(reference);
    expect(panel(liability).hidden).toBe(true); await click(reference);
    expect(panel(reference).hidden).toBe(false); expect(liability.getAttribute("aria-expanded")).toBe("false");
  });
  it("closes the Reference Hub parent and nested groups on pathname and query-only transitions", async () => {
    await render(sidebar()); const reference = disclosure("Reference Hub");
    for (const transition of [() => { f.path = "/kb/liability-guide"; }, () => { f.search = "reference=traffic"; }]) {
      await click(reference); const liability = disclosure("Liability & recovery"); await click(liability);
      await act(async () => panel(liability).querySelector<HTMLAnchorElement>("a")!.focus());
      transition(); await render(sidebar());
      expect(panel(reference).hidden).toBe(true); expect(panel(liability).hidden).toBe(true);
      expect(document.activeElement).toBe(reference);
    }
    expect(f.closed).not.toHaveBeenCalled(); expect(f.navigate).not.toHaveBeenCalled();
  });
  it.each(["lou-calculator", "subro-demand", "tl-settlement"])("highlights only the exact calculator child for tab %s", async tab => {
    f.path = "/doc-generator"; f.search = `tab=${tab}`; await render(sidebar());
    const button = disclosure("Calculators"); expect(button.getAttribute("aria-current")).toBe("location");
    expect(panel(button).hidden).toBe(true); await click(button);
    expect(panel(button).querySelectorAll('a[aria-current="page"]')).toHaveLength(1);
    expect(panel(button).querySelector('a[aria-current="page"]')?.getAttribute("href")).toBe(`/doc-generator?tab=${tab}`);
    expect(panel(disclosure("Document Generator")).querySelector('a[href="/doc-generator"]')?.hasAttribute("aria-current")).toBe(false);
  });
  it("keeps Academy Training and Tools as the only two inline children", async () => {
    await render(sidebar()); const button = disclosure("Claims Academy"); await click(button);
    expect(panel(button).classList.contains("ml-5")).toBe(true);
    expect(Array.from(panel(button).querySelectorAll("a")).map(link => [link.textContent, link.getAttribute("href")])).toEqual([["Training", "/training"], ["Tools", "/training?collection=tools"]]);
  });
  it.each(["/training", "/training?collection=tools"])("closes mobile navigation only when Academy child %s is selected", async href => {
    await render(sidebar()); await click(disclosure("Claims Academy")); await click(container.querySelector(`a[href="${href}"]`));
    expect(f.closed).toHaveBeenCalledOnce(); expect(f.navigate).not.toHaveBeenCalled();
  });
  it.each([["", "/training"], ["?collection=tools", "/training?collection=tools"], ["?collection=tools&video=klutch-coi", "/training?collection=tools"], ["?collection=lessons", "/training"], ["?collection=unknown", "/training"], ["?collection=tools&collection=tools", "/training"], ["?collection=tools&collection=lessons", "/training"]])("selects one Academy child for query %s without auto-opening", async (search, href) => {
    f.path = "/training"; f.search = search; await render(sidebar()); const button = disclosure("Claims Academy");
    expect(panel(button).hidden).toBe(true);
    const active = panel(button).querySelectorAll('a[aria-current="page"]'); expect(active).toHaveLength(1); expect(active[0].getAttribute("href")).toBe(href);
  });
  it("updates query-only Academy selection and does not activate unrelated paths", async () => {
    f.path = "/training"; await render(sidebar()); const button = disclosure("Claims Academy");
    const activeHref = () => panel(button).querySelector('a[aria-current="page"]')?.getAttribute("href");
    expect(activeHref()).toBe("/training"); f.search = "collection=tools"; await render(sidebar()); expect(activeHref()).toBe("/training?collection=tools");
    f.path = "/training-unrelated"; await render(sidebar()); expect(activeHref()).toBeUndefined(); expect(button.hasAttribute("aria-current")).toBe(false);
  });
  it("keeps document links in workspace presentation and highlights exact certificate routes", async () => {
    f.path = "/kb/metrocars-coi-original"; await render(React.createElement(DocumentWorkspaceNavigation));
    expect(container.querySelector('a[aria-current="page"]')?.getAttribute("href")).toBe(f.path);
    expect(container.querySelector('a[href="/kb/klutch-policy-documents"]')).not.toBeNull(); expect(container.textContent).toContain("Use only as permitted.");
  });
  it("retains narrow certificate layouts without changing wide certificate pages", async () => {
    await render(React.createElement(DocumentWorkspaceNavigation)); const nav = container.querySelector('nav[aria-label="Certificates of insurance"]')!;
    expect(nav.className).not.toContain("grid-cols-3"); expect(nav.querySelector("a span")?.className).toContain("break-words"); expect(nav.querySelectorAll("a")).toHaveLength(3);
    await render(React.createElement(CertificateNavigation)); expect(container.querySelector('nav[aria-label="Certificates of insurance"]')?.className).toContain("sm:grid-cols-3");
  });
  it("shows genuine compact SDK readiness without decorative animation", async () => {
    await render(sidebar()); const phone = container.querySelector('a[href="/softphone"]')!;
    expect(phone.className).toContain("min-h-12"); expect(phone.textContent).toContain("Ready");
    f.ready = false; await render(sidebar()); expect(phone.textContent).toContain("Not connected");
    f.error = "offline"; await render(sidebar()); expect(phone.textContent).toContain("Unavailable"); expect(phone.className).not.toMatch(/animate|wiggle/);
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
