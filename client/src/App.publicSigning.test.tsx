// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import superjson from "superjson";
import type { AvowPublicRequest } from "@shared/avowprintNative";
import { AVOW_CONSENT } from "@shared/avowprintNative";
import { trpc } from "@/lib/trpc";
import { createClaimsDeskLinks } from "@/lib/claimsDeskTransport";
import * as preloadModule from "@/lib/claimsDeskRoutePreload";
import App from "./App";

// Only the external phone SDK is mocked. App, Wouter, AvowSign, access gate,
// theme, directory/softphone providers, QueryClient and tRPC links are real.
const services = vi.hoisted(() => ({ phone: vi.fn() }));
vi.mock("aircall-everywhere", () => ({ default: class { constructor() { services.phone(); } } }));

const TOKEN = "R".repeat(43);
const QUERY_TOKEN = "Q".repeat(43);
const hosts = ["avowprint.drivewhip.com", "whipclaimsivr.com"];
const paths = ["/avowprint/sign", "/avowprint/sign/"];
const invalidPaths = [
  "/avowprint/sign/child", "/avowprint/sign-extra", "/avowprint/signature",
  "/avowprint/sign//", "/avowprint//sign", "/Avowprint/sign", "/avowprint/Sign",
  "/avowprint/%73ign", "/%61vowprint/sign", "/avowprint/sign%2f", "/avowprint%2fsign",
];
let activeInvitation: boolean;
const invitation = (): AvowPublicRequest => ({
  id: "synthetic-routing-request", avowId: "AVOW-SYNTHETIC", title: "Synthetic routing agreement",
  sourceSha256: "a".repeat(64), status: activeInvitation ? "active" : "voided", completed: false,
  recipient: { id: "synthetic-recipient", name: "Synthetic Route Recipient", email: "route@example.invalid", status: "viewed" },
  fields: [], canSign: activeInvitation, waitingFor: [], expiresAt: Date.now() + 3_600_000,
  consentText: AVOW_CONSENT, trust: "self-issued",
});
let host: HTMLDivElement;
let root: Root;
let queryClient: QueryClient;
let requests: { url: string; init: RequestInit; hash: string }[];
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("React", React);
  services.phone.mockClear();
  activeInvitation = false;
  requests = [];
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, init: init ?? {}, hash: window.location.hash });
    if (url.includes("/api/trpc/avowprintSigning.open")) {
      return new Response(JSON.stringify([{ result: { data: superjson.serialize(invitation()) } }]), {
        headers: { "content-type": "application/json" },
      });
    }
    if (url === "/api/avowprint/sign/document") return new Response("Synthetic document service unavailable", { status: 503 });
    // No real external request ever runs. Negative native routes retain their
    // real fresh Claims admission (denied here at the service boundary).
    if (url.includes("/api/trpc/auth.")) return new Response("Synthetic unauthenticated service", { status: 401 });
    throw new Error(`Unexpected service operation in isolated signer routing test: ${url.split("?")[0]}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); queryClient.clear();
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
  window.history.replaceState(null, "", "/");
});
async function settleUntil(check: () => void) {
  let failure: unknown;
  for (let attempt = 0; attempt < 200; attempt++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    try { check(); return; } catch (error) { failure = error; }
  }
  throw failure;
}
async function render(hostname: string, path: string) {
  vi.spyOn(window.location, "hostname", "get").mockReturnValue(hostname);
  window.history.replaceState({ harmless: "kept" }, "", path);
  const preload = vi.spyOn(preloadModule, "preloadClaimsDeskRoute");
  const client = trpc.createClient({ links: createClaimsDeskLinks() });
  await act(async () => root.render(
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}><App /></QueryClientProvider>
    </trpc.Provider>
  ));
  // Await observable UI, not a machine-dependent lazy import duration.
  await settleUntil(() => {
    if (paths.includes(window.location.pathname)) {
      expect(host.textContent).toContain(path.endsWith(`#token=${TOKEN}`) ? "Synthetic routing agreement" : "Open your original signing link");
    } else if (hostname === hosts[0]) expect(host.textContent).toMatch(/Page Not Found|Page not found/i);
    else expect(requests.some(request => request.url.includes("auth.me"))).toBe(true);
  });
  return { preload };
}
function noClaimsSurface() {
  // Inspect the mounted React tree rather than mocking application providers.
  // This is deliberately tied to the project's installed React DOM version.
  type Fiber = { type?: { name?: string; displayName?: string } | string; child?: Fiber | null; sibling?: Fiber | null };
  const tree = (root as unknown as { _internalRoot: { current: Fiber } })._internalRoot.current;
  const names: string[] = [];
  const visit = (fiber: Fiber | null | undefined) => {
    if (!fiber) return;
    if (fiber.type && typeof fiber.type !== "string") names.push(fiber.type.displayName ?? fiber.type.name ?? "");
    visit(fiber.child); visit(fiber.sibling);
  };
  visit(tree);
  expect(names).toEqual(expect.arrayContaining(["App", "AvowSign", "ThemeProvider"]));
  for (const name of ["CompanyApplicationAccess", "ImpersonationProvider", "SoftphoneProvider", "FloatingSoftphone", "PolicyLookupTooltip"]) expect(names).not.toContain(name);
  expect(services.phone).not.toHaveBeenCalled();
  expect(host.querySelector("#aircall-global-phone-container")).toBeNull();
  expect(host.querySelector("iframe")).toBeNull();
  expect(host.textContent).not.toMatch(/Checking application access|Sign in to continue|Claims Desk/);
  expect(requests.some(request => /auth\.|handlers\.|handlerDirectory|errors\.|intake\.|aircall/i.test(request.url))).toBe(false);
}

describe("actual App public invitation entry on company and native hosts", () => {
  it.each(hosts.flatMap(hostname => paths.flatMap(path => ["", "?utm_source=invitation&utm_campaign=synthetic"].map(query => [hostname, path, query]))))(
    "opens the real public signer on %s%s%s before any Claims services", async (hostname, path, query) => {
      const { preload } = await render(hostname, `${path}${query}#token=${TOKEN}`);
      expect(host.textContent).toContain("Private invitation");
      expect(host.textContent).toContain("Synthetic routing agreement");
      expect(host.textContent).toContain("This request was voided");
      expect(host.textContent).not.toContain("Page Not Found");
      expect(preload).not.toHaveBeenCalled();
      noClaimsSurface();
      expect(requests).toHaveLength(1);
      const request = requests[0];
      expect(request.hash).toBe("");
      expect(request.url).not.toContain(TOKEN);
      expect(request.init).toMatchObject({ method: "POST", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
      expect(JSON.parse(String(request.init.body))["0"].json.token).toBe(TOKEN);
      expect(window.location.pathname).toBe(path);
      expect(window.location.search).toBe(query);
      expect(window.history.state).toEqual({ harmless: "kept" });
      expect(host.innerHTML).not.toContain(TOKEN);
      expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    }
  );
  it.each(hosts.flatMap(hostname => paths.map(path => [hostname, path])))(
    "keeps an active real signer and document bearer isolated on %s%s", async (hostname, path) => {
      activeInvitation = true;
      await render(hostname, `${path}?utm_source=synthetic#token=${TOKEN}`);
      await settleUntil(() => { expect(host.textContent).toContain("Document unavailable"); });
      expect(host.textContent).toContain("Synthetic routing agreement"); noClaimsSurface();
      expect(requests).toHaveLength(2);
      const document = requests.find(request => request.url === "/api/avowprint/sign/document")!;
      expect(document.init).toMatchObject({ method: "POST", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
      expect(new Headers(document.init.headers).get("authorization")).toBe(`Bearer ${TOKEN}`);
      expect(document.hash).toBe(""); expect(document.url).not.toContain(TOKEN);
      expect(host.innerHTML).not.toContain(TOKEN);
      expect(requests.some(request => /Signing\.(submit|decline|check)/.test(request.url))).toBe(false);
    }
  );
  it.each(hosts.flatMap(hostname => paths.map(path => [hostname, path])))(
    "never opens a query-only capability on %s%s", async (hostname, path) => {
      const { preload } = await render(hostname, `${path}?token=${QUERY_TOKEN}&utm_source=synthetic`);
      expect(host.textContent).toContain("Open your original signing link");
      expect(host.textContent).toContain("No Whip account is needed");
      expect(fetchMock).not.toHaveBeenCalled(); expect(preload).not.toHaveBeenCalled(); noClaimsSurface();
    }
  );
  it.each(hosts.flatMap(hostname => paths.map(path => [hostname, path])))(
    "preserves fragment authority over a query token on %s%s", async (hostname, path) => {
      await render(hostname, `${path}?token=${QUERY_TOKEN}#token=${TOKEN}`);
      expect(host.textContent).toContain("Synthetic routing agreement");
      expect(JSON.parse(String(requests[0].init.body))["0"].json.token).toBe(TOKEN);
      expect(String(requests[0].init.body)).not.toContain(QUERY_TOKEN); noClaimsSurface();
    }
  );
  it.each(hosts.flatMap(hostname => paths.map(path => [hostname, path])))(
    "does not fall back to the query when the fragment is malformed on %s%s", async (hostname, path) => {
      await render(hostname, `${path}?token=${QUERY_TOKEN}#token=invalid`);
      expect(host.textContent).toContain("Open your original signing link");
      expect(window.location.hash).toBe(""); expect(fetchMock).not.toHaveBeenCalled(); noClaimsSurface();
    }
  );
  it.each(hosts.flatMap(hostname => invalidPaths.map(path => [hostname, path])))(
    "never renders the public signer for a non-public pathname on %s%s", async (hostname, path) => {
      await render(hostname, `${path}?utm_source=synthetic#token=${TOKEN}`);
      expect(host.textContent).not.toContain("Private invitation");
      expect(host.textContent).not.toContain("Synthetic routing agreement");
      expect(requests.some(request => request.url.includes("avowprintSigning."))).toBe(false);
      // Routing does not consume or relocate an unsupported path's fragment.
      expect(window.location.hash).toBe(`#token=${TOKEN}`);
      if (hostname === hosts[0]) {
        expect(host.textContent).toMatch(/Page Not Found|Page not found/i);
        expect(requests).toHaveLength(0);
      } else expect(requests.some(request => request.url.includes("auth.me"))).toBe(true);
    }
  );
});
