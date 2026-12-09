import { beforeEach, describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";
const h = vi.hoisted(() => ({
  access: vi.fn(), claims: vi.fn(), workspace: vi.fn(), authenticate: vi.fn(),
}));
vi.mock("../avowWorkspaceAccess", () => ({ getApplicationAccess: h.access, assertClaimsAccess: h.claims, assertWorkspaceAccess: h.workspace }));
vi.mock("./sdk", () => ({ sdk: { authenticateRequest: h.authenticate } }));
vi.mock("../avowPrincipal", () => ({ getAvowOperationDocumentId: async () => null, isCompanyDocument: async () => false }));
import { adminProcedure, classifyProcedureApplicationAccess, protectedProcedure, publicProcedure, router } from "./trpc";
import { createContext } from "./context";
import { resolveRentalActor } from "../rentalHandoffSecurity";

const noAccess = { claimsDesk: false, workspace: false, workspaceAdmin: false, companyOwner: false };
const user = { id: 7, openId: "workspace-member", name: "Member", role: "admin", handlerProfileId: null };
const makeContext = (actor: any = user) => ({ user: actor, userClaims: actor, resolveClaimsUser: async () => actor, workspaceUser: actor ? { ...actor, avowGoogleVerified: true as const } : null, req: { headers: {} } as any, res: { setHeader: vi.fn() } as any });
const read = vi.fn(() => "private");
const fixture = router({
  auth: router({ me: publicProcedure.query(({ ctx }) => ctx.user), logout: publicProcedure.mutation(() => ({ ok: true })) }),
  system: router({ health: publicProcedure.query(() => ({ ok: true })), notifyOwner: adminProcedure.mutation(read) }),
  errors: router({ report: publicProcedure.mutation(() => ({ ok: true })), list: publicProcedure.query(read) }),
  qa: router({ scores: protectedProcedure.query(read) }),
  legacyPublic: publicProcedure.query(read),
  avowprint: router({ list: protectedProcedure.query(() => "avow") }),
  avowprintSigning: router({ open: publicProcedure.mutation(() => "signer"), requests: publicProcedure.query(() => "requests") }),
  avowWorkspace: router({ accept: protectedProcedure.mutation(() => "join"), me: publicProcedure.query(() => ({ authorized: false })), files: publicProcedure.query(() => "files") }),
});
beforeEach(() => {
  vi.clearAllMocks();
  h.access.mockResolvedValue({ ...noAccess, workspace: true, workspaceAdmin: true });
  h.claims.mockRejectedValue(new TRPCError({ code: "FORBIDDEN", message: "Claims access required" }));
  h.workspace.mockResolvedValue({ ...noAccess, workspace: true, workspaceAdmin: true });
  h.authenticate.mockResolvedValue(user);
});

describe("application admission is inherited by every procedure", () => {
  it("blocks public-derived Claims reads and protected/admin operations for a workspace admin", async () => {
    const caller = fixture.createCaller(makeContext());
    await expect(caller.legacyPublic()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.qa.scores()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.system.notifyOwner()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.errors.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(read).not.toHaveBeenCalled();
    expect(h.claims).toHaveBeenCalledTimes(4);
  });
  it("checks mixed operations independently, without an allowed Avow call admitting a Claims call", async () => {
    h.access.mockResolvedValueOnce({ ...noAccess, claimsDesk: true });
    const caller = fixture.createCaller(makeContext());
    const results = await Promise.allSettled([caller.avowprint.list(), caller.qa.scores(), caller.legacyPublic()]);
    expect(results.map(result => result.status)).toEqual(["fulfilled", "rejected", "rejected"]);
    expect(read).not.toHaveBeenCalled();
    expect(h.access).toHaveBeenCalledTimes(1);
    expect(h.claims).toHaveBeenCalledTimes(2);
  });
  it("admits legacy Claims Avow use without workspace membership and denies unknown/revoked identities", async () => {
    h.access.mockResolvedValueOnce({ ...noAccess, claimsDesk: true }).mockResolvedValue(noAccess);
    const caller = fixture.createCaller(makeContext());
    await expect(caller.avowprint.list()).resolves.toBe("avow");
    await expect(caller.avowprint.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.avowprintSigning.requests()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("allows exact neutral health/error-ingest/auth and public signing without an account", async () => {
    const caller = fixture.createCaller(makeContext(null));
    await expect(caller.auth.me()).resolves.toBeNull();
    await expect(caller.auth.logout()).resolves.toEqual({ ok: true });
    await expect(caller.system.health()).resolves.toEqual({ ok: true });
    await expect(caller.errors.report()).resolves.toEqual({ ok: true });
    await expect(caller.avowprintSigning.open()).resolves.toBe("signer");
    await expect(caller.legacyPublic()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(h.access).not.toHaveBeenCalled(); expect(h.claims).not.toHaveBeenCalled();
  });
  it("allows signed-in invitation bootstrap before membership, not anonymous bootstrap", async () => {
    await expect(fixture.createCaller(makeContext()).avowWorkspace.accept()).resolves.toBe("join");
    await expect(fixture.createCaller(makeContext(null)).avowWorkspace.accept()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(h.workspace).not.toHaveBeenCalled();
  });
  it("allows neutral workspace access detection but gates other workspace methods before handlers", async () => {
    await expect(fixture.createCaller(makeContext(null)).avowWorkspace.me()).resolves.toEqual({ authorized: false });
    await expect(fixture.createCaller(makeContext()).avowWorkspace.files()).resolves.toBe("files");
    h.workspace.mockRejectedValue(new TRPCError({ code: "FORBIDDEN" }));
    await expect(fixture.createCaller(makeContext()).avowWorkspace.files()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(classifyProcedureApplicationAccess("avowWorkspace.future")).toBe("workspace");
    expect(classifyProcedureApplicationAccess("avowWorkspace.accept")).toBe("identity");
  });
  it("fails closed when the asynchronous app registry fails", async () => {
    h.access.mockRejectedValue(new TRPCError({ code: "PRECONDITION_FAILED" }));
    await expect(fixture.createCaller(makeContext()).avowprint.list()).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });
  it.each(["claimsDesk.get", "reports.run", "mail.list", "academyPresenter.future", "rentalHandoff.future", "auth.future", "system.future", "errors.future", "avowWorkspace.bad.nested", "avowprintSigning.open.extra"])("defaults unclassified business method %s to Claims", path => {
    expect(classifyProcedureApplicationAccess(path)).toBe("claims");
  });
  it.each(["avowprintSigning.open", "avowprintSigning.submit", "avowprintSigning.decline"])("public signer %s remains exact", path => {
    expect(classifyProcedureApplicationAccess(path)).toBe("public");
  });
  it("classifies exact independent presenter and rental methods without exempting their namespaces", () => {
    expect(classifyProcedureApplicationAccess("academyPresenter.access")).toBe("independent");
    expect(classifyProcedureApplicationAccess("rentalHandoff.list")).toBe("independent");
    expect(classifyProcedureApplicationAccess("rentalHandoff.signIn")).toBe("independent");
  });
});

describe("handler impersonation requires Claims admission", () => {
  it("does not turn workspace admin into a handler", async () => {
    const ctx = await createContext({ req: { headers: { "x-impersonate-handler-id": "42" } } as any, res: {} as any, info: {} as any });
    expect((await ctx.resolveClaimsUser())?.handlerProfileId).toBeNull();
  });
  it("preserves admitted Claims admin preview, with strict integer parsing", async () => {
    h.access.mockResolvedValue({ ...noAccess, claimsDesk: true });
    const valid = await createContext({ req: { headers: { "x-impersonate-handler-id": "42" } } as any, res: {} as any, info: {} as any });
    expect((await valid.resolveClaimsUser())?.handlerProfileId).toBe(42);
    const invalid = await createContext({ req: { headers: { "x-impersonate-handler-id": "42junk" } } as any, res: {} as any, info: {} as any });
    expect((await invalid.resolveClaimsUser())?.handlerProfileId).toBeNull();
  });
});

describe("rental credentials remain independent", () => {
  it("never converts a non-Claims native admin into a Claims rental actor", async () => {
    const repo = { find: vi.fn() } as any;
    await expect(resolveRentalActor(makeContext(), repo)).resolves.toBeNull();
    expect(repo.find).not.toHaveBeenCalled();
  });
  it("preserves an independent shop session even with an unrelated native cookie", async () => {
    const repo = { find: vi.fn().mockResolvedValueOnce([{ expiresAt: Date.now() + 10000, shopUserId: 2 }])
      .mockResolvedValueOnce([{ id: 2, name: "Shop", passwordHash: "hash", locationIds: "[3]" }]).mockResolvedValueOnce([{ id: 3 }]) } as any;
    const ctx = makeContext(); ctx.req.headers.cookie = `rental_shop_session=${"A".repeat(43)}`;
    await expect(resolveRentalActor(ctx, repo)).resolves.toMatchObject({ key: "shop:2", role: "shop", locationIds: [3] });
  });
  it("preserves admitted Claims native role and fails closed on access-store failure", async () => {
    h.access.mockResolvedValueOnce({ ...noAccess, claimsDesk: true }).mockRejectedValueOnce(new Error("offline"));
    const repo = { find: vi.fn() } as any;
    await expect(resolveRentalActor(makeContext(), repo)).resolves.toMatchObject({ key: "native:7", role: "admin" });
    await expect(resolveRentalActor(makeContext(), repo)).resolves.toBeNull();
  });
});
