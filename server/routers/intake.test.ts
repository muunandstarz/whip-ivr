import { beforeEach, describe, expect, it, vi } from "vitest";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { handlers, intakeRecords, callbackLogs } from "../../drizzle/schema";
import type { TrpcContext } from "../_core/context";
const mocks = vi.hoisted(() => ({
  db: vi.fn(),
  evidence: vi.fn(),
  create: vi.fn(),
  resolve: vi.fn(),
  analytics: vi.fn(),
}));
vi.mock("../db", () => ({
  getDb: mocks.db,
  createIntakeRecord: mocks.create,
  resolveHandlerName: mocks.resolve,
  getIntakeAnalytics: mocks.analytics,
}));
vi.mock("../claimsDeskMetrics", async original => ({
  ...(await original<typeof import("../claimsDeskMetrics")>()),
  collectClaimsDeskEvidence: mocks.evidence,
}));
import {
  currentIntakeOwner,
  intakeAgeWhere,
  intakeOwnershipWhere,
  resolveIntakeAccess,
} from "../intakeAccess";
import { callbacksRouter, handlerActionsRouter, intakeRouter } from "./intake";
const roster = [
  { id: 1, name: "Jayla Bernard", aircallUserId: 1, active: true },
  { id: 2, name: "Mary Joy Badua", aircallUserId: 2, active: true },
  { id: 3, name: "MJ Badua", aircallUserId: 2, active: true },
  { id: 4, name: "D'emily", aircallUserId: 4, active: true },
  { id: 5, name: "Demily Flores", aircallUserId: 4, active: true },
];
function context(
  role: "user" | "admin" | null = "user",
  headers: Record<string, unknown> = {},
  handlerProfileId = 2
): TrpcContext {
  return {
    user: role
      ? { id: 7, role, name: "Synthetic Login", handlerProfileId }
      : null,
    req: { headers },
    res: {},
  } as unknown as TrpcContext;
}
const own = {
  id: 102,
  handlerId: 1,
  handlerName: "MJ Badua",
  status: "open",
  source: "voicemail",
  createdAt: new Date("2026-12-01"),
  callbackAt: null,
  rawTranscript: "SYNTHETIC preserved",
  notes: "SYNTHETIC notes",
};
const dialect = new MySqlDialect();
function fakeDb(options: { roster?: typeof roster; record?: typeof own } = {}) {
  const sourceRoster = options.roster ?? roster;
  const sourceRecord = options.record ?? own;
  const conditions: { table: unknown; sql: string; params: unknown[] }[] = [];
  const updates: any[] = [];
  const inserts: any[] = [];
  const db: any = {
    select(fields?: any) {
      return {
        from(table: unknown) {
          let predicate: any = undefined;
          const query: any = {
            where(filter: any) {
              predicate = filter;
              if (filter)
                conditions.push({ table, ...dialect.sqlToQuery(filter) });
              return query;
            },
            innerJoin() {
              return query;
            },
            orderBy() {
              return query;
            },
            limit() {
              return query;
            },
            offset() {
              return query;
            },
            for() {
              return query;
            },
            then(resolve: any, reject: any) {
              let rows: unknown[] =
                table === handlers
                  ? sourceRoster
                  : fields?.count
                    ? [{ count: 0 }]
                    : [];
              if (table === intakeRecords) {
                const compiled = predicate
                  ? dialect.sqlToQuery(predicate)
                  : null;
                const recordId = compiled?.sql.includes(
                  "`intake_records`.`id` = ?"
                )
                  ? compiled.params[0]
                  : undefined;
                rows = fields?.count
                  ? [{ count: 0 }]
                  : recordId === 102
                    ? [sourceRecord]
                    : [];
              }
              return Promise.resolve(rows).then(resolve, reject);
            },
          };
          return query;
        },
      };
    },
    update(table: unknown) {
      return {
        set(data: any) {
          updates.push({ table, data });
          return {
            where(filter: any) {
              conditions.push({ table, ...dialect.sqlToQuery(filter) });
              return Promise.resolve([{ affectedRows: 1 }]);
            },
          };
        },
      };
    },
    insert(table: unknown) {
      return {
        values(data: any) {
          inserts.push({ table, data });
          return Promise.resolve([{ insertId: 71 }]);
        },
      };
    },
    transaction(fn: any) {
      return fn(db);
    },
  };
  mocks.db.mockResolvedValue(db);
  mocks.evidence.mockResolvedValue({
    handlers: sourceRoster,
    calls: [],
    intakes: [],
    callbacks: [],
  });
  mocks.resolve.mockImplementation(async name =>
    name === "Jayla" ? "Jayla Bernard" : name
  );
  return { db, updates, inserts, conditions };
}
beforeEach(() => vi.clearAllMocks());
describe("Intake canonical private access", () => {
  it("requires auth for all private endpoints before source access", async () => {
    const c = context(null);
    for (const read of [
      () => intakeRouter.createCaller(c).list({}),
      () => intakeRouter.createCaller(c).get({ id: 102 }),
      () => intakeRouter.createCaller(c).update({ id: 102, status: "closed" }),
      () => intakeRouter.createCaller(c).create({}),
      () => callbacksRouter.createCaller(c).all({}),
      () => callbacksRouter.createCaller(c).history({ intakeId: 102 }),
      () =>
        callbacksRouter
          .createCaller(c)
          .log({ intakeId: 102, disposition: "reached" }),
      () => handlerActionsRouter.createCaller(c).calledBack({ intakeId: 102 }),
    ])
      await expect(read()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it.each([
    undefined,
    "",
    "2x",
    "02",
    "+2",
    "2.0",
    " 2",
    "0",
    "9007199254740992",
    ["2"],
    "1",
  ])(
    "rejects malformed or mismatching admin header %j before DB access",
    async header => {
      const c = context("admin", { "x-impersonate-handler-id": header });
      await expect(intakeRouter.createCaller(c).list({})).rejects.toMatchObject(
        { code: "FORBIDDEN" }
      );
      await expect(
        callbacksRouter.createCaller(c).all({})
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(mocks.db).not.toHaveBeenCalled();
    }
  );
  it("rejects even own-ID preview forgery from an ordinary user", async () => {
    await expect(
      intakeRouter
        .createCaller(context("user", { "x-impersonate-handler-id": "2" }))
        .get({ id: 102 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it.each(["user", "preview"])(
    "scopes %s to confirmed aliases and explicit current assignments",
    async mode => {
      const mock = fakeDb();
      const c =
        mode === "user"
          ? context()
          : context("admin", { "x-impersonate-handler-id": "2" });
      await intakeRouter
        .createCaller(c)
        .list({
          handlerName: "MJ Badua",
          handlerId: 3,
          age: "recent",
          status: "open",
        });
      const query = mock.conditions.find(q => q.table === intakeRecords)!;
      expect(query.sql).toContain("not in");
      expect(query.sql).toContain("REGEXP_REPLACE");
      expect(query.params).toContain("mary joy badua");
      expect(query.params).toContain("mj badua");
      expect(await intakeRouter.createCaller(c).get({ id: 102 })).toEqual(own);
      await expect(
        intakeRouter.createCaller(c).get({ id: 999 })
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
  );
  it.each([
    { handlerName: "Jayla Bernard" },
    { handlerName: "Mary" },
    { handlerName: "%" },
    { handlerId: 1 },
    { team: "all" },
    { team: "Processors" },
  ])(
    "rejects foreign/substring/team scope instead of broadening %j",
    async input => {
      fakeDb();
      for (const c of [
        context(),
        context("admin", { "x-impersonate-handler-id": "2" }),
      ]) {
        await expect(
          intakeRouter.createCaller(c).list(input)
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          callbacksRouter.createCaller(c).all(input)
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
      }
    }
  );
  it("native admin retains all scope and exact team and handler filters", () => {
    expect(
      resolveIntakeAccess(context("admin"), {}, roster).where
    ).toBeUndefined();
    const selected = resolveIntakeAccess(
      context("admin"),
      { team: "Processors", handlerName: "MJ Badua" },
      roster
    );
    expect(selected.allowedIds).toEqual([2, 3]);
    expect(() =>
      resolveIntakeAccess(context("admin"), { handlerName: "Mary" }, roster)
    ).toThrow();
    expect(() =>
      resolveIntakeAccess(
        context("admin"),
        { handlerName: "Jayla Bernard", handlerId: 2 },
        roster
      )
    ).toThrow();
  });
  it("exact recognized reassignment name overrides stale legacy ID, without fuzzy/shared Aircall merge", () => {
    expect(currentIntakeOwner(own, roster)?.id).toBe(2);
    expect(
      currentIntakeOwner({ handlerId: 1, handlerName: "unknown" }, roster)?.id
    ).toBe(1);
    expect(
      currentIntakeOwner({ handlerId: null, handlerName: "Mary" }, roster)
    ).toBeUndefined();
    expect(
      currentIntakeOwner(
        { handlerId: null, handlerName: "Demily Flores" },
        roster
      )?.id
    ).toBe(5);
    expect(
      currentIntakeOwner({ handlerId: null, handlerName: "D'emily" }, roster)
        ?.id
    ).toBe(4);
    const compiled = dialect.sqlToQuery(intakeOwnershipWhere(roster, [2, 3]));
    expect(compiled.sql).not.toContain("like");
    expect(compiled.params).not.toContain("%Mary%");
  });
  it("recent is inclusive cutoff to now, older is strict and omitted/all retain all history", () => {
    const now = new Date("2026-12-03T22:36:47Z");
    const recent = dialect.sqlToQuery(intakeAgeWhere("recent", now)!);
    expect(recent.sql).toContain(">=");
    expect(recent.sql).toContain("<=");
    expect(recent.params[0]).toEqual(new Date("2026-11-03T22:36:47Z"));
    expect(recent.params[1]).toEqual(now);
    expect(dialect.sqlToQuery(intakeAgeWhere("older", now)!).sql).toContain(
      " < "
    );
    expect(intakeAgeWhere(undefined, now)).toBeUndefined();
    expect(intakeAgeWhere("all", now)).toBeUndefined();
  });
  it("own status close changes no captured callback or SLA and denies reassignment", async () => {
    const mock = fakeDb();
    const c = intakeRouter.createCaller(context());
    await c.update({ id: 102, status: "closed", notes: "SYNTHETIC retained" });
    expect(mock.updates[0].data).toEqual({
      status: "closed",
      notes: "SYNTHETIC retained",
    });
    await expect(
      c.update({ id: 102, handlerName: "Jayla Bernard" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mock.updates).toHaveLength(1);
  });
  it("native admin can reassign a first-name normalized target and synchronizes handlerId", async () => {
    const mock = fakeDb();
    await intakeRouter
      .createCaller(context("admin"))
      .update({ id: 102, handlerName: "Jayla" });
    expect(mock.updates[0].data).toEqual({
      handlerName: "Jayla Bernard",
      handlerId: 1,
    });
  });
  it("foreign update/log/calledBack cannot write any source or callback history", async () => {
    const mock = fakeDb();
    const c = context();
    await expect(
      intakeRouter.createCaller(c).update({ id: 999, status: "closed" })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      callbacksRouter
        .createCaller(c)
        .log({ intakeId: 999, disposition: "reached" })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      handlerActionsRouter.createCaller(c).calledBack({ intakeId: 999 })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(mock.updates).toEqual([]);
    expect(mock.inserts).toEqual([]);
  });
  it("callback attempts retain disposition/outcome/capture semantics and use canonical preview actor", async () => {
    const mock = fakeDb();
    await callbacksRouter
      .createCaller(context("admin", { "x-impersonate-handler-id": "2" }))
      .log({ intakeId: 102, disposition: "emailed", outcome: "follow_up" });
    expect(mock.inserts[0]).toMatchObject({
      table: callbackLogs,
      data: {
        handlerName: "Mary Joy Badua",
        disposition: "emailed",
        outcome: "follow_up",
      },
    });
    expect(mock.updates[0].data).toEqual({
      callbackAt: expect.any(Date),
      callbackHandlerName: "Mary Joy Badua",
    });
    expect(mock.updates[0].data.status).toBeUndefined();
  });
  it("closed intake callback follow-up does not reopen it", async () => {
    const mock = fakeDb();
    await callbacksRouter
      .createCaller(context())
      .log({ intakeId: 102, disposition: "no_answer", outcome: "follow_up" });
    expect(mock.updates[0].data).not.toHaveProperty("status", "open");
  });
  it("private create forces own assignment and never accepts foreign assignment", async () => {
    fakeDb();
    mocks.create.mockResolvedValue(123);
    expect(
      await intakeRouter
        .createCaller(context())
        .create({ message: "SYNTHETIC" })
    ).toEqual({ id: 123 });
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        handlerId: 2,
        handlerName: "Mary Joy Badua",
        source: "manual",
        status: "open",
      })
    );
    await expect(
      intakeRouter.createCaller(context()).create({ handlerId: 1 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("legacy global analytics is native-admin-only", async () => {
    await expect(
      intakeRouter.createCaller(context()).analytics()
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      intakeRouter
        .createCaller(context("admin", { "x-impersonate-handler-id": "2" }))
        .analytics()
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await intakeRouter.createCaller(context("admin")).analytics();
    expect(mocks.analytics).toHaveBeenCalledTimes(1);
  });
});

describe("assignment-only owned intake handoff", () => {
  const target = { id: 102, handlerId: 1, handlerName: "Jayla Bernard" };
  it("allows an actual linked handler to reassign its canonical own record without changing callback or SLA fields", async () => {
    const mock = fakeDb();
    const result = await intakeRouter.createCaller(context()).reassign(target);
    expect(result).toEqual({ success: true, intakeId: 102, handlerId: 1, handlerName: "Jayla Bernard", remainsInScope: false });
    expect(mock.updates).toEqual([{ table: intakeRecords, data: { handlerId: 1, handlerName: "Jayla Bernard" } }]);
    expect(mock.inserts).toEqual([]);
    expect(own).toMatchObject({ handlerId: 1, handlerName: "MJ Badua", status: "open", callbackAt: null, rawTranscript: "SYNTHETIC preserved", notes: "SYNTHETIC notes" });
  });
  it("locks the source row before its assignment-only write and retains the common ownership predicate", async () => {
    const mock = fakeDb();
    const events: string[] = [];
    const originalSelect = mock.db.select.bind(mock.db);
    const originalUpdate = mock.db.update.bind(mock.db);
    mock.db.select = (...args: any[]) => {
      const selection = originalSelect(...args);
      const originalFrom = selection.from.bind(selection);
      selection.from = (table: unknown) => {
        const query = originalFrom(table);
        const originalFor = query.for.bind(query);
        query.for = (mode: string) => {
          if (table === intakeRecords) events.push(`source-lock:${mode}`);
          return originalFor(mode);
        };
        return query;
      };
      return selection;
    };
    mock.db.update = (table: unknown) => {
      events.push("assignment-write");
      return originalUpdate(table);
    };
    await intakeRouter.createCaller(context()).reassign(target);
    expect(events).toEqual(["source-lock:update", "assignment-write"]);
    const sourceRead = mock.conditions.find(condition => condition.table === intakeRecords)!;
    expect(mock.conditions.at(-1)).toEqual(sourceRead);
    expect(sourceRead.sql).toContain("handlerName");
    expect(sourceRead.params).toContain(102);
  });
  it("rejects even a valid admin handler preview before reading records or the roster", async () => {
    await expect(intakeRouter.createCaller(context("admin", { "x-impersonate-handler-id": "2" })).reassign(target))
      .rejects.toMatchObject({ code: "FORBIDDEN", message: expect.stringContaining("read-only") });
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it.each(["PD/Appraisal", "Injury (PIP, UMBI, BI)", "Claim Handler", "Claim Processor", "", null])("allows an active newly linked profile with role %j to hand off its own record to any active target", async role => {
    const newHandler = { id: 6, name: "Synthetic Newly Provisioned Handler", aircallUserId: 6, active: true, role };
    const newTarget = { id: 7, name: "Synthetic Newly Provisioned Target", aircallUserId: 7, active: true, role: "Other Claims Role" };
    const record = { ...own, handlerId: newHandler.id, handlerName: newHandler.name, callbackAt: new Date("2026-12-02T14:00:00Z") };
    const before = { ...record };
    const mock = fakeDb({ roster: [...roster, newHandler, newTarget], record });
    const result = await intakeRouter.createCaller(context("user", {}, newHandler.id)).reassign({ id: 102, handlerId: newTarget.id, handlerName: newTarget.name });
    expect(result).toMatchObject({ handlerId: newTarget.id, handlerName: newTarget.name, remainsInScope: false });
    expect(mock.updates).toEqual([{ table: intakeRecords, data: { handlerId: newTarget.id, handlerName: newTarget.name } }]);
    expect(mock.inserts).toEqual([]);
    expect(record).toEqual(before);
  });
  it.each(["open", "closed", "escalated"] as const)("preserves existing %s status and all captured source history during an authorized handoff", async status => {
    const record = { ...own, status, callbackAt: new Date("2026-12-02T14:00:00Z") };
    const before = { ...record };
    const mock = fakeDb({ record });
    await intakeRouter.createCaller(context()).reassign(target);
    expect(mock.updates).toEqual([{ table: intakeRecords, data: { handlerId: 1, handlerName: "Jayla Bernard" } }]);
    expect(mock.inserts).toEqual([]);
    expect(record).toEqual(before);
    expect(mock.conditions.at(-1)?.params).toContain(102);
    expect(mock.conditions.at(-1)?.sql).toContain("handlerName");
  });
  it("keeps native-admin cross-queue reassignment and returns canonical owner fields", async () => {
    const mock = fakeDb();
    expect(await intakeRouter.createCaller(context("admin")).reassign(target)).toMatchObject({ remainsInScope: true, handlerId: 1, handlerName: "Jayla Bernard" });
    expect(mock.updates).toHaveLength(1);
  });
  it("treats an exact configured owner alias as a no-op, not a duplicate handoff", async () => {
    const mock = fakeDb();
    expect(await intakeRouter.createCaller(context()).reassign({ id: 102, handlerId: 2, handlerName: "Mary Joy Badua" })).toMatchObject({ remainsInScope: true });
    expect(mock.updates).toEqual([]);
  });
  it("rejects an unowned record even if its stale legacy ID points to the current handler", async () => {
    const mock = fakeDb({ record: { ...own, handlerId: 2, handlerName: "Jayla Bernard" } });
    await expect(intakeRouter.createCaller(context()).reassign(target)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(mock.updates).toEqual([]);
  });
  it("denies the former owner any subsequent handoff after a successful transfer", async () => {
    const mock = fakeDb({ record: { ...own, handlerId: 1, handlerName: "Jayla Bernard" } });
    await expect(intakeRouter.createCaller(context()).reassign({ id: 102, handlerId: 4, handlerName: "D'emily" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(mock.updates).toEqual([]);
  });
  it("rejects foreign IDs without creating a replacement intake", async () => {
    const mock = fakeDb();
    await expect(intakeRouter.createCaller(context()).reassign({ ...target, id: 999 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(mock.updates).toEqual([]); expect(mock.inserts).toEqual([]);
  });
  it.each([
    { handlerId: 999, handlerName: "Unknown target" },
    { handlerId: 1, handlerName: "Mary Joy Badua" },
    { handlerId: 1, handlerName: "Jayla" },
  ])("rejects an unknown or conflicting target %j", async assignment => {
    const mock = fakeDb();
    await expect(intakeRouter.createCaller(context()).reassign({ id: 102, ...assignment })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mock.updates).toEqual([]);
  });
  it("rejects an inactive roster target even for native admin", async () => {
    const mock = fakeDb({ roster: roster.map(h => ({ ...h, active: h.id !== 1 })) });
    await expect(intakeRouter.createCaller(context("admin")).reassign(target)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mock.updates).toEqual([]);
  });
  it("rejects a retired actual handler even when a retained active alias shares its canonical scope", async () => {
    const mock = fakeDb({ roster: roster.map(handler => ({ ...handler, active: handler.id !== 3 })) });
    await expect(intakeRouter.createCaller(context("user", {}, 3)).reassign(target)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mock.updates).toEqual([]);
    expect(mock.inserts).toEqual([]);
  });
  it("rejects overposted status, callback and content fields before source access", async () => {
    await expect(intakeRouter.createCaller(context()).reassign({ ...target, status: "closed", callbackAt: new Date(), notes: "must not write" } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it("rejects unauthenticated, unlinked and forged selected-handler contexts", async () => {
    await expect(intakeRouter.createCaller(context(null)).reassign(target)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(intakeRouter.createCaller(context("user", { "x-impersonate-handler-id": "2" })).reassign(target)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(intakeRouter.createCaller(context("admin", { "x-impersonate-handler-id": "1" })).reassign(target)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.db).not.toHaveBeenCalled();
    const mock = fakeDb();
    await expect(intakeRouter.createCaller(context("user", {}, null as any)).reassign(target)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mock.updates).toEqual([]);
  });
});
