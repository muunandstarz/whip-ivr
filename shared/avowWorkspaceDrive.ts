/** Company-only, explicit Google Picker import. No route creates or uploads a native file. */
export const AVOW_DRIVE_ORIGIN = "https://avowprint.drivewhip.com";
export const AVOW_DRIVE_CALLBACK = `${AVOW_DRIVE_ORIGIN}/api/avowprint/drive/callback`;
/** Legacy company workspace is enabled only by this exact server environment callback value. */
export const AVOW_DRIVE_LEGACY_CALLBACK = "https://whipclaimsivr.com/api/avowprint/drive/callback";
export const avowDriveRoutes = {
  readiness: "/api/avowprint/drive/readiness",
  start: "/api/avowprint/drive/start",
  callback: "/api/avowprint/drive/callback",
  pickerToken: "/api/avowprint/drive/picker-token",
  download: "/api/avowprint/drive/download",
  disconnect: "/api/avowprint/drive/disconnect",
} as const;

export type AvowDriveReadiness = {
  configured: boolean;
  connected: boolean;
  reason?: "configuration_required" | "connect_required";
};
export type AvowDriveStart = { authorizationUrl: string };
/** Intended only for the current company's same-origin Google Picker browser. Never persist. */
export type AvowDrivePickerToken = {
  accessToken: string;
  apiKey: string;
  /** Google Cloud project number, not the OAuth client ID. */
  appId: string;
  /** Unix milliseconds. */
  expiresAt: number;
};
export type AvowDriveDownload = { fileId: string };
export type AvowDriveDisconnected = { connected: false };
export const AVOW_DRIVE_FILENAME_HEADER = "X-Avow-Filename";
export const AVOW_DRIVE_FILE_MIMES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.google-apps.document",
] as const;
