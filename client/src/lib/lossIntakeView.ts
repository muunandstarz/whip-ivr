import type { IntakeQueueClaim } from "../../../server/lossIntakeSharedQueue";

export type SharedClaim = IntakeQueueClaim;
export type ClaimStage =
  | "awaiting_outreach"
  | "outreach_started"
  | "contact_attempts"
  | "complete";
export type IntakeFilters = {
  search: string;
  channel: string;
  status: string;
  owner: string;
};
export const DEFAULT_INTAKE_FILTERS: IntakeFilters = {
  search: "",
  channel: "all",
  status: "open",
  owner: "all",
};
export const INTAKE_REPS = new Map<number, string>([
  [4, "Carlito Legarde Jr"],
  [6, "Ana Padilla"],
  [30003, "Bennet Carlos"],
]);
export const stageLabel: Record<ClaimStage, string> = {
  awaiting_outreach: "Awaiting outreach",
  outreach_started: "Outreach started",
  contact_attempts: "Attempts underway",
  complete: "Intake complete",
};
export const focusClass =
  "rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function timestamp(value: Date | string | number | null | undefined) {
  if (value === null || value === undefined || value === "")
    return Number.POSITIVE_INFINITY;
  const result = new Date(value).getTime();
  return Number.isFinite(result) ? result : Number.POSITIVE_INFINITY;
}
export function formatDate(
  value: Date | string | number | null | undefined,
  options: Intl.DateTimeFormatOptions = {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }
) {
  const time = timestamp(value);
  return Number.isFinite(time)
    ? new Date(time).toLocaleString("en-US", {
        timeZone: "America/New_York",
        ...options,
      })
    : "Not recorded";
}
export function formatMinutes(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value))
    return "Not recorded";
  const rounded = Math.max(0, Math.round(value));
  return rounded < 60
    ? `${rounded} min`
    : `${Math.floor(rounded / 60)}h ${rounded % 60}m`;
}
export function isTodayEastern(
  value: Date | string | null | undefined,
  now = new Date()
) {
  if (!Number.isFinite(timestamp(value))) return false;
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(new Date(value!)) === formatter.format(now);
}
export function stageFor(claim: SharedClaim): ClaimStage {
  if (claim.completedAt) return "complete";
  if (claim.contactAttempts > 1) return "contact_attempts";
  if (claim.firstContactAt || claim.contactAttempts > 0)
    return "outreach_started";
  return "awaiting_outreach";
}
export function channelLabel(channel: string) {
  return channel === "remote-markets" ? "claims-remotemarkets" : channel;
}
export function priorityFor(claim: SharedClaim, now = new Date()) {
  const needsFirstAction = !claim.completedAt && !claim.firstContactAt;
  if (claim.onSiteFlag && needsFirstAction)
    return { label: "In office · act now", order: 0 };
  if (isTodayEastern(claim.inspectionScheduledAt, now) && needsFirstAction)
    return { label: "Inspection today", order: 1 };
  if (claim.slaState === "breached" && !claim.completedAt)
    return { label: "SLA breached", order: 2 };
  return {
    label:
      claim.slaState === "at_risk"
        ? "At risk"
        : claim.sourceChannel === "remote-markets"
          ? "Remote market"
          : "Report",
    order: 3,
  };
}
/** Sorting changes presentation only. Scheduled times never establish arrival. */
export function compareIntake(
  left: SharedClaim,
  right: SharedClaim,
  now = new Date()
) {
  const l = priorityFor(left, now),
    r = priorityFor(right, now);
  if (l.order !== r.order) return l.order - r.order;
  if (l.order === 1) {
    const scheduled =
      timestamp(left.inspectionScheduledAt) -
      timestamp(right.inspectionScheduledAt);
    if (scheduled) return scheduled;
  }
  return (
    timestamp(left.postedAt) - timestamp(right.postedAt) || left.id - right.id
  );
}
export function filterIntake(
  claims: SharedClaim[],
  filters: IntakeFilters,
  handlerId: number | null,
  now = new Date()
) {
  const term = filters.search.trim().toLowerCase();
  return claims
    .filter(
      claim =>
        filters.channel === "all" || claim.sourceChannel === filters.channel
    )
    .filter(
      claim =>
        filters.status === "all" ||
        (filters.status === "open"
          ? !claim.completedAt
          : stageFor(claim) === filters.status)
    )
    .filter(
      claim =>
        filters.owner === "all" ||
        (filters.owner === "mine"
          ? handlerId !== null && claim.claimedByHandlerId === handlerId
          : claim.claimedByHandlerId === null)
    )
    .filter(
      claim =>
        !term ||
        [
          claim.memberName,
          claim.customerId,
          claim.market,
          claim.vinLastSix,
          claim.reportedVinLastSix,
          claim.claimedByName,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(term)
    )
    .sort((left, right) => compareIntake(left, right, now));
}
/** Personal briefing and activity use numeric ownership, never a display-name match. */
export function personalIntake(
  claims: SharedClaim[],
  handlerId: number | null
) {
  return handlerId === null
    ? []
    : claims.filter(claim => claim.claimedByHandlerId === handlerId);
}
export function intakeEvidence(claim: SharedClaim) {
  return [
    { label: "First action recorded", present: Boolean(claim.firstContactAt) },
    {
      label: "Facts of loss documented",
      present: Boolean(claim.factsOfLoss?.trim()),
    },
    {
      label: "Preliminary liability documented",
      present: Boolean(claim.preliminaryLiability?.trim()),
    },
    { label: "Template posted", present: Boolean(claim.templatePostedAt) },
  ];
}
/** Open source links, not scripts or protocol handlers. No Slack API calls. */
export function safeSlackLink(value: string | null | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      (url.hostname === "slack.com" || url.hostname.endsWith(".slack.com"))
      ? value
      : null;
  } catch {
    return null;
  }
}
export function lossDateTimestamp(value: string | null | undefined) {
  if (!value?.trim()) return Number.POSITIVE_INFINITY;
  const raw = value.trim();
  // Operational date-only values are compared without the browser's local zone.
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
  const parts = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : us
      ? [Number(us[3]), Number(us[1]), Number(us[2])]
      : null;
  if (!parts) return Number.POSITIVE_INFINITY;
  const [year, month, day] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? date.getTime()
    : Number.POSITIVE_INFINITY;
}
export function compareLossDate(
  left: { id: number; dateOfLoss: string | null; postedAt: Date },
  right: { id: number; dateOfLoss: string | null; postedAt: Date }
) {
  return (
    lossDateTimestamp(left.dateOfLoss) - lossDateTimestamp(right.dateOfLoss) ||
    timestamp(left.postedAt) - timestamp(right.postedAt) ||
    left.id - right.id
  );
}
export function processorRecordWarnings(row: {
  processorStatus: string;
  processorClaimNumber: string | null;
  processorNotAClaimReason: string | null;
  vinLastSix: string | null;
}) {
  const warnings = [
    "Eligibility not verified: the current API does not expose the any-row, six-digit VIN Tracker check.",
  ];
  if (!row.vinLastSix || !/^\d{6}$/.test(row.vinLastSix))
    warnings.push("A usable six-digit VIN key is not recorded.");
  if (row.processorStatus === "filed" && !row.processorClaimNumber?.trim())
    warnings.push(
      "Filed status is missing its required claim number; confirm the existing source record."
    );
  if (
    row.processorStatus === "not_a_claim" &&
    !row.processorNotAClaimReason?.trim()
  )
    warnings.push(
      "Not-a-claim status is missing its required reason; confirm the existing source record."
    );
  return warnings;
}
