import { describe, expect, it, vi } from "vitest";
const authentication = vi.hoisted(() => ({ user: null as any }));
vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest: vi.fn(async () => authentication.user) } }));
import { kbRouter } from "./routers/kb";
import { createContext } from "./_core/context";
const admin = { id: 123, openId: "SYNTHETIC_NATIVE_ADMIN", role: "admin", name: "Synthetic Admin", handlerProfileId: null };
function caller(user: any = admin, headers: Record<string, any> = {}) {
  return kbRouter.createCaller({ user, req: { headers }, res: {} } as any);
}
async function authenticatedCaller(user: any, headers: Record<string, any> = {}) {
  authentication.user = user;
  const context = await createContext({ req: { headers }, res: {} } as any);
  return kbRouter.createCaller(context);
}
async function expectDenied(client: ReturnType<typeof caller>, input?: { previewHandlerId: number | null }) {
  expect((await client.certificateAccess(input)).canUseOriginalMetroCarsCoi).toBe(false);
  await expect(client.originalMetroCarsCoiAccess(input)).rejects.toMatchObject({ code: "FORBIDDEN" });
}
describe("Native MetroCars COI authenticated Liability and native-admin access", () => {
  it("grants native administrators independently of the project-owner name or identity", async () => {
    for (const user of [admin, { ...admin, id: 124, openId: "OTHER_NATIVE_ADMIN", handlerProfileId: 7 }]) {
      const identity = { viewerId: user.id, effectiveHandlerId: user.handlerProfileId, isImpersonating: false };
      expect(await caller(user).certificateAccess()).toEqual({ ...identity, canUseOriginalMetroCarsCoi: true });
      expect(await caller(user).originalMetroCarsCoiAccess()).toEqual({ ...identity, allowed: true });
    }
  });
  it.each([2, 90002, 330001])("grants exact authenticated Liability handler %s without a client-supplied role", async handlerProfileId => {
    const user = { ...admin, id: 44, role: "user", handlerProfileId };
    const client = await authenticatedCaller(user);
    expect(await client.certificateAccess({ previewHandlerId: null })).toEqual({ viewerId: 44, effectiveHandlerId: handlerProfileId, isImpersonating: false, canUseOriginalMetroCarsCoi: true });
    expect((await client.originalMetroCarsCoiAccess({ previewHandlerId: null })).allowed).toBe(true);
  });
  it.each([7, 4, 6, 30003, null, undefined])("denies ordinary non-Liability handler %s, even with matching owner display details", async handlerProfileId => {
    await expectDenied(caller({ ...admin, id: 2, role: "user", handlerProfileId, name: "Jasmine Lane Acosta", email: "jasminea@drivewhip.com" }));
  });
  it.each([2, 90002, 330001])("uses the authenticated admin's effective Liability preview %s rather than native-admin access", async id => {
    const client = await authenticatedCaller(admin, { "x-impersonate-handler-id": String(id) });
    expect(await client.certificateAccess({ previewHandlerId: id })).toEqual({ viewerId: admin.id, effectiveHandlerId: id, isImpersonating: true, canUseOriginalMetroCarsCoi: true });
    expect(await client.originalMetroCarsCoiAccess({ previewHandlerId: id })).toEqual({ viewerId: admin.id, effectiveHandlerId: id, isImpersonating: true, allowed: true });
    await expectDenied(client, { previewHandlerId: null });
    await expectDenied(client, { previewHandlerId: 7 });
  });
  it("denies a non-Liability admin preview even if the native admin is linked to Liability", async () => {
    const client = await authenticatedCaller({ ...admin, handlerProfileId: 2 }, { "x-impersonate-handler-id": "7" });
    await expectDenied(client, { previewHandlerId: 7 });
  });
  it.each(["", "not-a-handler", "2junk", "2.0", "02", " 2", "2 ", "-2", "0", ["2"], "9007199254740993"])("denies malformed/ambiguous impersonation headers: %j", async header => {
    const client = await authenticatedCaller({ ...admin, handlerProfileId: 2 }, { "x-impersonate-handler-id": header });
    await expectDenied(client);
  });
  it("does not let a raw header grant a handler ID that differs from authenticated effective context", async () => {
    await expectDenied(caller(admin, { "x-impersonate-handler-id": "2" }));
    await expectDenied(caller({ ...admin, handlerProfileId: 7 }, { "x-impersonate-handler-id": "2" }));
  });
  it.each([7, 2])("rejects forged admin preview headers from an authenticated ordinary user (own handler %s)", async handlerProfileId => {
    const client = await authenticatedCaller({ ...admin, role: "user", handlerProfileId }, { "x-impersonate-handler-id": "2" });
    await expectDenied(client, { previewHandlerId: 2 });
  });
  it.each([{ isImpersonating: true }, { impersonating: true }])("fails closed on inconsistent preview identity flags: %j", async flags => {
    await expectDenied(caller({ ...admin, ...flags }));
  });
  it("cannot turn submitted preview IDs or forged roles into permission", async () => {
    await expectDenied(caller({ ...admin, role: "user", handlerProfileId: 7 }), { previewHandlerId: 2 });
    await expectDenied(caller(admin), { previewHandlerId: 2 });
    for (const endpoint of ["certificateAccess", "originalMetroCarsCoiAccess"] as const) {
      await expect((caller()[endpoint] as any)({ previewHandlerId: null, role: "admin", handlerProfileId: 2, viewerId: 123 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
  });
  it("requires login for both the capabilities and Native workspace", async () => {
    await expect(caller(null).certificateAccess()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller(null).originalMetroCarsCoiAccess()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
