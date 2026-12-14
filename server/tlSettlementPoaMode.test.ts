import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import { addSuggestedTLOwnerFields, emptyAttachments, initialTLDraft, validateTLCoOwnerSigning, workspaceDraftSchema, type TLDraft } from "../shared/avowprint";
import { buildTLContent } from "../shared/tlSettlementContent";

// No original/upload/customer sources are read: forms and stationery below are
// fabricated test fixtures; only installed system fonts are loaded from disk.
const assets = vi.hoisted(() => Object.fromEntries(["stationery", "marylandPoa", "regularFont", "boldFont"].map(id => [id, { key: `synthetic/${id}`, sha256: "", size: 0 }])) as Record<"stationery" | "marylandPoa" | "regularFont" | "boldFont", { key: string; sha256: string; size: number }>);
vi.mock("./tlSettlementAssets", () => ({ tlSettlementAssets: assets }));
vi.mock("./storage", () => ({ storageGetSignedUrl: vi.fn(async (key: string) => `https://synthetic-poa.test/${key}`) }));
import { renderTotalLossPacket, type TLAttachment } from "./tlSettlementPdf";
import { freezeTLFormAppearances } from "./avowprintService";
import { validateAvowSignablePdf } from "./avowprintSeal";

const temp = mkdtempSync(join(tmpdir(), "poa-mode-synthetic-"));
const sources = new Map<string, Uint8Array>();
let sequence = 0;
async function pdf(label: string, pages = 1): Promise<TLAttachment> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([612, 792]).drawText(label, { x: 54, y: 740, size: 10 });
  return { filename: "synthetic-poa.pdf", mimeType: "application/pdf", bytes: await doc.save() };
}
function text(bytes: Uint8Array) {
  const path = join(temp, `${++sequence}.pdf`); writeFileSync(path, bytes);
  return execFileSync("pdftotext", ["-layout", path, "-"], { encoding: "utf8" }).split("\f").filter(page => page.trim());
}
// This source/order/geometry fixture represents a saved packet before title-return opt-in.
function draft(claimState = "NJ", joint = false): TLDraft {
  return { ...initialTLDraft("2026-12-08"), titleReturnInstructions: undefined, claimState, claimantName: "Taylor Example", claimantEmail: "taylor@example.test", street: "100 Example Street", city: "Newark", state: "NJ", zip: "07102", salutation: "Taylor", claimNumber: "SYNTHETIC-POA-MODE", dateOfLoss: "2026-11-12", vehicle: "2019 Honda Civic", vin: "1HGCV1F14KA123456", adjustedValue: "10000.00", taxRate: "6.625", dmvFee: "35.00", salvage: "100.00", operatorName: "Jordan Sample", vehicleMake: "Honda", modelYear: "2019", titleNumber: "SYNTHETIC-TITLE", mileage: "123456", storageFacility: "Synthetic Yard", hasCoOwner: joint, coOwnerName: "Casey Example", coOwnerEmail: "casey@example.test", coOwnerStreet: "200 Example Road", coOwnerCity: "Richmond", coOwnerState: "VA", coOwnerZip: "23219", unavailable: { ccc: "Synthetic unavailable", license: "Synthetic unavailable", registration: "Synthetic unavailable", title: "Synthetic unavailable" } };
}
async function marylandFixture() {
  const doc = await PDFDocument.create(), page = doc.addPage([612, 792]), form = doc.getForm();
  page.drawText("SYNTHETIC MARYLAND POA FIXTURE VR-470 (12-25)", { x: 20, y: 775, size: 8 });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fixed = { "Legal First Name": "Whip Inc - Samantha Stone", "Business Name": "Whip Inc.", Representative: "Samantha Stone", Capacity: "Title Clerk", "Power of Attorney Street Address": "14670 Southlawn Lane", "Power of Attorney City": "Rockville", "Power of Attorney State": "MD", "Power of Attorney Zip Code": "20850" };
  const variable = ["Owner's First Name", "Owner's Street Address", "Owner's City", "Owner's State", "Owner's Zip Code", "Co-Owner's First Name", "co-Owner's Street Address", "Co-Owner's City", "Co-Owner's State", "Co-Owner's Zip Code", "Vehicle Make", "Model Year", "Vehicle Identification Number", "Title Number", "Vehicle Mileage"];
  const blank = ["Owner's Signature", "Owner's Signature Date", "Co-Owner's Signature", "co-Owner's Signature Date", "Representative Signature", "Capcaity 2", "Owner's Signature Date 5"];
  for (const [i, name] of [...Object.keys(fixed), ...variable, ...blank].entries()) {
    const field = form.createTextField(name);
    field.setText(fixed[name as keyof typeof fixed] ?? "");
    field.addToPage(page, { x: 20, y: 740 - i * 20, width: 320, height: 17, font });
  }
  for (const [i, name] of ["Titling Check Box", "Mileage in Excess of Mechanical Limits Check Box", "Odometer Discrepancy Check Box"].entries()) {
    const field = form.createCheckBox(name); field.addToPage(page, { x: 400, y: 700 - i * 25, width: 15, height: 15 });
    if (!i) field.check();
  }
  return await doc.save();
}
beforeAll(async () => {
  const data = { stationery: (await pdf("SYNTHETIC STATIONERY")).bytes, marylandPoa: await marylandFixture(), regularFont: readFileSync("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"), boldFont: readFileSync("/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf") };
  for (const id of Object.keys(assets) as (keyof typeof assets)[]) {
    sources.set(assets[id].key, data[id]); assets[id].size = data[id].byteLength; assets[id].sha256 = createHash("sha256").update(data[id]).digest("hex");
  }
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.origin !== "https://synthetic-poa.test" || !sources.has(url.pathname.slice(1))) throw new Error("Unexpected network access in synthetic POA tests");
    return new Response(Buffer.from(sources.get(url.pathname.slice(1))!));
  }));
});
afterAll(() => { vi.unstubAllGlobals(); rmSync(temp, { recursive: true, force: true }); });

describe("selected Total Loss POA renderer and immutable signing manifest", () => {
  it.each(["1", "2", "3", "4"] as const)("places the representative only on Maryland POA execution lines in variant %s", async variant => {
    const d = draft("NJ", true); d.variant = variant; d.poaRepresentativeEmail = "representative@example.test";
    const result = await renderTotalLossPacket(d, {});
    const rep = result.suggestedFields.filter(f => /Representative/.test(f.label));
    expect(rep.map(f => f.type)).toEqual(variant === "1" ? ["signature", "text", "date"] : []);
    expect(rep.every(f => f.page === 3)).toBe(true);
    const form = (await PDFDocument.load(result.bytes)).getForm();
    if (variant === "1") for (const [i, name] of ["Representative Signature", "Capcaity 2", "Owner's Signature Date 5"].entries()) {
      const rect = form.getField(name).acroField.getWidgets()[0].getRectangle();
      expect(rep[i].x).toBeCloseTo(rect.x / 612 * 100, 6);
      expect(rep[i].y).toBeCloseTo((792 - rect.y - rect.height) / 792 * 100, 6);
      expect(form.getTextField(name).getText() ?? "").toBe("");
    }
    const workspace = addSuggestedTLOwnerFields({ tl: d, attachments: emptyAttachments(), recipients: [], fields: [], routing: "sequential" }, result.suggestedFields);
    expect(workspace.fields).toHaveLength(variant === "1" ? 19 : 12);
    expect(workspace.fields.filter(f => /Representative/.test(f.label)).every(f => f.recipientId === "poa-representative")).toBe(true);
    expect(validateTLCoOwnerSigning(workspace, result.suggestedFields, result.pages)).toEqual([]);
    const frozen = await freezeTLFormAppearances(result.bytes);
    await expect(validateAvowSignablePdf(frozen)).resolves.toEqual({ pages: variant === "1" ? 7 : 6 });
    expect(text(frozen)[0]).not.toContain("Representative signature");
  });
  it.each(["1", "2", "3", "4"] as const)("honors an explicit Maryland choice only for acquisition variant %s and preserves source order", async variant => {
    const d = draft(); d.variant = variant;
    const result = await renderTotalLossPacket(d, {}), pages = text(result.bytes);
    expect(result.pages).toBe(variant === "1" ? 7 : 6);
    expect(pages[0]).toContain("SYNTHETIC STATIONERY"); expect(pages[1]).toContain("GENERAL RELEASE");
    if (variant === "1") expect(pages[2]).toContain("SYNTHETIC MARYLAND POA FIXTURE");
    else expect(pages.join(" ")).not.toMatch(/MARYLAND POA FIXTURE|VR-470|Power of Attorney/);
    for (const [i, label] of ["CCC valuation", "Driver’s license", "Registration", "Title"].entries()) expect(pages[i + (variant === "1" ? 3 : 2)]).toContain(label);
    expect(result.suggestedFields.filter(f => f.page === 3)).toHaveLength(variant === "1" ? 2 : 0);
    if (variant === "1") {
      expect(pages[0]).toContain("Maryland Restricted Power of Attorney VR-470 (12-25)");
      expect(pages[0]).not.toContain("New Jersey Restricted Power");
    }
    expect(buildTLContent(d).release6).toContain("State of New Jersey");
  });
  it.each(["NJ", "VA", "CA"])("fills both owners and vehicle metadata from %s and flattens into a signable static packet", async claimState => {
    const d = draft(claimState, true), original = structuredClone(d);
    const result = await renderTotalLossPacket(d, {}), form = (await PDFDocument.load(result.bytes)).getForm();
    const values = { "Owner's First Name": d.claimantName, "Owner's Street Address": d.street, "Owner's City": d.city, "Owner's State": "NJ", "Owner's Zip Code": d.zip, "Co-Owner's First Name": d.coOwnerName, "co-Owner's Street Address": d.coOwnerStreet, "Co-Owner's City": d.coOwnerCity, "Co-Owner's State": "VA", "Co-Owner's Zip Code": d.coOwnerZip, "Vehicle Make": "Honda", "Model Year": "2019", "Vehicle Identification Number": d.vin, "Title Number": d.titleNumber, "Vehicle Mileage": d.mileage, "Representative": "Samantha Stone", "Power of Attorney State": "MD" };
    for (const [name, value] of Object.entries(values)) expect(form.getTextField(name).getText()).toBe(value);
    expect(result.suggestedFields).toHaveLength(16);
    const workspace = addSuggestedTLOwnerFields({ tl: d, attachments: emptyAttachments(), recipients: [], fields: [], routing: "sequential" }, result.suggestedFields);
    const manifest = workspaceDraftSchema.parse(JSON.parse(JSON.stringify(workspace)));
    expect(validateTLCoOwnerSigning(manifest, result.suggestedFields, 7)).toEqual([]);
    manifest.fields.find(f => f.page === 3 && f.type === "signature" && f.recipientId === "co-owner")!.x += 4;
    expect(validateTLCoOwnerSigning(manifest, result.suggestedFields, 7).join(" ")).toContain("suggested signing line");
    const frozen = await freezeTLFormAppearances(result.bytes);
    await expect(validateAvowSignablePdf(frozen)).resolves.toEqual({ pages: 7 });
    expect((await PDFDocument.load(frozen)).catalog.has(PDFName.of("AcroForm"))).toBe(false);
    expect(text(frozen)[2]).toContain(d.coOwnerName);
    expect(d).toEqual(original);
  });
  it.each(["MD", "NJ"])("requires a real uploaded PDF and correct form identity in uploaded mode on %s claims", async claimState => {
    const d = draft(claimState); d.poaMode = "uploaded";
    await expect(renderTotalLossPacket(d, {})).rejects.toThrow("requires one uploaded approved state POA PDF");
    const attachment = await pdf("SYNTHETIC DIFFERENT STATE FORM");
    await expect(renderTotalLossPacket(d, { poa: [attachment] })).rejects.toThrow("do not relabel VR-470");
    d.poaFormName = "Synthetic approved POA"; d.poaFormNumber = "SYN-123";
    await expect(renderTotalLossPacket(d, { poa: [attachment, attachment] })).rejects.toThrow("requires one uploaded");
    await expect(renderTotalLossPacket(d, { poa: [{ ...attachment, mimeType: "image/png" }] })).rejects.toThrow("requires one uploaded");
    await expect(renderTotalLossPacket(d, { poa: [await pdf("SYNTHETIC MULTIPAGE", 2)] })).rejects.toThrow("one US Letter page");
    await expect(renderTotalLossPacket(d, { poa: [{ ...attachment, bytes: sources.get(assets.marylandPoa.key)! }] })).rejects.toThrow("cannot be relabeled");
  });
  it.each(["MD", "NJ"])("keeps the different uploaded form intact and requires manual fields for both owners on %s claims", async claimState => {
    const d = draft(claimState, true); d.poaMode = "uploaded"; d.poaFormName = "Synthetic approved POA"; d.poaFormNumber = "SYN-123";
    const attachment = await pdf("SYNTHETIC DIFFERENT STATE FORM");
    const result = await renderTotalLossPacket(d, { poa: [attachment] });
    expect(text(result.bytes)[2]).toBe(text(attachment.bytes)[0]);
    expect(result.suggestedFields).toHaveLength(12);
    expect(result.suggestedFields.some(f => f.page === 3)).toBe(false);
    const workspace = addSuggestedTLOwnerFields({ tl: d, attachments: { ...emptyAttachments(), poa: ["retained-original"] }, recipients: [], fields: [], routing: "sequential" }, result.suggestedFields);
    expect(validateTLCoOwnerSigning(workspace, result.suggestedFields, 7).filter(e => /approved state form/.test(e))).toHaveLength(4);
    for (const [i, recipient] of workspace.recipients.entries()) for (const type of ["signature", "date"] as const) workspace.fields.push({ id: `${recipient.id}-${type}`, recipientId: recipient.id, page: 3, type, x: type === "date" ? 70 : 10, y: 20 + i * 20, width: 20, height: 4, required: true, label: "Manually placed uploaded POA field" });
    expect(validateTLCoOwnerSigning(workspace, result.suggestedFields, 7)).toEqual([]);
    const frozen = await freezeTLFormAppearances(result.bytes);
    await expect(validateAvowSignablePdf(frozen)).resolves.toEqual({ pages: 7 });
    expect(text(frozen)[2]).toBe(text(attachment.bytes)[0]);
  });
  it("preserves uploaded form appearances through flattening without filling owner fields", async () => {
    const source = await PDFDocument.create(), page = source.addPage([612, 792]);
    const field = source.getForm().createTextField("Synthetic uploaded owner");
    field.setText("Retained uploaded value"); field.addToPage(page, { x: 54, y: 600, width: 300, height: 20 });
    const attachment = { filename: "synthetic-fillable.pdf", mimeType: "application/pdf", bytes: await source.save() };
    const d = draft(); d.poaMode = "uploaded"; d.poaFormName = "Virginia Synthetic POA"; d.poaFormNumber = "SYN-123";
    const result = await renderTotalLossPacket(d, { poa: [attachment] });
    expect((await PDFDocument.load(result.bytes)).getForm().getTextField("Synthetic uploaded owner").getText()).toBe("Retained uploaded value");
    const content = buildTLContent(d);
    expect(content.middle).toContain("Enclosed is a Virginia Synthetic POA SYN-123.");
    expect(content.middle).not.toContain("New Jersey Virginia");
    expect(content.enclosures).toContain("; Power of Attorney (SYN-123)");
    expect(content.release6).toContain("New Jersey");
    const frozen = await freezeTLFormAppearances(result.bytes);
    await expect(validateAvowSignablePdf(frozen)).resolves.toEqual({ pages: 7 });
    expect(text(frozen)[2]).toContain("Retained uploaded value");
    expect(text(frozen)[2]).not.toContain(d.claimantName);
  });
  it.each(["MD", "NJ"])("preserves legacy %s snapshots, renderer branch and wording without adding defaults", async claimState => {
    const d = draft(claimState); delete d.poaMode;
    const upload = claimState !== "MD";
    if (upload) { d.poaFormName = "Synthetic approved POA"; d.poaFormNumber = "SYN-123"; }
    const before = structuredClone(d), attachment = await pdf("LEGACY UPLOADED POA");
    const result = await renderTotalLossPacket(d, upload ? { poa: [attachment] } : {});
    expect(result.suggestedFields.filter(f => f.page === 3)).toHaveLength(upload ? 0 : 2);
    expect(text(result.bytes)[2]).toContain(upload ? "LEGACY UPLOADED POA" : "SYNTHETIC MARYLAND POA FIXTURE");
    expect(buildTLContent(d).middle).toContain(upload ? "New Jersey Synthetic approved POA SYN-123" : "Maryland Restricted Power of Attorney VR-470");
    expect(d).toEqual(before); expect(Object.hasOwn(d, "poaMode")).toBe(false);
  });
  it("does not silently replace selected uploads or silently relabel Maryland metadata", async () => {
    const d = draft();
    await expect(renderTotalLossPacket(d, { poa: [await pdf("UNEXPECTED UPLOAD")] })).rejects.toThrow("not an uploaded replacement");
    d.poaFormNumber = "SYN-123";
    await expect(renderTotalLossPacket(d, {})).rejects.toThrow("must identify the supplied");
  });
  it("preserves literal wording edits while using Maryland and the original claim governing law", () => {
    const d = draft(); d.edits = { middle: "Literal uploaded-form wording override" };
    const content = buildTLContent(d);
    expect(content.middle).toBe(d.edits.middle);
    expect(content.enclosures).toContain("Maryland Power of Attorney (VR-470 (12-25))");
    expect(content.release6).toContain("New Jersey");
  });
});
