const AVOWPRINT_COMPANY_HOST = "avowprint.drivewhip.com";

/** Only the exact browser hostname opts into the separate company entry. */
export function isAvowPrintCompanyHost(
  hostname = typeof window === "undefined" ? "" : window.location.hostname
): boolean {
  return hostname === AVOWPRINT_COMPANY_HOST;
}
