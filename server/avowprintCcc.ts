import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { PDFDocument } from "pdf-lib";
import { assertAvowActor, avowPrintService, MAX_FILE_BYTES, MAX_PAGES, type AvowContext } from "./avowprintService";
import { CCC_MAX_TEXT_CHARS, parseAvowCccText, type CccExtractedText } from "./avowprintCccParser";

export const avowCccInput = z.object({ id: z.string().uuid(), assetId: z.string().uuid() }).strict();
type SourceService = Pick<typeof avowPrintService, "get" | "authorize" | "artifact">;
/** Avow-only: all admitted pages, never the shared estimate extractor's 20-page/100k truncation. */
export async function extractAvowCccText(bytes: Buffer): Promise<CccExtractedText> {
  if (!bytes.length || bytes.length > MAX_FILE_BYTES) throw new Error("CCC byte bound");
  const document = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
  const totalPages = document.getPageCount();
  if (document.isEncrypted || totalPages < 1 || totalPages > MAX_PAGES) throw new Error("CCC page bound");
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: bytes });
  try {
    const pages: CccExtractedText["pages"] = []; let characters = 0;
    for (let page = 1; page <= totalPages; page++) {
      const parsed = await parser.getText({ partial: [page], pageJoiner: "" });
      if (parsed.total !== totalPages || parsed.pages.length !== 1 || parsed.pages[0].num !== page) throw new Error("CCC page coverage");
      const text = parsed.pages[0].text ?? "";
      characters += text.length;
      if (characters > CCC_MAX_TEXT_CHARS) throw new Error("CCC text bound");
      pages.push({ page, text });
    }
    return { pages, totalPages };
  } finally { await parser.destroy().catch(() => undefined); }
}
export function createAvowCccReader(
  service: SourceService = avowPrintService,
  extractText: (bytes: Buffer) => Promise<string | CccExtractedText> = extractAvowCccText,
) {
  return async (context: AvowContext, input: z.infer<typeof avowCccInput>) => {
    assertAvowActor(context);
    const { id, assetId } = avowCccInput.parse(input);
    // get is owner/native-admin authorized and returns only this document's DTOs.
    const document = await service.get(context, { id });
    const source = document.assets.find(asset => asset.id === assetId);
    if (document.kind !== "total_loss" || !document.draft.tl || !source ||
        source.slot !== "ccc" || source.mimeType !== "application/pdf" ||
        !document.draft.attachments.ccc.includes(assetId)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Choose a retained PDF currently selected in this total-loss file's CCC slot. Save any changed selection before reading." });
    }
    if (source.size < 1 || source.size > MAX_FILE_BYTES || source.pages < 1 || source.pages > MAX_PAGES) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "CCC reports must fit the admitted 50 MB and 250-page limits. Inputs are unchanged." });
    }
    // Authorization and document/slot/selection checks always precede private bytes.
    await service.authorize(context, id);
    const artifact = await service.artifact(context, { id: assetId });
    if (artifact.mimeType !== "application/pdf" || artifact.sha256 !== source.sha256 || artifact.bytes.length !== source.size) {
      throw new TRPCError({ code: "CONFLICT", message: "The selected CCC source changed. Reload the file and try again." });
    }
    let fields;
    try {
      const text = await extractText(artifact.bytes);
      if (typeof text !== "string" && (text.totalPages !== source.pages || text.pages.length !== source.pages)) throw new Error("CCC coverage changed");
      fields = parseAvowCccText(text);
    }
    catch {
      // Never expose parser internals, storage keys, source bytes or signed URLs.
      throw new TRPCError({ code: "BAD_REQUEST", message: "Could not read all text safely from this CCC PDF within the 50 MB, 250-page and 5-million-character limits. Inputs are unchanged; try another selected text-based report or enter the values manually. Scanned PDFs are not OCR'd." });
    }
    if (!fields) throw new TRPCError({ code: "BAD_REQUEST", message: "No supported CCC valuation fields were found across the report's admitted pages. Inputs are unchanged; review the source or enter the values manually. Scanned PDFs are not OCR'd." });
    // Fail closed if another save/upload changed the selection during extraction.
    const current = await service.get(context, { id });
    const currentSource = current.assets.find(asset => asset.id === assetId);
    if (current.revision !== document.revision || !current.draft.attachments.ccc.includes(assetId) || currentSource?.sha256 !== source.sha256) {
      throw new TRPCError({ code: "CONFLICT", message: "The document or CCC selection changed while reading. Inputs are unchanged; retry with the current saved selection." });
    }
    // Parsed evidence only: no save, generated version, URL, key or file contents.
    return fields;
  };
}
export const readAvowCcc = createAvowCccReader();
