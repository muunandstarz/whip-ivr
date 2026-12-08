import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MySqlDialect, QueryBuilder } from "drizzle-orm/mysql-core";
import {
  callHistory,
  callbackLogs,
  handlers,
  intakeRecords,
} from "../drizzle/schema";
import type {
  ClaimsDeskFocusSelection,
  ClaimsDeskScope,
  ClaimsDeskSnapshotInput,
} from "../shared/claimsDeskMetrics";
import type { TrpcContext } from "./_core/context";
import {
  deriveClaimsDeskFocus,
  deriveClaimsDeskSnapshot,
  getClaimsDeskFocus,
  normalizeClaimsDeskEvidence,
  resolveClaimsDeskScope,
  type ClaimsDeskEvidence,
  type MetricCall,
  type MetricIntake,
} from "./claimsDeskMetrics";
import { getDb } from "./db";
import {
  claimsDeskFocusInputSchema,
  claimsDeskRouter,
  claimsDeskSnapshotInputSchema,
} from "./routers/claimsDesk";

vi.mock("./db", () => ({ getDb: vi.fn() }));

const now = new Date("2026-12-08T18:00:00Z"); // Tuesday 13:00 Eastern
const roster = [
  { id: 1, name: "Mary Joy Badua", aircallUserId: 11, active: true },
  { id: 2, name: "Carlito Legarde Jr", aircallUserId: 22, active: true },
];
const all: ClaimsDeskScope = {
  kind: "all",
  handlerId: null,
  handlerName: null,
  sourceHandlerIds: [],
};
const scopeFor = (id: number) =>
  resolveClaimsDeskScope(
    { role: "user", handlerProfileId: id },
    undefined,
    undefined,
    roster
  );
const call = (
  id: number,
  date: string,
  handlerId: number | null = 1,
  extra: Partial<MetricCall> = {}
): MetricCall => ({
  id,
  aircallCallId: String(id),
  direction: "inbound",
  status: "missed",
  startedAt: new Date(date),
  endedAt: new Date(date),
  handlerId,
  agentId: handlerId === null ? null : roster[handlerId - 1].aircallUserId,
  agentName: handlerId === null ? null : roster[handlerId - 1].name,
  intakeRecordId: null,
  hasVoicemail: false,
  callerName: "Synthetic caller",
  callerPhone: null,
  callerOrg: null,
  callerType: "member",
  callSummary: null,
  callSource: "ring_group",
  ...extra,
});
const intake = (
  id: number,
  date: string,
  handlerId = 1,
  extra: Partial<MetricIntake> = {}
): MetricIntake => ({
  id,
  aircallCallId: String(id),
  createdAt: new Date(date),
  handlerId,
  handlerName: roster[handlerId - 1].name,
  status: "open",
  source: "voicemail",
  routingMethod: "manual",
  labels: "[]",
  callbackAt: null,
  hasLocalNote: false,
  callerName: "Synthetic caller",
  callerPhone: null,
  callerOrg: null,
  callerType: "member",
  message: null,
  ...extra,
});
const evidence = (
  extra: Partial<ClaimsDeskEvidence> = {}
): ClaimsDeskEvidence => ({
  handlers: roster,
  calls: [],
  intakes: [],
  callbacks: [],
  ...extra,
});
const fixture = evidence({
  intakes: [
    intake(1, "2026-11-10T14:00:00Z"), // old backlog must ignore receipt/month filters
    intake(2, "2026-12-08T14:00:00Z"), // exactly 240 business minutes
    intake(3, "2026-12-08T14:01:00Z"), // 239
    intake(4, "2026-12-08T15:00:00Z", 2), // 180
    intake(5, "2026-12-08T15:01:00Z", 2), // 179
    intake(6, "2026-12-07T21:00:00Z", 2), // overnight SLA: 360, not elapsed time
    intake(7, "2026-12-08T14:01:00Z", 1, { status: "closed" }),
    intake(8, "2026-12-08T14:01:00Z", 1, {
      callbackAt: new Date("2026-12-08T17:00:00Z"),
    }),
    intake(9, "2026-12-08T14:01:00Z", 1, { source: "live_call" }), // no callback required
    intake(10, "2026-12-09T14:01:00Z"), // future
    // Current exact name beats stale ID: callback belongs to 2; call credit belongs to 1.
    intake(101, "2026-12-08T17:00:00Z", 1, { handlerName: "Carlito Legarde" }),
    intake(1001, "2026-12-08T17:00:00Z", 1, { aircallCallId: "101" }), // duplicate intake
    intake(103, "2026-12-07T23:30:00Z", 2, { status: "closed" }),
    intake(104, "2026-12-07T23:45:00Z", 1, {
      callbackAt: new Date("2026-12-08T15:00:00Z"),
    }),
    intake(112, "2026-12-08T13:00:00Z", 1),
    intake(114, "2026-12-08T13:00:00Z", 2),
    intake(115, "2026-12-08T13:00:00Z", 1),
  ],
  calls: [
    call(101, "2026-12-07T23:00:00Z", 1), // weekday exactly 18:00, receipt owns SLA
    call(1001, "2026-12-07T23:00:00Z", 1, { aircallCallId: "101" }), // duplicate call
    call(102, "2026-12-08T13:59:00Z", 2), // unmatched, return state unknown
    call(103, "2026-12-07T23:30:00Z", 1), // reassigned closed intake: never unknown-return
    call(104, "2026-12-07T23:45:00Z", 2), // returned linked intake
    call(105, "2026-12-08T13:00:00Z", 1, { status: "answered" }),
    call(106, "2026-12-08T13:10:00Z", 1, { direction: "outbound" }),
    call(107, "2026-12-08T14:00:00Z", 1), // exactly 09:00 is inside hours
    call(108, "2026-12-06T23:00:00Z", 1), // older than 24 elapsed hours
    call(109, "2026-12-08T23:00:00Z", 1), // future
    call(110, "2026-12-08T12:40:00Z", 1, { status: "unknown" }),
    call(111, "2026-12-08T12:41:00Z", 1, { status: "" }),
    call(112, "2026-12-08T13:00:00Z", 1, { status: "voicemail" }),
    call(113, "2026-12-08T13:30:00Z", null, { status: "abandoned" }),
    call(114, "2026-12-08T13:00:00Z", 2), // detailed phone attempt proves returned
    call(115, "2026-12-08T13:00:00Z", 1), // recorded email now proves returned
  ],
  callbacks: [
    {
      id: 1,
      intakeId: 114,
      calledAt: new Date("2026-12-08T15:00:00Z"),
      disposition: "no_answer",
      handlerName: roster[1].name,
    },
    {
      id: 2,
      intakeId: 115,
      calledAt: new Date("2026-12-08T15:00:00Z"),
      disposition: "emailed",
      handlerName: roster[0].name,
    },
  ],
});
const selections = [
  ["focus_overdue", "overdue"],
  ["focus_due_soon", "dueSoon"],
  ["focus_outside_hours", "outsideHoursMissed"],
] as const;
const conflicts: ClaimsDeskSnapshotInput = {
  period: "month",
  month: "2027-01",
  year: 2027,
  day: "2027-01-01",
  week: "2027-01-04",
  receivedWithinHours: 1,
  receivedAgeBucket: "48h_plus",
  hour: 10,
  dayOfWeek: 1,
  callStatus: "answered",
  timeWindow: "business_hours",
  assignment: "automatic",
  waitBucket: "120s_plus",
  sort: "newest",
  limit: 100,
};
function rows(
  selection: ClaimsDeskFocusSelection,
  scope = all,
  extra: ClaimsDeskSnapshotInput = {}
) {
  return deriveClaimsDeskSnapshot(
    fixture,
    { selection, limit: 100, ...extra },
    now,
    scope
  ).records;
}

describe("Canonical current focus membership", () => {
  it("uses exact 179/180/239/240 business-minute thresholds and recorded return evidence", () => {
    const result = deriveClaimsDeskFocus(fixture, now, all);
    expect(result).toEqual({
      now,
      scope: all,
      overdue: 5,
      dueSoon: 2,
      outsideHoursMissed: 4,
      dueSoonBusinessMinutes: 60,
      outsideHoursWindowHours: 24,
    });
    expect(
      rows("focus_due_soon").rows.map(r => [
        r.intakeId,
        r.waitingBusinessMinutes,
      ])
    ).toEqual([
      [3, 239],
      [4, 180],
    ]);
    expect(rows("focus_overdue").rows.map(r => r.intakeId)).toEqual([
      1, 6, 101, 112, 2,
    ]);
    const n = normalizeClaimsDeskEvidence(fixture, now);
    expect(n.duplicateCallsCollapsed).toBe(1);
    expect(n.duplicateIntakesCollapsed).toBe(1);
  });
  it("includes before-9, weekday after-18 and unmatched known-unanswered inbound evidence only", () => {
    const selected = rows("focus_outside_hours");
    expect(selected.rows.map(r => r.aircallCallId)).toEqual([
      "101",
      "112",
      "113",
      "102",
    ]);
    expect(selected.total).toBe(4);
    expect(selected.rows.find(r => r.aircallCallId === "102")).toMatchObject({
      intakeId: null,
      slaState: "not_applicable",
      callbackAt: null,
    });
    expect(selected.rows.some(r => r.aircallCallId === "115")).toBe(false);
    expect(normalizeClaimsDeskEvidence(fixture, now).records.find(r => r.aircallCallId === "115")?.callbackAt)
      .toEqual(new Date("2026-12-08T15:00:00Z"));
  });
  it.each([all, scopeFor(1), scopeFor(2)])(
    "focus count equals exact record total despite conflicting Home filters for scope %o",
    scope => {
      const focus = deriveClaimsDeskFocus(fixture, now, scope);
      for (const [selection, field] of selections) {
        const unfiltered = rows(selection, scope);
        const filtered = rows(selection, scope, conflicts);
        expect(filtered.total).toBe(focus[field]);
        expect(filtered.rows.map(r => r.key)).toEqual(
          unfiltered.rows.map(r => r.key)
        );
        expect(filtered.day).toBeNull();
        expect(filtered.week).toBeNull();
        expect(filtered.rows.map(r => r.receivedAt.getTime())).toEqual(
          [...filtered.rows.map(r => r.receivedAt.getTime())].sort(
            (a, b) => a - b
          )
        );
      }
    }
  );
  it("scopes callbacks by current assignment but outside-hours evidence and public row identity by call attribution", () => {
    expect(
      rows("focus_overdue", scopeFor(1)).rows.map(r => r.intakeId)
    ).not.toContain(101);
    const reassigned = rows("focus_overdue", scopeFor(2)).rows.find(
      r => r.intakeId === 101
    )!;
    expect(reassigned).toMatchObject({
      handlerId: 2,
      handlerName: "Carlito Legarde Jr",
      sourceHandlerIds: [2],
    });
    const outside = rows("focus_outside_hours", scopeFor(1)).rows.find(
      r => r.intakeId === 101
    )!;
    expect(outside).toMatchObject({
      handlerId: 1,
      handlerName: "Mary Joy Badua",
      sourceHandlerIds: [1],
    });
    expect(
      rows("focus_outside_hours", scopeFor(2)).rows.map(r => r.intakeId)
    ).not.toContain(101);
    expect(
      rows("focus_outside_hours", scopeFor(1)).rows.every(
        r => r.handlerId === 1
      )
    ).toBe(true);
    expect(
      rows("focus_outside_hours", scopeFor(2)).rows.every(
        r => r.handlerId === 2
      )
    ).toBe(true);
  });
  it.each(["closed", "returned"])(
    "does not turn a second retained call linked to a %s intake into unknown-return evidence",
    state => {
      const e = evidence({
        calls: [
          call(1, "2026-12-07T23:00:00Z", 1, { intakeRecordId: 1 }),
          call(2, "2026-12-08T13:00:00Z", 1, { intakeRecordId: 1 }),
        ],
        intakes: [
          intake(
            1,
            "2026-12-07T23:00:00Z",
            2,
            state === "closed"
              ? { status: "closed" }
              : { callbackAt: new Date("2026-12-08T15:00:00Z") }
          ),
        ],
      });
      const focus = deriveClaimsDeskFocus(e, now, scopeFor(1));
      expect(focus.outsideHoursMissed).toBe(0);
      expect(
        deriveClaimsDeskSnapshot(
          e,
          { selection: "focus_outside_hours" },
          now,
          scopeFor(1)
        ).records.total
      ).toBe(0);
      expect(
        rows("focus_outside_hours").rows.every(
          r => !("outsideHoursReturnEligible" in r)
        )
      ).toBe(true);
    }
  );
  it("includes weekend and exact 24-hour lower bound but excludes older, future and missing status evidence", () => {
    const clock = new Date("2026-12-07T13:00:00Z"); // Monday 08:00 ET
    const e = evidence({
      calls: [
        call(1, "2026-12-06T13:00:00Z"), // Sunday, exactly 24h
        call(2, "2026-12-06T12:59:59.999Z"),
        call(3, "2026-12-07T13:00:00Z"), // exactly now
        call(4, "2026-12-07T13:00:00.001Z"),
        call(5, "2026-12-07T12:00:00Z", 1, {
          status: null as unknown as string,
        }),
      ],
    });
    const focus = deriveClaimsDeskFocus(e, clock, all);
    expect(focus.outsideHoursMissed).toBe(2);
    expect(
      deriveClaimsDeskSnapshot(
        e,
        { ...conflicts, selection: "focus_outside_hours" },
        clock,
        all
      ).records.rows.map(r => r.aircallCallId)
    ).toEqual(["1", "3"]);
  });
  it.each([
    [
      "2026-12-08T23:30:00Z",
      "2026-12-08T20:00:00Z",
      "2026-12-09T15:00:00.000Z",
    ], // night freezes at 180
    [
      "2026-12-06T18:00:00Z",
      "2026-12-04T20:00:00Z",
      "2026-12-07T15:00:00.000Z",
    ], // weekend freezes
    [
      "2026-12-25T17:00:00Z",
      "2026-12-25T14:00:00Z",
      "2026-12-25T18:00:00.000Z",
    ], // SLA does not exclude holidays
  ])(
    "last 60 business minutes need not be the next 60 elapsed minutes at %s",
    (clock, received, due) => {
      const e = evidence({ intakes: [intake(1, received)] });
      const t = new Date(clock);
      expect(deriveClaimsDeskFocus(e, t, all)).toMatchObject({
        overdue: 0,
        dueSoon: 1,
      });
      const r = deriveClaimsDeskSnapshot(
        e,
        { selection: "focus_due_soon" },
        t,
        all
      ).records.rows[0];
      expect(r.waitingBusinessMinutes).toBe(180);
      expect(r.callbackDueAt?.toISOString()).toBe(due);
    }
  );
  it("uses normal pagination with bounded limits and always sorts focus oldest first", () => {
    const selected = rows("focus_overdue");
    expect(
      rows("focus_overdue", all, { limit: 1, offset: 1, sort: "newest" })
    ).toMatchObject({
      total: selected.total,
      limit: 1,
      offset: 1,
      rows: [selected.rows[1]],
    });
    expect(rows("focus_overdue", all, { offset: 999 }).rows).toEqual([]);
    expect(rows("focus_overdue", all, { limit: 999 }).limit).toBe(100);
    expect(rows("focus_overdue", all, { limit: 0 }).limit).toBe(1);
    expect(
      claimsDeskSnapshotInputSchema.safeParse({
        selection: "focus_due_soon",
        limit: 101,
      }).success
    ).toBe(false);
    expect(
      claimsDeskSnapshotInputSchema.safeParse({
        selection: "focus_overdue",
        offset: -1,
      }).success
    ).toBe(false);
  });
});

function context(
  role: "admin" | "user",
  handlerProfileId: number | null = null,
  header?: unknown
): TrpcContext {
  return {
    user: {
      id: 1,
      openId: "synthetic-user",
      email: null,
      name: "Synthetic",
      loginMethod: "test",
      role,
      handlerProfileId,
      createdAt: now,
      updatedAt: now,
      lastSignedIn: now,
    },
    req: {
      headers:
        header === undefined ? {} : { "x-impersonate-handler-id": header },
    },
    res: {},
  } as TrpcContext;
}
function readOnlyDb() {
  const whereCalls: { table: unknown; filter: unknown }[] = [];
  const statements: { table: unknown; sql: string; params: unknown[] }[] = [];
  const rowsFor = (table: unknown) =>
    table === handlers
      ? fixture.handlers
      : table === intakeRecords
        ? fixture.intakes
        : table === callHistory
          ? fixture.calls
          : table === callbackLogs
            ? fixture.callbacks
            : [];
  const select = vi.fn((fields: Parameters<QueryBuilder["select"]>[0]) => ({
    from: (table: typeof handlers) => {
      const builder = new QueryBuilder().select(fields).from(table);
      const query = {
        getSQL: () => builder.getSQL(),
        where: (filter: Parameters<typeof builder.where>[0]) => {
          whereCalls.push({ table, filter });
          builder.where(filter);
          statements.push({
            table,
            ...new MySqlDialect().sqlToQuery(builder.getSQL()),
          });
          return query;
        },
        then: (
          resolve: (rows: unknown[]) => unknown,
          reject?: (reason: unknown) => unknown
        ) => Promise.resolve(rowsFor(table)).then(resolve, reject),
      };
      return query;
    },
  }));
  const db = {
    select,
    transaction: vi.fn(
      async (
        fn: (tx: { select: typeof select }) => unknown,
        _options: unknown
      ) => fn({ select })
    ),
  };
  vi.mocked(getDb).mockResolvedValue(
    db as unknown as NonNullable<Awaited<ReturnType<typeof getDb>>>
  );
  return { db, whereCalls, statements };
}

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("Protected read-only claimsDesk.focus API", () => {
  it("rejects anonymous requests and strict non-focus filter inputs before any read", async () => {
    const anonymous = claimsDeskRouter.createCaller({
      user: null,
      req: { headers: {} },
      res: {},
    } as TrpcContext);
    await expect(anonymous.focus({})).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    const caller = claimsDeskRouter.createCaller(context("admin"));
    for (const invalid of [
      { handlerId: 1 },
      { period: "today" },
      { receivedWithinHours: 24 },
      { previewHandlerId: 0 },
      { previewHandlerId: 1.5 },
      { previewHandlerId: "1" },
    ]) {
      expect(claimsDeskFocusInputSchema.safeParse(invalid).success).toBe(false);
      await expect(caller.focus(invalid as never)).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    }
    expect(getDb).not.toHaveBeenCalled();
  });
  it.each([
    ["user", 1, undefined, 2],
    ["user", 1, undefined, 1], // a preview flag is never a handler selector
    ["user", 1, "1", 1],
    ["user", 1, "2", 2],
    ["admin", 1, undefined, 1], // linked native admin still means all team
    ["admin", 1, "1", 2],
    ["admin", 2, "1", 1], // header does not match context
    ["admin", null, "1", 1],
    ["admin", 1, "1", null],
    ["admin", 1, "1-forged", 1],
    ["admin", 1, ["1"], 1],
    ["admin", 1, "", undefined],
    ["admin", 1, "0", undefined],
    ["admin", 1, "9007199254740993", undefined],
  ] as const)(
    "rejects forged/mismatched preview role=%s profile=%s header=%s requested=%s",
    async (role, profile, header, requested) => {
      await expect(
        claimsDeskRouter
          .createCaller(context(role, profile, header))
          .focus({ previewHandlerId: requested })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(getDb).not.toHaveBeenCalled();
    }
  );
  it.each([
    ["admin", 1, undefined, null, all],
    ["user", 1, undefined, null, scopeFor(1)],
    ["user", 2, undefined, undefined, scopeFor(2)],
    ["admin", 2, "2", 2, scopeFor(2)],
    ["admin", 1, "1", undefined, scopeFor(1)],
  ] as const)(
    "returns canonical current counts for role=%s profile=%s header=%s",
    async (role, profile, header, requested, scope) => {
      vi.useFakeTimers();
      vi.setSystemTime(now);
      const { db, whereCalls } = readOnlyDb();
      const caller = claimsDeskRouter.createCaller(
        context(role, profile, header)
      );
      const result = await caller.focus({ previewHandlerId: requested });
      expect(result).toEqual(deriveClaimsDeskFocus(fixture, now, scope));
      expect(result).not.toHaveProperty("performance");
      expect(db.transaction).toHaveBeenCalledTimes(1);
      expect(db.transaction.mock.calls[0][1]).toEqual({
        isolationLevel: "repeatable read",
        withConsistentSnapshot: true,
      });
      // The mock exposes only SELECT/transaction: any write or unsupported access fails.
      expect(Object.keys(db)).toEqual(["select", "transaction"]);
      const actualReads = whereCalls.filter(
        c =>
          c.table === intakeRecords ||
          c.table === callHistory ||
          c.table === callbackLogs
      );
      expect(
        actualReads.every(c => scope.kind === "all" || c.filter !== undefined)
      ).toBe(true);
      for (const [selection, field] of selections) {
        const recordResult = await caller.snapshot({
          ...conflicts,
          selection,
          handlerId: role === "admin" && header === undefined ? 2 : undefined,
        });
        expect(recordResult.scope).toEqual(result.scope);
        expect(recordResult.records.total).toBe(result[field]);
      }
    }
  );
  it("native admin has all-team focus regardless of linked profile and selected reporting handler", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    readOnlyDb();
    const caller = claimsDeskRouter.createCaller(context("admin", 1));
    expect((await caller.focus()).scope).toEqual(all);
    expect(
      (await caller.snapshot({ selection: "focus_overdue", handlerId: 2 }))
        .scope
    ).toEqual(all);
    // Legacy reporting selections preserve explicit handler filtering.
    expect(
      (await caller.snapshot({ selection: "overdue", handlerId: 2 })).scope
    ).toEqual(scopeFor(2));
  });
  it("collects linked return/closed evidence for owned calls whose intake was reassigned", async () => {
    const { statements } = readOnlyDb();
    await getClaimsDeskFocus(
      {},
      { role: "user", handlerProfileId: 1 },
      undefined,
      now
    );
    const intakeRead = statements.find(
      s => s.table === intakeRecords && s.sql.includes("`callbackAt`")
    )!;
    expect(intakeRead.sql).toContain(
      "`intake_records`.`id` in (select `intakeRecordId` from `call_history`"
    );
    expect(intakeRead.sql).toContain(
      "`intake_records`.`aircallCallId` in (select `aircallCallId` from `call_history`"
    );
    expect(intakeRead.params).toContain("Mary Joy Badua");
    expect(intakeRead.params).toContain(11);
    expect(intakeRead.params).not.toContain("Carlito Legarde Jr");
    const callbackRead = statements.find(s => s.table === callbackLogs)!;
    expect(callbackRead.sql).toContain(
      "`callback_logs`.`intakeId` in (select `id` from `intake_records`"
    );
    expect(callbackRead.sql).toContain("`call_history`.`handlerId`");
    expect(callbackRead.params).toContain("Mary Joy Badua");
    expect(statements.every(s => /^select /i.test(s.sql))).toBe(true);
  });
  it("missing linked handler or unknown roster profile is forbidden before collecting evidence", async () => {
    const { db } = readOnlyDb();
    await expect(
      claimsDeskRouter.createCaller(context("user")).focus()
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      claimsDeskRouter
        .createCaller(context("admin", 99, "99"))
        .focus({ previewHandlerId: 99 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.transaction).not.toHaveBeenCalled();
  });
  it("focus selection cannot bypass ordinary-handler scope or malformed preview context", async () => {
    readOnlyDb();
    await expect(
      claimsDeskRouter
        .createCaller(context("user", 1))
        .snapshot({ selection: "focus_outside_hours", handlerId: 2 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      claimsDeskRouter
        .createCaller(context("admin", 2, "1"))
        .snapshot({ selection: "focus_overdue" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      claimsDeskRouter
        .createCaller(context("admin", 1, "1"))
        .snapshot({ selection: "focus_overdue", handlerId: 2 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("surfaces unavailable storage without pretending current counts are zero", async () => {
    vi.mocked(getDb).mockResolvedValue(null);
    await expect(
      getClaimsDeskFocus(
        {},
        { role: "user", handlerProfileId: 1 },
        undefined,
        now
      )
    ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });
});
