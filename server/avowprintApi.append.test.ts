import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { createServer, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import { registerAvowPrintApi } from "./avowprintApi";
import type { avowPrintService } from "./avowprintService";
const servers: Server[] = [];
beforeEach(() => { vi.stubEnv("NODE_ENV", "test"); vi.stubEnv("AVOWPRINT_PUBLIC_ORIGIN", undefined); vi.stubEnv("PUBLIC_APP_URL", undefined); });
afterEach(async () => { await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); }))); vi.unstubAllEnvs(); });
async function app() {
  const service = { authorize: vi.fn(async () => undefined), upload: vi.fn(async (_context: unknown, _input: unknown) => ({ id: "synthetic", revision: 2 })) };
  const authenticate = vi.fn(async () => ({ id: 7, name: "Synthetic employee", role: "user" }));
  const instance = express(); registerAvowPrintApi(instance, { authenticate, service: service as unknown as typeof avowPrintService });
  const server = createServer(instance); servers.push(server); await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("synthetic server");
  return { service, origin: `http://127.0.0.1:${address.port}` };
}
function form(append?: string, slot = "document") {
  const body = new FormData(); body.append("slot", slot); body.append("revision", "1");
  body.append("files", new Blob(["%PDF-test-only"]), "first.pdf");
  body.append("files", new Blob(["%PDF-test-only-2"]), "second.pdf");
  if (append !== undefined) body.append("append", append); return body;
}
describe("document-only multipart append", () => {
  it.each(["true", "false"])("passes the explicit %s boolean and ordered files into the guarded native service", async append => {
    const b = await app(), id = randomUUID();
    const response = await fetch(`${b.origin}/api/avowprint/documents/${id}/assets`, { method: "POST", headers: { Origin: b.origin }, body: form(append) });
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("no-store");
    expect(b.service.upload.mock.calls[0][1]).toEqual({ id, slot: "document", revision: 1, append: append === "true", files: [{ filename: "first.pdf", bytes: Buffer.from("%PDF-test-only") }, { filename: "second.pdf", bytes: Buffer.from("%PDF-test-only-2") }] });
    expect(b.service.authorize).toHaveBeenCalledOnce();
  });
  it.each(["TRUE", "1", "", "yes", "true,false"])("rejects malformed append %j before native upload", async append => {
    const b = await app(); const response = await fetch(`${b.origin}/api/avowprint/documents/${randomUUID()}/assets`, { method: "POST", headers: { Origin: b.origin }, body: form(append) });
    expect(response.status).toBe(400); expect(b.service.upload).not.toHaveBeenCalled();
  });
  it.each(["true", "false"])("rejects document-only option %s in a Total Loss slot", async append => {
    const b = await app(); const response = await fetch(`${b.origin}/api/avowprint/documents/${randomUUID()}/assets`, { method: "POST", headers: { Origin: b.origin }, body: form(append, "ccc") });
    expect(response.status).toBe(400); expect(b.service.upload).not.toHaveBeenCalled();
  });
  it("rejects duplicate and unknown multipart fields instead of taking the first value", async () => {
    const b = await app();
    for (const field of ["append", "url"]) {
      const body = form("true"); body.append(field, "false");
      const response = await fetch(`${b.origin}/api/avowprint/documents/${randomUUID()}/assets`, { method: "POST", headers: { Origin: b.origin }, body });
      expect(response.status).toBe(400);
    }
    expect(b.service.upload).not.toHaveBeenCalled();
  });
});
