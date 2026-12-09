const COMPANY_GOOGLE_START = "https://whipclaimsivr.com/api/avowprint/google/start";

/** Google uses the already-registered canonical callback, so its browser cookie
 * must also be initiated on this origin. Never modify the Claims login helper. */
export function getCompanyGoogleLoginUrl(joinToken?: string): string {
  if (!joinToken || !/^[A-Za-z0-9_-]{43}$/.test(joinToken)) return COMPANY_GOOGLE_START;
  return `${COMPANY_GOOGLE_START}?joinToken=${encodeURIComponent(joinToken)}`;
}

export function companyGoogleError(search: string): string | null {
  const error = new URLSearchParams(search).get("googleError");
  if (error === "denied") return "Google sign-in was cancelled. Continue with your company Google account when you’re ready.";
  if (error === "link_required") return "For your first Google sign-in, confirm your existing AvowPrint account below, then continue with the matching company Google account. Your files and permissions will stay with your existing account.";
  if (error === "invalid") return "Google sign-in could not be confirmed. Use your drivewhip.com or drivewhip.page Google Workspace account and start again.";
  return null;
}
