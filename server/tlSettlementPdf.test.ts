import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { PDFDocument, PDFName, StandardFonts, degrees } from "pdf-lib";
import { buildTLContent, tlEditableKeys } from "../shared/tlSettlementContent";
import { initialTLDraft, fieldSchema, type TLDraft } from "../shared/avowprint";
import { tlSettlementAssets } from "./tlSettlementAssets";
import { fitTLImage, normalizeTLImage, renderTotalLossPacket, type TLAttachments } from "./tlSettlementPdf";

vi.mock("./storage", () => ({ storageGetSignedUrl: vi.fn(async (key: string) => `https://approved-assets.test/${key}`) }));
const assetDir = process.env.TL_TEST_ASSET_DIR ?? "/home/ubuntu/webdev-static-assets/avowprint";
const sourceDir = process.env.TL_TEST_SOURCE_DIR ?? "/home/ubuntu/avowprint-pdf-work";
const hasAssets = existsSync(join(assetDir, "letter-stationery.pdf"));
const hasSources = existsSync(join(sourceDir, "source-1-page1.txt"));
const temp = mkdtempSync(join(tmpdir(), "tl-render-test-"));
const names = { stationery: "letter-stationery.pdf", marylandPoa: "maryland-vr470.pdf", regularFont: "LiberationSans-Regular.ttf", boldFont: "LiberationSans-Bold.ttf" };
let seq = 0;
const compact = (text: string) => text.replace(/\s+/g, " ").trim();
// This source/order/geometry fixture represents a saved packet before title-return opt-in.
function draft(variant: TLDraft["variant"] = "1"): TLDraft {
  return { ...initialTLDraft("2026-12-07"), titleReturnInstructions: undefined, variant, claimantName: "Taylor Example", street: "100 Example Street", city: "Rockville", state: "MD", zip: "20850", claimantEmail: "taylor@example.invalid", salutation: "Mx. Example", claimNumber: "SYNTHETIC-2026-000123-FULL", dateOfLoss: "2026-11-12", vehicle: "2019 Honda Civic LX", vin: "1HGCV1F14KA123456", adjustedValue: "2557.65", taxRate: "6.625", dmvFee: "35.00", salvage: "700.00", operatorName: "Jordan Sample", vehicleMake: "Honda", modelYear: "2019", titleNumber: "SYNTHETIC123", mileage: "123456", storageFacility: "Example Yard, 200 Fictional Road, Rockville MD 20850", unavailable: { ccc: "Synthetic fixture: no valuation supplied", license: "Synthetic fixture: no license supplied", registration: "Synthetic fixture: no registration supplied", title: "Synthetic fixture: no title supplied" } };
}
function jointDraft(variant: TLDraft["variant"] = "1"): TLDraft {
  return { ...draft(variant), hasCoOwner: true, coOwnerName: "Casey Example", coOwnerEmail: "casey@example.invalid", coOwnerStreet: "202 Coowner Avenue", coOwnerCity: "Bethesda", coOwnerState: "MD", coOwnerZip: "20814" };
}
function extracted(bytes: Uint8Array) {
  const path = join(temp, `${++seq}.pdf`); writeFileSync(path, bytes);
  return execFileSync("pdftotext", ["-layout", path, "-"], { encoding: "utf8" }).split("\f").filter(p => p.trim());
}
type Rectangle = { x: number; y: number; width: number; height: number };
const overlaps = (a: Rectangle, b: Rectangle) => a.x < b.x + b.width - 0.001 && b.x < a.x + a.width - 0.001 && a.y < b.y + b.height - 0.001 && b.y < a.y + a.height - 0.001;
function assertSigningGeometry(result: Awaited<ReturnType<typeof renderTotalLossPacket>>) {
  const points = result.suggestedFields.map(f => ({ ...f, x: f.x * 612 / 100, y: f.y * 792 / 100, width: f.width * 612 / 100, height: f.height * 792 / 100 }));
  for (const [i, field] of points.entries()) {
    expect(field.required).toBe(true);
    expect(field.x).toBeGreaterThanOrEqual(0); expect(field.y).toBeGreaterThanOrEqual(0);
    expect(field.x + field.width).toBeLessThanOrEqual(612.001); expect(field.y + field.height).toBeLessThanOrEqual(792.001);
    if (field.type === "signature") { expect(field.width).toBeGreaterThanOrEqual(150); expect(field.height).toBeGreaterThanOrEqual(15.5); }
    for (const other of points.slice(i + 1).filter(f => f.page === field.page)) expect(overlaps(field, other), `${field.label} overlaps ${other.label}`).toBe(false);
    if (field.page === 1) expect(field.y + field.height).toBeLessThan(792 - 36); // source footer rule is at 29.85 pt
  }
  // Inspect only the newly generated synthetic packet. Signing appearances must not
  // cover printed prose, legal names or labels; no source/upload image is rendered.
  const path = join(temp, `${++seq}-geometry.pdf`); writeFileSync(path, result.bytes);
  const bbox = execFileSync("pdftotext", ["-bbox", "-f", "1", "-l", "2", path, "-"], { encoding: "utf8" });
  const pages = [...bbox.matchAll(/<page\b[^>]*>([\s\S]*?)<\/page>/g)];
  expect(pages).toHaveLength(2);
  pages.forEach((page, index) => {
    for (const match of page[1].matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)) {
      const word = { x: Number(match[1]), y: Number(match[2]), width: Number(match[3]) - Number(match[1]), height: Number(match[4]) - Number(match[2]) };
      expect(word.x).toBeGreaterThanOrEqual(0); expect(word.y).toBeGreaterThanOrEqual(0);
      expect(word.x + word.width).toBeLessThanOrEqual(612); expect(word.y + word.height).toBeLessThanOrEqual(792);
      for (const field of points.filter(f => f.page === index + 1)) expect(overlaps(word, field), `${match[5]} overlaps ${field.label}`).toBe(false);
      if (index === 0 && word.y < 792 - 29.85) expect(word.y + word.height).toBeLessThan(792 - 29.85);
    }
  });
}
async function pdf(labels: string[], rotate = false) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica);
  for (const label of labels) { const page = doc.addPage([612, 792]); page.drawText(label, { x: 54, y: 700, font, size: 12 }); if (rotate) page.setRotation(degrees(90)); }
  return { filename: "synthetic.pdf", mimeType: "application/pdf", bytes: await doc.save() };
}

beforeAll(() => {
  if (!hasAssets) return;
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    const entry = Object.entries(tlSettlementAssets).find(([, value]) => url.endsWith(value.key));
    if (!entry) throw new Error("Unexpected external request in renderer tests");
    return new Response(readFileSync(join(assetDir, names[entry[0] as keyof typeof names])));
  }));
});
afterAll(() => { vi.unstubAllGlobals(); rmSync(temp, { recursive: true, force: true }); });

describe("approved total-loss content", () => {
  it("provides stable literal edit keys without recursive substitution", () => {
    const d = draft(); d.edits = { opening: "Literal [VIN] and ${claimantName}", release7: "" };
    const content = buildTLContent(d);
    expect(content.opening).toBe(d.edits.opening); expect(content.release7).toBe("");
    expect(tlEditableKeys).toHaveLength(12);
    expect(content.handlerName).toBe("Giovanni Cabrera");
    expect(content.letterDate).toBe("December 7, 2026");
  });
  it.each(["1", "2", "3", "4"] as const)("merges every variable without unresolved brackets for variant %s", variant => {
    const content = buildTLContent(draft(variant));
    for (const key of tlEditableKeys) expect(content[key]).not.toMatch(/\[[^\]]+\]/);
    expect(content.release1).toContain("together with Jordan Sample, the operator");
    expect(content.release6).toBe("This Release shall be governed by and construed in accordance with the laws of the State of Maryland.");
    expect(content.amountRows.at(-1)?.label).toBe("Settlement amount");
    expect(content.amountRows.some(r => r.label === "DMV fee")).toBe(variant !== "2");
  });
  it("presents source-defined amount rows and parent-calculated cents with salvage in parentheses", () => {
    expect(buildTLContent(draft("2")).amountRows).toEqual([
      { label: "Adjusted vehicle value", amount: "$2,557.65" },
      { label: "Less estimated salvage value", amount: "($700.00)" },
      { label: "Vehicular tax (6.625%)", amount: "$123.07" },
      { label: "Settlement amount", amount: "$1,980.72", total: true },
    ]);
  });
  it.each(["1", "2", "3", "4"] as const)("scopes both owners to one joint settlement and release in variant %s", variant => {
    const d = jointDraft(variant), joint = buildTLContent(d), solo = buildTLContent(draft(variant));
    expect(joint.acceptance).toContain("We jointly accept the total loss settlement");
    expect(joint.acceptance).toContain("payable jointly to us");
    expect(joint.acceptance).not.toMatch(/\bI\b|\bme\b|\bmy\b/);
    expect(joint.amountRows).toEqual(solo.amountRows);
    expect(joint.release1).toContain("Taylor Example and Casey Example (individually and collectively, “Claimant”)");
    expect(joint.release3).toContain("Claimant is a titled owner");
    expect(joint.release7).toContain("Each Claimant has signed");
    d.hasCoOwner = false;
    expect(buildTLContent(d)).toEqual(solo);
  });
  it("keeps joint literal overrides verbatim, without pronoun edits or claimant-name substitution", () => {
    const d = jointDraft();
    d.edits = { acceptance: "I accept this literal [AMOUNT] override.", release1: "Literal Claimant wording with [Name]", release3: "Claimant is the titled owner (literal).", release7: "" };
    const c = buildTLContent(d);
    for (const [key, value] of Object.entries(d.edits)) expect(c[key as keyof typeof c]).toBe(value);
  });
  it("preserves legal names literally when joint claimant names contain replacement-string characters", () => {
    const d = jointDraft(); d.claimantName = "Taylor $& Example"; d.coOwnerName = "Casey $' Example";
    expect(buildTLContent(d).release1).toContain(`${d.claimantName} and ${d.coOwnerName} (individually and collectively, “Claimant”)`);
  });
  it.skipIf(!hasSources).each(["1", "2", "3", "4"] as const)("matches every full approved source paragraph in variant %s", variant => {
    const d = draft(variant), c = buildTLContent(d);
    // Independent source text was extracted from each uploaded PDF without rendering it.
    let source = compact(readFileSync(join(sourceDir, `source-${variant}-page1.txt`), "utf8") + " " + readFileSync(join(sourceDir, `source-${variant}-page2.txt`), "utf8"));
    const replacements: Record<string, string> = { "[Year Make Model]": d.vehicle, "[Claimant Name]": d.claimantName, "[Operator Name]": d.operatorName, "[VIN]": d.vin, "[Month D, YYYY]": c.dateOfLoss, "[State]": "Maryland", "[Power of Attorney form name and number]": `${d.poaFormName} ${d.poaFormNumber}`, "[storage facility name and address]": d.storageFacility };
    for (const [from, to] of Object.entries(replacements)) source = source.split(from).join(to);
    // Amount occurrences intentionally differ by paragraph; compare exact literal prose after neutralizing only currency merge values.
    const neutral = (text: string) => compact(text).replace(/\[\$[0-9,.]+\]|\$[0-9,]+\.\d{2}/g, "{AMOUNT}");
    for (const key of tlEditableKeys) expect(neutral(source), key).toContain(neutral(c[key]));
  });
});

// The approved non-PII PDFs/fonts intentionally live outside Git. Prepare with the documented
// external script or TL_TEST_ASSET_DIR; production always loads the fixed storage manifest.
describe.skipIf(!hasAssets)("source-faithful PDF renderer", () => {
  it("verifies every approved source fixture against its immutable manifest hash", () => {
    for (const [id, asset] of Object.entries(tlSettlementAssets)) {
      const bytes = readFileSync(join(assetDir, names[id as keyof typeof names]));
      expect(bytes.length).toBe(asset.size); expect(createHash("sha256").update(bytes).digest("hex")).toBe(asset.sha256);
    }
  });
  it.each(["1", "2", "3", "4"] as const)("renders acquisition-only POA, ordered sources, exact text and unbranded release for variant %s", async variant => {
    const d = draft(variant), result = await renderTotalLossPacket(d, {}), pages = extracted(result.bytes), content = buildTLContent(d);
    expect(result.pages).toBe(variant === "1" ? 7 : 6); expect(pages).toHaveLength(variant === "1" ? 7 : 6);
    for (const key of ["opening", "value", "middle", "instructions", "acceptance"] as const) expect(compact(pages[0])).toContain(compact(content[key]));
    for (const key of ["release1", "release2", "release3", "release4", "release5", "release6", "release7"] as const) expect(compact(pages[1])).toContain(compact(content[key]));
    expect(pages[0]).toContain("20849-0622"); expect(pages[0]).toContain("20850"); expect(pages[0]).toContain("Giovanni Cabrera");
    expect(pages[1]).not.toMatch(/Witness|PO Box|claims@|855/);
    if (variant === "1") { expect(pages[2]).toContain("VR-470 (12-25)"); expect(pages[2]).toContain("Whip Inc - Samantha Stone"); expect(pages[2]).toContain("Taylor Example"); expect(pages[2]).toContain(d.vin); }
    else expect(pages.join(" ")).not.toMatch(/VR-470|Whip Inc - Samantha Stone|Power of Attorney/);
    ["CCC valuation", "Driver’s license", "Registration", "Title"].forEach((label, i) => expect(compact(pages[i + (variant === "1" ? 3 : 2)])).toContain(`${label} — not available:`));
    for (const [i, field] of result.suggestedFields.entries()) expect(fieldSchema.safeParse({ ...field, id: `f${i}`, recipientId: "owner" }).success).toBe(true);
    expect(result.suggestedFields.filter(f => f.page === 3)).toHaveLength(variant === "1" ? 2 : 0);
    expect(result.suggestedFields).toHaveLength(variant === "1" ? 8 : 6);
    assertSigningGeometry(result);
  });
  it.each(["1", "2", "3", "4"] as const)("renders both named owners with acquisition-appropriate required non-overlapping fields in variant %s", async variant => {
    const d = jointDraft(variant), result = await renderTotalLossPacket(d, {}), pages = extracted(result.bytes);
    expect(result.pages).toBe(variant === "1" ? 7 : 6); expect(pages).toHaveLength(variant === "1" ? 7 : 6);
    expect(compact(pages[0])).toContain("Owner: Taylor Example"); expect(compact(pages[0])).toContain("Co-owner: Casey Example");
    expect(compact(pages[0])).toContain(compact(buildTLContent(d).acceptance));
    expect(compact(pages[1])).toContain("Taylor Example and Casey Example");
    expect(compact(pages[1])).toContain("individually and collectively");
    expect(compact(pages[1])).toContain("Co-owner: Casey Example");
    if (variant === "1") { expect(pages[2]).toContain("Casey Example"); expect(pages[2]).toContain("202 Coowner Avenue"); expect(pages[2]).toContain("VR-470 (12-25)"); }
    else expect(pages.join(" ")).not.toMatch(/VR-470|Power of Attorney/);
    ["CCC valuation", "Driver’s license", "Registration", "Title"].forEach((label, i) => expect(compact(pages[i + (variant === "1" ? 3 : 2)])).toContain(`${label} — not available:`));
    expect(result.suggestedFields).toHaveLength(variant === "1" ? 16 : 12);
    for (const coOwner of [false, true]) {
      const fields = result.suggestedFields.filter(f => /co-owner/i.test(f.label) === coOwner);
      expect(fields).toHaveLength(variant === "1" ? 8 : 6);
      for (const page of variant === "1" ? [1, 2, 3] : [1, 2]) expect(fields.filter(f => f.page === page).map(f => f.type).sort()).toEqual((page === 3 ? ["date", "signature"] : ["date", "name", "signature"]).sort());
    }
    assertSigningGeometry(result);
  });
  it.each(["1", "2", "3", "4"] as const)("explicitly disabled cached co-owner data preserves exact solo text and geometry in variant %s", async variant => {
    const d = jointDraft(variant); d.hasCoOwner = false;
    const result = await renderTotalLossPacket(d, {}), solo = await renderTotalLossPacket(draft(variant), {});
    expect(extracted(result.bytes)).toEqual(extracted(solo.bytes));
    expect(result.suggestedFields).toEqual(solo.suggestedFields);
    expect(result.suggestedFields).toHaveLength(variant === "1" ? 8 : 6);
    expect(result.suggestedFields.some(f => /co-owner/i.test(f.label))).toBe(false);
    const form = (await PDFDocument.load(result.bytes)).getForm();
    if (variant === "1") for (const name of ["Co-Owner's First Name", "co-Owner's Street Address", "Co-Owner's City", "Co-Owner's State", "Co-Owner's Zip Code"]) expect(form.getTextField(name).getText() ?? "").toBe("");
    else expect(form.getFields()).toHaveLength(0);
    assertSigningGeometry(result);
  });
  it.each(["1", "2", "3", "4"] as const)("keeps legacy undefined-flag co-owner drafts jointly signable in variant %s", async variant => {
    const d = jointDraft(variant); delete d.hasCoOwner;
    const result = await renderTotalLossPacket(d, {}), pages = extracted(result.bytes);
    expect(result.suggestedFields).toHaveLength(variant === "1" ? 16 : 12);
    for (const page of pages.slice(0, variant === "1" ? 3 : 2)) expect(page).toContain("Casey Example");
    assertSigningGeometry(result);
  });
  it("preserves fixed POA values and all blank signature/title-clerk fields, fills co-owner and odometer flags", async () => {
    const d = jointDraft(); Object.assign(d, { notActualMileage: true, excessMileage: true });
    const result = await renderTotalLossPacket(d, {}), doc = await PDFDocument.load(result.bytes), form = doc.getForm();
    for (const [name, value] of Object.entries({ "Legal First Name": "Whip Inc - Samantha Stone", "Business Name": "Whip Inc.", Representative: "Samantha Stone", Capacity: "Title Clerk", "Power of Attorney Street Address": "14670 Southlawn Lane", "Power of Attorney City": "Rockville", "Power of Attorney State": "MD", "Power of Attorney Zip Code": "20850", "Co-Owner's First Name": "Casey Example", "Vehicle Mileage": "123456", "Title Number": "SYNTHETIC123" })) {
      expect(form.getTextField(name).getText()).toBe(value); expect(form.getTextField(name).isReadOnly()).toBe(true);
    }
    for (const [name, value] of Object.entries({ "co-Owner's Street Address": d.coOwnerStreet, "Co-Owner's City": d.coOwnerCity, "Co-Owner's State": d.coOwnerState, "Co-Owner's Zip Code": d.coOwnerZip })) {
      expect(form.getTextField(name).getText()).toBe(value); expect(form.getTextField(name).isReadOnly()).toBe(true);
    }
    for (const name of ["Owner's Signature Date", "co-Owner's Signature Date", "Capcaity 2", "Owner's Signature Date 5"]) { expect(form.getTextField(name).getText() ?? "").toBe(""); expect(form.getTextField(name).isReadOnly()).toBe(false); }
    for (const name of ["Owner's Signature", "Co-Owner's Signature", "Representative Signature"]) expect(form.getField(name).acroField.dict.has(PDFName.of("V"))).toBe(false);
    expect(form.getCheckBox("Titling Check Box").isChecked()).toBe(true);
    expect(form.getCheckBox("Odometer Discrepancy Check Box").isChecked()).toBe(true);
    expect(form.getCheckBox("Mileage in Excess of Mechanical Limits Check Box").isChecked()).toBe(true);
    expect(result.suggestedFields.filter(f => f.page === 3)).toHaveLength(4);
    expect(result.suggestedFields.some(f => f.label.includes("co-owner") && f.page === 2)).toBe(true);
  });
  it("retains PDF page order, visible orientation and multiple pages per attachment slot", async () => {
    const d = draft(); d.unavailable = { ccc: "", license: "", registration: "", title: "" };
    const attachments: TLAttachments = { ccc: [await pdf(["CCC FIRST", "CCC SECOND"])], license: [await pdf(["LICENSE FRONT", "LICENSE BACK"], true)], registration: [await pdf(["REGISTRATION PAGE"])], title: [await pdf(["TITLE FRONT", "TITLE BACK"])] };
    const result = await renderTotalLossPacket(d, attachments), pages = extracted(result.bytes), doc = await PDFDocument.load(result.bytes);
    expect(result.pages).toBe(10);
    ["CCC FIRST", "CCC SECOND", "LICENSE FRONT", "LICENSE BACK", "REGISTRATION PAGE", "TITLE FRONT", "TITLE BACK"].forEach((label, i) => expect(pages[i + 3]).toContain(label));
    for (const index of [5, 6]) {
      const page = doc.getPage(index);
      expect(page.getRotation().angle).toBe(0);
      expect(page.getSize()).toEqual({ width: 792, height: 612 });
      // Baked clockwise rotation keeps the original readable vertical text at
      // the same displayed coordinates. Do not merely assert /Rotate removal.
      const file = join(temp, `${++seq}-rotated-vector.pdf`); writeFileSync(file, result.bytes);
      const bbox = execFileSync("pdftotext", ["-bbox", "-f", String(index + 1), "-l", String(index + 1), file, "-"], { encoding: "utf8" });
      const word = /<word xMin="([^"]+)" yMin="([^"]+)" xMax="([^"]+)" yMax="([^"]+)">LICENSE<\/word>/.exec(bbox)!;
      expect(word).not.toBeNull();
      expect(Number(word[1])).toBeGreaterThan(695); expect(Number(word[3])).toBeLessThan(712);
      expect(Number(word[2])).toBeCloseTo(54, 1);
      expect(Number(word[4]) - Number(word[2])).toBeGreaterThan(Number(word[3]) - Number(word[1]));
    }
  });
  it("stacks two license photos on a single Letter page and keeps registration/title images on separate pages", async () => {
    const photo = { filename: "synthetic.png", mimeType: "image/png", bytes: await sharp({ create: { width: 800, height: 400, channels: 3, background: "#336699" } }).png().toBuffer() };
    const d = draft(); d.unavailable.license = ""; d.unavailable.registration = ""; d.unavailable.title = "";
    const result = await renderTotalLossPacket(d, { license: [photo, photo], registration: [photo, photo], title: [photo, photo] });
    expect(result.pages).toBe(9);
    const doc = await PDFDocument.load(result.bytes); expect(doc.getPage(4).getSize()).toEqual({ width: 612, height: 792 });
    const objects = doc.getPage(4).node.Resources()?.lookup(PDFName.of("XObject")); expect(String(objects)).toContain("Image");
  });
  it("rejects missing/contradictory slots, non-PDF CCC and falsely relabeled non-MD forms", async () => {
    const d = draft(); d.unavailable.title = "";
    await expect(renderTotalLossPacket(d, {})).rejects.toThrow("Title requires");
    await expect(renderTotalLossPacket(draft(), { ccc: [await pdf(["not allowed with unavailable"])] })).rejects.toThrow("both uploads and");
    const c = draft(); c.unavailable.ccc = "";
    await expect(renderTotalLossPacket(c, { ccc: [{ filename: "x.jpg", mimeType: "image/jpeg", bytes: new Uint8Array([1]) }] })).rejects.toThrow("CCC valuation accepts PDF only");
    const other = draft(); other.claimState = "VA"; delete other.poaMode;
    await expect(renderTotalLossPacket(other, {})).rejects.toThrow("requires one uploaded approved state POA PDF");
    await expect(renderTotalLossPacket(other, { poa: [await pdf(["approved fixture"])] })).rejects.toThrow("do not relabel VR-470");
  });
  it("rejects recognizable Maryland artwork uploaded under a different state form name", async () => {
    const d = draft(); d.claimState = "VA"; d.poaMode = "uploaded"; d.poaFormName = "Claimed approved form"; d.poaFormNumber = "TEST-ONLY-01";
    await expect(renderTotalLossPacket(d, { poa: [{ filename: "renamed.pdf", mimeType: "application/pdf", bytes: readFileSync(join(assetDir, "maryland-vr470.pdf")) }] })).rejects.toThrow("cannot be relabeled");
  });
  it("preserves an uploaded one-page non-MD POA without inventing its artwork or field map", async () => {
    const d = draft(); d.claimState = "VA"; delete d.poaMode; d.poaFormName = "Approved Synthetic Power of Attorney"; d.poaFormNumber = "TEST-ONLY-01";
    const result = await renderTotalLossPacket(d, { poa: [await pdf(["APPROVED SYNTHETIC STATE FORM"])] });
    expect(extracted(result.bytes)[2]).toContain("APPROVED SYNTHETIC STATE FORM"); expect(result.suggestedFields.filter(f => f.page === 3)).toHaveLength(0);
  });
  it("leaves a non-MD POA untouched when both owners sign the generated letter and release", async () => {
    const d = jointDraft(); d.claimState = "VA"; delete d.poaMode; d.poaFormName = "Approved Synthetic Power of Attorney"; d.poaFormNumber = "TEST-ONLY-01";
    const attachment = await pdf(["APPROVED SYNTHETIC TWO-OWNER STATE FORM"]);
    const result = await renderTotalLossPacket(d, { poa: [attachment] });
    expect(extracted(result.bytes)[2]).toBe(extracted(attachment.bytes)[0]);
    expect(result.pages).toBe(7); expect(result.suggestedFields).toHaveLength(12);
    expect(result.suggestedFields.filter(f => f.page === 3)).toHaveLength(0);
    assertSigningGeometry(result);
  });
  it("fits native typed names and metadata stamps in all suggested owner/co-owner fields", async () => {
    const { validateAvowFieldValues } = await import("./avowprintSeal");
    const result = await renderTotalLossPacket(jointDraft("4"), {}), signedAt = Date.UTC(2026, 11, 8, 12);
    // Native sealing accepts static originals, not an editable POA AcroForm. Test
    // stamp fit on synthetic static pages with the actual suggested coordinates.
    const staticOriginal = await pdf(Array.from({ length: result.pages }, () => "SYNTHETIC STATIC SIGNING GEOMETRY"));
    for (const coOwner of [false, true]) {
      const fields = result.suggestedFields.filter(f => /co-owner/i.test(f.label) === coOwner).map((f, i) => ({ ...f, id: `field-${i}`, recipientId: "synthetic-owner" }));
      const name = coOwner ? "Casey Example" : "Taylor Example";
      await expect(validateAvowFieldValues({ original: Buffer.from(staticOriginal.bytes), avowId: "AP______________________", signedAt,
        recipient: { id: "synthetic-owner", name, email: "synthetic@example.invalid", role: "signer", authentication: "email-link", authenticatedAt: signedAt, consentedAt: signedAt, signedAt }, fields,
        values: Object.fromEntries(fields.map(f => [f.id, f.type === "date" ? "2026-12-08" : name])),
      })).resolves.toBeUndefined();
    }
  });
  it.each(tlEditableKeys)("rejects joint-owner overflow for edited %s without clipping or extra legal pages", async key => {
    const d = jointDraft("4"); d.edits[key] = "Long synthetic jointly edited paragraph requiring overflow detection. ".repeat(200);
    await expect(renderTotalLossPacket(d, {})).rejects.toThrow(/cannot fit on one Letter page at the approved font size/);
  });
  it.each(tlEditableKeys)("rejects one-page overflow for edited %s rather than shrinking/clipping", async key => {
    const d = draft(); d.edits[key] = "Long synthetic edited paragraph requiring overflow detection. ".repeat(200);
    await expect(renderTotalLossPacket(d, {})).rejects.toThrow(/cannot fit on one Letter page at the approved font size/);
  });
});

describe("photo orientation and fit", () => {
  it("fits without crop or distortion in each half-page box", () => {
    const box = { x: 36, y: 408, width: 540, height: 348 }, fit = fitTLImage(1200, 600, box);
    expect(fit.width / fit.height).toBe(2); expect(fit.width).toBe(540); expect(fit.x).toBe(36); expect(fit.y).toBeGreaterThanOrEqual(box.y);
    expect(fit.y + fit.height).toBeLessThanOrEqual(box.y + box.height);
    expect(() => fitTLImage(0, 2, box)).toThrow();
  });
  it("auto-orients EXIF rotation, normalizes to JPEG and strips identifying metadata", async () => {
    const source = await sharp({ create: { width: 1200, height: 600, channels: 3, background: "#6699cc" } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const normalized = await normalizeTLImage(source), meta = await sharp(normalized.bytes).metadata();
    expect(normalized.width).toBe(600); expect(normalized.height).toBe(1200); expect(meta.format).toBe("jpeg"); expect(meta.orientation).toBeUndefined(); expect(meta.exif).toBeUndefined();
  });
});
