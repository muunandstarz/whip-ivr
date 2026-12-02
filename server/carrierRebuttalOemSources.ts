import { TESLA_OEM_PROCEDURE_SOURCE_SEEDS, sourceMatchesTeslaVehicle } from "./oemEvidenceLibrary";

export type CarrierVehicle = { vehicleYear: number; vehicleMake: string; vehicleModel: string };
export type CarrierOemSection = {
  sourceKey: string; sourceUrl: string; title: string; sectionTitles: string[];
  retrievedAt: string; revisionDisplay: string; text: string;
  status: "retrieved" | "unavailable"; warning: string; truncated: boolean;
};
const cache = new Map<string, { expires: number; value: CarrierOemSection }>();
const inFlight = new Map<string, Promise<CarrierOemSection>>();
const TTL = 10 * 60_000;
const MAX_BYTES = 1_000_000;
export const MAX_OEM_SECTION_TEXT = 24_000;

export function carrierSourceFamily(vehicle: CarrierVehicle, sourceKey: string) {
  const source = TESLA_OEM_PROCEDURE_SOURCE_SEEDS.find(item => item.sourceKey === sourceKey);
  if (!source || !sourceMatchesTeslaVehicle(source, vehicle.vehicleYear, vehicle.vehicleMake, vehicle.vehicleModel) || !source.sourceUrl) {
    throw new Error("Select the exact official Tesla collision family for the confirmed vehicle year/model.");
  }
  return source;
}

export function validateCarrierOemUrl(vehicle: CarrierVehicle, sourceKey: string, value: string): string {
  const family = carrierSourceFamily(vehicle, sourceKey);
  const url = new URL(value);
  const base = new URL(".", family.sourceUrl!);
  if (url.protocol !== "https:" || url.hostname !== "service.tesla.com" || url.port || url.username || url.password || url.search
      || !url.pathname.startsWith(base.pathname)
      || !/^GUID-[A-F0-9-]+\.html$/i.test(url.pathname.slice(base.pathname.length))) {
    throw new Error("Use a specific GUID section URL inside the selected official Tesla collision manual. Index pages, owner manuals, other vehicle families, credentials, query strings, and redirects are not accepted.");
  }
  url.hash = "";
  return url.href;
}

function decode(value: string) {
  return value.replace(/&#(x[0-9a-f]+|\d+);/gi, (_, n: string) => {
    const code = n[0].toLowerCase() === "x" ? parseInt(n.slice(1), 16) : Number(n);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
  }).replace(/&(?:nbsp|amp|lt|gt|quot|apos);/g, entity => ({ "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" }[entity] || entity));
}
export function extractCarrierOemHtml(html: string) {
  const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1];
  if (!main) throw new Error("The official page did not expose readable procedure content. Verify it manually; no OEM procedure was inferred.");
  const withoutNavigation = main.replace(/<(script|style|nav|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
  const plain = (value: string) => decode(value.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
  const title = plain(withoutNavigation.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || "");
  const sectionTitles = Array.from(withoutNavigation.matchAll(/<h[2-4]\b[^>]*>([\s\S]*?)<\/h[2-4]>/gi)).map(item => plain(item[1])).slice(0, 40);
  const text = decode(withoutNavigation.replace(/<\/(?:p|li|h[1-6]|div|tr)>/gi, "\n").replace(/<[^>]*>/g, " "))
    .replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!title || text.length < 100 || /sign in|access denied|authentication required/i.test(title)) throw new Error("Tesla source is unavailable or requires access. No procedure content was loaded.");
  return { title, sectionTitles, text: text.slice(0, MAX_OEM_SECTION_TEXT), truncated: text.length > MAX_OEM_SECTION_TEXT };
}

export async function retrieveCarrierOemSection(vehicle: CarrierVehicle, sourceKey: string, sectionUrl: string, fetcher: typeof fetch = fetch): Promise<CarrierOemSection> {
  const sourceUrl = validateCarrierOemUrl(vehicle, sourceKey, sectionUrl);
  const hit = cache.get(sourceUrl);
  if (hit && hit.expires > Date.now()) return { ...hit.value, sectionTitles: [...hit.value.sectionTitles] };
  const pending = inFlight.get(sourceUrl);
  if (pending) return pending;
  const task = (async () => {
    const retrievedAt = new Date().toISOString();
    try {
      const response = await fetcher(sourceUrl, { redirect: "error", signal: AbortSignal.timeout(15_000), headers: { Accept: "text/html" } });
      if (!response.ok) throw new Error(`Tesla source returned HTTP ${response.status}; source content was not loaded.`);
      if (!response.headers.get("content-type")?.includes("text/html")) throw new Error("Tesla source did not return an HTML procedure.");
      if (Number(response.headers.get("content-length") || 0) > MAX_BYTES) throw new Error("Tesla procedure exceeds the bounded retrieval limit.");
      if (!response.body) throw new Error("Tesla procedure response was empty.");
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = []; let length = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          length += value.byteLength;
          if (length > MAX_BYTES) { await reader.cancel(); throw new Error("Tesla procedure exceeds the bounded retrieval limit."); }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      const html = Buffer.concat(chunks).toString("utf8");
      const extracted = extractCarrierOemHtml(html);
      // No copyright year is mislabeled as a procedure revision date.
      const value: CarrierOemSection = { sourceKey, sourceUrl, ...extracted, retrievedAt, revisionDisplay: "Procedure revision not independently stated; verify live revision/build applicability", status: "retrieved", warning: extracted.truncated ? "Section text was bounded; review the complete live procedure including diagrams and omitted text." : "Text only; diagrams, VIN/build applicability, and linked service procedures require manual verification." };
      cache.forEach((entry, key) => { if (entry.expires <= Date.now()) cache.delete(key); });
      if (cache.size >= 32) cache.delete(cache.keys().next().value!);
      cache.set(sourceUrl, { expires: Date.now() + TTL, value });
      return value;
    } catch (error) {
      return { sourceKey, sourceUrl, title: "", sectionTitles: [], retrievedAt, revisionDisplay: "Not verified", text: "", status: "unavailable", warning: error instanceof Error && /Tesla|procedure|official/.test(error.message) ? error.message : "Official Tesla section could not be retrieved. Verify access manually; no source text was loaded.", truncated: false } as CarrierOemSection;
    }
  })();
  inFlight.set(sourceUrl, task);
  try { return await task; } finally { inFlight.delete(sourceUrl); }
}

export function carrierOemCatalog(vehicle: CarrierVehicle) {
  const applicableSources = TESLA_OEM_PROCEDURE_SOURCE_SEEDS.filter(source => sourceMatchesTeslaVehicle(source, vehicle.vehicleYear, vehicle.vehicleMake, vehicle.vehicleModel));
  const referenceSources = TESLA_OEM_PROCEDURE_SOURCE_SEEDS.filter(source => source.sourceKind === "owner_manual_reference" && source.modelKey === applicableSources[0]?.modelKey && source.modelYearStart === applicableSources[0]?.modelYearStart);
  return { applicableSources, referenceSources, libraryScope: "Four fleet collision-manual families, not all Tesla manuals. Only specifically fetched procedure sections become review context. Owner manuals are operational/safety references, never collision-method evidence." };
}
