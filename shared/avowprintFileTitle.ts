import type { TLDraft } from "./avowprint";

// Matches the AvowPrint create/save title schema. Never truncate a full claim number.
export const AVOW_FILE_TITLE_MAX = 256;
export const AVOW_EMAIL_TITLE_MAX = 256 - "AvowPrint: ".length;
export const TL_DEFAULT_FILE_TITLE = "Total Loss Settlement";

type TLIdentity = Pick<TLDraft, "claimantName" | "claimNumber">;

export function composeTLFileTitle(identity: TLIdentity): string | undefined {
  const name = identity.claimantName.trim();
  const claim = identity.claimNumber.trim();
  return name && claim ? `${name} — ${claim}` : undefined;
}

/** Called only after a user edits canonical fields, never during hydration/reload. */
export function nextTLFileTitle(
  title: string,
  previous: TLIdentity,
  next: TLIdentity,
  allowGenericNewTitle: boolean,
): string | undefined {
  if (previous.claimantName === next.claimantName && previous.claimNumber === next.claimNumber) return undefined;
  const composed = composeTLFileTitle(next);
  if (!composed || composed.length > AVOW_EMAIL_TITLE_MAX || composed === title) return undefined;
  const prior = composeTLFileTitle(previous);
  const genericNew = allowGenericNewTitle && (title === TL_DEFAULT_FILE_TITLE || title === "");
  return genericNew || (prior !== undefined && title === prior) ? composed : undefined;
}

/** Matches signing delivery's control-character replacement and 256-character cap. */
export function avowSigningEmailSubject(title: string): string {
  return `AvowPrint: ${title}`.replace(/[\r\n\x00-\x1f\x7f]/g, " ").slice(0, 256);
}
