import type { CccValuationFields } from "../server/cccValuation";

export type CccSourceEvidence = { page: number | null; line: number; text: string };
export type CccAdjustmentRow = {
  id: string;
  label: string;
  amount: string;
  signedAmount: string | null;
  direction: "addition" | "deduction" | "neutral" | "unknown";
  stage: "included_in_adjusted" | "settlement" | "unknown";
  family: "condition" | "options" | "mileage" | "refurbishment" | "prior_damage" | "tax" | "fees" | "deductible" | "salvage" | "other";
  evidence: CccSourceEvidence[];
  /** Only a single explicitly signed amount in explicit settlement context, without repeated evidence. */
  applicationEligible?: boolean;
  reviewNote?: string;
};
export type CccPoaKey = "vehicleMake" | "modelYear" | "mileage" | "titleNumber";
export type AvowCccResult = CccValuationFields & {
  /** Optional so existing callers and fixtures remain compatible. Rows are evidence, not draft instructions. */
  adjustmentRows?: CccAdjustmentRow[];
  poaEvidence?: Partial<Record<CccPoaKey, { value: string; evidence: CccSourceEvidence }>>;
  warnings?: string[];
  reconciliation?: { status: "matches" | "differs" | "unavailable"; reportedTotal: string; calculatedTotal?: string; difference?: string; note: string };
  extraction?: { pagesRead: number; totalPages: number; textlessPages: number[]; complete: boolean };
};
