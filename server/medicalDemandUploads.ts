import { extractPipBillLinesFromUpload } from "./pipBillExtraction";
import { medicalEvidencePacketSchema, mergeMedicalEvidencePackets } from "../shared/medicalEvidence";

type Upload = { buffer: Buffer; originalname: string; mimetype: string; size: number };
type Extractor = typeof extractPipBillLinesFromUpload;

/** The caller authenticates first. Raw bytes remain request-local, never storage/history. */
export async function aggregateMedicalDemandUploads(
  files: Upload[],
  state: Parameters<Extractor>[0]["state"],
  extract: Extractor = extractPipBillLinesFromUpload,
) {
  if (!files.length || files.length > 6) throw new Error("Add between one and six demand source files.");
  if (files.some(file => !file.buffer.length || file.buffer.length > 50 * 1024 * 1024)) {
    throw new Error("Each source must be nonempty and at most 50 MB.");
  }
  if (files.reduce((total, file) => total + file.buffer.length, 0) > 100 * 1024 * 1024) {
    throw new Error("The complete demand upload may contain at most 100 MB across all files.");
  }
  const results: Awaited<ReturnType<Extractor>>[] = [];
  // One complete source at a time: source pages already have bounded processing.
  // A failed source aborts the result; no successful-looking partial package.
  for (const file of files) results.push(await extract({
    bytes: file.buffer, fileName: file.originalname, mimeType: file.mimetype, state,
  }));
  // Enforce combined provenance/page/text bounds as well as each file's limits.
  // A partial or malformed merged response must never look like a complete review.
  const demandEvidence = medicalEvidencePacketSchema.parse(
    mergeMedicalEvidencePackets(results.map(result => result.demandEvidence)),
  );
  return {
    lines: results.flatMap(result => result.lines),
    warning: results.map(result => result.warning).filter(Boolean).join("\n"),
    demandEvidence,
  };
}
