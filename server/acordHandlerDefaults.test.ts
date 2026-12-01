import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ACORD_HANDLER_LOCKED_FIELDS,
  METROCARS_CERTIFICATE_DATE,
  METROCARS_EFFECTIVE_DATE,
  METROCARS_EXPIRATION_DATE,
  METROCARS_EXPIRATION_TIME,
  METROCARS_RECORD_ID,
  metrocarsStandardDescription,
  normalizeAcordHandlerDefaults,
} from "../shared/acordHandlerDefaults";
import {
  ACORD_MINIMUM_REFERENCES,
  ACORD_STATES,
  applyAcordPreset,
  emptyAcordDraft,
  validateAcordDraft,
  type AcordDraft,
  type AcordPreset,
} from "../shared/acordPresets";

const PRESETS: AcordPreset[] = [
  "klutch-fl-uber-black",
  "klutch-minimum",
  "metrocars-minimum",
];
const HANDLER = { canEditDefaults: false };

function complete(preset: AcordPreset = "metrocars-minimum"): AcordDraft {
  return {
    ...applyAcordPreset(emptyAcordDraft("2026-11-19"), preset, "MD"),
    namedOperator: "Synthetic Operator",
    operatorAddress: "100 Example Avenue\nRockville, MD 20850",
    policyNumber: "USER RECORD",
    certificateNumber: "USER OPTIONAL ID",
    revisionNumber: "USER REVISION",
    coverageReference: "ACTUAL RECORD REFERENCE",
    effectiveDate: "2026-01-01",
    expirationDate: "2027-01-01",
    vehicleYear: "2026",
    vehicleMake: "Example",
    vehicleModel: "Model",
    vin: "1HGCM82633A000001",
    plate: "EXAMPLE-1",
    holderName: "Editable Holder",
    holderAddress: "200 Example Avenue",
    metrocarsRepresentative: "Authorized Person",
    metrocarsRepresentativeTitle: "Authorized Title",
  };
}

function forgedCorporate(draft: AcordDraft): AcordDraft {
  return {
    ...draft,
    producerName: "FORGED PRODUCER",
    producerAddress: "FORGED PRODUCER ADDRESS",
    phone: "FORGED PHONE",
    fax: "FORGED FAX",
    email: "forged@example.invalid",
    insuredOrganization: "FORGED ORGANIZATION",
    insuredOrganizationAddress: "FORGED INSURED ADDRESS",
    limitBasis: "both",
    combinedSingleLimit: "999999999",
    biPerson: "999999999",
    biAccident: "999999999",
    propertyDamage: "999999999",
    autoScopes: ["any", "hired"],
  };
}

afterEach(() => vi.useRealTimers());

describe("ACORD shared handler defaults", () => {
  it("exports exactly the corporate, limit and scope fields, not the editable producer contact", () => {
    expect(ACORD_HANDLER_LOCKED_FIELDS).toEqual([
      "producerName", "producerAddress", "phone", "fax", "email",
      "insuredOrganization", "insuredOrganizationAddress", "limitBasis",
      "combinedSingleLimit", "biPerson", "biAccident", "propertyDamage", "autoScopes",
    ]);
    expect(ACORD_HANDLER_LOCKED_FIELDS).not.toContain("contactName");
  });

  it.each(PRESETS)("canonicalizes every stale/forged handler field for %s", preset => {
    const input = forgedCorporate(complete(preset));
    const canonical = applyAcordPreset(emptyAcordDraft(), preset, input.state);
    const result = normalizeAcordHandlerDefaults(input, HANDLER);
    for (const field of ACORD_HANDLER_LOCKED_FIELDS) {
      expect(result[field], field).toEqual(canonical[field]);
    }
  });

  it.each(PRESETS)("keeps Jasmine in a fresh %s draft without manufacturing member data", preset => {
    const result = normalizeAcordHandlerDefaults(
      applyAcordPreset(emptyAcordDraft(), preset, "MD"), HANDLER,
    );
    expect(result.contactName).toBe("Jasmine Lane Acosta");
    expect(result.namedOperator).toBe("");
    expect(result.operatorAddress).toBe("");
    expect(result.vin).toBe("");
    expect(result.coverageReference).toBe(preset === "metrocars-minimum" ? "MetroCars self-insurance certificate S0137" : "");
    expect(result.metrocarsRepresentative).toBe("");
  });

  it.each(PRESETS)("preserves native-admin corporate, limit and scope edits for %s", preset => {
    const input = forgedCorporate(complete(preset));
    const result = normalizeAcordHandlerDefaults(input, { canEditDefaults: true });
    for (const field of ACORD_HANDLER_LOCKED_FIELDS) {
      expect(result[field], field).toEqual(input[field]);
    }
  });

  it.each(["klutch-minimum", "metrocars-minimum"] as const)(
    "uses current-state references rather than persisted limits for %s", preset => {
      const stale = applyAcordPreset(complete(preset), preset, "MD");
      for (const state of ACORD_STATES) {
        const result = normalizeAcordHandlerDefaults({ ...stale, state }, HANDLER);
        expect(result.state).toBe(state);
        expect(result.biPerson).toBe(String(ACORD_MINIMUM_REFERENCES[state].biPerson));
        expect(result.biAccident).toBe(String(ACORD_MINIMUM_REFERENCES[state].biAccident));
        expect(result.propertyDamage).toBe(String(ACORD_MINIMUM_REFERENCES[state].propertyDamage));
        expect(result.limitBasis).toBe("split");
        expect(result.combinedSingleLimit).toBe("");
        expect(result.coverageReference).toBe(preset === "metrocars-minimum" ? "MetroCars self-insurance certificate S0137" : stale.coverageReference);
        if (preset === "metrocars-minimum") {
          expect(result.description).toBe(metrocarsStandardDescription(state));
        }
      }
    },
  );

  it.each(PRESETS)("preserves custom and explicitly blank producer contacts for %s", preset => {
    for (const contactName of ["Handler's Own Contact", "", " "]) {
      const input = { ...forgedCorporate(complete(preset)), contactName };
      expect(normalizeAcordHandlerDefaults(input, HANDLER).contactName).toBe(contactName);
      expect(normalizeAcordHandlerDefaults(input, { canEditDefaults: true }).contactName).toBe(contactName);
    }
  });

  it.each(PRESETS)("preserves member, vehicle, source, holder, dates and actual assertions for %s", preset => {
    const input = {
      ...forgedCorporate(complete(preset)),
      contactName: "Editable Contact",
      additionalInsured: true,
      subrogationWaived: true,
      endorsementReference: "ACTUAL DOCUMENTED PROVISION",
      description: "Original description",
    };
    const snapshot = structuredClone(input);
    const result = normalizeAcordHandlerDefaults(input, HANDLER);
    const preserved = [
      "preset", "state", "contactName", "namedOperator", "operatorAddress",
      "certificateNumber",
      "vehicleYear", "vehicleMake", "vehicleModel", "vin", "plate",
      "holderName", "holderAddress", "metrocarsRepresentative", "metrocarsRepresentativeTitle",
      "additionalInsured", "subrogationWaived", "endorsementReference",
    ] as const;
    for (const field of preserved) expect(result[field], field).toEqual(input[field]);
    if (preset !== "metrocars-minimum") {
      expect(result.issueDate).toBe(input.issueDate);
      expect(result.policyNumber).toBe(input.policyNumber);
      expect(result.revisionNumber).toBe(input.revisionNumber);
      expect(result.coverageReference).toBe(input.coverageReference);
      expect(result.description).toBe(input.description);
      expect(result.effectiveDate).toBe(input.effectiveDate);
      expect(result.expirationDate).toBe(input.expirationDate);
    } else {
      expect(result.effectiveDate).toBe(METROCARS_EFFECTIVE_DATE);
      expect(result.expirationDate).toBe(METROCARS_EXPIRATION_DATE);
    }
    expect(input).toEqual(snapshot);
    expect(normalizeAcordHandlerDefaults(result, HANDLER)).toEqual(result);
  });

  it("keeps scopes independently mutable without changing the input draft", () => {
    for (const canEditDefaults of [false, true]) {
      const input = complete();
      const result = normalizeAcordHandlerDefaults(input, { canEditDefaults });
      expect(result.autoScopes).not.toBe(input.autoScopes);
      result.autoScopes.push("owned");
      expect(input.autoScopes).toEqual(["scheduled"]);
    }
  });

  it.each(PRESETS)("does not invent or normalize a generic certificate ID for %s", preset => {
    for (const certificateNumber of ["", "USER / OPTIONAL ID"]) {
      const result = normalizeAcordHandlerDefaults({ ...complete(preset), certificateNumber }, HANDLER);
      expect(result.certificateNumber).toBe(certificateNumber);
    }
  });
});

describe("MetroCars shared record, date and standard description", () => {
  it("uses the confirmed shared term, never today, a saved rental date, or an automatic renewal", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2040-06-15T12:00:00Z"));
    expect(METROCARS_CERTIFICATE_DATE).toBe("2026-02-01");
    expect(METROCARS_EFFECTIVE_DATE).toBe("2026-02-01");
    expect(METROCARS_EXPIRATION_DATE).toBe("2027-01-31");
    expect(METROCARS_EXPIRATION_TIME).toBe("12:00 a.m.");
    expect(METROCARS_RECORD_ID).toBe("S0137");
    for (const canEditDefaults of [false, true]) {
      const result = normalizeAcordHandlerDefaults({ ...complete(), issueDate: "2040-06-15", effectiveDate: "2040-06-15", expirationDate: "2041-06-14" }, { canEditDefaults });
      expect(result.issueDate).toBe("2026-02-01");
      expect(result.effectiveDate).toBe("2026-02-01");
      expect(result.expirationDate).toBe("2027-01-31");
      expect(validateAcordDraft(result)).toEqual([]);
    }
  });

  it.each([false, true])("enforces S0137 and no revision in any mode (admin=%s)", canEditDefaults => {
    const result = normalizeAcordHandlerDefaults(complete(), {
      canEditDefaults, metroCertificateDate: "2026-11-19",
    });
    expect(result.policyNumber).toBe("S0137");
    expect(result.revisionNumber).toBe("");
    expect(result.issueDate).toBe("2026-11-19");
    expect(result.certificateNumber).toBe("USER OPTIONAL ID");
  });

  it("fixes the user-confirmed S0137 reference for all roles without inferring approvals or endorsements", () => {
    for (const canEditDefaults of [false, true]) {
      for (const coverageReference of ["", "FORGED REFERENCE", "ACTUAL ALTERNATIVE REFERENCE"]) {
        const result = normalizeAcordHandlerDefaults({ ...complete(), coverageReference }, { canEditDefaults });
        expect(result.coverageReference).toBe("MetroCars self-insurance certificate S0137");
        expect(result.additionalInsured).toBe(false);
        expect(result.subrogationWaived).toBe(false);
        expect(result.endorsementReference).toBe("");
        expect(result).not.toHaveProperty("consent");
        expect(result).not.toHaveProperty("approved");
      }
    }
  });

  it.each(["2024-02-29", "2026-11-19"])("uses a supplied valid shared ISO date: %s", metroCertificateDate => {
    for (const canEditDefaults of [false, true]) {
      const result = normalizeAcordHandlerDefaults(complete(), { canEditDefaults, metroCertificateDate });
      expect(result.issueDate).toBe(metroCertificateDate);
    }
  });

  it.each(["", "2026-02-29", "2026-04-31", "2026-13-01", "11/19/2026", "2026-11-19T00:00:00Z", " 2026-11-19", "today"])(
    "leaves an invalid supplied shared date blank instead of using draft or current date: %s", metroCertificateDate => {
      for (const canEditDefaults of [false, true]) {
        expect(normalizeAcordHandlerDefaults(complete(), { canEditDefaults, metroCertificateDate }).issueDate).toBe("");
      }
    },
  );

  it("does not apply a MetroCars shared date, record or description to Klutch", () => {
    for (const preset of ["klutch-fl-uber-black", "klutch-minimum"] as const) {
      const input = { ...complete(preset), description: "Manual Klutch note" };
      const result = normalizeAcordHandlerDefaults(input, { ...HANDLER, metroCertificateDate: "2024-02-29" });
      expect(result.issueDate).toBe(input.issueDate);
      expect(result.policyNumber).toBe(input.policyNumber);
      expect(result.revisionNumber).toBe(input.revisionNumber);
      expect(result.description).toBe(input.description);
    }
  });

  it("builds truthful standard descriptions for all supported state names/codes without user text or invented coverage", () => {
    const stateNames = {
      MD: "Maryland", VA: "Virginia", FL: "Florida", GA: "Georgia",
      IL: "Illinois", MA: "Massachusetts", PA: "Pennsylvania", TX: "Texas",
    };
    for (const state of ACORD_STATES) {
      const expected = metrocarsStandardDescription(state);
      expect(expected).toContain(`${stateNames[state]} (${state})`);
      expect(expected).toContain("self-insured auto liability");
      expect(expected).toContain("Subject to actual self-insurance authorization and the applicable agreement");
      expect(expected).toContain("not a carrier-issued policy");
      expect(expected).toContain("Record: S0137");
      expect(expected).toContain("Expiration: 01/31/2027 at 12:00 a.m.");
      expect(expected).not.toMatch(/PIP|additional coverage|additional insured|endorsement|waiver|guarantee|\d{4}-\d{2}-\d{2}|\$/i);
      for (const canEditDefaults of [false, true]) {
        const result = normalizeAcordHandlerDefaults({
          ...complete(), state, description: "FORGED guaranteed PIP and additional coverage",
        }, { canEditDefaults });
        expect(result.description).toBe(expected);
        expect(result.description).not.toContain("FORGED");
      }
    }
  });
});

describe("MetroCars focused completeness validation", () => {
  function ready(): AcordDraft {
    return normalizeAcordHandlerDefaults(complete(), { ...HANDLER, metroCertificateDate: "2026-11-19" });
  }

  it("makes holder name and address optional, independently editable, and certificate ID optional", () => {
    for (const holder of [
      { holderName: "", holderAddress: "" },
      { holderName: "Custom Holder", holderAddress: "" },
      { holderName: "", holderAddress: "Custom Address" },
    ]) {
      const input = { ...ready(), ...holder, certificateNumber: "" };
      const result = normalizeAcordHandlerDefaults(input, { ...HANDLER, metroCertificateDate: input.issueDate });
      expect(result.holderName).toBe(holder.holderName);
      expect(result.holderAddress).toBe(holder.holderAddress);
      expect(validateAcordDraft(result)).toEqual([]);
    }
  });

  it.each(["klutch-fl-uber-black", "klutch-minimum"] as const)("keeps holder requirements and optional plate unchanged for %s", preset => {
    const input = { ...complete(preset), holderName: "", holderAddress: "", plate: "" };
    expect(validateAcordDraft(input)).toEqual(["Certificate holder", "Certificate holder address"]);
  });

  it("requires MetroCars plate, operator name/address and every vehicle input", () => {
    expect(validateAcordDraft(ready())).toEqual([]);
    for (const [field, error] of [
      ["namedOperator", "Named operator"],
      ["operatorAddress", "Operator address"],
      ["vehicleYear", "Vehicle year / make / model"],
      ["vehicleMake", "Vehicle year / make / model"],
      ["vehicleModel", "Vehicle year / make / model"],
      ["vin", "Vehicle VIN"],
      ["plate", "Vehicle plate"],
    ] as const) {
      for (const blank of ["", " "]) {
        expect(validateAcordDraft({ ...ready(), [field]: blank })).toContain(error);
      }
    }
    expect(validateAcordDraft({ ...ready(), vin: "INVALIDVIN" })).toContain("VIN (17 valid characters required)");
  });

  it("continues to require actual source, dates, representative and endorsement evidence", () => {
    const input = ready();
    expect(validateAcordDraft({ ...input, coverageReference: "" })).toContain("Verified policy / self-insurance source reference");
    expect(validateAcordDraft({ ...input, effectiveDate: "" })).toContain("Policy effective date (valid date required)");
    expect(validateAcordDraft({ ...input, expirationDate: "" })).toContain("Policy expiration date (valid date required)");
    expect(validateAcordDraft({ ...input, metrocarsRepresentative: "" })).toContain("MetroCars authorized representative name and title");
    expect(validateAcordDraft({ ...input, metrocarsRepresentativeTitle: "" })).toContain("MetroCars authorized representative name and title");
    expect(validateAcordDraft({ ...input, additionalInsured: true, endorsementReference: "" })).toContain("Actual provision / endorsement reference for additional-insured or waiver status");
  });
});
