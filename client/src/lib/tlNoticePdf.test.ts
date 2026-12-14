import { describe, expect, it } from "vitest";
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
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  buildTlNoticeText,
  TL_NOTICE_STATES,
  validateTlNoticeDraft,
  type TlNoticeDraft,
} from "@shared/tlNoticeLetters";
import { appendTlNoticeAttachments, createTlNoticePdf } from "./tlNoticePdf";

// Tiny synthetic PNG only. No uploaded customer attachment or source PDF fixture
// is copied into the repository and no renderer/parser is mocked.
const logo =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEklEQVR4nGO8l23CAANMDEgAACSwAYETNb1oAAAAAElFTkSuQmCC";
const header = [
  "Whip Claims Management",
  "P.O. Box 10622 Rockville, MD 20849-0622",
  "(855) 906-5949 | claims@drivewhip.com",
];
const footer =
  "Whip Claims Management | PO BOX 10622 Rockville, MD 20850 | (855) 906-5949";
const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
const record = (state: TlNoticeDraft["state"] = "MD"): TlNoticeDraft => ({
  state,
  claimantType: "third-party",
  noticeDate: "2026-12-14",
  claimantName: "Jordan Example",
  mailingAddress: "123 Example Avenue\nApartment 4\nRockville, MD 20850",
  claimNumber: "SYNTHETIC-TL-000123",
  memberName: "Sample Member",
  dateOfLoss: "2026-12-01",
  vehicleYear: "2024",
  vehicleMake: "Toyota",
  vehicleModel: "Camry",
  vin: "4T1G11AK0RU000001",
  handlerName: "Morgan Sample",
  valuationIncluded: true,
  illinoisNoticeIncluded: false,
  appraisalDate: "2026-12-10",
  salvageValue: "1234.5",
  towingStorageCharges: "0",
});

function expectedBody(draft: TlNoticeDraft): string {
  return buildTlNoticeText(draft)
    .replace(/^Total Loss Notice\n[^\n]+\n\n/, "")
    .replace(header.join("\n") + "\n\n", "")
    .replace("\n\n" + footer, "");
}

async function inspect(bytes: Uint8Array) {
  expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe("%PDF-");
  const loaded = await PDFDocument.load(bytes);
  const task = getDocument({
    data: Uint8Array.from(bytes),
    useSystemFonts: true,
    isEvalSupported: false,
  });
  const native = await task.promise;
  try {
    const pages = [];
    for (let index = 1; index <= native.numPages; index++) {
      const page = await native.getPage(index);
      const content = await page.getTextContent();
      const items = content.items.filter(
        (item): item is Extract<typeof item, { str: string }> => "str" in item
      );
      pages.push({
        text: normalize(items.map(item => item.str).join(" ")),
        body: normalize(
          items
            .filter(
              item => item.transform[5] <= 674.1 && item.transform[5] >= 73.9
            )
            .map(item => item.str)
            .join(" ")
        ),
        items,
      });
    }
    return { loaded, pages };
  } finally {
    await task.destroy();
  }
}

function assertLetterGeometry(result: Awaited<ReturnType<typeof inspect>>) {
  expect(result.loaded.getPageCount()).toBeGreaterThanOrEqual(1);
  expect(result.loaded.getPageCount()).toBeLessThanOrEqual(5);
  result.loaded.getPages().forEach((page, index) => {
    expect(page.getSize()).toEqual({ width: 612, height: 792 });
    const rendered = result.pages[index];
    for (const line of header) expect(rendered.text).toContain(line);
    expect(rendered.text).toContain(footer);
    expect(rendered.text).not.toMatch(
      /HANDLER NOTES|REMOVE BEFORE SENDING|Whip Claims Management · Internal|COMAR|919\.80|62\.3\(|General Release|\[First-party claimants only\]|draft|signature|seal/i
    );
    for (const item of rendered.items) {
      expect(item.transform[4]).toBeGreaterThanOrEqual(47.8);
      expect(item.transform[4] + item.width).toBeLessThanOrEqual(564.2);
      expect(item.transform[5]).toBeGreaterThanOrEqual(33.8);
      expect(item.transform[5]).toBeLessThanOrEqual(744.2);
      if (
        item.str.trim() &&
        item.transform[5] <= 674.1 &&
        item.transform[5] >= 73.9
      ) {
        expect(item.height).toBeCloseTo(10, 1);
      }
    }
    const objects = page.node
      .Resources()!
      .lookup(PDFName.of("XObject"), PDFDict)
      .values();
    expect(
      objects.some(ref => {
        const image = result.loaded.context.lookup(ref);
        return (
          image instanceof PDFRawStream &&
          image.dict.get(PDFName.of("Subtype"))?.toString() === "/Image"
        );
      })
    ).toBe(true);
    expect(page.node.has(PDFName.of("Annots"))).toBe(false);
    expect(result.loaded.catalog.has(PDFName.of("OpenAction"))).toBe(false);
  });
}

async function pdf(
  markers: string[],
  sizes: [number, number][] = [[612, 792]]
) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  markers.forEach((marker, index) => {
    const page = doc.addPage(sizes[index % sizes.length]);
    page.drawText(marker, { x: 20, y: 35, size: 12, font });
    page.drawRectangle({ x: 3, y: 5, width: 10 + index, height: 12 });
  });
  return doc.save({ addDefaultPage: false });
}

function streams(page: PDFPage): string[] {
  const contents = page.node.Contents();
  const objects =
    contents instanceof PDFArray
      ? contents.asArray().map(ref => page.doc.context.lookup(ref))
      : [contents];
  return objects
    .filter((object): object is PDFRawStream => object instanceof PDFRawStream)
    .map(stream =>
      Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1")
    );
}

// Genuine password-encrypted one-page PDF, synthetic pypdf fixture.
const encrypted = Uint8Array.from(
  Buffer.from(
    "JVBERi0xLjMKJeLjz9MKMSAwIG9iago8PAovUHJvZHVjZXIgPGVjNGRmY2UzMjE+Cj4+CmVuZG9iagoyIDAgb2JqCjw8Ci9UeXBlIC9QYWdlcwovQ291bnQgMQovS2lkcyBbIDQgMCBSIF0KPj4KZW5kb2JqCjMgMCBvYmoKPDwKL1R5cGUgL0NhdGFsb2cKL1BhZ2VzIDIgMCBSCj4+CmVuZG9iago0IDAgb2JqCjw8Ci9UeXBlIC9QYWdlCi9SZXNvdXJjZXMgPDwKPj4KL01lZGlhQm94IFsgMC4wIDAuMCAyMDAgMzAwIF0KL1BhcmVudCAyIDAgUgo+PgplbmRvYmoKNSAwIG9iago8PAovViAyCi9SIDMKL0xlbmd0aCAxMjgKL1AgNDI5NDk2NzI5MgovRmlsdGVyIC9TdGFuZGFyZAovTyA8MGU1MjI5MjVhM2U0ZTg3NGMzY2ZhY2JlZjUxMWE3M2FjNGVjMmJkODY1ZGNkM2Q0NjI3NjE0OTE3YWJmZDdlND4KL1UgPGE3Y2JiNDEwZTUwY2E3YTZkNzRiN2ViMzBlZjZiMTQ5MjhiZjRlNWU0ZTc1OGE0MTY0MDA0ZTU2ZmZmYTAxMDg+Cj4+CmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMTUgMDAwMDAgbiAKMDAwMDAwMDA1OSAwMDAwMCBuIAowMDAwMDAwMTE4IDAwMDAwIG4gCjAwMDAwMDAwMTY3IDAwMDAwIG4gCjAwMDAwMDAwMjYxIDAwMDAwIG4gCnRyYWlsZXIKPDwKL1NpemUgNgovUm9vdCAzIDAgUgovSW5mbyAxIDAgUgovSUQgWyA8NjIzMTYzNjU2NjMwMzMzNjM0NjUzNzM1MzczNzYyNjYzMzM5MzYzMTY0NjU2NDYxMzkzNjM0MzQzOTY1NjEzMD4gPDYyMzE2MzY1NjYzMDMzNjYzNDY1MzczNTM3Mzc2MjY2MzMzOTM2MzE2NDY1NjQ2MTM5MzYzNDM0Mzk2NTYxMzA+IF0KL0VuY3J5cHQgNSAwIFIKPj4Kc3RhcnR4cmVmCjQ3NgolJUVPRgo=",
    "base64"
  )
);

function paddedPdf(source: Uint8Array, size: number): Uint8Array {
  const eof = Buffer.from(source).lastIndexOf("%%EOF");
  const output = new Uint8Array(size);
  output.fill(32);
  output.set(source.subarray(0, eof));
  output.set(source.subarray(eof), size - (source.length - eof));
  return output;
}

describe("createTlNoticePdf — native PDFs", () => {
  it.each(TL_NOTICE_STATES)(
    "renders the exact $code recipient letter without external headings or notes",
    async state => {
      const draft = record(state.code);
      const before = structuredClone(draft);
      expect(validateTlNoticeDraft(draft)).toEqual([]);
      const bytes = createTlNoticePdf(draft, logo);
      expect(bytes).toBeInstanceOf(Uint8Array);
      const result = await inspect(bytes);
      assertLetterGeometry(result);
      expect(normalize(result.pages.map(page => page.body).join(" "))).toBe(
        normalize(expectedBody(draft))
      );
      expect(result.pages.map(page => page.text).join(" ")).not.toContain(
        "Total Loss Notice"
      );
      expect(draft).toEqual(before);
    }
  );

  it("fits normal Maryland, Illinois first-party and Pennsylvania letters without truncation", async () => {
    for (const draft of [
      record("MD"),
      {
        ...record("IL"),
        claimantType: "first-party" as const,
        illinoisNoticeIncluded: true,
      },
      record("PA"),
    ]) {
      const result = await inspect(createTlNoticePdf(draft, logo));
      assertLetterGeometry(result);
      expect(result.loaded.getPageCount()).toBe(1);
      expect(result.pages[0].body).toContain(
        "Morgan Sample Claims Adjuster Whip Claims Management (855) 906-5949 | claims@drivewhip.com"
      );
    }
  });

  it.each([true, false])(
    "Maryland valuation included=%s retains or removes the exact notice block",
    async included => {
      const draft = { ...record(), valuationIncluded: included };
      const result = await inspect(createTlNoticePdf(draft, logo));
      const text = result.pages.map(page => page.body).join(" ");
      expect(
        text.includes(
          "We will respond to a written request within 7 business days."
        )
      ).toBe(included);
      expect(
        text.includes("A copy of the valuation of your vehicle is enclosed.")
      ).toBe(included);
      expect(normalize(text)).toBe(normalize(expectedBody(draft)));
      expect(text).toContain(
        "Nothing needs to be signed at this time. Settlement documents will follow separately."
      );
    }
  );

  it.each(["first-party", "third-party"] as const)(
    "Illinois %s prints only the applicable exact block",
    async claimantType => {
      const draft = {
        ...record("IL"),
        claimantType,
        illinoisNoticeIncluded: true,
      };
      const result = await inspect(createTlNoticePdf(draft, logo));
      const text = result.pages.map(page => page.body).join(" ");
      expect(
        text.includes(
          "The notice “Total Loss Automobile Claims” is enclosed. It explains your rights."
        )
      ).toBe(claimantType === "first-party");
      expect(text).not.toMatch(/First-party claimants only|Exhibit A|919\.80/);
      expect(normalize(text)).toBe(normalize(expectedBody(draft)));
    }
  );

  it.each(["0001234.5", "0.00", "12345678901234567890123456789.01"])(
    "Pennsylvania preserves every entered salvage cent (%s)",
    async salvageValue => {
      const draft = {
        ...record("PA"),
        salvageValue,
        towingStorageCharges: "none",
      };
      const result = await inspect(createTlNoticePdf(draft, logo));
      const text = result.pages.map(page => page.body).join(" ");
      expect(text).toContain("Appraisal Date 2026-12-10");
      expect(text).toContain(
        "and towing and storage charges are none. Pennsylvania law requires a certificate of salvage to be filed for a vehicle that is a total loss. The total loss evaluation report is enclosed."
      );
      expect(normalize(text)).toBe(normalize(expectedBody(draft)));
    }
  );

  it("flows legitimate long names and eight long address lines, repeating letterhead and retaining final details", async () => {
    const draft = {
      ...record(),
      claimantName: "Alexandria Example ".repeat(8).trim(),
      memberName: "Member Example ".repeat(10).trim(),
      handlerName: "Morgan Example ".repeat(10).trim(),
      mailingAddress: Array.from(
        { length: 8 },
        (_, index) =>
          `ADDRESSLINE${index + 1} ` + "Long street address ".repeat(5)
      )
        .join("\n")
        .trim(),
    };
    expect(validateTlNoticeDraft(draft)).toEqual([]);
    const result = await inspect(createTlNoticePdf(draft, logo));
    assertLetterGeometry(result);
    expect(result.loaded.getPageCount()).toBeGreaterThan(1);
    expect(normalize(result.pages.map(page => page.body).join(" "))).toBe(
      normalize(expectedBody(draft))
    );
    expect(result.pages.at(-1)!.body).toContain(
      "Claims Adjuster Whip Claims Management (855) 906-5949 | claims@drivewhip.com"
    );
  });

  it("supports WinAnsi names and source punctuation without corrupting extracted Unicode", async () => {
    const draft = {
      ...record(),
      claimantName: "José Müller – Renée O’Neil",
      memberName: "François Œuvre",
      handlerName: "Zoë Šimek",
    };
    const result = await inspect(createTlNoticePdf(draft, logo));
    expect(normalize(result.pages.map(page => page.body).join(" "))).toBe(
      normalize(expectedBody(draft))
    );
    assertLetterGeometry(result);
  });

  it.each(["李明", "Alex 😀", "Cafe\u0301"])(
    "rejects unsupported Unicode clearly rather than silently changing %s",
    claimantName => {
      expect(() =>
        createTlNoticePdf({ ...record(), claimantName }, logo)
      ).toThrow(/unsupported character \(U\+/);
    }
  );

  it.each([
    { state: "CA" },
    { claimantName: "" },
    { noticeDate: "2026-02-30" },
    { vin: "invalid" },
    { mailingAddress: "Line\n".repeat(9) },
    { claimantName: "A".repeat(161) },
    { mailingAddress: "A".repeat(100_001) },
    { state: "IL", claimantType: "first-party", illinoisNoticeIncluded: false },
    { state: "IL", claimantType: "" },
    { state: "PA", appraisalDate: "" },
    { state: "PA", salvageValue: "$1,234.50" },
    { state: "PA", valuationIncluded: false },
  ])(
    "rejects invalid/ineligible input before returning bytes (%j)",
    changes => {
      const draft = { ...record(), ...changes } as TlNoticeDraft;
      expect(validateTlNoticeDraft(draft).length).toBeGreaterThan(0);
      expect(() => createTlNoticePdf(draft, logo)).toThrow();
    }
  );

  it.each([
    "",
    "data:image/png;base64,broken",
    "https://example.invalid/logo.png",
  ])("requires a valid supplied logo (%s)", invalid => {
    expect(() => createTlNoticePdf(record(), invalid)).toThrow(/logo/i);
  });
});

describe("appendTlNoticeAttachments — real static PDFs", () => {
  it("copies the actual generated letter then every attachment page in order, preserving streams, geometry and original buffers", async () => {
    const letter = createTlNoticePdf(record("GA"), logo);
    const source = await PDFDocument.load(
      await pdf(
        ["ATTACHMENT FIRST", "ATTACHMENT SECOND"],
        [
          [300, 400],
          [900, 300],
        ]
      )
    );
    source.getPage(0).setCropBox(5, 10, 280, 380);
    source.getPage(1).setRotation(degrees(90));
    source.getPage(1).setTrimBox(5, 5, 890, 290);
    const first = await source.save();
    const second = await pdf(["FINAL ATTACHMENT"]);
    const originals = [letter, first, second].map(bytes =>
      Uint8Array.from(bytes)
    );
    const attachmentList = Object.freeze([first, second]);
    const output = await appendTlNoticeAttachments(letter, attachmentList);
    const result = await inspect(output);
    const letterDoc = await PDFDocument.load(letter);
    expect(result.loaded.getPageCount()).toBe(letterDoc.getPageCount() + 3);
    expect(result.pages.at(-3)!.text).toContain("ATTACHMENT FIRST");
    expect(result.pages.at(-2)!.text).toContain("ATTACHMENT SECOND");
    expect(result.pages.at(-1)!.text).toContain("FINAL ATTACHMENT");
    let offset = 0;
    for (const bytes of [letter, first, second]) {
      const original = await PDFDocument.load(bytes);
      for (const page of original.getPages()) {
        const appended = result.loaded.getPage(offset++);
        expect(streams(appended)).toEqual(streams(page));
        expect(appended.getMediaBox()).toEqual(page.getMediaBox());
        expect(appended.getCropBox()).toEqual(page.getCropBox());
        expect(appended.getTrimBox()).toEqual(page.getTrimBox());
        expect(appended.getRotation()).toEqual(page.getRotation());
      }
    }
    [letter, first, second].forEach((bytes, index) =>
      expect(bytes).toEqual(originals[index])
    );
    expect(output.buffer).not.toBe(letter.buffer);
    expect(output.buffer).not.toBe(first.buffer);
  });

  it("returns a fresh valid letter PDF even with no attachments", async () => {
    const letter = createTlNoticePdf(record(), logo);
    const output = await appendTlNoticeAttachments(letter, []);
    expect(output.buffer).not.toBe(letter.buffer);
    const result = await inspect(output);
    expect(result.pages.map(page => page.body).join(" ")).toBe(
      (await inspect(letter)).pages.map(page => page.body).join(" ")
    );
  });

  it("keeps passive visible annotation appearance without importing catalog metadata", async () => {
    const source = await PDFDocument.load(await pdf(["STATIC REPORT"]));
    const context = source.context;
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
        Contents: PDFString.of("Visible report note"),
        AP: { N: appearance },
        P: source.getPage(0).ref,
      })
    );
    source.getPage(0).node.set(PDFName.of("Annots"), context.obj([annotation]));
    source.setTitle("SOURCE METADATA NOT COPIED");
    const result = await PDFDocument.load(
      await appendTlNoticeAttachments(await pdf(["LETTER"]), [
        await source.save(),
      ])
    );
    const copied = result.getPage(1).node.Annots()!.lookup(0, PDFDict);
    expect(copied.lookup(PDFName.of("Contents"), PDFString).decodeText()).toBe(
      "Visible report note"
    );
    const copiedAppearance = copied
      .lookup(PDFName.of("AP"), PDFDict)
      .lookup(PDFName.of("N"));
    expect(copiedAppearance).toBeInstanceOf(PDFRawStream);
    expect((copiedAppearance as PDFRawStream).getContentsString()).toBe(
      "q 1 0 0 rg 0 0 80 20 re f Q"
    );
    expect(result.getTitle()).toBe("Total loss notice");
  });

  it.each([
    "hidden layer",
    "orphan layer",
    "output intent",
    "reference XObject",
    "external stream",
  ])(
    "rejects unsupported %s appearance dependencies without changing originals",
    async kind => {
      const source = await PDFDocument.load(
        await pdf(["DEPENDENT APPEARANCE"])
      );
      const context = source.context;
      if (kind === "hidden layer" || kind === "orphan layer") {
        const layer = context.register(
          context.obj({
            Type: "OCG",
            Name: PDFString.of("Synthetic hidden layer"),
          })
        );
        if (kind === "hidden layer") {
          source.catalog.set(
            PDFName.of("OCProperties"),
            context.obj({ OCGs: [layer], D: { BaseState: "ON", OFF: [layer] } })
          );
          source
            .getPage(0)
            .node.Resources()!
            .set(PDFName.of("Properties"), context.obj({ HiddenLayer: layer }));
        }
      }
      if (kind === "output intent") {
        const profile = context.register(
          context.stream("synthetic profile", { N: 3 })
        );
        const intent = context.register(
          context.obj({
            Type: "OutputIntent",
            S: "GTS_PDFA1",
            OutputConditionIdentifier: PDFString.of("Synthetic profile"),
            DestOutputProfile: profile,
          })
        );
        source.catalog.set(PDFName.of("OutputIntents"), context.obj([intent]));
      }
      if (kind === "reference XObject") {
        context.register(
          context.stream("", {
            Type: "XObject",
            Subtype: "Form",
            BBox: [0, 0, 100, 100],
            Ref: { F: PDFString.of("external.pdf"), Page: 0 },
          })
        );
      }
      if (kind === "external stream") {
        context.register(
          context.stream("", { F: PDFString.of("external-content.bin") })
        );
      }
      const input = await source.save();
      const before = Uint8Array.from(input);
      const letter = await pdf(["LETTER"]);
      await expect(appendTlNoticeAttachments(letter, [input])).rejects.toThrow(
        /appearance/
      );
      await expect(appendTlNoticeAttachments(input, [])).rejects.toThrow(
        /appearance/
      );
      expect(input).toEqual(before);
    }
  );

  it.each(["JavaScript", "Launch", "URI"])(
    "rejects actual %s action objects and preserves source bytes",
    async actionType => {
      const source = await PDFDocument.load(await pdf(["ACTIVE REPORT"]));
      const action = source.context.register(
        source.context.obj({
          Type: "Action",
          S: actionType,
          JS: PDFString.of("alert('synthetic')"),
          F: PDFString.of("synthetic.exe"),
        })
      );
      source.catalog.set(PDFName.of("OpenAction"), action);
      const input = await source.save();
      const before = Uint8Array.from(input);
      await expect(
        appendTlNoticeAttachments(await pdf(["LETTER"]), [input])
      ).rejects.toThrow(/active content/);
      expect(input).toEqual(before);
    }
  );

  it.each(["embedded", "signed", "form", "orphan action"])(
    "rejects %s source instead of unsafe stripping or invalidating it",
    async kind => {
      const source = await PDFDocument.load(await pdf(["REPORT"]));
      if (kind === "embedded")
        await source.attach(new Uint8Array([1, 2, 3]), "synthetic.bin");
      if (kind === "signed")
        source.context.register(
          source.context.obj({
            Type: "Sig",
            ByteRange: [0, 1, 2, 3],
            Contents: PDFString.of("synthetic signature"),
          })
        );
      if (kind === "form")
        source
          .getForm()
          .createTextField("synthetic-field")
          .addToPage(source.getPage(0));
      if (kind === "orphan action")
        source.context.register(
          source.context.obj({ S: "Launch", F: PDFString.of("synthetic.exe") })
        );
      const input = await source.save();
      await expect(
        appendTlNoticeAttachments(await pdf(["LETTER"]), [input])
      ).rejects.toThrow(/active content/);
    }
  );

  it("rejects a genuine encrypted attachment and letter", async () => {
    await expect(PDFDocument.load(encrypted)).rejects.toThrow(/encrypted/i);
    const letter = await pdf(["LETTER"]);
    await expect(
      appendTlNoticeAttachments(letter, [encrypted])
    ).rejects.toThrow(/encrypted|password-protected/i);
    await expect(appendTlNoticeAttachments(encrypted, [])).rejects.toThrow(
      /encrypted|password-protected/i
    );
  });

  it.each([
    new Uint8Array(),
    new TextEncoder().encode("not a PDF"),
    new TextEncoder().encode("%PDF-1.7\ncorrupt\n%%EOF"),
  ])("rejects empty/malformed attachment or letter (%j)", async input => {
    await expect(
      appendTlNoticeAttachments(await pdf(["LETTER"]), [input])
    ).rejects.toThrow(/empty|corrupt|unreadable/);
    await expect(appendTlNoticeAttachments(input, [])).rejects.toThrow(
      /empty|corrupt|unreadable/
    );
  });

  it("rejects a recovered truncated PDF, zero-page PDF and malformed page geometry", async () => {
    const letter = await pdf(["LETTER"]);
    const source = await pdf(["REPORT"]);
    await expect(
      appendTlNoticeAttachments(letter, [
        source.subarray(0, Buffer.from(source).lastIndexOf("%%EOF")),
      ])
    ).rejects.toThrow(/corrupt|incomplete/);
    await expect(
      appendTlNoticeAttachments(letter, [
        await (await PDFDocument.create()).save({ addDefaultPage: false }),
      ])
    ).rejects.toThrow(/no pages/);
    const bad = await PDFDocument.load(source);
    bad
      .getPage(0)
      .node.set(PDFName.of("MediaBox"), bad.context.obj([0, 0, 0, 400]));
    await expect(
      appendTlNoticeAttachments(letter, [await bad.save()])
    ).rejects.toThrow(/invalid page geometry/);
  });

  it("accepts exactly 250 combined pages in order and rejects 251 without truncating", async () => {
    const letter = await pdf(["LETTER"]);
    const source = await pdf(
      Array.from({ length: 249 }, (_, index) => `REPORT PAGE ${index + 1}`)
    );
    const result = await PDFDocument.load(
      await appendTlNoticeAttachments(letter, [source])
    );
    expect(result.getPageCount()).toBe(250);
    expect(streams(result.getPage(249)).join(" ")).toContain(
      Buffer.from("REPORT PAGE 249").toString("hex").toUpperCase()
    );
    await expect(
      appendTlNoticeAttachments(letter, [source, await pdf(["EXCESS PAGE"])])
    ).rejects.toThrow(/250-page/);
    await expect(
      appendTlNoticeAttachments(letter, [
        await pdf(Array.from({ length: 251 }, () => "EXCESS")),
      ])
    ).rejects.toThrow(/250-page/);
  });

  it("accepts five letter pages and rejects six", async () => {
    expect(
      (
        await PDFDocument.load(
          await appendTlNoticeAttachments(
            await pdf(Array.from({ length: 5 }, () => "LETTER")),
            []
          )
        )
      ).getPageCount()
    ).toBe(5);
    await expect(
      appendTlNoticeAttachments(
        await pdf(Array.from({ length: 6 }, () => "LETTER")),
        []
      )
    ).rejects.toThrow(/five-page/);
  });

  it("accepts exactly 20 MiB per PDF and 50 MiB total; rejects each excess before parsing", async () => {
    const source = await pdf(["BOUNDARY REPORT"]);
    const letter = paddedPdf(await pdf(["LETTER"]), 10 * 1024 * 1024);
    const first = paddedPdf(source, 20 * 1024 * 1024);
    const second = paddedPdf(source, 20 * 1024 * 1024);
    expect(
      (
        await PDFDocument.load(
          await appendTlNoticeAttachments(letter, [first, second])
        )
      ).getPageCount()
    ).toBe(3);
    await expect(
      appendTlNoticeAttachments(await pdf(["LETTER"]), [
        new Uint8Array(20 * 1024 * 1024 + 1),
      ])
    ).rejects.toThrow(/20 MiB/);
    await expect(
      appendTlNoticeAttachments(letter, [first, second, new Uint8Array([1])])
    ).rejects.toThrow(/50 MiB/);
    expect(first.subarray(0, 5)).toEqual(source.subarray(0, 5));
  }, 30_000);
});
