import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import express from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTableColumns, getTableName } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { emptyAttachments } from "../shared/avowprint";
import { users } from "../drizzle/schema";
import { avowDocuments, avowAssets, avowVersions, avowEvents } from "../drizzle/avowprintSchema";
import * as signingSchema from "../drizzle/avowprintSigningSchema";
import { avowSigningReminders } from "../drizzle/avowprintReminderSchema";
import { avowWorkspaceDocuments, avowWorkspaceMembers } from "../drizzle/avowWorkspaceSchema";
import { avowWorkspaceDocumentPrivacy, avowWorkspacePrivacyPreferences } from "../drizzle/avowWorkspacePrivacySchema";
import { createAvowPrintService, encryptAvowBytes, sha256, type AvowActor, type AvowContext } from "./avowprintService";
import { createAvowPrintSigningService } from "./avowprintSigningService";
import { registerAvowPrintApi } from "./avowprintApi";
import { registerAvowPrintSigningApi } from "./avowprintSigningApi";
import { checkAvowResourceAccess } from "./avowWorkspaceAccess";
import * as privacy from "./avowWorkspacePrivacy";

const h = vi.hoisted(() => ({ getDb: vi.fn(), principal: vi.fn(), requestDocumentId: vi.fn() }));
vi.mock("./db", () => ({ getDb: h.getDb }));
// Transport identity is synthetic; authorization, SQL predicates, repositories,
// service methods, encryption checks, and installed HTTP handlers remain real.
vi.mock("./avowPrincipal", () => ({ resolveAvowPrincipal: h.principal, resolveAvowPrincipalForResource: h.principal, getAvowSigningRequestDocumentId: h.requestDocumentId }));
vi.mock("./_core/env", async original => ({ ENV: { ...(await original<typeof import("./_core/env")>()).ENV, ownerOpenId: "synthetic-company-owner" } }));
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
const now = 1_800_000_000_000;
const secret = "synthetic-confidential-acl-not-production";
const owner: AvowActor = { id: 7, role: "user", avowGoogleVerified: true };
const member: AvowActor = { id: 8, role: "user", avowGoogleVerified: true };
const admin: AvowActor = { id: 9, role: "admin", avowGoogleVerified: true };
const companyOwner: AvowActor = { id: 11, role: "admin", openId: "synthetic-company-owner", avowGoogleVerified: true };
const claims: AvowActor = { id: 10, role: "admin" };
const ctx = (user: AvowActor | null): AvowContext => ({ user });
const databases: import("node:sqlite").DatabaseSync[] = [];
const servers: Server[] = [];

function fixture(confidential: boolean | null = true, company = true, kind: "standalone" | "total_loss" = "standalone") {
  // No network, DSN, real DB, migration, provider, or customer record. Real
  // Drizzle MySQL SQL executes against a disposable in-memory SQLite transport.
  const sqlite = new DatabaseSync(":memory:"); databases.push(sqlite);
  const tables = [users, avowDocuments, avowAssets, avowVersions, avowEvents,
    avowWorkspaceDocuments, avowWorkspaceMembers, avowWorkspaceDocumentPrivacy, avowWorkspacePrivacyPreferences,
    signingSchema.avowSigningRequests, signingSchema.avowSigningRecipients, signingSchema.avowSigningSubmissions,
    signingSchema.avowSigningEvents, signingSchema.avowSigningKeys, signingSchema.avowSigningDeliveries, avowSigningReminders];
  for (const table of tables) {
    const columns = Object.values(getTableColumns(table));
    sqlite.exec(`create table \`${getTableName(table)}\` (${columns.map(column => `\`${column.name}\` ${column.dataType === "number" || column.dataType === "boolean" ? "integer" : "text"}${column.primary ? " primary key" : ""}`).join(", ")})`);
  }
  function seed(table: any, value: Record<string, unknown>) {
    const columns = getTableColumns(table) as Record<string, any>;
    const keys = Object.keys(value);
    const values = keys.map(key => columns[key].dataType === "json" ? JSON.stringify(value[key]) : typeof value[key] === "boolean" ? Number(value[key]) : value[key]);
    sqlite.prepare(`insert into \`${getTableName(table)}\` (${keys.map(key => `\`${columns[key].name}\``).join(", ")}) values (${keys.map(() => "?").join(", ")})`).run(...values as any[]);
  }
  const statements: { sql: string; params: unknown[] }[] = [];
  let failWhen: ((sql: string) => boolean) | undefined;
  let beforeCommit: (() => void) | undefined;
  const client = { query: vi.fn(async (options: { sql: string; rowsAsArray?: boolean }, params: unknown[] = []) => {
    const values = params.map(value => typeof value === "boolean" ? Number(value) : value);
    const sql = options.sql; statements.push({ sql, params });
    if (failWhen?.(sql)) throw new Error("Synthetic persistence unavailable");
    if (sql === "begin" || sql === "commit" || sql === "rollback") {
      if (sql === "commit") beforeCommit?.();
      sqlite.exec(sql); return [[], []];
    }
    // SQLite has no row locks. Retain the real emitted lock SQL in statements,
    // stripping only the unsupported suffix at the synthetic transport boundary.
    const statement = sqlite.prepare(sql.replace(/ for update$/, ""));
    if (/^select /i.test(sql)) {
      statement.setReturnArrays(options.rowsAsArray === true);
      const columns = statement.columns();
      const result = statement.all(...values as any[]).map(row => {
        // mysql2 parses native JSON columns before Drizzle receives its rows.
        const parsed = (value: unknown, index: number) => {
          const metadata = columns[index];
          const table = tables.find(table => getTableName(table) === metadata.table);
          const column = table && Object.values(getTableColumns(table)).find(column => column.name === metadata.column);
          return value != null && column?.dataType === "json" ? JSON.parse(String(value)) : value;
        };
        return Array.isArray(row) ? row.map(parsed) : Object.fromEntries(Object.entries(row).map(([key, value], index) => [key, parsed(value, index)]));
      });
      return [result, []];
    }
    const result = statement.run(...values as any[]);
    return [{ affectedRows: Number(result.changes), insertId: Number(result.lastInsertRowid) }, []];
  }) };
  const db = drizzle({ client: client as any }); h.getDb.mockResolvedValue(db);
  for (const actor of [owner, member, admin, companyOwner, claims]) seed(users, { id: actor.id, openId: actor.openId ?? `synthetic-${actor.id}` });
  seed(avowWorkspaceMembers, { userId: 9, claimsAccess: true, role: "admin", active: true });
  seed(avowWorkspaceMembers, { userId: 10, claimsAccess: true, role: "none", active: true });
  const id = randomUUID();
  const draft = { tl: null, recipients: [], fields: [], routing: "parallel" as const, attachments: emptyAttachments(), composition: { body: "Confidential source text" } };
  const doc = { id, avowId: "AVOW-SYNTHETIC", ownerUserId: 7, kind, title: "Confidential title", claimNumber: null, revision: 1, draft, currentVersionId: null, createdAt: now, updatedAt: now };
  seed(avowDocuments, doc);
  if (company) seed(avowWorkspaceDocuments, { documentId: id, ownerUserId: 7, createdAt: now });
  function setConfidential(value: boolean) {
    sqlite.prepare("delete from avowprint_workspace_document_privacy where document_id = ?").run(id);
    seed(avowWorkspaceDocumentPrivacy, { documentId: id, ownerUserId: 7, confidential: value, revision: 1, updatedAt: now });
  }
  if (confidential !== null) setConfidential(confidential);
  seed(avowEvents, { id: randomUUID(), documentId: id, type: "synthetic_history", description: "Confidential history text", actorUserId: 7, occurredAt: now });
  const bytes = Buffer.from("exact immutable confidential bytes"), artifactId = randomUUID(), versionId = randomUUID();
  const storage = new Map<string, Buffer>();
  for (const objectId of [artifactId, versionId]) storage.set(`avowprint-private/${objectId}.avowenc`, encryptAvowBytes(bytes, objectId, secret));
  const asset = { id: artifactId, documentId: id, slot: "document", filename: "confidential-original.pdf", mimeType: "application/pdf", pages: 1, size: bytes.length, sha256: sha256(bytes), storageKey: `avowprint-private/${artifactId}.avowenc`, createdByUserId: 7, createdAt: now };
  const { slot: _slot, ...versionAsset } = asset;
  const version = { ...versionAsset, id: versionId, number: 1, revision: 1, manifest: { kind, draft }, storageKey: `avowprint-private/${versionId}.avowenc`, inputSha256: "a".repeat(64) };
  seed(avowAssets, asset); seed(avowVersions, version);
  const stored = { id: artifactId, key: asset.storageKey, size: bytes.length, sha256: sha256(bytes) };
  const request = { id: randomUUID(), documentId: id, ownerUserId: 7, versionId, keyId: randomUUID(), status: "completed", createdAt: now, expiresAt: now + 86400000, completedAt: now, completed: stored, audit: stored, certificateFingerprint: null,
    snapshot: { avowId: doc.avowId, title: doc.title, claimNumber: null, source: { ...version }, recipients: [], fields: [], routing: "parallel" } };
  seed(signingSchema.avowSigningRequests, request);
  const read = vi.fn(async (key: string) => storage.get(key)!);
  const put = vi.fn(async () => { throw new Error("Storage writes prohibited"); });
  const notify = vi.fn(async () => { throw new Error("Provider calls prohibited"); });
  const service = createAvowPrintService({ read, put, secret: () => secret, now: () => now });
  const signing = createAvowPrintSigningService({ read, put, notify, secret: () => secret, now: () => now, origin: () => "https://synthetic.example.test" });
  return { sqlite, db, client, seed, statements, doc, asset, version, request, read, put, notify, bytes, service, signing, setConfidential,
    fail(fn: typeof failWhen) { failWhen = fn; }, beforeCommit(fn: typeof beforeCommit) { beforeCommit = fn; } };
}

beforeEach(() => { vi.clearAllMocks(); });
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>((resolve, reject) => { server.close(error => error ? reject(error) : resolve()); server.closeAllConnections(); })));
  for (const db of databases.splice(0)) db.close();
  vi.restoreAllMocks(); vi.unstubAllEnvs();
});

describe("production central confidentiality gate and native repositories", () => {
  it.each([member, admin, companyOwner])("denies another creator's exact IDs, source, preview, history, completed PDF, audit and approval to actor $id", async actor => {
    const f = fixture();
    const input = { id: f.doc.id, revision: 1, versionId: f.version.id, sha256: f.version.sha256 };
    for (const operation of [
      () => checkAvowResourceAccess(actor, f.doc.id, "read"),
      () => f.service.get(ctx(actor), { id: f.doc.id }),
      () => f.service.artifact(ctx(actor), { id: f.asset.id }),
      () => f.service.artifact(ctx(actor), { id: f.version.id }),
      () => f.signing.requests(ctx(actor), { documentId: f.doc.id }),
      () => f.signing.ownerArtifact(ctx(actor), { id: f.request.id, kind: "completed" }),
      () => f.signing.ownerArtifact(ctx(actor), { id: f.request.id, kind: "audit" }),
      () => f.service.authorize(ctx(actor), f.doc.id),
      () => f.service.send(ctx(actor), input),
      () => f.signing.send(ctx(actor), input),
    ]) await expect(operation()).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.read).not.toHaveBeenCalled(); expect(f.put).not.toHaveBeenCalled(); expect(f.notify).not.toHaveBeenCalled();
    expect(f.sqlite.prepare("select count(*) as n from avowprint_events").get()).toEqual({ n: 1 });
    expect(f.sqlite.prepare("select count(*) as n from avowprint_signing_events").get()).toEqual({ n: 0 });
  });

  it("retains native creator reads and all verified-company reads for absent or explicit public privacy", async () => {
    for (const confidential of [true, false, null]) {
      const f = fixture(confidential);
      for (const actor of confidential ? [owner] : [owner, member, admin, companyOwner]) {
        const detail = await f.service.get(ctx(actor), { id: f.doc.id });
        expect(detail).toMatchObject({ title: f.doc.title, draft: f.doc.draft, canWrite: actor.id === 7 });
        expect(detail.events.some(event => event.description === "Confidential history text")).toBe(true);
        for (const id of [f.asset.id, f.version.id]) expect((await f.service.artifact(ctx(actor), { id })).bytes).toEqual(f.bytes);
        expect(await f.signing.requests(ctx(actor), { documentId: f.doc.id })).toMatchObject([{ id: f.request.id, canWrite: actor.id === 7 }]);
        for (const kind of ["completed", "audit"] as const) expect((await f.signing.ownerArtifact(ctx(actor), { id: f.request.id, kind })).bytes).toEqual(f.bytes);
      }
    }
  });

  it.each([null, claims, { ...owner, avowGoogleVerified: undefined }, { ...owner, id: 0 }, { ...owner, isCron: true }])("cannot borrow browser scope, Claims, owner identity or invalid company proof: %j", async actor => {
    const f = fixture(); const context = { ...ctx(actor as AvowActor | null), workspace: true };
    for (const operation of [() => f.service.get(context, { id: f.doc.id }), () => f.service.artifact(context, { id: f.asset.id }), () => f.signing.requests(context, { documentId: f.doc.id }), () => f.signing.ownerArtifact(context, { id: f.request.id, kind: "audit" })]) await expect(operation()).rejects.toBeDefined();
    expect(f.read).not.toHaveBeenCalled();
  });

  it("rejects mismatched registry and privacy ownership, and never treats privacy storage errors as public", async () => {
    const f = fixture(false);
    f.sqlite.prepare("update avowprint_workspace_documents set owner_user_id = 8").run();
    await expect(f.service.get(ctx(owner), { id: f.doc.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    f.sqlite.prepare("update avowprint_workspace_documents set owner_user_id = 7").run();
    f.sqlite.prepare("update avowprint_workspace_document_privacy set owner_user_id = 8").run();
    for (const actor of [owner, member, admin]) await expect(f.service.get(ctx(actor), { id: f.doc.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    f.sqlite.exec("drop table avowprint_workspace_document_privacy");
    for (const actor of [owner, member]) await expect(f.service.artifact(ctx(actor), { id: f.asset.id })).rejects.toBeDefined();
    expect(f.read).not.toHaveBeenCalled();
  });

  it("rechecks confidentiality after slow source and completed/audit byte reads and history lookup", async () => {
    const f = fixture(false);
    for (const operation of [() => f.service.artifact(ctx(member), { id: f.asset.id }), () => f.service.artifact(ctx(member), { id: f.version.id }), () => f.signing.ownerArtifact(ctx(member), { id: f.request.id, kind: "completed" }), () => f.signing.ownerArtifact(ctx(member), { id: f.request.id, kind: "audit" })]) {
      f.setConfidential(false);
      const original = f.read.getMockImplementation()!;
      f.read.mockImplementationOnce(async key => { const bytes = await original(key); f.setConfidential(true); return bytes; });
      await expect(operation()).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    f.setConfidential(false);
    f.fail(sql => { if (sql.includes("from `avowprint_signing_requests`") && sql.includes("order by")) f.setConfidential(true); return false; });
    await expect(f.signing.requests(ctx(member), { documentId: f.doc.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("rechecks confidential access after an empty signed-in request-history read", async () => {
    const f = fixture(false);
    f.sqlite.exec("delete from avowprint_signing_requests");
    f.fail(sql => { if (sql.includes("from `avowprint_signing_requests`") && sql.includes("order by")) f.setConfidential(true); return false; });
    await expect(f.signing.requests(ctx(member), { documentId: f.doc.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.read).not.toHaveBeenCalled();
  });

  it.each(["standalone", "total_loss"] as const)("does not change legacy Claims %s access even if privacy storage is unavailable", async kind => {
    const f = fixture(null, false, kind); f.sqlite.exec("drop table avowprint_workspace_document_privacy");
    expect((await f.service.get(ctx(claims), { id: f.doc.id })).id).toBe(f.doc.id);
    expect((await f.signing.ownerArtifact(ctx(claims), { id: f.request.id, kind: "completed" })).bytes).toEqual(f.bytes);
    await expect(f.service.get(ctx(member), { id: f.doc.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(f.signing.ownerArtifact(ctx(member), { id: f.request.id, kind: "audit" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("keeps token-specific source access for the assigned private-link holder, without granting company access", async () => {
    const f = fixture(); const token = "p".repeat(43);
    const signer = { id: "private-recipient", name: "External signer", email: "signer@example.test", role: "signer", order: 1, status: "invited" };
    f.seed(signingSchema.avowSigningRecipients, { id: randomUUID(), requestId: f.request.id, recipientId: signer.id, tokenHash: sha256(token), signer, revokedAt: null });
    expect((await f.signing.publicDocument({}, { token })).bytes).toEqual(f.bytes);
    await expect(f.service.get(ctx(member), { id: f.doc.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(f.signing.publicDocument({}, { token: "q".repeat(43) })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("atomic native company-create privacy inheritance", () => {
  it("initializes privacy before commit with native source and scope, and changes only FUTURE files", async () => {
    const f = fixture(null); const original = privacy.initializeWorkspaceDocumentPrivacy;
    const initialize = vi.spyOn(privacy, "initializeWorkspaceDocumentPrivacy").mockImplementation((tx, id, actorId) => original(tx, id, actorId, { privacyWritesReady: true }));
    const first = await f.service.create({ user: owner, workspace: true }, { kind: "standalone", composition: { body: "Public template source" } });
    expect(await f.service.get(ctx(member), { id: first.id })).toMatchObject({ id: first.id });
    f.seed(avowWorkspacePrivacyPreferences, { userId: 7, confidentialByDefault: true, revision: 1, updatedAt: now });
    let committedPrivate = false;
    f.beforeCommit(() => {
      const row = f.sqlite.prepare("select document_id from avowprint_workspace_document_privacy where document_id <> ?").get(f.doc.id);
      expect(row).toBeDefined(); committedPrivate = true;
    });
    const second = await f.service.create({ user: owner, workspace: true }, { kind: "standalone", composition: { body: "Confidential template source" } });
    expect(committedPrivate).toBe(true); expect(initialize).toHaveBeenCalledTimes(2);
    expect(second.draft.composition).toEqual({ body: "Confidential template source" });
    await expect(f.service.get(ctx(member), { id: second.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    f.beforeCommit(undefined);
    f.sqlite.prepare("update avowprint_workspace_privacy_preferences set confidential_by_default = 0").run();
    const third = await f.service.create({ user: owner, workspace: true }, { kind: "standalone" });
    expect((await f.service.get(ctx(member), { id: third.id })).id).toBe(third.id);
    expect((await f.service.get(ctx(member), { id: first.id })).id).toBe(first.id);
    await expect(f.service.get(ctx(member), { id: second.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const writes = f.statements.map(row => row.sql);
    const privacyInsert = writes.findIndex(sql => sql.startsWith("insert into `avowprint_workspace_document_privacy`"));
    expect(privacyInsert).toBeGreaterThan(writes.findIndex(sql => sql.startsWith("insert into `avowprint_workspace_documents`")));
    expect(writes.slice(privacyInsert + 1).indexOf("commit")).toBeGreaterThanOrEqual(0);
    expect(f.put).not.toHaveBeenCalled(); expect(f.notify).not.toHaveBeenCalled();
  });

  it.each(["preview", "privacy-write"])("rolls back native document, source, registry and events on %s initialization failure", async mode => {
    const f = fixture(null);
    f.seed(avowWorkspacePrivacyPreferences, { userId: 7, confidentialByDefault: true, revision: 1, updatedAt: now });
    if (mode === "preview") vi.stubEnv("NODE_ENV", "test");
    else {
      const original = privacy.initializeWorkspaceDocumentPrivacy;
      vi.spyOn(privacy, "initializeWorkspaceDocumentPrivacy").mockImplementation((tx, id, actorId) => original(tx, id, actorId, { privacyWritesReady: true }));
      f.fail(sql => sql.startsWith("insert into `avowprint_workspace_document_privacy`"));
    }
    await expect(f.service.create({ user: owner, workspace: true }, { kind: "standalone", composition: { body: "Must never commit" } })).rejects.toBeDefined();
    for (const table of [avowDocuments, avowWorkspaceDocuments, avowEvents]) expect(f.sqlite.prepare(`select count(*) as n from \`${getTableName(table)}\``).get()).toEqual({ n: 1 });
    expect(f.sqlite.prepare("select count(*) as n from avowprint_workspace_document_privacy").get()).toEqual({ n: 0 });
    expect(f.statements.at(-1)?.sql).toBe("rollback"); expect(f.put).not.toHaveBeenCalled();
  });
});

describe("installed native private artifact HTTP handlers use the central gate", () => {
  it("returns no confidential content over exact source/preview/completed/audit URLs to member, admin or company owner", async () => {
    const f = fixture(); let actor: AvowActor | null = member;
    h.principal.mockImplementation(async () => actor ? { actor, google: actor.avowGoogleVerified === true } : null);
    h.requestDocumentId.mockResolvedValue(f.doc.id);
    const app = express(); registerAvowPrintApi(app, { service: f.service }); registerAvowPrintSigningApi(app, { service: f.signing });
    const server = createServer(app); servers.push(server); await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address(); if (!address || typeof address === "string") throw new Error("Synthetic server unavailable");
    const origin = `http://127.0.0.1:${address.port}`;
    const paths = [`/api/avowprint/artifacts/${f.asset.id}`, `/api/avowprint/artifacts/${f.version.id}`, `/api/avowprint/requests/${f.request.id}/completed`, `/api/avowprint/requests/${f.request.id}/audit`];
    for (actor of [member, admin, companyOwner]) for (const path of paths) {
      const response = await fetch(origin + path); expect(response.status).toBe(404);
      const body = await response.text(); expect(body).not.toMatch(/Confidential|exact immutable|avowprint-private|synthetic_history/);
    }
    expect(f.read).not.toHaveBeenCalled();
    actor = owner;
    for (const path of paths) { const response = await fetch(origin + path); expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("no-store"); expect(Buffer.from(await response.arrayBuffer())).toEqual(f.bytes); }
    actor = null;
    for (const path of paths) expect((await fetch(origin + path)).status).toBe(401);
  });
});
