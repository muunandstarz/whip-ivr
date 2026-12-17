import { PDFDocument } from "pdf-lib";
import { ESTIMATE_HEADER_MAX_OUTPUT_BYTES } from "@shared/estimateHeaderSwap";
import {
  PDF_HEADER_MAX_DOCUMENTS,
  PDF_HEADER_MAX_TOTAL_PAGES,
} from "@shared/pdfHeaderSwap";

/** Copy every page of already integrity-checked outputs, in the caller's reviewed order. */
export async function combinePdfHeaderSwapPdfs(
  inputs: readonly Uint8Array[]
): Promise<Uint8Array> {
  if (
    !inputs.length ||
    inputs.length > PDF_HEADER_MAX_DOCUMENTS ||
    inputs.some(bytes => !bytes.byteLength)
  )
    throw new Error("Choose 1–6 non-empty reviewed PDFs to combine.");
  if (
    inputs.reduce((sum, bytes) => sum + bytes.byteLength, 0) >
    ESTIMATE_HEADER_MAX_OUTPUT_BYTES
  )
    throw new Error("Combined reviewed PDF inputs exceed 40 MiB.");
  const combined = await PDFDocument.create();
  let expectedPages = 0;
  for (const bytes of inputs) {
    let source: PDFDocument;
    try {
      source = await PDFDocument.load(Uint8Array.from(bytes), {
        updateMetadata: false,
        throwOnInvalidObject: true,
      });
    } catch (error) {
      throw new Error(
        error instanceof Error && /encrypted/i.test(error.message)
          ? "A reviewed PDF is encrypted or password-protected."
          : "A reviewed PDF is malformed or unreadable."
      );
    }
    const count = source.getPageCount();
    if (!count) throw new Error("A reviewed PDF contains no pages.");
    expectedPages += count;
    if (expectedPages > PDF_HEADER_MAX_TOTAL_PAGES)
      throw new Error("Combined PDFs exceed 150 pages.");
    const pages = await combined.copyPages(source, source.getPageIndices());
    pages.forEach(page => combined.addPage(page));
  }
  if (combined.getPageCount() !== expectedPages)
    throw new Error("Combining did not preserve every reviewed page.");
  const bytes = await combined.save({ addDefaultPage: false });
  if (!bytes.byteLength || bytes.byteLength > ESTIMATE_HEADER_MAX_OUTPUT_BYTES)
    throw new Error("Combined PDF is empty or exceeds 40 MiB.");
  return bytes;
}
