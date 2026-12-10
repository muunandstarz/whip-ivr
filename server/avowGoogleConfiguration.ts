export const AVOW_GOOGLE_LEGACY_CALLBACK = "https://whipclaimsivr.com/api/rental-handoff/gmail/callback";
export const AVOW_GOOGLE_COMPANY_CALLBACK = "https://avowprint.drivewhip.com/api/avowprint/google/callback";

export type AvowGoogleRoute = "legacy" | "company";
export type AvowGoogleEnvironment = {
  [name: string]: string | undefined;
  AVOW_GOOGLE_CLIENT_ID?: string;
  AVOW_GOOGLE_CLIENT_SECRET?: string;
  GMAIL_CLIENT_ID?: string;
  GMAIL_CLIENT_SECRET?: string;
};
export type AvowGoogleConfiguration = {
  clientId: string;
  clientSecret: string;
  callbackUrl: typeof AVOW_GOOGLE_LEGACY_CALLBACK | typeof AVOW_GOOGLE_COMPANY_CALLBACK;
};

// Google web-client IDs and secrets are bounded ASCII tokens. Never trim an
// empty/malformed setting into a valid one or combine credentials from clients.
function validPair(clientId: string | undefined, clientSecret: string | undefined): boolean {
  return typeof clientId === "string" && clientId.length <= 4096 &&
    /^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId) &&
    typeof clientSecret === "string" && /^[A-Za-z0-9_-]{1,4096}$/.test(clientSecret);
}

export function selectAvowGoogleConfiguration(
  route: AvowGoogleRoute,
  environment: AvowGoogleEnvironment = process.env,
): AvowGoogleConfiguration | null {
  const dedicatedAbsent = environment.AVOW_GOOGLE_CLIENT_ID === undefined &&
    environment.AVOW_GOOGLE_CLIENT_SECRET === undefined;
  if (route === "company" && dedicatedAbsent) return null;
  const clientId = dedicatedAbsent ? environment.GMAIL_CLIENT_ID : environment.AVOW_GOOGLE_CLIENT_ID;
  const clientSecret = dedicatedAbsent ? environment.GMAIL_CLIENT_SECRET : environment.AVOW_GOOGLE_CLIENT_SECRET;
  if (!validPair(clientId, clientSecret)) return null;
  return {
    clientId: clientId!,
    clientSecret: clientSecret!,
    callbackUrl: route === "company" ? AVOW_GOOGLE_COMPANY_CALLBACK : AVOW_GOOGLE_LEGACY_CALLBACK,
  };
}
