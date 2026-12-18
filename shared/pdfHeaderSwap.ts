import { z } from "zod";
import { estimateHeaderSettingsSchema, defaultEstimateHeaderSettings, isCanonicalEstimatePdfBase64, ESTIMATE_HEADER_MAX_PDF_BYTES, ESTIMATE_HEADER_MAX_TOTAL_BYTES, ESTIMATE_HEADER_MAX_OUTPUT_BYTES } from "./estimateHeaderSwap";
import { pdfCustomerDetailsSchema, pdfCustomerNamingSchema, pdfCustomerFieldsSchema, pdfCustomerReceiptsSchema } from "./pdfCustomerDetails";

export const PDF_HEADER_MAX_DOCUMENTS = 6;
export const PDF_HEADER_MAX_TOTAL_PAGES = 150;
export const PDF_HEADER_MAX_TOTAL_BYTES = ESTIMATE_HEADER_MAX_TOTAL_BYTES;
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const id = z.string().min(1).max(60).regex(/^[A-Za-z0-9_-]+$/);
export const pdfHeaderRectSchema = z.object({
  x: z.number().finite().min(0).max(1), y: z.number().finite().min(0).max(0.35),
  width: z.number().finite().positive().max(1), height: z.number().finite().positive().max(0.35),
}).strict().refine(rect => rect.x + rect.width <= 1.000001 && rect.y + rect.height <= 0.350001, "Select a header within the top 35% of the page.");
export const pdfHeaderPageSelectionSchema = z.object({ page: z.number().int().min(1).max(150), rect: pdfHeaderRectSchema.nullable() }).strict();
export const pdfHeaderDocumentSchema = z.object({
  id,
  filename: z.string().min(5).max(180).regex(/^[^/\\\x00-\x1f\x7f]+\.pdf$/i, "Use a PDF filename without paths or control characters."),
  base64: z.string().min(8).max(Math.ceil(ESTIMATE_HEADER_MAX_PDF_BYTES / 3) * 4).refine(isCanonicalEstimatePdfBase64, "Use canonical PDF base64."),
  title: z.string().trim().min(1).max(80).regex(/^[\x20-\x7e]+$/, "Use a single printable ASCII title.").optional(),
  selection: z.object({ sourceSha256: hash, reviewed: z.literal(true), pages: z.array(pdfHeaderPageSelectionSchema).min(1).max(150) }).strict().refine(value => new Set(value.pages.map(page => page.page)).size === value.pages.length, "Select each page only once.").optional(),
  customerDetails: pdfCustomerDetailsSchema.optional(),
  naming: pdfCustomerNamingSchema.optional(),
}).strict();
export const pdfHeaderSwapInputSchema = z.object({ documents: z.array(pdfHeaderDocumentSchema).min(1).max(PDF_HEADER_MAX_DOCUMENTS), settings: estimateHeaderSettingsSchema.default({ ...defaultEstimateHeaderSettings }) }).strict().superRefine((value, ctx) => {
  if (new Set(value.documents.map(document => document.id)).size !== value.documents.length) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["documents"], message: "Document IDs must be unique." });
  const total = value.documents.reduce((sum, document) => sum + document.base64.length / 4 * 3 - (document.base64.endsWith("==") ? 2 : document.base64.endsWith("=") ? 1 : 0), 0);
  if (total > PDF_HEADER_MAX_TOTAL_BYTES) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["documents"], message: "Combined PDF uploads exceed 30 MiB." });
});
const original = z.object({ id, filename: z.string().min(5).max(180), sha256: hash, size: z.number().int().positive().max(ESTIMATE_HEADER_MAX_PDF_BYTES), pages: z.number().int().positive().max(150) }).strict();
export const pdfHeaderAnalysisSchema = z.object({ documents: z.array(original.extend({ detectedTitle: z.string().max(180), recognized: z.boolean(), suggestions: z.array(pdfHeaderPageSelectionSchema).min(1).max(150), reason: z.string().max(300), customerFields: pdfCustomerFieldsSchema.optional() }).strict()).min(1).max(PDF_HEADER_MAX_DOCUMENTS) }).strict();
export const pdfHeaderSwapOutputSchema = z.object({
  files: z.array(z.object({ id, filename: z.string().min(5).max(180), base64: z.string().max(Math.ceil(ESTIMATE_HEADER_MAX_OUTPUT_BYTES / 3) * 4).refine(isCanonicalEstimatePdfBase64), size: z.number().int().positive().max(ESTIMATE_HEADER_MAX_OUTPUT_BYTES), sha256: hash, pages: z.number().int().positive().max(150) }).strict()).min(1).max(PDF_HEADER_MAX_DOCUMENTS),
  report: z.object({ originals: z.array(original).min(1).max(PDF_HEADER_MAX_DOCUMENTS), removed: z.array(z.string().max(300)).max(900), numericVerified: z.literal(true), photosVerified: z.literal(true), protectedVerified: z.literal(true), customerDetails: pdfCustomerReceiptsSchema.optional() }).strict(),
}).strict();
export const savePdfHeaderSwapSchema = z.object({ input: pdfHeaderSwapInputSchema, reviewed: z.literal(true), expectedHashes: z.record(z.string(), hash) }).strict();
export type PdfHeaderRect = z.infer<typeof pdfHeaderRectSchema>;
export type PdfHeaderDocument = z.infer<typeof pdfHeaderDocumentSchema>;
export type PdfHeaderSwapInput = z.input<typeof pdfHeaderSwapInputSchema>;
export type PdfHeaderAnalysis = z.infer<typeof pdfHeaderAnalysisSchema>;
export type PdfHeaderSwapOutput = z.infer<typeof pdfHeaderSwapOutputSchema>;
