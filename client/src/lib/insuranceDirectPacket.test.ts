import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decodePDFRawStream,
  degrees,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFPage,
  PDFRawStream,
  PDFString,
  StandardFonts,
} from "pdf-lib";
import {
  appendInsuranceDirectDvReport,
  DV_REPORT_MAX_BYTES,
  DV_REPORT_MAX_PAGES,
} from "./insuranceDirectPacket";

// Small, real fixtures: RGB PNG (80x40), JPEG (40x80), and a password-
// encrypted one-page PDF produced by pypdf. No external decoder is used by tests.
const PNG_80_40 =
  "iVBORw0KGgoAAAANSUhEUgAAAFAAAAAoCAIAAADmAupWAAAATklEQVR4nO3PAQ3AIADAMEANmtCE6Lv4k71VsM197viT9XXA2wzXGa4zXGe4znCd4TrDdYbrDNcZrjNcZ7jOcJ3hOsN1husM1xmuM1z3AL87AV6FvIl7AAAAAElFTkSuQmCC";
const JPEG_40_80 =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCABQACgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDkKKKK908UKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigD/2Q==";
const ENCRYPTED_PDF =
  "JVBERi0xLjMKJeLjz9MKMSAwIG9iago8PAovUHJvZHVjZXIgPGVjNGRmY2UzMjE+Cj4+CmVuZG9iagoyIDAgb2JqCjw8Ci9UeXBlIC9QYWdlcwovQ291bnQgMQovS2lkcyBbIDQgMCBSIF0KPj4KZW5kb2JqCjMgMCBvYmoKPDwKL1R5cGUgL0NhdGFsb2cKL1BhZ2VzIDIgMCBSCj4+CmVuZG9iago0IDAgb2JqCjw8Ci9UeXBlIC9QYWdlCi9SZXNvdXJjZXMgPDwKPj4KL01lZGlhQm94IFsgMC4wIDAuMCAyMDAgMzAwIF0KL1BhcmVudCAyIDAgUgo+PgplbmRvYmoKNSAwIG9iago8PAovViAyCi9SIDMKL0xlbmd0aCAxMjgKL1AgNDI5NDk2NzI5MgovRmlsdGVyIC9TdGFuZGFyZAovTyA8MGU1MjI5MjVhM2U0ZTg3NGMzY2ZhY2JlZjUxMWE3M2FjNGVjMmJkODY1ZGNkM2Q0NjI3NjE0OTE3YWJmZDdlND4KL1UgPGE3Y2JiNDEwZTUwY2E3YTZkNzRiN2ViMzBlZjZiMTQ5MjhiZjRlNWU0ZTc1OGE0MTY0MDA0ZTU2ZmZmYTAxMDg+Cj4+CmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMTUgMDAwMDAgbiAKMDAwMDAwMDA1OSAwMDAwMCBuIAowMDAwMDAwMTE4IDAwMDAwIG4gCjAwMDAwMDAxNjcgMDAwMDAgbiAKMDAwMDAwMDI2MSAwMDAwMCBuIAp0cmFpbGVyCjw8Ci9TaXplIDYKL1Jvb3QgMyAwIFIKL0luZm8gMSAwIFIKL0lEIFsgPDYyMzE2MzY1NjYzMDMzNjYzNDY1MzczNTM3Mzc2MjY2MzMzOTM2MzE2NDY1NjQ2MTM5MzYzNDM0Mzk2NTYxMzA+IDw2MjMxNjM2NTY2MzAzMzY2MzQ2NTM3MzUzNzM3NjI2NjMzMzkzNjMxNjQ2NTY0NjEzOTM2MzQzNDM5NjU2MTMwPiBdCi9FbmNyeXB0IDUgMCBSCj4+CnN0YXJ0eHJlZgo0NzYKJSVFT0YK";
const bytes = (base64: string) =>
  Uint8Array.from(Buffer.from(base64, "base64"));

function reportFile(
  data: Uint8Array,
  type = "application/pdf",
  filename = "dv-report.pdf"
): File {
  return new File([Uint8Array.from(data)], filename, { type });
}

async function pdf(
  markers: string[],
  sizes: [number, number][] = [[612, 792]]
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  markers.forEach((marker, index) => {
    const page = doc.addPage(sizes[index % sizes.length]);
    page.drawText(marker, { x: 20, y: 30, size: 12, font });
    page.drawRectangle({ x: 3, y: 5, width: 10 + index, height: 12 });
  });
  return doc.save({ addDefaultPage: false });
}

function content(page: PDFPage): string[] {
  const contents = page.node.Contents();
  const streams =
    contents instanceof PDFArray
      ? contents.asArray().map(object => page.doc.context.lookup(object))
      : [contents];
  return streams
    .filter((stream): stream is PDFRawStream => stream instanceof PDFRawStream)
    .map(stream =>
      Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1")
    );
}

async function packetDoc(
  cover: Uint8Array,
  source: Uint8Array,
  type = "application/pdf",
  filename = "report.pdf"
) {
  return PDFDocument.load(
    await appendInsuranceDirectDvReport(
      cover,
      reportFile(source, type, filename)
    ),
    { updateMetadata: false }
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("appendInsuranceDirectDvReport", () => {
  it("copies all source pages in order after cover + LOU, with original streams, sizes, crop boxes and rotation", async () => {
    const cover = await pdf(["COVER", "COVER CONTINUED", "LOU SUPPORT"]);
    const source = await PDFDocument.load(
      await pdf(
        ["DV FIRST", "DV SECOND", "DV FINAL"],
        [
          [300, 400],
          [900, 300],
          [612, 1000],
        ]
      )
    );
    source.getPage(1).setRotation(degrees(90));
    source.getPage(2).setCropBox(5, 10, 580, 950);
    const sourceBytes = await source.save();
    const beforeSource = Uint8Array.from(sourceBytes);
    const beforeCover = Uint8Array.from(cover);
    const file = reportFile(sourceBytes);
    const output = await appendInsuranceDirectDvReport(cover, file);
    const result = await PDFDocument.load(output);
    const coverDoc = await PDFDocument.load(cover);
    const original = await PDFDocument.load(sourceBytes);
    expect(result.getPageCount()).toBe(6);
    coverDoc
      .getPages()
      .forEach((page, index) =>
        expect(content(result.getPage(index))).toEqual(content(page))
      );
    original.getPages().forEach((page, index) => {
      const appended = result.getPage(index + 3);
      expect(appended.getSize()).toEqual(page.getSize());
      expect(appended.getMediaBox()).toEqual(page.getMediaBox());
      expect(appended.getCropBox()).toEqual(page.getCropBox());
      expect(appended.getRotation()).toEqual(page.getRotation());
      expect(content(appended)).toEqual(content(page));
    });
    expect(cover).toEqual(beforeCover);
    expect(sourceBytes).toEqual(beforeSource);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(beforeSource);
    expect(output.buffer).not.toBe(cover.buffer);
  });

  it.each(["", "application/octet-stream", "application/x-pdf"])(
    "appends all pages of a .pdf upload with generic MIME %j without changing its file metadata or bytes",
    async mime => {
      const cover = await pdf(["COVER", "LOU"]);
      const source = await pdf(
        ["GENERIC PDF FIRST", "GENERIC PDF SECOND", "GENERIC PDF FINAL"],
        [
          [310, 470],
          [720, 330],
          [420, 840],
        ]
      );
      const beforeCover = Uint8Array.from(cover);
      const beforeSource = Uint8Array.from(source);
      const file = reportFile(source, mime, "ORIGINAL-REPORT.PDF");
      const beforeFile = new Uint8Array(await file.arrayBuffer());
      const beforeName = file.name;
      const beforeType = file.type;
      const beforeSize = file.size;
      const coverDoc = await PDFDocument.load(cover);
      const sourceDoc = await PDFDocument.load(source);
      const output = await appendInsuranceDirectDvReport(cover, file);
      const result = await PDFDocument.load(output);

      expect(result.getPageCount()).toBe(5);
      coverDoc.getPages().forEach((page, index) => {
        expect(content(result.getPage(index))).toEqual(content(page));
        expect(result.getPage(index).getSize()).toEqual(page.getSize());
      });
      sourceDoc.getPages().forEach((page, index) => {
        const appended = result.getPage(index + coverDoc.getPageCount());
        expect(content(page)).not.toHaveLength(0);
        expect(content(appended)).toEqual(content(page));
        expect(appended.getSize()).toEqual(page.getSize());
      });
      expect(cover).toEqual(beforeCover);
      expect(source).toEqual(beforeSource);
      expect(new Uint8Array(await file.arrayBuffer())).toEqual(beforeFile);
      expect(beforeFile).toEqual(beforeSource);
      expect(file.name).toBe(beforeName);
      expect(file.type).toBe(beforeType);
      expect(file.size).toBe(beforeSize);
      expect(output.buffer).not.toBe(cover.buffer);
    }
  );

  it("includes page 100 and its final marker; limits apply to source, not the total packet", async () => {
    expect(DV_REPORT_MAX_PAGES).toBe(100);
    const sourceBytes = await pdf(
      Array.from({ length: 100 }, (_, index) =>
        index === 99 ? "FINAL DV OPINION PAGE 100" : `DV PAGE ${index + 1}`
      ),
      [
        [310, 470],
        [720, 330],
      ]
    );
    const source = await PDFDocument.load(sourceBytes);
    const result = await packetDoc(await pdf(["COVER", "LOU"]), sourceBytes);
    expect(result.getPageCount()).toBe(102);
    source.getPages().forEach((page, index) => {
      expect(content(result.getPage(index + 2))).toEqual(content(page));
      expect(result.getPage(index + 2).getSize()).toEqual(page.getSize());
    });
    expect(content(result.getPage(101)).join(" ")).toContain(
      Buffer.from("FINAL DV OPINION PAGE 100").toString("hex").toUpperCase()
    );
  });

  it("preserves the cover metadata, including producer, dates, custom Info and XMP, not source metadata", async () => {
    const cover = await PDFDocument.load(await pdf(["COVER"]));
    cover.setTitle("Demand for DV");
    cover.setAuthor("Whip Claims Management");
    cover.setSubject("Claim 123");
    cover.setKeywords(["demand", "claim"]);
    cover.setProducer("original producer");
    cover.setCreator("original creator");
    cover.setCreationDate(new Date("2026-10-01T00:00:00Z"));
    cover.setModificationDate(new Date("2026-11-01T00:00:00Z"));
    const info = cover.context.lookup(cover.context.trailerInfo.Info, PDFDict);
    info.set(PDFName.of("CustomClaim"), PDFString.of("123"));
    cover.catalog.set(
      PDFName.of("Metadata"),
      cover.context.register(
        cover.context.stream("<xmp>cover metadata</xmp>", {
          Type: "Metadata",
          Subtype: "XML",
        })
      )
    );
    const coverBytes = await cover.save();
    const result = await packetDoc(coverBytes, await pdf(["DV"]));
    const original = await PDFDocument.load(coverBytes, {
      updateMetadata: false,
    });
    expect(
      result.context.lookup(result.context.trailerInfo.Info)?.toString()
    ).toBe(
      original.context.lookup(original.context.trailerInfo.Info)?.toString()
    );
    expect(
      result.catalog.lookup(PDFName.of("Metadata"), PDFRawStream).getContents()
    ).toEqual(
      original.catalog
        .lookup(PDFName.of("Metadata"), PDFRawStream)
        .getContents()
    );
  });

  it("keeps visible annotations/appearance while stripping JS, launch, extra actions and embedded attachments before copying", async () => {
    const source = await PDFDocument.load(await pdf(["DV WITH ANNOTATIONS"]));
    const context = source.context;
    const page = source.getPage(0);
    const attachment = context.register(
      context.stream("DO NOT COPY ATTACHMENT", { Type: "EmbeddedFile" })
    );
    const filespec = context.register(
      context.obj({
        Type: "Filespec",
        F: PDFString.of("payload.exe"),
        EF: { F: attachment },
      })
    );
    const jsPayload = context.register(context.stream("DO NOT COPY SCRIPT"));
    const js = context.register(
      context.obj({ Type: "Action", S: "JavaScript", JS: jsPayload })
    );
    const launch = context.register(
      context.obj({ S: "Launch", F: PDFString.of("payload.exe"), Next: js })
    );
    const appearance = context.register(
      context.stream("q 1 0 0 rg 0 0 80 20 re f Q", {
        Type: "XObject",
        Subtype: "Form",
        BBox: [0, 0, 80, 20],
        Resources: {},
      })
    );
    const annotation = context.register(
      context.obj({
        Type: "Annot",
        Subtype: "FreeText",
        Rect: [10, 10, 90, 30],
        Contents: PDFString.of("Visible appraisal note"),
        AP: { N: appearance },
        P: page.ref,
        A: launch,
        AA: { E: js },
        AF: [filespec],
        // Nonstandard routes must not let unsafe indirect objects survive.
        OtherScript: js,
        OtherAttachment: filespec,
        OtherStream: attachment,
      })
    );
    const fileAnnotation = context.register(
      context.obj({
        Type: "Annot",
        Subtype: "FileAttachment",
        Rect: [20, 20, 40, 40],
        FS: filespec,
        Contents: PDFString.of("Attachment icon"),
        AP: { N: appearance },
      })
    );
    page.node.set(
      PDFName.of("Annots"),
      context.obj([annotation, fileAnnotation])
    );
    page.node.set(PDFName.of("AA"), context.obj({ O: js }));
    page.node.set(PDFName.of("AF"), context.obj([filespec]));
    source.catalog.set(PDFName.of("OpenAction"), js);
    source.catalog.set(
      PDFName.of("Names"),
      context.obj({
        EmbeddedFiles: { Names: [PDFString.of("payload.exe"), filespec] },
        JavaScript: { Names: [PDFString.of("script"), js] },
      })
    );
    const sourceBytes = await source.save();
    const before = Uint8Array.from(sourceBytes);
    const result = await packetDoc(await pdf(["COVER"]), sourceBytes);
    const copiedPage = result.getPage(1);
    const annotations = copiedPage.node.Annots()!;
    expect(annotations.size()).toBe(2);
    const visible = annotations.lookup(0, PDFDict);
    expect(visible.lookup(PDFName.of("Contents"), PDFString).decodeText()).toBe(
      "Visible appraisal note"
    );
    const copiedAppearance = visible
      .lookup(PDFName.of("AP"), PDFDict)
      .lookup(PDFName.of("N"), PDFRawStream);
    expect(copiedAppearance.getContentsString()).toBe(
      "q 1 0 0 rg 0 0 80 20 re f Q"
    );
    for (const key of [
      "A",
      "AA",
      "AF",
      "OtherScript",
      "OtherAttachment",
      "OtherStream",
    ])
      expect(visible.has(PDFName.of(key))).toBe(false);
    expect(copiedPage.node.has(PDFName.of("AA"))).toBe(false);
    expect(copiedPage.node.has(PDFName.of("AF"))).toBe(false);
    expect(annotations.lookup(1, PDFDict).has(PDFName.of("FS"))).toBe(false);
    const allObjects = result.context
      .enumerateIndirectObjects()
      .map(([, object]) => object.toString())
      .join("\n");
    expect(allObjects).not.toMatch(
      /\/JavaScript|\/Launch|\/EmbeddedFile|\/Filespec|\/EF\b|payload\.exe|DO NOT COPY/
    );
    expect(sourceBytes).toEqual(before);
  });

  it("rejects a genuine password-encrypted PDF instead of ignoring encryption", async () => {
    const source = bytes(ENCRYPTED_PDF);
    await expect(PDFDocument.load(source)).rejects.toThrow(/encrypted/i);
    await expect(
      appendInsuranceDirectDvReport(await pdf(["COVER"]), reportFile(source))
    ).rejects.toThrow("encrypted or password-protected");
  });

  it.each([
    new Uint8Array(),
    new TextEncoder().encode("not a PDF"),
    new TextEncoder().encode("%PDF-1.7\ncorrupt\n%%EOF"),
  ])(
    "rejects empty or corrupt source with no partial output (%j)",
    async source => {
      const cover = await pdf(["COVER", "LOU"]);
      const original = Uint8Array.from(cover);
      await expect(
        appendInsuranceDirectDvReport(cover, reportFile(source))
      ).rejects.toThrow(/empty|corrupt|unreadable/);
      expect(cover).toEqual(original);
    }
  );

  it("rejects truncated PDFs even if pdf-lib would recover their page tree", async () => {
    const source = await pdf(["FIRST", "FINAL"]);
    const eof = Buffer.from(source).lastIndexOf("%%EOF");
    await expect(
      appendInsuranceDirectDvReport(
        await pdf(["COVER"]),
        reportFile(source.subarray(0, eof))
      )
    ).rejects.toThrow("corrupt or incomplete");
  });

  it("rejects a structurally invalid PDF object without parser/source logging", async () => {
    const source = await pdf(["DV"]);
    const malformed = Buffer.concat([
      Buffer.from(source),
      Buffer.from("\n999 0 obj\nnot-a-pdf-object\nendobj\n%%EOF\n"),
    ]);
    const warn = vi.spyOn(console, "warn");
    const error = vi.spyOn(console, "error");
    await expect(
      appendInsuranceDirectDvReport(await pdf(["COVER"]), reportFile(malformed))
    ).rejects.toThrow(/corrupt|unreadable/);
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("rejects a valid zero-page PDF", async () => {
    const source = await (
      await PDFDocument.create()
    ).save({ addDefaultPage: false });
    await expect(
      appendInsuranceDirectDvReport(await pdf(["COVER"]), reportFile(source))
    ).rejects.toThrow("contains no pages");
  });

  it("rejects 101 pages rather than truncating or saving a partial packet", async () => {
    const save = vi.spyOn(PDFDocument.prototype, "save");
    const cover = await pdf(["COVER"]);
    const source = await pdf(
      Array.from({ length: 101 }, (_, index) => `PAGE ${index + 1}`)
    );
    save.mockClear();
    await expect(
      appendInsuranceDirectDvReport(cover, reportFile(source))
    ).rejects.toThrow("100-page limit");
    expect(save).not.toHaveBeenCalled();
  });

  it("rejects declared size above 50 MiB before reading the upload", async () => {
    expect(DV_REPORT_MAX_BYTES).toBe(50 * 1024 * 1024);
    const file = reportFile(new Uint8Array([1]));
    Object.defineProperty(file, "size", { value: DV_REPORT_MAX_BYTES + 1 });
    const read = vi.spyOn(file, "arrayBuffer");
    await expect(
      appendInsuranceDirectDvReport(await pdf(["COVER"]), file)
    ).rejects.toThrow("50 MiB");
    expect(read).not.toHaveBeenCalled();
  });

  it("checks actual read size too and accepts exactly 50 MiB", async () => {
    const source = await pdf(["DV"]);
    // Legal whitespace before EOF preserves PDF objects, xref offsets and
    // page content while exercising the actual 50 MiB boundary.
    const padding = new Uint8Array(DV_REPORT_MAX_BYTES - source.length);
    padding.fill(32);
    const eof = Buffer.from(source).lastIndexOf("%%EOF");
    const exactly = Buffer.concat([
      Buffer.from(source.subarray(0, eof)),
      padding,
      Buffer.from(source.subarray(eof)),
    ]);
    const result = await packetDoc(await pdf(["COVER"]), exactly);
    expect(result.getPageCount()).toBe(2);
    const actual = new Uint8Array(DV_REPORT_MAX_BYTES + 1);
    actual[0] = 97;
    actual[actual.length - 1] = 98;
    const file = reportFile(new Uint8Array([1]));
    vi.spyOn(file, "arrayBuffer").mockResolvedValue(actual.buffer);
    await expect(
      appendInsuranceDirectDvReport(await pdf(["COVER"]), file)
    ).rejects.toThrow("50 MiB");
    expect(actual[0]).toBe(97);
    expect(actual[actual.length - 1]).toBe(98);
  });

  it("does not mutate caller-owned source arrayBuffers or Buffer/subarray covers even if the parser mutates its inputs", async () => {
    const source = await pdf(["DV"]);
    const cover = Buffer.from(await pdf(["COVER"]));
    const sourceBefore = Uint8Array.from(source);
    const coverBefore = Buffer.from(cover);
    const file = reportFile(source);
    vi.spyOn(file, "arrayBuffer").mockResolvedValue(
      source.buffer as ArrayBuffer
    );
    const load = PDFDocument.load.bind(PDFDocument);
    const privateInputs: Uint8Array[] = [];
    vi.spyOn(PDFDocument, "load").mockImplementation(async (input, options) => {
      if (input instanceof Uint8Array) {
        expect(input.buffer).not.toBe(source.buffer);
        expect(input.buffer).not.toBe(cover.buffer);
        privateInputs.push(input);
        // Mutate a header comment byte, not PDF structure.
        input[10] ^= 1;
      }
      return load(input, options);
    });
    const result = await appendInsuranceDirectDvReport(cover, file);
    expect(source).toEqual(sourceBefore);
    expect(cover).toEqual(coverBefore);
    expect(privateInputs).toHaveLength(2);
    for (const input of privateInputs)
      expect(input.every(value => value === 0)).toBe(true);
    expect((await load(result)).getPageCount()).toBe(2);
  });

  it("clears private buffers on source failure without changing original bytes", async () => {
    const source = bytes(ENCRYPTED_PDF);
    const before = Uint8Array.from(source);
    const file = reportFile(source);
    vi.spyOn(file, "arrayBuffer").mockResolvedValue(
      source.buffer as ArrayBuffer
    );
    const realLoad = PDFDocument.load.bind(PDFDocument);
    const privateInputs: Uint8Array[] = [];
    vi.spyOn(PDFDocument, "load").mockImplementation((input, options) => {
      if (input instanceof Uint8Array) privateInputs.push(input);
      return realLoad(input, options);
    });
    await expect(
      appendInsuranceDirectDvReport(await pdf(["COVER"]), file)
    ).rejects.toThrow(/encrypted/);
    expect(source).toEqual(before);
    for (const input of privateInputs)
      expect(input.every(value => value === 0)).toBe(true);
  });

  it("never returns partial bytes if the final save fails, and still clears its parser buffers", async () => {
    const cover = await pdf(["COVER", "LOU"]);
    const source = await pdf(["DV FIRST", "DV FINAL"]);
    const beforeCover = Uint8Array.from(cover);
    const beforeSource = Uint8Array.from(source);
    const realLoad = PDFDocument.load.bind(PDFDocument);
    const inputs: Uint8Array[] = [];
    vi.spyOn(PDFDocument, "load").mockImplementation((input, options) => {
      if (input instanceof Uint8Array) inputs.push(input);
      return realLoad(input, options);
    });
    vi.spyOn(PDFDocument.prototype, "save").mockRejectedValue(
      new Error("Packet save failed")
    );
    await expect(
      appendInsuranceDirectDvReport(cover, reportFile(source))
    ).rejects.toThrow("Packet save failed");
    expect(cover).toEqual(beforeCover);
    expect(source).toEqual(beforeSource);
    expect(inputs).toHaveLength(2);
    for (const input of inputs)
      expect(input.every(value => value === 0)).toBe(true);
  });

  it("rejects unreadable cover rather than returning report-only bytes", async () => {
    await expect(
      appendInsuranceDirectDvReport(
        new Uint8Array([1]),
        reportFile(await pdf(["DV"]))
      )
    ).rejects.toThrow("cover PDF is unreadable");
  });

  it.each([
    ["image/png", "report.png", PNG_80_40, 80, 40],
    ["image/jpeg", "report.jpeg", JPEG_40_80, 40, 80],
    ["", "REPORT.PNG", PNG_80_40, 80, 40],
    ["", "report.JPG", JPEG_40_80, 40, 80],
  ] as const)(
    "appends complete %s image preserving its aspect ratio (%s)",
    async (mime, filename, fixture, width, height) => {
      const source = bytes(fixture);
      const before = Uint8Array.from(source);
      const cover = await pdf(["COVER", "LOU"]);
      const result = await packetDoc(cover, source, mime, filename);
      expect(result.getPageCount()).toBe(3);
      const page = result.getPage(2);
      expect(page.getSize()).toEqual({ width, height });
      expect(page.getWidth() / page.getHeight()).toBe(width / height);
      const commands = content(page).join("\n");
      expect(commands).toContain(`${width} 0 0 ${height} 0 0 cm`);
      expect(commands).not.toMatch(/W\*?|\bTj\b/);
      const images = page.node
        .Resources()!
        .lookup(PDFName.of("XObject"), PDFDict)
        .values();
      expect(images).toHaveLength(1);
      const image = result.context.lookup(images[0], PDFRawStream);
      expect(image.dict.lookup(PDFName.of("Width"))?.toString()).toBe(
        String(width)
      );
      expect(image.dict.lookup(PDFName.of("Height"))?.toString()).toBe(
        String(height)
      );
      if (mime === "image/jpeg" || filename.endsWith("JPG"))
        expect(image.getContents()).toEqual(source);
      expect(source).toEqual(before);
    }
  );

  it.each([
    [
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAZACAIAAAA3o78tAAAAIUlEQVR42u3DgQkAAAgDoLX+/7k/QsFMt0lUVVVVVVW/PN8WDIUx6tZgAAAAAElFTkSuQmCC",
      1,
      1600,
    ],
    [
      "iVBORw0KGgoAAAANSUhEUgAABkAAAAABCAIAAAAJuvUDAAAAHklEQVR42u3BMQEAAAgDIOf6d7aGB5BsBwAAAAC+OpX6AAhgleOlAAAAAElFTkSuQmCC",
      1600,
      1,
    ],
  ] as const)(
    "fits an oversized PNG without stretching/cropping (%s)",
    async (fixture, width, height) => {
      const result = await packetDoc(
        await pdf(["COVER"]),
        bytes(fixture),
        "image/png"
      );
      const page = result.getPage(1);
      const scale = Math.min(1, 612 / width, 792 / height);
      expect(page.getWidth()).toBeCloseTo(width * scale, 8);
      expect(page.getHeight()).toBeCloseTo(height * scale, 8);
      expect(page.getWidth() / page.getHeight()).toBeCloseTo(width / height, 8);
      const commands = content(page).join("\n");
      expect(commands).not.toMatch(/\bW\*?\b/);
      const image = page.node
        .Resources()!
        .lookup(PDFName.of("XObject"), PDFDict)
        .values()[0];
      const imageDict = result.context.lookup(image, PDFRawStream).dict;
      expect(imageDict.lookup(PDFName.of("Width"))?.toString()).toBe(
        String(width)
      );
      expect(imageDict.lookup(PDFName.of("Height"))?.toString()).toBe(
        String(height)
      );
    }
  );

  it.each([
    "text/plain",
    "image/gif",
    "image/svg+xml",
    "text/html",
  ])("rejects unsupported MIME %s even with a PDF extension", async mime => {
    await expect(
      appendInsuranceDirectDvReport(
        await pdf(["COVER"]),
        reportFile(await pdf(["DV"]), mime)
      )
    ).rejects.toThrow("PDF, PNG, JPEG or WEBP");
  });

  it.each(["", "application/octet-stream", "application/x-pdf"])(
    "rejects invalid PDF bytes despite accepted .pdf metadata with MIME %j",
    async mime => {
      const cover = await pdf(["COVER", "LOU"]);
      const beforeCover = Uint8Array.from(cover);
      const source = new TextEncoder().encode("%PDF-1.7\ncorrupt\n%%EOF");
      const beforeSource = Uint8Array.from(source);
      const file = reportFile(source, mime, "REPORT.PDF");
      await expect(
        appendInsuranceDirectDvReport(cover, file)
      ).rejects.toThrow(/corrupt|unreadable/);
      expect(cover).toEqual(beforeCover);
      expect(source).toEqual(beforeSource);
      expect(new Uint8Array(await file.arrayBuffer())).toEqual(beforeSource);
      expect(file.name).toBe("REPORT.PDF");
      expect(file.type).toBe(mime);
    }
  );

  it.each([
    ["", "report"],
    ["", "report.pdf.exe"],
    ["", "report.png"],
    ["application/octet-stream", "report"],
    ["application/octet-stream", "report.pdf.exe"],
    ["application/octet-stream", "report.png"],
    ["application/x-pdf", "report"],
    ["application/x-pdf", "report.pdf.exe"],
    ["application/x-pdf", "report.png"],
  ])(
    "rejects PDF bytes with generic MIME %j without a .pdf suffix (%s)",
    async (mime, filename) => {
      await expect(
        appendInsuranceDirectDvReport(
          await pdf(["COVER"]),
          reportFile(await pdf(["DV FIRST", "DV FINAL"]), mime, filename)
        )
      ).rejects.toThrow(/PDF, PNG, JPEG or WEBP|corrupt|unreadable/);
    }
  );

  it("rejects PDF bytes declared as image/png even with a .pdf filename", async () => {
    const source = await pdf(["DV FIRST", "DV FINAL"]);
    const before = Uint8Array.from(source);
    const file = reportFile(source, "image/png", "report.pdf");
    await expect(
      appendInsuranceDirectDvReport(await pdf(["COVER"]), file)
    ).rejects.toThrow(/corrupt|unreadable/);
    expect(source).toEqual(before);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(before);
    expect(file.name).toBe("report.pdf");
    expect(file.type).toBe("image/png");
  });

  it.each(["image/png", "image/jpeg", "image/webp"])(
    "rejects corrupt %s without silently omitting the report",
    async mime => {
      await expect(
        appendInsuranceDirectDvReport(
          await pdf(["COVER"]),
          reportFile(new TextEncoder().encode("broken"), mime)
        )
      ).rejects.toThrow(/corrupt|unreadable/);
    }
  );

  it("accepts a PDF with absent MIME and a case-insensitive .pdf extension", async () => {
    expect(
      (
        await packetDoc(
          await pdf(["COVER"]),
          await pdf(["DV"]),
          "",
          "REPORT.PDF"
        )
      ).getPageCount()
    ).toBe(2);
  });

  it("converts WEBP with a browser decoder and canvas only, then releases bitmap/canvas", async () => {
    const source = new TextEncoder().encode("RIFFxxxxWEBPfixture");
    const before = Uint8Array.from(source);
    const bitmap = { width: 80, height: 40, close: vi.fn() };
    const drawImage = vi.fn();
    const png = new Blob([Uint8Array.from(bytes(PNG_80_40))], {
      type: "image/png",
    });
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ({ drawImage })),
      toBlob: vi.fn((callback: (blob: Blob) => void) => callback(png)),
    };
    const decode = vi.fn(async () => bitmap);
    vi.stubGlobal("createImageBitmap", decode);
    const createElement = vi.fn(() => canvas);
    vi.stubGlobal("document", { createElement });
    const result = await packetDoc(
      await pdf(["COVER"]),
      source,
      "image/webp",
      "report.webp"
    );
    expect(result.getPage(1).getSize()).toEqual({ width: 80, height: 40 });
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0);
    expect(createElement).toHaveBeenCalledWith("canvas");
    expect(canvas.toBlob).toHaveBeenCalledWith(
      expect.any(Function),
      "image/png"
    );
    expect(bitmap.close).toHaveBeenCalledOnce();
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
    expect(source).toEqual(before);
    expect(decode.mock.calls).toHaveLength(1);
  });

  it("releases WEBP bitmap/canvas even when PNG conversion fails", async () => {
    const bitmap = { width: 80, height: 40, close: vi.fn() };
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ({ drawImage: vi.fn() })),
      toBlob: vi.fn((callback: (blob: Blob | null) => void) => callback(null)),
    };
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => bitmap)
    );
    vi.stubGlobal("document", { createElement: vi.fn(() => canvas) });
    await expect(
      appendInsuranceDirectDvReport(
        await pdf(["COVER"]),
        reportFile(
          new TextEncoder().encode("RIFFxxxxWEBPfixture"),
          "image/webp"
        )
      )
    ).rejects.toThrow("could not be decoded");
    expect(bitmap.close).toHaveBeenCalledOnce();
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
  });

  it("fails clearly if WEBP browser decoding is unavailable or fails", async () => {
    const cover = await pdf(["COVER"]);
    const source = reportFile(
      new TextEncoder().encode("RIFFxxxxWEBPfixture"),
      "image/webp"
    );
    vi.stubGlobal("createImageBitmap", undefined);
    await expect(appendInsuranceDirectDvReport(cover, source)).rejects.toThrow(
      "WEBP conversion is unavailable"
    );
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockRejectedValue(new Error("decoder failed"))
    );
    vi.stubGlobal("document", {});
    await expect(appendInsuranceDirectDvReport(cover, source)).rejects.toThrow(
      "could not be decoded"
    );
  });
});
