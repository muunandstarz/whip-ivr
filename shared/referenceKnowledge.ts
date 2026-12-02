import sourceData from "./referenceKnowledge.sources.json";

export type ReferenceSource = {
  id: string;
  title: string;
  url: string;
  publisher: string;
  accessedAt: string | null;
  effectiveDate: unknown;
  supportedFields: unknown;
};
export type ReferenceField = {
  value: unknown;
  status: "verified" | "needs-verification";
  citations: string[];
  effectiveDates: unknown;
};
export type ReferenceJurisdiction = {
  state: string;
  name: string;
  status: string;
  verifiedAt: string | null;
  fields: Record<string, ReferenceField>;
  sources: ReferenceSource[];
  coverageDetails: Record<string, unknown>;
  feeDetails: Record<string, unknown>;
  coverageSummary?: string;
  feeSummary?: string;
  unknowns: string[];
  changes?: string[];
};
export const REFERENCE_AUDIT = sourceData as unknown as {
  schemaVersion: number;
  asOfDate: string;
  auditDateUTC: string;
  scope: string;
  sourceErrors: { state: string; error: string }[];
  jurisdictions: Record<string, ReferenceJurisdiction>;
};
export const REFERENCE_JURISDICTIONS = REFERENCE_AUDIT.jurisdictions;
export const REFERENCE_SCOPE = REFERENCE_AUDIT.scope;
export const REFERENCE_SOURCE_QUALITY = {
  jurisdictions: Object.keys(REFERENCE_JURISDICTIONS).length,
  partial: Object.values(REFERENCE_JURISDICTIONS).filter(
    row => row.status === "partial"
  ).length,
  sourceErrors: REFERENCE_AUDIT.sourceErrors.length,
  sourceRecords: Object.values(REFERENCE_JURISDICTIONS).reduce(
    (n, row) => n + row.sources.length,
    0
  ),
  verifiedFields: Object.values(REFERENCE_JURISDICTIONS).reduce(
    (n, row) =>
      n +
      Object.values(row.fields).filter(field => field.status === "verified")
        .length,
    0
  ),
  needsVerification: Object.values(REFERENCE_JURISDICTIONS).reduce(
    (n, row) =>
      n +
      Object.values(row.fields).filter(field => field.status !== "verified")
        .length,
    0
  ),
};

export function referenceValueText(value: unknown): string {
  if (value === null || value === undefined) return "Not established";
  if (typeof value === "boolean")
    return value ? "Yes (qualified)" : "No (qualified)";
  if (Array.isArray(value)) return value.map(referenceValueText).join("; ");
  if (typeof value === "object")
    return Object.entries(value)
      .map(([key, item]) => `${key}: ${referenceValueText(item)}`)
      .join("; ");
  return String(value);
}

export function getReferenceField(
  state: string,
  path: string
): ReferenceField | undefined {
  return REFERENCE_JURISDICTIONS[state.toUpperCase()]?.fields[path];
}

function completeValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (
    typeof value === "string" &&
    /\bunverified\b|not (?:independently |fully )?(?:verified|established)|unresolved|unknown|not (?:retrieved|obtained|reviewed)/i.test(
      value
    )
  )
    return false;
  if (Array.isArray(value)) return value.every(completeValue);
  if (typeof value === "object")
    return Object.values(value).every(completeValue);
  return true;
}

/** No IO, AI calls, policy writes, inference of historical limits, or baseline/internal-rule export.
 * The date is the requested reference snapshot date, NOT evidence of loss-date applicability.
 * Only the audited Eastern snapshot is supported. Historical/future requests fail closed.
 */
export function getVerifiedReferenceContext(state: string, date: string) {
  const code = state.trim().toUpperCase();
  const row = REFERENCE_JURISDICTIONS[code];
  const warnings = [
    REFERENCE_SCOPE,
    "Policy issuance/renewal, loss and service dates, elections, permission, vehicle class and claim type require separate applicability review. Acquisition fees are not reimbursement authority.",
    "Internal Maryland floor, unauthorized-driver deny/extend lists, private contracts and actual insurer limits are excluded. No CPT allowed amounts or live AI supplied.",
  ];
  const validDate =
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(Date.parse(`${date}T00:00:00Z`));
  const supported =
    validDate &&
    date === REFERENCE_AUDIT.asOfDate &&
    row &&
    row.status !== "source-error";
  const facts: {
    field: string;
    value: unknown;
    status: "verified";
    effectiveDates: unknown;
    citations: ReferenceSource[];
  }[] = [];
  if (supported) {
    for (const [field, fact] of Object.entries(row.fields)) {
      // Standalone booleans have inconsistent legacy semantics: use qualified textual requirements instead.
      if (
        [
          "coverage.um",
          "coverage.pip",
          "fees.tax",
          "fees.title",
          "fees.reg",
        ].includes(field)
      )
        continue;
      if (fact.status !== "verified" || !completeValue(fact.value)) continue;
      if (
        /mdfloor|internal|unauthorized|cpt.*amount|future|proposal|proposed|failed/i.test(
          field
        )
      )
        continue;
      const citations = fact.citations
        .map(id => row.sources.find(source => String(source.id) === String(id)))
        .filter((source): source is ReferenceSource =>
          Boolean(/^https?:\/\//.test(source?.url ?? "") && source?.accessedAt)
        );
      if (!citations.length) continue;
      // A solely future-effective source is not operative snapshot authority.
      if (
        citations.every(
          source =>
            typeof source.effectiveDate === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(source.effectiveDate) &&
            source.effectiveDate > date
        )
      )
        continue;
      facts.push({
        field,
        value: structuredClone(fact.value),
        status: "verified",
        effectiveDates: structuredClone(fact.effectiveDates),
        citations: structuredClone(citations),
      });
    }
  }
  return {
    state: code,
    requestedDate: date,
    asOfDate: REFERENCE_AUDIT.asOfDate,
    status: !row
      ? "missing-state"
      : row.status === "source-error"
        ? "source-error"
        : !supported
          ? "needs-date-verification"
          : "partial",
    facts,
    unknowns: [
      ...warnings,
      ...(!supported
        ? [
            "No decision-ready facts for this state/date. Historical and future applicability must be verified separately.",
          ]
        : []),
      ...(row?.unknowns ?? ["State audit missing; needs verification."]),
    ],
    omittedFields: row
      ? Object.keys(row.fields).filter(
          field => !facts.some(fact => fact.field === field)
        )
      : [],
  };
}
