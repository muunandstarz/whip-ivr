const AVOWPRINT_COMPANY_HOST = "avowprint.drivewhip.com";

/** Only the exact browser hostname opts into the separate company entry. */
export function isAvowPrintCompanyHost(
  hostname = typeof window === "undefined" ? "" : window.location.hostname
): boolean {
  return hostname === AVOWPRINT_COMPANY_HOST;
}

/** Compiled only by a marked task's development Vite server. Never grants access. */
export function isAvowPrintCompanySurface(
  hostname = typeof window === "undefined" ? "" : window.location.hostname
): boolean {
  return isAvowPrintCompanyHost(hostname) ||
    (import.meta.env.DEV && import.meta.env.VITE_AVOWPRINT_COMPANY_PREVIEW === "true");
}
