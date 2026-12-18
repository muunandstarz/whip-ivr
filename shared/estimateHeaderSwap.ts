import { z } from "zod";
import { pdfCustomerDetailsSchema, pdfCustomerNamingSchema, pdfCustomerReceiptsSchema } from "./pdfCustomerDetails";

export const ESTIMATE_HEADER_MAX_PDF_BYTES = 20 * 1024 * 1024;
export const ESTIMATE_HEADER_MAX_TOTAL_BYTES = 30 * 1024 * 1024;
export const ESTIMATE_HEADER_MAX_OUTPUT_BYTES = 40 * 1024 * 1024;
const line = (max: number) => z.string().trim().min(1).max(max).regex(/^[\x20-\x7e]+$/, "Use a single printable ASCII line.");

/** Linear validation avoids a captured-regex stack overflow on multi-MiB PDFs. */
export function isCanonicalEstimatePdfBase64(value: string): boolean {
  if (value.length < 8 || value.length % 4 !== 0) return false;
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  const end = value.length - padding;
  let last = 0;
  for (let index = 0; index < end; index++) {
    const code = value.charCodeAt(index);
    if (code >= 65 && code <= 90) last = code - 65;
    else if (code >= 97 && code <= 122) last = code - 71;
    else if (code >= 48 && code <= 57) last = code + 4;
    else if (code === 43) last = 62;
    else if (code === 47) last = 63;
    else return false;
  }
  return padding === 2 ? (last & 15) === 0 : padding === 1 ? (last & 3) === 0 : true;
}

export const defaultEstimateHeaderSettings = Object.freeze({
  companyName: "Whip Claims Management",
  addressLines: ["PO BOX 10622", "Rockville, MD 20850"] as [string, string],
  phone: "(855) 906-5949",
  supplementLine: "For supplement requests call the number above",
  logoEnabled: false as const,
});

/** These settings are request-local; persistence of named settings belongs to the caller. */
export const estimateHeaderSettingsSchema = z.object({
  companyName: line(60).default(defaultEstimateHeaderSettings.companyName),
  addressLines: z.tuple([line(60), line(60)]).default([...defaultEstimateHeaderSettings.addressLines]),
  phone: line(40).default(defaultEstimateHeaderSettings.phone),
  supplementLine: line(100).default(defaultEstimateHeaderSettings.supplementLine),
  logoEnabled: z.literal(false).default(false),
}).strict();

const fileSchema = z.object({
  filename: z.string().min(5).max(180).regex(/^[^/\\\x00-\x1f\x7f]+\.pdf$/i, "Use a PDF filename without paths or control characters."),
  base64: z.string().min(8).max(Math.ceil(ESTIMATE_HEADER_MAX_PDF_BYTES / 3) * 4)
    .refine(isCanonicalEstimatePdfBase64, "Use canonical PDF base64, without a data URL."),
}).strict();

export const estimateHeaderSwapInputSchema = z.object({
  estimate: fileSchema,
  imageReport: fileSchema,
  documentTitle: z.string().regex(/^[\x20-\x7e]+$/, "Use a single printable ASCII line.").pipe(line(80)).optional(),
  claimNumber: line(60).regex(/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/, "Unsupported claim number.").optional(),
  settings: estimateHeaderSettingsSchema.default({ ...defaultEstimateHeaderSettings }),
  customerDetails: z.object({ estimate: pdfCustomerDetailsSchema.optional(), imageReport: pdfCustomerDetailsSchema.optional() }).strict().refine(value => value.estimate !== undefined || value.imageReport !== undefined, "Supply at least one document's reviewed details.").optional(),
  naming: z.object({ estimate: pdfCustomerNamingSchema.optional(), imageReport: pdfCustomerNamingSchema.optional() }).strict().refine(value => value.estimate !== undefined || value.imageReport !== undefined, "Supply at least one document's reviewed naming.").optional(),
}).strict();

const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const estimateHeaderSwapOutputSchema = z.object({
  files: z.array(z.object({
    kind: z.enum(["estimate", "imageReport"]),
    filename: z.string(),
    base64: z.string().max(Math.ceil(ESTIMATE_HEADER_MAX_OUTPUT_BYTES / 3) * 4)
      .refine(isCanonicalEstimatePdfBase64, "Use canonical PDF base64, without a data URL."),
    size: z.number().int().positive().max(ESTIMATE_HEADER_MAX_OUTPUT_BYTES),
    sha256: hash,
    pages: z.number().int().positive(),
  }).strict()).length(2),
  report: z.object({
    claimNumber: z.string(),
    originals: z.array(z.object({ filename: z.string(), sha256: hash, size: z.number().int().positive(), pages: z.number().int().positive() }).strict()).length(2),
    removed: z.array(z.string()),
    numericVerified: z.literal(true),
    photosVerified: z.literal(true),
    customerDetails: pdfCustomerReceiptsSchema.optional(),
    protectedVerified: z.literal(true).optional(),
  }).strict().superRefine((report, context) => {
    if (report.customerDetails !== undefined && report.protectedVerified !== true) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ["protectedVerified"], message: "Customer updates require verified protected content." });
    }
  }),
}).strict();

export type EstimateHeaderSettings = z.infer<typeof estimateHeaderSettingsSchema>;
export type EstimateHeaderSwapInput = z.input<typeof estimateHeaderSwapInputSchema>;
export type EstimateHeaderSwapOutput = z.infer<typeof estimateHeaderSwapOutputSchema>;
