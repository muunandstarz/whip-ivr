import { describe, expect, it, vi, beforeEach } from "vitest";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { handlers, intakeRecords } from "../drizzle/schema";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import { createIntakeRecord, getDb } from "./db";

// Mock the db module
vi.mock("./db", () => ({
  getDb: vi.fn(),
  createIntakeRecord: vi.fn().mockResolvedValue(42),
  getIntakeAnalytics: vi.fn().mockResolvedValue({
    byCallerType: [],
    byStatus: [],
    byDay: [],
    repeatCallers: [],
    byHandler: [],
    byPriority: [],
  }),
  getCallHistory: vi.fn().mockResolvedValue({ calls: [], total: 0 }),
  getCallHistoryAnalytics: vi.fn().mockResolvedValue({
    byStatus: [],
    byAgent: [],
    byDay: [],
    answerRateByDay: [],
  }),
  getQaScores: vi.fn().mockResolvedValue([]),
  getQaAgentSummary: vi.fn().mockResolvedValue([]),
  getHandlers: vi.fn().mockResolvedValue([]),
  getRepeatCallers: vi.fn().mockResolvedValue([]),
  upsertUser: vi.fn(),
  getUserByOpenId: vi.fn(),
  resolveHandlerName: vi.fn().mockImplementation((name: string | null | undefined) => Promise.resolve(name === "Jayla" ? "Jayla Bernard" : name ?? undefined)),
  linkUserToHandler: vi.fn().mockResolvedValue(undefined),
  applyPreAuth: vi.fn().mockResolvedValue(undefined),
  listPreAuthorizations: vi.fn().mockResolvedValue([]),
  addPreAuthorization: vi.fn().mockResolvedValue({ id: 1 }),
  removePreAuthorization: vi.fn().mockResolvedValue(undefined),
  logCallback: vi.fn().mockResolvedValue(undefined),
  getCallbackLogs: vi.fn().mockResolvedValue([]),
  getFullCallAnalytics: vi.fn().mockResolvedValue({ totals: {}, byDay: [], byAgent: [], byHour: [], byDirection: [] }),
  getHandlerCallMetrics: vi.fn().mockResolvedValue({ totalCalls: 0, answeredCalls: 0, avgDuration: 0, missedCalls: 0 }),
}));

// The router now reads the roster and current assignment through Drizzle,
// rather than the legacy unscoped CRUD helpers. Keep the real access guards.
const roster = [
  { id: 1, name: "Natasha", aircallUserId: 101, active: true },
  { id: 2, name: "Jayla Bernard", aircallUserId: 102, active: true },
];
const ownRecord = {
  id: 1,
  handlerId: 1,
  handlerName: "Natasha",
  status: "open",
  source: "manual",
  notes: "SYNTHETIC retained intake notes",
  callbackAt: null,
};
const dialect = new MySqlDialect();
function fakeDb() {
  const conditions: { table: unknown; sql: string; params: unknown[] }[] = [];
  const updates: { table: unknown; data: Record<string, unknown> }[] = [];
  const db = {
    select(fields?: { count?: unknown }) {
      return {
        from(table: unknown) {
          let recordId: unknown;
          const query = {
            where(filter: Parameters<typeof dialect.sqlToQuery>[0] | undefined) {
              if (filter) {
                const compiled = dialect.sqlToQuery(filter);
                conditions.push({ table, ...compiled });
                if (compiled.sql.includes("`intake_records`.`id` = ?"))
                  recordId = compiled.params[0];
              }
              return query;
            },
            orderBy() { return query; },
            limit() { return query; },
            offset() { return query; },
            for() { return query; },
            then(resolve: (rows: unknown[]) => unknown, reject?: (error: unknown) => unknown): Promise<unknown> {
              const rows = table === handlers
                ? roster
                : fields?.count
                  ? [{ count: 0 }]
                  : table === intakeRecords && recordId === ownRecord.id
                    ? [{ ...ownRecord }]
                    : [];
              return Promise.resolve(rows).then(resolve, reject);
            },
          };
          return query;
        },
      };
    },
    update(table: unknown) {
      return {
        set(data: Record<string, unknown>) {
          updates.push({ table, data });
          return {
            where(filter: Parameters<typeof dialect.sqlToQuery>[0]) {
              conditions.push({ table, ...dialect.sqlToQuery(filter) });
              return Promise.resolve([{ affectedRows: 1 }]);
            },
          };
        },
      };
    },
    async transaction<T>(run: (tx: unknown) => Promise<T>): Promise<T> {
      return run(db);
    },
  };
  vi.mocked(getDb).mockResolvedValue(db as unknown as NonNullable<Awaited<ReturnType<typeof getDb>>>);
  return { conditions, updates };
}
let database: ReturnType<typeof fakeDb>;
beforeEach(() => {
  vi.clearAllMocks();
  database = fakeDb();
});

function createAuthContext(role: "user" | "admin" = "user"): TrpcContext {
  return {
    user: {
      id: 1,
      openId: "test-user",
      email: "test@drivewhip.com",
      name: "Test User",
      loginMethod: "manus",
      role,
      handlerProfileId: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: vi.fn() } as unknown as TrpcContext["res"],
  };
}

describe("intake.list", () => {
  it("returns empty records list when no data", async () => {
    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.intake.list({ limit: 10, offset: 0 });
    expect(result).toEqual({ records: [], total: 0 });
    const reads = database.conditions.filter(query => query.table === intakeRecords);
    expect(reads).toHaveLength(2);
    for (const query of reads) {
      expect(query.sql).toContain("REGEXP_REPLACE");
      expect(query.sql).toContain("not in");
      expect(query.params).toContain("natasha");
      expect(query.params.at(-1)).toBe(1);
    }
  });

  it("accepts status filter", async () => {
    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.intake.list({ status: "open", limit: 10, offset: 0 });
    expect(result).toBeDefined();
    expect(database.conditions[0].params).toContain("open");
  });

  it("accepts callerType filter", async () => {
    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.intake.list({ callerType: "carrier", limit: 10, offset: 0 });
    expect(result).toBeDefined();
    expect(database.conditions[0].params).toContain("carrier");
  });

  it("accepts an exact handlerName filter for native admin", async () => {
    const ctx = createAuthContext("admin");
    const caller = appRouter.createCaller(ctx);
    const result = await caller.intake.list({ handlerName: "Natasha", limit: 10, offset: 0 });
    expect(result).toBeDefined();
    expect(database.conditions[0].params).toContain("natasha");
    await expect(caller.intake.list({ handlerName: "Nat" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(appRouter.createCaller(createAuthContext()).intake.list({ handlerName: "Jayla Bernard" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("intake.create", () => {
  it("creates a manual intake record and returns an id", async () => {
    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.intake.create({
      callerType: "carrier",
      callerName: "John Smith",
      callerOrg: "State Farm",
      whipClaimNumber: "MD-1234-567890-123456",
      message: "Calling about liability limits",
      callbackPhone: "555-000-1234",
      callbackEmail: "john@statefarm.com",
      handlerName: "Natasha",
    });
    expect(result).toEqual({ id: 42 });
    expect(createIntakeRecord).toHaveBeenCalledWith(expect.objectContaining({
      handlerId: 1,
      handlerName: "Natasha",
      callerType: "carrier",
      callerName: "John Smith",
      priority: "normal",
      source: "manual",
      status: "open",
    }));
  });

  it("creates a law office intake record", async () => {
    const ctx = createAuthContext("admin");
    const caller = appRouter.createCaller(ctx);
    const result = await caller.intake.create({
      callerType: "law_office",
      callerName: "Jane Doe",
      callerOrg: "Smith & Associates",
      message: "Requesting claim documents",
      callbackPhone: "555-111-2222",
      handlerName: "Jayla",
    });
    expect(result).toEqual({ id: 42 });
    expect(createIntakeRecord).toHaveBeenCalledWith(expect.objectContaining({
      handlerId: 2,
      handlerName: "Jayla Bernard",
      callerType: "law_office",
      source: "manual",
      status: "open",
    }));
  });
});

describe("intake.update", () => {
  it("updates a record status", async () => {
    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.intake.update({ id: 1, status: "closed" });
    expect(result).toEqual({ success: true });
    expect(database.updates).toEqual([{ table: intakeRecords, data: { status: "closed" } }]);
    expect(database.conditions).toHaveLength(2);
    for (const query of database.conditions) {
      expect(query.sql).toContain("REGEXP_REPLACE");
      expect(query.params[0]).toBe(1);
      expect(query.params).toContain("natasha");
    }
    await expect(caller.intake.update({ id: 999, status: "closed" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(database.updates).toHaveLength(1);
  });

  it("updates handler assignment only for native admin", async () => {
    const ctx = createAuthContext("admin");
    const caller = appRouter.createCaller(ctx);
    const result = await caller.intake.update({ id: 1, handlerName: "Jayla" });
    expect(result).toEqual({ success: true });
    expect(database.updates).toEqual([{ table: intakeRecords, data: { handlerId: 2, handlerName: "Jayla Bernard" } }]);
    await expect(appRouter.createCaller(createAuthContext()).intake.update({ id: 1, handlerName: "Jayla" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(database.updates).toHaveLength(1);
  });

  it("updates priority", async () => {
    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.intake.update({ id: 1, priority: "urgent" });
    expect(result).toEqual({ success: true });
    expect(database.updates).toEqual([{ table: intakeRecords, data: { priority: "urgent" } }]);
  });
});

describe("intake.analytics", () => {
  it("returns analytics structure", async () => {
    const ctx = createAuthContext("admin");
    const caller = appRouter.createCaller(ctx);
    const result = await caller.intake.analytics();
    expect(result).toHaveProperty("byCallerType");
    expect(result).toHaveProperty("byStatus");
    expect(result).toHaveProperty("byDay");
    expect(result).toHaveProperty("repeatCallers");
    expect(result).toHaveProperty("byHandler");
    expect(result).toHaveProperty("byPriority");
  });
});

describe("calls.list", () => {
  it("returns empty calls list when no data", async () => {
    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.calls.list({ limit: 10, offset: 0 });
    expect(result).toEqual({ calls: [], total: 0 });
  });

  it("accepts status filter", async () => {
    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.calls.list({ status: "answered", limit: 10, offset: 0 });
    expect(result).toBeDefined();
  });
});

describe("calls.analytics", () => {
  it("returns call analytics structure", async () => {
    const ctx = createAuthContext("admin");
    const caller = appRouter.createCaller(ctx);
    const result = await caller.calls.analytics();
    expect(result).toHaveProperty("byStatus");
    expect(result).toHaveProperty("byAgent");
    expect(result).toHaveProperty("byDay");
  });
});

describe("handlers.list", () => {
  it("returns empty handlers list", async () => {
    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.handlers.list();
    expect(Array.isArray(result)).toBe(true);
  });
});

describe("qa.agentSummary", () => {
  it("returns empty QA summary", async () => {
    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.qa.agentSummary();
    expect(Array.isArray(result)).toBe(true);
  });
});

describe("callers.repeats", () => {
  it("returns empty repeat callers list", async () => {
    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.callers.repeats();
    expect(Array.isArray(result)).toBe(true);
  });
});

describe("auth.logout", () => {
  it("clears session cookie and returns success", async () => {
    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.auth.logout();
    expect(result).toEqual({ success: true });
  });
});
