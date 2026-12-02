import { z } from "zod";

/** Structured evidence only. Upload bytes/images must never enter review storage or logs. */
export const medicalSourceCitationSchema = z.object({
  fileId: z.string().min(1), fileName: z.string().min(1).max(500), page: z.number().int().positive(), quote: z.string().min(1).max(20000),
});
export type MedicalSourceCitation = z.infer<typeof medicalSourceCitationSchema>;
export const medicalEvidencePageSchema = z.object({
  fileId: z.string().min(1), fileName: z.string().min(1).max(500), page: z.number().int().positive(),
  text: z.string().max(250_000), method: z.enum(["embedded_and_visual", "visual", "embedded_only", "unavailable"]),
  status: z.enum(["read", "partial", "unreadable", "not_processed"]), issues: z.array(z.string()),
});
export type MedicalEvidencePage = z.infer<typeof medicalEvidencePageSchema>;
export const medicalEvidenceCoverageSchema = z.object({
  fileId: z.string().min(1), fileName: z.string().min(1).max(500), totalPages: z.number().int().positive().max(100000).nullable(),
  status: z.enum(["processed", "incomplete", "unsupported", "corrupt"]), issues: z.array(z.string()),
});
export const medicalClinicalFactSchema = z.object({
  id: z.string(), date: z.string(), category: z.enum(["injury", "mechanism", "treatment", "prior_injury", "aggravation", "history", "identity", "other"]),
  assertion: z.enum(["alleged", "documented", "unknown"]),
  priorStatus: z.enum(["prior", "current", "aggravation_reported", "unknown"]),
  description: z.string(), citations: z.array(medicalSourceCitationSchema).min(1),
});
export type MedicalClinicalFact = z.infer<typeof medicalClinicalFactSchema>;
export const medicalEvidencePacketSchema = z.object({
  version: z.literal(1), packetId: z.string().min(1), pages: z.array(medicalEvidencePageSchema).max(3000),
  coverage: z.array(medicalEvidenceCoverageSchema).max(30),
  identities: z.array(z.object({ name: z.string(), citation: medicalSourceCitationSchema })),
  issues: z.array(z.string().max(2000)).max(10000), humanReviewRequired: z.literal(true),
}).superRefine((packet,ctx) => {
  if (packet.pages.reduce((total,page) => total + page.text.length,0) > 12_000_000) ctx.addIssue({code:"custom",message:"Evidence packet exceeds 12 million characters; no complete review can be performed."});
  const sourceIds = new Set(packet.coverage.map(source=>source.fileId));
  if (sourceIds.size !== packet.coverage.length) ctx.addIssue({code:"custom",message:"Duplicate source file identity."});
  if (packet.pages.some(page=>!sourceIds.has(page.fileId))) ctx.addIssue({code:"custom",message:"Page has no declared source coverage."});
  if (packet.identities.some(identity=>!verifyMedicalCitation(packet,identity.citation) || !normalizeMedicalQuote(identity.citation.quote).includes(normalizeMedicalQuote(identity.name)))) ctx.addIssue({code:"custom",message:"Patient identity citation is not supported by the extracted page."});
  if (packet.pages.some(page=>!packet.coverage.some(source=>source.fileId===page.fileId && source.fileName===page.fileName && (source.totalPages===null || page.page<=source.totalPages)))) ctx.addIssue({code:"custom",message:"Original page does not match declared source identity/page count."});
  if (new Set(packet.pages.map(page=>`${page.fileId}:${page.page}`)).size !== packet.pages.length) ctx.addIssue({code:"custom",message:"Duplicate original page provenance."});
});
export type MedicalEvidencePacket = z.infer<typeof medicalEvidencePacketSchema>;
export const normalizeMedicalQuote = (value: string) => value.replace(/\s+/g, " ").trim();

/** File identity, original page AND verbatim excerpt must match; labels alone are not proof. */
export function verifyMedicalCitation(packet: MedicalEvidencePacket, citation: MedicalSourceCitation) {
  const quote = normalizeMedicalQuote(citation.quote);
  return quote.length > 0 && packet.pages.some(page => page.fileId === citation.fileId && page.fileName === citation.fileName && page.page === citation.page && page.status !== "unreadable" && page.status !== "not_processed" && normalizeMedicalQuote(page.text).includes(quote));
}
export function medicalEvidenceIsIncomplete(packet: MedicalEvidencePacket) {
  return !packet.coverage.length || packet.coverage.some(source => {
    const pages = packet.pages.filter(page => page.fileId === source.fileId);
    return source.status !== "processed" || source.totalPages === null || pages.length !== source.totalPages || new Set(pages.map(p => p.page)).size !== source.totalPages || pages.some(page => page.status !== "read") || Array.from({length: source.totalPages}, (_, i) => i + 1).some(number => !pages.some(p => p.page === number));
  });
}
export function medicalIdentityConflicts(packet: MedicalEvidencePacket) {
  const names = new Set(packet.identities.map(item => item.name.toLowerCase().replace(/[^a-z0-9]/g, "")).filter(Boolean));
  return names.size > 1 ? ["Different patient identifiers/names appear in the submitted sources. Verify identity before combining records; spelling variants may be the same person."] : [];
}
export function mergeMedicalEvidencePackets(packets: MedicalEvidencePacket[]): MedicalEvidencePacket {
  const merged: MedicalEvidencePacket = {
    version: 1, packetId: packets.map(packet => packet.packetId).join("+") || "empty",
    pages: packets.flatMap(packet => packet.pages), coverage: packets.flatMap(packet => packet.coverage),
    identities: packets.flatMap(packet => packet.identities), issues: packets.flatMap(packet => packet.issues), humanReviewRequired: true,
  };
  merged.issues = Array.from(new Set([...merged.issues, ...medicalIdentityConflicts(merged)]));
  return merged;
}
export function medicalEvidenceCoverageLabel(packet: MedicalEvidencePacket) {
  const read = packet.pages.filter(page => page.status === "read").length;
  const known = packet.coverage.length > 0 && packet.coverage.every(source => source.totalPages !== null);
  const total = packet.coverage.reduce((sum, source) => sum + (source.totalPages || 0), 0);
  return `${read}/${known ? total : "unknown"} pages read · ${medicalEvidenceIsIncomplete(packet) ? "INCOMPLETE source coverage" : "All declared pages processed; extraction still requires human verification"}`;
}
