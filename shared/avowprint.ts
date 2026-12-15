import { z } from "zod";
import { compositionSchema } from "./avowWorkspaceTemplates";
import { workflowSnapshotSchema } from "./avowWorkspaceWorkflows";

export const AVOWPRINT_BUILD = "2026-12-08-settlement-signing-fixes-v3";
export const AVOWPRINT_PRODUCTION_ENABLED = false;
export const attachmentSlots = ["ccc", "license", "registration", "title", "poa", "document"] as const;
export type AttachmentSlot = typeof attachmentSlots[number];
export const packetSlots = ["ccc", "license", "registration", "title"] as const;
export const slotLabels: Record<AttachmentSlot, string> = { ccc: "CCC valuation", license: "Driver’s license", registration: "Registration", title: "Title", poa: "State power of attorney", document: "Document" };
export const variantLabels = { "1": "Whip takes the vehicle", "2": "Claimant keeps vehicle · salvage deducted", "3": "Claimant keeps vehicle · no salvage", "4": "Whip abandons its interest" } as const;
const text = z.string().max(1000);
export const TL_MAX_SETTLEMENT_ADJUSTMENTS = 4;
export const TL_ADJUSTMENT_LABEL_MAX = 60;
export const tlSettlementAdjustmentSchema = z.object({
  id: z.string().min(1).max(80).refine(value => value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value), "Enter a stable adjustment ID without surrounding whitespace."),
  label: z.string().max(TL_ADJUSTMENT_LABEL_MAX).refine(value => !!value.trim() && !/[\r\n\t\u0000-\u001f\u007f]/.test(value), "Enter a one-line adjustment description."),
  type: z.enum(["addition", "deduction"]),
  amount: z.string().max(40).refine(value => {
    if (!/^\$?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(value.trim())) return false;
    try { cents(value, "Adjustment amount"); return true; } catch { return false; }
  }, "Adjustment amount must be a nonnegative dollar amount with at most two decimals, no more than $100,000,000."),
}).strict();
export const tlSettlementAdjustmentsSchema = z.array(tlSettlementAdjustmentSchema)
  .max(TL_MAX_SETTLEMENT_ADJUSTMENTS, `Use at most ${TL_MAX_SETTLEMENT_ADJUSTMENTS} post-tax adjustments; combine related items or remove a row.`)
  .refine(rows => new Set(rows.map(row => row.id)).size === rows.length, "Settlement adjustment IDs must be unique.");
export type TLSettlementAdjustment = z.infer<typeof tlSettlementAdjustmentSchema>;
export const tlDraftSchema = z.object({
  variant: z.enum(["1", "2", "3", "4"]), letterDate: text,
  claimantName: text, street: text, city: text, state: text, zip: text,
  claimantEmail: z.string().max(320), salutation: text, claimNumber: text, dateOfLoss: text,
  vehicle: text, vin: text, claimState: text,
  adjustedValue: text, taxRate: text, dmvFee: text, salvage: text,
  // No default/transform: parsing an immutable legacy manifest must not add this property.
  settlementAdjustments: tlSettlementAdjustmentsSchema.optional(),
  // New drafts opt in explicitly; legacy frozen manifests remain byte-for-byte shaped as saved.
  titleReturnInstructions: z.boolean().optional(),
  handlerName: text, operatorName: text, storageFacility: text,
  vehicleMake: text, modelYear: text, titleNumber: text, mileage: text,
  coOwnerName: text, coOwnerStreet: text, coOwnerCity: text, coOwnerState: text, coOwnerZip: text,
  // Absent on legacy drafts: infer the old POA co-owner data, without injecting
  // defaults into an immutable historical manifest during schema parsing.
  hasCoOwner: z.boolean().optional(), coOwnerEmail: z.string().max(320).optional(),
  notActualMileage: z.boolean(), excessMileage: z.boolean(),
  // No schema default: immutable legacy snapshots retain their original state-based POA.
  poaMode: z.enum(["maryland", "uploaded"]).optional(),
  // An entered email opts into native execution of the genuine Maryland representative lines.
  // No default or guessed address is added to existing immutable manifests.
  poaRepresentativeEmail: z.string().max(320).optional(),
  poaFormName: text, poaFormNumber: text,
  unavailable: z.object({ ccc: text, license: text, registration: text, title: text }),
  edits: z.record(z.string(), z.string().max(12000)),
}).strict();
export type TLDraft = z.infer<typeof tlDraftSchema>;
export const MARYLAND_POA_FORM = { poaFormName: "Restricted Power of Attorney", poaFormNumber: "VR-470 (12-25)" } as const;
export const TL_POA_REPRESENTATIVE = { name: "Samantha Stone", capacity: "Title Clerk" } as const;
/** New unsigned packets require a POA only when Whip acquires the vehicle. */
export function isTLPoaRequired(draft: Pick<TLDraft, "variant">): boolean {
  return draft.variant === "1";
}
/**
 * An explicit saved choice wins; this resolver does not change it on a state edit.
 * The state selector must deliberately update the choice for the selected state.
 * Only absent legacy choices use the claim-state fallback. This does not decide
 * whether a POA is included: callers must also check isTLPoaRequired.
 */
export function resolveTLPoaMode(draft: TLDraft): "maryland" | "uploaded" {
  const state = draft.claimState.trim();
  return draft.poaMode ?? (/^(?:MD|Maryland)$/i.test(state) ? "maryland" : "uploaded");
}
export function initialTLDraft(date = new Date().toISOString().slice(0, 10)): TLDraft {
  return { variant: "1", titleReturnInstructions: true, letterDate: date, claimantName: "", street: "", city: "", state: "MD", zip: "", claimantEmail: "", salutation: "", claimNumber: "", dateOfLoss: "", vehicle: "", vin: "", claimState: "MD", adjustedValue: "", taxRate: "", dmvFee: "0.00", salvage: "", handlerName: "Giovanni Cabrera", operatorName: "", storageFacility: "", vehicleMake: "", modelYear: "", titleNumber: "", mileage: "", hasCoOwner: false, coOwnerEmail: "", coOwnerName: "", coOwnerStreet: "", coOwnerCity: "", coOwnerState: "", coOwnerZip: "", notActualMileage: false, excessMileage: false, poaMode: "maryland", ...MARYLAND_POA_FORM, unavailable: { ccc: "", license: "", registration: "", title: "" }, edits: {} };
}
const recipientText = z.string().regex(/^[^\u0000-\u001f\u007f-\u009f]*$/, "Remove control characters.");
export const recipientSchema = z.object({ id: z.string().min(1).max(80), name: recipientText.trim().min(1).max(256), email: recipientText.trim().email().max(320), role: z.enum(["signer", "cc"]), order: z.number().int().min(1).max(100), authentication: z.literal("email"), tlOwner: z.enum(["claimant", "co-owner"]).optional(), tlRepresentative: z.boolean().optional() }).strict();
export type AvowRecipient = z.infer<typeof recipientSchema>;
// Editable contacts may be unfinished. Never trim, drop or complete their input
// during save/preview: the immutable manifest must retain the exact reviewed row.
export const recipientDraftSchema = recipientSchema.extend({ name: recipientText.max(256), email: recipientText.max(320) });
export type AvowRecipientDraft = z.infer<typeof recipientDraftSchema>;
export const fieldSchema = z.object({ id: z.string().min(1).max(80), recipientId: z.string().min(1).max(80), type: z.enum(["signature", "initials", "name", "date", "text", "checkbox"]), page: z.number().int().min(1).max(250), x: z.number().min(0).max(100), y: z.number().min(0).max(100), width: z.number().min(1).max(100), height: z.number().min(1).max(100), required: z.boolean(), label: z.string().max(256) }).strict().refine(f => f.x + f.width <= 100.001 && f.y + f.height <= 100.001, "Field must fit on its page");
export type AvowField = z.infer<typeof fieldSchema>;
export const attachmentSelectionSchema = z.object({ ccc: z.array(z.string()).max(20), license: z.array(z.string()).max(20), registration: z.array(z.string()).max(20), title: z.array(z.string()).max(20), poa: z.array(z.string()).max(1), document: z.array(z.string()).max(20) }).strict();
export type AttachmentSelection = z.infer<typeof attachmentSelectionSchema>;
export const emptyAttachments = (): AttachmentSelection => ({ ccc: [], license: [], registration: [], title: [], poa: [], document: [] });
export const workspaceDraftSchema = z.object({ tl: tlDraftSchema.nullable(), recipients: z.array(recipientDraftSchema).max(30), fields: z.array(fieldSchema).max(200), routing: z.enum(["sequential", "parallel", "mixed"]), attachments: attachmentSelectionSchema, composition: compositionSchema.optional(), workflow: workflowSnapshotSchema.optional() }).strict();
export type AvowDraft = z.infer<typeof workspaceDraftSchema>;
export function avowDraftValidationMessage(error: z.ZodError): string {
  return Array.from(new Set(error.issues.map(issue => {
    const path = issue.path[0] === "draft" ? issue.path.slice(1) : issue.path;
    if (path[0] === "recipients" && typeof path[1] === "number") {
      const label = path[2] === "name" ? "full name (up to 256 characters, without control characters)" : path[2] === "email" ? "email (up to 320 characters, without control characters)" : "ID, role, signing order and email-link authentication";
      return `Recipient ${path[1] + 1}: Review the ${label}. Blank or unfinished names and emails can be saved; unsupported settings cannot.`;
    }
    if (path[0] === "recipients") return "Use at most 30 recipients, with supported contact and signing settings.";
    if (path[0] === "fields") return "Review the signing fields: supported type, recipient, page and in-page position are required.";
    if (path[0] === "routing") return "Choose sequential, parallel or by-stage signing order.";
    if (path[0] === "attachments") return "Review the selected attachment slots and file counts.";
    if (path[0] === "tl") return "Review the total-loss draft fields and settlement adjustments.";
    return "Review the draft settings and remove unsupported fields.";
  }))).join(" ");
}
export type AvowAsset = { id: string; slot: AttachmentSlot; filename: string; mimeType: string; size: number; pages: number; sha256: string; url: string; createdAt: number };
/** Server-generated proof of explicit TL field finalization; absent on working/legacy PDFs. */
export type AvowTLFieldCheckpoint = { version: 1; versionId: string; sha256: string; sourceRevision: number; confirmedByUserId: number; confirmedAt: number };
export type AvowVersion = { id: string; number: number; sha256: string; size: number; pages: number; filename: string; url: string; revision: number; createdAt: number; build: string; suggestedFields?: Omit<AvowField, "id" | "recipientId">[]; tlFieldCheckpoint?: AvowTLFieldCheckpoint };
export type AvowEvent = { id: string; type: string; description: string; occurredAt: number; actorName: string | null };
export type AvowDocument = { canDeleteDraft?: boolean; id: string; avowId: string; kind: "total_loss" | "standalone"; title: string; claimNumber: string | null; revision: number; status: "draft" | "preview_ready"; draft: AvowDraft; assets: AvowAsset[]; versions: AvowVersion[]; currentVersion: AvowVersion | null; events: AvowEvent[]; createdAt: number; updatedAt: number };
export type AvowSummaryRequest = {
  id: string;
  versionNumber: number;
  status: import("./avowprintNative").AvowRequestStatus;
  createdAt: number;
  expiresAt: number;
  isCurrentVersion: boolean;
};
export type AvowSummaryCompletion = {
  id: string;
  versionNumber: number;
  completedAt?: number;
  completedUrl?: string;
  auditUrl?: string;
};
/** List-only metadata. Draft state stays independent of immutable request history.
 * No snapshots, recipients, signer links, tokens or storage keys belong here. */
export type AvowSummarySigning = {
  latestRequest?: AvowSummaryRequest;
  latestCompleted?: AvowSummaryCompletion;
  awaitingSignatures: boolean;
};
export type AvowLibraryScope = "my_files" | "team_completed" | "team_files";
export type AvowSummary = Pick<
  AvowDocument,
  | "id"
  | "avowId"
  | "kind"
  | "title"
  | "claimNumber"
  | "revision"
  | "createdAt"
  | "updatedAt"
> & {
  status: "draft" | "preview_ready" | "completed";
  signing?: AvowSummarySigning;
  /** Personal-list hint only; deletion rechecks ownership and all retained history. */
  canDeleteDraft?: boolean;
  /** Team rows identify a completed request, never an editable document. */
  viewOnly?: true;
  ownerName?: string;
};
// Draft-only endpoint compatibility. Runtime native signing readiness is reported
// by avowprintSigning.readiness, not by a hosted-provider selection switch.
export const signingReadiness = { enabled: false as const, engine: "native" as const, reasons: ["Use the native AvowPrint signing service to check its configured seal and shared email sender.", "The draft-only endpoint never dispatches signing invitations."] };

/** Strict decimal input: no exponent, partial parse, negative or silent clamping. */
export function cents(value: string, label = "Amount"): number {
  const cleaned = value.trim().replace(/[$,]/g, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) throw new Error(`${label} must be a nonnegative amount with at most two decimals.`);
  const [whole, fraction = ""] = cleaned.split(".");
  const result = BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
  if (result > BigInt(Number.MAX_SAFE_INTEGER) || result > BigInt(10000000000)) throw new Error(`${label} is too large.`);
  return Number(result);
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
  const parsed = tlSettlementAdjustmentsSchema.safeParse(draft.settlementAdjustments ?? []);
  if (!parsed.success) throw new Error(`Review settlement adjustments: ${parsed.error.issues.map(issue => issue.message).join(" ")}`);
  const adjustments = parsed.data.map(row => ({ ...row, cents: cents(row.amount, `Adjustment “${row.label}”`) }));
  // The reviewed CCC adjusted ACV already contains sourced valuation adjustments.
  // Custom rows never enter that value, the salvage calculation, or the tax basis.
  const subtotal = BigInt(taxable) + BigInt(tax) + BigInt(fee);
  const net = adjustments.reduce((sum, row) => sum + BigInt(row.cents) * BigInt(row.type === "addition" ? 1 : -1), BigInt(0));
  const total = subtotal + net;
  if (total > BigInt(Number.MAX_SAFE_INTEGER) || total < BigInt(-Number.MAX_SAFE_INTEGER)) throw new Error("Settlement amount is too large to calculate safely.");
  if (total < BigInt(0)) throw new Error("Settlement amount cannot be negative. Reduce a post-tax deduction or review the vehicle value.");
  return { value, cccAdjustedACV: value, salvage, taxable, tax, fee, subtotal: Number(subtotal), adjustments, adjustmentNet: Number(net), total: Number(total), taxRate: Number(rate).toFixed(3) };
}
export const tlMoney = (amount: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount / 100);
export function validateTLDraft(draft: TLDraft): string[] {
  const errors: string[] = [];
  for (const [key, label] of [["claimantName", "Claimant name"], ["street", "Street address"], ["city", "City"], ["state", "Mailing state"], ["zip", "ZIP"], ["claimNumber", "Full claim number"], ["vehicle", "Vehicle"], ["claimState", "Claim state"], ["operatorName", "Named operator"], ["handlerName", "Handler"], ["salutation", "Salutation name"]] as const) if (!draft[key].trim()) errors.push(`${label} is required.`);
  if (hasTLCoOwner(draft)) {
    for (const [key, label] of [["coOwnerName", "Co-owner full legal name"], ["coOwnerStreet", "Co-owner street address"], ["coOwnerCity", "Co-owner city"], ["coOwnerState", "Co-owner state"], ["coOwnerZip", "Co-owner ZIP code"]] as const) if (!draft[key].trim()) errors.push(`${label} is required.`);
    if (!z.string().email().safeParse(draft.coOwnerEmail?.trim() ?? "").success) errors.push("A valid co-owner email is required.");
  }
  for (const [value, label] of [[draft.letterDate, "Letter date"], [draft.dateOfLoss, "Date of loss"]]) { const parsed = new Date(`${value}T12:00:00Z`); if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) errors.push(`${label} must be a valid date.`); }
  if (!/^[A-HJ-NPR-Z0-9]{17}$/i.test(draft.vin)) errors.push("VIN must be 17 characters, without I, O or Q.");
  if (draft.variant === "4" && !draft.storageFacility.trim()) errors.push("Storage facility name and address are required for variant 4.");
  if (isTLPoaRequired(draft) && draft.mileage && !/^\d+$/.test(draft.mileage)) errors.push("Mileage must be whole miles, without tenths.");
  if (hasTLPoaRepresentative(draft) && !z.string().email().safeParse(draft.poaRepresentativeEmail!.trim()).success) errors.push("Enter a valid Maryland POA representative email.");
  try { calculateTL(draft); } catch (error) { errors.push((error as Error).message); }
  return errors;
}
export function validateRecipientForSend(recipient: AvowRecipientDraft, index: number): string[] {
  const result = recipientSchema.safeParse(recipient);
  const prefix = `Recipient ${index + 1}${recipient.role === "cc" ? " (copy only)" : ""}:`;
  const errors: string[] = [];
  if (!result.success) {
    const keys = new Set(result.error.issues.map(issue => issue.path[0]));
    if (keys.has("name")) errors.push(`${prefix} Enter a full name (1–256 characters, without control characters), or remove this unused row.`);
    if (keys.has("email")) errors.push(`${prefix} Enter a valid email address (up to 320 characters, without control characters), or remove this unused row.`);
    if (Array.from(keys).some(key => key !== "name" && key !== "email")) errors.push(`${prefix} Review the recipient ID, role, signing order and email-link authentication; remove unsupported settings.`);
  }
  // Do not normalize a frozen manifest after review. The handler must explicitly
  // correct surrounding spaces and generate/review a fresh version before send.
  if (typeof recipient.name === "string" && recipient.name !== recipient.name.trim()) errors.push(`${prefix} Remove spaces before or after the full name, then generate and review a fresh preview.`);
  if (typeof recipient.email === "string" && recipient.email !== recipient.email.trim()) errors.push(`${prefix} Remove spaces before or after the email address, then generate and review a fresh preview.`);
  return errors;
}
export function validateSigningFields(recipients: AvowRecipientDraft[], fields: AvowField[], pages: number): string[] {
  const errors: string[] = []; const ids = new Set<string>();
  recipients.forEach((recipient, index) => errors.push(...validateRecipientForSend(recipient, index)));
  recipients.forEach(r => { if (ids.has(r.id)) errors.push("Recipient IDs must be unique."); ids.add(r.id); });
  if (!recipients.some(r => r.role === "signer")) errors.push("Add at least one signer.");
  const seen = new Set<string>();
  for (const field of fields) { const recipient = recipients.find(r => r.id === field.recipientId); if (!recipient || recipient.role !== "signer") errors.push("Every field must belong to a signing recipient, not a copy-only recipient."); if (field.page > pages) errors.push("A field is outside this PDF."); if (seen.has(field.id)) errors.push("Field IDs must be unique."); seen.add(field.id); }
  recipients.forEach((signer, index) => { if (signer.role === "signer" && !fields.some(f => f.recipientId === signer.id && f.type === "signature" && f.required)) errors.push(`${signer.name.trim() || `Recipient ${index + 1}`} needs a required signature field.`); });
  return Array.from(new Set(errors));
}

const identity = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();

export function hasTLPoaRepresentative(draft: TLDraft): boolean {
  return isTLPoaRequired(draft) && resolveTLPoaMode(draft) === "maryland" && !!draft.poaRepresentativeEmail?.trim();
}
function representativeRecipient(draft: AvowDraft): AvowRecipient | undefined {
  if (!draft.tl || !hasTLPoaRepresentative(draft.tl)) return undefined;
  const matches = draft.recipients.filter(r => r.role === "signer" && !r.tlOwner &&
    identity(r.name) === identity(TL_POA_REPRESENTATIVE.name) &&
    identity(r.email) === identity(draft.tl!.poaRepresentativeEmail!));
  return matches.length === 1 ? matches[0] : undefined;
}
const representativeSuggestion = (field: TLSuggestedField) => /representative/i.test(field.label);

/** Preserve legacy co-owner drafts; an explicit No retains but excludes cached details. */
export function hasTLCoOwner(draft: TLDraft): boolean {
  return draft.hasCoOwner ?? [draft.coOwnerName, draft.coOwnerStreet, draft.coOwnerCity, draft.coOwnerState, draft.coOwnerZip, draft.coOwnerEmail ?? ""].some(value => !!value.trim());
}

type TLSuggestedField = Omit<AvowField, "id" | "recipientId">;
function ownerRecipient(draft: AvowDraft, coOwner: boolean): AvowRecipient | undefined {
  if (!draft.tl) return undefined;
  const name = coOwner ? draft.tl.coOwnerName : draft.tl.claimantName;
  const email = coOwner ? draft.tl.coOwnerEmail ?? "" : draft.tl.claimantEmail;
  // Older solo drafts may have the email only in the recipient panel. Resolve a
  // unique named claimant, without assigning to an arbitrary first signer.
  const legacySolo = !coOwner && !hasTLCoOwner(draft.tl) && !email.trim();
  const matches = draft.recipients.filter(r => r.role === "signer" && identity(r.name) === identity(name) && (legacySolo || identity(r.email) === identity(email)));
  return matches.length === 1 ? matches[0] : undefined;
}

/** Explicit handler action: carry the owners, keeping custom signers, stages and copies. */
export function syncTLOwnerRecipients(draft: AvowDraft): AvowDraft {
  if (!draft.tl) return draft;
  const tl = draft.tl;
  let recipients = [...draft.recipients];
  let fields = [...draft.fields];
  // Retire obsolete renderer-bound POA placements, not arbitrary manual fields
  // on the source page now occupying page 3. Cached form details stay in the draft.
  if (!isTLPoaRequired(tl)) fields = fields.filter(f => !(f.page === 3 &&
    /^Maryland POA — (?:Owner's Signature|Co-Owner's Signature|co-Owner's Signature)(?: Date)?$/.test(f.label) &&
    (f.type === "signature" || f.type === "date")));
  if (!hasTLCoOwner(tl)) {
    const managed = new Set(recipients.filter(r => r.id === "co-owner" || r.tlOwner === "co-owner").map(r => r.id));
    recipients = recipients.filter(r => !managed.has(r.id));
    fields = fields.filter(f => !managed.has(f.recipientId));
  }
  for (const coOwner of [false, ...(hasTLCoOwner(tl) ? [true] : [])]) {
    const name = (coOwner ? tl.coOwnerName : tl.claimantName).trim();
    const email = (coOwner ? tl.coOwnerEmail ?? "" : tl.claimantEmail).trim();
    if (!name || !z.string().email().safeParse(email).success) continue;
    const managedId = coOwner ? "co-owner" : "claimant";
    const matches = recipients.filter(r => identity(r.name) === identity(name) && identity(r.email) === identity(email));
    // Reuse an existing exact recipient, never assume the first signer is the owner.
    // A retained binding also follows subsequent corrections to name or email.
    const current = recipients.find(r => r.tlOwner === managedId) ?? recipients.find(r => r.id === managedId) ?? (matches.length === 1 ? matches[0] : undefined);
    const next: AvowRecipient = { id: current?.id ?? managedId, name, email, role: "signer", order: current?.order ?? (coOwner ? 2 : 1), authentication: "email", tlOwner: managedId };
    if (current) recipients = recipients.map(r => r.id === current.id ? next : r);
    else recipients.push(next);
  }
  if (!hasTLPoaRepresentative(tl)) {
    const managed = new Set(recipients.filter(r => r.tlRepresentative).map(r => r.id));
    recipients = recipients.filter(r => !managed.has(r.id));
    fields = fields.filter(f => !managed.has(f.recipientId));
  } else {
    const email = tl.poaRepresentativeEmail!.trim();
    if (z.string().email().safeParse(email).success) {
      const matches = recipients.filter(r => !r.tlOwner && identity(r.name) === identity(TL_POA_REPRESENTATIVE.name) && identity(r.email) === identity(email));
      const current = recipients.find(r => r.tlRepresentative && !r.tlOwner) ?? (matches.length === 1 ? matches[0] : undefined);
      const id = current?.id ?? (recipients.some(r => r.id === "poa-representative") ? crypto.randomUUID() : "poa-representative");
      const next: AvowRecipient = { id, name: TL_POA_REPRESENTATIVE.name, email, role: "signer", order: current?.order ?? (hasTLCoOwner(tl) ? 3 : 2), authentication: "email", tlRepresentative: true };
      if (current) recipients = recipients.map(r => r.id === current.id ? next : r);
      else recipients.push(next);
    }
  }
  return { ...draft, recipients, fields };
}

/** Assign the frozen renderer's fields to the correct full name/email identity. */
export function addSuggestedTLOwnerFields(draft: AvowDraft, suggestions: TLSuggestedField[]): AvowDraft {
  if (!draft.tl) return draft;
  const next = syncTLOwnerRecipients(draft);
  const additions: AvowField[] = [];
  for (const field of suggestions) {
    if (!isTLPoaRequired(next.tl!) && field.page > 2) continue;
    const representative = representativeSuggestion(field);
    const coOwner = /co-owner/i.test(field.label);
    if (coOwner && !hasTLCoOwner(next.tl!)) continue;
    const recipient = representative ? representativeRecipient(next) : ownerRecipient(next, coOwner);
    if (!recipient) continue;
    const prior = next.fields.find(f => f.label === field.label && f.page === field.page);
    additions.push({ ...field, id: prior?.id ?? crypto.randomUUID(), recipientId: recipient.id });
  }
  return { ...next, fields: [...next.fields.filter(f => !additions.some(a => a.label === f.label && a.page === f.page)), ...additions] };
}

/** The renderer owns the signing area, not the editor's field ID, label or size.
 * A manually sized field may occupy that area without copying its entire box.
 * Signature tools start at 120 x 24 points; native lines are often 19 points
 * tall. Permit that compact mark around the same line, not an arbitrary box
 * merely touching it. Keep horizontal/role separation and contain other types.
 * Physical signature minimums and in-page geometry are checked separately.
 */
function fitsTLSigningArea(field: AvowField, area: TLSuggestedField): boolean {
  const keys = ["x", "y", "width", "height"] as const;
  if (!keys.every(key => Number.isFinite(field[key]) && Number.isFinite(area[key])) ||
    field.width < 1 || field.height < 1 || area.width <= 0 || area.height <= 0) return false;
  const tolerance = 0.02;
  if (field.x < area.x - tolerance || field.x + field.width > area.x + area.width + tolerance) return false;
  const bottom = field.y + field.height, areaBottom = area.y + area.height;
  if (field.y >= area.y - tolerance && bottom <= areaBottom + tolerance) return true;
  if (field.type !== "signature") return false;
  const overlap = Math.min(bottom, areaBottom) - Math.max(field.y, area.y);
  return field.height <= area.height * 1.6 + tolerance &&
    field.y >= area.y - area.height * 0.6 - tolerance &&
    bottom <= areaBottom + area.height * 0.6 + tolerance &&
    overlap + tolerance >= Math.min(field.height, area.height) * 0.75;
}

/**
 * New co-owner requests cover BOTH owners on the letter/release and, only when
 * Whip acquires the vehicle, the POA. This is
 * checked again by the server against the immutable renderer manifest, not a
 * browser label or an arbitrarily placed signature elsewhere in the packet.
 * Existing sent requests/history and the single-owner flow are untouched.
 */
export function validateTLCoOwnerSigning(draft: AvowDraft, suggestions: TLSuggestedField[], pages: number): string[] {
  const representativeErrors = validateTLPoaRepresentativeSigning(draft, suggestions, pages);
  if (!draft.tl || !hasTLCoOwner(draft.tl)) return representativeErrors;
  const errors = [...validateTLDraft(draft.tl), ...representativeErrors];
  if (!z.string().email().safeParse(draft.tl.claimantEmail.trim()).success) errors.push("A valid claimant email is required for both owners to sign.");
  const poaRequired = isTLPoaRequired(draft.tl);
  if (pages < (poaRequired ? 3 : 2)) errors.push(poaRequired ? "Generate the full settlement letter, release and power of attorney before sending." : "Generate the full settlement letter and release before sending.");
  const claimant = ownerRecipient(draft, false), coOwner = ownerRecipient(draft, true);
  if (!claimant) errors.push("Add exactly one claimant signer matching the claimant’s full legal name and email.");
  if (!coOwner) errors.push("Add exactly one co-owner signer matching the co-owner’s full legal name and email; copy-only is not signing.");
  if (claimant && coOwner && claimant.id === coOwner.id) errors.push("Claimant and co-owner must be separate signing recipients.");
  const maryland = resolveTLPoaMode(draft.tl) === "maryland";
  const documents = ["Settlement letter", "General Release", "Power of attorney"];
  for (const [co, recipient] of [[false, claimant], [true, coOwner]] as const) {
    if (!recipient) continue;
    for (const page of poaRequired ? [1, 2, 3] : [1, 2]) {
      const types: AvowField["type"][] = page < 3 ? ["signature", "date", "name"] : ["signature", "date"];
      for (const type of types) {
        const expected = suggestions.filter(s => !representativeSuggestion(s) && s.page === page && s.type === type && /co-owner/i.test(s.label) === co);
        // Uploaded mode keeps the genuine selected form. The handler places the
        // two owners' required signature/date fields on page 3 manually.
        const manualPoa = page === 3 && !maryland;
        if (!manualPoa && expected.length !== 1) {
          errors.push(poaRequired ? "Generate a fresh co-owner packet with separate owner fields on all three documents." : "Generate a fresh co-owner packet with separate owner fields on the letter and release.");
          continue;
        }
        const present = draft.fields.some(f => f.recipientId === recipient.id && f.required && f.page === page && f.type === type && (manualPoa || fitsTLSigningArea(f, expected[0])));
        if (!present) errors.push(`${co ? "Co-owner" : "Claimant"} needs a required ${type === "name" ? "printed name" : type} field on the ${documents[page - 1]}${manualPoa ? " (place it on the approved state form)" : " at its suggested signing line"}.`);
      }
    }
  }
  return Array.from(new Set(errors));
}

/** All new TL sends cover every owner execution line; existing sent snapshots stay unchanged. */
export function validateTLRequiredSigning(draft: AvowDraft, suggestions: TLSuggestedField[], pages: number): string[] {
  if (!draft.tl) return [];
  if (hasTLCoOwner(draft.tl)) return validateTLCoOwnerSigning(draft, suggestions, pages);
  const errors = validateTLPoaRepresentativeSigning(draft, suggestions, pages);
  const claimant = ownerRecipient(draft, false);
  if (!claimant) errors.push("Add exactly one claimant signer matching the claimant’s full legal name and email.");
  const poaRequired = isTLPoaRequired(draft.tl);
  if (pages < (poaRequired ? 3 : 2)) errors.push(poaRequired ? "Generate the full settlement letter, release and power of attorney before sending." : "Generate the full settlement letter and release before sending.");
  const maryland = resolveTLPoaMode(draft.tl) === "maryland";
  const documents = ["Settlement letter", "General Release", "Power of attorney"];
  for (const page of poaRequired ? [1, 2, 3] : [1, 2]) {
    const types: AvowField["type"][] = page < 3 ? ["signature", "date", "name"] : ["signature", "date"];
    for (const type of types) {
      const expected = suggestions.filter(s => !representativeSuggestion(s) && !/co-owner/i.test(s.label) && s.page === page && s.type === type);
      const manualPoa = page === 3 && !maryland;
      if (!manualPoa && expected.length !== 1) {
        errors.push(poaRequired ? "Generate a fresh Total Loss packet with owner fields on the letter, release and power of attorney." : "Generate a fresh Total Loss packet with owner fields on the letter and release.");
        continue;
      }
      if (claimant && !draft.fields.some(f => f.recipientId === claimant.id && f.required && f.page === page && f.type === type &&
        (manualPoa || fitsTLSigningArea(f, expected[0])))) {
        errors.push(`Claimant needs a required ${type === "name" ? "printed name" : type} field on the ${documents[page - 1]}${manualPoa ? " (place it on the approved state form)" : " at its suggested signing line"}.`);
      }
    }
  }
  return Array.from(new Set(errors));
}

/** Validate the frozen Maryland execution lines, never an owner's signature or an arbitrary page. */
export function validateTLPoaRepresentativeSigning(draft: AvowDraft, suggestions: TLSuggestedField[], pages: number): string[] {
  if (!draft.tl || !hasTLPoaRepresentative(draft.tl)) return [];
  const errors: string[] = [];
  if (!z.string().email().safeParse(draft.tl.poaRepresentativeEmail!.trim()).success) errors.push("Enter a valid Maryland POA representative email.");
  const recipient = representativeRecipient(draft);
  if (!recipient) errors.push("Add exactly one Maryland POA representative signer matching Samantha Stone and the entered email; the representative cannot be an owner or copy-only recipient.");
  if (pages < 3) errors.push("Generate the Maryland POA before adding its representative signing fields.");
  for (const type of ["signature", "date", "text"] as const) {
    const expected = suggestions.filter(s => representativeSuggestion(s) && s.page === 3 && s.type === type);
    if (expected.length !== 1) {
      errors.push("Generate a fresh packet with the Maryland POA representative signature, execution capacity and date fields.");
      continue;
    }
    if (recipient && !draft.fields.some(f => f.recipientId === recipient.id && f.required && f.page === 3 && f.type === type &&
      fitsTLSigningArea(f, expected[0]))) {
      errors.push(`The Maryland POA representative needs a required ${type === "text" ? "execution capacity" : type} field at its suggested signing line.`);
    }
  }
  return Array.from(new Set(errors));
}
