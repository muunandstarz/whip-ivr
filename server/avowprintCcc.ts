import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { assertAvowActor, avowPrintService, type AvowContext } from "./avowprintService";
import { parseCccValuationText } from "./cccValuation";

export const avowCccInput = z.object({ id: z.string().uuid(), assetId: z.string().uuid() }).strict();
type SourceService = Pick<typeof avowPrintService, "get" | "authorize" | "artifact">;
export function createAvowCccReader(
  service: SourceService = avowPrintService,
  extractText: (bytes: Buffer) => Promise<string> = async bytes => {
    const { extractUploadedEstimateText } = await import("./routers/docgen");
    return extractUploadedEstimateText(bytes);
  },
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
    // Authorization and document/slot/selection checks always precede private bytes.
    await service.authorize(context, id);
    const artifact = await service.artifact(context, { id: assetId });
    if (artifact.mimeType !== "application/pdf" || artifact.sha256 !== source.sha256) {
      throw new TRPCError({ code: "CONFLICT", message: "The selected CCC source changed. Reload the file and try again." });
    }
    let fields;
    try {
      const text = await extractText(artifact.bytes);
      fields = parseCccValuationText(text);
      // Legacy parsing intentionally falls back to base value. The new prefill
      // must offer ACV only when the adjusted-value amount is actually explicit.
      if (fields && !/\bAdjusted\s+Vehicle\s+Value\s+\$?\s*([0-9,]+\.\d{2})/i.test(text)) fields.adjustedVehicleValue = "";
    }
    catch {
      // Never expose parser internals, storage keys, source bytes or signed URLs.
      throw new TRPCError({ code: "BAD_REQUEST", message: "Could not read text from this CCC PDF. Inputs are unchanged; try another selected text-based report or enter the values manually. Scanned PDFs are not OCR'd." });
    }
    if (!fields) throw new TRPCError({ code: "BAD_REQUEST", message: "No supported CCC valuation fields were found in the first 20 pages. Inputs are unchanged; review the source or enter the values manually. Scanned PDFs are not OCR'd." });
    // Fail closed if another save/upload changed the selection during extraction.
    const current = await service.get(context, { id });
    if (current.revision !== document.revision || !current.draft.attachments.ccc.includes(assetId)) {
      throw new TRPCError({ code: "CONFLICT", message: "The document or CCC selection changed while reading. Inputs are unchanged; retry with the current saved selection." });
    }
    // Parsed evidence only: no save, generated version, URL, key or file contents.
    return fields;
  };
}
export const readAvowCcc = createAvowCccReader();
