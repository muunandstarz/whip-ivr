import type { Claimant } from "./ProRataCalc";

export type ClaimantDraft = Omit<
  Claimant,
  "fault" | "pd" | "pdDed" | "pdOop" | "bi" | "biOop"
> & {
  fault: string;
  pd: string;
  pdDed: string;
  pdOop: string;
  bi: string;
  biOop: string;
};
export interface AllocationDraft {
  stateCode: string;
  memberFault: string;
  pdLimit: string;
  biLimitPP: string;
  biLimitOcc: string;
  calcType: string;
  claimNum: string;
  claimants: ClaimantDraft[];
}
export interface InputIssue {
  field: string;
  message: string;
}

/** Preserve blanks until validation; never silently convert malformed input to zero. */
export function parseAmount(value: string): number | null {
  const raw = value.trim().replace(/^\$\s*/, "");
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?$|^\.\d+$/.test(raw)) return null;
  const number = Number(raw.replaceAll(",", ""));
  return Number.isFinite(number) &&
    number >= 0 &&
    number <= Number.MAX_SAFE_INTEGER / 100
    ? number
    : null;
}

export function createClaimantDraft(id = crypto.randomUUID()): ClaimantDraft {
  return {
    id,
    name: "",
    carrier: "",
    fault: "0",
    pd: "",
    pdDed: "",
    pdOop: "",
    bi: "",
    biOop: "",
    demandDate: "",
  };
}

export function validateAllocationDraft(
  draft: AllocationDraft,
  stateCodes: string[]
) {
  const issues: InputIssue[] = [];
  const read = (
    field: string,
    label: string,
    value: string,
    optional = false,
    percent = false
  ): number => {
    if (optional && !value.trim()) return 0;
    const number = parseAmount(value);
    if (number === null || (percent && number > 100)) {
      issues.push({
        field,
        message: `${label}: ${percent ? "enter a number from 0 to 100" : "enter a non-negative amount (for example 1,250.50)"}.`,
      });
      return 0;
    }
    return number;
  };
  if (!stateCodes.includes(draft.stateCode))
    issues.push({
      field: "stateCode",
      message: "Select a supported state of loss.",
    });
  if (!["both", "pd", "bi"].includes(draft.calcType))
    issues.push({ field: "calcType", message: "Select a calculation type." });
  const memberFault = read(
    "memberFault",
    "Member fault",
    draft.memberFault,
    false,
    true
  );
  const pdLimit =
    draft.calcType === "bi" ? 0 : read("pdLimit", "PD limit", draft.pdLimit);
  const biLimitPP =
    draft.calcType === "pd"
      ? 0
      : read("biLimitPP", "BI per-person limit", draft.biLimitPP);
  const biLimitOcc =
    draft.calcType === "pd"
      ? 0
      : read("biLimitOcc", "BI per-occurrence limit", draft.biLimitOcc);
  if (!draft.claimants.length)
    issues.push({ field: "claimants", message: "Add at least one claimant." });
  const claimants = draft.claimants.map((c, idx): Claimant => {
    const prefix = `claimant-${c.id}`;
    const label = `Claimant ${idx + 1}`;
    const fault = read(
      `${prefix}-fault`,
      `${label} fault`,
      c.fault,
      false,
      true
    );
    const money = (
      key: "pd" | "pdDed" | "pdOop" | "bi" | "biOop",
      name: string
    ) => read(`${prefix}-${key}`, `${label} ${name}`, c[key], true);
    const pd = draft.calcType === "bi" ? 0 : money("pd", "repair damages");
    const pdDed = draft.calcType === "bi" ? 0 : money("pdDed", "deductible");
    const pdOop =
      draft.calcType === "bi" ? 0 : money("pdOop", "PD out-of-pocket");
    const bi = draft.calcType === "pd" ? 0 : money("bi", "BI claimed");
    const biOop =
      draft.calcType === "pd" ? 0 : money("biOop", "BI out-of-pocket");
    const keys =
      draft.calcType === "pd"
        ? ["pd", "pdDed", "pdOop"]
        : draft.calcType === "bi"
          ? ["bi", "biOop"]
          : ["pd", "pdDed", "pdOop", "bi", "biOop"];
    if (!keys.some(key => c[key as keyof ClaimantDraft].trim()))
      issues.push({
        field: `${prefix}-${keys[0]}`,
        message: `${label}: enter at least one claimed amount; enter 0 explicitly if there are no damages.`,
      });
    if (draft.stateCode === "GA" && draft.calcType !== "pd" && bi + biOop > 0) {
      const date = new Date(`${c.demandDate}T00:00:00Z`);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(c.demandDate) ||
        !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== c.demandDate
      ) {
        issues.push({
          field: `${prefix}-demandDate`,
          message: `${label}: enter the actual BI demand date for Georgia's first-come order.`,
        });
      }
    }
    return { ...c, fault, pd, pdDed, pdOop, bi, biOop };
  });
  const totals = [
    claimants.reduce((s, c) => s + c.pd + c.pdDed + c.pdOop, 0),
    claimants.reduce((s, c) => s + c.bi + c.biOop, 0),
  ];
  if (
    totals.some(
      total => !Number.isFinite(total) || total > Number.MAX_SAFE_INTEGER / 100
    )
  )
    issues.push({
      field: "claimants",
      message:
        "Combined amounts exceed supported numeric precision. Review the entered amounts.",
    });
  return { issues, memberFault, pdLimit, biLimitPP, biLimitOcc, claimants };
}
