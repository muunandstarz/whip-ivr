import { beforeEach, describe, expect, it, vi } from "vitest";
// Synthetic legacy entitlement: isolate old lifecycle/SQL contracts from live
// application membership storage. Production authorization is never bypassed.
vi.mock("./avowWorkspaceAccess", () => ({
  getApplicationAccess: async () => ({ claimsDesk: true, workspace: false, workspaceAdmin: false, companyOwner: false }),
  assertClaimsAccess: async () => undefined,
  getWorkspaceDocumentScope: async () => false,
  checkAvowResourceAccess: async () => undefined,
}));
import { randomUUID } from "node:crypto";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { emptyAttachments } from "../shared/avowprint";
import { avowAssets, avowDocuments, avowEvents, avowVersions, type AvowDocumentRow } from "../drizzle/avowprintSchema";
import { avowSigningRequests } from "../drizzle/avowprintSigningSchema";
const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("./db", () => ({ getDb: mocks.getDb }));
import { createAvowPrintService } from "./avowprintService";
import { createAvowPrintSigningService } from "./avowprintSigningService";
const owner = { user: { id: 7, role: "user" }, req: { headers: {} } };
const dialect = new MySqlDialect();
function fixture(options: { tombstone?: boolean; priorRequest?: boolean; priorVersion?: boolean } = {}) {
  const doc: AvowDocumentRow = { id: randomUUID(), avowId: "AVOW-TEST", ownerUserId: 7, kind: "standalone", title: "Draft", claimNumber: null, revision: 1, draft: { tl: null, recipients: [], fields: [], routing: "parallel", attachments: emptyAttachments() }, currentVersionId: null, createdAt: 1, updatedAt: 1 };
  const calls: { table?: unknown; condition?: any; lock?: string; fields?: unknown }[] = [];
  const select = vi.fn(fields => {
    const call: typeof calls[number] = { fields }; calls.push(call);
    const rows = () => call.table === avowDocuments ? [doc] : call.table === avowEvents && options.tombstone ? [{ id: "tombstone", type: "draft_deleted" }] : call.table === avowSigningRequests && options.priorRequest ? [{ id: "prior" }] : call.table === avowVersions && options.priorVersion ? [{ id: "prior-preview" }] : [];
    const builder: any = {
      from: (table: unknown) => { call.table = table; return builder; },
      where: (condition: any) => { call.condition = condition; return builder; },
      limit: () => builder, orderBy: () => builder,
      for: (lock: string) => { call.lock = lock; return builder; },
      then: (resolve: any, reject: any) => Promise.resolve(rows()).then(resolve, reject),
    }; return builder;
  });
  const updateWhere = vi.fn(async () => [{ affectedRows: 1 }]); const updateSet = vi.fn(() => ({ where: updateWhere })); const update = vi.fn(() => ({ set: updateSet }));
  const values = vi.fn(async () => undefined); const insert = vi.fn(() => ({ values }));
  const db: any = { select, update, insert, transaction: vi.fn(async fn => fn(db)) };
  mocks.getDb.mockResolvedValue(db);
  return { doc, calls, select, update, updateWhere, updateSet, insert, values, db };
}
beforeEach(() => { vi.clearAllMocks(); expect(process.env.DATABASE_URL ?? "").toBe(""); });
describe("draft deletion persistence contract (mock SQL only)", () => {
  it("locks document and current history reads, checks all requests, and only appends an audit tombstone plus revision CAS", async () => {
    const f = fixture(); const service = createAvowPrintService();
    await expect(service.deleteDraft(owner, { id: f.doc.id, revision: 1 })).resolves.toEqual({ id: f.doc.id, deleted: true });
    expect(f.db.transaction).toHaveBeenCalledOnce(); expect(f.calls[0].table).toBe(avowDocuments);
    expect(f.calls.every(call => call.lock === "update")).toBe(true);
    expect(f.calls.map(call => call.table)).toEqual([avowDocuments, avowEvents, avowSigningRequests, avowEvents]);
    const requestWhere = dialect.sqlToQuery(f.calls[2].condition); expect(requestWhere.sql).not.toContain("status"); expect(requestWhere.sql).not.toContain("owner_user_id"); expect(requestWhere.params).toEqual([f.doc.id]);
    const cas = dialect.sqlToQuery(f.updateWhere.mock.calls[0][0]); expect(cas.params).toEqual([f.doc.id, 1]);
    expect(f.updateSet).toHaveBeenCalledWith(expect.objectContaining({ revision: 2 }));
    expect(f.insert).toHaveBeenCalledOnce(); expect(f.insert).toHaveBeenCalledWith(avowEvents); expect(f.values).toHaveBeenCalledWith(expect.objectContaining({ type: "draft_deleted", actorUserId: 7 }));
    expect(f.calls.some(call => call.table === avowAssets)).toBe(false); expect(f.db.delete).toBeUndefined();
  });
  it("rejects any prior request before tombstoning", async () => {
    const f = fixture({ priorRequest: true });
    await expect(createAvowPrintService().deleteDraft(owner, { id: f.doc.id, revision: 1 })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.update).not.toHaveBeenCalled(); expect(f.insert).not.toHaveBeenCalled();
  });
  it("allows a generated but never-requested preview without reading or altering version rows", async () => {
    const f = fixture({ priorVersion: true }); f.doc.currentVersionId = "prior-preview";
    await expect(createAvowPrintService().deleteDraft(owner, { id: f.doc.id, revision: 1 })).resolves.toEqual({ id: f.doc.id, deleted: true });
    expect(f.calls.some(call => call.table === avowVersions)).toBe(false);
    expect(f.updateSet).toHaveBeenCalledWith({ revision: 2, updatedAt: expect.any(Number) });
    expect(f.values).toHaveBeenCalledWith(expect.objectContaining({ type: "draft_deleted", description: expect.stringContaining("generated previews") }));
    expect(f.doc.currentVersionId).toBe("prior-preview");
  });
  it("native send checks tombstone with current read after document lock and before resolving versions or sending", async () => {
    const f = fixture({ tombstone: true }); const notify = vi.fn(); const ready = vi.fn();
    const service = createAvowPrintSigningService({ notify, notificationReadiness: ready });
    await expect(service.send(owner, { id: f.doc.id, revision: 1, versionId: randomUUID(), sha256: "a".repeat(64) })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.calls.map(call => call.table)).toEqual([avowDocuments, avowEvents]); expect(f.calls.every(call => call.lock === "update")).toBe(true);
    expect(notify).not.toHaveBeenCalled(); expect(ready).not.toHaveBeenCalled(); expect(f.insert).not.toHaveBeenCalled();
  });
});
