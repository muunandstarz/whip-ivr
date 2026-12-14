// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { observable } from "@trpc/server/observable";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The real App, admission component, auth hook, router, layout, sidebar, Hub and
// coverage page are under test. Only unrelated provider/SDK surfaces are isolated.
vi.mock("@/contexts/SoftphoneContext", () => ({
  SoftphoneProvider: ({ children }: { children: React.ReactNode }) => children,
  useSoftphone: () => ({ sdkReady: false, sdkError: null, callState: "idle" }),
}));
vi.mock("@/components/FloatingSoftphone", () => ({ default: () => null }));
vi.mock("@/components/PolicyLookupTooltip", () => ({
  PolicyLookupTooltip: () => null,
}));
vi.mock("@/components/AskClaimsDesk", () => ({ default: () => null }));
vi.mock("@/components/OnboardingModal", () => ({ default: () => null }));
vi.mock("@/components/Map", () => ({ MapView: () => <div>External map isolated</div> }));
vi.mock("@/hooks/useErrorReporter", () => ({ useErrorReporter: () => {} }));
vi.mock("@/components/ui/sonner", () => ({ Toaster: () => null }));
vi.mock("@/const", () => ({ getLoginUrl: () => "/synthetic-login" }));

const user = {
  id: 9101,
  name: "Synthetic Claims reviewer",
  email: "reviewer@example.invalid",
  role: "admin",
  handlerProfileId: null,
  onboardingSeenAt: "2026-12-14",
};
const granted = {
  claimsDesk: true,
  workspace: false,
  workspaceAdmin: false,
  companyOwner: false,
};
type Pending = {
  path: string;
  resolve: (data: unknown) => void;
  reject: () => void;
};
let pending: Pending[],
  calls: string[],
  host: HTMLDivElement,
  root: Root,
  queryClient: QueryClient;
let App: typeof import("./App").default, trpc: typeof import("@/lib/trpc").trpc;
let preload: import("vitest").MockInstance<
  typeof import("@/lib/claimsDeskRoutePreload").preloadClaimsDeskRoute
>;
const noHub = () => {
  expect(host.querySelector("#reference-hub-search")).toBeNull();
  expect(host.textContent).not.toContain("Page Not Found");
  expect(host.textContent).not.toContain("Page not found");
};
async function flush() {
  for (let index = 0; index < 4; index++)
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0));
    });
}
async function waitForPage(title: string) {
  for (
    let index = 0;
    index < 80 && host.querySelector("h1")?.textContent !== title;
    index++
  ) {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
    });
  }
  expect(host.querySelector("h1")?.textContent).toBe(title);
}
async function render(path: string, seed = false) {
  window.history.replaceState(null, "", path);
  if (seed) {
    queryClient.setQueryData([["auth", "me"], { type: "query" }], user);
    queryClient.setQueryData([["auth", "access"], { type: "query" }], granted);
  }
  const client = trpc.createClient({
    links: [
      () =>
        ({ op }) =>
          observable(observer => {
            calls.push(op.path);
            if (op.type !== "query")
              throw new Error(`Unexpected mutation: ${op.path}`);
            if (
              op.path === "auth.me" &&
              calls.filter(path => path === "auth.me").length > 1
            ) {
              observer.next({ result: { data: user } });
              observer.complete();
            } else if (["auth.me", "auth.access"].includes(op.path)) {
              pending.push({
                path: op.path,
                resolve: data => {
                  observer.next({ result: { data } });
                  observer.complete();
                },
                reject: () =>
                  observer.error(
                    new Error("Synthetic verification failure") as any
                  ),
              });
            } else {
              const responses: Record<string, unknown> = {
                "handlers.list": [],
                "claimsDesk.intakeToReturnCount": { intakeToReturn: 0 },
                "claimsDesk.callbackQueue": {
                  scope: { kind: "all", sourceHandlerIds: [] },
                  overdue: 0,
                  items: [],
                },
                "kb.certificateAccess": {
                  viewerId: user.id,
                  effectiveHandlerId: null,
                  isImpersonating: false,
                  canUseOriginalMetroCarsCoi: false,
                },
              };
              if (!(op.path in responses))
                throw new Error(`Missing synthetic API fixture: ${op.path}`);
              observer.next({ result: { data: responses[op.path] } });
              observer.complete();
            }
            return () => {};
          }),
    ],
  });
  await act(async () =>
    root.render(
      <trpc.Provider client={client} queryClient={queryClient}>
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </trpc.Provider>
    )
  );
  await flush();
}
async function settle(path: string, data: unknown, reject = false) {
  await act(async () => {
    const request = pending.find(item => item.path === path)!;
    reject ? request.reject() : request.resolve(data);
  });
  await flush();
}
async function admit() {
  await settle("auth.me", user);
  await settle("auth.access", granted);
}
const button = (label: string) =>
  Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(
    node => node.textContent === label
  )!;
async function click(node: HTMLElement) {
  expect(node).toBeTruthy();
  await act(async () => node.click());
  await flush();
}

beforeEach(async () => {
  vi.resetModules();
  pending = [];
  calls = [];
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Live network forbidden");
    })
  );
  // Model a phone/coarse pointer by default. Actual drawer implementation stays real.
  vi.spyOn(window, "matchMedia").mockImplementation(
    () =>
      ({
        matches: false,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
      }) as any
  );
  trpc = (await import("@/lib/trpc")).trpc;
  preload = vi.spyOn(
    await import("@/lib/claimsDeskRoutePreload"),
    "preloadClaimsDeskRoute"
  );
  App = (await import("./App")).default;
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  queryClient.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("real cold Reference Hub routing and fresh admission", () => {
  it.each([
    "/reference-hub",
    "/reference-hub/",
    "/reference-hub?category=Liability%20%26%20recovery",
    "/reference-hub/?category=Knowledge%20%26%20policies",
  ])(
    "opens %s only after fresh admission, with matching code downloaded in parallel",
    async path => {
      await render(path);
      noHub();
      expect(host.textContent).toContain("Checking application access");
      expect(calls).toEqual(["auth.me", "auth.access"]);
      const code = await preload.mock.results[0].value;
      expect((code as any).default).toBe(
        (await import("@/pages/ReferenceHub")).default
      );
      await settle("auth.access", granted);
      noHub();
      await settle("auth.me", user);
      await waitForPage("Reference Hub");
      expect(host.querySelector("#reference-hub-search")).not.toBeNull();
      expect(host.textContent).not.toContain("Opening page");
      expect(calls.filter(path => path === "auth.access")).toHaveLength(1);
      // The existing staleTime=0 useAuth observer makes one admitted identity read.
      expect(calls.filter(path => path === "auth.me")).toHaveLength(2);
      expect(
        host.querySelector('button[aria-current="location"]')?.textContent
      ).toContain("Reference Hub");
    }
  );
  it("preserves a deep-link selection during a slow access response, without false 404", async () => {
    await render("/reference-hub?category=Liability%20%26%20recovery");
    await settle("auth.me", user);
    await flush();
    noHub();
    expect(host.textContent).toContain("Checking application access");
    expect(window.location.search).toBe("?category=Liability%20%26%20recovery");
    await settle("auth.access", granted);
    await waitForPage("Reference Hub");
    expect(
      host.querySelector(
        '[aria-label="Resource categories"] [aria-pressed="true"]'
      )?.textContent
    ).toBe("Liability & recovery");
  });
  it.each([
    "revoked",
    "auth-error",
    "access-error",
    "anonymous",
    "workspace-only",
  ])(
    "does not turn stale admission into Hub access or a false 404 for %s",
    async outcome => {
      await render("/reference-hub", true);
      noHub();
      await settle(
        "auth.me",
        outcome === "anonymous" ? null : user,
        outcome === "auth-error"
      );
      await settle(
        "auth.access",
        {
          ...granted,
          claimsDesk: outcome === "auth-error" || outcome === "anonymous",
          workspace: outcome === "workspace-only",
        },
        outcome === "access-error"
      );
      noHub();
      expect(
        host.querySelector('[aria-label="Claims Desk sidebar"]')
      ).toBeNull();
      expect(host.textContent).toContain(
        outcome === "workspace-only"
          ? "Your AvowPrint workspace is ready"
          : outcome === "access-error"
            ? "Could not verify application access"
            : outcome === "revoked"
              ? "Application access required"
              : "Sign in to continue"
      );
    }
  );
  it("opens the original Coverage Reference route on a cold refresh without mapping it to the index", async () => {
    await render("/kb/reference-hub/");
    noHub();
    await admit();
    await act(async () => {
      await import("@/pages/kb/ReferenceHub");
    });
    await flush();
    await waitForPage("Coverage Reference");
    expect(host.querySelector("h1")?.textContent).toBe("Coverage Reference");
    expect(
      host.querySelector('[role="tablist"][aria-label="Reference sections"]')
    ).not.toBeNull();
    expect(host.querySelector("#reference-hub-search")).toBeNull();
  });
  it("refreshes the actual Hub mount and ignores the previous cached grant", async () => {
    await render("/reference-hub?category=Workspaces");
    await admit();
    await waitForPage("Reference Hub");
    expect(host.querySelector("#reference-hub-search")).not.toBeNull();
    await act(async () => root.unmount());
    root = createRoot(host);
    pending = [];
    calls = [];
    await render("/reference-hub?category=Workspaces");
    noHub();
    expect(calls).toEqual(["auth.me", "auth.access"]);
    await admit();
    await waitForPage("Reference Hub");
    expect(
      host.querySelector(
        '[aria-label="Resource categories"] [aria-pressed="true"]'
      )?.textContent
    ).toBe("Workspaces");
  });
  it("navigates from the real phone sidebar to coverage and back without reload or losing auth", async () => {
    await render("/reference-hub");
    await admit();
    await waitForPage("Reference Hub");
    const open = host.querySelector<HTMLButtonElement>(
      '[aria-label="Open navigation"]'
    )!;
    await click(open);
    expect(open.getAttribute("aria-expanded")).toBe("true");
    await click(button("Reference Hub"));
    const sidebar = host.querySelector('[aria-label="Claims Desk sidebar"]')!;
    await click(
      sidebar.querySelector<HTMLAnchorElement>('a[href="/kb/reference-hub"]')!
    );
    await act(async () => {
      await import("@/pages/kb/ReferenceHub");
    });
    await flush();
    await waitForPage("Coverage Reference");
    expect(window.location.pathname).toBe("/kb/reference-hub");
    expect(host.querySelector("h1")?.textContent).toBe("Coverage Reference");
    expect(
      host
        .querySelector('[aria-label="Open navigation"]')
        ?.getAttribute("aria-expanded")
    ).toBe("false");
    await click(
      host.querySelector<HTMLAnchorElement>(
        'a.resource-back-link[href="/reference-hub"]'
      )!
    );
    await waitForPage("Reference Hub");
    expect(host.querySelector("#reference-hub-search")).not.toBeNull();
    expect(calls.filter(path => path === "auth.access")).toHaveLength(1);
  });
  it("traps mobile Tab on visible controls only and Escape closes the resource group before the drawer", async () => {
    await render("/reference-hub");
    await admit();
    await waitForPage("Reference Hub");
    const open = host.querySelector<HTMLButtonElement>(
      '[aria-label="Open navigation"]'
    )!;
    await click(open);
    const sidebar = host.querySelector('[aria-label="Claims Desk sidebar"]')!;
    const last = sidebar.querySelector<HTMLButtonElement>(
      '[aria-label="High Contrast mode"]'
    )!;
    await act(async () => {
      last.focus();
      last.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(document.activeElement).toBe(
      sidebar.querySelector('[aria-label="Close navigation"]')
    );
    const reference = button("Reference Hub");
    await click(reference);
    const liability = Array.from(
      sidebar.querySelectorAll<HTMLButtonElement>("button")
    ).find(node => node.textContent === "Liability & recovery")!;
    await click(liability);
    const link = sidebar.querySelector<HTMLAnchorElement>(
      'a[href="/kb/liability-guide?reference=traffic#liability-traffic-laws"]'
    )!;
    await act(async () => {
      link.focus();
      link.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(liability.getAttribute("aria-expanded")).toBe("false");
    expect(reference.getAttribute("aria-expanded")).toBe("true");
    expect(open.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(liability);
    await act(async () =>
      liability.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        })
      )
    );
    expect(reference.getAttribute("aria-expanded")).toBe("false");
    expect(open.getAttribute("aria-expanded")).toBe("true");
    await act(async () =>
      reference.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        })
      )
    );
    expect(open.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(open);
  });
  it.each([
    ["/kb/liability-guide?reference=traffic#liability-traffic-laws", "Liability Reference Guide", "liability-traffic-laws"],
    ["/kb/liability-guide?reference=negligence#liability-state-rules", "Liability Reference Guide", "liability-state-rules"],
    ["/kb/total-recon", "Total Recon Repairs", ""],
  ])("opens exact existing resource %s on a cold refresh", async (path, title, anchor) => {
    await render(path); noHub(); await admit(); await waitForPage(title);
    if (anchor) expect(host.querySelector(`[id="${anchor}"]`)).not.toBeNull();
    else expect(host.textContent).toContain("Find nearest Total Recon shop");
    expect(host.textContent).not.toContain("Page Not Found");
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(path);
    expect(calls).not.toContain("claimsWorkspace.dashboard");
  });
});
