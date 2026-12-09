import { inArray, or, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import {
  callHistory,
  callbackLogs,
  handlers,
  intakeRecords,
} from "../drizzle/schema";
import { getDb } from "./db";
import {
  deriveClaimsDeskPerformance,
  claimsDeskReceivedTimeWindow,
  claimsDeskWaitBucket,
  verifiedClaimsDeskWait,
} from "./claimsDeskPerformance";
import {
  CLAIMS_DESK_TIME_ZONE,
  type ClaimsDeskCallbackQueue,
  type ClaimsDeskCard,
  type ClaimsDeskCardKey,
  type ClaimsDeskFocus,
  type ClaimsDeskFocusSelection,
  type ClaimsDeskPeriod,
  type ClaimsDeskRecord,
  type ClaimsDeskScope,
  type ClaimsDeskSelection,
  type ClaimsDeskSnapshot,
  type ClaimsDeskSnapshotInput,
} from "../shared/claimsDeskMetrics";
import { canonicalClaimsDeskName } from "../shared/claimsDeskIdentity";
export { canonicalClaimsDeskName } from "../shared/claimsDeskIdentity";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: CLAIMS_DESK_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
export function easternParts(date: Date) {
  const p = Object.fromEntries(
    formatter.formatToParts(date).map(x => [x.type, x.value])
  );
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour),
    minute: Number(p.minute),
    second: Number(p.second),
  };
}
export function easternDay(date: Date) {
  const p = easternParts(date);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}
/** Convert unambiguous Eastern calendar boundaries, without DB timezone tables. */
export function easternDate(
  day: string,
  hour = 0,
  minute = 0,
  second = 0,
  millisecond = 0
) {
  const [y, m, d] = day.split("-").map(Number);
  const target = Date.UTC(y, m - 1, d, hour, minute, second, millisecond);
  let candidate = target;
  for (let i = 0; i < 4; i++) {
    const p = easternParts(new Date(candidate));
    const wall = Date.UTC(
      p.year,
      p.month - 1,
      p.day,
      p.hour,
      p.minute,
      p.second,
      millisecond
    );
    const delta = target - wall;
    candidate += delta;
    if (delta === 0) break;
  }
  return new Date(candidate);
}
export function shiftDay(day: string, days: number) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
function weekday(day: string) {
  return new Date(`${day}T12:00:00Z`).getUTCDay();
}
export function weekOf(date: Date) {
  const day = easternDay(date);
  return shiftDay(day, -((weekday(day) + 6) % 7));
}
export function isEasternBusinessTime(date: Date) {
  const p = easternParts(date);
  const w = weekday(easternDay(date));
  return w >= 1 && w <= 5 && p.hour >= 9 && p.hour < 18;
}
/** Four-hour SLA arithmetic is also used by legacy helpers; never mutates input. */
export function addEasternBusinessHours(start: Date, hours: number): Date {
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(hours) || hours < 0)
    throw new RangeError("Invalid business-hour interval");
  if (hours === 0) return new Date(start);
  let remaining = hours * HOUR;
  let cursor = new Date(start);
  while (remaining > 0) {
    const day = easternDay(cursor);
    const w = weekday(day);
    if (w === 0 || w === 6) {
      cursor = easternDate(shiftDay(day, w === 6 ? 2 : 1), 9);
      continue;
    }
    const open = easternDate(day, 9);
    const close = easternDate(day, 18);
    if (cursor < open) cursor = open;
    if (cursor >= close) {
      cursor = easternDate(shiftDay(day, 1), 9);
      continue;
    }
    const use = Math.min(remaining, close.getTime() - cursor.getTime());
    cursor = new Date(cursor.getTime() + use);
    remaining -= use;
  }
  return cursor;
}
export function easternBusinessMinutes(start: Date, end: Date) {
  if (end <= start) return 0;
  const first = easternDay(start);
  const last = easternDay(end);
  const partial = (day: string) => {
    const w = weekday(day);
    if (w === 0 || w === 6) return 0;
    return (
      Math.max(
        0,
        Math.min(end.getTime(), easternDate(day, 18).getTime()) -
          Math.max(start.getTime(), easternDate(day, 9).getTime())
      ) / 60_000
    );
  };
  if (first === last) return partial(first);
  const middleDays = Math.max(
    0,
    Math.round(
      (Date.parse(`${last}T12:00:00Z`) - Date.parse(`${first}T12:00:00Z`)) / DAY
    ) - 1
  );
  let fullBusinessDays = Math.floor(middleDays / 7) * 5;
  for (let index = 0; index < middleDays % 7; index++) {
    const w = weekday(shiftDay(first, index + 1));
    if (w >= 1 && w <= 5) fullBusinessDays++;
  }
  return partial(first) + partial(last) + fullBusinessDays * 540;
}
function monthStart(month: string) {
  return easternDate(`${month}-01`);
}
function shiftedMonth(month: string, amount: number) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + amount, 1)).toISOString().slice(0, 7);
}
export function claimsDeskPeriod(
  input: ClaimsDeskSnapshotInput,
  now: Date
): ClaimsDeskPeriod {
  if (!Number.isFinite(now.getTime()))
    throw new RangeError("Invalid period clock");
  if (
    input.year !== undefined &&
    (!Number.isInteger(input.year) || input.year < 1900 || input.year > 9998)
  )
    throw new RangeError("Invalid reporting year");
  if (
    input.month &&
    (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month) ||
      (input.year !== undefined &&
        Number(input.month.slice(0, 4)) !== input.year))
  )
    throw new RangeError("Invalid or conflicting reporting month");
  const key = input.period ?? "month";
  let start: Date | null;
  let end = new Date(now);
  let scheduledEnd = new Date(now);
  let previousStart: Date | null = null;
  let previousEnd: Date | null = null;
  let reason: string | null = null;
  let comparisonCurrentEnd: Date | undefined;
  let label: string = key;
  if (key === "all") {
    start = null;
    label = "All time";
    reason = "All-time comparison is unavailable";
  } else if (key === "month") {
    const month =
      input.month ??
      `${input.year ?? easternParts(now).year}-${String(easternParts(now).month).padStart(2, "0")}`;
    start = monthStart(month);
    const next = monthStart(shiftedMonth(month, 1));
    end = new Date(Math.min(now.getTime(), next.getTime()));
    previousStart = monthStart(shiftedMonth(month, -1));
    const duration = Math.max(
      0,
      Math.min(
        end.getTime() - start.getTime(),
        start.getTime() - previousStart.getTime()
      )
    );
    previousEnd = new Date(previousStart.getTime() + duration);
    label = month;
    if (month === easternDay(now).slice(0, 7) && easternParts(now).day <= 3)
      reason = "Not enough data yet";
    if (end <= start) reason = "No elapsed period yet";
    return {
      key,
      label,
      start,
      end,
      scheduledEnd: next,
      partial: end < next,
      temporalStatus: end <= start ? "future" : "elapsed",
      comparison: {
        available: !reason,
        reason,
        currentStart: start,
        currentEnd: new Date(start.getTime() + duration),
        previousStart,
        previousEnd,
      },
    };
  } else if (key === "today") {
    start = easternDate(easternDay(now));
    previousStart = easternDate(shiftDay(easternDay(now), -7));
    const duration = Math.min(
      now.getTime() - start.getTime(),
      easternDate(shiftDay(easternDay(now), -6)).getTime() -
        previousStart.getTime()
    );
    previousEnd = new Date(previousStart.getTime() + duration);
    comparisonCurrentEnd = new Date(start.getTime() + duration);
    label = "Today";
    scheduledEnd = easternDate(shiftDay(easternDay(now), 1));
  } else if (key === "week") {
    const monday = weekOf(now);
    start = easternDate(monday);
    scheduledEnd = easternDate(shiftDay(monday, 7));
    previousStart = easternDate(shiftDay(monday, -7));
    const duration = Math.min(
      now.getTime() - start.getTime(),
      start.getTime() - previousStart.getTime()
    );
    previousEnd = new Date(previousStart.getTime() + duration);
    label = "This week (Monday to date)";
    return {
      key,
      label,
      start,
      end,
      scheduledEnd,
      partial: end < scheduledEnd,
      temporalStatus: end <= start ? "future" : "elapsed",
      comparison: {
        available: duration > 0,
        reason: duration > 0 ? null : "No elapsed period yet",
        currentStart: start,
        currentEnd: new Date(start.getTime() + duration),
        previousStart,
        previousEnd,
      },
    };
  } else if (["q1", "q2", "q3", "q4", "h1", "h2", "ytd"].includes(key)) {
    const year = input.year ?? easternParts(now).year;
    const firstMonth = key.startsWith("q")
      ? (Number(key.slice(1)) - 1) * 3 + 1
      : key === "h2"
        ? 7
        : 1;
    const months = key.startsWith("q") ? 3 : key === "ytd" ? 12 : 6;
    const month = `${year}-${String(firstMonth).padStart(2, "0")}`;
    start = monthStart(month);
    scheduledEnd = monthStart(shiftedMonth(month, months));
    end = new Date(Math.min(now.getTime(), scheduledEnd.getTime()));
    // Quarter compares with preceding quarter, H2 with H1, H1 with prior H2;
    // YTD compares against prior-year equal real elapsed time (leap-year safe).
    previousStart = monthStart(shiftedMonth(month, -months));
    const duration = Math.max(
      0,
      Math.min(
        end.getTime() - start.getTime(),
        start.getTime() - previousStart.getTime()
      )
    );
    previousEnd = new Date(previousStart.getTime() + duration);
    label = `${year} ${key.toUpperCase()}${end > start && end < scheduledEnd ? " to date" : ""}`;
    reason = end <= start ? "No elapsed period yet" : null;
    return {
      key,
      label,
      start,
      end,
      scheduledEnd,
      partial: end < scheduledEnd,
      temporalStatus: end <= start ? "future" : "elapsed",
      comparison: {
        available: !reason,
        reason,
        currentStart: start,
        currentEnd: new Date(start.getTime() + duration),
        previousStart,
        previousEnd,
      },
    };
  } else if (key === "7d" || key === "30d") {
    const days = key === "7d" ? 7 : 30;
    start = new Date(now.getTime() - days * DAY);
    previousEnd = new Date(start);
    previousStart = new Date(start.getTime() - days * DAY);
    label = `Last ${days} days`;
  } else throw new RangeError("Invalid reporting period");
  return {
    key,
    label,
    start,
    end,
    scheduledEnd,
    partial: end < scheduledEnd,
    temporalStatus: start && end <= start ? "future" : "elapsed",
    comparison: {
      available: !reason,
      reason,
      currentStart: start,
      currentEnd: comparisonCurrentEnd ?? end,
      previousStart,
      previousEnd,
    },
  };
}

export type MetricHandler = {
  id: number;
  name: string;
  aircallUserId: number | null;
  active: boolean;
};
export type MetricCall = {
  id: number;
  aircallCallId: string;
  direction: string;
  status: string;
  startedAt: Date;
  endedAt?: Date | null;
  handlerId: number | null;
  agentId: number | null;
  agentName: string | null;
  intakeRecordId: number | null;
  hasVoicemail: boolean;
  callerName: string | null;
  callerPhone: string | null;
  callerOrg: string | null;
  callerType: string | null;
  callSummary: string | null;
  callSource: string | null;
  durationSeconds?: number | null;
  waitTimeSeconds?: number | null;
  /** Only explicitly verified upstream wait semantics; persisted column alone is not provenance. */
  waitTimeProvenance?: "verified_source_wait" | null;
};
export type MetricIntake = {
  id: number;
  aircallCallId: string | null;
  createdAt: Date;
  handlerId: number | null;
  handlerName: string | null;
  status: string;
  source: string;
  routingMethod: string | null;
  labels: string | null;
  callbackAt: Date | null;
  callbackHandlerName?: string | null;
  hasLocalNote: boolean;
  callerName: string | null;
  callerPhone: string | null;
  callerOrg: string | null;
  callerType: string | null;
  message: string | null;
  priority?: string | null;
};
export type MetricCallback = {
  id: number;
  intakeId: number;
  calledAt: Date | null;
  disposition: string;
  handlerName: string | null;
};
export type ClaimsDeskEvidence = {
  handlers: MetricHandler[];
  calls: MetricCall[];
  intakes: MetricIntake[];
  callbacks: MetricCallback[];
};
function nameKey(name: string | null | undefined) {
  return canonicalClaimsDeskName(name).toLowerCase();
}
/** SQL collection must admit the same exact, configured aliases as normalization.
 * Do not derive fuzzy/first-name matches or merge shared Aircall identities. */
export function claimsDeskHandlerNames(roster: MetricHandler[]) {
  return Array.from(new Set(roster.flatMap(handler => {
    const canonical = canonicalClaimsDeskName(handler.name);
    const aliases = canonical === "Mary Joy Badua"
      ? ["Mary Joy Badua", "MJ Badua"]
      : canonical === "Carlito Legarde Jr"
        ? ["Carlito Legarde Jr", "Carlito Legarde"]
        : canonical === "Giovanni Cabrera"
          ? ["Giovanni Cabrera", "Geovanni Cabrera"]
          : [canonical];
    return [handler.name, ...aliases];
  })));
}
export function reportingHandlers(roster: MetricHandler[]) {
  const groups = new Map<string, MetricHandler[]>();
  for (const h of roster) {
    const key = nameKey(h.name);
    groups.set(key, [...(groups.get(key) ?? []), h]);
  }
  return Array.from(groups.values()).map(group => {
    const sorted = [...group].sort(
      (a, b) =>
        Number(/^giovanni /i.test(b.name)) -
          Number(/^giovanni /i.test(a.name)) || a.id - b.id
    );
    return {
      ...sorted[0],
      name: canonicalClaimsDeskName(sorted[0].name),
      sourceHandlerIds: group.map(h => h.id).sort((a, b) => a - b),
      aliases: group.map(h => h.name),
    };
  });
}
export function resolveClaimsDeskScope(
  user: { role: string; handlerProfileId?: number | null },
  previewHeader: unknown,
  requestedId: number | undefined,
  roster: MetricHandler[]
): ClaimsDeskScope {
  const preview = previewHeader !== undefined;
  if (
    preview &&
    (typeof previewHeader !== "string" || !/^[1-9]\d*$/.test(previewHeader))
  )
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Invalid handler preview",
    });
  const ownId = user.handlerProfileId ?? null;
  const previewId = preview ? Number(previewHeader) : null;
  const nativeAdmin = user.role === "admin" && !preview;
  const allowedId = nativeAdmin
    ? requestedId
    : user.role === "admin" && preview
      ? previewId
      : ownId;
  if (!nativeAdmin && !allowedId)
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "A linked handler profile is required",
    });
  const groups = reportingHandlers(roster);
  const group = allowedId
    ? groups.find(h => h.sourceHandlerIds.includes(allowedId))
    : undefined;
  if (allowedId && !group)
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Unknown handler profile",
    });
  if (
    !nativeAdmin &&
    requestedId !== undefined &&
    !group?.sourceHandlerIds.includes(requestedId)
  )
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Handler filter exceeds your allowed scope",
    });
  return group
    ? {
        kind: "handler",
        handlerId: group.id,
        handlerName: group.name,
        sourceHandlerIds: group.sourceHandlerIds,
      }
    : { kind: "all", handlerId: null, handlerName: null, sourceHandlerIds: [] };
}

/** Privacy-minimized SELECTs only, in one consistent repeatable-read transaction.
 * TiDB does not support MySQL READ ONLY transaction syntax. No writes are issued. */
export async function collectClaimsDeskEvidence(
  scope: ClaimsDeskScope
): Promise<ClaimsDeskEvidence> {
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Claims Desk data is unavailable",
    });
  return db.transaction(
    async tx => {
      const roster = await tx
        .select({
          id: handlers.id,
          name: handlers.name,
          aircallUserId: handlers.aircallUserId,
          active: handlers.active,
        })
        .from(handlers);
      const own = roster.filter(h => scope.sourceHandlerIds.includes(h.id));
      const names = claimsDeskHandlerNames(own);
      const agentIds = own.flatMap(h =>
        h.aircallUserId === null ? [] : [h.aircallUserId]
      );
      const attributedCallScope = or(
        inArray(callHistory.handlerId, scope.sourceHandlerIds),
        inArray(callHistory.agentName, names),
        ...(agentIds.length ? [inArray(callHistory.agentId, agentIds)] : [])
      );
      const attributedIntakeIds = tx
        .select({ id: callHistory.intakeRecordId })
        .from(callHistory)
        .where(attributedCallScope);
      const attributedAircallIds = tx
        .select({ id: callHistory.aircallCallId })
        .from(callHistory)
        .where(attributedCallScope);
      const intakeScope =
        scope.kind === "all"
          ? undefined
          : or(
              inArray(intakeRecords.handlerId, scope.sourceHandlerIds),
              inArray(intakeRecords.handlerName, names),
              // A call owned by this scope must keep its linked return/closed
              // evidence even when its intake is currently assigned elsewhere.
              inArray(intakeRecords.id, attributedIntakeIds),
              inArray(intakeRecords.aircallCallId, attributedAircallIds)
            );
      const intakes = await tx
        .select({
          id: intakeRecords.id,
          aircallCallId: intakeRecords.aircallCallId,
          createdAt: intakeRecords.createdAt,
          handlerId: intakeRecords.handlerId,
          handlerName: intakeRecords.handlerName,
          status: intakeRecords.status,
          source: intakeRecords.source,
          routingMethod: intakeRecords.routingMethod,
          labels: intakeRecords.labels,
          callbackAt: intakeRecords.callbackAt,
          callbackHandlerName: intakeRecords.callbackHandlerName,
          hasLocalNote: sql<boolean>`CASE WHEN TRIM(COALESCE(${intakeRecords.notes}, '')) <> '' THEN 1 ELSE 0 END`,
          callerName: intakeRecords.callerName,
          callerPhone: intakeRecords.callerPhone,
          callerOrg: intakeRecords.callerOrg,
          callerType: intakeRecords.callerType,
          message: sql<string | null>`LEFT(${intakeRecords.message}, 800)`,
          priority: intakeRecords.priority,
        })
        .from(intakeRecords)
        .where(intakeScope);
      const linkedIds = tx
        .select({ id: intakeRecords.id })
        .from(intakeRecords)
        .where(intakeScope);
      const linkedAircallIds = tx
        .select({ id: intakeRecords.aircallCallId })
        .from(intakeRecords)
        .where(intakeScope);
      const callScope =
        scope.kind === "all"
          ? undefined
          : or(
              attributedCallScope,
              inArray(callHistory.intakeRecordId, linkedIds),
              inArray(callHistory.aircallCallId, linkedAircallIds)
            );
      const calls = await tx
        .select({
          id: callHistory.id,
          aircallCallId: callHistory.aircallCallId,
          direction: callHistory.direction,
          status: callHistory.status,
          startedAt: callHistory.startedAt,
          endedAt: callHistory.endedAt,
          handlerId: callHistory.handlerId,
          agentId: callHistory.agentId,
          agentName: callHistory.agentName,
          intakeRecordId: callHistory.intakeRecordId,
          hasVoicemail: sql<boolean>`CASE WHEN TRIM(COALESCE(${callHistory.voicemailUrl}, '')) <> '' THEN 1 ELSE 0 END`,
          callerName: callHistory.callerName,
          callerPhone: callHistory.callerPhone,
          callerOrg: callHistory.callerOrg,
          callerType: callHistory.callerType,
          callSummary: sql<
            string | null
          >`LEFT(${callHistory.callSummary}, 800)`,
          callSource: callHistory.callSource,
          durationSeconds: callHistory.durationSeconds,
          waitTimeSeconds: callHistory.waitTimeSeconds,
        })
        .from(callHistory)
        .where(callScope);
      const callbacks = await tx
        .select({
          id: callbackLogs.id,
          intakeId: callbackLogs.intakeId,
          calledAt: callbackLogs.calledAt,
          disposition: callbackLogs.disposition,
          handlerName: callbackLogs.handlerName,
        })
        .from(callbackLogs)
        .where(
          scope.kind === "all"
            ? undefined
            : inArray(callbackLogs.intakeId, linkedIds)
        );
      return { handlers: roster, calls, intakes, callbacks };
    },
    {
      isolationLevel: "repeatable read",
      withConsistentSnapshot: true,
    }
  );
}

type NormalizedRecord = ClaimsDeskRecord & {
  callHandlerId: number | null;
  intakeHandlerId: number | null;
  callVoicemail: boolean;
  intakeVoicemail: boolean;
  callbackRequired: boolean;
  hasCall: boolean;
  hasIntake: boolean;
  callStatus: string | null;
  outsideHoursReturnEligible: boolean;
};
const RETURN_DISPOSITIONS = new Set([
  "reached",
  "no_answer",
  "left_voicemail",
  "wrong_number",
  "busy",
  "emailed",
  "sent_sms",
]);
function dateOrNull(value: Date | null | undefined) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}
function labelsOf(value: string | null) {
  try {
    const a: unknown = JSON.parse(value ?? "[]");
    return Array.isArray(a)
      ? a.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}
export function normalizeClaimsDeskEvidence(
  evidence: ClaimsDeskEvidence,
  now: Date
) {
  const groups = reportingHandlers(evidence.handlers);
  const byId = new Map(
    groups.flatMap(h => h.sourceHandlerIds.map(id => [id, h] as const))
  );
  const byName = new Map(
    groups.flatMap(h => h.aliases.map(name => [nameKey(name), h] as const))
  );
  // Shared Aircall IDs cannot resolve the unconfirmed D'emily/Demily identities.
  const byAgent = new Map<number, typeof groups>();
  for (const h of evidence.handlers)
    if (h.aircallUserId !== null) {
      const group = byId.get(h.id)!;
      const previous = byAgent.get(h.aircallUserId) ?? [];
      if (!previous.some(x => x.id === group.id))
        byAgent.set(h.aircallUserId, [...previous, group]);
    }
  const callIdentity = (c: MetricCall) =>
    byName.get(nameKey(c.agentName)) ??
    (c.agentId !== null && byAgent.get(c.agentId)?.length === 1
      ? byAgent.get(c.agentId)![0]
      : undefined) ??
    (c.handlerId !== null ? byId.get(c.handlerId) : undefined);
  const intakeIdentity = (i: MetricIntake) =>
    // Existing reassignment saves handlerName without updating the legacy ID.
    // An exact configured name/confirmed alias is the current assignment; a
    // missing or unrecognized name falls back to the explicit profile ID.
    byName.get(nameKey(i.handlerName)) ??
    (i.handlerId !== null ? byId.get(i.handlerId) : undefined);
  const calls = new Map<string, MetricCall>();
  for (const c of [...evidence.calls].sort((a, b) => a.id - b.id)) {
    const key = c.aircallCallId || `local:${c.id}`;
    const old = calls.get(key);
    if (
      !old ||
      (!old.endedAt && c.endedAt) ||
      (Boolean(old.endedAt) === Boolean(c.endedAt) && c.id > old.id)
    )
      calls.set(key, c);
  }
  const intakes = new Map<string, MetricIntake>();
  for (const i of [...evidence.intakes].sort((a, b) => a.id - b.id)) {
    const key = i.aircallCallId || `local:${i.id}`;
    if (!intakes.has(key)) intakes.set(key, i);
  }
  const intakeById = new Map(Array.from(intakes.values()).map(i => [i.id, i]));
  const callbacks = new Map<number, MetricCallback[]>();
  for (const cb of evidence.callbacks)
    callbacks.set(cb.intakeId, [...(callbacks.get(cb.intakeId) ?? []), cb]);
  const records: NormalizedRecord[] = [];
  const consumed = new Set<number>();
  const linkedReturnEligibility = new Map<number, boolean>();
  let invalidCallbacks = 0;
  const make = (
    c: MetricCall | undefined,
    i: MetricIntake | undefined
  ): NormalizedRecord => {
    const received = dateOrNull(c?.startedAt) ?? dateOrNull(i?.createdAt)!;
    const ci = c ? callIdentity(c) : undefined;
    const ii = i ? intakeIdentity(i) : undefined;
    const identity = ii ?? ci;
    const logs = i ? (callbacks.get(i.id) ?? []) : [];
    const returnDates = logs
      .filter(cb => RETURN_DISPOSITIONS.has(cb.disposition))
      .flatMap(cb => {
        const d = dateOrNull(cb.calledAt);
        if (!d || d < received || d > now) {
          invalidCallbacks++;
          return [];
        }
        return [d];
      })
      .sort((a, b) => a.getTime() - b.getTime());
    const legacy = dateOrNull(i?.callbackAt);
    // Detailed phone/email/SMS logs determine the first return; retain the
    // captured legacy timestamp fallback only when no detailed logs exist.
    const callbackAt =
      returnDates[0] ??
      (logs.length === 0 && legacy && legacy >= received && legacy <= now
        ? legacy
        : null);
    const labels = labelsOf(i?.labels ?? null);
    const callVoicemail = Boolean(
      c &&
        c.direction === "inbound" &&
        (c.status === "voicemail" || c.hasVoicemail)
    );
    const intakeVoicemail = i?.source === "voicemail";
    const callbackRequired = Boolean(
      i &&
        (intakeVoicemail ||
          labels.includes("callback_required") ||
          (c?.direction === "inbound" && c.status !== "answered"))
    );
    const due = callbackRequired ? addEasternBusinessHours(received, 4) : null;
    const slaState: ClaimsDeskRecord["slaState"] = !callbackRequired
      ? "not_applicable"
      : callbackAt
        ? callbackAt <= due!
          ? "on_time"
          : "late"
        : i?.status === "closed"
          ? "closed_without_callback"
          : now >= due!
            ? "overdue"
            : "pending";
    // Default IVR metadata alone is not evidence of a deliberate assignment.
    const routeCorroborated =
      (i?.routingMethod === "ivr" && c?.callSource === "ring_group") ||
      (i?.routingMethod === "extension" && c?.callSource === "extension");
    const assignment =
      i?.routingMethod === "manual" || labels.includes("assignment_manual")
        ? "manual"
        : labels.includes("assignment_automatic") || routeCorroborated
          ? "automatic"
          : "unknown";
    return {
      key: i ? `intake:${i.id}` : `call:${c!.id}`,
      callHistoryId: c?.id ?? null,
      aircallCallId: c?.aircallCallId ?? i?.aircallCallId ?? null,
      intakeId: i?.id ?? null,
      receivedAt: received,
      callerName: i?.callerName ?? c?.callerName ?? null,
      callerPhone: i?.callerPhone ?? c?.callerPhone ?? null,
      callerOrg: i?.callerOrg ?? c?.callerOrg ?? null,
      category: i?.callerType ?? c?.callerType ?? "unknown",
      summary: (i?.message ?? c?.callSummary ?? null)?.slice(0, 800) ?? null,
      receivedTimeWindow: claimsDeskReceivedTimeWindow(received),
      waitTimeSeconds: verifiedClaimsDeskWait(c),
      waitTimeEvidence:
        verifiedClaimsDeskWait(c) !== null ? "verified_source_wait" : "unknown",
      handlerId: identity?.id ?? null,
      handlerName:
        identity?.name ??
        (canonicalClaimsDeskName(i?.handlerName ?? c?.agentName) || null),
      sourceHandlerIds: identity?.sourceHandlerIds ?? [],
      status: i?.status ?? c?.status ?? "unknown",
      source: i?.source ?? c?.callSource ?? "call_history",
      direction: c?.direction ?? null,
      waitingBusinessMinutes: callbackRequired
        ? easternBusinessMinutes(received, callbackAt ?? now)
        : null,
      callbackDueAt: due,
      callbackAt,
      slaState,
      localNoteState: i
        ? i.hasLocalNote
          ? "present"
          : "missing"
        : "unavailable",
      snapsheetNoteState: "unavailable",
      assignment,
      callHandlerId: ci?.id ?? null,
      intakeHandlerId: ii?.id ?? null,
      callVoicemail,
      intakeVoicemail,
      callbackRequired,
      hasCall: Boolean(c),
      hasIntake: Boolean(i),
      callStatus: c?.status ?? null,
      outsideHoursReturnEligible: !i || (i.status !== "closed" && !callbackAt),
    };
  };
  for (const c of Array.from(calls.values())) {
    const i =
      intakes.get(c.aircallCallId) ??
      (c.intakeRecordId !== null
        ? intakeById.get(c.intakeRecordId)
        : undefined);
    if (i && consumed.has(i.id)) {
      // Keep legacy one-intake/one-callback normalization, but do not call a
      // second retained call "unknown return" when its linked intake is known.
      records.push({
        ...make(c, undefined),
        outsideHoursReturnEligible: linkedReturnEligibility.get(i.id)!,
      });
      continue;
    }
    if (i) consumed.add(i.id);
    const row = make(c, i);
    if (i) linkedReturnEligibility.set(i.id, row.outsideHoursReturnEligible);
    records.push(row);
  }
  for (const i of Array.from(intakes.values()))
    if (!consumed.has(i.id)) records.push(make(undefined, i));
  return {
    records,
    groups,
    duplicateCallsCollapsed: evidence.calls.length - calls.size,
    duplicateIntakesCollapsed: evidence.intakes.length - intakes.size,
    invalidCallbacks,
  };
}
export function claimsDeskSelectionMatches(
  r: NormalizedRecord,
  selection: ClaimsDeskSelection,
  now = new Date()
) {
  switch (selection) {
    case "focus_callbacks":
      return (
        r.receivedAt <= now &&
        r.callbackRequired &&
        r.hasIntake &&
        r.status !== "closed" &&
        !r.callbackAt &&
        (r.slaState === "pending" || r.slaState === "overdue")
      );
    case "focus_overdue":
      return r.receivedAt <= now && r.slaState === "overdue";
    case "focus_due_soon":
      return (
        r.receivedAt <= now &&
        r.slaState === "pending" &&
        r.waitingBusinessMinutes !== null &&
        r.waitingBusinessMinutes >= 180 &&
        r.waitingBusinessMinutes < 240 &&
        r.callbackDueAt !== null &&
        now < r.callbackDueAt
      );
    case "focus_outside_hours":
      return (
        r.hasCall &&
        r.direction === "inbound" &&
        r.callStatus !== null &&
        UNANSWERED_CALL_STATUSES.has(r.callStatus) &&
        r.receivedAt <= now &&
        r.receivedAt.getTime() >= now.getTime() - 24 * HOUR &&
        !isEasternBusinessTime(r.receivedAt) &&
        r.outsideHoursReturnEligible
      );
    case "answered":
      return (
        r.hasCall && r.direction === "inbound" && r.callStatus === "answered"
      );
    case "inbound":
      return r.hasCall && r.direction === "inbound";
    case "inbound_missed":
      return (
        r.hasCall && r.direction === "inbound" && r.callStatus !== "answered"
      );
    case "business_inbound":
      return (
        r.hasCall &&
        r.direction === "inbound" &&
        isEasternBusinessTime(r.receivedAt)
      );
    case "business_answered":
      return (
        r.hasCall &&
        r.direction === "inbound" &&
        r.callStatus === "answered" &&
        isEasternBusinessTime(r.receivedAt)
      );
    case "voicemails":
      return r.intakeVoicemail && r.status !== "closed" && !r.callbackAt;
    case "voicemail_received":
      return r.callVoicemail || r.intakeVoicemail;
    case "intake_received":
      return r.hasIntake;
    case "intake_to_return":
      return r.hasIntake && r.status !== "closed" && !r.callbackAt;
    case "overdue":
      return r.slaState === "overdue";
    case "no_note":
      return (
        r.hasCall && r.direction === "inbound" && r.localNoteState === "missing"
      );
    case "callbacks":
      return (
        r.callbackRequired &&
        r.slaState !== "pending" &&
        r.slaState !== "closed_without_callback"
      );
    case "callbacks_on_time":
      return r.slaState === "on_time";
  }
}
// Recorded call-history outcomes only: missing/unknown status is not missed evidence.
const UNANSWERED_CALL_STATUSES = new Set([
  "missed", "voicemail", "transferred", "abandoned",
]);
const FOCUS_SELECTIONS = new Set<ClaimsDeskSelection>([
  "focus_overdue", "focus_due_soon", "focus_outside_hours", "focus_callbacks",
]);
const CALL_SELECTIONS = new Set<ClaimsDeskSelection>([
  "answered",
  "inbound",
  "inbound_missed",
  "business_inbound",
  "business_answered",
  "focus_outside_hours",
]);
function scopeMatches(
  r: NormalizedRecord,
  selection: ClaimsDeskSelection,
  scope: ClaimsDeskScope
) {
  if (scope.kind === "all") return true;
  return (
    (CALL_SELECTIONS.has(selection)
      ? r.callHandlerId
      : (r.intakeHandlerId ?? r.callHandlerId)) === scope.handlerId
  );
}
/** Current work only: normalize once, without building reporting/performance charts. */
export function deriveClaimsDeskFocus(
  evidence: ClaimsDeskEvidence,
  now: Date,
  scope: ClaimsDeskScope
): ClaimsDeskFocus {
  if (!Number.isFinite(now.getTime())) throw new RangeError("Invalid focus clock");
  const records = normalizeClaimsDeskEvidence(evidence, now).records;
  const count = (selection: ClaimsDeskFocusSelection) => records.filter(
    r => claimsDeskSelectionMatches(r, selection, now) && scopeMatches(r, selection, scope)
  ).length;
  return {
    now,
    scope,
    overdue: count("focus_overdue"),
    dueSoon: count("focus_due_soon"),
    outsideHoursMissed: count("focus_outside_hours"),
    dueSoonBusinessMinutes: 60,
    outsideHoursWindowHours: 24,
  };
}
/** Same all-history backlog as snapshot.intakeToReturn, not focus_callbacks.
 * Manual/non-callback intakes still belong here. Normalize retained evidence,
 * but do not construct charts, comparisons, tables, or performance reports. */
export function deriveClaimsDeskIntakeToReturnCount(
  evidence: ClaimsDeskEvidence,
  now: Date,
  scope: ClaimsDeskScope
) {
  if (!Number.isFinite(now.getTime())) throw new RangeError("Invalid intake count clock");
  const { records } = normalizeClaimsDeskEvidence(evidence, now);
  const intakeToReturn = records.filter(r =>
    r.receivedAt <= now &&
    claimsDeskSelectionMatches(r, "intake_to_return", now) &&
    scopeMatches(r, "intake_to_return", scope)
  ).length;
  return { now, scope, intakeToReturn };
}

function compareCallbackQueueRecords(
  a: NormalizedRecord,
  b: NormalizedRecord,
  now: Date
) {
  const priority = (r: NormalizedRecord) =>
    claimsDeskSelectionMatches(r, "focus_overdue", now) ? 0 :
      claimsDeskSelectionMatches(r, "focus_due_soon", now) ? 1 : 2;
  return priority(a) - priority(b) ||
    a.receivedAt.getTime() - b.receivedAt.getTime() ||
    a.key.localeCompare(b.key);
}
/** Full retained open callback backlog; only the displayed rows are capped. */
export function deriveClaimsDeskCallbackQueue(
  evidence: ClaimsDeskEvidence,
  now: Date,
  scope: ClaimsDeskScope
): ClaimsDeskCallbackQueue {
  if (!Number.isFinite(now.getTime()))
    throw new RangeError("Invalid callback queue clock");
  const { records, groups } = normalizeClaimsDeskEvidence(evidence, now);
  const queue = records
    .filter(r =>
      claimsDeskSelectionMatches(r, "focus_callbacks", now) &&
      scopeMatches(r, "focus_callbacks", scope)
    )
    .map(record => ({
      record,
      overdue: claimsDeskSelectionMatches(record, "focus_overdue", now),
      dueSoon: claimsDeskSelectionMatches(record, "focus_due_soon", now),
    }));
  const summaries = new Map<string, ClaimsDeskCallbackQueue["handlerSummary"][number]>();
  let overdue = 0;
  let dueSoon = 0;
  for (const item of queue) {
    overdue += Number(item.overdue);
    dueSoon += Number(item.dueSoon);
    if (scope.kind !== "all") continue;
    const { handlerId, handlerName } = item.record;
    // Unresolved names remain explicitly unresolved, never assigned to a profile.
    const key = handlerId === null ? `unknown:${handlerName ?? ""}` : `handler:${handlerId}`;
    const summary = summaries.get(key) ?? {
      handlerId,
      handlerName,
      overdue: 0,
      dueSoon: 0,
      totalOpen: 0,
    };
    summary.overdue += Number(item.overdue);
    summary.dueSoon += Number(item.dueSoon);
    summary.totalOpen++;
    summaries.set(key, summary);
  }
  queue.sort((a, b) =>
    compareCallbackQueueRecords(a.record, b.record, now)
  );
  return {
    now,
    scope,
    overdue,
    dueSoon,
    totalOpen: queue.length,
    rows: queue.slice(0, 5).map(item => publicRecord(item.record, "focus_callbacks", groups)),
    handlerSummary: Array.from(summaries.values()).sort((a, b) =>
      b.overdue - a.overdue || b.dueSoon - a.dueSoon || b.totalOpen - a.totalOpen ||
      (a.handlerName ?? "").localeCompare(b.handlerName ?? "") ||
      (a.handlerId ?? 0) - (b.handlerId ?? 0)
    ),
  };
}
function inWindow(r: NormalizedRecord, start: Date | null, end: Date) {
  return (!start || r.receivedAt >= start) && r.receivedAt < end;
}
function publicRecord(
  r: NormalizedRecord,
  selection: ClaimsDeskSelection,
  groups: ReturnType<typeof reportingHandlers>
): ClaimsDeskRecord {
  const {
    callHandlerId,
    intakeHandlerId,
    callVoicemail,
    intakeVoicemail,
    callbackRequired,
    hasCall,
    hasIntake,
    outsideHoursReturnEligible,
    ...row
  } = r;
  if (CALL_SELECTIONS.has(selection)) {
    const identity = groups.find(h => h.id === callHandlerId);
    return {
      ...row,
      handlerId: identity?.id ?? null,
      handlerName: identity?.name ?? null,
      sourceHandlerIds: identity?.sourceHandlerIds ?? [],
    };
  }
  return row;
}
export function metricPercent(numerator: number, denominator: number) {
  return denominator > 0
    ? Math.round((numerator * 1000) / denominator) / 10
    : null;
}

export function deriveClaimsDeskSnapshot(
  evidence: ClaimsDeskEvidence,
  input: ClaimsDeskSnapshotInput,
  now: Date,
  scope: ClaimsDeskScope
): ClaimsDeskSnapshot {
  const normalized = normalizeClaimsDeskEvidence(evidence, now);
  const { groups } = normalized;
  const records = normalized.records.filter(record => {
    const ageHours = (now.getTime() - record.receivedAt.getTime()) / HOUR;
    if (ageHours < 0) return false;
    if (input.receivedWithinHours !== undefined && ageHours > input.receivedWithinHours) return false;
    switch (input.receivedAgeBucket) {
      case "under_4h": return ageHours < 4;
      case "4_24h": return ageHours >= 4 && ageHours < 24;
      case "24_48h": return ageHours >= 24 && ageHours < 48;
      case "48h_plus": return ageHours >= 48;
      default: return true;
    }
  });
  const period = claimsDeskPeriod(input, now);
  const todayDay = easternDay(now);
  const todayStart = easternDate(todayDay);
  const endExclusive = new Date(now.getTime() + 1);
  const select = (
    selection: ClaimsDeskSelection,
    start: Date | null = period.start,
    end = period.end
  ) =>
    records.filter(
      r =>
        claimsDeskSelectionMatches(r, selection, now) &&
        scopeMatches(r, selection, scope) &&
        inWindow(r, start, end)
    );
  const overdue = select("overdue", null, endExclusive);
  const inboundToday = select("inbound", todayStart, endExclusive);
  const answeredToday = select("answered", todayStart, endExclusive);
  const bizToday = select("business_inbound", todayStart, endExclusive);
  const bizAnsweredToday = select(
    "business_answered",
    todayStart,
    endExclusive
  );
  const sameWeekday = shiftDay(todayDay, -7);
  const priorDayStart = easternDate(sameWeekday);
  const priorDayEnd = new Date(
    priorDayStart.getTime() + (now.getTime() - todayStart.getTime())
  );
  const cardLabels: Record<ClaimsDeskCardKey, string> = {
    answered: "Inbound answered",
    voicemails: "Voicemails to return",
    overdue: "Callbacks past 4 hr",
    no_note: "Calls with no local claim note",
  };
  const cards = Object.fromEntries(
    (Object.keys(cardLabels) as ClaimsDeskCardKey[]).map(key => {
      const rows = key === "overdue" ? overdue : select(key);
      const trend = Array.from({ length: 7 }, (_, index) => {
        const day = shiftDay(todayDay, index - 6);
        const start = easternDate(day);
        const end = new Date(
          Math.min(
            easternDate(shiftDay(day, 1)).getTime(),
            endExclusive.getTime()
          )
        );
        return { day, count: select(key, start, end).length };
      });
      const restrictedReceipt = input.receivedWithinHours !== undefined || !!input.receivedAgeBucket;
      const historical = key === "answered" && !restrictedReceipt;
      const previous = historical
        ? select(key, priorDayStart, priorDayEnd).length
        : null;
      const currentDaily = answeredToday.length;
      const rate =
        scope.kind === "all"
          ? metricPercent(select("answered").length, select("inbound").length)
          : null;
      const status: ClaimsDeskCard["status"] =
        key === "answered"
          ? rate === null
            ? {
                kind: "unavailable",
                label: "Unavailable",
                reason:
                  scope.kind === "handler"
                    ? "Actual handler ring/queue denominator unavailable"
                    : "No inbound calls in this period",
              }
            : {
                kind: "unavailable",
                label: "No target set",
                reason: `Recorded inbound answer rate ${rate}%; no approved answer-rate target configured`,
              }
          : key === "overdue"
            ? {
                kind: rows.length ? "over_target" : "on_target",
                label: rows.length ? "Over target" : "On target",
                reason:
                  "Callbacks reach the limit at 240 Eastern business minutes",
              }
            : key === "no_note"
              ? {
                  kind: rows.length ? "watch" : "on_target",
                  label: rows.length ? "Watch" : "On target",
                  reason:
                    "Local intake notes only; Snapsheet notes unavailable",
                }
              : {
                  kind: rows.length ? "watch" : "on_target",
                  label: rows.length ? "Watch" : "On target",
                  reason:
                    "Open voicemail intakes without a recorded phone, email or SMS return",
                };
      const comparison: ClaimsDeskCard["comparison"] = {
        current: historical ? currentDaily : null,
        basis: historical ? "today_same_weekday_equal_elapsed" : "unavailable",
        available: historical && previous! > 0,
        label: `Today vs last ${now.toLocaleDateString("en-US", { weekday: "long", timeZone: CLAIMS_DESK_TIME_ZONE })}`,
        previous,
        change: historical ? currentDaily - previous! : null,
        percentChange:
          historical && previous! > 0
            ? Math.round(((currentDaily - previous!) * 1000) / previous!) / 10
            : null,
        reason: historical
          ? previous! > 0
            ? null
            : "Not enough data yet"
          : key === "answered" && restrictedReceipt
            ? "Historical comparison unavailable for this received-age cohort"
            : "Historical backlog/note state is not retained; comparison unavailable",
      };
      return [
        key,
        {
          key,
          count: rows.length,
          label: cardLabels[key],
          trend,
          trendMeaning: historical
            ? "Inbound answered by received day"
            : "Current-state records by received day, not historical backlog",
          status,
          comparison,
          selection: key,
        } satisfies ClaimsDeskCard,
      ];
    })
  ) as ClaimsDeskSnapshot["cards"];
  const monday = weekOf(now);
  const inboundWeek = Array.from({ length: 7 }, (_, index) => {
    const day = shiftDay(monday, index);
    const start = easternDate(day);
    const end = new Date(
      Math.min(easternDate(shiftDay(day, 1)).getTime(), endExclusive.getTime())
    );
    return {
      day,
      label: start.toLocaleDateString("en-US", {
        weekday: "short",
        timeZone: CLAIMS_DESK_TIME_ZONE,
      }),
      received: select("inbound", start, end).length,
      answered: select("answered", start, end).length,
      missed: select("inbound_missed", start, end).length,
      answeredSelection: { selection: "answered" as const, day },
      missedSelection: { selection: "inbound_missed" as const, day },
    };
  });
  const callbackWeeks = Array.from({ length: 8 }, (_, index) => {
    const week = shiftDay(monday, (index - 7) * 7);
    const start = easternDate(week);
    const end = new Date(
      Math.min(easternDate(shiftDay(week, 7)).getTime(), endExclusive.getTime())
    );
    const cohort = records.filter(
      r =>
        r.callbackRequired &&
        scopeMatches(r, "callbacks", scope) &&
        inWindow(r, start, end)
    );
    const count = (state: ClaimsDeskRecord["slaState"]) =>
      cohort.filter(r => r.slaState === state).length;
    const onTime = count("on_time"),
      late = count("late"),
      overdueCount = count("overdue");
    const total = onTime + late + overdueCount;
    return {
      week,
      label: start.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: CLAIMS_DESK_TIME_ZONE,
      }),
      total,
      onTime,
      late,
      overdue: overdueCount,
      pending: count("pending"),
      excludedClosedWithoutCallback: count("closed_without_callback"),
      rate: metricPercent(onTime, total),
      target: 90 as const,
      selection: { selection: "callbacks" as const, week },
      onTimeSelection: { selection: "callbacks_on_time" as const, week },
    };
  });
  const selection = input.selection ?? "overdue";
  const focusSelection = FOCUS_SELECTIONS.has(selection);
  let start =
    selection === "overdue" || selection === "intake_to_return"
      ? null
      : period.start;
  let end =
    selection === "overdue" || selection === "intake_to_return"
      ? endExclusive
      : period.end;
  if (input.week) {
    start = easternDate(input.week);
    end = new Date(
      Math.min(
        easternDate(shiftDay(input.week, 7)).getTime(),
        endExclusive.getTime()
      )
    );
  }
  if (input.day) {
    start = easternDate(input.day);
    end = new Date(
      Math.min(
        easternDate(shiftDay(input.day, 1)).getTime(),
        endExclusive.getTime()
      )
    );
  }
  // Focus membership is current, not a cohort of Home's receipt/calendar charts.
  // Use unfiltered normalized records; the shared predicate owns its time window.
  const selected = (focusSelection
    ? normalized.records.filter(r =>
        claimsDeskSelectionMatches(r, selection, now) && scopeMatches(r, selection, scope)
      )
    : select(selection, start, end)
    .filter(r => !input.assignment || r.assignment === input.assignment)
    .filter(
      r =>
        input.hour === undefined ||
        easternParts(r.receivedAt).hour === input.hour
    )
    .filter(
      r =>
        input.dayOfWeek === undefined ||
        weekday(easternDay(r.receivedAt)) + 1 === input.dayOfWeek
    )
    .filter(r => !input.callStatus || r.callStatus === input.callStatus)
    .filter(
      r =>
        !input.waitBucket ||
        claimsDeskWaitBucket(r.waitTimeSeconds) === input.waitBucket
    )
    .filter(r => {
      if (!input.timeWindow) return true;
      return claimsDeskReceivedTimeWindow(r.receivedAt) === input.timeWindow;
    }))
    .sort((a, b) =>
      selection === "focus_callbacks"
        ? compareCallbackQueueRecords(a, b, now)
        : focusSelection || input.sort === "oldest" || (input.sort !== "newest" && (
        selection === "overdue" ||
        selection === "intake_to_return" ||
        selection === "voicemails"))
        ? a.receivedAt.getTime() - b.receivedAt.getTime() ||
          a.key.localeCompare(b.key)
        : b.receivedAt.getTime() - a.receivedAt.getTime() ||
          a.key.localeCompare(b.key)
    );
  const limit = Math.min(100, Math.max(1, input.limit ?? 5));
  const offset = Math.max(0, input.offset ?? 0);
  const vm = select("voicemail_received");
  const matched = vm.filter(r => r.callVoicemail && r.intakeVoicemail).length;
  const callHistoryOnly = vm.filter(
    r => r.callVoicemail && !r.intakeVoicemail
  ).length;
  const intakeOnly = vm.filter(
    r => !r.callVoicemail && r.intakeVoicemail
  ).length;
  const intakeReceived = select("intake_received").length;
  const missedRows = select("inbound_missed");
  const missedBreakdown: NonNullable<ClaimsDeskSnapshot["missedBreakdown"]> = {
    total: missedRows.length,
    businessHours: missedRows.filter(r => isEasternBusinessTime(r.receivedAt))
      .length,
    byHour: Array.from({ length: 24 }, (_, hour) => ({
      hour,
      missed: missedRows.filter(r => easternParts(r.receivedAt).hour === hour)
        .length,
    })),
    byDayOfWeek: [
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ].map((label, index) => ({
      dayOfWeek: index + 1,
      label,
      missed: missedRows.filter(
        r => weekday(easternDay(r.receivedAt)) === index
      ).length,
    })),
    byTimeWindow: (
      [
        ["business_hours", "Business hours"],
        ["before_hours", "Before 9am"],
        ["after_hours", "After 6pm"],
        ["weekend", "Weekend"],
      ] as const
    ).map(([timeWindow, label]) => ({
      timeWindow,
      label,
      missed: missedRows.filter(r => {
        const hour = easternParts(r.receivedAt).hour;
        const weekend = [0, 6].includes(weekday(easternDay(r.receivedAt)));
        return (
          (weekend
            ? "weekend"
            : hour < 9
              ? "before_hours"
              : hour >= 18
                ? "after_hours"
                : "business_hours") === timeWindow
        );
      }).length,
    })),
    byStatus: Array.from(
      new Set(missedRows.map(r => r.callStatus ?? "unknown"))
    ).map(status => ({
      status,
      missed: missedRows.filter(r => (r.callStatus ?? "unknown") === status)
        .length,
    })),
  };
  const handlerMetrics = groups
    .filter(h => scope.kind === "all" || h.id === scope.handlerId)
    .map(h => {
      const backlog = records.filter(
        r =>
          claimsDeskSelectionMatches(r, "intake_to_return") &&
          r.intakeHandlerId === h.id &&
          inWindow(r, null, endExclusive)
      );
      return {
        handlerId: h.id,
        name: h.name,
        sourceHandlerIds: h.sourceHandlerIds,
        inboundUnanswered: missedRows.filter(r => r.callHandlerId === h.id)
          .length,
        inboundAnswered: records.filter(
          r =>
            claimsDeskSelectionMatches(r, "answered") &&
            r.callHandlerId === h.id &&
            inWindow(r, period.start, period.end)
        ).length,
        offeredCalls: null,
        answerRate: null,
        denominatorStatus: "unavailable" as const,
        denominatorReason:
          "No durable per-user ringing-attempt or actual routed-queue membership evidence is stored. Answering-agent history cannot supply the denominator.",
        backlog: {
          total: backlog.length,
          automatic: backlog.filter(r => r.assignment === "automatic").length,
          manual: backlog.filter(r => r.assignment === "manual").length,
          unknown: backlog.filter(r => r.assignment === "unknown").length,
        },
        answeredSelection: { selection: "answered" as const, handlerId: h.id },
        backlogSelection: {
          selection: "intake_to_return" as const,
          handlerId: h.id,
        },
      };
    });
  const limitations = [
    {
      code: "ring_data_unavailable",
      message:
        "Handler answer rates are unavailable. No per-handler ringing attempts or actual routed-queue membership evidence is stored; agent history is predominantly answered calls. Ringing attempts can exceed global call counts when multiple agents ring.",
    },
    {
      code: "snapsheet_notes_unavailable",
      message:
        "Missing-note counts cover blank local intake.notes only. Snapsheet note presence is not available; calls without linked intake have unknown local note state.",
    },
    {
      code: "historical_backlog_unavailable",
      message:
        "Backlog and note history cannot be reconstructed from current statuses. Seven-day backlog trends group current records by received day, not past daily backlog.",
    },
    {
      code: "assignment_audit_incomplete",
      message:
        "Automatic means routingMethod corroborated by callSource, or an explicit assignment label; bare default IVR metadata is unknown. An exact configured handler name is the current intake assignment when the legacy ID is stale. Routing evidence cannot prove later manual reassignment, because no assignment audit is retained.",
    },
    {
      code: "voicemail_reconciliation",
      message:
        "Received voicemails are the deduplicated union of voicemail URL/status evidence and voicemail-sourced intakes. Unmatched calls have unknown return state and are not manufactured intakes.",
    },
    {
      code: "receipt_fallback",
      message:
        "Linked call.startedAt owns receipt time. Unlinked intake.createdAt is a processing-time fallback, so historical SLA/period membership may differ from actual receipt.",
    },
    {
      code: "callback_evidence",
      message:
        "First valid recorded phone, email or SMS disposition determines return time. Legacy callbackAt is used only when detailed callback logs are absent. Closed without callback is excluded explicitly, never counted as SLA success.",
    },
    {
      code: "aircall_coverage_unverified",
      message:
        "Metrics reflect locally captured Aircall history; full-day Aircall coverage/reconciliation has not been independently verified by this query.",
    },
    {
      code: "business_calendar",
      message:
        "SLA uses Monday–Friday 09:00–18:00 America/New_York with DST. Holidays are not excluded without an approved holiday calendar.",
    },
    {
      code: "historical_availability_unavailable",
      message:
        "Historical user availability and reason-coded away intervals are not retained in this snapshot. Call gaps do not prove lunch, extended away time, or which agents were offered a call.",
    },
    {
      code: "wait_time_provenance",
      message:
        "Only finite positive wait times with verified upstream wait provenance are included. Stored default zero, missing or unverified waits are unknown. Total call duration is not wait time; abandoned is a recorded outcome, not a proven cause.",
    },
  ];
  if (
    evidence.handlers.some(h => /^(d'?emily)( flores)?$/i.test(h.name.trim()))
  )
    limitations.push({
      code: "unconfirmed_demily_identity",
      message:
        "D'emily and Demily Flores may be duplicates but are not confirmed. They remain separate reporting and authorization identities, even if an Aircall ID is shared.",
    });
  if (normalized.invalidCallbacks)
    limitations.push({
      code: "invalid_callback_timestamps",
      message: `${normalized.invalidCallbacks} callback timestamps were invalid, future-dated or before receipt and were excluded.`,
    });
  if (input.receivedWithinHours !== undefined || input.receivedAgeBucket)
    limitations.push({
      code: "recent_receipt_cohort",
      message: `All displayed counts and supporting records use the selected elapsed received-age cohort${input.receivedWithinHours ? ` (received within ${input.receivedWithinHours} hours)` : ""}. This is separate from the four Eastern business-hour callback SLA. Older backlog is not deleted; select all received history to inspect it. Historical comparisons use this same restricted cohort and may be unavailable.`,
    });
  return {
    now,
    scope,
    period,
    today: {
      inboundReceived: inboundToday.length,
      inboundAnswered: answeredToday.length,
      answerRate:
        scope.kind === "all"
          ? metricPercent(answeredToday.length, inboundToday.length)
          : null,
      businessHoursReceived: bizToday.length,
      businessHoursAnswered: bizAnsweredToday.length,
      businessHoursAnswerRate:
        scope.kind === "all"
          ? metricPercent(bizAnsweredToday.length, bizToday.length)
          : null,
      overdueCallbacks: overdue.length,
      oldestWaitingBusinessMinutes: overdue.length
        ? Math.max(...overdue.map(r => r.waitingBusinessMinutes ?? 0))
        : null,
    },
    cards,
    inboundWeek,
    callbackWeeks,
    records: {
      rows: selected
        .slice(offset, offset + limit)
        .map(r => publicRecord(r, selection, groups)),
      total: selected.length,
      offset,
      limit,
      selection,
      day: focusSelection ? null : input.day ?? null,
      week: focusSelection ? null : input.week ?? null,
    },
    intakeToReturn: select("intake_to_return", null, endExclusive).length,
    missedBreakdown,
    reconciliation: {
      voicemailReceived: vm.length,
      voicemailCallHistory: matched + callHistoryOnly,
      voicemailIntakes: matched + intakeOnly,
      matched,
      callHistoryOnly,
      intakeOnly,
      intakeReceived,
      nonVoicemailIntakes: intakeReceived - (matched + intakeOnly),
      duplicateCallsCollapsed: normalized.duplicateCallsCollapsed,
      duplicateIntakesCollapsed: normalized.duplicateIntakesCollapsed,
      notesUnavailableCalls: select("inbound").filter(
        r => r.localNoteState === "unavailable"
      ).length,
      explanation:
        "voicemailReceived = matched + callHistoryOnly + intakeOnly; voicemailCallHistory = matched + callHistoryOnly; voicemailIntakes = matched + intakeOnly; intakeReceived = voicemailIntakes + nonVoicemailIntakes. Received counts differ from open callbacks-to-return because closed/completed records remain received records.",
    },
    handlerMetrics,
    limitations,
    performance: deriveClaimsDeskPerformance(
      records.filter(
        r =>
          claimsDeskSelectionMatches(r, "inbound") &&
          scopeMatches(r, "inbound", scope)
      ),
      input,
      now,
      scope,
      period
    ),
  };
}

/** Cache-key preview input confirms context; it is never a reporting handler filter. */
function validateClaimsDeskFocusPreview(
  user: { role: string; handlerProfileId?: number | null },
  previewHeader?: unknown,
  requested?: number | null
) {
  const hasPreview = previewHeader !== undefined;
  const previewId = hasPreview && typeof previewHeader === "string" && /^[1-9]\d*$/.test(previewHeader)
    ? Number(previewHeader)
    : null;
  if (
    (hasPreview && (
      user.role !== "admin" ||
      !Number.isSafeInteger(previewId) ||
      !previewId ||
      previewId !== user.handlerProfileId
    )) ||
    (requested !== undefined && requested !== previewId)
  ) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Focus preview must match the authenticated handler context",
    });
  }
}

export async function getClaimsDeskFocus(
  input: { previewHandlerId?: number | null },
  user: { role: string; handlerProfileId?: number | null },
  previewHeader?: unknown,
  now = new Date()
): Promise<ClaimsDeskFocus> {
  validateClaimsDeskFocusPreview(user, previewHeader, input.previewHandlerId);
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Claims Desk data is unavailable",
    });
  const roster = await db
    .select({
      id: handlers.id,
      name: handlers.name,
      aircallUserId: handlers.aircallUserId,
      active: handlers.active,
    })
    .from(handlers);
  // No requested handler: native admins always get the team; handlers get self.
  const scope = resolveClaimsDeskScope(user, previewHeader, undefined, roster);
  const evidence = await collectClaimsDeskEvidence(scope);
  return deriveClaimsDeskFocus(evidence, now, scope);
}

export async function getClaimsDeskCallbackQueue(
  input: { previewHandlerId?: number | null },
  user: { role: string; handlerProfileId?: number | null },
  previewHeader?: unknown,
  now = new Date()
): Promise<ClaimsDeskCallbackQueue> {
  validateClaimsDeskFocusPreview(user, previewHeader, input.previewHandlerId);
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Claims Desk data is unavailable",
    });
  const roster = await db
    .select({
      id: handlers.id,
      name: handlers.name,
      aircallUserId: handlers.aircallUserId,
      active: handlers.active,
    })
    .from(handlers);
  const scope = resolveClaimsDeskScope(user, previewHeader, undefined, roster);
  const evidence = await collectClaimsDeskEvidence(scope);
  return deriveClaimsDeskCallbackQueue(evidence, now, scope);
}

export async function getClaimsDeskIntakeToReturnCount(
  input: { handlerId?: number },
  user: { role: string; handlerProfileId?: number | null },
  previewHeader?: unknown,
  now = new Date()
) {
  validateClaimsDeskFocusPreview(user, previewHeader);
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Claims Desk data is unavailable",
    });
  const roster = await db
    .select({
      id: handlers.id,
      name: handlers.name,
      aircallUserId: handlers.aircallUserId,
      active: handlers.active,
    })
    .from(handlers);
  const scope = resolveClaimsDeskScope(user, previewHeader, input.handlerId, roster);
  const evidence = await collectClaimsDeskEvidence(scope);
  return deriveClaimsDeskIntakeToReturnCount(evidence, now, scope);
}

export async function getClaimsDeskSnapshot(
  input: ClaimsDeskSnapshotInput,
  user: { role: string; handlerProfileId?: number | null },
  previewHeader?: unknown,
  now = new Date()
) {
  const focusSelection = FOCUS_SELECTIONS.has(input.selection ?? "overdue");
  if (focusSelection) validateClaimsDeskFocusPreview(user, previewHeader);
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Claims Desk data is unavailable",
    });
  const roster = await db
    .select({
      id: handlers.id,
      name: handlers.name,
      aircallUserId: handlers.aircallUserId,
      active: handlers.active,
    })
    .from(handlers);
  const scope = resolveClaimsDeskScope(
    user,
    previewHeader,
    focusSelection && user.role === "admin" && previewHeader === undefined
      ? undefined
      : input.handlerId,
    roster
  );
  const evidence = await collectClaimsDeskEvidence(scope);
  return deriveClaimsDeskSnapshot(evidence, input, now, scope);
}

/** Legacy helpers reuse the same collection/normalization, never stored EOB due dates. */
export async function collectLegacyClaimsDeskEvidence(handlerName?: string) {
  const db = await getDb();
  if (!db) return null;
  if (!handlerName)
    return collectClaimsDeskEvidence({
      kind: "all",
      handlerId: null,
      handlerName: null,
      sourceHandlerIds: [],
    });
  const roster = await db
    .select({
      id: handlers.id,
      name: handlers.name,
      aircallUserId: handlers.aircallUserId,
      active: handlers.active,
    })
    .from(handlers);
  const group = reportingHandlers(roster).find(
    h => nameKey(h.name) === nameKey(handlerName)
  );
  if (!group)
    return {
      handlers: roster,
      calls: [],
      intakes: [],
      callbacks: [],
    } as ClaimsDeskEvidence;
  return collectClaimsDeskEvidence({
    kind: "handler",
    handlerId: group.id,
    handlerName: group.name,
    sourceHandlerIds: group.sourceHandlerIds,
  });
}

export function legacyPeriodWindow(yearMonth: string, now: Date) {
  if (yearMonth === "ALL")
    return { start: null, end: new Date(now.getTime() + 1) };
  if (/^\d{4}-YTD$/.test(yearMonth)) {
    const year = Number(yearMonth.slice(0, 4));
    return {
      start: easternDate(`${year}-01-01`),
      end: new Date(
        Math.min(easternDate(`${year + 1}-01-01`).getTime(), now.getTime() + 1)
      ),
    };
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(yearMonth)) return null;
  const p = claimsDeskPeriod({ period: "month", month: yearMonth }, now);
  return { start: p.start, end: p.end };
}
export function deriveLegacyCallAnalytics(
  evidence: ClaimsDeskEvidence,
  yearMonth: string,
  now: Date
) {
  const window = legacyPeriodWindow(yearMonth, now);
  if (!window) return null;
  const n = normalizeClaimsDeskEvidence(evidence, now);
  const current = n.records.filter(r => inWindow(r, window.start, window.end));
  const calls = current.filter(r => r.hasCall);
  const inbound = calls.filter(r => r.direction === "inbound");
  const biz = inbound.filter(r => isEasternBusinessTime(r.receivedAt));
  const monthMode = /^\d{4}-(0[1-9]|1[0-2])$/.test(yearMonth);
  const comparison = monthMode
    ? claimsDeskPeriod({ period: "month", month: yearMonth }, now).comparison
    : {
        available: false,
        reason: "No matching previous period",
        currentStart: window.start,
        currentEnd: window.end,
        previousStart: null,
        previousEnd: null,
      };
  const prior = comparison.previousEnd
    ? n.records.filter(
        r =>
          r.hasCall &&
          inWindow(r, comparison.previousStart, comparison.previousEnd!)
      )
    : [];
  const comparable = calls.filter(r =>
    inWindow(r, comparison.currentStart, comparison.currentEnd)
  );
  const priorInbound = prior.filter(r => r.direction === "inbound");
  const priorBiz = priorInbound.filter(r =>
    isEasternBusinessTime(r.receivedAt)
  );
  const answered = (rows: NormalizedRecord[]) =>
    rows.filter(r => r.callStatus === "answered").length;
  const aggregate = (
    rows: NormalizedRecord[],
    key: (r: NormalizedRecord) => string
  ) => {
    const map = new Map<string, number>();
    for (const row of rows) {
      const k = key(row);
      map.set(k, (map.get(k) ?? 0) + 1);
    }
    return Array.from(map.entries());
  };
  const snapshot = deriveClaimsDeskSnapshot(
    evidence,
    {
      period: yearMonth === "ALL" ? "all" : "month",
      month: monthMode ? yearMonth : undefined,
    },
    now,
    { kind: "all", handlerId: null, handlerName: null, sourceHandlerIds: [] }
  );
  const vm = current.filter(r => r.callVoicemail || r.intakeVoicemail);
  const matched = vm.filter(r => r.callVoicemail && r.intakeVoicemail).length;
  const callHistoryOnly = vm.filter(
    r => r.callVoicemail && !r.intakeVoicemail
  ).length;
  const intakeOnly = vm.filter(
    r => !r.callVoicemail && r.intakeVoicemail
  ).length;
  return {
    yearMonth,
    prevYearMonth: monthMode ? shiftedMonth(yearMonth, -1) : "",
    // Preserve real status totals: no injected intake/missed proxies.
    totals: aggregate(calls, r => r.callStatus ?? "unknown").map(
      ([status, count]) => ({ status, count })
    ),
    byDirection: aggregate(calls, r => r.direction ?? "unknown").map(
      ([direction, count]) => ({ direction, count })
    ),
    byDay: aggregate(calls, r => easternDay(r.receivedAt))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, total]) => {
        const rows = calls.filter(r => easternDay(r.receivedAt) === day);
        return {
          day,
          total,
          answered: answered(rows),
          missed: rows.filter(r => r.callStatus === "missed").length,
          voicemail: rows.filter(r => r.callStatus === "voicemail").length,
        };
      }),
    availableMonths: Array.from(
      new Set(
        n.records
          .filter(r => r.hasCall)
          .map(r => easternDay(r.receivedAt).slice(0, 7))
      )
    )
      .sort()
      .reverse()
      .slice(0, 12),
    afterHours: inbound.length - biz.length,
    weekend: inbound.filter(r =>
      [0, 6].includes(weekday(easternDay(r.receivedAt)))
    ).length,
    businessHoursAnswered: answered(biz),
    businessHoursTotal: biz.length,
    prevMonth: {
      yearMonth: monthMode ? shiftedMonth(yearMonth, -1) : "",
      total: prior.length,
      answered: answered(prior),
      answerRate:
        metricPercent(answered(priorInbound), priorInbound.length) ?? 0,
      inboundTotal: priorInbound.length,
      inboundAnswered: answered(priorInbound),
      inboundAnswerRate:
        metricPercent(answered(priorInbound), priorInbound.length) ?? 0,
      bizHoursAnswered: answered(priorBiz),
      bizHoursTotal: priorBiz.length,
      bizHoursAnswerRate:
        metricPercent(answered(priorBiz), priorBiz.length) ?? 0,
      available: comparison.available && prior.length > 0,
      reason:
        comparison.reason ??
        (prior.length === 0 ? "Not enough data yet" : null),
    },
    byCallerType: aggregate(calls, r => r.category)
      .map(([callerType, count]) => ({ callerType, count }))
      .sort((a, b) => b.count - a.count),
    inboundAnswered: answered(inbound),
    inboundReceived: inbound.length,
    inboundAnswerRate: metricPercent(answered(inbound), inbound.length),
    comparison: {
      ...comparison,
      available: comparison.available && prior.length > 0,
      reason:
        comparison.reason ??
        (prior.length === 0 ? "Not enough data yet" : null),
      currentTotal: comparable.length,
      currentInboundTotal: comparable.filter(r => r.direction === "inbound")
        .length,
      currentInboundAnswered: comparable.filter(
        r => r.direction === "inbound" && r.callStatus === "answered"
      ).length,
      currentBusinessHoursTotal: comparable.filter(
        r => r.direction === "inbound" && isEasternBusinessTime(r.receivedAt)
      ).length,
      currentBusinessHoursAnswered: comparable.filter(
        r =>
          r.direction === "inbound" &&
          r.callStatus === "answered" &&
          isEasternBusinessTime(r.receivedAt)
      ).length,
    },
    reconciliation: {
      ...snapshot.reconciliation,
      voicemailReceived: vm.length,
      voicemailCallHistory: matched + callHistoryOnly,
      voicemailIntakes: matched + intakeOnly,
      matched,
      callHistoryOnly,
      intakeOnly,
      intakeReceived: current.filter(r => r.hasIntake).length,
      nonVoicemailIntakes: current.filter(
        r => r.hasIntake && !r.intakeVoicemail
      ).length,
    },
    limitations: snapshot.limitations,
  };
}
export function deriveLegacyCallbackSla(
  evidence: ClaimsDeskEvidence,
  now: Date
) {
  const records = normalizeClaimsDeskEvidence(evidence, now).records.filter(
    r => r.callbackRequired && r.receivedAt <= now
  );
  const onTime = records.filter(r => r.slaState === "on_time").length;
  const late = records.filter(r => r.slaState === "late").length;
  const overdueRows = records
    .filter(r => r.slaState === "overdue")
    .sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
  const pending = records.filter(r => r.slaState === "pending").length;
  const excluded = records.filter(
    r => r.slaState === "closed_without_callback"
  ).length;
  const denominator = onTime + late + overdueRows.length;
  return {
    total: records.length - excluded,
    onTime,
    overdue: overdueRows.length,
    pending,
    complianceRate: metricPercent(onTime, denominator) ?? 0,
    late,
    denominator,
    available: denominator > 0,
    excludedClosedWithoutCallback: excluded,
    overdueRows,
  };
}

export function deriveLegacyMissedBreakdown(
  evidence: ClaimsDeskEvidence,
  yearMonth: string,
  now: Date
) {
  const window = legacyPeriodWindow(yearMonth, now);
  if (!window) return null;
  const normalized = normalizeClaimsDeskEvidence(evidence, now);
  const rows = normalized.records.filter(
    r =>
      r.hasCall &&
      r.direction === "inbound" &&
      inWindow(r, window.start, window.end)
  );
  const summary = (subset: typeof rows) => ({
    total: subset.length,
    missed: subset.filter(r => r.callStatus !== "answered").length,
    answered: subset.filter(r => r.callStatus === "answered").length,
    answerRate:
      metricPercent(
        subset.filter(r => r.callStatus === "answered").length,
        subset.length
      ) ?? 0,
  });
  const group = (key: (r: NormalizedRecord) => string) => {
    const map = new Map<string, typeof rows>();
    for (const r of rows) {
      const k = key(r);
      map.set(k, [...(map.get(k) ?? []), r]);
    }
    return Array.from(map.entries());
  };
  const agentName = (r: NormalizedRecord) =>
    normalized.groups.find(h => h.id === r.callHandlerId)?.name ??
    "Unassigned / Ring Group";
  const byAgent = group(agentName)
    .map(([name, subset]) => ({
      agentName: name,
      ...summary(subset),
      answerRate: 0,
      answerRateAvailable: false,
      answerRateReason: "No actual per-user ring/queue denominator is stored.",
      missedDuringBizHours: subset.filter(
        r => r.callStatus !== "answered" && isEasternBusinessTime(r.receivedAt)
      ).length,
    }))
    .sort((a, b) => b.missed - a.missed);
  return {
    yearMonth,
    byHour: group(r => String(easternParts(r.receivedAt).hour))
      .map(([hour, subset]) => ({ hour: Number(hour), ...summary(subset) }))
      .sort((a, b) => a.hour - b.hour),
    byAgent,
    byDayOfWeek: group(r => String(weekday(easternDay(r.receivedAt))))
      .map(([day, subset]) => ({
        dayOfWeek: Number(day) + 1,
        dayName: [
          "Sunday",
          "Monday",
          "Tuesday",
          "Wednesday",
          "Thursday",
          "Friday",
          "Saturday",
        ][Number(day)],
        ...summary(subset),
      }))
      .sort((a, b) => a.dayOfWeek - b.dayOfWeek),
    byTimeWindow: group(r => {
      const p = easternParts(r.receivedAt);
      return [0, 6].includes(weekday(easternDay(r.receivedAt)))
        ? "weekend"
        : p.hour < 9
          ? "before_hours"
          : p.hour >= 18
            ? "after_hours"
            : "business_hours";
    }).map(([timeWindow, subset]) => ({ timeWindow, ...summary(subset) })),
    byReason: group(r => r.callStatus ?? "unknown")
      .filter(([status]) => status !== "answered")
      .map(([status, subset]) => ({
        status,
        total: subset.length,
        duringBizHours: subset.filter(r => isEasternBusinessTime(r.receivedAt))
          .length,
      })),
    limitations: [
      {
        code: "ring_data_unavailable",
        message:
          "Missed means all inbound not answered. Agent labels identify recorded answering/assigned history, not users who were offered the missed call. Per-user answer rates are unavailable.",
      },
    ],
  };
}
