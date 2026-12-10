import { describe, expect, it } from "vitest";
import { AVOW_GOOGLE_COMPANY_CALLBACK, AVOW_GOOGLE_LEGACY_CALLBACK, selectAvowGoogleConfiguration, type AvowGoogleEnvironment } from "./avowGoogleConfiguration";

const legacy = { GMAIL_CLIENT_ID: "111-legacy.apps.googleusercontent.com", GMAIL_CLIENT_SECRET: "synthetic-legacy-secret" };
const dedicated = { AVOW_GOOGLE_CLIENT_ID: "222-avow.apps.googleusercontent.com", AVOW_GOOGLE_CLIENT_SECRET: "synthetic-avow-secret" };

describe("Avow Google atomic configuration — synthetic credentials only", () => {
  it("uses the legacy pair only when both dedicated settings are absent", () => {
    expect(selectAvowGoogleConfiguration("legacy", legacy)).toEqual({
      clientId: legacy.GMAIL_CLIENT_ID, clientSecret: legacy.GMAIL_CLIENT_SECRET, callbackUrl: AVOW_GOOGLE_LEGACY_CALLBACK,
    });
  });
  it.each(["legacy", "company"] as const)("selects the entire dedicated pair for %s without changing Gmail settings", route => {
    const environment = Object.freeze({ ...legacy, ...dedicated });
    expect(selectAvowGoogleConfiguration(route, environment)).toEqual({
      clientId: dedicated.AVOW_GOOGLE_CLIENT_ID, clientSecret: dedicated.AVOW_GOOGLE_CLIENT_SECRET,
      callbackUrl: route === "company" ? AVOW_GOOGLE_COMPANY_CALLBACK : AVOW_GOOGLE_LEGACY_CALLBACK,
    });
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
  it.each(invalidDedicated.map((settings, index) => ({ settings, index })))("fails closed on dedicated partial/empty/malformed case $index, never legacy-fallback", ({ settings }) => {
    for (const route of ["legacy", "company"] as const) expect(selectAvowGoogleConfiguration(route, { ...legacy, ...settings })).toBeNull();
  });
  it("requires dedicated credentials for the company route even with a complete legacy pair", () => {
    expect(selectAvowGoogleConfiguration("company", legacy)).toBeNull();
    expect(selectAvowGoogleConfiguration("company", {})).toBeNull();
  });
  it.each([{}, { GMAIL_CLIENT_ID: legacy.GMAIL_CLIENT_ID }, { GMAIL_CLIENT_SECRET: legacy.GMAIL_CLIENT_SECRET }, { ...legacy, GMAIL_CLIENT_ID: "" }, { ...legacy, GMAIL_CLIENT_SECRET: "" }])("fails closed on incomplete legacy pair %j", environment => {
    expect(selectAvowGoogleConfiguration("legacy", environment)).toBeNull();
  });
  it("has exactly the two owner-approved callbacks", () => {
    expect(AVOW_GOOGLE_COMPANY_CALLBACK).toBe("https://avowprint.drivewhip.com/api/avowprint/google/callback");
    expect(AVOW_GOOGLE_LEGACY_CALLBACK).toBe("https://whipclaimsivr.com/api/rental-handoff/gmail/callback");
  });
});
