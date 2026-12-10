import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express, { type Request } from "express";
import { createServer, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { TRPCError } from "@trpc/server";
import { emptyAttachments } from "../shared/avowprint";
import type { AvowAssetRow, AvowDocumentRow, AvowEventRow } from "../drizzle/avowprintSchema";
import { assertAvowSameOrigin, registerAvowPrintApi } from "./avowprintApi";
import { registerStorageProxy } from "./_core/storageProxy";
import { createAvowPrintService, decryptAvowBytes, sha256, type AvowRepository, type avowPrintService } from "./avowprintService";
beforeAll(() => { process.env.DATABASE_URL = ""; });
beforeEach(() => { vi.stubEnv("NODE_ENV", "test"); vi.stubEnv("AVOWPRINT_PUBLIC_ORIGIN", undefined); vi.stubEnv("PUBLIC_APP_URL", undefined); });
const servers: Server[] = [];
afterEach(async () => { await Promise.all(servers.splice(0).map(server => new Promise<void>((resolve, reject) => { server.close(error => error ? reject(error) : resolve()); server.closeAllConnections(); }))); vi.restoreAllMocks(); vi.unstubAllEnvs(); });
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
    const b = await app(); const deniedHeaders: Record<string, string>[] = [{ Origin: "https://attacker.invalid" }, {}]; for (const headers of deniedHeaders) { const response = await fetch(`${b.origin}/api/avowprint/documents/${randomUUID()}/assets`, { method: "POST", headers, body: form() }); expect(response.status).toBe(403); }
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

const registeredOrigins = ["https://whipclaimsivr.com", "https://www.whipclaimsivr.com", "https://whipivr-tyswfku7.manus.space", "https://whipclaimsdesk.manus.space", "https://avowprint.drivewhip.com"];
type OriginRequest = Pick<Request, "headers" | "protocol">;
function originRequest(origin: unknown = registeredOrigins[0], headers: Record<string, unknown> = {}, protocol = "http"): OriginRequest {
  return { protocol, headers: { host: "internal-service:3000", origin, ...headers } as Request["headers"] };
}
function denies(req: OriginRequest) {
  expect(() => assertAvowSameOrigin(req)).toThrow(expect.objectContaining({ code: "FORBIDDEN", message: "A same-origin browser request is required." }));
}
describe("AvowPrint upload production origin policy", () => {
  beforeEach(() => { vi.stubEnv("NODE_ENV", "production"); });
  it.each(registeredOrigins)("allows registered %s behind a rewritten internal Host", origin => {
    expect(() => assertAvowSameOrigin(originRequest(origin, { "sec-fetch-site": "same-origin" }))).not.toThrow();
  });
  it("does not depend on Host or forwarded protocol for a registered production origin", () => {
    expect(() => assertAvowSameOrigin(originRequest(registeredOrigins[0], { host: undefined }))).not.toThrow();
    expect(() => assertAvowSameOrigin(originRequest(registeredOrigins[0], { "x-forwarded-host": "attacker.invalid", forwarded: "host=attacker.invalid;proto=http", "x-forwarded-proto": "http, https" }))).not.toThrow();
  });
  it("gives an explicit canonical AVOWPRINT_PUBLIC_ORIGIN precedence without merging defaults or PUBLIC_APP_URL", () => {
    vi.stubEnv("AVOWPRINT_PUBLIC_ORIGIN", "https://custom.example");
    vi.stubEnv("PUBLIC_APP_URL", "https://secondary.example");
    expect(() => assertAvowSameOrigin(originRequest("https://custom.example"))).not.toThrow();
    for (const origin of [...registeredOrigins, "https://secondary.example", "https://custom.example:8443"]) denies(originRequest(origin));
  });
  it("uses PUBLIC_APP_URL only when the AvowPrint-specific origin is absent", () => {
    vi.stubEnv("PUBLIC_APP_URL", "https://secondary.example");
    expect(() => assertAvowSameOrigin(originRequest("https://secondary.example"))).not.toThrow();
    for (const origin of registeredOrigins) denies(originRequest(origin));
  });
  it("accepts a non-default HTTPS port only when it is explicitly configured and exactly matched", () => {
    vi.stubEnv("AVOWPRINT_PUBLIC_ORIGIN", "https://custom.example:8443");
    expect(() => assertAvowSameOrigin(originRequest("https://custom.example:8443"))).not.toThrow();
    for (const origin of ["https://custom.example", "https://custom.example:8444", "http://custom.example:8443"]) denies(originRequest(origin));
  });
  const invalidConfigurations = ["", " ", "not a URL", "null", "http://whipclaimsivr.com", "https://user@whipclaimsivr.com", "https://user:secret@whipclaimsivr.com", "https://whipclaimsivr.com/", "https://whipclaimsivr.com/path", "https://whipclaimsivr.com?", "https://whipclaimsivr.com?x=1", "https://whipclaimsivr.com#", "https://whipclaimsivr.com#fragment", "https://whipclaimsivr.com:443", "https://whipclaimsivr.com:99999", "https://whipclaimsivr.com,https://www.whipclaimsivr.com", "https://whipclaimsivr.com https://www.whipclaimsivr.com", "https://one.example,two.example", "https://one.example;two.example", "https://bad..example", "https://-bad.example", "https://bad_.example", "HTTPS://whipclaimsivr.com", "https://WHIPCLAIMSIVR.com", " https://whipclaimsivr.com", "https://whipclaimsivr.com\n", "https://whipclaimsivr.com\\"];
  it.each(invalidConfigurations)("fails closed for invalid primary configuration %j even with a valid fallback", configured => {
    vi.stubEnv("AVOWPRINT_PUBLIC_ORIGIN", configured);
    vi.stubEnv("PUBLIC_APP_URL", registeredOrigins[0]);
    denies(originRequest(registeredOrigins[0]));
  });
  it.each(invalidConfigurations)("fails closed for invalid fallback configuration %j instead of using defaults", configured => {
    vi.stubEnv("PUBLIC_APP_URL", configured);
    denies(originRequest(registeredOrigins[0]));
  });
  it("does not let an unused secondary configuration override the valid explicit primary", () => {
    vi.stubEnv("AVOWPRINT_PUBLIC_ORIGIN", "https://custom.example");
    vi.stubEnv("PUBLIC_APP_URL", "invalid");
    expect(() => assertAvowSameOrigin(originRequest("https://custom.example"))).not.toThrow();
  });
  const invalidOrigins: unknown[] = [undefined, null, "", "null", [], [registeredOrigins[0]], [registeredOrigins[0], registeredOrigins[1]], "not a URL", "http://whipclaimsivr.com", "https://user@whipclaimsivr.com", "https://user:secret@whipclaimsivr.com", "https://whipclaimsivr.com/", "https://whipclaimsivr.com/path", "https://whipclaimsivr.com?", "https://whipclaimsivr.com?x=1", "https://whipclaimsivr.com#", "https://whipclaimsivr.com#fragment", "https://whipclaimsivr.com:443", "https://whipclaimsivr.com:8443", "https://WHIPCLAIMSIVR.com", "https://whipclaimsivr.com.attacker.invalid", "https://attacker-whipclaimsivr.com", "https://whipclaimsivr.com@attacker.invalid", "https://whipclaimsivr.com.", "https://whipclaimsivr.com,https://www.whipclaimsivr.com", "https://whipclaimsivr.com https://www.whipclaimsivr.com", "https://whipclaimsivr.com\n", "https://whipclaimsivr.com\\", "data:text/plain,hello", "file://whipclaimsivr.com", "https://internal-service:3000"];
  it.each(invalidOrigins.map(value => [value]))("rejects invalid, noncanonical or unregistered Origin %j", origin => {
    // Set directly: undefined must remain a missing Origin, not a fixture default.
    denies(originRequest(registeredOrigins[0], { origin }));
  });
  it.each(["cross-site", "same-site", "", "SAME-ORIGIN", "same-origin, same-origin", "same-origin, cross-site", "same-origin ", "unexpected", ["same-origin"], ["same-origin", "cross-site"]].map(value => [value]))("rejects denied or malformed fetch metadata %j despite a registered Origin", site => {
    denies(originRequest(registeredOrigins[0], { "sec-fetch-site": site }));
  });
  it.each([undefined, "same-origin", "none"])("treats valid fetch metadata %j as deny-only, never Origin authorization", site => {
    expect(() => assertAvowSameOrigin(originRequest(registeredOrigins[0], { "sec-fetch-site": site }))).not.toThrow();
    denies(originRequest("https://attacker.invalid", { "sec-fetch-site": site }));
    denies(originRequest(registeredOrigins[0], { origin: undefined, "sec-fetch-site": site }));
  });
  it.each([{}, { "x-forwarded-host": "attacker.invalid", "x-forwarded-proto": "https" }, { "x-forwarded-host": "whipclaimsivr.com", "x-forwarded-proto": "https, http" }, { forwarded: 'host="attacker.invalid";proto=https' }])("never expands the production allowlist from request Host or forwarded hints %j", headers => {
    denies(originRequest("https://attacker.invalid", { host: "attacker.invalid", ...headers }));
  });
});

describe("AvowPrint exact development/preview origin policy", () => {
  it.each(["localhost:3000", "127.0.0.1:3000", "[::1]:3000"])("allows local HTTP only for exact Host %s", host => {
    expect(() => assertAvowSameOrigin(originRequest(`http://${host}`, { host }))).not.toThrow();
  });
  it("preserves HTTPS preview termination through a single forwarded protocol", () => {
    const host = "preview.manus.computer";
    expect(() => assertAvowSameOrigin(originRequest(`https://${host}`, { host, "x-forwarded-proto": "https" }))).not.toThrow();
    expect(() => assertAvowSameOrigin(originRequest(`https://${host}`, { host }, "https"))).not.toThrow();
  });
  it.each(["https, http", "http, https", "https, https", "", "HTTPS", "ftp", ["https"], ["https", "http"]].map(value => [value]))("rejects invalid forwarded protocol %j even when direct protocol would match", forwarded => {
    denies(originRequest("https://preview.manus.computer", { host: "preview.manus.computer", "x-forwarded-proto": forwarded }, "https"));
  });
  it("denies nonlocal HTTP even when Host and protocol match", () => {
    denies(originRequest("http://preview.manus.computer", { host: "preview.manus.computer" }));
    denies(originRequest("http://localhost.attacker.invalid", { host: "localhost.attacker.invalid" }));
  });
  it("denies scheme/Host/port mismatch and forged forwarded host", () => {
    for (const req of [
      originRequest("https://preview.manus.computer", { host: "preview.manus.computer" }),
      originRequest("https://preview.manus.computer:8443", { host: "preview.manus.computer", "x-forwarded-proto": "https" }),
      originRequest("https://preview.manus.computer", { host: "internal-service:3000", "x-forwarded-host": "preview.manus.computer", "x-forwarded-proto": "https", forwarded: "host=preview.manus.computer;proto=https" }),
      originRequest("https://preview.manus.computer", { host: ["preview.manus.computer"], "x-forwarded-proto": "https" }),
      originRequest("https://preview.manus.computer", { host: undefined, "x-forwarded-proto": "https" }),
      originRequest("http://localhost:3001", { host: "localhost:3000" }),
      originRequest("http://localhost:3000", { host: "localhost:3000", "x-forwarded-proto": "https" }),
    ]) denies(req);
  });
  it("requires Origin and rejects same-site/cross-site metadata in development too", () => {
    const valid = { host: "localhost:3000" };
    for (const site of ["cross-site", "same-site", "same-origin, same-origin", ["same-origin"]]) denies(originRequest("http://localhost:3000", { ...valid, "sec-fetch-site": site }));
    denies(originRequest("http://localhost:3000", { ...valid, origin: undefined, "sec-fetch-site": "same-origin" }));
  });
});

// Full native service, PDF inspection, encryption and multipart parser. Only the
// identity/repository/storage boundaries are synthetic; no DB/provider is used.
async function nativeUploadApp() {
  const actor = { id: 1, name: "Synthetic native owner", role: "user", handlerProfileId: null };
  const doc: AvowDocumentRow = {
    id: randomUUID(), avowId: "AVOW-SYNTHETIC-UPLOAD", ownerUserId: actor.id, kind: "standalone", title: "Synthetic original", claimNumber: null,
    revision: 7, draft: { tl: null, recipients: [], fields: [], routing: "sequential", attachments: emptyAttachments() }, currentVersionId: null,
    createdAt: 1_800_000_000_000, updatedAt: 1_800_000_000_000,
  };
  const assets: AvowAssetRow[] = [], events: AvowEventRow[] = [];
  const repository: AvowRepository = {
    document: vi.fn(async (id, user) => id === doc.id && (user.id === doc.ownerUserId || user.role === "admin") ? structuredClone(doc) : undefined),
    documents: vi.fn(async () => []), assets: vi.fn(async () => structuredClone(assets)), versions: vi.fn(async () => []), events: vi.fn(async () => structuredClone(events)),
    artifact: vi.fn(async id => assets.find(asset => asset.id === id)),
    insertDocument: vi.fn(async () => { throw new Error("Unexpected document insert"); }),
    insertAssets: vi.fn(async rows => { assets.push(...structuredClone(rows)); }),
    insertVersion: vi.fn(async () => { throw new Error("Unexpected version insert"); }),
    event: vi.fn(async row => { events.push(structuredClone(row)); }),
    cas: vi.fn(async (id, revision, patch) => { if (id !== doc.id || revision !== doc.revision) return false; Object.assign(doc, structuredClone(patch)); return true; }),
    async transaction<T>(fn: (tx: AvowRepository) => Promise<T>) { return fn(repository); },
  };
  const objects = new Map<string, Buffer>();
  const put = vi.fn(async (key: string, bytes: Buffer) => { objects.set(key, Buffer.from(bytes)); return { key }; });
  const read = vi.fn(async (key: string) => { const bytes = objects.get(key); if (!bytes) throw new Error("missing synthetic object"); return Buffer.from(bytes); });
  const secret = "SYNTHETIC-ONLY-UPLOAD-TEST-KEY-2026";
  const service = createAvowPrintService({ repository: async () => repository, put, read, secret: () => secret });
  const authorize = vi.spyOn(service, "authorize"), upload = vi.spyOn(service, "upload");
  const authenticate = vi.fn(async (req: Request) => {
    expect(req.body).toBeUndefined(); expect(req.files).toBeUndefined();
    return actor;
  });
  const finished: { body: unknown; files: unknown }[] = [];
  const instance = express();
  instance.use((req, res, next) => { res.on("finish", () => { finished.push({ body: req.body, files: req.files }); }); next(); });
  registerAvowPrintApi(instance, { authenticate, service });
  const server = createServer(instance); servers.push(server); await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("synthetic server");
  const pdf = await PDFDocument.create(); pdf.addPage([300, 400]);
  const bytes = Buffer.from(await pdf.save());
  function multipart(revision = String(doc.revision), slot = "document", source = bytes) {
    const body = new FormData(); body.append("slot", slot); body.append("revision", revision);
    // Browser-supplied MIME is deliberately wrong: actual bytes must win.
    body.append("files", new Blob([source], { type: "text/plain" }), "synthetic-source.pdf"); return body;
  }
  return { url: `http://127.0.0.1:${address.port}/api/avowprint/documents/${doc.id}/assets`, doc, assets, events, repository, objects, put, read, secret, authorize, upload, authenticate, finished, bytes, multipart };
}

describe("AvowPrint real native multipart upload with production ingress Host rewrite", () => {
  beforeEach(() => { vi.stubEnv("NODE_ENV", "production"); });
  it.each(registeredOrigins)("retains exact standalone original bytes/slot/revision from %s", async origin => {
    const b = await nativeUploadApp();
    const response = await fetch(b.url, { method: "POST", headers: { Origin: origin, Host: "internal-service:3000", "Sec-Fetch-Site": "same-origin", "X-Forwarded-Host": "attacker.invalid", "X-Forwarded-Proto": "http, https", Forwarded: "host=attacker.invalid;proto=http" }, body: b.multipart() });
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("private, no-store");
    const result = await response.json();
    expect(result).toMatchObject({ id: b.doc.id, kind: "standalone", revision: 8, assets: [{ slot: "document", filename: "synthetic-source.pdf", sha256: sha256(b.bytes), size: b.bytes.length, mimeType: "application/pdf", pages: 1 }] });
    expect(result.draft.attachments.document).toEqual([b.assets[0].id]);
    expect(JSON.stringify(result)).not.toMatch(/storageKey|avowprint-private|SYNTHETIC-ONLY-UPLOAD-TEST-KEY/);
    expect(b.authenticate).toHaveBeenCalledOnce(); expect(b.authorize).toHaveBeenCalledOnce(); expect(b.upload).toHaveBeenCalledOnce();
    expect(b.upload).toHaveBeenCalledWith(expect.anything(), { id: b.doc.id, revision: 7, slot: "document", files: [{ filename: "synthetic-source.pdf", bytes: b.bytes }] });
    const asset = b.assets[0];
    expect(b.put).toHaveBeenCalledWith(asset.storageKey, expect.any(Buffer), "application/octet-stream");
    expect(decryptAvowBytes(b.objects.get(asset.storageKey)!, asset.id, b.secret, asset.sha256, asset.size)).toEqual(b.bytes);
    expect(b.events.map(event => event.type)).toEqual(["assets_uploaded"]); expect(b.read).not.toHaveBeenCalled();
  });
  it("rejects missing, forged, malformed and denied-site requests before authentication or multipart consumes the body", async () => {
    const b = await nativeUploadApp();
    const deniedHeaders: Record<string, string>[] = [
      {}, { Origin: "https://attacker.invalid" }, { Origin: `${registeredOrigins[0]}/` }, { Origin: `${registeredOrigins[0]}, ${registeredOrigins[1]}` },
      { Origin: registeredOrigins[0], "Sec-Fetch-Site": "same-site" }, { Origin: registeredOrigins[0], "Sec-Fetch-Site": "cross-site" },
      { Origin: registeredOrigins[0], "Sec-Fetch-Site": "same-origin, same-origin" },
      { Origin: "https://attacker.invalid", Host: "attacker.invalid", "X-Forwarded-Host": "attacker.invalid", "X-Forwarded-Proto": "https", Forwarded: "host=attacker.invalid;proto=https", "Sec-Fetch-Site": "same-origin" },
    ];
    for (const headers of deniedHeaders) {
      const response = await fetch(b.url, { method: "POST", headers: { Host: "internal-service:3000", "Content-Type": "multipart/form-data; boundary=broken", ...headers }, body: "not-valid-multipart" });
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: "FORBIDDEN", message: "A same-origin browser request is required." });
    }
    expect(b.finished).toHaveLength(deniedHeaders.length);
    expect(b.finished.every(req => req.body === undefined && req.files === undefined)).toBe(true);
    expect(b.authenticate).not.toHaveBeenCalled(); expect(b.authorize).not.toHaveBeenCalled(); expect(b.upload).not.toHaveBeenCalled();
    expect(b.repository.document).not.toHaveBeenCalled(); expect(b.put).not.toHaveBeenCalled(); expect(b.doc.revision).toBe(7);
  });
  it("fails closed on invalid configuration before auth or multipart, without reverting to registered origins", async () => {
    const b = await nativeUploadApp(); vi.stubEnv("AVOWPRINT_PUBLIC_ORIGIN", "https://whipclaimsivr.com/path");
    const response = await fetch(b.url, { method: "POST", headers: { Origin: registeredOrigins[0], Host: "internal-service:3000" }, body: b.multipart() });
    expect(response.status).toBe(403); expect(b.authenticate).not.toHaveBeenCalled(); expect(b.put).not.toHaveBeenCalled();
    expect(b.finished).toEqual([{ body: undefined, files: undefined }]);
  });
  it("authorizes native ownership before malformed multipart is parsed", async () => {
    const b = await nativeUploadApp(); b.doc.ownerUserId = 2;
    const response = await fetch(b.url, { method: "POST", headers: { Origin: registeredOrigins[0], Host: "internal-service:3000", "Content-Type": "multipart/form-data; boundary=broken" }, body: "not-valid-multipart" });
    expect(response.status).toBe(404); expect(b.authenticate).toHaveBeenCalledOnce(); expect(b.authorize).toHaveBeenCalledOnce();
    expect(b.upload).not.toHaveBeenCalled(); expect(b.put).not.toHaveBeenCalled(); expect(b.finished).toEqual([{ body: undefined, files: undefined }]);
  });
  it("keeps native revision, slot and file-inspection failures without storing or mutating the draft", async () => {
    const b = await nativeUploadApp();
    for (const [body, status] of [[b.multipart("6"), 409], [b.multipart("7", "ccc"), 400], [b.multipart("7", "document", Buffer.from("not a PDF")), 400], [b.multipart("0"), 400], [b.multipart("2147483647"), 400]] as const) {
      const response = await fetch(b.url, { method: "POST", headers: { Origin: registeredOrigins[0], Host: "internal-service:3000" }, body });
      expect(response.status).toBe(status); expect(JSON.stringify(await response.json())).not.toMatch(/storageKey|avowprint-private|SYNTHETIC-ONLY/);
    }
    expect(b.put).not.toHaveBeenCalled(); expect(b.doc.revision).toBe(7); expect(b.assets).toEqual([]); expect(b.events).toEqual([]);
  });
});
