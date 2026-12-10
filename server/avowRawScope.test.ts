import express from "express";
import type { Request } from "express";
import type { Server } from "node:http";
import { getTableName } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ db: vi.fn(), google: vi.fn(), claims: vi.fn() }));
vi.mock("./db", () => ({ getDb: mocks.db }));
vi.mock("./avowGoogleAuth", () => ({ authenticateAvowGoogleRequest: mocks.google }));
vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest: mocks.claims } }));
import { registerAvowPrintApi } from "./avowprintApi";
import { registerAvowPrintSigningApi } from "./avowprintSigningApi";

const docId = "00000000-0000-4000-8000-000000000001";
const artifactId = "00000000-0000-4000-8000-000000000002";
const requestId = "00000000-0000-4000-8000-000000000003";
const claims = { id: 41, role: "user" };
const google = { id: 52, role: "user", avowGoogleVerified: true };
const servers: Server[] = [];
function database(rows: Record<string, unknown[]> = {}) {
  const tables: string[] = [];
  mocks.db.mockResolvedValue({ select: vi.fn(() => ({ from: (table: any) => {
    const name = getTableName(table); tables.push(name);
    return { where: vi.fn(() => ({ limit: vi.fn(async () => rows[name] ?? []) })) };
  } })) });
  return tables;
}
async function app(signing = false) {
  const artifact = { bytes: Buffer.from("synthetic-private-bytes"), filename: "test.pdf", mimeType: "application/pdf" };
  const service = { authorize: vi.fn(async (_ctx: any, _id: string) => {}), upload: vi.fn(async () => ({ id: docId })), artifact: vi.fn(async () => artifact), ownerArtifact: vi.fn(async () => artifact), certificate: vi.fn(async () => artifact), publicDocument: vi.fn(async () => artifact) };
  const authenticate = vi.fn(async (_req: Request) => claims);
  const instance = express();
  if (signing) { instance.use(express.json()); registerAvowPrintSigningApi(instance, { authenticate, service: service as any }); }
  else registerAvowPrintApi(instance, { authenticate, service: service as any });
  const server = instance.listen(0, "127.0.0.1"); servers.push(server);
  await new Promise<void>(resolve => server.once("listening", resolve));
  return { base: `http://127.0.0.1:${(server.address() as any).port}`, service, authenticate };
}
beforeEach(() => { vi.clearAllMocks(); expect(process.env.DATABASE_URL).toBe(""); vi.stubEnv("NODE_ENV", "test"); mocks.db.mockResolvedValue(null); mocks.google.mockResolvedValue(google); mocks.claims.mockResolvedValue(claims); });
afterEach(async () => { await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); }))); vi.unstubAllEnvs(); });

describe("raw document scope selection", () => {
  it("selects Google for company upload and authorizes before malformed multipart", async () => {
    database({ avowprint_workspace_documents: [{ documentId: docId }] });
    const f = await app(); f.service.authorize.mockImplementationOnce(async ctx => {
      expect(ctx.user).toEqual(google); expect(ctx.workspaceUser).toEqual(google); expect(ctx.userClaims).toBeNull();
      expect(ctx.req.body).toBeUndefined(); expect(ctx.req.files).toBeUndefined();
      throw new TRPCError({ code: "NOT_FOUND", message: "not found" });
    });
    const res = await fetch(`${f.base}/api/avowprint/documents/${docId}/assets`, { method: "POST", headers: { Origin: f.base, "Content-Type": "multipart/form-data; boundary=broken" }, body: "malformed" });
    expect(res.status).toBe(404); expect(f.service.authorize).toHaveBeenCalledOnce(); expect(f.service.upload).not.toHaveBeenCalled(); expect(f.authenticate).not.toHaveBeenCalled();
  });
  it("selects injected Manus Claims for legacy upload despite a different Google session", async () => {
    database(); const f = await app();
    f.service.authorize.mockRejectedValueOnce(new TRPCError({ code: "NOT_FOUND", message: "not found" }));
    const res = await fetch(`${f.base}/api/avowprint/documents/${docId}/assets`, { method: "POST", headers: { Origin: f.base, Cookie: "avow_google_session=other", "Content-Type": "multipart/form-data; boundary=broken" }, body: "malformed" });
    expect(res.status).toBe(404); expect(f.service.authorize).toHaveBeenCalledWith(expect.objectContaining({ user: claims, userClaims: claims, workspaceUser: null }), docId);
    expect(f.authenticate).toHaveBeenCalledOnce(); expect(mocks.google).not.toHaveBeenCalled();
  });
  it.each(["avowprint_assets", "avowprint_versions"])("selects artifact document scope from exact %s metadata", async table => {
    const tables = database({ [table]: [{ documentId: docId }], avowprint_workspace_documents: [{ documentId: docId }] });
    const f = await app(); const res = await fetch(`${f.base}/api/avowprint/artifacts/${artifactId}`);
    expect(res.status).toBe(200); expect(await res.text()).toBe("synthetic-private-bytes");
    expect(tables).toEqual(table === "avowprint_assets" ? [table, "avowprint_workspace_documents"] : ["avowprint_assets", table, "avowprint_workspace_documents"]);
    expect(f.service.artifact).toHaveBeenCalledWith(expect.objectContaining({ user: google, workspaceUser: google, userClaims: null }), { id: artifactId }); expect(f.authenticate).not.toHaveBeenCalled();
  });
  it("denies company upload without Google rather than trying the Claims override", async () => {
    database({ avowprint_workspace_documents: [{ documentId: docId }] }); mocks.google.mockResolvedValue(null);
    const f = await app(); const res = await fetch(`${f.base}/api/avowprint/documents/${docId}/assets`, { method: "POST", headers: { Origin: f.base }, body: "malformed" });
    expect(res.status).toBe(401); expect(f.authenticate).not.toHaveBeenCalled(); expect(f.service.authorize).not.toHaveBeenCalled();
  });
  it("fails closed on real metadata errors before authentication and parser work", async () => {
    mocks.db.mockRejectedValue(new Error("private scope failure")); const f = await app();
    const res = await fetch(`${f.base}/api/avowprint/documents/${docId}/assets`, { method: "POST", headers: { Origin: f.base }, body: "malformed" });
    expect(res.status).toBe(500); expect(await res.text()).not.toContain("private scope"); expect(f.authenticate).not.toHaveBeenCalled(); expect(mocks.google).not.toHaveBeenCalled(); expect(f.service.authorize).not.toHaveBeenCalled();
  });
});

describe("raw signing scope selection", () => {
  it.each(["completed", "audit"])("resolves request document before choosing Google for %s", async kind => {
    const tables = database({ avowprint_signing_requests: [{ documentId: docId }], avowprint_workspace_documents: [{ documentId: docId }] });
    const f = await app(true); const res = await fetch(`${f.base}/api/avowprint/requests/${requestId}/${kind}`);
    expect(res.status).toBe(200); expect(tables).toEqual(["avowprint_signing_requests", "avowprint_workspace_documents"]);
    expect(f.service.ownerArtifact).toHaveBeenCalledWith(expect.objectContaining({ user: google, workspaceUser: google, userClaims: null }), { id: requestId, kind }); expect(f.authenticate).not.toHaveBeenCalled();
  });
  it("chooses Claims for legacy signing request despite a different Google user", async () => {
    database({ avowprint_signing_requests: [{ documentId: docId }] }); const f = await app(true);
    const res = await fetch(`${f.base}/api/avowprint/requests/${requestId}/completed`, { headers: { Cookie: "avow_google_session=other" } });
    expect(res.status).toBe(200); expect(f.service.ownerArtifact).toHaveBeenCalledWith(expect.objectContaining({ user: claims, workspaceUser: null, userClaims: claims }), { id: requestId, kind: "completed" }); expect(mocks.google).not.toHaveBeenCalled();
  });
  it("preserves no-database legacy owner-download injection", async () => {
    const f = await app(true); const res = await fetch(`${f.base}/api/avowprint/requests/${requestId}/audit`);
    expect(res.status).toBe(200); expect(f.authenticate).toHaveBeenCalledOnce(); expect(mocks.google).not.toHaveBeenCalled();
  });
  it("rejects preview before request metadata and authentication", async () => {
    const f = await app(true); const res = await fetch(`${f.base}/api/avowprint/requests/${requestId}/completed`, { headers: { Cookie: "whip_handler_preview=1" } });
    expect(res.status).toBe(403); expect(mocks.db).not.toHaveBeenCalled(); expect(f.authenticate).not.toHaveBeenCalled(); expect(f.service.ownerArtifact).not.toHaveBeenCalled();
  });
  it("public signer POST does not invoke scope or either account auth even with a Google cookie", async () => {
    mocks.db.mockRejectedValue(new Error("must not be looked up")); mocks.google.mockRejectedValue(new Error("must not be authenticated"));
    const f = await app(true); const token = "a".repeat(43);
    const res = await fetch(`${f.base}/api/avowprint/sign/document`, { method: "POST", headers: { Cookie: "avow_google_session=other", Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: "{}" });
    expect(res.status).toBe(200); expect(f.service.publicDocument).toHaveBeenCalledWith(expect.objectContaining({ req: expect.anything() }), { token });
    expect(mocks.db).not.toHaveBeenCalled(); expect(mocks.google).not.toHaveBeenCalled(); expect(f.authenticate).not.toHaveBeenCalled();
  });
});

describe("company hostname raw resource restrictions", () => {
  const headers = { "x-forwarded-host": "avowprint.drivewhip.com" };
  it("denies legacy artifact access without invoking Claims authentication or storage handlers", async () => {
    database({ avowprint_assets: [{ documentId: docId }] }); const f = await app();
    const res = await fetch(`${f.base}/api/avowprint/artifacts/${artifactId}`, { headers });
    expect(res.status).toBe(401); expect(f.authenticate).not.toHaveBeenCalled(); expect(f.service.artifact).not.toHaveBeenCalled();
  });
  it("denies missing or legacy signing request downloads before Claims authentication", async () => {
    for (const rows of [{}, { avowprint_signing_requests: [{ documentId: docId }] }] as Record<string, unknown[]>[]) {
      database(rows); const f = await app(true);
      const res = await fetch(`${f.base}/api/avowprint/requests/${requestId}/audit`, { headers });
      expect(res.status).toBe(401); expect(f.authenticate).not.toHaveBeenCalled(); expect(f.service.ownerArtifact).not.toHaveBeenCalled();
    }
  });
  it("retains company artifact access under the verified Google principal", async () => {
    database({ avowprint_assets: [{ documentId: docId }], avowprint_workspace_documents: [{ documentId: docId }] }); const f = await app();
    const res = await fetch(`${f.base}/api/avowprint/artifacts/${artifactId}`, { headers });
    expect(res.status).toBe(200); expect(f.service.artifact).toHaveBeenCalledWith(expect.objectContaining({ user: google, workspaceUser: google }), { id: artifactId });
    expect(f.authenticate).not.toHaveBeenCalled();
  });
});
