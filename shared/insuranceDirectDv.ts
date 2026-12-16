/** Shared upload/parser limits. No accepted report is silently truncated. */
export const DV_REPORT_MAX_BYTES = 50 * 1024 * 1024;
export const DV_REPORT_MAX_PAGES = 100;
/** Maximum images per visual batch; complete longer scans use sequential batches. */
export const DV_REPORT_MAX_VISION_PAGES = 8;
/** Complete processing must finish before the published gateway's response window. */
export const DV_REPORT_ANALYSIS_TIMEOUT_MS = 80_000;
export const DV_REPORT_REVIEW_TIMEOUT_MS = 5_000;
export const DV_REPORT_CLIENT_TIMEOUT_MS = 120_000;
export const DV_REPORT_TIMEOUT_MESSAGE = "Automatic reading took too long and was stopped. Your report is still attached and your entries are unchanged. Retry reading the attached report.";

/** Metadata routing only. The server must still verify signatures and parse all pages. */
export function dvReportMimeType(fileName: string, reportedType: string): string {
  const mime = reportedType.toLowerCase().split(";")[0].trim();
  if (["application/pdf", "image/png", "image/jpeg", "image/webp"].includes(mime)) return mime;
  if (["", "application/octet-stream", "application/x-pdf"].includes(mime) && /\.pdf$/i.test(fileName)) return "application/pdf";
  return "";
}

export const DV_OPTIONAL_FACT_FIELDS = [
  "ourClaimNumber", "carrierClaimNumber", "carrierName", "carrierAdjusterName",
  "carrierInsuredName", "driverName", "repairStart", "returnedToService",
  "repairCompleted", "estimateDate", "roNumber",
] as const;
export type DvOptionalFactField = typeof DV_OPTIONAL_FACT_FIELDS[number];

export interface DvReportFacts {
  reportId: string; reportDate: string; appraiser: string; methodology: string;
  /** Legacy reference. Only role=our permits treating this as the Whip claim. */
  claimNumber: string; claimNumberRole: "our" | "unknown"; claimantName: string;
  vehicleYear: string; vehicleMake: string; vehicleModel: string; vin: string;
  dateOfLoss: string; repairFacility: string; dvAmount: string;
  adjustedVehicleValue: string; prelossValue: string; postlossValue: string;
  carfaxReported: boolean | null; dvSourcePage: string; warnings: string[];
  /** Optional for old saved reviews/callers; new results omit unsupported fields. */
  ourClaimNumber?: string;
  carrierClaimNumber?: string;
  carrierName?: string;
  carrierAdjusterName?: string;
  /** Only explicitly identified carrier/adverse insured, not claimant/owner/appraiser. */
  carrierInsuredName?: string;
  /** Only an explicitly labeled driver, never automatically the claimant/owner. */
  driverName?: string;
  /** ISO date-only strings from separately labeled dates; never copied from reportDate. */
  repairStart?: string;
  returnedToService?: string;
  repairCompleted?: string;
  estimateDate?: string;
  roNumber?: string;
}

/** The request-only parser uses integer cents; UI and retained reviews use USD dollar strings. */
export function dvReportToDollarFacts(input: DvReportFacts): DvReportFacts {
  const report = { ...input };
  for (const key of ["dvAmount", "adjustedVehicleValue", "prelossValue", "postlossValue"] as const) {
    const value = input[key];
    if (!value) { report[key] = ""; continue; }
    if (!/^(?:0|[1-9]\d{0,13})$/.test(value)) throw new RangeError("Invalid DV currency units.");
    const cents = BigInt(value);
    report[key] = `${cents / BigInt(100)}.${String(cents % BigInt(100)).padStart(2, "0")}`;
  }
  return report;
}

/** A writing aid only. No sample dollar amount, formula, liability conclusion or coverage assertion. */
export const DV_REFERENCE_STARTER = "Diminished value is supported by [appraiser / appraisal company]'s report [report ID], dated [report date], using [stated methodology]. The amount requested is the report's final diminished-value opinion in [section / page]. The appraisal report is enclosed for review.";

export function buildDvReportReference(report: DvReportFacts): string {
  return [
    report.appraiser,
    report.reportId ? `Report ${report.reportId}` : "",
    report.reportDate ? `dated ${report.reportDate}` : "",
    report.methodology,
    report.dvSourcePage ? `final diminished-value opinion: ${report.dvSourcePage}` : "",
  ].filter(Boolean).join("; ");
}
const identity = (value: string) => value.trim().toUpperCase().replace(/\s+/g, "");
export function dvReportConflicts(current: { claimNumber: string; vin: string }, report: DvReportFacts): string[] {
  const conflicts: string[] = [];
  if (current.vin.trim() && report.vin.trim() && identity(current.vin) !== identity(report.vin)) conflicts.push("The report VIN does not match this form's VIN. Do not apply another vehicle's report.");
  const ownReferences = [report.ourClaimNumber || "", report.claimNumberRole === "our" ? report.claimNumber : ""].filter(Boolean);
  if (new Set(ownReferences.map(identity)).size > 1 || (current.claimNumber.trim() && ownReferences.some(reference => identity(current.claimNumber) !== identity(reference)))) conflicts.push("The report's Whip claim number does not match this form. Select the correct claim/report or clear this form before proceeding.");
  return conflicts;
}
