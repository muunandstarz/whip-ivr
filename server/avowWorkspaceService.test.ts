import { beforeEach, describe, expect, it, vi } from "vitest";
const accessMocks = vi.hoisted(() => ({ assertWorkspaceAccess: vi.fn(), getApplicationAccess: vi.fn() }));
vi.mock("./avowWorkspaceAccess", async importOriginal => ({ ...await importOriginal<typeof import("./avowWorkspaceAccess")>(), ...accessMocks }));
vi.mock("./_core/env", async importOriginal => ({ ENV: { ...(await importOriginal<typeof import("./_core/env")>()).ENV, ownerOpenId: "owner-open-id" } }));
import { createAvowWorkspaceService, invitationHash } from "./avowWorkspaceService";
import { avowWorkspaceMembers, avowWorkspaceInvitations } from "../drizzle/avowWorkspaceSchema";

function fakeDatabase(rows: unknown[][]) {
  const writes: { table: unknown; values?: any; patch?: any }[] = [];
  const queue = [...rows];
  const db: any = {
    select() {
      const q: any = { then(resolve: any, reject: any) { return Promise.resolve(queue.shift() ?? []).then(resolve, reject); } };
      for (const method of ["from", "where", "limit", "for", "orderBy", "innerJoin", "leftJoin"]) q[method] = () => q;
      return q;
    },
    insert(table: unknown) { return { values(values: any) { writes.push({ table, values }); return { then(resolve: any, reject: any) { return Promise.resolve([{ affectedRows: 1 }]).then(resolve, reject); }, onDuplicateKeyUpdate(input: any) { writes[writes.length - 1].patch = input.set; return Promise.resolve([{ affectedRows: 1 }]); } }; } }; },
    update(table: unknown) { return { set(patch: any) { writes.push({ table, patch }); return { where() { return Promise.resolve([{ affectedRows: 1 }]); } }; } }; },
    transaction(fn: any) { return fn(db); },
  };
  return { db, writes, queue };
}
const actor = { id: 2, openId: "member-open-id", name: "Member", role: "user", handlerProfileId: null, avowGoogleVerified: true as const };
const admin = { id: 3, openId: "admin-open-id", name: "Administrator", role: "user", handlerProfileId: null, avowGoogleVerified: true as const };
const memberRow = { userId: 3, claimsAccess: false, role: "admin", active: true };
const inviteRow = { id: "invite-id", email: "member@drivewhip.com", name: "Invited Member", status: "pending", issuerUserId: 3, expiresAt: 2000, revision: 1 };
const token = "a".repeat(43);
const acceptRows = (row: any = inviteRow, email = inviteRow.email, current: any[] = [], issuerMember: any = memberRow) => [[row], [admin], [issuerMember], [row], [{ ...actor, email }], current];
const grantWrites = (f: ReturnType<typeof fakeDatabase>) => f.writes.filter(w => w.table === avowWorkspaceMembers && w.values);
const makeService = (f: ReturnType<typeof fakeDatabase>, notify = vi.fn().mockResolvedValue({ messageId: "accepted" })) => ({ service: createAvowWorkspaceService({ database: async () => f.db, now: () => 1000, id: () => "00000000-0000-4000-8000-000000000001", token: () => token, notify, readiness: async () => ({ ready: true, email: "claims@drivewhip.com" }) }), notify });
beforeEach(() => { accessMocks.assertWorkspaceAccess.mockResolvedValue({ workspace: true, workspaceAdmin: true, claimsDesk: false, companyOwner: false }); });
describe("explicit Google display-profile saves", () => {
  it.each([[], [{ role: "none", active: true, claimsAccess: true }], [{ role: "admin", active: false, claimsAccess: true }]].map(rows => [rows]))("upserts display metadata without changing admission or administrative fields: %j", async rows => {
    const f = fakeDatabase([rows]);
    await expect(makeService(f).service.profile({ user: actor }, { name: "New display name", title: "Operations" })).resolves.toEqual({ success: true });
    const [write] = grantWrites(f); expect(write.values).toMatchObject({ userId: actor.id, profileName: "New display name", title: "Operations", createdAt: 1000 });
    expect(Object.keys(write.patch).sort()).toEqual(["profileName", "revision", "title", "updatedAt"]);
    expect(write.values.role).toBe("member");
    for (const field of ["claimsAccess", "active", "handlerProfileId"]) expect(write.values).not.toHaveProperty(field);
    expect(f.writes).toHaveLength(2);
  });
  it("does not restore ordinary company entry for an unmarked actor even if a mocked outer guard succeeds", async () => {
    const f = fakeDatabase([[]]);
    await expect(makeService(f).service.profile({ user: { ...actor, avowGoogleVerified: undefined } }, { name: "Name", title: "" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(f.writes).toHaveLength(0);
  });
});
describe("invitation acceptance transaction", () => {
  it("grants only ordinary workspace membership and consumes the token", async () => {
    const f = fakeDatabase(acceptRows());
    await expect(makeService(f).service.accept({ user: actor }, { token })).resolves.toEqual({ success: true });
    const grants = grantWrites(f); expect(grants).toHaveLength(1); expect(grants[0].values.role).toBe("member");
    expect(grants[0].values).not.toHaveProperty("claimsAccess"); expect(grants[0].patch).not.toHaveProperty("claimsAccess"); expect(grants[0].values).not.toHaveProperty("handlerProfileId");
    expect(f.writes.some(w => w.table === avowWorkspaceInvitations && w.patch?.status === "accepted" && w.patch.activeEmail === null)).toBe(true);
  });
  it.each(["accepted", "revoked", "failed"])("rejects %s tokens before granting membership", async status => {
    const f = fakeDatabase([[{ ...inviteRow, status }], [{ ...actor, email: inviteRow.email }]]);
    await expect(makeService(f).service.accept({ user: actor }, { token })).rejects.toThrow(/unavailable/); expect(grantWrites(f)).toHaveLength(0);
  });
  it("rejects wrong-account and expired invitations before granting access", async () => {
    for (const [email, expiresAt] of [["other@drivewhip.com", 2000], [inviteRow.email, 1000]] as const) {
      const f = fakeDatabase(acceptRows({ ...inviteRow, expiresAt }, email));
      await expect(makeService(f).service.accept({ user: actor }, { token })).rejects.toThrow(/unavailable/); expect(grantWrites(f)).toHaveLength(0);
    }
  });
  it("rejects the invitation when its administrator has been revoked", async () => {
    const f = fakeDatabase(acceptRows(inviteRow, inviteRow.email, [], { ...memberRow, active: false }));
    await expect(makeService(f).service.accept({ user: actor }, { token })).rejects.toThrow(/administrator no longer/); expect(grantWrites(f)).toHaveLength(0);
  });
  it("cannot reactivate a suspended administrator via an ordinary member token", async () => {
    const f = fakeDatabase(acceptRows(inviteRow, inviteRow.email, [{ role: "admin", active: false }]));
    await expect(makeService(f).service.accept({ user: actor }, { token })).rejects.toThrow(/Only the company owner/); expect(grantWrites(f)).toHaveLength(0);
  });
  it("preserves existing Claims admission when adding workspace membership", async () => {
    const f = fakeDatabase(acceptRows(inviteRow, inviteRow.email, [{ role: "none", active: true, claimsAccess: true, revision: 4, profileName: "Claims Person" }]));
    await makeService(f).service.accept({ user: actor }, { token });
    expect(grantWrites(f)[0].patch).not.toHaveProperty("claimsAccess"); expect(grantWrites(f)[0].patch.profileName).toBe("Claims Person");
  });
});
describe("invitation reservation and dispatch", () => {
  it("reserves a hashed token before exactly one accepted send", async () => {
    const f = fakeDatabase([[memberRow], [], [], [{ name: "Administrator" }]]); const { service, notify } = makeService(f);
    await expect(service.invite({ user: admin }, { name: "Member", email: inviteRow.email })).resolves.toMatchObject({ status: "pending" });
    expect(notify).toHaveBeenCalledTimes(1);
    const reservation = f.writes.find(w => w.table === avowWorkspaceInvitations && w.values)!;
    expect(reservation.values.tokenHash).toBe(invitationHash(token)); expect(reservation.values).not.toHaveProperty("token"); expect(reservation.values.activeEmail).toBe(inviteRow.email);
    expect(notify.mock.calls[0][0].html).toContain("Join AvowPrint");
  });
  it("does not retry an uncertain send", async () => {
    const f = fakeDatabase([[memberRow], [], [], [{ name: "Administrator" }]]); const notify = vi.fn().mockRejectedValue(Object.assign(new Error("timeout"), { deliveryUncertain: true }));
    await expect(makeService(f, notify).service.invite({ user: admin }, { name: "Member", email: inviteRow.email })).resolves.toMatchObject({ status: "uncertain" }); expect(notify).toHaveBeenCalledTimes(1);
  });
  it("does not send over a live invitation or invite an existing administrator", async () => {
    for (const rows of [[[memberRow], [{ id: "live" }]], [[memberRow], [], [{ id: 2, role: "admin", active: false }]]]) {
      const f = fakeDatabase(rows); const { service, notify } = makeService(f);
      await expect(service.invite({ user: admin }, { name: "Member", email: inviteRow.email })).rejects.toThrow(); expect(notify).not.toHaveBeenCalled();
    }
  });
  it("preview performs no writes and never sends or creates a private token", async () => {
    const f = fakeDatabase([[{ name: "Administrator" }]]); const { service, notify } = makeService(f);
    const result = await service.preview({ user: admin }, { name: "Member", email: inviteRow.email });
    expect(result.html).toContain('href="#invitation-preview"'); expect(result.html).not.toContain(token); expect(f.writes).toHaveLength(0); expect(notify).not.toHaveBeenCalled();
  });
});
