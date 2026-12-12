import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { PDFDocument } from "pdf-lib";
import { emptyAttachments } from "../shared/avowprint";
import { avowDocuments, type AvowDocumentRow } from "../drizzle/avowprintSchema";
import { avowSigningRequests } from "../drizzle/avowprintSigningSchema";
import { avowWorkspaceDocuments, avowWorkspaceMembers } from "../drizzle/avowWorkspaceSchema";
import { createAvowWorkspaceService } from "./avowWorkspaceService";
import { createAvowPrintService, encryptAvowBytes, nativeAvowPermissionPolicy, sha256, type AvowContext, type AvowRepository } from "./avowprintService";
import { createAvowPrintSigningService, type AvowSigningRepository } from "./avowprintSigningService";

const h = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("./db", () => ({ getDb: h.getDb }));
vi.mock("./_core/env", async original => ({ ENV: { ...(await original<typeof import("./_core/env")>()).ENV, ownerOpenId: "synthetic-company-owner" } }));
const now = 1_800_000_000_000;
const secret = "synthetic-company-visibility-not-production";
const owner: AvowContext = { user: { id: 7, role: "user", avowGoogleVerified: true } };
const reader: AvowContext = { user: { id: 8, role: "user", avowGoogleVerified: true } };
const admin: AvowContext = { user: { id: 9, role: "admin", avowGoogleVerified: true } };
const claims: AvowContext = { user: { id: 10, role: "user", email: "claims@example.test" } };

/** Only persistence/storage are synthetic: all authorization is the production policy. */
function fixture() {
  const documents: AvowDocumentRow[] = [], assets: any[] = [], versions: any[] = [], events: any[] = [], requests: any[] = [], signingEvents: any[] = [];
  const scopes = new Set<string>();
  const members = new Map<number, any>([[9, { role: "admin", active: true, claimsAccess: true }], [10, { role: "none", active: true, claimsAccess: true }]]);
  const plans: { table?: unknown; joins: { table: unknown; sql: string }[]; where?: { sql: string; params: unknown[] } }[] = [];
  const dialect = new MySqlDialect();
  const db: any = {
    select: vi.fn(() => {
      const plan: typeof plans[number] = { joins: [] }; plans.push(plan);
      const q: any = {
        from(table: unknown) { plan.table = table; return q; },
        where(condition: any) { plan.where = dialect.sqlToQuery(condition); return q; },
        innerJoin(table: unknown, condition: any) { plan.joins.push({ table, sql: dialect.sqlToQuery(condition).sql }); return q; },
        leftJoin: () => q, limit: () => q, orderBy: () => q,
        then(resolve: any, reject: any) {
          const params = plan.where?.params ?? [];
          let rows: any[] = [];
          if (plan.table === avowWorkspaceMembers) rows = members.has(params[0] as number) ? [members.get(params[0] as number)] : [];
          else if (plan.table === avowWorkspaceDocuments) rows = scopes.has(params[0] as string) ? [{ id: params[0], documentId: params[0], ownerUserId: documents.find(doc => doc.id === params[0])?.ownerUserId }] : [];
          else if (plan.table === avowDocuments) {
            if (plan.joins.some(join => join.table === avowWorkspaceDocuments)) {
              rows = documents.filter(doc => scopes.has(doc.id) && doc.kind === "standalone" && !events.some(event => event.documentId === doc.id && event.type === "draft_deleted"));
              // One owner equality belongs to the privacy OR, not mine=true.
              // This public-only fixture models the additional top-level mine
              // equality; real confidentiality SQL is executed in the ACL suite.
              if ((plan.where?.sql.match(/`avowprint_documents`\.`owner_user_id` = \?/g)?.length ?? 0) > 1) rows = rows.filter(doc => params.includes(doc.ownerUserId));
              rows = rows.map(doc => ({ ...doc, ownerName: "Synthetic sender", canDeleteDraft: !requests.some(row => row.documentId === doc.id) }));
            } else rows = documents.filter(doc => doc.id === params[0]);
          } else if (plan.table === avowSigningRequests) rows = requests.filter(row => params.includes(row.documentId));
          return Promise.resolve(structuredClone(rows)).then(resolve, reject);
        },
      };
      return q;
    }),
    insert: vi.fn(() => { throw new Error("Unexpected real SQL write"); }),
    update: vi.fn(() => { throw new Error("Unexpected real SQL write"); }),
    delete: vi.fn(() => { throw new Error("Unexpected real SQL write"); }),
    transaction: vi.fn(async fn => fn(db)),
  };
  h.getDb.mockResolvedValue(db);
  const repo: AvowRepository = {
    document: vi.fn(async (id, actor) => structuredClone(documents.find(doc => doc.id === id && (doc.ownerUserId === actor.id || actor.role === "admin")))),
    documentForRead: vi.fn(async id => structuredClone(documents.find(doc => doc.id === id))),
    documents: vi.fn(async actor => structuredClone(documents.filter(doc => doc.ownerUserId === actor.id && !scopes.has(doc.id)))),
    assets: vi.fn(async id => structuredClone(assets.filter(row => row.documentId === id))),
    versions: vi.fn(async id => structuredClone(versions.filter(row => row.documentId === id))),
    events: vi.fn(async id => structuredClone(events.filter(row => row.documentId === id))),
    artifact: vi.fn(async id => structuredClone([...assets, ...versions].find(row => row.id === id))),
    insertDocument: vi.fn(async row => { documents.push(structuredClone(row)); }),
    registerWorkspaceDocument: vi.fn(async id => { scopes.add(id); }),
    insertAssets: vi.fn(async rows => { assets.push(...structuredClone(rows)); }),
    insertVersion: vi.fn(async row => { versions.push(structuredClone(row)); }),
    event: vi.fn(async row => { events.push(structuredClone(row)); }),
    hasSigningRequests: vi.fn(async id => requests.some(row => row.documentId === id)),
    cas: vi.fn(async (id, revision, patch) => { const doc = documents.find(row => row.id === id && row.revision === revision); if (!doc) return false; Object.assign(doc, structuredClone(patch)); return true; }),
    transaction: vi.fn(async fn => fn(repo)),
  };
  const storage = new Map<string, Buffer>();
  const put = vi.fn(async (key: string, bytes: Buffer) => { storage.set(key, bytes); return { key }; });
  const read = vi.fn(async (key: string) => storage.get(key)!);
  const service = createAvowPrintService({ repository: async () => repo, permissions: nativeAvowPermissionPolicy, put, read, secret: () => secret, now: () => now });
  const signingRepo = {
    document: vi.fn(async (id: string) => structuredClone(documents.find(doc => doc.id === id))),
    request: vi.fn(async (id: string) => structuredClone(requests.find(row => row.id === id))),
    requests: vi.fn(async (id: string) => structuredClone(requests.filter(row => row.documentId === id))),
    recipients: vi.fn(async () => []), events: vi.fn(async () => structuredClone(signingEvents)), key: vi.fn(async () => undefined), deliveries: vi.fn(async () => []), submissions: vi.fn(async () => []),
    insertEvent: vi.fn(async (row: any) => { signingEvents.push(structuredClone(row)); }),
    patchRequest: vi.fn(), insertRequest: vi.fn(), patchDelivery: vi.fn(),
    transaction: vi.fn(async (fn: (tx: AvowSigningRepository) => unknown) => fn(signingRepo as unknown as AvowSigningRepository)),
  };
  const notify = vi.fn(async () => { throw new Error("Unexpected provider call"); });
  const signing = createAvowPrintSigningService({ repository: async () => signingRepo as unknown as AvowSigningRepository, permissions: nativeAvowPermissionPolicy, read, put, notify, secret: () => secret, now: () => now });
  const workspace = createAvowWorkspaceService({ database: async () => db, now: () => now });
  function seed(title = "Company draft", company = true, ownerUserId = 7) {
    const doc: AvowDocumentRow = { id: randomUUID(), avowId: "AVOW-SYNTHETIC", title, kind: "standalone", ownerUserId, claimNumber: null, revision: 1, currentVersionId: null, draft: { tl: null, recipients: [], fields: [], routing: "parallel", attachments: emptyAttachments(), composition: { body: "Unpublished company wording" } }, createdAt: now, updatedAt: now };
    documents.push(doc); if (company) scopes.add(doc.id); return doc;
  }
  function retained(doc: AvowDocumentRow) {
    const bytes = Buffer.from("exact synthetic retained bytes"), id = randomUUID(), key = `avowprint-private/${id}.avowenc`;
    storage.set(key, encryptAvowBytes(bytes, id, secret));
    const artifact = { id, key, size: bytes.length, sha256: sha256(bytes) };
    assets.push({ ...artifact, documentId: doc.id, slot: "document", filename: "original.pdf", mimeType: "application/pdf", pages: 1, storageKey: key, createdAt: now });
    const row: any = { id: randomUUID(), documentId: doc.id, ownerUserId: doc.ownerUserId, versionId: randomUUID(), status: "completed", completedAt: now, createdAt: now, expiresAt: now + 86400000, keyId: randomUUID(), completed: artifact, audit: artifact, snapshot: { avowId: doc.avowId, title: doc.title, claimNumber: null, source: { number: 1, sha256: artifact.sha256, manifest: { kind: "standalone" } }, recipients: [], fields: [], routing: "parallel" }, versionNumber: 1, hasCompleted: true, hasAudit: true };
    requests.push(row); return { row, artifact, bytes };
  }
  return { db, plans, members, documents, assets, versions, events, requests, signingEvents, scopes, repo, service, workspace, signing, signingRepo, storage, read, put, notify, seed, retained };
}

beforeEach(() => { vi.clearAllMocks(); });

describe("all verified company users can read at every stage (synthetic persistence only)", () => {
  it.each([undefined, false, true])("lists drafts, previews, pending and completed files by default; mine=%s is opt-in", async mine => {
    const f = fixture();
    const draft = f.seed(), preview = f.seed("Preview"), pending = f.seed("Pending"), completed = f.seed("Completed"), own = f.seed("Reader's draft", true, 8);
    preview.currentVersionId = randomUUID();
    const pendingRequest = f.retained(pending).row; pendingRequest.status = "active"; pendingRequest.completed = null; pendingRequest.audit = null; pendingRequest.hasCompleted = false; pendingRequest.hasAudit = false;
    const completion = f.retained(completed).row;
    const legacy = f.seed("Private Claims draft", false), deleted = f.seed("Deleted company draft"); f.events.push({ documentId: deleted.id, type: "draft_deleted" });
    const rows = await f.workspace.files(reader, mine === undefined ? {} : { mine });
    expect(rows.map(row => row.id)).toEqual(mine ? [own.id] : [draft.id, preview.id, pending.id, completed.id, own.id]);
    expect(rows.map(row => row.id)).not.toContain(legacy.id); expect(rows.map(row => row.id)).not.toContain(deleted.id);
    const plan = f.plans.find(plan => plan.table === avowDocuments)!;
    expect(plan.joins[0].table).toBe(avowWorkspaceDocuments); expect(plan.joins[0].sql).toContain("owner_user_id");
    expect(plan.where?.sql).toContain("avowprint_workspace_document_privacy");
    expect(plan.where?.sql.match(/`avowprint_documents`\.`owner_user_id` = \?/g)).toHaveLength(mine === true ? 2 : 1);
    expect(plan.where?.params).toContain("standalone"); expect(plan.where?.sql).toContain("draft_deleted");
    expect(plan.where?.sql).not.toContain("current_version_id"); expect(plan.where?.sql).not.toContain("status");
    if (!mine) {
      expect(rows[0]).toMatchObject({ status: "draft", canDeleteDraft: false, signing: { awaitingSignatures: false } });
      expect(rows[1].status).toBe("preview_ready"); expect(rows[2].signing?.awaitingSignatures).toBe(true);
      expect(rows[3].signing?.latestCompleted).toMatchObject({ id: completion.id, completedUrl: `/api/avowprint/requests/${completion.id}/completed`, auditUrl: `/api/avowprint/requests/${completion.id}/audit` });
    }
    expect(rows.at(-1)?.canDeleteDraft).toBe(true);
    expect(f.db.insert).not.toHaveBeenCalled(); expect(f.db.update).not.toHaveBeenCalled(); expect(f.db.delete).not.toHaveBeenCalled(); expect(f.notify).not.toHaveBeenCalled();
  });

  it("shares an actual newly created draft before upload/generation, then exact original and frozen preview bytes", async () => {
    const f = fixture();
    const created = await f.service.create({ ...owner, workspace: true }, { kind: "standalone", composition: { body: "Not generated yet" } });
    expect(f.scopes.has(created.id)).toBe(true);
    const draft = await f.service.get(reader, { id: created.id });
    expect(draft).toMatchObject({ status: "draft", currentVersion: null, versions: [], assets: [], draft: { composition: { body: "Not generated yet" } }, readOnly: true, canWrite: false, canDeleteDraft: false });
    expect(await f.signing.requests(reader, { documentId: created.id })).toEqual([]);
    expect(f.put).not.toHaveBeenCalled(); expect(f.versions).toEqual([]);
    const pdf = await PDFDocument.create(); pdf.addPage(); const bytes = Buffer.from(await pdf.save());
    // A source-only packet keeps the original byte-for-byte unchanged.
    const saved = await f.service.save(owner, { id: created.id, revision: 1, draft: { ...created.draft, composition: undefined } });
    const uploaded = await f.service.upload(owner, { id: created.id, revision: saved.revision, slot: "document", files: [{ filename: "synthetic.pdf", bytes }] });
    expect((await f.service.get(reader, { id: created.id })).status).toBe("draft");
    expect((await f.service.artifact(reader, { id: uploaded.assets[0].id })).bytes).toEqual(bytes);
    const generated = await f.service.generate(owner, { id: created.id, revision: uploaded.revision });
    expect(await f.service.get(reader, { id: created.id })).toMatchObject({ status: "preview_ready", readOnly: true, canWrite: false, currentVersion: { id: generated.currentVersion!.id } });
    expect((await f.service.artifact(reader, { id: generated.currentVersion!.id })).bytes).toEqual(bytes);
    expect(f.requests).toEqual([]); expect(f.notify).not.toHaveBeenCalled();
  });

  it.each([undefined, { role: "none", active: true, claimsAccess: true }, { role: "admin", active: false, claimsAccess: true }])("does not make ordinary read access depend on membership/display metadata: %j", async member => {
    const f = fixture(), doc = f.seed(), retained = f.retained(doc);
    if (member) f.members.set(8, member);
    expect(await f.service.get(reader, { id: doc.id })).toMatchObject({ readOnly: true, canWrite: false, canDeleteDraft: false });
    expect((await f.service.artifact(reader, { id: retained.artifact.id })).bytes).toEqual(retained.bytes);
    expect(await f.signing.requests(reader, { documentId: doc.id })).toMatchObject([{ status: "completed", readOnly: true, canWrite: false }]);
    for (const kind of ["completed", "audit"] as const) expect((await f.signing.ownerArtifact(reader, { id: retained.row.id, kind })).bytes).toEqual(retained.bytes);
    expect(f.signingEvents.every(event => event.type === "workspace_completed_access")).toBe(true); expect(f.notify).not.toHaveBeenCalled();
  });

  it.each(["active", "completed", "declined", "voided", "expired"])("shares %s signing history without granting sender controls", async status => {
    const f = fixture(), doc = f.seed(), { row } = f.retained(doc); row.status = status;
    expect(await f.signing.requests(reader, { documentId: doc.id })).toMatchObject([{ id: row.id, status, readOnly: true, canWrite: false }]);
    expect(f.signingRepo.patchRequest).not.toHaveBeenCalled(); expect(f.notify).not.toHaveBeenCalled();
  });

  it.each([reader, admin])("keeps editing, uploading, generating, deleting and signing mutations sender-only %#", async context => {
    const f = fixture(), doc = f.seed(), { row } = f.retained(doc), input = { id: doc.id, revision: 1, versionId: row.versionId, sha256: row.snapshot.source.sha256 };
    for (const operation of [
      () => f.service.save(context, { id: doc.id, revision: 1, draft: doc.draft }),
      () => f.service.upload(context, { id: doc.id, revision: 1, slot: "document", files: [{ filename: "synthetic.pdf", bytes: Buffer.from("%PDF-") }] }),
      () => f.service.generate(context, input), () => f.service.deleteDraft(context, input), () => f.service.send(context, input),
      () => f.signing.send(context, input), () => f.signing.void(context, { id: row.id, reason: "synthetic" }), () => f.signing.retryDelivery(context, { id: row.id }),
    ]) await expect(operation()).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.repo.cas).not.toHaveBeenCalled(); expect(f.put).not.toHaveBeenCalled(); expect(f.read).not.toHaveBeenCalled(); expect(f.events).toEqual([]); expect(f.signingEvents).toEqual([]); expect(f.notify).not.toHaveBeenCalled();
  });

  it.each([claims, { user: { id: 7, role: "admin" } }, { user: null }] as AvowContext[])("never exposes company documents to Claims, native-only or anonymous principals %#", async context => {
    const f = fixture(), doc = f.seed(), { row, artifact } = f.retained(doc);
    for (const operation of [() => f.workspace.files(context, {}), () => f.service.get(context, { id: doc.id }), () => f.service.artifact(context, { id: artifact.id }), () => f.signing.requests(context, { documentId: doc.id }), () => f.signing.ownerArtifact(context, { id: row.id, kind: "completed" }), () => f.signing.ownerArtifact(context, { id: row.id, kind: "audit" })]) await expect(operation()).rejects.toBeDefined();
    expect(f.read).not.toHaveBeenCalled(); expect(f.events).toEqual([]); expect(f.signingEvents).toEqual([]);
  });

  it("preserves private legacy drafts and broader Claims completion reads; company files never enter Team reads", async () => {
    const f = fixture(), legacy = f.seed("Legacy private draft", false), retained = f.retained(legacy);
    await expect(f.service.get(claims, { id: legacy.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(f.service.get(reader, { id: legacy.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(f.service.artifact(reader, { id: retained.artifact.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await f.signing.ownerArtifact(claims, { id: retained.row.id, kind: "completed" })).bytes).toEqual(retained.bytes);
    await expect(f.signing.ownerArtifact(reader, { id: retained.row.id, kind: "audit" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const company = f.seed(), current = f.retained(company); current.row.status = "active"; f.read.mockClear();
    await expect(f.signing.teamRequest(claims, { id: current.row.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(f.signing.teamSource(claims, { id: current.row.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.read).not.toHaveBeenCalled(); expect(f.notify).not.toHaveBeenCalled();
  });
});
