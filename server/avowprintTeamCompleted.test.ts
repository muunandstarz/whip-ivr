import { beforeEach, describe, expect, it, vi } from "vitest";
// Synthetic legacy entitlement: isolate old lifecycle/SQL contracts from live
// application membership storage. Production authorization is never bypassed.
vi.mock("./avowWorkspaceAccess", () => ({
  getApplicationAccess: async () => ({ claimsDesk: true, workspace: false, workspaceAdmin: false, companyOwner: false }),
  assertClaimsAccess: async () => undefined,
  getWorkspaceDocumentScope: async () => false,
  checkAvowResourceAccess: async () => undefined,
}));
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { avowSigningRequests } from "../drizzle/avowprintSigningSchema";
import { createAvowPrintService, type AvowCompletedListRow, type AvowContext, type AvowRepository, type AvowTeamListRow } from "./avowprintService";

const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("./db", () => ({ getDb: mocks.getDb }));
const handler: AvowContext = { user: { id: 71, role: "user", handlerProfileId: 99 } };
const admin: AvowContext = { user: { id: 10, role: "admin", handlerProfileId: null } };
const NOW = 1_800_000_000_000;
function completed(id = "signed-one", overrides: Partial<AvowCompletedListRow> = {}): AvowCompletedListRow {
  return { id, documentId: "foreign-document", avowId: "AVOW-SYNTHETIC", kind: "standalone", title: "Frozen title", claimNumber: "LOCAL-123", ownerName: "Jasmine", versionNumber: 1, createdAt: NOW - 200, completedAt: NOW - 100, hasCompleted: true, hasAudit: true, ...overrides };
}
function teamRequest(id = "pending-one", overrides: Partial<AvowTeamListRow> = {}): AvowTeamListRow {
  return { ...completed(id), status: "active", expiresAt: NOW + 1000, hasCompleted: false, hasAudit: false, completedAt: null, ...overrides };
}
function backend(rows: AvowCompletedListRow[] = [completed()]) {
  const repo = {
    documents: vi.fn(async () => []),
    listSigningRequests: vi.fn(async () => []),
    listCompletedRequests: vi.fn(async () => rows),
    listTeamRequests: vi.fn(async () => rows as AvowTeamListRow[]),
  };
  const repository = vi.fn(async () => repo as unknown as AvowRepository);
  return { repo, repository, service: createAvowPrintService({ repository }) };
}
beforeEach(() => { process.env.DATABASE_URL = ""; vi.clearAllMocks(); });

describe("AvowPrint read-only team completed scope", () => {
  it.each([handler, admin])("shares across owner IDs only via explicit team scope %#", async context => {
    const b = backend();
    const result = await b.service.list(context, { scope: "team_completed", kind: "standalone", query: "Jasmine" });
    expect(b.repo.listCompletedRequests).toHaveBeenCalledWith({ kind: "standalone", query: "Jasmine" });
    expect(b.repo.documents).not.toHaveBeenCalled();
    expect(b.repo.listSigningRequests).not.toHaveBeenCalled();
    expect(result).toEqual([{ id: "signed-one", avowId: "AVOW-SYNTHETIC", kind: "standalone", title: "Frozen title", claimNumber: "LOCAL-123", revision: 0, status: "completed", viewOnly: true, ownerName: "Jasmine", createdAt: NOW - 200, updatedAt: NOW - 100, signing: { awaitingSignatures: false, latestCompleted: { id: "signed-one", versionNumber: 1, completedAt: NOW - 100, completedUrl: "/api/avowprint/requests/signed-one/completed", auditUrl: "/api/avowprint/requests/signed-one/audit" } } }]);
  });
  it("keeps every completed version of the same file, independent of newer drafts or requests", async () => {
    const b = backend([completed("first"), completed("second", { versionNumber: 2 }), completed("third", { versionNumber: 3 })]);
    const rows = await b.service.list(handler, { scope: "team_completed" });
    expect(rows.map(r => r.id)).toEqual(["first", "second", "third"]);
    expect(rows.every(r => r.viewOnly && r.id !== "foreign-document")).toBe(true);
  });
  it("projects only safe metadata, never spreads source snapshots, tokens, recipients or storage keys", async () => {
    const unsafe = { ...completed("signed /?#"), ownerName: "  ", snapshot: { source: { storageKey: "avowprint-private/secret" }, recipients: [{ email: "private@example.test" }] }, token: "secret-token", ownerUserId: 9, completed: { key: "private-key" } };
    const b = backend([unsafe]);
    const [row] = await b.service.list(handler, { scope: "team_completed" });
    expect(row.ownerName).toBe("Handler");
    expect(row.signing?.latestCompleted?.completedUrl).toBe("/api/avowprint/requests/signed%20%2F%3F%23/completed");
    for (const forbidden of ["documentId", "ownerUserId", "snapshot", "storageKey", "avowprint-private", "private@example.test", "secret-token", "private-key", "recipients"])
      expect(JSON.stringify(row)).not.toContain(forbidden);
  });
  it("does not fabricate missing artifact links or timestamps", async () => {
    const b = backend([completed("missing", { hasCompleted: false, hasAudit: false, completedAt: null })]);
    const [row] = await b.service.list(handler, { scope: "team_completed" });
    expect(row.updatedAt).toBe(NOW - 200);
    expect(row.signing?.latestCompleted).toEqual({ id: "missing", versionNumber: 1 });
  });
  it("leaves the default and explicit My files list personal for handlers and admins", async () => {
    for (const context of [handler, admin]) {
      const b = backend();
      await b.service.list(context);
      await b.service.list(context, { scope: "my_files" });
      expect(b.repo.documents).toHaveBeenCalledTimes(2);
      expect(b.repo.listCompletedRequests).not.toHaveBeenCalled();
    }
  });
  it("fails visibly on unsupported adapters or query failure rather than pretending there are no team files", async () => {
    const b = backend();
    delete (b.repo as Partial<AvowRepository>).listCompletedRequests;
    await expect(b.service.list(handler, { scope: "team_completed" })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    const broken = backend();
    broken.repo.listCompletedRequests.mockRejectedValueOnce(new Error("isolated query failure"));
    await expect(broken.service.list(handler, { scope: "team_completed" })).rejects.toThrow("isolated query failure");
  });
  it("denies anonymous, accountless tokens, preview, impersonation, cron and malformed IDs before persistence", async () => {
    const b = backend();
    const contexts: AvowContext[] = [
      { user: null }, { user: null, req: { headers: { authorization: `Bearer ${"x".repeat(43)}` } } },
      { user: { id: 0 } }, { user: { id: 1.5 } }, { user: { id: 1, isCron: true } },
      { user: { id: 1, impersonating: true } }, { user: { id: 1, isImpersonating: true } },
      { user: { id: 10, role: "admin", handlerProfileId: 88 } },
      { ...handler, req: { headers: { "X-Impersonate-Handler-ID": "" } } },
      { ...handler, req: { headers: { Cookie: "session=x; whip_handler_preview=1" } } },
    ];
    for (const context of contexts) await expect(b.service.list(context, { scope: "team_completed" })).rejects.toBeDefined();
    expect(b.repository).not.toHaveBeenCalled();
  });
});

describe("AvowPrint read-only team files scope", () => {
  it.each([handler, admin])("projects pending and completed status without opening document details %#", async context => {
    const b = backend([teamRequest(), teamRequest("done", { status: "completed", completedAt: NOW - 10, hasCompleted: true, hasAudit: true })]);
    const rows = await b.service.list(context, { scope: "team_files", query: "Jasmine" });
    expect(b.repo.listTeamRequests).toHaveBeenCalledWith({ kind: undefined, query: "Jasmine" });
    expect(rows[0]).toMatchObject({ viewOnly: true, status: "preview_ready", ownerName: "Jasmine", signing: { awaitingSignatures: true, latestRequest: { id: "pending-one", status: "active" } } });
    expect(rows[1]).toMatchObject({ viewOnly: true, status: "completed", signing: { latestCompleted: { completedUrl: "/api/avowprint/requests/done/completed", auditUrl: "/api/avowprint/requests/done/audit" } } });
    for (const row of rows) for (const forbidden of ["documentId", "ownerUserId", "snapshot", "storageKey", "recipients", "token"]) expect(JSON.stringify(row)).not.toContain(forbidden);
  });
});

describe("production team query projection (synthetic DB only)", () => {
  it.each([handler, admin])("queries all completed requests without owner/latest/current-version restrictions %#", async context => {
    const calls: { fields: any; joins: any[]; where?: any; order?: any[] }[] = [];
    const select = vi.fn(fields => {
      const call: (typeof calls)[number] = { fields, joins: [] }; calls.push(call);
      const builder: any = {
        from: vi.fn(() => builder),
        innerJoin: vi.fn((_table, condition) => { call.joins.push(condition); return builder; }),
        leftJoin: vi.fn((_table, condition) => { call.joins.push(condition); return builder; }),
        where: vi.fn(condition => { call.where = condition; return builder; }),
        orderBy: vi.fn(async (...order) => { call.order = order; return []; }),
      };
      return builder;
    });
    mocks.getDb.mockResolvedValue({ select });
    await createAvowPrintService().list(context, { scope: "team_completed", kind: "total_loss", query: "literal%_name" });
    expect(select).toHaveBeenCalledOnce();
    const dialect = new MySqlDialect();
    const where = dialect.sqlToQuery(calls[0].where);
    expect(where.sql).toContain("`avowprint_signing_requests`.`status` = ?");
    expect(where.sql).toContain("not exists (select 1 from `avowprint_workspace_documents`");
    expect(where.sql).toContain("`avowprint_workspace_documents`.`document_id` = `avowprint_signing_requests`.`document_id`");
    expect(where.params).toEqual(["completed", "total_loss", ...Array(4).fill("%literal\\%\\_name%")]);
    expect(where.sql).not.toContain("owner_user_id");
    expect(where.sql).not.toContain("current_version_id");
    expect(where.sql).not.toMatch(/max\(|limit|latest/i);
    expect(dialect.sqlToQuery(calls[0].joins[0]).sql).toContain("`avowprint_signing_requests`.`owner_user_id` = `avowprint_documents`.`owner_user_id`");
    expect(Object.keys(calls[0].fields).sort()).toEqual(["id", "documentId", "avowId", "kind", "title", "claimNumber", "ownerName", "versionNumber", "createdAt", "completedAt", "hasCompleted", "hasAudit"].sort());
    for (const forbidden of [avowSigningRequests.snapshot, avowSigningRequests.completed, avowSigningRequests.audit]) expect(Object.values(calls[0].fields)).not.toContain(forbidden);
    expect(dialect.sqlToQuery(calls[0].fields.title).sql).toContain("'$.title'");
    expect(dialect.sqlToQuery(calls[0].fields.versionNumber).sql).toContain("'$.source.number'");
  });
});
