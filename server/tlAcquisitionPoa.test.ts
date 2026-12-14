import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, PDFName, PDFString, StandardFonts } from "pdf-lib";
import { addSuggestedTLOwnerFields, emptyAttachments, hasTLPoaRepresentative, initialTLDraft, isTLPoaRequired, resolveTLPoaMode, syncTLOwnerRecipients, validateSigningFields, validateTLDraft, validateTLRequiredSigning, workspaceDraftSchema, type AvowDraft, type TLDraft } from "../shared/avowprint";
import { buildTLContent } from "../shared/tlSettlementContent";

// Every document is fabricated here, using only installed fonts. Native PDF
// safety/assembly paths are real; no DB, provider, customer or external read.
const assets = vi.hoisted(() => Object.fromEntries(["stationery", "marylandPoa", "regularFont", "boldFont"].map(id => [id, { key: `synthetic-acquisition/${id}`, sha256: "", size: 0 }])) as Record<"stationery" | "marylandPoa" | "regularFont" | "boldFont", { key: string; sha256: string; size: number }>);
vi.mock("./tlSettlementAssets", () => ({ tlSettlementAssets: assets }));
vi.mock("./storage", () => ({ storageGetSignedUrl: vi.fn(async (key: string) => `https://synthetic-acquisition.test/${key}`) }));
import { renderTotalLossPacket, type TLAttachment, type TLAttachments } from "./tlSettlementPdf";
import { freezeTLFormAppearances } from "./avowprintService";
import { validateAvowSignablePdf } from "./avowprintSeal";

const temp = mkdtempSync(join(tmpdir(), "tl-acquisition-poa-"));
const sources = new Map<string, Uint8Array>();
const requests: string[] = [];
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
let sequence = 0;
function text(bytes: Uint8Array) {
  const path = join(temp, `${++sequence}.pdf`); writeFileSync(path, bytes);
  return execFileSync("pdftotext", ["-layout", path, "-"], { encoding: "utf8" }).split("\f").filter(page => page.trim());
}
function draft(variant: TLDraft["variant"] = "1", joint = false): TLDraft {
  return { ...initialTLDraft("2026-12-14"), titleReturnInstructions: undefined, variant, claimantName: "Taylor Example", claimantEmail: "taylor@example.test", street: "100 Example Street", city: "Newark", state: "NJ", zip: "07102", claimState: "MD", salutation: "Taylor", claimNumber: "SYNTHETIC-ACQUISITION", dateOfLoss: "2026-11-12", vehicle: "2019 Honda Civic", vin: "1HGCV1F14KA123456", adjustedValue: "10000.00", taxRate: "6.625", dmvFee: "35.00", salvage: "100.00", operatorName: "Jordan Sample", vehicleMake: "Honda", modelYear: "2019", titleNumber: "SYNTHETIC-TITLE", mileage: "123456", storageFacility: "Synthetic Yard", hasCoOwner: joint, coOwnerName: "Casey Example", coOwnerEmail: "casey@example.test", coOwnerStreet: "200 Example Road", coOwnerCity: "Richmond", coOwnerState: "VA", coOwnerZip: "23219", unavailable: { ccc: "Synthetic unavailable", license: "Synthetic unavailable", registration: "Synthetic unavailable", title: "Synthetic unavailable" } };
}
async function pdf(labels: string[], unsafe = false): Promise<TLAttachment> {
  const doc = await PDFDocument.create();
  for (const label of labels) doc.addPage([612, 792]).drawText(label, { x: 54, y: 740, size: 10 });
  if (unsafe) doc.catalog.set(PDFName.of("OpenAction"), doc.context.obj({ S: "JavaScript", JS: PDFString.of("app.alert('synthetic')") }));
  return { filename: "synthetic-state-source.pdf", mimeType: "application/pdf", bytes: await doc.save() };
}
async function marylandFixture() {
  const doc = await PDFDocument.create(), page = doc.addPage([612, 792]), form = doc.getForm();
  page.drawText("SYNTHETIC MARYLAND POA VR-470 (12-25)", { x: 20, y: 775, size: 8 });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fixed = { "Legal First Name": "Whip Inc - Samantha Stone", "Business Name": "Whip Inc.", Representative: "Samantha Stone", Capacity: "Title Clerk", "Power of Attorney Street Address": "14670 Southlawn Lane", "Power of Attorney City": "Rockville", "Power of Attorney State": "MD", "Power of Attorney Zip Code": "20850" };
  const variable = ["Owner's First Name", "Owner's Street Address", "Owner's City", "Owner's State", "Owner's Zip Code", "Co-Owner's First Name", "co-Owner's Street Address", "Co-Owner's City", "Co-Owner's State", "Co-Owner's Zip Code", "Vehicle Make", "Model Year", "Vehicle Identification Number", "Title Number", "Vehicle Mileage"];
  const blank = ["Owner's Signature", "Owner's Signature Date", "Co-Owner's Signature", "co-Owner's Signature Date", "Representative Signature", "Capcaity 2", "Owner's Signature Date 5"];
  for (const [i, name] of [...Object.keys(fixed), ...variable, ...blank].entries()) {
    const field = form.createTextField(name); field.setText(fixed[name as keyof typeof fixed] ?? "");
    field.addToPage(page, { x: 20, y: 740 - i * 20, width: 320, height: 17, font });
  }
  for (const [i, name] of ["Titling Check Box", "Mileage in Excess of Mechanical Limits Check Box", "Odometer Discrepancy Check Box"].entries()) {
    const field = form.createCheckBox(name); field.addToPage(page, { x: 400, y: 700 - i * 25, width: 15, height: 15 }); if (!i) field.check();
  }
  return await doc.save();
}
beforeAll(async () => {
  const data = { stationery: (await pdf(["SYNTHETIC STATIONERY"])).bytes, marylandPoa: await marylandFixture(), regularFont: readFileSync("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"), boldFont: readFileSync("/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf") };
  for (const id of Object.keys(assets) as (keyof typeof assets)[]) {
    sources.set(assets[id].key, data[id]); assets[id].size = data[id].byteLength; assets[id].sha256 = hash(data[id]);
  }
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input)), key = url.pathname.slice(1);
    if (url.origin !== "https://synthetic-acquisition.test" || !sources.has(key)) throw new Error("External access forbidden in acquisition tests");
    requests.push(key); return new Response(Buffer.from(sources.get(key)!));
  }));
});
afterAll(() => { vi.unstubAllGlobals(); rmSync(temp, { recursive: true, force: true }); });
const cases = (["2", "3", "4", "1"] as const).flatMap(variant => [false, true].map(joint => [variant, joint] as const));
const workspace = (tl: TLDraft): AvowDraft => ({ tl, recipients: [], fields: [], routing: "sequential", attachments: emptyAttachments() });

describe("acquisition-only POA on fresh native Total Loss packets", () => {
  // Non1 cases run first: prove they never even fetch the approved POA asset.
  it.each(cases)("preserves source offsets and exact mandatory owner lines in variant %s joint=%s", async (variant, joint) => {
    const d = draft(variant, joint), original = structuredClone(d);
    d.unavailable = { ccc: "", license: "", registration: "", title: "" };
    const inputs: TLAttachments = { ccc: [await pdf(["CCC FIRST", "CCC SECOND"])], license: [await pdf(["LICENSE FIRST"])], registration: [await pdf(["REGISTRATION FIRST"])], title: [await pdf(["TITLE FIRST", "TITLE SECOND"])] };
    const fingerprints = Object.fromEntries(Object.entries(inputs).map(([slot, files]) => [slot, files!.map(file => hash(file.bytes))]));
    const result = await renderTotalLossPacket(d, inputs), pages = text(result.bytes), poa = variant === "1", offset = poa ? 3 : 2;
    expect(isTLPoaRequired(d)).toBe(poa); expect(result.pages).toBe(offset + 6);
    expect(pages[0]).toContain("SYNTHETIC STATIONERY"); expect(pages[1]).toContain("GENERAL RELEASE");
    expect(pages[1]).toContain("State of Maryland");
    if (poa) expect(pages[2]).toContain("SYNTHETIC MARYLAND POA VR-470");
    else {
      expect(requests).not.toContain(assets.marylandPoa.key);
      expect(pages.join(" ")).not.toMatch(/VR-470|Samantha Stone|Power of Attorney/);
      expect((await PDFDocument.load(result.bytes)).catalog.has(PDFName.of("AcroForm"))).toBe(false);
    }
    for (const [i, label] of ["CCC FIRST", "CCC SECOND", "LICENSE FIRST", "REGISTRATION FIRST", "TITLE FIRST", "TITLE SECOND"].entries()) expect(pages[offset + i]).toContain(label);
    expect(Object.fromEntries(Object.entries(inputs).map(([slot, files]) => [slot, files!.map(file => hash(file.bytes))]))).toEqual(fingerprints);
    expect(result.suggestedFields).toHaveLength((joint ? 2 : 1) * (poa ? 8 : 6));
    for (const co of [false, ...(joint ? [true] : [])]) for (const page of poa ? [1, 2, 3] : [1, 2]) {
      expect(result.suggestedFields.filter(f => f.page === page && /co-owner/i.test(f.label) === co).map(f => f.type).sort()).toEqual((page === 3 ? ["date", "signature"] : ["date", "name", "signature"]).sort());
    }
    const full = addSuggestedTLOwnerFields(workspace(d), result.suggestedFields);
    expect(validateTLRequiredSigning(full, result.suggestedFields, result.pages)).toEqual([]);
    expect(validateSigningFields(full.recipients, full.fields, result.pages)).toEqual([]);
    for (const field of full.fields) {
      const omitted = { ...full, fields: full.fields.filter(f => f.id !== field.id) };
      expect(validateTLRequiredSigning(omitted, result.suggestedFields, result.pages).length, `missing ${field.label}`).toBeGreaterThan(0);
      const moved = { ...full, fields: full.fields.map(f => f.id === field.id ? { ...f, x: f.x + 1 } : f) };
      expect(validateTLRequiredSigning(moved, result.suggestedFields, result.pages).length, `moved ${field.label}`).toBeGreaterThan(0);
    }
    const frozen = await freezeTLFormAppearances(result.bytes);
    await expect(validateAvowSignablePdf(Buffer.from(frozen))).resolves.toEqual({ pages: result.pages });
    expect({ ...d, unavailable: original.unavailable }).toEqual(original);
  });
  it.each((["2", "3", "4"] as const).flatMap(variant => [false, true].map(joint => [variant, joint] as const)))("ignores stale POA metadata, selections and managed representative in variant %s joint=%s without reading bytes", async (variant, joint) => {
    const d = draft(variant, joint); d.claimState = "VA"; d.poaMode = "uploaded"; d.poaFormName = ""; d.poaFormNumber = ""; d.poaRepresentativeEmail = "bad"; d.mileage = "obsolete unfinished 123.4 miles";
    const obsolete = { filename: "obsolete-cached.pdf", mimeType: "unsupported/inactive", get bytes(): Uint8Array { throw new Error("Inactive POA bytes must not be read"); } };
    const result = await renderTotalLossPacket(d, { poa: Array.from({ length: 21 }, () => obsolete) });
    expect(result.pages).toBe(6); expect(text(result.bytes)[2]).toContain("CCC valuation");
    expect(text(result.bytes)[1]).toContain("State of Virginia");
    expect(validateTLDraft(d)).toEqual([]); expect(hasTLPoaRepresentative(d)).toBe(false);
    const inactiveMaryland = { ...d, poaMode: "maryland" as const };
    expect(validateTLDraft(inactiveMaryland)).toEqual([]); expect(hasTLPoaRepresentative(inactiveMaryland)).toBe(false);
    const mdResult = await renderTotalLossPacket(inactiveMaryland, { poa: [obsolete] });
    expect(text(mdResult.bytes)).toEqual(text(result.bytes));
    expect(mdResult.suggestedFields).toEqual(result.suggestedFields);
    const full = addSuggestedTLOwnerFields(workspace(d), result.suggestedFields);
    full.attachments.poa = ["obsolete-retained-id"];
    full.recipients.push({ id: "obsolete-rep", name: "Samantha Stone", email: "bad", role: "signer", order: 3, authentication: "email", tlRepresentative: true });
    full.fields.push({ id: "obsolete-poa", recipientId: "claimant", type: "signature", page: 3, x: 10, y: 60, width: 30, height: 3, required: true, label: "Maryland POA — Owner's Signature" });
    full.fields.push({ id: "safe-manual", recipientId: "claimant", type: "text", page: 3, x: 10, y: 10, width: 30, height: 3, required: false, label: "Reviewed CCC note" });
    full.fields.push({ id: "custom-poa-note", recipientId: "claimant", type: "text", page: 3, x: 45, y: 10, width: 30, height: 3, required: false, label: "Custom POA review note on retained source" });
    const before = structuredClone(full), cleaned = syncTLOwnerRecipients(full);
    expect(cleaned.recipients.some(r => r.tlRepresentative)).toBe(false);
    expect(cleaned.fields.some(f => f.id === "obsolete-poa")).toBe(false);
    expect(cleaned.fields.some(f => f.id === "safe-manual")).toBe(true);
    expect(cleaned.fields.some(f => f.id === "custom-poa-note")).toBe(true);
    expect(cleaned.attachments.poa).toEqual(["obsolete-retained-id"]);
    expect(cleaned.tl).toEqual(d); expect(full).toEqual(before);
    expect(validateSigningFields(cleaned.recipients, cleaned.fields, 6)).toEqual([]);
    expect(validateTLRequiredSigning(cleaned, result.suggestedFields, 6)).toEqual([]);
    expect(addSuggestedTLOwnerFields(cleaned, [{ ...result.suggestedFields[0], page: 3, label: "Maryland POA — Owner's Signature" }]).fields).toEqual(cleaned.fields);
  });
  it.each(["2", "3", "4"] as const)("still rejects unsafe active CCC sources in non-acquisition variant %s", async variant => {
    const d = draft(variant); d.unavailable.ccc = "";
    const source = await pdf(["UNSAFE ACTIVE CCC"], true), before = hash(source.bytes);
    await expect(renderTotalLossPacket(d, { ccc: [source], poa: [{ filename: "inactive.pdf", mimeType: "application/pdf", bytes: new Uint8Array() }] })).rejects.toThrow(/Unsupported/);
    expect(hash(source.bytes)).toBe(before);
  });
  it.each([false, true])("keeps uploaded acquisition source intact and requires manual owner POA lines, joint=%s", async joint => {
    const d = draft("1", joint); d.claimState = "VA"; delete d.poaMode; d.poaFormName = "Approved Synthetic State POA"; d.poaFormNumber = "SYN-STATE-01";
    expect(resolveTLPoaMode(d)).toBe("uploaded");
    const source = await pdf(["APPROVED SYNTHETIC VIRGINIA SOURCE"]), before = hash(source.bytes);
    const result = await renderTotalLossPacket(d, { poa: [source] });
    expect(text(result.bytes)[2]).toBe(text(source.bytes)[0]); expect(hash(source.bytes)).toBe(before);
    expect(text(result.bytes)[1]).toContain("State of Virginia"); expect(result.suggestedFields.some(f => f.page === 3)).toBe(false);
    const full = addSuggestedTLOwnerFields(workspace(d), result.suggestedFields);
    expect(validateTLRequiredSigning(full, result.suggestedFields, 7).filter(e => /approved state form/.test(e))).toHaveLength(joint ? 4 : 2);
    for (const [i, recipient] of full.recipients.entries()) for (const type of ["signature", "date"] as const) full.fields.push({ id: `${recipient.id}-${type}`, recipientId: recipient.id, type, page: 3, x: type === "date" ? 70 : 10, y: 20 + 20 * i, width: 20, height: 4, required: true, label: "Manual approved POA line" });
    expect(validateTLRequiredSigning(full, result.suggestedFields, 7)).toEqual([]);
    full.fields[full.fields.length - 1].page = 4;
    expect(validateTLRequiredSigning(full, result.suggestedFields, 7).join(" ")).toContain("approved state form");
  });
  it("keeps acquisition POA missing, invalid identity, multipage, unsafe and Maryland relabeling blocked", async () => {
    const d = draft(); d.claimState = "VA"; d.poaMode = "uploaded";
    await expect(renderTotalLossPacket(d, {})).rejects.toThrow("requires one uploaded approved state POA PDF");
    const source = await pdf(["APPROVED SYNTHETIC STATE SOURCE"]);
    await expect(renderTotalLossPacket(d, { poa: [source] })).rejects.toThrow("do not relabel VR-470");
    d.poaFormName = "Approved Synthetic POA"; d.poaFormNumber = "SYN-01";
    await expect(renderTotalLossPacket(d, { poa: [await pdf(["FIRST", "SECOND"])] })).rejects.toThrow("one US Letter page");
    await expect(renderTotalLossPacket(d, { poa: [await pdf(["UNSAFE"], true)] })).rejects.toThrow(/Unsupported/);
    await expect(renderTotalLossPacket(d, { poa: [{ ...source, bytes: sources.get(assets.marylandPoa.key)! }] })).rejects.toThrow("cannot be relabeled");
    const md = draft(); md.poaRepresentativeEmail = "bad";
    expect(validateTLDraft(md)).toContain("Enter a valid Maryland POA representative email.");
    await expect(renderTotalLossPacket(md, {})).rejects.toThrow("representative email");
    md.poaRepresentativeEmail = ""; md.mileage = "123.4";
    expect(validateTLDraft(md)).toContain("Mileage must be whole miles, without tenths.");
    await expect(renderTotalLossPacket(md, {})).rejects.toThrow("Mileage must be whole miles");
  });
  it("preserves explicit mode semantics and legacy immutable draft shape without state/address/tax rewrites", () => {
    const d = draft(); d.claimState = "NJ";
    expect(resolveTLPoaMode(d)).toBe("maryland"); // saved explicit choice is not silently rewritten
    const before = structuredClone(d);
    expect(workspaceDraftSchema.parse(workspace(d)).tl).toEqual(before);
    expect(buildTLContent(d).release6).toContain("State of New Jersey");
    delete d.poaMode; expect(resolveTLPoaMode(d)).toBe("uploaded");
    expect(workspaceDraftSchema.parse(workspace(d)).tl).not.toHaveProperty("poaMode");
    expect(d.street).toBe(before.street); expect(d.coOwnerState).toBe(before.coOwnerState); expect(d.taxRate).toBe(before.taxRate); expect(d.dmvFee).toBe(before.dmvFee);
  });
});
