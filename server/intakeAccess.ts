import { TRPCError } from "@trpc/server";
import { and, inArray, notInArray, or, sql, type SQL } from "drizzle-orm";
import { handlers, intakeRecords, type IntakeRecord } from "../drizzle/schema";
import type { TrpcContext } from "./_core/context";
import { getDb } from "./db";
import {
  canonicalClaimsDeskName,
  claimsDeskHandlerNames,
  reportingHandlers,
  resolveClaimsDeskScope,
  type MetricHandler,
} from "./claimsDeskMetrics";
import { PERFORMANCE_TEAMS } from "./callPerformance";

export const INTAKE_RECENT_MS = 30 * 24 * 60 * 60 * 1000;
export const intakeNameKey = (name: string | null | undefined) =>
  canonicalClaimsDeskName(name).toLowerCase();
export type IntakeFilters = {
  handlerId?: number;
  handlerName?: string;
  team?: string;
};
export function validateIntakeContext(ctx: TrpcContext) {
  if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED" });
  const present = Object.prototype.hasOwnProperty.call(
    ctx.req.headers,
    "x-impersonate-handler-id"
  );
  const header = ctx.req.headers["x-impersonate-handler-id"];
  const user = ctx.user as typeof ctx.user & {
    impersonating?: boolean;
    isImpersonating?: boolean;
  };
  if (
    present &&
    (ctx.user.role !== "admin" ||
      typeof header !== "string" ||
      !/^[1-9]\d*$/.test(header) ||
      !Number.isSafeInteger(Number(header)) ||
      Number(header) !== ctx.user.handlerProfileId)
  )
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Invalid handler preview context",
    });
  if (!present && (user.impersonating || user.isImpersonating))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Handler preview context is missing",
    });
  return {
    nativeAdmin: ctx.user.role === "admin" && !present,
    header: present ? header : undefined,
  };
}

/** An exact recognized name wins over the stale legacy handlerId, as in canonical reporting. */
export function currentIntakeOwner(
  record: Pick<IntakeRecord, "handlerName" | "handlerId">,
  roster: MetricHandler[]
) {
  const groups = reportingHandlers(roster);
  return (
    groups.find(
      group => intakeNameKey(group.name) === intakeNameKey(record.handlerName)
    ) ??
    groups.find(
      group =>
        record.handlerId !== null &&
        group.sourceHandlerIds.includes(record.handlerId)
    )
  );
}
export function intakeOwnershipWhere(
  roster: MetricHandler[],
  allowedIds: number[]
): SQL {
  const allNames = claimsDeskHandlerNames(roster).map(name =>
    name.trim().replace(/\s+/g, " ").toLowerCase()
  );
  const ownNames = claimsDeskHandlerNames(
    roster.filter(h => allowedIds.includes(h.id))
  ).map(name => name.trim().replace(/\s+/g, " ").toLowerCase());
  if (!allowedIds.length) return sql`1 = 0`;
  const key = sql`LOWER(TRIM(REGEXP_REPLACE(COALESCE(${intakeRecords.handlerName}, ''), '[[:space:]]+', ' ')))`;
  return or(
    ownNames.length ? inArray(key, ownNames) : sql`1 = 0`,
    and(
      allNames.length ? notInArray(key, allNames) : sql`1 = 1`,
      inArray(intakeRecords.handlerId, allowedIds)
    )
  )!;
}
export function resolveIntakeAccess(
  ctx: TrpcContext,
  filters: IntakeFilters,
  roster: MetricHandler[]
) {
  const { nativeAdmin, header } = validateIntakeContext(ctx);
  const scope = resolveClaimsDeskScope(
    ctx.user!,
    header,
    filters.handlerId,
    roster
  );
  const groups = reportingHandlers(roster);
  let selected =
    scope.kind === "handler"
      ? groups.filter(h => h.id === scope.handlerId)
      : groups;
  if (filters.handlerName !== undefined) {
    const match = groups.find(
      h => intakeNameKey(h.name) === intakeNameKey(filters.handlerName)
    );
    if (
      !match ||
      (!nativeAdmin &&
        !scope.sourceHandlerIds.some(id => match.sourceHandlerIds.includes(id)))
    )
      throw new TRPCError({
        code: nativeAdmin ? "BAD_REQUEST" : "FORBIDDEN",
        message: "Handler filter exceeds your allowed scope",
      });
    selected = selected.filter(h => h.id === match.id);
    if (!selected.length)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Conflicting handler filters",
      });
  }
  if (filters.team !== undefined && filters.team !== "all") {
    if (!nativeAdmin)
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Team filters require native admin access",
      });
    const team = PERFORMANCE_TEAMS.find(t => t.name === filters.team);
    if (!team)
      throw new TRPCError({ code: "BAD_REQUEST", message: "Unknown team" });
    selected = selected.filter(h =>
      team.aliases.some(alias => intakeNameKey(alias) === intakeNameKey(h.name))
    );
  } else if (filters.team !== undefined && !nativeAdmin) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Team filters require native admin access",
    });
  }
  const all =
    nativeAdmin &&
    filters.handlerId === undefined &&
    filters.handlerName === undefined &&
    (filters.team === undefined || filters.team === "all");
  const ids = selected.flatMap(h => h.sourceHandlerIds);
  return {
    nativeAdmin,
    roster,
    scope,
    where: all ? undefined : intakeOwnershipWhere(roster, ids),
    allowedIds: ids,
  };
}
export async function loadIntakeAccess(
  ctx: TrpcContext,
  filters: IntakeFilters = {}
) {
  validateIntakeContext(ctx); // reject malformed/forged headers before any source read
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Intake records unavailable",
    });
  const roster = await db
    .select({
      id: handlers.id,
      name: handlers.name,
      aircallUserId: handlers.aircallUserId,
      active: handlers.active,
    })
    .from(handlers);
  return { db, ...resolveIntakeAccess(ctx, filters, roster) };
}
export function requireNativeIntakeAdmin(ctx: TrpcContext) {
  if (!validateIntakeContext(ctx).nativeAdmin)
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Native admin access required",
    });
}
export function intakeAgeWhere(
  age: "recent" | "older" | "all" | undefined,
  now: Date
): SQL | undefined {
  const cutoff = new Date(now.getTime() - INTAKE_RECENT_MS);
  return age === "recent"
    ? and(
        sql`${intakeRecords.createdAt} >= ${cutoff}`,
        sql`${intakeRecords.createdAt} <= ${now}`
      )
    : age === "older"
      ? sql`${intakeRecords.createdAt} < ${cutoff}`
      : undefined;
}
