export const CLAIMS_DESK_MANIFEST = "/claims-desk.webmanifest";
export const CLAIMS_DESK_HEAD_ATTRIBUTE = "data-claims-pwa";
export const CLAIMS_DESK_ICON = "/claims-desk/icon-32.png";
export const CLAIMS_DESK_TOUCH_ICON = "/claims-desk/icon-180.png";
export const CLAIMS_DESK_INSTALL_META = [
  ["theme-color", "#14142b"],
  ["application-name", "Claims Desk"],
  ["apple-mobile-web-app-title", "Claims Desk"],
  ["apple-mobile-web-app-capable", "yes"],
  ["mobile-web-app-capable", "yes"],
] as const;

/** Presentation only, never admission. Pass a raw pathname, not a private URL. */
export function isClaimsDeskInstallSurface(companySurface: boolean, pathname: string): boolean {
  if (companySurface || !pathname.startsWith("/") || pathname.startsWith("//") || /[%\\?#]/.test(pathname)) return false;
  return !/^\/(?:rental-handoff|avowprint\/(?:workspace|join|sign|import)|api|assets|manus-storage|__manus)(?:\/|$)/i.test(pathname);
}
