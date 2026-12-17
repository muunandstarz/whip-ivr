// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLAIMS_PULSE_URL,
  claimsDeskGroups,
  intakeSearchPath,
  isReturnableIntake,
  navItemActive,
  referenceResources,
  RETURNABLE_INTAKE_QUERY,
  returnableIntakeCount,
  softphoneStatus,
  userInitials,
} from "@shared/claimsDeskNavigation";
const fixture = vi.hoisted(() => ({
  sdkReady: false,
  sdkError: null as string | null,
  callState: "idle" as any,
  location: "/",
  user: { id: 123, role: "admin", handlerProfileId: null } as { id: number; role: string; handlerProfileId: number | null } | null,
  impersonating: null as { id: number } | null,
  certificateQuery: vi.fn(),
}));
vi.mock("@/contexts/SoftphoneContext", () => ({ useSoftphone: () => fixture }));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: fixture.user }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({ impersonating: fixture.impersonating, isImpersonating: !!fixture.impersonating }),
}));
vi.mock("@/lib/trpc", () => ({ trpc: { kb: { certificateAccess: { useQuery: fixture.certificateQuery } } } }));
vi.mock("wouter", () => ({
  useLocation: () => [fixture.location, vi.fn()],
  useSearch: () => fixture.location.split("?")[1] ?? "",
  Link: ({ href, children, ...props }: any) =>
    React.createElement("a", { href, ...props }, children),
}));
import ClaimsDeskSidebar from "./ClaimsDeskSidebar";
vi.stubGlobal("React", React);
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const defaultProps = {
  admin: true,
  isImpersonating: false,
  location: "/",
  navigate: vi.fn(),
  onNavigate: vi.fn(),
  intakeCount: 12 as number | null,
  countLoading: false,
};
function sidebar(props: Partial<typeof defaultProps> = {}) {
  const resolved = { ...defaultProps, ...props };
  fixture.location = resolved.location;
  if (fixture.user) fixture.user.role = resolved.admin ? "admin" : "user";
  fixture.impersonating = resolved.isImpersonating ? { id: 7 } : null;
  const node = document.createElement("div");
  node.innerHTML = renderToStaticMarkup(
    React.createElement(ClaimsDeskSidebar, resolved)
  );
  return node;
}
beforeEach(() => {
  Object.assign(fixture, {
    sdkReady: false,
    sdkError: null,
    callState: "idle",
    location: "/",
    user: { id: 123, role: "admin", handlerProfileId: null },
    impersonating: null,
  });
  vi.clearAllMocks();
  fixture.certificateQuery.mockReset().mockImplementation(() => ({
    data: {
      viewerId: fixture.user?.id,
      effectiveHandlerId: fixture.impersonating?.id ?? fixture.user?.handlerProfileId ?? null,
      isImpersonating: !!fixture.impersonating,
      canUseOriginalMetroCarsCoi: true,
    },
    isError: false,
  }));
});
describe("Claims Desk sidebar navigation", () => {
  it.each([
    [true, false, "/"],
    [true, true, "/my-dashboard"],
    [false, false, "/my-dashboard"],
  ] as const)(
    "orders the exact groups and routes for admin=%s preview=%s",
    (admin, isImpersonating, home) => {
      const groups = claimsDeskGroups(admin, isImpersonating);
      expect(groups.map(group => group.label)).toEqual([
        "WORK",
        "TOOLS",
        "LEARN",
      ]);
      expect(
        groups.flatMap(group => group.items.map(item => item.label))
      ).toEqual([
        "Home",
        "Intake Records",
        "Call Performance",
        "Document Generator",
        "AvowPrint by Whip",
        "Calculators",
        "Reference Hub",
        "Claims Academy",
      ]);
      expect(groups[2].items[0].children).toEqual([
        { href: "/training", label: "Training" },
        { href: "/training?collection=tools", label: "Tools" },
      ]);
      expect(groups[0].items[0].href).toBe(home);
      expect(
        Array.from(
          sidebar({ admin, isImpersonating }).querySelectorAll("a")
        ).map(a => a.getAttribute("href"))
      ).toEqual([
        CLAIMS_PULSE_URL,
        "/softphone",
        "/?callbacks=1",
        home,
        "/intake?return=1",
        "/call-tracking",
        "/doc-generator",
        "/kb/klutch-policy-documents",
        "/kb/acord-coi",
        ...(admin && !isImpersonating ? ["/kb/metrocars-coi", "/kb/metrocars-coi-original"] : []),
        "/avowprint",
        "/pro-rata",
        "/doc-generator?tab=lou-calculator",
        "https://dvcalc-unkzbfqd.manus.space/agent-login",
        "/doc-generator?tab=subro-demand",
        "/doc-generator?tab=tl-settlement",
        "/reference-hub",
        "/reference-hub?category=Workspaces",
        ...referenceResources({ authenticated: true, admin, isImpersonating }).filter(item => item.group === "Liability & recovery").map(item => item.href),
        "/kb/reference-hub",
        "/kb/total-recon",
        ...referenceResources({ authenticated: true, admin, isImpersonating }).filter(item => item.group === "Knowledge & policies" && !["Coverage Reference", "Total Recon Repairs"].includes(item.label)).map(item => item.href),
        "/training",
        "/training?collection=tools",
      ]);
    }
  );
  it("opens only the exact Claims Pulse artifact independently with opener protection", () => {
    const link = sidebar().querySelector<HTMLAnchorElement>(
      `a[href="${CLAIMS_PULSE_URL}"]`
    )!;
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
    expect(link.rel).toContain("noreferrer");
    expect(link.textContent).toContain("Claims Pulse");
    expect(link.textContent).toContain("Dashboards and reports");
    expect(sidebar().textContent).not.toContain(
      "Handler Productivity Dashboard"
    );
  });
  it("does not put hidden or relocated tools in the sidebar", () => {
    const content = sidebar().innerHTML;
    for (const path of [
      "/tickets",
      "/claims-qa",
      "/loss-intake",
      "/medical-bill-review",
      "/handler-queue",
      "/callback-log",
      "/mailroom",
      "/mail-bot",
      "/rental-handoff",
      "/claims-workspace",
    ])
      expect(content).not.toContain(`href="${path}`);
    expect(content).not.toContain("Submit ticket");
  });
  it.each([[true, false, 3], [true, true, 1], [false, false, 1]] as const)(
    "keeps nested documents collapsed without broadening certificate permissions for admin=%s preview=%s",
    (admin, isImpersonating, allowedCount) => {
      const node = sidebar({ admin, isImpersonating });
      const toggle = Array.from(node.querySelectorAll("button[aria-controls]")).find(button => button.textContent === "Document Generator")!;
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      const documents = node.querySelector<HTMLDivElement>(`[id="${toggle.getAttribute("aria-controls")}"]`)!;
      expect(documents.hidden).toBe(true);
      expect(documents.querySelector('a[href="/kb/klutch-policy-documents"]')).not.toBeNull();
      const certificates = documents.querySelector('nav[aria-label="Certificates of insurance"]')!;
      expect(certificates.querySelectorAll("a")).toHaveLength(allowedCount);
      expect(certificates.querySelectorAll('button[disabled][aria-disabled="true"]')).toHaveLength(3 - allowedCount);
      expect(certificates.querySelector('a[href="/kb/acord-coi"]')).not.toBeNull();
      expect(fixture.certificateQuery).toHaveBeenCalledWith(
        { previewHandlerId: isImpersonating ? 7 : null },
        { enabled: true, retry: false, staleTime: 0 }
      );
      expect(node.querySelector("a a, a button")).toBeNull();
    }
  );
  it.each([
    { data: undefined, isError: false },
    { data: { viewerId: 999, effectiveHandlerId: null, isImpersonating: false, canUseOriginalMetroCarsCoi: true }, isError: false },
    { data: { viewerId: 123, effectiveHandlerId: 2, isImpersonating: false, canUseOriginalMetroCarsCoi: true }, isError: false },
    { data: { viewerId: 123, effectiveHandlerId: null, isImpersonating: true, canUseOriginalMetroCarsCoi: true }, isError: false },
    { data: { viewerId: 123, effectiveHandlerId: null, isImpersonating: false, canUseOriginalMetroCarsCoi: true }, isError: true },
  ])("fails closed on unavailable, stale or failed native-certificate capabilities (%j)", access => {
    fixture.certificateQuery.mockReturnValue(access);
    const node = sidebar();
    expect(node.querySelector('a[href="/kb/metrocars-coi-original"]')).toBeNull();
    expect(node.querySelector('a[href="/kb/metrocars-coi"]')).not.toBeNull();
    expect(node.querySelector('nav[aria-label="Certificates of insurance"] button[disabled]')?.textContent).toContain("Native MetroCars COI");
  });
  it("shows a named count, including zero, but never a fake count during loading or failure", () => {
    expect(
      sidebar().querySelector('[aria-label="12 records to return"]')
        ?.textContent
    ).toBe("12");
    expect(
      sidebar().querySelector('[aria-label="12 records to return"]')
        ?.closest("a")?.getAttribute("href")
    ).toBe("/intake?return=1");
    expect(
      sidebar({ intakeCount: 0 }).querySelector(
        '[aria-label="0 records to return"]'
      )?.textContent
    ).toBe("0");
    expect(
      sidebar({ intakeCount: null }).querySelector(
        '[aria-label="Records to return count unavailable"]'
      )?.textContent
    ).toBe("—");
    expect(
      sidebar({ intakeCount: null, countLoading: true }).querySelector(
        '[aria-label="Loading records to return"]'
      )?.textContent
    ).toBe("…");
  });
  it("routes a submitted claim search without any softphone action", async () => {
    const holder = document.createElement("div");
    document.body.append(holder);
    const root = createRoot(holder);
    await act(async () =>
      root.render(React.createElement(ClaimsDeskSidebar, defaultProps))
    );
    const input = holder.querySelector<HTMLInputElement>(
      'input[type="search"]'
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )!.set!.call(input, " CLM/123 & Jane ");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () =>
      holder
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    );
    expect(defaultProps.navigate).toHaveBeenCalledWith(
      "/intake?q=CLM%2F123%20%26%20Jane"
    );
    expect(defaultProps.onNavigate).toHaveBeenCalledTimes(1);
    await act(async () => root.unmount());
    holder.remove();
  });
  it("marks intake details active without prefix collisions or nested controls", () => {
    const node = sidebar({ location: "/intake/17" });
    expect(
      node.querySelector('a[aria-current="page"]')?.getAttribute("href")
    ).toBe("/intake?return=1");
    expect(node.querySelector("a a, a button")).toBeNull();
    expect(navItemActive("/intake-unrelated", "/intake")).toBe(false);
    expect(intakeSearchPath("   ")).toBe("/intake");
  });
});
describe("genuine Aircall status, read-only", () => {
  it.each([
    { sdkReady: false, callState: "idle", label: "Not connected" },
    { sdkReady: false, callState: "active", label: "Not connected" },
    { sdkReady: true, callState: "idle", label: "Ready" },
    { sdkReady: true, callState: "ringing", label: "Ringing" },
    { sdkReady: true, callState: "incoming", label: "Incoming" },
    { sdkReady: true, callState: "active", label: "In call" },
    { sdkReady: true, callState: "wrap_up", label: "Wrap-up" },
  ])("renders $label from sdkReady=$sdkReady / $callState", state => {
    Object.assign(fixture, state);
    expect(sidebar().querySelector('[role="status"]')?.textContent).toBe(
      state.label
    );
    expect(softphoneStatus(fixture).label).toBe(state.label);
    expect(
      sidebar()
        .querySelector('a[href="/softphone"]')
        ?.getAttribute("aria-label")
    ).toBe(`Softphone — ${state.label}`);
  });
  it("fails closed on SDK error even after a Ready session", () => {
    Object.assign(fixture, {
      sdkReady: true,
      sdkError: "SDK initialization failed",
    });
    expect(sidebar().querySelector('[role="status"]')?.textContent).toBe(
      "Unavailable"
    );
  });
});
describe("resource permissions and interim count contract", () => {
  it("preserves shared resources without hidden tools or paused mail", () => {
    const allowed = referenceResources({
      authenticated: true,
      admin: false,
      isImpersonating: false,
    });
    expect(allowed.map(item => item.href)).toEqual([
      "/pro-rata",
      "/doc-generator?tab=lou-calculator",
      "https://dvcalc-unkzbfqd.manus.space/agent-login",
      "/doc-generator?tab=subro-demand",
      "/doc-generator?tab=tl-settlement",
      "/kb/markets",
      "/kb/reference-hub",
      "/kb/glossary",
      "/kb/vehicle-anatomy",
      "/kb/resources",
      "/kb/liability-guide",
      "/kb/liability-guide?reference=traffic#liability-traffic-laws",
      "/kb/liability-guide?reference=negligence#liability-state-rules",
      "/kb/denied-escalation",
      "/kb/total-recon",
      "/medical-bill-review",
      "/avowprint",
      "/rental-handoff",
      "/claims-workspace",
    ]);
    for (const path of ["/kb/klutch-policy-documents", "/kb/acord-coi", "/kb/metrocars-coi", "/kb/metrocars-coi-original", "/reports", "/ivr-setup"])
      expect(allowed.map(item => item.href)).not.toContain(path);
    expect(
      allowed.some(item =>
        /mailroom|mail-bot|claims-qa|tickets/.test(
          item.href
        )
      )
    ).toBe(false);
  });
  it("keeps Analytics native-admin-only in Reference Hub, moves IVR to native-admin Settings and retains Reports only as a route", () => {
    expect(
      referenceResources({
        authenticated: true,
        admin: true,
        isImpersonating: false,
      })
        .filter(item => item.adminOnly)
        .map(item => item.href)
    ).toEqual(["/analytics"]);
    const settings = readFileSync("client/src/pages/Settings.tsx", "utf8");
    const ivr = readFileSync("client/src/pages/IVRSetup.tsx", "utf8");
    const app = readFileSync("client/src/App.tsx", "utf8");
    expect(settings).toContain('const isAdmin = trpcUser?.role === "admin" && !isImpersonating;');
    expect(settings).toContain("enabled: isAdmin");
    expect(settings).toContain("if (!isAdmin)");
    expect(settings.indexOf("if (!isAdmin)")).toBeLessThan(settings.indexOf('<TabsTrigger value="ivr">IVR Setup</TabsTrigger>'));
    expect(settings).toContain('<TabsContent value="ivr"');
    expect(ivr).toContain('<Settings initialTab="ivr" />');
    expect(app).toContain('<Route path="/settings" component={SettingsRoute} />');
    expect(app).toContain('<Route path="/ivr-setup" component={IVRSetup} />');
    expect(app).toContain('<Route path="/reports" component={Reports} />');
    for (const [admin, isImpersonating] of [[true, false], [true, true], [false, false]]) {
      const resources = referenceResources({ authenticated: true, admin, isImpersonating }).map(item => item.href);
      expect(resources).not.toContain("/reports");
      expect(resources).not.toContain("/ivr-setup");
      const paths = claimsDeskGroups(admin, isImpersonating).flatMap(group => group.items).map(item => item.href);
      expect(paths).not.toContain("/reports");
      expect(paths).not.toContain("/ivr-setup");
    }
    expect(
      referenceResources({
        authenticated: true,
        admin: true,
        isImpersonating: true,
      }).some(item => item.adminOnly)
    ).toBe(false);
    expect(
      referenceResources({
        authenticated: false,
        admin: true,
        isImpersonating: false,
      })
    ).toEqual([]);
  });
  it("never treats total or page length as the returnable callback count", () => {
    const open = { status: "open", source: "voicemail", callbackAt: null };
    const returned = { ...open, callbackAt: new Date() };
    expect(RETURNABLE_INTAKE_QUERY).toEqual({
      status: "open",
      intakeSource: "voicemail",
      limit: 500,
      offset: 0,
    });
    expect(returnableIntakeCount({ total: 2, records: [open, returned] })).toBe(
      1
    );
    expect(returnableIntakeCount({ total: 680, records: [open] })).toBeNull();
    expect(returnableIntakeCount(undefined)).toBeNull();
    expect(returnableIntakeCount({ total: 0, records: [] })).toBe(0);
    expect(isReturnableIntake({ ...open, status: "closed" })).toBe(false);
    expect(isReturnableIntake({ ...open, source: "manual" })).toBe(false);
  });
  it("uses real multiword initials, not a hard-coded sample", () => {
    expect(userInitials("Jane Alice Smith")).toBe("JS");
    expect(userInitials(" Demily Flores ")).toBe("DF");
    expect(userInitials("Jane")).toBe("J");
    expect(userInitials("")).toBe("?");
  });
});

describe("rendered compact sidebar rail", () => {
  async function mount(initialCompact = true) {
    const holder = document.createElement("div"); document.body.append(holder);
    const root = createRoot(holder);
    function Harness() {
      const [compact, setCompact] = React.useState(initialCompact);
      return React.createElement("div", null,
        React.createElement("button", { type: "button", "data-sidebar-toggle": "", "aria-label": "Toggle shell", onClick: () => setCompact(value => !value) }, "C"),
        React.createElement(ClaimsDeskSidebar, { ...defaultProps, compact, onExpand: () => setCompact(false), intakeCount: 12345, overdueCount: 9876 }));
    }
    await act(async () => root.render(React.createElement(Harness)));
    return { holder, cleanup: async () => { await act(async () => root.unmount()); holder.remove(); } };
  }
  async function click(button: HTMLButtonElement) { await act(async () => button.click()); }
  const shellToggle = (holder: HTMLElement) => holder.querySelector<HTMLButtonElement>("[data-sidebar-toggle]")!;
  const searchInput = (holder: HTMLElement) => holder.querySelector<HTMLInputElement>('input[type="search"]')!;
  it("expands the single compact search button, focuses the same input, preserves its draft and submits the unchanged intake route", async () => {
    const mounted = await mount(false); const { holder } = mounted;
    try {
      const input = searchInput(holder);
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, " CLM/123 & Jane ");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await click(shellToggle(holder));
      expect(input.closest("[hidden]")).not.toBeNull();
      const expand = holder.querySelector<HTMLButtonElement>('button[aria-label="Expand navigation and search claims or callers"]')!;
      expect(expand.type).toBe("button");
      expect(expand.classList.contains("min-h-11")).toBe(true);
      expect(expand.classList.contains("min-w-11")).toBe(true);
      const visibleButtons = [...holder.querySelectorAll('form button')].filter(button => !button.closest("[hidden]"));
      expect(visibleButtons).toEqual([expand]);
      await click(expand);
      expect(searchInput(holder)).toBe(input);
      expect(input.value).toBe(" CLM/123 & Jane ");
      expect(input.closest("[hidden]")).toBeNull();
      expect(document.activeElement).toBe(input);
      await act(async () => holder.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
      expect(defaultProps.navigate).toHaveBeenLastCalledWith("/intake?q=CLM%2F123%20%26%20Jane");
    } finally { await mounted.cleanup(); }
  });
  it.each([
    ["Document Generator", "/doc-generator"],
    ["Calculators", "/pro-rata"],
    ["Reference Hub", "/reference-hub"],
    ["Claims Academy", "/training"],
  ])("%s rail icon expands and opens only its matching disclosure without losing it on collapse", async (label, href) => {
    const mounted = await mount(false); const { holder } = mounted;
    try {
      const input = searchInput(holder);
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Saved claim search");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await click(shellToggle(holder));
      const trigger = holder.querySelector<HTMLButtonElement>(`button[title="${label}"]`)!;
      const panel = holder.querySelector<HTMLElement>(`[id="${trigger.getAttribute("aria-controls")}"]`)!;
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(trigger.classList.contains("min-h-11")).toBe(true);
      expect(trigger.classList.contains("min-w-11")).toBe(true);
      expect(trigger.querySelector("span")?.className).toBe("sr-only");
      await click(trigger);
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
      expect(panel.hidden).toBe(false);
      expect(panel.querySelector(`a[href="${href}"]`)).not.toBeNull();
      expect(searchInput(holder)).toBe(input);
      expect(input.value).toBe("Saved claim search");
      for (const other of holder.querySelectorAll<HTMLButtonElement>('button[aria-controls]')) {
        if (other !== trigger && other !== holder.querySelector('form button')) expect(other.getAttribute("aria-expanded")).toBe("false");
      }
      await click(shellToggle(holder));
      expect(panel.hidden).toBe(true);
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      await click(shellToggle(holder));
      expect(panel.hidden).toBe(false);
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
      await click(trigger);
      expect(panel.hidden).toBe(true);
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(defaultProps.navigate).not.toHaveBeenCalled();
    } finally { await mounted.cleanup(); }
  });
  it("keeps Pulse, softphone, callback and intake rail controls icon-only with full accessible labels and capped counts", async () => {
    const mounted = await mount(); const { holder } = mounted;
    try {
      const pulse = holder.querySelector<HTMLAnchorElement>(`a[href="${CLAIMS_PULSE_URL}"]`)!;
      expect(pulse.title).toContain("Claims Pulse");
      expect(pulse.querySelector("span")?.className).toBe("sr-only");
      expect(pulse.querySelector("svg.hidden")).not.toBeNull();
      expect(pulse.target).toBe("_blank");
      const phone = holder.querySelector<HTMLAnchorElement>('a[href="/softphone"]')!;
      expect(phone.getAttribute("aria-label")).toBe("Softphone — Not connected");
      expect(phone.title).toBe("Softphone — Not connected");
      expect(phone.querySelector('[role="status"] .sr-only')?.textContent).toBe("Not connected");
      const callbacks = holder.querySelector<HTMLAnchorElement>('a[href="/?callbacks=1"]')!;
      expect(callbacks.getAttribute("aria-label")).toBe("9,876 overdue callbacks");
      expect(callbacks.querySelector('[aria-hidden="true"]:not(svg)')?.textContent).toBe("99+");
      expect(callbacks.querySelector(".sr-only")?.textContent).toBe("9,876 overdue callbacks");
      const intake = holder.querySelector<HTMLAnchorElement>('a[href="/intake?return=1"]')!;
      expect(intake.title).toBe("Intake Records");
      const badge = intake.querySelector('[aria-label="12345 records to return"]')!;
      expect(badge.textContent).toBe("99+");
      expect(badge.classList.contains("absolute")).toBe(true);
      expect(badge.classList.contains("right-0")).toBe(true);
      expect(holder.querySelector('a[href="/"]')?.getAttribute("title")).toBe("Home");
    } finally { await mounted.cleanup(); }
  });
});
