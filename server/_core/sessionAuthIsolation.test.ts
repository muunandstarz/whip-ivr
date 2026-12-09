import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request } from "express";
import { COOKIE_NAME } from "../../shared/const";
const h = vi.hoisted(() => ({
  user: null as any, access: vi.fn(), getUser: vi.fn(), upsert: vi.fn(), apply: vi.fn(), link: vi.fn(), handler: vi.fn(),
}));
vi.mock("./env", () => ({ ENV: { appId: "fixture-app", cookieSecret: "fixture-secret-for-tests-only-12345678", oAuthServerUrl: "https://offline.invalid", ownerOpenId: "owner" } }));
vi.mock("../db", () => ({ getUserByOpenId: h.getUser, upsertUser: h.upsert, applyPreAuthorization: h.apply, autoLinkHandlerProfile: h.link, getHandlerById: h.handler }));
vi.mock("../avowWorkspaceAccess", () => ({ getApplicationAccess: h.access }));
import { sdk } from "./sdk";
import { oauthLandingPath, registerOAuthRoutes } from "./oauth";
const noAccess = { claimsDesk: false, workspace: false, workspaceAdmin: false, companyOwner: false };
const originalUser = { id: 7, openId: "workspace-only", name: "Member", email: "approved@example.test", role: "admin", handlerProfileId: null };
beforeEach(() => {
  vi.restoreAllMocks(); vi.clearAllMocks(); h.user = { ...originalUser };
  h.getUser.mockImplementation(async () => h.user); h.upsert.mockResolvedValue(undefined); h.apply.mockResolvedValue(undefined);
  h.link.mockResolvedValue(undefined); h.handler.mockResolvedValue({ active: true }); h.access.mockResolvedValue({ ...noAccess, workspace: true });
});
async function signedRequest() {
  return { headers: { cookie: `${COOKIE_NAME}=${await sdk.createSessionToken(originalUser.openId, { name: "Member" })}` } } as Request;
}
describe("Manus session application binding", () => {
  it("accepts current app and rejects a different signed app using the same secret", async () => {
    const valid = await sdk.createSessionToken("member", { name: "Member" });
    await expect(sdk.verifySession(valid)).resolves.toMatchObject({ appId: "fixture-app", openId: "member" });
    const foreign = await sdk.signSession({ openId: "member", name: "Member", appId: "other-app" });
    await expect(sdk.verifySession(foreign)).resolves.toBeNull();
  });
  it("preserves expiry/signature checks", async () => {
    const expired = await sdk.signSession({ openId: "member", name: "Member", appId: "fixture-app" }, { expiresInMs: -10000 });
    await expect(sdk.verifySession(expired)).resolves.toBeNull();
    await expect(sdk.verifySession("not-a-jwt")).resolves.toBeNull();
  });
  it("synchronizes identity and pending grants without handler auto-linking for non-Claims users", async () => {
    await expect(sdk.authenticateRequest(await signedRequest())).resolves.toMatchObject({ id: 7 });
    expect(h.apply).toHaveBeenCalledWith(7, "approved@example.test"); expect(h.link).not.toHaveBeenCalled();
  });
  it("refreshes approved Claims preauthorization and then permits legacy auto-linking", async () => {
    h.apply.mockImplementation(async () => { h.user = { ...h.user, role: "user" }; });
    h.access.mockResolvedValue({ ...noAccess, claimsDesk: true });
    await expect(sdk.authenticateRequest(await signedRequest())).resolves.toMatchObject({ role: "user" });
    expect(h.link).toHaveBeenCalledWith(7, "approved@example.test");
  });
  it("does not couple a workspace-only session to a stale inactive Claims handler", async () => {
    h.user.handlerProfileId = 42; h.handler.mockResolvedValue({ active: false });
    await expect(sdk.authenticateRequest(await signedRequest())).resolves.toMatchObject({ id: 7 });
    expect(h.handler).not.toHaveBeenCalled();
  });
  it("keeps Claims handler deactivation intact", async () => {
    h.user.handlerProfileId = 42; h.access.mockResolvedValue({ ...noAccess, claimsDesk: true }); h.handler.mockResolvedValue({ active: false });
    await expect(sdk.authenticateRequest(await signedRequest())).rejects.toThrow("deactivated");
  });
  it("keeps identity login but denies auto-link if access storage is unavailable", async () => {
    h.access.mockRejectedValue(new Error("offline"));
    await expect(sdk.authenticateRequest(await signedRequest())).resolves.toMatchObject({ id: 7 }); expect(h.link).not.toHaveBeenCalled();
  });
  it("rejects a provider identity mismatch when synchronizing missing accounts", async () => {
    h.getUser.mockResolvedValue(undefined);
    vi.spyOn(sdk, "getUserInfoWithJwt").mockResolvedValue({ openId: "different-user" } as any);
    await expect(sdk.authenticateRequest(await signedRequest())).rejects.toThrow("sync"); expect(h.upsert).not.toHaveBeenCalled();
  });
});
describe("controlled OAuth landing", () => {
  it("returns Avow-only and unknown identities to the isolated workspace", () => {
    expect(oauthLandingPath(noAccess)).toBe("/avowprint/workspace"); expect(oauthLandingPath(null)).toBe("/avowprint/workspace");
  });
  it("preserves legacy Claims landing and permits only the fixed workspace hint", () => {
    expect(oauthLandingPath({ claimsDesk: true })).toBe("/");
    expect(oauthLandingPath({ claimsDesk: true }, "/avowprint/workspace")).toBe("/avowprint/workspace");
    for (const path of ["https://evil.test", "//evil.test", "/avowprint/workspace?redirect=evil", "/claims/private"]) expect(oauthLandingPath({ claimsDesk: true }, path)).toBe("/");
  });
  it("does not auto-link non-Claims users in the callback and redirects them without exposing Claims", async () => {
    const handlers = new Map<string, any>(); registerOAuthRoutes({ get: (path: string, handler: any) => handlers.set(path, handler) } as any);
    vi.spyOn(sdk, "exchangeCodeForToken").mockResolvedValue({ accessToken: "offline-token" } as any);
    vi.spyOn(sdk, "getUserInfo").mockResolvedValue({ openId: originalUser.openId, name: "Member", email: originalUser.email } as any);
    const res = { cookie: vi.fn(), clearCookie: vi.fn(), redirect: vi.fn(), status: vi.fn(), json: vi.fn() };
    res.status.mockReturnValue(res);
    await handlers.get("/api/oauth/callback")({ query: { code: "fixture-code", state: "fixture-state" }, headers: {}, protocol: "https" }, res);
    expect(h.link).not.toHaveBeenCalled(); expect(res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace"); expect(res.cookie).toHaveBeenCalledWith(COOKIE_NAME, expect.any(String), expect.any(Object));
  });
});
