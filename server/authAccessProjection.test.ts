import { describe, expect, it, vi } from "vitest";
const mocked = vi.hoisted(() => ({ access: vi.fn() }));
vi.mock("./avowWorkspaceAccess", async original => ({ ...await original<typeof import("./avowWorkspaceAccess")>(), getApplicationAccess: mocked.access }));
import { appRouter } from "./routers";

describe("neutral native identity application admission", () => {
  it("resolves Claims access under Handler View without the strict AvowPrint actor restriction", async () => {
    const user = { id: 42, openId: "synthetic-native-owner", name: "Example owner", email: "owner@example.test", role: "admin", handlerProfileId: 7 } as any;
    const access = { claimsDesk: true, workspace: true, workspaceAdmin: true, companyOwner: true };
    mocked.access.mockResolvedValueOnce(access);
    const caller = appRouter.createCaller({ user, req: { headers: { "x-impersonate-handler-id": "7" } } as any, res: {} as any });
    await expect(caller.auth.access()).resolves.toEqual(access);
    expect(mocked.access).toHaveBeenCalledWith(user);
  });
  it("returns no application admission for an anonymous identity", async () => {
    const denied = { claimsDesk: false, workspace: false, workspaceAdmin: false, companyOwner: false };
    mocked.access.mockResolvedValueOnce(denied);
    await expect(appRouter.createCaller({ user: null, req: { headers: {} } as any, res: {} as any }).auth.access()).resolves.toEqual(denied);
    expect(mocked.access).toHaveBeenLastCalledWith(null);
  });
});
