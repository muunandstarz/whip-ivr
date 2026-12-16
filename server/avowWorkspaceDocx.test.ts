import { afterEach, describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import fs from "node:fs/promises";
import { constants } from "node:fs";
import { execFileSync } from "node:child_process";
import { deflateRawSync } from "node:zlib";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { spawn } from "node:child_process";
import { PDFDocument, PDFName, PDFRawStream, PDFNumber } from "pdf-lib";
import {
  Document,
  Packer,
  Paragraph,
  Table,
  TableRow,
  TableCell,
  ImageRun,
  PageBreak,
} from "docx";
import sharp from "sharp";
import {
  inspectWorkspaceDocx,
  workspaceDocxPdf,
  WORKSPACE_DOCX_MIME,
  MAX_WORKSPACE_DOCX_BYTES,
  MAX_WORKSPACE_DOCX_EXPANDED_BYTES,
  MAX_WORKSPACE_DOCX_ENTRIES,
} from "./avowWorkspaceDocx";
import { validateAvowSignablePdf } from "./avowprintSeal";

vi.mock("node:child_process", async importOriginal => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return { ...actual, spawn: vi.fn(actual.spawn) };
});
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const CT = "http://schemas.openxmlformats.org/package/2006/content-types";
const MAIN =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml";
const main = `<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body><w:p><w:r><w:t>Synthetic DOCX paragraph</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`;
function fixture(document = main) {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<Types xmlns="${CT}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="${MAIN}"/><Override PartName="/word/document.xml" ContentType="${MAIN}"/></Types>`
  );
  zip.file(
    "_rels/.rels",
    `<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`
  );
  zip.file("word/document.xml", document);
  return zip;
}
async function bytes(
  zip = fixture(),
  compression: "STORE" | "DEFLATE" = "DEFLATE"
) {
  return zip.generateAsync({ type: "nodebuffer", compression });
}
async function reject(zip: JSZip | Buffer) {
  const input = Buffer.isBuffer(zip) ? zip : await bytes(zip);
  await expect(inspectWorkspaceDocx(input)).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });
}
function crc32(data: Buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c ^= data[i];
    for (let b = 0; b < 8; b++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}
function rawZip(
  entries: {
    name: string;
    data?: Buffer;
    claimed?: number;
    method?: number;
    flags?: number;
    mode?: number;
    extra?: Buffer;
  }[]
) {
  const local: Buffer[] = [],
    central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name),
      original = e.data ?? Buffer.from("x"),
      method = e.method ?? 0;
    const data = method === 8 ? deflateRawSync(original) : original,
      crc = crc32(original),
      extra = e.extra ?? Buffer.alloc(0);
    const l = Buffer.alloc(30),
      c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50);
    l.writeUInt16LE(20, 4);
    l.writeUInt16LE(e.flags ?? 0, 6);
    l.writeUInt16LE(method, 8);
    l.writeUInt32LE(crc, 14);
    l.writeUInt32LE(data.length, 18);
    l.writeUInt32LE(e.claimed ?? original.length, 22);
    l.writeUInt16LE(name.length, 26);
    l.writeUInt16LE(extra.length, 28);
    c.writeUInt32LE(0x02014b50);
    c.writeUInt16LE(0x314, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(e.flags ?? 0, 8);
    c.writeUInt16LE(method, 10);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(e.claimed ?? original.length, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt16LE(extra.length, 30);
    c.writeUInt32LE(((e.mode ?? 0o100600) << 16) >>> 0, 38);
    c.writeUInt32LE(offset, 42);
    local.push(l, name, extra, data);
    central.push(c, name, extra);
    offset += l.length + name.length + extra.length + data.length;
  }
  const directory = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
function centralAt(bytes: Buffer) {
  return bytes.readUInt32LE(bytes.length - 6);
}
// Synthetic equivalents only: normal Word metadata, never customer text/parts.
async function wordMetadata(
  features = ["bibliography", "thumbnail", "effects"]
) {
  const zip = fixture();
  let content = await zip.file("[Content_Types].xml")!.async("string");
  let root = await zip.file("_rels/.rels")!.async("string");
  const rels: string[] = [];
  if (features.includes("bibliography")) {
    content = content.replace(
      "</Types>",
      '<Override PartName="/customXml/itemProps1.xml" ContentType="application/vnd.openxmlformats-officedocument.customXmlProperties+xml"/></Types>'
    );
    content = content.replace(
      `<Default Extension="xml" ContentType="${MAIN}"/>`,
      '<Default Extension="xml" ContentType="application/xml"/>'
    );
    zip.file(
      "customXml/item1.xml",
      '<b:Sources xmlns:b="http://schemas.openxmlformats.org/officeDocument/2006/bibliography" SelectedStyle="/APA.XSL" StyleName="APA"/>'
    );
    zip.file(
      "customXml/itemProps1.xml",
      '<ds:datastoreItem xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml" ds:itemID="{11111111-2222-3333-4444-555555555555}"><ds:schemaRefs><ds:schemaRef ds:uri="http://schemas.openxmlformats.org/officeDocument/2006/bibliography"/></ds:schemaRefs></ds:datastoreItem>'
    );
    zip.file(
      "customXml/_rels/item1.xml.rels",
      `<Relationships xmlns="${REL}"><Relationship Id="p" Type="${R}/customXmlProps" Target="itemProps1.xml"/></Relationships>`
    );
    rels.push(
      `<Relationship Id="b" Type="${R}/customXml" Target="../customXml/item1.xml"/>`
    );
  }
  if (features.includes("thumbnail")) {
    content = content.replace(
      "</Types>",
      '<Default Extension="jpeg" ContentType="image/jpeg"/></Types>'
    );
    zip.file(
      "docProps/thumbnail.jpeg",
      Buffer.from([255, 216, 255, 224, 0, 2, 255, 217])
    );
    root = root.replace(
      "</Relationships>",
      `<Relationship Id="thumb" Type="${REL}/metadata/thumbnail" Target="docProps/thumbnail.jpeg"/></Relationships>`
    );
  }
  if (features.includes("effects")) {
    content = content.replace(
      "</Types>",
      '<Override PartName="/word/stylesWithEffects.xml" ContentType="application/vnd.ms-word.stylesWithEffects+xml"/></Types>'
    );
    zip.file("word/stylesWithEffects.xml", `<w:styles xmlns:w="${W}"/>`);
    rels.push(
      '<Relationship Id="effects" Type="http://schemas.microsoft.com/office/2007/relationships/stylesWithEffects" Target="stylesWithEffects.xml"/>'
    );
  }
  if (rels.length)
    zip.file(
      "word/_rels/document.xml.rels",
      `<Relationships xmlns="${REL}">${rels.join("")}</Relationships>`
    );
  zip.file("[Content_Types].xml", content);
  zip.file("_rels/.rels", root);
  return zip;
}
afterEach(() => vi.restoreAllMocks());

describe("bounded DOCX archive and XML admission", () => {
  it("exports the exact DOCX MIME and immutable resource bounds", () => {
    expect(WORKSPACE_DOCX_MIME).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    );
    expect(MAX_WORKSPACE_DOCX_BYTES).toBe(20 * 1024 * 1024);
    expect(MAX_WORKSPACE_DOCX_EXPANDED_BYTES).toBe(100 * 1024 * 1024);
    expect(MAX_WORKSPACE_DOCX_ENTRIES).toBe(2000);
  });
  it.each(["bibliography", "thumbnail", "effects"])(
    "admits normal Word %s metadata through package validation before guard availability",
    async feature => {
      vi.spyOn(fs, "access").mockRejectedValue(
        new Error("synthetic unavailable converter")
      );
      await expect(
        inspectWorkspaceDocx(await bytes(await wordMetadata([feature])))
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      expect(spawn).not.toHaveBeenCalled();
    }
  );
  it("writes only an inert private metadata-normalized copy, preserving displayed XML and original bytes", async () => {
    const input = await bytes(await wordMetadata()),
      original = Buffer.from(input);
    const pdf = await PDFDocument.create();
    pdf.addPage([612, 792]);
    const output = Buffer.from(await pdf.save());
    let prepared: Buffer | undefined,
      privateRoot = "",
      inspectionError: unknown;
    vi.mocked(spawn).mockImplementationOnce(((
      ...args: Parameters<typeof spawn>
    ) => {
      const child = Object.assign(new EventEmitter(), {
        stdout: new PassThrough(),
        stderr: new PassThrough(),
      });
      const list = args[1] as string[];
      privateRoot = list[0];
      void (async () => {
        prepared = await fs.readFile(list[list.length - 1]);
        expect((await fs.stat(privateRoot)).mode & 0o777).toBe(0o700);
        expect((await fs.stat(list[list.length - 1])).mode & 0o777).toBe(0o400);
        await fs.writeFile(
          path.join(list[list.indexOf("--outdir") + 1], "original.pdf"),
          output
        );
        child.emit("close", 0);
      })().catch(error => {
        inspectionError = error;
        child.emit("close", 1);
      });
      return child;
    }) as unknown as typeof spawn);
    expect(await inspectWorkspaceDocx(input)).toEqual({
      mimeType: WORKSPACE_DOCX_MIME,
      pages: 1,
    });
    expect(inspectionError).toBeUndefined();
    expect(prepared).not.toEqual(input);
    expect(input).toEqual(original);
    const clean = await JSZip.loadAsync(prepared!);
    expect(
      Object.keys(clean.files).some(
        name =>
          name.startsWith("customXml/") || name === "docProps/thumbnail.jpeg"
      )
    ).toBe(false);
    expect(await clean.file("word/document.xml")!.async("string")).toBe(main);
    expect(
      await clean.file("word/stylesWithEffects.xml")!.async("string")
    ).toBe(`<w:styles xmlns:w="${W}"/>`);
    for (const name of [
      "[Content_Types].xml",
      "_rels/.rels",
      "word/_rels/document.xml.rels",
    ])
      expect(await clean.file(name)!.async("string")).not.toMatch(
        /customXml|thumbnail/
      );
    await expect(fs.access(privateRoot)).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
  it("rejects nonempty, arbitrary, oversize or externally styled custom XML without converter work", async () => {
    for (const xml of [
      '<b:Sources xmlns:b="http://schemas.openxmlformats.org/officeDocument/2006/bibliography"><b:Source/></b:Sources>',
      '<private xmlns="urn:synthetic">data</private>',
      '<b:Sources xmlns:b="http://schemas.openxmlformats.org/officeDocument/2006/bibliography" SelectedStyle="https://example.invalid/style.xsl"/>',
      '<b:Sources xmlns:b="http://schemas.openxmlformats.org/officeDocument/2006/bibliography" SelectedStyle="/../remote.XSL"/>',
      '<b:Sources xmlns:b="http://schemas.openxmlformats.org/officeDocument/2006/bibliography">' +
        " ".repeat(16 * 1024) +
        "</b:Sources>",
    ]) {
      const zip = await wordMetadata();
      zip.file("customXml/item1.xml", xml);
      await reject(await bytes(zip, "STORE"));
    }
    expect(spawn).not.toHaveBeenCalled();
  });
  it("rejects custom XML schema fetches, external metadata relationships and mismatched property pairing", async () => {
    const schema = await wordMetadata();
    schema.file(
      "customXml/itemProps1.xml",
      (await schema.file("customXml/itemProps1.xml")!.async("string")).replace(
        'ds:uri="http://schemas.openxmlformats.org/officeDocument/2006/bibliography"',
        'ds:uri="https://example.invalid/schema"'
      )
    );
    await reject(schema);
    const external = await wordMetadata();
    external.file(
      "customXml/_rels/item1.xml.rels",
      `<Relationships xmlns="${REL}"><Relationship Id="p" Type="${R}/customXmlProps" Target="https://example.invalid/props.xml" TargetMode="External"/></Relationships>`
    );
    await reject(external);
    const wrong = await wordMetadata();
    wrong.file(
      "customXml/itemProps2.xml",
      await wrong.file("customXml/itemProps1.xml")!.async("string")
    );
    wrong.remove("customXml/itemProps1.xml");
    wrong.file(
      "[Content_Types].xml",
      (await wrong.file("[Content_Types].xml")!.async("string")).replaceAll(
        "itemProps1.xml",
        "itemProps2.xml"
      )
    );
    wrong.file(
      "customXml/_rels/item1.xml.rels",
      `<Relationships xmlns="${REL}"><Relationship Id="p" Type="${R}/customXmlProps" Target="itemProps2.xml"/></Relationships>`
    );
    await reject(wrong);
    expect(spawn).not.toHaveBeenCalled();
  });
  it("rejects data bindings and visible references to metadata instead of silently removing displayed content", async () => {
    for (const markup of [
      '<w:sdt><w:sdtPr><w:dataBinding w:xpath="/synthetic"/></w:sdtPr></w:sdt>',
      '<w:r r:id="b"/>',
    ]) {
      const zip = await wordMetadata();
      zip.file("word/document.xml", main.replace("<w:p>", markup + "<w:p>"));
      await reject(zip);
    }
    expect(spawn).not.toHaveBeenCalled();
  });
  it("rejects forged thumbnails and unsafe content even when surrounded by normal metadata", async () => {
    const forged = await wordMetadata();
    forged.file("docProps/thumbnail.jpeg", "Not a JPEG");
    await reject(forged);
    for (const markup of [
      "<w:object/>",
      '<w:hyperlink r:id="external"/>',
      '<w:fldSimple w:instr="INCLUDETEXT file:///etc/passwd"/>',
    ]) {
      const zip = await wordMetadata();
      zip.file("word/document.xml", main.replace("<w:p>", markup + "<w:p>"));
      await reject(zip);
    }
    expect(spawn).not.toHaveBeenCalled();
  });
  it("rejects empty, wrong-format and over-20-MiB originals", async () => {
    for (const data of [
      Buffer.alloc(0),
      Buffer.from("%PDF-1.7"),
      Buffer.from("PK\x03\x04invalid"),
      Buffer.alloc(MAX_WORKSPACE_DOCX_BYTES + 1),
    ])
      await reject(data);
  });
  it.each([
    "../word/document.xml",
    "/word/document.xml",
    "word\\document.xml",
    "word/%2e%2e/document.xml",
    "word//document.xml",
    "word/./document.xml",
    "C:/word/document.xml",
    "word/document.xml.",
  ])("rejects archive traversal/alias name %s", async name => {
    await reject(rawZip([{ name }]));
  });
  it("rejects duplicate and case-ambiguous entry names before any inflation", async () => {
    await reject(
      rawZip([{ name: "word/document.xml" }, { name: "word/document.xml" }])
    );
    await reject(
      rawZip([{ name: "word/document.xml" }, { name: "word/DOCUMENT.xml" }])
    );
  });
  it("rejects symlinks, encrypted flags, unsupported compression and ZIP64", async () => {
    for (const options of [
      { mode: 0o120777 },
      { flags: 1 },
      { flags: 0x40 },
      { method: 12 },
      { extra: Buffer.from([1, 0, 0, 0]) },
    ])
      await reject(rawZip([{ name: "word/document.xml", ...options }]));
  });
  it("rejects excessive entries, expanded size and compression ratio before allocating output", async () => {
    await reject(
      rawZip(
        Array.from({ length: 2001 }, (_, i) => ({ name: `word/x${i}.xml` }))
      )
    );
    await reject(
      rawZip([{ name: "word/document.xml", claimed: 100 * 1024 * 1024 + 1 }])
    );
    await reject(
      rawZip([
        {
          name: "word/document.xml",
          data: Buffer.alloc(1024 * 1024, 65),
          method: 8,
        },
      ])
    );
    const data = randomBytes(600 * 1024);
    await reject(
      rawZip(
        Array.from({ length: 12 }, (_, i) => ({
          name: `word/x${i}.xml`,
          data,
          claimed: 9 * 1024 * 1024,
        }))
      )
    );
  });
  it("rejects truncated framing, CRC corruption, local-directory mismatch, overlap and appended payload", async () => {
    const input = await bytes(fixture(), "STORE");
    const crc = Buffer.from(input);
    crc[crc.indexOf(Buffer.from("Synthetic DOCX"))] ^= 1;
    const mismatch = Buffer.from(input);
    mismatch.writeUInt32LE(1, 18);
    const overlap = Buffer.from(input);
    overlap.writeUInt32LE(1, centralAt(overlap) + 42);
    for (const data of [
      input.subarray(0, input.length - 1),
      crc,
      mismatch,
      overlap,
      Buffer.concat([input, Buffer.from("extra")]),
    ])
      await reject(data);
  });
  it("rejects invalid or incomplete OPC packages", async () => {
    for (const name of [
      "[Content_Types].xml",
      "_rels/.rels",
      "word/document.xml",
    ]) {
      const zip = fixture();
      zip.remove(name);
      await reject(zip);
    }
    await reject(
      fixture(
        main
          .replace("w:document", "w:notdocument")
          .replace("</w:document", "</w:notdocument")
      )
    );
    await reject(fixture(main.replace(/<w:body>.*<\/w:body>/, "")));
  });
  it.each([
    main.replace("</w:t>", "</w:bad>"),
    main.replace("<w:t>", "<unbound:t>"),
    `<!DOCTYPE w:document [<!ENTITY e SYSTEM "file:///etc/passwd">]>${main}`,
    main.replace("Synthetic DOCX paragraph", "&missing;"),
    main.replace("<w:t>", '<w:t a="1" a="2">'),
    `<?fetch remote?>${main}`,
    main.replace(
      "<w:t>",
      '<w:t xmlns:x="urn:x" xmlns:y="urn:x" x:a="1" y:a="2">'
    ),
  ])(
    "rejects malformed XML, entities, DTDs and processing instructions",
    async document => {
      await reject(fixture(document));
    }
  );
  it("rejects excessive XML depth and XML-part size", async () => {
    await reject(
      fixture(
        main.replace(
          "Synthetic DOCX paragraph",
          `${"<w:x>".repeat(130)}x${"</w:x>".repeat(130)}`
        )
      )
    );
    const zip = fixture();
    zip.file("word/document.xml", Buffer.alloc(16 * 1024 * 1024 + 1));
    await reject(await bytes(zip, "STORE"));
  });
  it("rejects macro MIME, VBA, signatures, ActiveX and embedded active objects", async () => {
    const macro = fixture();
    macro.file(
      "[Content_Types].xml",
      (await macro.file("[Content_Types].xml")!.async("string")).replaceAll(
        MAIN,
        "application/vnd.ms-word.document.macroEnabled.main+xml"
      )
    );
    await reject(macro);
    for (const name of [
      "word/vbaProject.bin",
      "word/activeX/activeX1.xml",
      "word/embeddings/object1.bin",
      "_xmlsignatures/sig1.xml",
      "customUI/customUI.xml",
    ]) {
      const zip = fixture();
      zip.file(name, "synthetic");
      await reject(zip);
    }
    for (const tag of [
      "object",
      "OLEObject",
      "control",
      "altChunk",
      "subDoc",
      "attachedTemplate",
      "hyperlink",
    ])
      await reject(fixture(main.replace("<w:p>", `<w:${tag}/><w:p>`)));
  });
  it("rejects all external relationships, remote images, path escape and unknown relationship types", async () => {
    for (const attributes of [
      `Type="${R}/image" Target="https://example.invalid/a.png" TargetMode="External"`,
      `Type="${R}/hyperlink" Target="https://example.invalid/" TargetMode="External"`,
      `Type="${R}/image" Target="file:///etc/passwd"`,
      `Type="${R}/image" Target="../../etc/passwd"`,
      `Type="${R}/image" Target="media%2fa.png"`,
      `Type="${R}/oleObject" Target="document.xml"`,
    ]) {
      const zip = fixture();
      zip.file(
        "word/_rels/document.xml.rels",
        `<Relationships xmlns="${REL}"><Relationship Id="x" ${attributes}/></Relationships>`
      );
      await reject(zip);
    }
  });
  it("rejects missing, duplicate and dangling relationship identifiers", async () => {
    await reject(fixture(main.replace("<w:p>", '<w:p r:id="missing">')));
    const zip = fixture();
    zip.file(
      "word/_rels/document.xml.rels",
      `<Relationships xmlns="${REL}"><Relationship Id="x" Type="${R}/styles" Target="missing.xml"/></Relationships>`
    );
    await reject(zip);
    const duplicate = fixture();
    duplicate.file(
      "_rels/.rels",
      `<Relationships xmlns="${REL}"><Relationship Id="x" Type="${R}/officeDocument" Target="word/document.xml"/><Relationship Id="x" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`
    );
    await reject(duplicate);
  });
  it("rejects DDE, include/link/database/unknown fields even split across runs", async () => {
    for (const instruction of [
      "DDEAUTO server topic",
      "INCLUDETEXT file:///etc/passwd",
      "HYPERLINK https://example.invalid",
      "DATABASE x",
      "UNKNOWN x",
    ]) {
      await reject(
        fixture(
          main.replace("<w:p>", `<w:fldSimple w:instr="${instruction}"/><w:p>`)
        )
      );
      await reject(
        fixture(
          main.replace(
            "<w:p>",
            `<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>${instruction.slice(0, 2)}</w:instrText></w:r><w:r><w:instrText>${instruction.slice(2)}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p><w:p>`
          )
        )
      );
    }
  });
  it("rejects original MIME mismatch before invoking conversion", async () => {
    await expect(
      workspaceDocxPdf(await bytes(), "application/msword")
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
  it("reports missing LibreOffice explicitly as PRECONDITION_FAILED, with no fake PDF", async () => {
    vi.spyOn(fs, "access").mockRejectedValue(
      Object.assign(new Error("missing synthetic converter"), {
        code: "ENOENT",
      })
    );
    await expect(inspectWorkspaceDocx(await bytes())).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });
    await expect(
      workspaceDocxPdf(await bytes(), WORKSPACE_DOCX_MIME)
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });
  it("rejects missing or untrusted guard as PRECONDITION_FAILED", async () => {
    const actual = fs.access.bind(fs);
    vi.spyOn(fs, "access").mockImplementation(async (file, mode) => {
      if (String(file).endsWith("avow-docx-guard"))
        throw new Error("synthetic missing guard");
      return actual(file, mode);
    });
    await expect(inspectWorkspaceDocx(await bytes())).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });
  });
  it("rejects converter-produced forms, links, signatures and unknown opening actions without stripping them", async () => {
    for (const kind of ["form", "URI", "signature", "opening"] as const) {
      const doc = await PDFDocument.create();
      doc.addPage([612, 792]);
      if (kind === "form")
        doc.getForm().createTextField("synthetic").addToPage(doc.getPage(0));
      else if (kind === "URI")
        doc.catalog.set(
          PDFName.of("A"),
          doc.context.obj({ S: "URI", URI: "https://example.invalid/" })
        );
      else if (kind === "signature")
        doc.catalog.set(PDFName.of("ByteRange"), doc.context.obj([0, 1, 2, 3]));
      else
        doc.catalog.set(
          PDFName.of("OpenAction"),
          doc.context.obj([
            doc.getPage(0).ref,
            PDFName.of("XYZ"),
            null,
            null,
            PDFNumber.of(2),
          ])
        );
      const output = Buffer.from(await doc.save());
      vi.mocked(spawn).mockImplementationOnce(((
        ...args: Parameters<typeof spawn>
      ) => {
        const child = Object.assign(new EventEmitter(), {
          stdout: new PassThrough(),
          stderr: new PassThrough(),
        });
        const list = args[1] as string[],
          out = list[list.indexOf("--outdir") + 1];
        void fs
          .writeFile(path.join(out, "original.pdf"), output)
          .then(() => child.emit("close", 0));
        return child;
      }) as unknown as typeof spawn);
      await reject(await bytes());
    }
  });
  it("bounds generated PDF byte size before reading it", async () => {
    vi.mocked(spawn).mockImplementationOnce(((
      ...args: Parameters<typeof spawn>
    ) => {
      const child = Object.assign(new EventEmitter(), {
        stdout: new PassThrough(),
        stderr: new PassThrough(),
      });
      const list = args[1] as string[],
        out = list[list.indexOf("--outdir") + 1];
      void fs.open(path.join(out, "original.pdf"), "w").then(async file => {
        await file.truncate(150 * 1024 * 1024 + 1);
        await file.close();
        child.emit("close", 0);
      });
      return child;
    }) as unknown as typeof spawn);
    await reject(await bytes());
  });
  it.each([
    ["lstat", "ENOENT"],
    ["readdir", "ENOENT"],
    ["lstat", "EACCES"],
    ["readdir", "EACCES"],
    ["lstat", "EIO"],
    ["readdir", "EIO"],
  ] as const)("live disk monitor handles %s %s without weakening other errors", async (boundary, code) => {
    const input = await bytes(), pdf = await PDFDocument.create();
    pdf.addPage([612, 792]);
    const output = Buffer.from(await pdf.save());
    const actualReaddir = fs.readdir.bind(fs), actualLstat = fs.lstat.bind(fs);
    let root = "", target = "", removed = false, ready = false;
    let observedError: unknown, setupError: unknown;
    let child: EventEmitter | undefined;
    // Exercise the production traversal through its live 500 ms monitor. The
    // ENOENTs below come from real deletion between readdir/lstat or lstat/readdir,
    // not a replacement implementation of tempBytes or a fabricated ENOENT.
    vi.spyOn(fs, "readdir").mockImplementation((async (...args: Parameters<typeof fs.readdir>) => {
      try {
        if (String(args[0]) === target && boundary === "readdir" && code !== "ENOENT")
          throw Object.assign(new Error("synthetic traversal failure"), { code });
        const entries = await actualReaddir(...args);
        if (ready && String(args[0]) === root && boundary === "lstat" && !removed) {
          if (code === "ENOENT") await fs.unlink(target);
          removed = true;
        }
        return entries;
      } catch (error) {
        if (String(args[0]) === target) observedError = error;
        throw error;
      }
    }) as typeof fs.readdir);
    vi.spyOn(fs, "lstat").mockImplementation((async (...args: Parameters<typeof fs.lstat>) => {
      try {
        if (String(args[0]) === target && boundary === "lstat" && code !== "ENOENT")
          throw Object.assign(new Error("synthetic traversal failure"), { code });
        const stat = await actualLstat(...args);
        if (String(args[0]) === target && boundary === "readdir" && !removed) {
          if (code === "ENOENT") await fs.rmdir(target);
          removed = true;
        }
        return stat;
      } catch (error) {
        if (String(args[0]) === target) observedError = error;
        throw error;
      }
    }) as typeof fs.lstat);
    vi.mocked(spawn).mockImplementationOnce(((...args: Parameters<typeof spawn>) => {
      child = Object.assign(new EventEmitter(), {
        pid: 123456789,
        stdout: new PassThrough(),
        stderr: new PassThrough(),
      });
      const list = args[1] as string[];
      root = list[0];
      target = path.join(root, "OSL_PIPE_synthetic");
      void (async () => {
        await fs.writeFile(path.join(list[list.indexOf("--outdir") + 1], "original.pdf"), output);
        if (boundary === "readdir") await fs.mkdir(target);
        else await fs.writeFile(target, "transient IPC entry");
        ready = true;
      })().catch(error => { setupError = error; child?.emit("close", 1); });
      return child;
    }) as unknown as typeof spawn);
    const kill = vi.spyOn(process, "kill").mockImplementation(() => {
      queueMicrotask(() => child?.emit("close", null));
      return true;
    });
    const result = workspaceDocxPdf(input, WORKSPACE_DOCX_MIME).then(
      value => ({ value, error: undefined }),
      error => ({ value: undefined, error })
    );
    try {
      await vi.waitFor(() => {
        expect(setupError).toBeUndefined();
        expect(observedError).toMatchObject({ code });
      }, { timeout: 3000 });
      if (code === "ENOENT") {
        expect(removed).toBe(true);
        expect(kill).not.toHaveBeenCalled();
        child!.emit("close", 0);
        const generated = await result;
        expect(generated.error).toBeUndefined();
        expect(generated.value?.pages).toBe(1);
        expect(await validateAvowSignablePdf(generated.value!.bytes)).toEqual({ pages: 1 });
      } else {
        expect((await result).error).toMatchObject({ code: "BAD_REQUEST" });
        expect(kill).toHaveBeenCalledWith(-123456789, "SIGKILL");
      }
      await expect(fs.access(root)).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      child?.emit("close", 1);
      await result;
    }
  });
  it("kills only the owned process group on timeout and cleans its private directory", async () => {
    const input = await bytes();
    let child: EventEmitter | undefined;
    vi.mocked(spawn).mockImplementationOnce((() => {
      child = Object.assign(new EventEmitter(), {
        pid: 123456789,
        stdout: new PassThrough(),
        stderr: new PassThrough(),
      });
      return child;
    }) as unknown as typeof spawn);
    const kill = vi.spyOn(process, "kill").mockImplementation(() => {
      queueMicrotask(() => child?.emit("close", null));
      return true;
    });
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
    });
    const result = inspectWorkspaceDocx(input);
    const expectation = expect(result).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    try {
      // setImmediate spins can exhaust 100 iterations before real fs work has
      // completed under load. Bound the real I/O wait, not an event-loop count.
      const deadline = Date.now() + 3000;
      while (!child && Date.now() < deadline)
        await new Promise<void>(resolve => setImmediate(resolve));
      expect(child).toBeDefined();
      await vi.advanceTimersByTimeAsync(120_001);
      await expectation;
      expect(kill).toHaveBeenCalledWith(-123456789, "SIGKILL");
    } finally {
      child?.emit("close", 1);
      await expectation;
      vi.useRealTimers();
    }
  });
  it("permits two active conversions and four queued requests, rejecting excess without converter work", async () => {
    const input = await bytes(),
      children: EventEmitter[] = [];
    vi.mocked(spawn).mockImplementation((() => {
      const child = Object.assign(new EventEmitter(), {
        stdout: new PassThrough(),
        stderr: new PassThrough(),
      });
      children.push(child);
      return child;
    }) as unknown as typeof spawn);
    const requests = Array.from({ length: 7 }, () =>
      inspectWorkspaceDocx(input).catch(error => error)
    );
    for (let n = 0; n < 500 && children.length < 2; n++)
      await new Promise(resolve => setTimeout(resolve, 2));
    const active = children.length,
      overflow = await requests[6];
    for (let n = 0; n < 500; n++) {
      for (const child of children.splice(0)) child.emit("close", 1);
      await new Promise(resolve => setTimeout(resolve, 2));
    }
    expect(active).toBe(2);
    expect(overflow).toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect(
      (await Promise.all(requests))
        .slice(0, 6)
        .every(error => error.code === "BAD_REQUEST")
    ).toBe(true);
  });
});

let available = false;
try {
  execFileSync("/usr/local/bin/avow-docx-guard", [tmpdir(), "/bin/true"], {
    timeout: 5000,
    stdio: "ignore",
  });
  execFileSync("/usr/bin/libreoffice", ["--version"], {
    timeout: 5000,
    stdio: "ignore",
  });
  available = true;
} catch {
  /* explicit missing test above remains mandatory */
}

describe.skipIf(!available)(
  "actual isolated LibreOffice conversion with synthetic content",
  () => {
    it("converts ordinary Word metadata to an unsigned static PDF with displayed text intact", async () => {
      const input = await bytes(await wordMetadata()),
        original = Buffer.from(input);
      expect(await inspectWorkspaceDocx(input)).toEqual({
        mimeType: WORKSPACE_DOCX_MIME,
        pages: 1,
      });
      const result = await workspaceDocxPdf(input, WORKSPACE_DOCX_MIME);
      expect(await validateAvowSignablePdf(result.bytes)).toEqual({ pages: 1 });
      expect(input).toEqual(original);
      const root = await fs.mkdtemp(path.join(tmpdir(), "avow-docx-proof-"));
      try {
        await fs.chmod(root, 0o700);
        const file = path.join(root, "synthetic.pdf");
        await fs.writeFile(file, result.bytes, { mode: 0o600 });
        expect(
          execFileSync("/usr/bin/pdftotext", ["-layout", file, "-"], {
            encoding: "utf8",
          })
        ).toContain("Synthetic DOCX paragraph");
      } finally {
        await fs.rm(root, { recursive: true, force: true });
      }
    }, 60_000);
    it("fully converts both stored and deflated DOCX without mutating the original", async () => {
      for (const compression of ["STORE", "DEFLATE"] as const) {
        const input = await bytes(fixture(), compression),
          original = Buffer.from(input);
        expect(await inspectWorkspaceDocx(input)).toEqual({
          mimeType: WORKSPACE_DOCX_MIME,
          pages: 1,
        });
        const generated = await workspaceDocxPdf(input, WORKSPACE_DOCX_MIME);
        expect(generated.pages).toBe(1);
        expect(await validateAvowSignablePdf(generated.bytes)).toEqual({
          pages: 1,
        });
        expect(input).toEqual(original);
        const pdf = await PDFDocument.load(generated.bytes);
        expect(pdf.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
      }
    }, 60_000);
    it("retains paragraphs, table cell text, images, explicit page break and page layout", async () => {
      const png = await sharp({
        create: {
          width: 40,
          height: 20,
          channels: 3,
          background: { r: 31, g: 123, b: 207 },
        },
      })
        .png()
        .toBuffer();
      const source = new Document({
        sections: [
          {
            properties: {
              page: {
                size: { width: 12240, height: 15840 },
                margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
              },
            },
            children: [
              new Paragraph("SYNTHETIC FIRST PARAGRAPH"),
              new Paragraph("SYNTHETIC SECOND PARAGRAPH"),
              new Table({
                rows: [
                  new TableRow({
                    children: [
                      new TableCell({
                        children: [new Paragraph("TABLE LEFT CELL")],
                      }),
                      new TableCell({
                        children: [new Paragraph("TABLE RIGHT CELL")],
                      }),
                    ],
                  }),
                ],
              }),
              new Paragraph({
                children: [
                  new ImageRun({
                    data: png,
                    type: "png",
                    transformation: { width: 40, height: 20 },
                  }),
                ],
              }),
              new Paragraph({ children: [new PageBreak()] }),
              new Paragraph("SECOND PAGE RETAINED"),
            ],
          },
        ],
      });
      const input = await Packer.toBuffer(source),
        original = Buffer.from(input);
      const generated = await workspaceDocxPdf(input, WORKSPACE_DOCX_MIME);
      expect(generated.pages).toBe(2);
      expect(await validateAvowSignablePdf(generated.bytes)).toEqual({
        pages: 2,
      });
      expect(input).toEqual(original);
      const pdf = await PDFDocument.load(generated.bytes);
      expect(pdf.getPages().map(p => p.getSize())).toEqual([
        { width: 612, height: 792 },
        { width: 612, height: 792 },
      ]);
      expect(
        pdf.context
          .enumerateIndirectObjects()
          .some(
            ([, object]) =>
              object instanceof PDFRawStream &&
              object.dict.get(PDFName.of("Subtype")) === PDFName.of("Image")
          )
      ).toBe(true);
      const dir = await fs.mkdtemp(path.join(tmpdir(), "avow-docx-proof-"));
      try {
        const file = path.join(dir, "synthetic.pdf");
        await fs.writeFile(file, generated.bytes);
        const text = execFileSync(
          "/usr/bin/pdftotext",
          ["-layout", file, "-"],
          { timeout: 10_000 }
        ).toString();
        for (const expected of [
          "SYNTHETIC FIRST PARAGRAPH",
          "SYNTHETIC SECOND PARAGRAPH",
          "TABLE LEFT CELL",
          "TABLE RIGHT CELL",
          "SECOND PAGE RETAINED",
        ])
          expect(text).toContain(expected);
      } finally {
        await fs.rm(dir, { recursive: true, force: true });
      }
    }, 30_000);
    it("rejects over 250 rendered pages without truncating", async () => {
      const paragraphs = Array.from(
        { length: 251 },
        (_, i) =>
          `<w:p>${i ? '<w:r><w:br w:type="page"/></w:r>' : ""}<w:r><w:t>PAGE ${i + 1}</w:t></w:r></w:p>`
      ).join("");
      await reject(fixture(main.replace(/<w:p>.*<\/w:p>/, paragraphs)));
    }, 30_000);
    it("cleans private conversion/profile directories after completion and rejection", async () => {
      const before = (await fs.readdir(tmpdir()))
        .filter(n => /^avow-docx-[^p]/.test(n))
        .sort();
      await inspectWorkspaceDocx(await bytes());
      await reject(fixture(main.replace("<w:p>", "<w:object/><w:p>")));
      expect(
        (await fs.readdir(tmpdir()))
          .filter(n => /^avow-docx-[^p]/.test(n))
          .sort()
      ).toEqual(before);
    }, 30_000);
    it("guard blocks Internet sockets and application/private-file reads", async () => {
      const dir = await fs.mkdtemp(
        path.join(tmpdir(), "avow-docx-guard-proof-")
      );
      try {
        const script =
          "import socket; s=socket.socket(socket.AF_INET,socket.SOCK_STREAM)";
        expect(() =>
          execFileSync(
            "/usr/local/bin/avow-docx-guard",
            [dir, "/usr/bin/python3", "-c", script],
            { stdio: "ignore", timeout: 5000 }
          )
        ).toThrow();
        expect(() =>
          execFileSync(
            "/usr/local/bin/avow-docx-guard",
            [dir, "/bin/cat", "/etc/shadow"],
            { stdio: "ignore", timeout: 5000 }
          )
        ).toThrow();
        expect(() =>
          execFileSync(
            "/usr/local/bin/avow-docx-guard",
            [dir, "/bin/cat", path.resolve("package.json")],
            { stdio: "ignore", timeout: 5000 }
          )
        ).toThrow();
      } finally {
        await fs.rm(dir, { recursive: true, force: true });
      }
    });
  }
);
