import { z } from "zod";

export const AVOWPRINT_BUILD = "2026-12-07-preview-v1";
export const AVOWPRINT_PRODUCTION_ENABLED = false;
export const attachmentSlots = ["ccc", "license", "registration", "title", "poa", "document"] as const;
export type AttachmentSlot = typeof attachmentSlots[number];
export const packetSlots = ["ccc", "license", "registration", "title"] as const;
export const slotLabels: Record<AttachmentSlot, string> = { ccc: "CCC valuation", license: "Driver’s license", registration: "Registration", title: "Title", poa: "State power of attorney", document: "Document" };
export const variantLabels = { "1": "Whip takes the vehicle", "2": "Claimant keeps vehicle · salvage deducted", "3": "Claimant keeps vehicle · no salvage", "4": "Whip abandons its interest" } as const;
const text = z.string().max(1000);
export const tlDraftSchema = z.object({
  variant: z.enum(["1", "2", "3", "4"]), letterDate: text,
  claimantName: text, street: text, city: text, state: text, zip: text,
  claimantEmail: z.string().max(320), salutation: text, claimNumber: text, dateOfLoss: text,
  vehicle: text, vin: text, claimState: text,
  adjustedValue: text, taxRate: text, dmvFee: text, salvage: text,
  handlerName: text, operatorName: text, storageFacility: text,
  vehicleMake: text, modelYear: text, titleNumber: text, mileage: text,
  coOwnerName: text, coOwnerStreet: text, coOwnerCity: text, coOwnerState: text, coOwnerZip: text,
  notActualMileage: z.boolean(), excessMileage: z.boolean(),
  poaFormName: text, poaFormNumber: text,
  unavailable: z.object({ ccc: text, license: text, registration: text, title: text }),
  edits: z.record(z.string(), z.string().max(12000)),
}).strict();
export type TLDraft = z.infer<typeof tlDraftSchema>;
export function initialTLDraft(date = new Date().toISOString().slice(0, 10)): TLDraft {
  return { variant: "1", letterDate: date, claimantName: "", street: "", city: "", state: "MD", zip: "", claimantEmail: "", salutation: "", claimNumber: "", dateOfLoss: "", vehicle: "", vin: "", claimState: "MD", adjustedValue: "", taxRate: "", dmvFee: "0.00", salvage: "", handlerName: "Giovanni Cabrera", operatorName: "", storageFacility: "", vehicleMake: "", modelYear: "", titleNumber: "", mileage: "", coOwnerName: "", coOwnerStreet: "", coOwnerCity: "", coOwnerState: "", coOwnerZip: "", notActualMileage: false, excessMileage: false, poaFormName: "Restricted Power of Attorney", poaFormNumber: "VR-470 (12-25)", unavailable: { ccc: "", license: "", registration: "", title: "" }, edits: {} };
}
export const recipientSchema = z.object({ id: z.string().min(1).max(80), name: z.string().trim().min(1).max(256), email: z.string().trim().email().max(320), role: z.enum(["signer", "cc"]), order: z.number().int().min(1).max(100), authentication: z.literal("email") }).strict();
export type AvowRecipient = z.infer<typeof recipientSchema>;
export const fieldSchema = z.object({ id: z.string().min(1).max(80), recipientId: z.string().min(1).max(80), type: z.enum(["signature", "initials", "name", "date", "text", "checkbox"]), page: z.number().int().min(1).max(250), x: z.number().min(0).max(100), y: z.number().min(0).max(100), width: z.number().min(1).max(100), height: z.number().min(1).max(100), required: z.boolean(), label: z.string().max(256) }).strict().refine(f => f.x + f.width <= 100.001 && f.y + f.height <= 100.001, "Field must fit on its page");
export type AvowField = z.infer<typeof fieldSchema>;
export const attachmentSelectionSchema = z.object({ ccc: z.array(z.string()).max(20), license: z.array(z.string()).max(20), registration: z.array(z.string()).max(20), title: z.array(z.string()).max(20), poa: z.array(z.string()).max(1), document: z.array(z.string()).max(1) }).strict();
export type AttachmentSelection = z.infer<typeof attachmentSelectionSchema>;
export const emptyAttachments = (): AttachmentSelection => ({ ccc: [], license: [], registration: [], title: [], poa: [], document: [] });
export const workspaceDraftSchema = z.object({ tl: tlDraftSchema.nullable(), recipients: z.array(recipientSchema).max(30), fields: z.array(fieldSchema).max(200), routing: z.enum(["sequential", "parallel", "mixed"]), attachments: attachmentSelectionSchema }).strict();
export type AvowDraft = z.infer<typeof workspaceDraftSchema>;
export type AvowAsset = { id: string; slot: AttachmentSlot; filename: string; mimeType: string; size: number; pages: number; sha256: string; url: string; createdAt: number };
export type AvowVersion = { id: string; number: number; sha256: string; size: number; pages: number; filename: string; url: string; revision: number; createdAt: number; build: string; suggestedFields?: Omit<AvowField, "id" | "recipientId">[] };
export type AvowEvent = { id: string; type: string; description: string; occurredAt: number; actorName: string | null };
export type AvowDocument = { id: string; avowId: string; kind: "total_loss" | "standalone"; title: string; claimNumber: string | null; revision: number; status: "draft" | "preview_ready"; draft: AvowDraft; assets: AvowAsset[]; versions: AvowVersion[]; currentVersion: AvowVersion | null; events: AvowEvent[]; createdAt: number; updatedAt: number };
export type AvowSummary = Pick<AvowDocument, "id" | "avowId" | "kind" | "title" | "claimNumber" | "revision" | "status" | "createdAt" | "updatedAt">;
// Draft-only endpoint compatibility. Runtime native signing readiness is reported
// by avowprintSigning.readiness, not by a hosted-provider selection switch.
export const signingReadiness = { enabled: false as const, engine: "native" as const, reasons: ["Use the native AvowPrint signing service to check its configured seal and shared email sender.", "The draft-only endpoint never dispatches signing invitations."] };

/** Strict decimal input: no exponent, partial parse, negative or silent clamping. */
export function cents(value: string, label = "Amount"): number {
  const cleaned = value.trim().replace(/[$,]/g, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) throw new Error(`${label} must be a nonnegative amount with at most two decimals.`);
  const [whole, fraction = ""] = cleaned.split(".");
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(result) || result > 10000000000) throw new Error(`${label} is too large.`);
  return result;
}
export function calculateTL(draft: TLDraft) {
  const value = cents(draft.adjustedValue, "Adjusted vehicle value");
  const salvage = draft.variant === "2" ? cents(draft.salvage, "Salvage") : 0;
  if (salvage > value) throw new Error("Salvage cannot exceed adjusted vehicle value.");
  const rate = draft.taxRate.trim().replace(/%$/, "");
  if (!/^\d{1,2}(?:\.\d{1,6})?$/.test(rate) || Number(rate) > 30) throw new Error("Enter a reviewed applicable tax percentage between 0 and 30.");
  const [whole, fraction = ""] = rate.split(".");
  const rateMillionths = BigInt(whole) * BigInt(1000000) + BigInt(fraction.padEnd(6, "0"));
  const taxable = value - salvage;
  const tax = Number((BigInt(taxable) * rateMillionths + BigInt(50000000)) / BigInt(100000000));
  const fee = draft.variant === "2" ? 0 : cents(draft.dmvFee, "DMV fee");
  return { value, salvage, taxable, tax, fee, total: taxable + tax + fee, taxRate: Number(rate).toFixed(3) };
}
export const tlMoney = (amount: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount / 100);
export function validateTLDraft(draft: TLDraft): string[] {
  const errors: string[] = [];
  for (const [key, label] of [["claimantName", "Claimant name"], ["street", "Street address"], ["city", "City"], ["state", "Mailing state"], ["zip", "ZIP"], ["claimNumber", "Full claim number"], ["vehicle", "Vehicle"], ["claimState", "Claim state"], ["operatorName", "Named operator"], ["handlerName", "Handler"], ["salutation", "Salutation name"]] as const) if (!draft[key].trim()) errors.push(`${label} is required.`);
  for (const [value, label] of [[draft.letterDate, "Letter date"], [draft.dateOfLoss, "Date of loss"]]) { const parsed = new Date(`${value}T12:00:00Z`); if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) errors.push(`${label} must be a valid date.`); }
  if (!/^[A-HJ-NPR-Z0-9]{17}$/i.test(draft.vin)) errors.push("VIN must be 17 characters, without I, O or Q.");
  if (draft.variant === "4" && !draft.storageFacility.trim()) errors.push("Storage facility name and address are required for variant 4.");
  if (draft.mileage && !/^\d+$/.test(draft.mileage)) errors.push("Mileage must be whole miles, without tenths.");
  try { calculateTL(draft); } catch (error) { errors.push((error as Error).message); }
  return errors;
}
export function validateSigningFields(recipients: AvowRecipient[], fields: AvowField[], pages: number): string[] {
  const errors: string[] = []; const ids = new Set<string>();
  recipients.forEach(r => { if (ids.has(r.id)) errors.push("Recipient IDs must be unique."); ids.add(r.id); });
  if (!recipients.some(r => r.role === "signer")) errors.push("Add at least one signer.");
  const seen = new Set<string>();
  for (const field of fields) { const recipient = recipients.find(r => r.id === field.recipientId); if (!recipient || recipient.role !== "signer") errors.push("Every field must belong to a signing recipient, not a copy-only recipient."); if (field.page > pages) errors.push("A field is outside this PDF."); if (seen.has(field.id)) errors.push("Field IDs must be unique."); seen.add(field.id); }
  for (const signer of recipients.filter(r => r.role === "signer")) if (!fields.some(f => f.recipientId === signer.id && f.type === "signature" && f.required)) errors.push(`${signer.name} needs a required signature field.`);
  return Array.from(new Set(errors));
}
