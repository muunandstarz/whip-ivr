import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MySqlDialect, QueryBuilder } from "drizzle-orm/mysql-core";
import { and, eq } from "drizzle-orm";
import { handlers, intakeRecords } from "../../drizzle/schema";
import type { TrpcContext } from "../_core/context";
const mocks = vi.hoisted(() => ({ db: vi.fn(), evidence: vi.fn() }));
vi.mock("../db", () => ({ getDb: mocks.db }));
vi.mock("../claimsDeskMetrics", async original => ({
  ...(await original<typeof import("../claimsDeskMetrics")>()),
  collectClaimsDeskEvidence: mocks.evidence,
}));
import { intakeAgeWhere, resolveIntakeAccess } from "../intakeAccess";
import { intakeRouter } from "./intake";
const now = new Date("2026-12-08T18:00:00Z");
const cutoff = new Date("2026-11-08T18:00:00Z");
const roster = [
  { id: 1, name: "Jayla Bernard", aircallUserId: 1, active: true },
  { id: 2, name: "Mary Joy Badua", aircallUserId: 2, active: true },
  { id: 3, name: "MJ Badua", aircallUserId: 2, active: false },
  { id: 4, name: "D'emily", aircallUserId: 4, active: true },
  { id: 5, name: "Demily Flores", aircallUserId: 4, active: true },
];
function context(role: "user" | "admin" | null = "user", headers: Record<string, unknown> = {}, handlerProfileId: number | null = 2): TrpcContext {
  return { user: role ? { id: 7, role, handlerProfileId } : null, req: { headers }, res: {} } as unknown as TrpcContext;
}
const dialect = new MySqlDialect();
function fakeDb(result: { recent: number | string | null; older: number | string | null } = { recent: "7", older: "180" }) {
  const reads: { table: unknown; fields: Record<string, unknown>; sql: string; params: unknown[] }[] = [];
  const select = vi.fn((fields?: any) => ({
    from: (table: typeof handlers) => {
      const builder = new QueryBuilder().select(fields).from(table);
      const query = {
        where: (predicate: Parameters<typeof builder.where>[0]) => { builder.where(predicate); return query; },
        then: (resolve: (rows: unknown[]) => unknown, reject?: (error: unknown) => unknown) => {
          reads.push({ table, fields, ...dialect.sqlToQuery(builder.getSQL()) });
          return Promise.resolve(table === handlers ? roster : [result]).then(resolve, reject);
        },
      };
      return query;
    },
  }));
  const db = { select };
  mocks.db.mockResolvedValue(db);
  return { db, reads };
}
beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers(); vi.setSystemTime(now); });
afterEach(() => vi.useRealTimers());
describe("Authenticated intake.cohortCounts SQL-only card counts", () => {
  it.each([
    ["personal", context(), { handlerId: 3, handlerName: "MJ Badua" }],
    ["native admin", context("admin"), {}],
    ["admin exact handler", context("admin"), { handlerId: 2 }],
    ["admin team", context("admin"), { team: "Processors" }],
    ["admin preview", context("admin", { "x-impersonate-handler-id": "2" }), { handlerId: 3 }],
  ] as const)("reuses exact list ownership and age predicates for %s in only two SELECTs", async (_label, ctx, input) => {
    const { db, reads } = fakeDb();
    expect(await intakeRouter.createCaller(ctx).cohortCounts(input)).toEqual({ recent: 7, older: 180 });
    expect(db.select).toHaveBeenCalledTimes(2);
    expect(reads.map(r => r.table)).toEqual([handlers, intakeRecords]);
    const aggregate = reads[1];
    expect(Object.keys(aggregate.fields)).toEqual(["recent", "older"]);
    expect(aggregate.sql).toContain("COALESCE(SUM(CASE WHEN");
    const recent = dialect.sqlToQuery(and(eq(intakeRecords.status, "open"), intakeAgeWhere("recent", now))!);
    const older = dialect.sqlToQuery(intakeAgeWhere("older", now)!);
    expect(aggregate.sql).toContain(recent.sql);
    expect(aggregate.sql).toContain(older.sql);
    expect(aggregate.params.slice(0, 4)).toEqual(["open", cutoff, now, cutoff]);
    const access = resolveIntakeAccess(ctx, input, roster);
    if (access.where) {
      const ownership = dialect.sqlToQuery(access.where);
      expect(aggregate.sql).toContain(`where ${ownership.sql}`);
      expect(aggregate.params.slice(4)).toEqual(ownership.params);
    } else expect(aggregate.sql).not.toContain(" where ");
    expect(aggregate.sql).not.toMatch(/\blimit\b|\boffset\b|\bjoin\b|call_history|callback_logs|\bnotes\b|\bmessage\b/i);
    expect(mocks.evidence).not.toHaveBeenCalled();
  });
  it.each([{ recent: null, older: null }, { recent: "0", older: "0" }])("normalizes genuine empty aggregate %j to numeric zero", async value => {
    fakeDb(value);
    expect(await intakeRouter.createCaller(context()).cohortCounts({})).toEqual({ recent: 0, older: 0 });
    expect(mocks.evidence).not.toHaveBeenCalled();
  });
  it("requires authentication and rejects forged preview contexts before source reads", async () => {
    await expect(intakeRouter.createCaller(context(null)).cohortCounts({})).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    for (const ctx of [context("user", { "x-impersonate-handler-id": "2" }), context("admin", { "x-impersonate-handler-id": "1" }), context("admin", { "x-impersonate-handler-id": "02" }), context("admin", { "x-impersonate-handler-id": ["2"] })])
      await expect(intakeRouter.createCaller(ctx).cohortCounts({})).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it.each([{ handlerId: 1 }, { handlerName: "Mary" }, { handlerName: "Jayla Bernard" }, { team: "all" }, { team: "Processors" }])("rejects private scope expansion %j without aggregate or evidence reads", async input => {
    const { reads } = fakeDb();
    for (const ctx of [context(), context("admin", { "x-impersonate-handler-id": "2" })])
      await expect(intakeRouter.createCaller(ctx).cohortCounts(input)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(reads.every(r => r.table === handlers)).toBe(true);
    expect(mocks.evidence).not.toHaveBeenCalled();
  });
  it.each([{ status: "closed" }, { age: "all" }, { search: "something" }, { limit: 1 }])("does not accept table filters that would silently change fixed card cohorts %j", async input => {
    await expect(intakeRouter.createCaller(context()).cohortCounts(input as never)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it("propagates unavailable/error states instead of fabricating zero", async () => {
    mocks.db.mockResolvedValue(null);
    await expect(intakeRouter.createCaller(context()).cohortCounts({})).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
    mocks.db.mockRejectedValue(new Error("Synthetic read failure"));
    await expect(intakeRouter.createCaller(context()).cohortCounts({})).rejects.toThrow("Synthetic read failure");
  });
});
