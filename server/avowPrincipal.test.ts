import type { Request } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";

const mocks = vi.hoisted(() => ({ db: vi.fn(), google: vi.fn(), claims: vi.fn() }));
vi.mock("./db", () => ({ getDb: mocks.db }));
vi.mock("./avowGoogleAuth", () => ({ authenticateAvowGoogleRequest: mocks.google }));
vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest: mocks.claims } }));
import { getAvowOperationDocumentId, getAvowSigningRequestDocumentId, isCompanyDocument, resourceDocumentId, resolveAvowPrincipal } from "./avowPrincipal";

const docId = "00000000-0000-4000-8000-000000000001";
const requestId = "00000000-0000-4000-8000-000000000002";
const req = { headers: { cookie: "avow_google_session=other-user", referer: "https://example.test/avowprint/workspace" } } as Request;
const claims = { id: 41, role: "user" };
const google = { id: 52, role: "user", avowGoogleVerified: true };
function database(rows: Record<string, unknown[]> = {}) {
  const tables: string[] = [];
  const db = { select: vi.fn(() => ({ from: (table: any) => {
    const name = getTableName(table); tables.push(name);
    return { where: vi.fn(() => ({ limit: vi.fn(async () => rows[name] ?? []) })) };
  } })) };
  mocks.db.mockResolvedValue(db);
  return { db, tables };
}
beforeEach(() => { vi.clearAllMocks(); expect(process.env.DATABASE_URL).toBe(""); mocks.db.mockResolvedValue(null); mocks.google.mockResolvedValue(google); mocks.claims.mockResolvedValue(claims); });

describe("operation identifier allowlist", () => {
  it.each(["avowprint.get", "avowprint.save", "avowprint.generate", "avowprint.send", "avowprint.deleteDraft", "avowprintSigning.send"])("treats %s id as a document without a repository lookup", async path => {
    expect(await getAvowOperationDocumentId(path, { id: docId, versionId: requestId, workspace: true })).toBe(docId);
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it("uses documentId for signing requests, not id", async () => {
    expect(await getAvowOperationDocumentId("avowprintSigning.requests", { documentId: docId, id: requestId })).toBe(docId);
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it.each(["void", "resendSigner", "correctRecipient", "retryDelivery", "setReminder", "cancelReminder", "ownerArtifact"])("looks up only the request table for %s", async method => {
    const f = database({ avowprint_signing_requests: [{ documentId: docId }] });
    expect(await getAvowOperationDocumentId(`avowprintSigning.${method}`, { id: requestId, documentId: requestId, workspace: false })).toBe(docId);
    expect(f.tables).toEqual(["avowprint_signing_requests"]);
    expect(f.db.select).toHaveBeenCalledWith(expect.objectContaining({ documentId: expect.anything() }));
  });
  it.each(["avowprint.list", "avowprint.create", "avowprint.readCccValuation", "avowprint.readiness", "avowprintSigning.readiness", "avowprintSigning.initializeSeal", "avowprintSigning.open", "avowprintSigning.submit", "avowprintSigning.decline", "avowWorkspace.get", "avowprint.unknown", "avowprint.get.extra", "get"])("returns null for non-resource or unknown %s despite client scope hints", async path => {
    expect(await getAvowOperationDocumentId(path, { id: docId, documentId: docId, workspace: true })).toBeNull();
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it.each([null, [], { id: "not-a-uuid" }, { id: 41 }, {}, Object.create({ id: docId })])("does not resolve invalid or inherited input %j", async input => {
    expect(await getAvowOperationDocumentId("avowprintSigning.void", input)).toBeNull();
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it("keeps a missing request nullable and never falls through to other tables", async () => {
    const f = database();
    expect(await getAvowSigningRequestDocumentId(requestId)).toBeNull();
    expect(f.tables).toEqual(["avowprint_signing_requests"]);
  });
});

describe("raw source artifact metadata", () => {
  it("uses asset documentId and stops before frozen versions", async () => {
    const f = database({ avowprint_assets: [{ documentId: docId }] });
    expect(await resourceDocumentId(requestId)).toBe(docId);
    expect(f.tables).toEqual(["avowprint_assets"]);
  });
  it("uses frozen version documentId only after no asset exists", async () => {
    const f = database({ avowprint_versions: [{ documentId: docId }] });
    expect(await resourceDocumentId(requestId)).toBe(docId);
    expect(f.tables).toEqual(["avowprint_assets", "avowprint_versions"]);
  });
  it("does not mistake document or signing request ids for source artifacts", async () => {
    const f = database({ avowprint_documents: [{ id: requestId }], avowprint_signing_requests: [{ documentId: docId }] });
    expect(await resourceDocumentId(requestId)).toBeNull();
    expect(f.tables).toEqual(["avowprint_assets", "avowprint_versions"]);
  });
});

describe("scope-first identity selection", () => {
  it("uses persisted company metadata and only the verified Google actor", async () => {
    const f = database({ avowprint_workspace_documents: [{ documentId: docId }] });
    expect(await resolveAvowPrincipal(req, docId)).toEqual({ actor: google, workspace: true, google: true });
    expect(f.tables).toEqual(["avowprint_workspace_documents"]);
    expect(mocks.claims).not.toHaveBeenCalled();
  });
  it.each([null, { id: 52, role: "admin" }])("does not fall back to a Claims admin for company files without Google proof %j", async user => {
    database({ avowprint_workspace_documents: [{ documentId: docId }] }); mocks.google.mockResolvedValue(user);
    expect(await resolveAvowPrincipal(req, docId)).toBeNull(); expect(mocks.claims).not.toHaveBeenCalled();
  });
  it("selects the actual Manus actor for legacy despite another signed-in Google user", async () => {
    database();
    const override = vi.fn().mockResolvedValue(claims);
    expect(await resolveAvowPrincipal(req, docId, override)).toEqual({ actor: claims, workspace: false, google: false });
    expect(override).toHaveBeenCalledWith(req); expect(mocks.google).not.toHaveBeenCalled();
    expect(claims).not.toHaveProperty("avowGoogleVerified");
  });
  it("supports no-database legacy injected fixtures without a Google lookup", async () => {
    const override = vi.fn().mockResolvedValue(claims);
    expect(await resolveAvowPrincipal(req, docId, override)).toMatchObject({ actor: claims, google: false });
    expect(mocks.google).not.toHaveBeenCalled();
  });
  it("never accepts a Google proof through the Claims override", async () => {
    expect(await resolveAvowPrincipal(req, undefined, vi.fn().mockResolvedValue(google))).toBeNull();
  });
  it("defaults a non-resource operation to Claims without looking up scope", async () => {
    expect(await resolveAvowPrincipal(req)).toMatchObject({ actor: claims, google: false });
    expect(mocks.db).not.toHaveBeenCalled(); expect(mocks.google).not.toHaveBeenCalled();
  });
  it("does not reinterpret a database query failure as a legacy document", async () => {
    mocks.db.mockRejectedValue(new Error("scope query failed"));
    await expect(isCompanyDocument(docId)).rejects.toThrow("scope query failed");
    await expect(resolveAvowPrincipal(req, docId)).rejects.toThrow("scope query failed");
    expect(mocks.google).not.toHaveBeenCalled(); expect(mocks.claims).not.toHaveBeenCalled();
  });
});
