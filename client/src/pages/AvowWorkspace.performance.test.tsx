// @vitest-environment happy-dom
import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { observable } from "@trpc/server/observable";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { trpc } from "@/lib/trpc";

// Only genuine isolated in-memory transport and deferred leaf fixtures. No
// application server, database, provider, customer data or upload is involved.
const leaf = vi.hoisted(() => ({ editorMounted: vi.fn(), readerMounted: vi.fn() }));
vi.mock("@/const", () => ({ getLoginUrl: () => "/synthetic-login" }));
vi.mock("./AvowPrint", () => ({ AvowEditor: () => {
  useEffect(() => { leaf.editorMounted(); }, []);
  return <div>Synthetic sender editor</div>;
} }));
vi.mock("@/components/avowprint/CompanyAvowReadOnly", () => ({ CompanyAvowReadOnly: () => {
  useEffect(() => { leaf.readerMounted(); }, []);
  return <div>Synthetic read-only file</div>;
} }));
vi.mock("@/components/avowprint/CompanyAvowTemplates", () => ({ CompanyAvowTemplates: () => <div>Synthetic templates</div> }));
vi.mock("@/components/avowprint/CompanyAvowWorkflows", () => ({ CompanyAvowWorkflows: () => <div>Synthetic workflows</div> }));
vi.mock("@/components/avowprint/CompanyAvowMembers", () => ({ CompanyAvowMembers: () => <div>Synthetic members</div> }));

import AvowCompanyWorkspace from "./AvowWorkspace";
const ID = "10000000-0000-4000-8000-000000000001";
const access = {
  googleAuthenticated: true, authorized: true, owner: false, role: "member",
  nativeAdmin: false, claimsAccess: false,
  profile: { userId: 7, name: "Synthetic member", email: "member@example.test", title: "" },
};
const dashboard = { asOf: 1, stats: { totalDocuments: 1, drafts: 1, awaitingSignatures: 0, completed: 0, attention: 0 }, recentDocuments: [] };
const file = { id: ID, title: "Synthetic other employee row", avowId: "AVOW-TEST", kind: "standalone", claimNumber: null, revision: 1, createdAt: 1, updatedAt: 1, status: "draft", ownerUserId: 99, folderId: null, folderName: null };
type Request = { path: string; input: any; started: number; resolved: boolean; resolve: (data: unknown) => void; reject: () => void };
let requests: Request[];
let host: HTMLDivElement;
let root: Root;
let queryClient: QueryClient;
let location: Pick<ReturnType<typeof memoryLocation>, "hook" | "searchHook">;
async function flush() {
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
}
async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}
async function render(path = "/avowprint/workspace") {
  location = memoryLocation({ path });
  const client = trpc.createClient({ links: [() => ({ op }) => observable(observer => {
    const request: Request = {
      path: op.path, input: op.input, started: Date.now(), resolved: false,
      resolve: data => { request.resolved = true; observer.next({ result: { data } }); observer.complete(); },
      reject: () => { request.resolved = true; observer.error(new Error("Synthetic request failure") as any); },
    };
    requests.push(request);
    return () => {};
  })] });
  await act(async () => root.render(
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <Router hook={location.hook} searchHook={location.searchHook}><AvowCompanyWorkspace /></Router>
      </QueryClientProvider>
    </trpc.Provider>
  ));
  await flush();
}
function calls(path: string) { return requests.filter(request => request.path === `avowWorkspace.${path}`); }
async function resolve(path: string, data: unknown) {
  const pending = calls(path).filter(request => !request.resolved);
  expect(pending.length).toBeGreaterThan(0);
  await act(async () => { for (const request of pending) request.resolve(data); });
  await flush();
}
async function click(text: string) {
  const button = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(node => node.textContent?.trim() === text);
  expect(button).toBeDefined();
  await act(async () => button!.click());
  await flush();
}
async function fill(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await flush();
}
async function admittedLibrary() {
  await render("/avowprint/workspace?area=files");
  await resolve("me", access);
  await resolve("files", [file]);
  await resolve("folders", []);
}
beforeEach(() => {
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) vi.stubEnv(key, "");
  vi.useFakeTimers(); vi.setSystemTime(0);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks(); requests = [];
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); queryClient.clear();
  vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
});

describe("isolated company navigation critical path", () => {
  it("requests only the dashboard after fresh admission, never unused Home folders or cached grants", async () => {
    queryClient.setQueryData([["avowWorkspace", "me"], { type: "query" }], access);
    await render();
    expect(requests.map(request => request.path)).toEqual(["avowWorkspace.me"]);
    expect(host.textContent).toContain("Opening AvowPrint…");
    await advance(100); await resolve("me", access);
    expect(leaf.editorMounted).not.toHaveBeenCalled();
    expect(requests.map(request => request.path)).toEqual(["avowWorkspace.me", "avowWorkspace.dashboard"]);
    expect(calls("dashboard")).toHaveLength(1);
    expect(calls("dashboard")[0].started).toBe(100);
    await advance(80); await resolve("dashboard", dashboard);
    expect(host.textContent).toContain("Welcome, Synthetic member.");
    expect(calls("folders")).toHaveLength(0);
    console.info("Isolated Home: me=100ms, dashboard=80ms, ready=180ms; post-admission reads 2→1 (no Home folders). Not production timing.");
  });

  it("opens the confirmed Library draft at 40ms without two optional 300ms list refreshes", async () => {
    await admittedLibrary();
    const create = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(node => node.textContent?.trim() === "New document")!;
    await act(async () => { create.click(); create.click(); }); await flush();
    expect(calls("create")).toHaveLength(1);
    await advance(40); await resolve("create", { id: ID });
    expect(calls("files")).toHaveLength(1);
    expect(calls("folders")).toHaveLength(1);
    expect(calls("document")).toHaveLength(1);
    expect(calls("document")[0].started).toBe(40);
    expect(host.textContent).toContain("Checking company file and sender access…");
    // The draft ID is authoritative, not permission to mount an editor. Even
    // after arbitrary time elapses, the fresh document proof still gates it.
    await advance(300);
    expect(leaf.editorMounted).not.toHaveBeenCalled();
    expect(leaf.readerMounted).not.toHaveBeenCalled();
    expect(calls("create")).toHaveLength(1);
    console.info("Isolated confirmed create: ownership read starts 340→40ms with former list delays=300ms; optional post-create reads 2→0. Not production timing.");
  });

  it("does not refetch hidden Documents, and returns with fresh rows on the same controlled input", async () => {
    await admittedLibrary();
    const input = host.querySelector<HTMLInputElement>('input[placeholder="Search title or reference"]')!;
    await fill(input, "retained"); await resolve("files", [file]);
    await click("Home");
    const count = calls("files").length;
    await act(async () => { void queryClient.invalidateQueries({ queryKey: [["avowWorkspace", "files"]] }); });
    await flush();
    expect(calls("files")).toHaveLength(count);
    expect(host.querySelector('input[placeholder="Search title or reference"]')).toBe(input);
    expect(input.closest("[hidden]")).not.toBeNull();
    // A read that used to expose another employee's row must not be reused
    // when it may since have become Confidential. Re-entry waits for a read.
    await advance(70);
    await click("Documents");
    expect(calls("files")).toHaveLength(count + 1);
    expect(calls("files").at(-1)?.started).toBe(70);
    expect(host.querySelector('input[placeholder="Search title or reference"]')).toBe(input);
    expect(input.value).toBe("retained");
    expect(host.textContent).toContain("Loading company files…");
    expect(host.textContent).not.toContain(file.title);
    input.focus(); input.setSelectionRange(2, 5);
    await advance(200); await resolve("files", []);
    expect(host.textContent).not.toContain(file.title);
    expect(host.textContent).toContain("No matching files");
    expect(host.querySelector('input[placeholder="Search title or reference"]')).toBe(input);
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([2, 5]);
  });

  it("makes exactly one correct Home-category request, including reselection, without stale retained filters", async () => {
    await admittedLibrary();
    const input = host.querySelector<HTMLInputElement>('input[placeholder="Search title or reference"]')!;
    await fill(input, "retained"); await resolve("files", [file]);
    await click("Home");
    const before = calls("files").length;
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="View needs attention"]')!.click());
    await flush();
    expect(calls("files")).toHaveLength(before + 1);
    expect(calls("files").slice(before).map(request => request.input)).toEqual([{ mine: false, query: undefined, dashboardCategory: "attention" }]);
    expect(input.value).toBe("");
    expect(host.querySelector('input[placeholder="Search title or reference"]')).toBe(input);
    await resolve("files", []);
    await click("Home");
    const again = calls("files").length;
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="View needs attention"]')!.click());
    await flush();
    expect(calls("files")).toHaveLength(again + 1);
    expect(host.textContent).toContain("Loading company files…");
    expect(host.querySelector('input[placeholder="Search title or reference"]')).toBe(input);
    await resolve("files", []);
    expect(host.textContent).toContain("No documents needing attention");
  });

  it("does not admit from cached company proof after a fresh error or account revocation", async () => {
    queryClient.setQueryData([["avowWorkspace", "me"], { type: "query" }], access);
    await render("/avowprint/workspace?area=files");
    expect(requests.map(request => request.path)).toEqual(["avowWorkspace.me"]);
    await act(async () => calls("me")[0].reject()); await flush();
    expect(host.textContent).toContain("Could not open AvowPrint");
    expect(calls("files")).toHaveLength(0);
    expect(calls("folders")).toHaveLength(0);
    await click("Try opening again");
    await resolve("me", { ...access, googleAuthenticated: false });
    expect(host.textContent).toContain("Continue with Google");
    expect(calls("files")).toHaveLength(0);
    expect(leaf.editorMounted).not.toHaveBeenCalled();
    expect(leaf.readerMounted).not.toHaveBeenCalled();
  });

  it("keeps search and cursor stable but never shows old other-employee rows after a fresh read error", async () => {
    await admittedLibrary();
    const input = host.querySelector<HTMLInputElement>('input[placeholder="Search title or reference"]')!;
    input.focus(); await fill(input, "Synthetic"); await resolve("files", [file]);
    expect(host.textContent).toContain(file.title);
    input.setSelectionRange(1, 4);
    await act(async () => { void queryClient.refetchQueries({ queryKey: [["avowWorkspace", "files"]] }); });
    await flush();
    expect(host.textContent).not.toContain(file.title);
    const pending = calls("files").filter(request => !request.resolved);
    await act(async () => { for (const request of pending) request.reject(); }); await flush();
    expect(host.textContent).toContain("Synthetic request failure");
    expect(host.textContent).not.toContain(file.title);
    expect(host.querySelector('input[placeholder="Search title or reference"]')).toBe(input);
    expect(input.disabled).toBe(false);
    expect(input.value).toBe("Synthetic");
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([1, 4]);
    expect(calls("create")).toHaveLength(0);
  });

  it("fences cached selected-folder counts until the fresh reactivation response", async () => {
    const folder = { id: "20000000-0000-4000-8000-000000000001", name: "Synthetic selected folder", ownerUserId: 7, revision: 1, createdAt: 1, updatedAt: 1, documentCount: 5, canManage: true };
    await render("/avowprint/workspace?area=files");
    await resolve("me", access); await resolve("files", []); await resolve("folders", [folder]);
    await click(folder.name); await resolve("files", []);
    expect(host.textContent).toContain(`${folder.name} · 5 files`);
    await click("Home");
    expect(calls("folders")).toHaveLength(1);
    await act(async () => { void queryClient.invalidateQueries({ queryKey: [["avowWorkspace", "folders"]] }); }); await flush();
    expect(calls("folders")).toHaveLength(1);
    await click("Documents");
    expect(calls("folders")).toHaveLength(2);
    expect(host.textContent).not.toContain("· 5 files");
    expect(host.textContent).toContain("Loading shared folders…");
    await resolve("folders", [{ ...folder, documentCount: 0 }]);
    expect(host.textContent).toContain(`${folder.name} · 0 files`);
    expect(host.textContent).not.toContain("· 5 files");
  });
});
