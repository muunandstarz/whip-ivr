import { TRPCError } from "@trpc/server";
import { PDFDocument } from "pdf-lib";
import { validateAvowSignablePdf } from "./avowprintSeal";

type Part = { filename: string; bytes: Uint8Array; pages: number };
const bad = (message: string): never => { throw new TRPCError({ code: "BAD_REQUEST", message }); };
/** Unsigned static originals only. Never used for sent or completed PDF rewriting. */
export async function assembleWorkspacePacket(parts: Part[], cover?: { bytes: Uint8Array; pages: number }): Promise<{ bytes: Buffer; pages: number; suggestedFields: [] }> {
  if (parts.length > 20 || (!parts.length && !cover)) bad("Add a written cover or 1–20 PDFs before generating the document.");
  const all = [...(cover ? [{ ...cover, filename: "Written cover" }] : []), ...parts];
  let totalPages = 0, totalBytes = 0;
  // ALL original object graphs are admitted before any copyPages call can drop catalog objects.
  for (const part of all) {
    if (!part.bytes.length || part.bytes.length > 150 * 1024 * 1024) bad("A document source exceeds the 150 MB packet limit.");
    totalBytes += part.bytes.length;
    if (totalBytes > 150 * 1024 * 1024) bad("Combined document sources exceed 150 MB. Reduce attachment sizes.");
    try {
      const admitted = await validateAvowSignablePdf(part.bytes);
      if (admitted.pages !== part.pages) throw new Error("Page metadata does not match the PDF.");
      totalPages += admitted.pages;
    } catch { bad(`Source “${part.filename.slice(0, 160)}” is not a supported static unsigned PDF. Replace encrypted, active, signed, malformed or rotated sources with reviewed originals. No frozen version was replaced.`); }
    if (totalPages > 250) bad("The combined document exceeds 250 pages. Remove or shorten source documents; no pages were truncated.");
  }
  if (all.length === 1) return { bytes: Buffer.from(all[0].bytes), pages: totalPages, suggestedFields: [] };
  try {
    const output = await PDFDocument.create();
    output.setCreationDate(new Date(0)); output.setModificationDate(new Date(0));
    for (const part of all) {
      const source = await PDFDocument.load(part.bytes, { updateMetadata: false, throwOnInvalidObject: true });
      for (const page of await output.copyPages(source, source.getPageIndices())) output.addPage(page);
    }
    const bytes = Buffer.from(await output.save());
    if (bytes.length > 150 * 1024 * 1024) bad("The combined PDF exceeds 150 MB. No frozen version was replaced.");
    const admitted = await validateAvowSignablePdf(bytes);
    if (admitted.pages !== totalPages) bad("The combined document page count could not be verified.");
    return { bytes, pages: totalPages, suggestedFields: [] };
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    return bad("The document sources could not be combined. Replace them with reviewed static originals; no frozen version was replaced.");
  }
}
