import { EncryptedPDFError, PDFDocument } from "pdf-lib";
import { ESTIMATE_HEADER_MAX_OUTPUT_BYTES } from "@shared/estimateHeaderSwap";

async function loadOutput(bytes: Uint8Array, label: string): Promise<PDFDocument> {
  let document: PDFDocument;
  let pageCount: number;
  try {
    // Keep parser-owned bytes separate from caller-owned arrays and subarrays.
    document = await PDFDocument.load(Uint8Array.from(bytes), {
      updateMetadata: false,
      throwOnInvalidObject: true,
    });
    pageCount = document.getPageCount();
  } catch (error) {
    // pdf-lib's ES5 build may not preserve the EncryptedPDFError prototype.
    if (
      error instanceof EncryptedPDFError ||
      (error instanceof Error && /encrypted/i.test(error.message))
    ) {
      throw new Error(`${label} PDF is encrypted or password-protected.`);
    }
    throw new Error(`${label} PDF is malformed or unreadable.`);
  }
  if (pageCount === 0) {
    throw new Error(`${label} PDF contains no pages.`);
  }
  return document;
}

/** Combine already-validated Header Swap outputs without rewriting page content. */
export async function combineHeaderSwapPdfs(
  estimate: Uint8Array,
  imageReport: Uint8Array
): Promise<Uint8Array> {
  if (estimate.byteLength === 0 || imageReport.byteLength === 0) {
    throw new Error("Both Header Swap PDFs must be non-empty.");
  }
  if (
    estimate.byteLength + imageReport.byteLength >
    ESTIMATE_HEADER_MAX_OUTPUT_BYTES
  ) {
    throw new RangeError("Combined Header Swap PDF inputs exceed the 40 MiB limit.");
  }

  const estimateDocument = await loadOutput(estimate, "Estimate");
  const reportDocument = await loadOutput(imageReport, "Image report");
  const combined = await PDFDocument.create();
  for (const source of [estimateDocument, reportDocument]) {
    const pages = await combined.copyPages(source, source.getPageIndices());
    for (const page of pages) combined.addPage(page);
  }
  const expectedPages =
    estimateDocument.getPageCount() + reportDocument.getPageCount();
  if (combined.getPageCount() !== expectedPages) {
    throw new Error("Combined Header Swap PDF did not preserve every page.");
  }

  const output = await combined.save({ addDefaultPage: false });
  if (output.byteLength === 0) {
    throw new Error("Combined Header Swap PDF is empty.");
  }
  if (output.byteLength > ESTIMATE_HEADER_MAX_OUTPUT_BYTES) {
    throw new RangeError("Combined Header Swap PDF exceeds the 40 MiB limit.");
  }
  return output;
}
