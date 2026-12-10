import fs from "node:fs";
import { fileURLToPath } from "node:url";

export const COMPANY_PREVIEW_MARKER = ".avowprint-company-preview";

/** Snapshot once at startup so Vite and every server gate agree. Production
 * never consults the local ignored marker. This never grants authentication. */
const previewEnabled = process.env.NODE_ENV === "development" &&
  fs.existsSync(fileURLToPath(new URL(`../../${COMPANY_PREVIEW_MARKER}`, import.meta.url)));

export function isCompanyAvowDevelopmentPreview(): boolean {
  return previewEnabled;
}
