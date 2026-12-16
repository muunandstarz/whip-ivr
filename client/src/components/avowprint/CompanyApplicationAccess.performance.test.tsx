// @vitest-environment happy-dom
import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { observable } from "@trpc/server/observable";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { trpc } from "@/lib/trpc";
import { CompanyApplicationAccess } from "./CompanyApplicationAccess";

const route = vi.hoisted(() => ({ location: "/", navigate: vi.fn() }));
vi.mock("wouter", () => ({ useLocation: () => [route.location, route.navigate] }));
vi.mock("@/const", () => ({ getLoginUrl: () => "/synthetic-login" }));

const user = { id: 41, name: "Synthetic native user", role: "admin", handlerProfileId: null };
const granted = { claimsDesk: true, workspace: false, workspaceAdmin: false, companyOwner: false };
const denied = { claimsDesk: false, workspace: false, workspaceAdmin: false, companyOwner: false };
type Pending = { path: string; started: number; resolve: (data: unknown) => void; reject: () => void };
let pending: Pending[];
let host: HTMLDivElement;
let root: Root;
let queryClient: QueryClient;
let mounted: ReturnType<typeof vi.fn>;
let mountTimes: number[];
function ClaimsChildren() {
  useEffect(() => { mounted(); mountTimes.push(Date.now()); }, []);
  return <div>Admitted Claims content</div>;
}
async function flush() {
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
}
async function render() {
  const client = trpc.createClient({ links: [() => ({ op }) => observable(observer => {
    const request: Pending = {
      path: op.path, started: Date.now(),
      resolve: data => { observer.next({ result: { data } }); observer.complete(); },
      reject: () => observer.error(new Error("Synthetic verification failure") as any),
    };
    pending.push(request);
    return () => {};
  })] });
  await act(async () => root.render(
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <CompanyApplicationAccess><ClaimsChildren /></CompanyApplicationAccess>
      </QueryClientProvider>
    </trpc.Provider>
  ));
  await flush();
}
async function resolve(path: string, data: unknown) {
  await act(async () => pending.find(request => request.path === path)!.resolve(data));
  await flush();
}
async function reject(path: string) {
  await act(async () => pending.find(request => request.path === path)!.reject());
  await flush();
}
function seed() {
  queryClient.setQueryData([["auth", "me"], { type: "query" }], user);
  queryClient.setQueryData([["auth", "access"], { type: "query" }], granted);
}
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(0);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  route.location = "/"; route.navigate.mockReset();
  pending = []; mountTimes = []; mounted = vi.fn();
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); queryClient.clear();
  vi.useRealTimers(); vi.unstubAllGlobals();
});

describe("fresh Claims admission critical path", () => {
  it("starts auth and independent access in parallel, admits only after both finish", async () => {
    await render();
    expect(pending.map(request => request.path)).toEqual(["auth.me", "auth.access"]);
    expect(pending.map(request => request.started)).toEqual([0, 0]);
    expect(mounted).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(80); });
    await resolve("auth.me", user);
    expect(mounted).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(40); });
    await resolve("auth.access", granted);
    expect(mounted).toHaveBeenCalledOnce();
    expect(mountTimes).toEqual([120]);
    console.info("Synthetic admission: auth=80ms access=120ms; both start=0ms; Claims mount=120ms. No production latency claim.");
  });
  it("does not admit from an access response arriving before fresh authentication", async () => {
    await render(); await resolve("auth.access", granted);
    expect(mounted).not.toHaveBeenCalled();
    await resolve("auth.me", user);
    expect(mounted).toHaveBeenCalledOnce();
  });
  it("does not admit from cached identity/grants, and honors a fresh revocation", async () => {
    seed(); await render(); expect(mounted).not.toHaveBeenCalled();
    expect(pending.map(request => request.path)).toEqual(["auth.me", "auth.access"]);
    await resolve("auth.me", user); expect(mounted).not.toHaveBeenCalled();
    await resolve("auth.access", denied); expect(mounted).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Application access required");
  });
  it("fails closed on authentication errors even when cached auth and fresh access grant exist", async () => {
    seed(); await render(); await resolve("auth.access", granted); await reject("auth.me");
    expect(mounted).not.toHaveBeenCalled(); expect(host.textContent).toContain("Sign in to continue");
    expect(host.textContent).toContain("Synthetic verification failure");
  });
  it("fails closed on access errors even when a previously cached grant exists", async () => {
    seed(); await render(); await resolve("auth.me", user); await reject("auth.access");
    expect(mounted).not.toHaveBeenCalled(); expect(host.textContent).toContain("Could not verify application access");
  });
  it("does not admit anonymous identities despite an inconsistent access grant", async () => {
    await render(); await resolve("auth.access", granted); await resolve("auth.me", null);
    expect(mounted).not.toHaveBeenCalled(); expect(host.textContent).toContain("Sign in to continue");
    expect(host.querySelector('a[aria-label="Sign in with Google"]')?.getAttribute("href")).toBe("/api/claims/google/start");
    expect(pending.map(request => request.path)).toEqual(["auth.me", "auth.access"]);
  });
  it("does not mount Claims children for workspace-only employees", async () => {
    await render(); await resolve("auth.me", user); await resolve("auth.access", { ...denied, workspace: true });
    expect(mounted).not.toHaveBeenCalled(); expect(host.textContent).toContain("Your AvowPrint workspace is ready");
  });
  it("unmounts Claims children on a later failed access verification rather than using the old grant", async () => {
    await render(); await resolve("auth.me", user); await resolve("auth.access", granted);
    expect(host.textContent).toContain("Admitted Claims content");
    await act(async () => { void queryClient.refetchQueries({ queryKey: [["auth", "access"]] }); });
    const retry = pending.filter(request => request.path === "auth.access").at(-1)!;
    await act(async () => retry.reject()); await flush();
    expect(host.textContent).not.toContain("Admitted Claims content");
    expect(host.textContent).toContain("Could not verify application access");
  });
  it.each(["/", "/my-dashboard", "/intake", "/doc-generator", "/avowprint"])("keeps %s Claims-branded while fresh admission is pending", async path => {
    route.location = path;
    await render();
    expect(host.textContent).toContain("Claims Desk");
    expect(host.textContent).toContain("Checking application access…");
    expect(host.querySelector('img[alt="AvowPrint"]')).toBeNull();
    expect(host.textContent).not.toContain("Your AvowPrint workspace is ready");
    expect(mounted).not.toHaveBeenCalled();
    await resolve("auth.me", user);
    expect(host.textContent).toContain("Claims Desk");
    expect(host.querySelector('img[alt="AvowPrint"]')).toBeNull();
    expect(mounted).not.toHaveBeenCalled();
    await resolve("auth.access", { ...granted, workspace: true });
    expect(host.textContent).toContain("Admitted Claims content");
    expect(host.querySelector('img[alt="AvowPrint"]')).toBeNull();
    expect(route.navigate).not.toHaveBeenCalled();
  });
  it.each(["auth.me", "auth.access"])("does not flash a cached workspace-only result when %s finishes first", async first => {
    queryClient.setQueryData([["auth", "me"], { type: "query" }], user);
    queryClient.setQueryData([["auth", "access"], { type: "query" }], { ...denied, workspace: true });
    await render();
    expect(host.textContent).toContain("Claims Desk");
    expect(host.querySelector('img[alt="AvowPrint"]')).toBeNull();
    await resolve(first, first === "auth.me" ? user : granted);
    expect(host.textContent).toContain("Checking application access…");
    expect(host.querySelector('img[alt="AvowPrint"]')).toBeNull();
    expect(mounted).not.toHaveBeenCalled();
    await resolve(first === "auth.me" ? "auth.access" : "auth.me", first === "auth.me" ? granted : user);
    expect(mounted).toHaveBeenCalledOnce();
    expect(host.querySelector('img[alt="AvowPrint"]')).toBeNull();
  });
  it("keeps AvowPrint branding and explicit navigation only after fresh workspace-only verification", async () => {
    await render();
    expect(host.querySelector('img[alt="AvowPrint"]')).toBeNull();
    await resolve("auth.me", user);
    await resolve("auth.access", { ...denied, workspace: true });
    expect(host.querySelector('img[alt="AvowPrint"]')).not.toBeNull();
    expect(host.textContent).toContain("Your AvowPrint workspace is ready");
    expect(mounted).not.toHaveBeenCalled();
    expect(route.navigate).not.toHaveBeenCalled();
    await act(async () => host.querySelector("button")!.click());
    expect(route.navigate).toHaveBeenCalledOnce();
    expect(route.navigate).toHaveBeenCalledWith("/avowprint/workspace");
  });
});
