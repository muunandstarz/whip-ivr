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

import { TOTAL_RECON_SHOPS, type TotalReconShop } from "@/lib/totalRecon";

/** Accept the retained resource route, including a trailing slash or URL suffix. */
export function isTotalReconResourceRoute(location: string): boolean {
  return location.split(/[?#]/, 1)[0].replace(/\/+$/, "") === "/kb/total-recon";
}

export function totalReconLocationText(shop: TotalReconShop): string {
  return `${shop.name}\n${shop.address}\nPhone: ${shop.phone}`;
}

/** Replace a known shop block, keeping appointment notes exactly; unknown text needs consent. */
export function selectTotalReconLocation(
  current: string,
  shop: TotalReconShop
): string | null {
  const next = totalReconLocationText(shop);
  if (!current.trim()) return next;
  const previous = TOTAL_RECON_SHOPS.find(candidate => {
    const block = totalReconLocationText(candidate);
    return current === block || current.startsWith(`${block}\n`);
  });
  return previous ? next + current.slice(totalReconLocationText(previous).length) : null;
}

export function selectedTotalReconLocation(details: string): TotalReconShop | null {
  return TOTAL_RECON_SHOPS.find(shop => {
    const block = totalReconLocationText(shop);
    return details === block || details.startsWith(`${block}\n`);
  }) ?? null;
}
