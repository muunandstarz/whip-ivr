import express from "express";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PRESENTER_MODULE_IDS } from "../shared/academyPresenter";
import { sdk } from "./_core/sdk";
import { COOKIE_NAME } from "../shared/const";
const h = vi.hoisted(() => ({
  ownerId: "fixture-configured-owner",
  user: null as any,
  signed: vi.fn(),
  bytes: new Uint8Array([1, 2, 3]),
}));
vi.mock("./_core/env", () => ({ ENV: { ownerOpenId: h.ownerId } }));
vi.mock("./_core/sdk", () => ({
  sdk: { authenticateRequest: vi.fn(async () => h.user) },
}));
vi.mock("./storage", () => ({
  storageGetSignedUrl: (...args: unknown[]) => h.signed(...args),
}));
vi.mock("./academyPresenter/assets.json", () => ({
  default: {
    "fixture.png": {
      key: "public/fixture.png",
      sha256:
        "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81",
    },
  },
}));
import {
  academyPresenterRouter,
  issuePresenterGrant,
  presenterOwner,
  PRESENTER_TTL_MS,
  PRESENTER_MAX_MS,
  renewPresenterGrant,
  readPresenterGrant,
} from "./academyPresenter";
import { registerAcademyPresenterApi } from "./academyPresenterApi";
const owner = {
  id: 1,
  openId: h.ownerId,
  role: "admin",
  name: "Not an authorization input",
  email: "not-an-auth-input@example.test",
};
const headers = { cookie: `${COOKIE_NAME}=fixture-session` };
let server: ReturnType<typeof createServer>;
let base: string;
let access: ReturnType<typeof issuePresenterGrant>;
const request = (extra: Record<string, string> = {}) =>
  ({
    headers: { ...headers, ...extra },
    get: (name: string) => (name === "host" ? new URL(base).host : undefined),
  }) as any;
beforeEach(async () => {
  process.env.NODE_ENV = "test";
  h.user = owner;
  h.signed.mockReset();
  const app = express();
  registerAcademyPresenterApi(app);
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
  access = issuePresenterGrant(owner, request(), base);
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await new Promise<void>(resolve => {
    server.closeAllConnections();
    server.close(() => resolve());
  });
});
const url = (resource = "index.html") =>
  base + access.path.replace("index.html", resource);
async function get(
  resource = "index.html",
  extra: Record<string, string> = {},
  method = "GET"
) {
  return fetch(url(resource), { headers: { ...headers, ...extra }, method });
}

describe("exact owner-only presenter capabilities and resource access", () => {
  it("mints only exact configured native owner capability, never role/name/email alone", async () => {
    for (const user of [
      null,
      {
        ...owner,
        id: 2,
        openId: "other-admin",
        name: "Jasmine",
        email: owner.email,
      },
      { ...owner, role: "user" },
      { ...owner, isCron: true },
      { ...owner, impersonating: true },
      { ...owner, isImpersonating: true },
    ]) {
      h.user = user;
      for (const method of ["GET", "HEAD"])
        for (const resource of ["index.html", "img/fixture.png"]) {
          const response = await get(resource, {}, method);
          expect(response.status).toBe(user ? 403 : 401);
          expect(response.headers.get("cache-control")).toContain("no-store");
          expect(response.headers.get("location")).toBeNull();
          expect(await response.text()).not.toContain("Trainer talk path");
        }
      expect(presenterOwner(user, request())).toBe(false);
    }
    expect(h.signed).not.toHaveBeenCalled();
    for (const user of [
      null,
      { ...owner, openId: "not-owner" },
      { ...owner, role: "user" },
    ]) {
      await expect(
        academyPresenterRouter
          .createCaller({
            user,
            req: request(),
            res: { setHeader: vi.fn() },
          } as any)
          .access({ origin: base, viewerId: user?.id ?? 1 })
      ).rejects.toThrow();
    }
  });
  it("denies header presence, empty preview header, marker cookie, invalid identity and authentication errors", async () => {
    for (const extra of [
      { "x-impersonate-handler-id": "42" },
      { "x-impersonate-handler-id": "" },
      { "x-handler-preview": "" },
      { cookie: `${headers.cookie}; whip_handler_preview=1` },
    ]) {
      expect(() => issuePresenterGrant(owner, request(extra), base)).toThrow();
      for (const resource of ["index.html", "img/fixture.png"])
        for (const method of ["GET", "HEAD"])
          expect((await get(resource, extra, method)).status).toBe(403);
    }
    expect(() =>
      issuePresenterGrant(owner, request(), "https://foreign.test")
    ).toThrow();
    expect(() =>
      issuePresenterGrant(owner, request({ cookie: "" }), base)
    ).toThrow();
    vi.mocked(sdk.authenticateRequest).mockRejectedValueOnce(
      new Error("fixture auth unavailable")
    );
    expect((await get()).status).toBe(401);
    expect(() =>
      issuePresenterGrant(
        owner,
        request({ "sec-fetch-site": "cross-site" }),
        base
      )
    ).toThrow();
    expect(() =>
      issuePresenterGrant({ ...owner, id: -1 }, request(), base)
    ).toThrow();
  });
  it("serves owner HTML with opaque isolation, exact nonce and no learner events/storage writes", async () => {
    const response = await get();
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain(access.nonce);
    expect(html).toContain(`\"origin\":\"${base}\"`);
    expect(html).toContain("e.origin!==DESK_ORIGIN");
    expect(html).toContain("e.source!==window.parent");
    expect(html).not.toMatch(
      /localStorage|postMessage\([\s\S]*?,'\*'\)|fetch\s*\(|XMLHttpRequest|https:\/\/d36hbw/
    );
    expect(html).toContain("function emit(type,extra){}");
    expect(html).toContain("function receiveDesk");
    const csp = response.headers.get("content-security-policy")!;
    expect(csp).toContain("sandbox allow-scripts;");
    expect(csp).not.toContain("allow-same-origin");
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("frame-ancestors 'self'");
    expect(response.headers.get("vary")).toContain("Cookie");
    expect((await get("index.html", {}, "HEAD")).status).toBe(200);
    expect(await (await get("index.html", {}, "HEAD")).text()).toBe("");
  });
  it("binds capability to session/account/expiry and never leaks from cached conditionals", async () => {
    expect(
      (await get("index.html", { cookie: `${COOKIE_NAME}=another-session` }))
        .status
    ).toBe(403);
    h.user = { ...owner, id: 7 };
    expect((await get()).status).toBe(403);
    h.user = owner;
    const cached = await get();
    const etag = cached.headers.get("etag");
    h.user = { ...owner, openId: "other-admin" };
    expect(
      (await get("index.html", { "if-none-match": etag || "*" })).status
    ).toBe(403);
    h.user = owner;
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + PRESENTER_TTL_MS + 1000);
    expect((await get()).status).toBe(403);
    expect((await get("img/fixture.png", {}, "HEAD")).status).toBe(403);
  });
  it("rejects unknown/traversal paths and arbitrary asset URLs", async () => {
    for (const resource of [
      "README.md",
      "img/unknown.png",
      "img/__proto__",
      "img/constructor",
      "img/%2e%2e%2fhub.html",
      "%2e%2e%2fhub.html",
      "img/https%3A%2F%2Fevil.test",
      "img/a.png/extra",
    ]) {
      const response = await get(resource);
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toContain("no-store");
    }
    expect(h.signed).not.toHaveBeenCalled();
  });
  it("proxies hash-verified managed bytes, without redirects/public URLs; HEAD avoids storage", async () => {
    expect((await get("img/fixture.png", {}, "HEAD")).status).toBe(200);
    expect(h.signed).not.toHaveBeenCalled();
    h.signed.mockResolvedValue(
      "https://d36hbw14aib5lz.cloudfront.net/fixture.png"
    );
    const realFetch = globalThis.fetch;
    const upstream = vi.fn(async () => new Response(h.bytes, { status: 200 }));
    vi.stubGlobal("fetch", ((input: any, options: any) =>
      String(input).startsWith(base)
        ? realFetch(input, options)
        : upstream()) as typeof fetch);
    const response = await get("img/fixture.png");
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(
      createHash("sha256")
        .update(Buffer.from(await response.arrayBuffer()))
        .digest("hex")
    ).toBe("039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81");
    expect(h.signed).toHaveBeenCalledWith("public/fixture.png");
    h.signed.mockResolvedValue("https://evil.test/image.png");
    expect((await get("img/fixture.png")).status).toBe(503);
    h.signed.mockResolvedValue(
      "https://d36hbw14aib5lz.cloudfront.net/fixture.png"
    );
    upstream.mockResolvedValueOnce(new Response("changed bytes"));
    expect((await get("img/fixture.png")).status).toBe(503);
  });
  it("keeps supplied trainer source entirely outside client assets/bundle imports", () => {
    const html = readFileSync("server/academyPresenter/hub.html", "utf8");
    expect(html).toContain("Trainer talk path");
    expect(html).toContain("DESK_CONFIG");
    const ids = Array.from(
      html.matchAll(/\bmod\((['"])([^'"]+)\1/g),
      match => match[2]
    );
    expect(ids).toEqual([...PRESENTER_MODULE_IDS]);
    expect(ids).toHaveLength(48);
    expect(new Set(ids).size).toBe(48);
    const app = readFileSync("client/src/App.tsx", "utf8");
    expect(app).toContain('path="/training/presenter"');
  });
  it("renews the same random capability and nonce beyond ten minutes, always capped at five minutes and two hours", async () => {
    const started = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(started);
    access = issuePresenterGrant(owner, request(), base);
    const id = access.path.split("/")[3];
    expect(access.absoluteExpiresAt).toBe(started + PRESENTER_MAX_MS);
    const caller = academyPresenterRouter.createCaller({
      user: owner,
      req: request(),
      res: { setHeader: vi.fn() },
    } as any);
    for (let minute = 4; minute < 120; minute += 4) {
      clock.mockReturnValue(started + minute * 60_000);
      const next = await caller.renew({
        origin: base,
        viewerId: owner.id,
        capability: id,
      });
      expect(next.path).toBe(access.path);
      expect(next.nonce).toBe(access.nonce);
      expect(next.absoluteExpiresAt).toBe(access.absoluteExpiresAt);
      expect(next.expiresAt).toBe(
        Math.min(Date.now() + PRESENTER_TTL_MS, started + PRESENTER_MAX_MS)
      );
      expect((await get("index.html", {}, "HEAD")).status).toBe(200);
    }
    clock.mockReturnValue(started + 119 * 60_000);
    const final = await caller.renew({
      origin: base,
      viewerId: 1,
      capability: id,
    });
    expect(final.expiresAt).toBe(started + PRESENTER_MAX_MS);
    clock.mockReturnValue(started + PRESENTER_MAX_MS);
    await expect(
      caller.renew({ origin: base, viewerId: 1, capability: id })
    ).rejects.toThrow();
    expect((await get()).status).toBe(403);
    expect((await get("img/fixture.png", {}, "HEAD")).status).toBe(403);
    expect(h.signed).not.toHaveBeenCalled();
  });
  it("cannot renew an expired or unknown capability or silently issue a replacement", async () => {
    const id = access.path.split("/")[3];
    const expiredAt = access.expiresAt;
    vi.spyOn(Date, "now").mockReturnValue(expiredAt);
    expect(() => renewPresenterGrant(id, owner, request(), base)).toThrow();
    expect(readPresenterGrant(id, owner, request())).toBeNull();
    expect(() =>
      renewPresenterGrant("z".repeat(43), owner, request(), base)
    ).toThrow();
    expect((await get()).status).toBe(403);
  });
  it("reauthorizes every renewal against exact owner, account, session, preview, cron and validated origin", async () => {
    const id = access.path.split("/")[3];
    const failures = [
      { user: null },
      { user: { ...owner, id: 2 } },
      { user: { ...owner, openId: "other-admin" } },
      { user: { ...owner, role: "user" } },
      { user: { ...owner, isCron: true } },
      { user: { ...owner, impersonating: true } },
      { user: { ...owner, isImpersonating: true } },
      { user: { ...owner, id: -1 } },
      { extra: { cookie: `${COOKIE_NAME}=different-session` } },
      { extra: { cookie: "" } },
      { extra: { cookie: `${headers.cookie}; whip_handler_preview=` } },
      { extra: { "x-handler-preview": "" } },
      { extra: { "x-impersonate-handler-id": "" } },
      { extra: { "sec-fetch-site": "cross-site" } },
      { extra: { "sec-fetch-site": "same-site" } },
      { extra: { origin: "https://foreign.test" } },
      { origin: "https://foreign.test" },
      { viewerId: 99 },
    ];
    for (const fixture of failures) {
      const caller = academyPresenterRouter.createCaller({
        user: Object.hasOwn(fixture, "user") ? fixture.user : owner,
        req: request(fixture.extra as any),
        res: { setHeader: vi.fn() },
      } as any);
      await expect(
        caller.renew({
          origin: fixture.origin ?? base,
          viewerId: fixture.viewerId ?? 1,
          capability: id,
        })
      ).rejects.toThrow();
      expect(readPresenterGrant(id, owner, request())?.expiresAt).toBe(
        access.expiresAt
      );
    }
    // Even another independently valid app origin cannot take over this grant.
    const changedOrigin = "http://localhost:9123";
    const otherRequest = request();
    otherRequest.get = () => "localhost:9123";
    expect(() =>
      renewPresenterGrant(id, owner, otherRequest, changedOrigin)
    ).toThrow();
    expect(readPresenterGrant(id, owner, request())?.expiresAt).toBe(
      access.expiresAt
    );
  });
});
