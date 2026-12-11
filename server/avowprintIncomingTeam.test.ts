import { beforeEach, describe, expect, it, vi } from "vitest";
import { MySqlDialect } from "drizzle-orm/mysql-core";
const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("./db", () => ({ getDb: mocks.getDb }));
vi.mock("./avowWorkspaceAccess", () => ({
  getApplicationAccess: async () => ({ claimsDesk: true, workspace: false, workspaceAdmin: false, companyOwner: false }),
  getWorkspaceDocumentScope: async () => false, checkAvowResourceAccess: async () => undefined,
}));
import { createAvowPrintService, type AvowContext, type AvowRepository, type AvowTeamListRow, type AvowPermissionPolicy } from "./avowprintService";
import { avowSigningRequests, avowSigningRecipients } from "../drizzle/avowprintSigningSchema";
const NOW = 1_800_000_000_000;
const context: AvowContext = { user: { id: 41, role: "user", email: " Staff@Example.Test " } };
const row = (id = "incoming"): AvowTeamListRow => ({ id, documentId: "foreign-document", avowId: "AVOW-SYNTHETIC", kind: "standalone", title: "Frozen sent title", claimNumber: "LOCAL-123", ownerName: "Synthetic sender", versionNumber: 2, status: "active", createdAt: NOW - 5000, expiresAt: NOW + 10000, completedAt: null, hasCompleted: false, hasAudit: false });
const policy: AvowPermissionPolicy = { applications: async () => ({ claimsDesk: true, workspace: false, workspaceAdmin: false, companyOwner: false }), scope: async () => false, resource: async () => undefined };
function fixture(incoming = [row()]) {
  const repo = { documents: vi.fn(async () => [] as any[]), listTeamRequests: vi.fn(async () => incoming), listSigningRequests: vi.fn(async () => []), listDraftDeletionEligibility: vi.fn(async () => []) };
  const service = createAvowPrintService({ repository: async () => repo as unknown as AvowRepository, permissions: policy, now: () => NOW });
  return { repo, service };
}
beforeEach(() => { vi.clearAllMocks(); });
describe("native My files incoming sent rows", () => {
  it("includes an addressed signer request even when the native recipient owns no documents", async () => {
    const f = fixture(); const result = await f.service.list(context, { scope: "my_files", query: "Frozen", kind: "standalone" });
    expect(f.repo.listTeamRequests).toHaveBeenCalledWith({ kind: "standalone", query: "Frozen", incoming: { email: "staff@example.test", actorId: 41 } });
    expect(result).toHaveLength(1); expect(result[0]).toMatchObject({ id: "incoming", viewOnly: true, revision: 0, signing: { awaitingSignatures: true, latestRequest: { id: "incoming", isCurrentVersion: false, status: "active" } } });
    expect(result[0].canDeleteDraft).toBeUndefined(); expect(f.repo.listSigningRequests).not.toHaveBeenCalled(); expect(f.repo.listDraftDeletionEligibility).not.toHaveBeenCalled();
    for (const secret of ["documentId", "snapshot", "recipients", "token", "storageKey", "draft"]) expect(JSON.stringify(result)).not.toContain(secret);
  });
  it("deduplicates incoming IDs and suppresses owned document overlap", async () => {
    const f = fixture([row(), row(), { ...row("own-request"), documentId: "owned" }]);
    f.repo.documents.mockResolvedValue([{ id: "owned", title: "Private own draft", avowId: "OWN", kind: "standalone", claimNumber: null, revision: 1, currentVersionId: null, ownerUserId: 41, createdAt: NOW - 100, updatedAt: NOW - 100 }]);
    const result = await f.service.list(context);
    expect(result.map(r => r.id)).toEqual(["owned", "incoming"]);
    expect(result[0].viewOnly).toBeUndefined(); expect(result[1].viewOnly).toBe(true);
    expect(f.repo.listSigningRequests).toHaveBeenCalledWith(["owned"], context.user);
  });
  it.each([undefined, "", "bad-email", "user@example.test?token=secret"])("does not use unverified/malformed email for incoming lookup %#", async email => {
    const f = fixture(); expect(await f.service.list({ user: { id: 41, email } })).toEqual([]); expect(f.repo.listTeamRequests).not.toHaveBeenCalled();
  });
  it("does not broaden My files for Google principals or missing construction policy", async () => {
    const f = fixture(); expect(await f.service.list({ user: { id: 41, email: "staff@example.test", avowGoogleVerified: true } })).toEqual([]);
    expect(f.repo.listTeamRequests).not.toHaveBeenCalled();
    const legacy = createAvowPrintService({ repository: async () => f.repo as unknown as AvowRepository });
    expect(await legacy.list(context)).toEqual([]); expect(f.repo.listTeamRequests).not.toHaveBeenCalled();
  });
  it("does not pass the incoming selector to explicit all-team searches", async () => {
    const f = fixture(); await f.service.list(context, { scope: "team_files" });
    expect(f.repo.listTeamRequests).toHaveBeenCalledWith({ kind: undefined, query: undefined });
  });
  it("surfaces incoming lookup errors rather than hiding addressed requests", async () => {
    const f = fixture(); f.repo.listTeamRequests.mockRejectedValueOnce(new Error("isolated incoming query unavailable"));
    await expect(f.service.list(context)).rejects.toThrow("isolated incoming query unavailable");
  });
  it("production incoming SQL matches only current signer email, excludes company and owner, and never selects snapshots/capabilities", async () => {
    const calls: { fields: any; where?: any; joins: any[] }[] = [];
    const select = vi.fn((fields?: any) => {
      const call = { fields, joins: [] } as typeof calls[number]; calls.push(call);
      const builder: any = { from: () => builder, innerJoin: (_: any, c: any) => { call.joins.push(c); return builder; }, leftJoin: () => builder, where: (w: any) => { call.where = w; return builder; }, orderBy: async () => [] };
      return builder;
    });
    mocks.getDb.mockResolvedValue({ select });
    await createAvowPrintService().list(context, { scope: "my_files", kind: "standalone", query: "literal%_" });
    expect(calls).toHaveLength(2);
    const dialect = new MySqlDialect(); const query = dialect.sqlToQuery(calls[1].where);
    expect(query.sql).toContain("not exists (select 1 from `avowprint_workspace_documents`");
    expect(query.sql).toContain("`avowprint_signing_requests`.`owner_user_id` <> ?");
    expect(query.sql).toContain("exists (select 1 from `avowprint_signing_recipients`");
    expect(query.sql).toContain("'$.role')) = 'signer'");
    expect(query.sql).toContain("lower(trim(json_unquote(json_extract(`avowprint_signing_recipients`.`signer`, '$.email')))) = ?");
    expect(query.params).toEqual([41, "staff@example.test", "standalone", ...Array(4).fill("%literal\\%\\_%")]);
    expect(query.sql).not.toContain("current_version_id"); expect(query.sql).not.toContain("token");
    for (const forbidden of [avowSigningRequests.snapshot, avowSigningRequests.completed, avowSigningRequests.audit, avowSigningRecipients.signer, avowSigningRecipients.tokenHash, avowSigningRecipients.tokenEncrypted]) expect(Object.values(calls[1].fields)).not.toContain(forbidden);
    expect(Object.keys(calls[1].fields).sort()).toEqual(["id", "documentId", "avowId", "title", "claimNumber", "kind", "ownerName", "status", "versionNumber", "createdAt", "expiresAt", "completedAt", "hasCompleted", "hasAudit"].sort());
  });
});
