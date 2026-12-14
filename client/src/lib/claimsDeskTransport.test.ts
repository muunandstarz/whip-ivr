import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initTRPC } from "@trpc/server";
import { createHTTPServer } from "@trpc/server/adapters/standalone";
import { createTRPCUntypedClient } from "@trpc/client";
import type { Server } from "node:http";
import superjson from "superjson";
import { claimsDeskFetch, createClaimsDeskLinks, usesProgressiveQueryResults } from "./claimsDeskTransport";

const nativeFetch = globalThis.fetch;
const servers: Server[] = [];
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
async function withDeadline<T>(promise: Promise<T>) {
  let timer: ReturnType<typeof setTimeout>;
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Fast query waited for the unresolved slow query")), 3000); })]);
  } finally { clearTimeout(timer!); }
}
beforeEach(() => vi.stubGlobal("window", { location: { pathname: "/intake" } }));
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); })));
});

describe("Claims Desk progressive query transport", () => {
  it("resolves fast data from the same authenticated HTTP batch before its slow sibling", async () => {
    const slow = deferred<string>();
    const began = deferred<void>();
    const t = initTRPC.create({ transformer: superjson });
    const router = t.router({
      fast: t.procedure.query(() => ({ ready: true, timestamp: new Date("2026-12-09T12:00:00Z") })),
      slow: t.procedure.query(async () => { began.resolve(); return slow.promise; }),
    });
    const server = createHTTPServer({ router });
    servers.push(server);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as { port: number };
    const requests: { url: string; headers: Headers; credentials?: RequestCredentials }[] = [];
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: String(input), headers: new Headers(init?.headers), credentials: init?.credentials });
      return nativeFetch(input, init);
    });
    const client = createTRPCUntypedClient({ links: createClaimsDeskLinks(`http://127.0.0.1:${address.port}`) });
    let slowSettled = false;
    const fastResult = client.query("fast");
    const slowResult = client.query("slow").then(value => { slowSettled = true; return value; });
    try {
      await began.promise;
      expect(await withDeadline(fastResult)).toEqual({ ready: true, timestamp: new Date("2026-12-09T12:00:00Z") });
      expect(slowSettled).toBe(false);
      expect(requests).toHaveLength(1);
      expect(requests[0].url).toContain("fast,slow");
      expect(requests[0].headers.get("trpc-accept")).toBe("application/jsonl");
      expect(requests[0].credentials).toBe("include");
    } finally { slow.resolve("complete"); await slowResult; }
  });

  it("streams only queries, never mutations, subscriptions or native signing operations", () => {
    expect(usesProgressiveQueryResults("query", "intake.list")).toBe(true);
    expect(usesProgressiveQueryResults("query", "handlers.list")).toBe(true);
    expect(usesProgressiveQueryResults("query", "claimsDesk.callbackQueue")).toBe(true);
    for (const type of ["mutation", "subscription"]) expect(usesProgressiveQueryResults(type, "intake.reassign")).toBe(false);
    for (const method of ["open", "status", "submit", "requests"]) expect(usesProgressiveQueryResults("query", `avowprintSigning.${method}`)).toBe(false);
  });

  it("preserves Headers objects and reads only the current in-memory handler selection", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("ok"));
    vi.stubGlobal("fetch", fetch);
    Object.assign(window, { __whipActiveImpersonation: "72" });
    await claimsDeskFetch("/api/trpc/intake.list", { headers: new Headers({ "trpc-accept": "application/jsonl", "x-existing": "kept" }) });
    let options = fetch.mock.calls[0][1] as RequestInit;
    expect(new Headers(options.headers).get("x-impersonate-handler-id")).toBe("72");
    expect(new Headers(options.headers).get("trpc-accept")).toBe("application/jsonl");
    expect(new Headers(options.headers).get("x-existing")).toBe("kept");
    delete (window as unknown as { __whipActiveImpersonation?: string }).__whipActiveImpersonation;
    await claimsDeskFetch("/api/trpc/intake.list");
    options = fetch.mock.calls[1][1] as RequestInit;
    expect(new Headers(options.headers).has("x-impersonate-handler-id")).toBe(false);
  });

  it.each(["avowprint.drivewhip.com", "whipclaimsivr.com"].flatMap(hostname => ["/avowprint/sign", "/avowprint/sign/"].map(pathname => [hostname, pathname])))("keeps private signing credential-free, uncached and without a referrer or preview identity on %s%s", async (hostname, pathname) => {
    const fetch = vi.fn().mockResolvedValue(new Response("ok"));
    vi.stubGlobal("fetch", fetch);
    Object.assign(window, { location: { pathname, hostname, search: "?utm_source=synthetic", hash: "#token=" + "A".repeat(43) }, __whipActiveImpersonation: "72" });
    const headers = new Headers({ "content-type": "application/json", "x-impersonate-handler-id": "99", "x-existing": "kept", Authorization: `Bearer ${"A".repeat(43)}` });
    await claimsDeskFetch("/api/avowprint/sign/document", { method: "POST", body: "private-test", headers, credentials: "include", cache: "force-cache", referrerPolicy: "unsafe-url" });
    const options = fetch.mock.calls[0][1] as RequestInit;
    expect(options).toMatchObject({ credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", method: "POST", body: "private-test" });
    expect(new Headers(options.headers).has("x-impersonate-handler-id")).toBe(false);
    expect(new Headers(options.headers).get("authorization")).toBe(`Bearer ${"A".repeat(43)}`);
    expect(new Headers(options.headers).get("x-existing")).toBe("kept");
    expect(headers.get("x-impersonate-handler-id")).toBe("99");
    expect(String(fetch.mock.calls[0][0])).not.toContain("A".repeat(43));
  });

  it("preserves a Request's private bearer header while removing its preview identity on the slash page", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("ok")); vi.stubGlobal("fetch", fetch);
    Object.assign(window, { location: { pathname: "/avowprint/sign/" }, __whipActiveImpersonation: "72" });
    const request = new Request("https://example.invalid/api/avowprint/sign/document", { method: "POST", headers: { Authorization: "Bearer synthetic-private", "x-impersonate-handler-id": "99" }, credentials: "include" });
    await claimsDeskFetch(request);
    const options = fetch.mock.calls[0][1] as RequestInit;
    expect(options.credentials).toBe("omit"); expect(options.cache).toBe("no-store"); expect(options.referrerPolicy).toBe("no-referrer");
    expect(new Headers(options.headers).get("authorization")).toBe("Bearer synthetic-private");
    expect(new Headers(options.headers).has("x-impersonate-handler-id")).toBe(false);
  });

  it.each(["/avowprint/sign/child", "/avowprint/sign-extra", "/avowprint/sign//", "/avowprint/Sign", "/avowprint/%73ign", "/avowprint/sign%2f"])("does not apply public credential policy to unsupported native pathname %s", async pathname => {
    const fetch = vi.fn().mockResolvedValue(new Response("ok")); vi.stubGlobal("fetch", fetch);
    Object.assign(window, { location: { pathname, hostname: "whipclaimsivr.com" }, __whipActiveImpersonation: "72" });
    await claimsDeskFetch("/api/trpc/auth.me");
    const options = fetch.mock.calls[0][1] as RequestInit;
    expect(options.credentials).toBe("include"); expect(options.cache).toBeUndefined();
    expect(new Headers(options.headers).get("x-impersonate-handler-id")).toBe("72");
  });
});

describe("company transport isolation", () => {
  it.each(["avowprint.drivewhip.com", "preview.manus.computer"])("strips Claims impersonation on %s", async hostname => {
    if (hostname === "preview.manus.computer") { vi.stubEnv("DEV", true); vi.stubEnv("VITE_AVOWPRINT_COMPANY_PREVIEW", "true"); }
    Object.assign(window, { location: { pathname: "/", hostname }, __whipActiveImpersonation: "72" });
    const fetch = vi.fn().mockResolvedValue(new Response("ok")); vi.stubGlobal("fetch", fetch);
    await claimsDeskFetch("/api/trpc/avowWorkspace.me", { headers: new Headers({ "x-impersonate-handler-id": "99", "x-existing": "kept" }) });
    const options = fetch.mock.calls[0][1] as RequestInit;
    expect(new Headers(options.headers).has("x-impersonate-handler-id")).toBe(false);
    expect(new Headers(options.headers).get("x-existing")).toBe("kept");
    expect(options.credentials).toBe("include");
  });
});
