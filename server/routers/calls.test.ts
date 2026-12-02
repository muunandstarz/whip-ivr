import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "../_core/context";
const mocks = vi.hoisted(() => ({
  history: vi.fn(),
  analytics: vi.fn(),
  full: vi.fn(),
  caller: vi.fn(),
  extension: vi.fn(),
  missed: vi.fn(),
  dashboard: vi.fn(),
  records: vi.fn(),
  db: vi.fn(),
  evidence: vi.fn(),
}));
vi.mock("../db", () => ({
  getCallHistory: mocks.history,
  getCallHistoryAnalytics: mocks.analytics,
  getFullCallAnalytics: mocks.full,
  getCallerHistory: mocks.caller,
  getExtensionCalls: mocks.extension,
  getMissedCallBreakdown: mocks.missed,
  getDb: mocks.db,
}));
vi.mock("../callPerformance", async importOriginal => ({
  ...(await importOriginal<typeof import("../callPerformance")>()),
  getCallPerformanceDashboard: mocks.dashboard,
  getCallPerformanceRecords: mocks.records,
}));
vi.mock("../claimsDeskMetrics", async importOriginal => ({
  ...(await importOriginal<typeof import("../claimsDeskMetrics")>()),
  collectClaimsDeskEvidence: mocks.evidence,
}));
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { callHistory, handlers, intakeRecords } from "../../drizzle/schema";
import { callsRouter } from "./calls";
function caller(
  role: "admin" | "user" | null,
  headers: Record<string, unknown> = {}
) {
  return callsRouter.createCaller({
    user: role ? { id: 7, role, handlerProfileId: 2 } : null,
    req: { headers },
    res: {},
  } as unknown as TrpcContext);
}
beforeEach(() => vi.clearAllMocks());
describe("Call Performance legacy API security", () => {
  const reads = (c: ReturnType<typeof caller>) => [
    () => c.analytics(),
    () => c.fullAnalytics(),
    () => c.performanceDashboard({ period: "today" }),
    () => c.performanceRecords({ period: "q1", year: 2026 }),

    () => c.missedBreakdown({ yearMonth: "2026-12" }),
  ];
  it("requires authentication before every native legacy read", async () => {
    for (const read of [
      ...reads(caller(null)),
      () => caller(null).list({}),
      () => caller(null).callerHistory({ phone: "synthetic" }),
      () => caller(null).extensionCalls({}),
    ])
      await expect(read()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    for (const mock of Object.values(mocks))
      expect(mock).not.toHaveBeenCalled();
  });
  it.each([undefined, "2", "", "bogus", ["2"]])(
    "denies native handlers and all preview header shapes (%s) before source access",
    async header => {
      for (const c of [
        caller("user"),
        caller("admin", { "x-impersonate-handler-id": header }),
      ])
        for (const read of reads(c))
          await expect(read()).rejects.toMatchObject({ code: "FORBIDDEN" });
      for (const mock of Object.values(mocks))
        expect(mock).not.toHaveBeenCalled();
    }
  );
  it("allows native leadership to retain all periods and exact scoped cohorts", async () => {
    const c = caller("admin");
    await c.performanceDashboard({ period: "h2", year: 2026 });
    expect(mocks.dashboard).toHaveBeenCalledWith(
      "h2",
      undefined,
      expect.any(Date),
      2026
    );
    await c.performanceRecords({
      period: "month",
      month: "2026-12",
      team: "Processors",
      handler: "MJ Badua",
      selection: "answered",
    });
    expect(mocks.records).toHaveBeenCalledWith(
      expect.objectContaining({
        team: "Processors",
        handler: "MJ Badua",
        selection: "answered",
        offset: 0,
        limit: 5,
      })
    );
  });
  it("rejects invalid period, handler and paging instead of returning a substitute cohort", async () => {
    const c = caller("admin");
    await expect(
      c.performanceRecords({ period: "q1", year: 2026.1 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      c.performanceRecords({ period: "month", handler: "not a handler" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      c.performanceRecords({ period: "today", offset: -1 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.records).not.toHaveBeenCalled();
  });
  it("propagates source failures rather than fake empty success", async () => {
    mocks.records.mockRejectedValueOnce(new Error("Source unavailable"));
    await expect(
      caller("admin").performanceRecords({ period: "today" })
    ).rejects.toThrow("Source unavailable");
  });
});

function privateDb() {
  const roster = [
    { id: 1, name: "Daryl Ochate", aircallUserId: 10, active: true },
    { id: 2, name: "Mary Joy Badua", aircallUserId: 20, active: true },
  ];
  const ownCall = {
    id: 202,
    aircallCallId: "202",
    direction: "inbound",
    status: "answered",
    startedAt: new Date("2026-12-02T15:00:00Z"),
    endedAt: new Date("2026-12-02T15:01:00Z"),
    handlerId: null,
    agentId: 20,
    agentName: "MJ Badua",
    intakeRecordId: 102,
    hasVoicemail: false,
    callerName: "Synthetic caller",
    callerPhone: "synthetic-phone",
    callerOrg: null,
    callerType: "member",
    callSummary: "Own call",
    callSource: "ring_group",
    durationSeconds: 60,
  };
  const ownIntake = {
    id: 102,
    aircallCallId: "202",
    createdAt: ownCall.startedAt,
    handlerId: 2,
    handlerName: "Mary Joy Badua",
    status: "open",
    source: "voicemail",
    routingMethod: "manual",
    labels: "[]",
    callbackAt: null,
    hasLocalNote: true,
    callerName: "Synthetic caller",
    callerPhone: "synthetic-phone",
    callerOrg: null,
    callerType: "member",
    message: "Own intake",
    rawTranscript: "Synthetic preserved transcript",
    aircallRecordingUrl: "https://example.test/own",
  };
  mocks.evidence.mockResolvedValue({
    handlers: roster,
    calls: [ownCall],
    intakes: [ownIntake],
    callbacks: [],
  });
  const conditions: { table: unknown; sql: string; params: unknown[] }[] = [];
  const select = vi.fn(() => ({
    from: (table: unknown) => {
      const rows =
        table === handlers
          ? roster
          : table === callHistory
            ? [ownCall]
            : table === intakeRecords
              ? [ownIntake]
              : [];
      const query = {
        where: (filter: any) => {
          const compiled = new MySqlDialect().sqlToQuery(filter);
          conditions.push({ table, ...compiled });
          return query;
        },
        orderBy: () => query,
        limit: () => query,
        then: (resolve: any, reject: any) =>
          Promise.resolve(rows).then(resolve, reject),
      };
      return query;
    },
  }));
  mocks.db.mockResolvedValue({ select });
  return { ownCall, ownIntake, conditions, select };
}
describe("Authorized legacy handler history compatibility", () => {
  it.each(["user", "preview"])(
    "retains private %s list/caller history/recordings/transcripts and extension calls with canonical ownership",
    async mode => {
      const { conditions, ownCall, ownIntake } = privateDb();
      const c =
        mode === "preview"
          ? caller("admin", { "x-impersonate-handler-id": "2" })
          : caller("user");
      expect(
        (await c.list({ agentName: "MJ Badua" })).calls.map(row => row.id)
      ).toEqual([202]);
      const history = await c.callerHistory({ phone: "synthetic-phone" });
      expect(history.calls).toEqual([ownCall]);
      expect(history.intakeRecords).toEqual([ownIntake]);
      expect(history.profile).toBeNull();
      expect(
        (
          await c.extensionCalls({
            handlerId: 2,
            view: "answered",
            dateFrom: new Date("2026-12-02T00:00:00Z"),
          })
        ).calls.map(row => row.id)
      ).toEqual([202]);
      const privateCalls = conditions.filter(row => row.table === callHistory);
      expect(privateCalls.length).toBe(3);
      expect(
        privateCalls.every(
          row =>
            row.sql.includes("`call_history`.`id` in (?)") &&
            row.params.includes(202)
        )
      ).toBe(true);
      expect(
        conditions.find(row => row.table === intakeRecords)?.params
      ).toEqual([102, "synthetic-phone"]);
      expect(mocks.history).not.toHaveBeenCalled();
      expect(mocks.caller).not.toHaveBeenCalled();
      expect(mocks.extension).not.toHaveBeenCalled();
    }
  );
  it("rejects another handler filter or an unauthorized caller rather than broadening source reads", async () => {
    const { conditions } = privateDb();
    const c = caller("user");
    await expect(c.list({ agentName: "Daryl Ochate" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      c.callerHistory({ phone: "someone-else" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(c.extensionCalls({ handlerId: 1 })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(conditions).toHaveLength(0);
  });
  it.each([undefined, "", "bogus", ["2"]])(
    "rejects malformed preview header (%s) before any private history read",
    async header => {
      const c = caller("admin", { "x-impersonate-handler-id": header });
      await expect(c.list({})).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        c.callerHistory({ phone: "synthetic-phone" })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(c.extensionCalls({})).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      expect(mocks.db).not.toHaveBeenCalled();
    }
  );
});
