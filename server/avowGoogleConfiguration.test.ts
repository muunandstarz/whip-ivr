import { describe, expect, it } from "vitest";
import { AVOW_GOOGLE_COMPANY_CALLBACK, AVOW_GOOGLE_LEGACY_CALLBACK, selectAvowGoogleConfiguration, type AvowGoogleEnvironment } from "./avowGoogleConfiguration";

const legacy = { GMAIL_CLIENT_ID: "111-legacy.apps.googleusercontent.com", GMAIL_CLIENT_SECRET: "synthetic-legacy-secret" };
const dedicated = { AVOW_GOOGLE_CLIENT_ID: "222-avow.apps.googleusercontent.com", AVOW_GOOGLE_CLIENT_SECRET: "synthetic-avow-secret" };
const legacyConfiguration = {
  clientId: legacy.GMAIL_CLIENT_ID, clientSecret: legacy.GMAIL_CLIENT_SECRET, callbackUrl: AVOW_GOOGLE_LEGACY_CALLBACK,
};
const companyConfiguration = {
  clientId: dedicated.AVOW_GOOGLE_CLIENT_ID, clientSecret: dedicated.AVOW_GOOGLE_CLIENT_SECRET, callbackUrl: AVOW_GOOGLE_COMPANY_CALLBACK,
};

describe("Avow Google atomic route-specific configuration — synthetic credentials only", () => {
  it("retains the legacy pair when company settings are absent", () => {
    expect(selectAvowGoogleConfiguration("legacy", legacy)).toEqual(legacyConfiguration);
  });
  it.each(["legacy", "company"] as const)("selects only the entire %s route pair without changing settings", route => {
    const environment = Object.freeze({ ...legacy, ...dedicated });
    expect(selectAvowGoogleConfiguration(route, environment)).toEqual(route === "company" ? companyConfiguration : legacyConfiguration);
    expect(environment).toEqual({ ...legacy, ...dedicated });
  });
  const invalidDedicated: AvowGoogleEnvironment[] = [
    { AVOW_GOOGLE_CLIENT_ID: dedicated.AVOW_GOOGLE_CLIENT_ID },
    { AVOW_GOOGLE_CLIENT_SECRET: dedicated.AVOW_GOOGLE_CLIENT_SECRET },
    { AVOW_GOOGLE_CLIENT_ID: "", AVOW_GOOGLE_CLIENT_SECRET: "" },
    { ...dedicated, AVOW_GOOGLE_CLIENT_ID: "" },
    { ...dedicated, AVOW_GOOGLE_CLIENT_SECRET: "" },
    { ...dedicated, AVOW_GOOGLE_CLIENT_ID: " " },
    { ...dedicated, AVOW_GOOGLE_CLIENT_ID: "not-a-google-client" },
    { ...dedicated, AVOW_GOOGLE_CLIENT_ID: ` ${dedicated.AVOW_GOOGLE_CLIENT_ID}` },
    { ...dedicated, AVOW_GOOGLE_CLIENT_ID: "222.apps.googleusercontent.com.attacker.test" },
    { ...dedicated, AVOW_GOOGLE_CLIENT_SECRET: "synthetic secret" },
    { ...dedicated, AVOW_GOOGLE_CLIENT_SECRET: "synthetic\nsecret" },
    { ...dedicated, AVOW_GOOGLE_CLIENT_SECRET: "x".repeat(4097) },
  ];
  it.each(invalidDedicated.map((settings, index) => ({ settings, index })))
  ("fails closed on dedicated partial/empty/malformed case $index without breaking the legacy pair", ({ settings }) => {
    const environment = { ...legacy, ...settings };
    expect(selectAvowGoogleConfiguration("company", environment)).toBeNull();
    expect(selectAvowGoogleConfiguration("legacy", environment)).toEqual(legacyConfiguration);
  });
  it("requires dedicated credentials for the company route even with a complete legacy pair", () => {
    expect(selectAvowGoogleConfiguration("company", legacy)).toBeNull();
    expect(selectAvowGoogleConfiguration("company", {})).toBeNull();
  });
  const invalidLegacy: AvowGoogleEnvironment[] = [
    {}, { GMAIL_CLIENT_ID: legacy.GMAIL_CLIENT_ID }, { GMAIL_CLIENT_SECRET: legacy.GMAIL_CLIENT_SECRET },
    { ...legacy, GMAIL_CLIENT_ID: "" }, { ...legacy, GMAIL_CLIENT_SECRET: "" },
    { ...legacy, GMAIL_CLIENT_ID: "not-a-google-client" }, { ...legacy, GMAIL_CLIENT_SECRET: "synthetic secret" },
  ];
  it.each(invalidLegacy.map((settings, index) => ({ settings, index })))
  ("fails closed on legacy case $index, never borrowing company credentials", ({ settings }) => {
    expect(selectAvowGoogleConfiguration("legacy", settings)).toBeNull();
    expect(selectAvowGoogleConfiguration("legacy", { ...dedicated, ...settings })).toBeNull();
    expect(selectAvowGoogleConfiguration("company", { ...dedicated, ...settings })).toEqual(companyConfiguration);
  });
  it("has exactly the two owner-approved callbacks", () => {
    expect(AVOW_GOOGLE_COMPANY_CALLBACK).toBe("https://avowprint.drivewhip.com/api/avowprint/google/callback");
    expect(AVOW_GOOGLE_LEGACY_CALLBACK).toBe("https://whipclaimsivr.com/api/rental-handoff/gmail/callback");
  });
});
