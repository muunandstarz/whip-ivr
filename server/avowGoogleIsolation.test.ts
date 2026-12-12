import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ database: vi.fn(), sdk: vi.fn(), verify: vi.fn(), lookup: vi.fn(), google: vi.fn(), operation: vi.fn(), scope: vi.fn() }));
vi.mock("./db", () => ({ getDb: h.database, getUserByOpenId: h.lookup }));
vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest: h.sdk, verifySession: h.verify } }));
vi.mock("./avowGoogleAuth", () => ({ authenticateAvowGoogleRequest: h.google }));
vi.mock("./avowPrincipal", () => ({ getAvowOperationDocumentId: h.operation, isCompanyDocument: h.scope }));
vi.mock("./_core/env", () => ({ ENV: { ownerOpenId: "owner-1", appId: "test-app", cookieSecret: "test-secret-for-isolation-only" } }));
import { avowWorkspaceMembers } from "../drizzle/avowWorkspaceSchema";
import { getApplicationAccess, assertWorkspaceAccess, checkAvowResourceAccess, resolveApplicationAccess } from "./avowWorkspaceAccess";
import { createAvowWorkspaceService } from "./avowWorkspaceService";
import { createContext } from "./_core/context";
import { publicProcedure, router } from "./_core/trpc";
const owner = { id: 1, openId: "owner-1", role: "admin", handlerProfileId: null, name: "Owner", email: "owner@drivewhip.com" };
const member = { userId: 1, role: "admin", active: true, claimsAccess: true, profileName: "Company Owner", title: "Director" };
const google = { ...owner, avowGoogleVerified: true as const };
function database(initial: unknown[][] = []) {
  const queue = [...initial];
  const db: any = { select: vi.fn(() => {
    let table: unknown;
    const query: any = { from(value: unknown) { table = value; return query; }, then(resolve: any, reject: any) { return Promise.resolve(queue.length ? queue.shift() : table === avowWorkspaceMembers ? [member] : []).then(resolve, reject); } };
    for (const method of ["where", "limit", "for", "innerJoin", "leftJoin"]) query[method] = () => query;
    return query;
  }), insert: vi.fn(), update: vi.fn() };
  return db;
}
const nativeContext = (workspaceUser: any = google, claims: any = owner) => ({ user: null, userClaims: null, workspaceUser, resolveClaimsUser: vi.fn(async () => claims), req: { headers: {} } as any, res: {} as any });
beforeEach(() => {
  vi.clearAllMocks(); h.database.mockResolvedValue(database()); h.google.mockResolvedValue(null); h.sdk.mockResolvedValue(owner);
  h.verify.mockResolvedValue({ openId: owner.openId }); h.lookup.mockResolvedValue(owner);
  h.operation.mockImplementation(async (_path, input) => input?.id ?? input?.documentId ?? null);
  h.scope.mockImplementation(async id => id === "company-document");
});
describe("request access is proof-bound, while durable entitlement remains independent", () => {
  it("keeps the raw owner and issuer entitlement available without a live cookie", () => {
    expect(resolveApplicationAccess(owner, member, owner.openId)).toMatchObject({ claimsDesk: true, workspace: true, workspaceAdmin: true });
  });
  it("does not admit a Manus owner to the company workspace", async () => {
    expect(await getApplicationAccess(owner)).toMatchObject({ claimsDesk: true, workspace: false, workspaceAdmin: false });
    await expect(assertWorkspaceAccess(owner)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("does not admit a Manus member even with active membership", async () => {
    const actor = { ...owner, id: 2, openId: "member-2", role: "user" };
    expect(await getApplicationAccess(actor)).toMatchObject({ workspace: false });
    await expect(assertWorkspaceAccess(actor)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("Google owner authentication never becomes Claims authentication", async () => {
    expect(await getApplicationAccess(google)).toMatchObject({ claimsDesk: false, workspace: true, workspaceAdmin: true });
  });
  it.each(["read", "write"] as const)("denies Manus-only company %s", async mode => {
    h.database.mockResolvedValue(database([[{ ownerUserId: 1 }], [member], [{ ownerUserId: 1 }]]));
    await expect(checkAvowResourceAccess(owner, "company-document", mode)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it.each(["read", "write"] as const)("denies Google-only legacy %s, including linked owner IDs", async mode => {
    h.database.mockResolvedValue(database([[{ ownerUserId: 1 }], [member], []]));
    await expect(checkAvowResourceAccess(google, "legacy-document", mode)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("admits a Google company reader but never another sender's mutations", async () => {
    const reader = { ...google, id: 2, openId: "reader" };
    h.database.mockResolvedValue(database([[{ ownerUserId: 1 }], [member], [{ ownerUserId: 1 }], [{ id: "company-document" }]]));
    await expect(checkAvowResourceAccess(reader, "company-document", "read")).resolves.toBeUndefined();
    h.database.mockResolvedValue(database([[{ ownerUserId: 1 }], [member], [{ ownerUserId: 1 }], [{ id: "company-document" }]]));
    await expect(checkAvowResourceAccess(reader, "company-document", "write")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("inactive Google metadata does not bar ordinary company reads", async () => {
    h.database.mockResolvedValue(database([[{ ownerUserId: 2 }], [{ ...member, active: false }], [{ ownerUserId: 2 }], [{ id: "company-document" }]]));
    await expect(checkAvowResourceAccess({ ...google, id: 2, openId: "reader" }, "company-document", "read")).resolves.toBeUndefined();
  });
  it.each([[], [{ ...member, role: "none" }], [{ ...member, active: false }]].map(rows => [rows]))("admits valid Google users without active membership but never restores admin rights: %j", async rows => {
    const reader = { ...google, id: 2, openId: "reader", role: "user" };
    const db = database([rows]); h.database.mockResolvedValue(db);
    expect(await getApplicationAccess(reader)).toEqual({ claimsDesk: false, workspace: true, workspaceAdmin: false, companyOwner: false });
    expect(db.select).toHaveBeenCalledTimes(1); expect(db.insert).not.toHaveBeenCalled(); expect(db.update).not.toHaveBeenCalled();
  });
});
describe("company bootstrap uses one fresh membership read and no SDK writes", () => {
  it("Manus-only and anonymous entry return the Google intro without any DB or SDK work", async () => {
    const db = database(); const readiness = vi.fn(); const service = createAvowWorkspaceService({ database: async () => db, readiness });
    for (const user of [null, owner]) expect(await service.me({ user })).toMatchObject({ googleAuthenticated: false, authorized: false, nativeAdmin: false });
    expect(db.select).not.toHaveBeenCalled(); expect(h.sdk).not.toHaveBeenCalled(); expect(readiness).not.toHaveBeenCalled();
  });
  it("reuses the verified profile, reads membership once, and never invokes the writing Claims resolver", async () => {
    const db = database(); const readiness = vi.fn(); const resolveClaimsUser = vi.fn(async () => owner);
    const result = await createAvowWorkspaceService({ database: async () => db, readiness }).me({ user: null, workspaceUser: google, resolveClaimsUser });
    expect(result).toMatchObject({ googleAuthenticated: true, authorized: true, claimsAccess: false, nativeAdmin: false, profile: { name: member.profileName, email: owner.email } });
    expect(db.select).toHaveBeenCalledTimes(1); expect(resolveClaimsUser).not.toHaveBeenCalled(); expect(readiness).not.toHaveBeenCalled(); expect(db.update).not.toHaveBeenCalled();
  });
  it.each([[], [{ ...member, role: "none" }], [{ ...member, active: false }]].map(rows => [rows]))("bootstraps ordinary Google access read-only with metadata %j", async rows => {
    const db = database([rows]);
    const result = await createAvowWorkspaceService({ database: async () => db }).me({ user: null, workspaceUser: { ...google, id: 2, openId: "reader", role: "user" } });
    expect(result).toMatchObject({ authorized: true, role: "member", owner: false, claimsAccess: false, nativeAdmin: false });
    expect(db.select).toHaveBeenCalledTimes(1); expect(db.insert).not.toHaveBeenCalled(); expect(db.update).not.toHaveBeenCalled();
  });
  it("only a same-ID independently verified Manus administrator exposes native administration", async () => {
    const service = createAvowWorkspaceService({ database: async () => database() });
    expect(await service.me({ user: null, workspaceUser: google, readClaimsUser: async () => owner })).toMatchObject({ claimsAccess: true, nativeAdmin: true });
    expect(await service.me({ user: null, workspaceUser: google, readClaimsUser: async () => ({ ...owner, id: 2 }) })).toMatchObject({ claimsAccess: false, nativeAdmin: false });
    expect(await service.me({ user: null, workspaceUser: google, readClaimsUser: async () => ({ ...owner, role: "user" }) })).toMatchObject({ claimsAccess: true, nativeAdmin: false });
  });
  it("workspace admin does not acquire native admin by role", async () => {
    expect(await createAvowWorkspaceService({ database: async () => database() }).me({ user: null, workspaceUser: { ...google, role: "user" } })).toMatchObject({ role: "admin", nativeAdmin: false });
  });
  it.each([{ "x-impersonate-handler-id": "42" }, { cookie: "whip_handler_preview=1" }])("rejects Handler View bootstrap before membership work", async headers => {
    const db = database(); await expect(createAvowWorkspaceService({ database: async () => db }).me({ user: null, workspaceUser: google, req: { headers } })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.select).not.toHaveBeenCalled();
  });
  it("a Manus-only bearer invitation cannot create membership", async () => {
    const db = database(); await expect(createAvowWorkspaceService({ database: async () => db }).accept({ user: owner }, { token: "A".repeat(43) })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.insert).not.toHaveBeenCalled(); expect(db.update).not.toHaveBeenCalled();
  });
  it("anonymous company context never runs SDK authentication", async () => {
    const ctx = await createContext({ req: { headers: {} } as any, res: {} as any, info: {} as any });
    expect(ctx.user).toBeNull(); expect(h.sdk).not.toHaveBeenCalled(); await expect(ctx.readClaimsUser!()).resolves.toBeNull(); expect(h.verify).not.toHaveBeenCalled();
  });
  it("read-only Claims metadata verifies the existing cookie without authenticating or writing", async () => {
    const ctx = await createContext({ req: { headers: { cookie: "app_session_id=test-token" } } as any, res: {} as any, info: {} as any });
    await expect(ctx.readClaimsUser!()).resolves.toEqual(owner); await ctx.readClaimsUser!();
    expect(h.verify).toHaveBeenCalledTimes(1); expect(h.lookup).toHaveBeenCalledTimes(1); expect(h.sdk).not.toHaveBeenCalled();
  });
  it("Claims-only operations do not load the Google session", async () => {
    await createContext({ req: { headers: { cookie: "avow_google_session=untrusted" } } as any, res: {} as any, info: { calls: [{ path: "qa.scores" }] } as any });
    expect(h.google).not.toHaveBeenCalled(); expect(h.sdk).not.toHaveBeenCalled();
  });
});
describe("each native operation chooses its own persisted scope", () => {
  const fixture = router({
    avowprint: router({ get: publicProcedure.query(({ ctx }) => ctx.user?.id), initializeSeal: publicProcedure.mutation(({ ctx }) => ctx.user?.id) }),
    avowWorkspace: router({ files: publicProcedure.query(({ ctx }) => ctx.user?.id), accept: publicProcedure.mutation(({ ctx }) => ctx.user?.id), logout: publicProcedure.mutation(() => true) }),
    qa: router({ scores: publicProcedure.query(({ ctx }) => ctx.user?.id) }),
  });
  it("Manus-only owner cannot use any company operation", async () => {
    const caller = fixture.createCaller(nativeContext(null)); h.operation.mockResolvedValue("company-document");
    await expect(caller.avowprint.get()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.avowWorkspace.files()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller.avowWorkspace.accept()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
  it("Google-only owner cannot use Claims, legacy files, or initialize the seal", async () => {
    const caller = fixture.createCaller(nativeContext(google, null)); h.operation.mockResolvedValue("legacy-document");
    await expect(caller.avowprint.get()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.avowprint.initializeSeal()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.qa.scores()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
  it("different Google and Manus IDs are selected by the actual document scope", async () => {
    const ctx = nativeContext({ ...google, id: 2, openId: "company-member" }, owner); const caller = fixture.createCaller(ctx);
    h.operation.mockResolvedValueOnce("company-document").mockResolvedValueOnce("legacy-document");
    await expect(caller.avowprint.get()).resolves.toBe(2); await expect(caller.avowprint.get()).resolves.toBe(1);
    expect(ctx.user).toBeNull(); expect(ctx.resolveClaimsUser).toHaveBeenCalledTimes(1);
  });
  it("mixed company and Claims operations never mutate a shared actor", async () => {
    const ctx = nativeContext({ ...google, id: 2, openId: "company-member" }, owner); const caller = fixture.createCaller(ctx);
    h.operation.mockResolvedValue("company-document");
    await expect(Promise.all([caller.avowprint.get(), caller.qa.scores(), caller.avowWorkspace.files()])).resolves.toEqual([2, 1, 2]);
    expect(ctx.user).toBeNull(); expect(ctx.userClaims).toBeNull();
  });
  it("revoked, nonmember and anonymous users can log out without reading identity", async () => {
    const ctx = nativeContext(null, null); await expect(fixture.createCaller(ctx).avowWorkspace.logout()).resolves.toBe(true);
    expect(ctx.resolveClaimsUser).not.toHaveBeenCalled(); expect(h.database).not.toHaveBeenCalled();
  });
});

describe("company hostname rejects unrelated procedure surfaces", () => {
  const business = vi.fn((id: number | undefined) => id);
  const fixture = router({
    avowWorkspace: router({ files: publicProcedure.query(({ ctx }) => ctx.user?.id) }),
    avowprint: router({ get: publicProcedure.query(({ ctx }) => ctx.user?.id), list: publicProcedure.query(({ ctx }) => business(ctx.user?.id)) }),
    avowprintSigning: router({ readiness: publicProcedure.query(({ ctx }) => ctx.user?.id) }),
    qa: router({ scores: publicProcedure.query(({ ctx }) => business(ctx.user?.id)) }),
    rentalHandoff: router({ session: publicProcedure.query(({ ctx }) => business(ctx.user?.id)) }),
    academyPresenter: router({ access: publicProcedure.query(({ ctx }) => business(ctx.user?.id)) }),
  });
  function companyContext() {
    const ctx = nativeContext({ ...google, id: 2, openId: "company-member" }, owner);
    ctx.req.headers = { host: "internal:3000", "x-forwarded-host": "avowprint.drivewhip.com" };
    return ctx;
  }
  it("rejects Claims, rental and presenter before resolving Claims identity or running business work", async () => {
    const ctx = companyContext(); const caller = fixture.createCaller(ctx);
    for (const call of [() => caller.qa.scores(), () => caller.rentalHandoff.session(), () => caller.academyPresenter.access()]) {
      await expect(call()).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    expect(ctx.resolveClaimsUser).not.toHaveBeenCalled(); expect(business).not.toHaveBeenCalled(); expect(h.database).not.toHaveBeenCalled();
  });
  it("rejects legacy documents and non-resource legacy listing even for a separately admitted native owner", async () => {
    const ctx = companyContext(); const caller = fixture.createCaller(ctx); h.operation.mockResolvedValue("legacy-document");
    await expect(caller.avowprint.get()).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(caller.avowprint.list()).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(ctx.resolveClaimsUser).not.toHaveBeenCalled(); expect(business).not.toHaveBeenCalled();
  });
  it("allows valid company operations in the same context while rejecting unrelated operations independently", async () => {
    const ctx = companyContext(); const caller = fixture.createCaller(ctx); h.operation.mockResolvedValue("company-document");
    const results = await Promise.allSettled([caller.avowWorkspace.files(), caller.qa.scores(), caller.avowprint.get(), caller.rentalHandoff.session()]);
    expect(results[0]).toEqual({ status: "fulfilled", value: 2 });
    expect(results[1]).toMatchObject({ status: "rejected", reason: { code: "NOT_FOUND" } });
    expect(results[2]).toEqual({ status: "fulfilled", value: 2 });
    expect(results[3]).toMatchObject({ status: "rejected", reason: { code: "NOT_FOUND" } });
    expect(ctx.user).toBeNull(); expect(ctx.userClaims).toBeNull(); expect(ctx.resolveClaimsUser).not.toHaveBeenCalled();
  });
  it("retains authenticated company signing readiness without Claims identity fallback", async () => {
    const ctx = companyContext(); h.operation.mockResolvedValue(null);
    await expect(fixture.createCaller(ctx).avowprintSigning.readiness()).resolves.toBe(2);
    expect(ctx.resolveClaimsUser).not.toHaveBeenCalled();
  });
});
