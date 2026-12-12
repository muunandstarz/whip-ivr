import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/mysql2";
import { alias } from "drizzle-orm/mysql-core";
import { getDb } from "./db";
import { avowDocuments } from "../drizzle/avowprintSchema";
import { avowWorkspaceDocuments } from "../drizzle/avowWorkspaceSchema";
import { getApplicationAccess, registerWorkspaceDocument } from "./avowWorkspaceAccess";
import { createAvowWorkspaceService } from "./avowWorkspaceService";
import { avowWorkspaceRouter } from "./routers/avowWorkspace";
import { router } from "./_core/trpc";
import {
  companyDocumentVisibleToSql, createAvowWorkspacePrivacyService, getWorkspaceDocumentPrivacy,
  getWorkspacePrivacyPreferences, initializeWorkspaceDocumentPrivacy, WORKSPACE_PRIVACY_UNAVAILABLE,
} from "./avowWorkspacePrivacy";

// The only external database boundary is replaced. Real services, admission,
// router, Drizzle SQL compilation/decoding and persistent SQL mutations run.
vi.mock("./db", () => ({ getDb: vi.fn() }));
vi.mock("./_core/env", async original => ({ ENV: { ...(await original<typeof import("./_core/env")>()).ENV, ownerOpenId: "synthetic-owner-open-id" } }));
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
const ID = "10000000-0000-4000-8000-000000000001";
const OLD = "10000000-0000-4000-8000-000000000002";
const NEW = "10000000-0000-4000-8000-000000000003";
const owner = { id: 7, role: "user", name: "Synthetic creator", avowGoogleVerified: true as const };
const admin = { id: 8, role: "admin", name: "Synthetic admin", avowGoogleVerified: true as const };
const companyOwner = { ...admin, openId: "synthetic-owner-open-id" };
const context = (user: any = owner) => ({ user, workspaceUser: user, req: { protocol: "https", headers: { origin: "https://avowprint.drivewhip.com", host: "avowprint.drivewhip.com" } }, res: { setHeader: vi.fn() } } as any);
const app = router({ avowWorkspace: avowWorkspaceRouter });
const databases: import("node:sqlite").DatabaseSync[] = [];
const directories: string[] = [];
function fixture(options: { persisted?: boolean } = {}) {
  const directory = options.persisted ? mkdtempSync(join(tmpdir(), "avow-privacy-isolated-")) : undefined;
  if (directory) directories.push(directory);
  const file = directory ? join(directory, "synthetic.sqlite") : ":memory:";
  const sqlite = new DatabaseSync(file); databases.push(sqlite);
  if (options.persisted) sqlite.exec("pragma journal_mode=WAL");
  sqlite.function("json_unquote", value => value);
  sqlite.exec(`
    create table users (id integer primary key, name text);
    insert into users values (7, 'Synthetic creator'), (8, 'Synthetic admin');
    create table avowprint_workspace_members (user_id integer primary key, claims_access integer, workspace_role text, active integer, profile_name text, title text, revision integer, created_at integer, updated_at integer);
    insert into avowprint_workspace_members values (7,0,'member',1,'','',1,1,1), (8,1,'admin',1,'','',1,1,1);
    create table avowprint_documents (id text primary key, avow_id text, owner_user_id integer, kind text, title text, claim_number text, revision integer, draft text, current_version_id text, created_at integer, updated_at integer);
    create table avowprint_workspace_documents (document_id text primary key, owner_user_id integer, created_at integer);
    create table avowprint_events (id text primary key, document_id text, type text, description text, actor_user_id integer, actor_name text, occurred_at integer);
    create table avowprint_workspace_events (id text primary key, actor_user_id integer, target_id text, action text, description text, created_at integer);
    create table avowprint_signing_requests (id text primary key, document_id text, version_id text, status text, created_at integer, expires_at integer, completed_at integer, snapshot text, completed text, audit text);
    create table avowprint_workspace_folders (id text primary key, name text);
    create table avowprint_workspace_file_folders (document_id text primary key, folder_id text);
  `);
  // Execute the reviewed DDL ONLY against this disposable in-memory connection.
  const ddl = readFileSync(new URL("../scripts/avow-workspace-privacy-migration.sql", import.meta.url), "utf8");
  sqlite.exec(ddl.replace(/ENGINE=InnoDB DEFAULT CHARSET=utf8mb4/g, ""));
  function addDocument(id: string, userId = 7) {
    sqlite.prepare("insert into avowprint_documents values (?, ?, ?, 'standalone', 'Synthetic title', null, 9, ?, ?, 1, 10)").run(id, `AVOW-${id}`, userId, JSON.stringify({ body: "PRIVATE CONTENT MUST NOT ENTER COMPANY AUDIT" }), `version-${id}`);
    sqlite.prepare("insert into avowprint_workspace_documents values (?, ?, 1)").run(id, userId);
    sqlite.prepare("insert into avowprint_signing_requests values (?, ?, ?, 'completed', 1, 9000, 2, ?, ?, ?)").run(`request-${id}`, id, `version-${id}`, '{"source":{"number":1},"frozen":"snapshot"}', '{"seal":"unchanged"}', '{"audit":"unchanged"}');
  }
  addDocument(ID); addDocument(OLD);
  const statements: { sql: string; params: unknown[] }[] = [];
  const hooks: { beforeHistory?: () => void | Promise<void> } = {};
  const client = { query: vi.fn(async (options: { sql: string; rowsAsArray?: boolean }, params: unknown[] = []) => {
    const sql = options.sql; statements.push({ sql, params });
    if (sql === "set transaction isolation level repeatable read") return [[], []];
    if (sql === "start transaction with consistent snapshot") { sqlite.exec("begin"); return [[], []]; }
    if (["begin", "commit", "rollback"].includes(sql)) { sqlite.exec(sql); return [[], []]; }
    if (sql.includes("json_unquote") && hooks.beforeHistory) {
      const hook = hooks.beforeHistory; hooks.beforeHistory = undefined; await hook();
    }
    const compiled = sql.replace(/ for update\s*$/i, "");
    const q = sqlite.prepare(compiled); q.setReturnArrays(options.rowsAsArray === true);
    const bound = params.map(value => typeof value === "boolean" ? Number(value) : value);
    if (/^select\b/i.test(compiled)) {
      // SQLite otherwise throws before returning an unsafe BIGINT. MySQL's
      // numeric decoder returns a number, which canonical validation rejects.
      q.setReadBigInts(true);
      const decode = (value: unknown) => typeof value === "bigint" ? Number(value) : value;
      const rows = q.all(...bound as any[]).map(row => Array.isArray(row) ? row.map(decode) : Object.fromEntries(Object.entries(row).map(([key, value]) => [key, decode(value)])));
      return [rows, []];
    }
    if (!/^(insert into|update) `(avowprint_workspace_document_privacy|avowprint_workspace_privacy_preferences|avowprint_workspace_events|avowprint_workspace_documents)`/i.test(compiled)) throw new Error("Unexpected native/evidence write: " + compiled);
    const result = q.run(...bound as any[]);
    return [{ affectedRows: Number(result.changes), insertId: Number(result.lastInsertRowid) }, []];
  }) };
  const db = drizzle({ client: client as any });
  // SQLite has one connection: serialize transactions to model the durable row
  // lock contract; assertions below also check emitted real MySQL FOR UPDATE.
  const transaction = db.transaction.bind(db); let tail = Promise.resolve();
  db.transaction = ((fn: any, config?: any) => {
    const run = tail.then(() => transaction(fn, config)); tail = run.then(() => undefined, () => undefined); return run;
  }) as typeof db.transaction;
  vi.mocked(getDb).mockResolvedValue(db);
  let n = 0;
  const service = createAvowWorkspacePrivacyService({ database: async () => db, privacyWritesReady: true, now: () => 1000, id: () => `audit-${++n}` });
  const workspace = createAvowWorkspaceService({ database: async () => db, now: () => 1000, privacyWritesReady: true });
  const rows = (table: string) => sqlite.prepare(`select * from ${table} order by 1`).all();
  const evidence = () => JSON.stringify([rows("avowprint_documents"), rows("avowprint_events"), rows("avowprint_signing_requests")]);
  return { sqlite, db, statements, service, workspace, rows, evidence, addDocument, file, hooks };
}
beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("AVOWPRINT_PUBLIC_ORIGIN", "https://avowprint.drivewhip.com"); });
afterEach(() => { for (const db of databases.splice(0)) db.close(); for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }); vi.unstubAllEnvs(); });
const change = (confidential: boolean, revision = 0) => ({ id: ID, confidential, revision, confirmed: true as const });
const preference = (confidentialByDefault: boolean, revision = 0) => ({ confidentialByDefault, revision, confirmed: true as const });

describe("privacy sidecars and fail-closed visibility", () => {
  it("defaults missing rows to public/false revision 0, without writing or applying defaults to old files", async () => {
    const f = fixture(); const before = f.evidence();
    expect(await getWorkspaceDocumentPrivacy(ID, f.db)).toMatchObject({ confidential: false, revision: 0, ownerUserId: null });
    expect(await getWorkspacePrivacyPreferences(7, f.db)).toMatchObject({ confidentialByDefault: false, revision: 0 });
    expect(await f.service.privacy(context(), { id: ID })).toEqual({ confidential: false, revision: 0, canChange: true, available: true });
    expect(await f.service.privacy(context(admin), { id: ID })).toMatchObject({ canChange: false });
    expect(f.rows("avowprint_workspace_document_privacy")).toEqual([]); expect(f.evidence()).toBe(before);
  });
  it("executes owner-only SQL visibility, supports aliases and rejects inconsistent sidecar owners even for creator", async () => {
    const f = fixture(); await f.service.setPrivacy(context(), change(true));
    const docs = alias(avowDocuments, "candidate");
    expect((await f.db.select({ id: docs.id }).from(docs).where(companyDocumentVisibleToSql(8, docs.id, docs.ownerUserId))).map(row => row.id)).toEqual([OLD]);
    expect((await f.db.select({ id: avowDocuments.id }).from(avowDocuments).where(companyDocumentVisibleToSql(7))).map(row => row.id).sort()).toEqual([ID, OLD]);
    f.sqlite.prepare("update avowprint_workspace_document_privacy set owner_user_id = 8 where document_id = ?").run(ID);
    expect((await f.db.select({ id: avowDocuments.id }).from(avowDocuments).where(companyDocumentVisibleToSql(7))).map(row => row.id)).toEqual([OLD]);
    await expect(f.service.privacy(context(), { id: ID })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it.each([2, -1, null])("never decodes malformed confidential %j as public", async value => {
    const f = fixture(); await f.service.setPrivacy(context(), change(true));
    // SQLite table is intentionally permissive for corruption-adversarial checks.
    if (value === null) {
      f.sqlite.exec("alter table avowprint_workspace_document_privacy rename to corrupt_old; create table avowprint_workspace_document_privacy (document_id text primary key, owner_user_id integer, confidential integer, revision integer, updated_at integer); insert into avowprint_workspace_document_privacy select document_id, owner_user_id, null, revision, updated_at from corrupt_old;");
    } else f.sqlite.prepare("update avowprint_workspace_document_privacy set confidential = ? where document_id = ?").run(value, ID);
    await expect(getWorkspaceDocumentPrivacy(ID, f.db)).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect((await f.db.select({ id: avowDocuments.id }).from(avowDocuments).where(companyDocumentVisibleToSql(8))).map(row => row.id)).toEqual([OLD]);
  });
  it.each([9007199254740992, -9007199254740992, 1.5])("denies malformed updatedAt %j consistently in canonical, central and SQL list paths", async updatedAt => {
    const f = fixture();
    f.sqlite.prepare("insert into avowprint_workspace_document_privacy values (?, 7, 0, 1, ?)").run(ID, updatedAt);
    await expect(getWorkspaceDocumentPrivacy(ID, f.db)).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(f.service.privacy(context(), { id: ID })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await f.db.select({ id: avowDocuments.id }).from(avowDocuments).where(companyDocumentVisibleToSql(7))).map(row => row.id)).toEqual([OLD]);
    expect((await f.workspace.files(context(admin), {})).map(row => row.id)).toEqual([OLD]);
  });
  it("propagates SQL failures rather than public/default fallback, including list before history", async () => {
    const f = fixture(); f.sqlite.exec("drop table avowprint_workspace_document_privacy");
    await expect(getWorkspaceDocumentPrivacy(ID, f.db)).rejects.toThrow();
    f.statements.length = 0;
    await expect(f.workspace.files(context(), { dashboardCategory: "completed" })).rejects.toThrow();
    expect(f.statements.some(row => row.sql.includes("json_unquote"))).toBe(false);
    expect(f.statements.at(-1)?.sql).toBe("rollback");
    f.sqlite.exec("drop table avowprint_workspace_privacy_preferences");
    await expect(getWorkspacePrivacyPreferences(7, f.db)).rejects.toThrow();
    await expect(initializeWorkspaceDocumentPrivacy(f.db, NEW, 7)).rejects.toThrow();
  });
});

describe("creator-only confirmed CAS privacy changes", () => {
  it("toggles access metadata independently of all document/signing evidence and appends generic audit", async () => {
    const f = fixture(); const before = f.evidence();
    expect(await f.service.setPrivacy(context(), change(true))).toEqual({ confidential: true, revision: 1, canChange: true, available: true });
    await expect(f.service.privacy(context(admin), { id: ID })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(f.service.setPrivacy(context(admin), change(false, 1))).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await getApplicationAccess(companyOwner)).toMatchObject({ workspaceAdmin: true, companyOwner: true });
    await expect(f.service.privacy(context(companyOwner), { id: ID })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(f.service.setPrivacy(context(companyOwner), change(false, 1))).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await f.service.setPrivacy(context(), change(false, 1))).toMatchObject({ confidential: false, revision: 2 });
    expect(f.evidence()).toBe(before);
    const audit = f.rows("avowprint_workspace_events"); expect(audit).toHaveLength(2);
    expect(JSON.stringify(audit)).not.toContain("PRIVATE CONTENT"); expect(JSON.stringify(audit)).not.toContain("Synthetic title");
    expect(f.statements.some(row => row.sql.includes("avowprint_documents") && row.sql.endsWith("for update"))).toBe(true);
  });
  it("rejects stale/repeated and concurrent revision changes without clobbering or duplicate audit", async () => {
    const f = fixture(); const results = await Promise.allSettled([f.service.setPrivacy(context(), change(true)), f.service.setPrivacy(context(), change(true))]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.find(result => result.status === "rejected")).toMatchObject({ reason: { code: "CONFLICT" } });
    expect(f.rows("avowprint_workspace_events")).toHaveLength(1);
    await expect(f.service.setPrivacy(context(), change(false, 0))).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await f.service.setPrivacy(context(), change(true, 1))).toMatchObject({ revision: 1 });
    expect(f.rows("avowprint_workspace_events")).toHaveLength(1);
  });
  it.each([undefined, false, "true"])('requires explicit literal confirmation %j even on direct service calls', async confirmed => {
    const f = fixture(); await expect(f.service.setPrivacy(context(), { ...change(true), confirmed } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(f.service.setPrivacyPreferences(context(), { ...preference(true), confirmed } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(f.rows("avowprint_workspace_events")).toEqual([]);
  });
  it.each(["scope", "owner", "deleted", "kind"])("rechecks live registry/native ownership and rejects %s problems under lock", async problem => {
    const f = fixture();
    if (problem === "scope") f.sqlite.prepare("delete from avowprint_workspace_documents where document_id = ?").run(ID);
    if (problem === "owner") f.sqlite.prepare("update avowprint_workspace_documents set owner_user_id=8 where document_id = ?").run(ID);
    if (problem === "deleted") f.sqlite.prepare("insert into avowprint_events values ('deleted', ?, 'draft_deleted', '', 7, '', 1)").run(ID);
    if (problem === "kind") f.sqlite.prepare("update avowprint_documents set kind='total_loss' where id = ?").run(ID);
    await expect(f.service.setPrivacy(context(), change(true))).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.rows("avowprint_workspace_document_privacy")).toEqual([]);
  });
  it("rolls back sidecar when company audit fails, leaving evidence unchanged", async () => {
    const f = fixture(); const before = f.evidence(); f.sqlite.exec("drop table avowprint_workspace_events");
    await expect(f.service.setPrivacy(context(), change(true))).rejects.toThrow();
    expect(f.rows("avowprint_workspace_document_privacy")).toEqual([]); expect(f.evidence()).toBe(before);
  });
  it("rechecks authoritative resource authorization after acquiring the native document lock", async () => {
    const f = fixture();
    const resourceCheck = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Resource authorization changed"));
    const service = createAvowWorkspacePrivacyService({ database: async () => f.db, privacyWritesReady: true, resourceCheck });
    await expect(service.setPrivacy(context(), change(true))).rejects.toThrow("Resource authorization changed");
    expect(resourceCheck).toHaveBeenCalledTimes(2);
    expect(f.statements.some(row => row.sql.includes("from `avowprint_documents`") && row.sql.endsWith("for update"))).toBe(true);
    expect(f.rows("avowprint_workspace_document_privacy")).toEqual([]);
    expect(f.rows("avowprint_workspace_events")).toEqual([]);
  });
});

describe("future-only own preferences and publication fence", () => {
  it.each([false, true])("canonical creation registration atomically inherits default %s only on the future native file", async confidentialByDefault => {
    const f = fixture();
    if (confidentialByDefault) await f.service.setPrivacyPreferences(context(), preference(true));
    vi.stubEnv("NODE_ENV", confidentialByDefault ? "production" : "development");
    await f.db.transaction(async tx => {
      // Synthetic native insertion participates in the very same transaction.
      f.sqlite.prepare("insert into avowprint_documents values (?, ?, 7, 'standalone', 'Future synthetic', null, 1, '{}', null, 1, 1)").run(NEW, `AVOW-${NEW}`);
      await registerWorkspaceDocument(tx, NEW, 7);
    });
    expect(await getWorkspaceDocumentPrivacy(NEW, f.db)).toMatchObject({ confidential: confidentialByDefault, revision: confidentialByDefault ? 1 : 0 });
    expect(await getWorkspaceDocumentPrivacy(OLD, f.db)).toMatchObject({ confidential: false, revision: 0 });
    expect(f.rows("avowprint_workspace_documents").some(row => row.document_id === NEW)).toBe(true);
  });
  it("canonical creation rolls back native document and registry together when inherited confidentiality is unavailable", async () => {
    const f = fixture(); await f.service.setPrivacyPreferences(context(), preference(true));
    vi.stubEnv("NODE_ENV", "development"); const before = f.evidence();
    await expect(f.db.transaction(async tx => {
      f.sqlite.prepare("insert into avowprint_documents values (?, ?, 7, 'standalone', 'Future synthetic', null, 1, '{}', null, 1, 1)").run(NEW, `AVOW-${NEW}`);
      await registerWorkspaceDocument(tx, NEW, 7);
    })).rejects.toMatchObject({ code: "PRECONDITION_FAILED", message: WORKSPACE_PRIVACY_UNAVAILABLE });
    expect(f.evidence()).toBe(before);
    expect(f.rows("avowprint_workspace_documents").some(row => row.document_id === NEW)).toBe(false);
    expect(f.rows("avowprint_workspace_document_privacy")).toEqual([]);
  });
  it("changes only own preference and future inherited sidecar, never old files or native evidence", async () => {
    const f = fixture(); const before = f.evidence();
    expect(await f.service.setPrivacyPreferences(context(), preference(true))).toEqual({ confidentialByDefault: true, revision: 1, available: true });
    expect(await f.service.privacyPreferences(context(admin))).toMatchObject({ confidentialByDefault: false, revision: 0 });
    expect(f.rows("avowprint_workspace_document_privacy")).toEqual([]); expect(f.evidence()).toBe(before);
    f.addDocument(NEW);
    await f.db.transaction(tx => initializeWorkspaceDocumentPrivacy(tx, NEW, 7, { privacyWritesReady: true }));
    expect(f.rows("avowprint_workspace_document_privacy")).toEqual([{ document_id: NEW, owner_user_id: 7, confidential: 1, revision: 1, updated_at: expect.any(Number) }]);
    expect(await getWorkspaceDocumentPrivacy(OLD, f.db)).toMatchObject({ confidential: false, revision: 0 });
    expect(await f.service.setPrivacyPreferences(context(), preference(false, 1))).toMatchObject({ confidentialByDefault: false, revision: 2 });
    expect(await getWorkspaceDocumentPrivacy(NEW, f.db)).toMatchObject({ confidential: true, revision: 1 });
    const lock = f.statements.findIndex(row => row.sql.includes("from `users`") && row.sql.endsWith("for update"));
    expect(lock).toBeGreaterThan(-1);
    expect(f.statements.slice(lock + 1).some(row => row.sql.includes("privacy_preferences") && row.sql.endsWith("for update"))).toBe(true);
  });
  it("CAS serializes first own preference rows and rejects arbitrary user/owner/scope fields", async () => {
    const f = fixture(); const results = await Promise.allSettled([f.service.setPrivacyPreferences(context(), preference(true)), f.service.setPrivacyPreferences(context(), preference(true))]);
    expect(results.filter(row => row.status === "fulfilled")).toHaveLength(1);
    expect(results.find(row => row.status === "rejected")).toMatchObject({ reason: { code: "CONFLICT" } });
    await expect(f.service.setPrivacyPreferences(context(), { ...preference(false, 1), userId: 8 } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(f.service.setPrivacy(context(), { ...change(true), ownerUserId: 7, workspace: true } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
  it("keeps default-public creates available in Preview; blocks both desired privacy settings with truthful reason", async () => {
    vi.stubEnv("NODE_ENV", "development"); const f = fixture();
    const service = createAvowWorkspacePrivacyService({ database: async () => f.db });
    expect(await service.privacyPreferences(context())).toEqual({ confidentialByDefault: false, revision: 0, available: false });
    expect(await service.privacy(context(), { id: ID })).toMatchObject({ available: false, canChange: true });
    for (const desired of [false, true]) {
      await expect(service.setPrivacy(context(), change(desired))).rejects.toMatchObject({ code: "PRECONDITION_FAILED", message: WORKSPACE_PRIVACY_UNAVAILABLE });
      await expect(service.setPrivacyPreferences(context(), preference(desired))).rejects.toMatchObject({ code: "PRECONDITION_FAILED", message: WORKSPACE_PRIVACY_UNAVAILABLE });
    }
    await expect(service.setPrivacy(context(), { ...change(false), confirmed: false } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(service.setPrivacyPreferences(context(), { ...preference(false), confirmed: false } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await f.db.transaction(tx => initializeWorkspaceDocumentPrivacy(tx, NEW, 7));
    expect(f.rows("avowprint_workspace_document_privacy")).toEqual([]);
    await f.service.setPrivacyPreferences(context(), preference(true));
    await expect(f.db.transaction(async tx => {
      await tx.insert(avowWorkspaceDocuments).values({ documentId: NEW, ownerUserId: 7, createdAt: 1000 });
      await initializeWorkspaceDocumentPrivacy(tx, NEW, 7);
    })).rejects.toMatchObject({ code: "PRECONDITION_FAILED", message: WORKSPACE_PRIVACY_UNAVAILABLE });
    expect(f.rows("avowprint_workspace_documents").some(row => row.document_id === NEW)).toBe(false);
  });
  it("allows production true writes when schema exists and reports unavailable/malformed preferences honestly", async () => {
    vi.stubEnv("NODE_ENV", "production"); const f = fixture(); const service = createAvowWorkspacePrivacyService({ database: async () => f.db });
    expect(await service.setPrivacyPreferences(context(), preference(true))).toMatchObject({ available: true, confidentialByDefault: true });
    f.sqlite.exec("update avowprint_workspace_privacy_preferences set confidential_by_default=2");
    await expect(service.privacyPreferences(context())).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(initializeWorkspaceDocumentPrivacy(f.db, NEW, 7)).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });
});

describe("SQL-first company files integration and strict real router", () => {
  it.each([{}, { query: "Synthetic" }, { folderId: null }])("ordinary listing %j never combines a public row with request history committed after a private toggle", async input => {
    const f = fixture({ persisted: true });
    const writer = new DatabaseSync(f.file); databases.push(writer);
    f.hooks.beforeHistory = () => {
      // A genuinely separate SQL connection commits BETWEEN the two service
      // SELECTs. WAL lets it commit while the reader retains its old snapshot.
      writer.exec("begin");
      writer.prepare("insert into avowprint_workspace_document_privacy values (?, 7, 1, 1, 1000)").run(ID);
      writer.prepare("insert into avowprint_signing_requests values ('new-private-request', ?, ?, 'active', 500, 9000, null, ?, null, null)")
        .run(ID, `version-${ID}`, '{"source":{"number":2},"private":"must not cross snapshot"}');
      writer.exec("commit");
    };
    const during = await f.workspace.files(context(admin), input);
    expect(during.find(row => row.id === ID)?.signing?.latestRequest?.id).toBe(`request-${ID}`);
    expect(JSON.stringify(during)).not.toContain("new-private-request");
    expect(f.statements.some(row => row.sql === "start transaction with consistent snapshot")).toBe(true);
    expect((await f.workspace.files(context(admin), input)).map(row => row.id)).toEqual([OLD]);
  });
  it("excludes confidential documents before history/category classification, including admin callers", async () => {
    const f = fixture(); await f.service.setPrivacy(context(), change(true)); f.statements.length = 0;
    const result = await f.workspace.files(context(admin), { dashboardCategory: "completed" });
    expect(result.map(row => row.id)).toEqual([OLD]);
    const history = f.statements.find(row => row.sql.includes("json_unquote"))!;
    expect(history.params).toEqual([OLD]); expect(history.params).not.toContain(ID);
    expect(f.statements.find(row => row.sql.includes("from `avowprint_documents`"))?.sql).toContain("avowprint_workspace_document_privacy");
    expect((await f.workspace.files(context(), {})).map(row => row.id).sort()).toEqual([ID, OLD]);
  });
  it("routes all four contracts with company identity, same-origin and no-store", async () => {
    vi.stubEnv("NODE_ENV", "production"); fixture(); const ctx = context(); const caller = app.createCaller(ctx).avowWorkspace;
    expect(await caller.privacy({ id: ID })).toEqual({ confidential: false, revision: 0, canChange: true, available: true });
    expect(await caller.setPrivacy(change(true))).toMatchObject({ confidential: true, revision: 1 });
    expect(await caller.privacyPreferences()).toEqual({ confidentialByDefault: false, revision: 0, available: true });
    expect(await caller.setPrivacyPreferences(preference(true))).toMatchObject({ confidentialByDefault: true, revision: 1 });
    expect(ctx.res.setHeader).toHaveBeenCalledWith("Cache-Control", "private, no-store");
  });
  it.each([null, { id: 7, role: "admin" }, { ...owner, avowGoogleVerified: undefined }])("rejects Claims/global-admin-only company identity %j", async workspaceUser => {
    const f = fixture(); const ctx = { ...context(), workspaceUser, user: { id: 7, role: "admin" } };
    await expect(app.createCaller(ctx).avowWorkspace.privacyPreferences()).rejects.toMatchObject({ code: workspaceUser ? "FORBIDDEN" : "UNAUTHORIZED" });
    await expect(f.service.privacyPreferences(ctx)).rejects.toThrow();
    expect(f.rows("avowprint_workspace_events")).toEqual([]);
  });
  it("rejects confirmation omission, injected identity, query parameters and cross-origin mutation", async () => {
    const f = fixture(); const caller = app.createCaller(context()).avowWorkspace;
    for (const confirmed of [undefined, false]) await expect(caller.setPrivacy({ ...change(true), confirmed } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller.setPrivacyPreferences({ ...preference(true), userId: 8 } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller.privacyPreferences({ userId: 8 } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const ctx = context(); ctx.req.headers.origin = "https://attacker.example";
    await expect(app.createCaller(ctx).avowWorkspace.setPrivacy(change(true))).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(f.rows("avowprint_workspace_events")).toEqual([]);
  });
  it("keeps migration strictly additive and bounded to exactly two tables", () => {
    const ddl = readFileSync(new URL("../scripts/avow-workspace-privacy-migration.sql", import.meta.url), "utf8").replace(/--[^\n]*/g, "");
    const statements = ddl.split(";").map(value => value.trim()).filter(Boolean);
    expect(statements).toHaveLength(2); expect(statements.every(value => value.startsWith("CREATE TABLE IF NOT EXISTS avowprint_workspace_"))).toBe(true);
    expect(ddl).not.toMatch(/\b(?:INSERT|UPDATE|DELETE|ALTER|DROP|TRUNCATE|CASCADE)\b/i);
  });
});
