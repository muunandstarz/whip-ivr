import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MySqlDialect, QueryBuilder } from "drizzle-orm/mysql-core";
import { callHistory, callbackLogs, handlers, intakeRecords } from "../drizzle/schema";
import type { ClaimsDeskScope } from "../shared/claimsDeskMetrics";
import type { TrpcContext } from "./_core/context";
import {
  deriveClaimsDeskCallbackQueue,
  deriveClaimsDeskIntakeToReturnCount,
  deriveClaimsDeskSnapshot,
  resolveClaimsDeskScope,
  type ClaimsDeskEvidence,
  type MetricIntake,
} from "./claimsDeskMetrics";
import { getDb } from "./db";
import { deriveClaimsDeskPerformance } from "./claimsDeskPerformance";
import { claimsDeskRouter } from "./routers/claimsDesk";
vi.mock("./db", () => ({ getDb: vi.fn() }));
vi.mock("./claimsDeskPerformance", async original => ({
  ...(await original<typeof import("./claimsDeskPerformance")>()),
  deriveClaimsDeskPerformance: vi.fn(),
}));
const now = new Date("2026-12-08T18:00:00Z");
const roster = [
  { id: 1, name: "Mary Joy Badua", aircallUserId: 11, active: true },
  { id: 2, name: "Carlito Legarde Jr", aircallUserId: 22, active: true },
  { id: 3, name: "MJ Badua", aircallUserId: 33, active: false },
  { id: 4, name: "D'emily", aircallUserId: 44, active: true },
  { id: 5, name: "Demily Flores", aircallUserId: 44, active: true },
];
const all: ClaimsDeskScope = { kind: "all", handlerId: null, handlerName: null, sourceHandlerIds: [] };
const scopeFor = (id: number) => resolveClaimsDeskScope({ role: "user", handlerProfileId: id }, undefined, undefined, roster);
function intake(id: number, extra: Partial<MetricIntake> = {}): MetricIntake {
  return { id, aircallCallId: String(id), createdAt: new Date("2026-12-08T14:00:00Z"), handlerId: 1, handlerName: "Mary Joy Badua", status: "open", source: "voicemail", routingMethod: "manual", labels: "[]", callbackAt: null, hasLocalNote: false, callerName: null, callerPhone: null, callerOrg: null, callerType: null, message: null, ...extra };
}
const source = (intakes: MetricIntake[]): ClaimsDeskEvidence => ({ handlers: roster, calls: [], intakes, callbacks: [] });
const fixture: ClaimsDeskEvidence = {
  ...source([
    intake(1, { createdAt: new Date("2010-01-04T14:00:00Z") }),
    intake(2, { source: "manual", routingMethod: "manual" }), // not callback-required, still intake to return
    intake(3, { source: "ivr", labels: "[]" }),
    intake(4, { status: "closed" }),
    intake(5, { callbackAt: new Date("2026-12-08T16:00:00Z") }),
    intake(6, { createdAt: new Date(now.getTime() + 1) }),
    intake(7, { createdAt: now }),
    intake(8, { handlerId: 1, handlerName: "Carlito Legarde" }), // current exact name wins stale ID
    intake(9, { handlerId: 3, handlerName: "MJ Badua" }),
    intake(10, { callbackAt: new Date("2026-12-08T16:00:00Z") }),
    intake(11),
    intake(12, { status: "escalated" }),
    intake(13, { handlerId: 4, handlerName: "D'emily" }),
    intake(14, { handlerId: 5, handlerName: "Demily Flores" }),
    intake(15, { aircallCallId: "1" }), // duplicate retained intake collapses
    intake(16, { handlerId: null, handlerName: null }),
  ]),
  callbacks: [
    { id: 1, intakeId: 10, disposition: "unknown", calledAt: new Date("2026-12-08T16:00:00Z"), handlerName: null }, // detailed log blocks legacy fallback
    { id: 2, intakeId: 11, disposition: "emailed", calledAt: new Date("2026-12-08T16:00:00Z"), handlerName: null },
  ],
};
function context(role: "admin" | "user" = "admin", handlerProfileId: number | null = null, header?: unknown): TrpcContext {
  return { user: { id: 7, role, handlerProfileId }, req: { headers: header === undefined ? {} : { "x-impersonate-handler-id": header } }, res: {} } as unknown as TrpcContext;
}
function readOnlyDb(evidence = fixture) {
  const reads: { table: unknown; sql: string; params: unknown[] }[] = [];
  const select = vi.fn((fields: Parameters<QueryBuilder["select"]>[0]) => ({
    from: (table: typeof handlers) => {
      const builder = new QueryBuilder().select(fields).from(table);
      const query = {
        getSQL: () => builder.getSQL(),
        where: (filter: Parameters<typeof builder.where>[0]) => { builder.where(filter); return query; },
        then: (resolve: (rows: unknown[]) => unknown, reject?: (error: unknown) => unknown) => {
          reads.push({ table, ...new MySqlDialect().sqlToQuery(builder.getSQL()) });
          const rows = table === handlers ? evidence.handlers : table === intakeRecords ? evidence.intakes : table === callHistory ? evidence.calls : table === callbackLogs ? evidence.callbacks : [];
          return Promise.resolve(rows).then(resolve, reject);
        },
      };
      return query;
    },
  }));
  const db = { select, transaction: vi.fn(async (fn: (tx: { select: typeof select }) => unknown, _options: unknown) => fn({ select })) };
  vi.mocked(getDb).mockResolvedValue(db as unknown as NonNullable<Awaited<ReturnType<typeof getDb>>>);
  return { db, reads };
}
beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers(); vi.setSystemTime(now); });
afterEach(() => vi.useRealTimers());
describe("Narrow canonical intake-to-return count", () => {
  it.each([
    ["manual non-callback", intake(1, { source: "manual" }), 1],
    ["non-callback IVR", intake(1, { source: "ivr" }), 1],
    ["closed without return", intake(1, { status: "closed" }), 0],
    ["legacy returned", intake(1, { callbackAt: new Date("2026-12-08T16:00:00Z") }), 0],
    ["future receipt", intake(1, { createdAt: new Date(now.getTime() + 1) }), 0],
    ["receipt exactly now", intake(1, { createdAt: now }), 1],
    ["ancient retained backlog", intake(1, { createdAt: new Date("2010-01-04T14:00:00Z") }), 1],
    ["escalated", intake(1, { status: "escalated" }), 1],
  ] as const)("matches full snapshot for %s", (_label, row, expected) => {
    const evidence = source([row]);
    expect(deriveClaimsDeskIntakeToReturnCount(evidence, now, all).intakeToReturn).toBe(expected);
    expect(deriveClaimsDeskSnapshot(evidence, {}, now, all).intakeToReturn).toBe(expected);
  });
  it.each([[all, 11], [scopeFor(1), 7], [scopeFor(2), 1], [scopeFor(3), 7], [scopeFor(4), 1], [scopeFor(5), 1]] as const)("matches snapshot exactly across all/private/alias and distinct shared-agent scopes %j", (scope, expected) => {
    const narrow = deriveClaimsDeskIntakeToReturnCount(fixture, now, scope);
    expect(narrow).toEqual({ now, scope, intakeToReturn: expected });
    expect(narrow.intakeToReturn).toBe(deriveClaimsDeskSnapshot(fixture, {}, now, scope).intakeToReturn);
  });
  it("does not substitute callbackQueue.totalOpen and does not build performance", () => {
    const previous = deriveClaimsDeskSnapshot(fixture, {}, now, all);
    expect(deriveClaimsDeskPerformance).toHaveBeenCalledTimes(1);
    vi.mocked(deriveClaimsDeskPerformance).mockClear();
    const narrow = deriveClaimsDeskIntakeToReturnCount(fixture, now, all);
    expect(narrow.intakeToReturn).toBe(previous.intakeToReturn);
    expect(deriveClaimsDeskPerformance).not.toHaveBeenCalled();
    expect(narrow.intakeToReturn).toBeGreaterThan(deriveClaimsDeskCallbackQueue(fixture, now, all).totalOpen);
    expect(Object.keys(narrow)).toEqual(["now", "scope", "intakeToReturn"]);
  });
  it.each(["reached", "no_answer", "left_voicemail", "wrong_number", "busy", "emailed", "sent_sms"])("retains complete %s historical return evidence", disposition => {
    const evidence = source([intake(1, { createdAt: new Date("2010-01-04T14:00:00Z") })]);
    evidence.callbacks = [{ id: 1, intakeId: 1, disposition, calledAt: new Date("2010-01-04T15:00:00Z"), handlerName: null }];
    expect(deriveClaimsDeskIntakeToReturnCount(evidence, now, all).intakeToReturn).toBe(0);
    expect(deriveClaimsDeskSnapshot(evidence, {}, now, all).intakeToReturn).toBe(0);
  });
  it.each([
    ["admin", null, undefined, {}, all],
    ["admin", null, undefined, { handlerId: 2 }, scopeFor(2)],
    ["user", 1, undefined, {}, scopeFor(1)],
    ["user", 3, undefined, { handlerId: 1 }, scopeFor(3)],
    ["admin", 2, "2", { handlerId: 2 }, scopeFor(2)],
  ] as const)("authorizes scope and keeps fixed five SELECTs without charts %s/%s", async (role, profile, header, input, scope) => {
    const { db, reads } = readOnlyDb();
    const result = await claimsDeskRouter.createCaller(context(role, profile, header)).intakeToReturnCount(input);
    expect(result).toEqual(deriveClaimsDeskIntakeToReturnCount(fixture, now, scope));
    expect(deriveClaimsDeskPerformance).not.toHaveBeenCalled();
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(db.transaction.mock.calls[0][1]).toEqual({ isolationLevel: "repeatable read", withConsistentSnapshot: true });
    expect(reads.map(r => r.table)).toEqual([handlers, handlers, intakeRecords, callHistory, callbackLogs]);
    expect(reads.every(r => /^select /i.test(r.sql) && !/\blimit\b|\boffset\b|\bdelete\b|\bupdate\b|\binsert\b/i.test(r.sql))).toBe(true);
    expect(reads.every(r => r.params.every(p => !(p instanceof Date)))).toBe(true);
    if (scope.kind === "handler") expect(reads.find(r => r.table === intakeRecords)?.sql).toContain("`call_history`");
  });
  it("has constant evidence read count with 500 retained intakes and no display cap", async () => {
    const small = readOnlyDb();
    await claimsDeskRouter.createCaller(context()).intakeToReturnCount({});
    const large = readOnlyDb(source(Array.from({ length: 500 }, (_, n) => intake(n + 1))));
    expect((await claimsDeskRouter.createCaller(context()).intakeToReturnCount({})).intakeToReturn).toBe(500);
    expect(large.reads).toHaveLength(small.reads.length);
  });
  it("rejects anonymous and malformed preview contexts before source reads", async () => {
    await expect(claimsDeskRouter.createCaller({ user: null } as TrpcContext).intakeToReturnCount({})).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    for (const ctx of [context("user", 1, "1"), context("admin", 2, "1"), context("admin", 1, "01"), context("admin", 1, ["1"])])
      await expect(claimsDeskRouter.createCaller(ctx).intakeToReturnCount({})).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(getDb).not.toHaveBeenCalled();
  });
  it("rejects scope expansion before evidence and disallows arbitrary reporting filters", async () => {
    const { db } = readOnlyDb();
    await expect(claimsDeskRouter.createCaller(context("user", 1)).intakeToReturnCount({ handlerId: 2 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(claimsDeskRouter.createCaller(context("admin", 1, "1")).intakeToReturnCount({ handlerId: 2 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(claimsDeskRouter.createCaller(context()).intakeToReturnCount({ limit: 1 } as never)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(db.transaction).not.toHaveBeenCalled();
  });
  it("storage failure is an error, never a fabricated zero", async () => {
    vi.mocked(getDb).mockResolvedValue(null);
    await expect(claimsDeskRouter.createCaller(context()).intakeToReturnCount({})).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
    expect(() => deriveClaimsDeskIntakeToReturnCount(fixture, new Date("invalid"), all)).toThrow(RangeError);
  });
});
