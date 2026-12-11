import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { createServer, type Server } from "node:http";
import { TRPCError } from "@trpc/server";
import type { AvowActor } from "./avowprintService";
const mocks = vi.hoisted(() => ({ company: false, resolver: vi.fn(), lookup: vi.fn() }));
vi.mock("./avowPrincipal", () => ({
  getAvowSigningRequestDocumentId: mocks.lookup,
  resolveAvowPrincipal: async (req: unknown, documentId: string, authenticate: (req: unknown) => Promise<AvowActor | null>) => {
    mocks.resolver(req, documentId);
    if (mocks.company) return { actor: { id: 91, avowGoogleVerified: true }, workspace: true, google: true };
    const actor = await authenticate(req);
    return actor ? { actor, workspace: false, google: false } : null;
  },
}));
import { registerAvowPrintSigningApi } from "./avowprintSigningApi";
import type { avowPrintSigningService } from "./avowprintSigningService";
const ID = "10000000-0000-4000-8000-000000000001";
const DOC = "10000000-0000-4000-8000-000000000002";
const source = Buffer.from("%PDF-1.7\nsynthetic immutable sent source\n%%EOF\n");
let server: Server | undefined;
afterEach(async () => {
  if (server) { const closing = new Promise<void>((resolve, reject) => server!.close(e => e ? reject(e) : resolve())); server.closeAllConnections(); await closing; server = undefined; }
  vi.clearAllMocks(); mocks.company = false;
});
async function api(actor: AvowActor | null = { id: 41, role: "user" }) {
  mocks.lookup.mockResolvedValue(DOC);
  const authenticate = vi.fn(async () => actor);
  const teamSource = vi.fn(async () => ({ bytes: source, filename: 'exact-sent"\r\n.pdf', mimeType: "application/pdf", sha256: "a".repeat(64) }));
  const publicDocument = vi.fn(), ownerArtifact = vi.fn();
  const app = express();
  registerAvowPrintSigningApi(app, { authenticate, service: { teamSource, publicDocument, ownerArtifact } as unknown as typeof avowPrintSigningService });
  server = createServer(app); await new Promise<void>(resolve => server!.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw Error("isolated server failed");
  const url = `http://127.0.0.1:${address.port}/api/avowprint/requests/${ID}/source`;
  return { url, authenticate, teamSource, publicDocument, ownerArtifact };
}
describe("authenticated Claims team frozen-source HTTP endpoint", () => {
  it("streams exact source bytes inline, privately, without redirect or public bearer API", async () => {
    const a = await api(); const response = await fetch(a.url, { redirect: "manual" });
    expect(response.status).toBe(200); expect(Buffer.from(await response.arrayBuffer())).toEqual(source);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-length")).toBe(String(source.length));
    expect(response.headers.get("content-disposition")).toBe('inline; filename="exact-sent___.pdf"');
    expect(response.headers.get("cache-control")).toContain("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
    expect(response.headers.get("location")).toBeNull(); expect(response.headers.get("etag")).toBeNull();
    expect(mocks.resolver).toHaveBeenCalledWith(expect.anything(), DOC);
    expect(a.teamSource).toHaveBeenCalledWith(expect.objectContaining({ userClaims: { id: 41, role: "user" }, workspaceUser: null }), { id: ID });
    expect(a.publicDocument).not.toHaveBeenCalled(); expect(a.ownerArtifact).not.toHaveBeenCalled();
  });
  it.each([undefined, `Bearer ${"x".repeat(43)}`])("denies accountless requests including public signer bearer %#", async bearer => {
    const a = await api(null); const response = await fetch(a.url, { headers: bearer ? { authorization: bearer } : {} });
    expect(response.status).toBe(401); expect(await response.text()).not.toContain("%PDF"); expect(a.teamSource).not.toHaveBeenCalled();
  });
  it("rejects company principal instead of falling back to native Claims authentication", async () => {
    const a = await api(); mocks.company = true; const response = await fetch(a.url);
    expect(response.status).toBe(403); expect(a.authenticate).not.toHaveBeenCalled(); expect(a.teamSource).not.toHaveBeenCalled();
  });
  it.each([
    { cookie: "session=synthetic; whip_handler_preview=1" },
    { "x-impersonate-handler-id": "41" }, { "sec-fetch-site": "cross-site" },
    { origin: "https://untrusted.example.test" },
  ])("rejects preview, impersonation and cross-origin before authentication %#", async headers => {
    const a = await api(); const response = await fetch(a.url, { headers });
    expect(response.status).toBe(403); expect(a.authenticate).not.toHaveBeenCalled(); expect(a.teamSource).not.toHaveBeenCalled();
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it.each([{ id: 1, isCron: true }, { id: 1, impersonating: true }, { id: 1, isImpersonating: true }, { id: 1, role: "admin", handlerProfileId: 12 }, { id: 1, avowGoogleVerified: true as const }])("denies invalid/Google-only native accounts %#", async actor => {
    const a = await api(actor); const response = await fetch(a.url);
    expect(response.status).toBe(403); expect(a.teamSource).not.toHaveBeenCalled();
  });
  it("rejects URL capabilities and invalid UUIDs before account lookup", async () => {
    const a = await api();
    expect((await fetch(`${a.url}?token=${"x".repeat(43)}`)).status).toBe(400);
    expect((await fetch(a.url.replace(ID, "invalid"))).status).toBe(400);
    expect(a.authenticate).not.toHaveBeenCalled(); expect(a.teamSource).not.toHaveBeenCalled();
  });
  it("releases no source or internal storage secrets on verification failure", async () => {
    const a = await api(); a.teamSource.mockRejectedValueOnce(new Error("private-storage-url secret-key-material"));
    const response = await fetch(a.url); expect(response.status).toBe(500);
    const body = await response.text(); expect(body).not.toContain("private-storage-url"); expect(body).not.toContain("secret-key"); expect(body).not.toContain("%PDF");
  });
  it("returns read permission denials without bytes or redirection", async () => {
    const a = await api(); a.teamSource.mockRejectedValueOnce(new TRPCError({ code: "FORBIDDEN", message: "Read access unavailable." }));
    const response = await fetch(a.url, { redirect: "manual" }); expect(response.status).toBe(403); expect(response.headers.get("location")).toBeNull(); expect(await response.text()).not.toContain("%PDF");
  });
});
