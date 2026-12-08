import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import express from "express";
import { createServer, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { registerAvowPrintApi } from "./avowprintApi";
import { registerStorageProxy } from "./_core/storageProxy";
import type { avowPrintService } from "./avowprintService";
beforeAll(() => { process.env.DATABASE_URL = ""; });
const servers: Server[] = [];
afterEach(async () => { await Promise.all(servers.splice(0).map(server => new Promise<void>((resolve, reject) => { server.close(error => error ? reject(error) : resolve()); server.closeAllConnections(); }))); vi.restoreAllMocks(); });
async function app(options: { user?: any; deny?: boolean; proxy?: boolean } = {}) {
  const service = { authorize: vi.fn(async () => { if (options.deny) throw new TRPCError({ code: "NOT_FOUND", message: "not found" }); }), upload: vi.fn(async () => ({ id: "test-document", revision: 2 })), artifact: vi.fn(async () => ({ bytes: Buffer.from("%PDF-test-only"), mimeType: "application/pdf", filename: 'test"\r\nunsafe.pdf', sha256: "0".repeat(64) })) };
  const authenticate = vi.fn(async () => options.user === undefined ? { id: 1, name: "Test user", role: "user", handlerProfileId: null } : options.user);
  const instance = express(); registerAvowPrintApi(instance, { authenticate, service: service as unknown as typeof avowPrintService }); if (options.proxy) registerStorageProxy(instance);
  const server = createServer(instance); servers.push(server); await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("test server");
  return { service, authenticate, origin: `http://127.0.0.1:${address.port}` };
}
function form(extra?: string) { const body = new FormData(); body.append("slot", "document"); body.append("revision", "1"); body.append("files", new Blob(["%PDF-test-only"], { type: "application/pdf" }), "test.pdf"); if (extra) body.append(extra, "https://not-fetched.invalid/"); return body; }

describe("AvowPrint private transport", () => {
  it("authenticates and authorizes before malformed multipart is processed", async () => {
    const b = await app({ deny: true });
    const response = await fetch(`${b.origin}/api/avowprint/documents/${randomUUID()}/assets`, { method: "POST", headers: { Origin: b.origin, "Content-Type": "multipart/form-data; boundary=broken" }, body: "not-valid-multipart" });
    expect(response.status).toBe(404); expect(b.service.authorize).toHaveBeenCalledOnce(); expect(b.service.upload).not.toHaveBeenCalled();
  });
  it("rejects preview headers before authentication and storage", async () => {
    const b = await app(); const response = await fetch(`${b.origin}/api/avowprint/documents/${randomUUID()}/assets`, { method: "POST", headers: { Origin: b.origin, "x-impersonate-handler-id": "" }, body: form() });
    expect(response.status).toBe(403); expect(b.authenticate).not.toHaveBeenCalled(); expect(b.service.authorize).not.toHaveBeenCalled();
  });
  it.each([null, { id: -1, role: "user" }, { id: 9, role: "admin", handlerProfileId: 1 }, { id: 1, isImpersonating: true }])("denies invalid native actor before record operations", async user => {
    const b = await app({ user }); const response = await fetch(`${b.origin}/api/avowprint/documents/${randomUUID()}/assets`, { method: "POST", headers: { Origin: b.origin }, body: form() });
    expect([401, 403]).toContain(response.status); expect(b.service.authorize).not.toHaveBeenCalled(); expect(b.service.upload).not.toHaveBeenCalled();
  });
  it("rejects cross-origin and missing-origin writes before authentication", async () => {
    const b = await app(); for (const headers of [{ Origin: "https://attacker.invalid" }, {}]) { const response = await fetch(`${b.origin}/api/avowprint/documents/${randomUUID()}/assets`, { method: "POST", headers, body: form() }); expect(response.status).toBe(403); }
    expect(b.authenticate).not.toHaveBeenCalled();
  });
  it("passes only files/slot/revision and returns full document JSON with no-store", async () => {
    const b = await app(); const id = randomUUID(); const response = await fetch(`${b.origin}/api/avowprint/documents/${id}/assets`, { method: "POST", headers: { Origin: b.origin }, body: form() });
    expect(response.status).toBe(200); expect(await response.json()).toEqual({ id: "test-document", revision: 2 }); expect(response.headers.get("cache-control")).toContain("no-store");
    expect(b.service.upload).toHaveBeenCalledWith(expect.anything(), { id, slot: "document", revision: 1, files: [{ filename: "test.pdf", bytes: Buffer.from("%PDF-test-only") }] });
  });
  it("rejects arbitrary URL fields and wrong multipart file field names", async () => {
    const b = await app(); let response = await fetch(`${b.origin}/api/avowprint/documents/${randomUUID()}/assets`, { method: "POST", headers: { Origin: b.origin }, body: form("url") }); expect(response.status).toBe(400);
    const wrong = new FormData(); wrong.append("file", new Blob(["x"]), "x.pdf"); response = await fetch(`${b.origin}/api/avowprint/documents/${randomUUID()}/assets`, { method: "POST", headers: { Origin: b.origin }, body: wrong }); expect(response.status).toBe(400); expect(b.service.upload).not.toHaveBeenCalled();
  });
  it("serves ID-authorized bytes privately without redirect or storage keys", async () => {
    const b = await app(); const id = randomUUID(); const response = await fetch(`${b.origin}/api/avowprint/artifacts/${id}`);
    expect(response.status).toBe(200); expect(await response.text()).toBe("%PDF-test-only"); expect(response.headers.get("location")).toBeNull(); expect(response.headers.get("cache-control")).toContain("private, no-store"); expect(response.headers.get("x-content-type-options")).toBe("nosniff"); expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin"); expect(response.headers.get("content-disposition")).not.toContain("\r"); expect(b.service.artifact).toHaveBeenCalledWith(expect.anything(), { id });
  });
  it("generic proxy denies private path variants before any network request", async () => {
    const b = await app({ proxy: true }); const actualFetch = fetch; const spy = vi.spyOn(globalThis, "fetch");
    for (const key of ["avowprint-private/test.avowenc", "avowprint-private%2ftest.avowenc", "%61vowprint-private%252ftest.avowenc", "public%5c..%5cavowprint-private%5ctest.avowenc"]) { const response = await actualFetch(`${b.origin}/manus-storage/${key}`, { redirect: "manual" }); expect(response.status).toBe(404); expect(response.headers.get("location")).toBeNull(); }
    expect(spy).not.toHaveBeenCalled();
  });
});
