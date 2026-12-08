import { calculateTL, hasTLCoOwner, tlMoney, type TLDraft } from "./avowprint";

/** Stable editor keys. Overrides are already-merged literal text, never interpreted as templates. */
export const tlEditableKeys = ["opening", "value", "middle", "instructions", "acceptance", "release1", "release2", "release3", "release4", "release5", "release6", "release7"] as const;
export type TLEditableKey = typeof tlEditableKeys[number];
export type TLAmountRow = { label: string; amount: string; total?: boolean };
export type TLContent = Record<TLEditableKey, string> & { enclosures: string; amountRows: TLAmountRow[]; handlerName: string; letterDate: string; dateOfLoss: string; claimState: string };

const states: Record<string, string> = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming" };
export function tlStateName(state: string): string { return states[state.trim().toUpperCase()] ?? state.trim(); }
export function tlLongDate(value: string): string {
  if (!value) return "";
  const d = new Date(`${value}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new Error("A settlement date is invalid.");
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(d);
}

/** Source: supplied TLSettlementSpec sections 5 and 7. No external model or legal-text generation. */
export function buildTLContent(draft: TLDraft): TLContent {
  const m = calculateTL(draft), value = tlMoney(m.value), total = tlMoney(m.total), salvage = tlMoney(m.salvage);
  const state = tlStateName(draft.claimState), date = tlLongDate(draft.dateOfLoss);
  // Explicit Maryland choice describes the actual enclosure, not the claim's law.
  // Legacy snapshots keep their original state-based wording without injected defaults.
  const poaPrefix = draft.poaMode === "maryland" ? "Maryland " : draft.poaMode === "uploaded" ? "" : `${state} `;
  const otherInstructions = "To accept, sign below and return this letter with the enclosed General Release of All Claims. Payment will be issued directly to you pending final review once we receive both. Nothing in this letter waives any right or defense available to Metrocars Leasing Corp., all of which are expressly reserved.";
  const keepMiddle = "The vehicle remains your property, and you may keep it, dispose of it, or abandon it of your own free will.";
  const values = {
    "1": `Per the enclosed valuation, the adjusted value of your vehicle is ${value}. Whip Claims Management and Metrocars Leasing Corp. will take possession of the vehicle, so no salvage deduction has been taken. We are tendering ${total}, which includes applicable vehicular tax and the DMV fee, as full and final settlement of your property damage claim arising from this loss.`,
    "2": `Per the enclosed valuation, the adjusted value of your vehicle is ${value}. Whip Claims Management and Metrocars Leasing Corp. will not be taking possession of or recovering the vehicle. Accordingly, we have deducted ${salvage}, representing the estimated salvage value that would have been available had we taken possession of and disposed of the vehicle. We are therefore tendering ${total} as full and final settlement of your property damage claim arising from this loss.`,
    "3": `Per the enclosed valuation, the adjusted value of your vehicle is ${value}. Whip Claims Management and Metrocars Leasing Corp. will not be taking possession of or recovering the vehicle, and no salvage deduction has been taken. We are tendering ${total}, which includes applicable vehicular tax and the DMV fee, as full and final settlement of your property damage claim arising from this loss.`,
    "4": `Per the enclosed valuation, the adjusted value of your vehicle is ${value}. Whip Claims Management and Metrocars Leasing Corp. will not be taking possession of the vehicle and are abandoning any interest in it. Because we are not recovering the vehicle, no salvage deduction has been taken. We are tendering ${total}, which includes applicable vehicular tax and the DMV fee, as full and final settlement of your property damage claim arising from this loss.`,
  };
  const acceptances = {
    "1": `I accept the total loss settlement of ${total}, payable to me, in full and final resolution of all property damage claims arising from this loss. I acknowledge that Whip is taking possession of the vehicle, that no salvage deduction has been taken, and that I have signed the enclosed Power of Attorney so that title can be transferred.`,
    "2": `I accept the total loss settlement of ${total}, payable to me, in full and final resolution of all property damage claims arising from this loss. I acknowledge that the vehicle remains my property, that Whip is not picking up or taking possession of it, and that I may keep, dispose of, or abandon it of my own free will. I acknowledge that a salvage deduction of ${salvage} has been taken.`,
    "3": `I accept the total loss settlement of ${total}, payable to me, in full and final resolution of all property damage claims arising from this loss. I acknowledge that the vehicle remains my property, that Whip is not picking up or taking possession of it, that no salvage deduction has been taken, and that I may keep, dispose of, or abandon it of my own free will.`,
    "4": `I accept the total loss settlement of ${total}, payable to me, in full and final resolution of all property damage claims arising from this loss. I acknowledge that Whip is not taking possession of the vehicle and has abandoned any interest in it, that no salvage deduction has been taken, and that once payment is issued the vehicle and all towing, storage, and disposal charges on it are my responsibility.`,
  };
  const releaseVariants = {
    "1": "Claimant acknowledges that the Releasees are taking possession of the vehicle, that no salvage deduction has been taken from the settlement amount, and that Claimant has signed a Power of Attorney and will sign any further documents reasonably required to transfer title to the vehicle.",
    "2": `Claimant acknowledges that the vehicle remains Claimant’s property, that the Releasees are not picking up or taking possession of it, that a salvage deduction of ${salvage} has been taken from the settlement amount, and that Claimant may keep, dispose of, or abandon the vehicle of Claimant’s own free will.`,
    "3": "Claimant acknowledges that the vehicle remains Claimant’s property, that the Releasees are not picking up or taking possession of it, that no salvage deduction has been taken from the settlement amount, and that Claimant may keep, dispose of, or abandon the vehicle of Claimant’s own free will.",
    "4": `Claimant acknowledges that the Releasees are not taking possession of the vehicle and have abandoned any interest in it, that no salvage deduction has been taken from the settlement amount, that the vehicle is located at ${draft.storageFacility}, and that, once payment is issued, the vehicle and all towing, storage, and disposal charges that accrue on it are Claimant’s sole responsibility, and Claimant may retrieve, sell, or surrender the vehicle of Claimant’s own free will.`,
  };
  const content: TLContent = {
    opening: `Based on our evaluation, your ${draft.vehicle} has been determined to be a total loss. The CCC ONE Market Valuation Report supporting our evaluation is enclosed.`,
    value: values[draft.variant] + (m.adjustments.length ? " Post-tax adjustments below are outside CCC; the tax basis is unchanged." : ""),
    middle: draft.variant === "1" ? `Enclosed is a ${poaPrefix}${draft.poaFormName} ${draft.poaFormNumber}. Please sign and date it so that we can transfer title and take possession of the vehicle.` : draft.variant === "4" ? `The vehicle is currently located at ${draft.storageFacility}. The vehicle remains your property. Once payment is issued, the vehicle and any towing, storage, or disposal charges that accrue on it are your responsibility as the owner, and you may retrieve it, sell it, or surrender it to the facility of your own free will.` : keepMiddle,
    instructions: draft.variant === "1" ? "To accept, sign below and return this letter with the enclosed General Release of All Claims and the signed Power of Attorney. Payment will be issued directly to you pending final review once we receive all three. Nothing in this letter waives any right or defense available to Metrocars Leasing Corp., all of which are expressly reserved." : otherInstructions,
    acceptance: acceptances[draft.variant],
    release1: `KNOW ALL PERSONS BY THESE PRESENTS, that the undersigned, ${draft.claimantName} (“Claimant”), for and in consideration of the sum of ${total}, the receipt and sufficiency of which is hereby acknowledged, does hereby release, acquit, and forever discharge Whip Inc., Metrocars Leasing Corp., Assurant LLC, and Whip Claims Management, and their respective members, drivers, agents, employees, officers, representatives, affiliates, successors, and assigns, together with ${draft.operatorName}, the operator of the vehicle involved in the Incident (collectively, the “Releasees”), from any and all claims, demands, actions, causes of action, damages, costs, expenses, and compensation of any kind whatsoever, whether known or unknown, anticipated or unanticipated, arising out of or in any way connected with the motor vehicle incident that occurred on or about ${date} (the “Incident”), and from any and all other property damage claims of any kind or nature that Claimant has or may have against the Releasees as of the date of this Release.`,
    release2: "This Release is intended to operate as a full, complete, and final settlement of all property damage claims that Claimant has or may have against the Releasees as of the date of execution, including but not limited to vehicle repair costs, total loss settlement, diminished value, loss of use, rental expenses, towing and storage charges, personal property damage, and any and all other property-related damages of any kind, whether currently known or that may later be discovered. Claimant expressly waives any rights or benefits under any statute or common law principle that would otherwise limit the effect of this Release to claims known to exist at the time of execution.",
    release3: `The property at issue is a ${draft.vehicle}, VIN ${draft.vin}. ${releaseVariants[draft.variant]} Claimant represents and warrants that Claimant is the titled owner of the vehicle and that all liens, subrogation interests, and reimbursement claims related to the property at issue, including but not limited to those of insurers, lienholders, and finance companies, have been disclosed. Claimant agrees to satisfy and resolve any such liens or reimbursement obligations from the settlement proceeds and further agrees to indemnify, defend, and hold harmless the Releasees from any claim, demand, or action related to unpaid balances, liens, or reimbursement rights arising from the Incident or otherwise.`,
    release4: "It is understood and agreed that this settlement is the compromise of a disputed claim, and that the payment made is not to be construed as an admission of liability on the part of the Releasees, by whom liability is expressly denied.",
    release5: "Claimant acknowledges that this is a general release intended to resolve all property damage claims of any nature, known or unknown, that Claimant has or may have against the Releasees as of the date of execution, that Claimant has read this Release in its entirety, fully understands its terms, and has executed this Release voluntarily and with the opportunity to consult with counsel of Claimant’s choosing.",
    release6: `This Release shall be governed by and construed in accordance with the laws of the State of ${state}.`,
    release7: "Claimant has signed this Release on the date shown below.",
    enclosures: `Enclosures: CCC ONE Market Valuation Report; General Release of All Claims${draft.variant === "1" ? `; ${poaPrefix}Power of Attorney (${draft.poaFormNumber})` : ""}`,
    amountRows: [
      { label: "Adjusted vehicle value", amount: value },
      ...(draft.variant === "2" ? [{ label: "Less estimated salvage value", amount: `(${salvage})` }] : []),
      { label: `Vehicular tax (${m.taxRate}%)`, amount: tlMoney(m.tax) },
      ...(draft.variant !== "2" ? [{ label: "DMV fee", amount: tlMoney(m.fee) }] : []),
      ...m.adjustments.map(row => ({ label: `${row.label} (post-tax)`, amount: `${row.type === "addition" ? "+" : "−"}${tlMoney(row.cents)}` })),
      { label: "Settlement amount", amount: total, total: true },
    ],
    handlerName: draft.handlerName.trim() || "Giovanni Cabrera", letterDate: tlLongDate(draft.letterDate), dateOfLoss: date, claimState: state,
  };
  if (hasTLCoOwner(draft)) {
    // One joint settlement, not a separate tender to each signer. Keep the approved
    // source wording except for the owner-specific pronouns and claimant scope.
    content.acceptance = content.acceptance
      .replace("I accept", "We jointly accept")
      .replace("payable to me", "payable jointly to us")
      .replaceAll("I acknowledge", "We acknowledge")
      .replace("I have signed", "we have signed")
      .replace("my property", "our property")
      .replace("I may", "we may")
      .replace("my own free will", "our own free will")
      .replace("my responsibility", "our responsibility");
    content.instructions = content.instructions.replace("To accept, sign below", "To accept, both owners must sign below");
    if (draft.variant === "1") content.middle = content.middle.replace("Please sign and date it", "Both owners must sign and date it");
    content.release1 = content.release1
      .replace(`${draft.claimantName} (“Claimant”)`, () => `${draft.claimantName} and ${draft.coOwnerName} (individually and collectively, “Claimant”)`)
      .replace("does hereby release", "do hereby release");
    content.release3 = content.release3.replace("Claimant is the titled owner", "Claimant is a titled owner");
    content.release7 = "Each Claimant has signed this Release on the date shown with that Claimant’s signature below.";
  }
  // Literal user edits are applied last, including intentionally empty paragraphs.
  for (const key of tlEditableKeys) if (Object.prototype.hasOwnProperty.call(draft.edits, key)) content[key] = draft.edits[key];
  return content;
}
