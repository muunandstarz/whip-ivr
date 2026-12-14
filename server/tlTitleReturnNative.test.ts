import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, PDFName, PDFString, PDFHexString, degrees } from "pdf-lib";
import { initialTLDraft, tlDraftSchema, type TLDraft } from "../shared/avowprint";
import { tlSettlementAssets } from "./tlSettlementAssets";
import { renderTotalLossPacket, type TLAttachments, type TLAttachment } from "./tlSettlementPdf";
import { freezeTLFormAppearances } from "./avowprintService";
import { validateAvowSignablePdf } from "./avowprintSeal";

vi.mock("./storage", () => ({ storageGetSignedUrl: async (key: string) => `https://title-return-fixture.test/${key}` }));
const assetDir = process.env.TL_TEST_ASSET_DIR ?? "/home/ubuntu/webdev-static-assets/avowprint";
const names = { stationery: "letter-stationery.pdf", marylandPoa: "maryland-vr470.pdf", regularFont: "LiberationSans-Regular.ttf", boldFont: "LiberationSans-Bold.ttf" };
const evidence = "/home/ubuntu/tl-title-return-20261214";
const temp = mkdtempSync(join(tmpdir(), "tl-title-return-native-"));
let seq = 0;
const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const compact = (text: string) => text.replace(/\s+/g, " ").trim();
function draft(variant: TLDraft["variant"] = "1", joint = false): TLDraft {
  return { ...initialTLDraft("2026-12-14"), variant, claimantName: "Taylor Example", street: "100 Example Street", city: "Rockville", state: "MD", zip: "20850", claimantEmail: "taylor@example.invalid", salutation: "Mx. Example", claimNumber: "SYNTHETIC-TITLE-RETURN-20261214", dateOfLoss: "2026-11-12", vehicle: "2019 Honda Civic LX", vin: "1HGCV1F14KA123456", adjustedValue: "2557.65", taxRate: "6.625", dmvFee: "35.00", salvage: "700.00", operatorName: "Jordan Sample", vehicleMake: "Honda", modelYear: "2019", titleNumber: "SYNTHETIC123", mileage: "123456", storageFacility: "Synthetic storage facility (test only)", hasCoOwner: joint, coOwnerName: joint ? "Casey Example" : "", coOwnerEmail: joint ? "casey@example.invalid" : "", coOwnerStreet: joint ? "202 Example Avenue" : "", coOwnerCity: joint ? "Bethesda" : "", coOwnerState: joint ? "MD" : "", coOwnerZip: joint ? "20814" : "", unavailable: { ccc: "Synthetic valuation unavailable", license: "Synthetic license unavailable", registration: "Synthetic registration unavailable", title: "Synthetic title unavailable" } };
}
function text(bytes: Uint8Array, bbox = false): string {
  const file = join(temp, `${++seq}.pdf`); writeFileSync(file, bytes);
  return execFileSync("pdftotext", [bbox ? "-bbox" : "-layout", file, "-"], { encoding: "utf8" });
}
const pages = (bytes: Uint8Array) => text(bytes).split("\f").filter(p => p.trim());
async function stableHash(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  doc.setCreationDate(new Date("2026-12-14T00:00:00Z")); doc.setModificationDate(new Date("2026-12-14T00:00:00Z"));
  return hash(await doc.save({ updateFieldAppearances: false }));
}
async function pdf(labels: string[], options: { rotated?: boolean; bad?: "javascript" | "orphan" | "signature" | "encrypted" | "missing-appearance"; form?: boolean } = {}): Promise<TLAttachment> {
  const doc = await PDFDocument.create();
  for (const [i, label] of labels.entries()) {
    const page = doc.addPage(i === 1 ? [400, 500] : [612, 792]);
    page.drawText(label, { x: 40, y: page.getHeight() - 60, size: 11 });
    if (options.rotated) page.setRotation(degrees(90));
  }
  if (options.form || options.bad === "missing-appearance") {
    const field = doc.getForm().createTextField("label-reference"); field.setText("LABEL FORM INK RETAINED");
    field.addToPage(doc.getPage(0), { x: 40, y: 500, width: 260, height: 22 });
  }
  if (options.bad === "javascript") doc.catalog.set(PDFName.of("OpenAction"), doc.context.obj({ S: "JavaScript", JS: PDFString.of("app.alert('synthetic')") }));
  if (options.bad === "orphan") doc.context.register(doc.context.obj({ S: "JavaScript", JS: PDFString.of("app.alert('synthetic orphan')") }));
  if (options.bad === "signature") doc.context.register(doc.context.obj({ Type: "Sig", ByteRange: [0, 1, 2, 3], Contents: PDFHexString.of("00") }));
  if (options.bad === "encrypted") doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({ Filter: "Standard", V: 1, R: 2, O: PDFHexString.of("00".repeat(32)), U: PDFHexString.of("00".repeat(32)), P: -4 }));
  if (options.bad === "missing-appearance") { await doc.save(); doc.getForm().getTextField("label-reference").acroField.getWidgets()[0].dict.delete(PDFName.of("AP")); }
  return { filename: "synthetic-shipping-label.pdf", mimeType: "application/pdf", bytes: await doc.save({ updateFieldAppearances: options.bad !== "missing-appearance" }) };
}
async function sources(): Promise<TLAttachments> {
  return { ccc: [await pdf(["CCC SOURCE FIRST", "CCC SOURCE SECOND"])], license: [await pdf(["LICENSE SOURCE FRONT", "LICENSE SOURCE BACK"])], registration: [await pdf(["REGISTRATION SOURCE ONLY"])], title: [await pdf(["TITLE SOURCE FRONT", "TITLE SOURCE BACK"])] };
}
beforeAll(() => {
  mkdirSync(evidence, { recursive: true });
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.origin !== "https://title-return-fixture.test") throw new Error("External network disabled");
    const entry = Object.entries(tlSettlementAssets).find(([, value]) => url.pathname.slice(1) === value.key);
    if (!entry) throw new Error("Unrecognized approved native asset");
    // Only pinned official stationery/form/font bytes enter the native renderer;
    // no owner screenshots, customer uploads, or supplied source packets are opened.
    return new Response(readFileSync(join(assetDir, names[entry[0] as keyof typeof names])));
  }));
});
afterAll(() => { vi.unstubAllGlobals(); rmSync(temp, { recursive: true, force: true }); });

// Captured using the unchanged renderer before this feature. Metadata alone is
// standardized; PDF bytes, all text positions and suggested-field geometry are hashed.
const legacyFingerprints: Record<string, { pdf: string; text: string; bbox: string; fields: string }> = {
  "1-false": { pdf: "ea884c7cd4905d4f6c0f2fe7a0f8b9242ec6be39ad47ef82d270e920ec749a81", text: "107482518d853c96fa8b4429802cef00bc083e25355f2391cffbfc9e44735e9d", bbox: "48b21fa07f4a323c156e37d79fe6b7533407f7f2d93e7b15fc2caa17dc0a4a37", fields: "4027f9539dfcd33bb92dd66de5f173d4fb013c7f41d808473d7f2b33dfbea727" },
  "2-false": { pdf: "e6f3734c486e3dad2dcc79d2ae0f3785297581385ab4356a5299d703351edd9a", text: "3fbc996650044ac8eebf6b717fddcf8ac79683325ef6683a1f7138d78c48c341", bbox: "57b80e48c7b9574f06477a2f705e919def06bbd845e2d4b3a4209ab01771f0a1", fields: "34210475b7aeebd1835993e860c6b3070d9f1babf44353a524d8b5e84bdbee8d" },
  "3-false": { pdf: "056054e0665e7f0972ab1845c6a4513ce91f25cb6199969ad783229a07d25c87", text: "e07c1f041155d56cc8825b689e490a2a65a26dbd12366d25909a36e7a0e2a0f0", bbox: "8f87b04a00653d69cfab06b526712a3c8ad0f5f765b6a8ea52518de277ece0b5", fields: "fb78d194b2f19ed25492647917645c314330e38ddcf1b7cc1e54d06f8e47067f" },
  "4-false": { pdf: "06b4d92facae2d0365cfdf7705257dd3a7dde20cb43c5f07295ad03835b9d935", text: "a898c16341f2caf12aa4ec81a86b5a25444fa66315c758a1051db507566c6f16", bbox: "5a4d097c1663d3655c6401315d320d11b4ca3d914655a042c65c7107a89083fa", fields: "f603f375d4e4eaecd0c4c0f0f8498d51e0a731c6237d7f93f0382b5fffd54df9" },
  "1-true": { pdf: "c1d5f3298d35b4c094f08eac7f7a7526b9e11c3bf8667081d5be938ff6edc677", text: "a2e74f2867b4895365ce3eb7973d0a559a1a2dca2e70e4fc459ad1f8171f77af", bbox: "d0258b4561a6da84b224f30578414aa2bb315f580d97caf51b536527734d29a1", fields: "587561bc8ab3f37545e35aa42d48de6cf846adc9ecee9bcb16c3620ffbd3c7b4" },
  "2-true": { pdf: "119ce64851db3d031d809081d3f70b28a475dd4f8be59481f08815ddb876fe0a", text: "09ee3e16a9c9b961758fb6b4bb86f881d78a7c403cbddb7b7d03b28599a19124", bbox: "bbdbc0db4afe9d356152341193f071fd52540135435f27497b4bd259685e6061", fields: "d4d890e730245f3ed7476b738f38df026f9f33b0155fa56e9656b2ecf9591375" },
  "3-true": { pdf: "d0fb43854c6e9ac43adf799d7f90d491a6466b0f674d52e28687e35d13012f81", text: "07638444ec5f538d998a21140dd7bf66592b241f16de312ad24c0fe410a69e65", bbox: "0012b2a2ce316b0a2592af386aea55742abbe4a3c2e787870b14c2c6fc8f9509", fields: "1297a645fc3c0f4ce90bd3609b12cb2da9831b8e6837ffbdf449c63dbe5b917b" },
  "4-true": { pdf: "048a50a2adcd2552e11840f6cc2398925b9e113f8e2a6aaa6b42a52ab239bbf1", text: "cd59e95eb65227e0ee13437a448c3fd8a8594bb59575538ff1cd6b69c7f106e0", bbox: "4acf4c760c0f2899b817f5bed5a0edf921f96c54585d7bb96af0cbe5f4e88204", fields: "8bec4392da9fa99013ccf25264448e98da49a8b19f945e14192f9b21964b267d" },
};
describe("native TL legacy packet preservation", () => {
  it.each([false, true])("preserves variant1 fingerprints and all non1 letter/release/source geometry with absent flag, joint=%s", async joint => {
    const acquisitionDraft = draft("1", joint); delete acquisitionDraft.titleReturnInstructions;
    const acquisition = await renderTotalLossPacket(acquisitionDraft, {});
    for (const variant of ["1", "2", "3", "4"] as const) {
      const d = draft(variant, joint); delete d.titleReturnInstructions;
      const result = await renderTotalLossPacket(d, {});
      const fingerprints = { pdf: await stableHash(result.bytes), text: hash(text(result.bytes)), bbox: hash(text(result.bytes, true)), fields: hash(JSON.stringify(result.suggestedFields)) };
      expect(result.pages).toBe(variant === "1" ? 7 : 6);
      if (variant === "1") expect(fingerprints).toEqual(legacyFingerprints[`${variant}-${joint}`]);
      else {
        // The latest rule removes only the obsolete POA. Restore that single
        // page's independently unchanged variant1 text/geometry to compare with
        // the ORIGINAL immutable seven-page goldens, without regenerating history.
        const restoredText = text(result.bytes).split("\f");
        restoredText.splice(2, 0, text(acquisition.bytes).split("\f")[2]);
        const oldPoaBox = [...text(acquisition.bytes, true).matchAll(/<page\b[\s\S]*?<\/page>\n/g)][2][0];
        let page = 0;
        const restoredBox = text(result.bytes, true).replace(/<page\b/g, match => ++page === 3 ? oldPoaBox + "  " + match : match);
        // An empty new document (no POA) has fresh creation metadata rather than
        // inheriting the approved form's metadata. Compare the original head;
        // none of the page text, drawing bounds or signing geometry is normalized.
        const originalHead = text(acquisition.bytes, true).match(/<head>[\s\S]*?<\/head>/)![0];
        const comparableBox = restoredBox.replace(/<head>[\s\S]*?<\/head>/, originalHead);
        const restoredFields = [...result.suggestedFields, ...acquisition.suggestedFields.filter(f => f.page === 3)];
        expect(hash(restoredText.join("\f"))).toBe(legacyFingerprints[`${variant}-${joint}`].text);
        expect(hash(comparableBox)).toBe(legacyFingerprints[`${variant}-${joint}`].bbox);
        expect(hash(JSON.stringify(restoredFields))).toBe(legacyFingerprints[`${variant}-${joint}`].fields);
        expect(text(result.bytes)).not.toMatch(/VR-470|Samantha Stone|Power of Attorney/);
        expect(result.suggestedFields.every(f => f.page <= 2)).toBe(true);
      }
    }
  }, 30000);
});

describe("native TL title return instructions", () => {
  it("opts new drafts in without defaulting, transforming or coercing legacy snapshots", () => {
    expect(initialTLDraft("2026-12-14").titleReturnInstructions).toBe(true);
    const legacy = draft(); delete legacy.titleReturnInstructions;
    expect(tlDraftSchema.parse(legacy)).toEqual(legacy);
    expect(tlDraftSchema.parse(legacy)).not.toHaveProperty("titleReturnInstructions");
    expect(tlDraftSchema.parse({ ...legacy, titleReturnInstructions: false }).titleReturnInstructions).toBe(false);
    for (const value of ["true", 1, null]) expect(tlDraftSchema.safeParse({ ...legacy, titleReturnInstructions: value }).success).toBe(false);
  });
  it.each([false, true])("appends exactly one branded, honest no-label guidance page; joint=%s", async joint => {
    const d = draft("1", joint), old = { ...d }; delete old.titleReturnInstructions;
    const result = await renderTotalLossPacket(d, {}), legacy = await renderTotalLossPacket(old, {}), rendered = pages(result.bytes);
    expect(result.pages).toBe(8); expect(rendered.slice(0, 7)).toEqual(pages(legacy.bytes));
    expect(result.suggestedFields).toEqual(legacy.suggestedFields);
    expect(result.suggestedFields.every(f => f.page <= 3)).toBe(true);
    const guidance = compact(rendered[7]);
    for (const phrase of ["TITLE RETURN INSTRUCTIONS", "Whip takes the vehicle", "legal owner name(s) and VIN", "labeled seller/owner assignment signature area", "name as printed on the title", "Print your name and enter a date only", "buyer/purchaser, dealer, or lien-release", "each owner must sign their own designated line", "title is electronic or missing", "requires a notary", "before signing", "Do not cross out entries, use white-out", "Electronic signatures", "do not sign the original paper title", "ORIGINAL signed title, not a copy", "explicitly requested", "A return shipping label is not included", "before mailing the original title", "Do not mail the title to a guessed address", "carrier receipt and tracking information"]) expect(guidance).toContain(phrase);
    expect(guidance).not.toContain("A return shipping label is included");
    expect(guidance).not.toMatch(/within \d+|prepaid|postage paid|sign (?:in |on )?(?:box|line) \d+/i);
    // Uses the current official stationery and existing fonts, not a rebuilt logo/footer.
    expect(rendered[7]).toContain("20849-0622");
    const box = text(result.bytes, true); const blocks = [...box.matchAll(/<page\b[^>]*>([\s\S]*?)<\/page>/g)];
    expect(blocks).toHaveLength(8);
    for (const word of blocks[7][1].matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)) {
      expect(Number(word[1])).toBeGreaterThanOrEqual(0); expect(Number(word[3])).toBeLessThanOrEqual(612);
      expect(Number(word[2])).toBeGreaterThanOrEqual(0); expect(Number(word[4])).toBeLessThanOrEqual(792);
    }
  });
  it("appends every actual normalized label page last, without duplicating or omitting existing source pages", async () => {
    const d = draft(); d.unavailable = { ccc: "", license: "", registration: "", title: "" };
    const attachments = await sources(), label = await pdf(["RETURN LABEL MARKER FIRST", "RETURN LABEL MARKER SECOND"], { form: true });
    const before = Buffer.from(label.bytes), originals = structuredClone(attachments);
    const result = await renderTotalLossPacket(d, { ...attachments, document: [label] }), rendered = pages(result.bytes);
    expect(result.pages).toBe(13);
    const markers = ["CCC SOURCE FIRST", "CCC SOURCE SECOND", "LICENSE SOURCE FRONT", "LICENSE SOURCE BACK", "REGISTRATION SOURCE ONLY", "TITLE SOURCE FRONT", "TITLE SOURCE BACK"];
    for (const [i, marker] of markers.entries()) { expect(rendered[i + 3]).toContain(marker); expect(text(result.bytes).split(marker)).toHaveLength(2); }
    expect(rendered[10]).toContain("TITLE RETURN INSTRUCTIONS");
    expect(compact(rendered[10])).toContain("A return shipping label is included at the end of this packet.");
    expect(compact(rendered[10])).toContain("Print the attached label and affix it securely");
    expect(compact(rendered[10])).toContain("destination and carrier shown on that label");
    expect(rendered[11]).toContain("RETURN LABEL MARKER FIRST"); expect(rendered[11]).toContain("LABEL FORM INK RETAINED");
    expect(rendered[12]).toContain("RETURN LABEL MARKER SECOND");
    const out = await PDFDocument.load(result.bytes); expect(out.getPage(12).getSize()).toEqual({ width: 400, height: 500 });
    expect(Buffer.from(label.bytes)).toEqual(before); expect(attachments).toEqual(originals);
    const legacy = { ...d }; delete legacy.titleReturnInstructions;
    const old = await renderTotalLossPacket(legacy, attachments);
    expect(rendered.slice(0, 10)).toEqual(pages(old.bytes)); expect(result.suggestedFields).toEqual(old.suggestedFields);
  });
  it("keeps normalized label orientation, dimensions and all vector text", async () => {
    const label = await pdf(["ROTATED LABEL FIRST", "ROTATED LABEL SECOND"], { rotated: true });
    const result = await renderTotalLossPacket(draft(), { document: [label] }), out = await PDFDocument.load(result.bytes);
    expect(result.pages).toBe(10); expect(pages(result.bytes)[8]).toContain("ROTATED LABEL FIRST"); expect(pages(result.bytes)[9]).toContain("ROTATED LABEL SECOND");
    expect(out.getPage(8).getRotation().angle).toBe(0); expect(out.getPage(8).getSize()).toEqual({ width: 792, height: 612 });
    expect(out.getPage(9).getSize()).toEqual({ width: 500, height: 400 });
  });
  it.each(["2", "3", "4"] as const)("variant %s adds no title-return or surrender instructions", async variant => {
    const d = draft(variant), old = { ...d }; delete old.titleReturnInstructions;
    const result = await renderTotalLossPacket(d, {}), legacy = await renderTotalLossPacket(old, {});
    expect(result.pages).toBe(6); expect(pages(result.bytes)).toEqual(pages(legacy.bytes)); expect(result.suggestedFields).toEqual(legacy.suggestedFields);
    expect(text(result.bytes)).not.toMatch(/TITLE RETURN INSTRUCTIONS|ORIGINAL signed title|return shipping label/);
    await expect(renderTotalLossPacket(d, { document: [await pdf(["INAPPLICABLE LABEL"])] })).rejects.toThrow(/variant 1/);
  });
  it.each([false, undefined])("rejects a selected label with disabled/absent instructions=%s", async flag => {
    const d = draft(); if (flag === undefined) delete d.titleReturnInstructions; else d.titleReturnInstructions = flag;
    await expect(renderTotalLossPacket(d, { document: [await pdf(["DISABLED LABEL"])] })).rejects.toThrow(/enabled title-return/);
    expect((await renderTotalLossPacket(d, {})).pages).toBe(7);
  });
  it("rejects multiple selected files and declared image labels instead of converting them", async () => {
    const label = await pdf(["MULTIPLE LABEL"]);
    await expect(renderTotalLossPacket(draft(), { document: [label, label] })).rejects.toThrow(/exactly one/);
    await expect(renderTotalLossPacket(draft(), { document: [{ ...label, filename: "label.pdf", mimeType: "image/png" }] })).rejects.toThrow(/PDF file, not an image/);
    await expect(renderTotalLossPacket(draft(), { document: [{ ...label, bytes: Buffer.from("not a PDF") }] })).rejects.toThrow(/Unsupported/);
  });
  it.each(["javascript", "orphan", "signature", "encrypted", "missing-appearance"] as const)("rejects unsafe %s label PDFs without stripping unsafe content", async bad => {
    const label = await pdf(["UNSAFE LABEL"], { bad }); const original = Buffer.from(label.bytes);
    await expect(renderTotalLossPacket(draft(), { document: [label] })).rejects.toThrow(/Unsupported/);
    expect(Buffer.from(label.bytes)).toEqual(original);
  });
  it("enforces source byte bounds on selected label PDFs", async () => {
    const label = await pdf(["EMPTY LABEL"]);
    await expect(renderTotalLossPacket(draft(), { document: [{ ...label, bytes: new Uint8Array() }] })).rejects.toThrow(/empty or exceeds/);
    await expect(renderTotalLossPacket(draft(), { document: [{ ...label, bytes: new Uint8Array(50 * 1024 * 1024 + 1) }] })).rejects.toThrow(/50-MB source limit/);
  });
  it("includes instructions and actual label pages in the strict 250-page packet budget", async () => {
    const d = draft(), label = await pdf(Array.from({ length: 242 }, (_, i) => `BUDGET LABEL PAGE ${i + 1}`));
    const result = await renderTotalLossPacket(d, { document: [label] }); expect(result.pages).toBe(250);
    await expect(renderTotalLossPacket(d, { document: [await pdf(Array.from({ length: 243 }, (_, i) => `OVERFLOW ${i}`))] })).rejects.toThrow(/page limit/);
    const atLimit = draft(); atLimit.unavailable.ccc = "";
    await expect(renderTotalLossPacket(atLimit, { ccc: [await pdf(Array.from({ length: 244 }, (_, i) => `CCC BUDGET ${i}`))] })).rejects.toThrow(/250-page limit/);
  }, 30000);
  it("exports fresh exact labeled/no-label packets and synthetic native browser fixtures", async () => {
    const d = { ...draft(), handlerName: "Synthetic Handler" }, label = await pdf(["SYNTHETIC SHIPPING LABEL - NOT VALID FOR SHIPPING", "SYNTHETIC LABEL SECOND PAGE - TEST ONLY"]);
    const result = await renderTotalLossPacket(d, { document: [label] }), noLabel = await renderTotalLossPacket(d, {});
    // Browser fixtures exactly match the service's frozen-native PDF boundary,
    // not the renderer's intermediate editable Maryland form.
    result.bytes = await freezeTLFormAppearances(result.bytes);
    noLabel.bytes = await freezeTLFormAppearances(noLabel.bytes);
    await expect(validateAvowSignablePdf(Buffer.from(result.bytes))).resolves.toEqual({ pages: 10 });
    await expect(validateAvowSignablePdf(Buffer.from(noLabel.bytes))).resolves.toEqual({ pages: 8 });
    const metadata = (packet: typeof result, filename: string) => ({ filename, pages: packet.pages, size: packet.bytes.length, sha256: hash(packet.bytes), suggestedFields: packet.suggestedFields });
    writeFileSync(join(evidence, "final-native-title-return.pdf"), result.bytes);
    writeFileSync(join(evidence, "shipping-label.pdf"), label.bytes);
    writeFileSync(join(evidence, "native-without-label.pdf"), noLabel.bytes);
    writeFileSync(join(evidence, "native-browser-fixture.json"), JSON.stringify({ draft: d, ...metadata(result, "final-native-title-return.pdf"), label: { filename: "shipping-label.pdf", mimeType: label.mimeType, size: label.bytes.length, pages: 2, sha256: hash(label.bytes) }, withoutLabel: metadata(noLabel, "native-without-label.pdf") }, null, 2));
    writeFileSync(join(evidence, "final-native-title-return.txt"), text(result.bytes));
    expect(result.pages).toBe(10); expect(noLabel.pages).toBe(8);
  });
});
