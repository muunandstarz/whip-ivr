import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import express, { type Request } from "express";
import { createServer, type Server } from "node:http";
import { File } from "node:buffer";
import { randomBytes, randomUUID, webcrypto } from "node:crypto";
import sharp from "sharp";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { TRPCError } from "@trpc/server";
import { emptyAttachments, initialTLDraft, type AttachmentSlot } from "../shared/avowprint";
import { AVOW_UPLOAD_CHUNK_BYTES, AVOW_UPLOAD_TTL_MS, avowUploadChunks, type AvowUploadManifest } from "../shared/avowUpload";
import { AVOW_ARTIFACT_RANGE_BYTES } from "../shared/avowArtifactTransport";
import type { AvowAssetRow, AvowDocumentRow, AvowEventRow, AvowVersionRow } from "../drizzle/avowprintSchema";
import { registerAvowPrintApi } from "./avowprintApi";
import { createAvowPrintService, decryptAvowBytes, sha256, type AvowContext, type AvowRepository } from "./avowprintService";
import { createAvowUploadStaging } from "./avowprintUploads";
import type { UploadChunk, UploadRepository, UploadSession, UploadTransaction } from "./avowprintUploadRepository";
import { uploadAvowAssets } from "../client/src/lib/avowUpload";
import { fetchAvowPdfBytes } from "../client/src/lib/avowArtifactBytes";

// These tests NEVER connect to a database, provider, mailer or customer service.
// The actual routes, parsers, staging service, crypto, PDF ingest and native
// service are real. Only identity and persistence boundaries are synthetic.
beforeAll(() => {
  for (const name of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) expect(process.env[name] ?? "", `${name} must be blank`).toBe("");
});
const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); })));
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
});
export function syntheticUploadRepository() {
  const sessions = new Map<string, UploadSession>(), chunks = new Map<string, UploadChunk>();
  let tail = Promise.resolve();
  const repository: UploadRepository = {
    async exclusive(fn) {
      const before = tail; let release!: () => void; tail = new Promise<void>(resolve => { release = resolve; }); await before;
      const savedSessions = structuredClone(sessions), savedChunks = structuredClone(chunks);
      const clear = async (id: string) => { for (const [key, row] of chunks) if (row.sessionId === id) chunks.delete(key); };
      const tx: UploadTransaction = {
        sessions: async () => structuredClone([...sessions.values()]), session: async id => structuredClone(sessions.get(id)),
        insert: async row => { sessions.set(row.id, structuredClone(row)); },
        patch: async (id, patch) => { Object.assign(sessions.get(id)!, structuredClone(patch)); },
        remove: async id => { await clear(id); sessions.delete(id); },
        chunks: async id => structuredClone([...chunks.values()].filter(row => row.sessionId === id)),
        chunk: async (id, index) => structuredClone(chunks.get(`${id}:${index}`)),
        insertChunk: async row => { chunks.set(`${row.sessionId}:${row.chunkIndex}`, structuredClone(row)); },
        clearChunks: clear,
      };
      try { return await fn(tx); }
      catch (error) { sessions.clear(); chunks.clear(); for (const [k, v] of savedSessions) sessions.set(k, v); for (const [k, v] of savedChunks) chunks.set(k, v); throw error; }
      finally { release(); }
    },
  };
  return { repository, sessions, chunks };
}
async function nativeApp(options: { kind?: "standalone" | "total_loss"; gateway?: boolean } = {}) {
  vi.stubEnv("NODE_ENV", "test"); vi.stubEnv("AVOWPRINT_PUBLIC_ORIGIN", undefined); vi.stubEnv("PUBLIC_APP_URL", undefined);
  vi.stubGlobal("crypto", webcrypto);
  const actor = { id: 1, name: "Synthetic upload owner", role: "user", handlerProfileId: null };
  const context: AvowContext = { user: actor };
  const doc: AvowDocumentRow = { id: randomUUID(), avowId: "AVOW-LARGE-SYNTHETIC", ownerUserId: 1, kind: options.kind ?? "standalone", title: "Noncustomer 200-page fixture", claimNumber: null, revision: 7,
    draft: { tl: options.kind === "total_loss" ? initialTLDraft("2026-12-01") : null, recipients: [], fields: [], routing: "sequential", attachments: emptyAttachments() }, currentVersionId: null, createdAt: 1_800_000_000_000, updatedAt: 1_800_000_000_000 };
  const assets: AvowAssetRow[] = [], versions: AvowVersionRow[] = [], events: AvowEventRow[] = [], objects = new Map<string, Buffer>();
  let deny = false;
  const repository: AvowRepository = {
    document: async (id, user) => id === doc.id && user.id === doc.ownerUserId ? structuredClone(doc) : undefined,
    documents: async () => [], assets: async () => structuredClone(assets), versions: async () => structuredClone(versions), events: async () => structuredClone(events),
    artifact: async id => assets.find(a => a.id === id) ?? versions.find(v => v.id === id),
    insertDocument: async () => { throw new Error("Unexpected document insert"); },
    insertAssets: async rows => { assets.push(...structuredClone(rows)); }, insertVersion: async row => { versions.push(structuredClone(row)); },
    event: async row => { events.push(structuredClone(row)); },
    cas: async (id, revision, patch) => { if (id !== doc.id || revision !== doc.revision) return false; Object.assign(doc, structuredClone(patch)); return true; },
    async transaction(fn) { const snapshot = structuredClone({ doc, assets, versions, events }); try { return await fn(repository); } catch (error) { Object.assign(doc, snapshot.doc); assets.splice(0, assets.length, ...snapshot.assets); versions.splice(0, versions.length, ...snapshot.versions); events.splice(0, events.length, ...snapshot.events); throw error; } },
  };
  const secret = "SYNTHETIC-ISOLATED-LARGE-UPLOAD-KEY-2026";
  const put = vi.fn(async (key: string, bytes: Buffer) => { objects.set(key, Buffer.from(bytes)); return { key }; });
  const read = vi.fn(async (key: string) => { const bytes = objects.get(key); if (!bytes) throw new Error("missing fixture artifact"); return Buffer.from(bytes); });
  const resource = vi.fn(async () => { if (deny) throw new TRPCError({ code: "NOT_FOUND", message: "not found" }); });
  const service = createAvowPrintService({ repository: async () => repository, secret: () => secret, put,
    read,
    permissions: { applications: async () => ({ claimsDesk: true, workspace: false, workspaceAdmin: false, companyOwner: false }), scope: async () => false,
      resource },
  });
  const artifact = vi.spyOn(service, "artifact");
  const upload = vi.spyOn(service, "upload");
  const stagingData = syntheticUploadRepository();
  let clock = 1_800_000_000_000;
  const staging = createAvowUploadStaging({ repository: stagingData.repository, secret: () => secret, now: () => clock });
  const received: { path: string; bytes: number; method: string }[] = [];
  const app = express();
  app.use((req, res, next) => {
    const size = Number(req.headers["content-length"] ?? 0); received.push({ path: req.path, bytes: size, method: req.method });
    // Reproduce the documented upstream body ceiling and its non-JSON failure.
    // This simulator is NOT claimed as a measurement of the deployed ingress.
    if (options.gateway && size > 32 * 1024 * 1024) { res.status(500).type("html").send("<!html><h1>upstream body exceeded</h1>"); return; }
    next();
  });
  registerAvowPrintApi(app, { service, staging, authenticate: async req => req.headers["x-synthetic-unauthenticated"] ? null : { ...actor, id: Number(req.headers["x-synthetic-actor"] ?? 1) } });
  const server = createServer(app); servers.push(server); await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("test listener");
  const origin = `http://127.0.0.1:${address.port}`;
  const base = `${origin}/api/avowprint/documents/${doc.id}`;
  const realFetch = globalThis.fetch.bind(globalThis);
  const request = (path: string, init: RequestInit = {}) => realFetch(path.startsWith("http") ? path : `${base}${path}`, { ...init, headers: { Origin: origin, ...init.headers } });
  function client() { vi.stubGlobal("fetch", (path: string | URL | globalThis.Request, init: RequestInit = {}) => {
    const headers = new Headers(init.headers); headers.set("Origin", origin);
    return realFetch(typeof path === "string" && path.startsWith("/") ? `${origin}${path}` : path, { ...init, headers });
  }); }
  async function create(bytes: Buffer, slot: AttachmentSlot = "document", revision = doc.revision) {
    const manifest: AvowUploadManifest = { revision, slot, files: [{ filename: "synthetic.pdf", size: bytes.length, sha256: sha256(bytes) }] };
    const response = await request("/uploads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(manifest) });
    expect(response.status).toBe(201); return { manifest, ...(await response.json()) as { id: string; expiresAt: number } };
  }
  async function stage(bytes: Buffer, slot: AttachmentSlot = "document", revision = doc.revision) {
    const session = await create(bytes, slot, revision);
    const plan = avowUploadChunks(session.manifest);
    for (let index = 0; index < plan.length; index++) {
      const part = bytes.subarray(plan[index].offset, plan[index].offset + plan[index].size);
      const response = await request(`/uploads/${session.id}/chunks/${index}`, { method: "PUT", headers: { "Content-Type": "application/octet-stream", "X-Avow-Chunk-SHA256": sha256(part) }, body: new Uint8Array(part) }); expect(response.status).toBe(200);
    }
    return session;
  }
  return { actor, context, doc, assets, versions, events, objects, secret, service, upload, put, read, resource, artifact, staging, stagingData, origin, base, request, received, create, stage, client,
    setDenied(value: boolean) { deny = value; }, advance(ms: number) { clock += ms; } };
}
let textPdf: Buffer;
async function textFixture(pages = 200) {
  if (pages === 200 && textPdf) return textPdf;
  const pdf = await PDFDocument.create(); const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let index = 1; index <= pages; index++) {
    const page = pdf.addPage([612, 792]);
    page.drawText(`NONCUSTOMER SYNTHETIC PRACTICE DOCUMENT - page ${index} of ${pages}`, { x: 36, y: 752, size: 11, font });
    for (let line = 0; line < 35; line++) page.drawText(`Practice line ${line + 1}: This generated document contains no customer information.`, { x: 36, y: 720 - line * 18, size: 9, font });
  }
  const bytes = Buffer.from(await pdf.save()); if (pages === 200) textPdf = bytes; return bytes;
}
async function largeFixture(pages = 200) {
  const pdf = await PDFDocument.create(); const font = await pdf.embedFont(StandardFonts.Helvetica);
  // Independent JPEG-backed pages model image-heavy scanned/photo exhibits.
  // These are real embedded image objects, NOT trailing junk or PDF padding.
  for (let index = 1; index <= pages; index++) {
    const jpeg = await sharp(randomBytes(500 * 500 * 3), { raw: { width: 500, height: 500, channels: 3 } }).jpeg({ quality: 84 }).toBuffer();
    const image = await pdf.embedJpg(jpeg); const page = pdf.addPage([612, 792]);
    page.drawText(`SYNTHETIC IMAGE EXHIBIT ${index} / ${pages} - NO CUSTOMER DATA`, { x: 36, y: 752, size: 11, font });
    page.drawImage(image, { x: 56, y: 180, width: 500, height: 500 });
    page.drawText("Generated image noise represents a photographic exhibit, not a real record.", { x: 36, y: 140, size: 9, font });
  }
  return Buffer.from(await pdf.save());
}

describe("real bounded 200-page upload and native PDF generation", () => {
  it("uploads, retains, generates and privately reads an exact 200-page text original", async () => {
    const b = await nativeApp({ gateway: true }); const bytes = await textFixture(); b.client();
    const started = performance.now();
    const result = await uploadAvowAssets({ id: b.doc.id, revision: 7, slot: "document", append: true, files: [new File([new Uint8Array(bytes)], "200-page-text.pdf") as unknown as globalThis.File] });
    const uploadMs = performance.now() - started; const generateStart = performance.now();
    expect(result.assets[0]).toMatchObject({ pages: 200, size: bytes.length, sha256: sha256(bytes) });
    const generated = await b.service.generate(b.context, { id: b.doc.id, revision: 8 }); const generateMs = performance.now() - generateStart;
    expect(generated.currentVersion).toMatchObject({ pages: 200, size: bytes.length, sha256: sha256(bytes) });
    const source = b.assets[0]; expect(decryptAvowBytes(b.objects.get(source.storageKey)!, source.id, b.secret, source.sha256, source.size).equals(bytes)).toBe(true);
    // Use the actual ID-only authenticated artifact route, no public URL.
    const artifact = await b.request(`${b.origin}/api/avowprint/artifacts/${generated.currentVersion!.id}`);
    expect(artifact.status).toBe(200); expect(Buffer.from(await artifact.arrayBuffer()).equals(bytes)).toBe(true); expect(artifact.headers.get("cache-control")).toContain("private");
    expect(b.upload).toHaveBeenCalledOnce(); expect(b.received.filter(row => row.path.endsWith("/assets"))).toHaveLength(1);
    console.log(JSON.stringify({ fixture: "200-page-text", bytes: bytes.length, pages: 200, uploadMs: Math.round(uploadMs), generateMs: Math.round(generateMs), artifactStatus: artifact.status }));
  }, 120_000);
  it("survives the simulated 32 MiB gateway using real encrypted 4 MiB chunks and preserves >32 MiB / 200 pages through generation", async () => {
    const b = await nativeApp({ gateway: true }); const fixtureStart = performance.now(); const bytes = await largeFixture(); const fixtureMs = performance.now() - fixtureStart;
    expect(bytes.length).toBeGreaterThan(32 * 1024 * 1024); expect(bytes.length).toBeLessThan(50 * 1024 * 1024);
    const legacy = new FormData(); legacy.set("slot", "document"); legacy.set("revision", "7"); legacy.append("files", new Blob([new Uint8Array(bytes)]), "large-original.pdf");
    const rejected = await b.request("/assets", { method: "POST", body: legacy }); expect(rejected.status).toBe(500); expect(await rejected.text()).toMatch(/^<!html>/); expect(b.upload).not.toHaveBeenCalled();
    b.client(); const progress: string[] = []; const started = performance.now();
    const result = await uploadAvowAssets({ id: b.doc.id, revision: 7, slot: "document", append: true, files: [new File([new Uint8Array(bytes)], "200-page-image-exhibits.pdf") as unknown as globalThis.File], onProgress: state => { progress.push(state.phase); } });
    const uploadMs = performance.now() - started;
    expect(result.assets[0]).toMatchObject({ pages: 200, size: bytes.length, sha256: sha256(bytes) });
    const generatedStart = performance.now(); const generated = await b.service.generate(b.context, { id: b.doc.id, revision: 8 }); const generateMs = performance.now() - generatedStart;
    expect(generated.currentVersion).toMatchObject({ pages: 200, size: bytes.length, sha256: sha256(bytes) });
    const source = b.assets[0], version = b.versions[0];
    const clamped = await b.request(`${b.origin}/api/avowprint/artifacts/${version.id}`, { headers: { Range: `bytes=0-${bytes.length - 1}` } });
    expect(clamped.status).toBe(206); expect(clamped.headers.get("content-length")).toBe(String(AVOW_ARTIFACT_RANGE_BYTES));
    expect(Buffer.from(await clamped.arrayBuffer()).equals(bytes.subarray(0, AVOW_ARTIFACT_RANGE_BYTES))).toBe(true);
    expect(decryptAvowBytes(b.objects.get(source.storageKey)!, source.id, b.secret, source.sha256, source.size).equals(bytes)).toBe(true);
    expect(decryptAvowBytes(b.objects.get(version.storageKey)!, version.id, b.secret, version.sha256, version.size).equals(bytes)).toBe(true);
    expect(b.upload).toHaveBeenCalledOnce(); expect(b.stagingData.chunks.size).toBe(0); expect([...b.stagingData.sessions.values()][0]).toMatchObject({ status: "completed", size: 0, committedRevision: 8 });
    b.read.mockClear(); b.resource.mockClear(); b.artifact.mockClear();
    const accessEventsBefore = b.events.filter(row => row.type === "artifact_access").length;
    const previewStart = performance.now();
    const previewBytes = await fetchAvowPdfBytes(`/api/avowprint/artifacts/${version.id}`);
    const previewMs = performance.now() - previewStart;
    expect(Buffer.from(previewBytes).equals(bytes)).toBe(true);
    expect((await PDFDocument.load(previewBytes)).getPageCount()).toBe(200);
    expect(b.received.filter(row => row.path.endsWith(`/artifacts/${version.id}`))).toHaveLength(3);
    expect(b.artifact).toHaveBeenCalledTimes(2); expect(b.read).toHaveBeenCalledTimes(2);
    expect(b.resource.mock.calls.length).toBeGreaterThanOrEqual(6);
    expect(b.events.filter(row => row.type === "artifact_access")).toHaveLength(accessEventsBefore + 2);
    const requests = b.received.filter(row => !row.path.endsWith("/assets")); expect(Math.max(...requests.map(row => row.bytes))).toBeLessThanOrEqual(AVOW_UPLOAD_CHUNK_BYTES);
    expect(requests.filter(row => row.method === "PUT")).toHaveLength(9);
    expect(requests.filter(row => row.path.endsWith("/commit"))).toHaveLength(1); expect(progress.at(-1)).toBe("processing");
    console.log(JSON.stringify({ fixture: "200-page-image-exhibits", bytes: bytes.length, pages: 200, fixtureMs: Math.round(fixtureMs), uploadMs: Math.round(uploadMs), generateMs: Math.round(generateMs), previewMs: Math.round(previewMs), previewRanges: 2, previewStorageReads: b.read.mock.calls.length, maxResponseBytes: AVOW_ARTIFACT_RANGE_BYTES, chunks: requests.filter(row => row.method === "PUT").length, maxRequestBytes: Math.max(...requests.map(row => row.bytes)), ingress: "simulated 32 MiB ceiling, not production measurement" }));
    expect(uploadMs).toBeLessThan(125_000); expect(generateMs).toBeLessThan(125_000);
  }, 240_000);
});

describe("native artifact strict bounded private ranges", () => {
  it.each([40, 100])("reads an ordinary %i-page / 5–20 MiB image PDF with one authenticated native storage read", async pages => {
    const b = await nativeApp(); const bytes = await largeFixture(pages);
    expect(bytes.length).toBeGreaterThan(5 * 1024 * 1024); expect(bytes.length).toBeLessThanOrEqual(AVOW_ARTIFACT_RANGE_BYTES);
    const session = await b.stage(bytes); const saved = await b.request(`/uploads/${session.id}/commit`, { method: "POST" }); expect(saved.status).toBe(200);
    b.client(); b.read.mockClear(); b.resource.mockClear(); b.artifact.mockClear();
    const before = b.events.filter(row => row.type === "artifact_access").length;
    const started = performance.now(); const preview = await fetchAvowPdfBytes(`/api/avowprint/artifacts/${b.assets[0].id}`); const previewMs = performance.now() - started;
    expect(Buffer.from(preview).equals(bytes)).toBe(true); expect((await PDFDocument.load(preview)).getPageCount()).toBe(pages);
    expect(b.artifact).toHaveBeenCalledOnce(); expect(b.read).toHaveBeenCalledOnce(); expect(b.resource.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(b.events.filter(row => row.type === "artifact_access")).toHaveLength(before + 1);
    console.log(JSON.stringify({ fixture: "ordinary-image-pdf", bytes: bytes.length, pages, previewMs: Math.round(previewMs), previewRanges: 1, previewStorageReads: b.read.mock.calls.length }));
  }, 120_000);
  it("returns exact private byte intervals with immutable hash, EOF clamping and no public location", async () => {
    const b = await nativeApp(); const bytes = await textFixture(1), session = await b.stage(bytes);
    const saved = await b.request(`/uploads/${session.id}/commit`, { method: "POST" }); expect(saved.status).toBe(200);
    const url = `${b.origin}/api/avowprint/artifacts/${b.assets[0].id}`;
    const response = await b.request(url, { headers: { Range: "bytes=0-127" } });
    expect(response.status).toBe(206); expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(response.headers.get("content-range")).toBe(`bytes 0-127/${bytes.length}`); expect(response.headers.get("content-length")).toBe("128");
    expect(response.headers.get("x-avow-sha256")).toBe(sha256(bytes)); expect(response.headers.get("etag")).toBe(`"${sha256(bytes)}"`);
    expect(response.headers.get("cache-control")).toContain("private, no-store"); expect(response.headers.get("location")).toBeNull();
    expect(Buffer.from(await response.arrayBuffer()).equals(bytes.subarray(0, 128))).toBe(true);
    const eof = await b.request(url, { headers: { Range: `bytes=${bytes.length - 10}-${bytes.length + 1000}` } });
    expect(eof.status).toBe(206); expect(eof.headers.get("content-range")).toBe(`bytes ${bytes.length - 10}-${bytes.length - 1}/${bytes.length}`); expect((await eof.arrayBuffer()).byteLength).toBe(10);
  });
  it("rejects malformed, multiple, suffix, unsafe and out-of-bounds intervals without releasing bytes", async () => {
    const b = await nativeApp(); const bytes = await textFixture(1), session = await b.stage(bytes);
    await b.request(`/uploads/${session.id}/commit`, { method: "POST" }); const url = `${b.origin}/api/avowprint/artifacts/${b.assets[0].id}`;
    for (const range of ["bytes=0-1,3-4", "bytes=-128", "bytes=0-", "bytes=1-0", "bytes=01-10", "bytes=9007199254740992-9007199254740993", `bytes=${bytes.length}-${bytes.length + 1}`, "items=0-1"]) {
      const response = await b.request(url, { headers: { Range: range } }); expect(response.status, range).toBe(416); expect(response.headers.get("content-range")).toBe(`bytes */${bytes.length}`); expect((await response.arrayBuffer()).byteLength).toBe(0);
    }
  });
  it("rechecks current native ACL for every range and never treats an ETag as authorization", async () => {
    const b = await nativeApp(); const bytes = await textFixture(1), session = await b.stage(bytes);
    await b.request(`/uploads/${session.id}/commit`, { method: "POST" }); const url = `${b.origin}/api/avowprint/artifacts/${b.assets[0].id}`;
    expect((await b.request(url, { headers: { Range: "bytes=0-15" } })).status).toBe(206); b.setDenied(true);
    const revoked = await b.request(url, { headers: { Range: "bytes=16-31", "If-Range": `"${sha256(bytes)}"` } }); expect(revoked.status).toBe(404); expect(revoked.headers.get("x-avow-sha256")).toBeNull();
  });
});

describe("upload staging security and final-mutation fences", () => {
  it("binds sessions to current document, owner and identity realm before consuming chunk bytes", async () => {
    const b = await nativeApp(); const bytes = await textFixture(1), session = await b.create(bytes);
    const headers = { "Content-Type": "application/octet-stream", "X-Avow-Chunk-SHA256": sha256(bytes) };
    for (const extra of [{ "x-synthetic-actor": "2" }, { "x-synthetic-unauthenticated": "1" }] as Record<string, string>[]) {
      const response = await b.request(`/uploads/${session.id}/chunks/0`, { method: "PUT", headers: { ...headers, ...extra }, body: new Uint8Array(bytes) }); expect([401, 404]).toContain(response.status);
    }
    const wrongDoc = await b.request(`${b.origin}/api/avowprint/documents/${randomUUID()}/uploads/${session.id}/chunks/0`, { method: "PUT", headers, body: new Uint8Array(bytes) }); expect(wrongDoc.status).toBe(404);
    await expect(b.staging.status({ user: { ...b.actor, avowGoogleVerified: true } }, b.doc.id, session.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const cross = await b.request(`/uploads/${session.id}/chunks/0`, { method: "PUT", headers: { ...headers, Origin: "https://attacker.invalid" }, body: new Uint8Array(bytes) }); expect(cross.status).toBe(403);
    expect(b.stagingData.chunks.size).toBe(0); expect(b.put).not.toHaveBeenCalled();
  });
  it("rejects malformed manifests, oversized chunks and broken chunk integrity before native service writes", async () => {
    const b = await nativeApp(); const bytes = await textFixture(1), session = await b.create(bytes);
    const wrongManifest = await b.request("/uploads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...session.manifest, url: "https://attacker.invalid" }) }); expect(wrongManifest.status).toBe(400);
    const incomplete = await b.request(`/uploads/${session.id}/commit`, { method: "POST" }); expect(incomplete.status).toBe(400);
    const broken = await b.request(`/uploads/${session.id}/chunks/0`, { method: "PUT", headers: { "Content-Type": "application/octet-stream", "X-Avow-Chunk-SHA256": "0".repeat(64) }, body: new Uint8Array(bytes) }); expect(broken.status).toBe(400);
    const oversized = await b.request(`/uploads/${session.id}/chunks/0`, { method: "PUT", headers: { "Content-Type": "application/octet-stream", "X-Avow-Chunk-SHA256": "0".repeat(64) }, body: Buffer.alloc(AVOW_UPLOAD_CHUNK_BYTES + 1) }); expect(oversized.status).toBe(413);
    expect(b.put).not.toHaveBeenCalled(); expect(b.upload).not.toHaveBeenCalled(); expect(b.doc.revision).toBe(7);
  });
  it("detects tampering of encrypted chunks and original-file manifest hashes without admitting a source", async () => {
    const b = await nativeApp(); const bytes = await textFixture(1), session = await b.stage(bytes);
    const chunk = [...b.stagingData.chunks.values()][0]; chunk.ciphertext = Buffer.alloc(Buffer.from(chunk.ciphertext, "base64").length).toString("base64");
    const tampered = await b.request(`/uploads/${session.id}/commit`, { method: "POST" }); expect(tampered.status).toBe(500);
    expect(b.upload).not.toHaveBeenCalled(); expect(b.put).not.toHaveBeenCalled(); expect(b.doc.revision).toBe(7);
    await b.staging.cancel(b.context, b.doc.id, session.id);
    const wrongHash = await b.stage(bytes); b.stagingData.sessions.get(wrongHash.id)!.manifest.files[0].sha256 = "0".repeat(64);
    const mismatch = await b.request(`/uploads/${wrongHash.id}/commit`, { method: "POST" }); expect(mismatch.status).toBe(400); expect(b.upload).not.toHaveBeenCalled();
  });
  it("rechecks live authorization at final commit and does not bypass revision CAS", async () => {
    const b = await nativeApp(); const bytes = await textFixture(1), session = await b.stage(bytes);
    b.setDenied(true); const denied = await b.request(`/uploads/${session.id}/commit`, { method: "POST" }); expect(denied.status).toBe(404); expect(b.upload).not.toHaveBeenCalled();
    b.setDenied(false); b.doc.revision = 8;
    const stale = await b.request(`/uploads/${session.id}/commit`, { method: "POST" }); expect(stale.status).toBe(409); expect(b.put).not.toHaveBeenCalled(); expect(b.assets).toEqual([]);
    const repeat = await b.request(`/uploads/${session.id}/commit`, { method: "POST" }); expect(repeat.status).toBe(409); expect(b.upload).toHaveBeenCalledOnce();
  });
  it("singleflights concurrent final commits and keeps the completed session non-replayable", async () => {
    const b = await nativeApp(); const bytes = await textFixture(1), session = await b.stage(bytes);
    const responses = await Promise.all([b.request(`/uploads/${session.id}/commit`, { method: "POST" }), b.request(`/uploads/${session.id}/commit`, { method: "POST" })]);
    expect(responses.map(response => response.status).sort()).toEqual([200, 409]); expect(b.upload).toHaveBeenCalledOnce(); expect(b.doc.revision).toBe(8); expect(b.assets).toHaveLength(1);
    const cancel = await b.request(`/uploads/${session.id}`, { method: "DELETE" }); expect(cancel.status).toBe(409);
  });
  it("expires and cancels staging, removes ciphertext, and never releases a final claim for replay", async () => {
    const b = await nativeApp(); const bytes = await textFixture(1), session = await b.stage(bytes);
    expect([...b.stagingData.chunks.values()][0].ciphertext).not.toContain("%PDF");
    const cancelled = await b.request(`/uploads/${session.id}`, { method: "DELETE" }); expect(cancelled.status).toBe(200); expect(b.stagingData.chunks.size).toBe(0);
    const expired = await b.stage(bytes); b.advance(AVOW_UPLOAD_TTL_MS + 1);
    const commit = await b.request(`/uploads/${expired.id}/commit`, { method: "POST" }); expect(commit.status).toBe(404);
    await b.create(bytes); expect(b.stagingData.sessions.has(expired.id)).toBe(false); expect(b.stagingData.chunks.size).toBe(0); expect(b.upload).not.toHaveBeenCalled();
  });
  it("bounds per-actor and global reservations atomically, including parallel requests", async () => {
    const b = await nativeApp(); const bytes = await textFixture(1);
    const sessions = await Promise.all([b.create(bytes), b.create(bytes)]); expect(sessions).toHaveLength(2);
    const response = await b.request("/uploads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sessions[0].manifest) }); expect(response.status).toBe(429);
    expect(b.stagingData.sessions.size).toBe(2); expect(b.stagingData.chunks.size).toBe(0);
  });
  it("enforces the 512 MiB global reservation across actors without buffering incoming declared files", async () => {
    const b = await nativeApp();
    const manifest: AvowUploadManifest = { revision: 7, slot: "document", files: [0, 1].map(index => ({ filename: `declared-${index}.pdf`, size: 50 * 1024 * 1024, sha256: "a".repeat(64) })) };
    for (let actor = 1; actor <= 5; actor++) await b.staging.create({ user: { ...b.actor, id: actor } }, b.doc.id, manifest);
    await expect(b.staging.create({ user: { ...b.actor, id: 6 } }, b.doc.id, manifest)).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(b.stagingData.sessions.size).toBe(5); expect(b.stagingData.chunks.size).toBe(0); expect(b.put).not.toHaveBeenCalled();
  });
  it("releases active quota after confirmed commits while retaining terminal non-replayable metadata", async () => {
    const b = await nativeApp(); const bytes = await textFixture(1);
    for (let index = 0; index < 3; index++) {
      const session = await b.stage(bytes); const response = await b.request(`/uploads/${session.id}/commit`, { method: "POST" }); expect(response.status).toBe(200);
      const replay = await b.request(`/uploads/${session.id}/commit`, { method: "POST" }); expect(replay.status).toBe(409);
    }
    expect(b.upload).toHaveBeenCalledTimes(3); expect(b.stagingData.sessions.size).toBe(3); expect(b.stagingData.chunks.size).toBe(0);
  });
  it("preserves the 250-page contract and TL slot rules through the same staged normal-service path", async () => {
    const b = await nativeApp(); const bytes = await textFixture(251), session = await b.stage(bytes);
    const response = await b.request(`/uploads/${session.id}/commit`, { method: "POST" }); expect(response.status).toBe(400); expect(b.put).not.toHaveBeenCalled(); expect(b.doc.revision).toBe(7);
    const tl = await nativeApp({ kind: "total_loss" }); const one = await textFixture(1), tlSession = await tl.stage(one, "ccc");
    const accepted = await tl.request(`/uploads/${tlSession.id}/commit`, { method: "POST" }); expect(accepted.status).toBe(200); expect(tl.assets[0].slot).toBe("ccc"); expect(tl.doc.draft.attachments.ccc).toEqual([tl.assets[0].id]);
  }, 120_000);
});
