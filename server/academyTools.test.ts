import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  const names: Record<string, string> = { user_id: "userId", attempt_id: "attemptId", module_id: "moduleId" };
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
  startedAt: Date.now(), expiresAt: Date.now() + ACADEMY_RUN_TTL_MS, completedAt: null, videoProgress: null, updatedAt: Date.now(), ...overrides,
});
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-05T04:00:00Z"));
  tables = { users: [person(41), person(92, 7)], handlers: [handler(7)], training_completions: [], training_academy_runs: [] };
  writes = []; locks = [];
  mocks.getDb.mockReset().mockResolvedValue(database());
});


afterEach(() => vi.useRealTimers());
import { ACADEMY_TOOLS, toolMediaReady } from "../shared/academyToolsCatalog";
const tool = ACADEMY_TOOLS[0];
async function startTool(client = caller()) { return client.startToolModule({ moduleId: tool.id }); }
async function play(client: ReturnType<typeof caller>, attemptId: string, from: number, to: number) {
  vi.advanceTimersByTime((to - from) * 1000);
  return client.reportToolPlayback({ attemptId, segment: [from, to], position: to, ended: false });
}
describe("Tools protected video progress", () => {
  it("preserves original36 and enables corrected DrivePlus only with zero seeds", async () => {
    const summary = await caller().academySummary();
    expect(summary).toMatchObject({ total: 36, tools: { total: 1, planned: 9, watched: 0 } });
    expect(summary.tools.modules.filter(m => m.available).map(m => m.id)).toEqual([tool.id]);
    expect(toolMediaReady(tool)).toBe(true);
    expect(tool.media!.duration).toBe(305.03333333333336);
    expect(JSON.stringify(summary)).not.toContain("private/");
    expect(writes).toEqual([]);
  });
  it("denies unknown/unavailable/foreign input before DB", async () => {
    await expect(caller().startToolModule({ moduleId: "unknown" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller().startToolModule({ moduleId: ACADEMY_TOOLS[1].id })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    for (const key of ["userId", "handlerId", "version", "watched", "completedAt"]) {
      await expect((caller().startToolModule as Function)({ moduleId: tool.id, [key]: 92 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect((caller().reportToolPlayback as Function)({ attemptId: run().attemptId, segment: null, position: 0, ended: false, [key]: 92 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect((caller().acknowledgeToolModule as Function)({ attemptId: run().attemptId, acknowledged: true, [key]: 92 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it.each(["startToolModule", "reportToolPlayback", "acknowledgeToolModule"] as const)("denies anonymous %s", async method => {
    await expect((caller(null)[method] as Function)({ moduleId: tool.id, attemptId: run().attemptId, acknowledged: true, segment: null, position: 0, ended: false })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("denies preview writes and mismatched identity before DB", async () => {
    const preview = caller(person(41, 7, "admin"), { "x-impersonate-handler-id": "7" });
    await expect(preview.startToolModule({ moduleId: tool.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(preview.reportToolPlayback({ attemptId: run().attemptId, segment: null, position: 0, ended: false })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(preview.acknowledgeToolModule({ attemptId: run().attemptId, acknowledged: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller().startToolModule({ moduleId: tool.id, previewHandlerId: 7 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("seeking, early end, huge jumps and fake immediate coverage do not mark watched", async () => {
    const { attemptId } = await startTool();
    const duration = tool.media!.duration;
    await caller().reportToolPlayback({ attemptId, segment: null, position: duration, ended: false });
    await expect(caller().reportToolPlayback({ attemptId, segment: null, position: duration, ended: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    for (const segment of [[0, 100], [0, 8]] as [number, number][]) await expect(caller().reportToolPlayback({ attemptId, segment, position: segment[1], ended: false })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller().acknowledgeToolModule({ attemptId, acknowledged: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect((await caller().academySummary()).tools.watched).toBe(0);
  });
  it("resumes own revision, unions repeated coverage and preserves expired history", async () => {
    const started = await startTool();
    await play(caller(), started.attemptId, 0, 8);
    await play(caller(), started.attemptId, 0, 8);
    expect(await startTool()).toMatchObject({ attemptId: started.attemptId, coveredSeconds: 8, position: 8 });
    expect(tables.training_academy_runs).toHaveLength(1);
    expect(await startTool(caller(person(92)))).toMatchObject({ coveredSeconds: 0, position: 0 });
    tables.training_academy_runs[0].expiresAt = Date.now() - 1;
    const resumed = await startTool();
    expect(resumed.attemptId).not.toBe(started.attemptId);
    expect(resumed.coveredSeconds).toBe(8);
    tables.training_academy_runs.forEach(r => { if (r.userId === 41) r.version = "superseded"; });
    expect(await startTool()).toMatchObject({ coveredSeconds: 0, position: 0 });
  });
  it("requires95percent/end/acknowledgment and completes idempotently without legacy credit", async () => {
    const client = caller();
    const { attemptId } = await startTool(client);
    const duration = tool.media!.duration;
    for (let from = 0; from < duration; from += 8) await play(client, attemptId, from, Math.min(from + 8, duration));
    await expect(client.acknowledgeToolModule({ attemptId, acknowledged: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await client.reportToolPlayback({ attemptId, segment: null, position: duration, ended: true });
    const result = await client.acknowledgeToolModule({ attemptId, acknowledged: true });
    const count = writes.length;
    expect(await client.acknowledgeToolModule({ attemptId, acknowledged: true })).toEqual(result);
    expect(writes).toHaveLength(count);
    expect(result).toMatchObject({ watched: true, completedAt: expect.any(Number) });
    expect(await client.academySummary()).toMatchObject({ total: 36, completed: 0, tools: { watched: 1 } });
    expect(tables.training_completions).toEqual([]);
    expect(locks).toContain("update");
  });
  it("foreign, guessed, expired, revised and original slide attempts cannot enter Tools", async () => {
    const started = await startTool();
    const row = tables.training_academy_runs[0];
    for (const state of [{ userId: 92 }, { userId: 41, version: "old" }, { version: tool.version, expiresAt: Date.now() - 1 }]) {
      Object.assign(row, state);
      await expect(caller().reportToolPlayback({ attemptId: started.attemptId, segment: null, position: 0, ended: false })).rejects.toBeDefined();
    }
    tables.training_academy_runs = [run()];
    await expect(caller().acknowledgeToolModule({ attemptId: run().attemptId, acknowledged: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    tables.training_academy_runs = [];
    await expect(caller().reportToolPlayback({ attemptId: started.attemptId, segment: null, position: 0, ended: false })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("team uses exact account links; preview reads teammate and never admin fallback", async () => {
    const client = caller(person(92, 7));
    const started = await startTool(client);
    await play(client, started.attemptId, 0, 8);
    const preview = caller(person(41, 7, "admin"), { "x-impersonate-handler-id": "7" });
    expect((await preview.academySummary()).tools.modules[0].coveredSeconds).toBe(8);
    const team = await caller(person(41, null, "admin")).academyTeam();
    expect(team.members.find(m => m.handlerId === 7)?.tools.modules[0].coveredSeconds).toBe(8);
    tables.users = [person(41)];
    expect(await preview.academySummary()).toMatchObject({ viewer: { accountLinked: false }, tools: { watched: 0 } });
  });
});
