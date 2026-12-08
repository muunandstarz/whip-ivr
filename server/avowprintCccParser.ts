import { parseCccValuationText, type CccValuationFields } from "./cccValuation";
import type { AvowCccResult, CccAdjustmentRow, CccPoaKey, CccSourceEvidence } from "../shared/avowprintCcc";

export type CccTextPage = { page: number | null; text: string };
export type CccExtractedText = { pages: CccTextPage[]; totalPages: number };
export const CCC_MAX_TEXT_CHARS = 5_000_000;
export const CCC_MAX_ROWS = 1000;
const empty = (): CccValuationFields => ({ claimantName: "", claimantAddress: "", claimNumber: "", dateOfLoss: "", vehicle: "", vin: "", market: "", reportReference: "", cccAdjuster: "", baseVehicleValue: "", priorDamage: "", adjustedVehicleValue: "", salesTax: "", taxRateLabel: "", titleRegFees: "", salvageDeducted: "", cccTotal: "" });
const compact = (s: string) => s.replace(/\s+/g, " ").trim();
const money = /(?<![\w.])(?:\(\s*[-+]?\s*\$?\s*\d[\d,]*\.\d{2}\s*\)|[-+−–]?\s*\$?\s*[-+−–]?\s*\d[\d,]*\.\d{2}(?:\s*[-+](?=\s*$))?)(?![\d%])/g;
const familyOf = (label: string): CccAdjustmentRow["family"] => {
  if (/prior\s*damage|pre[- ]?existing\s*damage/i.test(label)) return "prior_damage";
  if (/condition/i.test(label)) return "condition";
  if (/option|equipment|accessor/i.test(label)) return "options";
  if (/mileage|odometer/i.test(label)) return "mileage";
  if (/refurb|recondition|betterment/i.test(label)) return "refurbishment";
  if (/tax/i.test(label)) return "tax";
  if (/deductible/i.test(label)) return "deductible";
  if (/salvage|TMU/i.test(label)) return "salvage";
  if (/fee|title|registration|licen[sc]e/i.test(label)) return "fees";
  return "other";
};
const numberCents = (amount: string) => Math.round(Number(amount) * 100);
const decimal = (n: number) => (n / 100).toFixed(2);

/** Plain-text only. Unknown table/sign/stage evidence stays visible but is never applied. */
export function parseAvowCccText(input: string | CccExtractedText): AvowCccResult | null {
  const pages: CccTextPage[] = typeof input === "string" ? [{ page: null, text: input }] : input.pages;
  const source = pages.map(p => p.text).join("\n").replace(/\r/g, "");
  if (source.length > CCC_MAX_TEXT_CHARS) throw new Error("CCC text bound");
  if (!/CCC\s+(?:ONE[®\s]*)?(?:Market\s+)?Valuation|Market\s+Valuation\s+Summary/i.test(source)) return null;
  const result: AvowCccResult = { ...(parseCccValuationText(source) ?? empty()), adjustmentRows: [], poaEvidence: {}, warnings: [] };
  const rows = result.adjustmentRows!;
  const warnings = new Set<string>();
  const anchors = new Map<string, { value: string; evidence: CccSourceEvidence }[]>();
  const taxPercentages: string[] = [];
  const poa = new Map<CccPoaKey, { value: string; evidence: CccSourceEvidence }[]>();
  const addPoa = (key: CccPoaKey, value: string, evidence: CccSourceEvidence) => { if (value) poa.set(key, [...poa.get(key) ?? [], { value, evidence }]); };
  let comparable = false;
  let section: "valuation" | "settlement" | "unknown" = "unknown";
  const seen = new Map<string, CccAdjustmentRow>();
  for (const page of pages) {
    const lines = page.text.replace(/\r/g, "").split("\n");
    for (let index = 0; index < lines.length; index++) {
      const text = compact(lines[index]); if (!text) continue;
      const evidence: CccSourceEvidence = { page: page.page, line: index + 1, text: text.slice(0, 500) };
      if (/^(?:comparable(?:\s+vehicle)?(?:s|\s+\d+)?|comparison\s+vehicles?|vehicle\s+comparisons?)\b/i.test(text)) comparable = true;
      if (/^(?:market\s+valuation\s+summary|valuation\s+summary|settlement\s+(?:summary|calculation|details)|loss\s+vehicle(?:\s|:)|vehicle\s+valuation\s+summary|loss\s+vehicle\s+adjustments)\b/i.test(text)) comparable = false;
      if (comparable) continue;
      if (/^(?:settlement\s+(?:summary|calculation|details)|post[- ]adjusted\s+(?:additions|adjustments|deductions))/i.test(text)) section = "settlement";
      if (/^(?:valuation\s+(?:summary|adjustments)|vehicle\s+adjustments|loss\s+vehicle\s+adjustments|condition\s+adjustments|options?\s+adjustments|market\s+valuation\s+summary)/i.test(text)) section = "valuation";
      const loss = text.match(/^Loss\s+Vehicle\s*:?\s*((?:19|20)\d{2})\s+([A-Za-z][A-Za-z-]*(?:\s+(?:Benz|Rover|Martin|Royce|Romeo))?)\s+\S/i);
      if (loss) { addPoa("modelYear", loss[1], evidence); addPoa("vehicleMake", loss[2], evidence); }
      const make = text.match(/^(?:(?:Loss\s+Vehicle|Vehicle)\s+)?Make\s*:\s*([A-Za-z][A-Za-z -]{0,60})$/i);
      if (make) addPoa("vehicleMake", compact(make[1]), evidence);
      const year = text.match(/^(?:(?:Loss\s+Vehicle|Vehicle)\s+)?Model\s+Year\s*:?\s*((?:19|20)\d{2})$/i);
      if (year) addPoa("modelYear", year[1], evidence);
      const mileage = text.match(/^(?:(?:Loss\s+Vehicle|Vehicle)\s+)?(?:Odometer|Mileage)(?:\s+Reading)?\s*:?\s*(\d{1,3}(?:,\d{3})+|\d+)\s*(?:mi(?:les)?\.?)?$/i);
      if (mileage) addPoa("mileage", mileage[1].replace(/,/g, ""), evidence);
      const title = text.match(/^(?:(?:Loss\s+Vehicle|Vehicle)\s+)?Title\s+(?:Number|No\.?|#)\s*:?\s*([A-Za-z0-9][A-Za-z0-9-]{0,79})$/i);
      if (title && !/^(?:unknown|unavailable|none|N-?A)$/i.test(title[1])) addPoa("titleNumber", title[1], evidence);
      if (section === "settlement" && /^(?:Vehicular|Vehicle|Sales|State|Local)?\s*Tax\b/i.test(text)) {
        const percentages = Array.from(text.matchAll(/\b(\d{1,2}(?:\.\d{1,6})?)\s*%/g));
        if (percentages.length === 1 && !/[-−–+]\s*\d[\d.]*\s*%/.test(text) && Number(percentages[0][1]) <= 30) taxPercentages.push(`(${percentages[0][1]}%)`);
        else if (percentages.length) taxPercentages.push("ambiguous");
      }
      const amounts = Array.from(text.matchAll(money)); if (!amounts.length) continue;
      const label = compact(text.slice(0, amounts[0].index)).replace(/[\s:*]+$/, "");
      if (!label || /^(?:page|VIN|claim|report|owner|loss\s+vehicle|list\s+price|asking\s+price)/i.test(label)) continue;
      const anchor = /^(?:Base\s+Vehicle\s+Value|Adjusted\s+Vehicle\s+Value|Actual\s+Cash\s+Value|Total|Total\s+Settlement|Settlement\s+Total|Net\s+Settlement)$/i.test(label);
      const numeric = amounts[0][0].replace(/[^\d.,]/g, "");
      if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)\.\d{2}$/.test(numeric)) { warnings.add("A malformed monetary amount was not offered. Review the source."); continue; }
      const amount = Number(numeric.replace(/,/g, "")).toFixed(2);
      if (!Number.isFinite(Number(amount)) || Number(amount) > 100_000_000) { warnings.add("An out-of-range monetary row was not offered. Review the source."); continue; }
      if (anchor) {
        if (amounts.length !== 1 || /[-−–(]/.test(amounts[0][0])) { warnings.add("A valuation or total line has multiple or negative amounts; review the source table."); continue; }
        const key = /^Base/i.test(label) ? "baseVehicleValue" : /^(?:Adjusted|Actual)/i.test(label) ? "adjustedVehicleValue" : "cccTotal";
        anchors.set(key, [...anchors.get(key) ?? [], { value: amount, evidence }]);
        if (key === "baseVehicleValue") section = "valuation";
        if (key === "adjustedVehicleValue") section = "settlement";
        continue;
      }
      if (/\b(?:total|subtotal|sub-total|average|weighted|base\s+value|adjusted\s+value)\b/i.test(label)) continue;
      const family = familyOf(label);
      const known = family !== "other" || /adjustment|addition|deduction|credit|debit|refund|payment|lien|storage|towing|rental/i.test(label);
      if (!known && section === "unknown" && !/\$/.test(amounts[0][0])) continue;
      const multi = amounts.length !== 1;
      const token = multi ? amounts[0][0] : text.slice(amounts[0].index);
      const negative = /[−–-]|\(/.test(token); const positive = /\+/.test(token);
      let direction: CccAdjustmentRow["direction"] = negative && positive ? "unknown" : negative ? "deduction" : positive ? "addition" : Number(amount) === 0 ? "neutral" : /deduct(?:ion|ible)|prior\s*damage|salvage|TMU/i.test(label) ? "deduction" : /\b(?:addition|credit|refund)\b/i.test(label) || /^(?:(?:Vehicular|Vehicle|Sales|State|Local)\s+)?Tax\b|^(?:Transfer\s+Fees|Title\s*(?:&|and)\s*Registration\s+Fees|Registration\s+Fees|DMV\s+Fees)\b/i.test(label) ? "addition" : "unknown";
      if (multi) direction = "unknown";
      const intrinsic = ["condition", "options", "mileage", "refurbishment", "prior_damage"].includes(family);
      const settlement = ["tax", "fees", "deductible", "salvage"].includes(family);
      let stage: CccAdjustmentRow["stage"] = intrinsic ? "included_in_adjusted" : settlement ? "settlement" : section === "settlement" ? "settlement" : "unknown";
      if (intrinsic && section === "settlement") stage = "unknown";
      if (settlement && section === "valuation") stage = "unknown";
      if (multi) stage = "unknown";
      const note = multi ? "Several amounts on one line; column attribution is unknown. No amount is offered for application." : direction === "unknown" ? "No unambiguous sign or direction. Review against the source." : stage === "unknown" ? "Stage is unclear. Do not add or deduct this row without confirming whether adjusted value already includes it." : undefined;
      const signedAmount = direction === "unknown" ? null : `${direction === "deduction" ? "-" : direction === "addition" ? "+" : ""}${amount}`;
      // Collapse exact repeats (summary/detail/page headers), not distinct amounts or columns.
      const key = `${label.toLowerCase()}|${amount}|${direction}`;
      const duplicate = seen.get(key);
      if (duplicate) {
        duplicate.evidence.push(evidence);
        duplicate.applicationEligible = false;
        if (duplicate.stage !== stage) { duplicate.stage = "unknown"; duplicate.reviewNote = "Repeated evidence disagrees on stage; review before using this amount."; }
        continue;
      }
      if (rows.length >= CCC_MAX_ROWS) throw new Error("CCC row bound");
      const applicationEligible = stage === "settlement" && section === "settlement" && !multi && (positive !== negative) && Number(amount) > 0;
      const row: CccAdjustmentRow = { applicationEligible, id: `ccc-row-${rows.length + 1}`, label, amount, signedAmount, direction, stage, family, evidence: [evidence], ...(note ? { reviewNote: note } : {}) };
      rows.push(row); seen.set(key, row);
    }
  }
  // Never retain the legacy parser's base-value fallback or comparable/ambiguous anchors.
  result.adjustedVehicleValue = "";
  for (const key of ["baseVehicleValue", "adjustedVehicleValue", "cccTotal"] as const) {
    const values = anchors.get(key) ?? [];
    const distinct = new Set(values.map(v => v.value));
    result[key] = distinct.size === 1 ? values[0].value : "";
    if (distinct.size > 1) warnings.add(`Conflicting ${key} amounts were found. No proposal is offered for that field.`);
  }
  for (const [key, candidates] of Array.from(poa.entries())) {
    if (new Set(candidates.map(p => p.value.toLowerCase())).size === 1) result.poaEvidence![key] = candidates[0];
    else warnings.add(`Conflicting ${key} evidence was found. Keep or enter the reviewed value manually.`);
  }
  // Only unique explicit settlement rows can populate the three legacy proposal slots.
  for (const [key, family] of [["titleRegFees", "fees"], ["salvageDeducted", "salvage"], ["salesTax", "tax"]] as const) {
    const candidates = rows.filter(r => r.family === family && (family !== "fees" || /^(?:Transfer\s+Fees|Title\s*(?:&|and)\s*Registration\s+Fees)$/i.test(r.label)));
    result[key] = candidates.length === 1 && candidates[0].stage === "settlement" && (family === "salvage" ? candidates[0].direction === "deduction" : candidates[0].direction === "addition") ? candidates[0].amount : "";
  }
  const taxRates = new Set(taxPercentages);
  result.taxRateLabel = taxRates.size === 1 && taxPercentages[0] !== "ambiguous" ? taxPercentages[0] : "";
  if (taxRates.size > 1 || taxPercentages.includes("ambiguous")) warnings.add("Conflicting or ambiguous explicit tax percentages were found. No tax rate is proposed.");
  if (rows.some(r => r.stage === "unknown" || r.direction === "unknown")) warnings.add("Some rows have unknown signs, stages or columns. They are review evidence only and are not applied.");
  if (rows.some(r => r.evidence.length > 1)) warnings.add("Exact repeated rows are shown once with every source location. Confirm repeated amounts are not separate charges.");
  if (rows.some(r => r.stage === "included_in_adjusted")) warnings.add("Valuation adjustments are already included in adjusted vehicle value. Never deduct prior damage, condition or other valuation adjustments again.");
  const settlementRows = rows.filter(r => r.stage === "settlement");
  const unknown = rows.some(r => r.stage === "unknown" || r.direction === "unknown" || r.evidence.length > 1);
  const adjusted = result.adjustedVehicleValue, total = result.cccTotal;
  result.reconciliation = { status: "unavailable", reportedTotal: total, note: "Source-only reconciliation is unavailable without one adjusted value, one total and unambiguous settlement rows. Packet tax math is unchanged." };
  if (adjusted && total && !unknown) {
    const computed = numberCents(adjusted) + settlementRows.reduce((sum, row) => sum + (row.direction === "deduction" ? -1 : 1) * numberCents(row.amount), 0);
    const difference = computed - numberCents(total);
    result.reconciliation = { status: difference === 0 ? "matches" : "differs", reportedTotal: total, calculatedTotal: decimal(computed), difference: decimal(difference), note: "Adjusted value plus extracted settlement rows only; valuation adjustments are not counted again. Matching text arithmetic does not certify that every report row was extracted." };
    if (difference) warnings.add("Extracted settlement rows do not reconcile to the reported total. Review missing or ambiguous rows; no balancing adjustment is created.");
  }
  if (typeof input !== "string") {
    const textlessPages = pages.filter(p => !p.text.trim()).map(p => p.page!).filter(p => p !== null);
    result.extraction = { pagesRead: pages.length, totalPages: input.totalPages, textlessPages, complete: pages.length === input.totalPages };
    if (textlessPages.length) warnings.add(`${textlessPages.length} page(s) have no extractable text. Blank or scanned content is unknown; no OCR was performed.`);
  }
  result.warnings = Array.from(warnings).slice(0, 12);
  return result.baseVehicleValue || result.adjustedVehicleValue || rows.length || Object.keys(result.poaEvidence!).length ? result : null;
}
