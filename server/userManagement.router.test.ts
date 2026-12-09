import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import { appRouter } from "./routers";
import { userManagementRouter } from "./routers/userManagement";

const h = vi.hoisted(() => ({
  listAllUsers: vi.fn(), updateUserRole: vi.fn(), deleteUser: vi.fn(), linkUserToHandler: vi.fn(),
  addPreAuthorization: vi.fn(), removePreAuthorization: vi.fn(), getHandlers: vi.fn(),
  provisionUser: vi.fn(), listProvisionedPreAuthorizations: vi.fn(),
}));
vi.mock("./db", async importOriginal => ({ ...(await importOriginal<typeof import("./db")>()), ...h }));
vi.mock("./userProvisioning", () => ({ provisionUser: h.provisionUser, listProvisionedPreAuthorizations: h.listProvisionedPreAuthorizations }));

const input = { name: "Synthetic Handler", email: "synthetic@example.test", handlerRole: "PD/Appraisal", extension: "043" };
function context(user: Record<string, unknown> | null = {}, headers: Record<string, any> = {}): TrpcContext {
  return { user: user === null ? null : { id: 1, openId: "synthetic-native-admin", role: "admin", handlerProfileId: null, name: "Synthetic Admin", email: "admin@example.test", ...user }, req: { headers }, res: {} } as TrpcContext;
}
const endpoints = [
  ["list", undefined], ["create", input], ["updateRole", { userId: 2, role: "admin" }],
  ["remove", { userId: 2 }], ["linkToHandler", { userId: 2, handlerProfileId: 3 }],
  ["listPreAuths", undefined], ["addPreAuth", { email: "pending@example.test", role: "user" }],
  ["removePreAuth", { id: 3 }],
] as const;

beforeEach(() => {
  for (const mock of Object.values(h)) mock.mockReset();
  h.listAllUsers.mockResolvedValue([{ id: 2, name: "Existing" }]);
  h.listProvisionedPreAuthorizations.mockResolvedValue([{ id: 3, name: "Pending", handlerRole: "PD/Appraisal", extension: "043" }]);
  h.provisionUser.mockResolvedValue({ success: true, status: "pending", idempotent: false, preAuthorizationId: 3, handlerProfileId: 4 });
});

describe("native-admin user-management permission boundary", () => {
  it.each(endpoints)("requires authentication for %s", async (endpoint, args) => {
    const caller = userManagementRouter.createCaller(context(null)) as any;
    await expect(caller[endpoint](args)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(Object.values(h).every(mock => mock.mock.calls.length === 0)).toBe(true);
  });
  it.each(endpoints)("rejects nonadmin and every preview form for %s before DB access", async (endpoint, args) => {
    for (const ctx of [
      context({ role: "user" }), context({ role: "user", handlerProfileId: 3 }),
      context({ handlerProfileId: 3 }), context({ handlerProfileId: 0 }),
      context({}, { "x-impersonate-handler-id": "3" }), context({}, { "x-impersonate-handler-id": "" }),
      context({}, { "x-impersonate-handler-id": "not-a-number" }), context({}, { "x-impersonate-handler-id": ["3"] }),
      context({}, { "X-Impersonate-Handler-Id": "3" }),
    ]) {
      await expect((userManagementRouter.createCaller(ctx) as any)[endpoint](args)).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(Object.values(h).every(mock => mock.mock.calls.length === 0)).toBe(true);
  });
  it("permits native admin create with defaults and normalization and reports pending status", async () => {
    const caller = userManagementRouter.createCaller(context());
    expect(await caller.create({ ...input, name: " Synthetic Handler ", email: " SYNTHETIC@EXAMPLE.TEST ", handlerRole: " PD/Appraisal " }))
      .toMatchObject({ success: true, status: "pending", handlerProfileId: 4 });
    expect(h.provisionUser).toHaveBeenCalledWith({ ...input, role: "user", createHandler: true }, "Synthetic Admin");
  });
  it.each([{ openId: "forged" }, { password: "secret" }, { sendInvite: true }, { handlerProfileId: 7 }, { aircallUserId: 123 }, { extension: "000" }, { handlerRole: " " }])("rejects forged or invalid create contract %j", async overrides => {
    await expect(userManagementRouter.createCaller(context()).create({ ...input, ...overrides } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(h.provisionUser).not.toHaveBeenCalled();
  });
  it("preserves legacy endpoint inputs outputs and helper argument order", async () => {
    const caller = userManagementRouter.createCaller(context());
    expect(await caller.list()).toEqual([{ id: 2, name: "Existing" }]);
    expect(await caller.listPreAuths()).toEqual([{ id: 3, name: "Pending", handlerRole: "PD/Appraisal", extension: "043" }]);
    expect(await caller.updateRole({ userId: 2, role: "admin" })).toEqual({ success: true });
    expect(h.updateUserRole).toHaveBeenCalledWith(2, "admin");
    expect(await caller.remove({ userId: 2 })).toEqual({ success: true });
    expect(h.deleteUser).toHaveBeenCalledWith(2);
    expect(await caller.linkToHandler({ userId: 2, handlerProfileId: null })).toEqual({ success: true });
    expect(h.linkUserToHandler).toHaveBeenCalledWith(2, null);
    expect(await caller.addPreAuth({ email: "pending@example.test", role: "user" })).toEqual({ success: true });
    expect(h.addPreAuthorization).toHaveBeenCalledWith("pending@example.test", "user", null, "Synthetic Admin");
    expect(await caller.addPreAuth({ email: "pending@example.test", role: "admin", handlerProfileId: 5 })).toEqual({ success: true });
    expect(h.addPreAuthorization).toHaveBeenLastCalledWith("pending@example.test", "admin", 5, "Synthetic Admin");
    expect(await caller.removePreAuth({ id: 3 })).toEqual({ success: true });
    expect(h.removePreAuthorization).toHaveBeenCalledWith(3);
  });
});

describe("appRouter user-management and extension smoke", () => {
  it("mounts all legacy routes and new create route", async () => {
    const procedures = Object.keys(appRouter._def.procedures);
    for (const [endpoint] of endpoints) expect(procedures).toContain(`userManagement.${endpoint}`);
    expect(await appRouter.createCaller(context()).userManagement.create(input)).toMatchObject({ status: "pending" });
    await expect(appRouter.createCaller(context({ handlerProfileId: 3 })).userManagement.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("prefers stored leading-zero extension and retains legacy ID/name fallbacks", async () => {
    h.getHandlers.mockResolvedValue([
      { id: 1, name: "Synthetic", aircallUserId: 1881559, extension: "043" },
      { id: 2, name: "Legacy", aircallUserId: 1881559, extension: null },
      { id: 3, name: "Daniel Giono", aircallUserId: null, extension: null },
      { id: 4, name: "Synthetic Unknown", aircallUserId: null, extension: null },
    ]);
    expect((await appRouter.createCaller(context({ role: "user", handlerProfileId: 1 })).handlers.list()).map(row => row.extension))
      .toEqual(["043", "309", "048", null]);
  });
  it.each([1, 2, 3])("returns the entire active transfer directory, not just self, to ordinary linked handler %s", async handlerProfileId => {
    const directory = [
      { id: 1, name: "Synthetic Existing Handler", role: "handler", active: true },
      { id: 2, name: "Synthetic New PD Handler", role: "PD/Appraisal", active: true },
      { id: 3, name: "Synthetic New Injury Handler", role: "Injury (PIP, UMBI, BI)", active: true },
      { id: 4, name: "Synthetic Processor", role: "Claim Processor", active: true },
      { id: 5, name: "Synthetic Unspecified Role", role: null, active: true },
    ];
    h.getHandlers.mockResolvedValue(directory);
    const result = await appRouter.createCaller(context({ role: "user", handlerProfileId, name: "Unrelated Login Display Name" })).handlers.list();
    expect(result.map(({ id, name, role, active }) => ({ id, name, role, active }))).toEqual(directory);
    expect(h.getHandlers).toHaveBeenCalledWith();
  });
  it("requires authentication before reading the transfer directory", async () => {
    await expect(appRouter.createCaller(context(null)).handlers.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(h.getHandlers).not.toHaveBeenCalled();
  });
});
