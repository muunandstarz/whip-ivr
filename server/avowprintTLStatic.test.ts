import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString, StandardFonts, degrees } from "pdf-lib";
import { addSuggestedTLOwnerFields, emptyAttachments, initialTLDraft, type TLDraft } from "../shared/avowprint";
import { createAvowPrintService, decryptAvowBytes, encryptAvowBytes, freezeTLFormAppearances, sha256, type AvowRepository } from "./avowprintService";
import { assembleAvowCompletion, makeSelfIssuedAvowCertificate, prepareAvowTLApprovedMarylandTemplate, prepareAvowTLStaticPdf, validateAvowFieldValues, validateAvowSignablePdf } from "./avowprintSeal";
import { createAvowPrintSigningService, type AvowSigningRepository } from "./avowprintSigningService";

// Every PDF is fabricated here; no original/customer/template documents are read.
const assets = vi.hoisted(() => Object.fromEntries(["stationery", "marylandPoa", "regularFont", "boldFont"].map(id => [id, { key: `synthetic/${id}`, sha256: "", size: 0 }])) as Record<"stationery" | "marylandPoa" | "regularFont" | "boldFont", { key: string; sha256: string; size: number }>);
vi.mock("./tlSettlementAssets", () => ({ tlSettlementAssets: assets }));
vi.mock("./storage", () => ({ storageGetSignedUrl: async (key: string) => `https://synthetic-static.test/${key}` }));
import { renderTotalLossPacket } from "./tlSettlementPdf";
import { syncTLHandlerCopyRecipients } from "../shared/tlHandlerCopies";

const temp = mkdtempSync(join(tmpdir(), "tl-static-synthetic-")), sources = new Map<string, Uint8Array>();
let seq = 0;
const owner = { user: { id: 7, name: "Synthetic owner", role: "user" }, req: { headers: {} } };
const admin = { user: { id: 9, name: "Synthetic admin", role: "admin" }, req: { headers: {} } };
const secret = "TEST-ONLY-STATIC-PACKET-SECRET-NOT-LIVE";
const now = Date.UTC(2026, 11, 8, 17);
const clone = <T>(v: T): T => structuredClone(v);
function text(bytes: Uint8Array) { const file = join(temp, `${++seq}.pdf`); writeFileSync(file, bytes); return execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" }); }
// Historical static/seal fixture: no title-return opt-in.
function draft(): TLDraft { return { ...initialTLDraft("2026-12-08"), titleReturnInstructions: undefined, handlerName: "Monique Scott", claimantName: "Taylor Example", claimantEmail: "taylor@example.test", street: "100 Example Street", city: "Newark", state: "NJ", claimState: "MD", zip: "07102", salutation: "Taylor", claimNumber: "SYNTHETIC-STATIC", dateOfLoss: "2026-11-12", vehicle: "2019 Honda Civic", vin: "1HGCV1F14KA123456", adjustedValue: "10000.00", taxRate: "6", operatorName: "Jordan Sample", vehicleMake: "Honda", modelYear: "2019", titleNumber: "SYNTHETIC-TITLE", mileage: "123456", unavailable: { ccc: "", license: "Synthetic unavailable", registration: "Synthetic unavailable", title: "Synthetic unavailable" } }; }
async function simple(label: string) { const d = await PDFDocument.create(); d.addPage([612, 792]).drawText(label, { x: 40, y: 740, size: 10 }); return Buffer.from(await d.save()); }
async function ccc(options: { form?: boolean; rotate?: number; bad?: "js" | "orphan-js" | "sig" | "orphan-sig" | "missing-ap" | "encrypted"; link?: boolean } = {}) {
  const d = await PDFDocument.create();
  for (let i = 0; i < 2; i++) {
    const p = d.addPage([612, 792]); p.drawText(`SYNTHETIC CCC page ${i + 1} fine print retained`, { x: 40, y: 740, size: 7 });
    p.drawLine({ start: { x: 40, y: 700 }, end: { x: 500, y: 700 }, thickness: 0.25 });
    if (options.rotate) p.setRotation(degrees(options.rotate));
    if (options.link !== false) p.node.addAnnot(d.context.register(d.context.obj({ Type: "Annot", Subtype: "Link", Rect: [40, 725, 300, 740], Border: [0, 0, 0], A: { Type: "Action", S: "URI", URI: PDFString.of("https://valuation.example.test/report") } })));
  }
  if (options.form || options.bad === "missing-ap") { const f = d.getForm().createTextField("Ordinary retained value"); f.setText("Original CCC form appearance"); f.addToPage(d.getPage(0), { x: 40, y: 600, width: 300, height: 20 }); }
  if (options.bad === "js") d.catalog.set(PDFName.of("OpenAction"), d.context.obj({ S: "JavaScript", JS: PDFString.of("app.alert('synthetic')") }));
  if (options.bad === "orphan-js") d.context.register(d.context.obj({ S: "JavaScript", JS: PDFString.of("app.alert('orphan')") }));
  if (options.bad === "sig" || options.bad === "orphan-sig") { const ref = d.context.register(d.context.obj({ Type: "Sig", ByteRange: [0, 1, 2, 3], Contents: PDFHexString.of("00") })); if (options.bad === "sig") d.catalog.set(PDFName.of("Perms"), d.context.obj({ DocMDP: ref })); }
  if (options.bad === "missing-ap") { await d.save(); d.getForm().getTextField("Ordinary retained value").acroField.getWidgets()[0].dict.delete(PDFName.of("AP")); }
  if (options.bad === "encrypted") d.context.trailerInfo.Encrypt = d.context.register(d.context.obj({ Filter: "Standard", V: 1, R: 2, O: PDFHexString.of("00".repeat(32)), U: PDFHexString.of("00".repeat(32)), P: -4 }));
  return Buffer.from(await d.save({ updateFieldAppearances: options.bad !== "missing-ap" }));
}
beforeAll(async () => {
  process.env.DATABASE_URL = "";
  const d = await PDFDocument.create(), page = d.addPage([612, 792]), form = d.getForm(); page.drawText("SYNTHETIC MARYLAND POA", { x: 20, y: 775, size: 8 });
  const font = await d.embedFont(StandardFonts.Helvetica);
  const fixed = { "Legal First Name": "Whip Inc - Samantha Stone", "Business Name": "Whip Inc.", Representative: "Samantha Stone", Capacity: "Title Clerk", "Power of Attorney Street Address": "14670 Southlawn Lane", "Power of Attorney City": "Rockville", "Power of Attorney State": "MD", "Power of Attorney Zip Code": "20850" };
  const names = ["Owner's First Name", "Owner's Street Address", "Owner's City", "Owner's State", "Owner's Zip Code", "Co-Owner's First Name", "co-Owner's Street Address", "Co-Owner's City", "Co-Owner's State", "Co-Owner's Zip Code", "Vehicle Make", "Model Year", "Vehicle Identification Number", "Title Number", "Vehicle Mileage", "Owner's Signature", "Owner's Signature Date", "Co-Owner's Signature", "co-Owner's Signature Date", "Representative Signature", "Capcaity 2", "Owner's Signature Date 5"];
  for (const [i, name] of [...Object.keys(fixed), ...names].entries()) { const f = form.createTextField(name); f.setText(fixed[name as keyof typeof fixed] ?? ""); f.addToPage(page, { x: name.includes("Date") ? 390 : 20, y: 740 - i * 20, width: name.includes("Date") ? 150 : 320, height: 17, font }); }
  for (const [i, name] of ["Titling Check Box", "Mileage in Excess of Mechanical Limits Check Box", "Odometer Discrepancy Check Box"].entries()) { const f = form.createCheckBox(name); f.addToPage(page, { x: 500, y: 700 - i * 25, width: 15, height: 15 }); if (!i) f.check(); }
  const data = { stationery: await simple("SYNTHETIC STATIONERY"), marylandPoa: await d.save(), regularFont: readFileSync("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"), boldFont: readFileSync("/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf") };
  for (const id of Object.keys(assets) as (keyof typeof assets)[]) { sources.set(assets[id].key, data[id]); assets[id].size = data[id].byteLength; assets[id].sha256 = createHash("sha256").update(data[id]).digest("hex"); }
  vi.stubGlobal("fetch", vi.fn(async input => { const u = new URL(String(input)); if (u.origin !== "https://synthetic-static.test" || !sources.has(u.pathname.slice(1))) throw new Error("Unexpected network access"); return new Response(Buffer.from(sources.get(u.pathname.slice(1))!)); }));
});
afterAll(() => { vi.unstubAllGlobals(); rmSync(temp, { recursive: true, force: true }); });

async function backend(bytes: Buffer) {
  const docs: any[] = [], assets: any[] = [], versions: any[] = [], events: any[] = [], objects = new Map<string, Buffer>();
  const repo: AvowRepository = {
    document: async id => clone(docs.find(d => d.id === id)), documents: async () => clone(docs), assets: async id => clone(assets.filter(a => a.documentId === id)), versions: async id => clone(versions.filter(v => v.documentId === id)), events: async id => clone(events.filter(e => e.documentId === id)), artifact: async id => clone([...assets, ...versions].find(a => a.id === id)),
    insertDocument: async row => { docs.push(clone(row)); }, insertAssets: async rows => { assets.push(...clone(rows)); }, insertVersion: async row => { versions.push(clone(row)); }, event: async row => { events.push(clone(row)); }, cas: async (id, rev, patch) => { const d = docs.find(d => d.id === id && d.revision === rev); if (!d) return false; Object.assign(d, clone(patch)); return true; }, transaction: async fn => fn(repo),
  };
  const put = async (key: string, bytes: Buffer) => { objects.set(key, Buffer.from(bytes)); return { key }; }, read = async (key: string) => Buffer.from(objects.get(key)!);
  const service = createAvowPrintService({ repository: async () => repo, put, read, secret: () => secret, now: () => now, id: randomUUID, render: renderTotalLossPacket });
  let doc = await service.create(owner, { kind: "total_loss" });
  doc = await service.upload(owner, { id: doc.id, revision: doc.revision, slot: "ccc", files: [{ filename: "synthetic-ccc.pdf", bytes }] });
  const rendered = await renderTotalLossPacket(draft(), { ccc: [{ filename: "synthetic-ccc.pdf", mimeType: "application/pdf", bytes: await simple("SUGGESTION-ONLY SYNTHETIC CCC") }] });
  const workspace = syncTLHandlerCopyRecipients(addSuggestedTLOwnerFields({ ...doc.draft, tl: draft() }, rendered.suggestedFields));
  doc = await service.save(owner, { id: doc.id, revision: doc.revision, draft: workspace });
  return { service, doc, docs, assets, versions, events, objects, put, read };
}
async function native(b: Awaited<ReturnType<typeof backend>>) {
  const rows = { requests: [] as any[], recipients: [] as any[], submissions: [] as any[], events: [] as any[], keys: [] as any[], deliveries: [] as any[] };
  const repo: AvowSigningRepository = {
    transaction: async fn => fn(repo), document: async id => clone(b.docs.find(d => d.id === id)), version: async id => clone(b.versions.find(v => v.id === id)), ownerEmail: async () => "owner@example.test", request: async id => clone(rows.requests.find(r => r.id === id)), requests: async id => clone(rows.requests.filter(r => r.documentId === id)), forVersion: async (id, v) => clone(rows.requests.find(r => r.documentId === id && r.versionId === v)), token: async hash => clone(rows.recipients.find(r => r.tokenHash === hash)), recipients: async id => clone(rows.recipients.filter(r => r.requestId === id)), submissions: async id => clone(rows.submissions.filter(r => r.requestId === id)), events: async id => clone(rows.events.filter(r => r.requestId === id)), deliveries: async id => clone(rows.deliveries.filter(r => r.requestId === id)), key: async () => clone(rows.keys[0]),
    insertRequest: async r => { rows.requests.push(clone(r)); }, insertRecipient: async r => { rows.recipients.push(clone(r)); }, insertSubmission: async r => { rows.submissions.push(clone(r)); }, insertEvent: async r => { rows.events.push(clone(r)); }, insertKey: async r => { rows.keys.push(clone(r)); }, insertDelivery: async r => { rows.deliveries.push(clone(r)); }, patchRequest: async (id, p) => { Object.assign(rows.requests.find(r => r.id === id), clone(p)); }, patchRecipient: async (id, p) => { Object.assign(rows.recipients.find(r => r.id === id), clone(p)); }, patchDelivery: async (id, p) => { Object.assign(rows.deliveries.find(r => r.id === id), clone(p)); },
  };
  const notify = vi.fn(async () => ({ messageId: randomUUID() }));
  const service = createAvowPrintSigningService({ repository: async () => repo, put: b.put, read: b.read, secret: () => secret, now: () => now, origin: () => "https://synthetic-static.test", notificationReadiness: async () => ({ ready: true, email: "sender@example.test" }), notify, validatePdf: validateAvowSignablePdf, validateValues: validateAvowFieldValues, assemble: assembleAvowCompletion, makeCertificate: makeSelfIssuedAvowCertificate });
  return { service, rows, notify };
}

describe("generated Total Loss static review boundary", () => {
  it("reproduces ordinary CCC URI annotations surviving the old flatten-only production path", async () => {
    const tl = draft(); tl.unavailable.ccc = "Synthetic unavailable";
    const result = await renderTotalLossPacket(tl, {});
    const d = await PDFDocument.load(result.bytes), rawCCC = await PDFDocument.load(await ccc());
    // Recreate the pre-fix appendPdf copyPages behavior explicitly. The current
    // production renderer now normalizes this input before its page copy.
    d.removePage(3); const copies = await d.copyPages(rawCCC, rawCCC.getPageIndices()); copies.forEach((page, i) => d.insertPage(3 + i, page)); result.pages++;
    d.getForm().flatten({ updateFieldAppearances: false }); d.catalog.delete(PDFName.of("AcroForm"));
    const old = Buffer.from(await d.save({ updateFieldAppearances: false }));
    await expect(validateAvowSignablePdf(old)).rejects.toThrow(/active content|actions/);
    const b = await backend(await ccc());
    b.docs[0].revision++; b.docs[0].currentVersionId = "00000000-0000-4000-8000-000000000001";
    b.versions.push({ id: b.docs[0].currentVersionId, documentId: b.doc.id, number: 1, revision: b.docs[0].revision, filename: "old.pdf", mimeType: "application/pdf", size: old.length, pages: result.pages, sha256: sha256(old), storageKey: "avowprint-private/old.avowenc", manifest: { build: "synthetic", draft: b.docs[0].draft, kind: "total_loss", title: b.docs[0].title, claimNumber: b.docs[0].claimNumber, sourceRevision: b.doc.revision, attachments: [], suggestedFields: result.suggestedFields }, inputSha256: "a".repeat(64), createdByUserId: 7, createdAt: now });
    // Isolate the existing unsupported-PDF gate using a synthetic finalized row.
    b.versions[0].manifest.tlFieldCheckpoint = { version: 1, versionId: b.versions[0].id, sha256: sha256(old), sourceRevision: b.doc.revision, confirmedByUserId: 7, confirmedAt: now };
    b.objects.set("avowprint-private/old.avowenc", encryptAvowBytes(old, b.docs[0].currentVersionId, secret));
    const n = await native(b); await n.service.initializeSeal(admin, { confirm: true });
    await expect(n.service.send(owner, { id: b.doc.id, revision: b.docs[0].revision, versionId: b.docs[0].currentVersionId, sha256: sha256(old) })).rejects.toThrow("This PDF is unsupported for native signing");
    expect(n.notify).not.toHaveBeenCalled(); expect(n.rows.requests).toHaveLength(0);
  });
  it("normalizes common CCC links and unsigned forms before review, then natively sends and certifies exact frozen bytes", async () => {
    const source = await ccc({ form: true }); const before = Buffer.from(source), b = await backend(source);
    const working = await b.service.generate(owner, { id: b.doc.id, revision: b.doc.revision });
    expect(working.currentVersion).not.toHaveProperty("tlFieldCheckpoint");
    expect(b.versions[0].manifest).not.toHaveProperty("tlFieldCheckpoint");
    const n = await native(b); await n.service.initializeSeal(admin, { confirm: true });
    await expect(n.service.send(owner, { id: working.id, revision: working.revision, versionId: working.currentVersion!.id, sha256: working.currentVersion!.sha256 })).rejects.toThrow("Complete Step 2 Place fields");
    expect(n.rows.requests).toHaveLength(0); expect(n.rows.recipients).toHaveLength(0); expect(n.rows.deliveries).toHaveLength(0); expect(n.notify).not.toHaveBeenCalled();
    const retainedWorking = clone(b.versions[0]);
    const frozen = await b.service.generate(owner, { id: working.id, revision: working.revision, finalizeFields: true }), version = frozen.currentVersion!;
    expect(version.tlFieldCheckpoint).toEqual({ version: 1, versionId: version.id, sha256: version.sha256, sourceRevision: working.revision, confirmedByUserId: 7, confirmedAt: now });
    expect(b.versions[1].manifest.tlFieldCheckpoint).toEqual(version.tlFieldCheckpoint);
    expect(b.versions[0]).toEqual(retainedWorking);
    expect((await b.service.get(owner, { id: frozen.id })).currentVersion!.tlFieldCheckpoint).toEqual(version.tlFieldCheckpoint);
    const artifact = await b.service.artifact(owner, { id: version.id });
    await expect(validateAvowSignablePdf(artifact.bytes)).resolves.toEqual({ pages: 8 });
    expect(text(artifact.bytes)).toContain("Original CCC form appearance");
    expect(text(artifact.bytes)).toContain("SYNTHETIC CCC page 2 fine print retained");
    expect(source).toEqual(before); expect((await b.service.artifact(owner, { id: b.assets[0].id })).bytes).toEqual(before);
    expect(b.versions[0].manifest.attachments[0].sha256).toBe(sha256(before)); expect(version.sha256).toBe(sha256(artifact.bytes));
    const request = await n.service.send(owner, { id: frozen.id, revision: frozen.revision, versionId: version.id, sha256: version.sha256 });
    const recipient = n.rows.recipients[0];
    const token = decryptAvowBytes(Buffer.from(recipient.tokenEncrypted, "base64"), `token:${recipient.id}`, secret, recipient.tokenHash, 43).toString();
    await n.service.open({ req: { ip: "192.0.2.7", headers: {} } }, { token });
    const values = Object.fromEntries(frozen.draft.fields.map(f => [f.id, f.type === "date" ? "2026-12-08" : "Taylor Example"]));
    expect((await n.service.submit({ req: { ip: "192.0.2.7", headers: {} } }, { token, sourceSha256: version.sha256, consent: true, values, timeZone: "America/New_York" })).status).toBe("completed");
    const completed = await n.service.ownerArtifact(owner, { id: request.id, kind: "completed" });
    const file = join(temp, "completed.pdf"); writeFileSync(file, completed.bytes);
    const sig = execFileSync("pdfsig", ["-nocert", file], { encoding: "utf8" }); expect(sig).toContain("Signature is Valid"); expect(sig).toContain("Total document signed");
    const d = await PDFDocument.load(completed.bytes), seal = d.catalog.lookup(PDFName.of("Perms"), PDFDict).lookup(PDFName.of("DocMDP"), PDFDict);
    expect(seal.lookup(PDFName.of("Reference"), PDFArray).lookup(0, PDFDict).lookup(PDFName.of("TransformParams"), PDFDict).lookup(PDFName.of("P"), PDFNumber).asNumber()).toBe(1);
    expect(completed.bytes.toString("latin1").match(/\/ByteRange\s*\[/g)).toHaveLength(1);
    const range = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(completed.bytes.toString("latin1"))!; expect(Number(range[1])).toBe(0); expect(Number(range[3]) + Number(range[4])).toBe(completed.bytes.length);
    const copies = n.notify.mock.calls.filter((call: any) => call[0].pdfAttachment) as any[]; expect(copies).toHaveLength(3); expect(copies.map(([message]) => message.to).sort()).toEqual(["monique.scott@drivewhip.com", "owner@example.test", "taylor@example.test"]); for (const [message] of copies) expect(message.pdfAttachment.bytes).toEqual(completed.bytes);
    expect((await b.service.artifact(owner, { id: version.id })).bytes).toEqual(artifact.bytes);
    await expect(prepareAvowTLStaticPdf(completed.bytes, "Attachment final-signed.pdf")).rejects.toThrow(/signed PDF|signature field/);
    await expect(validateAvowSignablePdf(completed.bytes)).rejects.toThrow(/digitally signed/);
  }, 30000);
  it.each(["js", "orphan-js", "sig", "orphan-sig", "missing-ap", "encrypted"] as const)("blocks %s with an artifact-specific error before review or native request", async bad => {
    const source = await ccc({ bad });
    await expect(prepareAvowTLStaticPdf(source, "Attachment synthetic-ccc.pdf")).rejects.toThrow(/synthetic-ccc\.pdf:.*Unsupported/);
    if (bad !== "encrypted") {
      const b = await backend(source);
      await expect(b.service.generate(owner, { id: b.doc.id, revision: b.doc.revision })).rejects.toThrow(/synthetic-ccc\.pdf:.*Unsupported/);
      expect(b.versions).toHaveLength(0); expect(b.docs[0].currentVersionId).toBeNull();
      expect((await b.service.artifact(owner, { id: b.assets[0].id })).bytes).toEqual(source);
    }
    await expect(validateAvowSignablePdf(source)).rejects.toThrow();
  });
  it.each([90, 180, 270, -90])("orients all retained pages at %s degrees without rasterizing text or ink", async rotation => {
    const source = await ccc({ form: true, rotate: rotation, link: false });
    await expect(validateAvowSignablePdf(source)).rejects.toThrow();
    const prepared = await prepareAvowTLStaticPdf(source, "Attachment rotated-ccc.pdf");
    await expect(validateAvowSignablePdf(prepared)).resolves.toEqual({ pages: 2 });
    const d = await PDFDocument.load(prepared); expect(d.getPages().map(p => p.getRotation().angle)).toEqual([0, 0]);
    expect(d.getPage(0).getSize()).toEqual(rotation === 180 ? { width: 612, height: 792 } : { width: 792, height: 612 });
    for (const expected of ["Original CCC form appearance", "SYNTHETIC CCC page 1 fine print retained", "SYNTHETIC CCC page 2 fine print retained"]) expect(text(prepared)).toContain(expected);
    const before = join(temp, `rotated-before-${rotation}.pdf`), after = join(temp, `rotated-after-${rotation}.pdf`);
    writeFileSync(before, source); writeFileSync(after, prepared);
    execFileSync("pdftoppm", ["-f", "1", "-singlefile", "-scale-to", "900", "-png", before, `${before}-view`]);
    execFileSync("pdftoppm", ["-f", "1", "-singlefile", "-scale-to", "900", "-png", after, `${after}-view`]);
    // Decode actual pixels; PNG compression and renderer antialiasing can differ
    // after moving the same vector appearance inside a page XObject.
    const a = await sharp(`${before}-view.png`).raw().toBuffer({ resolveWithObject: true });
    const b = await sharp(`${after}-view.png`).raw().toBuffer({ resolveWithObject: true });
    expect(b.info).toEqual(a.info);
    const { width, height, channels } = a.info;
    const ink = (image: Buffer, x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && image[(y*width+x)*channels] < 200;
    const near = (image: Buffer, x: number, y: number) => [-1, 0, 1].some(dy => [-1, 0, 1].some(dx => ink(image, x+dx, y+dy)));
    let lost = 0, added = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (ink(a.data,x,y) && !near(b.data,x,y)) lost++;
      if (ink(b.data,x,y) && !near(a.data,x,y)) added++;
    }
    const metrics = { rotation, lostInkPixelsOutsideOnePixel: lost, addedInkPixelsOutsideOnePixel: added };
    console.info("Synthetic vector orientation proof", metrics);
    expect(lost).toBe(0);
    expect(added).toBe(0);
  });
  it("does not ignore unreachable old Widget/actions or flatten an existing final seal", async () => {
    const d = await PDFDocument.create(); d.addPage([612, 792]);
    d.context.register(d.context.obj({ Type: "Annot", Subtype: "Widget", FT: "Tx", T: PDFString.of("orphan") }));
    const source = await d.save();
    await expect(prepareAvowTLStaticPdf(source, "Attachment orphan-widget.pdf")).rejects.toThrow(/Unsupported/);
    await expect(validateAvowSignablePdf(source)).rejects.toThrow();
  });
  it("rejects an unsigned signature placeholder outside the exact approved template hash", async () => {
    const d = await PDFDocument.create(), page = d.addPage([612, 792]);
    const f = d.getForm().createTextField("Owner's Signature"); f.addToPage(page, { x: 40, y: 100, width: 160, height: 16 });
    await d.save(); f.acroField.dict.set(PDFName.of("FT"), PDFName.of("Sig"));
    const source = await d.save({ updateFieldAppearances: false });
    await expect(prepareAvowTLApprovedMarylandTemplate(source)).rejects.toThrow(/Unsupported signed PDF or signature field/);
    await expect(prepareAvowTLStaticPdf(source, "Attachment unsigned-placeholder.pdf")).rejects.toThrow(/signature field/);
    await expect(validateAvowSignablePdf(source)).rejects.toThrow();
  });
  it.each(["chained-js", "need-appearances", "XFA", "missing-annotation-ap", "malformed"])("rejects %s without dropping unsafe source objects", async mode => {
    if (mode === "malformed") { await expect(prepareAvowTLStaticPdf(Buffer.from("%PDF-broken"), "Attachment malformed.pdf")).rejects.toThrow(/malformed\.pdf:.*Unsupported/); return; }
    const d = await PDFDocument.load(await ccc({ form: true }));
    if (mode === "chained-js") { const link = d.getPage(0).node.lookup(PDFName.of("Annots"), PDFArray).lookup(0, PDFDict); link.lookup(PDFName.of("A"), PDFDict).set(PDFName.of("Next"), d.context.obj({ S: "JavaScript", JS: PDFString.of("app.alert('blocked')") })); }
    if (mode === "need-appearances") d.getForm().acroForm.dict.set(PDFName.of("NeedAppearances"), d.context.obj(true));
    if (mode === "XFA") d.getForm().acroForm.dict.set(PDFName.of("XFA"), PDFString.of("synthetic"));
    if (mode === "missing-annotation-ap") d.getPage(0).node.addAnnot(d.context.register(d.context.obj({ Type: "Annot", Subtype: "Ink", Rect: [40, 40, 80, 80], InkList: [[40, 40, 80, 80]] })));
    await expect(prepareAvowTLStaticPdf(await d.save({ updateFieldAppearances: false }), "Attachment unsafe-ccc.pdf")).rejects.toThrow(/unsafe-ccc\.pdf:.*Unsupported/);
  });
  it("preserves inherited rotation and nonzero crop/media geometry with vector text", async () => {
    const d = await PDFDocument.load(await ccc({ link: false })), page = d.getPage(0);
    page.setMediaBox(-20, -30, 700, 900); page.setCropBox(30, 40, 500, 700);
    const parent = d.context.lookup(page.node.get(PDFName.of("Parent"))!, PDFDict); parent.set(PDFName.of("Rotate"), PDFNumber.of(90));
    const prepared = await prepareAvowTLStaticPdf(await d.save(), "Attachment inherited-rotation.pdf"), result = await PDFDocument.load(prepared);
    expect(result.getPage(0).getCropBox()).toEqual({ x: 70, y: 150, width: 700, height: 500 });
    expect(result.getPage(0).getMediaBox()).toEqual({ x: 0, y: 0, width: 900, height: 700 });
    await expect(validateAvowSignablePdf(prepared)).resolves.toEqual({ pages: 2 });
    expect(text(prepared)).toContain("SYNTHETIC CCC page 1 fine print retained");
  });
});
