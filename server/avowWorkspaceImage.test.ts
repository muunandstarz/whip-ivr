import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { PDFDocument, PDFName, PDFNumber, PDFRawStream } from "pdf-lib";
import sharp from "sharp";
import { inspectWorkspaceImage, workspaceImagePdf, MAX_WORKSPACE_IMAGE_PIXELS } from "./avowWorkspaceImage";
import { validateAvowSignablePdf } from "./avowprintSeal";
import { assembleWorkspacePacket } from "./avowWorkspacePacket";
import { createAvowPrintService, decryptAvowBytes, sha256, type AvowContext, type AvowPermissionPolicy, type AvowRepository } from "./avowprintService";
import type { AvowAssetRow, AvowDocumentRow, AvowEventRow, AvowVersionRow } from "../drizzle/avowprintSchema";

const copy = <T>(x: T): T => x === undefined ? x : JSON.parse(JSON.stringify(x));
const context = (id = 1, verified = true): AvowContext => ({ user: { id, role: "user", name: "Synthetic sender", ...(verified ? { avowGoogleVerified: true as const } : {}) }, req: { headers: {} } });
const secret = "SYNTHETIC-IMAGE-TEST-KEY-NEVER-DEPLOYED";
async function image(format: "png" | "jpeg" = "png", width = 40, height = 20) {
  return sharp({ create: { width, height, channels: 3, background: { r: 24, g: 120, b: 200 } } })[format]().toBuffer();
}
async function pdf(width = 300, height = 400, pages = 1) {
  const document = await PDFDocument.create();
  for (let i = 0; i < pages; i++) document.addPage([width, height]);
  return Buffer.from(await document.save());
}
function backend(company = true, withPolicy = true) {
  const state = { docs: [] as AvowDocumentRow[], assets: [] as AvowAssetRow[], versions: [] as AvowVersionRow[], events: [] as AvowEventRow[] };
  let failCAS = false;
  const repo: AvowRepository = {
    document: vi.fn(async (id, actor) => copy(state.docs.find(d => d.id === id && (d.ownerUserId === actor.id || actor.role === "admin")))),
    documents: vi.fn(async () => copy(state.docs)),
    registerWorkspaceDocument: vi.fn(async () => undefined),
    assets: vi.fn(async id => copy(state.assets.filter(a => a.documentId === id))),
    versions: vi.fn(async id => copy(state.versions.filter(a => a.documentId === id))),
    events: vi.fn(async id => copy(state.events.filter(a => a.documentId === id))),
    artifact: vi.fn(async id => copy(state.assets.find(a => a.id === id) ?? state.versions.find(a => a.id === id))),
    insertDocument: vi.fn(async row => { state.docs.push(copy(row)); }),
    insertAssets: vi.fn(async rows => { state.assets.push(...copy(rows)); }),
    insertVersion: vi.fn(async row => { state.versions.push(copy(row)); }),
    event: vi.fn(async row => { state.events.push(copy(row)); }),
    cas: vi.fn(async (id, revision, patch) => { const doc = state.docs.find(d => d.id === id && d.revision === revision); if (!doc || failCAS) return false; Object.assign(doc, copy(patch)); return true; }),
    transaction: vi.fn(async fn => { const old = copy(state); try { return await fn(repo); } catch (error) { Object.assign(state, old); throw error; } }),
  };
  const permissions: AvowPermissionPolicy = {
    applications: vi.fn(async () => ({ workspace: true, claimsDesk: true, workspaceAdmin: false, companyOwner: false })),
    scope: vi.fn(async () => company),
    // Service ownership and verified image proof are also tested independently
    // of this injected synthetic resource policy; production never skips it.
    resource: vi.fn(async () => undefined),
  };
  const objects = new Map<string, Buffer>();
  const put = vi.fn(async (key: string, bytes: Buffer, mime: string) => { expect(mime).toBe("application/octet-stream"); objects.set(key, Buffer.from(bytes)); return { key }; });
  const read = vi.fn(async (key: string) => { const bytes = objects.get(key); if (!bytes) throw new Error("missing synthetic object"); return Buffer.from(bytes); });
  const render = vi.fn(async () => ({ bytes: await pdf(), pages: 1, suggestedFields: [] }));
  const service = createAvowPrintService({ repository: async () => repo, ...(withPolicy ? { permissions } : {}), put, read, render, secret: () => secret, id: randomUUID, now: () => 1_800_000_000_000 });
  return { service, state, repo, permissions, put, read, objects, render, failCAS() { failCAS = true; } };
}
function crc32(bytes: Buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) { c ^= bytes[i]; for (let b = 0; b < 8; b++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(name: string, data: Buffer) {
  const output = Buffer.alloc(data.length + 12); output.writeUInt32BE(data.length); output.write(name, 4); data.copy(output, 8); output.writeUInt32BE(crc32(output.subarray(4, output.length - 4)), output.length - 4); return output;
}
function apng(bytes: Buffer) {
  const data = Buffer.alloc(8); data.writeUInt32BE(2, 0);
  return Buffer.concat([bytes.subarray(0, 33), chunk("acTL", data), bytes.subarray(33)]);
}
async function imageDimensions(bytes: Buffer) {
  const document = await PDFDocument.load(bytes);
  const dimensions: [number, number][] = [];
  for (const [, object] of document.context.enumerateIndirectObjects()) if (object instanceof PDFRawStream && object.dict.get(PDFName.of("Subtype")) === PDFName.of("Image")) {
    dimensions.push([object.dict.lookup(PDFName.of("Width"), PDFNumber).asNumber(), object.dict.lookup(PDFName.of("Height"), PDFNumber).asNumber()]);
  }
  return { document, dimensions };
}

describe("strict synthetic company image admission", () => {
  it.each(["png", "jpeg"] as const)("fully admits static %s by bytes with one page", async format => {
    const bytes = await image(format);
    expect(await inspectWorkspaceImage(bytes)).toEqual({ mimeType: `image/${format}`, pages: 1 });
    const generated = await workspaceImagePdf(bytes, `image/${format}`);
    expect(generated.pages).toBe(1); expect(await validateAvowSignablePdf(generated.bytes)).toEqual({ pages: 1 });
    const { dimensions, document } = await imageDimensions(generated.bytes);
    expect(dimensions).toContainEqual([40, 20]); expect(document.getPage(0).getRotation().angle).toBe(0);
    expect(document.getPage(0).getWidth()).toBe(792); expect(document.getPage(0).getHeight()).toBe(612);
  });
  it("honours EXIF orientation in embedded pixels without metadata rotation or upscaling", async () => {
    const bytes = await sharp(await image("jpeg", 100, 50)).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const generated = await workspaceImagePdf(bytes, "image/jpeg");
    const { document, dimensions } = await imageDimensions(generated.bytes);
    expect(dimensions).toContainEqual([50, 100]); expect(document.getPage(0).getWidth()).toBe(612);
    expect(await validateAvowSignablePdf(generated.bytes)).toEqual({ pages: 1 });
  });
  it("admits progressive JPEG but rejects concatenated pictures and trailing bytes", async () => {
    const jpeg = await image("jpeg"); const progressive = await sharp(jpeg).jpeg({ progressive: true }).toBuffer();
    expect(await inspectWorkspaceImage(progressive)).toEqual({ mimeType: "image/jpeg", pages: 1 });
    await expect(inspectWorkspaceImage(Buffer.concat([jpeg, jpeg]))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(inspectWorkspaceImage(Buffer.concat([jpeg, Buffer.from([0xff, 0xd9])]))).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
  it("contains a tall image on one page with every pixel retained", async () => {
    const generated = await workspaceImagePdf(await image("png", 100, 2000), "image/png");
    expect((await imageDimensions(generated.bytes)).dimensions).toContainEqual([100, 2000]);
    expect(generated.pages).toBe(1); expect(await validateAvowSignablePdf(generated.bytes)).toEqual({ pages: 1 });
  });
  it("admits transparency without changing original bytes", async () => {
    const original = await sharp({ create: { width: 20, height: 20, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.5 } } }).png().toBuffer();
    const before = Buffer.from(original);
    const generated = await workspaceImagePdf(original, "image/png");
    expect(original).toEqual(before); expect(await validateAvowSignablePdf(generated.bytes)).toEqual({ pages: 1 });
  });
  it("rejects byte-format mismatch and unsupported content, not merely names", async () => {
    for (const bytes of [Buffer.from("<svg><script/></svg>"), Buffer.from("GIF89a"), Buffer.from("https://example.invalid/image.png"), Buffer.from("PK\u0003\u0004fake-docx"), await sharp(await image()).webp().toBuffer()]) {
      await expect(inspectWorkspaceImage(bytes)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    await expect(workspaceImagePdf(await image(), "image/jpeg")).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
  it("rejects complete APNG, truncated PNG/JPEG and corrupt chunk payloads", async () => {
    const png = await image(); const jpeg = await image("jpeg"); const corrupt = Buffer.from(png); corrupt[45] ^= 1;
    for (const bytes of [apng(png), png.subarray(0, png.length - 12), jpeg.subarray(0, jpeg.length - 2), jpeg.subarray(0, 30), corrupt]) {
      await expect(inspectWorkspaceImage(bytes)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
  });
  it("rejects CMYK and multi-picture JPEG", async () => {
    const cmyk = await sharp(await image()).toColourspace("cmyk").jpeg().toBuffer();
    await expect(inspectWorkspaceImage(cmyk)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const jpeg = await image("jpeg"); const segment = Buffer.from([0xff, 0xe2, 0, 6, 77, 80, 70, 0]);
    await expect(inspectWorkspaceImage(Buffer.concat([jpeg.subarray(0, 2), segment, jpeg.subarray(2)]))).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
  it("bounds compressed pixels, dimensions and 50 MB original bytes before PDF creation", async () => {
    expect(MAX_WORKSPACE_IMAGE_PIXELS).toBe(16_000_000);
    const large = await image("png", 4001, 4000);
    await expect(inspectWorkspaceImage(large)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(inspectWorkspaceImage(await image("png", 16001, 1))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(inspectWorkspaceImage(Buffer.alloc(50 * 1024 * 1024 + 1))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(inspectWorkspaceImage(Buffer.alloc(0))).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("company-only native upload and generation", () => {
  it("retains exact original MIME, bytes, encrypted storage and provenance, converting only generation", async () => {
    const b = backend(); const created = await b.service.create({ ...context(), workspace: true }, { kind: "standalone", title: "Synthetic images" });
    const original = await image(); const uploaded = await b.service.upload(context(), { id: created.id, revision: created.revision, slot: "document", files: [{ filename: "misnamed.pdf", bytes: original }], append: true });
    const asset = b.state.assets[0]; expect(asset.mimeType).toBe("image/png"); expect(asset.pages).toBe(1); expect(asset.sha256).toBe(sha256(original)); expect(asset.size).toBe(original.length);
    const container = b.objects.get(asset.storageKey)!; expect(container).not.toEqual(original); expect(decryptAvowBytes(container, asset.id, secret, asset.sha256, asset.size)).toEqual(original);
    expect(b.state.versions).toHaveLength(0); expect((await b.service.artifact(context(), { id: asset.id })).bytes).toEqual(original);
    const frozen = await b.service.generate(context(), { id: created.id, revision: uploaded.revision }); const generated = await b.service.artifact(context(), { id: frozen.currentVersion!.id });
    expect(generated.mimeType).toBe("application/pdf"); expect(await validateAvowSignablePdf(generated.bytes)).toEqual({ pages: 1 }); expect(generated.bytes).not.toEqual(original);
    expect(b.state.assets[0]).toEqual(asset); expect(b.state.versions[0].manifest.attachments).toEqual([{ id: asset.id, slot: "document", sha256: asset.sha256, filename: asset.filename, mimeType: "image/png", pages: 1 }]);
    expect(b.render).not.toHaveBeenCalled(); expect(b.state.events.some(e => ["sent", "completed", "signed"].includes(e.type))).toBe(false);
  });
  it.each(["plain", "caller flag", "no policy", "unverified"])("does not admit images through %s", async mode => {
    const b = backend(mode !== "plain" && mode !== "caller flag", mode !== "no policy");
    const ctx = context(1, mode !== "unverified"); const created = await b.service.create(ctx, { kind: "standalone" });
    await expect(b.service.upload({ ...ctx, workspace: true }, { id: created.id, revision: 1, slot: "document", files: [{ filename: "synthetic.png", bytes: await image() }] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(b.put).not.toHaveBeenCalled(); expect(b.state.assets).toHaveLength(0);
  });
  it("never broadens Total Loss PDF-only slots even with a malformed company registry and caller marker", async () => {
    const b = backend(); const ctx = context(); const created = await b.service.create(ctx, { kind: "total_loss" }); const bytes = await image();
    for (const slot of ["ccc", "poa", "document"] as const) {
      await expect(b.service.upload({ ...ctx, workspace: true }, { id: created.id, revision: 1, slot, files: [{ filename: "image.png", bytes }] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(b.put).not.toHaveBeenCalled(); expect(b.state.assets).toHaveLength(0);
    // License/registration/title already support images. Their 40 MP legacy
    // normalization and source behavior remain independent of company sources.
    const uploaded = await b.service.upload(ctx, { id: created.id, revision: 1, slot: "license", files: [{ filename: "image.png", bytes }] });
    expect(uploaded.assets[0].mimeType).toBe("image/png"); expect((await b.service.artifact(ctx, { id: uploaded.assets[0].id })).bytes).toEqual(bytes);
  });
  it("fails complete mixed batches before any storage, asset IDs, draft or audit writes", async () => {
    const b = backend(); const created = await b.service.create(context(), { kind: "standalone" }); const original = await image(); const before = copy(b.state);
    for (const bad of [apng(original), original.subarray(0, 20), Buffer.from("PK\u0003\u0004fake-docx"), await image("png", 4001, 4000)]) {
      await expect(b.service.upload(context(), { id: created.id, revision: 1, slot: "document", files: [{ filename: "good.png", bytes: original }, { filename: "bad.png", bytes: bad }] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(b.put).not.toHaveBeenCalled(); expect(b.state).toEqual(before);
    }
  });
  it("preserves ordering, workflow assignments, fresh-preview invalidation and frozen history", async () => {
    const b = backend(); const created = await b.service.create(context(), { kind: "standalone" }); const originalPdf = await pdf(300, 400); const png = await image();
    const first = await b.service.upload(context(), { id: created.id, revision: 1, slot: "document", files: [{ filename: "source.pdf", bytes: originalPdf }] });
    const frozen = await b.service.generate(context(), { id: created.id, revision: first.revision }); const history = copy(b.state.versions[0]);
    const historyBytes = (await b.service.artifact(context(), { id: frozen.currentVersion!.id })).bytes; expect(historyBytes).toEqual(originalPdf);
    const appended = await b.service.upload(context(), { id: created.id, revision: frozen.revision, slot: "document", append: true, files: [{ filename: "picture.png", bytes: png }] });
    expect(appended.currentVersion).toBeNull(); expect(appended.draft.attachments.document[0]).toBe(first.assets[0].id);
    const ids = [...appended.draft.attachments.document].reverse(); const draft = copy(appended.draft); draft.attachments.document = ids;
    draft.workflow = { id: randomUUID(), revision: 1, name: "Synthetic workflow", steps: [{ id: "evidence", label: "Evidence", required: true, assetIds: [ids[0]] }] };
    const saved = await b.service.save(context(), { id: created.id, revision: appended.revision, draft });
    const next = await b.service.generate(context(), { id: created.id, revision: saved.revision });
    const document = await PDFDocument.load((await b.service.artifact(context(), { id: next.currentVersion!.id })).bytes);
    expect(document.getPages().map(p => [p.getWidth(), p.getHeight()])).toEqual([[792, 612], [300, 400]]);
    expect(b.state.versions[1].manifest.attachments.map(a => a.id)).toEqual(ids); expect(b.state.versions[1].manifest.draft.workflow).toEqual(draft.workflow);
    expect(b.state.versions[0]).toEqual(history); expect((await b.service.artifact(context(), { id: history.id })).bytes).toEqual(historyBytes);
    const selectedPdf = await b.service.save(context(), { id: created.id, revision: next.revision, draft: { ...next.draft, attachments: { ...next.draft.attachments, document: [first.assets[0].id] }, workflow: undefined } });
    const exact = await b.service.generate(context(), { id: created.id, revision: selectedPdf.revision }); expect((await b.service.artifact(context(), { id: exact.currentVersion!.id })).bytes).toEqual(originalPdf);
  });
  it("rejects wrong owner, stale revision and failed source CAS without metadata replacement", async () => {
    const b = backend(); const created = await b.service.create(context(), { kind: "standalone" }); const bytes = await image();
    await expect(b.service.upload(context(2), { id: created.id, revision: 1, slot: "document", files: [{ filename: "image.png", bytes }] })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(b.service.upload(context(), { id: created.id, revision: 2, slot: "document", files: [{ filename: "image.png", bytes }] })).rejects.toMatchObject({ code: "CONFLICT" }); expect(b.put).not.toHaveBeenCalled();
    b.failCAS(); const before = copy(b.state);
    await expect(b.service.upload(context(), { id: created.id, revision: 1, slot: "document", files: [{ filename: "image.png", bytes }] })).rejects.toMatchObject({ code: "CONFLICT" }); expect(b.state).toEqual(before);
  });
  it("does not normalize retained images for unverified or removed company scope during generation", async () => {
    const b = backend(); const created = await b.service.create(context(), { kind: "standalone" }); const uploaded = await b.service.upload(context(), { id: created.id, revision: 1, slot: "document", files: [{ filename: "image.png", bytes: await image() }] });
    b.read.mockClear(); b.put.mockClear();
    await expect(b.service.generate(context(1, false), { id: created.id, revision: uploaded.revision })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    vi.mocked(b.permissions.scope).mockResolvedValue(false);
    await expect(b.service.generate(context(), { id: created.id, revision: uploaded.revision })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(b.read).not.toHaveBeenCalled(); expect(b.put).not.toHaveBeenCalled(); expect(b.state.versions).toHaveLength(0);
  });
  it("keeps strict active PDF admission intact in mixed packets", async () => {
    const b = backend(); const created = await b.service.create(context(), { kind: "standalone" }); const active = await PDFDocument.create(); active.addPage(); active.catalog.set(PDFName.of("OpenAction"), active.context.obj({ S: PDFName.of("JavaScript") }));
    const uploaded = await b.service.upload(context(), { id: created.id, revision: 1, slot: "document", files: [{ filename: "image.png", bytes: await image() }, { filename: "active.pdf", bytes: Buffer.from(await active.save()) }] }); b.put.mockClear();
    await expect(b.service.generate(context(), { id: created.id, revision: uploaded.revision })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("source “active.pdf” as a supported static signing PDF") });
    expect(b.put).not.toHaveBeenCalled(); expect(b.state.versions).toHaveLength(0);
  });
  it("retains existing packet page and output byte caps without truncation", async () => {
    const imagePage = await workspaceImagePdf(await image(), "image/png");
    await expect(assembleWorkspacePacket([{ filename: "250 pages.pdf", bytes: await pdf(300, 400, 250), pages: 250 }, { filename: "image.png", ...imagePage }])).rejects.toThrow(/250 pages/);
    await expect(assembleWorkspacePacket([{ filename: "oversized.pdf", bytes: Buffer.alloc(150 * 1024 * 1024 + 1), pages: 1 }])).rejects.toThrow(/150 MB/);
  });
});
