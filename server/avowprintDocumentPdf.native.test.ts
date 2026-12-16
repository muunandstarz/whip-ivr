import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { PDFDocument, PDFName } from "pdf-lib";
import { createAvowPrintService, sha256, type AvowContext, type AvowRepository } from "./avowprintService";
import { validateAvowSignablePdf } from "./avowprintSeal";

async function taggedSource() {
  const doc = await PDFDocument.create(), page = doc.addPage([400, 600]);
  page.drawText("Synthetic native tagged release wording.", { x: 30, y: 500 });
  page.node.normalize(); page.node.wrapContentStreams(doc.context.register(doc.context.flateStream("/P << /MCID 0 >> BDC\n")), doc.context.register(doc.context.flateStream("\nEMC\n")));
  const root = doc.context.obj({ Type: "StructTreeRoot" }), ref = doc.context.register(root);
  const elem = doc.context.register(doc.context.obj({ Type: "StructElem", S: "P", P: ref, Pg: page.ref, K: [0], A: { O: "Layout", Placement: "Block", SpaceBefore: 0.131 } }));
  root.set(PDFName.of("K"), doc.context.obj([elem])); root.set(PDFName.of("ParentTree"), doc.context.obj({ Nums: [0, [elem]] }));
  doc.catalog.set(PDFName.of("StructTreeRoot"), ref); doc.catalog.set(PDFName.of("MarkInfo"), doc.context.obj({ Marked: true }));
  doc.catalog.set(PDFName.of("OpenAction"), doc.context.obj([page.ref, "Fit"])); page.node.set(PDFName.of("StructParents"), doc.context.obj(0));
  return Buffer.from(await doc.save({ updateFieldAppearances: false }));
}
function backend(company: boolean) {
  const state = { docs: [] as any[], assets: [] as any[], versions: [] as any[], events: [] as any[] }, objects = new Map<string, Buffer>();
  const copy = <T>(v: T): T => structuredClone(v);
  const repo: AvowRepository = {
    document: async id => copy(state.docs.find(row => row.id === id)), documents: async () => copy(state.docs),
    assets: async id => copy(state.assets.filter(row => row.documentId === id)), versions: async id => copy(state.versions.filter(row => row.documentId === id)),
    events: async id => copy(state.events.filter(row => row.documentId === id)), artifact: async id => copy([...state.assets, ...state.versions].find(row => row.id === id)),
    insertDocument: async row => { state.docs.push(copy(row)); }, insertAssets: async rows => { state.assets.push(...copy(rows)); }, insertVersion: async row => { state.versions.push(copy(row)); },
    event: async row => { state.events.push(copy(row)); }, registerWorkspaceDocument: async () => {},
    cas: async (id, revision, patch) => { const row = state.docs.find(row => row.id === id && row.revision === revision); if (!row) return false; Object.assign(row, copy(patch)); return true; },
    transaction: async fn => { const before = copy(state); try { return await fn(repo); } catch (error) { Object.assign(state, before); throw error; } },
  };
  const render = vi.fn(async (): Promise<never> => { throw new Error("Standalone PDF must never use a TL renderer"); });
  const service = createAvowPrintService({ repository: async () => repo,
    put: async (key, bytes) => { objects.set(key, Buffer.from(bytes)); return { key }; }, read: async key => Buffer.from(objects.get(key)!),
    id: randomUUID, now: () => 1_800_000_000_000, secret: () => "SYNTHETIC-PDF-ONLY-LOCAL-KEY-NOT-LIVE", render,
    permissions: { applications: async () => ({ claimsDesk: !company, workspace: company, workspaceAdmin: false, companyOwner: false }), scope: async () => company, resource: async () => {} },
  });
  const context: AvowContext = { user: { id: 71, name: "Synthetic PDF owner", role: "user", ...(company ? { avowGoogleVerified: true as const } : {}) }, req: { headers: {} }, ...(company ? { workspace: true } : {}) };
  return { service, context, state, objects, render };
}

describe("tagged PDF preparation shared by native Claims and company workspaces", () => {
  it.each([{ company: false, count: 1 }, { company: false, count: 2 }, { company: true, count: 1 }, { company: true, count: 2 }])("prepares company=$company count=$count without altering source identity or invoking signing", async ({ company, count }) => {
    const b = backend(company), bytes = await taggedSource(), retained = Buffer.from(bytes);
    const created = await b.service.create(b.context, { kind: "standalone", title: "Synthetic tagged PDF release" });
    const uploaded = await b.service.upload(b.context, { id: created.id, revision: created.revision, slot: "document", files: Array.from({ length: count }, (_, i) => ({ filename: `synthetic-${i}.pdf`, bytes })) });
    const assets = structuredClone(b.state.assets);
    const generated = await b.service.generate(b.context, { id: created.id, revision: uploaded.revision });
    const preview = await b.service.artifact(b.context, { id: generated.currentVersion!.id });
    expect(await validateAvowSignablePdf(preview.bytes)).toEqual({ pages: count });
    expect(preview.bytes).not.toEqual(retained); expect(b.state.assets).toEqual(assets);
    for (const asset of assets) {
      expect(asset.sha256).toBe(sha256(retained)); expect(b.objects.get(asset.storageKey)).not.toEqual(retained);
      expect((await b.service.artifact(b.context, { id: asset.id })).bytes).toEqual(retained);
    }
    expect(b.state.versions[0].manifest.attachments.map((item: any) => item.sha256)).toEqual(Array(count).fill(sha256(retained)));
    expect(b.state.events.some(event => /sent|signed|completed/.test(event.type))).toBe(false);
    expect(bytes).toEqual(retained); expect(b.render).not.toHaveBeenCalled();
  });
});
