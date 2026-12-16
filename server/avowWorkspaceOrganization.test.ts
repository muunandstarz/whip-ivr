import { describe, expect, it, vi } from "vitest";
import { MySqlDialect } from "drizzle-orm/mysql-core";
const h = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("./avowWorkspaceAccess", async original => ({ ...await original<typeof import("./avowWorkspaceAccess")>(), assertWorkspaceAccess: async () => ({ workspace: true, workspaceAdmin: false, claimsDesk: false, companyOwner: false }) }));
vi.mock("./avowprintService", async original => ({ ...await original<typeof import("./avowprintService")>(), avowPrintService: { create: h.create } }));
import { createAvowWorkspaceService } from "./avowWorkspaceService";
const context = { user: { id: 7, role: "user", avowGoogleVerified: true as const } };
const folder = "00000000-0000-4000-8000-000000000011";
function fixture(rows: any[][], afterFirstRead?: () => void) {
  const plans: { joins: string[]; where?: { sql: string; params: unknown[] } }[] = [];
  const dialect = new MySqlDialect();
  let queue: any[][] = [];
  const tx: any = { select: vi.fn(() => {
    const plan = { joins: [] as string[], where: undefined as { sql: string; params: unknown[] } | undefined }; plans.push(plan);
    const q: any = { then: (resolve: any, reject: any) => {
      const result = queue.shift() ?? [];
      if (plans.length === 1) afterFirstRead?.();
      return Promise.resolve(result).then(resolve, reject);
    }, from: () => q, orderBy: () => q,
      innerJoin: (_table: any, condition: any) => { plan.joins.push(dialect.sqlToQuery(condition).sql); return q; },
      leftJoin: (_table: any, condition: any) => { plan.joins.push(dialect.sqlToQuery(condition).sql); return q; },
      where: (condition: any) => { plan.where = dialect.sqlToQuery(condition); return q; } };
    return q;
  }), insert: vi.fn(), update: vi.fn(), delete: vi.fn() };
  const db: any = { select: vi.fn(() => { throw new Error("Library reads must use the transaction snapshot"); }),
    insert: tx.insert, update: tx.update, delete: tx.delete,
    transaction: vi.fn(async (read: (snapshot: any) => Promise<unknown>, options: unknown) => {
      expect(options).toEqual({ isolationLevel: "repeatable read", withConsistentSnapshot: true });
      queue = structuredClone(rows);
      return read(tx);
    }) };
  return { db, tx, plans, service: createAvowWorkspaceService({ database: async () => db, now: () => 1000 }) };
}
const document = { id: "doc", avowId: "AVOW-TEST", kind: "standalone", title: "Shared file", claimNumber: null, revision: 9, currentVersionId: "version", ownerUserId: 7, ownerName: "Sender", createdAt: 1, updatedAt: 2, folderId: folder, folderName: "Operations", canDeleteDraft: false };
const completed = { id: "request", documentId: "doc", versionId: "version", versionNumber: 2, status: "completed", createdAt: 4, expiresAt: 99999, completedAt: 5, hasCompleted: true, hasAudit: true };
describe("company folder library integration", () => {
  it.each([undefined, null, folder])("uses one company list and one batched history query for folder %s", async folderId => {
    const docs = [structuredClone(document), { ...document, id: "other", ownerUserId: 8, folderId: null, folderName: null }];
    const before = structuredClone({ docs, completed }); const f = fixture([docs, [completed]]);
    const result = await f.service.files(context, { mine: true, query: "100%_", folderId });
    expect(f.db.transaction).toHaveBeenCalledOnce(); expect(f.db.select).not.toHaveBeenCalled();
    expect(f.tx.select).toHaveBeenCalledTimes(2); expect(f.plans[0].joins).toHaveLength(4);
    expect(f.plans[0].joins[0]).toContain("owner_user_id");
    expect(f.plans[0].where?.params).toEqual(expect.arrayContaining(["standalone", 7, "%100\\%\\_%"]));
    expect(f.plans[0].where?.sql).toContain("confidential");
    expect(f.plans[0].where?.sql).toContain("not in (0, 1)");
    expect(f.plans[0].where?.sql).toContain("<= 0");
    expect(f.plans[0].where?.sql).toContain("not exists");
    expect(f.plans[1].where?.params).toEqual(["doc", "other"]);
    if (folderId === null) expect(f.plans[0].where?.sql).toContain("`avowprint_workspace_folders`.`id` is null");
    else if (folderId) expect(f.plans[0].where?.params).toContain(folderId);
    else expect(f.plans[0].where?.sql).not.toContain("`avowprint_workspace_folders`.`id` is null");
    expect(f.plans[0].where?.sql).toContain("draft_deleted");
    expect(result[0]).toMatchObject({ folderId: folder, folderName: "Operations", revision: 9, signing: { latestCompleted: { id: "request", completedUrl: "/api/avowprint/requests/request/completed", auditUrl: "/api/avowprint/requests/request/audit" } } });
    expect(result[1]).toMatchObject({ folderId: null, folderName: null, canDeleteDraft: false });
    expect({ docs, completed }).toEqual(before); expect(f.db.insert).not.toHaveBeenCalled(); expect(f.db.update).not.toHaveBeenCalled(); expect(f.db.delete).not.toHaveBeenCalled();
  });
  it("does not fetch signing history for an empty library", async () => {
    const f = fixture([[]]); expect(await f.service.files(context, {})).toEqual([]);
    expect(f.db.transaction).toHaveBeenCalledOnce(); expect(f.db.select).not.toHaveBeenCalled(); expect(f.tx.select).toHaveBeenCalledTimes(1);
    expect(f.plans[0].where?.sql).toContain("confidential");
    expect(f.db.insert).not.toHaveBeenCalled(); expect(f.db.update).not.toHaveBeenCalled(); expect(f.db.delete).not.toHaveBeenCalled();
  });
  it("does not combine visible document metadata with newer private request history outside the snapshot", async () => {
    const rows = [[structuredClone(document)], [structuredClone(completed)]];
    const f = fixture(rows, () => {
      rows[0][0] = { ...document, title: "Newer confidential metadata", revision: 10 };
      rows[1][0] = { ...completed, id: "newer-private-request" };
    });
    const result = await f.service.files(context, {});
    expect(rows[1][0].id).toBe("newer-private-request");
    expect(result[0]).toMatchObject({ title: "Shared file", revision: 9, signing: { latestRequest: { id: "request" }, latestCompleted: { auditUrl: "/api/avowprint/requests/request/audit" } } });
    expect(JSON.stringify(result)).not.toContain("newer-private-request");
    expect(f.db.transaction).toHaveBeenCalledOnce(); expect(f.db.select).not.toHaveBeenCalled(); expect(f.tx.select).toHaveBeenCalledTimes(2);
    expect(f.plans[0].where?.sql).toContain("confidential"); expect(f.plans[1].where?.params).toEqual(["doc"]);
    expect(f.db.insert).not.toHaveBeenCalled(); expect(f.db.update).not.toHaveBeenCalled(); expect(f.db.delete).not.toHaveBeenCalled();
  });
  it("carries copied template wording and selected folder into native company creation without a post-create assignment", async () => {
    h.create.mockResolvedValueOnce({ id: "created" }); const f = fixture([]);
    await expect(f.service.create(context, { title: "Template title", composition: { body: "Independent wording." }, folderId: folder })).resolves.toEqual({ id: "created" });
    expect(h.create).toHaveBeenLastCalledWith({ ...context, workspace: true, workspaceFolderId: folder }, { kind: "standalone", title: "Template title", composition: { body: "Independent wording." } });
    expect(f.db.transaction).not.toHaveBeenCalled(); expect(f.db.select).not.toHaveBeenCalled(); expect(f.db.insert).not.toHaveBeenCalled();
  });
});
