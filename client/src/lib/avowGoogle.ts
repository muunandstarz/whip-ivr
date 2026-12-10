import { isAvowPrintCompanyHost, isAvowPrintCompanySurface } from "./avowCompanyHost";

const COMPANY_GOOGLE_START = "https://whipclaimsivr.com/api/avowprint/google/start";

/** Company-host sign-in uses its dedicated client and fixed callback. */
export function getCompanyGoogleLoginUrl(joinToken?: string, hostname?: string): string {
  const start = isAvowPrintCompanyHost(hostname) ? "/api/avowprint/google/company-start"
    : isAvowPrintCompanySurface(hostname) ? "https://avowprint.drivewhip.com/api/avowprint/google/company-start"
    : COMPANY_GOOGLE_START;
  if (!joinToken || !/^[A-Za-z0-9_-]{43}$/.test(joinToken)) return start;
  return `${start}?joinToken=${encodeURIComponent(joinToken)}`;
}

export function companyGoogleError(search: string): string | null {
  const error = new URLSearchParams(search).get("googleError");
  if (error === "denied") return "Google sign-in was cancelled. Continue with your company Google account when you’re ready.";
  if (error === "link_required") return "For your first Google sign-in, confirm your existing AvowPrint account below, then continue with the matching company Google account. Your files and permissions will stay with your existing account.";
  if (error === "invalid") return "Google sign-in could not be confirmed. Use your drivewhip.com or drivewhip.page Google Workspace account and start again.";
  return null;
}
