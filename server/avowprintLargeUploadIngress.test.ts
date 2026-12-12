import express, { type Request } from "express";
import { createServer, type Server } from "node:http";
import { getTableName } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ db: vi.fn(), google: vi.fn(), claims: vi.fn() }));
vi.mock("./db", async importOriginal => ({ ...await importOriginal<typeof import("./db")>(), getDb: mocks.db }));
vi.mock("./avowGoogleAuth", async importOriginal => ({ ...await importOriginal<typeof import("./avowGoogleAuth")>(), authenticateAvowGoogleRequest: mocks.google }));
vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest: mocks.claims } }));
import { classifyHttpApplicationAccess, createHttpApplicationGate, registerAvowTransportBeforeGeneralParsers } from "./_core/index";
import { companyAvowApiAllowed, createCompanyAvowApiGate } from "./_core/avowCompanyWeb";
import type { AvowUploadStaging } from "./avowprintUploads";
import type { avowPrintService } from "./avowprintService";

const ID = "11111111-1111-4111-8111-111111111111", SESSION = "22222222-2222-4222-8222-222222222222";
const path = `/api/avowprint/documents/${ID}/uploads`;
const manifest = { revision: 7, slot: "document", files: [{ filename: "synthetic.pdf", size: 12, sha256: "a".repeat(64) }] };
const google = { id: 52, role: "user", avowGoogleVerified: true as const }, claims = { id: 41, role: "user" };
const servers: Server[] = [];
const methods: [string, string][] = [["POST", path], ["GET", `${path}/${SESSION}`], ["PUT", `${path}/${SESSION}/chunks/0`], ["POST", `${path}/${SESSION}/commit`], ["DELETE", `${path}/${SESSION}`]];
let company = true;
beforeEach(() => {
  for (const name of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) expect(process.env[name] ?? "").toBe("");
  vi.clearAllMocks(); vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("AVOWPRINT_PUBLIC_ORIGIN", undefined); vi.stubEnv("PUBLIC_APP_URL", undefined);
  company = true; mocks.google.mockResolvedValue(google); mocks.claims.mockResolvedValue(null);
  mocks.db.mockResolvedValue({ select: () => ({ from: (table: any) => ({ where: () => ({ limit: async () => getTableName(table) === "avowprint_workspace_documents" && company ? [{ documentId: ID }] : [] }) }) }) });
});
afterEach(async () => { await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); }))); vi.unstubAllEnvs(); });
async function app(options: { deny?: boolean } = {}) {
  const authorize = vi.fn(async (ctx: any) => { expect(ctx.req.body).toBeUndefined(); expect(ctx.req.files).toBeUndefined(); if (options.deny) throw new TRPCError({ code: "NOT_FOUND", message: "not found" }); });
  const service = { authorize, upload: vi.fn(async () => ({ id: ID, revision: 8, assets: [], draft: {} })), artifact: vi.fn() };
  const staging = { create: vi.fn(async () => ({ id: SESSION, expiresAt: 1_800_001_800_000 })), status: vi.fn(async () => ({ status: "staging", expiresAt: 1_800_001_800_000, committedRevision: null })),
    put: vi.fn(async () => ({ accepted: true })), claim: vi.fn(async () => ({ manifest, files: [{ filename: "synthetic.pdf", bytes: Buffer.from("%PDF-fixture") }] })), finish: vi.fn(async () => undefined), cancel: vi.fn(async () => ({ cancelled: true })) };
  const admissionClaims = vi.fn(async () => { throw new Error("Google-only user must not enter Claims gate"); });
  const authenticate = vi.fn(async (_req: Request) => mocks.claims());
  const access = vi.fn(async (user: any) => ({ claimsDesk: user.id === claims.id, workspace: user.id === google.id, workspaceAdmin: false, companyOwner: false }));
  const instance = express(); instance.use(createCompanyAvowApiGate()); instance.use(createHttpApplicationGate({ authenticate: authenticate as any, claims: admissionClaims, access: access as any }));
  // This is the same registration function used by real application startup.
  registerAvowTransportBeforeGeneralParsers(instance, { authenticate, service: service as unknown as typeof avowPrintService, staging: staging as unknown as AvowUploadStaging });
  const general = vi.fn(); instance.use((_req, res) => { general(); res.status(404).end(); });
  const server = createServer(instance); servers.push(server); await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as any).port}`;
  const request = (url: string, init: RequestInit = {}) => fetch(origin + url, { ...init, headers: { Origin: "https://avowprint.drivewhip.com", "x-forwarded-host": "avowprint.drivewhip.com", ...init.headers } });
  return { request, service, staging, admissionClaims, authenticate, access, general };
}

describe("production company staged-upload admission", () => {
  it.each(methods)("classifies only exact required %s %s as independently authorized Avow transport", (method, url) => {
    expect(companyAvowApiAllowed(method, url)).toBe(true); expect(classifyHttpApplicationAccess(method, url)).toBe("avow");
  });
  it.each([["GET", path], ["PUT", path], ["DELETE", path], ["POST", `${path}/${SESSION}`], ["PATCH", `${path}/${SESSION}`], ["HEAD", `${path}/${SESSION}`], ["GET", `${path}/${SESSION}/commit`], ["POST", `${path}/${SESSION}/chunks/0`], ["PUT", `${path}/${SESSION}/chunks/00`], ["PUT", `${path}/${SESSION}/chunks/100`], ["DELETE", `${path}/${SESSION}/chunks/0`], ["POST", `${path}/anything`], ["POST", `${path}/${SESSION}/commit/extra`], ["PUT", `${path}/${SESSION}%2f/chunks/0`], ["POST", "/api/avowprint/other/uploads"]])("does not broaden method/path exceptions for %s %s", (method, url) => {
    expect(companyAvowApiAllowed(method, url)).toBe(false); expect(classifyHttpApplicationAccess(method, url)).toBe("claims");
  });
  it("passes every staged method through both real ingress gates for a Google-only employee, retaining document-bound principal checks", async () => {
    const b = await app();
    expect((await b.request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(manifest) })).status).toBe(201);
    expect((await b.request(`${path}/${SESSION}`, { method: "GET" })).status).toBe(200);
    expect((await b.request(`${path}/${SESSION}/chunks/0`, { method: "PUT", headers: { "Content-Type": "application/octet-stream", "X-Avow-Chunk-SHA256": "a".repeat(64) }, body: "%PDF-fixture" })).status).toBe(200);
    expect((await b.request(`${path}/${SESSION}/commit`, { method: "POST" })).status).toBe(200);
    expect((await b.request(`${path}/${SESSION}`, { method: "DELETE" })).status).toBe(200);
    expect(b.admissionClaims).not.toHaveBeenCalled(); expect(b.authenticate).not.toHaveBeenCalled(); expect(b.service.authorize).toHaveBeenCalledTimes(5);
    for (const [ctx, documentId] of b.service.authorize.mock.calls as any[]) { expect(ctx).toMatchObject({ user: google, workspaceUser: google, userClaims: null }); expect(documentId).toBe(ID); }
    expect(b.staging.put).toHaveBeenCalledOnce(); expect(b.staging.claim).toHaveBeenCalledOnce(); expect(b.service.upload).toHaveBeenCalledOnce(); expect(b.general).not.toHaveBeenCalled();
  });
  it("never substitutes a legacy Claims cookie for verified company identity", async () => {
    mocks.google.mockResolvedValue(null); mocks.claims.mockResolvedValue(claims); const b = await app();
    const response = await b.request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: "not JSON" });
    expect(response.status).toBe(401); expect(b.service.authorize).not.toHaveBeenCalled(); expect(b.staging.create).not.toHaveBeenCalled(); expect(b.general).not.toHaveBeenCalled();
  });
  it("does not grant a Google-only employee access to legacy document IDs on the company host", async () => {
    company = false; const b = await app();
    const response = await b.request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: "not JSON" });
    expect(response.status).toBe(401); expect(b.service.authorize).not.toHaveBeenCalled(); expect(b.authenticate).not.toHaveBeenCalled(); expect(b.staging.create).not.toHaveBeenCalled();
  });
  it("authenticates and authorizes before the local manifest parser consumes malformed or oversized JSON", async () => {
    const b = await app({ deny: true });
    for (const body of ["not JSON", JSON.stringify({ padding: "x".repeat(20 * 1024) })]) {
      const response = await b.request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body }); expect(response.status).toBe(404);
    }
    expect(b.service.authorize).toHaveBeenCalledTimes(2); expect(b.staging.create).not.toHaveBeenCalled(); expect(b.general).not.toHaveBeenCalled();
  });
  it("enforces 16 KiB metadata and safe JSON errors despite the later general 50 MB parser", async () => {
    const b = await app();
    const oversized = await b.request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ padding: "x".repeat(20 * 1024) }) }); expect(oversized.status).toBe(413); expect((await oversized.json()).error).toBe("UPLOAD_LIMIT");
    const broken = await b.request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: "<!html>not JSON" }); expect(broken.status).toBe(400); const text = await broken.text(); expect(text).toContain("Upload metadata must be valid JSON"); expect(text).not.toMatch(/Unexpected|<!html>|SyntaxError/);
    expect(b.staging.create).not.toHaveBeenCalled(); expect(b.general).not.toHaveBeenCalled();
  });
  it("denies unrelated company methods before body parsing and still admits matching legacy Claims transport on its own host", async () => {
    const b = await app(); const unrelated = await b.request(`${path}/${SESSION}/chunks/0`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: "not JSON" }); expect(unrelated.status).toBe(404); expect(b.service.authorize).not.toHaveBeenCalled();
    company = false; mocks.google.mockResolvedValue(null); mocks.claims.mockResolvedValue(claims);
    const legacy = await b.request(path, { method: "POST", headers: { Origin: "https://whipclaimsivr.com", "x-forwarded-host": "whipclaimsivr.com", "Content-Type": "application/json" }, body: JSON.stringify(manifest) });
    expect(legacy.status).toBe(201); expect(b.staging.create).toHaveBeenCalledWith(expect.objectContaining({ user: claims, userClaims: claims, workspaceUser: null }), ID, manifest);
  });
});
