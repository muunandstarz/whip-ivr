/**
 * Native AvowPrint transactional invitations/completions use the already-approved
 * shared rental Gmail send-only connection. This module never manages consent,
 * chooses an owner/account, accepts From credentials, or enables inbox ingestion.
 * Native callers must authorize the operation and reserve/persist a delivery log.
 */
import {
  getSharedNotificationGmailReadiness,
  sendSharedNotificationGmail,
} from "./rentalHandoffGmail";

export type AvowNotificationReadiness = {
  ready: boolean;
  email: string | null;
  reason?: string;
};

export type AvowNotificationInput = {
  to: string;
  subject: string;
  text: string;
  /** Optional server-built HTML (128 KiB UTF-8 maximum), sent alongside required
   * text. Never pass public HTML: escape dynamic content and use fixed authorized
   * asset URLs upstream. The shared transport does not sanitize or fetch HTML.
   */
  html?: string;
  /** One server-authorized PDF; the shared transport validates and snapshots it. */
  pdfAttachment?: { filename: string; bytes: Buffer };
};

/**
 * Local status only: no Google verification/refresh/network or credential writes.
 * ready=true does not guarantee current Google access or inbox delivery. Apply
 * native service authorization before returning even this safe status to a client.
 */
export function getAvowNotificationReadiness(): Promise<AvowNotificationReadiness> {
  return getSharedNotificationGmailReadiness();
}

/**
 * Exactly one Gmail send attempt, with the actual credential's sender address and
 * display name "AvowPrint by Whip". messageId means Gmail accepted the request,
 * NOT that it reached an inbox. Errors carrying deliveryUncertain=true must be
 * recorded and reconciled; never blindly resend or wrap away that marker.
 */
export function sendAvowNotification(
  input: AvowNotificationInput
): Promise<{ messageId: string }> {
  return sendSharedNotificationGmail(input);
}
