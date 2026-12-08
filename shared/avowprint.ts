import { z } from "zod";

export const AVOWPRINT_BUILD = "2026-12-08-co-owner-v1";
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
  // Absent on legacy drafts: infer the old POA co-owner data, without injecting
  // defaults into an immutable historical manifest during schema parsing.
  hasCoOwner: z.boolean().optional(), coOwnerEmail: z.string().max(320).optional(),
  notActualMileage: z.boolean(), excessMileage: z.boolean(),
  // No schema default: immutable legacy snapshots retain their original state-based POA.
  poaMode: z.enum(["maryland", "uploaded"]).optional(),
  poaFormName: text, poaFormNumber: text,
  unavailable: z.object({ ccc: text, license: text, registration: text, title: text }),
  edits: z.record(z.string(), z.string().max(12000)),
}).strict();
export type TLDraft = z.infer<typeof tlDraftSchema>;
export const MARYLAND_POA_FORM = { poaFormName: "Restricted Power of Attorney", poaFormNumber: "VR-470 (12-25)" } as const;
/** Match the original renderer's claim-state rule only when no explicit choice exists. */
export function resolveTLPoaMode(draft: TLDraft): "maryland" | "uploaded" {
  const state = draft.claimState.trim();
  return draft.poaMode ?? (/^MD$/i.test(state) || state === "Maryland" ? "maryland" : "uploaded");
}
export function initialTLDraft(date = new Date().toISOString().slice(0, 10)): TLDraft {
  return { variant: "1", letterDate: date, claimantName: "", street: "", city: "", state: "MD", zip: "", claimantEmail: "", salutation: "", claimNumber: "", dateOfLoss: "", vehicle: "", vin: "", claimState: "MD", adjustedValue: "", taxRate: "", dmvFee: "0.00", salvage: "", handlerName: "Giovanni Cabrera", operatorName: "", storageFacility: "", vehicleMake: "", modelYear: "", titleNumber: "", mileage: "", hasCoOwner: false, coOwnerEmail: "", coOwnerName: "", coOwnerStreet: "", coOwnerCity: "", coOwnerState: "", coOwnerZip: "", notActualMileage: false, excessMileage: false, poaMode: "maryland", ...MARYLAND_POA_FORM, unavailable: { ccc: "", license: "", registration: "", title: "" }, edits: {} };
}
export const recipientSchema = z.object({ id: z.string().min(1).max(80), name: z.string().trim().min(1).max(256), email: z.string().trim().email().max(320), role: z.enum(["signer", "cc"]), order: z.number().int().min(1).max(100), authentication: z.literal("email"), tlOwner: z.enum(["claimant", "co-owner"]).optional() }).strict();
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
export type AvowLibraryScope = "my_files" | "team_completed";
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
  if (hasTLCoOwner(draft)) {
    for (const [key, label] of [["coOwnerName", "Co-owner full legal name"], ["coOwnerStreet", "Co-owner street address"], ["coOwnerCity", "Co-owner city"], ["coOwnerState", "Co-owner state"], ["coOwnerZip", "Co-owner ZIP code"]] as const) if (!draft[key].trim()) errors.push(`${label} is required.`);
    if (!z.string().email().safeParse(draft.coOwnerEmail?.trim() ?? "").success) errors.push("A valid co-owner email is required.");
  }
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

const identity = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();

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
  return { ...draft, recipients, fields };
}

/** Assign the frozen renderer's fields to the correct full name/email identity. */
export function addSuggestedTLOwnerFields(draft: AvowDraft, suggestions: TLSuggestedField[]): AvowDraft {
  if (!draft.tl) return draft;
  const next = syncTLOwnerRecipients(draft);
  const additions: AvowField[] = [];
  for (const field of suggestions) {
    const coOwner = /co-owner/i.test(field.label);
    if (coOwner && !hasTLCoOwner(next.tl!)) continue;
    const recipient = ownerRecipient(next, coOwner);
    if (!recipient) continue;
    const prior = next.fields.find(f => f.label === field.label && f.page === field.page);
    additions.push({ ...field, id: prior?.id ?? crypto.randomUUID(), recipientId: recipient.id });
  }
  return { ...next, fields: [...next.fields.filter(f => !additions.some(a => a.label === f.label && a.page === f.page)), ...additions] };
}

/**
 * New co-owner requests must cover BOTH owners on all three documents. This is
 * checked again by the server against the immutable renderer manifest, not a
 * browser label or an arbitrarily placed signature elsewhere in the packet.
 * Existing sent requests/history and the single-owner flow are untouched.
 */
export function validateTLCoOwnerSigning(draft: AvowDraft, suggestions: TLSuggestedField[], pages: number): string[] {
  if (!draft.tl || !hasTLCoOwner(draft.tl)) return [];
  const errors = validateTLDraft(draft.tl);
  if (!z.string().email().safeParse(draft.tl.claimantEmail.trim()).success) errors.push("A valid claimant email is required for both owners to sign.");
  if (pages < 3) errors.push("Generate the full settlement letter, release and power of attorney before sending.");
  const claimant = ownerRecipient(draft, false), coOwner = ownerRecipient(draft, true);
  if (!claimant) errors.push("Add exactly one claimant signer matching the claimant’s full legal name and email.");
  if (!coOwner) errors.push("Add exactly one co-owner signer matching the co-owner’s full legal name and email; copy-only is not signing.");
  if (claimant && coOwner && claimant.id === coOwner.id) errors.push("Claimant and co-owner must be separate signing recipients.");
  const maryland = resolveTLPoaMode(draft.tl) === "maryland";
  const documents = ["Settlement letter", "General Release", "Power of attorney"];
  for (const [co, recipient] of [[false, claimant], [true, coOwner]] as const) {
    if (!recipient) continue;
    for (const page of [1, 2, 3]) {
      const types: AvowField["type"][] = page < 3 ? ["signature", "date", "name"] : ["signature", "date"];
      for (const type of types) {
        const expected = suggestions.filter(s => s.page === page && s.type === type && /co-owner/i.test(s.label) === co);
        // Uploaded mode keeps the genuine selected form. The handler places the
        // two owners' required signature/date fields on page 3 manually.
        const manualPoa = page === 3 && !maryland;
        if (!manualPoa && expected.length !== 1) {
          errors.push("Generate a fresh co-owner packet with separate owner fields on all three documents.");
          continue;
        }
        const present = draft.fields.some(f => f.recipientId === recipient.id && f.required && f.page === page && f.type === type && (manualPoa || ["x", "y", "width", "height"].every(key => Math.abs(f[key as "x"] - expected[0][key as "x"]) <= 0.02)));
        if (!present) errors.push(`${co ? "Co-owner" : "Claimant"} needs a required ${type === "name" ? "printed name" : type} field on the ${documents[page - 1]}${manualPoa ? " (place it on the approved state form)" : " at its suggested signing line"}.`);
      }
    }
  }
  return Array.from(new Set(errors));
}
