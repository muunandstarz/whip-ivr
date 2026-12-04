/** Document attribution only: not an account update, verified signature or payment confirmation. */
export const PIP_PREPARED_BY_MAX_LENGTH = 160;

export function pipPreparedByText(value: unknown, trim = true): string {
  if (typeof value !== "string") return "";
  const text = value
    .replace(/[\r\n\t]/g, " ")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "")
    .slice(0, PIP_PREPARED_BY_MAX_LENGTH);
  // Missing values are never presented as a person's name or job title.
  if (/^(undefined|null)$/i.test(text.trim())) return "";
  return trim ? text.trim() : text;
}
