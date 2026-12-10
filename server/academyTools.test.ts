import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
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
let reads: string[];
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
      reads.push(getTableName(table));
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
  tables.avowprint_workspace_members = [41, 92].map(userId => ({ userId, claimsAccess: true, role: "none", active: true }));
  writes = []; locks = []; reads = [];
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
const NEW_APPROVED_TOOLS = [
  {
    "id": "tools-snapsheet-financials",
    "version": "snapsheet-financials-20261207-v2",
    "duration": 324.12,
    "chapters": [
      {
        "title": "Create and verify a training reserve",
        "start": 0.0
      },
      {
        "title": "Prepare and discard a Payments Dev practice request",
        "start": 53.04
      },
      {
        "title": "Record a notification-only training payment",
        "start": 188.64
      },
      {
        "title": "Clarify Date Issued and confirm financial cleanup",
        "start": 262.68
      },
      {
        "title": "Save the financial File Note and verify History",
        "start": 278.36
      }
    ],
    "transcriptHashes": [
      "74b32d4f53c4bd5263ebf0710cb1878c3a7e82619809092c5840770a724d6b60",
      "63bc998bb4354165f2e176afd1230e903a6aa971a7f53ac3dfb1336290f24efa",
      "3a34b1bea0bc804651a47ad4a1989fc4445e39f9d2b3bc70cdcda9c237524834",
      "f11deaf8babd6479310d3661c19c833a3241fc1c6fac2afeba68c10207d997a5",
      "a15fc001a976be5c0ad88dacb7b2179c7ae017b096c94bc992d3f392e737ed0d"
    ]
  },
  {
    "id": "tools-snapsheet-email",
    "version": "snapsheet-email-20261205-v1",
    "duration": 170.56,
    "chapters": [
      {
        "title": "Compose and find the claim email",
        "start": 0.0
      },
      {
        "title": "Choose and finish an email template",
        "start": 57.16
      },
      {
        "title": "Forward Gmail correspondence to the correct claim email",
        "start": 109.76
      }
    ],
    "transcriptHashes": [
      "8dde0608d339b77a6d11c2978cd2d6977987d33b0a29a5ffc8167b4e6602667d",
      "547d82e281be9014493771a13e7b32dc1354ac762464de99259e78362a04d312",
      "3ca48ea41d5483d00314fed66088d6f5ed3a9acf683522fcf7b01b5e54cb3c12"
    ]
  },
{
  "id": "tools-slack",
  "version": "slack-20261205-v1",
  "duration": 219.68,
  "chapters": [
    {
      "title": "Find the right public channel",
      "start": 0.0
    },
    {
      "title": "Search VIN last six and reconcile DOL",
      "start": 48.0
    },
    {
      "title": "Read handoffs and locate history/photo references",
      "start": 120.72
    },
    {
      "title": "Recognize billing/member context and stop at the handoff",
      "start": 168.44
    }
  ],
  "transcriptHashes": [
    "94774b0e4bf4a1a9a0aea6838d602bff33beb5eee945aa7c78d7364fb4b28b46",
    "4e9500a80d98617cbd0ff4a154e68f4bf9153ef05a53f08bf9e53bb26caf26b2",
    "ffe1d461ac1848ad54b5f89c3a43f0e7aa5a9f6b406f37c735f9f47fe6b8d1fb",
    "1c0f9ab75bb407ca3cb059a83500a6d36119a819bfb7022f5ec51698170c125f"
  ]
}
,
{
  "id": "tools-claims-desk",
  "version": "claims-desk-20261206-v2",
  "duration": 246.4,
  "chapters": [
    {
      "title": "Start at Home and read your priorities",
      "start": 0.0
    },
    {
      "title": "Find the intake and read its callback context",
      "start": 48.0
    },
    {
      "title": "Find the Aircall metrics breakdown",
      "start": 95.56
    },
    {
      "title": "Find calculators and claims references",
      "start": 104.36
    },
    {
      "title": "Choose the right document workspace",
      "start": 137.92
    },
    {
      "title": "Use Lessons and Tools as separate learning collections",
      "start": 201.72
    }
  ],
  "transcriptHashes": [
    "03e6a66675746d0e8127cc66f17355b509341b841be9fb9186d1227af0cdc33e",
    "b2f10b0fefa4adee28b61d029da3673079691747382e1ab1325be191790f1373",
    "0d0f46b20ac1896b1f152f9939aacc17b8bfd5c45a6868dcadd975f2ce69c000",
    "cc53d7b8b15f48ddc28a3e724edc510818db230f57f4611185075f7c58af17a4",
    "350421a765a6269c0cef4ec14036e56dc584798c09d3a4fe5639f2659c925348",
    "50be904c5d560c88219061bdf2030bdabb61e68a96eedf6851514e709326ee89"
  ]
},
{
  "id": "tools-claims-pulse",
  "version": "claims-pulse-20261206-v2",
  "duration": 389.76,
  "chapters": [
    { "title": "Choose your scope and check the snapshot", "start": 0 },
    { "title": "Read exposure aging and drill into the files", "start": 56 },
    { "title": "Act on aging drafts and reserve exceptions", "start": 101.84 },
    { "title": "Turn stale exposures into a substantive work plan", "start": 173.16 },
    { "title": "Read the beta Claims Quality report card", "start": 230.44 },
    { "title": "Download data directly or build a custom report", "start": 290.28 },
    { "title": "Members: Operations risk and lifetime value", "start": 347.76 }
  ],
  "transcriptHashes": [
    "40f3da570a0a5b773f43b56e9b1230d667cb52ac2b55d19ac7eb6438a53bb21b",
    "0537bf008b46cfe09767763ba5d406f43788e0396eb4f02f7d20edcb757a2aac",
    "746966d1d966bcb3877cbf299f2c4289de33b25ef80c2a95070fe0bb7339c9da",
    "5a5f069c6340cebe39914dc36d0fb38573de96cf5a675e6f1fa51fcaf2182607",
    "72b32c1648071b7b183062af0f73d6be7edb491ef98000700d84e0e2692b7787",
    "46e6df3d3426f0eeec4c3085e56e5f443bfd4e7b925c8b186f6f9d107e8e77db",
    "03f64f391b1fcb2d00c1f57b37e9c0446f4d2ec323ef5ee4e06d3a2506115308"
  ]
}
];
describe("Tools protected video progress", () => {
  it("preserves original36 and enables exactly DrivePlus, all five Snapsheet modules, Slack, Claims Desk, Claims Pulse and upcoming FNOL with zero seeds", async () => {
    const summary = await caller().academySummary();
    expect(summary).toMatchObject({ total: 36, tools: { total: 10, planned: 10, watched: 0 } });
    expect(summary.tools.modules.filter(m => m.available).map(m => m.id)).toEqual(["tools-driveplus", "tools-snapsheet-queues-details", "tools-snapsheet-exposures", "tools-snapsheet-financials", "tools-snapsheet-notes", "tools-snapsheet-email", "tools-slack", "tools-claims-desk", "tools-claims-pulse", "tools-fnol-reporting"]);
    expect(summary.tools.modules.filter(m => !m.available)).toEqual([]);
    expect(summary.tools.modules.map(m => m.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(ACADEMY_TOOLS.find(m => m.id === "tools-claims-desk")?.version).toBe("claims-desk-20261206-v2");
    expect(ACADEMY_TOOLS.find(m => m.id === "tools-claims-pulse")?.version).toBe("claims-pulse-20261206-v2");
    const snapsheet = ACADEMY_TOOLS.find(m => m.id === "tools-snapsheet-queues-details")!;
    expect(toolMediaReady(snapsheet)).toBe(true);
    expect(snapsheet.version).toBe("snapsheet-queues-details-20261205-v1");
    expect(snapsheet.media!.duration).toBe(112.44);
    expect(snapsheet.media!.chapters).toEqual([
      { title: "Work Queues and priorities", start: 0 }, { title: "Claim details, tags and TNC fields", start: 52.16 },
    ]);
    expect(toolMediaReady(tool)).toBe(true);
    expect(tool.media!.duration).toBe(305.03333333333336);
    expect(JSON.stringify(summary)).not.toContain("private/");
    expect(writes).toEqual([]);
  });
  it("denies unknown/unavailable/foreign input before Academy DB access", async () => {
    await expect(caller().startToolModule({ moduleId: "unknown" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const unavailable = ACADEMY_TOOLS.find(module => module.id === "tools-claims-pulse")!;
    const approvedMedia = unavailable.media;
    try {
      unavailable.media = null;
      expect(toolMediaReady(unavailable)).toBe(false);
      await expect(caller().startToolModule({ moduleId: unavailable.id })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      expect(reads.filter(table => table !== "avowprint_workspace_members")).toEqual([]);
      expect(writes).toEqual([]);
    } finally {
      unavailable.media = approvedMedia;
    }
    expect(unavailable.media).toBe(approvedMedia);
    for (const key of ["userId", "handlerId", "version", "watched", "completedAt"]) {
      await expect((caller().startToolModule as Function)({ moduleId: tool.id, [key]: 92 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect((caller().reportToolPlayback as Function)({ attemptId: run().attemptId, segment: null, position: 0, ended: false, [key]: 92 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect((caller().acknowledgeToolModule as Function)({ attemptId: run().attemptId, acknowledged: true, [key]: 92 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(reads.filter(table => table !== "avowprint_workspace_members")).toEqual([]);
    expect(writes).toEqual([]);
  });
  it.each(["startToolModule", "reportToolPlayback", "acknowledgeToolModule"] as const)("denies anonymous %s", async method => {
    await expect((caller(null)[method] as Function)({ moduleId: tool.id, attemptId: run().attemptId, acknowledged: true, segment: null, position: 0, ended: false })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("denies preview writes and mismatched identity before Academy DB access", async () => {
    const preview = caller(person(41, 7, "admin"), { "x-impersonate-handler-id": "7" });
    await expect(preview.startToolModule({ moduleId: tool.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(preview.reportToolPlayback({ attemptId: run().attemptId, segment: null, position: 0, ended: false })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(preview.acknowledgeToolModule({ attemptId: run().attemptId, acknowledged: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller().startToolModule({ moduleId: tool.id, previewHandlerId: 7 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(reads.filter(table => table !== "avowprint_workspace_members")).toEqual([]);
    expect(writes).toEqual([]);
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
  it("applies unchanged coverage/end/acknowledgment guards to Snapsheet and preserves prior revision history", async () => {
    const snapsheet = ACADEMY_TOOLS.find(m => m.id === "tools-snapsheet-queues-details")!;
    const oldRun = run({ moduleId: snapsheet.id, version: "pending-v1", slides: 0, quizTotal: 0 });
    tables.training_academy_runs = [oldRun];
    const client = caller();
    const started = await client.startToolModule({ moduleId: snapsheet.id });
    expect(started).toMatchObject({ moduleId: snapsheet.id, version: snapsheet.version, coveredSeconds: 0, watched: false });
    expect(tables.training_academy_runs[0]).toEqual(oldRun);
    await expect(client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(client.reportToolPlayback({ attemptId: started.attemptId, segment: [0, 8], position: 8, ended: false })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(client.reportToolPlayback({ attemptId: started.attemptId, segment: null, position: snapsheet.media!.duration, ended: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(caller(person(92)).reportToolPlayback({ attemptId: started.attemptId, segment: null, position: 0, ended: false })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const duration = snapsheet.media!.duration;
    for (let from = 0; from < duration; from += 8) await play(client, started.attemptId, from, Math.min(from + 8, duration));
    await expect(client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await client.reportToolPlayback({ attemptId: started.attemptId, segment: null, position: duration, ended: true });
    const result = await client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true });
    const count = writes.length;
    expect(await client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true })).toEqual(result);
    expect(writes).toHaveLength(count);
    expect(await client.academySummary()).toMatchObject({ total: 36, completed: 0, tools: { total: 10, watched: 1 } });
    expect(tables.training_academy_runs[0]).toEqual(oldRun);
    expect(tables.training_completions).toEqual([]);
  });
  it("requires current own 95percent coverage plus end and acknowledgment for approved exposures without altering history", async () => {
    const exposures = ACADEMY_TOOLS.find(m => m.id === "tools-snapsheet-exposures")!;
    expect(toolMediaReady(exposures)).toBe(true);
    expect(exposures.version).toBe("snapsheet-exposures-20261207-v2");
    expect(exposures.media!.duration).toBe(114.12);
    expect(exposures.media!.chapters).toEqual([
      { title: "Contact", start: 0 }, { title: "Exposure", start: 64.8 },
    ]);
    const oldRun = run({ moduleId: exposures.id, version: "pending-v1", slides: 0, quizTotal: 0 });
    const oldSnapshot = structuredClone(oldRun);
    tables.training_academy_runs = [oldRun];
    const client = caller();
    const started = await client.startToolModule({ moduleId: exposures.id });
    expect(started).toMatchObject({ moduleId: exposures.id, version: exposures.version, coveredSeconds: 0, watched: false });
    await expect(client.reportToolPlayback({ attemptId: started.attemptId, segment: [0, 8], position: 8, ended: false })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller(person(92)).reportToolPlayback({ attemptId: started.attemptId, segment: null, position: 0, ended: false })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(client.reportToolPlayback({ attemptId: oldRun.attemptId, segment: null, position: 0, ended: false })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    const duration = exposures.media!.duration;
    const belowThreshold = duration * 0.94;
    for (let from = 0; from < belowThreshold; from += 8) await play(client, started.attemptId, from, Math.min(from + 8, belowThreshold));
    await play(client, started.attemptId, 0, 8);
    expect((await client.academySummary()).tools.modules.find(m => m.id === exposures.id)!.coveredSeconds).toBeCloseTo(belowThreshold);
    await expect(client.reportToolPlayback({ attemptId: started.attemptId, segment: null, position: duration, ended: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await play(client, started.attemptId, belowThreshold, duration);
    await expect(client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await client.reportToolPlayback({ attemptId: started.attemptId, segment: null, position: duration, ended: true });
    expect((await client.academySummary()).tools.watched).toBe(0);
    await expect(client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: false })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const result = await client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true });
    const count = writes.length;
    expect(result).toMatchObject({ watched: true, completedAt: expect.any(Number) });
    expect(await client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true })).toEqual(result);
    expect(writes).toHaveLength(count);
    expect(await client.academySummary()).toMatchObject({ total: 36, completed: 0, tools: { total: 10, watched: 1 } });
    expect(tables.training_academy_runs[0]).toEqual(oldSnapshot);
    expect(tables.training_completions).toEqual([]);
  });
  it("uses approved Notes metadata and unchanged own-revision coverage/end/acknowledgment guards without legacy credit", async () => {
    const notes = ACADEMY_TOOLS.find(m => m.id === "tools-snapsheet-notes")!;
    expect(toolMediaReady(notes)).toBe(true);
    expect(notes.version).toBe("snapsheet-notes-20261205-v1");
    expect(notes.media).toMatchObject({
      videoUrl: "/api/academy-tools/tools-snapsheet-notes/video",
      captionsUrl: "/api/academy-tools/tools-snapsheet-notes/captions",
      transcriptUrl: "/api/academy-tools/tools-snapsheet-notes/transcript",
      duration: 87.8,
      chapters: [{ title: "Write a useful claim note", start: 0 }],
    });
    expect(notes.media!.transcript).toHaveLength(1);
    expect(notes.media!.transcript[0].title).toBe("Write a useful claim note");
    for (const phrase of ["file summary, claim summary, pending tasks, and next steps", "WIP-produced records in Drive+ are authoritative", "follow-up choice is separate", "use Save", "closes the unsaved entry without adding a note"]) expect(notes.media!.transcript[0].text).toContain(phrase);
    const oldRun = run({ moduleId: notes.id, version: "pending-v1", slides: 0, quizTotal: 0 });
    const oldSnapshot = structuredClone(oldRun);
    tables.training_academy_runs = [oldRun];
    const client = caller();
    const started = await client.startToolModule({ moduleId: notes.id });
    expect(started).toMatchObject({ moduleId: notes.id, version: notes.version, coveredSeconds: 0, watched: false });
    await expect(client.reportToolPlayback({ attemptId: started.attemptId, segment: [0, 8], position: 8, ended: false })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller(person(92)).reportToolPlayback({ attemptId: started.attemptId, segment: null, position: 0, ended: false })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(client.reportToolPlayback({ attemptId: oldRun.attemptId, segment: null, position: 0, ended: false })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    const duration = notes.media!.duration;
    const belowThreshold = duration * 0.94;
    for (let from = 0; from < belowThreshold; from += 8) await play(client, started.attemptId, from, Math.min(from + 8, belowThreshold));
    await expect(client.reportToolPlayback({ attemptId: started.attemptId, segment: null, position: duration, ended: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await play(client, started.attemptId, belowThreshold, duration);
    await expect(client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await client.reportToolPlayback({ attemptId: started.attemptId, segment: null, position: duration, ended: true });
    expect((await client.academySummary()).tools.watched).toBe(0);
    await expect(client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: false })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const result = await client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true });
    const count = writes.length;
    expect(result).toMatchObject({ watched: true, completedAt: expect.any(Number) });
    expect(await client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true })).toEqual(result);
    expect(writes).toHaveLength(count);
    expect(await client.academySummary()).toMatchObject({ total: 36, completed: 0, tools: { total: 10, watched: 1 } });
    expect(tables.training_academy_runs[0]).toEqual(oldSnapshot);
    expect(tables.training_completions).toEqual([]);
  });
  it.each(NEW_APPROVED_TOOLS)("uses exact approved native metadata and full transcript for $id", row => {
    const module = ACADEMY_TOOLS.find(m => m.id === row.id)!;
    expect(toolMediaReady(module)).toBe(true);
    expect(module.version).toBe(row.version);
    expect(module.media).toMatchObject({
      videoUrl: `/api/academy-tools/${row.id}/video`, captionsUrl: `/api/academy-tools/${row.id}/captions`,
      transcriptUrl: `/api/academy-tools/${row.id}/transcript`, duration: row.duration, chapters: row.chapters,
    });
    expect(module.media!.transcript.map(section => section.title)).toEqual(row.chapters.map(c => c.title));
    expect(module.media!.transcript.map(section => createHash("sha256").update(section.text).digest("hex"))).toEqual(row.transcriptHashes);
    expect(JSON.stringify(module.media)).not.toMatch(/private\/|Signature=|X-Amz-|https?:\/\//);
  });
  it.each(NEW_APPROVED_TOOLS)("requires unique 95percent own-revision coverage plus end and explicit ack for $id, preserving history", async row => {
    const module = ACADEMY_TOOLS.find(m => m.id === row.id)!;
    const oldRun = run({ moduleId: module.id, version: "pending-v1", slides: 0, quizTotal: 0 });
    const oldSnapshot = structuredClone(oldRun); tables.training_academy_runs = [oldRun];
    const client = caller(); const started = await client.startToolModule({ moduleId: module.id });
    expect(started).toMatchObject({ moduleId: module.id, version: row.version, coveredSeconds: 0, watched: false });
    await expect(client.reportToolPlayback({ attemptId: started.attemptId, segment: [0, 8], position: 8, ended: false })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller(person(92)).reportToolPlayback({ attemptId: started.attemptId, segment: null, position: 0, ended: false })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(client.reportToolPlayback({ attemptId: oldRun.attemptId, segment: null, position: 0, ended: false })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    const below = row.duration * 0.94;
    for (let from = 0; from < below; from += 8) await play(client, started.attemptId, from, Math.min(from + 8, below));
    await play(client, started.attemptId, 0, 8);
    expect((await client.academySummary()).tools.modules.find(m => m.id === row.id)!.coveredSeconds).toBeCloseTo(below);
    await expect(client.reportToolPlayback({ attemptId: started.attemptId, segment: null, position: row.duration, ended: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    for (let from = below; from < row.duration; from += 8) await play(client, started.attemptId, from, Math.min(from + 8, row.duration));
    await expect(client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await client.reportToolPlayback({ attemptId: started.attemptId, segment: null, position: row.duration, ended: true });
    expect((await client.academySummary()).tools.watched).toBe(0);
    await expect(client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: false })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const result = await client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true }); const count = writes.length;
    expect(result).toMatchObject({ watched: true, completedAt: expect.any(Number) });
    expect(await client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true })).toEqual(result); expect(writes).toHaveLength(count);
    expect(await client.academySummary()).toMatchObject({ total: 36, completed: 0, tools: { total: 10, watched: 1 } });
    expect(tables.training_academy_runs[0]).toEqual(oldSnapshot); expect(tables.training_completions).toEqual([]);
  });
  it.each([
    { id: "tools-claims-desk", priorVersion: "claims-desk-20261205-v1", version: "claims-desk-20261206-v2" },
    { id: "tools-claims-pulse", priorVersion: "pending-v1", version: "claims-pulse-20261206-v2" },
    { id: "tools-claims-pulse", priorVersion: "claims-pulse-20261206-v1", version: "claims-pulse-20261206-v2" },
  ])("does not inherit watched credit from a completed superseded $id revision", async ({ id, priorVersion, version }) => {
    const oldRun = run({ moduleId: id, version: priorVersion, slides: 0, quizTotal: 0, passed: true, completedAt: Date.now() - 1000,
      ...(priorVersion === "claims-pulse-20261206-v1" ? { videoProgress: { ranges: [[0, 343.08]], position: 343.08, ended: true } } : {}),
    });
    const oldSnapshot = structuredClone(oldRun);
    tables.training_academy_runs = [oldRun];
    const client = caller();
    const summary = await client.academySummary();
    expect(summary).toMatchObject({ total: 36, completed: 0, tools: { total: 10, watched: 0 } });
    expect(summary.tools.modules.find(module => module.id === id)).toMatchObject({ version, watched: false, coveredSeconds: 0 });
    const started = await client.startToolModule({ moduleId: id });
    expect(started).toMatchObject({ moduleId: id, version, watched: false, coveredSeconds: 0 });
    expect(started.attemptId).not.toBe(oldRun.attemptId);
    await expect(client.reportToolPlayback({ attemptId: oldRun.attemptId, segment: null, position: 0, ended: false })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(client.acknowledgeToolModule({ attemptId: oldRun.attemptId, acknowledged: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(tables.training_academy_runs[0]).toEqual(oldSnapshot);
    expect(tables.training_completions).toEqual([]);
  });
  it.each([
    { id: "tools-snapsheet-exposures", priorVersion: "snapsheet-exposures-20261205-v1", priorDuration: 120.28, version: "snapsheet-exposures-20261207-v2" },
    { id: "tools-snapsheet-financials", priorVersion: "snapsheet-financials-20261205-v1", priorDuration: 127.84, version: "snapsheet-financials-20261207-v2" },
  ])("rejects completed v1 credit for $id while preserving immutable history and all v2 completion guards", async ({ id, priorVersion, priorDuration, version }) => {
    const oldRun = run({ moduleId: id, version: priorVersion, slides: 0, quizTotal: 0, passed: true,
      completedAt: Date.now() - 1000, videoProgress: { ranges: [[0, priorDuration]], position: priorDuration, ended: true },
    });
    const oldSnapshot = structuredClone(oldRun);
    tables.training_academy_runs = [oldRun];
    const client = caller();
    const summary = await client.academySummary();
    expect(summary).toMatchObject({ total: 36, completed: 0, tools: { total: 10, watched: 0 } });
    expect(summary.tools.modules.find(m => m.id === id)).toMatchObject({ version, watched: false, coveredSeconds: 0, position: 0 });
    const started = await client.startToolModule({ moduleId: id });
    expect(started).toMatchObject({ moduleId: id, version, watched: false, coveredSeconds: 0, position: 0 });
    expect(started.attemptId).not.toBe(oldRun.attemptId);
    await expect(client.reportToolPlayback({ attemptId: oldRun.attemptId, segment: null, position: priorDuration, ended: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(client.acknowledgeToolModule({ attemptId: oldRun.attemptId, acknowledged: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(caller(person(92)).reportToolPlayback({ attemptId: started.attemptId, segment: null, position: 0, ended: false })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(caller(person(92)).acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const preview = caller(person(41, 7, "admin"), { "x-impersonate-handler-id": "7" });
    const beforePreview = writes.length;
    await expect(preview.startToolModule({ moduleId: id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(preview.reportToolPlayback({ attemptId: started.attemptId, segment: null, position: 0, ended: false })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(preview.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(writes).toHaveLength(beforePreview);
    const duration = ACADEMY_TOOLS.find(m => m.id === id)!.media!.duration;
    const below = duration * 0.94;
    for (let from = 0; from < below; from += 8) await play(client, started.attemptId, from, Math.min(from + 8, below));
    await play(client, started.attemptId, 0, 8);
    expect((await client.academySummary()).tools.modules.find(m => m.id === id)!.coveredSeconds).toBeCloseTo(below);
    await expect(client.reportToolPlayback({ attemptId: started.attemptId, segment: null, position: duration, ended: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    for (let from = below; from < duration; from += 8) await play(client, started.attemptId, from, Math.min(from + 8, duration));
    await expect(client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await client.reportToolPlayback({ attemptId: started.attemptId, segment: null, position: duration, ended: true });
    expect((await client.academySummary()).tools.watched).toBe(0);
    await expect(client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: false })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const completed = await client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true });
    expect(completed).toMatchObject({ watched: true, completedAt: expect.any(Number) });
    const completedWrites = writes.length;
    expect(await client.acknowledgeToolModule({ attemptId: started.attemptId, acknowledged: true })).toEqual(completed);
    expect(writes).toHaveLength(completedWrites);
    expect(await client.academySummary()).toMatchObject({ total: 36, completed: 0, tools: { total: 10, watched: 1 } });
    expect(tables.training_academy_runs).toHaveLength(2);
    expect(tables.training_academy_runs[0]).toEqual(oldSnapshot);
    expect(tables.training_completions).toEqual([]);
    expect(JSON.stringify(summary)).not.toMatch(/private\/|Signature=|X-Amz-/);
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

it("pins current approved queues/details, contacts/exposures and Notes native metadata byte exactly", () => {
  const source = readFileSync(new URL("../shared/academyToolSnapsheet.ts", import.meta.url));
  const prefix = source.toString("utf8").split("\n// Parent-approved financials narration")[0];
  expect(createHash("sha256").update(prefix).digest("hex")).toBe("db2182e39b959b0ea737198fcdcc7221422168afb65feea781bce2a5c872bd0d");
});

it("pins complete DrivePlus and all five current approved Snapsheet metadata files byte exactly", () => {
  expect(createHash("sha256").update(readFileSync(new URL("../shared/academyToolDrivePlus.ts", import.meta.url))).digest("hex")).toBe("b4513c5dbcd84cf48fc527370c81cf97c24c053691a00fd12ef7107e173d1ee0");
  expect(createHash("sha256").update(readFileSync(new URL("../shared/academyToolSnapsheet.ts", import.meta.url))).digest("hex")).toBe("30601ff7ad6cbc56409529497fbd769907095ca1744b00f7534a1db36e3fc643");
});

it("pins all four Slack canonical sections and the full 508-word narration without abbreviated notes", () => {
  const slack = ACADEMY_TOOLS.find(m => m.id === "tools-slack")!;
  const canonical = slack.media!.transcript.map(s => s.text).join(" ");
  expect(slack.media!.transcript).toHaveLength(4);
  expect(canonical.split(/\s+/)).toHaveLength(508);
  expect(createHash("sha256").update(canonical).digest("hex")).toBe("b00710472296e431b9e7280adc7460ca42bc77945b97e159a3a02c48b4c04fba");
  for (const phrase of ["A Slack posting date is not automatically the date of loss", "A zero in the original mileage field is not confirmed odometer evidence", "Neither result proves there was no prior damage", "A request and a new status are not an approved plan or a completed billing decision"]) expect(canonical).toContain(phrase);
});

it("pins all six revised Claims Desk canonical sections and the complete 568-word actual narration", () => {
  const desk = ACADEMY_TOOLS.find(m => m.id === "tools-claims-desk")!;
  const canonical = desk.media!.transcript.map(s => s.text).join(" ");
  expect(desk.media!.transcript).toHaveLength(6);
  expect(canonical.split(/\s+/)).toHaveLength(568);
  expect(createHash("sha256").update(canonical).digest("hex")).toBe("b45e6b57c8782b4f284b430783f496fec3fcf6e79e93656c6735f9112ec49746");
  for (const phrase of ["Closing a record is not a telephone callback", "Call performance provides a further breakdown of Aircall metrics and data", "Reference Hub brings together calculators, legal references, and practical claims resources", "The WIP-produced documents listed in Drive Plus are authoritative", "A certificate does not create coverage", "Skipping ahead does not earn viewing credit"]) expect(canonical).toContain(phrase);
});

it("pins all seven Claims Pulse canonical sections and the complete 904-word actual narration", () => {
  const pulse = ACADEMY_TOOLS.find(m => m.id === "tools-claims-pulse")!;
  const canonical = pulse.media!.transcript.map(s => s.text).join(" ");
  expect(pulse.media!.transcript).toHaveLength(7);
  expect(canonical.split(/\s+/)).toHaveLength(904);
  expect(createHash("sha256").update(canonical).digest("hex")).toBe("c3ef58df3d2e0f50428a3a9614761e223bbce23db1510ead3cc51a812a6b8927");
});

it("preserves complete approved Slack metadata byte exactly after Claims Desk activation", () => {
  expect(createHash("sha256").update(readFileSync(new URL("../shared/academyToolSlack.ts", import.meta.url))).digest("hex")).toBe("4fc42a05302caffbcc3a0d1f26d8663d6798a40d30553326e4e7cee160747f3d");
});
