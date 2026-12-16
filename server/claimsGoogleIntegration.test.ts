import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { User } from "../drizzle/schema";
const h = vi.hoisted(() => ({ native: vi.fn(), lookup: vi.fn(), preauth: vi.fn(), upsert: vi.fn(), autoLink: vi.fn(), getHandler: vi.fn(), db: vi.fn(), access: vi.fn(), scope: vi.fn(), operation: vi.fn(), company: vi.fn() }));
vi.mock("./claimsGoogleAuth", async importOriginal => ({ ...await importOriginal<typeof import("./claimsGoogleAuth")>(), authenticateClaimsGoogleRequest: h.native }));
vi.mock("./db", async importOriginal => ({ ...await importOriginal<typeof import("./db")>(), getDb: h.db, getUserByOpenId: h.lookup, applyPreAuthorization: h.preauth, upsertUser: h.upsert, autoLinkHandlerProfile: h.autoLink, getHandlerById: h.getHandler }));
vi.mock("./avowWorkspaceAccess", async importOriginal => ({ ...await importOriginal<typeof import("./avowWorkspaceAccess")>(), getApplicationAccess: h.access }));
vi.mock("./avowPrincipal", async importOriginal => ({ ...await importOriginal<typeof import("./avowPrincipal")>(), getAvowOperationDocumentId: h.operation, isCompanyDocument: h.scope }));
vi.mock("./avowGoogleAuth", async importOriginal => ({ ...await importOriginal<typeof import("./avowGoogleAuth")>(), authenticateAvowGoogleRequest: h.company }));
import { sdk } from "./_core/sdk";
import { createContext } from "./_core/context";
import { publicProcedure, router } from "./_core/trpc";
import { classifyHttpApplicationAccess, createHttpApplicationGate } from "./_core/index";
import { appRouter } from "./routers";
import { COOKIE_NAME } from "../shared/const";

const native: User = { id: 7, openId: "existing-handler", name: "Synthetic Handler", email: "synthetic@drivewhip.com", role: "user", handlerProfileId: 43, loginMethod: "manus", createdAt: new Date(0), updatedAt: new Date(0), lastSignedIn: new Date(0), onboardingSeenAt: null };
const req = (cookie = "", headers: Record<string, string> = {}) => ({ headers: { cookie, host: "whipclaimsivr.com", ...headers }, protocol: "https" } as any);
const res = () => ({ append: vi.fn(), clearCookie: vi.fn(), setHeader: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() } as any);
function membershipDb() {
  const query: any = { from: () => query, where: () => query, limit: async () => [{ userId: 7, claimsAccess: true, role: "none", active: true }] };
  return { select: () => query };
}
beforeEach(() => {
  vi.restoreAllMocks(); vi.clearAllMocks(); h.native.mockResolvedValue(native); h.company.mockResolvedValue(null); h.lookup.mockResolvedValue(native);
  h.db.mockResolvedValue(membershipDb()); h.access.mockResolvedValue({ claimsDesk: true, workspace: false, workspaceAdmin: false, companyOwner: false });
  h.preauth.mockResolvedValue(undefined); h.upsert.mockResolvedValue(undefined); h.getHandler.mockResolvedValue({ id: 43, active: true }); h.scope.mockResolvedValue(false); h.operation.mockResolvedValue("legacy-document");
});

describe("Claims native integration — no external auth/database/provider calls", () => {
  it("SDK accepts native Claims immediately without Manus verification synchronization grants or writes", async () => {
    const verify = vi.spyOn(sdk, "verifySession"), provider = vi.spyOn(sdk, "getUserInfoWithJwt");
    expect(await sdk.authenticateRequest(req(`claims_google_session=synthetic; ${COOKIE_NAME}=older-manus`))).toEqual(native);
    expect(h.native).toHaveBeenCalledOnce(); expect(verify).not.toHaveBeenCalled(); expect(provider).not.toHaveBeenCalled();
    for (const fn of [h.lookup, h.preauth, h.upsert, h.autoLink, h.db]) expect(fn).not.toHaveBeenCalled();
  });
  it.each(["claims_google_session=bad", "claims_google_session=", "claims_google_session=one; claims_google_session=two"])("SDK fails closed for %s despite older Manus cookie", async cookie => {
    h.native.mockResolvedValue(null); const verify = vi.spyOn(sdk, "verifySession").mockResolvedValue({ openId: native.openId, appId: "synthetic", name: "Older" });
    await expect(sdk.authenticateRequest(req(`${cookie}; ${COOKIE_NAME}=older-manus`))).rejects.toThrow("Invalid Claims Google session"); expect(verify).not.toHaveBeenCalled(); expect(h.lookup).not.toHaveBeenCalled();
  });
  it("Manus compatibility remains only when native cookie is absent", async () => {
    vi.spyOn(sdk, "verifySession").mockResolvedValue({ openId: native.openId, appId: "synthetic", name: "Older" });
    expect(await sdk.authenticateRequest(req(`${COOKIE_NAME}=synthetic-manus`))).toEqual(native); expect(h.native).not.toHaveBeenCalled(); expect(h.lookup).toHaveBeenCalled(); expect(h.preauth).toHaveBeenCalled();
  });
  it("cron compatibility remains without native cookie, never when invalid native is present", async () => {
    vi.spyOn(sdk, "verifySession").mockResolvedValue({ openId: "cron_synthetic", appId: "synthetic", name: "Cron" });
    const provider = vi.spyOn(sdk, "getUserInfoWithJwt").mockResolvedValue({ openId: "cron_synthetic", name: "Cron", taskUid: "synthetic-task" } as any);
    expect(await sdk.authenticateRequest(req(`${COOKIE_NAME}=synthetic-cron`))).toMatchObject({ isCron: true, taskUid: "synthetic-task" });
    provider.mockClear(); h.native.mockResolvedValue(null); await expect(sdk.authenticateRequest(req(`claims_google_session=bad; ${COOKIE_NAME}=synthetic-cron`))).rejects.toThrow(); expect(provider).not.toHaveBeenCalled();
  });
  it("company-only session never becomes Claims and SDK never reads its marker", async () => {
    h.company.mockResolvedValue({ ...native, avowGoogleVerified: true }); const verify = vi.spyOn(sdk, "verifySession").mockResolvedValue(null);
    await expect(sdk.authenticateRequest(req("avow_google_session=synthetic-company"))).rejects.toThrow(); expect(h.native).not.toHaveBeenCalled(); expect(h.company).not.toHaveBeenCalled(); expect(verify).toHaveBeenCalledWith(undefined);
  });
  it("readClaimsUser accepts native read-only without Manus lookup and deduplicates", async () => {
    const verify = vi.spyOn(sdk, "verifySession"), ctx = await createContext({ req: req(`claims_google_session=synthetic; ${COOKIE_NAME}=older`), res: res(), info: { calls: [{ path: "auth.me" }] } as any });
    expect(await ctx.readClaimsUser!()).toEqual(native); await ctx.readClaimsUser!(); expect(h.native).toHaveBeenCalledOnce(); expect(verify).not.toHaveBeenCalled(); expect(h.lookup).not.toHaveBeenCalled(); expect(h.upsert).not.toHaveBeenCalled();
  });
  it("context fails closed in both native resolvers without falling back to old Manus", async () => {
    h.native.mockResolvedValue(null); const verify = vi.spyOn(sdk, "verifySession").mockResolvedValue({ openId: native.openId, appId: "test", name: "Old" });
    const ctx = await createContext({ req: req(`claims_google_session=bad; ${COOKIE_NAME}=older`), res: res(), info: { calls: [{ path: "auth.me" }] } as any });
    expect(await ctx.readClaimsUser!()).toBeNull(); expect(await ctx.resolveClaimsUser()).toBeNull(); expect(verify).not.toHaveBeenCalled(); expect(h.lookup).not.toHaveBeenCalled();
  });
  it("read-only Manus metadata remains compatible with absent native cookie", async () => {
    const verify = vi.spyOn(sdk, "verifySession").mockResolvedValue({ openId: native.openId, appId: "test", name: "Old" });
    const ctx = await createContext({ req: req(`${COOKIE_NAME}=older`), res: res(), info: { calls: [{ path: "auth.me" }] } as any });
    expect(await ctx.readClaimsUser!()).toEqual(native); expect(verify).toHaveBeenCalledOnce(); expect(h.native).not.toHaveBeenCalled(); expect(h.upsert).not.toHaveBeenCalled();
  });
  it("auth.me/access and Claims plus legacy Avow native operations accept the existing principal", async () => {
    const ctx = await createContext({ req: req("claims_google_session=synthetic"), res: res(), info: { calls: [{ path: "auth.me" }] } as any });
    const caller = appRouter.createCaller(ctx); expect(await caller.auth.me()).toEqual(native); expect(await caller.auth.access()).toMatchObject({ claimsDesk: true, workspace: false });
    const fixture = router({ qa: router({ scores: publicProcedure.query(({ ctx }) => ctx.user) }), avowprint: router({ get: publicProcedure.query(({ ctx }) => ctx.user) }), avowWorkspace: router({ files: publicProcedure.query(({ ctx }) => ctx.user) }) });
    const nativeCaller = fixture.createCaller(ctx); expect(await nativeCaller.qa.scores()).toEqual(native); expect(await nativeCaller.avowprint.get()).toEqual(native);
    await expect(nativeCaller.avowWorkspace.files()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    h.scope.mockResolvedValue(true); await expect(nativeCaller.avowprint.get()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("native logout clears Claims session and state plus legacy cookie, preserving company/rental", async () => {
    const response = res(), ctx = await createContext({ req: req("claims_google_session=synthetic; avow_google_session=company; rental_handoff_session=rental"), res: response, info: { calls: [{ path: "auth.logout" }] } as any });
    expect(await appRouter.createCaller(ctx).auth.logout()).toEqual({ success: true });
    expect(response.clearCookie).toHaveBeenCalledWith(COOKIE_NAME, expect.any(Object));
    const headers = response.append.mock.calls.map((call: any[]) => call[1]).join("\n"); expect(headers).toContain("claims_google_session=; Max-Age=0"); expect(headers).toContain("claims_google_oauth_state=; Max-Age=0"); expect(headers).not.toMatch(/avow_google_session|rental_handoff_session/);
  });
  it("classifies only the native GET start independently; mutation and near paths stay guarded", () => {
    expect(classifyHttpApplicationAccess("GET", "/api/claims/google/start")).toBe("independent"); expect(classifyHttpApplicationAccess("GET", "/api/rental-handoff/gmail/callback")).toBe("independent");
    for (const [method, path] of [["POST", "/api/claims/google/start"], ["GET", "/api/claims/google/start/extra"], ["GET", "/api/claims/google/callback"]]) expect(classifyHttpApplicationAccess(method, path)).toBe("claims");
  });
  it("raw Claims gate accepts native while invalid native stops before next or old cookie verification", async () => {
    const request = { ...req("claims_google_session=synthetic"), method: "GET", path: "/api/private-synthetic" }, next = vi.fn(), response = res();
    await createHttpApplicationGate({ claims: async () => {} })(request, response, next); expect(next).toHaveBeenCalledOnce();
    h.native.mockResolvedValue(null); const verify = vi.spyOn(sdk, "verifySession"), denied = res(), never = vi.fn();
    await createHttpApplicationGate({ claims: async () => {} })({ ...request, headers: { ...request.headers, cookie: `claims_google_session=bad; ${COOKIE_NAME}=older` } }, denied, never);
    expect(denied.status).toHaveBeenCalledWith(401); expect(never).not.toHaveBeenCalled(); expect(verify).not.toHaveBeenCalled();
  });
  it("source registration dispatches claims1 only at existing callback before Avow/rental, not in the provider", () => {
    const source = readFileSync(new URL("./_core/index.ts", import.meta.url), "utf8");
    const callback = source.slice(source.indexOf('app.get("/api/rental-handoff/gmail/callback"'), source.indexOf("registerRentalHandoffApi(app)"));
    expect(callback).toContain('if (state.startsWith("claims1.")) { await finishClaimsGoogle(req, res); return; }');
    expect(callback.indexOf('startsWith("claims1.")')).toBeLessThan(callback.indexOf('startsWith("avow1.")')); expect(callback).toContain("next();");
    expect(source).toContain('app.get("/api/claims/google/start"'); expect(readFileSync(new URL("./rentalHandoffApi.ts", import.meta.url), "utf8")).not.toContain("claims1.");
  });
});
