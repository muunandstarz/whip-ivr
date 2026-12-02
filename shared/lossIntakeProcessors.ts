import type { LossIntakeClaim } from "../drizzle/schema";

/** Numeric identities established in server/aircall.ts and the retained processor roster. */
export const PROCESSOR_HANDLER_IDS = [3, 30002] as const;
export const PROCESSOR_HANDLER_NAMES: Record<number, string> = {
  3: "Mary Joy Badua",
  30002: "Daryl Ochate",
};
export const PROCESSOR_REFRESH_MS = 8_000;
export const PROCESSOR_STATUS_LABEL = {
  not_started: "Not started",
  filing: "Filing",
  filed: "Filed",
  not_a_claim: "Not a claim",
} as const;
export type ProcessorStatus = keyof typeof PROCESSOR_STATUS_LABEL;
export type ProcessorAccess = {
  canRead: boolean;
  canWrite: boolean;
  preview: boolean;
  actorKey: string | null;
  handlerId: number | null;
  handlerName: string | null;
};
export type ProcessorRecord = LossIntakeClaim;
export type ProcessorReviewItem = { record: ProcessorRecord; reason: string };
export type ProcessorCounts = {
  total: number;
  not_started: number;
  filing: number;
  filed: number;
  review: number;
};
export type ProcessorQueue = {
  items: ProcessorRecord[];
  reviewItems: ProcessorReviewItem[];
  available: boolean;
  warning: string | null;
  counts: ProcessorCounts | null;
  access: ProcessorAccess;
  refreshedAt: Date;
};
export type ProcessorSourceSettings = {
  claimsChannelId: string;
  remoteMarketsChannelId: string;
  escalationsChannelId: string;
};

/** Stored notices require an exact six-digit key; never manufacture one from malformed input. */
export function processorVin(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return /^\d{6}$/.test(trimmed) ? trimmed : null;
}

/** Channel IDs, not client/stored labels, own source membership. */
export function isProcessorSource(row: Pick<ProcessorRecord, "channelId">, settings: ProcessorSourceSettings) {
  return [settings.claimsChannelId, settings.remoteMarketsChannelId, settings.escalationsChannelId]
    .filter(Boolean).includes(row.channelId);
}

/** Strict calendar dates only; invalid/ambiguous dates sort last instead of inventing priority. */
export function processorLossDate(value: string | null | undefined): number {
  const raw = (value ?? "").trim();
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/);
  const slash = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!iso && !slash) return Number.POSITIVE_INFINITY;
  const year = iso ? Number(iso[1]) : Number(slash![3]) + (slash![3].length === 2 ? 2000 : 0);
  const month = Number(iso ? iso[2] : slash![1]);
  const day = Number(iso ? iso[3] : slash![2]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date.getTime() : Number.POSITIVE_INFINITY;
}
export function compareProcessorLossDate(a: Pick<ProcessorRecord, "dateOfLoss" | "postedAt" | "id">, b: Pick<ProcessorRecord, "dateOfLoss" | "postedAt" | "id">) {
  const left = processorLossDate(a.dateOfLoss);
  const right = processorLossDate(b.dateOfLoss);
  return (left === right ? 0 : left < right ? -1 : 1) ||
    new Date(a.postedAt).getTime() - new Date(b.postedAt).getTime() || a.id - b.id;
}

/** UTC instant of the NEXT Eastern calendar midnight, including 23/25-hour DST days. */
export function nextEasternMidnight(now: Date): Date {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  const parts = (date: Date) => Object.fromEntries(formatter.formatToParts(date).map(p => [p.type, p.value]));
  const current = parts(now);
  const target = Date.UTC(Number(current.year), Number(current.month) - 1, Number(current.day) + 1);
  let candidate = target;
  for (let i = 0; i < 4; i++) {
    const observed = parts(new Date(candidate));
    const wall = Date.UTC(Number(observed.year), Number(observed.month) - 1, Number(observed.day), Number(observed.hour), Number(observed.minute), Number(observed.second));
    const delta = target - wall;
    candidate += delta;
    if (!delta) break;
  }
  return new Date(candidate);
}

export function filterProcessorQueue(items: ProcessorRecord[], filters: { search: string; status: string; channel: string; owner: string }) {
  const term = filters.search.trim().toLowerCase();
  const channel = (name: string) => name === "remote-markets" ? "claims-remotemarkets" : name;
  return items.filter(row =>
    (filters.status === "all" || row.processorStatus === filters.status) &&
    (filters.channel === "all" || channel(row.channelName) === filters.channel) &&
    (filters.owner === "all" || (filters.owner === "unclaimed" ? row.processorTakenByHandlerId === null : String(row.processorTakenByHandlerId) === filters.owner)) &&
    (!term || [row.memberName, row.customerId, row.vinLastSix, row.market, row.processorClaimNumber, row.processorTakenByName].filter(Boolean).join(" ").toLowerCase().includes(term))
  );
}
