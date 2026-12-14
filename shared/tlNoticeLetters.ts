/**
 * Source: supplied TotalLossNoticeLettersbyState.pdf, pages 1–9.
 * Letter wording and internal handler notes are transcribed, not legal advice or
 * updated law. PDF line wrapping is removed only in recipient paragraphs.
 * Keep handlerNotes in the editor only; never put them in recipient output.
 */
export type TlNoticeState = "MD" | "GA" | "FL" | "IL" | "VA" | "PA" | "NJ" | "MA" | "TX";

export const TL_NOTICE_STATES: Array<{ code: TlNoticeState; name: string; handlerNotes: string }> = [
  {
    code: "MD", name: "Maryland",
    handlerNotes: `Maryland: title, registration and driver’s license are the standard collection for every Maryland claimant, lien or no lien. The notice block is
COMAR 31.15.12.05 content. It is required in the settlement offer. Because the enclosed valuation shows a value, treat this letter as the offer
for the .03(D) clock (third-party: 10 days from the total loss determination) and keep the block in. If the valuation does not go out with this
letter, take the block out and put it in the offer letter instead. Taxes and transfer fees must be added to the offer (.04).`,
  },
  {
    code: "GA", name: "Georgia",
    handlerNotes: `Initial total loss notice. Goes out with the CCC valuation. Settlement documents (offer, General Release) follow separately, so nothing is
signed yet. Nothing in the state rule below is expressly required at this stage unless noted. Georgia (Ga. Comp. R. & Regs. 120-2-52-.06)
requires no particular written content. The date the offer is made is recorded in the claim file. Taxes, license and transfer fees are included in
the offer up to what the totaled vehicle would have owed. O.C.G.A. 33-6-34 asks for a reasonable written explanation of a compromise offer.
Counsel should confirm whether it is needed here or in the offer letter.`,
  },
  {
    code: "FL", name: "Florida",
    handlerNotes: `Initial total loss notice. Goes out with the CCC valuation. Settlement documents (offer, General Release) follow separately, so nothing is
signed yet. Nothing in the state rule below is expressly required at this stage unless noted. Florida (Fla. Stat. 626.9743) requires no particular
content in this notice. Valuation documents and the basis for any deduction are owed on request only. Deductions must be itemized in dollars.
Sales tax may be deferred until incurred (9). Verify the 2026 amendment bill (SB 1268).`,
  },
  {
    code: "IL", name: "Illinois",
    handlerNotes: `Initial total loss notice. Goes out with the CCC valuation. Settlement documents (offer, General Release) follow separately, so nothing is
signed yet. Nothing in the state rule below is expressly required at this stage unless noted. Illinois (50 Ill. Adm. Code 919.80(c)) is written for
first-party insureds. For a first-party claimant, the Exhibit A notice “Total Loss Automobile Claims” is due within 7 days of the total loss
determination, so it goes in this letter. Delete the bracketed block for a third-party claimant. The offer stage adds: written dealer quotations
with names and locations if quotes were used, the tax and fee reimbursement form, and no “get ready” or dealer-prep deductions.`,
  },
  {
    code: "VA", name: "Virginia",
    handlerNotes: `Initial total loss notice. Goes out with the CCC valuation. Settlement documents (offer, General Release) follow separately, so nothing is
signed yet. Nothing in the state rule below is expressly required at this stage unless noted. Virginia (14VAC5-400-80) requires no particular
content in this notice. The valuation goes to the claimant on request (D). Itemize deductions in dollars (E). Allow reasonable time to receive
payment for a replacement before ending rental or transportation (I).`,
  },
  {
    code: "PA", name: "Pennsylvania",
    handlerNotes: `Initial total loss notice. Goes out with the CCC valuation. Settlement documents (offer, General Release) follow separately, so nothing is
signed yet. Nothing in the state rule below is expressly required at this stage unless noted. Pennsylvania (31 Pa. Code 62.3(d), (e)) requires
written disclosure of the salvage value, the certificate-of-salvage filing requirement, and towing and storage charges as of the appraisal date,
and a copy of the total loss evaluation report to the consumer within 5 working days after the appraisal. Those go in this letter because it is the
first written notice after the appraisal. Appraiser rules, so they apply when our appraisal is done under Chapter 62.`,
  },
  {
    code: "NJ", name: "New Jersey",
    handlerNotes: `Initial total loss notice. Goes out with the CCC valuation. Settlement documents (offer, General Release) follow separately, so nothing is
signed yet. Nothing in the state rule below is expressly required at this stage unless noted. New Jersey (N.J.A.C. 11:3-10.4) applies to third-
party PD from the time liability is reasonably clear (11:2-17.10). Nothing is required in this notice. The itemized valuation (the CCC report)
must be presented no later than payment. The salvage notice goes with the offer, and only if salvage is deducted. The written recourse notice
goes with the settlement draft. 14 working days to comply with the 11:3-10.3 duties.`,
  },
  {
    code: "MA", name: "Massachusetts",
    handlerNotes: `Initial total loss notice. Goes out with the CCC valuation. Settlement documents (offer, General Release) follow separately, so nothing is
signed yet. Nothing in the state rule below is expressly required at this stage unless noted. Massachusetts (211 CMR 133.05(2)) requires a
licensed appraiser’s total loss report on a Division-filed form (internal). If the claimant will keep the vehicle, the salvage bid names, addresses,
estimates and expiration dates go to the claimant with the offer. Nothing is required in this notice. These rules cover insurer-paid repairs on
insured vehicles, so applying them to a third party is best practice.`,
  },
  {
    code: "TX", name: "Texas",
    handlerNotes: `Initial total loss notice. Goes out with the CCC valuation. Settlement documents (offer, General Release) follow separately, so nothing is
signed yet. Nothing in the state rule below is expressly required at this stage unless noted. Texas requires no particular content in this notice.
The owner-retained notice (Tex. Transp. Code 501.0925, 501.1002, TxDMV VTR-436) goes out only if the claimant keeps the vehicle, after
claim payment. The 28 TAC 5.501 repair-rights notice also applies to third-party claimants on vehicle damage claims and goes out separately.`,
  },
];

export type TlNoticeDraft = {
  state: TlNoticeState | "";
  claimantType: "first-party" | "third-party" | "";
  noticeDate: string;
  claimantName: string;
  mailingAddress: string;
  claimNumber: string;
  memberName: string;
  dateOfLoss: string;
  vehicleYear: string;
  vehicleMake: string;
  vehicleModel: string;
  vin: string;
  handlerName: string;
  valuationIncluded: boolean;
  illinoisNoticeIncluded: boolean;
  appraisalDate: string;
  salvageValue: string;
  towingStorageCharges: string;
};

type TextKey = Exclude<keyof TlNoticeDraft, "state" | "claimantType" | "valuationIncluded" | "illinoisNoticeIncluded">;
const textLimits: Record<TextKey, number> = {
  noticeDate: 10, claimantName: 160, mailingAddress: 1000, claimNumber: 120,
  memberName: 160, dateOfLoss: 10, vehicleYear: 4, vehicleMake: 80,
  vehicleModel: 120, vin: 17, handlerName: 160, appraisalDate: 10,
  salvageValue: 32, towingStorageCharges: 32,
};
const stateCodes = new Set<string>(TL_NOTICE_STATES.map(state => state.code));
const hasOwn = (object: object, key: PropertyKey) => Object.prototype.hasOwnProperty.call(object, key);

function cleanText(input: unknown, key: TextKey): string {
  if (typeof input !== "string" || input.length > textLimits[key]) return "";
  const raw = key === "mailingAddress" ? input.replace(/\r\n?/g, "\n") : input;
  // Preserve entered values, not truncations. A corrupt/oversized restored value
  // is cleared so the handler must supply it again instead of using guessed data.
  const controls = key === "mailingAddress" ? /[\x00-\x09\x0b-\x1f\x7f]/ : /[\x00-\x1f\x7f]/;
  if (controls.test(raw) || /[\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(raw)) return "";
  const value = raw.trim();
  if (key === "mailingAddress" && value.split("\n").length > 8) return "";
  return value;
}

export function emptyTlNoticeDraft(handlerName = "", now = new Date()): TlNoticeDraft {
  const noticeDate = Number.isFinite(now.getTime())
    ? `${String(now.getFullYear()).padStart(4, "0")}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
    : "";
  return {
    state: "", claimantType: "", noticeDate, claimantName: "", mailingAddress: "",
    claimNumber: "", memberName: "", dateOfLoss: "", vehicleYear: "", vehicleMake: "",
    vehicleModel: "", vin: "", handlerName: cleanText(handlerName, "handlerName"),
    valuationIncluded: true, illinoisNoticeIncluded: false, appraisalDate: "",
    salvageValue: "", towingStorageCharges: "",
  };
}

/** Accept only own data properties of a plain object; never spread stored input. */
export function restoreTlNoticeDraft(input: unknown, handlerName = ""): TlNoticeDraft {
  const draft = emptyTlNoticeDraft(handlerName);
  if (!input || typeof input !== "object") return draft;
  try {
    if (Array.isArray(input)) return draft;
    const prototype = Object.getPrototypeOf(input);
    if (prototype !== Object.prototype && prototype !== null) return draft;
    const data = (key: keyof TlNoticeDraft): unknown => {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      return descriptor && hasOwn(descriptor, "value") ? descriptor.value : undefined;
    };
    for (const key of Object.keys(textLimits) as TextKey[]) {
      if (hasOwn(input, key)) draft[key] = cleanText(data(key), key);
    }
    const state = data("state"), claimantType = data("claimantType");
    if (typeof state === "string" && stateCodes.has(state)) draft.state = state as TlNoticeState;
    if (claimantType === "first-party" || claimantType === "third-party") draft.claimantType = claimantType;
    // A malformed stored enclosure flag must not assert an attachment exists.
    if (hasOwn(input, "valuationIncluded")) draft.valuationIncluded = data("valuationIncluded") === true;
    draft.illinoisNoticeIncluded = data("illinoisNoticeIncluded") === true;
    return draft;
  } catch {
    // Revoked proxies and throwing property traps are corrupt persisted input.
    return emptyTlNoticeDraft(handlerName);
  }
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validAmount(value: unknown): boolean {
  return typeof value === "string" && Boolean(cleanText(value, "salvageValue")) && /^\d+(?:\.\d{1,2})?$/.test(value.trim());
}

function validNone(value: unknown): boolean {
  return typeof value === "string" && Boolean(cleanText(value, "towingStorageCharges")) && /^none$/i.test(value.trim());
}

/** No floating-point conversion: every entered cent survives exactly. */
function dollars(value: string): string {
  const [integer, fraction = ""] = value.trim().split(".");
  const whole = integer.replace(/^0+(?=\d)/, "");
  return `$${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${fraction.padEnd(2, "0")}`;
}

export function validateTlNoticeDraft(draft: TlNoticeDraft): string[] {
  const errors: string[] = [];
  if (!stateCodes.has(draft.state)) errors.push("Select one of the nine supported states for the total loss notice.");
  if (draft.claimantType !== "" && draft.claimantType !== "first-party" && draft.claimantType !== "third-party") {
    errors.push("Claimant type must be first-party or third-party.");
  }
  const requiredText: Array<[TextKey, string]> = [
    ["claimantName", "Claimant name"], ["mailingAddress", "Mailing address"],
    ["claimNumber", "Full claim number"], ["memberName", "Member name"],
    ["vehicleMake", "Vehicle make"], ["vehicleModel", "Vehicle model"], ["handlerName", "Handler name"],
  ];
  for (const [key, label] of requiredText) {
    const value = draft[key];
    if (typeof value !== "string" || !value.trim()) errors.push(`${label} is required.`);
    else if (value.length > textLimits[key]) errors.push(`${label} must be ${textLimits[key]} characters or fewer.`);
    else if (!cleanText(value, key)) errors.push(`${label} contains unsupported control characters${key === "mailingAddress" ? " or more than 8 address lines" : " or line breaks"}.`);
    else if (/\[[^\]]*\]/.test(value)) errors.push(`${label} must contain the actual value, not a bracketed template placeholder.`);
  }
  if (!validDate(draft.noticeDate)) errors.push("Notice date is required and must be a real calendar date in YYYY-MM-DD format.");
  if (!validDate(draft.dateOfLoss)) errors.push("Date of loss is required and must be a real calendar date in YYYY-MM-DD format.");
  if (typeof draft.vehicleYear !== "string" || draft.vehicleYear.length !== 4 || !/^(?!0000)\d{4}$/.test(draft.vehicleYear)) {
    errors.push("Vehicle year is required and must be four digits (0001–9999).");
  }
  if (typeof draft.vin !== "string" || draft.vin.length !== 17 || !/^[A-HJ-NPR-Z0-9]{17}$/i.test(draft.vin)) {
    errors.push("VIN must contain exactly 17 letters or digits, excluding I, O, and Q.");
  }
  if (typeof draft.valuationIncluded !== "boolean") errors.push("Confirm whether the vehicle valuation is enclosed (true or false).");
  if (typeof draft.illinoisNoticeIncluded !== "boolean") errors.push("Illinois notice enclosure confirmation must be true or false.");
  if (draft.state === "IL") {
    if (draft.claimantType !== "first-party" && draft.claimantType !== "third-party") {
      errors.push("Illinois requires a claimant type: select first-party or third-party.");
    }
    if (draft.claimantType === "first-party" && draft.illinoisNoticeIncluded !== true) {
      errors.push("Illinois first-party notice: attach the actual “Total Loss Automobile Claims” notice and confirm it is enclosed before generating.");
    }
  }
  if (draft.state === "PA") {
    if (!validDate(draft.appraisalDate)) errors.push("Pennsylvania appraisal date is required and must be a real calendar date in YYYY-MM-DD format.");
    if (!validAmount(draft.salvageValue)) errors.push("Pennsylvania salvage value is required: enter a nonnegative dollar amount with at most 2 decimal places (for example, 0.00; no commas or currency signs).");
    if (!validAmount(draft.towingStorageCharges) && !validNone(draft.towingStorageCharges)) {
      errors.push("Pennsylvania towing and storage charges are required: enter a nonnegative dollar amount with at most 2 decimal places, or none (no commas or currency signs).");
    }
    if (draft.valuationIncluded !== true) errors.push("Pennsylvania requires the actual total loss evaluation report to be enclosed; attach it and confirm valuation included before generating.");
  }
  return errors;
}

const opening = "Whip Claims Management is handling the property damage claim referenced above. We have completed our evaluation of the damage to your vehicle. The cost to repair exceeds the value of the vehicle, so we have determined that it is a total loss.";
const valuationSentence = "A copy of the valuation of your vehicle is enclosed.";
const marylandBlock = "You may ask us in writing for any of the following: (1) a copy of the settlement offer; (2) the method used to value your vehicle, including the books, manuals or databases used; (3) a detailed explanation of how the total loss value was calculated, including any value added for options; (4) a list of all deductions from the value; and (5) a copy of the inspection guidelines used to assess your vehicle’s condition at the time of loss. We will respond to a written request within 7 business days. You may reject a settlement offer in writing and make a counteroffer.";
const illinoisSentence = "The notice “Total Loss Automobile Claims” is enclosed. It explains your rights.";

/**
 * Recipient text only. Missing/invalid fields use preview placeholders, never
 * fabricated customer data. Generation must first pass validateTlNoticeDraft
 * and the caller must supply every actual attachment asserted as enclosed.
 * This does not create Exhibit A or include any handler notes/instructions.
 */
export function buildTlNoticeText(draft: TlNoticeDraft): string {
  const stateName = TL_NOTICE_STATES.find(state => state.code === draft.state)?.name || "[State]";
  const text = (key: TextKey, placeholder: string) => cleanText(draft[key], key) || placeholder;
  const date = (key: "noticeDate" | "dateOfLoss" | "appraisalDate", placeholder: string) => validDate(draft[key]) ? draft[key] : placeholder;
  const claimant = text("claimantName", "[Claimant name]");
  const year = typeof draft.vehicleYear === "string" && draft.vehicleYear.length === 4 && /^(?!0000)\d{4}$/.test(draft.vehicleYear) ? draft.vehicleYear : "[year]";
  const vin = typeof draft.vin === "string" && draft.vin.length === 17 && /^[A-HJ-NPR-Z0-9]{17}$/i.test(draft.vin) ? draft.vin : "[VIN]";
  const paragraphs = [
    `Total Loss Notice\n${stateName}`,
    "Whip Claims Management\nP.O. Box 10622 Rockville, MD 20849-0622\n(855) 906-5949 | claims@drivewhip.com",
    `${date("noticeDate", "[Date]")}\n${claimant}\n${text("mailingAddress", "[Mailing address]")}`,
    [
      `Claim No.    ${text("claimNumber", "[full claim number]")}`,
      `Our Member    ${text("memberName", "[member name]")}`,
      `Date of Loss    ${date("dateOfLoss", "[DOL]")}`,
      `Vehicle    ${year} ${text("vehicleMake", "[make]")} ${text("vehicleModel", "[model]")} · VIN ${vin}`,
      // The source paragraph says "as of the date of the appraisal" without a
      // date slot. Identify that date in metadata without rewriting its wording.
      ...(draft.state === "PA" ? [`Appraisal Date    ${date("appraisalDate", "[appraisal date]")}`] : []),
    ].join("\n"),
    "Re: Total loss notice",
    `Dear ${claimant},`,
    opening + (draft.valuationIncluded === true ? ` ${valuationSentence}` : ""),
    "Nothing needs to be signed at this time. Settlement documents will follow separately.",
    "To move your claim forward, please send us the following:\n" + [
      "If there is a loan or lease on the vehicle, the name of your lienholder and your account number with them.",
      "A copy of your driver’s license.",
      "The title to the vehicle, if you have it. If a lienholder holds the title, we will request it from them.",
      "A copy of your current registration.",
    ].map(line => `  ${line}`).join("\n"),
    "You may send these by reply to claims@drivewhip.com or by calling the number below. Please include your claim number.",
  ];
  if (draft.state === "MD" && draft.valuationIncluded === true) paragraphs.push(marylandBlock);
  if (draft.state === "IL" && draft.claimantType === "first-party" && draft.illinoisNoticeIncluded === true) paragraphs.push(illinoisSentence);
  if (draft.state === "PA") {
    const salvage = validAmount(draft.salvageValue) ? dollars(draft.salvageValue) : "[$]";
    const towing = validAmount(draft.towingStorageCharges) ? dollars(draft.towingStorageCharges)
      : validNone(draft.towingStorageCharges) ? "none" : "[$ or none]";
    paragraphs.push(`As of the date of the appraisal, the salvage value of your vehicle is ${salvage} and towing and storage charges are ${towing}. Pennsylvania law requires a certificate of salvage to be filed for a vehicle that is a total loss. The total loss evaluation report is enclosed.`);
  }
  paragraphs.push(
    "Please contact me with any questions.",
    "Respectfully,",
    `${text("handlerName", "[Handler name]")}\nClaims Adjuster\nWhip Claims Management\n(855) 906-5949 | claims@drivewhip.com`,
    "Whip Claims Management | PO BOX 10622 Rockville, MD 20850 | (855) 906-5949",
  );
  return paragraphs.join("\n\n");
}

export function tlNoticeFilename(draft: TlNoticeDraft): string {
  const state = stateCodes.has(draft.state) ? draft.state : "State";
  const claim = typeof draft.claimNumber === "string"
    ? draft.claimNumber.slice(0, 120).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9_-]+/g, "_").replace(/_+/g, "_").replace(/^[_-]+|[_-]+$/g, "").slice(0, 64) || "Claim"
    : "Claim";
  const date = validDate(draft.noticeDate) ? draft.noticeDate : "Undated";
  return `Whip_TLNotice_${state}_${claim}_${date}.pdf`;
}
