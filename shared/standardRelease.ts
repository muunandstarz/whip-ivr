import { z } from "zod";

export type ReleaseKind = "pd" | "bi" | "limited";
export type ReleaseStateCode = "MD" | "GA" | "FL" | "IL" | "VA" | "PA" | "NJ" | "MA" | "TX";
export type ReleaseStateRule = {
  state: ReleaseStateCode;
  name: string;
  designation: "State" | "Commonwealth";
  georgiaParagraph: boolean;
  witness: boolean;
  attorney: boolean;
};

const STATE_NAMES: Record<ReleaseStateCode, string> = {
  MD: "Maryland", GA: "Georgia", FL: "Florida", IL: "Illinois", VA: "Virginia",
  PA: "Pennsylvania", NJ: "New Jersey", MA: "Massachusetts", TX: "Texas",
};
const STATE_CODES = ["MD", "GA", "FL", "IL", "VA", "PA", "NJ", "MA", "TX"] as const;

/** Only controlled designations and boolean settings are editable; state identities are fixed. */
export const releaseStateRuleSchema = z.object({
  state: z.enum(STATE_CODES),
  name: z.string().min(1).max(32),
  designation: z.enum(["State", "Commonwealth"]),
  georgiaParagraph: z.boolean(),
  witness: z.boolean(),
  attorney: z.boolean(),
}).strict().superRefine((row, ctx) => {
  if (row.name !== STATE_NAMES[row.state]) {
    ctx.addIssue({ code: "custom", path: ["name"], message: "Use the state's canonical name." });
  }
  if (row.georgiaParagraph && row.state !== "GA") {
    ctx.addIssue({ code: "custom", path: ["georgiaParagraph"], message: "The Georgia paragraph is allowed only for Georgia." });
  }
});

export const releaseStateRulesSchema = z.array(releaseStateRuleSchema).length(9).superRefine((rows, ctx) => {
  if (new Set(rows.map(row => row.state)).size !== 9) {
    ctx.addIssue({ code: "custom", message: "Include each of the nine release states exactly once." });
  }
});

export const DEFAULT_RELEASE_STATE_RULES: readonly ReleaseStateRule[] = Object.freeze(
  STATE_CODES.map(state => Object.freeze({
    state,
    name: STATE_NAMES[state],
    designation: (["VA", "PA", "MA"] as readonly string[]).includes(state) ? "Commonwealth" as const : "State" as const,
    georgiaParagraph: state === "GA",
    witness: false,
    attorney: false,
  })),
);

export type StandardReleaseInput = {
  kind: ReleaseKind;
  claimantName: string;
  settlementAmount: string;
  dateOfLoss: string;
  state: ReleaseStateCode | "";
  claimantMode: "individual" | "carrier-direct" | "carrier-vendor";
  insuredName: string;
  subrogationFirm: string;
  operatorName: string;
  unnamedOperator: boolean;
  claimType: "bodily injury" | "uninsured motorist bodily injury" | "underinsured motorist bodily injury";
  limitedBenefit: "BODILY INJURY" | "UNINSURED AND UNDERINSURED MOTORIST BENEFITS";
  policyLimitsPayment: boolean;
  /** Literal human-supplied replacement for the policy-limit bracket, never inferred from the title. */
  policyLimitDescription: string;
  isMinor: boolean;
  lacksCapacity: boolean;
  witness: boolean;
  attorney: boolean;
};

export type StandardReleaseContent = {
  kind: ReleaseKind;
  title: string;
  paragraphs: string[];
  witness: boolean;
  attorney: boolean;
  entityClaimant: boolean;
  text: string;
};

export const STANDARD_RELEASE_CAPACITY_ERROR = "This release is not for a minor or incapacitated claimant. Send to counsel.";
/** Internal reminder only. It must never be appended to a release's legal text. */
export const MARYLAND_BI_REMINDER = "Maryland also limits releases and statements taken from an injured person confined to a hospital in the first days after the injury (Md. Code, Cts. & Jud. Proc. § 5-401.1).";

export function createStandardReleaseInput(kind: ReleaseKind): StandardReleaseInput {
  return {
    kind, claimantName: "", settlementAmount: "", dateOfLoss: "", state: "",
    claimantMode: "individual", insuredName: "", subrogationFirm: "", operatorName: "", unnamedOperator: false,
    claimType: "bodily injury", limitedBenefit: "BODILY INJURY", policyLimitsPayment: false, policyLimitDescription: "",
    isMinor: false, lacksCapacity: false, witness: false, attorney: false,
  };
}

/** Parse decimal dollars as integer cents: never round or calculate money with binary floats. */
function amountCents(value: unknown): bigint | null {
  if (typeof value !== "string" || value.length > 32) return null;
  const amount = value.trim().replace(/^\$/, "");
  if (!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?|\.\d{1,2})$/.test(amount)) return null;
  const [whole, fraction = ""] = amount.replace(/,/g, "").split(".");
  const cents = BigInt(whole || "0") * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
  return cents > BigInt(0) && cents <= BigInt("99999999999999") ? cents : null;
}

function money(cents: bigint): string {
  const whole = (cents / BigInt(100)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `$${whole}.${(cents % BigInt(100)).toString().padStart(2, "0")}`;
}

function longDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return null;
  const date = new Date(`${value}T12:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(date);
}

const FIELD_LIMITS = {
  claimantName: ["Claimant full legal name", 200],
  insuredName: ["Insured name", 200],
  subrogationFirm: ["Subrogation firm", 200],
  operatorName: ["Operator full name", 160],
  policyLimitDescription: ["Policy limit description", 160],
} as const;

export function validateStandardRelease(
  input: StandardReleaseInput,
  rules: readonly ReleaseStateRule[] = DEFAULT_RELEASE_STATE_RULES,
): string[] {
  if (!input || typeof input !== "object" || Array.isArray(input)) return ["Enter the release details before generating a release."];
  if (input.isMinor === true || input.lacksCapacity === true) return [STANDARD_RELEASE_CAPACITY_ERROR];
  const errors: string[] = [];
  if (!["pd", "bi", "limited"].includes(input.kind)) errors.push("Select a valid release type.");
  if (!releaseStateRulesSchema.safeParse(rules).success) errors.push("Release state settings are invalid. Ask an administrator to review the state table.");
  if (!(STATE_CODES as readonly string[]).includes(input.state)) errors.push("Select the state of loss.");

  for (const [field, [label, limit]] of Object.entries(FIELD_LIMITS)) {
    const value = input[field as keyof typeof FIELD_LIMITS];
    if (typeof value !== "string") {
      errors.push(`${label} must be text.`);
      continue;
    }
    if (value.length > limit) errors.push(`${label} must be ${limit} characters or fewer.`);
    if (/[\[\]]/.test(value)) errors.push(`${label} must not contain unresolved bracket fields.`);
    if (/[\u0000-\u001f\u007f\u2028\u2029]/.test(value)) errors.push(`${label} must be a single line of text.`);
  }
  // Reject placeholders in every string field, including currently irrelevant saved choices.
  for (const [field, value] of Object.entries(input)) {
    if (!(field in FIELD_LIMITS) && typeof value === "string" && /[\[\]]/.test(value)) {
      errors.push("Remove unresolved bracket fields before generating a release.");
    }
  }
  if (typeof input.claimantName === "string" && !input.claimantName.trim()) errors.push("Enter the claimant's full legal name.");
  if (amountCents(input.settlementAmount) === null) errors.push("Enter a positive settlement amount with no more than two decimal places (maximum $999,999,999,999.99).");
  if (longDate(input.dateOfLoss) === null) errors.push("Enter a valid date of loss in YYYY-MM-DD format.");
  if (!["individual", "carrier-direct", "carrier-vendor"].includes(input.claimantMode)) errors.push("Select a valid claimant mode.");
  if (!["bodily injury", "uninsured motorist bodily injury", "underinsured motorist bodily injury"].includes(input.claimType)) errors.push("Select one of the three bodily injury claim types.");
  if (!["BODILY INJURY", "UNINSURED AND UNDERINSURED MOTORIST BENEFITS"].includes(input.limitedBenefit)) errors.push("Select a valid limited release benefit.");
  for (const field of ["unnamedOperator", "policyLimitsPayment", "isMinor", "lacksCapacity", "witness", "attorney"] as const) {
    if (typeof input[field] !== "boolean") errors.push(`Confirm the ${field} choice before generating a release.`);
  }
  if (input.kind === "pd") {
    if (input.claimantMode !== "individual" && typeof input.insuredName === "string" && !input.insuredName.trim()) errors.push("Enter the carrier's insured name.");
    if (input.claimantMode === "carrier-vendor" && typeof input.subrogationFirm === "string" && !input.subrogationFirm.trim()) errors.push("Enter the authorized subrogation firm.");
    if (input.unnamedOperator !== true && typeof input.operatorName === "string" && !input.operatorName.trim()) errors.push("Enter the operator's full name or explicitly select the unnamed-operator option.");
  }
  if (input.kind === "limited" && input.policyLimitsPayment === true && typeof input.policyLimitDescription === "string" && !input.policyLimitDescription.trim()) errors.push("Enter the policy limit description for this policy-limits payment.");
  return errors;
}

const EXECUTION = "IN WITNESS WHEREOF, Claimant has executed this Release on the date set forth below.";
const NO_ADMISSION = "It is understood and agreed that this settlement is the compromise of a disputed claim, and that the payment made is not to be construed as an admission of liability on the part of the Releasees, by whom liability is expressly denied.";

/** Supplied ReleaseTemplatesSpec §9A–C verbatim; only bracket fields and expressly permitted clauses vary. */
export function buildStandardRelease(
  input: StandardReleaseInput,
  rules: readonly ReleaseStateRule[] = DEFAULT_RELEASE_STATE_RULES,
): StandardReleaseContent {
  const errors = validateStandardRelease(input, rules);
  if (errors.length) throw new Error(errors.join("\n"));
  const state = rules.find(row => row.state === input.state)!;
  const claimant = input.claimantName.trim();
  const amount = money(amountCents(input.settlementAmount)!);
  const date = longDate(input.dateOfLoss)!;
  const governingLaw = `This Release shall be governed by and construed in accordance with the laws of the ${state.designation} of ${state.name}.`;
  let title: string;
  let paragraphs: string[];

  if (input.kind === "pd") {
    title = "GENERAL RELEASE OF ALL CLAIMS – PROPERTY DAMAGE";
    const claimantClause = input.claimantMode === "individual" ? claimant
      : `${claimant}, as subrogee of ${input.insuredName.trim()}${input.claimantMode === "carrier-vendor" ? `, by and through its authorized representative ${input.subrogationFirm.trim()}` : ""}`;
    const operatorClause = input.unnamedOperator ? "the operator of the vehicle involved in the Incident"
      : `${input.operatorName.trim()}, the operator of the vehicle involved in the Incident`;
    paragraphs = [
      `KNOW ALL PERSONS BY THESE PRESENTS, that the undersigned, ${claimantClause} (“Claimant”), for and in consideration of the sum of ${amount}, the receipt and sufficiency of which is hereby acknowledged, does hereby release, acquit, and forever discharge Whip Inc., Metrocars Leasing Corp., Assurant LLC, and Whip Claims Management, and their respective members, drivers, agents, employees, officers, representatives, affiliates, successors, and assigns, together with ${operatorClause} (collectively, the “Releasees”), from any and all claims, demands, actions, causes of action, damages, costs, expenses, and compensation of any kind whatsoever, whether known or unknown, anticipated or unanticipated, arising out of or in any way connected with the motor vehicle incident that occurred on or about ${date} (the “Incident”), and from any and all other property damage claims of any kind or nature that Claimant has or may have against the Releasees as of the date of this Release.`,
      "This Release is intended to operate as a full, complete, and final settlement of all property damage claims that Claimant has or may have against the Releasees as of the date of execution, including but not limited to vehicle repair costs, total loss settlement, diminished value, loss of use, rental expenses, towing and storage charges, personal property damage, and any and all other property-related damages of any kind, whether currently known or that may later be discovered. Claimant expressly waives any rights or benefits under any statute or common law principle that would otherwise limit the effect of this Release to claims known to exist at the time of execution.",
      "Claimant represents and warrants that all liens, subrogation interests, and reimbursement claims related to the property at issue, including but not limited to those of insurers, lienholders, and finance companies, have been disclosed. Claimant agrees to satisfy and resolve any such liens or reimbursement obligations from the settlement proceeds and further agrees to indemnify, defend, and hold harmless the Releasees from any claim, demand, or action related to unpaid balances, liens, or reimbursement rights arising from the Incident or otherwise.",
      NO_ADMISSION,
      "Claimant acknowledges that this is a general release intended to resolve all property damage claims of any nature, known or unknown, that Claimant has or may have against the Releasees as of the date of execution, that Claimant has read this Release in its entirety, fully understands its terms, and has executed this Release voluntarily and with the opportunity to consult with counsel of Claimant’s choosing.",
      governingLaw,
      EXECUTION,
    ];
  } else if (input.kind === "bi") {
    title = "GENERAL RELEASE OF ALL CLAIMS – BODILY INJURY";
    paragraphs = [
      `KNOW ALL PERSONS BY THESE PRESENTS, that the undersigned, ${claimant} (“Claimant”), for and in consideration of the sum of ${amount}, paid in full and final settlement of Claimant’s claim for ${input.claimType} benefits arising from the Incident, the receipt and sufficiency of which is hereby acknowledged, does hereby release, acquit, and forever discharge Whip Inc., Metrocars Leasing Corp., Assurant LLC, and Whip Claims Management, and their respective members, drivers, agents, employees, officers, representatives, affiliates, successors, and assigns (collectively, the “Releasees”), from any and all claims, demands, actions, causes of action, damages, costs, loss of services, expenses, and compensation of any kind whatsoever, whether known or unknown, anticipated or unanticipated, arising out of or in any way connected with the motor vehicle incident that occurred on or about ${date} (the “Incident”), and from any and all other claims of any kind or nature that Claimant has or may have against the Releasees as of the date of this Release.`,
      "This Release is intended to operate as a full, complete, and final settlement of all bodily injury claims and all other claims of any kind that Claimant has or may have against the Releasees as of the date of execution, including but not limited to past and future medical expenses, hospital, physician, therapy, and diagnostic services, pain and suffering, emotional distress, loss of earnings or earning capacity, loss of consortium, and any and all other damages of any kind, whether currently known or that may later be discovered. Claimant expressly waives any rights or benefits under any statute or common law principle that would otherwise limit the effect of this Release to claims known to exist at the time of execution.",
      "Claimant represents and warrants that all medical bills, liens, subrogation interests, and reimbursement claims, including but not limited to those of health insurers, Medicare, Medicaid, ERISA plans, hospitals, and medical providers related to the Incident, have been disclosed. Claimant agrees to satisfy and resolve any such liens or reimbursement obligations from the settlement proceeds and further agrees to indemnify, defend, and hold harmless the Releasees from any claim, demand, or action related to unpaid medical balances, liens, or reimbursement rights arising from the Incident or otherwise.",
      NO_ADMISSION,
      "Claimant acknowledges that this is a general release intended to resolve all claims of any nature, known or unknown, that Claimant has or may have against the Releasees as of the date of execution, that Claimant has read this Release in its entirety, fully understands its terms, and has executed this Release voluntarily and with the opportunity to consult with counsel of Claimant’s choosing.",
      governingLaw,
      EXECUTION,
    ];
  } else {
    title = `LIMITED LIABILITY RELEASE OF CLAIMS – ${input.limitedBenefit}`;
    paragraphs = [
      `KNOW ALL PERSONS BY THESE PRESENTS, that the undersigned, ${claimant} (“Claimant”), for and in consideration of the sum of ${amount} (the “Settlement Payment”), the receipt and sufficiency of which is hereby acknowledged, does hereby release, acquit, and forever discharge Whip Inc., Metrocars Leasing Corp., Assurant LLC, and Whip Claims Management, and their respective members, drivers, owners, agents, employees, officers, directors, representatives, insurers, affiliates, successors, and assigns (collectively, the “Released Parties”), solely as to the Released Parties and only to the extent set forth in this Release, from any and all claims, demands, actions, causes of action, damages, costs, loss of services, expenses, and compensation of any kind whatsoever, whether known or unknown, anticipated or unanticipated, arising out of or in any way connected with the motor vehicle incident that occurred on or about ${date} (the “Incident”).`,
      "This is a LIMITED LIABILITY RELEASE and is not a general release. It releases and forever discharges only the Released Parties. It does not release, waive, discharge, or otherwise affect any claim Claimant may have against any person, entity, driver, owner, or insurer that is not expressly named as a Released Party above, including without limitation any other tortfeasor who may bear responsibility, in whole or in part, for the Incident, and any insurer other than the Released Parties. Claimant expressly reserves any and all rights to pursue claims against any non-released person or entity.",
      ...(state.state === "GA" && state.georgiaParagraph ? ["In accordance with O.C.G.A. § 51-12-33, Claimant acknowledges that Georgia law requires the trier of fact to apportion damages among all persons or entities who contributed to the alleged injury or damages, whether or not such persons or entities are parties to this Release. This Release resolves and satisfies only the obligation, if any, of the Released Parties, and shall not be construed as a release, waiver, admission, or evidence concerning the fault, liability, or percentage of fault of any non-released person or entity."] : []),
      ...(input.policyLimitsPayment ? [`The Settlement Payment represents the full ${input.policyLimitDescription.trim()} limit available to Claimant through the Released Parties for the Incident. Upon payment, that limit is exhausted.`] : []),
      "This Release is intended to operate as a full, complete, and final settlement, as to the Released Parties only, of all bodily injury claims and all other claims of any kind that Claimant has or may have against the Released Parties as of the date of execution arising out of the Incident, including but not limited to past and future medical expenses, hospital, physician, therapy, and diagnostic services, pain and suffering, emotional distress, loss of earnings or earning capacity, loss of consortium, and any and all other damages of any kind, whether currently known or that may later be discovered. Claimant expressly waives any rights or benefits under any statute or common law principle that would otherwise limit the effect of this Release, as to the Released Parties, to claims known to exist at the time of execution.",
      "Claimant covenants and agrees never to institute, maintain, prosecute, or voluntarily aid in any suit, action, or proceeding against any of the Released Parties arising out of or in any way connected with the Incident.",
      "It is understood and agreed that this settlement is the compromise of a disputed claim, and that the Settlement Payment is not to be construed as an admission of liability on the part of the Released Parties, by whom liability is expressly denied.",
      "Claimant represents and warrants that all medical bills, liens, subrogation interests, and reimbursement claims, including but not limited to those of health insurers, Medicare, Medicaid, ERISA plans, hospitals, and medical providers related to the Incident, have been disclosed. Claimant agrees to satisfy and resolve any such liens or reimbursement obligations from the Settlement Payment, and further agrees to indemnify, defend, and hold harmless the Released Parties from any claim, demand, lien, or action related to unpaid medical balances, liens, or reimbursement rights arising from the Incident or otherwise. Claimant further represents that Claimant has not assigned or transferred, and will not assign or transfer, any claim released herein to any other person or entity.",
      "Claimant acknowledges that this is a limited release intended to resolve, as to the Released Parties only, all claims of any nature, known or unknown, that Claimant has or may have against the Released Parties as of the date of execution arising out of the Incident; that Claimant has read this Release in its entirety and fully understands its terms; that Claimant is of legal age and competent to execute this Release; and that Claimant has executed this Release voluntarily and with the opportunity to consult with counsel of Claimant’s choosing.",
      "If any provision of this Release is held invalid or unenforceable, the remaining provisions shall continue in full force and effect. This Release contains the entire agreement between Claimant and the Released Parties regarding its subject matter and supersedes all prior negotiations or agreements, whether written or oral.",
      governingLaw,
      EXECUTION,
    ];
  }
  return {
    kind: input.kind, title, paragraphs, witness: input.witness, attorney: input.attorney,
    entityClaimant: input.kind === "pd" && input.claimantMode !== "individual",
    text: [title, ...paragraphs].join("\n\n"),
  };
}
