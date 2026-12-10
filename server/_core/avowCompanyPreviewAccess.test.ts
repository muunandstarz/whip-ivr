import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../avowWorkspaceAccess", () => ({
  assertClaimsAccess: vi.fn(), assertWorkspaceAccess: vi.fn(),
  getApplicationAccess: vi.fn(async () => ({ claimsDesk: true, workspace: true })),
}));
vi.mock("../avowPrincipal", () => ({ getAvowOperationDocumentId: vi.fn(async () => null), isCompanyDocument: vi.fn(async () => false) }));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.resetModules(); });
async function caller(mode: string, marked: boolean) {
  vi.resetModules(); vi.stubEnv("NODE_ENV", mode); vi.spyOn(fs, "existsSync").mockReturnValue(marked);
  const { publicProcedure, router } = await import("./trpc");
  const business = vi.fn(() => ({ accepted: true }));
  const r = router({
    auth: router({ me: publicProcedure.query(business), access: publicProcedure.query(business), logout: publicProcedure.mutation(business) }),
    intake: router({ list: publicProcedure.query(business) }),
    avowWorkspace: router({ me: publicProcedure.query(() => ({ authorized: false })), list: publicProcedure.query(business) }),
    avowprintSigning: router({ readiness: publicProcedure.query(business), initializeSeal: publicProcedure.mutation(business) }),
  });
  const resolveClaimsUser = vi.fn(async () => ({ id: 1, role: "admin" }));
  const ctx = { req: { headers: { host: "preview.manus.computer" } }, res: { setHeader: vi.fn() }, user: null, userClaims: null, workspaceUser: null, resolveClaimsUser };
  return { api: r.createCaller(ctx as any), business, resolveClaimsUser };
}
describe("marked company Preview tRPC identity boundary", () => {
  it("rejects Claims identity/business and native setup before resolving a Claims actor", async () => {
    const c = await caller("development", true);
    for (const call of [() => c.api.auth.me(), () => c.api.auth.access(), () => c.api.auth.logout(), () => c.api.intake.list(), () => c.api.avowprintSigning.readiness(), () => c.api.avowprintSigning.initializeSeal()]) {
      await expect(call()).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    expect(c.business).not.toHaveBeenCalled(); expect(c.resolveClaimsUser).not.toHaveBeenCalled();
    expect(await c.api.avowWorkspace.me()).toEqual({ authorized: false });
    await expect(c.api.avowWorkspace.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(c.resolveClaimsUser).not.toHaveBeenCalled();
  });
  it.each([["production", true], ["development", false]] as const)("leaves shared identity operations unchanged in %s with marker %s", async (mode, marked) => {
    const c = await caller(mode, marked);
    expect(await c.api.auth.me()).toEqual({ accepted: true });
    expect(await c.api.auth.access()).toEqual({ accepted: true });
    expect(c.business).toHaveBeenCalledTimes(2);
  });
});

it("does not resolve a native Claims certificate actor in the marked Preview", async () => {
  vi.resetModules(); vi.stubEnv("NODE_ENV", "development");
  vi.spyOn(fs, "existsSync").mockReturnValue(true);
  const { resolveAvowPrincipal } = await vi.importActual<typeof import("../avowPrincipal")>("../avowPrincipal");
  const native = vi.fn(async () => ({ id: 1, role: "admin" }));
  const result = await resolveAvowPrincipal({ headers: { host: "preview.manus.computer" }, path: "/api/avowprint/seal/certificate" } as any, undefined, native as any);
  expect(result).toBeNull(); expect(native).not.toHaveBeenCalled();
});
