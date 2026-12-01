import {
  applyAcordPreset,
  emptyAcordDraft,
  validAcordDate,
  type AcordDraft,
  type AcordState,
} from "./acordPresets";

/** Corporate identity, liability references and scopes are not handler-editable. */
export const ACORD_HANDLER_LOCKED_FIELDS: readonly (keyof AcordDraft)[] = [
  "producerName",
  "producerAddress",
  "phone",
  "fax",
  "email",
  "insuredOrganization",
  "insuredOrganizationAddress",
  "limitBasis",
  "combinedSingleLimit",
  "biPerson",
  "biAccident",
  "propertyDamage",
  "autoScopes",
] as const;

/** Owner-confirmed current certificate term. Change only after confirmed renewal. */
export const METROCARS_EFFECTIVE_DATE = "2026-02-01";
export const METROCARS_EXPIRATION_DATE = "2027-01-31";
export const METROCARS_EXPIRATION_TIME = "12:00 a.m.";
export const METROCARS_CERTIFICATE_DATE = METROCARS_EFFECTIVE_DATE;
export const METROCARS_RECORD_ID = "S0137";

const STATE_NAMES: Record<AcordState, string> = {
  MD: "Maryland",
  VA: "Virginia",
  FL: "Florida",
  GA: "Georgia",
  IL: "Illinois",
  MA: "Massachusetts",
  PA: "Pennsylvania",
  TX: "Texas",
};

/** Standard wording is conditional on actual authority, not additional coverage. */
export function metrocarsStandardDescription(state: AcordState): string {
  const expiration = METROCARS_EXPIRATION_DATE.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$2/$3/$1");
  return `MetroCars self-insured auto liability for ${STATE_NAMES[state]} (${state}). Subject to actual self-insurance authorization and the applicable agreement; not a carrier-issued policy. Record: ${METROCARS_RECORD_ID}. Expiration: ${expiration} at ${METROCARS_EXPIRATION_TIME}`;
}

export function normalizeAcordHandlerDefaults(
  draft: AcordDraft,
  {
    canEditDefaults,
    metroCertificateDate,
  }: { canEditDefaults: boolean; metroCertificateDate?: string },
): AcordDraft {
  let result = { ...draft };

  if (!canEditDefaults) {
    // Build from fresh defaults, never from stale or forged persisted corporate fields.
    // Copy only locked fields so explicit contact blanks and actual-record inputs survive.
    const canonical = applyAcordPreset(emptyAcordDraft(), draft.preset, draft.state);
    for (const field of ACORD_HANDLER_LOCKED_FIELDS) {
      result = { ...result, [field]: canonical[field] };
    }
  }
  result.autoScopes = [...result.autoScopes];

  if (draft.preset === "metrocars-minimum") {
    const sharedDate = metroCertificateDate ?? METROCARS_CERTIFICATE_DATE;
    result = {
      ...result,
      policyNumber: METROCARS_RECORD_ID,
      revisionNumber: "",
      issueDate: validAcordDate(sharedDate) ? sharedDate : "",
      effectiveDate: METROCARS_EFFECTIVE_DATE,
      expirationDate: METROCARS_EXPIRATION_DATE,
      coverageReference: `MetroCars self-insurance certificate ${METROCARS_RECORD_ID}`,
      description: metrocarsStandardDescription(draft.state),
    };
  }

  return result;
}
