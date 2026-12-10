/**
 * Native transactional email presentation only: no persistence, transport, image
 * fetching, or token creation. The caller must authorize the action URL's origin,
 * recipient role, request lifecycle, and all snapshot/contact fields before use.
 * Invitations also cover native reminders and resends; their link stays unchanged.
 * Both completion kinds require the transport to attach the exact persisted final
 * signed PDF, including its Certificate of Completion and document seal.
 */
export type AvowprintEmailInput = {
  kind: "invitation" | "completion" | "sender_completion";
  documentKind: "tl_packet" | "standalone";
  title: string;
  avowId: string;
  recipientName?: string | null;
  claimNumber?: string | null;
  /** Server-created absolute HTTPS link; the caller authorizes its origin. */
  actionUrl: string;
  /** UTC epoch milliseconds, required for every public recipient link. */
  expiresAt?: number;
  handlerName?: string | null;
  handlerEmail?: string | null;
  handlerPhone?: string | null;
  /** CC recipients receive a view/copy action, never a signing instruction. */
  copyOnly?: boolean;
};

// Verified official brand PNGs and approved decorative art, fixed in source.
// Never accept an image URL, asset override, or tracking URL from message input.
export const AVOWPRINT_EMAIL_WORDMARK_URL =
  "https://whipclaimsivr.com/manus-storage/public/avowprint-official-wordmark_49d55a0f.png";
export const WHIP_EMAIL_LOGO_URL =
  "https://whipclaimsivr.com/manus-storage/public/whip-official-email_e2c32253.png";
export const AVOWPRINT_EMAIL_HERO_URL =
  "https://whipclaimsivr.com/manus-storage/public/email-document-pen-320_f6534914.png";

// Company images are source-owned destinations, never an input-derived origin.
// The legacy asset constants above remain unchanged for historical mail.
export const AVOWPRINT_COMPANY_EMAIL_ORIGIN = "https://avowprint.drivewhip.com";
export const AVOWPRINT_COMPANY_EMAIL_WORDMARK_URL =
  `${AVOWPRINT_COMPANY_EMAIL_ORIGIN}/manus-storage/public/avowprint-official-wordmark_49d55a0f.png`;
export const WHIP_COMPANY_EMAIL_LOGO_URL =
  `${AVOWPRINT_COMPANY_EMAIL_ORIGIN}/manus-storage/public/whip-official-email_e2c32253.png`;
export const AVOWPRINT_COMPANY_EMAIL_HERO_URL =
  `${AVOWPRINT_COMPANY_EMAIL_ORIGIN}/manus-storage/public/email-document-pen-320_f6534914.png`;

const TIME_ZONE = "America/New_York";
// Positive epoch milliseconds through the final millisecond of ISO year 9999.
// Liveness and the signing service's allowed link lifetime belong to the caller.
const MAX_EXPIRY = 253_402_300_799_999;
const SECURITY_NOTE =
  "Email-link access is not independent identity verification. AvowPrint's seal is self-issued.";
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    character =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character]!
  );
}

function optionalText(
  value: string | null | undefined,
  maxLength: number
): string | undefined {
  if (typeof value !== "string") return undefined;
  // Single-line display fields remain readable in both alternatives. This is not
  // authorization or verification of an arbitrary supplied name/claim/contact.
  const clean = value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim();
  return clean && clean.length <= maxLength ? clean : undefined;
}

function requiredText(value: string, label: string, maxLength: number): string {
  const clean = optionalText(value, maxLength);
  if (!clean) throw new Error(`AvowPrint email requires a valid ${label}.`);
  return clean;
}

function validatedActionUrl(value: string): string {
  const invalid = () =>
    new Error(
      "AvowPrint email requires an absolute HTTPS action URL without credentials or controls."
    );
  if (
    typeof value !== "string" ||
    value.length > 8192 ||
    !/^https:\/\//i.test(value) ||
    /[\s\u0000-\u001f\u007f-\u009f\\]/.test(value) ||
    /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(value)
  )
    throw invalid();
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw invalid();
  }
  const authority = value.slice(value.indexOf("://") + 3).split(/[/?#]/, 1)[0];
  if (
    !authority ||
    parsed.protocol !== "https:" ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password ||
    authority.includes("@")
  )
    throw invalid();
  // Preserve the exact authorized action in HTML hrefs and the plain-text alternative.
  return value;
}

function validHandlerEmail(
  value: string | null | undefined
): string | undefined {
  if (typeof value !== "string" || CONTROL.test(value)) return undefined;
  const email = value.trim();
  if (email.length > 254) return undefined;
  const pieces = email.split("@");
  if (pieces.length !== 2) return undefined;
  const [local, domain] = pieces;
  // Deliberately strict single-mailbox subset. No display names, URL schemes,
  // query parameters, recipient lists, quoted local parts, or mail header inputs.
  if (
    !local ||
    local.length > 64 ||
    !/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local) ||
    local.startsWith(".") ||
    local.endsWith(".") ||
    local.includes("..")
  )
    return undefined;
  const labels = domain.split(".");
  if (
    labels.length < 2 ||
    labels.some(
      label => !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label)
    )
  )
    return undefined;
  return email;
}

function validHandlerPhone(
  value: string | null | undefined
): string | undefined {
  if (typeof value !== "string" || CONTROL.test(value)) return undefined;
  const phone = value.trim();
  if (
    !phone ||
    phone.length > 80 ||
    !/^\+?[0-9(). -]+(?:\s*(?:x|ext\.?|extension)\s*\d{1,8})?$/i.test(phone)
  )
    return undefined;
  const primary = phone.split(/(?:x|ext\.?|extension)/i)[0];
  const digits = primary.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15 ? phone : undefined;
}

function expirySentence(expiresAt: number | undefined): string {
  if (
    typeof expiresAt !== "number" ||
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= 0 ||
    expiresAt > MAX_EXPIRY
  )
    throw new Error(
      "AvowPrint public email requires a bounded expiresAt timestamp in epoch milliseconds."
    );
  const date = new Date(expiresAt);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
    timeZoneName: "short",
  });
  const parts = formatter.formatToParts(date);
  const part = (name: Intl.DateTimeFormatPartTypes) =>
    parts.find(value => value.type === name)?.value ?? "";
  const zone = part("timeZoneName");
  return `This private link expires on ${part("month")} ${part("day")}, ${part("year")} at ${part("hour")}:${part("minute")}:${part("second")} ${part("dayPeriod")} ${zone} (${TIME_ZONE}).`;
}

/** Build both MIME alternatives from the same authorized message facts. */
export function buildAvowprintEmail(input: AvowprintEmailInput): {
  html: string;
  text: string;
} {
  if (
    !input ||
    !["invitation", "completion", "sender_completion"].includes(input.kind)
  )
    throw new Error("Invalid AvowPrint email kind.");
  if (!["tl_packet", "standalone"].includes(input.documentKind))
    throw new Error("Invalid AvowPrint email document kind.");
  if (input.copyOnly !== undefined && typeof input.copyOnly !== "boolean")
    throw new Error("Invalid AvowPrint email copyOnly flag.");
  const title = requiredText(input.title, "document title", 1000);
  // Required internal request metadata stays validated, but is not displayed in email.
  requiredText(input.avowId, "AvowPrint reference", 256);
  const actionUrl = validatedActionUrl(input.actionUrl);
  const company = new URL(actionUrl).origin === AVOWPRINT_COMPANY_EMAIL_ORIGIN;
  const wordmarkUrl = company ? AVOWPRINT_COMPANY_EMAIL_WORDMARK_URL : AVOWPRINT_EMAIL_WORDMARK_URL;
  const logoUrl = company ? WHIP_COMPANY_EMAIL_LOGO_URL : WHIP_EMAIL_LOGO_URL;
  const heroUrl = company ? AVOWPRINT_COMPANY_EMAIL_HERO_URL : AVOWPRINT_EMAIL_HERO_URL;
  const recipientName = optionalText(input.recipientName, 256);
  const claimNumber = optionalText(input.claimNumber, 256);
  const handlerName = optionalText(input.handlerName, 256);
  const handlerEmail = validHandlerEmail(input.handlerEmail);
  const handlerPhone = validHandlerPhone(input.handlerPhone);
  const requester = input.kind === "sender_completion";
  const completed = input.kind !== "invitation";
  const tl = input.documentKind === "tl_packet";
  const documentLabel = tl ? "Total Loss settlement packet" : "Document";
  const heading = completed
    ? "Signing complete"
    : input.copyOnly
      ? "Copy for your records"
      : tl
        ? documentLabel
        : "Document ready for your signature";
  const status = completed
    ? documentLabel
    : input.copyOnly
      ? documentLabel
      : "AvowPrint electronic signature request";
  const greeting = recipientName ? `Hello ${recipientName},` : "Hello,";
  let instruction: string;
  let actionLabel: string;
  if (requester) {
    instruction = `Signing is complete for ${tl ? "this Total Loss settlement packet" : "this document"}. Sign in with your authorized account to view the retained completed file and audit history in AvowPrint.`;
    actionLabel = "Open AvowPrint";
  } else if (completed) {
    instruction = `Signing is complete for ${tl ? "this Total Loss settlement packet" : "this document"}. ${input.copyOnly ? "You're receiving a copy for your records. " : ""}View the completed file for your records. No action is required.`;
    actionLabel = tl ? "View completed packet" : "View completed document";
  } else if (input.copyOnly) {
    instruction =
      "You're receiving a copy for your records. You are not being asked to sign. Use the link below to view the document.";
    actionLabel = tl ? "View packet" : "View document";
  } else {
    instruction = tl
      ? "Please review your Total Loss settlement packet and complete the required signature fields. Use the private link below to get started."
      : "Please review your document and complete the required signature fields. Use the private link below to get started.";
    actionLabel = "Click here to review and sign";
  }
  const attachmentNote = completed
    ? "The final signed PDF, including the Certificate of Completion and document seal, is attached."
    : undefined;
  const expiry = requester ? undefined : expirySentence(input.expiresAt);
  const privateNote = requester
    ? "This is a private account link. Do not forward it. Access requires your authorized account."
    : "This link is private and intended only for you. Do not forward it or share it with anyone.";
  const contactLines = [handlerName, handlerEmail, handlerPhone].filter(
    (line): line is string => Boolean(line)
  );
  const text = [
    "Whip | AvowPrint by Whip",
    heading,
    status,
    "",
    greeting,
    "",
    title,
    ...(claimNumber ? [`Claim number: ${claimNumber}`] : []),
    "",
    instruction,
    ...(attachmentNote ? ["", attachmentNote] : []),
    "",
    `${actionLabel}:`,
    actionUrl,
    ...(expiry ? ["", expiry] : []),
    "",
    privateNote,
    SECURITY_NOTE,
    ...(contactLines.length
      ? ["", "Questions? Contact your requesting handler:", ...contactLines]
      : []),
    "",
    "AvowPrint by Whip",
  ].join("\n");

  const e = escapeHtml;
  const paragraph =
    "margin:0 0 16px;color:#334155;font-size:16px;line-height:25px;";
  const contactHtml = contactLines.length
    ? `
          <tr><td class="body-pad" style="padding:24px 32px;border-top:1px solid #e2e8f0;">
            <p style="margin:0 0 10px;font-size:13px;line-height:20px;font-weight:bold;color:#334155;">Questions? Contact your requesting handler:</p>
            ${handlerName ? `<p style="margin:0 0 4px;color:#334155;font-size:14px;line-height:22px;overflow-wrap:anywhere;">${e(handlerName)}</p>` : ""}
            ${handlerEmail ? `<p style="margin:0 0 4px;font-size:14px;line-height:22px;"><a href="${e(`mailto:${encodeURIComponent(handlerEmail)}`)}" style="color:#1e3a5f;text-decoration:underline;word-break:break-all;">${e(handlerEmail)}</a></p>` : ""}
            ${handlerPhone ? `<p style="margin:0;color:#334155;font-size:14px;line-height:22px;">${e(handlerPhone)}</p>` : ""}
          </td></tr>`
    : "";
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${e(heading)} — AvowPrint by Whip</title>
  <style>@media only screen and (max-width:620px){.outer-pad{padding:16px 8px!important}.body-pad{padding-left:22px!important;padding-right:22px!important}.hero-title{font-size:25px!important;line-height:32px!important}.hero-art{width:84px!important}.brand-logo{width:98px!important}.brand-wordmark{width:144px!important}}</style>
</head>
<body style="margin:0;padding:0;width:100%;background-color:#eef2f6;color:#0f172a;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef2f6" style="width:100%;background-color:#eef2f6;border-collapse:collapse;">
    <tr><td align="center" class="outer-pad" style="padding:32px 12px;">
      <!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;margin:0 auto;background-color:#ffffff;border:1px solid #dbe3ed;border-radius:18px;border-spacing:0;">
        <tr><td class="body-pad" style="padding:26px 32px 24px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
            <tr>
              <td width="45%" align="left" valign="middle"><img class="brand-logo" src="${logoUrl}" width="118" alt="Whip" style="display:block;width:118px;max-width:100%;height:auto;border:0;color:#0f172a;font-size:22px;font-weight:bold;"></td>
              <td width="55%" align="right" valign="middle"><img class="brand-wordmark" src="${wordmarkUrl}" width="170" alt="AvowPrint" style="display:block;width:170px;max-width:100%;height:auto;border:0;color:#0f172a;font-size:22px;font-weight:bold;"><p style="margin:5px 0 0;font-size:12px;line-height:18px;letter-spacing:0.5px;color:#64748b;">by Whip</p></td>
            </tr>
          </table>
        </td></tr>
        <tr><td class="body-pad" bgcolor="#eaf3fc" style="padding:26px 32px;background-color:#eaf3fc;border-top:1px solid #dce9f7;border-bottom:1px solid #dce9f7;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
            <tr>
              <td valign="middle" style="padding-right:12px;"><p style="margin:0 0 10px;font-size:11px;font-weight:bold;line-height:18px;letter-spacing:1px;color:#526a85;">${e(status)}</p><h1 class="hero-title" style="margin:0;font-size:29px;line-height:36px;font-weight:bold;color:#142d4e;">${e(heading)}</h1></td>
              <td width="108" valign="middle" align="right"><img class="hero-art" src="${heroUrl}" width="108" alt="" role="presentation" style="display:block;width:108px;max-width:100%;height:auto;border:0;"></td>
            </tr>
          </table>
        </td></tr>
        <tr><td class="body-pad" style="padding:28px 32px 8px;">
          <p style="${paragraph}">${e(greeting)}</p>
          <p style="margin:0 0 8px;color:#0f172a;font-size:18px;font-weight:bold;line-height:26px;overflow-wrap:anywhere;">${e(title)}</p>
          <p style="${paragraph}">${e(instruction)}</p>
          ${attachmentNote ? `<p style="${paragraph}">${e(attachmentNote)}</p>` : ""}
          ${claimNumber ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:20px 0;border-collapse:collapse;"><tr><td bgcolor="#f1f5f9" style="padding:12px 16px;background-color:#f1f5f9;border-left:3px solid #7196bc;font-size:14px;line-height:22px;color:#334155;overflow-wrap:anywhere;"><strong>Claim number:</strong> ${e(claimNumber)}</td></tr></table>` : ""}
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0;border-collapse:separate;">
            <tr><td align="center" bgcolor="#142d4e" style="background-color:#142d4e;border-radius:8px;mso-padding-alt:15px 24px;"><a href="${e(actionUrl)}" style="display:inline-block;padding:15px 24px;border:1px solid #142d4e;border-radius:8px;color:#ffffff;font-size:16px;line-height:22px;font-weight:bold;text-decoration:none;">${e(actionLabel)}</a></td></tr>
          </table>
          <p style="margin:0 0 22px;color:#64748b;font-size:12px;line-height:20px;">Button not working? <a href="${e(actionUrl)}" style="color:#1e3a5f;text-decoration:underline;">Open your document</a>.</p>
          ${expiry ? `<p style="margin:0 0 18px;color:#334155;font-size:13px;line-height:21px;">${e(expiry)}</p>` : ""}
        </td></tr>
        <tr><td class="body-pad" style="padding:8px 32px 24px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;"><tr><td bgcolor="#f8fafc" style="padding:14px 16px;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;">
            <p style="margin:0 0 8px;color:#475569;font-size:12px;line-height:19px;">${e(privateNote)}</p>
            <p style="margin:0;color:#64748b;font-size:11px;line-height:18px;">${e(SECURITY_NOTE)}</p>
          </td></tr></table>
        </td></tr>${contactHtml}
        <tr><td align="center" style="padding:18px 24px 22px;"><p style="margin:0;color:#64748b;font-size:11px;line-height:18px;">AvowPrint by Whip</p></td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body>
</html>`;
  return { html, text };
}
