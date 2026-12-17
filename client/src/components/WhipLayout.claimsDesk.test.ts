// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initializeClaimsDeskInstall, claimsDeskInstallController } from "@/lib/claimsDeskInstall";

const fixture = vi.hoisted(() => ({
  user: {
    id: 123,
    name: "Jane Smith",
    email: "jane@example.com",
    role: "admin",
    handlerProfileId: null,
    onboardingSeenAt: new Date(),
  } as any,
  loading: false,
  theme: "light",
  preview: null as any,
  location: "/",
  logout: vi.fn(),
  setPreview: vi.fn(),
  setTheme: vi.fn(),
  navigate: vi.fn(),
  handlers: [
    {
      id: 7,
      name: "Alice Jones",
      email: "alice@example.com",
      role: "Claim Processor",
    },
  ],
  countQuery: vi.fn(),
  countData: {
    intakeToReturn: 1,
  } as any,
  countError: false,
  callbackData: undefined as any,
  callbackLoading: false,
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({
    user: fixture.user,
    loading: fixture.loading,
    logout: fixture.logout,
  }),
}));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({
    impersonating: fixture.preview,
    isImpersonating: !!fixture.preview,
    setImpersonating: fixture.setPreview,
  }),
}));
vi.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({ theme: fixture.theme, setTheme: fixture.setTheme }),
}));
vi.mock("@/hooks/useCallbackPriority", () => ({ useCallbackPriority: () => ({ data: fixture.callbackData, loading: fixture.callbackLoading }) }));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    handlers: {
      list: { useQuery: () => ({ data: fixture.handlers, isSuccess: true }) },
    },
    claimsDesk: {
      intakeToReturnCount: {
        useQuery: (input: unknown, options: unknown) => {
          fixture.countQuery(input, options);
          return {
            data: fixture.countData,
            isLoading: false,
            isError: fixture.countError,
          };
        },
      },
    },
    claimsDeskAsk: {
      ask: { useMutation: () => ({ mutateAsync: vi.fn(), reset: vi.fn(), isPending: false }) },
    },
  },
}));
vi.mock("@/components/OnboardingModal", () => ({ default: () => null }));
vi.mock("@/components/ClaimsDeskSidebar", () => ({
  default: (props: any) =>
    React.createElement(
      "div",
      {
        "data-testid": "sidebar",
        "data-count": props.intakeCount,
        "data-preview": props.isImpersonating,
        "data-overdue": props.overdueCount,
        "data-overdue-loading": props.overdueLoading,
        "data-compact": props.compact,
      },
      "Navigation"
    ),
}));
vi.mock("@/const", () => ({ getLoginUrl: () => "/unchanged-google-login" }));
vi.mock("wouter", () => ({
  useLocation: () => [fixture.location, fixture.navigate],
  Link: ({ href, children, ...props }: any) =>
    React.createElement("a", { href, ...props }, children),
}));
// Mock UI primitives only so menu contents and preview events are inspectable.
vi.mock("@/components/ui/dropdown-menu", () => {
  const Wrapper = ({ children }: any) =>
    React.createElement("div", null, children);
  const Item = ({ children, asChild, onClick }: any) =>
    asChild ? children : React.createElement("button", { onClick }, children);
  return {
    DropdownMenu: Wrapper,
    DropdownMenuContent: Wrapper,
    DropdownMenuTrigger: Wrapper,
    DropdownMenuSeparator: () => React.createElement("hr"),
    DropdownMenuItem: Item,
  };
});
vi.mock("@/components/ui/select", () => {
  const Select = ({ children, value, onValueChange }: any) =>
    React.createElement(
      "select",
      {
        "aria-label": "Preview selector",
        value,
        onChange: (event: any) => onValueChange(event.target.value),
      },
      children
    );
  return {
    Select,
    SelectContent: ({ children }: any) => children,
    SelectItem: ({ value }: any) =>
      React.createElement("option", { value }, value),
    SelectTrigger: () => null,
    SelectValue: () => null,
  };
});
import WhipLayout from "./WhipLayout";
vi.stubGlobal("React", React);
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
function layout() {
  const node = document.createElement("div");
  node.innerHTML = renderToStaticMarkup(
    React.createElement(
      WhipLayout,
      null,
      React.createElement("p", null, "Page content")
    )
  );
  return node;
}
beforeEach(() => {
  Object.assign(fixture, {
    user: {
      id: 123,
      name: "Jane Smith",
      email: "jane@example.com",
      role: "admin",
      handlerProfileId: null,
      onboardingSeenAt: new Date(),
    },
    loading: false,
    theme: "light",
    preview: null,
    countData: {
      intakeToReturn: 1,
    },
    countError: false,
    callbackData: undefined,
    callbackLoading: false,
  });
  vi.clearAllMocks();
  vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
    matches: query === "(min-width: 1024px)", media: query,
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }) as any);
});
describe("Claims Desk layout preserved controls", () => {
  it("bounds the shell to the current viewport without adding a document scroller", () => {
    const node = layout();
    const shell = node.querySelector("aside")!.parentElement!;
    expect(shell.classList.contains("h-screen")).toBe(true);
    expect(shell.classList.contains("supports-[height:100dvh]:h-dvh")).toBe(true);
    expect(shell.classList.contains("overflow-hidden")).toBe(true);
    const main = node.querySelector("main#claims-desk-content")!;
    expect(main.classList.contains("relative")).toBe(true);
    expect(main.classList.contains("min-h-0")).toBe(true);
    expect(main.classList.contains("flex-1")).toBe(true);
    expect(main.classList.contains("overflow-y-auto")).toBe(true);
    expect(main.parentElement?.classList.contains("min-h-0")).toBe(true);
    expect(main.previousElementSibling?.classList.contains("shrink-0")).toBe(true);
    expect(node.querySelector("aside .flex-1.overflow-y-auto")).not.toBeNull();
    expect(node.querySelector('a[href="#claims-desk-content"]')).not.toBeNull();
    expect(main.getAttribute("tabindex")).toBe("-1");
  });
  it("shows the supplied Claims logo, genuine full name, initials and role, plus accessible admin settings", () => {
    const node = layout();
    expect(node.querySelector('img[alt="Claims Desk by Whip"]')?.getAttribute("src")).toBe(
      "/claims-desk/logo.png"
    );
    expect(node.textContent).toContain("Claims Desk");
    expect(node.textContent).toContain("Jane Smith");
    expect(node.textContent).toContain("JS");
    expect(node.textContent).toContain("Admin");
    expect(node.querySelector('a[href="/settings"]')).not.toBeNull();
    expect(node.querySelector('a[href="/users"]')).not.toBeNull();
    expect(node.querySelector("main#claims-desk-content")?.textContent).toBe(
      "Page content"
    );
    expect(fixture.logout).not.toHaveBeenCalled();
  });
  it("uses the signed-in identity while clearly announcing handler preview and scoping its query", () => {
    fixture.preview = fixture.handlers[0];
    const node = layout();
    expect(node.textContent).toContain("Handler view active: Alice Jones");
    expect(node.textContent).toContain("Jane Smith");
    expect(
      node
        .querySelector('[data-testid="sidebar"]')
        ?.getAttribute("data-preview")
    ).toBe("true");
    expect(fixture.countQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({ handlerId: 7 }),
      expect.objectContaining({ enabled: true })
    );
  });
  it("scopes a non-admin to their linked directory name and real role, not the account display name", () => {
    fixture.user = { ...fixture.user, role: "user", handlerProfileId: 7 };
    const node = layout();
    expect(node.textContent).toContain("Claim Processor");
    expect(node.querySelector('a[href="/settings"]')).toBeNull();
    expect(
      node.querySelector('select[aria-label="Preview selector"]')
    ).toBeNull();
    expect(fixture.countQuery).toHaveBeenLastCalledWith(
      {},
      expect.objectContaining({ enabled: true })
    );
  });
  it("renders all three appearance choices with pressed state and high-contrast support", () => {
    fixture.theme = "high-contrast";
    const node = layout();
    for (const label of ["Light mode", "Dark mode", "High Contrast mode"])
      expect(
        node.querySelector(`button[aria-label="${label}"]`)
      ).not.toBeNull();
    expect(
      node
        .querySelector('button[aria-label="High Contrast mode"]')
        ?.getAttribute("aria-pressed")
    ).toBe("true");
    expect(node.querySelector("aside")?.getAttribute("style")).toContain(
      "#000000"
    );
    expect(fixture.setTheme).not.toHaveBeenCalled();
  });
  it("keeps unknown/error counts unknown rather than silently zero", () => {
    fixture.countData = undefined;
    expect(
      layout()
        .querySelector('[data-testid="sidebar"]')
        ?.hasAttribute("data-count")
    ).toBe(false);
    fixture.countData = { intakeToReturn: 0 };
    fixture.countError = true;
    expect(
      layout()
        .querySelector('[data-testid="sidebar"]')
        ?.hasAttribute("data-count")
    ).toBe(false);
  });
  it("uses an available canonical snapshot count directly and disables the fallback query", () => {
    fixture.countError = true;
    const node = document.createElement("div");
    node.innerHTML = renderToStaticMarkup(
      React.createElement(WhipLayout, { intakeToReturn: 680 }, "Page")
    );
    expect(
      node.querySelector('[data-testid="sidebar"]')?.getAttribute("data-count")
    ).toBe("680");
    expect(fixture.countQuery).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ enabled: false })
    );
  });
  it("keeps a closed mobile sidebar as a static icon rail with named mobile controls", () => {
    vi.mocked(window.matchMedia).mockReturnValue({ matches: false } as any);
    const node = layout();
    expect(node.querySelector("aside")?.className).toContain("static w-20");
    expect(node.querySelector("aside")?.className).not.toContain("invisible");
    expect(node.querySelector("aside")?.getAttribute("data-compact")).toBe("true");
    expect(
      node
        .querySelector('button[aria-label="Open navigation"]')
        ?.getAttribute("aria-expanded")
    ).toBe("false");
    expect(
      node.querySelector('button[aria-label="Close navigation"]')
    ).not.toBeNull();
    const mobileAsk = node.querySelector('header button[aria-label="Ask Claims Desk"]');
    expect(mobileAsk).not.toBeNull();
    expect(mobileAsk?.textContent).toBe("Ask");
    expect(node.querySelector('aside button[aria-label="Ask Claims Desk"] span')?.className).toBe("sr-only");
  });
  it("preserves selecting and exiting preview without invoking logout or softphone", async () => {
    const holder = document.createElement("div");
    document.body.append(holder);
    const root = createRoot(holder);
    await act(async () =>
      root.render(React.createElement(WhipLayout, null, "Page"))
    );
    const selector = holder.querySelector<HTMLSelectElement>("select")!;
    await act(async () => {
      selector.value = "7";
      selector.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(fixture.setPreview).toHaveBeenCalledWith({
      id: 7,
      name: "Alice Jones",
      email: "alice@example.com",
    });
    expect(fixture.navigate).toHaveBeenCalledWith("/my-dashboard");
    await act(async () => {
      selector.value = "admin";
      selector.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(fixture.setPreview).toHaveBeenLastCalledWith(null);
    expect(fixture.logout).not.toHaveBeenCalled();
    await act(async () => root.unmount());
    holder.remove();
  });
  it.each(["admin", "user"])("omits sidebar installation and retains the mobile header option for a signed-in %s", async role => {
    fixture.user.role = role;
    const holder = document.createElement("div"); document.body.append(holder);
    const root = createRoot(holder);
    initializeClaimsDeskInstall({ isEligible: () => true });
    try {
      await act(async () => root.render(React.createElement(WhipLayout, null, "Page")));
      expect(holder.querySelector('aside button[aria-label="Install Claims Desk"]')).toBeNull();
      expect(holder.querySelector('header button[aria-label="Install Claims Desk"]')?.textContent).toBe("Install");
      expect(holder.querySelector('img[alt="Claims Desk by Whip"]')?.getAttribute("src")).toBe("/claims-desk/logo.png");
      expect(fixture.logout).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount()); claimsDeskInstallController.dispose(); holder.remove();
    }
  });
  it("preserves the existing Google sign-in event and does not initiate it during testing", () => {
    fixture.user = null;
    const node = layout();
    expect(node.textContent).toContain("Sign in with Google");
    expect(node.textContent).toContain("Claims Desk");
    expect(fixture.logout).not.toHaveBeenCalled();
  });
});

describe('callback priority count in persistent layout', () => {
  it('keeps the overdue badge separate from the broader intake-to-return count', () => {
    fixture.countData = { intakeToReturn: 680 }; fixture.callbackData = { overdue: 12 };
    const node = layout(); const sidebar = node.querySelector('[data-testid="sidebar"]')!;
    expect(sidebar.getAttribute('data-count')).toBe('680');
    expect(sidebar.getAttribute('data-overdue')).toBe('12');
    const badge = node.querySelector('header a[aria-label="12 overdue callbacks"]')!;
    expect(badge.getAttribute('href')).toBe('/?callbacks=1'); expect(badge.textContent).toContain('12 overdue');
  });
  it('keeps callback errors and unlinked scopes unknown rather than substituting intake totals or zero', () => {
    fixture.countData = { intakeToReturn: 680 }; fixture.callbackData = undefined;
    const node = layout(); expect(node.querySelector('[data-testid="sidebar"]')?.hasAttribute('data-overdue')).toBe(false);
    expect(node.querySelector('header a[aria-label="Overdue callback count unavailable"]')?.textContent).toContain('Unavailable');
    fixture.callbackLoading = true;
    expect(layout().querySelector('header a[aria-label="Loading overdue callbacks"]')?.textContent).toContain('Loading');
  });
  it('uses an actual zero from the callback feed and keeps the current preview notice', () => {
    fixture.callbackData = { overdue: 0 }; fixture.preview = fixture.handlers[0];
    const node = layout(); expect(node.querySelector('[data-testid="sidebar"]')?.getAttribute('data-overdue')).toBe('0');
    expect(node.querySelector('header a[aria-label="0 overdue callbacks"]')).not.toBeNull();
    expect(node.textContent).toContain('Viewing as Alice Jones');
  });
});

describe("persistent compact sidebar shell", () => {
  async function mount() {
    const holder = document.createElement("div");
    document.body.append(holder);
    const root = createRoot(holder);
    await act(async () => root.render(React.createElement(WhipLayout, null,
      React.createElement("input", { "aria-label": "Main working draft", defaultValue: "Initial draft" }))));
    const main = holder.querySelector("main")!;
    const input = main.querySelector<HTMLInputElement>("input")!;
    input.value = "Unsaved claim details";
    return { holder, root, main, input, cleanup: async () => {
      await act(async () => root.unmount()); holder.remove();
    } };
  }
  const toggle = (holder: HTMLElement) => holder.querySelector<HTMLButtonElement>("button[data-sidebar-toggle]")!;
  const click = async (button: HTMLButtonElement) => { await act(async () => button.click()); };
  const expectRail = (holder: HTMLElement) => {
    const aside = holder.querySelector("aside")!;
    expect(aside.className).toContain("static w-20");
    expect(aside.className).not.toContain("invisible");
    expect(aside.getAttribute("data-compact")).toBe("true");
    expect(toggle(holder).getAttribute("aria-expanded")).toBe("false");
    expect(holder.querySelector('[data-testid="sidebar"]')?.getAttribute("data-compact")).toBe("true");
    expect(aside.querySelector('img[src="/claims-desk/icon-192.png"]')).not.toBeNull();
    expect(aside.querySelector('img[src="/claims-desk/sidebar-wordmark.png"]')).toBeNull();
  };
  it.each(["dark", "high-contrast"])("C collapses and expands without replacing main DOM or changing %s backgrounds", async theme => {
    fixture.theme = theme;
    const mounted = await mount();
    const { holder, main, input } = mounted;
    try {
      const aside = holder.querySelector("aside")!;
      const background = aside.style.backgroundColor;
      const shellBackground = aside.parentElement!.style.backgroundColor;
      expect(background).toBe(theme === "high-contrast" ? "#000000" : "#0e1330");
      expect(shellBackground).toBe("");
      expect(toggle(holder).tagName).toBe("BUTTON");
      expect(toggle(holder).type).toBe("button");
      expect(toggle(holder).classList.contains("min-h-11")).toBe(true);
      expect(toggle(holder).classList.contains("min-w-11")).toBe(true);
      expect(toggle(holder).getAttribute("aria-expanded")).toBe("true");
      await click(toggle(holder));
      expectRail(holder);
      const account = aside.querySelector('button[aria-label="Account menu for Jane Smith, Admin"]')!;
      expect(account.getAttribute("title")).toContain("Jane Smith");
      expect(account.querySelector(".sr-only")?.textContent).toContain("Jane Smith");
      expect(aside.querySelector('select[aria-label="Preview selector"]')?.closest("[hidden]")).not.toBeNull();
      expect(aside.querySelector('[aria-label="Appearance"]')?.classList.contains("flex-col")).toBe(true);
      expect(aside.querySelector('button[aria-label="Ask Claims Desk"] span')?.className).toBe("sr-only");
      await click(toggle(holder));
      expect(aside.className).toContain("lg:w-64");
      expect(toggle(holder).getAttribute("aria-expanded")).toBe("true");
      expect(aside.querySelector('img[src="/claims-desk/sidebar-wordmark.png"]')).not.toBeNull();
      expect(holder.querySelector("main")).toBe(main);
      expect(holder.querySelector('main input')).toBe(input);
      expect(input.value).toBe("Unsaved claim details");
      expect(aside.style.backgroundColor).toBe(background);
      expect(aside.parentElement!.style.backgroundColor).toBe(shellBackground);
      expect(fixture.setTheme).not.toHaveBeenCalled();
      expect(fixture.logout).not.toHaveBeenCalled();
    } finally { await mounted.cleanup(); }
  });
  it("keeps mobile rail visible, opens expanded labels, and returns to the same rail with C, Close, or Escape", async () => {
    vi.mocked(window.matchMedia).mockReturnValue({ matches: false } as any);
    const mounted = await mount();
    const { holder, main, input } = mounted;
    try {
      expectRail(holder);
      const menu = holder.querySelector<HTMLButtonElement>('button[aria-label="Open navigation"]')!;
      expect(menu.classList.contains("min-h-11")).toBe(true);
      await click(menu);
      const aside = holder.querySelector("aside")!;
      expect(aside.className).toContain("fixed inset-y-0 left-0 z-50 w-64");
      expect(aside.getAttribute("data-compact")).toBe("false");
      expect(menu.getAttribute("aria-expanded")).toBe("true");
      expect(toggle(holder).getAttribute("aria-expanded")).toBe("true");
      expect(aside.querySelector('img[src="/claims-desk/sidebar-wordmark.png"]')).not.toBeNull();
      expect(aside.querySelector('button[aria-label="Ask Claims Desk"] span')?.className).not.toBe("sr-only");
      await click(toggle(holder));
      expectRail(holder);
      expect(menu.getAttribute("aria-expanded")).toBe("false");
      await click(toggle(holder));
      expect(aside.getAttribute("data-compact")).toBe("false");
      const close = holder.querySelector<HTMLButtonElement>('button[aria-label="Close navigation"]')!;
      expect(close.classList.contains("min-h-11")).toBe(true);
      expect(close.classList.contains("min-w-11")).toBe(true);
      await click(close);
      expectRail(holder);
      expect(document.activeElement).toBe(menu);
      await click(menu);
      await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
      expectRail(holder);
      expect(holder.querySelector("main")).toBe(main);
      expect(holder.querySelector("main input")).toBe(input);
      expect(input.value).toBe("Unsaved claim details");
      expect(document.activeElement).toBe(menu);
    } finally { await mounted.cleanup(); }
  });
});

describe("compact sidebar responsive breakpoint", () => {
  it("converts a desktop-expanded sidebar to a static mobile rail without replacing the main draft", async () => {
    let listener: ((event: MediaQueryListEvent) => void) | undefined;
    const media = { matches: true, addEventListener: (_: string, callback: typeof listener) => { listener = callback; }, removeEventListener: vi.fn() };
    vi.mocked(window.matchMedia).mockReturnValue(media as any);
    const holder = document.createElement("div"); document.body.append(holder);
    const root = createRoot(holder);
    try {
      await act(async () => root.render(React.createElement(WhipLayout, null, React.createElement("input", { defaultValue: "Unsaved draft" }))));
      const main = holder.querySelector("main")!;
      const draft = main.querySelector<HTMLInputElement>("input")!;
      const aside = holder.querySelector("aside")!;
      expect(aside.getAttribute("data-compact")).toBe("false");
      expect(listener).toBeDefined();
      media.matches = false;
      await act(async () => listener!({ matches: false } as MediaQueryListEvent));
      expect(aside.className).toContain("static w-20");
      expect(aside.getAttribute("data-compact")).toBe("true");
      expect(holder.querySelector("main")).toBe(main);
      expect(holder.querySelector("main input")).toBe(draft);
      expect(draft.value).toBe("Unsaved draft");
    } finally { await act(async () => root.unmount()); holder.remove(); }
    expect(media.removeEventListener).toHaveBeenCalledWith("change", listener);
  });
});
