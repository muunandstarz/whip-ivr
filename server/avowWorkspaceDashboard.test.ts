import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { TRPCError } from "@trpc/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SQL } from "drizzle-orm";
import { MySqlDialect, QueryBuilder } from "drizzle-orm/mysql-core";
import { drizzle } from "drizzle-orm/mysql2";
import { getDb } from "./db";
import { publicProcedure, router } from "./_core/trpc";
import {
  avowWorkspaceDashboardProcedure,
  createAvowWorkspaceDashboardService,
} from "./avowWorkspaceDashboard";
import {
  classifyCompanyAvowDashboardDocument,
  COMPANY_AVOW_DASHBOARD_RECENT_LIMIT,
  type CompanyAvowDashboardLatestRequest,
} from "../shared/avowWorkspaceDashboard";

vi.mock("./db", () => ({ getDb: vi.fn() }));
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
const asOf = 1_000;
const google = { id: 7, role: "user", avowGoogleVerified: true as const, name: "Company reader" };
const app = router({ avowWorkspace: router({ dashboard: avowWorkspaceDashboardProcedure }), claimsProbe: publicProcedure.query(() => true) });
function context(workspaceUser: unknown = google, user: unknown = null, headers = {}) {
  return {
    user, workspaceUser, userClaims: user,
    resolveClaimsUser: vi.fn().mockRejectedValue(new Error("Claims resolution prohibited")),
    readClaimsUser: vi.fn().mockRejectedValue(new Error("Claims read prohibited")),
    req: { headers }, res: { setHeader: vi.fn() },
  } as any;
}

type Doc = { id: string; currentVersionId?: string | null; ownerUserId?: number; updatedAt?: number; kind?: string; registered?: boolean; registryOwner?: number; deleted?: boolean; title?: string; confidential?: boolean; privacyOwner?: number };
type Request = CompanyAvowDashboardLatestRequest & { id: string; documentId: string; createdAt: number; completedAt?: number };
const databases: import("node:sqlite").DatabaseSync[] = [];
function fixture(docs: Doc[] = [], requests: Request[] = []) {
  // An entirely synthetic in-memory database executes the actual generated SELECT
  // SQL. It is not a customer database, a schema migration, or a network connection.
  const sqlite = new DatabaseSync(":memory:"); databases.push(sqlite);
  sqlite.exec(`
    create table avowprint_documents (id text primary key, title text not null, owner_user_id integer not null, kind text not null, current_version_id text, updated_at integer not null);
    create table avowprint_workspace_documents (document_id text primary key, owner_user_id integer not null, created_at integer not null);
    create table avowprint_workspace_document_privacy (document_id text primary key, owner_user_id integer not null, confidential integer not null, revision integer not null, updated_at integer not null);
    create table avowprint_events (id text primary key, document_id text not null, type text not null, occurred_at integer not null);
    create table avowprint_signing_requests (id text primary key, document_id text not null, version_id text not null, status text not null, created_at integer not null, expires_at integer not null, completed_at integer);
    create table avowprint_workspace_members (user_id integer primary key, claims_access integer not null, workspace_role text not null, active integer not null, profile_name text not null, title text not null, revision integer not null, created_at integer not null, updated_at integer not null);
    create table users (id integer primary key, name text);
    insert into users values (7, 'Synthetic reader'), (8, 'Other company sender'), (9, '');
    insert into avowprint_workspace_members values (7, 1, 'admin', 1, 'Display profile', '', 1, 1, 1);
  `);
  for (const doc of docs) {
    const owner = doc.ownerUserId ?? 8;
    sqlite.prepare("insert into avowprint_documents values (?, ?, ?, ?, ?, ?)").run(doc.id, doc.title ?? `Synthetic ${doc.id}`, owner, doc.kind ?? "standalone", doc.currentVersionId ?? null, doc.updatedAt ?? 500);
    if (doc.registered !== false) sqlite.prepare("insert into avowprint_workspace_documents values (?, ?, ?)").run(doc.id, doc.registryOwner ?? owner, 1);
    if (doc.confidential !== undefined) sqlite.prepare("insert into avowprint_workspace_document_privacy values (?, ?, ?, 1, 1)").run(doc.id, doc.privacyOwner ?? owner, Number(doc.confidential));
    if (doc.deleted) sqlite.prepare("insert into avowprint_events values (?, ?, ?, ?)").run(`tombstone-${doc.id}`, doc.id, "draft_deleted", 2);
  }
  for (const request of requests) sqlite.prepare("insert into avowprint_signing_requests values (?, ?, ?, ?, ?, ?, ?)").run(request.id, request.documentId, request.versionId, request.status, request.createdAt, request.expiresAt, request.completedAt ?? null);
  const dialect = new MySqlDialect();
  const reads: { sql: string; params: unknown[]; fields: string[] }[] = [];
  const tx = {
    select: vi.fn((fields?: any) => ({
      from(table: any) {
        const builder = new QueryBuilder().select(fields).from(table);
        const proxy: any = new Proxy(builder, {
          get(target: any, key) {
            if (key === "then") return (resolve: any, reject: any) => {
              const compiled = dialect.sqlToQuery(target.getSQL());
              const selected = target.config.fields;
              reads.push({ ...compiled, fields: Object.keys(selected) });
              try {
                const statement = sqlite.prepare(compiled.sql);
                statement.setReturnArrays(true);
                const result = statement.all(...compiled.params as any[]).map(row => {
                  const values = row as unknown as unknown[];
                  return Object.fromEntries(Object.entries(selected).map(([name, field]: [string, any], i) => {
                    const decoder = field instanceof SQL.Aliased ? (field.sql as any).decoder : field instanceof SQL ? (field as any).decoder : field;
                    const value = values[i];
                    return [name, value === null ? null : typeof decoder?.mapFromDriverValue === "function" ? decoder.mapFromDriverValue(value) : value];
                  }));
                });
                return Promise.resolve(result).then(resolve, reject);
              } catch (error) { return Promise.reject(error).then(resolve, reject); }
            };
            const method = target[key];
            return typeof method === "function" ? (...args: any[]) => { const result = method.apply(target, args); return result === target ? proxy : result; } : method;
          },
        });
        return proxy;
      },
    })),
    insert: vi.fn(() => { throw new Error("Writes prohibited"); }),
    update: vi.fn(() => { throw new Error("Writes prohibited"); }),
    delete: vi.fn(() => { throw new Error("Writes prohibited"); }),
    execute: vi.fn(() => { throw new Error("Raw execution prohibited"); }),
  };
  const db = { ...tx, transaction: vi.fn(async (fn: any, _options: any) => fn(tx)) };
  vi.mocked(getDb).mockResolvedValue(db as any);
  const service = createAvowWorkspaceDashboardService({ now: () => asOf });
  return { db, tx, reads, service, sqlite };
}
function driverFixture(docs: Doc[] = [], requests: Request[] = [], fail?: (statement: string) => boolean) {
  const f = fixture(docs, requests);
  const statements: string[] = [];
  // Real Drizzle MySql2Session constructs and executes all transaction/query SQL.
  // Only its mysql2 transport is synthetic: no network, DSN, customer data or writes.
  const client = {
    query: vi.fn(async (options: { sql: string; rowsAsArray?: boolean }, params: unknown[] = []) => {
      const statement = options.sql;
      statements.push(statement);
      if (fail?.(statement)) throw new Error("Failed query: synthetic private SQL params: private-value");
      if (statement === "set transaction isolation level repeatable read") return [[], []];
      if (statement === "start transaction read only") {
        throw Object.assign(new Error("TiDB unsupported transaction mode"), { code: "ER_NOT_SUPPORTED_YET", errno: 1235, sqlState: "42000" });
      }
      if (statement === "start transaction with consistent snapshot") {
        f.sqlite.exec("begin"); return [[], []];
      }
      if (statement === "commit" || statement === "rollback") {
        f.sqlite.exec(statement); return [[], []];
      }
      if (!statement.startsWith("select ")) throw new Error("Unexpected SQL or write prohibited");
      // Confirmed on the shared TiDB via direct, SELECT-only mysql2 probes:
      // errno 1105 / HY000: "ON condition doesn't support subqueries yet".
      // SQLite accepts the old query, so keep this dialect restriction explicit.
      if (/left join `avowprint_signing_requests` on `avowprint_signing_requests`\.`id` = \(\s*select/i.test(statement)) {
        throw Object.assign(new Error("ON condition doesn't support subqueries yet"), { code: "ER_UNKNOWN_ERROR", errno: 1105, sqlState: "HY000" });
      }
      const query = f.sqlite.prepare(statement);
      query.setReturnArrays(options.rowsAsArray === true);
      return [query.all(...params as any[]), []];
    }),
  };
  const db = drizzle({ client: client as any });
  vi.mocked(getDb).mockResolvedValue(db);
  const service = createAvowWorkspaceDashboardService({ now: () => asOf });
  return { ...f, client, db, service, statements };
}
const request = (documentId: string, status: Request["status"], extra: Partial<Request> = {}): Request => ({ id: `request-${documentId}`, documentId, versionId: `version-${documentId}`, status, createdAt: 100, expiresAt: 2_000, ...extra });
beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers(); vi.setSystemTime(asOf); });
afterEach(() => { for (const db of databases.splice(0)) db.close(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("installed MySQL2 driver transaction SQL and unavailable-data boundary", () => {
  const genericError = { code: "INTERNAL_SERVER_ERROR", message: "Company dashboard data is unavailable. Please try again.", cause: undefined };

  it("reproduces the old unsupported TiDB statement through real Drizzle, not an options mock", async () => {
    const f = driverFixture();
    const callback = vi.fn();
    await expect(f.db.transaction(callback, { isolationLevel: "repeatable read", accessMode: "read only" }))
      .rejects.toMatchObject({ cause: { code: "ER_NOT_SUPPORTED_YET", errno: 1235, sqlState: "42000" } });
    expect(f.statements).toEqual(["set transaction isolation level repeatable read", "start transaction read only"]);
    expect(callback).not.toHaveBeenCalled();
  });

  it("executes company metadata with real Drizzle under one supported repeatable-read snapshot", async () => {
    const f = driverFixture([
      { id: "company-other-owner", ownerUserId: 8 },
      { id: "legacy", registered: false },
      { id: "registry-mismatch", registryOwner: 7 },
      { id: "deleted", deleted: true },
    ]);
    const ctx = context();
    const result = await app.createCaller(ctx).avowWorkspace.dashboard();
    expect(result.stats).toEqual({ totalDocuments: 1, drafts: 1, awaitingSignatures: 0, completed: 0, attention: 0 });
    expect(result.recentDocuments.map(row => row.id)).toEqual(["company-other-owner"]);
    expect(f.statements.slice(0, 2).every(statement => statement.includes("avowprint_workspace_members"))).toBe(true);
    expect(f.statements.slice(2, 4)).toEqual(["set transaction isolation level repeatable read", "start transaction with consistent snapshot"]);
    expect(f.statements.slice(4, -1)).toHaveLength(2);
    expect(f.statements.slice(4, -1).every(statement => statement.startsWith("select "))).toBe(true);
    expect(f.statements.at(-1)).toBe("commit");
    expect(f.statements.join("\n")).not.toMatch(/read only|read committed|\b(insert|update|delete|alter|drop)\b/i);
    expect(ctx.res.setHeader).toHaveBeenCalledWith("Cache-Control", "private, no-store");
    expect(ctx.resolveClaimsUser).not.toHaveBeenCalled(); expect(ctx.readClaimsUser).not.toHaveBeenCalled();
  });

  it("avoids TiDB's unsupported JOIN ON subquery while selecting the canonical latest request across versions and timestamp ties", async () => {
    const f = driverFixture([
      { id: "no-request" },
      { id: "new-version", currentVersionId: "version-new-version" },
      { id: "tie", currentVersionId: "version-tie" },
      { id: "new-active", currentVersionId: "version-new-active" },
      { id: "legacy", registered: false },
      { id: "registry-mismatch", registryOwner: 7 },
      { id: "deleted", deleted: true },
    ], [
      request("new-version", "completed", { versionId: "old-version" }),
      request("tie", "completed", { id: "request-a", createdAt: 5 }),
      request("tie", "declined", { id: "request-z", createdAt: 5 }),
      request("new-active", "completed", { id: "older-completion", versionId: "old-version", createdAt: 1 }),
      request("new-active", "active", { createdAt: 2 }),
    ]);
    const result = await f.service.dashboard(context());
    expect(result.stats).toEqual({ totalDocuments: 4, drafts: 2, awaitingSignatures: 1, completed: 0, attention: 1 });
    expect(Object.fromEntries(result.recentDocuments.map(row => [row.id, row.status]))).toEqual({
      "no-request": "draft", "new-version": "preview_ready", tie: "declined", "new-active": "awaiting_signatures",
    });
    const data = f.statements.filter(statement => statement.startsWith("select ") && !statement.includes("avowprint_workspace_members"));
    expect(data).toHaveLength(2);
    for (const statement of data) {
      expect(statement).toContain("left join `avowprint_signing_requests` on `avowprint_signing_requests`.`document_id` = `avowprint_documents`.`id`");
      expect(statement).toContain("not exists (select 1 from `avowprint_signing_requests` as `dashboard_latest_request`");
      expect(statement).toContain("`dashboard_latest_request`.`created_at` > `avowprint_signing_requests`.`created_at`");
      expect(statement).toContain("`dashboard_latest_request`.`created_at` = `avowprint_signing_requests`.`created_at` and `dashboard_latest_request`.`id` > `avowprint_signing_requests`.`id`");
      expect(statement).not.toMatch(/on `avowprint_signing_requests`\.`id` = \(\s*select/i);
    }
    expect(f.statements.at(-1)).toBe("commit");
  });

  it.each([
    "set transaction isolation level repeatable read",
    "start transaction with consistent snapshot",
    "select count(*)",
    "select `dashboard_recent`",
    "commit",
  ])("sanitizes %s failure with no fake dashboard or weaker-isolation retry", async failure => {
    const f = driverFixture([{ id: "private-document" }], [], statement => statement.startsWith(failure));
    await expect(f.service.dashboard(context())).rejects.toMatchObject(genericError);
    expect(f.statements.filter(statement => statement.startsWith(failure))).toHaveLength(1);
    expect(f.statements.filter(statement => statement === "start transaction with consistent snapshot").length).toBeLessThanOrEqual(1);
    expect(f.statements.join("\n")).not.toMatch(/read committed|read uncommitted|start transaction read only/);
    if (failure.startsWith("select ") || failure === "commit") expect(f.statements.at(-1)).toBe("rollback");
    else expect(f.statements.every(statement => !statement.startsWith("select ") || statement.includes("avowprint_workspace_members"))).toBe(true);
  });

  it("sanitizes inherited admission SELECT errors before the service executes", async () => {
    const f = driverFixture([], [], statement => statement.includes("avowprint_workspace_members"));
    const ctx = context();
    await expect(app.createCaller(ctx).avowWorkspace.dashboard()).rejects.toMatchObject(genericError);
    expect(f.statements).toHaveLength(1);
    expect(f.statements[0]).toContain("avowprint_workspace_members");
    expect(ctx.resolveClaimsUser).not.toHaveBeenCalled(); expect(ctx.readClaimsUser).not.toHaveBeenCalled();
  });

  it.each(["UNAUTHORIZED", "FORBIDDEN"] as const)("preserves pre-query %s admission errors without acquiring the data database", async code => {
    const error = new TRPCError({ code, message: "Synthetic permission denial" });
    const database = vi.fn();
    const service = createAvowWorkspaceDashboardService({ access: async () => { throw error; }, database });
    await expect(service.dashboard(context())).rejects.toBe(error);
    expect(database).not.toHaveBeenCalled();
  });

  it("sanitizes service admission storage failure without acquiring the data database", async () => {
    const database = vi.fn();
    const service = createAvowWorkspaceDashboardService({ access: async () => { throw new Error("Failed query: private SQL params: private-value"); }, database });
    await expect(service.dashboard(context())).rejects.toMatchObject(genericError);
    expect(database).not.toHaveBeenCalled();
  });

  it.each([null, new Error("Connection unavailable: synthetic secret DSN")])("sanitizes unavailable data database %s", async outcome => {
    const service = createAvowWorkspaceDashboardService({
      access: async () => ({ workspace: true, workspaceAdmin: false, claimsDesk: false, companyOwner: false }),
      database: async () => { if (outcome instanceof Error) throw outcome; return outcome as any; },
    });
    await expect(service.dashboard(context())).rejects.toMatchObject(genericError);
  });
});

describe("shared mutually exclusive company dashboard definitions", () => {
  it.each([
    [null, null, "drafts", "draft"],
    ["new", null, "drafts", "preview_ready"],
    ["new", { versionId: "old", status: "completed", expiresAt: 2_000 }, "drafts", "preview_ready"],
    ["new", { versionId: "old", status: "active", expiresAt: 2_000 }, "drafts", "preview_ready"],
    ["new", { versionId: "new", status: "active", expiresAt: asOf + 1 }, "awaitingSignatures", "awaiting_signatures"],
    ["new", { versionId: "new", status: "active", expiresAt: asOf }, "attention", "expired"],
    ["new", { versionId: "new", status: "active", expiresAt: asOf - 1 }, "attention", "expired"],
    ["new", { versionId: "new", status: "completing", expiresAt: 0 }, "awaitingSignatures", "completing"],
    ["new", { versionId: "new", status: "completed", expiresAt: 0 }, "completed", "completed"],
    ["new", { versionId: "new", status: "declined", expiresAt: 2_000 }, "attention", "declined"],
    ["new", { versionId: "new", status: "voided", expiresAt: 2_000 }, "attention", "voided"],
  ] as const)("classifies current=%s latest=%j once", (current, latest, category, status) => {
    expect(classifyCompanyAvowDashboardDocument(current, latest, asOf)).toEqual({ category, status });
  });
});

describe("bounded SELECT-only native company dashboard", () => {
  it("excludes others' confidential files from aggregates and BEFORE recent LIMIT, even for the workspace administrator", async () => {
    const visible = Array.from({ length: 10 }, (_, i) => ({ id: `public-${i}`, updatedAt: i, confidential: i === 0 ? false : undefined }));
    const hidden = Array.from({ length: 12 }, (_, i) => ({ id: `hidden-${i}`, title: `Secret title ${i}`, updatedAt: 900 + i, confidential: true, currentVersionId: `version-hidden-${i}` }));
    const f = driverFixture([...visible, ...hidden, { id: "own-private", ownerUserId: 7, confidential: true, updatedAt: 500 }], hidden.map(doc => request(doc.id, "completed")));
    const result = await app.createCaller(context()).avowWorkspace.dashboard();
    expect(result.stats).toEqual({ totalDocuments: 11, drafts: 11, awaitingSignatures: 0, completed: 0, attention: 0 });
    expect(result.recentDocuments).toHaveLength(8);
    expect(result.recentDocuments.map(row => row.id)).toEqual(["own-private", "public-9", "public-8", "public-7", "public-6", "public-5", "public-4", "public-3"]);
    expect(JSON.stringify(result)).not.toMatch(/hidden|Secret title/);
    for (const statement of f.statements.filter(sql => sql.startsWith("select ") && !sql.includes("workspace_members"))) {
      expect(statement).toContain("avowprint_workspace_document_privacy");
      expect(statement).toContain("`avowprint_documents`.`owner_user_id` = ?");
      expect(statement).toMatch(/confidential` = true/);
    }
  });

  it("rejects inconsistent privacy ownership and fails closed when the privacy table cannot be read", async () => {
    const f = fixture([{ id: "forged-public", confidential: false, privacyOwner: 7 }, { id: "mine-forged", ownerUserId: 7, confidential: true, privacyOwner: 8 }]);
    expect((await f.service.dashboard(context())).stats.totalDocuments).toBe(0);
    f.sqlite.exec("drop table avowprint_workspace_document_privacy");
    await expect(f.service.dashboard(context())).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR", message: "Company dashboard data is unavailable. Please try again." });
  });

  it("uses the inherited company namespace policy, with a real zero only for an empty successful aggregate", async () => {
    const f = fixture(); const ctx = context();
    const result = await app.createCaller(ctx).avowWorkspace.dashboard();
    expect(result).toEqual({ asOf, stats: { totalDocuments: 0, drafts: 0, awaitingSignatures: 0, completed: 0, attention: 0 }, recentDocuments: [] });
    expect(ctx.res.setHeader).toHaveBeenCalledWith("Cache-Control", "private, no-store");
    expect(f.reads).toHaveLength(4); // two admission metadata reads, two bounded data SELECTs
    expect(f.db.transaction).toHaveBeenCalledTimes(1);
    expect(f.db.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "repeatable read", withConsistentSnapshot: true });
    expect(ctx.resolveClaimsUser).not.toHaveBeenCalled(); expect(ctx.readClaimsUser).not.toHaveBeenCalled();
    expect(f.tx.insert).not.toHaveBeenCalled(); expect(f.tx.update).not.toHaveBeenCalled(); expect(f.tx.delete).not.toHaveBeenCalled(); expect(f.tx.execute).not.toHaveBeenCalled();
  });

  it("finishes native company admission before obtaining the data database, then sets repeatable-read snapshot options before either data SELECT", async () => {
    const f = fixture([{ id: "pending", currentVersionId: "version-pending" }], [request("pending", "active", { expiresAt: asOf })]);
    const order: string[] = [];
    const access = vi.fn(async actor => { expect(actor).toEqual(google); order.push("access"); return { workspace: true, workspaceAdmin: false, claimsDesk: false, companyOwner: false }; });
    const database = vi.fn(async () => { order.push("database"); return f.db as any; });
    const now = vi.fn(() => asOf);
    f.db.transaction.mockImplementationOnce(async (fn, options) => {
      expect(options).toEqual({ isolationLevel: "repeatable read", withConsistentSnapshot: true });
      expect(f.reads).toHaveLength(0); order.push("repeatable-read-snapshot"); return fn(f.tx);
    });
    const service = createAvowWorkspaceDashboardService({ access, database, now });
    const result = await service.dashboard(context());
    expect(order).toEqual(["access", "database", "repeatable-read-snapshot"]);
    expect(now).toHaveBeenCalledTimes(1); expect(result.asOf).toBe(asOf);
    expect(result.stats.attention).toBe(1); expect(result.recentDocuments[0].status).toBe("expired");
    expect(f.reads).toHaveLength(2);
    expect(f.reads.every(read => read.params.includes(asOf))).toBe(true);
    const denied = new TRPCError({ code: "FORBIDDEN", message: "Synthetic denied admission" });
    access.mockRejectedValueOnce(denied);
    database.mockClear(); f.db.transaction.mockClear();
    await expect(service.dashboard(context())).rejects.toBe(denied);
    expect(database).not.toHaveBeenCalled(); expect(f.db.transaction).not.toHaveBeenCalled();
  });

  it("rejects missing aggregate evidence instead of filling unknown counts with zeros", async () => {
    const f = fixture();
    const originalSelect = f.tx.select.getMockImplementation()!;
    f.tx.select.mockImplementationOnce(originalSelect).mockImplementationOnce(() => ({ from: () => [] }) as any);
    const service = createAvowWorkspaceDashboardService({ database: async () => f.db as any, access: async () => ({ workspace: true, workspaceAdmin: false, claimsDesk: false, companyOwner: false }), now: () => asOf });
    await expect(service.dashboard(context())).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
    expect(f.tx.select).toHaveBeenCalledTimes(2);
  });

  it.each([
    [null, null, "UNAUTHORIZED"],
    [null, { id: 7, role: "admin" }, "UNAUTHORIZED"],
    [{ id: 7, role: "admin" }, null, "FORBIDDEN"],
    [{ ...google, isCron: true }, null, "FORBIDDEN"],
    [{ ...google, id: 0 }, null, "FORBIDDEN"],
  ])("rejects absent/legacy/unproven/invalid Google identities before any storage read %j", async (workspace, claims, code) => {
    const f = fixture(); const ctx = context(workspace, claims);
    await expect(app.createCaller(ctx).avowWorkspace.dashboard()).rejects.toMatchObject({ code });
    expect(getDb).not.toHaveBeenCalled(); expect(f.reads).toHaveLength(0); expect(f.db.transaction).not.toHaveBeenCalled();
    expect(ctx.resolveClaimsUser).not.toHaveBeenCalled(); expect(ctx.readClaimsUser).not.toHaveBeenCalled();
  });

  it.each([
    [{ ...google, impersonating: true }, {}],
    [{ ...google, isImpersonating: true }, {}],
    [google, { "x-impersonate-handler-id": "8" }],
    [google, { cookie: "whip_handler_preview=1" }],
    [{ ...google, role: "admin", handlerProfileId: 8 }, {}],
  ])("blocks Handler View before document data reads %j", async (user, headers) => {
    const f = fixture();
    await expect(app.createCaller(context(user, null, headers)).avowWorkspace.dashboard()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(f.reads.every(read => read.sql.includes("avowprint_workspace_members"))).toBe(true);
    expect(f.db.transaction).not.toHaveBeenCalled();
  });

  it("direct service calls cannot borrow the Claims principal or a client workspace flag", async () => {
    const f = fixture();
    await expect(f.service.dashboard({ user: { id: 7, role: "admin", avowGoogleVerified: true }, workspace: true })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(f.service.dashboard({ user: google, workspaceUser: { id: 7, role: "admin" } })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(getDb).not.toHaveBeenCalled(); expect(f.db.transaction).not.toHaveBeenCalled();
  });

  it("shares all registered company owners while excluding legacy, wrong-owner registry, wrong-kind and tombstones", async () => {
    const f = fixture([
      { id: "company-other-owner", ownerUserId: 8 }, { id: "company-mine", ownerUserId: 7 },
      { id: "company-unknown-owner", ownerUserId: 999 }, { id: "company-empty-name", ownerUserId: 9 },
      { id: "legacy", registered: false }, { id: "deleted", deleted: true },
      { id: "registry-mismatch", registryOwner: 7 }, { id: "legacy-kind", kind: "total_loss" },
    ]);
    const result = await f.service.dashboard(context());
    expect(result.stats).toEqual({ totalDocuments: 4, drafts: 4, awaitingSignatures: 0, completed: 0, attention: 0 });
    expect(result.recentDocuments.map(row => row.id)).toEqual(["company-unknown-owner", "company-other-owner", "company-mine", "company-empty-name"]);
    expect(result.recentDocuments.map(row => row.ownerName)).toEqual(["Member", "Other company sender", "Synthetic reader", "Member"]);
    const data = f.reads.filter(read => !read.sql.includes("avowprint_workspace_members"));
    expect(data).toHaveLength(2);
    for (const read of data) {
      expect(read.sql).toContain("inner join `avowprint_workspace_documents`");
      expect(read.sql).toContain("`avowprint_workspace_documents`.`owner_user_id` = `avowprint_documents`.`owner_user_id`");
      expect(read.sql).toContain("not exists (select 1 from `avowprint_events`");
      expect(read.params).toContain("draft_deleted"); expect(read.params).toContain("standalone");
      expect(read.sql).not.toContain("`draft`"); expect(read.sql).not.toMatch(/snapshot|audit|storage_key|token|signature|recipients|submissions|claim_number/i);
    }
  });

  it("uses canonical latest request across versions, never double counts historical completion, and agrees with shared definitions", async () => {
    const ids = ["draft", "preview", "awaiting", "completing", "completed", "declined", "voided", "expired", "new-version", "new-active", "tie"];
    const docs: Doc[] = ids.map((id, i) => ({ id, currentVersionId: id === "draft" ? null : `version-${id}`, updatedAt: 900 - i }));
    const requests: Request[] = [
      request("awaiting", "active"), request("completing", "completing", { expiresAt: 0 }), request("completed", "completed", { expiresAt: 0 }),
      request("declined", "declined"), request("voided", "voided"), request("expired", "active", { expiresAt: asOf }),
      request("new-version", "completed", { versionId: "old-version", completedAt: 99 }),
      request("new-active", "completed", { id: "older-completion", versionId: "old-version", createdAt: 1, completedAt: 10_000 }),
      request("new-active", "active", { createdAt: 2 }),
      request("tie", "completed", { id: "request-a", versionId: "old-tie", createdAt: 5 }),
      request("tie", "declined", { id: "request-z", createdAt: 5 }),
    ];
    const f = fixture(docs, requests); const result = await f.service.dashboard(context());
    expect(result.stats).toEqual({ totalDocuments: 11, drafts: 3, awaitingSignatures: 3, completed: 1, attention: 4 });
    expect(result.recentDocuments).toHaveLength(8);
    expect(result.recentDocuments.map(row => row.status)).toEqual(["draft", "preview_ready", "awaiting_signatures", "completing", "completed", "declined", "voided", "expired"]);
    const expected = { totalDocuments: docs.length, drafts: 0, awaitingSignatures: 0, completed: 0, attention: 0 };
    for (const doc of docs) {
      const history = requests.filter(row => row.documentId === doc.id).sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
      expected[classifyCompanyAvowDashboardDocument(doc.currentVersionId ?? null, history[0], asOf).category]++;
    }
    expect(result.stats).toEqual(expected);
    expect(f.reads.find(read => read.fields.includes("totalDocuments"))?.sql).toContain("`dashboard_latest_request`.`created_at` = `avowprint_signing_requests`.`created_at` and `dashboard_latest_request`.`id` > `avowprint_signing_requests`.`id`");
  });

  it.each([1, 8, 101, 1_000])("keeps constant data query count and uncapped totals for %i documents", async size => {
    const docs = Array.from({ length: size }, (_, i) => ({ id: `doc-${String(i).padStart(5, "0")}`, updatedAt: 900 }));
    const f = fixture(docs); const result = await f.service.dashboard(context());
    expect(result.stats.totalDocuments).toBe(size); expect(result.stats.drafts).toBe(size);
    expect(result.recentDocuments).toHaveLength(Math.min(size, COMPANY_AVOW_DASHBOARD_RECENT_LIMIT));
    expect(result.recentDocuments.map(row => row.id)).toEqual(docs.map(doc => doc.id).reverse().slice(0, 8));
    expect(f.reads).toHaveLength(3); // one admission metadata SELECT, aggregate, recent
    const aggregate = f.reads.find(read => read.fields.includes("totalDocuments"))!;
    expect(aggregate.sql).not.toMatch(/limit \?/); expect(aggregate.params).not.toContain(8);
    const recent = f.reads.find(read => read.fields.includes("ownerName"))!;
    expect(recent.sql).toMatch(/limit \?/); expect(recent.params).toContain(8);
    expect(recent.fields).toEqual(["id", "title", "status", "updatedAt", "ownerName"]);
  });

  it("parameterizes status, expiry, deletion markers and the fixed limit, returning only lightweight metadata", async () => {
    const maliciousTitle = "' ); drop table users; --";
    const f = fixture([{ id: "safe-id", title: maliciousTitle }]);
    const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Network prohibited"));
    const result = await f.service.dashboard(context());
    expect(result.recentDocuments[0].title).toBe(maliciousTitle);
    expect(Object.keys(result)).toEqual(["asOf", "stats", "recentDocuments"]);
    expect(Object.keys(result.recentDocuments[0])).toEqual(["id", "title", "status", "updatedAt", "ownerName"]);
    for (const read of f.reads) {
      expect(read.sql).toMatch(/^select /i); expect(read.sql).not.toMatch(/\b(insert|update|delete|drop|alter)\b/i);
      expect(read.sql).not.toContain(maliciousTitle);
      expect((read.sql.match(/\?/g) ?? []).length).toBe(read.params.length);
    }
    const aggregate = f.reads.find(read => read.fields.includes("totalDocuments"))!;
    expect(aggregate.sql).not.toContain("draft_deleted"); expect(aggregate.sql).not.toContain("awaiting_signatures");
    expect(aggregate.params).toEqual(expect.arrayContaining([asOf, "active", "completed", "draft_deleted", "standalone"]));
    expect(network).not.toHaveBeenCalled(); expect(f.tx.insert).not.toHaveBeenCalled(); expect(f.tx.update).not.toHaveBeenCalled(); expect(f.tx.delete).not.toHaveBeenCalled();
  });

  it.each([{ limit: 100 }, { mine: true }, { actorId: 7 }, { query: "anything" }, { workspace: true }, { from: 0 }])("rejects unbounded/client scope/filter input %j before document reads", async input => {
    const f = fixture();
    await expect(app.createCaller(context()).avowWorkspace.dashboard(input as never)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(f.db.transaction).not.toHaveBeenCalled();
    expect(f.reads.every(read => read.sql.includes("avowprint_workspace_members"))).toBe(true);
  });

  it("storage and query failures remain errors, never fabricated zero dashboards", async () => {
    vi.mocked(getDb).mockResolvedValue(null);
    await expect(app.createCaller(context()).avowWorkspace.dashboard()).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR", message: "Company dashboard data is unavailable. Please try again.", cause: undefined });
    const f = fixture([{ id: "unavailable" }]); f.sqlite.exec("drop table avowprint_events");
    await expect(f.service.dashboard(context())).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR", message: "Company dashboard data is unavailable. Please try again.", cause: undefined });
    expect(f.reads.filter(read => read.fields.includes("ownerName"))).toHaveLength(0);
    f.db.transaction.mockRejectedValueOnce(new Error("Synthetic storage failure"));
    await expect(app.createCaller(context()).avowWorkspace.dashboard()).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR", message: "Company dashboard data is unavailable. Please try again.", cause: undefined });
  });

  it("registers exactly the new query in the root without changing the existing native workspace router", () => {
    const source = readFileSync(new URL("./routers.ts", import.meta.url), "utf8");
    expect(source).toContain('import { avowWorkspaceDashboardProcedure } from "./avowWorkspaceDashboard";');
    expect(source).toContain("avowWorkspace: router({ ...avowWorkspaceRouter._def.record, dashboard: avowWorkspaceDashboardProcedure })");
    expect(avowWorkspaceDashboardProcedure._def.type).toBe("query");
  });
});
