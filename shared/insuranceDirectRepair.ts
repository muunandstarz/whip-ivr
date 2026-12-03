import { z } from "zod";

const fact = z.string().max(180);
const adverseRole = z.enum(["adverse", "unknown"]);
/** Source-supported facts from one transient repair document, not coverage or liability findings. */
export const insuranceDirectRepairFactsSchema = z.object({
  documentKind: z.enum(["repair_invoice", "repair_estimate", "dv_appraisal", "unknown"]),
  claimNumber: fact,
  claimNumberRole: z.enum(["our", "unknown"]),
  // New fields remain optional so existing saved/client facts still parse.
  carrier: fact.optional(),
  carrierRole: adverseRole.optional(),
  carrierClaimNumber: fact.optional(),
  carrierClaimNumberRole: adverseRole.optional(),
  adjuster: fact.optional(),
  adjusterRole: adverseRole.optional(),
  insuredName: fact.optional(),
  insuredNameRole: adverseRole.optional(),
  driver: fact.optional(),
  driverRole: z.enum(["our", "unknown"]).optional(),
  vin: fact,
  vehicle: fact,
  dateOfLoss: fact,
  repairFacility: fact,
  roNumber: fact,
  invoiceNumber: fact,
  invoiceDate: fact,
  estimateDate: fact.optional(),
  estimateDateKind: z.enum(["estimate_written", "document_date", "unknown"]).optional(),
  repairStart: fact,
  repairStartSource: z.enum(["explicit", "estimate_date", "unknown"]).optional(),
  returnedToService: fact,
  repairCompleted: fact,
  repairTotal: fact,
  sourcePages: z.record(z.string(), z.string().max(3)),
  warnings: z.array(z.string().max(240)).max(15),
}).strict();
export type InsuranceDirectRepairFacts = z.infer<typeof insuranceDirectRepairFactsSchema>;

/** Full, recognized Whip market prefixes only; a generic/partial claim is not Whip's. */
export function isRecognizedWhipClaimNumber(value: string): boolean {
  return /^(?:RCK|GA|GB|ATL|CHI|MIA|ORL|PHL|RVA|BOS|DAL|BWI|MD)-\d{4,5}-\d{6}-\d{6}$/i.test(value.trim());
}

export function repairDocumentConflicts(current: { claimNumber: string; vin: string }, facts: InsuranceDirectRepairFacts): string[] {
  const normalize = (value: string) => value.trim().toUpperCase();
  const conflicts: string[] = [];
  if (current.vin.trim() && facts.vin && normalize(current.vin) !== normalize(facts.vin)) conflicts.push("This repair document's VIN does not match this vehicle. Do not apply it to this claim.");
  if (current.claimNumber.trim() && facts.claimNumber && facts.claimNumberRole === "our" && normalize(current.claimNumber) !== normalize(facts.claimNumber)) conflicts.push("This repair document's Whip claim number does not match this claim. Do not apply it.");
  return conflicts;
}

export const REPAIR_PREFILL_FIELDS = [
  ["claimNumber", "Whip claim number"], ["vin", "VIN"], ["vehicle", "Year / make / model"],
  ["dateOfLoss", "Date of loss"], ["repairFacility", "Repair facility"], ["roNumber", "RO number"],
  ["repairStart", "Brought-in date"], ["returnedToService", "Release / returned-to-service date"], ["repairCompleted", "Repair completed date"],
  ["carrier", "Adverse carrier"], ["carrierClaimNumber", "Carrier claim number"], ["adjuster", "Carrier adjuster"],
  ["insuredName", "Carrier's insured"], ["driver", "Whip driver"],
] as const;
export type RepairPrefillField = typeof REPAIR_PREFILL_FIELDS[number][0];
export type RepairPrefillPatch = Partial<Record<RepairPrefillField, string>>;

function applicable(facts: InsuranceDirectRepairFacts, key: RepairPrefillField): boolean {
  if (key === "claimNumber") return facts.claimNumberRole === "our";
  if (key === "carrier") return facts.carrierRole === "adverse";
  if (key === "carrierClaimNumber") return facts.carrierClaimNumberRole === "adverse";
  if (key === "adjuster") return facts.adjusterRole === "adverse";
  if (key === "insuredName") return facts.insuredNameRole === "adverse";
  if (key === "driver") return facts.driverRole === "our";
  return true;
}

/** Apply all source-supported, correctly assigned facts; identity conflicts must be checked by the caller first.
 * Money and document dates are reference-only; only the server-authorized estimate fallback fills repairStart. */
export function automaticRepairPatch(facts: InsuranceDirectRepairFacts): RepairPrefillPatch {
  const patch: RepairPrefillPatch = {};
  for (const [key] of REPAIR_PREFILL_FIELDS) {
    if (facts[key] && applicable(facts, key)) patch[key] = facts[key];
  }
  return patch;
}

/** Legacy selection helper retained for existing callers; new upload flows use automaticRepairPatch. */
export function reviewedRepairPatch(facts: InsuranceDirectRepairFacts, selected: RepairPrefillField[]): RepairPrefillPatch {
  const patch = automaticRepairPatch(facts);
  for (const [key] of REPAIR_PREFILL_FIELDS) if (!selected.includes(key)) delete patch[key];
  return patch;
}
