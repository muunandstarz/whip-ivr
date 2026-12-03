import { beforeEach, describe, expect, it, vi } from "vitest";
import { MySqlDialect } from "drizzle-orm/mysql-core";
const mocks = vi.hoisted(() => ({
  db: vi.fn(),
  connect: vi.fn(),
  query: vi.fn(),
  end: vi.fn(),
}));
vi.mock("drizzle-orm/mysql2", () => ({ drizzle: mocks.db }));
vi.mock("mysql2/promise", () => ({ createConnection: mocks.connect }));
import { createIntakeArchiveStore } from "./intakeArchiveStore";
import { archiveHistoricalIntakes } from "./intakeArchive";
const dialect = new MySqlDialect();
const now = new Date("2026-12-03T22:36:47Z");
const request = {
  batchId: "synthetic-store",
  cutoff: new Date("2026-11-03T22:36:47Z"),
  expectedCount: 1,
  actorUserId: 90001,
};
function adapterDb(
  options: {
    missing?: boolean;
    zone?: string;
    admin?: boolean;
    affected?: number;
  } = {}
) {
  const queries: { sql: string; params: unknown[] }[] = [];
  let auditCount = 0;
  let closed = false;
  const execute = vi.fn(async query => {
    const compiled = dialect.sqlToQuery(query);
    queries.push(compiled);
    const s = compiled.sql;
    if (s.includes("FROM users"))
      return [
        [
          {
            id: 90001,
            role: options.admin === false ? "user" : "admin",
            sessionZone: options.zone ?? "+00:00",
          },
        ],
      ];
    if (s.startsWith("SELECT batch_id")) {
      if (options.missing) throw { code: "ER_NO_SUCH_TABLE" };
      return [[]];
    }
    if (s.startsWith("SELECT id, status"))
      return [
        [
          {
            id: 101,
            status: "open",
            createdAt: "2026-10-01 12:00:00",
            updatedAt: "2026-11-01 12:00:00",
            callbackAt: null,
          },
        ],
      ];
    if (s.startsWith("SELECT COUNT(*) AS totalIntakes"))
      return [
        [
          {
            totalIntakes: 3,
            openIntakes: closed ? 1 : 2,
            closedIntakes: closed ? 2 : 1,
            remainingEligible: closed ? 0 : 1,
          },
        ],
      ];
    if (s.startsWith("SELECT COUNT(*) AS auditRows")) {
      if (options.missing) throw { code: "ER_NO_SUCH_TABLE" };
      return [
        [
          {
            auditRows: auditCount,
            auditedCurrentlyClosed: closed ? auditCount : 0,
            auditedCallbackChanged: 0,
            auditedCreatedAtChanged: 0,
          },
        ],
      ];
    }
    if (s.startsWith("INSERT INTO intake_status_audit")) {
      if (s.includes("before_created_at")) auditCount++;
      return [{ affectedRows: 1 }];
    }
    if (s.startsWith("UPDATE intake_records")) {
      closed = true;
      return [{ affectedRows: options.affected ?? 1 }];
    }
    throw new Error(`Unexpected mock SQL ${s}`);
  });
  const transaction = vi.fn(async (fn: any) => fn({ execute }));
  mocks.db.mockReturnValue({ transaction });
  mocks.connect.mockResolvedValue({ query: mocks.query, end: mocks.end });
  mocks.query.mockResolvedValue([]);
  mocks.end.mockResolvedValue(undefined);
  return { queries, transaction };
}
beforeEach(() => {
  vi.clearAllMocks();
  process.env.DATABASE_URL =
    "mysql://synthetic:synthetic@example.invalid/synthetic";
});
describe("Intake archival SQL adapter (mock database)", () => {
  it("dry run is SELECT-only and works before audit-table migration", async () => {
    const mock = adapterDb({ missing: true });
    const store = await createIntakeArchiveStore();
    expect(await archiveHistoricalIntakes(store, request, now)).toMatchObject({
      mode: "dry_run",
      eligibleCount: 1,
      eligibleWithoutCallback: 1,
      changed: 0,
    });
    expect(mock.queries.every(q => q.sql.startsWith("SELECT"))).toBe(true);
    expect(mocks.query).toHaveBeenCalledWith(
      "SET SESSION time_zone = '+00:00'"
    );
    expect(mocks.connect).toHaveBeenCalledWith({
      uri: process.env.DATABASE_URL,
      timezone: "Z",
    });
    expect(mocks.end).toHaveBeenCalledTimes(1);
    expect(mock.queries.some(q => q.sql.includes("FOR UPDATE"))).toBe(false);
    expect(mock.queries[0].sql).toContain("@@session.time_zone AS sessionZone");
    expect(mock.queries[0].sql).not.toContain("TIMESTAMPDIFF");
    expect(mock.transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: "repeatable read",
    });
  });
  it("apply locks source rows, inserts metadata-only audit, and conditionally sets only status and updatedAt", async () => {
    const mock = adapterDb();
    const store = await createIntakeArchiveStore();
    expect(
      await archiveHistoricalIntakes(store, { ...request, apply: true }, now)
    ).toMatchObject({ mode: "applied", changed: 1 });
    expect(
      mock.queries.find(q => q.sql.startsWith("SELECT id, status"))?.sql
    ).toContain("FOR UPDATE");
    const update = mock.queries.find(q => q.sql.startsWith("UPDATE"))!;
    expect(update.sql).toContain(
      "SET status = 'closed', updatedAt = ? WHERE id = ? AND status = 'open' AND createdAt < ? AND updatedAt = ?"
    );
    expect(update.params).toContain("2026-11-03 22:36:47.000");
    expect(update.sql).not.toContain("callbackAt");
    expect(update.sql).not.toContain("notes");
    expect(
      mock.queries.filter(q =>
        q.sql.startsWith("INSERT INTO intake_status_audit")
      )
    ).toHaveLength(2);
    expect(
      mock.queries.every(
        q =>
          !/DELETE|call_history|callback_logs|rawTranscript|callerPhone/.test(
            q.sql
          )
      )
    ).toBe(true);
    const select = mock.queries.find(q =>
      q.sql.startsWith("SELECT id, status")
    )!;
    expect(select.sql).not.toContain("message");
    expect(select.sql).not.toContain("notes");
  });
  it("fails apply when audit table is missing without attempting any source write", async () => {
    const mock = adapterDb({ missing: true });
    const store = await createIntakeArchiveStore();
    await expect(
      archiveHistoricalIntakes(store, { ...request, apply: true }, now)
    ).rejects.toMatchObject({ code: "ER_NO_SUCH_TABLE" });
    expect(mock.queries.every(q => q.sql.startsWith("SELECT"))).toBe(true);
  });
  it.each([{ zone: "-05:00" }, { zone: "SYSTEM" }, { zone: "" }, { admin: false }])(
    "rejects non-UTC session or unverified role before cleanup: %j",
    async options => {
      const mock = adapterDb(options);
      const store = await createIntakeArchiveStore();
      await expect(
        archiveHistoricalIntakes(store, request, now)
      ).rejects.toThrow();
      expect(mock.queries).toHaveLength(1);
    }
  );
  it("conditional update race propagates failure for transaction rollback", async () => {
    adapterDb({ affected: 0 });
    const store = await createIntakeArchiveStore();
    await expect(
      archiveHistoricalIntakes(store, { ...request, apply: true }, now)
    ).rejects.toThrow("entire batch rolled back");
  });
});
