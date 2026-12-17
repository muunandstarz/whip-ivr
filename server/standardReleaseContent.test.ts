import { describe, expect, it } from "vitest";
import {
  buildStandardRelease,
  createStandardReleaseInput,
  DEFAULT_RELEASE_STATE_RULES,
  MARYLAND_BI_REMINDER,
  releaseStateRuleSchema,
  releaseStateRulesSchema,
  STANDARD_RELEASE_CAPACITY_ERROR,
  validateStandardRelease,
  type ReleaseKind,
  type ReleaseStateCode,
  type ReleaseStateRule,
  type StandardReleaseInput,
} from "../shared/standardRelease";

// Independent transcripts of the supplied blank PDFs / ReleaseTemplatesSpec §9.
// These fixtures deliberately retain source brackets; they do not import implementation prose.
const PD_SOURCE = [
  "KNOW ALL PERSONS BY THESE PRESENTS, that the undersigned, [Claimant full legal name], as subrogee of [insured name], by and through its authorized representative [subrogation firm] (“Claimant”), for and in consideration of the sum of $[amount], the receipt and sufficiency of which is hereby acknowledged, does hereby release, acquit, and forever discharge Whip Inc., Metrocars Leasing Corp., Assurant LLC, and Whip Claims Management, and their respective members, drivers, agents, employees, officers, representatives, affiliates, successors, and assigns, together with [operator full name], the operator of the vehicle involved in the Incident (collectively, the “Releasees”), from any and all claims, demands, actions, causes of action, damages, costs, expenses, and compensation of any kind whatsoever, whether known or unknown, anticipated or unanticipated, arising out of or in any way connected with the motor vehicle incident that occurred on or about [date of loss] (the “Incident”), and from any and all other property damage claims of any kind or nature that Claimant has or may have against the Releasees as of the date of this Release.",
  "This Release is intended to operate as a full, complete, and final settlement of all property damage claims that Claimant has or may have against the Releasees as of the date of execution, including but not limited to vehicle repair costs, total loss settlement, diminished value, loss of use, rental expenses, towing and storage charges, personal property damage, and any and all other property-related damages of any kind, whether currently known or that may later be discovered. Claimant expressly waives any rights or benefits under any statute or common law principle that would otherwise limit the effect of this Release to claims known to exist at the time of execution.",
  "Claimant represents and warrants that all liens, subrogation interests, and reimbursement claims related to the property at issue, including but not limited to those of insurers, lienholders, and finance companies, have been disclosed. Claimant agrees to satisfy and resolve any such liens or reimbursement obligations from the settlement proceeds and further agrees to indemnify, defend, and hold harmless the Releasees from any claim, demand, or action related to unpaid balances, liens, or reimbursement rights arising from the Incident or otherwise.",
  "It is understood and agreed that this settlement is the compromise of a disputed claim, and that the payment made is not to be construed as an admission of liability on the part of the Releasees, by whom liability is expressly denied.",
  "Claimant acknowledges that this is a general release intended to resolve all property damage claims of any nature, known or unknown, that Claimant has or may have against the Releasees as of the date of execution, that Claimant has read this Release in its entirety, fully understands its terms, and has executed this Release voluntarily and with the opportunity to consult with counsel of Claimant’s choosing.",
  "This Release shall be governed by and construed in accordance with the laws of the [State/Commonwealth] of [state of loss].",
  "IN WITNESS WHEREOF, Claimant has executed this Release on the date set forth below.",
];
const BI_SOURCE = [
  "KNOW ALL PERSONS BY THESE PRESENTS, that the undersigned, [Claimant full legal name] (“Claimant”), for and in consideration of the sum of $[amount], paid in full and final settlement of Claimant’s claim for [bodily injury / uninsured motorist bodily injury / underinsured motorist bodily injury] benefits arising from the Incident, the receipt and sufficiency of which is hereby acknowledged, does hereby release, acquit, and forever discharge Whip Inc., Metrocars Leasing Corp., Assurant LLC, and Whip Claims Management, and their respective members, drivers, agents, employees, officers, representatives, affiliates, successors, and assigns (collectively, the “Releasees”), from any and all claims, demands, actions, causes of action, damages, costs, loss of services, expenses, and compensation of any kind whatsoever, whether known or unknown, anticipated or unanticipated, arising out of or in any way connected with the motor vehicle incident that occurred on or about [date of loss] (the “Incident”), and from any and all other claims of any kind or nature that Claimant has or may have against the Releasees as of the date of this Release.",
  "This Release is intended to operate as a full, complete, and final settlement of all bodily injury claims and all other claims of any kind that Claimant has or may have against the Releasees as of the date of execution, including but not limited to past and future medical expenses, hospital, physician, therapy, and diagnostic services, pain and suffering, emotional distress, loss of earnings or earning capacity, loss of consortium, and any and all other damages of any kind, whether currently known or that may later be discovered. Claimant expressly waives any rights or benefits under any statute or common law principle that would otherwise limit the effect of this Release to claims known to exist at the time of execution.",
  "Claimant represents and warrants that all medical bills, liens, subrogation interests, and reimbursement claims, including but not limited to those of health insurers, Medicare, Medicaid, ERISA plans, hospitals, and medical providers related to the Incident, have been disclosed. Claimant agrees to satisfy and resolve any such liens or reimbursement obligations from the settlement proceeds and further agrees to indemnify, defend, and hold harmless the Releasees from any claim, demand, or action related to unpaid medical balances, liens, or reimbursement rights arising from the Incident or otherwise.",
  "It is understood and agreed that this settlement is the compromise of a disputed claim, and that the payment made is not to be construed as an admission of liability on the part of the Releasees, by whom liability is expressly denied.",
  "Claimant acknowledges that this is a general release intended to resolve all claims of any nature, known or unknown, that Claimant has or may have against the Releasees as of the date of execution, that Claimant has read this Release in its entirety, fully understands its terms, and has executed this Release voluntarily and with the opportunity to consult with counsel of Claimant’s choosing.",
  "This Release shall be governed by and construed in accordance with the laws of the [State/Commonwealth] of [state of loss].",
  "IN WITNESS WHEREOF, Claimant has executed this Release on the date set forth below.",
];
const LIMITED_SOURCE = [
  "KNOW ALL PERSONS BY THESE PRESENTS, that the undersigned, [Claimant full legal name] (“Claimant”), for and in consideration of the sum of $[amount] (the “Settlement Payment”), the receipt and sufficiency of which is hereby acknowledged, does hereby release, acquit, and forever discharge Whip Inc., Metrocars Leasing Corp., Assurant LLC, and Whip Claims Management, and their respective members, drivers, owners, agents, employees, officers, directors, representatives, insurers, affiliates, successors, and assigns (collectively, the “Released Parties”), solely as to the Released Parties and only to the extent set forth in this Release, from any and all claims, demands, actions, causes of action, damages, costs, loss of services, expenses, and compensation of any kind whatsoever, whether known or unknown, anticipated or unanticipated, arising out of or in any way connected with the motor vehicle incident that occurred on or about [date of loss] (the “Incident”).",
  "This is a LIMITED LIABILITY RELEASE and is not a general release. It releases and forever discharges only the Released Parties. It does not release, waive, discharge, or otherwise affect any claim Claimant may have against any person, entity, driver, owner, or insurer that is not expressly named as a Released Party above, including without limitation any other tortfeasor who may bear responsibility, in whole or in part, for the Incident, and any insurer other than the Released Parties. Claimant expressly reserves any and all rights to pursue claims against any non-released person or entity.",
  "[GEORGIA LOSSES ONLY. DELETE THIS PARAGRAPH FOR ANY OTHER STATE.] In accordance with O.C.G.A. § 51-12-33, Claimant acknowledges that Georgia law requires the trier of fact to apportion damages among all persons or entities who contributed to the alleged injury or damages, whether or not such persons or entities are parties to this Release. This Release resolves and satisfies only the obligation, if any, of the Released Parties, and shall not be construed as a release, waiver, admission, or evidence concerning the fault, liability, or percentage of fault of any non-released person or entity.",
  "[INCLUDE ONLY IF THE SETTLEMENT IS A POLICY-LIMITS PAYMENT. OTHERWISE DELETE.] The Settlement Payment represents the full [uninsured and underinsured motorist] limit available to Claimant through the Released Parties for the Incident. Upon payment, that limit is exhausted.",
  "This Release is intended to operate as a full, complete, and final settlement, as to the Released Parties only, of all bodily injury claims and all other claims of any kind that Claimant has or may have against the Released Parties as of the date of execution arising out of the Incident, including but not limited to past and future medical expenses, hospital, physician, therapy, and diagnostic services, pain and suffering, emotional distress, loss of earnings or earning capacity, loss of consortium, and any and all other damages of any kind, whether currently known or that may later be discovered. Claimant expressly waives any rights or benefits under any statute or common law principle that would otherwise limit the effect of this Release, as to the Released Parties, to claims known to exist at the time of execution.",
  "Claimant covenants and agrees never to institute, maintain, prosecute, or voluntarily aid in any suit, action, or proceeding against any of the Released Parties arising out of or in any way connected with the Incident.",
  "It is understood and agreed that this settlement is the compromise of a disputed claim, and that the Settlement Payment is not to be construed as an admission of liability on the part of the Released Parties, by whom liability is expressly denied.",
  "Claimant represents and warrants that all medical bills, liens, subrogation interests, and reimbursement claims, including but not limited to those of health insurers, Medicare, Medicaid, ERISA plans, hospitals, and medical providers related to the Incident, have been disclosed. Claimant agrees to satisfy and resolve any such liens or reimbursement obligations from the Settlement Payment, and further agrees to indemnify, defend, and hold harmless the Released Parties from any claim, demand, lien, or action related to unpaid medical balances, liens, or reimbursement rights arising from the Incident or otherwise. Claimant further represents that Claimant has not assigned or transferred, and will not assign or transfer, any claim released herein to any other person or entity.",
  "Claimant acknowledges that this is a limited release intended to resolve, as to the Released Parties only, all claims of any nature, known or unknown, that Claimant has or may have against the Released Parties as of the date of execution arising out of the Incident; that Claimant has read this Release in its entirety and fully understands its terms; that Claimant is of legal age and competent to execute this Release; and that Claimant has executed this Release voluntarily and with the opportunity to consult with counsel of Claimant’s choosing.",
  "If any provision of this Release is held invalid or unenforceable, the remaining provisions shall continue in full force and effect. This Release contains the entire agreement between Claimant and the Released Parties regarding its subject matter and supersedes all prior negotiations or agreements, whether written or oral.",
  "This Release shall be governed by and construed in accordance with the laws of the [State/Commonwealth] of [state of loss].",
  "IN WITNESS WHEREOF, Claimant has executed this Release on the date set forth below.",
];
const STATES: [ReleaseStateCode, string, "State" | "Commonwealth"][] = [
  ["MD", "Maryland", "State"], ["GA", "Georgia", "State"], ["FL", "Florida", "State"],
  ["IL", "Illinois", "State"], ["VA", "Virginia", "Commonwealth"], ["PA", "Pennsylvania", "Commonwealth"],
  ["NJ", "New Jersey", "State"], ["MA", "Massachusetts", "Commonwealth"], ["TX", "Texas", "State"],
];
const KINDS: ReleaseKind[] = ["pd", "bi", "limited"];
function valid(kind: ReleaseKind = "pd", patch: Partial<StandardReleaseInput> = {}): StandardReleaseInput {
  return {
    ...createStandardReleaseInput(kind), claimantName: "Alex Morgan", settlementAmount: "12345.67",
    dateOfLoss: "2026-10-21", state: "MD", operatorName: "Jordan Lee", ...patch,
  };
}
function rows(): ReleaseStateRule[] { return DEFAULT_RELEASE_STATE_RULES.map(row => ({ ...row })); }
function fill(source: string, fields: Record<string, string> = {}): string {
  const values: Record<string, string> = {
    "Claimant full legal name": "Alex Morgan", amount: "12,345.67", "date of loss": "October 21, 2026",
    "operator full name": "Jordan Lee", "State/Commonwealth": "State", "state of loss": "Maryland", ...fields,
  };
  return source.replace(/\[([^\]]+)\]/g, (token, field) => values[field] ?? token);
}

// Compare whole paragraphs (including punctuation), not keyword-only assertions.
describe("standard release exact approved wording", () => {
  it.each(["individual", "carrier-direct", "carrier-vendor"] as const)("PD %s preserves all seven approved paragraphs", claimantMode => {
    const input = valid("pd", { claimantMode, claimantName: claimantMode === "individual" ? "Alex Morgan" : "Example Insurance Company", insuredName: "Taylor Reed", subrogationFirm: "Example Recovery LLC" });
    const expected = PD_SOURCE.map(p => fill(p, { "Claimant full legal name": input.claimantName, "insured name": "Taylor Reed", "subrogation firm": "Example Recovery LLC" }));
    if (claimantMode === "individual") expected[0] = expected[0].replace(", as subrogee of Taylor Reed, by and through its authorized representative Example Recovery LLC", "");
    if (claimantMode === "carrier-direct") expected[0] = expected[0].replace(", by and through its authorized representative Example Recovery LLC", "");
    const result = buildStandardRelease(input);
    expect(result.title).toBe("GENERAL RELEASE OF ALL CLAIMS – PROPERTY DAMAGE");
    expect(result.paragraphs).toEqual(expected);
    expect(result.entityClaimant).toBe(claimantMode !== "individual");
    expect(result.text).toBe([result.title, ...expected].join("\n\n"));
    expect(result.paragraphs[0]).toContain("successors, and assigns, together with Jordan Lee, the operator of the vehicle involved in the Incident (collectively, the “Releasees”)");
  });

  it.each(["bodily injury", "uninsured motorist bodily injury", "underinsured motorist bodily injury"] as const)("BI %s preserves all seven approved paragraphs", claimType => {
    const result = buildStandardRelease(valid("bi", { claimType }));
    expect(result.title).toBe("GENERAL RELEASE OF ALL CLAIMS – BODILY INJURY");
    expect(result.paragraphs).toEqual(BI_SOURCE.map(p => fill(p, { "bodily injury / uninsured motorist bodily injury / underinsured motorist bodily injury": claimType })));
    expect(result.text).not.toMatch(/operator|Jordan Lee|as subrogee|Taylor Reed/);
    expect(result.entityClaimant).toBe(false);
  });

  it.each([
    ["GA", false, 11], ["GA", true, 12], ["MD", false, 10], ["MD", true, 11],
  ] as const)("limited %s / policy limits %s retains exact ordered paragraphs", (state, policyLimitsPayment, count) => {
    const result = buildStandardRelease(valid("limited", { state, policyLimitsPayment, policyLimitDescription: "uninsured and underinsured motorist" }));
    const expected = LIMITED_SOURCE.filter((_, index) => (index !== 2 || state === "GA") && (index !== 3 || policyLimitsPayment)).map(p => fill(
      p.replace("[GEORGIA LOSSES ONLY. DELETE THIS PARAGRAPH FOR ANY OTHER STATE.] ", "").replace("[INCLUDE ONLY IF THE SETTLEMENT IS A POLICY-LIMITS PAYMENT. OTHERWISE DELETE.] ", ""),
      { "state of loss": state === "GA" ? "Georgia" : "Maryland", "uninsured and underinsured motorist": "uninsured and underinsured motorist" },
    ));
    expect(result.title).toBe("LIMITED LIABILITY RELEASE OF CLAIMS – BODILY INJURY");
    expect(result.paragraphs).toHaveLength(count);
    expect(result.paragraphs).toEqual(expected);
    expect(result.text).not.toContain("Releasees");
    expect(result.text).not.toContain("Releasor");
    expect(result.text).not.toMatch(/GEORGIA LOSSES ONLY|INCLUDE ONLY IF|\[|\]/);
  });

  it.each(["BODILY INJURY", "UNINSURED AND UNDERINSURED MOTORIST BENEFITS"] as const)("limited title uses only the controlled %s benefit", limitedBenefit => {
    expect(buildStandardRelease(valid("limited", { limitedBenefit })).title).toBe(`LIMITED LIABILITY RELEASE OF CLAIMS – ${limitedBenefit}`);
  });

  it("policy limit description is human-supplied, not inferred from either title", () => {
    const input = valid("limited", { policyLimitsPayment: true, policyLimitDescription: "bodily injury" });
    expect(buildStandardRelease(input).paragraphs[2]).toBe("The Settlement Payment represents the full bodily injury limit available to Claimant through the Released Parties for the Incident. Upon payment, that limit is exhausted.");
    expect(validateStandardRelease({ ...input, policyLimitDescription: "" })).toContain("Enter the policy limit description for this policy-limits payment.");
    expect(() => buildStandardRelease({ ...input, policyLimitDescription: "" })).toThrow("Enter the policy limit description");
    expect(buildStandardRelease({ ...input, policyLimitsPayment: false, policyLimitDescription: "" }).text).not.toContain("limit is exhausted");
  });

  for (const kind of KINDS) {
    it.each(STATES)(`${kind}: %s governing-law line and GA-only conditional`, (state, name, designation) => {
      const result = buildStandardRelease(valid(kind, { state }));
      expect(result.paragraphs[result.paragraphs.length - 2]).toBe(`This Release shall be governed by and construed in accordance with the laws of the ${designation} of ${name}.`);
      expect(result.text.includes("O.C.G.A. § 51-12-33")).toBe(kind === "limited" && state === "GA");
      expect(result.paragraphs.at(-1)).toBe("IN WITNESS WHEREOF, Claimant has executed this Release on the date set forth below.");
      expect(result.text).toContain("Whip Inc., Metrocars Leasing Corp., Assurant LLC, and Whip Claims Management");
      expect(result.text).not.toMatch(/\[|\]|Klutch|Metro Cars|MetroCars|d\/b\/a|Claim Number|Claimant Signature:|Printed Name:|Guardian|notary/);
      expect(result.witness).toBe(false);
      expect(result.attorney).toBe(false);
    });
  }

  it("keeps internal metadata, BI open items and Maryland reminder out of the legal instrument", () => {
    const input = { ...valid("bi"), claimantMode: "carrier-vendor" as const, insuredName: "Insured Must Not Print", subrogationFirm: "Vendor Must Not Print", operatorName: "Unconfirmed BI Operator", claimNumber: "FULL-INTERNAL-123456789" };
    const result = buildStandardRelease(input);
    expect(result.text).not.toMatch(/Insured Must Not Print|Vendor Must Not Print|Unconfirmed BI Operator|FULL-INTERNAL|§ 5-401.1|hospital in the first days/);
    expect(result.entityClaimant).toBe(false);
    expect(MARYLAND_BI_REMINDER).toBe("Maryland also limits releases and statements taken from an injured person confined to a hospital in the first days after the injury (Md. Code, Cts. & Jud. Proc. § 5-401.1).");
  });
});

describe("state table settings boundary", () => {
  it("has exactly nine canonical rows, correct designations, GA only, and no optional default lines", () => {
    expect(releaseStateRulesSchema.parse(DEFAULT_RELEASE_STATE_RULES)).toEqual(STATES.map(([state, name, designation]) => ({ state, name, designation, georgiaParagraph: state === "GA", witness: false, attorney: false })));
    for (const row of DEFAULT_RELEASE_STATE_RULES) expect(JSON.stringify(row).length).toBeLessThanOrEqual(255);
    expect(Object.isFrozen(DEFAULT_RELEASE_STATE_RULES)).toBe(true);
    expect(DEFAULT_RELEASE_STATE_RULES.every(Object.isFrozen)).toBe(true);
  });
  it.each([0, 8, 10])("rejects a %i-row table", length => {
    const source = rows();
    expect(releaseStateRulesSchema.safeParse(Array.from({ length }, (_, index) => source[index % 9])).success).toBe(false);
  });
  it("rejects duplicate states, missing known state, unknown states, extra keys and arbitrary prose", () => {
    const source = rows();
    const invalid = [
      source.map((row, i) => i === 1 ? source[0] : row),
      source.map((row, i) => i === 1 ? { ...row, state: "CA" } : row),
      source.map((row, i) => i === 0 ? { ...row, unexpected: "text" } : row),
      source.map((row, i) => i === 0 ? { ...row, name: "Maryland; additional legal paragraph" } : row),
      source.map((row, i) => i === 0 ? { ...row, name: "[Maryland]" } : row),
      source.map((row, i) => i === 0 ? { ...row, designation: "State; extra text" } : row),
      source.map((row, i) => i === 0 ? { ...row, witness: "true" } : row),
    ];
    for (const value of invalid) expect(releaseStateRulesSchema.safeParse(value).success).toBe(false);
  });
  it.each(STATES.filter(([state]) => state !== "GA"))("never allows Georgia prose to be enabled for %s", state => {
    const source = rows().map(row => row.state === state ? { ...row, georgiaParagraph: true } : row);
    expect(releaseStateRulesSchema.safeParse(source).success).toBe(false);
    expect(() => buildStandardRelease(valid("limited", { state }), source)).toThrow("Release state settings are invalid");
  });
  it("permits bounded table edits without free-form legal text and applies them", () => {
    const source = rows().map(row => row.state === "GA" ? { ...row, georgiaParagraph: false } : row.state === "MD" ? { ...row, designation: "Commonwealth" as const, witness: true, attorney: true } : row);
    expect(releaseStateRulesSchema.safeParse(source).success).toBe(true);
    expect(releaseStateRuleSchema.safeParse(source[0]).success).toBe(true);
    expect(buildStandardRelease(valid("limited", { state: "GA" }), source).text).not.toContain("O.C.G.A.");
    expect(buildStandardRelease(valid("bi"), source).text).toContain("laws of the Commonwealth of Maryland.");
    // The UI applies state defaults on state change; explicit release booleans override them here.
    expect(buildStandardRelease(valid("bi"), source)).toMatchObject({ witness: false, attorney: false });
  });
  it("allows rows in any order while preserving state identity", () => {
    expect(releaseStateRulesSchema.safeParse(rows().reverse()).success).toBe(true);
    expect(buildStandardRelease(valid("pd", { state: "MA" }), rows().reverse()).text).toContain("Commonwealth of Massachusetts.");
  });
});

describe("explicit claimant and signature choices", () => {
  it.each(KINDS)("%s factory is fresh, blank-state, adult and no optional signatures", kind => {
    const input = createStandardReleaseInput(kind);
    expect(input).toMatchObject({ kind, state: "", claimantName: "", settlementAmount: "", dateOfLoss: "", unnamedOperator: false, isMinor: false, lacksCapacity: false, witness: false, attorney: false });
    expect(validateStandardRelease(input)).toContain("Select the state of loss.");
    input.state = "MD";
    expect(createStandardReleaseInput(kind).state).toBe("");
  });
  it("does not infer the PD fallback from an absent operator", () => {
    expect(() => buildStandardRelease(valid("pd", { operatorName: "" }))).toThrow("Enter the operator's full name or explicitly select the unnamed-operator option.");
    const result = buildStandardRelease(valid("pd", { operatorName: "", unnamedOperator: true }));
    expect(result.paragraphs[0]).toContain("successors, and assigns, together with the operator of the vehicle involved in the Incident (collectively, the “Releasees”)");
    expect(result.paragraphs).toEqual(PD_SOURCE.map(p => fill(p).replace(", as subrogee of [insured name], by and through its authorized representative [subrogation firm]", "").replace("Jordan Lee, the operator", "the operator")));
  });
  it("an explicitly chosen fallback does not leak a retained operator name", () => {
    expect(buildStandardRelease(valid("pd", { unnamedOperator: true })).text).not.toContain("Jordan Lee");
  });
  it("requires insured only for carriers and a vendor only for vendor mode", () => {
    expect(validateStandardRelease(valid("pd", { insuredName: "", subrogationFirm: "" }))).toEqual([]);
    expect(validateStandardRelease(valid("pd", { claimantMode: "carrier-direct", insuredName: "" }))).toContain("Enter the carrier's insured name.");
    expect(validateStandardRelease(valid("pd", { claimantMode: "carrier-direct", insuredName: "Taylor Reed", subrogationFirm: "" }))).toEqual([]);
    expect(validateStandardRelease(valid("pd", { claimantMode: "carrier-vendor", insuredName: "Taylor Reed", subrogationFirm: "" }))).toContain("Enter the authorized subrogation firm.");
  });
  for (const kind of KINDS) {
    it.each([[false, false], [true, false], [false, true], [true, true]])(`${kind} explicit witness=%s attorney=%s does not alter legal wording`, (witness, attorney) => {
      const base = buildStandardRelease(valid(kind));
      const result = buildStandardRelease(valid(kind, { witness, attorney }));
      expect(result).toMatchObject({ witness, attorney, text: base.text, paragraphs: base.paragraphs });
    });
  }
});

describe("money, dates and safe required input", () => {
  it.each([
    ["12345.67", "$12,345.67"], ["$12,345.67", "$12,345.67"], [" 13,503.43 ", "$13,503.43"],
    ["1", "$1.00"], ["0.1", "$0.10"], [".29", "$0.29"], ["1000000.01", "$1,000,000.01"],
    ["999999999999.99", "$999,999,999,999.99"],
  ])("formats exact decimal dollars %s", (settlementAmount, expected) => {
    expect(buildStandardRelease(valid("pd", { settlementAmount })).paragraphs[0]).toContain(`sum of ${expected},`);
  });
  it.each(["", "0", "0.00", "-1", "-0.01", "1.001", "12,34.56", "1,2345", "Infinity", "NaN", "1e3", "0x10", "1.", "1 000", "$$12", "1000000000000", "0.30000000000000004"])("rejects invalid/nonpositive/imprecise money %s", settlementAmount => {
    expect(() => buildStandardRelease(valid("pd", { settlementAmount }))).toThrow("Enter a positive settlement amount");
  });
  it.each([
    ["2024-02-29", "February 29, 2024"], ["2026-01-01", "January 1, 2026"], ["2026-12-31", "December 31, 2026"],
  ])("formats valid ISO date %s without timezone rollover", (dateOfLoss, expected) => {
    const original = process.env.TZ;
    try {
      for (const tz of ["Pacific/Honolulu", "Pacific/Kiritimati", "America/New_York"]) {
        process.env.TZ = tz;
        expect(buildStandardRelease(valid("bi", { dateOfLoss })).text).toContain(`on or about ${expected} (the “Incident”)`);
      }
    } finally {
      if (original === undefined) delete process.env.TZ; else process.env.TZ = original;
    }
  });
  it.each(["", "2026-02-29", "2026-02-30", "2026-13-01", "2026-00-10", "2026-10-00", "2026-1-01", "10/21/26", "2026-10-21T00:00:00Z", "0000-01-01"])("rejects invalid/non-ISO date %s", dateOfLoss => {
    expect(() => buildStandardRelease(valid("bi", { dateOfLoss }))).toThrow("Enter a valid date of loss");
  });
  it.each(KINDS)("%s stops minors and incapacitated claimants with exact counsel message", kind => {
    expect(STANDARD_RELEASE_CAPACITY_ERROR).toBe("This release is not for a minor or incapacitated claimant. Send to counsel.");
    for (const eligibility of [{ isMinor: true }, { lacksCapacity: true }, { isMinor: true, lacksCapacity: true }]) {
      const input = valid(kind, eligibility);
      expect(validateStandardRelease(input)).toEqual(["This release is not for a minor or incapacitated claimant. Send to counsel."]);
      expect(() => buildStandardRelease(input)).toThrow(/^This release is not for a minor or incapacitated claimant\. Send to counsel\.$/);
    }
    const incompleteMinor = { ...createStandardReleaseInput(kind), isMinor: true };
    expect(validateStandardRelease(incompleteMinor)).toEqual([STANDARD_RELEASE_CAPACITY_ERROR]);
    expect(() => buildStandardRelease(incompleteMinor)).toThrow(/^This release is not for a minor or incapacitated claimant\. Send to counsel\.$/);
  });
  it.each(["claimantName", "insuredName", "subrogationFirm", "operatorName", "policyLimitDescription"] as const)("rejects brackets and multiline content in %s even if inactive", field => {
    for (const value of ["[unresolved]", "name]", "name[", "Name\nNew paragraph", "Name\u0000", "Name\u2028Paragraph"]) {
      expect(validateStandardRelease(valid("bi", { [field]: value })).length).toBeGreaterThan(0);
      expect(() => buildStandardRelease(valid("bi", { [field]: value }))).toThrow();
    }
  });
  it.each([
    ["claimantName", 200], ["insuredName", 200], ["subrogationFirm", 200], ["operatorName", 160], ["policyLimitDescription", 160],
  ] as const)("bounds %s without silently truncating", (field, max) => {
    expect(validateStandardRelease(valid("bi", { [field]: "A".repeat(max) }))).toEqual([]);
    expect(() => buildStandardRelease(valid("bi", { [field]: "A".repeat(max + 1) }))).toThrow(`${max} characters or fewer`);
  });
  it("trims filled field edges without changing punctuation or exact entity names", () => {
    const result = buildStandardRelease(valid("pd", { claimantName: "  O’Neil & Sons Insurance, Inc.  ", claimantMode: "carrier-vendor", insuredName: "  María de la Cruz ", subrogationFirm: " Recovery $& Partners LLC ", operatorName: " Jordan Lee " }));
    expect(result.text).toContain("O’Neil & Sons Insurance, Inc., as subrogee of María de la Cruz, by and through its authorized representative Recovery $& Partners LLC (“Claimant”)");
    expect(result.entityClaimant).toBe(true);
  });
  it.each([
    { state: "" }, { state: "CA" }, { claimantName: "   " }, { kind: "other" }, { claimantMode: "carrier" },
    { claimType: "property damage" }, { limitedBenefit: "PROPERTY DAMAGE" }, { settlementAmount: 100 },
    { claimantName: undefined }, { witness: undefined }, { attorney: "true" }, { unnamedOperator: "true" },
    { isMinor: undefined }, { lacksCapacity: undefined }, { policyLimitsPayment: undefined }, { unknownField: "[placeholder]" },
  ])("rejects incomplete or malformed draft choices %j", patch => {
    const input = { ...valid(), ...patch } as unknown as StandardReleaseInput;
    expect(validateStandardRelease(input).length).toBeGreaterThan(0);
    expect(() => buildStandardRelease(input)).toThrow(Error);
  });
  it("returns friendly errors for missing input and blocks bad state settings", () => {
    expect(validateStandardRelease(undefined as unknown as StandardReleaseInput)).toEqual(["Enter the release details before generating a release."]);
    expect(() => buildStandardRelease(undefined as unknown as StandardReleaseInput)).toThrow("Enter the release details");
    expect(() => buildStandardRelease(valid(), [])).toThrow("Release state settings are invalid");
  });
});
