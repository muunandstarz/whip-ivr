import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  TL_NOTICE_STATES,
  buildTlNoticeText,
  emptyTlNoticeDraft,
  restoreTlNoticeDraft,
  tlNoticeFilename,
  validateTlNoticeDraft,
  type TlNoticeDraft,
  type TlNoticeState,
} from "../shared/tlNoticeLetters";

// Source receipt: supplied TotalLossNoticeLettersbyState.pdf, pages 1–9.
// Digests were computed from each extracted HANDLER NOTES body, retaining its
// line wrapping and punctuation, with PDF indentation/trailing space removed.
// They are intentionally fixed offline fixtures, not current-law assertions.
const sourceNotesSha256: Record<TlNoticeState, string> = {
  MD: "043ce1a9444084df711fc34461ef767bcaed87d213f6388a7a9bd8e3ce19329d",
  GA: "b94cabe1ad9ddaeccfdd5bf30132c64757b4f690f6c010857c8b2c1a2ff0788a",
  FL: "f749621e53710158039b657b81f22103702a6e23bfb7b5a8245f3a215352effe",
  IL: "f08440b28e5673818939a54f2c633a7d6acf1031e184df464dff18217e075720",
  VA: "1342c103acfc9634f490c5e5f757d8fe917938346ed76c9bd00375e44a862609",
  PA: "ecf9bc9ac1c5539ef5377e76de16308cac9f1b8e345c3eb7776dd7c57eb3f48e",
  NJ: "c64d28626ed57eeb26980ad427801da507c076dbee8c413583260b9f7545d4f3",
  MA: "3a854098630e059166a00976b9cebe9400bd2a2fb5c26f56a52b9fc120ad99be",
  TX: "ec786d68f28aea584bbafdfbfae3a000674df12cafbb438c70e49f3871b675ca",
};
const sourceNames: Record<TlNoticeState, string> = {
  MD: "Maryland", GA: "Georgia", FL: "Florida", IL: "Illinois", VA: "Virginia",
  PA: "Pennsylvania", NJ: "New Jersey", MA: "Massachusetts", TX: "Texas",
};
const sourceOpening = "Whip Claims Management is handling the property damage claim referenced above. We have completed our evaluation of the damage to your vehicle. The cost to repair exceeds the value of the vehicle, so we have determined that it is a total loss.";
const sourceValuation = "A copy of the valuation of your vehicle is enclosed.";
const sourceRequest = "You may send these by reply to claims@drivewhip.com or by calling the number below. Please include your claim number.";
const sourceMaryland = "You may ask us in writing for any of the following: (1) a copy of the settlement offer; (2) the method used to value your vehicle, including the books, manuals or databases used; (3) a detailed explanation of how the total loss value was calculated, including any value added for options; (4) a list of all deductions from the value; and (5) a copy of the inspection guidelines used to assess your vehicle’s condition at the time of loss. We will respond to a written request within 7 business days. You may reject a settlement offer in writing and make a counteroffer.";
const sourceIllinois = "The notice “Total Loss Automobile Claims” is enclosed. It explains your rights.";
const sourceCollection = "To move your claim forward, please send us the following:\n  If there is a loan or lease on the vehicle, the name of your lienholder and your account number with them.\n  A copy of your driver’s license.\n  The title to the vehicle, if you have it. If a lienholder holds the title, we will request it from them.\n  A copy of your current registration.";
const sourcePennsylvania = "As of the date of the appraisal, the salvage value of your vehicle is $125.20 and towing and storage charges are $9.01. Pennsylvania law requires a certificate of salvage to be filed for a vehicle that is a total loss. The total loss evaluation report is enclosed.";

function filled(state: TlNoticeState = "GA", override: Partial<TlNoticeDraft> = {}): TlNoticeDraft {
  return {
    ...emptyTlNoticeDraft("Test Handler", new Date(2026, 11, 14, 12)),
    state, claimantType: "third-party", claimantName: "Test Claimant",
    mailingAddress: "123 Test Road\nTest City, GA 30000", claimNumber: "TEST-CLAIM-001-02",
    memberName: "Test Member", dateOfLoss: "2026-11-30", vehicleYear: "2020",
    vehicleMake: "Test Make", vehicleModel: "Test Model", vin: "1HGCM82633A004352",
    appraisalDate: "2026-12-10", salvageValue: "125.20", towingStorageCharges: "9.01",
    ...override,
  };
}

function sourceExpected(state: TlNoticeState, extra: string[] = []): string {
  return [
    `Total Loss Notice\n${sourceNames[state]}`,
    "Whip Claims Management\nP.O. Box 10622 Rockville, MD 20849-0622\n(855) 906-5949 | claims@drivewhip.com",
    "2026-12-14\nTest Claimant\n123 Test Road\nTest City, GA 30000",
    "Claim No.    TEST-CLAIM-001-02\nOur Member    Test Member\nDate of Loss    2026-11-30\nVehicle    2020 Test Make Test Model · VIN 1HGCM82633A004352"
      + (state === "PA" ? "\nAppraisal Date    2026-12-10" : ""),
    "Re: Total loss notice", "Dear Test Claimant,", `${sourceOpening} ${sourceValuation}`,
    "Nothing needs to be signed at this time. Settlement documents will follow separately.",
    sourceCollection, sourceRequest, ...extra, "Please contact me with any questions.",
    "Respectfully,", "Test Handler\nClaims Adjuster\nWhip Claims Management\n(855) 906-5949 | claims@drivewhip.com",
    "Whip Claims Management | PO BOX 10622 Rockville, MD 20850 | (855) 906-5949",
  ].join("\n\n");
}

const stateCodes = Object.keys(sourceNames) as TlNoticeState[];

describe("TL notice source fidelity and recipient isolation", () => {
  it("exports exactly the supplied states in page order", () => {
    expect(TL_NOTICE_STATES.map(({ code }) => code)).toEqual(["MD", "GA", "FL", "IL", "VA", "PA", "NJ", "MA", "TX"]);
    expect(TL_NOTICE_STATES).toHaveLength(9);
    for (const state of TL_NOTICE_STATES) expect(state.name).toBe(sourceNames[state.code]);
  });

  it.each(stateCodes)("retains %s handler notes verbatim against the source receipt", state => {
    const note = TL_NOTICE_STATES.find(item => item.code === state)!.handlerNotes;
    expect(createHash("sha256").update(note).digest("hex")).toBe(sourceNotesSha256[state]);
  });

  it.each(stateCodes)("matches the %s source recipient letter including all common paragraphs", state => {
    const extra = state === "MD" ? [sourceMaryland] : state === "PA" ? [sourcePennsylvania] : [];
    const output = buildTlNoticeText(filled(state));
    expect(output).toBe(sourceExpected(state, extra));
    expect(validateTlNoticeDraft(filled(state))).toEqual([]);
    expect(output).not.toMatch(/HANDLER NOTES|REMOVE BEFORE SENDING|Whip Claims Management · Internal|\[First-party claimants only\]|Exhibit A|COMAR|O\.C\.G\.A\.|SB 1268|N\.J\.A\.C\.|Chapter 62|VTR-436/);
    for (const item of TL_NOTICE_STATES) expect(output).not.toContain(item.handlerNotes);
  });

  it.each(stateCodes)("omits only the valuation assertion and MD block when %s has no valuation", state => {
    const yes = buildTlNoticeText(filled(state));
    const no = buildTlNoticeText(filled(state, { valuationIncluded: false }));
    expect(no).toBe(yes.replace(` ${sourceValuation}`, "").replace(state === "MD" ? `${sourceMaryland}\n\n` : "unused-marker", ""));
    expect(no).not.toContain(sourceValuation);
    expect(no).not.toContain(sourceMaryland);
    if (state === "PA") {
      expect(no).toContain("The total loss evaluation report is enclosed.");
      expect(validateTlNoticeDraft(filled(state, { valuationIncluded: false })).join(" ")).toContain("Pennsylvania requires the actual total loss evaluation report");
    } else expect(validateTlNoticeDraft(filled(state, { valuationIncluded: false }))).toEqual([]);
  });

  it("does not fabricate values or include instructions in a blank on-screen preview", () => {
    const output = buildTlNoticeText({ ...emptyTlNoticeDraft(), noticeDate: "" });
    expect(output).toContain("[Claimant name]");
    expect(output).toContain("[Mailing address]");
    expect(output).toContain("[full claim number]");
    expect(output).toContain("[Handler name]");
    expect(output).not.toMatch(/First-party claimants only|HANDLER NOTES|REMOVE BEFORE SENDING|Internal|Giovanni/);
    expect(validateTlNoticeDraft(emptyTlNoticeDraft()).length).toBeGreaterThan(0);
  });
});

describe("Maryland and Illinois source branches", () => {
  it.each(["first-party", "third-party"] as const)("includes the full Maryland rights block for %s with valuation", claimantType => {
    expect(buildTlNoticeText(filled("MD", { claimantType }))).toBe(sourceExpected("MD", [sourceMaryland]));
    expect(buildTlNoticeText(filled("MD", { claimantType, valuationIncluded: false }))).not.toContain(sourceMaryland);
  });

  it("includes only the exact Illinois sentence for a confirmed first-party enclosure", () => {
    const draft = filled("IL", { claimantType: "first-party", illinoisNoticeIncluded: true });
    expect(buildTlNoticeText(draft)).toBe(sourceExpected("IL", [sourceIllinois]));
    expect(validateTlNoticeDraft(draft)).toEqual([]);
    expect(buildTlNoticeText(draft)).not.toContain("[First-party claimants only]");
    expect(buildTlNoticeText(draft)).not.toContain("Exhibit A");
  });

  it("blocks unconfirmed Illinois first-party generation without falsely asserting an enclosure", () => {
    const draft = filled("IL", { claimantType: "first-party", illinoisNoticeIncluded: false });
    expect(buildTlNoticeText(draft)).not.toContain(sourceIllinois);
    expect(validateTlNoticeDraft(draft)).toEqual([
      "Illinois first-party notice: attach the actual “Total Loss Automobile Claims” notice and confirm it is enclosed before generating.",
    ]);
  });

  it.each([false, true])("omits Illinois rights for third-party regardless of confirmation %s", illinoisNoticeIncluded => {
    const draft = filled("IL", { illinoisNoticeIncluded });
    expect(buildTlNoticeText(draft)).toBe(sourceExpected("IL"));
    expect(validateTlNoticeDraft(draft)).toEqual([]);
  });

  it("requires Illinois claimant type without imposing it on the other source states", () => {
    expect(validateTlNoticeDraft(filled("IL", { claimantType: "" })).join(" ")).toContain("Illinois requires a claimant type");
    expect(buildTlNoticeText(filled("IL", { claimantType: "", illinoisNoticeIncluded: true }))).not.toContain(sourceIllinois);
    for (const state of stateCodes.filter(state => state !== "IL")) expect(validateTlNoticeDraft(filled(state, { claimantType: "" }))).toEqual([]);
  });
});

describe("Pennsylvania appraisal disclosure and exact cents", () => {
  it("retains the exact PA paragraph and records the actual appraisal date in metadata", () => {
    expect(buildTlNoticeText(filled("PA"))).toContain(sourcePennsylvania);
    expect(buildTlNoticeText(filled("PA"))).toContain("Appraisal Date    2026-12-10");
    expect(validateTlNoticeDraft(filled("PA"))).toEqual([]);
  });

  it.each([
    ["0", "$0.00"], ["0.00", "$0.00"], ["0.01", "$0.01"], ["1.1", "$1.10"],
    ["000125.20", "$125.20"], [" 125.20 ", "$125.20"], ["1234567.89", "$1,234,567.89"],
    ["9007199254740993.01", "$9,007,199,254,740,993.01"],
    ["99999999999999999999999999999.99", "$99,999,999,999,999,999,999,999,999,999.99"],
  ])("preserves input %s as exact dollars %s without Number/float rounding", (input, expected) => {
    const draft = filled("PA", { salvageValue: input, towingStorageCharges: input });
    expect(validateTlNoticeDraft(draft)).toEqual([]);
    expect(buildTlNoticeText(draft)).toContain(`salvage value of your vehicle is ${expected} and towing and storage charges are ${expected}.`);
  });

  it.each(["none", "NONE", " None "])("permits explicit towing/storage %s without guessing zero", input => {
    const draft = filled("PA", { salvageValue: "0", towingStorageCharges: input });
    expect(validateTlNoticeDraft(draft)).toEqual([]);
    expect(buildTlNoticeText(draft)).toContain("salvage value of your vehicle is $0.00 and towing and storage charges are none.");
  });

  it.each(["", " ", "-1", "+1", "1.001", "1.999", "NaN", "Infinity", "1e3", "$1.00", "1,000.00", ".01", "1.", "1 00", "0x10", "９９.００", "9".repeat(33)])("rejects missing/invalid PA dollar input %s without rounding it", input => {
    const draft = filled("PA", { salvageValue: input, towingStorageCharges: input });
    const errors = validateTlNoticeDraft(draft).join(" ");
    expect(errors).toContain("Pennsylvania salvage value is required");
    expect(errors).toContain("Pennsylvania towing and storage charges are required");
    expect(buildTlNoticeText(draft)).toContain("salvage value of your vehicle is [$] and towing and storage charges are [$ or none].");
  });

  it("allows none only for towing/storage, never salvage", () => {
    expect(validateTlNoticeDraft(filled("PA", { salvageValue: "none", towingStorageCharges: "none" }))).toHaveLength(1);
    expect(validateTlNoticeDraft(filled("PA", { salvageValue: "none", towingStorageCharges: "none" }))[0]).toContain("salvage value");
  });

  it.each(["", "2026-02-29", "2026-04-31", "2026-13-01", "2026-00-01", "2026-12-00", "2026-12-32", "2026-1-01", "0000-01-01", "12/10/2026", "2026-12-10T00:00:00Z"])("requires actual appraisal calendar date: %s", appraisalDate => {
    expect(validateTlNoticeDraft(filled("PA", { appraisalDate })).join(" ")).toContain("Pennsylvania appraisal date is required and must be a real calendar date");
    expect(buildTlNoticeText(filled("PA", { appraisalDate }))).toContain("Appraisal Date    [appraisal date]");
  });

  it("requires report confirmation independently of valid dates and amounts", () => {
    expect(validateTlNoticeDraft(filled("PA", { valuationIncluded: false }))).toEqual([
      "Pennsylvania requires the actual total loss evaluation report to be enclosed; attach it and confirm valuation included before generating.",
    ]);
  });
});

describe("normal notice validation", () => {
  it("rejects trailing line separators on exact-length vehicle data and PA amounts", () => {
    const vehicleDraft = filled("GA", { vehicleYear: "2020\n", vin: "1HGCM82633A004352\n" });
    expect(validateTlNoticeDraft(vehicleDraft).join(" ")).toContain("Vehicle year is required and must be four digits");
    expect(validateTlNoticeDraft(vehicleDraft).join(" ")).toContain("VIN must contain exactly 17");
    expect(buildTlNoticeText(vehicleDraft)).toContain("Vehicle    [year] Test Make Test Model · VIN [VIN]");
    const amountDraft = filled("PA", { salvageValue: "10.00\n", towingStorageCharges: "none\n" });
    expect(validateTlNoticeDraft(amountDraft).join(" ")).toContain("Pennsylvania salvage value is required");
    expect(validateTlNoticeDraft(amountDraft).join(" ")).toContain("Pennsylvania towing and storage charges are required");
    expect(buildTlNoticeText(amountDraft)).toContain("salvage value of your vehicle is [$] and towing and storage charges are [$ or none].");
  });

  it.each(["noticeDate", "dateOfLoss"] as const)("validates actual %s calendar dates, including leap years and century rules", key => {
    for (const date of ["2024-02-29", "2000-02-29", "2026-12-31", "0001-01-01"]) {
      expect(validateTlNoticeDraft(filled("GA", { [key]: date }))).toEqual([]);
    }
    for (const date of ["", "2026-02-29", "1900-02-29", "2026-04-31", "2026-00-01", "2026-13-01", "0000-01-01", "2026-12-00", "2026-1-2", "2026-12-14junk"]) {
      expect(validateTlNoticeDraft(filled("GA", { [key]: date })).join(" ")).toMatch(/real calendar date/);
    }
  });

  it.each([
    ["claimantName", "Claimant name"], ["mailingAddress", "Mailing address"],
    ["claimNumber", "Full claim number"], ["memberName", "Member name"],
    ["vehicleMake", "Vehicle make"], ["vehicleModel", "Vehicle model"], ["handlerName", "Handler name"],
  ] as const)("requires nonempty actual %s, with a field-specific message", (key, label) => {
    for (const input of ["", "   "]) expect(validateTlNoticeDraft(filled("GA", { [key]: input }))).toContain(`${label} is required.`);
    expect(validateTlNoticeDraft(filled("GA", { [key]: "[template placeholder]" })).join(" ")).toContain(`${label} must contain the actual value`);
  });

  it.each([
    ["claimantName", 160], ["memberName", 160], ["handlerName", 160],
    ["mailingAddress", 1000], ["claimNumber", 120], ["vehicleMake", 80], ["vehicleModel", 120],
  ] as const)("bounds %s at %i without truncating customer data", (key, max) => {
    expect(validateTlNoticeDraft(filled("GA", { [key]: "a".repeat(max) }))).toEqual([]);
    expect(validateTlNoticeDraft(filled("GA", { [key]: "a".repeat(max + 1) })).join(" ")).toContain(`${max} characters or fewer`);
    expect(restoreTlNoticeDraft({ [key]: "a".repeat(max + 1) })[key]).toBe("");
  });

  it("permits legitimate names, full claim punctuation, and multiline mailing addresses", () => {
    expect(validateTlNoticeDraft(filled("GA", {
      claimantName: "Renée O’Connor-Smith", memberName: "Example Company, LLC",
      claimNumber: "FULL/CLAIM.2026 #001-02", mailingAddress: "Suite 10\n123 Road\nCity, MD 20850",
    }))).toEqual([]);
  });

  it("rejects address control characters and excessive lines, but not a normal address", () => {
    for (const mailingAddress of ["address\u0000", "address\tunit", "address\u202e", Array(9).fill("line").join("\n")]) {
      expect(validateTlNoticeDraft(filled("GA", { mailingAddress })).join(" ")).toContain("Mailing address contains unsupported control characters or more than 8 address lines");
    }
    for (const claimantName of ["Name\nInternal instruction", "Name\u0000", "Name\u2028", "Name\u2066"]) {
      expect(validateTlNoticeDraft(filled("GA", { claimantName })).join(" ")).toContain("Claimant name contains unsupported control characters");
    }
  });

  it.each(["", "20", "20200", "202a", "0000", " 2020"])("rejects invalid four-digit vehicle year %s", vehicleYear => {
    expect(validateTlNoticeDraft(filled("GA", { vehicleYear })).join(" ")).toContain("Vehicle year is required and must be four digits");
  });

  it("requires a 17-character VIN excluding I, O, Q", () => {
    for (const vin of ["", "1HGCM82633A00435", "1HGCM82633A0043520", "1IGCM82633A004352", "1OGCM82633A004352", "1QGCM82633A004352", "1HGCM82633A00435-", "1hgcm82633a00435i"]) {
      expect(validateTlNoticeDraft(filled("GA", { vin })).join(" ")).toContain("VIN must contain exactly 17 letters or digits, excluding I, O, and Q");
    }
    expect(validateTlNoticeDraft(filled("GA", { vin: "1hgcm82633a004352" }))).toEqual([]);
  });

  it("rejects unsupported states and malformed runtime enums/booleans", () => {
    for (const state of ["", "CA", "md", "Maryland", "__proto__"]) {
      expect(validateTlNoticeDraft(filled("GA", { state: state as TlNoticeState })).join(" ")).toContain("nine supported states");
    }
    const malformed = { ...filled(), claimantType: "customer", valuationIncluded: "true", illinoisNoticeIncluded: 1 } as unknown as TlNoticeDraft;
    const errors = validateTlNoticeDraft(malformed).join(" ");
    expect(errors).toContain("Claimant type must be first-party or third-party");
    expect(errors).toContain("vehicle valuation is enclosed (true or false)");
    expect(errors).toContain("Illinois notice enclosure confirmation must be true or false");
  });
});

describe("defaults and defensive restoration", () => {
  it("has exactly the agreed field contract, local YYYY-MM-DD date, and no guessed customer values", () => {
    const draft = emptyTlNoticeDraft("Provided Handler", new Date(2026, 11, 14, 12));
    expect(draft).toEqual({
      state: "", claimantType: "", noticeDate: "2026-12-14", claimantName: "", mailingAddress: "",
      claimNumber: "", memberName: "", dateOfLoss: "", vehicleYear: "", vehicleMake: "", vehicleModel: "",
      vin: "", handlerName: "Provided Handler", valuationIncluded: true, illinoisNoticeIncluded: false,
      appraisalDate: "", salvageValue: "", towingStorageCharges: "",
    });
    expect(emptyTlNoticeDraft().handlerName).toBe("");
    expect(emptyTlNoticeDraft("", new Date("invalid")).noticeDate).toBe("");
  });

  it.each([null, undefined, "draft", 123, false, [], new Date(), new Map()])("handles non-record input %s", input => {
    expect(restoreTlNoticeDraft(input, "Handler")).toEqual(emptyTlNoticeDraft("Handler"));
  });

  it("restores all and only known own fields with amounts preserved as entered", () => {
    const draft = filled("PA", { salvageValue: "9007199254740993.01", towingStorageCharges: "none" });
    const restored = restoreTlNoticeDraft({ ...draft, handlerNotes: "SECRET INTERNAL NOTES", other: "do not copy", constructor: "malicious", body: "do not use" });
    expect(restored).toEqual(draft);
    expect(Object.keys(restored)).toEqual(Object.keys(emptyTlNoticeDraft()));
    expect(buildTlNoticeText(restored)).not.toMatch(/SECRET INTERNAL NOTES|do not copy|malicious|do not use/);
  });

  it("does not accept forged/prototype-inherited drafts or prototype pollution keys", () => {
    const inherited = Object.create(filled());
    expect(restoreTlNoticeDraft(inherited, "Provided")).toEqual(emptyTlNoticeDraft("Provided"));
    const malicious = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"claimantName":"Actual Name","state":"GA"}');
    const restored = restoreTlNoticeDraft(malicious);
    expect(restored.claimantName).toBe("Actual Name");
    expect(restored.state).toBe("GA");
    expect(Object.getPrototypeOf(restored)).toBe(Object.prototype);
    expect(hasOwn(restored, "__proto__")).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(restoreTlNoticeDraft(Object.assign(Object.create(null), filled()))).toEqual(filled());
  });

  it("does not invoke accessors and handles throwing/revoked proxies", () => {
    let reads = 0;
    const input = { state: "GA" };
    Object.defineProperty(input, "claimantName", { enumerable: true, get() { reads++; throw new Error("must not execute"); } });
    expect(restoreTlNoticeDraft(input).claimantName).toBe("");
    expect(reads).toBe(0);
    expect(restoreTlNoticeDraft(new Proxy({}, { getPrototypeOf() { throw new Error("corrupt"); } }), "Handler")).toEqual(emptyTlNoticeDraft("Handler"));
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    expect(restoreTlNoticeDraft(proxy, "Handler")).toEqual(emptyTlNoticeDraft("Handler"));
  });

  it("rejects oversized or wrong-type strings without silently truncating meaningful data", () => {
    const restored = restoreTlNoticeDraft({
      claimantName: "N".repeat(161), mailingAddress: "A".repeat(1001), claimNumber: "C".repeat(121),
      memberName: "M".repeat(161), handlerName: "H".repeat(161), vehicleMake: "M".repeat(81),
      vehicleModel: "M".repeat(121), noticeDate: "2026-12-14oversize", dateOfLoss: 20261201,
      vin: "1HGCM82633A004352oversize", vehicleYear: 2020, appraisalDate: {},
      salvageValue: 0, towingStorageCharges: "9".repeat(33),
    });
    for (const key of ["claimantName", "mailingAddress", "claimNumber", "memberName", "handlerName", "vehicleMake", "vehicleModel", "noticeDate", "dateOfLoss", "vin", "vehicleYear", "appraisalDate", "salvageValue", "towingStorageCharges"] as const) {
      expect(restored[key]).toBe("");
    }
    expect(validateTlNoticeDraft({ ...restored, state: "PA" }).join(" ")).toContain("Pennsylvania salvage value is required");
  });

  it("cleans surrounding whitespace/CRLF but rejects controls and single-line injection", () => {
    expect(restoreTlNoticeDraft({ claimantName: " Actual Name ", mailingAddress: "  Road\r\nCity  " }).claimantName).toBe("Actual Name");
    expect(restoreTlNoticeDraft({ mailingAddress: "  Road\r\nCity  " }).mailingAddress).toBe("Road\nCity");
    expect(restoreTlNoticeDraft({ claimantName: "Name\nInjected text", claimNumber: "claim\u0000" }).claimantName).toBe("");
    expect(restoreTlNoticeDraft({ claimNumber: "claim\u0000" }).claimNumber).toBe("");
  });

  it("never coerces strings or numbers into true enclosure flags or valid enums", () => {
    for (const valuationIncluded of ["true", "false", 1, 0, null, {}, undefined]) {
      const draft = restoreTlNoticeDraft({ valuationIncluded, illinoisNoticeIncluded: valuationIncluded, state: "CA", claimantType: "customer" });
      expect(draft.valuationIncluded).toBe(false);
      expect(draft.illinoisNoticeIncluded).toBe(false);
      expect(draft.state).toBe("");
      expect(draft.claimantType).toBe("");
    }
    expect(restoreTlNoticeDraft({}).valuationIncluded).toBe(true);
    expect(restoreTlNoticeDraft({ valuationIncluded: false }).valuationIncluded).toBe(false);
    expect(restoreTlNoticeDraft({ valuationIncluded: true, illinoisNoticeIncluded: true }).illinoisNoticeIncluded).toBe(true);
  });

  it("preserves explicitly empty handler names rather than replacing them with a guessed person", () => {
    expect(restoreTlNoticeDraft({}, "Provided").handlerName).toBe("Provided");
    expect(restoreTlNoticeDraft({ handlerName: "" }, "Provided").handlerName).toBe("");
  });
});

const hasOwn = (object: object, key: PropertyKey) => Object.prototype.hasOwnProperty.call(object, key);

describe("safe notice filenames", () => {
  it("is deterministic and contains state, full safe claim number, notice date, and PDF extension", () => {
    expect(tlNoticeFilename(filled())).toBe("Whip_TLNotice_GA_TEST-CLAIM-001-02_2026-12-14.pdf");
    expect(tlNoticeFilename(filled())).toBe(tlNoticeFilename(filled()));
  });

  it.each(["../../etc/passwd", "..\\..\\private\\file", "CON", "claim.pdf.exe", "Claim/<name>:?*|\"", "é claim 中文", "\u0000\n\r\u202e/../", "a".repeat(10000), "", "---___"])("uses a bounded safe basename (case %#)", claimNumber => {
    const filename = tlNoticeFilename(filled("MD", { claimNumber }));
    expect(filename).toMatch(/^Whip_TLNotice_MD_[A-Za-z0-9_-]+_2026-12-14\.pdf$/);
    expect(filename).not.toMatch(/[\\/\x00-\x1f]/);
    expect(filename).not.toContain("..");
    expect(filename.length).toBeLessThan(120);
  });

  it("never places invalid state/date data in the filename", () => {
    expect(tlNoticeFilename({ ...emptyTlNoticeDraft(), noticeDate: "" })).toBe("Whip_TLNotice_State_Claim_Undated.pdf");
    expect(tlNoticeFilename(filled("../../BAD" as TlNoticeState, { noticeDate: "2026-02-29" }))).toBe("Whip_TLNotice_State_TEST-CLAIM-001-02_Undated.pdf");
    expect(tlNoticeFilename(filled("GA", { claimNumber: "Renée/Claim#12" }))).toBe("Whip_TLNotice_GA_Renee_Claim_12_2026-12-14.pdf");
  });
});
