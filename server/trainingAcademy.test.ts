import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableColumns, getTableName, type SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import type { TrpcContext } from "./_core/context";
import type { TrainingAcademyRun } from "../drizzle/trainingSchema";
import { ACADEMY_MODULES, ACADEMY_RUN_TTL_MS } from "../shared/trainingAcademy";
import { academySummary, nextAcademySlide, validateAcademyCompletion } from "./trainingAcademy";
const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("./db", () => ({ getDb: mocks.getDb }));
import { trainingRouter } from "./routers/training";

const module = ACADEMY_MODULES[0];
const person = (id: number, handlerProfileId: number | null = null, role: "user" | "admin" = "user") => ({
  id, openId: `SYNTHETIC_${id}`, name: `Synthetic Account ${id}`, email: `test${id}@example.test`, role, handlerProfileId,
  loginMethod: "clerk", createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date(), onboardingSeenAt: null,
});
const handler = (id: number) => ({ id, name: `Synthetic Handler ${id}`, email: `test${id}@example.test`, role: "First Party", active: true });
function caller(user: TrpcContext["user"] = person(41), headers: Record<string, unknown> = {}) {
  return trainingRouter.createCaller({ user, req: { headers }, res: {} } as TrpcContext);
}
let tables: Record<string, any[]>;
let writes: any[];
let locks: string[];
const dialect = new MySqlDialect();
function filter(rows: any[], expression: SQL) {
  const { sql, params } = dialect.sqlToQuery(expression);
  if (sql.includes("LOWER(TRIM")) return rows.filter(row => row.email?.trim().toLowerCase() === params[0] && (!sql.includes("IS NULL") || row.handlerProfileId === null));
  const fields = Array.from(sql.matchAll(/`(?:[^`]+)`\.`([^`]+)` = \?/g)).map(match => match[1]);
  const names: Record<string, string> = { user_id: "userId", attempt_id: "attemptId" };
  return rows.filter(row => fields.every((field, i) => row[names[field] ?? field] === params[i]));
}
function database() {
  const db = {
    transaction: async (fn: (transaction: any) => unknown) => fn(db),
    select: (selection?: Record<string, unknown>) => ({ from: (table: Parameters<typeof getTableName>[0]) => {
      let rows = [...tables[getTableName(table)]];
      const columns = getTableColumns(table);
      const finish = () => rows.map(row => selection ? Object.fromEntries(Object.entries(selection).map(([key, column]) => {
        const field = Object.entries(columns).find(([, candidate]) => candidate === column)?.[0];
        return [key, field ? row[field] : undefined];
      })) : row);
      const query = {
        where: (expression: SQL) => { rows = filter(rows, expression); return query; },
        limit: (count: number) => { rows = rows.slice(0, count); return query; },
        for: async (lock: string) => { locks.push(lock); return finish(); },
        then: (resolve: (rows: any[]) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(finish()).then(resolve, reject),
      };
      return query;
    } }),
    insert: (table: Parameters<typeof getTableName>[0]) => ({ values: async (values: any) => {
      writes.push(values);
      tables[getTableName(table)].push({ correct: null, total: null, passed: null, completedAt: null, ...values });
    } }),
    update: (table: Parameters<typeof getTableName>[0]) => ({ set: (state: any) => ({ where: async (expression: SQL) => {
      writes.push(state); filter(tables[getTableName(table)], expression).forEach(row => Object.assign(row, state));
    } }) }),
  };
  return db;
}
const run = (overrides: Partial<TrainingAcademyRun> = {}): TrainingAcademyRun => ({
  attemptId: "10000000-0000-4000-8000-000000000001", userId: 41, moduleId: module.id, version: module.version,
  slides: module.slides, quizTotal: module.quizTotal, slide: 0, correct: null, total: null, passed: null,
  startedAt: Date.now(), expiresAt: Date.now() + ACADEMY_RUN_TTL_MS, completedAt: null, updatedAt: Date.now(), ...overrides,
});
beforeEach(() => {
  tables = { users: [person(41), person(92, 7)], handlers: [handler(7)], training_completions: [], training_academy_runs: [] };
  writes = []; locks = [];
  mocks.getDb.mockReset().mockResolvedValue(database());
});

async function finish(client = caller(), correct: number = module.quizTotal) {
  const started = await client.startAcademyModule({ moduleId: module.id });
  for (let slide = 1; slide <= started.slides; slide++) await client.reportAcademyProgress({ attemptId: started.attemptId, slide });
  return client.completeAcademyModule({ attemptId: started.attemptId, correct, total: module.quizTotal });
}

describe("academy protected router", () => {
  it("returns exactly 36 new manifest modules with no fabricated or legacy progress", async () => {
    tables.training_completions.push({ userId: 41, moduleId: "recorded-statements", complete: true });
    const summary = await caller().academySummary();
    expect(summary).toMatchObject({ total: 36, completed: 0, finished: 0, viewer: { canWrite: true, accountLinked: true } });
    expect(summary.modules.map(m => m.id)).toEqual(ACADEMY_MODULES.map(m => m.id));
    expect(summary.modules.every(m => !m.complete && !m.finished && m.slide === 0 && m.currentProgress === null && m.correct === null)).toBe(true);
    expect(writes).toEqual([]);
  });
  it("starts a server-issued version-bound run only for the authenticated account", async () => {
    const result = await caller().startAcademyModule({ moduleId: module.id });
    expect(result).toEqual({ attemptId: expect.any(String), moduleId: module.id, slides: module.slides, quizTotal: module.quizTotal, version: module.version });
    expect(tables.training_academy_runs[0]).toMatchObject({ userId: 41, slide: 0, completedAt: null });
    expect(tables.training_academy_runs[0].expiresAt - tables.training_academy_runs[0].startedAt).toBe(ACADEMY_RUN_TTL_MS);
  });
  it("reports all slides sequentially, accepts duplicate/backwards, and refuses skipped/out-of-bounds slides", async () => {
    const { attemptId } = await caller().startAcademyModule({ moduleId: module.id });
    await expect(caller().reportAcademyProgress({ attemptId, slide: 2 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await caller().reportAcademyProgress({ attemptId, slide: 1 });
    await caller().reportAcademyProgress({ attemptId, slide: 2 });
    expect(await caller().reportAcademyProgress({ attemptId, slide: 1 })).toMatchObject({ slide: 2 });
    for (const slide of [0, -1, 1.5, module.slides + 1]) await expect(caller().reportAcademyProgress({ attemptId, slide })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(locks).toContain("update");
  });
  it("requires a known valid run with durably reported final slide and exact expected quiz total", async () => {
    const { attemptId } = await caller().startAcademyModule({ moduleId: module.id });
    await expect(caller().completeAcademyModule({ attemptId, correct: 1, total: 1 })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    tables.training_academy_runs[0].slide = module.slides;
    for (const [correct, total] of [[2, 1], [0, 2], [-1, 1], [0.5, 1], [0, 0]]) await expect(caller().completeAcademyModule({ attemptId, correct, total })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect((await caller().academySummary()).completed).toBe(0);
  });
  it("uses server timestamps, recomputes pass, replays identically, rejects changed scores, and preserves attempts and best passing result", async () => {
    const first = await finish();
    const replay = await caller().completeAcademyModule({ attemptId: first.attemptId, correct: 1, total: 1 });
    expect(replay).toEqual(first);
    await expect(caller().completeAcademyModule({ attemptId: first.attemptId, correct: 0, total: 1 })).rejects.toMatchObject({ code: "CONFLICT" });
    const second = await finish(caller(), 0);
    expect(second.passed).toBe(false);
    const summary = await caller().academySummary();
    expect(summary).toMatchObject({ completed: 1, finished: 1 });
    expect(summary.modules[0]).toMatchObject({ complete: true, finished: true, passed: true, correct: 1, completedAt: first.completedAt });
    expect(tables.training_academy_runs).toHaveLength(2);
    expect(tables.training_completions).toEqual([]);
  });
  it("does not conflate finished failed attempts with passed completion", async () => {
    await finish(caller(), 0);
    expect((await caller().academySummary()).modules[0]).toMatchObject({ finished: true, complete: false, passed: false, correct: 0, total: 1, completedAt: expect.any(Number) });
  });
  it("denies guessed, other-account, expired, unknown-module and outdated runs", async () => {
    const attempts = [run({ userId: 92 }), run({ expiresAt: Date.now() - 1 }), run({ moduleId: "unknown" }), run({ version: "old" })];
    for (const state of attempts) {
      tables.training_academy_runs = [state];
      await expect(caller().reportAcademyProgress({ attemptId: state.attemptId, slide: 1 })).rejects.toBeDefined();
      await expect(caller().completeAcademyModule({ attemptId: state.attemptId, correct: 1, total: 1 })).rejects.toBeDefined();
    }
    tables.training_academy_runs = [];
    await expect(caller().reportAcademyProgress({ attemptId: run().attemptId, slide: 1 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(writes).toEqual([]);
  });
  it("selects only authenticated account progress and ignores stale source versions", async () => {
    tables.training_academy_runs = [run({ userId: 92, passed: true, correct: 1, total: 1, completedAt: Date.now() }), run({ version: "old", passed: true, completedAt: Date.now() })];
    expect((await caller().academySummary()).completed).toBe(0);
  });
  it.each(["academySummary", "academyTeam", "startAcademyModule", "reportAcademyProgress", "completeAcademyModule"] as const)("denies unauthenticated %s before DB", async method => {
    await expect((caller(null)[method] as Function)({ moduleId: module.id, attemptId: run().attemptId, slide: 1, correct: 1, total: 1 })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it.each(["userId", "viewerId", "handlerId", "role", "passed", "completedAt", "version"])("strict inputs deny foreign field %s before DB", async key => {
    await expect((caller().startAcademyModule as Function)({ moduleId: module.id, [key]: 92 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect((caller().completeAcademyModule as Function)({ attemptId: run().attemptId, correct: 1, total: 1, [key]: 92 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("denies all preview writes and team access before DB with or without explicit preview input", async () => {
    const preview = caller(person(41, 7, "admin"), { "x-impersonate-handler-id": "7" });
    await expect(preview.startAcademyModule({ moduleId: module.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(preview.reportAcademyProgress({ attemptId: run().attemptId, slide: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(preview.completeAcademyModule({ attemptId: run().attemptId, correct: 1, total: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(preview.academyTeam()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller().academyTeam()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller().startAcademyModule({ moduleId: module.id, previewHandlerId: 7 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it.each(["", "7junk", "07", "7.0", ["7"], "9007199254740993"])("denies malformed preview %j before DB", async header => {
    await expect(caller(person(41, 7, "admin"), { "x-impersonate-handler-id": header }).academySummary()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("shows linked preview only, never falls back to admin, and rejects ambiguous links", async () => {
    tables.training_academy_runs = [run({ userId: 92, passed: true, correct: 1, total: 1, completedAt: Date.now() })];
    const preview = caller(person(41, 7, "admin"), { "x-impersonate-handler-id": "7" });
    expect(await preview.academySummary()).toMatchObject({ completed: 1, viewer: { name: "Synthetic Handler 7", isPreview: true, canWrite: false, accountLinked: true } });
    tables.users = [person(41)];
    expect(await preview.academySummary()).toMatchObject({ completed: 0, viewer: { accountLinked: false } });
    tables.users.push(person(92, 7), person(93, 7));
    await expect(preview.academySummary()).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });
  it("reuses confirmed-alias exact links for academy-only team matrix without fake roster/progress", async () => {
    tables.handlers = [{ ...handler(7), name: "Geovanni Cabrera" }, { ...handler(8), name: "Giovanni Cabrera" }, { ...handler(9), name: "Demily Flores" }, { ...handler(10), name: "D'emily" }];
    tables.users = [person(92, 7), person(93, 8), person(94, 9)];
    tables.training_academy_runs = [run({ userId: 92, passed: true, correct: 1, total: 1, completedAt: Date.now() })];
    tables.training_completions.push({ userId: 94, moduleId: "recorded-statements", complete: true });
    const result = await caller(person(41, null, "admin")).academyTeam();
    expect(result.total).toBe(36);
    expect(result.members).toHaveLength(3);
    expect(result.members.find(m => m.handlerId === 8)).toMatchObject({ sourceHandlerIds: [7, 8], sourceUserIds: [92, 93], accountCount: 2, completed: 1, total: 36 });
    expect(result.members.find(m => m.handlerId === 9)).toMatchObject({ completed: 0, identityConfirmationRequired: true });
    expect(result.members.find(m => m.handlerId === 10)).toMatchObject({ accountCount: 0, completed: 0, identityConfirmationRequired: true });
    expect(writes).toEqual([]);
  });
  it("rejects unknown new modules before DB and fails closed when storage is unavailable", async () => {
    await expect(caller().startAcademyModule({ moduleId: "recorded-statements" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.getDb).not.toHaveBeenCalled();
    mocks.getDb.mockResolvedValue(null);
    await expect(caller().academySummary()).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });
});

describe("pure completion policy", () => {
  it("recomputes exactly 70 percent and handles zero-question source modules", () => {
    expect(validateAcademyCompletion(run({ quizTotal: 10, slide: module.slides }), 7, 10)).toBe(true);
    expect(validateAcademyCompletion(run({ quizTotal: 10, slide: module.slides }), 6, 10)).toBe(false);
    expect(validateAcademyCompletion(run({ quizTotal: 0, slide: module.slides }), 0, 0)).toBe(true);
    expect(() => nextAcademySlide(run(), NaN)).toThrow();
    expect(academySummary([run({ moduleId: "unknown", completedAt: Date.now(), passed: true })]).completed).toBe(0);
  });
});
