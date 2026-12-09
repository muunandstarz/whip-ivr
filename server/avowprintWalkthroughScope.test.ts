import { EventEmitter } from "node:events";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ claims: vi.fn(), google: vi.fn(), access: vi.fn(), signed: vi.fn(), registry: {} }));
vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest: mocks.claims } }));
vi.mock("./avowGoogleAuth", () => ({ authenticateAvowGoogleRequest: mocks.google }));
vi.mock("./avowWorkspaceAccess", () => ({ getApplicationAccess: mocks.access }));
vi.mock("./storage", () => ({ storageGetSignedUrl: mocks.signed }));
vi.mock("./avowprintWalkthroughAssets", () => ({ WALKTHROUGH_ASSETS: mocks.registry }));
import { walkthroughMediaHandler } from "./avowprintWalkthroughApi";

const claims = { id: 41, role: "user" };
const google = { id: 52, role: "user", avowGoogleVerified: true };
const denied = { claimsDesk: false, workspace: false, workspaceAdmin: false, companyOwner: false };
function fixture(id: string, headers: Record<string, unknown> = {}) {
  const req = Object.assign(new EventEmitter(), { headers: { host: "local.test", ...headers }, protocol: "https", method: "GET", params: { id, resource: "video" }, query: {}, path: `/api/avowprint/walkthroughs/${id}/video`, originalUrl: `/api/avowprint/walkthroughs/${id}/video`, get: () => "local.test" });
  const res = Object.assign(new EventEmitter(), { set: vi.fn().mockReturnThis(), status: vi.fn().mockReturnThis(), type: vi.fn().mockReturnThis(), send: vi.fn().mockReturnThis(), end: vi.fn().mockReturnThis() });
  return { res, run: () => walkthroughMediaHandler(req as unknown as Request, res as unknown as Response, vi.fn()) };
}
beforeEach(() => { vi.clearAllMocks(); expect(process.env.DATABASE_URL).toBe(""); mocks.claims.mockResolvedValue(claims); mocks.google.mockResolvedValue(google); mocks.access.mockResolvedValue(denied); });

describe("walkthrough application scope", () => {
  it("admits standalone with verified Google active membership without invoking Manus", async () => {
    mocks.access.mockResolvedValue({ ...denied, workspace: true });
    const f = fixture("standalone"); await f.run();
    // Empty synthetic manifest: admitted requests reach the unchanged 404 registry gate.
    expect(f.res.status).toHaveBeenCalledWith(404);
    expect(mocks.google).toHaveBeenCalledOnce(); expect(mocks.claims).not.toHaveBeenCalled();
    expect(mocks.access).toHaveBeenCalledWith(google); expect(mocks.signed).not.toHaveBeenCalled();
  });
  it("uses admitted Claims for standalone when another Google user is not a member", async () => {
    mocks.access.mockImplementation(async user => ({ ...denied, claimsDesk: user.id === claims.id }));
    const f = fixture("standalone"); await f.run();
    expect(f.res.status).toHaveBeenCalledWith(404); expect(mocks.claims).toHaveBeenCalledOnce();
    expect(mocks.access.mock.calls.map(([user]) => user.id)).toEqual([google.id, claims.id]);
  });
  it("uses Claims only for total-loss even when Google has active workspace access", async () => {
    mocks.access.mockImplementation(async user => ({ ...denied, claimsDesk: user.id === claims.id, workspace: user.id === google.id }));
    const f = fixture("total-loss"); await f.run();
    expect(f.res.status).toHaveBeenCalledWith(404); expect(mocks.google).not.toHaveBeenCalled();
    expect(mocks.access).toHaveBeenCalledWith(claims);
  });
  it("does not authorize total-loss with Google alone", async () => {
    mocks.claims.mockResolvedValue(null); mocks.access.mockResolvedValue({ ...denied, workspace: true });
    const f = fixture("total-loss"); await f.run();
    expect(f.res.status).toHaveBeenCalledWith(401); expect(mocks.google).not.toHaveBeenCalled(); expect(mocks.access).not.toHaveBeenCalled();
  });
  it.each(["total-loss", "standalone"])("denies non-admitted identities for %s", async id => {
    const f = fixture(id); await f.run();
    expect(f.res.status).toHaveBeenCalledWith(403); expect(mocks.signed).not.toHaveBeenCalled();
  });
  it("does not trust an unverified Google result", async () => {
    mocks.google.mockResolvedValue({ id: 52, role: "admin" }); mocks.claims.mockResolvedValue(null);
    mocks.access.mockResolvedValue({ ...denied, workspace: true });
    const f = fixture("standalone"); await f.run();
    expect(f.res.status).toHaveBeenCalledWith(401); expect(mocks.access).not.toHaveBeenCalled();
  });
  it("does not accept a Google proof via the Manus boundary", async () => {
    mocks.claims.mockResolvedValue(google);
    const f = fixture("total-loss"); await f.run();
    expect(f.res.status).toHaveBeenCalledWith(401); expect(mocks.access).not.toHaveBeenCalled();
  });
  it("fails closed on membership storage errors before media lookup", async () => {
    mocks.access.mockRejectedValue(new Error("private registry unavailable"));
    const f = fixture("standalone"); await f.run();
    expect(f.res.status).toHaveBeenCalledWith(403); expect(mocks.signed).not.toHaveBeenCalled();
    expect(f.res.send).not.toHaveBeenCalledWith(expect.stringContaining("private"));
  });
  it("does not let workspace membership authorize an impersonated Google actor", async () => {
    mocks.google.mockResolvedValue({ ...google, isImpersonating: true }); mocks.access.mockResolvedValue({ ...denied, workspace: true });
    const f = fixture("standalone"); await f.run();
    expect(f.res.status).toHaveBeenCalledWith(403); expect(mocks.signed).not.toHaveBeenCalled();
  });
  it("does not grant Claims preview rights from a Google-linked admin role", async () => {
    mocks.google.mockResolvedValue({ ...google, role: "admin" }); mocks.access.mockResolvedValue({ ...denied, workspace: true });
    const f = fixture("standalone", { "x-impersonate-handler-id": "7" }); await f.run();
    expect(f.res.status).toHaveBeenCalledWith(403); expect(mocks.claims).not.toHaveBeenCalled(); expect(mocks.signed).not.toHaveBeenCalled();
  });
  it("keeps unknown routes on Claims and ignores client workspace hints", async () => {
    mocks.access.mockResolvedValue({ ...denied, claimsDesk: true });
    const f = fixture("unknown", { "x-workspace": "true", referer: "https://example.test/avowprint/workspace" }); await f.run();
    expect(f.res.status).toHaveBeenCalledWith(404); expect(mocks.google).not.toHaveBeenCalled();
  });
});
