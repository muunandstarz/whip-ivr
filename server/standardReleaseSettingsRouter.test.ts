import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn(), claimsAccess: true }));
vi.mock("./standardReleaseSettings", () => ({ getStandardReleaseSettings: m.read, saveStandardReleaseSettings: m.save }));
vi.mock("./db", () => ({ getDb: vi.fn(async () => ({ select: () => ({ from: (table: unknown) => {
  expect(table).toBe(avowWorkspaceMembers);
  return { where: () => ({ limit: async () => [{ claimsAccess: m.claimsAccess, role: "none", active: true }] }) };
} }) })) }));
import { docgenRouter } from "./routers/docgen";
import { DEFAULT_RELEASE_STATE_RULES } from "../shared/standardRelease";
import { avowWorkspaceMembers } from "../drizzle/avowWorkspaceSchema";
import type { TrpcContext } from "./_core/context";
const user = { id: 42, name: "Synthetic Claims administrator", role: "admin" };
const ctx = { user, req: {}, res: {} } as TrpcContext;
const rules = () => DEFAULT_RELEASE_STATE_RULES.map(row => ({ ...row }));
beforeEach(() => { vi.clearAllMocks(); m.claimsAccess = true; m.read.mockResolvedValue({ rules: rules(), canEdit: true }); m.save.mockResolvedValue({ rules: rules(), canEdit: true }); });
describe("protected standard-release settings endpoints", () => {
  it("rejects anonymous reads and writes before storage", async () => {
    const caller = docgenRouter.createCaller({ ...ctx, user: null });
    await expect(caller.standardReleaseSettings()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller.saveStandardReleaseSettings(rules())).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(m.read).not.toHaveBeenCalled(); expect(m.save).not.toHaveBeenCalled();
  });
  it("does not grant Claims settings access to a company-only session", async () => {
    const caller = docgenRouter.createCaller({ ...ctx, user: null, workspaceUser: { ...user, avowGoogleVerified: true } } as unknown as TrpcContext);
    await expect(caller.standardReleaseSettings()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller.saveStandardReleaseSettings(rules())).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(m.read).not.toHaveBeenCalled(); expect(m.save).not.toHaveBeenCalled();
  });
  it("retains the native Claims membership gate even for an administrator role", async () => {
    m.claimsAccess = false;
    await expect(docgenRouter.createCaller(ctx).standardReleaseSettings()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(docgenRouter.createCaller(ctx).saveStandardReleaseSettings(rules())).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(m.read).not.toHaveBeenCalled(); expect(m.save).not.toHaveBeenCalled();
  });
  it("passes only the authenticated native Claims actor to the read service", async () => {
    expect(await docgenRouter.createCaller(ctx).standardReleaseSettings()).toEqual({ rules: rules(), canEdit: true });
    expect(m.read).toHaveBeenCalledTimes(1); expect(m.read).toHaveBeenCalledWith(user); expect(m.save).not.toHaveBeenCalled();
  });
  it("passes a complete validated table and authenticated actor to the authoritative save service", async () => {
    const input = rules(); await docgenRouter.createCaller(ctx).saveStandardReleaseSettings(input);
    expect(m.save).toHaveBeenCalledTimes(1); expect(m.save).toHaveBeenCalledWith(user, input); expect(m.read).not.toHaveBeenCalled();
  });
  it.each(["missing", "duplicate", "outside-ga", "extra-field"])("rejects a %s table before storage", async mode => {
    let input: any = rules();
    if (mode === "missing") input = input.slice(0, 8);
    if (mode === "duplicate") input[8] = input[0];
    if (mode === "outside-ga") input[0].georgiaParagraph = true;
    if (mode === "extra-field") input[0].mailroomEnabled = true;
    await expect(docgenRouter.createCaller(ctx).saveStandardReleaseSettings(input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(m.save).not.toHaveBeenCalled();
  });
});
