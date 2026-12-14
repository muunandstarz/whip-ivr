import { isFullWhipClaimNumber } from "./insuranceDirect";

/** SOP page 38 is source guidance, not a newly verified legal determination. */
export const STORAGE_SOP_NOTES = "Written to go out at first touch, whether or not we know where the vehicle is. The cutoff date is yours to set and must be a reasonable notice period. The supplied SOP cites Florida 626.9743(8) (notice and 72 hours before ending previously authorized first-party storage payments) and Virginia 14VAC5-400-80(G) (reasonable notice). If we authorized storage, do not use this letter: give separate notice before ending it.";
export type StorageMitigationSopDraft = {
  letterDate: string; claimantName: string; mailingAddress: string; claimNumber: string;
  memberName: string; dateOfLoss: string; vehicle: string; vin: string; handlerName: string;
  cutoffDate: string; priorStorageAuthorized: "" | "no" | "yes"; reasonableNoticeConfirmed: boolean;
};
export function restoreStorageMitigationSop(value: unknown, handlerName = ""): StorageMitigationSopDraft {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const draft: StorageMitigationSopDraft = { letterDate: new Date().toISOString().slice(0, 10), claimantName: "", mailingAddress: "", claimNumber: "", memberName: "", dateOfLoss: "", vehicle: "", vin: "", handlerName, cutoffDate: "", priorStorageAuthorized: "", reasonableNoticeConfirmed: false };
  for (const key of Object.keys(draft) as (keyof StorageMitigationSopDraft)[]) {
    if (key === "reasonableNoticeConfirmed" || key === "priorStorageAuthorized") continue;
    const candidate = source[key];
    if (typeof candidate === "string" && candidate.length <= (key === "mailingAddress" ? 500 : 150) && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(candidate)) (draft[key] as string) = candidate;
  }
  if (source.priorStorageAuthorized === "no" || source.priorStorageAuthorized === "yes") draft.priorStorageAuthorized = source.priorStorageAuthorized;
  // A reopened scalar draft is not evidence of current reasonable-notice review.
  return draft;
}
function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`)) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
}
export function validateStorageMitigationSop(draft: StorageMitigationSopDraft): string[] {
  const errors: string[] = [];
  for (const [key, label] of [["claimantName", "Claimant name"], ["mailingAddress", "Mailing address"], ["memberName", "Our member"], ["vehicle", "Vehicle"], ["handlerName", "Handler name"]] as const) if (!draft[key].trim()) errors.push(`${label} is required.`);
  if (!isFullWhipClaimNumber(draft.claimNumber)) errors.push("Enter the full Whip claim number.");
  if (!validDate(draft.letterDate)) errors.push("Enter a valid letter date.");
  if (!validDate(draft.dateOfLoss) || draft.dateOfLoss > draft.letterDate) errors.push("Enter a valid date of loss no later than the letter date.");
  if (!validDate(draft.cutoffDate) || draft.cutoffDate <= draft.letterDate) errors.push("Set an explicit cutoff date after the letter date; no deadline is assumed.");
  if (!/^[A-HJ-NPR-Z0-9]{17}$/i.test(draft.vin.trim())) errors.push("Enter the vehicle's 17-character VIN.");
  if (draft.priorStorageAuthorized === "yes") errors.push("Do not use this first-touch letter to end storage that Whip previously authorized. Prepare separate notice through the appropriate process.");
  else if (draft.priorStorageAuthorized !== "no") errors.push("Confirm whether Whip previously authorized storage.");
  if (!draft.reasonableNoticeConfirmed) errors.push("Confirm the cutoff gives reasonable notice for the actual claim and applicable requirements.");
  return errors;
}
function date(value: string) { return validDate(value) ? new Date(`${value}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }) : "[date]"; }
export function buildStorageMitigationSopText(draft: StorageMitigationSopDraft) {
  const claimant = draft.claimantName.trim() || "[Claimant name]";
  return `${date(draft.letterDate)}\n${claimant}\n${draft.mailingAddress.trim() || "[Mailing address]"}\n\nClaim No.     ${draft.claimNumber.trim() || "[full claim number]"}\nOur Member    ${draft.memberName.trim() || "[member name]"}\nDate of Loss  ${date(draft.dateOfLoss)}\nVehicle       ${draft.vehicle.trim() || "[year make model]"} · VIN ${draft.vin.trim() || "[VIN]"}\n\nRe: Vehicle storage and towing charges\n\nDear ${claimant},\n\nWe have opened the claim referenced above. Your vehicle may be at a tow yard, storage facility, body shop or other location, and if so, storage charges may be building on it each day.\n\nIt is your responsibility to find out where your vehicle is, to arrange for it to be moved, and to take reasonable steps to limit storage charges. Please do not leave the vehicle where charges continue to build while the claim is being handled.\n\nThis applies whether or not coverage or liability has been confirmed on this claim. Please take reasonable steps to limit further storage charges by ${date(draft.cutoffDate)}. Storage charges that continue after that date may not be reimbursable, subject to applicable law and the circumstances of the claim.\n\nIf you know where the vehicle is, please tell us the name and address of the facility. If you need help getting it released to a repair shop, to another location or to a salvage buyer, contact me and we will help coordinate it. If your vehicle is later determined to be a total loss, we will work with you on its release at that time.\n\nThis letter is not a determination of coverage or liability and does not waive any right or defense of Whip Claims Management.\n\nRespectfully,\n\n${draft.handlerName.trim() || "[Handler name]"}\nClaims Adjuster\nWhip Claims Management\n(855) 906-5949 | claims@drivewhip.com`;
}
export function storageMitigationSopFilename(draft: StorageMitigationSopDraft) { return `Whip-Storage-Mitigation-B-${draft.claimNumber.trim().replace(/[^a-zA-Z0-9_-]/g, "-") || "Draft"}.pdf`; }
