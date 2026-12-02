import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  callHistory,
  callbackLogs,
  handlers,
  intakeRecords,
} from "../drizzle/schema";
import { getDb } from "./db";
import { claimsDeskRouter } from "./routers/claimsDesk";
import type { TrpcContext } from "./_core/context";
import { performanceSyntheticEvidence as evidence } from "./claimsDeskPerformance.fixture";

vi.mock("./db", () => ({ getDb: vi.fn() }));

function context(
  role: "admin" | "user",
  handlerProfileId: number | null = null,
  preview?: string
): TrpcContext {
  return {
    user: {
      id: 1,
      openId: "synthetic-user",
      email: null,
      name: "Synthetic user",
      loginMethod: "test",
      role,
      handlerProfileId,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: { headers: preview ? { "x-impersonate-handler-id": preview } : {} },
    res: {},
  } as TrpcContext;
}
function mockedReadOnlyDb() {
  const whereCalls: { table: unknown; filter: unknown }[] = [];
  const transactionOptions: unknown[] = [];
  const rowsFor = (table: unknown) =>
    table === handlers
      ? evidence.handlers
      : table === intakeRecords
        ? evidence.intakes
        : table === callHistory
          ? evidence.calls
          : table === callbackLogs
            ? evidence.callbacks
            : [];
  const select = vi.fn(() => ({
    from: (table: unknown) => {
      const rows = rowsFor(table);
      const query = {
        where: (filter: unknown) => {
          whereCalls.push({ table, filter });
          return query;
        },
        then: (
          resolve: (rows: unknown[]) => unknown,
          reject?: (reason: unknown) => unknown
        ) => Promise.resolve(rows).then(resolve, reject),
      };
      return query;
    },
  }));
  const db = {
    select,
    transaction: vi.fn(
      async (
        callback: (tx: { select: typeof select }) => unknown,
        options: unknown
      ) => {
        transactionOptions.push(options);
        return callback({ select });
      }
    ),
  };
  vi.mocked(getDb).mockResolvedValue(
    db as unknown as NonNullable<Awaited<ReturnType<typeof getDb>>>
  );
  return { db, whereCalls, transactionOptions };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Canonical performance endpoint retains authentication, preview and source scope", () => {
  it("rejects anonymous additive period query before any database read", async () => {
    const caller = claimsDeskRouter.createCaller({
      user: null,
      req: { headers: {} },
      res: {},
    } as TrpcContext);
    await expect(
      caller.snapshot({ period: "ytd", year: 2026 })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(getDb).not.toHaveBeenCalled();
  });
  it("rejects forged cross-handler period query before collecting source evidence", async () => {
    const { db } = mockedReadOnlyDb();
    await expect(
      claimsDeskRouter
        .createCaller(context("user", 2))
        .snapshot({ period: "h1", year: 2026, handlerId: 1 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.transaction).not.toHaveBeenCalled();
  });
  it("rejects malformed year or conflicting month before any database read", async () => {
    const caller = claimsDeskRouter.createCaller(context("admin"));
    await expect(
      caller.snapshot({ period: "ytd", year: 2026.1 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller.snapshot({ period: "month", year: 2026, month: "2025-01" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(getDb).not.toHaveBeenCalled();
  });
  it("handler snapshot filters both source SELECTs and derived year/comparison fields", async () => {
    const { whereCalls, transactionOptions } = mockedReadOnlyDb();
    const result = await claimsDeskRouter
      .createCaller(context("user", 2))
      .snapshot({
        period: "h2",
        year: 2026,
        selection: "inbound_missed",
        waitBucket: "unknown",
        limit: 100,
      });
    expect(result.scope.handlerId).toBe(2);
    expect(result.performance!.selected.inboundReceived).toBe(1);
    expect(result.performance!.selected.answerRate).toBeNull();
    expect(result.performance!.ytdProgress.current.inboundReceived).toBe(1);
    expect(result.handlerMetrics).toHaveLength(1);
    expect(
      whereCalls
        .filter(c => c.table === callHistory)
        .every(c => c.filter !== undefined)
    ).toBe(true);
    expect(
      whereCalls
        .filter(c => c.table === intakeRecords)
        .every(c => c.filter !== undefined)
    ).toBe(true);
    expect(transactionOptions).toEqual([
      { isolationLevel: "repeatable read", withConsistentSnapshot: true },
    ]);
  });
  it("native admin can read all but preview cannot broaden to another handler", async () => {
    mockedReadOnlyDb();
    const native = await claimsDeskRouter
      .createCaller(context("admin", 2))
      .snapshot({ period: "ytd", year: 2026 });
    expect(native.scope.kind).toBe("all");
    expect(native.performance!.ytdProgress.current.inboundReceived).toBe(11);
    const preview = await claimsDeskRouter
      .createCaller(context("admin", null, "2"))
      .snapshot({ period: "ytd", year: 2026 });
    expect(preview.scope.kind).toBe("handler");
    expect(preview.performance!.ytdProgress.current.inboundReceived).toBe(1);
    await expect(
      claimsDeskRouter
        .createCaller(context("admin", null, "2"))
        .snapshot({ period: "ytd", year: 2026, handlerId: 1 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
