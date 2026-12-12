import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/mysql2";
import { getDb } from "./db";
import { createAvowWorkspaceService } from "./avowWorkspaceService";
import { createAvowWorkspaceDashboardService } from "./avowWorkspaceDashboard";
import { avowWorkspaceRouter } from "./routers/avowWorkspace";
import { router } from "./_core/trpc";
import {
  COMPANY_AVOW_DASHBOARD_CATEGORIES,
  classifyCompanyAvowDashboardDocument,
  type CompanyAvowDashboardLatestRequest,
} from "../shared/avowWorkspaceDashboard";

vi.mock("./db", () => ({ getDb: vi.fn() }));
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
const asOf = 1_000;
const google = { id: 7, role: "user", avowGoogleVerified: true as const, name: "Synthetic reader" };
const context = () => ({ user: google, workspaceUser: google, req: { headers: {} }, res: { setHeader: vi.fn() } } as any);
const app = router({ avowWorkspace: avowWorkspaceRouter });
type Doc = { id: string; currentVersionId?: string | null; ownerUserId?: number; kind?: string; registered?: boolean; registryOwner?: number; deleted?: boolean; updatedAt?: number; title?: string; folderId?: string };
type Request = CompanyAvowDashboardLatestRequest & { id: string; documentId: string; createdAt: number; completedAt?: number };
const databases: import("node:sqlite").DatabaseSync[] = [];
const request = (documentId: string, status: Request["status"], extra: Partial<Request> = {}): Request => ({ id: `request-${documentId}`, documentId, versionId: `version-${documentId}`, status, createdAt: 100, expiresAt: 2_000, ...extra });

function fixture(docs: Doc[] = [], requests: Request[] = []) {
  // Real Drizzle compiles/decodes every query. Only its mysql2 transport uses an
  // isolated synthetic :memory: SQLite database. No DSN, network or customer rows.
  const sqlite = new DatabaseSync(":memory:");
  databases.push(sqlite);
  sqlite.function("json_unquote", value => value);
  sqlite.exec(`
    create table avowprint_documents (id text primary key, avow_id text, kind text, title text, claim_number text, revision integer, current_version_id text, owner_user_id integer, created_at integer, updated_at integer);
    create table avowprint_workspace_documents (document_id text primary key, owner_user_id integer, created_at integer);
    create table avowprint_workspace_document_privacy (document_id text primary key, owner_user_id integer, confidential integer, revision integer, updated_at integer);
    create table avowprint_events (id text primary key, document_id text, type text, occurred_at integer);
    create table avowprint_signing_requests (id text primary key, document_id text, version_id text, status text, created_at integer, expires_at integer, completed_at integer, snapshot text, completed text, audit text);
    create table avowprint_workspace_members (user_id integer primary key, claims_access integer, workspace_role text, active integer, profile_name text, title text, revision integer, created_at integer, updated_at integer);
    create table avowprint_workspace_folders (id text primary key, name text, owner_user_id integer, revision integer, created_at integer, updated_at integer);
    create table avowprint_workspace_file_folders (document_id text primary key, folder_id text);
    create table users (id integer primary key, name text);
    insert into users values (7, 'Synthetic reader'), (8, 'Other sender');
    insert into avowprint_workspace_members values (7, 0, 'member', 1, '', '', 1, 1, 1);
    insert into avowprint_workspace_folders values ('10000000-0000-4000-8000-000000000011', 'Synthetic folder', 8, 1, 1, 1);
  `);
  for (const doc of docs) {
    const owner = doc.ownerUserId ?? 8;
    sqlite.prepare("insert into avowprint_documents values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(doc.id, `AVOW-${doc.id}`, doc.kind ?? "standalone", doc.title ?? `Synthetic ${doc.id}`, null, 1, doc.currentVersionId ?? null, owner, 1, doc.updatedAt ?? 500);
    if (doc.registered !== false) sqlite.prepare("insert into avowprint_workspace_documents values (?, ?, ?)").run(doc.id, doc.registryOwner ?? owner, 1);
    if (doc.deleted) sqlite.prepare("insert into avowprint_events values (?, ?, ?, ?)").run(`deleted-${doc.id}`, doc.id, "draft_deleted", 2);
    if (doc.folderId) sqlite.prepare("insert into avowprint_workspace_file_folders values (?, ?)").run(doc.id, doc.folderId);
  }
  for (const row of requests) sqlite.prepare("insert into avowprint_signing_requests values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(row.id, row.documentId, row.versionId, row.status, row.createdAt, row.expiresAt, row.completedAt ?? null, JSON.stringify({ source: { number: 2 } }), row.status === "completed" ? "{}" : null, row.status === "completed" ? "{}" : null);
  const statements: { sql: string; params: unknown[] }[] = [];
  const client = {
    query: vi.fn(async (options: { sql: string; rowsAsArray?: boolean }, params: unknown[] = []) => {
      const sql = options.sql;
      statements.push({ sql, params });
      if (sql === "set transaction isolation level repeatable read") return [[], []];
      if (sql === "start transaction with consistent snapshot") { sqlite.exec("begin"); return [[], []]; }
      if (sql === "commit" || sql === "rollback") { sqlite.exec(sql); return [[], []]; }
      if (!sql.startsWith("select ")) throw new Error("Unexpected SQL: writes prohibited");
      const query = sqlite.prepare(sql);
      query.setReturnArrays(options.rowsAsArray === true);
      return [query.all(...params as any[]), []];
    }),
  };
  const db = drizzle({ client: client as any });
  vi.mocked(getDb).mockResolvedValue(db);
  const now = vi.fn(() => asOf);
  const service = createAvowWorkspaceService({ database: async () => db, now });
  const dashboard = createAvowWorkspaceDashboardService({ database: async () => db, now: () => asOf });
  return { sqlite, db, service, dashboard, statements, now, client };
}
beforeEach(() => { vi.clearAllMocks(); vi.spyOn(Date, "now").mockReturnValue(asOf); });
afterEach(() => { for (const db of databases.splice(0)) db.close(); vi.restoreAllMocks(); });

describe("exact Home category company files", () => {
  it("matches all four dashboard counts and the shared classifier across versions, ties, terminal states and expiry", async () => {
    const ids = ["draft", "preview", "awaiting", "completing", "completed", "declined", "voided", "expired", "new-version", "new-active", "tie", "old-active"];
    const docs = ids.map((id, index) => ({ id, currentVersionId: id === "draft" ? null : `version-${id}`, updatedAt: 900 - index }));
    const requests = [
      request("awaiting", "active", { expiresAt: asOf + 1 }),
      request("completing", "completing", { expiresAt: 0 }),
      request("completed", "completed", { expiresAt: 0 }),
      request("declined", "declined"), request("voided", "voided"),
      request("expired", "active", { expiresAt: asOf }),
      request("new-version", "completed", { versionId: "old-version" }),
      request("new-active", "completed", { id: "old-completion", versionId: "old-version", createdAt: 1, completedAt: 9_000 }),
      request("new-active", "active", { createdAt: 2 }),
      request("tie", "completed", { id: "request-a", createdAt: 5, versionId: "old-tie" }),
      request("tie", "declined", { id: "request-z", createdAt: 5 }),
      request("old-active", "active", { versionId: "old-version" }),
    ];
    const f = fixture(docs, requests);
    const overview = await f.dashboard.dashboard(context());
    const all = await f.service.files(context(), {});
    expect(all.map(row => row.id)).toEqual(ids);
    expect(all).toHaveLength(overview.stats.totalDocuments);
    for (const dashboardCategory of COMPANY_AVOW_DASHBOARD_CATEGORIES) {
      const expected = docs.filter(doc => {
        const latest = requests.filter(row => row.documentId === doc.id).sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))[0];
        return classifyCompanyAvowDashboardDocument(doc.currentVersionId, latest, asOf).category === dashboardCategory;
      });
      const result = await f.service.files(context(), { dashboardCategory });
      expect(result.map(row => row.id)).toEqual(expected.map(doc => doc.id));
      expect(result).toHaveLength(overview.stats[dashboardCategory]);
      expect(result.every(row => row.ownerUserId === 8 && !row.canDeleteDraft)).toBe(true);
      if (dashboardCategory === "drafts") {
        expect(result.find(row => row.id === "new-version")).toMatchObject({ dashboardStatus: "preview_ready", signing: { latestCompleted: { id: "request-new-version" } } });
      }
    }
    const historySelect = f.statements.find(row => row.sql.includes("json_unquote"))!;
    expect(historySelect.sql).toContain("order by `avowprint_signing_requests`.`created_at` desc, `avowprint_signing_requests`.`id` desc");
    expect(f.statements.map(row => row.sql).join("\n")).not.toMatch(/start transaction read only|\b(insert|update|delete|alter|drop)\b/i);
  });

  it("retains every matching older row beyond dashboard recent and conventional page sizes", async () => {
    const docs = Array.from({ length: 241 }, (_, index) => ({ id: `doc-${index}`, currentVersionId: index === 240 ? "version-doc-240" : null, updatedAt: 10_000 - index }));
    const f = fixture(docs, [request("doc-240", "declined")]);
    const result = await f.service.files(context(), { dashboardCategory: "attention" });
    expect(result.map(row => row.id)).toEqual(["doc-240"]);
    expect((await f.service.files(context(), { dashboardCategory: "drafts" }))).toHaveLength(240);
    expect(f.statements.filter(row => row.sql.startsWith("select ") && !row.sql.includes("workspace_members")).every(row => !row.sql.includes(" limit "))).toBe(true);
  });

  it("keeps persisted company registry, owner proof, standalone kind and deletion scope for every category", async () => {
    const docs: Doc[] = [
      { id: "company-mine", ownerUserId: 7 }, { id: "company-other", ownerUserId: 8 },
      { id: "legacy", registered: false }, { id: "mismatch", registryOwner: 7 },
      { id: "other-kind", kind: "total_loss" }, { id: "deleted", deleted: true },
    ];
    const f = fixture(docs);
    expect((await f.service.files(context(), {})).map(row => row.id).sort()).toEqual(["company-mine", "company-other"]);
    expect((await f.service.files(context(), { dashboardCategory: "drafts" })).map(row => row.id).sort()).toEqual(["company-mine", "company-other"]);
    for (const dashboardCategory of ["awaitingSignatures", "completed", "attention"] as const) expect(await f.service.files(context(), { dashboardCategory })).toEqual([]);
  });

  it("uses exactly one current timestamp and a supported repeatable-read snapshot; empty categories are true empty lists", async () => {
    const f = fixture([{ id: "draft" }]);
    const result = await f.service.files(context(), { dashboardCategory: "completed" });
    expect(result).toEqual([]);
    expect(f.now).toHaveBeenCalledOnce();
    const statements = f.statements.map(row => row.sql);
    expect(statements.filter(sql => sql === "set transaction isolation level repeatable read")).toHaveLength(1);
    expect(statements.filter(sql => sql === "start transaction with consistent snapshot")).toHaveLength(1);
    expect(statements.at(-1)).toBe("commit");
    const empty = fixture();
    expect(await empty.service.files(context(), { dashboardCategory: "attention" })).toEqual([]);
    expect(empty.statements.filter(row => row.sql.includes("json_unquote"))).toHaveLength(0);
  });

  it("composes explicit category searches/ownership/folders only when the caller chooses them", async () => {
    const folderId = "10000000-0000-4000-8000-000000000011";
    const f = fixture([{ id: "mine", title: "Needle", ownerUserId: 7, folderId }, { id: "other", title: "Needle", ownerUserId: 8, folderId }]);
    expect((await f.service.files(context(), { dashboardCategory: "drafts", mine: true, query: "Needle", folderId })).map(row => row.id)).toEqual(["mine"]);
    expect((await f.service.files(context(), { dashboardCategory: "drafts", folderId: null })).map(row => row.id)).toEqual([]);
  });

  it("never converts failed category reads to fake empty results", async () => {
    const f = fixture([{ id: "draft" }]);
    f.sqlite.exec("drop table avowprint_signing_requests");
    await expect(f.service.files(context(), { dashboardCategory: "drafts" })).rejects.toThrow();
    expect(f.statements.at(-1)?.sql).toBe("rollback");
  });
});

describe("existing company files API category validation and authorization", () => {
  it.each(COMPANY_AVOW_DASHBOARD_CATEGORIES)("accepts bounded exact category %s without changing company session/no-store policy", async dashboardCategory => {
    const f = fixture([{ id: "draft" }]);
    const ctx = context();
    const result = await app.createCaller(ctx).avowWorkspace.files({ dashboardCategory });
    expect(result).toHaveLength(dashboardCategory === "drafts" ? 1 : 0);
    expect(ctx.res.setHeader).toHaveBeenCalledWith("Cache-Control", "private, no-store");
    expect(f.statements.some(row => row.sql === "start transaction with consistent snapshot")).toBe(true);
  });

  it.each(["all", "Pending", "preview_ready", "declined", "drafts OR 1=1", 7, null])("rejects invalid category %j before file reads", async dashboardCategory => {
    const f = fixture();
    await expect(app.createCaller(context()).avowWorkspace.files({ dashboardCategory } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(f.statements.every(row => row.sql.includes("workspace_members"))).toBe(true);
  });

  it.each([null, { id: 7, role: "admin" }])("does not let a category supply missing Google company proof: %j", async workspaceUser => {
    const f = fixture([{ id: "private-company" }]);
    const ctx = { ...context(), workspaceUser, user: { id: 7, role: "admin" } };
    await expect(app.createCaller(ctx).avowWorkspace.files({ dashboardCategory: "drafts" })).rejects.toMatchObject({ code: workspaceUser ? "FORBIDDEN" : "UNAUTHORIZED" });
    expect(f.statements).toHaveLength(0);
  });

  it("rejects arbitrary scope/owner parameters instead of trusting category navigation", async () => {
    const f = fixture();
    await expect(app.createCaller(context()).avowWorkspace.files({ dashboardCategory: "drafts", ownerUserId: 8, workspace: true } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(f.statements.every(row => row.sql.includes("workspace_members"))).toBe(true);
  });
});
