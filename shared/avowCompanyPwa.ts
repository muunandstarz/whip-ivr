import { AVOW_COMPANY_FAVICON } from "./avowCompanyBrand";

/** Public presentation only. These values never identify or authorize a user. */
export const AVOW_COMPANY_TITLE = "AvowPrint by Whip";
export const AVOW_COMPANY_MANIFEST = "/avowprint-company.webmanifest";
export const AVOW_WORKSPACE_MANIFEST = "/avowprint-workspace.webmanifest";
export const AVOW_COMPANY_TOUCH_ICON = "/avowprint-install-a-180.png";
export const AVOW_COMPANY_HEAD_BACKUP = "avowprint-shared-head";
export const AVOW_COMPANY_HEAD_SELECTOR = 'title, link[rel~="icon"], link[rel~="manifest"], link[rel~="apple-touch-icon"], link[rel~="apple-touch-icon-precomposed"], meta[name="theme-color"], meta[name="application-name"], meta[name="apple-mobile-web-app-title"], meta[name="apple-mobile-web-app-capable"], meta[name="mobile-web-app-capable"]';

export const AVOW_COMPANY_INSTALL_META = [
  ["theme-color", "#ffffff"],
  ["application-name", "AvowPrint"],
  ["apple-mobile-web-app-title", "AvowPrint"],
  ["apple-mobile-web-app-capable", "yes"],
  ["mobile-web-app-capable", "yes"],
] as const;

/** Exact public files, not a general static-file or storage exception. */
export const AVOW_COMPANY_PWA_ASSETS = [
  AVOW_COMPANY_FAVICON,
  AVOW_COMPANY_MANIFEST,
  AVOW_WORKSPACE_MANIFEST,
  AVOW_COMPANY_TOUCH_ICON,
  "/avowprint-install-a-192.png",
  "/avowprint-install-a-512.png",
] as const;

/** No document IDs, invitation queries, fragments or login state enter a manifest. */
export function companyAvowManifestForSurface(companyHost: boolean, rawPath: string): string | null {
  if (companyHost) return AVOW_COMPANY_MANIFEST;
  if (rawPath.includes("%") || rawPath.includes("\\")) return null;
  const path = rawPath.replace(/\/$/, "");
  return ["/avowprint/workspace", "/avowprint/join", "/avowprint/sign"].includes(path) ||
    /^\/avowprint\/workspace\/[A-Za-z0-9_-]+$/.test(path) ? AVOW_WORKSPACE_MANIFEST : null;
}
