import { z } from "zod";

export const pdfCustomerFieldNames = ["customerName", "insuranceCompany", "adjusterName", "customerPhone", "adjusterPhone"] as const;
export const pdfCustomerFieldNameSchema = z.enum(pdfCustomerFieldNames);
export const pdfCustomerSourceSha256Schema = z.string().regex(/^[a-fA-F0-9]{64}$/).toLowerCase();
const printable = (max: number) => z.string().min(1).max(max).regex(/^[\x20-\x7e]+$/, "Use printable ASCII only.").refine(value => value.trim().length > 0, "Enter a nonblank value.");
const optionalValue = (max: number) => z.string().max(max).regex(/^[\x20-\x7e]*$/, "Use printable ASCII only.").optional();
const valuesObject = z.object({
  customerName: optionalValue(120), insuranceCompany: optionalValue(120),
  adjusterName: optionalValue(120), customerPhone: optionalValue(40), adjusterPhone: optionalValue(40),
}).strict();
export const pdfCustomerFieldsSchema = valuesObject;
export const pdfCustomerValuesSchema = valuesObject.refine(value => Object.values(value).some(value => value !== undefined && value.trim().length > 0), "Review at least one nonblank customer field.");
export const pdfCustomerDetailsSchema = z.object({ sourceSha256: pdfCustomerSourceSha256Schema, reviewed: z.literal(true), values: pdfCustomerValuesSchema }).strict();

function safeLastName(lastName: string): string {
  return lastName.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._-]+|[._-]+$/g, "").slice(0, 60);
}
export const pdfCustomerNamingSchema = z.object({
  sourceSha256: pdfCustomerSourceSha256Schema, reviewed: z.literal(true),
  lastName: printable(60).refine(value => safeLastName(value).length > 0, "Enter a last name with a filename-safe character."),
  vin: z.string().regex(/^(?:[A-HJ-NPR-Z0-9]{8}|[A-HJ-NPR-Z0-9]{17})$/, "Use 8 or 17 uppercase legal VIN characters."),
}).strict();
export const pdfCustomerReceiptNamingSchema = z.object({ lastName: pdfCustomerNamingSchema.shape.lastName, vin8: z.string().regex(/^[A-HJ-NPR-Z0-9]{8}$/) }).strict();
export const pdfCustomerReceiptFieldSchema = z.object({
  name: pdfCustomerFieldNameSchema, value: printable(120), placement: z.enum(["existing", "details-page"]), page: z.number().int().min(1).max(150),
}).strict().superRefine((field, ctx) => {
  if ((field.name === "customerPhone" || field.name === "adjusterPhone") && field.value.length > 40) ctx.addIssue({ code: "custom", path: ["value"], message: "Phone values must be at most 40 characters." });
});
export const pdfCustomerReceiptSchema = z.object({
  id: z.string().min(1).max(60).regex(/^[A-Za-z0-9_-]+$/), sourceSha256: pdfCustomerSourceSha256Schema,
  addedPages: z.union([z.literal(0), z.literal(1)]), fields: z.array(pdfCustomerReceiptFieldSchema).max(5), naming: pdfCustomerReceiptNamingSchema.optional(),
}).strict().refine(receipt => new Set(receipt.fields.map(field => field.name)).size === receipt.fields.length, "Customer receipt fields must be unique.");
export const pdfCustomerReceiptsSchema = z.array(pdfCustomerReceiptSchema).min(1).max(6).refine(receipts => receipts.some(receipt => receipt.fields.length > 0 || receipt.naming), "A customer report requires approved edits or naming.");
export type PdfCustomerValues = z.infer<typeof pdfCustomerValuesSchema>;
export type PdfCustomerDetails = z.infer<typeof pdfCustomerDetailsSchema>;
export type PdfCustomerNaming = z.infer<typeof pdfCustomerNamingSchema>;
export type PdfCustomerReceipt = z.infer<typeof pdfCustomerReceiptSchema>;

/** Basename-only, deterministic, bounded output names; never accepts paths. */
export function pdfCustomerFilename(source: { filename: string; naming?: Pick<PdfCustomerNaming, "lastName" | "vin"> }): string {
  const basename = source.filename.slice(0, -4);
  if (!source.naming) return basename.slice(0, 169) + " - Whip.pdf";
  const prefix = safeLastName(source.naming.lastName);
  if (!prefix) throw new Error("A nonempty filename-safe last name is required.");
  const start = prefix + "_" + source.naming.vin.slice(-8) + " - ";
  const suffix = " - Whip.pdf";
  return start + basename.slice(0, 180 - start.length - suffix.length) + suffix;
}
export function pdfCustomerCombinedFilename(receipts: readonly { naming?: { lastName: string; vin8: string } }[]): string {
  const naming = receipts[0]?.naming;
  if (!naming || !receipts.every(receipt => receipt.naming?.lastName === naming.lastName && receipt.naming?.vin8 === naming.vin8)) return "Whip - Reviewed PDFs.pdf";
  const lastName = safeLastName(naming.lastName);
  if (!lastName) throw new Error("A nonempty filename-safe last name is required.");
  return `${lastName}_${naming.vin8} - Combined - Whip.pdf`;
}

type ReceiptSource = { id: string; sha256: string; customerDetails?: PdfCustomerDetails; naming?: PdfCustomerNaming };
/** Validate native receipts against exact approved input, not against worker assertions. */
export function validatePdfCustomerReceipts(sources: readonly ReceiptSource[], files: readonly { pages: number }[], receipts: readonly PdfCustomerReceipt[] | undefined): void {
  const requested = sources.some(source => source.customerDetails || source.naming);
  if (requested !== (receipts !== undefined)) throw new Error("Customer receipt presence mismatch; no output was released.");
  if (!receipts) return;
  validatePdfCustomerSavedReceipts(sources, files, receipts);
  sources.forEach((source, index) => {
    const receipt = receipts[index];
    for (const request of [source.customerDetails, source.naming]) if (request && request.sourceSha256 !== source.sha256) throw new Error("Source hash changed; review these exact PDF bytes again.");
    const values = source.customerDetails?.values ?? {};
    const entries = Object.entries(values).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[1].trim().length > 0);
    if (receipt.fields.length !== entries.length || entries.some(([name, value]) => !receipt.fields.some(field => field.name === name && field.value === value))) throw new Error("Customer field receipt mismatch; no output was released.");
    if (source.naming ? !receipt.naming || receipt.naming.lastName !== source.naming.lastName || receipt.naming.vin8 !== source.naming.vin.slice(-8) : receipt.naming !== undefined) throw new Error("Customer naming receipt mismatch; no output was released.");
  });
}
/** Saved records intentionally retain only receipts, never extracted fields or input overrides. */
export function validatePdfCustomerSavedReceipts(sources: readonly { id: string; sha256: string }[], files: readonly { pages: number }[], receipts: readonly PdfCustomerReceipt[] | undefined): void {
  if (!receipts) return;
  if (receipts.length !== sources.length || files.length !== sources.length) throw new Error("Customer receipt count mismatch.");
  receipts.forEach((receipt, index) => {
    const source = sources[index], outputPages = files[index].pages;
    if (receipt.id !== source.id || receipt.sourceSha256 !== source.sha256 || new Set(receipt.fields.map(field => field.name)).size !== receipt.fields.length) throw new Error("Customer receipt order or source hash mismatch.");
    const fallback = receipt.fields.filter(field => field.placement === "details-page");
    if (receipt.addedPages !== (fallback.length ? 1 : 0) || receipt.fields.some(field => field.page > outputPages || (field.placement === "details-page" ? field.page !== outputPages : field.page > outputPages - receipt.addedPages))) throw new Error("Customer receipt placement or added page mismatch.");
  });
}
