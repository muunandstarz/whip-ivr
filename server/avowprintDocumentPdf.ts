import {
  PDFArray, PDFDict, PDFDocument, PDFName, PDFNull, PDFNumber, PDFStream, degrees,
} from "pdf-lib";
import {
  assertAvowTLSourcePdf, isAvowInvisibleNavigationAppearance, prepareAvowTLStaticPdf, validateAvowSignablePdf,
} from "./avowprintSeal";
import { inspectAvowPdfStructure } from "./avowprintPdfStructure";

export type AvowDocumentPdfPlan = {
  pages: number;
  removedLinks: number;
  prepare: () => Promise<Buffer>;
};

function assertPageCopyCatalog(source: PDFDocument) {
  const structure = inspectAvowPdfStructure(source);
  const catalogKeys = new Set([
    "Type", "Pages", "AcroForm", "Names", "Dests", "Outlines", "OpenAction",
    "Lang", "Metadata", "PageLabels", "ViewerPreferences", "PageLayout", "PageMode", "Version",
    ...(structure.present ? ["StructTreeRoot", "MarkInfo"] : []),
  ]);
  if (source.isEncrypted || source.getPageCount() < 1 || source.getPageCount() > 250 ||
      source.catalog.entries().some(([key]) => !catalogKeys.has(key.decodeText())) ||
      source.catalog.lookup(PDFName.of("Type"), PDFName).decodeText() !== "Catalog")
    throw new Error("Unsupported document catalog appearance dependency.");
}

/** Inspect ALL original graphs and appearance readiness before a packet copies
 * any pages. A new signing preview is prepared internally; retained uploads,
 * existing signatures/history and the strict signing validator never change.
 */
export async function inspectAvowDocumentPdf(bytes: Uint8Array, options: { willCopyPages?: boolean } = {}): Promise<AvowDocumentPdfPlan> {
  let originalFailure: unknown;
  try {
    const admitted = await validateAvowSignablePdf(bytes);
    const original = Buffer.from(bytes);
    // Strict validity alone does not guarantee that a fresh catalog/page-only
    // packet copy preserves layers, color profiles or structure dependencies.
    // A single exact-byte result retains its original catalog unchanged.
    const source = await PDFDocument.load(original, { updateMetadata: false, throwOnInvalidObject: true });
    const structure = inspectAvowPdfStructure(source);
    if (options.willCopyPages) {
      assertPageCopyCatalog(source);
      // A merged page-only packet cannot preserve source-specific parent trees.
      // Route safe tagged sources through the temporary static-copy preparation.
      if (structure.present) throw new Error("Prepare nonvisual accessibility structure for a fresh static packet.");
    }
    return { pages: admitted.pages, removedLinks: 0, prepare: async () => Buffer.from(original) };
  } catch (error) { originalFailure = error; }

  try {
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 150 * 1024 * 1024)
      throw originalFailure;
    const original = Buffer.from(bytes);
    // Full original-object scan includes orphan/shared actions, encrypted files,
    // signatures, XFA, embedded files and unsafe action chains. No page copying.
    await assertAvowTLSourcePdf(original, "Document source");
    const source = await PDFDocument.load(original, { updateMetadata: false, throwOnInvalidObject: true });
    const raw = (dict: PDFDict, key: string) => dict.get(PDFName.of(key), true);
    // Layer visibility/color-profile dependencies need a renderer that preserves
    // them, not a page-only copy that silently changes their visible appearance.
    assertPageCopyCatalog(source);
    const structure = inspectAvowPdfStructure(source);
    if (raw(source.catalog, "AcroForm") !== undefined) {
      const form = source.catalog.lookup(PDFName.of("AcroForm"), PDFDict);
      form.lookup(PDFName.of("Fields"), PDFArray);
    }
    const annotationKeys = new Set([
      "Type", "Subtype", "A", "Dest", "Border", "BS", "Rect", "P", "F", "H", "C", "NM",
      "AP", "AS", "T", "Contents", "M", "CA", "BM", "Ff", "FT", "V", "DV", "DA", "Q",
      "Parent", "Kids", "MK", "Opt", "MaxLen", "TI", "I", "TU", "TM", "StructParent",
      "QuadPoints", "Vertices", "InkList", "L", "LE", "IC", "RD", "IT", "CL", "RC", "DS",
    ]);
    let removedLinks = 0, annotationCount = 0;
    for (const page of source.getPages()) {
      // Raw null/invalid inherited rotations must not be mistaken for zero.
      let parent: PDFDict | undefined = page.node;
      const seen = new Set<PDFDict>();
      while (parent) {
        if (seen.has(parent) || seen.size >= 512) throw originalFailure;
        seen.add(parent);
        if (raw(parent, "Rotate") !== undefined) {
          const angle = parent.lookup(PDFName.of("Rotate"), PDFNumber).asNumber();
          if (!Number.isFinite(angle) || angle % 90 !== 0) throw originalFailure;
          break;
        }
        parent = raw(parent, "Parent") === undefined ? undefined : parent.lookup(PDFName.of("Parent"), PDFDict);
      }
      const annotations = raw(page.node, "Annots") === undefined ? undefined : page.node.lookup(PDFName.of("Annots"), PDFArray);
      for (const entry of annotations?.asArray() ?? []) {
        if (++annotationCount > 2000) throw originalFailure;
        const annotation = source.context.lookup(entry, PDFDict);
        if (annotation.entries().some(([key]) => !annotationKeys.has(key.decodeText()))) throw originalFailure;
        for (const key of ["Type", "Subtype", "A", "Dest", "AP", "AS", "Border", "BS", "F", "Rect", "CA", "BM"])
          if (raw(annotation, key) === PDFNull) throw originalFailure;
        const subtype = annotation.lookup(PDFName.of("Subtype"), PDFName).decodeText();
        const rect = annotation.lookup(PDFName.of("Rect"), PDFArray).asArray()
          .map(value => source.context.lookup(value, PDFNumber).asNumber());
        if (rect.length !== 4 || !rect.every(Number.isFinite) || rect[2] <= rect[0] || rect[3] <= rect[1]) throw originalFailure;
        const flags = raw(annotation, "F") === undefined ? 0 : annotation.lookup(PDFName.of("F"), PDFNumber).asNumber();
        if (!Number.isSafeInteger(flags) || flags < 0 || flags > 0xffffffff || flags & (1 | 2 | 32)) throw originalFailure;
        const appearance = raw(annotation, "AP") === undefined ? undefined : annotation.lookup(PDFName.of("AP"), PDFDict);
        let normal = appearance?.lookup(PDFName.of("N"));
        if (normal instanceof PDFDict) {
          const state = annotation.lookup(PDFName.of("AS"), PDFName);
          normal = normal.lookup(state);
        }
        if (normal instanceof PDFStream) {
          const opacity = raw(annotation, "CA") === undefined ? 1 : annotation.lookup(PDFName.of("CA"), PDFNumber).asNumber();
          if (opacity !== 1 || raw(annotation, "BM") !== undefined || flags & (8 | 16) ||
              normal.dict.lookup(PDFName.of("Subtype"), PDFName).decodeText() !== "Form") throw originalFailure;
          // Full original graph admission above remains mandatory. Only its
          // shared proven zero-ink Link appearance may bypass collapsed geometry.
          if (subtype === "Link" && isAvowInvisibleNavigationAppearance(source, annotation)) { removedLinks++; continue; }
          const box = normal.dict.lookup(PDFName.of("BBox"), PDFArray).asArray().map(value => source.context.lookup(value, PDFNumber).asNumber());
          const matrix = raw(normal.dict, "Matrix") === undefined ? [1, 0, 0, 1, 0, 0] :
            normal.dict.lookup(PDFName.of("Matrix"), PDFArray).asArray().map(value => source.context.lookup(value, PDFNumber).asNumber());
          if (box.length !== 4 || matrix.length !== 6 || ![...box, ...matrix].every(Number.isFinite)) throw originalFailure;
          const [a, b, c, d, e, f] = matrix;
          const corners = [[box[0], box[1]], [box[0], box[3]], [box[2], box[1]], [box[2], box[3]]].map(([x, y]) => [a*x+c*y+e, b*x+d*y+f]);
          if (a*d-b*c === 0 || Math.max(...corners.map(p => p[0])) <= Math.min(...corners.map(p => p[0])) ||
              Math.max(...corners.map(p => p[1])) <= Math.min(...corners.map(p => p[1]))) throw originalFailure;
        } else {
          const border = raw(annotation, "Border") === undefined ? undefined : annotation.lookup(PDFName.of("Border"), PDFArray);
          const style = raw(annotation, "BS") === undefined ? undefined : annotation.lookup(PDFName.of("BS"), PDFDict);
          const width = style?.lookupMaybe(PDFName.of("W"), PDFNumber)?.asNumber() ??
            (border && border.size() >= 3 ? border.lookup(2, PDFNumber).asNumber() : 1);
          if (subtype !== "Link" || appearance || width !== 0) throw originalFailure;
          if (border && (border.size() !== 3 || border.asArray().some(value => source.context.lookup(value, PDFNumber).asNumber() !== 0))) throw originalFailure;
        }
        if (subtype === "Link") removedLinks++;
      }
    }
    return {
      pages: source.getPageCount(), removedLinks,
      prepare: async () => {
        // Uses existing vector appearance/rotation preparation only AFTER every
        // selected source's original graph and appearance readiness are admitted.
        let input = original;
        if (source.getPages().some(page => page.getRotation().angle !== 0 && page.getRotation().angle % 360 === 0)) {
          const copy = await PDFDocument.load(original, { updateMetadata: false, throwOnInvalidObject: true });
          for (const page of copy.getPages())
            if (page.getRotation().angle % 360 === 0) page.setRotation(degrees(0));
          input = Buffer.from(await copy.save({ updateFieldAppearances: false }));
        }
        let prepared = await prepareAvowTLStaticPdf(input, "Document source");
        if (structure.present) {
          // The vector page copy intentionally normalizes nonvisual tag metadata
          // only in this new review PDF. Original bytes/tree remain untouched.
          // Remove stale parent-tree indexes/tab order, not marked page content.
          const review = await PDFDocument.load(prepared, { updateMetadata: false, throwOnInvalidObject: true });
          for (const page of review.getPages()) {
            page.node.delete(PDFName.of("StructParents"));
            if (page.node.get(PDFName.of("Tabs"))?.toString() === "/S") page.node.delete(PDFName.of("Tabs"));
          }
          prepared = Buffer.from(await review.save({ updateFieldAppearances: false }));
        }
        const admitted = await validateAvowSignablePdf(prepared);
        if (admitted.pages !== source.getPageCount()) throw originalFailure;
        return prepared;
      },
    };
  } catch { throw originalFailure; }
}

/** Separate prepared bytes, never an in-place edit of an outside party's PDF. */
export async function prepareAvowDocumentPdf(bytes: Uint8Array): Promise<{ bytes: Buffer; pages: number; removedLinks: number }> {
  const plan = await inspectAvowDocumentPdf(bytes);
  return { bytes: await plan.prepare(), pages: plan.pages, removedLinks: plan.removedLinks };
}
