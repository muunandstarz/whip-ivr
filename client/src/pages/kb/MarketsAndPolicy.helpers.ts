/** Page-local matching: every query word must occur somewhere in the saved entry. */
export function matchesDirectoryQuery(
  query: string,
  values: readonly string[]
): boolean {
  const normalize = (value: string) =>
    value.normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ").trim();
  const words = normalize(query).split(" ").filter(Boolean);
  const haystack = normalize(values.join(" "));
  return words.every(word => haystack.includes(word));
}

/** Clipboard writes are explicit user actions; failed/unavailable access is recoverable. */
export async function copyDirectoryText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
