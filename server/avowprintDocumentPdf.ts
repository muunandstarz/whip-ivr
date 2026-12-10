import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFString,
} from "pdf-lib";
import {
  assertAvowTLSourcePdf,
  prepareAvowTLStaticPdf,
  validateAvowSignablePdf,
} from "./avowprintSeal";

export type AvowDocumentPdfPlan = {
  pages: number;
  removedLinks: number;
  prepare: () => Promise<Buffer>;
};

/** Read-only whole-input admission. A packet admits ALL original graphs before
 * invoking any returned preparation/copy operation. No retained source, sent or
 * completed artifact, signing field or native seal validator is changed.
 */
export async function inspectAvowDocumentPdf(bytes: Uint8Array): Promise<AvowDocumentPdfPlan> {
  let originalFailure: unknown;
  try {
    const admitted = await validateAvowSignablePdf(bytes);
    const original = Buffer.from(bytes);
    return { pages: admitted.pages, removedLinks: 0, prepare: async () => Buffer.from(original) };
  } catch (error) {
    originalFailure = error;
  }

  try {
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 150 * 1024 * 1024)
      throw originalFailure;
    const original = Buffer.from(bytes);
    const source = await PDFDocument.load(original, {
      updateMetadata: false,
      throwOnInvalidObject: true,
    });
    // A fresh catalog must not discard layer visibility, color profiles,
    // tagging, opening actions or other catalog-dependent presentation.
    if (source.isEncrypted || source.getPageCount() < 1 || source.getPageCount() > 250 ||
        source.catalog.entries().some(([key]) => !["Type", "Pages"].includes(key.decodeText())) ||
        source.catalog.lookup(PDFName.of("Type"), PDFName).decodeText() !== "Catalog")
      throw originalFailure;
    let removedLinks = 0;
    const allowedKeys = new Set([
      "Type", "Subtype", "A", "Border", "Rect", "P", "F", "H", "C", "NM",
    ]);
    const raw = (dict: PDFDict, key: string) => dict.get(PDFName.of(key), true);
    for (const page of source.getPages()) {
      if (page.getRotation().angle !== 0) throw originalFailure;
      // Null/invalid inherited rotation must not be mistaken for default zero.
      let parent: PDFDict | undefined = page.node;
      const seen = new Set<PDFDict>();
      while (parent) {
        if (seen.has(parent) || seen.size >= 512) throw originalFailure;
        seen.add(parent);
        if (raw(parent, "Rotate") !== undefined) {
          if (parent.lookup(PDFName.of("Rotate"), PDFNumber).asNumber() !== 0) throw originalFailure;
          break;
        }
        parent = raw(parent, "Parent") === undefined ? undefined : parent.lookup(PDFName.of("Parent"), PDFDict);
      }
      const annotations = raw(page.node, "Annots") === undefined
        ? undefined : page.node.lookup(PDFName.of("Annots"), PDFArray);
      for (const entry of annotations?.asArray() ?? []) {
        const annotation = source.context.lookup(entry, PDFDict);
        // AP/BS/AA/Dest/optional-content/rendering keys, including explicit null,
        // are deliberately not eligible for this link-only transformation.
        if (annotation.entries().some(([key]) => !allowedKeys.has(key.decodeText())) ||
            annotation.lookup(PDFName.of("Subtype"), PDFName).decodeText() !== "Link")
          throw originalFailure;
        const action = annotation.lookup(PDFName.of("A"), PDFDict);
        if (action.entries().some(([key]) => !["Type", "S", "URI", "IsMap"].includes(key.decodeText())) ||
            action.lookup(PDFName.of("S"), PDFName).decodeText() !== "URI" ||
            (raw(action, "Type") !== undefined && action.lookup(PDFName.of("Type"), PDFName).decodeText() !== "Action"))
          throw originalFailure;
        const uri = action.lookup(PDFName.of("URI"));
        if (!(uri instanceof PDFString || uri instanceof PDFHexString)) throw originalFailure;
        if (raw(action, "IsMap") !== undefined) action.lookup(PDFName.of("IsMap"), PDFBool);
        const border = annotation.lookup(PDFName.of("Border"), PDFArray);
        if (border.size() !== 3 || border.asArray().some(value => source.context.lookup(value, PDFNumber).asNumber() !== 0))
          throw originalFailure;
        const rect = annotation.lookup(PDFName.of("Rect"), PDFArray).asArray()
          .map(value => source.context.lookup(value, PDFNumber).asNumber());
        if (rect.length !== 4 || !rect.every(Number.isFinite) || rect[2] <= rect[0] || rect[3] <= rect[1])
          throw originalFailure;
        const flags = raw(annotation, "F") === undefined ? 0 : annotation.lookup(PDFName.of("F"), PDFNumber).asNumber();
        const allowedFlags = 4 | 8 | 16 | 64 | 128 | 512;
        if (!Number.isSafeInteger(flags) || flags < 0 || flags > 0xffffffff || (flags & ~allowedFlags) !== 0)
          throw originalFailure;
        removedLinks++;
        if (removedLinks > 2000) throw originalFailure;
      }
    }
    if (!removedLinks) throw originalFailure;
    // All parsed objects including orphans/signatures/shared unsafe action edges
    // are checked against ORIGINAL bytes. This operation never copies pages.
    await assertAvowTLSourcePdf(original, "Document source");
    const pages = source.getPageCount();
    return {
      pages,
      removedLinks,
      prepare: async () => {
        // URI data is never fetched, opened, logged or evaluated. Only already
        // admitted borderless overlays are removed; page ink stays vector/text.
        const prepared = await prepareAvowTLStaticPdf(original, "Document source");
        const admitted = await validateAvowSignablePdf(prepared);
        if (admitted.pages !== pages) throw originalFailure;
        return prepared;
      },
    };
  } catch {
    throw originalFailure;
  }
}

/** Convenience for a separate reviewed static copy, never an in-place edit. */
export async function prepareAvowDocumentPdf(bytes: Uint8Array): Promise<{ bytes: Buffer; pages: number; removedLinks: number }> {
  const plan = await inspectAvowDocumentPdf(bytes);
  return { bytes: await plan.prepare(), pages: plan.pages, removedLinks: plan.removedLinks };
}
