import { downloadReceipt } from "./receiptBrowser";

const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;
const DOWNLOAD_URL_LIFETIME_MS = 60_000;

/** Download raw packet bytes without data-URI limits or base64 copies. */
export function downloadSubroBytes(
  bytes: Uint8Array,
  mime: "application/pdf" | "application/zip",
  filename: string,
): void {
  if (bytes.byteLength === 0) throw new Error("Cannot download an empty packet.");
  if (bytes.byteLength > MAX_DOWNLOAD_BYTES) throw new Error("Packet download exceeds the 50 MiB limit.");
  if (mime !== "application/pdf" && mime !== "application/zip") throw new Error("Unsupported packet download type.");

  // Blob snapshots the view, including its offset/length, without base64 encoding.
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  try {
    downloadReceipt(url, filename);
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  // Revoking synchronously can abort downloads in mobile browsers.
  setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
}
