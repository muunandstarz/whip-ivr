import { afterAll, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFNull, PDFNumber, PDFRef, PDFString } from "pdf-lib";
import { prepareAvowTLStaticPdf, validateAvowSignablePdf } from "./avowprintSeal";

// Structural reproductions ONLY. Never fetch/read a supplied, uploaded, customer
// or approved-template PDF. No DB, provider, send, key or live service is used.
const temp = mkdtempSync(join(tmpdir(), "avow-tl-navigation-synthetic-"));
let sequence = 0;
afterAll(() => rmSync(temp, { recursive: true, force: true }));
const name = (key: string) => PDFName.of(key);
const str = (value: string) => PDFString.of(value);
const label = "Attachment synthetic-ccc-navigation.pdf";
async function fixture(setup: (doc: PDFDocument, link: PDFDict) => void, compressed = true) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 2; i++) {
    const page = doc.addPage([612, 792]);
    page.drawText(`SYNTHETIC CCC valuation page ${i + 1} fine print`, { x: 40, y: 740, size: 7 });
    page.drawLine({ start: { x: 40, y: 700 }, end: { x: 500, y: 700 }, thickness: 0.25 });
  }
  const link = doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [40, 725, 300, 740], Border: [0, 0, 0] });
  doc.getPage(0).node.addAnnot(doc.context.register(link));
  setup(doc, link);
  return Buffer.from(await doc.save({ useObjectStreams: compressed, updateFieldAppearances: false }));
}
function destination(doc: PDFDocument) { return doc.context.obj([doc.getPage(1).ref, "XYZ", PDFNull, PDFNull, PDFNull]); }
function extract(bytes: Uint8Array) {
  const path = join(temp, `text-${++sequence}.pdf`); writeFileSync(path, bytes);
  return execFileSync("pdftotext", ["-layout", path, "-"], { encoding: "utf8" });
}
async function assertStatic(source: Buffer) {
  const original = Buffer.from(source);
  const network = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Synthetic test forbids network"));
  try {
    const result = await prepareAvowTLStaticPdf(source, label);
    expect(network).not.toHaveBeenCalled(); expect(source).toEqual(original);
    await expect(validateAvowSignablePdf(result)).resolves.toEqual({ pages: 2 });
    const doc = await PDFDocument.load(result);
    expect(doc.getPages().map(page => page.getMediaBox())).toEqual([{ x: 0, y: 0, width: 612, height: 792 }, { x: 0, y: 0, width: 612, height: 792 }]);
    for (const page of doc.getPages()) expect(page.node.has(name("Annots"))).toBe(false);
    for (const key of ["AcroForm", "Outlines", "OpenAction", "Names", "Dests"]) expect(doc.catalog.has(name(key))).toBe(false);
    expect(extract(result)).toContain("SYNTHETIC CCC valuation page 1 fine print");
    expect(extract(result)).toContain("SYNTHETIC CCC valuation page 2 fine print");
    return result;
  } finally { network.mockRestore(); }
}

const passive: [string, (doc: PDFDocument, link: PDFDict) => void][] = [
  ["direct local GoTo link", (d, a) => a.set(name("A"), d.context.obj({ Type: "Action", S: "GoTo", D: destination(d) }))],
  ["direct explicit destination", (d, a) => a.set(name("Dest"), destination(d))],
  ["old-style destination named URI", (d, a) => { d.catalog.set(name("Dests"), d.context.obj({ URI: destination(d) })); a.set(name("Dest"), name("URI")); }],
  ["old-style destination named Action", (d, a) => { d.catalog.set(name("Dests"), d.context.obj({ Action: { D: destination(d) } })); a.set(name("A"), d.context.obj({ S: "GoTo", D: name("Action") })); }],
  ["name-tree destination and indirect GoTo", (d, a) => { const leaf = d.context.register(d.context.obj({ Names: [str("URI"), destination(d)], Limits: [str("URI"), str("URI")] })); d.catalog.set(name("Names"), d.context.obj({ Dests: { Kids: [leaf] } })); a.set(name("A"), d.context.register(d.context.obj({ S: "GoTo", D: str("URI") }))); }],
  ["indirect target/action reference chains", (d, a) => { const dest = d.context.register(destination(d)); const destChain = d.context.register(dest); const s = d.context.register(name("GoTo")); const type = d.context.register(name("Action")); const action = d.context.register(d.context.obj({ Type: type, S: s, D: destChain })); a.set(name("A"), d.context.register(action)); }],
  ["indirect reserved destination name", (d, a) => { d.catalog.set(name("Dests"), d.context.obj({ URI: destination(d) })); a.set(name("Dest"), d.context.register(name("URI"))); }],
  ["URI with hex payload and indirect type", (d, a) => a.set(name("A"), d.context.obj({ Type: d.context.register(name("Action")), S: d.context.register(name("URI")), URI: PDFHexString.fromText("https://valuation.example.test/report"), IsMap: false }))],
  ["opaque URI is removed, never interpreted", (d, a) => a.set(name("A"), d.context.obj({ S: "URI", URI: str("javascript:synthetic-do-not-execute") }))],
  ["page-only Named navigation", (d, a) => a.set(name("A"), d.context.obj({ Type: "Action", S: "Named", N: "NextPage" }))],
  ["passive outline siblings and children", (d, a) => { a.set(name("Dest"), destination(d)); const root = d.context.obj({ Type: "Outlines" }); const rootRef = d.context.register(root); const next = d.context.register(d.context.obj({ Title: str("Second"), Parent: rootRef, A: { Type: "Action", S: "GoTo", D: destination(d) } })); const first = d.context.register(d.context.obj({ Title: str("First"), Parent: rootRef, Next: next, Dest: destination(d) })); root.set(name("First"), first); root.set(name("Last"), next); d.catalog.set(name("Outlines"), rootRef); }],
  ["local opening destination array", (d, a) => { a.set(name("Dest"), destination(d)); d.catalog.set(name("OpenAction"), destination(d)); }],
  ["local opening GoTo action", (d, a) => { a.set(name("Dest"), destination(d)); d.catalog.set(name("OpenAction"), d.context.obj({ Type: "Action", S: "GoTo", D: destination(d) })); }],
  ["annotation and info label names are not actions", (d, a) => { a.set(name("NM"), name("Action")); a.set(name("Contents"), name("URI")); const info = d.context.lookup(d.context.trailerInfo.Info!, PDFDict); info.set(name("Title"), name("Action")); }],
  ["artifact content tokens are static text/operators", (d, a) => { a.set(name("Dest"), destination(d)); const stream = d.context.register(d.context.flateStream("/Artifact << /Subtype /URI /Label /Action >> BDC\nEMC\n")); d.getPage(0).node.addContentStream(stream); }],
];

describe("synthetic TL contextual passive navigation", () => {
  it.each(passive)("prepares %s without rewriting source bytes or executing actions", async (_title, setup) => {
    await assertStatic(await fixture(setup));
  });
  it("reproduces the pre-fix reserved-label rejection while strict standalone validation remains strict", async () => {
    const source = await fixture((d, a) => { a.set(name("NM"), name("Action")); a.set(name("Dest"), destination(d)); });
    await expect(validateAvowSignablePdf(source)).rejects.toThrow(/actions|active/);
    await assertStatic(source);
  });
  it("admits escaped passive action names after parsing, not by raw text matching", async () => {
    const source = await fixture((d, a) => a.set(name("A"), d.context.obj({ Type: "Action", S: "GoTo", D: destination(d) })), false);
    const encoded = Buffer.from(source.toString("latin1").replaceAll("/Action", "/Act#69on").replaceAll("/GoTo", "/Go#54o"), "latin1");
    await assertStatic(encoded);
  });
  it("bakes a static visible annotation normal appearance as vector text and preserves pixels", async () => {
    const source = await fixture((d, link) => {
      link.set(name("Dest"), destination(d));
      const ap = d.context.register(d.context.flateStream("q 0 0 1 rg 0 0 100 20 re f Q\n", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 20], Matrix: [1, 0, 0, 1, 0, 0] }));
      d.getPage(0).node.addAnnot(d.context.register(d.context.obj({ Type: "Annot", Subtype: "Stamp", Rect: [40, 600, 240, 640], AP: { N: ap }, F: 4 })));
    });
    const result = await assertStatic(source);
    const files = [join(temp, "static-before.pdf"), join(temp, "static-after.pdf")];
    [source, result].forEach((bytes, i) => { writeFileSync(files[i], bytes); execFileSync("pdftoppm", ["-f", "1", "-singlefile", "-scale-to", "792", "-png", files[i], files[i]]); });
    const before = await sharp(`${files[0]}.png`).raw().toBuffer({ resolveWithObject: true });
    const after = await sharp(`${files[1]}.png`).raw().toBuffer({ resolveWithObject: true });
    expect(after.info).toEqual(before.info); expect(after.data).toEqual(before.data);
  });
});

const attacks: [string, (doc: PDFDocument, link: PDFDict) => void][] = [
  ["direct Next JavaScript", (d, a) => a.set(name("A"), d.context.obj({ S: "URI", URI: str("https://example.test"), Next: { S: "JavaScript", JS: str("synthetic") } }))],
  ["indirect Next Launch", (d, a) => a.set(name("A"), d.context.obj({ S: "GoTo", D: destination(d), Next: d.context.register(d.context.obj({ S: "Launch", F: str("synthetic.exe") })) }))],
  ["Next action array", (d, a) => a.set(name("A"), d.context.obj({ S: "URI", URI: str("https://example.test"), Next: [d.context.register(d.context.obj({ S: "JavaScript", JS: str("synthetic") }))] }))],
  ["passive Next still outside the exact whitelist", (d, a) => a.set(name("A"), d.context.obj({ S: "GoTo", D: destination(d), Next: { S: "GoTo", D: destination(d) } }))],
  ["additional annotation actions", (d, a) => a.set(name("AA"), d.context.obj({ E: { S: "JavaScript", JS: str("synthetic") } }))],
  ["remote GoTo", (d, a) => a.set(name("A"), d.context.obj({ Type: "Action", S: "GoToR", D: [0, "Fit"], F: str("external.pdf") }))],
  ["embedded GoTo", (d, a) => a.set(name("A"), d.context.obj({ S: "GoToE", D: [0, "Fit"] }))],
  ["non-navigation Named action", (d, a) => a.set(name("A"), d.context.obj({ S: "Named", N: "Print" }))],
  ["URI is dictionary not string", (d, a) => a.set(name("A"), d.context.obj({ S: "URI", URI: { S: "JavaScript", JS: str("synthetic") } }))],
  ["URI extra unknown key", (d, a) => a.set(name("A"), d.context.obj({ S: "URI", URI: str("https://example.test"), Unknown: true }))],
  ["URI malformed IsMap", (d, a) => a.set(name("A"), d.context.obj({ S: "URI", URI: str("https://example.test"), IsMap: str("true") }))],
  ["ambiguous A and Dest", (d, a) => { a.set(name("A"), d.context.obj({ S: "GoTo", D: destination(d) })); a.set(name("Dest"), destination(d)); }],
  ["unknown annotation even with an appearance", (d, a) => a.set(name("Subtype"), name("UnknownExecutable"))],
  ["orphan URI action", d => { d.context.register(d.context.obj({ Type: "Action", S: "URI", URI: str("https://example.test") })); }],
  ["orphan untyped GoTo", d => { d.context.register(d.context.obj({ S: "GoTo", D: destination(d) })); }],
  ["orphan annotation", d => { d.context.register(d.context.obj({ Type: "Annot", Subtype: "Link", Border: [0, 0, 0], Rect: [0, 0, 10, 10] })); }],
  ["interned label must not whitelist orphan URI", (d, a) => { a.set(name("NM"), name("URI")); d.context.register(d.context.obj({ S: name("URI"), URI: str("https://example.test") })); }],
  ["indirect shared safe token used in an unsafe role", (d, a) => { const s = d.context.register(name("URI")); a.set(name("A"), d.context.obj({ S: s, URI: str("https://example.test") })); d.context.register(d.context.obj({ S: s, URI: str("https://orphan.example.test") })); }],
  ["distinct orphan name ref sharing an interned token", (d, a) => { a.set(name("NM"), d.context.register(name("URI"))); d.context.register(name("URI")); }],
  ["approved action also hidden in catalog", (d, a) => { const action = d.context.register(d.context.obj({ S: "URI", URI: str("https://example.test") })); a.set(name("A"), action); d.catalog.set(name("Private"), action); }],
  ["approved action reused under unknown array", (d, a) => { const action = d.context.register(d.context.obj({ S: "GoTo", D: destination(d) })); a.set(name("A"), action); d.context.register(d.context.obj([action])); }],
  ["hidden catalog JavaScript", d => { d.catalog.set(name("Private"), d.context.obj({ JS: str("synthetic"), S: "JavaScript" })); }],
  ["JavaScript name tree", d => { d.catalog.set(name("Names"), d.context.obj({ JavaScript: { Names: [str("x"), { S: "JavaScript", JS: str("synthetic") }] } })); }],
  ["embedded files name tree", d => { d.catalog.set(name("Names"), d.context.obj({ EmbeddedFiles: { Names: [str("x"), {}] } })); }],
  ["XFA before getForm can delete it", d => { d.catalog.set(name("AcroForm"), d.context.obj({ Fields: [], XFA: str("synthetic") })); }],
  ["signed orphan with indirect encoded-role names", d => { d.context.register(d.context.obj({ FT: d.context.register(name("Sig")), Type: d.context.register(name("Sig")) })); }],
  ["signed ByteRange orphan", d => { d.context.register(d.context.obj({ ByteRange: [0, 1, 2, 3], Contents: PDFHexString.of("00") })); }],
  ["destination dictionary hides an action", (d, a) => { a.set(name("Dest"), d.context.obj({ D: destination(d), A: { S: "JavaScript", JS: str("synthetic") } })); }],
  ["non-local integer page destination", (d, a) => a.set(name("Dest"), d.context.obj([0, "Fit"]))],
  ["missing named destination", (_d, a) => a.set(name("Dest"), name("Missing"))],
  ["cyclic named destinations", (d, a) => { d.catalog.set(name("Dests"), d.context.obj({ URI: name("Action"), Action: name("URI") })); a.set(name("Dest"), name("URI")); }],
  ["malformed local destination geometry", (d, a) => a.set(name("Dest"), d.context.obj([d.getPage(1).ref, "XYZ", str("not-number"), 0, 0]))],
  ["duplicate name-tree destination", (d, a) => { d.catalog.set(name("Names"), d.context.obj({ Dests: { Names: [str("x"), destination(d), str("x"), destination(d)] } })); a.set(name("Dest"), str("x")); }],
  ["name-tree hides extra action", d => { d.catalog.set(name("Names"), d.context.obj({ Dests: { Names: [str("x"), destination(d)], Private: { S: "JavaScript", JS: str("synthetic") } } })); }],
  ["cyclic reference chain", (d, a) => { const one = PDFRef.of(900), two = PDFRef.of(901); d.context.assign(one, two); d.context.assign(two, one); a.set(name("A"), one); }],
  ["missing action ref", (_d, a) => a.set(name("A"), PDFRef.of(900))],
  ["outline action chain", d => { d.catalog.set(name("Outlines"), d.context.obj({ Type: "Outlines", First: { Title: str("x"), A: { S: "GoTo", D: destination(d), Next: { S: "Launch", F: str("synthetic.exe") } } } })); }],
  ["opening URI is not local opening navigation", d => { d.catalog.set(name("OpenAction"), d.context.obj({ S: "URI", URI: str("https://example.test") })); }],
  ["hidden Link annotation", (_d, a) => a.set(name("F"), PDFNumber.of(2))],
  ["borderless link with malformed explicit AP", (d, a) => a.set(name("AP"), d.context.obj({ N: str("not-an-appearance") }))],
  ["visible link border without appearance", (d, a) => a.set(name("Border"), d.context.obj([0, 0, 1]))],
  ["invalid borderless link rectangle", (d, a) => a.set(name("Rect"), d.context.obj([100, 100, 0, 0]))],
  ["nonintegral annotation flags", (_d, a) => a.set(name("F"), PDFNumber.of(0.5))],
];

describe("synthetic TL passive whitelist attacker boundaries", () => {
  it.each(attacks)("rejects %s before any static output", async (_title, setup) => {
    const source = await fixture(setup); const original = Buffer.from(source);
    await expect(prepareAvowTLStaticPdf(source, label)).rejects.toThrow(/synthetic-ccc-navigation\.pdf:.*Unsupported/);
    expect(source).toEqual(original);
  });
  it("rejects escaped active names in both dictionaries and object streams", async () => {
    const setup = (d: PDFDocument, a: PDFDict) => a.set(name("A"), d.context.obj({ S: "URI", URI: str("https://example.test"), Next: { S: "JavaScript", JS: str("synthetic") } }));
    const raw = await fixture(setup, false);
    const escaped = Buffer.from(raw.toString("latin1").replaceAll("/JavaScript", "/Java#53cript").replaceAll("/Next", "/N#65xt"), "latin1");
    await expect(prepareAvowTLStaticPdf(escaped, label)).rejects.toThrow(/Unsupported/);
    const compressed = await fixture(setup);
    expect(compressed.toString("latin1")).toContain("/ObjStm");
    expect(compressed.toString("latin1")).not.toContain("/JavaScript");
    await expect(prepareAvowTLStaticPdf(compressed, label)).rejects.toThrow(/Unsupported/);
  });
});
